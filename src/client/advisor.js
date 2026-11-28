// Download advisor: catalog × this machine → best quant, fit, speed; download via LM Studio.
import { applyTheme, toggleTheme, setIconElements } from './ui/theme.js';
import { CATALOG, QUANTS, GPUS, RAM_TYPES, adviseModel, estimate, estimateArch, bpwOf } from './home/calc.js';
import { getJson, postJson, esc, matchRestModel, ctxLabel } from './lib/hub-api.js';

const $ = (id) => document.getElementById(id);
const setText = (id, v) => { const e = $(id); if (e) e.textContent = v; };
const machine = { vramGb: 16, ramGb: 32, gpuBw: 960, ramBw: 80, gpuName: 'GPU' };
let lmsModels = [];
let lmsOk = false;
const JOBS_KEY = 'llmhub-downloads';
const pollers = new Map();

const FIT = { fits: { label: 'Fits in VRAM', level: 'good' }, partial: { label: 'Partly in RAM', level: 'warn' }, no: { label: "Doesn't fit", level: 'bad' } };
const gb = (v) => `${v.toFixed(1)} GB`;

// ------------------------------------------------------------ data
async function detect() {
    try {
        const s = await getJson('/api/system');
        if (s.ram && s.ram.totalMb) machine.ramGb = Math.round(s.ram.totalMb / 1024);
        if (s.gpu && s.gpu.memTotalMb) {
            machine.vramGb = Math.round(s.gpu.memTotalMb / 1024);
            machine.gpuName = (s.gpu.name || 'GPU').replace(/NVIDIA GeForce\s*/i, '');
            const g = GPUS.find((x) => x.match && x.match.test(s.gpu.name || ''));
            if (g) machine.gpuBw = g.bw;
        } else { machine.vramGb = 0; machine.gpuBw = 0; machine.gpuName = 'no GPU'; }
        machine.ramBw = RAM_TYPES.find((r) => r.id === 'ddr5').bw;
    } catch { /* defaults */ }
    setText('machineHint', `${machine.gpuName}${machine.vramGb ? ` · ${machine.vramGb} GB VRAM` : ''} · ${machine.ramGb} GB RAM`);
    setText('heroText', `Which models fit your ${machine.vramGb ? `${machine.gpuName} (${machine.vramGb} GB)` : 'machine'}, at which quantization, and how fast they should run — then download them straight into LM Studio.`);
    try {
        const st = await getJson('/api/lms/status');
        lmsOk = st.reachable; lmsModels = st.models || [];
        $('connStatus').className = `terminal-status ${lmsOk ? 'online' : 'offline'}`;
        setText('statusText', lmsOk ? 'online' : 'LM Studio offline');
    } catch { lmsOk = false; }
}

function downloaded(entry) {
    const pool = lmsModels.filter((m) => (entry.embedding ? m.type === 'embedding' : m.type !== 'embedding'));
    const hfName = entry.download.hf ? entry.download.hf.split('/').pop().replace(/-GGUF$/i, '') : '';
    return matchRestModel(entry.download.model || hfName, pool) || matchRestModel(entry.name, pool);
}

// ------------------------------------------------------------ render catalog
function render() {
    const ctx = Number($('aCtx').value);
    const use = $('aUse').value;
    const showAll = $('aShow').value === 'all';
    const all = CATALOG.map((e) => ({ ...adviseModel(e, ctx, machine), have: downloaded(e) }));
    const counts = { fits: 0, partial: 0, no: 0 };
    all.forEach((a) => { counts[a.fit]++; });
    setText('nFits', counts.fits); setText('nPartial', counts.partial); setText('nNo', counts.no);
    setText('nHave', all.filter((a) => a.have).length);

    let list = all.filter((a) => (!use || a.entry.tags.includes(use)) && (use === 'embedding' || !a.entry.embedding || !use) && (showAll || a.fit !== 'no'));
    const order = { fits: 0, partial: 1, no: 2 };
    list.sort((a, b) => order[a.fit] - order[b.fit] || (b.best.est.genTps || 0) - (a.best.est.genTps || 0));
    setText('aCount', `${list.length} of ${CATALOG.length} models at ${ctxLabel(ctx)} context`);

    $('advCards').innerHTML = list.length ? list.map(card).join('') : '<div class="panel">Nothing matches — try "All models" or a smaller context.</div>';
}

function card(a) {
    const e = a.entry;
    const f = FIT[a.fit];
    const est = a.best.est;
    const vram = Math.max(0, machine.vramGb - 0.8);
    const scale = Math.max(est.totalGb, vram, 1);
    const w = (v) => `${((100 * v) / scale).toFixed(1)}%`;
    const quantRows = a.options.map((o) => `<tr class="${o === a.best ? 'is-changed' : ''}"><td><code>${esc(o.quant)}</code></td><td class="num">${gb(o.est.weightsGb)}</td><td class="num">${gb(o.est.totalGb)}</td><td class="num">${o.est.offloadPct}%</td><td class="num">${o.est.genTps ? `~${Math.round(o.est.genTps)}` : '—'}</td></tr>`).join('');
    const size = e.active < e.params * 0.6 ? `${e.params}B · A${e.active}B MoE` : `${e.params}B`;
    const have = a.have ? `<span class="badge badge-ok">downloaded${a.have.quantization && a.have.quantization.name ? ` · ${esc(a.have.quantization.name)}` : ''}</span>` : '';
    return `<article class="mc-card" data-level="${f.level}">
      <header class="mc-head">
        <div class="mc-title">
          <h3 class="model-name" title="${esc(e.name)}">${esc(e.name)}</h3>
          <div class="mc-badges"><span class="badge">${esc(e.publisher)}</span><span class="badge">${esc(size)}</span>${e.tags.map((t) => `<span class="badge">${esc(t)}</span>`).join('')}${have}</div>
        </div>
        <div class="mc-verdict" data-level="${f.level}">${f.label}</div>
      </header>
      <p class="adv-blurb">${esc(e.blurb)}</p>
      <div class="mc-stats adv-stats">
        <div class="mc-stat"><div class="stat-label">Best quant</div><div class="mc-stat-v">${esc(a.best.quant)}</div><div class="mc-stat-s">${a.best.bpw} bits/weight</div></div>
        <div class="mc-stat"><div class="stat-label">Download</div><div class="mc-stat-v">${est.weightsGb.toFixed(1)}<small> GB</small></div><div class="mc-stat-s">approx. file size</div></div>
        <div class="mc-stat"><div class="stat-label">Memory @ ${ctxLabel(a.ctx)}</div><div class="mc-stat-v">${est.totalGb.toFixed(1)}<small> GB</small></div><div class="mc-stat-s">${est.offloadPct}% on GPU</div></div>
        ${e.embedding
            ? '<div class="mc-stat"><div class="stat-label">Used by</div><div class="mc-stat-v"><small>bionic-rag</small></div><div class="mc-stat-s">semantic search</div></div>'
            : `<div class="mc-stat"><div class="stat-label">Est. speed</div><div class="mc-stat-v">${est.genTps ? `~${Math.round(est.genTps)}` : '—'}<small> tok/s</small></div><div class="mc-stat-s">upper bound</div></div>`}
      </div>
      <div class="calc-bar mc-bar" aria-hidden="true">
        <span class="seg seg-w" style="width:${w(est.weightsGb)}"></span><span class="seg seg-kv" style="width:${w(est.kvGb)}"></span><span class="seg seg-o" style="width:${w(est.overheadGb)}"></span>
        ${vram > 0 ? `<span class="vram-mark" style="left:${w(vram)}"><span>VRAM</span></span>` : ''}
      </div>
      <details class="adv-quants"><summary>All quantizations</summary>
        <div class="table-scroll"><table><thead><tr><th>Quant</th><th class="num">File</th><th class="num">Memory</th><th class="num">GPU</th><th class="num">tok/s</th></tr></thead><tbody>${quantRows}</tbody></table></div>
      </details>
      <div class="dl-slot" id="slot-${esc(e.id)}"></div>
      <footer class="mc-foot">
        <button class="btn btn-xs btn-primary" type="button" data-dl="${esc(e.id)}" data-quant="${esc(a.best.quant)}" ${lmsOk ? '' : 'disabled title="LM Studio not reachable"'}>Download ${esc(a.best.quant)}</button>
        ${e.quants.length > 1 ? `<select class="adv-qsel" data-for="${esc(e.id)}" aria-label="Other quantization">${e.quants.map((q) => `<option ${q === a.best.quant ? 'selected' : ''}>${esc(q)}</option>`).join('')}</select>` : ''}
        ${e.download.hf ? `<a class="btn btn-xs" href="${esc(e.download.hf)}" target="_blank" rel="noopener">Hugging Face ↗</a>` : ''}
      </footer>
    </article>`;
}

// ------------------------------------------------------------ downloads
function jobs() { try { return JSON.parse(localStorage.getItem(JOBS_KEY) || '[]'); } catch { return []; } }
function saveJobs(list) { try { localStorage.setItem(JOBS_KEY, JSON.stringify(list.slice(-20))); } catch { /* ignore */ } }

function renderJobs() {
    const list = jobs();
    const box = $('dlList');
    if (!list.length) { box.innerHTML = '<div class="events-empty">No downloads started from here</div>'; return; }
    box.innerHTML = list.slice().reverse().map((j) => {
        const pct = j.total ? Math.min(100, Math.round((100 * (j.done || 0)) / j.total)) : (j.status === 'completed' || j.status === 'already_downloaded' ? 100 : 0);
        const lvl = j.status === 'failed' ? 'is-crit' : j.status === 'completed' || j.status === 'already_downloaded' ? '' : 'is-warn';
        const speed = j.bps ? ` · ${(j.bps / 1048576).toFixed(1)} MB/s` : '';
        return `<div class="dl-row">
          <div class="dl-row-head"><strong>${esc(j.name)}</strong> <code>${esc(j.quant || '')}</code><span class="hcard-sub">${esc(j.status)}${j.total ? ` · ${(j.done / 1024 ** 3 || 0).toFixed(1)} / ${(j.total / 1024 ** 3).toFixed(1)} GB` : ''}${speed}${j.error ? ` · ${esc(j.error)}` : ''}</span></div>
          <div class="meter"><span class="meter-fill ${lvl}" style="width:${pct}%"></span></div>
        </div>`;
    }).join('');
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
            if (['completed', 'failed'].includes(s.status)) { clearInterval(t); pollers.delete(job.id); if (s.status === 'completed') { await detect(); render(); } }
        } catch (e) { updateJob(job.id, { error: e.message }); }
    }, 2000);
    pollers.set(job.id, t);
}

async function startDownload(name, payload, quant, sizeGb) {
    if (!window.confirm(`Download ${name}${quant ? ` (${quant})` : ''}? About ${sizeGb.toFixed(1)} GB will be saved to your LM Studio models folder.`)) return;
    const job = { id: `${Date.now()}`, name, quant, status: 'starting', startedAt: new Date().toISOString() };
    saveJobs([...jobs(), job]);
    renderJobs();
    try {
        const r = await postJson('/api/lms/download', payload);
        updateJob(job.id, { status: r.status, jobId: r.job_id || null, total: r.total_size_bytes || null, done: 0 });
        if (r.job_id) poll({ ...job, jobId: r.job_id });
        if (r.status === 'already_downloaded') { await detect(); render(); }
    } catch (e) {
        updateJob(job.id, { status: 'failed', error: e.message });
    }
}

function downloadCatalog(id, quant) {
    const e = CATALOG.find((x) => x.id === id);
    if (!e) return;
    const a = adviseModel({ ...e, quants: [quant] }, Number($('aCtx').value), machine);
    const payload = e.download.hf ? { model: e.download.hf, quantization: quant } : { model: e.download.model };
    startDownload(e.name, payload, quant, a.best.est.weightsGb);
}

// ------------------------------------------------------------ custom model
function computeCustom() {
    const params = Number($('cParams').value) || 7;
    const active = Number($('cActive').value) || params;
    const quant = $('cQuant').value;
    const arch = estimateArch(params);
    const e = estimate({ params, active, bpw: bpwOf(quant), ctx: Number($('aCtx').value), ...arch, kvBytes: 2, vramGb: machine.vramGb, ramGb: machine.ramGb, gpuBw: machine.vramGb ? machine.gpuBw : 0, ramBw: machine.ramBw });
    const v = $('cVerdict');
    v.dataset.level = e.verdict.level;
    v.textContent = e.verdict.text;
    setText('cSize', gb(e.weightsGb));
    setText('cTotal', gb(e.totalGb));
    setText('cTps', e.genTps ? `~${Math.round(e.genTps)} tok/s` : '–');
    return e;
}

// ------------------------------------------------------------ init
document.addEventListener('DOMContentLoaded', async () => {
    const themeToggle = $('themeToggle');
    setIconElements(themeToggle);
    applyTheme(document.documentElement.getAttribute('data-theme') || 'dark');
    if (themeToggle) themeToggle.addEventListener('click', toggleTheme);

    $('cQuant').innerHTML = QUANTS.filter((q) => !['F16', 'BF16', 'TQ1_0', 'Q1_0'].includes(q.id)).map((q) => `<option ${q.id === 'Q4_K_M' ? 'selected' : ''}>${q.id}</option>`).join('');
    const qp = new URLSearchParams(location.search);
    if (qp.get('use')) $('aUse').value = qp.get('use');
    if (qp.get('ctx')) $('aCtx').value = qp.get('ctx');
    ['aCtx', 'aUse', 'aShow'].forEach((id) => $(id).addEventListener('change', () => { render(); computeCustom(); }));
    $('customForm').addEventListener('input', computeCustom);
    $('cDownload').addEventListener('click', () => {
        const url = $('cUrl').value.trim();
        if (!/^https:\/\/huggingface\.co\/[\w.-]+\/[\w.-]+\/?$/.test(url)) { $('cVerdict').dataset.level = 'crit'; $('cVerdict').textContent = 'Enter a link like https://huggingface.co/<org>/<repo>'; return; }
        const e = computeCustom();
        startDownload(url.split('/').slice(-1)[0], { model: url, quantization: $('cQuant').value }, $('cQuant').value, e.weightsGb);
    });
    document.addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-dl]');
        if (!b) return;
        const sel = document.querySelector(`.adv-qsel[data-for="${b.dataset.dl}"]`);
        downloadCatalog(b.dataset.dl, sel ? sel.value : b.dataset.quant);
    });

    await detect();
    render();
    computeCustom();
    renderJobs();
    jobs().filter((j) => j.jobId && ['downloading', 'paused', 'starting'].includes(j.status)).forEach(poll);
});
