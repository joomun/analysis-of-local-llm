(() => {
  // src/client/api.js
  async function getDates() {
    const resp = await fetch("/api/dates");
    if (!resp.ok) throw new Error(`Failed to load dates: ${resp.status}`);
    return resp.json();
  }
  async function getPerformanceData(date = null) {
    const url = "/api/performance-data" + (date ? `?date=${encodeURIComponent(date)}` : "");
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`Failed to load performance data: ${resp.status}`);
    return resp.json();
  }

  // src/client/charts/historical.js
  var genChart = null;
  var promptChart = null;
  var colors = [
    "#1f77b4",
    "#ff7f0e",
    "#2ca02c",
    "#d62728",
    "#9467bd",
    "#8c564b",
    "#e377c2",
    "#7f7f7f",
    "#bcbd22",
    "#17becf"
  ];
  function initHistoricalCharts(models) {
    if (genChart && promptChart) return;
    if (typeof Chart === "undefined") return;
    const labels = models.map((m) => m.name);
    const colorMap = {};
    models.forEach((m, i) => {
      colorMap[m.name] = colors[i % colors.length];
    });
    const ctxGen = document.getElementById("genChart");
    const ctxPrompt = document.getElementById("promptChart");
    if (!ctxGen || !ctxPrompt) return;
    genChart = new Chart(ctxGen, {
      type: "bar",
      data: {
        labels,
        datasets: [{
          label: "Tokens per second",
          data: models.map((m) => m.genTps ?? 0),
          backgroundColor: labels.map((l) => colorMap[l]),
          borderColor: labels.map((l) => colorMap[l]),
          borderWidth: 1
        }]
      },
      options: { responsive: true, maintainAspectRatio: false }
    });
    promptChart = new Chart(ctxPrompt, {
      type: "bar",
      data: {
        labels,
        datasets: [{
          label: "Tokens per second",
          data: models.map((m) => m.promptTps ?? 0),
          backgroundColor: labels.map((l) => colorMap[l]),
          borderColor: labels.map((l) => colorMap[l]),
          borderWidth: 1
        }]
      },
      options: { responsive: true, maintainAspectRatio: false }
    });
  }
  function updateHistoricalCharts(models) {
    if (!genChart || !promptChart) return;
    const labels = models.map((m) => m.name);
    const colorMap = {};
    models.forEach((m, i) => {
      colorMap[m.name] = colors[i % colors.length];
    });
    genChart.data.labels = labels;
    genChart.data.datasets[0].data = models.map((m) => m.genTps ?? 0);
    genChart.data.datasets[0].backgroundColor = labels.map((l) => colorMap[l]);
    genChart.update();
    promptChart.data.labels = labels;
    promptChart.data.datasets[0].data = models.map((m) => m.promptTps ?? 0);
    promptChart.data.datasets[0].backgroundColor = labels.map((l) => colorMap[l]);
    promptChart.update();
  }

  // src/client/utils/theme-colors.js
  function themeColor(varName, fallback = "#5eead4") {
    try {
      const v = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
      return v || fallback;
    } catch (e) {
      return fallback;
    }
  }
  function withAlpha(color, alpha) {
    const m = /^#([0-9a-f]{6})$/i.exec(color);
    if (!m) return color;
    const n = parseInt(m[1], 16);
    return `rgba(${n >> 16 & 255}, ${n >> 8 & 255}, ${n & 255}, ${alpha})`;
  }

  // src/client/charts/live.js
  var MAX_SAMPLES = 240;
  var liveChart = null;
  var eventSource = null;
  var paused = false;
  var listeners = /* @__PURE__ */ new Map();
  var liveData = { labels: [], tps: [], prompt: [] };
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && liveChart) liveChart.update("none");
  });
  function setText(id, val) {
    const el3 = document.getElementById(id);
    if (el3) el3.textContent = val;
  }
  function fmtTps(v) {
    if (v === null || v === void 0) return "\u2014";
    const n = Number(v);
    return Number.isFinite(n) ? n.toFixed(2) : "\u2014";
  }
  function fmtCtx(used, limit) {
    if (used === null || used === void 0) return "\u2014";
    if (!limit) return Number(used).toLocaleString();
    return `${Math.round(100 * used / limit)}%`;
  }
  function onLive(event, fn) {
    if (!listeners.has(event)) listeners.set(event, /* @__PURE__ */ new Set());
    listeners.get(event).add(fn);
  }
  function emit(event, data) {
    const set = listeners.get(event);
    if (set) for (const fn of set) {
      try {
        fn(data);
      } catch (e) {
        console.error(e);
      }
    }
  }
  function initLiveChart() {
    const ctx = document.getElementById("liveChart");
    if (!ctx || typeof Chart === "undefined" || liveChart) return;
    liveChart = new Chart(ctx, {
      type: "line",
      data: {
        labels: liveData.labels,
        datasets: [
          { label: "Generation tok/s", data: liveData.tps, borderColor: themeColor("--accent"), backgroundColor: "transparent", tension: 0.25, pointRadius: 2, spanGaps: true, yAxisID: "y" },
          { label: "Prompt tok/s", data: liveData.prompt, borderColor: themeColor("--accent-2"), backgroundColor: "transparent", tension: 0.25, pointRadius: 2, spanGaps: true, yAxisID: "y1" }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        interaction: { mode: "index", intersect: false },
        scales: {
          y: { beginAtZero: true, title: { display: true, text: "gen tok/s" } },
          y1: { beginAtZero: true, position: "right", grid: { drawOnChartArea: false }, title: { display: true, text: "prompt tok/s" } }
        }
      }
    });
  }
  function retheme() {
    if (!liveChart) return;
    liveChart.data.datasets[0].borderColor = themeColor("--accent");
    liveChart.data.datasets[1].borderColor = themeColor("--accent-2");
    liveChart.update("none");
  }
  function addSample(s) {
    const t = s.ts ? new Date(String(s.ts).replace(" ", "T")) : /* @__PURE__ */ new Date();
    liveData.labels.push(Number.isNaN(t.getTime()) ? "" : t.toLocaleTimeString());
    liveData.tps.push(s.tps ?? null);
    liveData.prompt.push(s.promptTps ?? null);
    if (liveData.labels.length > MAX_SAMPLES) {
      liveData.labels.shift();
      liveData.tps.shift();
      liveData.prompt.shift();
    }
  }
  function showSample(s) {
    if (s.tps !== null && s.tps !== void 0 && Number.isFinite(Number(s.tps))) setText("liveCurrent", fmtTps(s.tps));
    if (s.promptTps !== null && s.promptTps !== void 0 && Number.isFinite(Number(s.promptTps))) setText("livePrompt", fmtTps(s.promptTps));
    if (s.model) setText("liveModel", s.model);
    if (s.ctxTokens !== null && s.ctxTokens !== void 0) {
      setText("liveCtx", fmtCtx(s.ctxTokens, s.ctxLimit));
      const el3 = document.getElementById("liveCtx");
      if (el3) el3.title = `${Number(s.ctxTokens).toLocaleString()} of ${s.ctxLimit ? Number(s.ctxLimit).toLocaleString() : "?"} tokens`;
    }
    if (s.ts) setText("liveLast", String(s.ts).slice(11));
  }
  function setBadge(state) {
    const badge = document.getElementById("liveBadge");
    if (!badge) return;
    badge.classList.toggle("is-paused", state === "paused");
    badge.classList.toggle("is-error", state === "error");
    setText("liveBadgeText", state === "paused" ? "PAUSED" : state === "error" ? "RECONNECTING" : "LIVE");
  }
  function connectLive() {
    if (eventSource) return;
    eventSource = new EventSource("/api/live");
    setBadge("live");
    eventSource.addEventListener("open", () => setBadge(paused ? "paused" : "live"));
    eventSource.addEventListener("error", () => setBadge("error"));
    eventSource.addEventListener("init", (e) => {
      const data = JSON.parse(e.data);
      setText("liveFile", data.file ? String(data.file).split(/[\\/]/).pop() : "\u2014");
      const fileEl = document.getElementById("liveFile");
      if (fileEl) fileEl.title = data.file || "";
      liveData.labels.length = 0;
      liveData.tps.length = 0;
      liveData.prompt.length = 0;
      const history = Array.isArray(data.history) ? data.history : [];
      history.forEach(addSample);
      for (const s of history) showSample(s);
      if (!history.length && data.model) setText("liveModel", data.model);
      if (liveChart) liveChart.update("none");
    });
    eventSource.addEventListener("sample", (e) => {
      if (paused) return;
      const s = JSON.parse(e.data);
      addSample(s);
      showSample(s);
      if (liveChart && !document.hidden) liveChart.update("none");
      emit("sample", s);
    });
    eventSource.addEventListener("model", (e) => {
      const m = JSON.parse(e.data);
      setText("liveModel", m.model || "\u2014");
    });
    eventSource.addEventListener("meta", (e) => {
      const d = JSON.parse(e.data);
      setText("liveFile", d.file ? String(d.file).split(/[\\/]/).pop() : "\u2014");
    });
    eventSource.addEventListener("events", (e) => emit("events", JSON.parse(e.data)));
    eventSource.addEventListener("system", (e) => emit("system", JSON.parse(e.data)));
  }
  function toggleLive() {
    paused = !paused;
    setBadge(paused ? "paused" : "live");
    setText("liveToggleLabel", paused ? "Resume" : "Pause");
    const btn = document.getElementById("liveToggle");
    if (btn) btn.setAttribute("aria-pressed", String(!paused));
  }

  // src/client/charts/system.js
  var MAX_POINTS = 150;
  var chart = null;
  var latest = null;
  var series = { labels: [], cpu: [], ram: [], llmCpu: [], vram: [] };
  function el(id) {
    return document.getElementById(id);
  }
  function setText2(id, v) {
    const e = el(id);
    if (e) e.textContent = v;
  }
  function gb(mb) {
    return mb === null || mb === void 0 ? null : mb / 1024;
  }
  function fmt1(v) {
    return v === null || v === void 0 || !Number.isFinite(Number(v)) ? "\u2013" : Number(v).toFixed(1);
  }
  function setMeter(id, pct2) {
    const bar = el(id);
    if (!bar) return;
    const p = pct2 === null || pct2 === void 0 ? 0 : Math.max(0, Math.min(100, pct2));
    bar.style.width = `${p}%`;
    bar.classList.toggle("is-warn", p >= 75 && p < 90);
    bar.classList.toggle("is-crit", p >= 90);
    const meter = bar.parentElement;
    if (meter) meter.setAttribute("aria-valuenow", String(Math.round(p)));
  }
  function initSystemChart() {
    const ctx = el("systemChart");
    if (!ctx || typeof Chart === "undefined" || chart) return;
    const line = (label, data, color, dash) => ({
      label,
      data,
      borderColor: color,
      backgroundColor: withAlpha(color, 0.12),
      borderDash: dash || [],
      tension: 0.25,
      pointRadius: 0,
      borderWidth: 2,
      spanGaps: true,
      fill: false
    });
    chart = new Chart(ctx, {
      type: "line",
      data: {
        labels: series.labels,
        datasets: [
          line("CPU %", series.cpu, themeColor("--accent")),
          line("RAM %", series.ram, themeColor("--accent-2")),
          line("LLM process CPU %", series.llmCpu, themeColor("--terminal-yellow"), [4, 4]),
          line("VRAM %", series.vram, themeColor("--accent-3"), [2, 3])
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        interaction: { mode: "index", intersect: false },
        scales: { y: { min: 0, max: 100, ticks: { callback: (v) => `${v}%` } }, x: { ticks: { maxTicksLimit: 8 } } }
      }
    });
  }
  function retheme2() {
    if (!chart) return;
    const c = [themeColor("--accent"), themeColor("--accent-2"), themeColor("--terminal-yellow"), themeColor("--accent-3")];
    chart.data.datasets.forEach((d, i) => {
      d.borderColor = c[i];
      d.backgroundColor = withAlpha(c[i], 0.12);
    });
    chart.update("none");
  }
  function pushPoint(t, p) {
    series.labels.push(new Date(t).toLocaleTimeString());
    series.cpu.push(p.cpu ?? null);
    series.ram.push(p.ramPct ?? null);
    series.llmCpu.push(p.llmCpu ?? null);
    series.vram.push(p.vramPct ?? null);
    if (series.labels.length > MAX_POINTS) Object.values(series).forEach((a) => a.shift());
  }
  function render(snap) {
    latest = snap;
    const { cpu = {}, ram = {}, llm = {}, gpu = null, host = {} } = snap;
    setText2("sysCpu", fmt1(cpu.pct));
    setMeter("sysCpuBar", cpu.pct);
    const busiest = Array.isArray(cpu.cores) && cpu.cores.length ? Math.max(...cpu.cores) : null;
    setText2("sysCpuSub", `${cpu.count || "?"} threads${busiest !== null ? ` \xB7 busiest core ${busiest.toFixed(0)}%` : ""}`);
    setText2("sysRam", fmt1(ram.pct));
    setMeter("sysRamBar", ram.pct);
    setText2("sysRamSub", ram.usedMb ? `${gb(ram.usedMb).toFixed(1)} / ${gb(ram.totalMb).toFixed(1)} GB \xB7 ${gb(ram.freeMb).toFixed(1)} GB free` : "\u2014");
    const llmGb = gb(llm.rssMb);
    setText2("sysLlm", llmGb === null ? "\u2013" : llmGb.toFixed(1));
    setMeter("sysLlmBar", llm.rssMb && ram.totalMb ? 100 * llm.rssMb / ram.totalMb : 0);
    const n = Array.isArray(llm.processes) ? llm.processes.length : 0;
    setText2("sysLlmSub", n ? `${n} process${n === 1 ? "" : "es"}${llm.cpuPct !== null && llm.cpuPct !== void 0 ? ` \xB7 ${llm.cpuPct.toFixed(0)}% CPU` : ""}` : "no LM Studio / Bionic process found");
    if (gpu && gpu.memTotalMb) {
      const vram = 100 * gpu.memUsedMb / gpu.memTotalMb;
      setText2("sysGpu", fmt1(vram));
      setMeter("sysGpuBar", vram);
      const bits = [gpu.name, `${gb(gpu.memUsedMb).toFixed(1)}/${gb(gpu.memTotalMb).toFixed(1)} GB`];
      if (gpu.utilPct !== null) bits.push(`${gpu.utilPct}% util`);
      if (gpu.tempC !== null) bits.push(`${gpu.tempC}\xB0C`);
      if (gpu.powerW != null) bits.push(`${Math.round(gpu.powerW)} W`);
      setText2("sysGpuSub", bits.join(" \xB7 "));
      const sub = el("sysGpuSub");
      if (sub) sub.title = bits.join(" \xB7 ");
    } else {
      setText2("sysGpu", "\u2013");
      setMeter("sysGpuBar", 0);
      setText2("sysGpuSub", "no NVIDIA GPU detected (nvidia-smi)");
    }
    setText2("systemHint", `${host.hostname || "host"} \xB7 ${host.platform || ""} \xB7 updated ${new Date(snap.at || Date.now()).toLocaleTimeString()}`);
    renderProcesses(llm.processes || []);
  }
  function renderProcesses(procs) {
    const tbody = el("procTableBody");
    if (!tbody) return;
    tbody.innerHTML = "";
    if (!procs.length) {
      tbody.innerHTML = '<tr><td colspan="4">No LM Studio / Bionic / llama.cpp process found. Set <code>LLM_PROCESS_MATCH</code> to match your process names.</td></tr>';
      return;
    }
    const frag = document.createDocumentFragment();
    for (const p of procs) {
      const tr = document.createElement("tr");
      const name = document.createElement("td");
      const span = document.createElement("span");
      span.className = "model-name";
      span.textContent = p.name;
      span.title = p.name;
      name.appendChild(span);
      tr.appendChild(name);
      [String(p.pid), p.rssMb >= 1024 ? `${(p.rssMb / 1024).toFixed(2)} GB` : `${p.rssMb} MB`, p.cpuPct === null || p.cpuPct === void 0 ? "\u2014" : `${p.cpuPct.toFixed(1)}%`].forEach((t) => {
        const td = document.createElement("td");
        td.className = "num";
        td.textContent = t;
        tr.appendChild(td);
      });
      frag.appendChild(tr);
    }
    tbody.appendChild(frag);
  }
  function onSystemSample(snap) {
    if (!snap) return;
    const last = snap.history && snap.history.length ? snap.history[snap.history.length - 1] : null;
    pushPoint(Date.now(), last || {
      cpu: snap.cpu ? snap.cpu.pct : null,
      ramPct: snap.ram ? snap.ram.pct : null,
      llmCpu: snap.llm ? snap.llm.cpuPct : null,
      vramPct: snap.gpu && snap.gpu.memTotalMb ? 100 * snap.gpu.memUsedMb / snap.gpu.memTotalMb : null
    });
    render(snap);
    if (chart && !document.hidden) chart.update("none");
  }
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && chart) chart.update("none");
  });
  async function loadSystem() {
    try {
      const resp = await fetch("/api/system");
      if (!resp.ok) return;
      const snap = await resp.json();
      if (Array.isArray(snap.history)) {
        series.labels.length = 0;
        series.cpu.length = 0;
        series.ram.length = 0;
        series.llmCpu.length = 0;
        series.vram.length = 0;
        snap.history.forEach((h) => pushPoint(h.t, h));
      }
      render(snap);
      if (chart) chart.update("none");
    } catch (e) {
      console.warn("System info unavailable:", e.message);
    }
  }
  function getLatestSystem() {
    return latest;
  }

  // src/client/charts/context.js
  var chart2 = null;
  function el2(id) {
    return document.getElementById(id);
  }
  function setText3(id, v) {
    const e = el2(id);
    if (e) e.textContent = v;
  }
  function num(v) {
    return v === null || v === void 0 ? "\u2013" : Number(v).toLocaleString();
  }
  function pct(v, d = 0) {
    return v === null || v === void 0 ? "\u2013" : `${(v * 100).toFixed(d)}%`;
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
  }
  function level(e, cls) {
    if (!e) return;
    e.classList.remove("is-warn", "is-crit", "is-good");
    if (cls) e.classList.add(cls);
  }
  function initContextChart() {
    const ctx = el2("contextChart");
    if (!ctx || typeof Chart === "undefined" || chart2) return;
    chart2 = new Chart(ctx, {
      data: {
        labels: [],
        datasets: [
          { type: "bar", label: "Prompt tokens re-processed", data: [], stack: "ctx", backgroundColor: withAlpha(themeColor("--accent-2"), 0.75) },
          { type: "bar", label: "Prompt tokens from cache", data: [], stack: "ctx", backgroundColor: withAlpha(themeColor("--accent"), 0.55) },
          { type: "bar", label: "Generated tokens", data: [], stack: "ctx", backgroundColor: withAlpha(themeColor("--accent-3"), 0.7) },
          { type: "line", label: "Context limit", data: [], borderColor: themeColor("--terminal-red"), borderDash: [6, 4], pointRadius: 0, borderWidth: 2, stepped: true }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        interaction: { mode: "index", intersect: false },
        scales: { x: { stacked: true, ticks: { maxTicksLimit: 10 } }, y: { stacked: true, beginAtZero: true, title: { display: true, text: "tokens in context" } } },
        plugins: {
          tooltip: {
            callbacks: {
              afterTitle: (items) => {
                const row = chart2 && chart2.$rows ? chart2.$rows[items[0].dataIndex] : null;
                if (!row) return "";
                const p = row.limit ? ` \xB7 ${Math.round(100 * row.used / row.limit)}% full` : "";
                return `${row.model || ""}${p}${row.messages ? ` \xB7 ${row.messages} msgs` : ""}`;
              }
            }
          }
        }
      }
    });
  }
  function retheme3() {
    if (!chart2) return;
    const d = chart2.data.datasets;
    d[0].backgroundColor = withAlpha(themeColor("--accent-2"), 0.75);
    d[1].backgroundColor = withAlpha(themeColor("--accent"), 0.55);
    d[2].backgroundColor = withAlpha(themeColor("--accent-3"), 0.7);
    d[3].borderColor = themeColor("--terminal-red");
    chart2.update("none");
  }
  function updateContext(context, models, system) {
    const c = context || {};
    setText3("ctxLimit", num(c.limit));
    setText3("ctxAvg", num(c.avgUsed));
    setText3("ctxAvgPct", c.avgPct !== null && c.avgPct !== void 0 ? `${pct(c.avgPct)} of limit on average` : "\u2014");
    setText3("ctxPeak", num(c.peakUsed));
    setText3("ctxPeakPct", c.peakPct !== null && c.peakPct !== void 0 ? `${pct(c.peakPct)} of limit at peak` : "\u2014");
    level(el2("ctxPeak"), c.peakPct >= 0.95 ? "is-crit" : c.peakPct >= 0.8 ? "is-warn" : null);
    setText3("ctxNear", c.nearLimit ?? "\u2013");
    level(el2("ctxNear"), c.nearLimit > 0 ? "is-warn" : c.samples ? "is-good" : null);
    setText3("ctxReuse", pct(c.cacheReusePct));
    level(el2("ctxReuse"), c.cacheReusePct === null || c.cacheReusePct === void 0 ? null : c.cacheReusePct >= 0.6 ? "is-good" : c.cacheReusePct < 0.3 ? "is-warn" : null);
    setText3("ctxMsgs", c.avgMessages ?? "\u2013");
    setText3("ctxMsgsMax", c.maxMessages ? `max ${c.maxMessages} in one request` : "\u2014");
    setText3("contextHint", c.samples ? `${c.samples} requests with context data` : "no context data in this scope");
    const rows = Array.isArray(c.timeline) ? c.timeline : [];
    if (chart2) {
      chart2.$rows = rows;
      chart2.data.labels = rows.map((r) => r.ts ? String(r.ts).slice(5, 16) : "");
      const promptTotal = (r) => Math.max(0, (r.used || 0) - (r.genTokens || 0));
      chart2.data.datasets[0].data = rows.map((r) => Math.min(promptTotal(r), r.promptTokens || 0));
      chart2.data.datasets[1].data = rows.map((r) => Math.max(0, promptTotal(r) - (r.promptTokens || 0)));
      chart2.data.datasets[2].data = rows.map((r) => r.genTokens || 0);
      chart2.data.datasets[3].data = rows.map((r) => r.limit || null);
      chart2.update("none");
    }
    renderAdvice(buildAdvice(c, models || [], system));
  }
  function buildAdvice(c, models, system) {
    const tips = [];
    if (c.peakPct >= 0.95 || c.nearLimit > 0) {
      tips.push({ level: c.peakPct >= 0.95 ? "crit" : "warn", html: `${c.nearLimit} request${c.nearLimit === 1 ? "" : "s"} filled \u226580% of the context window (peak ${pct(c.peakPct)}). Older turns get dropped or the request fails \u2014 use the <code>bionic-rag</code> MCP search tool instead of reading whole files, and start a new chat per task.` });
    }
    const full = models.filter((m) => m.context && m.context.peakPct >= 0.95).map((m) => esc(m.name));
    if (full.length) tips.push({ level: "warn", html: `Hit the context limit: <code>${full.join("</code>, <code>")}</code>. Raise its context length in LM Studio only if RAM/VRAM allows, otherwise retrieve less per turn.` });
    if (c.cacheReusePct !== null && c.cacheReusePct !== void 0) {
      if (c.cacheReusePct < 0.3) tips.push({ level: "warn", html: `Only ${pct(c.cacheReusePct)} of prompt tokens come from the prompt cache. Keep the system prompt and tool list identical between turns and append new content at the end so llama.cpp can reuse the prefix.` });
      else if (c.cacheReusePct >= 0.6) tips.push({ level: "good", html: `Prompt cache is working: ${pct(c.cacheReusePct)} of prompt tokens are reused, so only new content is re-processed.` });
    }
    if (c.avgMessages >= 25) tips.push({ level: "info", html: `Conversations average ${c.avgMessages} messages per request (max ${c.maxMessages}). Long agent loops resend every tool output \u2014 summarise or restart after each finished sub-task.` });
    if (system && system.ram && system.ram.pct >= 85) tips.push({ level: "crit", html: `RAM is at ${system.ram.pct.toFixed(0)}%. The OS will start paging and tok/s will collapse \u2014 lower context length, use a smaller quant (Q4_K_M \u2192 Q3_K_M / IQ3), or enable KV-cache quantization (Q8_0).` });
    if (system && system.gpu && system.gpu.memTotalMb && system.gpu.memUsedMb / system.gpu.memTotalMb >= 0.92) tips.push({ level: "warn", html: "VRAM is almost full: layers or KV cache spill into system RAM. Reduce GPU offload slightly or shrink the context." });
    if (system && system.cpu && system.cpu.pct >= 90) tips.push({ level: "warn", html: `CPU at ${system.cpu.pct.toFixed(0)}%: the model is CPU-bound. Leave 1\u20132 threads free in LM Studio's CPU thread setting so the UI and tools stay responsive.` });
    if (!tips.length) tips.push({ level: "good", html: c.samples ? "Context use and resources look healthy for this scope." : "No context data yet \u2014 run a request through Bionic." });
    return tips;
  }
  function renderAdvice(tips) {
    const list = el2("adviceList");
    if (!list) return;
    list.innerHTML = "";
    for (const t of tips) {
      const li = document.createElement("li");
      if (t.level !== "info") li.className = `is-${t.level}`;
      li.innerHTML = t.html;
      list.appendChild(li);
    }
  }

  // src/client/utils/formatting.js
  var fmt = (v, digits = 2, suffix = "") => {
    return v === null || v === void 0 ? "\u2014" : Number(v).toFixed(digits) + suffix;
  };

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

  // src/client/ui/status.js
  function setConnectionState(state) {
    const connStatus2 = document.getElementById("connStatus");
    const statusText2 = document.getElementById("statusText");
    if (!connStatus2 || !statusText2) return;
    connStatus2.classList.remove("online", "busy", "offline");
    if (state === "online") {
      connStatus2.classList.add("online");
      statusText2.textContent = "online";
    }
    if (state === "busy") {
      connStatus2.classList.add("busy");
      statusText2.textContent = "busy";
    }
    if (state === "offline") {
      connStatus2.classList.add("offline");
      statusText2.textContent = "offline";
    }
  }

  // src/client/app.js
  var refreshBtn = document.getElementById("refreshBtn");
  var autoRefreshToggle = document.getElementById("autoRefreshToggle");
  var autoRefreshLabel = document.getElementById("autoRefreshLabel");
  var themeToggle = document.getElementById("themeToggle");
  setIconElements(themeToggle);
  var themeLabel2 = document.getElementById("themeLabel");
  var lastUpdatedEl = document.getElementById("lastUpdated");
  var loadingEl = document.getElementById("loading");
  var errorEl = document.getElementById("error");
  var errorMessageEl = document.getElementById("errorMessage");
  var connStatus = document.getElementById("connStatus");
  var statusText = document.getElementById("statusText");
  var dateFilterEl = document.getElementById("dateFilter");
  var liveToggleBtn = document.getElementById("liveToggle");
  var liveToggleLabel = document.getElementById("liveToggleLabel");
  var isAutoRefreshing = false;
  var autoRefreshInterval = null;
  var lastModels = [];
  var lastContext = null;
  var AUTO_REFRESH_MS = 5e3;
  function showLoading(show) {
    if (!loadingEl) return;
    loadingEl.classList.toggle("hidden", !show);
  }
  function hideError() {
    if (errorEl) errorEl.classList.add("hidden");
  }
  function showError(message) {
    if (errorMessageEl) {
      errorMessageEl.textContent = message;
    }
    if (errorEl) {
      errorEl.classList.remove("hidden");
    }
    clearTimeout(showError._timer);
    showError._timer = setTimeout(() => {
      if (errorEl) errorEl.classList.add("hidden");
    }, 6e3);
  }
  async function fetchData({ loading = true } = {}) {
    const date = dateFilterEl ? dateFilterEl.value : "";
    setConnectionState("busy");
    hideError();
    if (loading) showLoading(true);
    try {
      const data = await getPerformanceData(date || null);
      updateDashboard(data);
      setConnectionState("online");
    } catch (err) {
      console.error("Fetch error:", err);
      showError(`Failed to fetch data: ${err.message}`);
      setConnectionState("offline");
    }
    if (loading) showLoading(false);
  }
  function updateDashboard(data) {
    const now = /* @__PURE__ */ new Date();
    if (lastUpdatedEl) lastUpdatedEl.textContent = `updated ${now.toLocaleTimeString()}`;
    lastModels = Array.isArray(data.models) ? data.models : [];
    const overall = data.overall || {};
    const stats = data.stats || {};
    const health = data.health || {};
    const setNum = (id, val) => {
      const el3 = document.getElementById(id);
      if (el3) el3.textContent = val == null ? "N/A" : Number(val).toFixed(2);
    };
    setNum("overallGen", overall.genTps);
    setNum("overallPrompt", overall.promptTps);
    const setText4 = (id, val) => {
      const el3 = document.getElementById(id);
      if (el3) el3.textContent = val == null ? "0" : val;
    };
    setText4("totalTasks", stats.totalTasks);
    setText4("totalGenTokens", stats.totalGenTokens);
    setText4("modelsDetected", stats.modelsDetected);
    setText4("warnCount", health.warnings);
    setText4("errCount", health.errors);
    const scope = data.scope === "all" || !data.scope ? "all dates" : data.scope;
    const scopeHintEl = document.getElementById("scopeHint");
    if (scopeHintEl) scopeHintEl.textContent = scope;
    const rootEl = document.getElementById("sourceRoot");
    if (rootEl) rootEl.textContent = data.logRoot || "\u2014";
    const fileCountEl = document.getElementById("sourceFileCount");
    if (fileCountEl) fileCountEl.textContent = `${stats.totalLogFiles || 0}`;
    const rangeEl = document.getElementById("sourceRange");
    if (rangeEl) {
      rangeEl.textContent = stats.dateRange && stats.dateRange.from ? `${stats.dateRange.from} \u2192 ${stats.dateRange.to}` : "\u2014";
    }
    updateSourceFiles(stats.files || []);
    const modelCountEl = document.getElementById("modelCount");
    if (modelCountEl) modelCountEl.textContent = `${lastModels.length} model${lastModels.length === 1 ? "" : "s"}`;
    updateModelTable(lastModels);
    initHistoricalCharts(lastModels);
    updateHistoricalCharts(lastModels);
    updateSessionTable(Array.isArray(data.sessions) ? data.sessions : []);
    updateEvents(health.recent || [], health.warnings || 0, health.errors || 0);
    lastContext = data.context || null;
    updateContext(lastContext, lastModels, getLatestSystem());
  }
  function updateSourceFiles(files) {
    const list = document.getElementById("sourceFiles");
    if (!list) return;
    list.innerHTML = "";
    if (!files.length) {
      const li = document.createElement("li");
      li.className = "empty";
      li.textContent = "No log files found for this scope";
      list.appendChild(li);
      return;
    }
    const frag = document.createDocumentFragment();
    files.forEach((f) => {
      const li = document.createElement("li");
      const name = document.createElement("span");
      name.className = "file-name";
      name.textContent = f.name;
      name.title = f.name;
      const count = document.createElement("span");
      count.className = "file-count";
      const n = f.tasks || 0;
      count.textContent = `${n} task${n === 1 ? "" : "s"}`;
      li.append(name, count);
      frag.appendChild(li);
    });
    list.appendChild(frag);
  }
  function updateModelTable(models) {
    const tbody = document.getElementById("modelTableBody");
    if (!tbody) return;
    tbody.innerHTML = "";
    if (!models || !models.length) {
      tbody.innerHTML = '<tr><td colspan="10">No model data available</td></tr>';
      return;
    }
    const sorted = [...models].sort((a, b) => (b.genTps ?? 0) - (a.genTps ?? 0));
    const frag = document.createDocumentFragment();
    sorted.forEach((m) => {
      const row = document.createElement("tr");
      const nameCell = document.createElement("td");
      const nameSpan = document.createElement("span");
      nameSpan.className = "model-name";
      nameSpan.textContent = m.name;
      nameSpan.title = m.name;
      nameCell.appendChild(nameSpan);
      row.appendChild(nameCell);
      const cells = [fmt(m.genTps), fmt(m.promptTps), String(m.tasks || 0), m.genTokens ? m.genTokens.toLocaleString() : "\u2014", m.draft ? `${(m.draft.acceptance * 100).toFixed(0)}%` : "\u2014", m.avgLoadSeconds !== null ? `${m.avgLoadSeconds}s` : "\u2014", ctxPeakText(m.context), m.context && m.context.cacheReusePct != null ? `${Math.round(m.context.cacheReusePct * 100)}%` : "\u2014"];
      cells.forEach((text) => {
        const td = document.createElement("td");
        td.className = "num";
        td.textContent = text;
        row.appendChild(td);
      });
      const visionCell = document.createElement("td");
      if (m.vision) {
        const badge = document.createElement("span");
        badge.className = "badge badge-vision";
        badge.textContent = "vision";
        badge.title = "Multimodal projection (mmproj) loaded";
        visionCell.appendChild(badge);
      } else {
        visionCell.textContent = "\u2014";
      }
      ;
      row.appendChild(visionCell);
      frag.appendChild(row);
    });
    tbody.appendChild(frag);
  }
  function ctxPeakText(c) {
    if (!c || c.peakUsed == null) return "\u2014";
    const k = (c.peakUsed / 1e3).toFixed(1) + "k";
    return c.peakPct != null ? `${k} (${Math.round(c.peakPct * 100)}%)` : k;
  }
  function updateSessionTable(sessions) {
    const tbody = document.getElementById("sessionTableBody");
    const countEl = document.getElementById("sessionCount");
    if (!tbody) return;
    tbody.innerHTML = "";
    if (countEl) countEl.textContent = `${sessions.length} session${sessions.length === 1 ? "" : "s"}`;
    if (!sessions || !sessions.length) {
      tbody.innerHTML = '<tr><td colspan="8">No sessions found for this scope</td></tr>';
      return;
    }
    const sorted = [...sessions].reverse();
    const frag = document.createDocumentFragment();
    sorted.forEach((s) => {
      const row = document.createElement("tr");
      const startedCell = document.createElement("td");
      startedCell.className = "mono";
      startedCell.textContent = s.startTs ? String(s.startTs).slice(5) : "\u2014";
      row.appendChild(startedCell);
      const nameCell = document.createElement("td");
      const nameSpan = document.createElement("span");
      nameSpan.className = "model-name";
      nameSpan.textContent = s.model || "\u2014";
      nameSpan.title = s.model || "";
      nameCell.appendChild(nameSpan);
      row.appendChild(nameCell);
      const cells = [s.loadSeconds !== null ? `${s.loadSeconds}s` : "\u2014", s.ctx ? s.ctx.toLocaleString() : "\u2014", s.slots ?? "\u2014", s.threads ?? "\u2014", s.port ?? "\u2014"];
      cells.forEach((text) => {
        const td = document.createElement("td");
        td.className = "num";
        td.textContent = String(text);
        row.appendChild(td);
      });
      const visionCell = document.createElement("td");
      if (s.vision) {
        const badge = document.createElement("span");
        badge.className = "badge badge-vision";
        badge.textContent = "vision";
        visionCell.appendChild(badge);
      } else {
        visionCell.textContent = "\u2014";
      }
      ;
      row.appendChild(visionCell);
      frag.appendChild(row);
    });
    tbody.appendChild(frag);
  }
  function updateEvents(events, warnCount, errCount) {
    const list = document.getElementById("eventsList");
    const hint = document.getElementById("healthHint");
    if (hint) hint.textContent = events.length ? `${warnCount} warning${warnCount === 1 ? "" : "s"} \xB7 ${errCount} error${errCount === 1 ? "" : "s"} \xB7 showing ${events.length}` : "all clear";
    if (!list) {
      return;
    }
    list.innerHTML = "";
    if (!events || !events.length) {
      const empty = document.createElement("div");
      empty.className = "events-empty";
      empty.textContent = "No warnings or errors in this scope";
      list.appendChild(empty);
      return;
    }
    const frag = document.createDocumentFragment();
    events.forEach((e) => {
      const item = document.createElement("div");
      item.className = `event event-${e.level}`;
      const time = document.createElement("span");
      time.className = "event-time";
      time.textContent = e.ts ? String(e.ts).slice(5) : "\u2014";
      const tag = document.createElement("span");
      tag.className = "event-tag";
      tag.textContent = e.level === "error" ? "ERR" : "WARN";
      const msg = document.createElement("span");
      msg.className = "event-msg";
      msg.textContent = e.message || "";
      msg.title = e.message || "";
      item.append(time, tag, msg);
      frag.appendChild(item);
    });
    list.appendChild(frag);
  }
  async function loadDates() {
    if (!dateFilterEl) return;
    try {
      const payload = await getDates();
      const dates = Array.isArray(payload.dates) ? payload.dates : [];
      const current = dateFilterEl.value;
      dateFilterEl.innerHTML = "";
      const all = document.createElement("option");
      all.value = "";
      all.textContent = "All dates";
      dateFilterEl.appendChild(all);
      dates.forEach((d) => {
        const opt = document.createElement("option");
        opt.value = d;
        opt.textContent = d;
        dateFilterEl.appendChild(opt);
      });
      dateFilterEl.value = current;
    } catch (err) {
      console.warn("Could not load dates:", err.message);
    }
  }
  function toggleAutoRefresh() {
    isAutoRefreshing = !isAutoRefreshing;
    if (isAutoRefreshing) {
      autoRefreshToggle.classList.add("is-on");
      autoRefreshToggle.setAttribute("aria-pressed", "true");
      autoRefreshLabel.textContent = "Auto-refresh: on";
      autoRefreshInterval = setInterval(() => {
        if (!document.hidden) fetchData({ loading: false });
      }, AUTO_REFRESH_MS);
    } else {
      autoRefreshToggle.classList.remove("is-on");
      autoRefreshToggle.setAttribute("aria-pressed", "false");
      autoRefreshLabel.textContent = "Auto-refresh: off";
      clearInterval(autoRefreshInterval);
    }
  }
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && isAutoRefreshing) fetchData({ loading: false });
  });
  document.addEventListener("DOMContentLoaded", () => {
    if (refreshBtn) refreshBtn.addEventListener("click", () => fetchData({ loading: true }));
    if (autoRefreshToggle) autoRefreshToggle.addEventListener("click", toggleAutoRefresh);
    if (themeToggle) themeToggle.addEventListener("click", () => {
      toggleTheme();
      retheme();
      retheme2();
      retheme3();
    });
    if (dateFilterEl) dateFilterEl.addEventListener("change", () => fetchData({ loading: true }));
    if (liveToggleBtn) liveToggleBtn.addEventListener("click", toggleLive);
    applyTheme(document.documentElement.getAttribute("data-theme") || "dark");
    initLiveChart();
    initSystemChart();
    initContextChart();
    let lastTps = null;
    const showEff = (snap) => {
      const w = snap && snap.gpu ? snap.gpu.powerW : null;
      const el3 = document.getElementById("liveEff");
      const lab = document.getElementById("liveEffLabel");
      if (!el3) return;
      if (w == null) {
        el3.textContent = "\u2013";
        if (lab) lab.textContent = "efficiency (needs NVIDIA)";
        return;
      }
      if (lab) lab.textContent = `efficiency \xB7 GPU ${Math.round(w)} W`;
      el3.textContent = lastTps != null && w > 0 ? (lastTps / w).toFixed(2) : "\u2013";
    };
    onLive("sample", (s) => {
      if (s.tps != null && Number.isFinite(Number(s.tps))) lastTps = Number(s.tps);
    });
    onLive("system", (snap) => {
      showEff(snap);
      onSystemSample(snap);
      const now = Date.now();
      if (lastContext && (!onLive._t || now - onLive._t > 1e4)) {
        onLive._t = now;
        updateContext(lastContext, lastModels, snap);
      }
    });
    loadSystem();
    loadDates();
    connectLive();
    setConnectionState("busy");
    fetchData({ loading: true });
  });
  window.addEventListener("resize", () => {
    if (genChart) genChart.resize();
    if (promptChart) promptChart.resize();
  });
})();
