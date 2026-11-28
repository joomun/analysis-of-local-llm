// Model cards page: one card per model found in the logs, with measured
// stats, calculator estimates for this machine and a keep / tweak / drop verdict.
import { applyTheme, toggleTheme, setIconElements } from './ui/theme.js';
import { GPUS, RAM_TYPES, assessModel } from './home/calc.js';
import { matchRestModel } from './lib/hub-api.js';

const $ = (id) => document.getElementById(id);
const setText = (id, v) => { const e = $(id); if (e) e.textContent = v; };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v, d = 1) => (v == null || !Number.isFinite(Number(v)) ? '—' : Number(v).toFixed(d));
const VERDICT_ORDER = { keep: 0, tweak: 1, try: 2, drop: 3 };

let perf = null;
let qaRuns = [];
let filter = 'all';
let machineAuto = true;
const machine = { vramGb: 16, ramGb: 32, gpuBw: 960, ramBw: 80, label: '' };

function ago(ts) {
    if (!ts) return '—';
    const t = new Date(String(ts).replace(' ', 'T')).getTime();
    if (!Number.isFinite(t)) return '—';
    const s = Math.max(0, (Date.now() - t) / 1000);
    if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`;
    return `${Math.round(s / 86400)} d ago`;
}

// ------------------------------------------------------------ machine
function fillSelect(id, items) {
    $(id).innerHTML = items.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
}
function readMachine() {
    const gpu = GPUS.find((g) => g.id === $('mGpu').value) || GPUS[0];
    const ram = RAM_TYPES.find((r) => r.id === $('mRamType').value) || RAM_TYPES[0];
    machine.vramGb = Number($('mVram').value) || 0;
    machine.ramGb = Number($('mRam').value) || 0;
    machine.gpuBw = gpu.bw;
    machine.ramBw = ram.bw;
    machine.label = `${machine.vramGb > 0 ? `${gpu.id === 'none' ? 'GPU' : gpu.name.replace(/\s*\(.*\)/, '')} ${machine.vramGb} GB VRAM` : 'CPU only'} · ${machine.ramGb} GB ${ram.id.toUpperCase()}`;
    setText('machineText', machine.label);
}
async function detectMachine() {
    try {
        const r = await fetch('/api/system');
        if (!r.ok) return;
        const s = await r.json();
        if (!machineAuto) return;
        if (s.ram && s.ram.totalMb) $('mRam').value = Math.round(s.ram.totalMb / 1024);
        if (s.gpu && s.gpu.memTotalMb) {
            $('mVram').value = Math.round(s.gpu.memTotalMb / 1024);
            const g = GPUS.find((x) => x.match && x.match.test(s.gpu.name || ''));
            if (g) $('mGpu').value = g.id;
        } else {
            $('mGpu').value = 'none';
            $('mVram').value = 0;
        }
    } catch (e) { /* keep defaults */ }
    readMachine();
    render();
}

// ------------------------------------------------------------ data
async function loadDates() {
    try {
        const r = await fetch('/api/dates');
        const d = await r.json();
        const sel = $('mcScope');
        for (const date of d.dates || []) {
            const o = document.createElement('option');
            o.value = date; o.textContent = date;
            sel.appendChild(o);
        }
    } catch (e) { /* ignore */ }
}
async function loadPerf() {
    const date = $('mcScope').value;
    try {
        const r = await fetch('/api/performance-data' + (date ? `?date=${encodeURIComponent(date)}` : ''));
        if (!r.ok) throw new Error(r.status);
        perf = await r.json();
        $('connStatus').className = 'terminal-status online';
        setText('statusText', 'online');
    } catch (e) {
        $('connStatus').className = 'terminal-status offline';
        setText('statusText', 'offline');
        $('cards').innerHTML = '<div class="panel">Could not load model data from the server.</div>';
        return;
    }
    render();
}

// ------------------------------------------------------------ render
function memBar(est) {
    const vram = Math.max(0, machine.vramGb - 0.8);
    const scale = Math.max(est.totalGb, vram, 1);
    const w = (v) => `${((100 * v) / scale).toFixed(1)}%`;
    return `<div class="calc-bar mc-bar" aria-hidden="true">
        <span class="seg seg-w" style="width:${w(est.weightsGb)}"></span><span class="seg seg-kv" style="width:${w(est.kvGb)}"></span><span class="seg seg-o" style="width:${w(est.overheadGb)}"></span>
        ${vram > 0 ? `<span class="vram-mark" style="left:${w(vram)}"><span>VRAM</span></span>` : ''}
    </div>`;
}

function card(m, a) {
    const c = m.context || {};
    const size = a.info.active && a.info.active < a.info.params ? `${a.info.params}B · A${a.info.active}B MoE` : a.info.params ? `${a.info.params}B` : 'size ?';
    const scorePct = Math.max(0, Math.min(100, ((a.score + 6) / 14) * 100));
    const est = a.est;
    const eff = a.uncertain ? 'estimate too low' : a.efficiency != null ? `${Math.round(a.efficiency * 100)}% of expected` : '';
    const stat = (label, value, sub = '', cls = '') => `<div class="mc-stat ${cls}"><div class="stat-label">${label}</div><div class="mc-stat-v">${value}</div>${sub ? `<div class="mc-stat-s">${sub}</div>` : ''}</div>`;

    return `<article class="mc-card" data-verdict="${a.verdict.id}" data-level="${a.verdict.level}">
      <header class="mc-head">
        <div class="mc-title">
          <h3 class="model-name" title="${esc(m.name)}">${esc(m.name)}</h3>
          <div class="mc-badges">
            <span class="badge">${esc(a.info.quant)}</span>
            <span class="badge">${esc(size)}</span>
            ${m.vision ? '<span class="badge badge-vision">vision</span>' : ''}
            ${a.lowData ? '<span class="badge">few runs</span>' : ''}
          </div>
        </div>
        <div class="mc-verdict" data-level="${a.verdict.level}">${esc(a.verdict.label)}</div>
      </header>

      <div class="mc-score" title="Score ${a.score}"><span style="width:${scorePct}%"></span></div>

      <div class="mc-stats">
        ${stat('Generation', `${num(m.genTps)}<small> tok/s</small>`, est.genTps ? `est. ~${Math.round(est.genTps)} · ${eff}` : '')}
        ${stat('Prompt', `${num(m.promptTps, 0)}<small> tok/s</small>`, m.avgPromptTokens ? `~${m.avgPromptTokens.toLocaleString()} tok/request` : '')}
        ${stat('Requests', `${m.tasks}`, `${(m.genTokens || 0).toLocaleString()} tokens out`)}
        ${stat('Context', `${a.ctx ? Math.round(a.ctx / 1024) + 'k' : '—'}<small> loaded</small>`, c.peakPct != null ? `peak ${Math.round(c.peakPct * 100)}% · ${c.nearLimit} near limit` : 'no data', c.peakPct >= 0.95 ? 'is-warn' : '')}
        ${stat('Cache reuse', c.cacheReusePct != null ? `${Math.round(c.cacheReusePct * 100)}%` : '—', 'prompt from KV cache')}
        ${stat('Load time', m.avgLoadSeconds != null ? `${m.avgLoadSeconds}<small> s</small>` : '—', `${m.sessions} load${m.sessions === 1 ? '' : 's'}`)}
        ${stat('Errors', `${m.errors || 0}<small> · ${m.warnings || 0} warn</small>`, m.truncated ? `${m.truncated} truncated` : '', m.errors ? 'is-bad' : '')}
        ${stat('Last used', ago(m.lastUsed), m.lastUsed ? esc(String(m.lastUsed).slice(0, 16)) : '')}
      </div>

      <div class="mc-mem">
        <div class="mc-mem-head"><span class="stat-label">Memory on this machine${a.uncertain ? ' (uncertain)' : ''}</span>
          <span class="mc-mem-v">${a.uncertain ? '≤ ' : ''}${est.totalGb.toFixed(1)} GB · ${est.offloadPct}% on GPU</span></div>
        ${memBar(est)}
        <div class="calc-legend"><span><i class="sw sw-w"></i>Weights ${est.weightsGb.toFixed(1)} GB</span><span><i class="sw sw-kv"></i>KV ${est.kvGb.toFixed(1)} GB</span><span><i class="sw sw-o"></i>Overhead</span>
          <span class="hint">${a.archSource === 'preset' ? 'known architecture' : 'architecture estimated'}</span></div>
      </div>

      <ul class="mc-reasons">${a.reasons.map((r) => `<li class="is-${r.level}">${esc(r.text)}</li>`).join('')}</ul>
      ${a.actions.length ? `<div class="mc-actions"><div class="advice-title">Suggested</div><ul class="advice-list">${a.actions.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}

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
    // Attach the latest QA run for each model (QA runs use LM Studio keys).
    const keys = [...new Set(qaRuns.map((r) => r.model))].map((k) => ({ key: k, type: 'llm' }));
    for (const { m, a } of assessed) {
        const k = matchRestModel(m.name, keys);
        const run = k ? [...qaRuns].reverse().find((r) => r.model === k.key) : null;
        if (!run || !run.summary) continue;
        const s = run.summary;
        const bits = [`${s.passed}/${s.total} QA tests passed`];
        if (s.avgTokPerSec != null) bits.push(`${s.avgTokPerSec} tok/s`);
        if (s.tokPerJ != null) bits.push(`${s.tokPerJ} tok/J`);
        if (s.avgJPerAnswer != null) bits.push(`${s.avgJPerAnswer} J/answer`);
        a.reasons.push({ level: s.passed / s.total >= 0.75 ? 'good' : 'warn', text: `Last QA run: ${bits.join(' · ')}.` });
    }

    const counts = { keep: 0, tweak: 0, try: 0, drop: 0 };
    assessed.forEach(({ a }) => { counts[a.verdict.id]++; });
    setText('nAll', models.length);
    setText('nKeep', counts.keep);
    setText('nTweak', counts.tweak);
    setText('nTry', counts.try);
    setText('nDrop', counts.drop);
    setText('sumHint', `${perf.scope === 'all' ? 'all dates' : perf.scope} · ${perf.stats.totalTasks} requests`);

    // Best picks
    const usable = assessed.filter(({ a }) => a.verdict.id === 'keep' || a.verdict.id === 'tweak');
    const fastest = [...usable].sort((x, y) => (y.m.genTps ?? 0) - (x.m.genTps ?? 0))[0];
    const longCtx = [...usable].filter(({ a }) => a.est.fitsVram).sort((x, y) => (y.a.ctx || 0) - (x.a.ctx || 0))[0];
    const reliable = [...usable].filter(({ m }) => m.tasks >= 10).sort((x, y) => (x.m.errors / x.m.tasks) - (y.m.errors / y.m.tasks) || y.m.tasks - x.m.tasks)[0];
    const pick = (label, x, why) => x ? `<div class="mc-pick"><span class="stat-label">${label}</span><span class="model-name" title="${esc(x.m.name)}">${esc(x.m.name)}</span><span class="mc-stat-s">${why(x)}</span></div>` : '';
    $('picks').innerHTML = [
        pick('Fastest worth keeping', fastest, (x) => `${num(x.m.genTps)} tok/s`),
        pick('Biggest context that fits VRAM', longCtx, (x) => `${Math.round(x.a.ctx / 1024)}k · ${x.a.est.totalGb.toFixed(1)} GB`),
        pick('Most reliable', reliable, (x) => `${x.m.errors || 0} errors / ${x.m.tasks} requests`),
    ].join('') || '<div class="mc-stat-s">Run a few more requests to get recommendations.</div>';

    // Filter + sort
    const q = $('mcSearch').value.trim().toLowerCase();
    let list = assessed.filter(({ m, a }) => (filter === 'all' || a.verdict.id === filter) && (!q || m.name.toLowerCase().includes(q)));
    const sort = $('mcSort').value;
    const cmp = {
        score: (x, y) => VERDICT_ORDER[x.a.verdict.id] - VERDICT_ORDER[y.a.verdict.id] || y.a.score - x.a.score,
        speed: (x, y) => (y.m.genTps ?? 0) - (x.m.genTps ?? 0),
        recent: (x, y) => String(y.m.lastUsed || '').localeCompare(String(x.m.lastUsed || '')),
        requests: (x, y) => y.m.tasks - x.m.tasks,
        size: (x, y) => x.a.est.totalGb - y.a.est.totalGb,
    }[sort];
    list = list.sort(cmp);
    setText('mcCount', `${list.length} of ${models.length} models`);

    $('cards').innerHTML = list.length
        ? list.map(({ m, a }) => card(m, a)).join('')
        : '<div class="panel">No models match this filter.</div>';
}

// ------------------------------------------------------------ init
document.addEventListener('DOMContentLoaded', () => {
    const themeToggle = $('themeToggle');
    setIconElements(themeToggle);
    applyTheme(document.documentElement.getAttribute('data-theme') || 'dark');
    if (themeToggle) themeToggle.addEventListener('click', toggleTheme);

    fillSelect('mGpu', GPUS);
    fillSelect('mRamType', RAM_TYPES);
    $('mGpu').value = 'rtx5080';
    $('mRamType').value = 'ddr5';
    readMachine();

    $('mGpu').addEventListener('change', () => {
        const g = GPUS.find((x) => x.id === $('mGpu').value);
        if (g) $('mVram').value = g.vramGb;
    });
    ['mGpu', 'mVram', 'mRam', 'mRamType'].forEach((id) => $(id).addEventListener('input', () => { machineAuto = false; readMachine(); render(); }));
    ['mGpu', 'mRamType'].forEach((id) => $(id).addEventListener('change', () => { machineAuto = false; readMachine(); render(); }));
    $('mcSearch').addEventListener('input', render);
    $('mcSort').addEventListener('change', render);
    $('mcScope').addEventListener('change', loadPerf);
    document.querySelectorAll('.mc-sum').forEach((b) => b.addEventListener('click', () => {
        filter = b.dataset.filter;
        document.querySelectorAll('.mc-sum').forEach((x) => x.classList.toggle('is-active', x === b));
        render();
    }));

    loadDates();
    fetch('/api/qa/results').then((r) => r.json()).then((j) => { qaRuns = j.runs || []; render(); }).catch(() => {});
    loadPerf();
    detectMachine();
});
