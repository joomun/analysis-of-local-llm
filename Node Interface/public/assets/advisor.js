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
    const kvFactor = Number(i.kvFactor) || 1;
    const vramGb = Math.max(0, Number(i.vramGb) || 0);
    const ramGb = Math.max(0, Number(i.ramGb) || 0);
    const gpuBw = Math.max(0, Number(i.gpuBw) || 0);
    const ramBw = Math.max(1, Number(i.ramBw) || 50);
    const vision = !!i.vision;
    const GB = 1024 ** 3;
    const weightsGb = params * 1e9 * bpw / 8 / GB;
    const kvGb = 2 * layers * kvHeads * headDim * ctx * kvBytes * kvFactor / GB;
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
  var STD_QUANTS = ["Q3_K_L", "Q4_K_M", "Q6_K", "Q8_0"];
  var CATALOG = [
    {
      id: "gpt-oss-20b",
      name: "gpt-oss 20B",
      publisher: "OpenAI",
      tags: ["general", "reasoning", "tools"],
      params: 20.9,
      active: 3.6,
      layers: 24,
      kvHeads: 8,
      headDim: 64,
      kvFactor: 0.5,
      maxCtx: 131072,
      blurb: "Fast MoE reasoning model with strong tool calling. Ships in MXFP4.",
      quants: ["MXFP4"],
      download: { model: "openai/gpt-oss-20b" }
    },
    {
      id: "gpt-oss-120b",
      name: "gpt-oss 120B",
      publisher: "OpenAI",
      tags: ["general", "reasoning", "tools"],
      params: 117,
      active: 5.1,
      layers: 36,
      kvHeads: 8,
      headDim: 64,
      kvFactor: 0.5,
      maxCtx: 131072,
      blurb: "Much stronger big brother; needs ~64 GB+ of RAM + VRAM.",
      quants: ["MXFP4"],
      download: { model: "openai/gpt-oss-120b" }
    },
    {
      id: "qwen3-coder-30b-a3b",
      name: "Qwen3-Coder 30B-A3B",
      publisher: "Qwen",
      tags: ["coding", "tools", "agent"],
      params: 30.5,
      active: 3.3,
      layers: 48,
      kvHeads: 4,
      headDim: 128,
      maxCtx: 262144,
      blurb: "MoE coding agent model \u2014 fast even when partly in RAM.",
      quants: STD_QUANTS,
      download: { hf: "https://huggingface.co/lmstudio-community/Qwen3-Coder-30B-A3B-Instruct-GGUF" }
    },
    {
      id: "qwen3-32b",
      name: "Qwen3 32B",
      publisher: "Qwen",
      tags: ["general", "reasoning", "coding"],
      params: 32.8,
      active: 32.8,
      layers: 64,
      kvHeads: 8,
      headDim: 128,
      maxCtx: 131072,
      blurb: "Dense all-rounder; slow unless it fits in VRAM.",
      quants: STD_QUANTS,
      download: { hf: "https://huggingface.co/lmstudio-community/Qwen3-32B-GGUF" }
    },
    {
      id: "qwen3-14b",
      name: "Qwen3 14B",
      publisher: "Qwen",
      tags: ["general", "reasoning"],
      params: 14.8,
      active: 14.8,
      layers: 40,
      kvHeads: 8,
      headDim: 128,
      maxCtx: 131072,
      blurb: "Good balance for 12\u201316 GB GPUs.",
      quants: STD_QUANTS,
      download: { hf: "https://huggingface.co/lmstudio-community/Qwen3-14B-GGUF" }
    },
    {
      id: "qwen3-8b",
      name: "Qwen3 8B",
      publisher: "Qwen",
      tags: ["general", "fast"],
      params: 8.2,
      active: 8.2,
      layers: 36,
      kvHeads: 8,
      headDim: 128,
      maxCtx: 131072,
      blurb: "Small and quick; fine for simple tasks and testing.",
      quants: STD_QUANTS,
      download: { hf: "https://huggingface.co/lmstudio-community/Qwen3-8B-GGUF" }
    },
    {
      id: "deepseek-r1-qwen3-8b",
      name: "DeepSeek-R1-0528 Qwen3 8B",
      publisher: "DeepSeek",
      tags: ["reasoning", "fast"],
      params: 8.2,
      active: 8.2,
      layers: 36,
      kvHeads: 8,
      headDim: 128,
      maxCtx: 131072,
      blurb: "Small reasoning model distilled from DeepSeek-R1; thinks before answering.",
      quants: STD_QUANTS,
      download: { hf: "https://huggingface.co/lmstudio-community/DeepSeek-R1-0528-Qwen3-8B-GGUF" }
    },
    {
      id: "mistral-small-3.2",
      name: "Mistral Small 3.2 24B",
      publisher: "Mistral",
      tags: ["general", "tools", "vision"],
      params: 23.6,
      active: 23.6,
      layers: 40,
      kvHeads: 8,
      headDim: 128,
      maxCtx: 131072,
      blurb: "Dense 24B with vision and solid instruction following.",
      quants: STD_QUANTS,
      download: { hf: "https://huggingface.co/lmstudio-community/Mistral-Small-3.2-24B-Instruct-2506-GGUF" }
    },
    {
      id: "llama-3.1-8b",
      name: "Llama 3.1 8B Instruct",
      publisher: "Meta",
      tags: ["general", "fast"],
      params: 8,
      active: 8,
      layers: 32,
      kvHeads: 8,
      headDim: 128,
      maxCtx: 131072,
      blurb: "Classic small model; widely supported.",
      quants: STD_QUANTS,
      download: { hf: "https://huggingface.co/lmstudio-community/Meta-Llama-3.1-8B-Instruct-GGUF" }
    },
    {
      id: "nomic-embed",
      name: "Nomic Embed Text v1.5",
      publisher: "Nomic",
      tags: ["embedding"],
      embedding: true,
      params: 0.14,
      active: 0.14,
      layers: 12,
      kvHeads: 12,
      headDim: 64,
      maxCtx: 2048,
      blurb: "Embedding model used by bionic-rag for semantic search (~150 MB).",
      quants: ["Q8_0"],
      download: { hf: "https://huggingface.co/nomic-ai/nomic-embed-text-v1.5-GGUF" }
    }
  ];
  function adviseModel(entry, ctx, machine2) {
    const c = Math.min(ctx, entry.maxCtx || ctx);
    const options = entry.quants.map((q) => {
      const e = estimate({
        params: entry.params,
        active: entry.active,
        bpw: bpwOf(q),
        ctx: entry.embedding ? Math.min(c, 2048) : c,
        layers: entry.layers,
        kvHeads: entry.kvHeads,
        headDim: entry.headDim,
        kvBytes: 2,
        kvFactor: entry.kvFactor || 1,
        vramGb: machine2.vramGb,
        ramGb: machine2.ramGb,
        gpuBw: machine2.vramGb > 0 ? machine2.gpuBw : 0,
        ramBw: machine2.ramBw
      });
      return { quant: q, bpw: bpwOf(q), est: e };
    });
    const byQuality = [...options].sort((a, b) => b.bpw - a.bpw);
    const best = byQuality.find((o) => o.est.fitsVram) || [...options].filter((o) => o.est.fitsTotal).sort((a, b) => b.est.offloadPct - a.est.offloadPct || b.bpw - a.bpw)[0] || [...options].sort((a, b) => a.est.totalGb - b.est.totalGb)[0];
    const fit = best.est.fitsVram ? "fits" : best.est.fitsTotal ? "partial" : "no";
    return { entry, ctx: c, best, options, fit };
  }

  // src/client/lib/hub-api.js
  async function getJson(url) {
    const r = await fetch(url);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
    return j;
  }
  async function postJson(url, body) {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-LLM-Hub": "1" },
      body: JSON.stringify(body || {})
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
    return j;
  }
  var esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  var norm = (s) => String(s || "").toLowerCase().replace(/\.gguf$/, "").split(/[^a-z0-9.]+/).filter(Boolean);
  function matchRestModel(fileName, models) {
    if (!fileName || !models || !models.length) return null;
    const exact = models.find((m) => m.key === fileName);
    if (exact) return exact;
    const ft = new Set(norm(fileName).flatMap((t) => [t, ...t.split(".")]));
    const sizes = (str) => new Set((String(str).toLowerCase().match(/(?:^|[^a-z0-9.])(\d+(?:\.\d+)?)b(?![a-z])/g) || []).map((x) => x.replace(/[^0-9.]/g, "")));
    const fSizes = sizes(fileName);
    let best = null, bestScore = 0;
    for (const m of models) {
      if (m.type && m.type !== "llm" && m.type !== "embedding") continue;
      const mSizes = sizes(`${m.key} ${m.display_name || ""} ${m.params_string || ""}`);
      if (fSizes.size && mSizes.size && ![...fSizes].some((x) => mSizes.has(x))) continue;
      const mt = norm(`${m.key} ${m.display_name || ""}`).flatMap((t) => [t, ...t.split(".")]);
      const uniq = [...new Set(mt)];
      let score = uniq.filter((t) => ft.has(t)).length / Math.max(3, uniq.length);
      const q = m.quantization && m.quantization.name;
      if (q && String(fileName).toUpperCase().includes(q.toUpperCase())) score += 0.3;
      if (score > bestScore) {
        bestScore = score;
        best = m;
      }
    }
    return bestScore >= 0.45 ? best : null;
  }
  function ctxLabel(n) {
    return n >= 1024 ? `${Math.round(n / 1024)}k` : String(n);
  }

  // src/client/advisor.js
  var $ = (id) => document.getElementById(id);
  var setText = (id, v) => {
    const e = $(id);
    if (e) e.textContent = v;
  };
  var machine = { vramGb: 16, ramGb: 32, gpuBw: 960, ramBw: 80, gpuName: "GPU" };
  var lmsModels = [];
  var lmsOk = false;
  var JOBS_KEY = "llmhub-downloads";
  var pollers = /* @__PURE__ */ new Map();
  var FIT = { fits: { label: "Fits in VRAM", level: "good" }, partial: { label: "Partly in RAM", level: "warn" }, no: { label: "Doesn't fit", level: "bad" } };
  var gb = (v) => `${v.toFixed(1)} GB`;
  async function detect() {
    try {
      const s = await getJson("/api/system");
      if (s.ram && s.ram.totalMb) machine.ramGb = Math.round(s.ram.totalMb / 1024);
      if (s.gpu && s.gpu.memTotalMb) {
        machine.vramGb = Math.round(s.gpu.memTotalMb / 1024);
        machine.gpuName = (s.gpu.name || "GPU").replace(/NVIDIA GeForce\s*/i, "");
        const g = GPUS.find((x) => x.match && x.match.test(s.gpu.name || ""));
        if (g) machine.gpuBw = g.bw;
      } else {
        machine.vramGb = 0;
        machine.gpuBw = 0;
        machine.gpuName = "no GPU";
      }
      machine.ramBw = RAM_TYPES.find((r) => r.id === "ddr5").bw;
    } catch {
    }
    setText("machineHint", `${machine.gpuName}${machine.vramGb ? ` \xB7 ${machine.vramGb} GB VRAM` : ""} \xB7 ${machine.ramGb} GB RAM`);
    setText("heroText", `Which models fit your ${machine.vramGb ? `${machine.gpuName} (${machine.vramGb} GB)` : "machine"}, at which quantization, and how fast they should run \u2014 then download them straight into LM Studio.`);
    try {
      const st = await getJson("/api/lms/status");
      lmsOk = st.reachable;
      lmsModels = st.models || [];
      $("connStatus").className = `terminal-status ${lmsOk ? "online" : "offline"}`;
      setText("statusText", lmsOk ? "online" : "LM Studio offline");
    } catch {
      lmsOk = false;
    }
  }
  function downloaded(entry) {
    const pool = lmsModels.filter((m) => entry.embedding ? m.type === "embedding" : m.type !== "embedding");
    const hfName = entry.download.hf ? entry.download.hf.split("/").pop().replace(/-GGUF$/i, "") : "";
    return matchRestModel(entry.download.model || hfName, pool) || matchRestModel(entry.name, pool);
  }
  function render() {
    const ctx = Number($("aCtx").value);
    const use = $("aUse").value;
    const showAll = $("aShow").value === "all";
    const all = CATALOG.map((e) => ({ ...adviseModel(e, ctx, machine), have: downloaded(e) }));
    const counts = { fits: 0, partial: 0, no: 0 };
    all.forEach((a) => {
      counts[a.fit]++;
    });
    setText("nFits", counts.fits);
    setText("nPartial", counts.partial);
    setText("nNo", counts.no);
    setText("nHave", all.filter((a) => a.have).length);
    let list = all.filter((a) => (!use || a.entry.tags.includes(use)) && (use === "embedding" || !a.entry.embedding || !use) && (showAll || a.fit !== "no"));
    const order = { fits: 0, partial: 1, no: 2 };
    list.sort((a, b) => order[a.fit] - order[b.fit] || (b.best.est.genTps || 0) - (a.best.est.genTps || 0));
    setText("aCount", `${list.length} of ${CATALOG.length} models at ${ctxLabel(ctx)} context`);
    $("advCards").innerHTML = list.length ? list.map(card).join("") : '<div class="panel">Nothing matches \u2014 try "All models" or a smaller context.</div>';
  }
  function card(a) {
    const e = a.entry;
    const f = FIT[a.fit];
    const est = a.best.est;
    const vram = Math.max(0, machine.vramGb - 0.8);
    const scale = Math.max(est.totalGb, vram, 1);
    const w = (v) => `${(100 * v / scale).toFixed(1)}%`;
    const quantRows = a.options.map((o) => `<tr class="${o === a.best ? "is-changed" : ""}"><td><code>${esc(o.quant)}</code></td><td class="num">${gb(o.est.weightsGb)}</td><td class="num">${gb(o.est.totalGb)}</td><td class="num">${o.est.offloadPct}%</td><td class="num">${o.est.genTps ? `~${Math.round(o.est.genTps)}` : "\u2014"}</td></tr>`).join("");
    const size = e.active < e.params * 0.6 ? `${e.params}B \xB7 A${e.active}B MoE` : `${e.params}B`;
    const have = a.have ? `<span class="badge badge-ok">downloaded${a.have.quantization && a.have.quantization.name ? ` \xB7 ${esc(a.have.quantization.name)}` : ""}</span>` : "";
    return `<article class="mc-card" data-level="${f.level}">
      <header class="mc-head">
        <div class="mc-title">
          <h3 class="model-name" title="${esc(e.name)}">${esc(e.name)}</h3>
          <div class="mc-badges"><span class="badge">${esc(e.publisher)}</span><span class="badge">${esc(size)}</span>${e.tags.map((t) => `<span class="badge">${esc(t)}</span>`).join("")}${have}</div>
        </div>
        <div class="mc-verdict" data-level="${f.level}">${f.label}</div>
      </header>
      <p class="adv-blurb">${esc(e.blurb)}</p>
      <div class="mc-stats adv-stats">
        <div class="mc-stat"><div class="stat-label">Best quant</div><div class="mc-stat-v">${esc(a.best.quant)}</div><div class="mc-stat-s">${a.best.bpw} bits/weight</div></div>
        <div class="mc-stat"><div class="stat-label">Download</div><div class="mc-stat-v">${est.weightsGb.toFixed(1)}<small> GB</small></div><div class="mc-stat-s">approx. file size</div></div>
        <div class="mc-stat"><div class="stat-label">Memory @ ${ctxLabel(a.ctx)}</div><div class="mc-stat-v">${est.totalGb.toFixed(1)}<small> GB</small></div><div class="mc-stat-s">${est.offloadPct}% on GPU</div></div>
        ${e.embedding ? '<div class="mc-stat"><div class="stat-label">Used by</div><div class="mc-stat-v"><small>bionic-rag</small></div><div class="mc-stat-s">semantic search</div></div>' : `<div class="mc-stat"><div class="stat-label">Est. speed</div><div class="mc-stat-v">${est.genTps ? `~${Math.round(est.genTps)}` : "\u2014"}<small> tok/s</small></div><div class="mc-stat-s">upper bound</div></div>`}
      </div>
      <div class="calc-bar mc-bar" aria-hidden="true">
        <span class="seg seg-w" style="width:${w(est.weightsGb)}"></span><span class="seg seg-kv" style="width:${w(est.kvGb)}"></span><span class="seg seg-o" style="width:${w(est.overheadGb)}"></span>
        ${vram > 0 ? `<span class="vram-mark" style="left:${w(vram)}"><span>VRAM</span></span>` : ""}
      </div>
      <details class="adv-quants"><summary>All quantizations</summary>
        <div class="table-scroll"><table><thead><tr><th>Quant</th><th class="num">File</th><th class="num">Memory</th><th class="num">GPU</th><th class="num">tok/s</th></tr></thead><tbody>${quantRows}</tbody></table></div>
      </details>
      <div class="dl-slot" id="slot-${esc(e.id)}"></div>
      <footer class="mc-foot">
        <button class="btn btn-xs btn-primary" type="button" data-dl="${esc(e.id)}" data-quant="${esc(a.best.quant)}" ${lmsOk ? "" : 'disabled title="LM Studio not reachable"'}>Download ${esc(a.best.quant)}</button>
        ${e.quants.length > 1 ? `<select class="adv-qsel" data-for="${esc(e.id)}" aria-label="Other quantization">${e.quants.map((q) => `<option ${q === a.best.quant ? "selected" : ""}>${esc(q)}</option>`).join("")}</select>` : ""}
        ${e.download.hf ? `<a class="btn btn-xs" href="${esc(e.download.hf)}" target="_blank" rel="noopener">Hugging Face \u2197</a>` : ""}
      </footer>
    </article>`;
  }
  function jobs() {
    try {
      return JSON.parse(localStorage.getItem(JOBS_KEY) || "[]");
    } catch {
      return [];
    }
  }
  function saveJobs(list) {
    try {
      localStorage.setItem(JOBS_KEY, JSON.stringify(list.slice(-20)));
    } catch {
    }
  }
  function renderJobs() {
    const list = jobs();
    const box = $("dlList");
    if (!list.length) {
      box.innerHTML = '<div class="events-empty">No downloads started from here</div>';
      return;
    }
    box.innerHTML = list.slice().reverse().map((j) => {
      const pct = j.total ? Math.min(100, Math.round(100 * (j.done || 0) / j.total)) : j.status === "completed" || j.status === "already_downloaded" ? 100 : 0;
      const lvl = j.status === "failed" ? "is-crit" : j.status === "completed" || j.status === "already_downloaded" ? "" : "is-warn";
      const speed = j.bps ? ` \xB7 ${(j.bps / 1048576).toFixed(1)} MB/s` : "";
      return `<div class="dl-row">
          <div class="dl-row-head"><strong>${esc(j.name)}</strong> <code>${esc(j.quant || "")}</code><span class="hcard-sub">${esc(j.status)}${j.total ? ` \xB7 ${(j.done / 1024 ** 3 || 0).toFixed(1)} / ${(j.total / 1024 ** 3).toFixed(1)} GB` : ""}${speed}${j.error ? ` \xB7 ${esc(j.error)}` : ""}</span></div>
          <div class="meter"><span class="meter-fill ${lvl}" style="width:${pct}%"></span></div>
        </div>`;
    }).join("");
  }
  function updateJob(id, patch) {
    const list = jobs();
    const j = list.find((x) => x.id === id);
    if (j) Object.assign(j, patch);
    saveJobs(list);
    renderJobs();
  }
  function poll(job) {
    if (!job.jobId || pollers.has(job.id)) return;
    const t = setInterval(async () => {
      try {
        const s = await getJson(`/api/lms/download/${encodeURIComponent(job.jobId)}`);
        updateJob(job.id, { status: s.status, done: s.downloaded_bytes, total: s.total_size_bytes || job.total, bps: s.bytes_per_second || null });
        if (["completed", "failed"].includes(s.status)) {
          clearInterval(t);
          pollers.delete(job.id);
          if (s.status === "completed") {
            await detect();
            render();
          }
        }
      } catch (e) {
        updateJob(job.id, { error: e.message });
      }
    }, 2e3);
    pollers.set(job.id, t);
  }
  async function startDownload(name, payload, quant, sizeGb) {
    if (!window.confirm(`Download ${name}${quant ? ` (${quant})` : ""}? About ${sizeGb.toFixed(1)} GB will be saved to your LM Studio models folder.`)) return;
    const job = { id: `${Date.now()}`, name, quant, status: "starting", startedAt: (/* @__PURE__ */ new Date()).toISOString() };
    saveJobs([...jobs(), job]);
    renderJobs();
    try {
      const r = await postJson("/api/lms/download", payload);
      updateJob(job.id, { status: r.status, jobId: r.job_id || null, total: r.total_size_bytes || null, done: 0 });
      if (r.job_id) poll({ ...job, jobId: r.job_id });
      if (r.status === "already_downloaded") {
        await detect();
        render();
      }
    } catch (e) {
      updateJob(job.id, { status: "failed", error: e.message });
    }
  }
  function downloadCatalog(id, quant) {
    const e = CATALOG.find((x) => x.id === id);
    if (!e) return;
    const a = adviseModel({ ...e, quants: [quant] }, Number($("aCtx").value), machine);
    const payload = e.download.hf ? { model: e.download.hf, quantization: quant } : { model: e.download.model };
    startDownload(e.name, payload, quant, a.best.est.weightsGb);
  }
  function computeCustom() {
    const params = Number($("cParams").value) || 7;
    const active = Number($("cActive").value) || params;
    const quant = $("cQuant").value;
    const arch = estimateArch(params);
    const e = estimate({ params, active, bpw: bpwOf(quant), ctx: Number($("aCtx").value), ...arch, kvBytes: 2, vramGb: machine.vramGb, ramGb: machine.ramGb, gpuBw: machine.vramGb ? machine.gpuBw : 0, ramBw: machine.ramBw });
    const v = $("cVerdict");
    v.dataset.level = e.verdict.level;
    v.textContent = e.verdict.text;
    setText("cSize", gb(e.weightsGb));
    setText("cTotal", gb(e.totalGb));
    setText("cTps", e.genTps ? `~${Math.round(e.genTps)} tok/s` : "\u2013");
    return e;
  }
  document.addEventListener("DOMContentLoaded", async () => {
    const themeToggle = $("themeToggle");
    setIconElements(themeToggle);
    applyTheme(document.documentElement.getAttribute("data-theme") || "dark");
    if (themeToggle) themeToggle.addEventListener("click", toggleTheme);
    $("cQuant").innerHTML = QUANTS.filter((q) => !["F16", "BF16", "TQ1_0", "Q1_0"].includes(q.id)).map((q) => `<option ${q.id === "Q4_K_M" ? "selected" : ""}>${q.id}</option>`).join("");
    const qp = new URLSearchParams(location.search);
    if (qp.get("use")) $("aUse").value = qp.get("use");
    if (qp.get("ctx")) $("aCtx").value = qp.get("ctx");
    ["aCtx", "aUse", "aShow"].forEach((id) => $(id).addEventListener("change", () => {
      render();
      computeCustom();
    }));
    $("customForm").addEventListener("input", computeCustom);
    $("cDownload").addEventListener("click", () => {
      const url = $("cUrl").value.trim();
      if (!/^https:\/\/huggingface\.co\/[\w.-]+\/[\w.-]+\/?$/.test(url)) {
        $("cVerdict").dataset.level = "crit";
        $("cVerdict").textContent = "Enter a link like https://huggingface.co/<org>/<repo>";
        return;
      }
      const e = computeCustom();
      startDownload(url.split("/").slice(-1)[0], { model: url, quantization: $("cQuant").value }, $("cQuant").value, e.weightsGb);
    });
    document.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-dl]");
      if (!b) return;
      const sel = document.querySelector(`.adv-qsel[data-for="${b.dataset.dl}"]`);
      downloadCatalog(b.dataset.dl, sel ? sel.value : b.dataset.quant);
    });
    await detect();
    render();
    computeCustom();
    renderJobs();
    jobs().filter((j) => j.jobId && ["downloading", "paused", "starting"].includes(j.status)).forEach(poll);
  });
})();
