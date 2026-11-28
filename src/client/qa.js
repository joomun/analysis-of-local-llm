// QA tests page: run the suite, A/B settings experiments, history, compare, CSV.
import { applyTheme, toggleTheme, setIconElements } from './ui/theme.js';
import { getJson, postJson, esc, ctxLabel } from './lib/hub-api.js';

const $ = (id) => document.getElementById(id);
const setText = (id, v) => { const e = $(id); if (e) e.textContent = v; };

let tests = [];
let runs = [];
let models = [];
let polling = null;
const selected = new Set();

const fmtJ = (v) => (v == null ? '—' : v >= 1000 ? `${(v / 1000).toFixed(1)} kJ` : `${Math.round(v)} J`);
const fmtMs = (v) => (v == null ? '—' : v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`);
const fmtWhen = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }); };
const cfgText = (c) => !c ? '—' : [c.context_length ? `${ctxLabel(c.context_length)} ctx` : null, c.flash_attention === true ? 'FA on' : c.flash_attention === false ? 'FA off' : null, c.offload_kv_cache_to_gpu === false ? 'KV in RAM' : null, c.parallel ? `${c.parallel} slot${c.parallel > 1 ? 's' : ''}` : null].filter(Boolean).join(' · ') || '—';

// ------------------------------------------------------------ setup
async function loadModels() {
    try {
        const s = await getJson('/api/lms/status');
        models = (s.models || []).filter((m) => m.type === 'llm' || !m.type);
        models.sort((a, b) => ((b.loaded_instances || []).length - (a.loaded_instances || []).length) || a.key.localeCompare(b.key));
        $('qModel').innerHTML = models.length
            ? models.map((m) => `<option value="${esc(m.key)}">${(m.loaded_instances || []).length ? '● ' : ''}${esc(m.display_name || m.key)}${m.quantization && m.quantization.name ? ` · ${esc(m.quantization.name)}` : ''}</option>`).join('')
            : '<option value="">(no models)</option>';
        setText('lmsHint', s.reachable ? `connected · ● = loaded` : `not connected: ${s.error || ''}`);
        $('connStatus').className = `terminal-status ${s.reachable ? 'online' : 'offline'}`;
        setText('statusText', s.reachable ? 'online' : 'offline');
        $('runBtn').disabled = !s.reachable;
        $('abBtn').disabled = !s.reachable;
    } catch (e) {
        setText('lmsHint', e.message);
        $('connStatus').className = 'terminal-status offline'; setText('statusText', 'offline');
    }
}

async function loadTests() {
    tests = (await getJson('/api/qa/tests')).tests;
    $('testList').innerHTML = tests.map((t) => `
      <label class="check qa-test" title="${esc(t.why)}">
        <input type="checkbox" value="${esc(t.id)}" ${t.slow ? '' : 'checked'}>
        <span><strong>${esc(t.name)}</strong> <span class="badge">${esc(t.category)}</span>${t.slow ? ' <span class="badge">slow</span>' : ''}<br><span class="hcard-sub">${esc(t.why)}</span></span>
      </label>`).join('');
}
const chosenTests = () => [...$('testList').querySelectorAll('input:checked')].map((i) => i.value);

// ------------------------------------------------------------ jobs
function showProgress(job) {
    const box = $('progress');
    if (!job) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    setText('progStep', job.status === 'running' ? job.step : job.status === 'error' ? `Failed: ${job.error}` : 'Finished');
    box.querySelector('.spinner').style.display = job.status === 'running' ? '' : 'none';
    $('progLog').textContent = (job.log || []).slice(-12).join('\n');
}

async function poll() {
    try {
        const { job } = await getJson('/api/qa/job');
        showProgress(job);
        const running = job && job.status === 'running';
        $('runBtn').disabled = running;
        $('abBtn').disabled = running;
        if (!running) {
            clearInterval(polling); polling = null;
            await loadRuns();
            if (job && job.runIds && job.runIds.length) {
                if (job.runIds.length > 1) compare(job.runIds); else showRun(job.runIds[0]);
            }
            loadModels();
        }
    } catch { /* keep polling */ }
}
function startPolling() { if (!polling) polling = setInterval(poll, 1500); poll(); }

async function runTests() {
    const model = $('qModel').value;
    const t = chosenTests();
    if (!model || !t.length) return alertMsg('Pick a model and at least one test.');
    try {
        await postJson('/api/qa/run', { model, tests: t, loadIfNeeded: $('qLoad').checked });
        startPolling();
    } catch (e) { alertMsg(e.message); }
}

function variants() {
    return [...document.querySelectorAll('.ab-var')].map((v) => ({
        label: v.querySelector('.ab-label').value || 'variant',
        context_length: Number(v.querySelector('.ab-ctx').value) || undefined,
        flash_attention: v.querySelector('.ab-fa').checked,
        offload_kv_cache_to_gpu: v.querySelector('.ab-kv').checked,
    }));
}

async function runAB() {
    const model = $('qModel').value;
    const t = chosenTests();
    if (!model || !t.length) return alertMsg('Pick a model and at least one test.');
    const v = variants();
    if (!window.confirm(`This reloads ${model} ${v.length} times (once per variant) and then restores its original settings. Bionic requests on this model will be interrupted. Continue?`)) return;
    try {
        await postJson('/api/qa/ab', { model, tests: t, variants: v });
        startPolling();
    } catch (e) { alertMsg(e.message); }
}

function applyPreset(name) {
    const vars = [...document.querySelectorAll('.ab-var')];
    const set = (i, label, ctx, fa, kv) => {
        vars[i].querySelector('.ab-label').value = label;
        vars[i].querySelector('.ab-ctx').value = ctx;
        vars[i].querySelector('.ab-fa').checked = fa;
        vars[i].querySelector('.ab-kv').checked = kv;
    };
    if (name === 'ctx') { set(0, '32k ctx', 32768, true, true); set(1, '128k ctx', 131072, true, true); }
    if (name === 'fa') { set(0, 'FA on', 32768, true, true); set(1, 'FA off', 32768, false, true); }
    if (name === 'kv') { set(0, 'KV on GPU', 32768, true, true); set(1, 'KV in RAM', 32768, true, false); }
}

function alertMsg(msg) {
    const box = $('progress');
    box.classList.remove('hidden');
    box.querySelector('.spinner').style.display = 'none';
    setText('progStep', msg);
    $('progLog').textContent = '';
}

// ------------------------------------------------------------ history
async function loadRuns() {
    runs = (await getJson('/api/qa/results')).runs.slice().reverse();
    const tbody = $('histBody');
    if (!runs.length) { tbody.innerHTML = '<tr><td colspan="12">No runs yet — run the suite above.</td></tr>'; return; }
    tbody.innerHTML = runs.map((r) => {
        const s = r.summary || {};
        const pct = s.total ? s.passed / s.total : 0;
        return `<tr>
          <td><input type="checkbox" data-sel="${esc(r.id)}" ${selected.has(r.id) ? 'checked' : ''} aria-label="Select run"></td>
          <td class="mono">${esc(fmtWhen(r.startedAt))}</td>
          <td><span class="model-name" title="${esc(r.model)}">${esc(r.model)}</span></td>
          <td>${esc(r.label || '—')}</td>
          <td class="num ${pct === 1 ? 'txt-good' : pct < 0.6 ? 'txt-crit' : 'txt-warn'}">${s.passed}/${s.total}</td>
          <td class="num">${s.avgTokPerSec ?? '—'}</td>
          <td class="num">${fmtMs(s.avgTtftMs)}</td>
          <td class="num">${s.avgW != null ? `${Math.round(s.avgW)} W` : '—'}</td>
          <td class="num">${fmtJ(s.avgJPerAnswer)}</td>
          <td class="num">${s.tokPerJ ?? '—'}</td>
          <td class="hcard-sub">${esc(cfgText(r.loadConfig))}</td>
          <td class="row-actions"><button class="btn btn-xs" data-show="${esc(r.id)}">Details</button> <button class="btn btn-xs" data-del="${esc(r.id)}" aria-label="Delete run">✕</button></td>
        </tr>`;
    }).join('');
    $('cmpBtn').disabled = selected.size < 2;
}

function showRun(id) {
    const r = runs.find((x) => x.id === id);
    if (!r) return;
    $('runDetail').innerHTML = `
      <h3 class="sub-head">${esc(r.model)}${r.label ? ` — ${esc(r.label)}` : ''} · ${esc(fmtWhen(r.startedAt))}</h3>
      <div class="table-scroll"><table>
        <thead><tr><th>Test</th><th>Result</th><th>Detail</th><th class="num">First token</th><th class="num">tok/s</th><th class="num">Tokens</th><th class="num">GPU W</th><th class="num">Energy</th><th class="num">tok/J</th><th>Answer</th></tr></thead>
        <tbody>${r.results.map((t) => `<tr>
          <td>${esc(t.name)}<br><span class="badge">${esc(t.category)}</span></td>
          <td><span class="mc-verdict" data-level="${t.pass ? 'good' : 'bad'}">${t.pass ? 'PASS' : t.error ? 'ERROR' : 'FAIL'}</span></td>
          <td class="hcard-sub wrap">${esc(t.detail)}</td>
          <td class="num">${fmtMs(t.ttftMs)}</td>
          <td class="num">${t.tokPerSec ?? '—'}</td>
          <td class="num">${t.completionTokens ?? '—'}${t.reasoningChars ? '<br><span class="hcard-sub">+reasoning</span>' : ''}</td>
          <td class="num">${t.avgW != null ? Math.round(t.avgW) : '—'}</td>
          <td class="num">${fmtJ(t.energyJ)}</td>
          <td class="num">${t.tokPerJ ?? '—'}</td>
          <td><code class="qa-out" title="${esc(t.output || '')}">${esc((t.output || '').slice(0, 120))}</code></td>
        </tr>`).join('')}</tbody>
      </table></div>`;
    $('runDetail').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function compare(ids) {
    const sel = ids.map((id) => runs.find((r) => r.id === id)).filter(Boolean);
    if (sel.length < 2) return;
    const testIds = [...new Set(sel.flatMap((r) => r.results.map((t) => t.id)))];
    const head = `<thead><tr><th>Test</th>${sel.map((r) => `<th>${esc(r.label || r.model)}<br><span class="hcard-sub">${esc(cfgText(r.loadConfig))}</span></th>`).join('')}</tr></thead>`;
    const cell = (t) => !t ? '<td>—</td>' : `<td><span class="mc-verdict" data-level="${t.pass ? 'good' : 'bad'}">${t.pass ? 'PASS' : 'FAIL'}</span> <span class="hcard-sub">${t.tokPerSec ?? '—'} tok/s · ${fmtMs(t.ttftMs)}${t.energyJ != null ? ` · ${fmtJ(t.energyJ)}` : ''}</span></td>`;
    const rows = testIds.map((id) => {
        const name = (sel.flatMap((r) => r.results).find((t) => t.id === id) || {}).name || id;
        return `<tr><td>${esc(name)}</td>${sel.map((r) => cell(r.results.find((t) => t.id === id))).join('')}</tr>`;
    });
    const sum = `<tr class="is-changed"><td><strong>Summary</strong></td>${sel.map((r) => `<td><strong>${r.summary.passed}/${r.summary.total}</strong> · ${r.summary.avgTokPerSec ?? '—'} tok/s · first token ${fmtMs(r.summary.avgTtftMs)}${r.summary.tokPerJ != null ? ` · ${r.summary.tokPerJ} tok/J · ${fmtJ(r.summary.avgJPerAnswer)}/answer` : ''}</td>`).join('')}</tr>`;
    $('cmpTable').innerHTML = `${head}<tbody>${rows.join('')}${sum}</tbody>`;
    $('compare').classList.remove('hidden');
    $('compare').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function exportCsv() {
    const rows = [['run_id', 'started', 'model', 'variant', 'settings', 'test', 'category', 'pass', 'ttft_ms', 'tok_per_s', 'completion_tokens', 'gpu_avg_w', 'energy_j', 'tok_per_j', 'detail']];
    for (const r of runs) for (const t of r.results) {
        rows.push([r.id, r.startedAt, r.model, r.label || '', cfgText(r.loadConfig), t.name, t.category, t.pass ? 'PASS' : 'FAIL', t.ttftMs ?? '', t.tokPerSec ?? '', t.completionTokens ?? '', t.avgW ?? '', t.energyJ ?? '', t.tokPerJ ?? '', t.detail || '']);
    }
    const csv = rows.map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `qa-results-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ------------------------------------------------------------ init
document.addEventListener('DOMContentLoaded', async () => {
    const themeToggle = $('themeToggle');
    setIconElements(themeToggle);
    applyTheme(document.documentElement.getAttribute('data-theme') || 'dark');
    if (themeToggle) themeToggle.addEventListener('click', toggleTheme);

    $('runBtn').addEventListener('click', runTests);
    $('abBtn').addEventListener('click', runAB);
    $('csvBtn').addEventListener('click', exportCsv);
    $('cmpBtn').addEventListener('click', () => compare([...selected]));
    $('cmpClose').addEventListener('click', () => $('compare').classList.add('hidden'));
    $('toggleAll').addEventListener('click', () => {
        const boxes = [...$('testList').querySelectorAll('input')];
        const allOn = boxes.every((b) => b.checked);
        boxes.forEach((b) => { const t = tests.find((x) => x.id === b.value); b.checked = allOn ? !(t && t.slow) : true; });
    });
    document.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => applyPreset(b.dataset.preset)));
    document.addEventListener('click', async (e) => {
        const s = e.target.closest('[data-show]');
        if (s) return showRun(s.dataset.show);
        const d = e.target.closest('[data-del]');
        if (d && window.confirm('Delete this run?')) {
            try { await postJson('/api/qa/results/delete', { id: d.dataset.del }); selected.delete(d.dataset.del); await loadRuns(); } catch (err) { alertMsg(err.message); }
        }
    });
    document.addEventListener('change', (e) => {
        const c = e.target.closest('[data-sel]');
        if (!c) return;
        if (c.checked) selected.add(c.dataset.sel); else selected.delete(c.dataset.sel);
        $('cmpBtn').disabled = selected.size < 2;
    });

    await Promise.all([loadTests(), loadModels(), loadRuns()]);
    // Resume showing a job that is still running (e.g. after a page refresh).
    const { job } = await getJson('/api/qa/job');
    if (job && job.status === 'running') startPolling();
});
