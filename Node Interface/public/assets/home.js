(() => {
  // src/client/ui/theme.js
  var iconMoon = null;
  var iconSun = null;
  var themeLabel = document.getElementById("themeLabel");
  function setIconElements(toggleEl) {
    if (!toggleEl) return;
    iconMoon = toggleEl.querySelector(".icon-moon");
    iconSun = toggleEl.querySelector(".icon-sun");
  }
  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    const isDark = theme !== "light";
    if (iconMoon) iconMoon.style.display = isDark ? "" : "none";
    if (iconSun) iconSun.style.display = isDark ? "none" : "";
    if (themeLabel) themeLabel.textContent = isDark ? "Light" : "Dark";
  }
  function toggleTheme() {
    const current = document.documentElement.getAttribute("data-theme");
    const next = current === "light" ? "dark" : "light";
    try {
      localStorage.setItem("dashboard-theme", next);
    } catch (e) {
    }
    applyTheme(next);
  }

  // src/client/home/calc.js
  var QUANTS = [
    { id: "F16", bpw: 16, note: "Full half precision. Reference quality, huge." },
    { id: "BF16", bpw: 16, note: "Like F16, different number range." },
    { id: "Q8_0", bpw: 8.5, note: "Practically lossless. 2x smaller than F16." },
    { id: "Q6_K", bpw: 6.56, note: "Near-lossless. Good if it fits." },
    { id: "Q5_K_M", bpw: 5.69, note: "Very small quality loss." },
    { id: "Q4_K_M", bpw: 4.89, note: "The usual sweet spot: size vs quality." },
    { id: "Q4_0", bpw: 4.55, note: "Older 4-bit, fast on some CPUs/ARM." },
    { id: "MXFP4", bpw: 4.25, note: "4-bit float format used by gpt-oss." },
    { id: "IQ4_XS", bpw: 4.25, note: "Importance-matrix 4-bit, smaller than Q4_K_M." },
    { id: "Q3_K_L", bpw: 4.27, note: "Largest 3-bit mix; a step below Q4_K_M." },
    { id: "Q3_K_M", bpw: 3.91, note: "Noticeable loss; use when RAM is tight." },
    { id: "IQ3_XXS", bpw: 3.06, note: "Aggressive; OK for big models (30B+)." },
    { id: "Q2_K", bpw: 2.96, note: "Large quality loss on small models." },
    { id: "IQ2_XXS", bpw: 2.06, note: "Only sensible for very large models." },
    { id: "TQ1_0", bpw: 1.69, note: "Ternary (-1/0/1) \u2014 needs models trained for it." },
    { id: "Q1_0", bpw: 1.13, note: "1-bit \u2014 only for models trained 1-bit (e.g. Bonsai)." }
  ];
  var KV_TYPES = [
    { id: "f16", bytes: 2, label: "F16 (default)" },
    { id: "q8_0", bytes: 1.0625, label: "Q8_0 (\u2248\xBD memory)" },
    { id: "q4_0", bytes: 0.5625, label: "Q4_0 (\u2248\xBC memory)" }
  ];
  var PRESETS = [
    { id: "qwen3-coder-30b-a3b", name: "Qwen3-Coder 30B-A3B (MoE)", params: 30.5, active: 3.3, layers: 48, kvHeads: 4, headDim: 128, quant: "Q4_K_M" },
    { id: "gpt-oss-20b", name: "gpt-oss 20B (MoE)", params: 20.9, active: 3.6, layers: 24, kvHeads: 8, headDim: 64, quant: "MXFP4", kvFactor: 0.5 },
    { id: "gpt-oss-120b", name: "gpt-oss 120B (MoE)", params: 117, active: 5.1, layers: 36, kvHeads: 8, headDim: 64, quant: "MXFP4", kvFactor: 0.5 },
    { id: "qwen3-32b", name: "Qwen3 32B (dense)", params: 32.8, active: 32.8, layers: 64, kvHeads: 8, headDim: 128, quant: "Q4_K_M" },
    { id: "qwen3-14b", name: "Qwen3 14B (dense)", params: 14.8, active: 14.8, layers: 40, kvHeads: 8, headDim: 128, quant: "Q4_K_M" },
    { id: "qwen3-8b", name: "Qwen3 8B (dense)", params: 8.2, active: 8.2, layers: 36, kvHeads: 8, headDim: 128, quant: "Q4_K_M" },
    { id: "llama-3.1-8b", name: "Llama 3.1 8B (dense)", params: 8, active: 8, layers: 32, kvHeads: 8, headDim: 128, quant: "Q4_K_M" },
    { id: "deepseek-7b", name: "DeepSeek Coder 7B (dense)", params: 6.9, active: 6.9, layers: 30, kvHeads: 32, headDim: 128, quant: "Q4_K_M" }
  ];
  var GPUS = [
    { id: "none", name: "No GPU (CPU only)", vramGb: 0, bw: 0 },
    { id: "rtx5090", name: "RTX 5090 (32 GB)", vramGb: 32, bw: 1792, match: /5090/ },
    { id: "rtx5080", name: "RTX 5080 (16 GB)", vramGb: 16, bw: 960, match: /5080/ },
    { id: "rtx5070ti", name: "RTX 5070 Ti (16 GB)", vramGb: 16, bw: 896, match: /5070 ti/i },
    { id: "rtx4090", name: "RTX 4090 (24 GB)", vramGb: 24, bw: 1008, match: /4090/ },
    { id: "rtx4080", name: "RTX 4080 (16 GB)", vramGb: 16, bw: 717, match: /4080/ },
    { id: "rtx4070", name: "RTX 4070 (12 GB)", vramGb: 12, bw: 504, match: /4070/ },
    { id: "rtx4060", name: "RTX 4060 (8 GB)", vramGb: 8, bw: 272, match: /4060/ },
    { id: "rtx3090", name: "RTX 3090 (24 GB)", vramGb: 24, bw: 936, match: /3090/ },
    { id: "rtx3060", name: "RTX 3060 (12 GB)", vramGb: 12, bw: 360, match: /3060/ }
  ];
  var RAM_TYPES = [
    { id: "ddr4", name: "DDR4 dual-channel (~50 GB/s)", bw: 50 },
    { id: "ddr5", name: "DDR5 dual-channel (~80 GB/s)", bw: 80 },
    { id: "m-pro", name: "Apple M Pro unified (~200 GB/s)", bw: 200 },
    { id: "m-max", name: "Apple M Max unified (~400 GB/s)", bw: 400 }
  ];
  function parseModelName(name) {
    const s = String(name || "");
    const q = s.match(/(IQ\d_[A-Z]+|Q\d_K_[SML]|Q\d_K|Q\d_\d|MXFP4|BF16|F16|TQ\d_0)/i);
    const moe = s.match(/(\d+(?:\.\d+)?)B[-_]A(\d+(?:\.\d+)?)B/i);
    const size = moe ? null : s.match(/(?:^|[-_\s])(\d+(?:\.\d+)?)[bB](?=[-_.\s]|$)/);
    const quant = q ? q[1].toUpperCase().replace(/^Q(\d)_K$/, "Q$1_K_M") : null;
    return {
      quant,
      params: moe ? Number(moe[1]) : size ? Number(size[1]) : null,
      active: moe ? Number(moe[2]) : null,
      moe: !!moe || /gpt-oss/i.test(s),
      vision: /vl|vision|mmproj/i.test(s)
    };
  }
  function bpwOf(quantId) {
    const q = QUANTS.find((x) => x.id === String(quantId || "").toUpperCase());
    return q ? q.bpw : 4.89;
  }
  function estimateArch(params) {
    const p = Number(params) || 7;
    if (p <= 4) return { layers: 28, kvHeads: 8, headDim: 128 };
    if (p <= 9) return { layers: 32, kvHeads: 8, headDim: 128 };
    if (p <= 15) return { layers: 40, kvHeads: 8, headDim: 128 };
    if (p <= 35) return { layers: 64, kvHeads: 8, headDim: 128 };
    if (p <= 75) return { layers: 80, kvHeads: 8, headDim: 128 };
    return { layers: 96, kvHeads: 8, headDim: 128 };
  }
  function estimate(i) {
    const params = Math.max(0.1, Number(i.params) || 0);
    const active = Math.min(params, Math.max(0.1, Number(i.active) || params));
    const bpw = Number(i.bpw) || 4.89;
    const ctx = Math.max(256, Number(i.ctx) || 4096);
    const layers = Math.max(1, Number(i.layers) || 32);
    const kvHeads = Math.max(1, Number(i.kvHeads) || 8);
    const headDim = Math.max(16, Number(i.headDim) || 128);
    const kvBytes = Number(i.kvBytes) || 2;
    const kvFactor2 = Number(i.kvFactor) || 1;
    const vramGb = Math.max(0, Number(i.vramGb) || 0);
    const ramGb = Math.max(0, Number(i.ramGb) || 0);
    const gpuBw = Math.max(0, Number(i.gpuBw) || 0);
    const ramBw = Math.max(1, Number(i.ramBw) || 50);
    const vision = !!i.vision;
    const GB = 1024 ** 3;
    const weightsGb = params * 1e9 * bpw / 8 / GB;
    const kvGb = 2 * layers * kvHeads * headDim * ctx * kvBytes * kvFactor2 / GB;
    const overheadGb = 0.6 + weightsGb * 0.03 + (vision ? 0.9 : 0);
    const totalGb = weightsGb + kvGb + overheadGb;
    const usableVram = Math.max(0, vramGb - 0.8);
    const gpuGb = Math.min(totalGb, usableVram);
    const cpuGb = totalGb - gpuGb;
    const offloadPct = totalGb > 0 ? Math.round(100 * gpuGb / totalGb) : 0;
    const activeGb = active * 1e9 * bpw / 8 / GB;
    const perTokenGb = activeGb + kvGb * 0.5;
    const gpuShare = totalGb > 0 ? gpuGb / totalGb : 0;
    const eff = 0.55;
    const tGpu = gpuBw > 0 ? perTokenGb * gpuShare / (gpuBw * eff) : Infinity;
    const tCpu = perTokenGb * (1 - gpuShare) / (ramBw * eff);
    const t = (gpuBw > 0 && gpuShare > 0 ? tGpu : 0) + (gpuShare < 1 ? tCpu : 0);
    const genTps = t > 0 && Number.isFinite(t) ? 1 / t : null;
    const fitsVram = totalGb <= usableVram;
    const fitsTotal = totalGb <= usableVram + Math.max(0, ramGb - 6);
    let verdict;
    if (fitsVram) verdict = { level: "good", text: "Fits fully in VRAM \u2014 fastest setup." };
    else if (!fitsTotal) verdict = { level: "crit", text: "Does not fit in VRAM + RAM. Use a smaller quant, a smaller model or less context." };
    else if (offloadPct >= 80) verdict = { level: "warn", text: `Mostly on GPU (${offloadPct}%). Small slowdown from the part in system RAM.` };
    else verdict = { level: "warn", text: `Only ${offloadPct}% on GPU \u2014 expect a big slowdown. Lower context or quant.` };
    return { weightsGb, kvGb, overheadGb, totalGb, gpuGb, cpuGb, offloadPct, fitsVram, fitsTotal, genTps, verdict };
  }

  // src/client/home.js
  var $ = (id) => document.getElementById(id);
  var setText = (id, v) => {
    const e = $(id);
    if (e) e.textContent = v;
  };
  var esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  var gb = (v, d = 1) => v === null || v === void 0 || !Number.isFinite(v) ? "\u2013" : `${v.toFixed(d)} GB`;
  var pct = (v) => v === null || v === void 0 ? "\u2013" : `${Math.round(v * 100)}%`;
  var perf = null;
  var sys = null;
  function setMeter(id, p) {
    const bar = $(id);
    if (!bar) return;
    const v = Math.max(0, Math.min(100, p || 0));
    bar.style.width = `${v}%`;
    bar.classList.toggle("is-warn", v >= 75 && v < 90);
    bar.classList.toggle("is-crit", v >= 90);
  }
  function setCardLevel(key, level) {
    const card = document.querySelector(`.hcard[data-key="${key}"]`);
    if (card) card.dataset.level = level || "";
  }
  function lastActivity(p) {
    const tl = p && p.context && p.context.timeline;
    const last = tl && tl.length ? tl[tl.length - 1] : null;
    const sessions = p && p.sessions || [];
    const lastSession = sessions.length ? sessions[sessions.length - 1] : null;
    return { last, lastSession };
  }
  function ago(ts) {
    if (!ts) return "";
    const t = new Date(String(ts).replace(" ", "T")).getTime();
    if (!Number.isFinite(t)) return "";
    const s = Math.max(0, (Date.now() - t) / 1e3);
    if (s < 90) return "just now";
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`;
    return `${Math.round(s / 86400)} d ago`;
  }
  function renderHealth() {
    const issues = [];
    if (perf) {
      const { last, lastSession } = lastActivity(perf);
      const model = last && last.model || lastSession && lastSession.model || "\u2014";
      setText("hModel", model);
      $("hModel").title = model;
      const info = parseModelName(model);
      const bits = [];
      if (info.quant) bits.push(info.quant);
      if (lastSession && lastSession.ctx) bits.push(`${(lastSession.ctx / 1e3).toFixed(0)}k ctx`);
      if (last && last.ts) bits.push(`last request ${ago(last.ts)}`);
      setText("hModelSub", bits.join(" \xB7 ") || "\u2014");
      const o = perf.overall || {};
      setText("hGen", o.genTps != null ? o.genTps.toFixed(1) : "\u2013");
      setText("hGenSub", o.promptTps != null ? `prompt ${Math.round(o.promptTps)} tok/s \xB7 ${perf.stats.totalTasks} requests` : "\u2014");
      const c = perf.context || {};
      setText("hCtx", c.avgPct != null ? `${pct(c.avgPct)} avg` : "\u2013");
      setText("hCtxSub", c.samples ? `peak ${pct(c.peakPct)} \xB7 ${c.nearLimit} near limit` : "no data yet");
      const ctxLevel = c.peakPct >= 0.95 || c.nearLimit > 5 ? "warn" : c.samples ? "good" : "";
      setCardLevel("context", ctxLevel);
      if (c.nearLimit > 0) issues.push({ level: "warn", text: `${c.nearLimit} requests filled \u226580% of the context window` });
      setText("hCache", pct(c.cacheReusePct));
      setCardLevel("cache", c.cacheReusePct == null ? "" : c.cacheReusePct >= 0.6 ? "good" : c.cacheReusePct < 0.3 ? "warn" : "");
      const h = perf.health || {};
      setText("hWarn", h.warnings ?? "\u2013");
      setText("hErr", h.errors ?? "\u2013");
      const lastErr = (h.recent || []).find((e) => e.level === "error");
      setText("hErrSub", lastErr ? `last error ${ago(lastErr.ts)}: ${lastErr.message.slice(0, 60)}\u2026` : "no errors");
      $("hErrSub").title = lastErr ? lastErr.message : "";
      setCardLevel("health", h.errors ? "warn" : "good");
      if (lastErr && ago(lastErr.ts).match(/just now|min ago/)) issues.push({ level: "warn", text: "a request failed in the last hour" });
      renderModels(perf.models || [], perf.sessions || []);
    }
    if (sys) {
      const cpu = sys.cpu && sys.cpu.pct;
      setText("hCpu", cpu != null ? cpu.toFixed(0) : "\u2013");
      setMeter("hCpuBar", cpu);
      setCardLevel("cpu", cpu >= 90 ? "warn" : "");
      const ram = sys.ram || {};
      setText("hRam", ram.pct != null ? ram.pct.toFixed(0) : "\u2013");
      setMeter("hRamBar", ram.pct);
      setText("hRamSub", ram.usedMb ? `${(ram.usedMb / 1024).toFixed(1)} / ${(ram.totalMb / 1024).toFixed(0)} GB` : "\u2014");
      setCardLevel("ram", ram.pct >= 90 ? "crit" : ram.pct >= 85 ? "warn" : "good");
      if (ram.pct >= 85) issues.push({ level: ram.pct >= 90 ? "crit" : "warn", text: `RAM at ${ram.pct.toFixed(0)}%` });
      const g = sys.gpu;
      if (g && g.memTotalMb) {
        const v = 100 * g.memUsedMb / g.memTotalMb;
        setText("hVram", v.toFixed(0));
        setMeter("hVramBar", v);
        setText("hVramSub", `${(g.memUsedMb / 1024).toFixed(1)} / ${(g.memTotalMb / 1024).toFixed(0)} GB \xB7 ${g.name}`);
        setCardLevel("vram", v >= 95 ? "warn" : "good");
        if (v >= 95) issues.push({ level: "warn", text: "VRAM almost full \u2014 model may spill into RAM" });
      } else {
        setText("hVramSub", "no NVIDIA GPU detected");
      }
    }
    const banner = $("healthBanner");
    if (!perf && !sys) return;
    const worst = issues.some((i) => i.level === "crit") ? "crit" : issues.length ? "warn" : "good";
    banner.dataset.level = worst;
    setText("healthTitleText", worst === "good" ? "All good \u2014 your local setup looks healthy" : worst === "crit" ? "Action needed" : "Worth a look");
    setText("healthSubText", issues.length ? issues.map((i) => i.text).join(" \xB7 ") : "Throughput, context use and system resources are within normal ranges.");
    setText("healthUpdated", `updated ${(/* @__PURE__ */ new Date()).toLocaleTimeString()}`);
  }
  function renderModels(models, sessions) {
    const tbody = $("hModels");
    if (!tbody) return;
    if (!models.length) {
      tbody.innerHTML = '<tr><td colspan="7">No models found in the logs yet.</td></tr>';
      return;
    }
    tbody.innerHTML = models.filter((m) => m.name).slice(0, 8).map((m) => {
      const info = parseModelName(m.name);
      const size = info.active ? `${info.params}B \xB7 A${info.active}B` : info.params ? `${info.params}B` : "\u2014";
      const c = m.context || {};
      const ctx = c.peakUsed != null ? `${(c.peakUsed / 1e3).toFixed(1)}k${c.peakPct != null ? ` (${Math.round(c.peakPct * 100)}%)` : ""}` : "\u2014";
      return `<tr>
            <td><span class="model-name" title="${esc(m.name)}">${esc(m.name)}</span>${m.vision ? ' <span class="badge badge-vision">vision</span>' : ""}</td>
            <td><code>${esc(info.quant || "\u2014")}</code></td>
            <td class="num">${esc(size)}</td>
            <td class="num">${m.genTps != null ? m.genTps.toFixed(1) : "\u2014"}</td>
            <td class="num">${esc(ctx)}</td>
            <td class="num">${m.tasks}</td>
            <td><button class="btn btn-xs" type="button" data-calc="${esc(m.name)}">Calculate</button></td>
        </tr>`;
    }).join("");
  }
  async function loadPerf() {
    try {
      const r = await fetch("/api/performance-data");
      if (!r.ok) throw new Error(r.status);
      perf = await r.json();
      $("connStatus").className = "terminal-status online";
      setText("statusText", "online");
    } catch (e) {
      $("connStatus").className = "terminal-status offline";
      setText("statusText", "offline");
    }
    renderHealth();
    applyMeasured();
    const m = location.hash.match(/^#calc=(.+)$/);
    if (m && !loadPerf.deepLinked) {
      loadPerf.deepLinked = true;
      loadModelIntoCalc(decodeURIComponent(m[1]));
      $("calculator").scrollIntoView({ block: "start" });
    }
  }
  async function loadSys() {
    try {
      const r = await fetch("/api/system");
      if (r.ok) sys = await r.json();
    } catch (e) {
    }
    renderHealth();
    applySystemToCalc();
  }
  var MANUAL_KEY = "llmhub-setup-manual";
  var manual = () => {
    try {
      return JSON.parse(localStorage.getItem(MANUAL_KEY) || "{}");
    } catch {
      return {};
    }
  };
  function setManual(id, v) {
    const m = manual();
    m[id] = v;
    try {
      localStorage.setItem(MANUAL_KEY, JSON.stringify(m));
    } catch {
    }
  }
  var RAG_CMD = "node <repo>\\tools\\bionic-rag\\bionic-rag.js serve --root <your project>";
  async function loadSetup() {
    let s;
    try {
      s = await (await fetch("/api/setup-status")).json();
    } catch {
      return;
    }
    const man = manual();
    const loaded = s.models && s.models.loaded || [];
    const tuned = loaded.some((i) => i.config.flash_attention !== false && (i.config.parallel == null || i.config.parallel <= 1));
    const beat = s.rag && s.rag.heartbeat && s.rag.heartbeat.lastSeen ? new Date(s.rag.heartbeat.lastSeen) : null;
    const ragSeen = !!beat && Date.now() - beat.getTime() < 14 * 864e5;
    const last = s.qa && s.qa.last;
    const qaPass = last && last.summary && last.summary.total ? last.summary.passed / last.summary.total >= 0.75 : false;
    const steps = [
      {
        id: "logs",
        done: s.logs.found,
        title: "Bionic logs found",
        ok: `Reading ${s.logs.days} day${s.logs.days === 1 ? "" : "s"} of logs from ${s.logs.root}`,
        todo: "Using the bundled sample logs. Run a chat in Bionic once so it writes logs to ~/.lmstudio/apps/bionic/server-logs.",
        href: "/dashboard.html",
        cta: "Open dashboard"
      },
      {
        id: "api",
        done: s.lms.reachable,
        title: "Local Model API is on",
        ok: `Connected to ${s.lms.url}`,
        todo: "In Bionic open Settings \u2192 Local Model API and turn on Local API server (default http://localhost:1235). Set a different URL in the control panel.",
        href: "/control.html",
        cta: "Connection help"
      },
      {
        id: "loaded",
        done: loaded.length > 0,
        title: "A chat model is loaded",
        ok: loaded.map((i) => i.key).join(", "),
        todo: "Load a model in Bionic, or from the control panel.",
        href: "/control.html",
        cta: "Control panel"
      },
      {
        id: "tuned",
        done: tuned,
        title: "Load settings tuned",
        ok: "Flash attention on and 1 parallel slot.",
        todo: loaded.length ? "Your loaded model uses several parallel slots or no flash attention \u2014 apply the recommended settings." : "Load a model first.",
        href: "/control.html?rec=1" + (loaded[0] ? `&model=${encodeURIComponent(loaded[0].key)}` : ""),
        cta: "Apply recommended"
      },
      {
        id: "embed",
        done: s.embedding.available.length > 0,
        title: "Embedding model available",
        ok: s.embedding.available.join(", "),
        todo: "bionic-rag needs an embedding model for semantic search (Nomic Embed, ~150 MB).",
        href: "/advisor.html?use=embedding",
        cta: "Download one"
      },
      {
        id: "rag",
        done: ragSeen || s.rag.inMcpJson || !!man.rag,
        manual: true,
        title: "bionic-rag added to Bionic",
        ok: ragSeen ? `Last used ${beat.toLocaleString()}${s.rag.heartbeat.root ? ` on ${s.rag.heartbeat.root}` : ""}` : "Marked as done.",
        todo: `Settings \u2192 MCP \u2192 Custom MCP \u2192 On this computer, command: ${RAG_CMD}`,
        href: "/docs/BIONIC_CONTEXT_AND_RAG_GUIDE.md",
        cta: "Setup guide"
      },
      {
        id: "prompt",
        done: !!man.prompt,
        manual: true,
        title: "Compact system prompt in Bionic",
        ok: "Marked as done.",
        todo: "Paste the ~800-token prompt with context-discipline rules into Bionic\u2019s system prompt.",
        href: "/docs/BIONIC_SYSTEM_PROMPT_COMPACT.md",
        cta: "Open prompt"
      },
      {
        id: "qa",
        done: qaPass,
        title: "First QA run passed",
        ok: last ? `${last.model}: ${last.summary.passed}/${last.summary.total} passed` : "",
        todo: last ? `Last run ${last.model}: ${last.summary.passed}/${last.summary.total} \u2014 aim for \u2265 75%.` : "Run the QA suite once to get a baseline for your model.",
        href: "/qa.html",
        cta: "Run tests"
      }
    ];
    const done = steps.filter((x) => x.done).length;
    $("setupBar").style.width = `${100 * done / steps.length}%`;
    setText("setupText", done === steps.length ? `All ${steps.length} steps done \u2014 you're set up.` : `${done} of ${steps.length} done`);
    $("setupList").innerHTML = steps.map((x) => `
      <li class="setup-step ${x.done ? "is-done" : ""}">
        <span class="setup-check" aria-hidden="true">${x.done ? "\u2713" : ""}</span>
        <div class="setup-body">
          <div class="setup-title">${esc(x.title)}${x.done ? "" : ' <span class="badge">to do</span>'}</div>
          <div class="hcard-sub wrap">${esc(x.done ? x.ok : x.todo)}</div>
        </div>
        <div class="setup-actions">
          ${x.manual ? `<label class="check hcard-sub"><input type="checkbox" data-manual="${x.id}" ${man[x.id] ? "checked" : ""}> done</label>` : ""}
          <a class="btn btn-xs" href="${esc(x.href)}" ${x.href.startsWith("/docs/") ? 'target="_blank"' : ""}>${esc(x.cta)}</a>
        </div>
      </li>`).join("");
    let pref = null;
    try {
      pref = localStorage.getItem("llmhub-setup-hidden");
    } catch {
    }
    setSetupHidden(pref === "1" || pref === null && done === steps.length);
  }
  function setSetupHidden(h) {
    $("setupList").classList.toggle("hidden", h);
    $("setupToggle").textContent = h ? "Show" : "Hide";
    $("setupToggle").setAttribute("aria-expanded", String(!h));
  }
  function renderQuantTable() {
    const tbody = $("quantTable");
    if (!tbody) return;
    const show = ["F16", "Q8_0", "Q6_K", "Q5_K_M", "Q4_K_M", "MXFP4", "IQ4_XS", "Q3_K_M", "IQ3_XXS", "Q2_K", "Q1_0"];
    tbody.innerHTML = QUANTS.filter((q) => show.includes(q.id)).map((q) => {
      const size = 27e9 * q.bpw / 8 / 1024 ** 3;
      return `<tr><td><code>${q.id}</code></td><td class="num">${q.bpw}</td><td class="num">${size.toFixed(1)} GB</td><td>${esc(q.note)}</td></tr>`;
    }).join("");
  }
  var CTX_STEPS = [2048, 4096, 8192, 16384, 32768, 65536, 131072];
  var measuredFor = null;
  var autoMachine = true;
  function fillSelect(id, items, label = (x) => x.name, value = (x) => x.id) {
    const sel = $(id);
    sel.innerHTML = items.map((x) => `<option value="${esc(value(x))}">${esc(label(x))}</option>`).join("");
  }
  function initCalc() {
    const presetOpts = [{ id: "custom", name: "Custom\u2026" }, ...PRESETS];
    fillSelect("cPreset", presetOpts);
    fillSelect("cQuant", QUANTS, (q) => `${q.id} (${q.bpw} bpw)`);
    fillSelect("cKv", KV_TYPES, (k) => k.label);
    fillSelect("cGpu", GPUS);
    fillSelect("cRamType", RAM_TYPES);
    $("cPreset").value = PRESETS[0].id;
    $("cQuant").value = "Q4_K_M";
    $("cKv").value = "f16";
    $("cGpu").value = "rtx5080";
    $("cRamType").value = "ddr5";
    applyPreset(PRESETS[0]);
    $("cPreset").addEventListener("change", () => {
      const p = PRESETS.find((x) => x.id === $("cPreset").value);
      if (p) {
        measuredFor = null;
        applyPreset(p);
      }
    });
    $("cGpu").addEventListener("change", () => {
      autoMachine = false;
      const g = GPUS.find((x) => x.id === $("cGpu").value);
      if (g) $("cVram").value = g.vramGb;
      compute();
    });
    $("calcForm").addEventListener("input", (e) => {
      if (["cParams", "cActive", "cLayers", "cKvHeads", "cHeadDim"].includes(e.target.id)) $("cPreset").value = "custom";
      compute();
    });
    document.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-calc]");
      if (!btn) return;
      loadModelIntoCalc(btn.dataset.calc);
      $("calculator").scrollIntoView({ behavior: "smooth", block: "start" });
    });
    compute();
  }
  var kvFactor = 1;
  function applyPreset(p) {
    $("cParams").value = p.params;
    $("cActive").value = p.active;
    $("cLayers").value = p.layers;
    $("cKvHeads").value = p.kvHeads;
    $("cHeadDim").value = p.headDim;
    $("cQuant").value = p.quant;
    kvFactor = p.kvFactor || 1;
    compute();
  }
  function loadModelIntoCalc(name) {
    const info = parseModelName(name);
    const lname = name.toLowerCase();
    const preset = PRESETS.find((p) => lname.includes(p.id.replace(/-/g, "")) || lname.replace(/[-_.]/g, "").includes(p.id.replace(/[-.]/g, "")));
    if (preset) {
      $("cPreset").value = preset.id;
      applyPreset(preset);
    } else {
      $("cPreset").value = "custom";
      const params = info.params || 7;
      const arch = estimateArch(params);
      $("cParams").value = params;
      $("cActive").value = info.active || params;
      $("cLayers").value = arch.layers;
      $("cKvHeads").value = arch.kvHeads;
      $("cHeadDim").value = arch.headDim;
      kvFactor = 1;
    }
    if (info.quant && QUANTS.some((q) => q.id === info.quant)) $("cQuant").value = info.quant;
    $("cVision").checked = !!(perf && (perf.models || []).find((m) => m.name === name && m.vision)) || info.vision;
    const s = perf && (perf.sessions || []).filter((x) => x.model === name && x.ctx).pop();
    if (s) $("cCtx").value = String(Math.max(11, Math.min(17, Math.round(Math.log2(s.ctx)))));
    measuredFor = name;
    compute();
  }
  function applySystemToCalc() {
    if (!sys || !autoMachine) return;
    const notes = [];
    if (sys.ram && sys.ram.totalMb) {
      $("cRam").value = Math.round(sys.ram.totalMb / 1024);
      notes.push("RAM");
    }
    if (sys.gpu && sys.gpu.memTotalMb) {
      $("cVram").value = Math.round(sys.gpu.memTotalMb / 1024);
      const g = GPUS.find((x) => x.match && x.match.test(sys.gpu.name || ""));
      if (g) $("cGpu").value = g.id;
      notes.push("GPU");
    } else if (sys.gpu === null) {
      $("cGpu").value = "none";
      $("cVram").value = 0;
    }
    setText("cAuto", notes.length ? `(${notes.join(" + ")} detected)` : "");
    compute();
  }
  function applyMeasured() {
    if (!perf) return;
    if (!measuredFor && perf.models && perf.models.length) {
      const preset = $("cPreset").value;
      const m = perf.models.find((x) => x.name && x.name.toLowerCase().replace(/[-_.]/g, "").includes(preset.replace(/[-.]/g, "")));
      if (m) measuredFor = m.name;
    }
    compute();
  }
  function compute() {
    const ctx = CTX_STEPS[Number($("cCtx").value) - 11] || 32768;
    setText("cCtxLabel", ctx.toLocaleString());
    const gpu = GPUS.find((g) => g.id === $("cGpu").value) || GPUS[0];
    const ramType = RAM_TYPES.find((r2) => r2.id === $("cRamType").value) || RAM_TYPES[0];
    const kv = KV_TYPES.find((k) => k.id === $("cKv").value) || KV_TYPES[0];
    const quant = $("cQuant").value;
    const r = estimate({
      params: $("cParams").value,
      active: $("cActive").value,
      bpw: bpwOf(quant),
      ctx,
      layers: $("cLayers").value,
      kvHeads: $("cKvHeads").value,
      headDim: $("cHeadDim").value,
      kvBytes: kv.bytes,
      kvFactor,
      vision: $("cVision").checked,
      vramGb: $("cVram").value,
      ramGb: $("cRam").value,
      gpuBw: Number($("cVram").value) > 0 ? gpu.bw : 0,
      ramBw: ramType.bw
    });
    const v = $("cVerdict");
    v.dataset.level = r.verdict.level;
    v.textContent = r.verdict.text;
    setText("oW", gb(r.weightsGb));
    setText("oKv", gb(r.kvGb, 2));
    setText("oTotal", gb(r.totalGb));
    setText("oGpu", `${r.offloadPct}%`);
    setText("oTps", r.genTps ? `~${r.genTps < 10 ? r.genTps.toFixed(1) : Math.round(r.genTps)} tok/s` : "\u2013");
    const m = measuredFor && perf ? (perf.models || []).find((x) => x.name === measuredFor) : null;
    setText("oMeasured", m && m.genTps != null ? `${m.genTps.toFixed(1)} tok/s` : "\u2013");
    $("oMeasured").title = m ? m.name : 'Pick a model in "Your models" to compare';
    const vram = Math.max(0, Number($("cVram").value) - 0.8);
    const scale = Math.max(r.totalGb, vram, 1);
    $("segW").style.width = `${100 * r.weightsGb / scale}%`;
    $("segKv").style.width = `${100 * r.kvGb / scale}%`;
    $("segO").style.width = `${100 * r.overheadGb / scale}%`;
    const mark = $("vramMark");
    mark.style.left = `${100 * vram / scale}%`;
    mark.style.display = vram > 0 ? "" : "none";
    const tips = [];
    if (!r.fitsVram && kv.id === "f16" && r.kvGb > 1) tips.push(`Set KV cache to <code>Q8_0</code> \u2192 saves ~${(r.kvGb / 2).toFixed(1)} GB.`);
    if (!r.fitsVram && ctx > 32768) tips.push(`Drop context to 32k \u2192 KV cache ${(r.kvGb * 32768 / ctx).toFixed(1)} GB instead of ${r.kvGb.toFixed(1)} GB.`);
    if (!r.fitsVram && ["Q8_0", "Q6_K", "Q5_K_M", "F16", "BF16"].includes(quant)) tips.push("Try <code>Q4_K_M</code> \u2014 usually little quality loss and much smaller.");
    const active = Number($("cActive").value), params = Number($("cParams").value);
    if (active < params * 0.5) tips.push("MoE model: only the active experts are read per token, so it stays fast even when partly in RAM.");
    if (r.fitsVram && r.totalGb < vram * 0.6) tips.push("Plenty of VRAM left \u2014 you could use a higher quant (Q5/Q6) or a bigger model.");
    $("cTips").innerHTML = tips.map((t) => `<li>${t}</li>`).join("");
  }
  document.addEventListener("DOMContentLoaded", () => {
    const themeToggle = $("themeToggle");
    setIconElements(themeToggle);
    applyTheme(document.documentElement.getAttribute("data-theme") || "dark");
    if (themeToggle) themeToggle.addEventListener("click", toggleTheme);
    renderQuantTable();
    initCalc();
    loadSetup();
    $("setupToggle").addEventListener("click", () => {
      const h = !$("setupList").classList.contains("hidden");
      try {
        localStorage.setItem("llmhub-setup-hidden", h ? "1" : "0");
      } catch {
      }
      setSetupHidden(h);
    });
    document.addEventListener("change", (e) => {
      const c = e.target.closest("[data-manual]");
      if (c) {
        setManual(c.dataset.manual, c.checked);
        loadSetup();
      }
    });
    loadPerf();
    loadSys();
    setInterval(loadSys, 1e4);
    setInterval(loadPerf, 6e4);
  });
})();
