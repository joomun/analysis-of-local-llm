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
  function estimateArch(params2) {
    const p = Number(params2) || 7;
    if (p <= 4) return { layers: 28, kvHeads: 8, headDim: 128 };
    if (p <= 9) return { layers: 32, kvHeads: 8, headDim: 128 };
    if (p <= 15) return { layers: 40, kvHeads: 8, headDim: 128 };
    if (p <= 35) return { layers: 64, kvHeads: 8, headDim: 128 };
    if (p <= 75) return { layers: 80, kvHeads: 8, headDim: 128 };
    return { layers: 96, kvHeads: 8, headDim: 128 };
  }
  function estimate(i) {
    const params2 = Math.max(0.1, Number(i.params) || 0);
    const active = Math.min(params2, Math.max(0.1, Number(i.active) || params2));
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
    const weightsGb = params2 * 1e9 * bpw / 8 / GB;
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
  function recommendSettings(m, machine2) {
    const info = parseModelName(m.name);
    const preset = matchPreset(m.name);
    const params2 = preset ? preset.params : info.params || 7;
    const arch = preset ? preset : estimateArch(params2);
    const quant = info.quant || preset && preset.quant || "Q4_K_M";
    const base = {
      params: params2,
      active: preset ? preset.active : info.active || params2,
      bpw: bpwOf(quant),
      layers: arch.layers,
      kvHeads: arch.kvHeads,
      headDim: arch.headDim,
      kvBytes: 2,
      kvFactor: preset && preset.kvFactor ? preset.kvFactor : 1,
      vision: !!m.vision,
      vramGb: machine2.vramGb,
      ramGb: machine2.ramGb,
      gpuBw: machine2.gpuBw,
      ramBw: machine2.ramBw
    };
    const current = m.lastCtx || 32768;
    const peak = m.context && m.context.peakUsed || 0;
    if (!machine2.vramGb) {
      const c = Math.min(current, 32768);
      const e = estimate({ ...base, ctx: c });
      return {
        context_length: c,
        flash_attention: true,
        offload_kv_cache_to_gpu: false,
        parallel: 1,
        fitsVram: false,
        totalGb: e.totalGb,
        notes: ["No GPU detected \u2014 the model runs from system RAM.", `Context capped at ${Math.round(c / 1024)}k (\u2248${e.totalGb.toFixed(1)} GB RAM) to keep prompts fast.`, "Flash attention on, 1 parallel slot."]
      };
    }
    const steps = [262144, 131072, 98304, 65536, 49152, 32768, 24576, 16384, 8192, 4096];
    const candidates = [.../* @__PURE__ */ new Set([current, ...steps.filter((c) => c < current)])].sort((a, b) => b - a);
    const notes = [];
    let pick = null;
    for (const c of candidates) {
      const e = estimate({ ...base, ctx: c });
      if (e.fitsVram) {
        pick = { c, e };
        break;
      }
    }
    if (!pick) {
      const c = Math.max(8192, candidates[candidates.length - 1]);
      pick = { c, e: estimate({ ...base, ctx: c }) };
      notes.push("Even small contexts do not fit fully in VRAM \u2014 consider a smaller quant or model.");
    }
    if (pick.c < current) notes.push(`Context ${Math.round(current / 1024)}k \u2192 ${Math.round(pick.c / 1024)}k so weights + KV cache fit in VRAM (\u2248${pick.e.totalGb.toFixed(1)} GB).`);
    else notes.push(`Current context ${Math.round(current / 1024)}k already fits (\u2248${pick.e.totalGb.toFixed(1)} GB).`);
    if (peak && peak > pick.c * 0.8) notes.push(`Heads-up: your peak usage was ${Math.round(peak / 1024)}k tokens \u2014 use bionic-rag / fresh chats so requests stay smaller.`);
    if (!preset) notes.push('Architecture estimated from the model size \u2014 use "Estimate memory" for LM Studio\u2019s own number.');
    notes.push("Flash attention on, KV cache on GPU, 1 parallel slot (single-user agent work).");
    return { context_length: pick.c, flash_attention: true, offload_kv_cache_to_gpu: true, parallel: 1, notes, fitsVram: pick.e.fitsVram, totalGb: pick.e.totalGb };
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

  // src/client/control.js
  var $ = (id) => document.getElementById(id);
  var setText = (id, v) => {
    const e = $(id);
    if (e) e.textContent = v;
  };
  var lms = { reachable: false, models: [] };
  var perf = null;
  var machine = { vramGb: 16, ramGb: 32, gpuBw: 960, ramBw: 80 };
  var params = new URLSearchParams(location.search);
  function log(msg, level = "info") {
    const box = $("activity");
    if (box.querySelector(".events-empty")) box.innerHTML = "";
    const row = document.createElement("div");
    row.className = `event event-${level === "error" ? "error" : "warn"}`;
    row.innerHTML = `<span class="event-time">${(/* @__PURE__ */ new Date()).toLocaleTimeString()}</span><span class="event-tag">${level === "error" ? "ERR" : level === "ok" ? "OK" : "INFO"}</span><span class="event-msg"></span>`;
    row.querySelector(".event-msg").textContent = msg;
    box.prepend(row);
  }
  async function loadStatus(refreshForm = true) {
    try {
      lms = await getJson("/api/lms/status");
    } catch (e) {
      lms = { reachable: false, error: e.message, models: [] };
    }
    const urlEl = $("lmsUrl");
    if (urlEl && document.activeElement !== urlEl) urlEl.value = lms.url || "";
    setText("urlSource", lms.source === "env" ? "(from LMSTUDIO_URL \u2014 edit the env var to change)" : lms.source === "saved" ? "(saved)" : "(auto-detected)");
    if (urlEl) urlEl.disabled = lms.source === "env";
    const banner = $("lmsBanner");
    if (lms.reachable) {
      banner.dataset.level = "good";
      const loaded = lms.models.filter((m) => (m.loaded_instances || []).length).length;
      setText("lmsTitle", `Connected to ${lms.url}`);
      setText("lmsSub", `${lms.models.filter((m) => m.type === "llm").length} models available \xB7 ${loaded} loaded \xB7 API token: ${lms.auth ? "yes" : "no"} \xB7 lms CLI: ${lms.cli ? "found" : "not found (estimates & parallel slots unavailable)"}`);
      $("setupHelp").open = false;
      $("connStatus").className = "terminal-status online";
      setText("statusText", "online");
    } else {
      banner.dataset.level = "crit";
      setText("lmsTitle", "LM Studio not reachable");
      setText("lmsSub", `${lms.error || "Unknown error"}${lms.tried ? ` (tried ${lms.tried.join(", ")})` : ""}`);
      $("setupHelp").open = true;
      $("connStatus").className = "terminal-status offline";
      setText("statusText", "offline");
    }
    $("estBtn").disabled = !lms.cli;
    $("tParUse").disabled = !lms.cli;
    renderLoaded();
    if (refreshForm) fillModelSelect();
  }
  async function loadPerfAndMachine() {
    try {
      perf = await getJson("/api/performance-data");
    } catch {
      perf = null;
    }
    try {
      const s = await getJson("/api/system");
      if (s.ram && s.ram.totalMb) machine.ramGb = Math.round(s.ram.totalMb / 1024);
      if (s.gpu && s.gpu.memTotalMb) {
        machine.vramGb = Math.round(s.gpu.memTotalMb / 1024);
        const g = GPUS.find((x) => x.match && x.match.test(s.gpu.name || ""));
        if (g) machine.gpuBw = g.bw;
      } else {
        machine.vramGb = 0;
        machine.gpuBw = 0;
      }
      machine.ramBw = RAM_TYPES.find((r) => r.id === "ddr5").bw;
    } catch {
    }
  }
  var yesNo = (v) => v === true ? "on" : v === false ? "off" : "\u2014";
  function renderLoaded() {
    const rows = [];
    for (const m of lms.models) for (const i of m.loaded_instances || []) rows.push({ m, i });
    setText("loadedHint", lms.reachable ? `${rows.length} instance${rows.length === 1 ? "" : "s"}` : "not connected");
    const tbody = $("loadedBody");
    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="8">${lms.reachable ? "Nothing loaded. Bionic loads a model on first use, or load one below." : "Not connected to LM Studio."}</td></tr>`;
      return;
    }
    tbody.innerHTML = rows.map(({ m, i }) => {
      const c = i.config || {};
      return `<tr>
          <td><span class="model-name" title="${esc(m.key)}">${esc(m.display_name || m.key)}</span></td>
          <td><code>${esc(i.id)}</code></td>
          <td class="num">${c.context_length ? c.context_length.toLocaleString() : "\u2014"}</td>
          <td class="num ${c.parallel > 1 ? "txt-warn" : ""}">${c.parallel ?? "\u2014"}</td>
          <td class="${c.flash_attention === false ? "txt-warn" : ""}">${yesNo(c.flash_attention)}</td>
          <td>${yesNo(c.offload_kv_cache_to_gpu)}</td>
          <td class="num">${c.eval_batch_size ?? "\u2014"}</td>
          <td class="row-actions"><button class="btn btn-xs" data-tune="${esc(m.key)}">Tune</button> <button class="btn btn-xs" data-unload="${esc(m.key)}" data-inst="${esc(i.id)}">Unload</button></td>
        </tr>`;
    }).join("");
  }
  function fillModelSelect() {
    const sel = $("tModel");
    const prev = sel.value;
    const llms = lms.models.filter((m) => m.type === "llm" || !m.type);
    llms.sort((a, b) => (b.loaded_instances || []).length - (a.loaded_instances || []).length || a.key.localeCompare(b.key));
    sel.innerHTML = llms.length ? llms.map((m) => `<option value="${esc(m.key)}">${(m.loaded_instances || []).length ? "\u25CF " : ""}${esc(m.display_name || m.key)}${m.quantization && m.quantization.name ? ` \xB7 ${esc(m.quantization.name)}` : ""}</option>`).join("") : '<option value="">(no models \u2014 connect to LM Studio)</option>';
    const want = params.get("model");
    if (want && !fillModelSelect.done) {
      const match = matchRestModel(want, llms);
      if (match) sel.value = match.key;
      else if (llms.length) log(`Could not match "${want}" to a model in LM Studio \u2014 pick it manually.`, "error");
    } else if (prev && llms.some((m) => m.key === prev)) sel.value = prev;
    onModelChange();
    if (want && !fillModelSelect.done && sel.value) {
      fillModelSelect.done = true;
      if (params.get("rec")) fillRecommended();
      if (params.get("ctx")) setCtx(Number(params.get("ctx")));
      if (params.get("fa")) $("tFa").checked = params.get("fa") === "1";
      if (params.get("parallel") && lms.cli) {
        $("tParUse").checked = true;
        $("tPar").disabled = false;
        $("tPar").value = params.get("parallel");
      }
      renderDiff();
      $("tune").scrollIntoView({ block: "start" });
    }
  }
  var selected = () => lms.models.find((m) => m.key === $("tModel").value) || null;
  var currentCfg = () => {
    const m = selected();
    const i = m && (m.loaded_instances || [])[0];
    return i ? i.config || {} : null;
  };
  function setCtx(n) {
    const sel = $("tCtx");
    if (!n) return;
    if (![...sel.options].some((o) => Number(o.value) === n)) {
      const o = document.createElement("option");
      o.value = n;
      o.textContent = `${n.toLocaleString()} (${ctxLabel(n)})`;
      sel.appendChild(o);
    }
    sel.value = String(n);
  }
  function onModelChange() {
    const m = selected();
    const sel = $("tCtx");
    if (!m) {
      sel.innerHTML = "";
      renderDiff();
      return;
    }
    const max = m.max_context_length || 131072;
    const steps = [4096, 8192, 16384, 24576, 32768, 49152, 65536, 98304, 131072, 196608, 262144].filter((s) => s <= max);
    sel.innerHTML = steps.map((s) => `<option value="${s}">${s.toLocaleString()} (${ctxLabel(s)})</option>`).join("");
    const cur = currentCfg();
    setCtx(cur && cur.context_length ? cur.context_length : Math.min(32768, max));
    $("tFa").checked = cur ? cur.flash_attention !== false : true;
    $("tKvGpu").checked = cur ? cur.offload_kv_cache_to_gpu !== false : true;
    const bits = [m.params_string, m.quantization && m.quantization.name, m.size_bytes ? `${(m.size_bytes / 1024 ** 3).toFixed(1)} GB file` : null, `max ${ctxLabel(max)} ctx`, m.capabilities && m.capabilities.trained_for_tool_use ? "tool use" : null, m.capabilities && m.capabilities.vision ? "vision" : null].filter(Boolean);
    setText("tModelInfo", `${m.key} \xB7 ${bits.join(" \xB7 ")}${cur ? " \xB7 loaded" : " \xB7 not loaded"}`);
    $("recNotes").innerHTML = "";
    $("estOut").classList.add("hidden");
    renderDiff();
  }
  function desired() {
    const cfg = { context_length: Number($("tCtx").value) || void 0, flash_attention: $("tFa").checked, offload_kv_cache_to_gpu: $("tKvGpu").checked };
    if ($("tParUse").checked) cfg.parallel = Number($("tPar").value) || 1;
    return cfg;
  }
  function renderDiff() {
    const m = selected();
    const tbody = $("diffBody");
    if (!m) {
      tbody.innerHTML = '<tr><td colspan="3">Pick a model</td></tr>';
      return;
    }
    const cur = currentCfg();
    const d = desired();
    const row = (name, now, next) => `<tr class="${String(now) !== String(next) ? "is-changed" : ""}"><td>${name}</td><td>${esc(now)}</td><td>${esc(next)}</td></tr>`;
    tbody.innerHTML = [
      row("State", cur ? "loaded" : "not loaded", "loaded"),
      row("Context length", cur && cur.context_length ? cur.context_length.toLocaleString() : "\u2014", d.context_length ? d.context_length.toLocaleString() : "default"),
      row("Flash attention", cur ? yesNo(cur.flash_attention) : "\u2014", d.parallel ? "model default" : yesNo(d.flash_attention)),
      row("KV cache on GPU", cur ? yesNo(cur.offload_kv_cache_to_gpu) : "\u2014", d.parallel ? "model default" : yesNo(d.offload_kv_cache_to_gpu)),
      row("Parallel slots", cur && cur.parallel != null ? cur.parallel : "\u2014", d.parallel ? d.parallel : cur && cur.parallel != null ? `${cur.parallel} (unchanged)` : "default")
    ].join("");
  }
  function fillRecommended() {
    const m = selected();
    if (!m) return;
    const models = perf && perf.models || [];
    const logModel = models.find((x) => x.name && matchRestModel(x.name, [m]) === m) || null;
    const cur = currentCfg();
    const entry = logModel || { name: m.key, lastCtx: cur ? cur.context_length : 32768, context: {} };
    const rec = recommendSettings({ ...entry, lastCtx: cur && cur.context_length || entry.lastCtx }, machine);
    setCtx(Math.min(rec.context_length, m.max_context_length || rec.context_length));
    $("tFa").checked = true;
    $("tKvGpu").checked = rec.fitsVram;
    if (lms.cli && (!cur || cur.parallel !== 1)) {
      $("tParUse").checked = true;
      $("tPar").disabled = false;
      $("tPar").value = 1;
    }
    const notes = [...rec.notes];
    if (!logModel) notes.unshift("No history for this model in your logs \u2014 based on its size only.");
    if (!lms.cli && (!cur || cur.parallel > 1)) notes.push("Install the lms CLI to also set parallel slots to 1.");
    $("recNotes").innerHTML = notes.map((n) => `<li>${esc(n)}</li>`).join("");
    renderDiff();
  }
  async function doEstimate() {
    const m = selected();
    if (!m) return;
    const out = $("estOut");
    out.classList.remove("hidden");
    out.dataset.level = "good";
    out.textContent = "Estimating\u2026";
    try {
      const r = await postJson("/api/lms/estimate", { model: m.key, context_length: desired().context_length });
      const vram = machine.vramGb;
      out.dataset.level = r.fits === false ? "crit" : r.gpuGb != null && vram && r.gpuGb > vram - 0.8 ? "warn" : "good";
      out.textContent = r.gpuGb != null ? `LM Studio estimate: ${r.gpuGb} GB GPU \xB7 ${r.totalGb} GB total${vram ? ` (you have ${vram} GB VRAM)` : ""}. ${r.fits === false ? "Blocked by guardrails." : ""}` : r.raw;
      log(`Estimate for ${m.key} @ ${desired().context_length}: ${r.gpuGb ?? "?"} GB GPU / ${r.totalGb ?? "?"} GB total`);
    } catch (e) {
      out.dataset.level = "crit";
      out.textContent = e.message;
      log(e.message, "error");
    }
  }
  function askApply() {
    if (!selected()) return;
    const cur = currentCfg();
    setText("confirmText", cur ? "This will unload the model \u2014 any Bionic request running on it stops \u2014 and load it again with the new settings. Continue?" : "This will load the model with the settings shown. Continue?");
    $("confirmBox").classList.remove("hidden");
    $("confirmYes").focus();
  }
  async function doApply() {
    $("confirmBox").classList.add("hidden");
    const m = selected();
    if (!m) return;
    const d = desired();
    $("applyBtn").disabled = true;
    log(`Reloading ${m.key} with ${JSON.stringify(d)}\u2026`);
    try {
      const r = await postJson("/api/lms/load", { model: m.key, ...d });
      const now = (r.now || [])[0];
      log(`Loaded ${m.key} via ${r.result.via}${r.result.load_time_seconds ? ` in ${r.result.load_time_seconds.toFixed ? r.result.load_time_seconds.toFixed(1) : r.result.load_time_seconds}s` : ""}${now ? ` \u2014 context ${now.config.context_length}, parallel ${now.config.parallel ?? "?"}` : ""}`, "ok");
    } catch (e) {
      log(`Load failed: ${e.message}`, "error");
    }
    $("applyBtn").disabled = false;
    await loadStatus();
  }
  async function doUnload(key, inst) {
    if (!window.confirm(`Unload ${key}? Any running Bionic request on it will stop.`)) return;
    try {
      const r = await postJson("/api/lms/unload", { model: key, instance_id: inst });
      log(`Unloaded ${r.unloaded.join(", ")}`, "ok");
    } catch (e) {
      log(`Unload failed: ${e.message}`, "error");
    }
    await loadStatus();
  }
  document.addEventListener("DOMContentLoaded", async () => {
    const themeToggle = $("themeToggle");
    setIconElements(themeToggle);
    applyTheme(document.documentElement.getAttribute("data-theme") || "dark");
    if (themeToggle) themeToggle.addEventListener("click", toggleTheme);
    $("refreshBtn").addEventListener("click", () => loadStatus(true));
    $("urlSave").addEventListener("click", async () => {
      try {
        await postJson("/api/lms/config", { url: $("lmsUrl").value.trim() });
        log(`Server URL set to ${$("lmsUrl").value.trim()}`, "ok");
      } catch (e) {
        log(e.message, "error");
      }
      loadStatus(true);
    });
    $("urlAuto").addEventListener("click", async () => {
      try {
        await postJson("/api/lms/config", { url: null });
        log("Server URL: auto-detect (1234, 1235)", "ok");
      } catch (e) {
        log(e.message, "error");
      }
      loadStatus(true);
    });
    $("tModel").addEventListener("change", onModelChange);
    $("tuneForm").addEventListener("input", renderDiff);
    $("tParUse").addEventListener("change", () => {
      $("tPar").disabled = !$("tParUse").checked;
      renderDiff();
    });
    $("recBtn").addEventListener("click", fillRecommended);
    $("estBtn").addEventListener("click", doEstimate);
    $("applyBtn").addEventListener("click", askApply);
    $("confirmYes").addEventListener("click", doApply);
    $("confirmNo").addEventListener("click", () => $("confirmBox").classList.add("hidden"));
    document.addEventListener("click", (e) => {
      const t = e.target.closest("[data-tune]");
      if (t) {
        $("tModel").value = t.dataset.tune;
        onModelChange();
        $("tune").scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      const u = e.target.closest("[data-unload]");
      if (u) doUnload(u.dataset.unload, u.dataset.inst);
    });
    await loadPerfAndMachine();
    await loadStatus();
    setInterval(() => {
      if (document.visibilityState === "visible") loadStatus(false);
    }, 15e3);
  });
})();
