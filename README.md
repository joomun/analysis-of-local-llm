# Analysis of Local LLM

A local toolkit for people running open models with **LM Studio Bionic**. It reads Bionic's server logs and shows how each model actually performs on your machine:

- speed
- context-window use
- CPU / RAM / GPU usage
- errors
- whether each model is worth keeping

It also includes a beginner-friendly hub that explains quantization, MoE and the KV cache, a calculator that estimates whether a model fits on your PC, and a small vector-search tool so Bionic's agent reads less and fits in a smaller context.

Everything runs locally. There's no cloud, no account and no database.

| Home hub | Live dashboard | Model cards |
| :---: | :---: | :---: |
| [![Local LLM Hub](docs/screenshots/hub.jpg)](docs/screenshots/hub.jpg) | [![Live dashboard](docs/screenshots/dashboard.jpg)](docs/screenshots/dashboard.jpg) | [![Model cards](docs/screenshots/model-cards.jpg)](docs/screenshots/model-cards.jpg) |
| Health at a glance, learn topics, calculator | Live tok/s, system resources, context window | Measured stats + verdict per model |

---

## Quick start

Requires **Node.js 18+**.

```bash
cd "Node Interface"
npm install
npm start            # → http://localhost:3000
```

| Page | URL | What it's for |
| --- | --- | --- |
| Home hub | <http://localhost:3000/> | Start here: health summary, learn, calculator, repo tour |
| Live dashboard | <http://localhost:3000/dashboard.html> | Real-time charts and detailed tables |
| Model cards | <http://localhost:3000/models.html> | Which models to keep, tweak or drop |

The server reads logs from `%USERPROFILE%\.lmstudio\apps\bionic\server-logs`. If that folder doesn't exist it falls back to the bundled `sample log/` folder, so you can try it without LM Studio.

---

## Features

### Home hub — `index.html`

![Home hub](docs/screenshots/hub.jpg)

- **Health at a glance.** A status banner (green / amber / red) lists anything that needs attention, followed by cards for:
  - active model
  - average generation speed
  - context-window use
  - CPU
  - RAM
  - GPU VRAM
  - prompt-cache reuse
  - warnings and errors
- **Your models.** Quant, size, measured tok/s and peak context for every model in the logs, with a one-click *Calculate* button.
- **Learn: local LLMs in plain words.** Nine short topics:
  - what a local LLM is
  - LM Studio vs Bionic
  - quantization (Q4_K_M, IQ, MXFP4, 1-bit), with a size table
  - dense vs MoE ("30B-A3B")
  - context window and KV cache
  - prompt vs generation speed
  - prompt cache and speculative decoding
  - vision models
  - recommended settings
- **Model calculator.** Pick a preset or one of your models, then a quant, context length and KV-cache type. It shows weights + KV cache + overhead against your VRAM, the share on the GPU, and estimated tok/s next to the speed measured in your logs. Your RAM and GPU are detected automatically.
- **Explore the repo.** Cards for every component, an architecture diagram and the quick-start commands.

### Live dashboard — `dashboard.html`

![Live dashboard](docs/screenshots/dashboard.jpg)

- **Live throughput.** Generation and prompt tok/s streamed over Server-Sent Events, along with the active model, the last sample, context used and the active log file.
- **System resources.** CPU (overall and busiest core), RAM, memory and CPU of LM Studio / Bionic / `llama-server` processes, and NVIDIA GPU utilisation / VRAM / temperature through `nvidia-smi`. Includes a 5-minute chart and a process list.
- **Stats.** Average generation and prompt speed, requests, tokens generated, models detected, warnings and errors.
- **Context window & prompt cache.** Context fill per request against the model's `n_ctx`, plus:
  - requests at 80% of the limit or more
  - prompt-cache reuse
  - messages per request
  - a stacked per-request chart
  - recommendations generated from these numbers
- **Per-model charts and breakdown.** Gen/prompt tok/s, tasks, tokens, draft acceptance, load time, peak context, cache reuse and vision support.
- **Model sessions.** Every model load with its load time, context, slots, threads and port.
- **Health & warnings.** Recent `W` and `[ERROR]` lines from the logs.
- **Date filter, auto-refresh, light/dark theme.**

### Model cards — `models.html`

![Model cards](docs/screenshots/model-cards.jpg)

One card per model you've run. Each card combines **what your logs measured** with **what the calculator predicts for this machine**, and gives a verdict:

| Verdict | Meaning |
| --- | --- |
| **Recommended** | Fast enough, fits your hardware, few or no errors |
| **Keep, with tweaks** | Worth keeping, but change a setting (context length, KV-cache type, …) |
| **Promising — needs more runs** | Looks good, but there are fewer than 5 requests to judge from |
| **Not recommended** | Too slow, doesn't fit, or errors too often |

The verdict is based on:

- measured generation speed
- memory fit at the context the model was last loaded with
- measured vs expected speed (low means it's spilling into RAM)
- how often it hit the context limit
- error rate

Each card lists its reasons and concrete suggestions, for example *"load with 32k context + Q8_0 KV cache instead of 128k — fits in VRAM"*. The top of the page shows counts per verdict and three picks: fastest model worth keeping, biggest context that fits VRAM, and most reliable. You can filter, search, sort and edit the machine used for the estimates.

> Architecture details (layers, KV heads) come from known presets or are estimated from the parameter count. When a model runs much faster than estimated, the card marks the memory estimate as *uncertain*; trust the measured numbers in that case.

---

## Keep Bionic's context small: `bionic-rag`

Agents resend the whole conversation on every turn, so the context window fills quickly. [`tools/bionic-rag/bionic-rag.js`](tools/bionic-rag/bionic-rag.js) is a dependency-free MCP server that indexes your project with LM Studio's embeddings endpoint. The agent then gets back only the most relevant chunks (about 1,500 tokens by default) instead of whole files. If no embedding model is loaded, it falls back to keyword (BM25) search.

**Add it in Bionic** → Settings → MCP → *Custom MCP* → *On this computer*:

```
node C:\path\to\analysis-of-local-llm\tools\bionic-rag\bionic-rag.js serve --root C:\path\to\your\project
```

The server provides these tools:

- `search_codebase`: find relevant chunks within a token budget
- `read_lines`: read a line range, up to 200 lines
- `index_status`: show what's indexed
- `reindex`: rebuild the index

The full setup, plus LM Studio settings for big models (context length, KV-cache quantization, flash attention, threads, parallel slots), is in [docs/BIONIC_CONTEXT_AND_RAG_GUIDE.md](docs/BIONIC_CONTEXT_AND_RAG_GUIDE.md).

[`BIONIC_SYSTEM_PROMPT_COMPACT.md`](BIONIC_SYSTEM_PROMPT_COMPACT.md) is a ~800-token Bionic system prompt with context-discipline rules for local models. It's about a quarter of the size of a typical long policy prompt.

---

## Command-line report (PowerShell)

A quick text report with no dependencies:

1. Run `Bilonic-Log-Report.bat`. Pick a log folder, or press **Enter** to process all of them.
2. Open the newest `generated/report_<timestamp>.txt`. It contains per-model average tok/s with sample counts, the overall average, and log/model/sample totals.

```powershell
./GenerateReport.ps1 -LogRoot "C:\path\to\logs" -OutputDir "C:\path\to\output"
```

---

## API

| Endpoint | Returns |
| --- | --- |
| `GET /api/performance-data?date=YYYY-MM-DD` | Per-model and overall metrics, sessions, context summary and timeline, health events (default: all dates) |
| `GET /api/dates` | Available log dates |
| `GET /api/system` | CPU / RAM / LLM-process / GPU snapshot plus ~5 min of history |
| `GET /api/live` | Server-Sent Events: `init`, `sample`, `model`, `events`, `meta`, `system` |
| `GET /api/health` | Liveness and current log root |
| `GET /docs/<file>` | Read-only access to a fixed list of repo docs (used by the hub) |

---

## How it works

```
LM Studio / Bionic ──writes──▶ ~/.lmstudio/apps/bionic/server-logs/YYYY-MM/YYYY-MM-DD.N.log
                                          │
                     logParser.js ◀───────┘   tok/s, context fill, prompt cache, sessions, warnings
                     systemMonitor.js          CPU, RAM, LLM processes, nvidia-smi
                                          │
                     server.js  ──▶ /api/performance-data · /api/system · /api/live (SSE)
                                          │
                     index.html (hub) · dashboard.html · models.html
```

`logParser.js` reads the raw llama.cpp lines that Bionic logs:

- `prompt eval time` and `eval time` for prompt and generation speed
- `stop processing: n_tokens` against `n_ctx_slot` for context fill
- `selected slot by LCP similarity` for prompt-cache reuse
- `draft acceptance` for speculative decoding
- `loading model` / `model loaded` for sessions
- `W` and `[ERROR]` lines for warnings and errors

Results are cached per file by size and modification time.

---

## Repository structure

```
.
├── Node Interface/                 # Web app (Express, no other runtime deps)
│   ├── server.js                   # API routes + SSE + docs route
│   ├── logParser.js                # Raw-log parser (throughput, context, cache, sessions, health)
│   ├── systemMonitor.js            # CPU / RAM / process / GPU sampler (Node built-ins only)
│   └── public/
│       ├── index.html              # Home hub
│       ├── dashboard.html          # Live dashboard
│       ├── models.html             # Model cards
│       ├── style.css               # Design tokens, light/dark themes
│       └── assets/                 # Bundles built from src/client (npm run build)
├── src/client/                     # Front-end source (app.js, home.js, models.js, charts/, home/calc.js)
├── tools/bionic-rag/               # Vector-search MCP server for Bionic + example config
├── docs/
│   ├── BIONIC_CONTEXT_AND_RAG_GUIDE.md
│   └── screenshots/
├── tests/                          # node --test suites (parser, API, SSE, context, calculator)
├── BIONIC_SYSTEM_PROMPT_COMPACT.md # Compact system prompt for Bionic
├── BIONIC_LOCAL_MODEL_SYSTEM_PROMPT.md
├── Bilonic-Log-Report.bat          # CLI launcher
├── GenerateReport.ps1              # PowerShell report
└── sample log/                     # Fallback sample logs
```

## Development

```bash
cd "Node Interface"
npm run dev          # nodemon
npm test             # all test suites
npm run build        # rebuild public/assets/*.js from src/client
```

## Design

The visual style is adapted from the JoomunOS terminal aesthetic (noorpersonalspace.africa): a deep-navy base with teal/periwinkle accents, glass panels, JetBrains Mono + Space Grotesk + Outfit type, and full light/dark theming. It respects `prefers-reduced-motion`.
