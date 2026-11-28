// Pure helpers for the model memory / speed calculator and model-name parsing.
// No DOM access here so it can be unit-tested.

// Effective bits per weight for common GGUF quantizations (llama.cpp averages,
// including block scales). Approximate — real files vary a few percent.
export const QUANTS = [
    { id: 'F16',      bpw: 16.0,  note: 'Full half precision. Reference quality, huge.' },
    { id: 'BF16',     bpw: 16.0,  note: 'Like F16, different number range.' },
    { id: 'Q8_0',     bpw: 8.5,   note: 'Practically lossless. 2x smaller than F16.' },
    { id: 'Q6_K',     bpw: 6.56,  note: 'Near-lossless. Good if it fits.' },
    { id: 'Q5_K_M',   bpw: 5.69,  note: 'Very small quality loss.' },
    { id: 'Q4_K_M',   bpw: 4.89,  note: 'The usual sweet spot: size vs quality.' },
    { id: 'Q4_0',     bpw: 4.55,  note: 'Older 4-bit, fast on some CPUs/ARM.' },
    { id: 'MXFP4',    bpw: 4.25,  note: '4-bit float format used by gpt-oss.' },
    { id: 'IQ4_XS',   bpw: 4.25,  note: 'Importance-matrix 4-bit, smaller than Q4_K_M.' },
    { id: 'Q3_K_L',   bpw: 4.27,  note: 'Largest 3-bit mix; a step below Q4_K_M.' },
    { id: 'Q3_K_M',   bpw: 3.91,  note: 'Noticeable loss; use when RAM is tight.' },
    { id: 'IQ3_XXS',  bpw: 3.06,  note: 'Aggressive; OK for big models (30B+).' },
    { id: 'Q2_K',     bpw: 2.96,  note: 'Large quality loss on small models.' },
    { id: 'IQ2_XXS',  bpw: 2.06,  note: 'Only sensible for very large models.' },
    { id: 'TQ1_0',    bpw: 1.69,  note: 'Ternary (-1/0/1) — needs models trained for it.' },
    { id: 'Q1_0',     bpw: 1.13,  note: '1-bit — only for models trained 1-bit (e.g. Bonsai).' },
];

export const KV_TYPES = [
    { id: 'f16',  bytes: 2.0,    label: 'F16 (default)' },
    { id: 'q8_0', bytes: 1.0625, label: 'Q8_0 (≈½ memory)' },
    { id: 'q4_0', bytes: 0.5625, label: 'Q4_0 (≈¼ memory)' },
];

// Architecture presets (layers, KV heads, head dim). Values from the models'
// published configs. Unknown models fall back to estimateArch().
export const PRESETS = [
    { id: 'qwen3-coder-30b-a3b', name: 'Qwen3-Coder 30B-A3B (MoE)', params: 30.5, active: 3.3, layers: 48, kvHeads: 4, headDim: 128, quant: 'Q4_K_M' },
    { id: 'gpt-oss-20b',         name: 'gpt-oss 20B (MoE)',         params: 20.9, active: 3.6, layers: 24, kvHeads: 8, headDim: 64,  quant: 'MXFP4', kvFactor: 0.5 },
    { id: 'gpt-oss-120b',        name: 'gpt-oss 120B (MoE)',        params: 117,  active: 5.1, layers: 36, kvHeads: 8, headDim: 64,  quant: 'MXFP4', kvFactor: 0.5 },
    { id: 'qwen3-32b',           name: 'Qwen3 32B (dense)',         params: 32.8, active: 32.8, layers: 64, kvHeads: 8, headDim: 128, quant: 'Q4_K_M' },
    { id: 'qwen3-14b',           name: 'Qwen3 14B (dense)',         params: 14.8, active: 14.8, layers: 40, kvHeads: 8, headDim: 128, quant: 'Q4_K_M' },
    { id: 'qwen3-8b',            name: 'Qwen3 8B (dense)',          params: 8.2,  active: 8.2,  layers: 36, kvHeads: 8, headDim: 128, quant: 'Q4_K_M' },
    { id: 'llama-3.1-8b',        name: 'Llama 3.1 8B (dense)',      params: 8.0,  active: 8.0,  layers: 32, kvHeads: 8, headDim: 128, quant: 'Q4_K_M' },
    { id: 'deepseek-7b',         name: 'DeepSeek Coder 7B (dense)', params: 6.9,  active: 6.9,  layers: 30, kvHeads: 32, headDim: 128, quant: 'Q4_K_M' },
];

// Memory bandwidth presets in GB/s (spec values; real-world is lower).
export const GPUS = [
    { id: 'none',     name: 'No GPU (CPU only)', vramGb: 0,  bw: 0 },
    { id: 'rtx5090',  name: 'RTX 5090 (32 GB)',  vramGb: 32, bw: 1792, match: /5090/ },
    { id: 'rtx5080',  name: 'RTX 5080 (16 GB)',  vramGb: 16, bw: 960,  match: /5080/ },
    { id: 'rtx5070ti',name: 'RTX 5070 Ti (16 GB)', vramGb: 16, bw: 896, match: /5070 ti/i },
    { id: 'rtx4090',  name: 'RTX 4090 (24 GB)',  vramGb: 24, bw: 1008, match: /4090/ },
    { id: 'rtx4080',  name: 'RTX 4080 (16 GB)',  vramGb: 16, bw: 717,  match: /4080/ },
    { id: 'rtx4070',  name: 'RTX 4070 (12 GB)',  vramGb: 12, bw: 504,  match: /4070/ },
    { id: 'rtx4060',  name: 'RTX 4060 (8 GB)',   vramGb: 8,  bw: 272,  match: /4060/ },
    { id: 'rtx3090',  name: 'RTX 3090 (24 GB)',  vramGb: 24, bw: 936,  match: /3090/ },
    { id: 'rtx3060',  name: 'RTX 3060 (12 GB)',  vramGb: 12, bw: 360,  match: /3060/ },
];
export const RAM_TYPES = [
    { id: 'ddr4', name: 'DDR4 dual-channel (~50 GB/s)', bw: 50 },
    { id: 'ddr5', name: 'DDR5 dual-channel (~80 GB/s)', bw: 80 },
    { id: 'm-pro', name: 'Apple M Pro unified (~200 GB/s)', bw: 200 },
    { id: 'm-max', name: 'Apple M Max unified (~400 GB/s)', bw: 400 },
];

/** Pull quant / size / MoE info out of a GGUF file name. */
export function parseModelName(name) {
    const s = String(name || '');
    const q = s.match(/(IQ\d_[A-Z]+|Q\d_K_[SML]|Q\d_K|Q\d_\d|MXFP4|BF16|F16|TQ\d_0)/i);
    const moe = s.match(/(\d+(?:\.\d+)?)B[-_]A(\d+(?:\.\d+)?)B/i);
    const size = moe ? null : s.match(/(?:^|[-_\s])(\d+(?:\.\d+)?)[bB](?=[-_.\s]|$)/);
    // "Q4_K" without size suffix is treated as the common _M variant.
    const quant = q ? q[1].toUpperCase().replace(/^Q(\d)_K$/, 'Q$1_K_M') : null;
    return {
        quant,
        params: moe ? Number(moe[1]) : size ? Number(size[1]) : null,
        active: moe ? Number(moe[2]) : null,
        moe: !!moe || /gpt-oss/i.test(s),
        vision: /vl|vision|mmproj/i.test(s),
    };
}

export function bpwOf(quantId) {
    const q = QUANTS.find((x) => x.id === String(quantId || '').toUpperCase());
    return q ? q.bpw : 4.89;
}

/** Rough architecture guess for dense models when no preset is known. */
export function estimateArch(params) {
    const p = Number(params) || 7;
    if (p <= 4) return { layers: 28, kvHeads: 8, headDim: 128 };
    if (p <= 9) return { layers: 32, kvHeads: 8, headDim: 128 };
    if (p <= 15) return { layers: 40, kvHeads: 8, headDim: 128 };
    if (p <= 35) return { layers: 64, kvHeads: 8, headDim: 128 };
    if (p <= 75) return { layers: 80, kvHeads: 8, headDim: 128 };
    return { layers: 96, kvHeads: 8, headDim: 128 };
}

/**
 * Memory + speed estimate.
 * @returns {{ weightsGb, kvGb, overheadGb, totalGb, gpuGb, cpuGb, offloadPct,
 *            fitsVram, fitsTotal, genTps, verdict }}
 */
export function estimate(i) {
    const params = Math.max(0.1, Number(i.params) || 0);
    const active = Math.min(params, Math.max(0.1, Number(i.active) || params));
    const bpw = Number(i.bpw) || 4.89;
    const ctx = Math.max(256, Number(i.ctx) || 4096);
    const layers = Math.max(1, Number(i.layers) || 32);
    const kvHeads = Math.max(1, Number(i.kvHeads) || 8);
    const headDim = Math.max(16, Number(i.headDim) || 128);
    const kvBytes = Number(i.kvBytes) || 2;
    const kvFactor = Number(i.kvFactor) || 1; // <1 for sliding-window layers
    const vramGb = Math.max(0, Number(i.vramGb) || 0);
    const ramGb = Math.max(0, Number(i.ramGb) || 0);
    const gpuBw = Math.max(0, Number(i.gpuBw) || 0);
    const ramBw = Math.max(1, Number(i.ramBw) || 50);
    const vision = !!i.vision;

    const GB = 1024 ** 3;
    const weightsGb = (params * 1e9 * bpw) / 8 / GB;
    const kvGb = (2 * layers * kvHeads * headDim * ctx * kvBytes * kvFactor) / GB;
    const overheadGb = 0.6 + weightsGb * 0.03 + (vision ? 0.9 : 0); // compute buffers, runtime, mmproj
    const totalGb = weightsGb + kvGb + overheadGb;

    // Keep ~0.8 GB VRAM for the OS/desktop.
    const usableVram = Math.max(0, vramGb - 0.8);
    const gpuGb = Math.min(totalGb, usableVram);
    const cpuGb = totalGb - gpuGb;
    const offloadPct = totalGb > 0 ? Math.round((100 * gpuGb) / totalGb) : 0;

    // Generation is memory-bandwidth bound: each token reads the active
    // weights once (+ KV cache). Practical efficiency ≈ 55% of spec.
    const activeGb = (active * 1e9 * bpw) / 8 / GB;
    const perTokenGb = activeGb + kvGb * 0.5; // half-full context on average
    const gpuShare = totalGb > 0 ? gpuGb / totalGb : 0;
    const eff = 0.55;
    const tGpu = gpuBw > 0 ? (perTokenGb * gpuShare) / (gpuBw * eff) : Infinity;
    const tCpu = (perTokenGb * (1 - gpuShare)) / (ramBw * eff);
    const t = (gpuBw > 0 && gpuShare > 0 ? tGpu : 0) + (gpuShare < 1 ? tCpu : 0);
    const genTps = t > 0 && Number.isFinite(t) ? 1 / t : null;

    const fitsVram = totalGb <= usableVram;
    const fitsTotal = totalGb <= usableVram + Math.max(0, ramGb - 6); // leave 6 GB for OS + apps
    let verdict;
    if (fitsVram) verdict = { level: 'good', text: 'Fits fully in VRAM — fastest setup.' };
    else if (!fitsTotal) verdict = { level: 'crit', text: 'Does not fit in VRAM + RAM. Use a smaller quant, a smaller model or less context.' };
    else if (offloadPct >= 80) verdict = { level: 'warn', text: `Mostly on GPU (${offloadPct}%). Small slowdown from the part in system RAM.` };
    else verdict = { level: 'warn', text: `Only ${offloadPct}% on GPU — expect a big slowdown. Lower context or quant.` };

    return { weightsGb, kvGb, overheadGb, totalGb, gpuGb, cpuGb, offloadPct, fitsVram, fitsTotal, genTps, verdict };
}

/** Find an architecture preset whose id matches a model file name. */
export function matchPreset(name) {
    const n = String(name || '').toLowerCase().replace(/[-_.\s]/g, '');
    return PRESETS.find((p) => n.includes(p.id.replace(/[-.]/g, ''))) || null;
}

/** Bucket a context length into the KV estimate (fallback 8k). */
function ctxOf(m) { return m.lastCtx || (m.context && m.context.limit) || 8192; }

/**
 * Combine what the logs measured with what the calculator predicts for this
 * machine, and decide whether the model is worth keeping.
 *
 * @param {object} m        model entry from /api/performance-data
 * @param {object} machine  { vramGb, ramGb, gpuBw, ramBw }
 * @returns {{ info, arch, archSource, est, estQ8, score, verdict, reasons, actions, efficiency, lowData }}
 */
export function assessModel(m, machine) {
    const info = parseModelName(m.name);
    const preset = matchPreset(m.name);
    const params = preset ? preset.params : info.params;
    const active = preset ? preset.active : (info.active || params);
    const arch = preset ? { layers: preset.layers, kvHeads: preset.kvHeads, headDim: preset.headDim } : estimateArch(params || 7);
    const archSource = preset ? 'preset' : params ? 'estimated' : 'unknown';
    const quant = info.quant || (preset && preset.quant) || 'Q4_K_M';
    const ctx = ctxOf(m);

    const base = {
        params: params || 7, active: active || params || 7, bpw: bpwOf(quant), ctx,
        layers: arch.layers, kvHeads: arch.kvHeads, headDim: arch.headDim,
        kvBytes: 2, kvFactor: preset && preset.kvFactor ? preset.kvFactor : 1, vision: !!m.vision,
        vramGb: machine.vramGb, ramGb: machine.ramGb, gpuBw: machine.vramGb > 0 ? machine.gpuBw : 0, ramBw: machine.ramBw,
    };
    const est = estimate(base);
    const estQ8 = estimate({ ...base, kvBytes: 1.0625 });
    const est32k = ctx > 32768 ? estimate({ ...base, ctx: 32768, kvBytes: 1.0625 }) : null;

    const reasons = [];   // { level: good|warn|bad, text }
    const actions = [];   // concrete suggestions
    let score = 0;
    const lowData = (m.tasks || 0) < 5;

    // 1. Speed (interactive agent use)
    const g = m.genTps;
    if (g == null) reasons.push({ level: 'warn', text: 'No generation speed measured yet.' });
    else if (g >= 25) { score += 3; reasons.push({ level: 'good', text: `Fast: ${g.toFixed(1)} tok/s generation.` }); }
    else if (g >= 12) { score += 2; reasons.push({ level: 'good', text: `Usable speed: ${g.toFixed(1)} tok/s.` }); }
    else if (g >= 6) { score += 0; reasons.push({ level: 'warn', text: `Slow for agent work: ${g.toFixed(1)} tok/s.` }); }
    else { score -= 2; reasons.push({ level: 'bad', text: `Very slow: ${g.toFixed(1)} tok/s — long tasks will take minutes per step.` }); }

    // Measured vs predicted speed. If the model runs much FASTER than the
    // estimate, our architecture guess (layers / KV heads) is too pessimistic,
    // so treat the memory numbers as uncertain instead of penalising.
    const efficiency = g != null && est.genTps ? g / est.genTps : null;
    const uncertain = efficiency != null && efficiency > 1.5;

    // 2. Fit on this machine at the context it was loaded with
    if (uncertain) {
        reasons.push({ level: 'warn', text: `Memory estimate uncertain (${archSource} architecture): measured speed is ${efficiency.toFixed(1)}× the estimate, so it likely fits better than the ${est.totalGb.toFixed(1)} GB shown. Trust the measured numbers.` });
    } else if (est.fitsVram) { score += 2; reasons.push({ level: 'good', text: `Fits in VRAM at ${Math.round(ctx / 1024)}k context (${est.totalGb.toFixed(1)} GB).` }); }
    else if (!est.fitsTotal) { score -= 3; reasons.push({ level: 'bad', text: `Needs ~${est.totalGb.toFixed(1)} GB — more than VRAM + free RAM.` }); }
    else if (est.offloadPct >= 80) { score += 1; reasons.push({ level: 'warn', text: `${est.offloadPct}% on GPU at ${Math.round(ctx / 1024)}k context; the rest runs from RAM.` }); }
    else { score -= 1; reasons.push({ level: 'warn', text: `Only ${est.offloadPct}% fits on the GPU at ${Math.round(ctx / 1024)}k context.` }); }
    if (!est.fitsVram && !uncertain) {
        if (estQ8.fitsVram) actions.push('Set K/V cache to Q8_0 — it then fits fully in VRAM.');
        else if (est32k && est32k.fitsVram) actions.push(`Load with 32k context + Q8_0 KV cache (≈${est32k.totalGb.toFixed(1)} GB) instead of ${Math.round(ctx / 1024)}k — fits in VRAM.`);
        else if (est32k) actions.push(`Lower context to 32k and use Q8_0 KV cache to cut ~${(est.totalGb - est32k.totalGb).toFixed(1)} GB.`);
        if (['Q8_0', 'Q6_K', 'Q5_K_M', 'F16', 'BF16'].includes(quant)) actions.push('Try the Q4_K_M version of this model.');
    }

    // 3. Measured vs predicted speed → is the hardware being used well?
    if (efficiency != null) {
        if (efficiency < 0.3 && !lowData) {
            score -= 1;
            reasons.push({ level: 'warn', text: `Runs at ${Math.round(efficiency * 100)}% of the speed this hardware should give — likely spilling to RAM, too many parallel slots or CPU threads contention.` });
            if ((m.lastSlots || 1) > 1) actions.push(`Set parallel slots to 1 (currently ${m.lastSlots}).`);
        }
    }

    // 4. Context behaviour
    const c = m.context || {};
    if (c.peakPct != null && c.peakPct >= 0.95) {
        score -= 1;
        reasons.push({ level: 'warn', text: `Hit the context limit (peak ${Math.round(c.peakPct * 100)}%, ${c.nearLimit} requests ≥80%).` });
        actions.push('Use the bionic-rag search tool and start fresh chats per task to keep context small.');
    }
    if (c.cacheReusePct != null && c.cacheReusePct >= 0.6) reasons.push({ level: 'good', text: `Prompt cache reuse ${Math.round(c.cacheReusePct * 100)}%.` });

    // 5. Reliability
    const tasks = Math.max(1, m.tasks || 0);
    const errRate = (m.errors || 0) / tasks;
    if (m.errors && errRate >= 0.05) {
        score -= 2;
        reasons.push({ level: 'bad', text: `${m.errors} errors in ${m.tasks} requests (${Math.round(errRate * 100)}%) — often a chat-template / tool-calling problem.` });
        actions.push('Update the model or LM Studio runtime; check the Jinja template errors in Health & warnings.');
    } else if (m.errors) {
        reasons.push({ level: 'warn', text: `${m.errors} error${m.errors === 1 ? '' : 's'} logged.` });
    } else if (!lowData) {
        score += 1;
        reasons.push({ level: 'good', text: 'No errors logged.' });
    }
    if (m.truncated) reasons.push({ level: 'warn', text: `${m.truncated} truncated responses.` });
    if (m.draft && m.draft.acceptance >= 0.5) reasons.push({ level: 'good', text: `Speculative decoding helps: ${Math.round(m.draft.acceptance * 100)}% draft acceptance.` });

    let verdict;
    if (lowData && score >= 2) verdict = { id: 'try', label: 'Promising — needs more runs', level: 'info' };
    else if (score >= 4) verdict = { id: 'keep', label: 'Recommended', level: 'good' };
    else if (score >= 1) verdict = { id: 'tweak', label: 'Keep, with tweaks', level: 'warn' };
    else verdict = { id: 'drop', label: 'Not recommended', level: 'bad' };
    if (verdict.id === 'keep' && actions.length) verdict = { id: 'keep', label: 'Recommended (tune settings)', level: 'good' };

    return { info: { ...info, params, active, quant }, arch, archSource, ctx, est, estQ8, score, verdict, reasons, actions: [...new Set(actions)], efficiency, uncertain, lowData };
}


/**
 * Suggest load settings for a model from the logs on this machine.
 * Picks the largest context (≤ what it was loaded with) that fits in VRAM,
 * but tries to keep ≥ 1.25 × the peak context actually used.
 * @returns {{ context_length, flash_attention, offload_kv_cache_to_gpu, parallel, notes: string[], fitsVram: boolean, totalGb: number }}
 */
export function recommendSettings(m, machine) {
    const info = parseModelName(m.name);
    const preset = matchPreset(m.name);
    const params = preset ? preset.params : (info.params || 7);
    const arch = preset ? preset : estimateArch(params);
    const quant = info.quant || (preset && preset.quant) || 'Q4_K_M';
    const base = {
        params, active: preset ? preset.active : (info.active || params), bpw: bpwOf(quant),
        layers: arch.layers, kvHeads: arch.kvHeads, headDim: arch.headDim,
        kvBytes: 2, kvFactor: preset && preset.kvFactor ? preset.kvFactor : 1, vision: !!m.vision,
        vramGb: machine.vramGb, ramGb: machine.ramGb, gpuBw: machine.gpuBw, ramBw: machine.ramBw,
    };
    const current = m.lastCtx || 32768;
    const peak = (m.context && m.context.peakUsed) || 0;
    if (!machine.vramGb) {
        // CPU-only: VRAM fit is irrelevant; keep context moderate to save RAM and time.
        const c = Math.min(current, 32768);
        const e = estimate({ ...base, ctx: c });
        return {
            context_length: c, flash_attention: true, offload_kv_cache_to_gpu: false, parallel: 1, fitsVram: false, totalGb: e.totalGb,
            notes: ['No GPU detected — the model runs from system RAM.', `Context capped at ${Math.round(c / 1024)}k (≈${e.totalGb.toFixed(1)} GB RAM) to keep prompts fast.`, 'Flash attention on, 1 parallel slot.'],
        };
    }
    const steps = [262144, 131072, 98304, 65536, 49152, 32768, 24576, 16384, 8192, 4096];
    const candidates = [...new Set([current, ...steps.filter((c) => c < current)])].sort((a, b) => b - a);
    const notes = [];
    let pick = null;
    for (const c of candidates) {
        const e = estimate({ ...base, ctx: c });
        if (e.fitsVram) { pick = { c, e }; break; }
    }
    if (!pick) {
        const c = Math.max(8192, candidates[candidates.length - 1]);
        pick = { c, e: estimate({ ...base, ctx: c }) };
        notes.push('Even small contexts do not fit fully in VRAM — consider a smaller quant or model.');
    }
    if (pick.c < current) notes.push(`Context ${Math.round(current / 1024)}k → ${Math.round(pick.c / 1024)}k so weights + KV cache fit in VRAM (≈${pick.e.totalGb.toFixed(1)} GB).`);
    else notes.push(`Current context ${Math.round(current / 1024)}k already fits (≈${pick.e.totalGb.toFixed(1)} GB).`);
    if (peak && peak > pick.c * 0.8) notes.push(`Heads-up: your peak usage was ${Math.round(peak / 1024)}k tokens — use bionic-rag / fresh chats so requests stay smaller.`);
    if (!preset) notes.push('Architecture estimated from the model size — use "Estimate memory" for LM Studio’s own number.');
    notes.push('Flash attention on, KV cache on GPU, 1 parallel slot (single-user agent work).');
    return { context_length: pick.c, flash_attention: true, offload_kv_cache_to_gpu: true, parallel: 1, notes, fitsVram: pick.e.fitsVram, totalGb: pick.e.totalGb };
}


// ------------------------------------------------------------------ download advisor
// Starting catalog. `download` is what LM Studio's POST /api/v1/models/download
// accepts: a catalog id, or a Hugging Face link + quantization.
// Architecture values are from the models' published configs.
const STD_QUANTS = ['Q3_K_L', 'Q4_K_M', 'Q6_K', 'Q8_0'];
export const CATALOG = [
    { id: 'gpt-oss-20b', name: 'gpt-oss 20B', publisher: 'OpenAI', tags: ['general', 'reasoning', 'tools'], params: 20.9, active: 3.6, layers: 24, kvHeads: 8, headDim: 64, kvFactor: 0.5, maxCtx: 131072,
      blurb: 'Fast MoE reasoning model with strong tool calling. Ships in MXFP4.', quants: ['MXFP4'], download: { model: 'openai/gpt-oss-20b' } },
    { id: 'gpt-oss-120b', name: 'gpt-oss 120B', publisher: 'OpenAI', tags: ['general', 'reasoning', 'tools'], params: 117, active: 5.1, layers: 36, kvHeads: 8, headDim: 64, kvFactor: 0.5, maxCtx: 131072,
      blurb: 'Much stronger big brother; needs ~64 GB+ of RAM + VRAM.', quants: ['MXFP4'], download: { model: 'openai/gpt-oss-120b' } },
    { id: 'qwen3-coder-30b-a3b', name: 'Qwen3-Coder 30B-A3B', publisher: 'Qwen', tags: ['coding', 'tools', 'agent'], params: 30.5, active: 3.3, layers: 48, kvHeads: 4, headDim: 128, maxCtx: 262144,
      blurb: 'MoE coding agent model — fast even when partly in RAM.', quants: STD_QUANTS, download: { hf: 'https://huggingface.co/lmstudio-community/Qwen3-Coder-30B-A3B-Instruct-GGUF' } },
    { id: 'qwen3-32b', name: 'Qwen3 32B', publisher: 'Qwen', tags: ['general', 'reasoning', 'coding'], params: 32.8, active: 32.8, layers: 64, kvHeads: 8, headDim: 128, maxCtx: 131072,
      blurb: 'Dense all-rounder; slow unless it fits in VRAM.', quants: STD_QUANTS, download: { hf: 'https://huggingface.co/lmstudio-community/Qwen3-32B-GGUF' } },
    { id: 'qwen3-14b', name: 'Qwen3 14B', publisher: 'Qwen', tags: ['general', 'reasoning'], params: 14.8, active: 14.8, layers: 40, kvHeads: 8, headDim: 128, maxCtx: 131072,
      blurb: 'Good balance for 12–16 GB GPUs.', quants: STD_QUANTS, download: { hf: 'https://huggingface.co/lmstudio-community/Qwen3-14B-GGUF' } },
    { id: 'qwen3-8b', name: 'Qwen3 8B', publisher: 'Qwen', tags: ['general', 'fast'], params: 8.2, active: 8.2, layers: 36, kvHeads: 8, headDim: 128, maxCtx: 131072,
      blurb: 'Small and quick; fine for simple tasks and testing.', quants: STD_QUANTS, download: { hf: 'https://huggingface.co/lmstudio-community/Qwen3-8B-GGUF' } },
    { id: 'deepseek-r1-qwen3-8b', name: 'DeepSeek-R1-0528 Qwen3 8B', publisher: 'DeepSeek', tags: ['reasoning', 'fast'], params: 8.2, active: 8.2, layers: 36, kvHeads: 8, headDim: 128, maxCtx: 131072,
      blurb: 'Small reasoning model distilled from DeepSeek-R1; thinks before answering.', quants: STD_QUANTS, download: { hf: 'https://huggingface.co/lmstudio-community/DeepSeek-R1-0528-Qwen3-8B-GGUF' } },
    { id: 'mistral-small-3.2', name: 'Mistral Small 3.2 24B', publisher: 'Mistral', tags: ['general', 'tools', 'vision'], params: 23.6, active: 23.6, layers: 40, kvHeads: 8, headDim: 128, maxCtx: 131072,
      blurb: 'Dense 24B with vision and solid instruction following.', quants: STD_QUANTS, download: { hf: 'https://huggingface.co/lmstudio-community/Mistral-Small-3.2-24B-Instruct-2506-GGUF' } },
    { id: 'llama-3.1-8b', name: 'Llama 3.1 8B Instruct', publisher: 'Meta', tags: ['general', 'fast'], params: 8.0, active: 8.0, layers: 32, kvHeads: 8, headDim: 128, maxCtx: 131072,
      blurb: 'Classic small model; widely supported.', quants: STD_QUANTS, download: { hf: 'https://huggingface.co/lmstudio-community/Meta-Llama-3.1-8B-Instruct-GGUF' } },
    { id: 'nomic-embed', name: 'Nomic Embed Text v1.5', publisher: 'Nomic', tags: ['embedding'], embedding: true, params: 0.14, active: 0.14, layers: 12, kvHeads: 12, headDim: 64, maxCtx: 2048,
      blurb: 'Embedding model used by bionic-rag for semantic search (~150 MB).', quants: ['Q8_0'], download: { hf: 'https://huggingface.co/nomic-ai/nomic-embed-text-v1.5-GGUF' } },
];

/**
 * For one catalog model, pick the best quant for this machine at `ctx`:
 * the highest-quality quant that fits fully in VRAM; otherwise the one that
 * fits in VRAM + RAM with the most on the GPU.
 */
export function adviseModel(entry, ctx, machine) {
    const c = Math.min(ctx, entry.maxCtx || ctx);
    const options = entry.quants.map((q) => {
        const e = estimate({
            params: entry.params, active: entry.active, bpw: bpwOf(q), ctx: entry.embedding ? Math.min(c, 2048) : c,
            layers: entry.layers, kvHeads: entry.kvHeads, headDim: entry.headDim, kvBytes: 2, kvFactor: entry.kvFactor || 1,
            vramGb: machine.vramGb, ramGb: machine.ramGb, gpuBw: machine.vramGb > 0 ? machine.gpuBw : 0, ramBw: machine.ramBw,
        });
        return { quant: q, bpw: bpwOf(q), est: e };
    });
    const byQuality = [...options].sort((a, b) => b.bpw - a.bpw);
    const best = byQuality.find((o) => o.est.fitsVram) || [...options].filter((o) => o.est.fitsTotal).sort((a, b) => b.est.offloadPct - a.est.offloadPct || b.bpw - a.bpw)[0] || [...options].sort((a, b) => a.est.totalGb - b.est.totalGb)[0];
    const fit = best.est.fitsVram ? 'fits' : best.est.fitsTotal ? 'partial' : 'no';
    return { entry, ctx: c, best, options, fit };
}
