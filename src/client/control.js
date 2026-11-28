// Control panel: show loaded models, reload with new settings after a
// before/after diff + confirmation, memory estimate via the lms CLI.
import { applyTheme, toggleTheme, setIconElements } from './ui/theme.js';
import { GPUS, RAM_TYPES, recommendSettings } from './home/calc.js';
import { getJson, postJson, esc, matchRestModel, ctxLabel } from './lib/hub-api.js';

const $ = (id) => document.getElementById(id);
const setText = (id, v) => { const e = $(id); if (e) e.textContent = v; };

let lms = { reachable: false, models: [] };
let perf = null;
const machine = { vramGb: 16, ramGb: 32, gpuBw: 960, ramBw: 80 };
const params = new URLSearchParams(location.search);

function log(msg, level = 'info') {
    const box = $('activity');
    if (box.querySelector('.events-empty')) box.innerHTML = '';
    const row = document.createElement('div');
    row.className = `event event-${level === 'error' ? 'error' : 'warn'}`;
    row.innerHTML = `<span class="event-time">${new Date().toLocaleTimeString()}</span><span class="event-tag">${level === 'error' ? 'ERR' : level === 'ok' ? 'OK' : 'INFO'}</span><span class="event-msg"></span>`;
    row.querySelector('.event-msg').textContent = msg;
    box.prepend(row);
}

// ------------------------------------------------------------ data
async function loadStatus(refreshForm = true) {
    try {
        lms = await getJson('/api/lms/status');
    } catch (e) {
        lms = { reachable: false, error: e.message, models: [] };
    }
    const urlEl = $('lmsUrl');
    if (urlEl && document.activeElement !== urlEl) urlEl.value = lms.url || '';
    setText('urlSource', lms.source === 'env' ? '(from LMSTUDIO_URL — edit the env var to change)' : lms.source === 'saved' ? '(saved)' : '(auto-detected)');
    if (urlEl) urlEl.disabled = lms.source === 'env';
    const banner = $('lmsBanner');
    if (lms.reachable) {
        banner.dataset.level = 'good';
        const loaded = lms.models.filter((m) => (m.loaded_instances || []).length).length;
        setText('lmsTitle', `Connected to ${lms.url}`);
        setText('lmsSub', `${lms.models.filter((m) => m.type === 'llm').length} models available · ${loaded} loaded · API token: ${lms.auth ? 'yes' : 'no'} · lms CLI: ${lms.cli ? 'found' : 'not found (estimates & parallel slots unavailable)'}`);
        $('setupHelp').open = false;
        $('connStatus').className = 'terminal-status online'; setText('statusText', 'online');
    } else {
        banner.dataset.level = 'crit';
        setText('lmsTitle', 'LM Studio not reachable');
        setText('lmsSub', `${lms.error || 'Unknown error'}${lms.tried ? ` (tried ${lms.tried.join(', ')})` : ''}`);
        $('setupHelp').open = true;
        $('connStatus').className = 'terminal-status offline'; setText('statusText', 'offline');
    }
    $('estBtn').disabled = !lms.cli;
    $('tParUse').disabled = !lms.cli;
    renderLoaded();
    if (refreshForm) fillModelSelect();
}

async function loadPerfAndMachine() {
    try { perf = await getJson('/api/performance-data'); } catch { perf = null; }
    try {
        const s = await getJson('/api/system');
        if (s.ram && s.ram.totalMb) machine.ramGb = Math.round(s.ram.totalMb / 1024);
        if (s.gpu && s.gpu.memTotalMb) {
            machine.vramGb = Math.round(s.gpu.memTotalMb / 1024);
            const g = GPUS.find((x) => x.match && x.match.test(s.gpu.name || ''));
            if (g) machine.gpuBw = g.bw;
        } else { machine.vramGb = 0; machine.gpuBw = 0; }
        machine.ramBw = RAM_TYPES.find((r) => r.id === 'ddr5').bw;
    } catch { /* defaults */ }
}

// ------------------------------------------------------------ render
const yesNo = (v) => (v === true ? 'on' : v === false ? 'off' : '—');

function renderLoaded() {
    const rows = [];
    for (const m of lms.models) for (const i of m.loaded_instances || []) rows.push({ m, i });
    setText('loadedHint', lms.reachable ? `${rows.length} instance${rows.length === 1 ? '' : 's'}` : 'not connected');
    const tbody = $('loadedBody');
    if (!rows.length) { tbody.innerHTML = `<tr><td colspan="8">${lms.reachable ? 'Nothing loaded. Bionic loads a model on first use, or load one below.' : 'Not connected to LM Studio.'}</td></tr>`; return; }
    tbody.innerHTML = rows.map(({ m, i }) => {
        const c = i.config || {};
        return `<tr>
          <td><span class="model-name" title="${esc(m.key)}">${esc(m.display_name || m.key)}</span></td>
          <td><code>${esc(i.id)}</code></td>
          <td class="num">${c.context_length ? c.context_length.toLocaleString() : '—'}</td>
          <td class="num ${c.parallel > 1 ? 'txt-warn' : ''}">${c.parallel ?? '—'}</td>
          <td class="${c.flash_attention === false ? 'txt-warn' : ''}">${yesNo(c.flash_attention)}</td>
          <td>${yesNo(c.offload_kv_cache_to_gpu)}</td>
          <td class="num">${c.eval_batch_size ?? '—'}</td>
          <td class="row-actions"><button class="btn btn-xs" data-tune="${esc(m.key)}">Tune</button> <button class="btn btn-xs" data-unload="${esc(m.key)}" data-inst="${esc(i.id)}">Unload</button></td>
        </tr>`;
    }).join('');
}

function fillModelSelect() {
    const sel = $('tModel');
    const prev = sel.value;
    const llms = lms.models.filter((m) => m.type === 'llm' || !m.type);
    llms.sort((a, b) => ((b.loaded_instances || []).length - (a.loaded_instances || []).length) || a.key.localeCompare(b.key));
    sel.innerHTML = llms.length
        ? llms.map((m) => `<option value="${esc(m.key)}">${(m.loaded_instances || []).length ? '● ' : ''}${esc(m.display_name || m.key)}${m.quantization && m.quantization.name ? ` · ${esc(m.quantization.name)}` : ''}</option>`).join('')
        : '<option value="">(no models — connect to LM Studio)</option>';
    // Deep link: ?model=<gguf or key>&rec=1 | &ctx=…&fa=1&parallel=1
    const want = params.get('model');
    if (want && !fillModelSelect.done) {
        const match = matchRestModel(want, llms);
        if (match) sel.value = match.key;
        else if (llms.length) log(`Could not match "${want}" to a model in LM Studio — pick it manually.`, 'error');
    } else if (prev && llms.some((m) => m.key === prev)) sel.value = prev;
    onModelChange();
    if (want && !fillModelSelect.done && sel.value) {
        fillModelSelect.done = true;
        if (params.get('rec')) fillRecommended();
        if (params.get('ctx')) setCtx(Number(params.get('ctx')));
        if (params.get('fa')) $('tFa').checked = params.get('fa') === '1';
        if (params.get('parallel') && lms.cli) { $('tParUse').checked = true; $('tPar').disabled = false; $('tPar').value = params.get('parallel'); }
        renderDiff();
        $('tune').scrollIntoView({ block: 'start' });
    }
}

const selected = () => lms.models.find((m) => m.key === $('tModel').value) || null;
const currentCfg = () => { const m = selected(); const i = m && (m.loaded_instances || [])[0]; return i ? i.config || {} : null; };

function setCtx(n) {
    const sel = $('tCtx');
    if (!n) return;
    if (![...sel.options].some((o) => Number(o.value) === n)) {
        const o = document.createElement('option'); o.value = n; o.textContent = `${n.toLocaleString()} (${ctxLabel(n)})`; sel.appendChild(o);
    }
    sel.value = String(n);
}

function onModelChange() {
    const m = selected();
    const sel = $('tCtx');
    if (!m) { sel.innerHTML = ''; renderDiff(); return; }
    const max = m.max_context_length || 131072;
    const steps = [4096, 8192, 16384, 24576, 32768, 49152, 65536, 98304, 131072, 196608, 262144].filter((s) => s <= max);
    sel.innerHTML = steps.map((s) => `<option value="${s}">${s.toLocaleString()} (${ctxLabel(s)})</option>`).join('');
    const cur = currentCfg();
    setCtx(cur && cur.context_length ? cur.context_length : Math.min(32768, max));
    $('tFa').checked = cur ? cur.flash_attention !== false : true;
    $('tKvGpu').checked = cur ? cur.offload_kv_cache_to_gpu !== false : true;
    const bits = [m.params_string, m.quantization && m.quantization.name, m.size_bytes ? `${(m.size_bytes / 1024 ** 3).toFixed(1)} GB file` : null, `max ${ctxLabel(max)} ctx`, m.capabilities && m.capabilities.trained_for_tool_use ? 'tool use' : null, m.capabilities && m.capabilities.vision ? 'vision' : null].filter(Boolean);
    setText('tModelInfo', `${m.key} · ${bits.join(' · ')}${cur ? ' · loaded' : ' · not loaded'}`);
    $('recNotes').innerHTML = '';
    $('estOut').classList.add('hidden');
    renderDiff();
}

function desired() {
    const cfg = { context_length: Number($('tCtx').value) || undefined, flash_attention: $('tFa').checked, offload_kv_cache_to_gpu: $('tKvGpu').checked };
    if ($('tParUse').checked) cfg.parallel = Number($('tPar').value) || 1;
    return cfg;
}

function renderDiff() {
    const m = selected();
    const tbody = $('diffBody');
    if (!m) { tbody.innerHTML = '<tr><td colspan="3">Pick a model</td></tr>'; return; }
    const cur = currentCfg();
    const d = desired();
    const row = (name, now, next) => `<tr class="${String(now) !== String(next) ? 'is-changed' : ''}"><td>${name}</td><td>${esc(now)}</td><td>${esc(next)}</td></tr>`;
    tbody.innerHTML = [
        row('State', cur ? 'loaded' : 'not loaded', 'loaded'),
        row('Context length', cur && cur.context_length ? cur.context_length.toLocaleString() : '—', d.context_length ? d.context_length.toLocaleString() : 'default'),
        row('Flash attention', cur ? yesNo(cur.flash_attention) : '—', d.parallel ? 'model default' : yesNo(d.flash_attention)),
        row('KV cache on GPU', cur ? yesNo(cur.offload_kv_cache_to_gpu) : '—', d.parallel ? 'model default' : yesNo(d.offload_kv_cache_to_gpu)),
        row('Parallel slots', cur && cur.parallel != null ? cur.parallel : '—', d.parallel ? d.parallel : (cur && cur.parallel != null ? `${cur.parallel} (unchanged)` : 'default')),
    ].join('');
}

function fillRecommended() {
    const m = selected();
    if (!m) return;
    const models = (perf && perf.models) || [];
    // Find the log entry for this LM Studio model (reverse match).
    const logModel = models.find((x) => x.name && matchRestModel(x.name, [m]) === m) || null;
    const cur = currentCfg();
    const entry = logModel || { name: m.key, lastCtx: cur ? cur.context_length : 32768, context: {} };
    const rec = recommendSettings({ ...entry, lastCtx: (cur && cur.context_length) || entry.lastCtx }, machine);
    setCtx(Math.min(rec.context_length, m.max_context_length || rec.context_length));
    $('tFa').checked = true;
    $('tKvGpu').checked = rec.fitsVram;
    if (lms.cli && (!cur || cur.parallel !== 1)) { $('tParUse').checked = true; $('tPar').disabled = false; $('tPar').value = 1; }
    const notes = [...rec.notes];
    if (!logModel) notes.unshift('No history for this model in your logs — based on its size only.');
    if (!lms.cli && (!cur || cur.parallel > 1)) notes.push('Install the lms CLI to also set parallel slots to 1.');
    $('recNotes').innerHTML = notes.map((n) => `<li>${esc(n)}</li>`).join('');
    renderDiff();
}

// ------------------------------------------------------------ actions
async function doEstimate() {
    const m = selected(); if (!m) return;
    const out = $('estOut');
    out.classList.remove('hidden'); out.dataset.level = 'good'; out.textContent = 'Estimating…';
    try {
        const r = await postJson('/api/lms/estimate', { model: m.key, context_length: desired().context_length });
        const vram = machine.vramGb;
        out.dataset.level = r.fits === false ? 'crit' : r.gpuGb != null && vram && r.gpuGb > vram - 0.8 ? 'warn' : 'good';
        out.textContent = r.gpuGb != null ? `LM Studio estimate: ${r.gpuGb} GB GPU · ${r.totalGb} GB total${vram ? ` (you have ${vram} GB VRAM)` : ''}. ${r.fits === false ? 'Blocked by guardrails.' : ''}` : r.raw;
        log(`Estimate for ${m.key} @ ${desired().context_length}: ${r.gpuGb ?? '?'} GB GPU / ${r.totalGb ?? '?'} GB total`);
    } catch (e) {
        out.dataset.level = 'crit'; out.textContent = e.message; log(e.message, 'error');
    }
}

function askApply() {
    if (!selected()) return;
    const cur = currentCfg();
    setText('confirmText', cur
        ? 'This will unload the model — any Bionic request running on it stops — and load it again with the new settings. Continue?'
        : 'This will load the model with the settings shown. Continue?');
    $('confirmBox').classList.remove('hidden');
    $('confirmYes').focus();
}

async function doApply() {
    $('confirmBox').classList.add('hidden');
    const m = selected(); if (!m) return;
    const d = desired();
    $('applyBtn').disabled = true;
    log(`Reloading ${m.key} with ${JSON.stringify(d)}…`);
    try {
        const r = await postJson('/api/lms/load', { model: m.key, ...d });
        const now = (r.now || [])[0];
        log(`Loaded ${m.key} via ${r.result.via}${r.result.load_time_seconds ? ` in ${r.result.load_time_seconds.toFixed ? r.result.load_time_seconds.toFixed(1) : r.result.load_time_seconds}s` : ''}${now ? ` — context ${now.config.context_length}, parallel ${now.config.parallel ?? '?'}` : ''}`, 'ok');
    } catch (e) {
        log(`Load failed: ${e.message}`, 'error');
    }
    $('applyBtn').disabled = false;
    await loadStatus();
}

async function doUnload(key, inst) {
    if (!window.confirm(`Unload ${key}? Any running Bionic request on it will stop.`)) return;
    try {
        const r = await postJson('/api/lms/unload', { model: key, instance_id: inst });
        log(`Unloaded ${r.unloaded.join(', ')}`, 'ok');
    } catch (e) { log(`Unload failed: ${e.message}`, 'error'); }
    await loadStatus();
}

// ------------------------------------------------------------ init
document.addEventListener('DOMContentLoaded', async () => {
    const themeToggle = $('themeToggle');
    setIconElements(themeToggle);
    applyTheme(document.documentElement.getAttribute('data-theme') || 'dark');
    if (themeToggle) themeToggle.addEventListener('click', toggleTheme);

    $('refreshBtn').addEventListener('click', () => loadStatus(true));
    $('urlSave').addEventListener('click', async () => {
        try {
            await postJson('/api/lms/config', { url: $('lmsUrl').value.trim() });
            log(`Server URL set to ${$('lmsUrl').value.trim()}`, 'ok');
        } catch (e) { log(e.message, 'error'); }
        loadStatus(true);
    });
    $('urlAuto').addEventListener('click', async () => {
        try { await postJson('/api/lms/config', { url: null }); log('Server URL: auto-detect (1234, 1235)', 'ok'); } catch (e) { log(e.message, 'error'); }
        loadStatus(true);
    });
    $('tModel').addEventListener('change', onModelChange);
    $('tuneForm').addEventListener('input', renderDiff);
    $('tParUse').addEventListener('change', () => { $('tPar').disabled = !$('tParUse').checked; renderDiff(); });
    $('recBtn').addEventListener('click', fillRecommended);
    $('estBtn').addEventListener('click', doEstimate);
    $('applyBtn').addEventListener('click', askApply);
    $('confirmYes').addEventListener('click', doApply);
    $('confirmNo').addEventListener('click', () => $('confirmBox').classList.add('hidden'));
    document.addEventListener('click', (e) => {
        const t = e.target.closest('[data-tune]');
        if (t) { $('tModel').value = t.dataset.tune; onModelChange(); $('tune').scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
        const u = e.target.closest('[data-unload]');
        if (u) doUnload(u.dataset.unload, u.dataset.inst);
    });

    await loadPerfAndMachine();
    await loadStatus();
    setInterval(() => { if (document.visibilityState === 'visible') loadStatus(false); }, 15000);
});
