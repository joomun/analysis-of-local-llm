# Running large local models smoothly in LM Studio Bionic

This guide covers two things: how to keep Bionic's context window small with vector search (RAG), and how to tune LM Studio so a big model stays responsive. The dashboard's **Context window & prompt cache** and **System resources** panels show whether it's working.

---

## 1. Why your context fills up

An agent loop in Bionic resends **the whole conversation on every turn**: system prompt, about 15 tool definitions, every file it has read and every tool output. Your own logs (`sample log/`) show it:

| Measurement (from your logs) | Value |
| --- | --- |
| Avg messages per request | **19.8** (max 62) |
| Avg tokens in context | **~10k** |
| Qwen3-Coder-30B (16k context) | hit **100% of the window 10 times** |
| Prompt-cache reuse | 71% (good: only the new part is re-processed) |

Every extra token costs prompt-processing time, KV-cache RAM/VRAM, and generation speed (attention gets slower as context grows). When the window is full, llama.cpp drops old turns or the request fails.

### "Vectorizing the prompt", explained

You don't vectorize the prompt itself. You vectorize **the project** (code and docs) once. Your prompt then works as a **search query**, and only the few most relevant chunks go into the context:

```
            index once                         every question
┌──────────┐  chunk + embed   ┌────────────┐   embed query   ┌──────────────┐
│ project  │ ───────────────▶ │ vector     │ ◀────────────── │ your prompt  │
│ files    │  (LM Studio      │ index      │   top-k chunks  └──────────────┘
└──────────┘   /v1/embeddings)│ .bionic-rag│ ──────────────▶ ~1,500 tokens of
                              └────────────┘                 relevant code only
```

So instead of `read_file src/App.js` (5,000 tokens), the model calls `search_codebase "where is the router configured"` and gets back about 40 relevant lines with `file:line` references.

---

## 2. Set up the `bionic-rag` MCP server (included in this repo)

`tools/bionic-rag/bionic-rag.js` is a dependency-free Node script (Node 18+). It:

- splits files into 40-line overlapping chunks and skips `node_modules`, `.git`, lockfiles, logs and minified files;
- embeds them with the LM Studio server Bionic already runs (`POST /v1/embeddings`);
- does **hybrid search**: 70% semantic cosine plus 30% BM25 keywords, so exact identifiers still match;
- packs the results into a **token budget** (1,500 by default) so a search can never flood the context;
- re-indexes only changed chunks, automatically, whenever files change;
- falls back to keyword-only search if no embedding model is loaded, so it never breaks.

### Step 1 — load an embedding model

In LM Studio / Bionic, download and load **`nomic-embed-text-v1.5`** (it often ships preinstalled as `text-embedding-nomic-embed-text-v1.5`). It's small (~80 MB) and runs fine next to your chat model. Make sure the local server is running: Bionic → Settings → **Local Model API** → *Local API server* on. Bionic's default Base URL is `http://localhost:1235/v1` (LM Studio's is `:1234`); bionic-rag tries both automatically.

If your embedding model has a different id, set `RAG_EMBED_MODEL` to it. `GET http://localhost:1235/v1/models` lists the ids.

### Step 2 — build the index (optional, it also builds on first search)

```powershell
cd C:\path\to\your\project
node C:\Users\Joomun\Desktop\git\git\analysis-of-local-llm\tools\bionic-rag\bionic-rag.js index
# try a search from the terminal
node ...\bionic-rag.js search "how are tokens per second parsed" --k 4 --max-tokens 1200
```

The index lives in `<project>\.bionic-rag\index.json` and ignores itself in git.

### Step 3 — register it as an MCP server in Bionic

Bionic supports MCP servers. Add a **local (stdio)** server in Bionic's MCP / integrations settings, or in LM Studio's `mcp.json` (Program tab → Install → Edit `mcp.json`, at `C:\Users\<you>\.lmstudio\mcp.json`). It uses Cursor-style notation:

```json
{
  "mcpServers": {
    "bionic-rag": {
      "command": "node",
      "args": [
        "C:\\Users\\Joomun\\Desktop\\git\\git\\analysis-of-local-llm\\tools\\bionic-rag\\bionic-rag.js",
        "serve",
        "--root",
        "C:\\path\\to\\your\\project"
      ],
      "env": {
        "LMSTUDIO_URL": "http://localhost:1235/v1",
        "RAG_EMBED_MODEL": "text-embedding-nomic-embed-text-v1.5",
        "RAG_MAX_TOKENS": "1500",
        "RAG_EXCLUDE": "public/assets/"
      }
    }
  }
}
```

A copy is in `tools/bionic-rag/mcp.example.json`. Use one entry per project, or point `--root` at the project you're working on.

The server exposes four tools:

| Tool | What it does |
| --- | --- |
| `search_codebase(query, k?, max_tokens?, path_filter?)` | Top chunks with `file:line` headers, within the token budget |
| `read_lines(file, start, end)` | A specific range (max 200 lines), so the agent never pulls whole big files |
| `index_status()` | Files, chunks, model, staleness |
| `reindex()` | Force a rescan (normally automatic) |

### Step 4 — tell the model to use it

Add this to your Bionic project instructions or system prompt. It's also in `BIONIC_LOCAL_MODEL_SYSTEM_PROMPT.md`:

```text
Context discipline (local model, limited context window):
- To find code, call search_codebase first. Do not read whole files or list the whole tree.
- Read more with read_lines using small ranges (≤ 120 lines) around search hits.
- Never re-read a file you already have in this conversation unless it changed.
- Keep answers and tool arguments short. Summarise long tool outputs instead of quoting them.
- When a sub-task is done, write a 5-line summary so the conversation can be restarted from it.
```

---

## 3. LM Studio / Bionic settings for big models

Set these per model in LM Studio's load settings. Bionic uses the same model library.

| Setting | Recommendation | Why |
| --- | --- | --- |
| **Context length** | Use the smallest that fits your work: **16k–32k** for agent coding with RAG | The KV cache grows linearly with context and is allocated up front |
| **KV cache quantization** (K and V cache type) | **Q8_0** (or Q4_0 if you're tight on RAM) | Roughly halves KV-cache memory with minimal quality loss |
| **Flash attention** | **On** | Lower memory use and faster long prompts (needed for V-cache quantization) |
| **GPU offload** | As many layers as fit, leaving ~1 GB of VRAM free | Spilling into shared memory makes speed fall off a cliff |
| **CPU threads** | Physical cores minus 1–2 | Keeps Bionic's UI and tools responsive (watch the CPU meter) |
| **Max concurrent predictions / parallel slots** | **1** for single-user agent work | Your logs show `n_slots = 4`. Fewer slots means less memory and the full window for one chat |
| **Keep model in memory / mmap** | On if RAM allows | Avoids re-loading (your load times are 11–60 s) |
| **Quantization** | Q4_K_M is the sweet spot. If RAM is at 85% or more, try Q3_K_M / IQ3_XXS or a smaller model | The dashboard warns when RAM passes 85% |

**Rough KV-cache size:** `2 × layers × kv_heads × head_dim × context × bytes`. For a 27–30B GQA model at 32k context with an f16 cache, expect about **4–8 GB**; Q8_0 halves that. If the System resources panel shows RAM climbing every time context grows, lower the context length or quantize the cache.

---

## 4. Habits that keep the context small

1. **One chat per task.** When a task is done, ask for a summary, open a new chat, and paste the summary. The "Messages / request" tile shows when chats have grown too long.
2. **Ask for line ranges, not files:** for example, "show `logParser.js` around `aggregate`".
3. **Keep the system prompt and tool list stable.** llama.cpp reuses the cached prefix (your 71% cache reuse). Changing the start of the prompt forces a full re-process.
4. **Disable MCP servers and tools you don't need.** Every tool definition is sent on every turn.
5. **Use `path_filter`** in searches (`"src/client"`) to keep results focused.

---

## 5. Check the result in the dashboard

Open `http://localhost:3000/dashboard.html`:

- **Context window & prompt cache**: peak and average context fill, requests at 80% or more of the limit, cache reuse, messages per request, and a per-request chart (re-processed prompt / cached prompt / generated tokens against the limit line).
- **Recommendations**: generated from your numbers (context near the limit, low cache reuse, high RAM/CPU/VRAM).
- **System resources**: CPU, RAM, LM Studio/Bionic process memory and CPU, and NVIDIA GPU/VRAM, live over the same SSE stream.
- **Model breakdown**: new **Ctx peak** and **Cache reuse** columns, so you can compare models fairly.

After switching to `search_codebase`, the "Avg used" and "Near limit" numbers should drop noticeably and prompt tok/s should go up.
