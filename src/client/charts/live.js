// Live throughput feed over Server-Sent Events (/api/live).
// Chart is global via CDN (no module import).
import { themeColor } from '../utils/theme-colors.js';

const MAX_SAMPLES = 240;

let liveChart = null;
let eventSource = null;
let paused = false;
const listeners = new Map(); // event name -> Set<fn>
const liveData = { labels: [], tps: [], prompt: [] };

// Charts skip redraws while the tab is hidden; redraw once when it comes back.
document.addEventListener('visibilitychange', () => { if (!document.hidden && liveChart) liveChart.update('none'); });

function setText(id, val) { const el = document.getElementById(id); if (el) el.textContent = val; }

/** Format a tok/s value; '—' for null / non-finite. */
function fmtTps(v) {
    if (v === null || v === undefined) return '—';
    const n = Number(v);
    return Number.isFinite(n) ? n.toFixed(2) : '—';
}

function fmtCtx(used, limit) {
    if (used === null || used === undefined) return '—';
    if (!limit) return Number(used).toLocaleString();
    return `${Math.round((100 * used) / limit)}%`;
}

/** Subscribe to raw SSE events (e.g. 'system'). */
export function onLive(event, fn) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(fn);
}
function emit(event, data) {
    const set = listeners.get(event);
    if (set) for (const fn of set) { try { fn(data); } catch (e) { console.error(e); } }
}

export function initLiveChart() {
    const ctx = document.getElementById('liveChart');
    if (!ctx || typeof Chart === 'undefined' || liveChart) return;
    liveChart = new Chart(ctx, {
        type: 'line',
        data: {
            labels: liveData.labels,
            datasets: [
                { label: 'Generation tok/s', data: liveData.tps, borderColor: themeColor('--accent'), backgroundColor: 'transparent', tension: 0.25, pointRadius: 2, spanGaps: true, yAxisID: 'y' },
                { label: 'Prompt tok/s', data: liveData.prompt, borderColor: themeColor('--accent-2'), backgroundColor: 'transparent', tension: 0.25, pointRadius: 2, spanGaps: true, yAxisID: 'y1' },
            ],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            interaction: { mode: 'index', intersect: false },
            scales: {
                y: { beginAtZero: true, title: { display: true, text: 'gen tok/s' } },
                y1: { beginAtZero: true, position: 'right', grid: { drawOnChartArea: false }, title: { display: true, text: 'prompt tok/s' } },
            },
        },
    });
}

export function retheme() {
    if (!liveChart) return;
    liveChart.data.datasets[0].borderColor = themeColor('--accent');
    liveChart.data.datasets[1].borderColor = themeColor('--accent-2');
    liveChart.update('none');
}

function addSample(s) {
    const t = s.ts ? new Date(String(s.ts).replace(' ', 'T')) : new Date();
    liveData.labels.push(Number.isNaN(t.getTime()) ? '' : t.toLocaleTimeString());
    liveData.tps.push(s.tps ?? null);
    liveData.prompt.push(s.promptTps ?? null);
    if (liveData.labels.length > MAX_SAMPLES) {
        liveData.labels.shift(); liveData.tps.shift(); liveData.prompt.shift();
    }
}

function showSample(s) {
    if (s.tps !== null && s.tps !== undefined && Number.isFinite(Number(s.tps))) setText('liveCurrent', fmtTps(s.tps));
    if (s.promptTps !== null && s.promptTps !== undefined && Number.isFinite(Number(s.promptTps))) setText('livePrompt', fmtTps(s.promptTps));
    if (s.model) setText('liveModel', s.model);
    if (s.ctxTokens !== null && s.ctxTokens !== undefined) {
        setText('liveCtx', fmtCtx(s.ctxTokens, s.ctxLimit));
        const el = document.getElementById('liveCtx');
        if (el) el.title = `${Number(s.ctxTokens).toLocaleString()} of ${s.ctxLimit ? Number(s.ctxLimit).toLocaleString() : '?'} tokens`;
    }
    if (s.ts) setText('liveLast', String(s.ts).slice(11));
}

function setBadge(state) {
    const badge = document.getElementById('liveBadge');
    if (!badge) return;
    badge.classList.toggle('is-paused', state === 'paused');
    badge.classList.toggle('is-error', state === 'error');
    setText('liveBadgeText', state === 'paused' ? 'PAUSED' : state === 'error' ? 'RECONNECTING' : 'LIVE');
}

export function connectLive() {
    if (eventSource) return;
    eventSource = new EventSource('/api/live');
    setBadge('live');

    eventSource.addEventListener('open', () => setBadge(paused ? 'paused' : 'live'));
    eventSource.addEventListener('error', () => setBadge('error'));

    eventSource.addEventListener('init', (e) => {
        const data = JSON.parse(e.data);
        setText('liveFile', data.file ? String(data.file).split(/[\\/]/).pop() : '—');
        const fileEl = document.getElementById('liveFile');
        if (fileEl) fileEl.title = data.file || '';
        liveData.labels.length = 0; liveData.tps.length = 0; liveData.prompt.length = 0;
        const history = Array.isArray(data.history) ? data.history : [];
        history.forEach(addSample);
        // Seed the readouts with the most recent valid values.
        for (const s of history) showSample(s);
        if (!history.length && data.model) setText('liveModel', data.model);
        if (liveChart) liveChart.update('none');
    });

    eventSource.addEventListener('sample', (e) => {
        if (paused) return;
        const s = JSON.parse(e.data);
        addSample(s);
        showSample(s);
        if (liveChart && !document.hidden) liveChart.update('none');
        emit('sample', s);
    });

    eventSource.addEventListener('model', (e) => {
        const m = JSON.parse(e.data);
        setText('liveModel', m.model || '—');
    });

    eventSource.addEventListener('meta', (e) => {
        const d = JSON.parse(e.data);
        setText('liveFile', d.file ? String(d.file).split(/[\\/]/).pop() : '—');
    });

    eventSource.addEventListener('events', (e) => emit('events', JSON.parse(e.data)));
    eventSource.addEventListener('system', (e) => emit('system', JSON.parse(e.data)));
}

export function disconnectLive() {
    if (eventSource) { eventSource.close(); eventSource = null; }
}

/** Pause/resume the throughput chart (system metrics keep streaming). */
export function toggleLive() {
    paused = !paused;
    setBadge(paused ? 'paused' : 'live');
    setText('liveToggleLabel', paused ? 'Resume' : 'Pause');
    const btn = document.getElementById('liveToggle');
    if (btn) btn.setAttribute('aria-pressed', String(!paused));
}
