// System resources panel: CPU / RAM / LLM processes / GPU, fed by 'system'
// SSE events (see server.js + systemMonitor.js) and seeded from /api/system.
import { themeColor, withAlpha } from '../utils/theme-colors.js';

const MAX_POINTS = 150;
let chart = null;
let latest = null;
const series = { labels: [], cpu: [], ram: [], llmCpu: [], vram: [] };

function el(id) { return document.getElementById(id); }
function setText(id, v) { const e = el(id); if (e) e.textContent = v; }
function gb(mb) { return mb === null || mb === undefined ? null : mb / 1024; }
function fmt1(v) { return v === null || v === undefined || !Number.isFinite(Number(v)) ? '–' : Number(v).toFixed(1); }

function setMeter(id, pct) {
    const bar = el(id);
    if (!bar) return;
    const p = pct === null || pct === undefined ? 0 : Math.max(0, Math.min(100, pct));
    bar.style.width = `${p}%`;
    bar.classList.toggle('is-warn', p >= 75 && p < 90);
    bar.classList.toggle('is-crit', p >= 90);
    const meter = bar.parentElement;
    if (meter) meter.setAttribute('aria-valuenow', String(Math.round(p)));
}

export function initSystemChart() {
    const ctx = el('systemChart');
    if (!ctx || typeof Chart === 'undefined' || chart) return;
    const line = (label, data, color, dash) => ({
        label, data, borderColor: color, backgroundColor: withAlpha(color, 0.12),
        borderDash: dash || [], tension: 0.25, pointRadius: 0, borderWidth: 2, spanGaps: true, fill: false,
    });
    chart = new Chart(ctx, {
        type: 'line',
        data: {
            labels: series.labels,
            datasets: [
                line('CPU %', series.cpu, themeColor('--accent')),
                line('RAM %', series.ram, themeColor('--accent-2')),
                line('LLM process CPU %', series.llmCpu, themeColor('--terminal-yellow'), [4, 4]),
                line('VRAM %', series.vram, themeColor('--accent-3'), [2, 3]),
            ],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            interaction: { mode: 'index', intersect: false },
            scales: { y: { min: 0, max: 100, ticks: { callback: (v) => `${v}%` } }, x: { ticks: { maxTicksLimit: 8 } } },
        },
    });
}

export function retheme() {
    if (!chart) return;
    const c = [themeColor('--accent'), themeColor('--accent-2'), themeColor('--terminal-yellow'), themeColor('--accent-3')];
    chart.data.datasets.forEach((d, i) => { d.borderColor = c[i]; d.backgroundColor = withAlpha(c[i], 0.12); });
    chart.update('none');
}

function pushPoint(t, p) {
    series.labels.push(new Date(t).toLocaleTimeString());
    series.cpu.push(p.cpu ?? null);
    series.ram.push(p.ramPct ?? null);
    series.llmCpu.push(p.llmCpu ?? null);
    series.vram.push(p.vramPct ?? null);
    if (series.labels.length > MAX_POINTS) Object.values(series).forEach((a) => a.shift());
}

function render(snap) {
    latest = snap;
    const { cpu = {}, ram = {}, llm = {}, gpu = null, host = {} } = snap;

    setText('sysCpu', fmt1(cpu.pct));
    setMeter('sysCpuBar', cpu.pct);
    const busiest = Array.isArray(cpu.cores) && cpu.cores.length ? Math.max(...cpu.cores) : null;
    setText('sysCpuSub', `${cpu.count || '?'} threads${busiest !== null ? ` · busiest core ${busiest.toFixed(0)}%` : ''}`);

    setText('sysRam', fmt1(ram.pct));
    setMeter('sysRamBar', ram.pct);
    setText('sysRamSub', ram.usedMb ? `${gb(ram.usedMb).toFixed(1)} / ${gb(ram.totalMb).toFixed(1)} GB · ${gb(ram.freeMb).toFixed(1)} GB free` : '—');

    const llmGb = gb(llm.rssMb);
    setText('sysLlm', llmGb === null ? '–' : llmGb.toFixed(1));
    setMeter('sysLlmBar', llm.rssMb && ram.totalMb ? (100 * llm.rssMb) / ram.totalMb : 0);
    const n = Array.isArray(llm.processes) ? llm.processes.length : 0;
    setText('sysLlmSub', n
        ? `${n} process${n === 1 ? '' : 'es'}${llm.cpuPct !== null && llm.cpuPct !== undefined ? ` · ${llm.cpuPct.toFixed(0)}% CPU` : ''}`
        : 'no LM Studio / Bionic process found');

    if (gpu && gpu.memTotalMb) {
        const vram = (100 * gpu.memUsedMb) / gpu.memTotalMb;
        setText('sysGpu', fmt1(vram));
        setMeter('sysGpuBar', vram);
        const bits = [gpu.name, `${gb(gpu.memUsedMb).toFixed(1)}/${gb(gpu.memTotalMb).toFixed(1)} GB`];
        if (gpu.utilPct !== null) bits.push(`${gpu.utilPct}% util`);
        if (gpu.tempC !== null) bits.push(`${gpu.tempC}°C`);
        if (gpu.powerW != null) bits.push(`${Math.round(gpu.powerW)} W`);
        setText('sysGpuSub', bits.join(' · '));
        const sub = el('sysGpuSub'); if (sub) sub.title = bits.join(' · ');
    } else {
        setText('sysGpu', '–');
        setMeter('sysGpuBar', 0);
        setText('sysGpuSub', 'no NVIDIA GPU detected (nvidia-smi)');
    }

    setText('systemHint', `${host.hostname || 'host'} · ${host.platform || ''} · updated ${new Date(snap.at || Date.now()).toLocaleTimeString()}`);
    renderProcesses(llm.processes || []);
}

function renderProcesses(procs) {
    const tbody = el('procTableBody');
    if (!tbody) return;
    tbody.innerHTML = '';
    if (!procs.length) {
        tbody.innerHTML = '<tr><td colspan="4">No LM Studio / Bionic / llama.cpp process found. Set <code>LLM_PROCESS_MATCH</code> to match your process names.</td></tr>';
        return;
    }
    const frag = document.createDocumentFragment();
    for (const p of procs) {
        const tr = document.createElement('tr');
        const name = document.createElement('td');
        const span = document.createElement('span'); span.className = 'model-name'; span.textContent = p.name; span.title = p.name;
        name.appendChild(span);
        tr.appendChild(name);
        [String(p.pid), p.rssMb >= 1024 ? `${(p.rssMb / 1024).toFixed(2)} GB` : `${p.rssMb} MB`, p.cpuPct === null || p.cpuPct === undefined ? '—' : `${p.cpuPct.toFixed(1)}%`]
            .forEach((t) => { const td = document.createElement('td'); td.className = 'num'; td.textContent = t; tr.appendChild(td); });
        frag.appendChild(tr);
    }
    tbody.appendChild(frag);
}

/** Handle one 'system' SSE snapshot. */
export function onSystemSample(snap) {
    if (!snap) return;
    const last = snap.history && snap.history.length ? snap.history[snap.history.length - 1] : null;
    pushPoint(Date.now(), last || {
        cpu: snap.cpu ? snap.cpu.pct : null,
        ramPct: snap.ram ? snap.ram.pct : null,
        llmCpu: snap.llm ? snap.llm.cpuPct : null,
        vramPct: snap.gpu && snap.gpu.memTotalMb ? (100 * snap.gpu.memUsedMb) / snap.gpu.memTotalMb : null,
    });
    render(snap);
    if (chart && !document.hidden) chart.update('none');
}

// Charts skip redraws while the tab is hidden; redraw once when it comes back.
document.addEventListener('visibilitychange', () => { if (!document.hidden && chart) chart.update('none'); });


/** Seed from GET /api/system (includes up to 5 min of history). */
export async function loadSystem() {
    try {
        const resp = await fetch('/api/system');
        if (!resp.ok) return;
        const snap = await resp.json();
        if (Array.isArray(snap.history)) {
            series.labels.length = 0; series.cpu.length = 0; series.ram.length = 0; series.llmCpu.length = 0; series.vram.length = 0;
            snap.history.forEach((h) => pushPoint(h.t, h));
        }
        render(snap);
        if (chart) chart.update('none');
    } catch (e) {
        console.warn('System info unavailable:', e.message);
    }
}

export function getLatestSystem() { return latest; }
