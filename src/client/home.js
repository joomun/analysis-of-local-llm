// Home hub: health summary cards, "your models", quant table and calculator.
import { applyTheme, toggleTheme, setIconElements } from './ui/theme.js';
import { QUANTS, KV_TYPES, PRESETS, GPUS, RAM_TYPES, parseModelName, bpwOf, estimateArch, estimate } from './home/calc.js';

const $ = (id) => document.getElementById(id);
const setText = (id, v) => { const e = $(id); if (e) e.textContent = v; };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const gb = (v, d = 1) => (v === null || v === undefined || !Number.isFinite(v) ? '–' : `${v.toFixed(d)} GB`);
const pct = (v) => (v === null || v === undefined ? '–' : `${Math.round(v * 100)}%`);

let perf = null;
let sys = null;

// ------------------------------------------------------------------ health
function setMeter(id, p) {
    const bar = $(id);
    if (!bar) return;
    const v = Math.max(0, Math.min(100, p || 0));
    bar.style.width = `${v}%`;
    bar.classList.toggle('is-warn', v >= 75 && v < 90);
    bar.classList.toggle('is-crit', v >= 90);
}
function setCardLevel(key, level) {
    const card = document.querySelector(`.hcard[data-key="${key}"]`);
    if (card) card.dataset.level = level || '';
}

function lastActivity(p) {
    const tl = p && p.context && p.context.timeline;
    const last = tl && tl.length ? tl[tl.length - 1] : null;
    const sessions = (p && p.sessions) || [];
    const lastSession = sessions.length ? sessions[sessions.length - 1] : null;
    return { last, lastSession };
}

function ago(ts) {
    if (!ts) return '';
    const t = new Date(String(ts).replace(' ', 'T')).getTime();
    if (!Number.isFinite(t)) return '';
    const s = Math.max(0, (Date.now() - t) / 1000);
    if (s < 90) return 'just now';
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`;
    return `${Math.round(s / 86400)} d ago`;
}

function renderHealth() {
    const issues = [];
    if (perf) {
        const { last, lastSession } = lastActivity(perf);
        const model = (last && last.model) || (lastSession && lastSession.model) || '—';
        setText('hModel', model);
        $('hModel').title = model;
        const info = parseModelName(model);
        const bits = [];
        if (info.quant) bits.push(info.quant);
        if (lastSession && lastSession.ctx) bits.push(`${(lastSession.ctx / 1000).toFixed(0)}k ctx`);
        if (last && last.ts) bits.push(`last request ${ago(last.ts)}`);
        setText('hModelSub', bits.join(' · ') || '—');

        const o = perf.overall || {};
        setText('hGen', o.genTps != null ? o.genTps.toFixed(1) : '–');
        setText('hGenSub', o.promptTps != null ? `prompt ${Math.round(o.promptTps)} tok/s · ${perf.stats.totalTasks} requests` : '—');

        const c = perf.context || {};
        setText('hCtx', c.avgPct != null ? `${pct(c.avgPct)} avg` : '–');
        setText('hCtxSub', c.samples ? `peak ${pct(c.peakPct)} · ${c.nearLimit} near limit` : 'no data yet');
        const ctxLevel = c.peakPct >= 0.95 || c.nearLimit > 5 ? 'warn' : c.samples ? 'good' : '';
        setCardLevel('context', ctxLevel);
        if (c.nearLimit > 0) issues.push({ level: 'warn', text: `${c.nearLimit} requests filled ≥80% of the context window` });

        setText('hCache', pct(c.cacheReusePct));
        setCardLevel('cache', c.cacheReusePct == null ? '' : c.cacheReusePct >= 0.6 ? 'good' : c.cacheReusePct < 0.3 ? 'warn' : '');

        const h = perf.health || {};
        setText('hWarn', h.warnings ?? '–');
        setText('hErr', h.errors ?? '–');
        const lastErr = (h.recent || []).find((e) => e.level === 'error');
        setText('hErrSub', lastErr ? `last error ${ago(lastErr.ts)}: ${lastErr.message.slice(0, 60)}…` : 'no errors');
        $('hErrSub').title = lastErr ? lastErr.message : '';
        setCardLevel('health', h.errors ? 'warn' : 'good');
        if (lastErr && ago(lastErr.ts).match(/just now|min ago/)) issues.push({ level: 'warn', text: 'a request failed in the last hour' });

        renderModels(perf.models || [], perf.sessions || []);
    }

    if (sys) {
        const cpu = sys.cpu && sys.cpu.pct;
        setText('hCpu', cpu != null ? cpu.toFixed(0) : '–');
        setMeter('hCpuBar', cpu);
        setCardLevel('cpu', cpu >= 90 ? 'warn' : '');

        const ram = sys.ram || {};
        setText('hRam', ram.pct != null ? ram.pct.toFixed(0) : '–');
        setMeter('hRamBar', ram.pct);
        setText('hRamSub', ram.usedMb ? `${(ram.usedMb / 1024).toFixed(1)} / ${(ram.totalMb / 1024).toFixed(0)} GB` : '—');
        setCardLevel('ram', ram.pct >= 90 ? 'crit' : ram.pct >= 85 ? 'warn' : 'good');
        if (ram.pct >= 85) issues.push({ level: ram.pct >= 90 ? 'crit' : 'warn', text: `RAM at ${ram.pct.toFixed(0)}%` });

        const g = sys.gpu;
        if (g && g.memTotalMb) {
            const v = (100 * g.memUsedMb) / g.memTotalMb;
            setText('hVram', v.toFixed(0));
            setMeter('hVramBar', v);
            setText('hVramSub', `${(g.memUsedMb / 1024).toFixed(1)} / ${(g.memTotalMb / 1024).toFixed(0)} GB · ${g.name}`);
            setCardLevel('vram', v >= 95 ? 'warn' : 'good');
            if (v >= 95) issues.push({ level: 'warn', text: 'VRAM almost full — model may spill into RAM' });
        } else {
            setText('hVramSub', 'no NVIDIA GPU detected');
        }
    }

    const banner = $('healthBanner');
    if (!perf && !sys) return;
    const worst = issues.some((i) => i.level === 'crit') ? 'crit' : issues.length ? 'warn' : 'good';
    banner.dataset.level = worst;
    setText('healthTitleText', worst === 'good' ? 'All good — your local setup looks healthy' : worst === 'crit' ? 'Action needed' : 'Worth a look');
    setText('healthSubText', issues.length ? issues.map((i) => i.text).join(' · ') : 'Throughput, context use and system resources are within normal ranges.');
    setText('healthUpdated', `updated ${new Date().toLocaleTimeString()}`);
}

function renderModels(models, sessions) {
    const tbody = $('hModels');
    if (!tbody) return;
    if (!models.length) { tbody.innerHTML = '<tr><td colspan="7">No models found in the logs yet.</td></tr>'; return; }
    tbody.innerHTML = models.filter((m) => m.name).slice(0, 8).map((m) => {
        const info = parseModelName(m.name);
        const size = info.active ? `${info.params}B · A${info.active}B` : info.params ? `${info.params}B` : '—';
        const c = m.context || {};
        const ctx = c.peakUsed != null ? `${(c.peakUsed / 1000).toFixed(1)}k${c.peakPct != null ? ` (${Math.round(c.peakPct * 100)}%)` : ''}` : '—';
        return `<tr>
            <td><span class="model-name" title="${esc(m.name)}">${esc(m.name)}</span>${m.vision ? ' <span class="badge badge-vision">vision</span>' : ''}</td>
            <td><code>${esc(info.quant || '—')}</code></td>
            <td class="num">${esc(size)}</td>
            <td class="num">${m.genTps != null ? m.genTps.toFixed(1) : '—'}</td>
            <td class="num">${esc(ctx)}</td>
            <td class="num">${m.tasks}</td>
            <td><button class="btn btn-xs" type="button" data-calc="${esc(m.name)}">Calculate</button></td>
        </tr>`;
    }).join('');
}

async function loadPerf() {
    try {
        const r = await fetch('/api/performance-data');
        if (!r.ok) throw new Error(r.status);
        perf = await r.json();
        $('connStatus').className = 'terminal-status online';
        setText('statusText', 'online');
    } catch (e) {
        $('connStatus').className = 'terminal-status offline';
        setText('statusText', 'offline');
    }
    renderHealth();
    applyMeasured();
    // Deep link from the model cards page: /#calc=<model file name>
    const m = location.hash.match(/^#calc=(.+)$/);
    if (m && !loadPerf.deepLinked) {
        loadPerf.deepLinked = true;
        loadModelIntoCalc(decodeURIComponent(m[1]));
        $('calculator').scrollIntoView({ block: 'start' });
    }
}
async function loadSys() {
    try {
        const r = await fetch('/api/system');
        if (r.ok) sys = await r.json();
    } catch (e) { /* ignore */ }
    renderHealth();
    applySystemToCalc();
}

// ------------------------------------------------------------------ setup checklist
const MANUAL_KEY = 'llmhub-setup-manual';
const manual = () => { try { return JSON.parse(localStorage.getItem(MANUAL_KEY) || '{}'); } catch { return {}; } };
function setManual(id, v) { const m = manual(); m[id] = v; try { localStorage.setItem(MANUAL_KEY, JSON.stringify(m)); } catch { /* ignore */ } }
const RAG_CMD = 'node <repo>\\tools\\bionic-rag\\bionic-rag.js serve --root <your project>';

async function loadSetup() {
    let s;
    try { s = await (await fetch('/api/setup-status')).json(); } catch { return; }
    const man = manual();
    const loaded = (s.models && s.models.loaded) || [];
    const tuned = loaded.some((i) => i.config.flash_attention !== false && (i.config.parallel == null || i.config.parallel <= 1));
    const beat = s.rag && s.rag.heartbeat && s.rag.heartbeat.lastSeen ? new Date(s.rag.heartbeat.lastSeen) : null;
    const ragSeen = !!beat && Date.now() - beat.getTime() < 14 * 86400e3;
    const last = s.qa && s.qa.last;
    const qaPass = last && last.summary && last.summary.total ? last.summary.passed / last.summary.total >= 0.75 : false;
    const steps = [
        { id: 'logs', done: s.logs.found, title: 'Bionic logs found',
          ok: `Reading ${s.logs.days} day${s.logs.days === 1 ? '' : 's'} of logs from ${s.logs.root}`,
          todo: 'Using the bundled sample logs. Run a chat in Bionic once so it writes logs to ~/.lmstudio/apps/bionic/server-logs.', href: '/dashboard.html', cta: 'Open dashboard' },
        { id: 'api', done: s.lms.reachable, title: 'Local Model API is on',
          ok: `Connected to ${s.lms.url}`, todo: 'In Bionic open Settings → Local Model API and turn on Local API server (default http://localhost:1235). Set a different URL in the control panel.', href: '/control.html', cta: 'Connection help' },
        { id: 'loaded', done: loaded.length > 0, title: 'A chat model is loaded',
          ok: loaded.map((i) => i.key).join(', '), todo: 'Load a model in Bionic, or from the control panel.', href: '/control.html', cta: 'Control panel' },
        { id: 'tuned', done: tuned, title: 'Load settings tuned',
          ok: 'Flash attention on and 1 parallel slot.', todo: loaded.length ? 'Your loaded model uses several parallel slots or no flash attention — apply the recommended settings.' : 'Load a model first.', href: '/control.html?rec=1' + (loaded[0] ? `&model=${encodeURIComponent(loaded[0].key)}` : ''), cta: 'Apply recommended' },
        { id: 'embed', done: s.embedding.available.length > 0, title: 'Embedding model available',
          ok: s.embedding.available.join(', '), todo: 'bionic-rag needs an embedding model for semantic search (Nomic Embed, ~150 MB).', href: '/advisor.html?use=embedding', cta: 'Download one' },
        { id: 'rag', done: ragSeen || s.rag.inMcpJson || !!man.rag, manual: true, title: 'bionic-rag added to Bionic',
          ok: ragSeen ? `Last used ${beat.toLocaleString()}${s.rag.heartbeat.root ? ` on ${s.rag.heartbeat.root}` : ''}` : 'Marked as done.',
          todo: `Settings → MCP → Custom MCP → On this computer, command: ${RAG_CMD}`, href: '/docs/BIONIC_CONTEXT_AND_RAG_GUIDE.md', cta: 'Setup guide' },
        { id: 'prompt', done: !!man.prompt, manual: true, title: 'Compact system prompt in Bionic',
          ok: 'Marked as done.', todo: 'Paste the ~800-token prompt with context-discipline rules into Bionic’s system prompt.', href: '/docs/BIONIC_SYSTEM_PROMPT_COMPACT.md', cta: 'Open prompt' },
        { id: 'qa', done: qaPass, title: 'First QA run passed',
          ok: last ? `${last.model}: ${last.summary.passed}/${last.summary.total} passed` : '', todo: last ? `Last run ${last.model}: ${last.summary.passed}/${last.summary.total} — aim for ≥ 75%.` : 'Run the QA suite once to get a baseline for your model.', href: '/qa.html', cta: 'Run tests' },
    ];
    const done = steps.filter((x) => x.done).length;
    $('setupBar').style.width = `${(100 * done) / steps.length}%`;
    setText('setupText', done === steps.length ? `All ${steps.length} steps done — you're set up.` : `${done} of ${steps.length} done`);
    $('setupList').innerHTML = steps.map((x) => `
      <li class="setup-step ${x.done ? 'is-done' : ''}">
        <span class="setup-check" aria-hidden="true">${x.done ? '✓' : ''}</span>
        <div class="setup-body">
          <div class="setup-title">${esc(x.title)}${x.done ? '' : ' <span class="badge">to do</span>'}</div>
          <div class="hcard-sub wrap">${esc(x.done ? x.ok : x.todo)}</div>
        </div>
        <div class="setup-actions">
          ${x.manual ? `<label class="check hcard-sub"><input type="checkbox" data-manual="${x.id}" ${man[x.id] ? 'checked' : ''}> done</label>` : ''}
          <a class="btn btn-xs" href="${esc(x.href)}" ${x.href.startsWith('/docs/') ? 'target="_blank"' : ''}>${esc(x.cta)}</a>
        </div>
      </li>`).join('');
    // Collapse automatically once everything is done (user can reopen).
    let pref = null;
    try { pref = localStorage.getItem('llmhub-setup-hidden'); } catch { /* ignore */ }
    setSetupHidden(pref === '1' || (pref === null && done === steps.length));
}
function setSetupHidden(h) {
    $('setupList').classList.toggle('hidden', h);
    $('setupToggle').textContent = h ? 'Show' : 'Hide';
    $('setupToggle').setAttribute('aria-expanded', String(!h));
}

// ------------------------------------------------------------------ learn
function renderQuantTable() {
    const tbody = $('quantTable');
    if (!tbody) return;
    const show = ['F16', 'Q8_0', 'Q6_K', 'Q5_K_M', 'Q4_K_M', 'MXFP4', 'IQ4_XS', 'Q3_K_M', 'IQ3_XXS', 'Q2_K', 'Q1_0'];
    tbody.innerHTML = QUANTS.filter((q) => show.includes(q.id)).map((q) => {
        const size = (27e9 * q.bpw) / 8 / 1024 ** 3;
        return `<tr><td><code>${q.id}</code></td><td class="num">${q.bpw}</td><td class="num">${size.toFixed(1)} GB</td><td>${esc(q.note)}</td></tr>`;
    }).join('');
}

// ------------------------------------------------------------------ calculator
const CTX_STEPS = [2048, 4096, 8192, 16384, 32768, 65536, 131072]; // slider 11..17 = 2^n
let measuredFor = null; // model name whose measured speed is shown
let autoMachine = true;

function fillSelect(id, items, label = (x) => x.name, value = (x) => x.id) {
    const sel = $(id);
    sel.innerHTML = items.map((x) => `<option value="${esc(value(x))}">${esc(label(x))}</option>`).join('');
}

function initCalc() {
    const presetOpts = [{ id: 'custom', name: 'Custom…' }, ...PRESETS];
    fillSelect('cPreset', presetOpts);
    fillSelect('cQuant', QUANTS, (q) => `${q.id} (${q.bpw} bpw)`);
    fillSelect('cKv', KV_TYPES, (k) => k.label);
    fillSelect('cGpu', GPUS);
    fillSelect('cRamType', RAM_TYPES);
    $('cPreset').value = PRESETS[0].id;
    $('cQuant').value = 'Q4_K_M';
    $('cKv').value = 'f16';
    $('cGpu').value = 'rtx5080';
    $('cRamType').value = 'ddr5';
    applyPreset(PRESETS[0]);

    $('cPreset').addEventListener('change', () => {
        const p = PRESETS.find((x) => x.id === $('cPreset').value);
        if (p) { measuredFor = null; applyPreset(p); }
    });
    $('cGpu').addEventListener('change', () => {
        autoMachine = false;
        const g = GPUS.find((x) => x.id === $('cGpu').value);
        if (g) $('cVram').value = g.vramGb;
        compute();
    });
    $('calcForm').addEventListener('input', (e) => {
        if (['cParams', 'cActive', 'cLayers', 'cKvHeads', 'cHeadDim'].includes(e.target.id)) $('cPreset').value = 'custom';
        compute();
    });
    document.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-calc]');
        if (!btn) return;
        loadModelIntoCalc(btn.dataset.calc);
        $('calculator').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    compute();
}

let kvFactor = 1;
function applyPreset(p) {
    $('cParams').value = p.params;
    $('cActive').value = p.active;
    $('cLayers').value = p.layers;
    $('cKvHeads').value = p.kvHeads;
    $('cHeadDim').value = p.headDim;
    $('cQuant').value = p.quant;
    kvFactor = p.kvFactor || 1;
    compute();
}

/** Prefill the calculator from a model name found in the logs. */
function loadModelIntoCalc(name) {
    const info = parseModelName(name);
    const lname = name.toLowerCase();
    const preset = PRESETS.find((p) => lname.includes(p.id.replace(/-/g, '')) || lname.replace(/[-_.]/g, '').includes(p.id.replace(/[-.]/g, '')));
    if (preset) {
        $('cPreset').value = preset.id;
        applyPreset(preset);
    } else {
        $('cPreset').value = 'custom';
        const params = info.params || 7;
        const arch = estimateArch(params);
        $('cParams').value = params;
        $('cActive').value = info.active || params;
        $('cLayers').value = arch.layers;
        $('cKvHeads').value = arch.kvHeads;
        $('cHeadDim').value = arch.headDim;
        kvFactor = 1;
    }
    if (info.quant && QUANTS.some((q) => q.id === info.quant)) $('cQuant').value = info.quant;
    $('cVision').checked = !!(perf && (perf.models || []).find((m) => m.name === name && m.vision)) || info.vision;
    const s = perf && (perf.sessions || []).filter((x) => x.model === name && x.ctx).pop();
    if (s) $('cCtx').value = String(Math.max(11, Math.min(17, Math.round(Math.log2(s.ctx)))));
    measuredFor = name;
    compute();
}

function applySystemToCalc() {
    if (!sys || !autoMachine) return;
    const notes = [];
    if (sys.ram && sys.ram.totalMb) { $('cRam').value = Math.round(sys.ram.totalMb / 1024); notes.push('RAM'); }
    if (sys.gpu && sys.gpu.memTotalMb) {
        $('cVram').value = Math.round(sys.gpu.memTotalMb / 1024);
        const g = GPUS.find((x) => x.match && x.match.test(sys.gpu.name || ''));
        if (g) $('cGpu').value = g.id;
        notes.push('GPU');
    } else if (sys.gpu === null) {
        $('cGpu').value = 'none';
        $('cVram').value = 0;
    }
    setText('cAuto', notes.length ? `(${notes.join(' + ')} detected)` : '');
    compute();
}

function applyMeasured() {
    if (!perf) return;
    // Default the measured column to the first model in the logs if none is selected.
    if (!measuredFor && perf.models && perf.models.length) {
        const preset = $('cPreset').value;
        const m = perf.models.find((x) => x.name && x.name.toLowerCase().replace(/[-_.]/g, '').includes(preset.replace(/[-.]/g, '')));
        if (m) measuredFor = m.name;
    }
    compute();
}

function compute() {
    const ctx = CTX_STEPS[Number($('cCtx').value) - 11] || 32768;
    setText('cCtxLabel', ctx.toLocaleString());
    const gpu = GPUS.find((g) => g.id === $('cGpu').value) || GPUS[0];
    const ramType = RAM_TYPES.find((r) => r.id === $('cRamType').value) || RAM_TYPES[0];
    const kv = KV_TYPES.find((k) => k.id === $('cKv').value) || KV_TYPES[0];
    const quant = $('cQuant').value;

    const r = estimate({
        params: $('cParams').value, active: $('cActive').value, bpw: bpwOf(quant), ctx,
        layers: $('cLayers').value, kvHeads: $('cKvHeads').value, headDim: $('cHeadDim').value,
        kvBytes: kv.bytes, kvFactor, vision: $('cVision').checked,
        vramGb: $('cVram').value, ramGb: $('cRam').value, gpuBw: Number($('cVram').value) > 0 ? gpu.bw : 0, ramBw: ramType.bw,
    });

    const v = $('cVerdict');
    v.dataset.level = r.verdict.level;
    v.textContent = r.verdict.text;
    setText('oW', gb(r.weightsGb));
    setText('oKv', gb(r.kvGb, 2));
    setText('oTotal', gb(r.totalGb));
    setText('oGpu', `${r.offloadPct}%`);
    setText('oTps', r.genTps ? `~${r.genTps < 10 ? r.genTps.toFixed(1) : Math.round(r.genTps)} tok/s` : '–');

    const m = measuredFor && perf ? (perf.models || []).find((x) => x.name === measuredFor) : null;
    setText('oMeasured', m && m.genTps != null ? `${m.genTps.toFixed(1)} tok/s` : '–');
    $('oMeasured').title = m ? m.name : 'Pick a model in "Your models" to compare';

    // Bar: scale to max(total, VRAM)
    const vram = Math.max(0, Number($('cVram').value) - 0.8);
    const scale = Math.max(r.totalGb, vram, 1);
    $('segW').style.width = `${(100 * r.weightsGb) / scale}%`;
    $('segKv').style.width = `${(100 * r.kvGb) / scale}%`;
    $('segO').style.width = `${(100 * r.overheadGb) / scale}%`;
    const mark = $('vramMark');
    mark.style.left = `${(100 * vram) / scale}%`;
    mark.style.display = vram > 0 ? '' : 'none';

    // Tips
    const tips = [];
    if (!r.fitsVram && kv.id === 'f16' && r.kvGb > 1) tips.push(`Set KV cache to <code>Q8_0</code> → saves ~${(r.kvGb / 2).toFixed(1)} GB.`);
    if (!r.fitsVram && ctx > 32768) tips.push(`Drop context to 32k → KV cache ${(r.kvGb * 32768 / ctx).toFixed(1)} GB instead of ${r.kvGb.toFixed(1)} GB.`);
    if (!r.fitsVram && ['Q8_0', 'Q6_K', 'Q5_K_M', 'F16', 'BF16'].includes(quant)) tips.push('Try <code>Q4_K_M</code> — usually little quality loss and much smaller.');
    const active = Number($('cActive').value), params = Number($('cParams').value);
    if (active < params * 0.5) tips.push('MoE model: only the active experts are read per token, so it stays fast even when partly in RAM.');
    if (r.fitsVram && r.totalGb < vram * 0.6) tips.push('Plenty of VRAM left — you could use a higher quant (Q5/Q6) or a bigger model.');
    $('cTips').innerHTML = tips.map((t) => `<li>${t}</li>`).join('');
}

// ------------------------------------------------------------------ init
document.addEventListener('DOMContentLoaded', () => {
    const themeToggle = $('themeToggle');
    setIconElements(themeToggle);
    applyTheme(document.documentElement.getAttribute('data-theme') || 'dark');
    if (themeToggle) themeToggle.addEventListener('click', toggleTheme);

    renderQuantTable();
    initCalc();
    loadSetup();
    $('setupToggle').addEventListener('click', () => {
        const h = !$('setupList').classList.contains('hidden');
        try { localStorage.setItem('llmhub-setup-hidden', h ? '1' : '0'); } catch { /* ignore */ }
        setSetupHidden(h);
    });
    document.addEventListener('change', (e) => {
        const c = e.target.closest('[data-manual]');
        if (c) { setManual(c.dataset.manual, c.checked); loadSetup(); }
    });
    loadPerf();
    loadSys();
    setInterval(loadSys, 10000);   // light: CPU/RAM/GPU snapshot
    setInterval(loadPerf, 60000);  // logs are cached server-side
});
