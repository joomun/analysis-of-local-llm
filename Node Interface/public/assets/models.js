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
  function matchPreset(name) {
    const n = String(name || "").toLowerCase().replace(/[-_.\s]/g, "");
    return PRESETS.find((p) => n.includes(p.id.replace(/[-.]/g, ""))) || null;
  }
  function ctxOf(m) {
    return m.lastCtx || m.context && m.context.limit || 8192;
  }
  function assessModel(m, machine2) {
    const info = parseModelName(m.name);
    const preset = matchPreset(m.name);
    const params = preset ? preset.params : info.params;
    const active = preset ? preset.active : info.active || params;
    const arch = preset ? { layers: preset.layers, kvHeads: preset.kvHeads, headDim: preset.headDim } : estimateArch(params || 7);
    const archSource = preset ? "preset" : params ? "estimated" : "unknown";
    const quant = info.quant || preset && preset.quant || "Q4_K_M";
    const ctx = ctxOf(m);
    const base = {
      params: params || 7,
      active: active || params || 7,
      bpw: bpwOf(quant),
      ctx,
      layers: arch.layers,
      kvHeads: arch.kvHeads,
      headDim: arch.headDim,
      kvBytes: 2,
      kvFactor: preset && preset.kvFactor ? preset.kvFactor : 1,
      vision: !!m.vision,
      vramGb: machine2.vramGb,
      ramGb: machine2.ramGb,
      gpuBw: machine2.vramGb > 0 ? machine2.gpuBw : 0,
      ramBw: machine2.ramBw
    };
    const est = estimate(base);
    const estQ8 = estimate({ ...base, kvBytes: 1.0625 });
    const est32k = ctx > 32768 ? estimate({ ...base, ctx: 32768, kvBytes: 1.0625 }) : null;
    const reasons = [];
    const actions = [];
    let score = 0;
    const lowData = (m.tasks || 0) < 5;
    const g = m.genTps;
    if (g == null) reasons.push({ level: "warn", text: "No generation speed measured yet." });
    else if (g >= 25) {
      score += 3;
      reasons.push({ level: "good", text: `Fast: ${g.toFixed(1)} tok/s generation.` });
    } else if (g >= 12) {
      score += 2;
      reasons.push({ level: "good", text: `Usable speed: ${g.toFixed(1)} tok/s.` });
    } else if (g >= 6) {
      score += 0;
      reasons.push({ level: "warn", text: `Slow for agent work: ${g.toFixed(1)} tok/s.` });
    } else {
      score -= 2;
      reasons.push({ level: "bad", text: `Very slow: ${g.toFixed(1)} tok/s \u2014 long tasks will take minutes per step.` });
    }
    const efficiency = g != null && est.genTps ? g / est.genTps : null;
    const uncertain = efficiency != null && efficiency > 1.5;
    if (uncertain) {
      reasons.push({ level: "warn", text: `Memory estimate uncertain (${archSource} architecture): measured speed is ${efficiency.toFixed(1)}\xD7 the estimate, so it likely fits better than the ${est.totalGb.toFixed(1)} GB shown. Trust the measured numbers.` });
    } else if (est.fitsVram) {
      score += 2;
      reasons.push({ level: "good", text: `Fits in VRAM at ${Math.round(ctx / 1024)}k context (${est.totalGb.toFixed(1)} GB).` });
    } else if (!est.fitsTotal) {
      score -= 3;
      reasons.push({ level: "bad", text: `Needs ~${est.totalGb.toFixed(1)} GB \u2014 more than VRAM + free RAM.` });
    } else if (est.offloadPct >= 80) {
      score += 1;
      reasons.push({ level: "warn", text: `${est.offloadPct}% on GPU at ${Math.round(ctx / 1024)}k context; the rest runs from RAM.` });
    } else {
      score -= 1;
      reasons.push({ level: "warn", text: `Only ${est.offloadPct}% fits on the GPU at ${Math.round(ctx / 1024)}k context.` });
    }
    if (!est.fitsVram && !uncertain) {
      if (estQ8.fitsVram) actions.push("Set K/V cache to Q8_0 \u2014 it then fits fully in VRAM.");
      else if (est32k && est32k.fitsVram) actions.push(`Load with 32k context + Q8_0 KV cache (\u2248${est32k.totalGb.toFixed(1)} GB) instead of ${Math.round(ctx / 1024)}k \u2014 fits in VRAM.`);
      else if (est32k) actions.push(`Lower context to 32k and use Q8_0 KV cache to cut ~${(est.totalGb - est32k.totalGb).toFixed(1)} GB.`);
      if (["Q8_0", "Q6_K", "Q5_K_M", "F16", "BF16"].includes(quant)) actions.push("Try the Q4_K_M version of this model.");
    }
    if (efficiency != null) {
      if (efficiency < 0.3 && !lowData) {
        score -= 1;
        reasons.push({ level: "warn", text: `Runs at ${Math.round(efficiency * 100)}% of the speed this hardware should give \u2014 likely spilling to RAM, too many parallel slots or CPU threads contention.` });
        if ((m.lastSlots || 1) > 1) actions.push(`Set parallel slots to 1 (currently ${m.lastSlots}).`);
      }
    }
    const c = m.context || {};
    if (c.peakPct != null && c.peakPct >= 0.95) {
      score -= 1;
      reasons.push({ level: "warn", text: `Hit the context limit (peak ${Math.round(c.peakPct * 100)}%, ${c.nearLimit} requests \u226580%).` });
      actions.push("Use the bionic-rag search tool and start fresh chats per task to keep context small.");
    }
    if (c.cacheReusePct != null && c.cacheReusePct >= 0.6) reasons.push({ level: "good", text: `Prompt cache reuse ${Math.round(c.cacheReusePct * 100)}%.` });
    const tasks = Math.max(1, m.tasks || 0);
    const errRate = (m.errors || 0) / tasks;
    if (m.errors && errRate >= 0.05) {
      score -= 2;
      reasons.push({ level: "bad", text: `${m.errors} errors in ${m.tasks} requests (${Math.round(errRate * 100)}%) \u2014 often a chat-template / tool-calling problem.` });
      actions.push("Update the model or LM Studio runtime; check the Jinja template errors in Health & warnings.");
    } else if (m.errors) {
      reasons.push({ level: "warn", text: `${m.errors} error${m.errors === 1 ? "" : "s"} logged.` });
    } else if (!lowData) {
      score += 1;
      reasons.push({ level: "good", text: "No errors logged." });
    }
    if (m.truncated) reasons.push({ level: "warn", text: `${m.truncated} truncated responses.` });
    if (m.draft && m.draft.acceptance >= 0.5) reasons.push({ level: "good", text: `Speculative decoding helps: ${Math.round(m.draft.acceptance * 100)}% draft acceptance.` });
    let verdict;
    if (lowData && score >= 2) verdict = { id: "try", label: "Promising \u2014 needs more runs", level: "info" };
    else if (score >= 4) verdict = { id: "keep", label: "Recommended", level: "good" };
    else if (score >= 1) verdict = { id: "tweak", label: "Keep, with tweaks", level: "warn" };
    else verdict = { id: "drop", label: "Not recommended", level: "bad" };
    if (verdict.id === "keep" && actions.length) verdict = { id: "keep", label: "Recommended (tune settings)", level: "good" };
    return { info: { ...info, params, active, quant }, arch, archSource, ctx, est, estQ8, score, verdict, reasons, actions: [...new Set(actions)], efficiency, uncertain, lowData };
  }

  // src/client/lib/hub-api.js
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

  // src/client/models.js
  var $ = (id) => document.getElementById(id);
  var setText = (id, v) => {
    const e = $(id);
    if (e) e.textContent = v;
  };
  var esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  var num = (v, d = 1) => v == null || !Number.isFinite(Number(v)) ? "\u2014" : Number(v).toFixed(d);
  var VERDICT_ORDER = { keep: 0, tweak: 1, try: 2, drop: 3 };
  var perf = null;
  var qaRuns = [];
  var filter = "all";
  var machineAuto = true;
  var machine = { vramGb: 16, ramGb: 32, gpuBw: 960, ramBw: 80, label: "" };
  function ago(ts) {
    if (!ts) return "\u2014";
    const t = new Date(String(ts).replace(" ", "T")).getTime();
    if (!Number.isFinite(t)) return "\u2014";
    const s = Math.max(0, (Date.now() - t) / 1e3);
    if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`;
    return `${Math.round(s / 86400)} d ago`;
  }
  function fillSelect(id, items) {
    $(id).innerHTML = items.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join("");
  }
  function readMachine() {
    const gpu = GPUS.find((g) => g.id === $("mGpu").value) || GPUS[0];
    const ram = RAM_TYPES.find((r) => r.id === $("mRamType").value) || RAM_TYPES[0];
    machine.vramGb = Number($("mVram").value) || 0;
    machine.ramGb = Number($("mRam").value) || 0;
    machine.gpuBw = gpu.bw;
    machine.ramBw = ram.bw;
    machine.label = `${machine.vramGb > 0 ? `${gpu.id === "none" ? "GPU" : gpu.name.replace(/\s*\(.*\)/, "")} ${machine.vramGb} GB VRAM` : "CPU only"} \xB7 ${machine.ramGb} GB ${ram.id.toUpperCase()}`;
    setText("machineText", machine.label);
  }
  async function detectMachine() {
    try {
      const r = await fetch("/api/system");
      if (!r.ok) return;
      const s = await r.json();
      if (!machineAuto) return;
      if (s.ram && s.ram.totalMb) $("mRam").value = Math.round(s.ram.totalMb / 1024);
      if (s.gpu && s.gpu.memTotalMb) {
        $("mVram").value = Math.round(s.gpu.memTotalMb / 1024);
        const g = GPUS.find((x) => x.match && x.match.test(s.gpu.name || ""));
        if (g) $("mGpu").value = g.id;
      } else {
        $("mGpu").value = "none";
        $("mVram").value = 0;
      }
    } catch (e) {
    }
    readMachine();
    render();
  }
  async function loadDates() {
    try {
      const r = await fetch("/api/dates");
      const d = await r.json();
      const sel = $("mcScope");
      for (const date of d.dates || []) {
        const o = document.createElement("option");
        o.value = date;
        o.textContent = date;
        sel.appendChild(o);
      }
    } catch (e) {
    }
  }
  async function loadPerf() {
    const date = $("mcScope").value;
    try {
      const r = await fetch("/api/performance-data" + (date ? `?date=${encodeURIComponent(date)}` : ""));
      if (!r.ok) throw new Error(r.status);
      perf = await r.json();
      $("connStatus").className = "terminal-status online";
      setText("statusText", "online");
    } catch (e) {
      $("connStatus").className = "terminal-status offline";
      setText("statusText", "offline");
      $("cards").innerHTML = '<div class="panel">Could not load model data from the server.</div>';
      return;
    }
    render();
  }
  function memBar(est) {
    const vram = Math.max(0, machine.vramGb - 0.8);
    const scale = Math.max(est.totalGb, vram, 1);
    const w = (v) => `${(100 * v / scale).toFixed(1)}%`;
    return `<div class="calc-bar mc-bar" aria-hidden="true">
        <span class="seg seg-w" style="width:${w(est.weightsGb)}"></span><span class="seg seg-kv" style="width:${w(est.kvGb)}"></span><span class="seg seg-o" style="width:${w(est.overheadGb)}"></span>
        ${vram > 0 ? `<span class="vram-mark" style="left:${w(vram)}"><span>VRAM</span></span>` : ""}
    </div>`;
  }
  function card(m, a) {
    const c = m.context || {};
    const size = a.info.active && a.info.active < a.info.params ? `${a.info.params}B \xB7 A${a.info.active}B MoE` : a.info.params ? `${a.info.params}B` : "size ?";
    const scorePct = Math.max(0, Math.min(100, (a.score + 6) / 14 * 100));
    const est = a.est;
    const eff = a.uncertain ? "estimate too low" : a.efficiency != null ? `${Math.round(a.efficiency * 100)}% of expected` : "";
    const stat = (label, value, sub = "", cls = "") => `<div class="mc-stat ${cls}"><div class="stat-label">${label}</div><div class="mc-stat-v">${value}</div>${sub ? `<div class="mc-stat-s">${sub}</div>` : ""}</div>`;
    return `<article class="mc-card" data-verdict="${a.verdict.id}" data-level="${a.verdict.level}">
      <header class="mc-head">
        <div class="mc-title">
          <h3 class="model-name" title="${esc(m.name)}">${esc(m.name)}</h3>
          <div class="mc-badges">
            <span class="badge">${esc(a.info.quant)}</span>
            <span class="badge">${esc(size)}</span>
            ${m.vision ? '<span class="badge badge-vision">vision</span>' : ""}
            ${a.lowData ? '<span class="badge">few runs</span>' : ""}
          </div>
        </div>
        <div class="mc-verdict" data-level="${a.verdict.level}">${esc(a.verdict.label)}</div>
      </header>

      <div class="mc-score" title="Score ${a.score}"><span style="width:${scorePct}%"></span></div>

      <div class="mc-stats">
        ${stat("Generation", `${num(m.genTps)}<small> tok/s</small>`, est.genTps ? `est. ~${Math.round(est.genTps)} \xB7 ${eff}` : "")}
        ${stat("Prompt", `${num(m.promptTps, 0)}<small> tok/s</small>`, m.avgPromptTokens ? `~${m.avgPromptTokens.toLocaleString()} tok/request` : "")}
        ${stat("Requests", `${m.tasks}`, `${(m.genTokens || 0).toLocaleString()} tokens out`)}
        ${stat("Context", `${a.ctx ? Math.round(a.ctx / 1024) + "k" : "\u2014"}<small> loaded</small>`, c.peakPct != null ? `peak ${Math.round(c.peakPct * 100)}% \xB7 ${c.nearLimit} near limit` : "no data", c.peakPct >= 0.95 ? "is-warn" : "")}
        ${stat("Cache reuse", c.cacheReusePct != null ? `${Math.round(c.cacheReusePct * 100)}%` : "\u2014", "prompt from KV cache")}
        ${stat("Load time", m.avgLoadSeconds != null ? `${m.avgLoadSeconds}<small> s</small>` : "\u2014", `${m.sessions} load${m.sessions === 1 ? "" : "s"}`)}
        ${stat("Errors", `${m.errors || 0}<small> \xB7 ${m.warnings || 0} warn</small>`, m.truncated ? `${m.truncated} truncated` : "", m.errors ? "is-bad" : "")}
        ${stat("Last used", ago(m.lastUsed), m.lastUsed ? esc(String(m.lastUsed).slice(0, 16)) : "")}
      </div>

      <div class="mc-mem">
        <div class="mc-mem-head"><span class="stat-label">Memory on this machine${a.uncertain ? " (uncertain)" : ""}</span>
          <span class="mc-mem-v">${a.uncertain ? "\u2264 " : ""}${est.totalGb.toFixed(1)} GB \xB7 ${est.offloadPct}% on GPU</span></div>
        ${memBar(est)}
        <div class="calc-legend"><span><i class="sw sw-w"></i>Weights ${est.weightsGb.toFixed(1)} GB</span><span><i class="sw sw-kv"></i>KV ${est.kvGb.toFixed(1)} GB</span><span><i class="sw sw-o"></i>Overhead</span>
          <span class="hint">${a.archSource === "preset" ? "known architecture" : "architecture estimated"}</span></div>
      </div>

      <ul class="mc-reasons">${a.reasons.map((r) => `<li class="is-${r.level}">${esc(r.text)}</li>`).join("")}</ul>
      ${a.actions.length ? `<div class="mc-actions"><div class="advice-title">Suggested</div><ul class="advice-list">${a.actions.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></div>` : ""}

      <footer class="mc-foot">
        <a class="btn btn-xs btn-primary" href="/control.html?model=${encodeURIComponent(m.name)}&rec=1">Apply recommended settings</a>
        <a class="btn btn-xs" href="/#calc=${encodeURIComponent(m.name)}">Calculator</a>
        <a class="btn btn-xs" href="/qa.html">Test it</a>
      </footer>
    </article>`;
  }
  function render() {
    if (!perf) return;
    const models = (perf.models || []).filter((m) => m.name);
    const assessed = models.map((m) => ({ m, a: assessModel(m, machine) }));
    const keys = [...new Set(qaRuns.map((r) => r.model))].map((k) => ({ key: k, type: "llm" }));
    for (const { m, a } of assessed) {
      const k = matchRestModel(m.name, keys);
      const run = k ? [...qaRuns].reverse().find((r) => r.model === k.key) : null;
      if (!run || !run.summary) continue;
      const s = run.summary;
      const bits = [`${s.passed}/${s.total} QA tests passed`];
      if (s.avgTokPerSec != null) bits.push(`${s.avgTokPerSec} tok/s`);
      if (s.tokPerJ != null) bits.push(`${s.tokPerJ} tok/J`);
      if (s.avgJPerAnswer != null) bits.push(`${s.avgJPerAnswer} J/answer`);
      a.reasons.push({ level: s.passed / s.total >= 0.75 ? "good" : "warn", text: `Last QA run: ${bits.join(" \xB7 ")}.` });
    }
    const counts = { keep: 0, tweak: 0, try: 0, drop: 0 };
    assessed.forEach(({ a }) => {
      counts[a.verdict.id]++;
    });
    setText("nAll", models.length);
    setText("nKeep", counts.keep);
    setText("nTweak", counts.tweak);
    setText("nTry", counts.try);
    setText("nDrop", counts.drop);
    setText("sumHint", `${perf.scope === "all" ? "all dates" : perf.scope} \xB7 ${perf.stats.totalTasks} requests`);
    const usable = assessed.filter(({ a }) => a.verdict.id === "keep" || a.verdict.id === "tweak");
    const fastest = [...usable].sort((x, y) => (y.m.genTps ?? 0) - (x.m.genTps ?? 0))[0];
    const longCtx = [...usable].filter(({ a }) => a.est.fitsVram).sort((x, y) => (y.a.ctx || 0) - (x.a.ctx || 0))[0];
    const reliable = [...usable].filter(({ m }) => m.tasks >= 10).sort((x, y) => x.m.errors / x.m.tasks - y.m.errors / y.m.tasks || y.m.tasks - x.m.tasks)[0];
    const pick = (label, x, why) => x ? `<div class="mc-pick"><span class="stat-label">${label}</span><span class="model-name" title="${esc(x.m.name)}">${esc(x.m.name)}</span><span class="mc-stat-s">${why(x)}</span></div>` : "";
    $("picks").innerHTML = [
      pick("Fastest worth keeping", fastest, (x) => `${num(x.m.genTps)} tok/s`),
      pick("Biggest context that fits VRAM", longCtx, (x) => `${Math.round(x.a.ctx / 1024)}k \xB7 ${x.a.est.totalGb.toFixed(1)} GB`),
      pick("Most reliable", reliable, (x) => `${x.m.errors || 0} errors / ${x.m.tasks} requests`)
    ].join("") || '<div class="mc-stat-s">Run a few more requests to get recommendations.</div>';
    const q = $("mcSearch").value.trim().toLowerCase();
    let list = assessed.filter(({ m, a }) => (filter === "all" || a.verdict.id === filter) && (!q || m.name.toLowerCase().includes(q)));
    const sort = $("mcSort").value;
    const cmp = {
      score: (x, y) => VERDICT_ORDER[x.a.verdict.id] - VERDICT_ORDER[y.a.verdict.id] || y.a.score - x.a.score,
      speed: (x, y) => (y.m.genTps ?? 0) - (x.m.genTps ?? 0),
      recent: (x, y) => String(y.m.lastUsed || "").localeCompare(String(x.m.lastUsed || "")),
      requests: (x, y) => y.m.tasks - x.m.tasks,
      size: (x, y) => x.a.est.totalGb - y.a.est.totalGb
    }[sort];
    list = list.sort(cmp);
    setText("mcCount", `${list.length} of ${models.length} models`);
    $("cards").innerHTML = list.length ? list.map(({ m, a }) => card(m, a)).join("") : '<div class="panel">No models match this filter.</div>';
  }
  document.addEventListener("DOMContentLoaded", () => {
    const themeToggle = $("themeToggle");
    setIconElements(themeToggle);
    applyTheme(document.documentElement.getAttribute("data-theme") || "dark");
    if (themeToggle) themeToggle.addEventListener("click", toggleTheme);
    fillSelect("mGpu", GPUS);
    fillSelect("mRamType", RAM_TYPES);
    $("mGpu").value = "rtx5080";
    $("mRamType").value = "ddr5";
    readMachine();
    $("mGpu").addEventListener("change", () => {
      const g = GPUS.find((x) => x.id === $("mGpu").value);
      if (g) $("mVram").value = g.vramGb;
    });
    ["mGpu", "mVram", "mRam", "mRamType"].forEach((id) => $(id).addEventListener("input", () => {
      machineAuto = false;
      readMachine();
      render();
    }));
    ["mGpu", "mRamType"].forEach((id) => $(id).addEventListener("change", () => {
      machineAuto = false;
      readMachine();
      render();
    }));
    $("mcSearch").addEventListener("input", render);
    $("mcSort").addEventListener("change", render);
    $("mcScope").addEventListener("change", loadPerf);
    document.querySelectorAll(".mc-sum").forEach((b) => b.addEventListener("click", () => {
      filter = b.dataset.filter;
      document.querySelectorAll(".mc-sum").forEach((x) => x.classList.toggle("is-active", x === b));
      render();
    }));
    loadDates();
    fetch("/api/qa/results").then((r) => r.json()).then((j) => {
      qaRuns = j.runs || [];
      render();
    }).catch(() => {
    });
    loadPerf();
    detectMachine();
  });
})();
