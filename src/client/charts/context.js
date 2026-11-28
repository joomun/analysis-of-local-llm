// Context-window & prompt-cache panel + recommendations.
import { themeColor, withAlpha } from '../utils/theme-colors.js';

let chart = null;

function el(id) { return document.getElementById(id); }
function setText(id, v) { const e = el(id); if (e) e.textContent = v; }
function num(v) { return v === null || v === undefined ? '–' : Number(v).toLocaleString(); }
function pct(v, d = 0) { return v === null || v === undefined ? '–' : `${(v * 100).toFixed(d)}%`; }
function esc(s) { return String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])); }
function level(e, cls) { if (!e) return; e.classList.remove('is-warn', 'is-crit', 'is-good'); if (cls) e.classList.add(cls); }

export function initContextChart() {
    const ctx = el('contextChart');
    if (!ctx || typeof Chart === 'undefined' || chart) return;
    chart = new Chart(ctx, {
        data: {
            labels: [],
            datasets: [
                { type: 'bar', label: 'Prompt tokens re-processed', data: [], stack: 'ctx', backgroundColor: withAlpha(themeColor('--accent-2'), 0.75) },
                { type: 'bar', label: 'Prompt tokens from cache', data: [], stack: 'ctx', backgroundColor: withAlpha(themeColor('--accent'), 0.55) },
                { type: 'bar', label: 'Generated tokens', data: [], stack: 'ctx', backgroundColor: withAlpha(themeColor('--accent-3'), 0.7) },
                { type: 'line', label: 'Context limit', data: [], borderColor: themeColor('--terminal-red'), borderDash: [6, 4], pointRadius: 0, borderWidth: 2, stepped: true },
            ],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            interaction: { mode: 'index', intersect: false },
            scales: { x: { stacked: true, ticks: { maxTicksLimit: 10 } }, y: { stacked: true, beginAtZero: true, title: { display: true, text: 'tokens in context' } } },
            plugins: {
                tooltip: {
                    callbacks: {
                        afterTitle: (items) => {
                            const row = chart && chart.$rows ? chart.$rows[items[0].dataIndex] : null;
                            if (!row) return '';
                            const p = row.limit ? ` · ${Math.round((100 * row.used) / row.limit)}% full` : '';
                            return `${row.model || ''}${p}${row.messages ? ` · ${row.messages} msgs` : ''}`;
                        },
                    },
                },
            },
        },
    });
}

export function retheme() {
    if (!chart) return;
    const d = chart.data.datasets;
    d[0].backgroundColor = withAlpha(themeColor('--accent-2'), 0.75);
    d[1].backgroundColor = withAlpha(themeColor('--accent'), 0.55);
    d[2].backgroundColor = withAlpha(themeColor('--accent-3'), 0.7);
    d[3].borderColor = themeColor('--terminal-red');
    chart.update('none');
}

export function updateContext(context, models, system) {
    const c = context || {};
    setText('ctxLimit', num(c.limit));
    setText('ctxAvg', num(c.avgUsed));
    setText('ctxAvgPct', c.avgPct !== null && c.avgPct !== undefined ? `${pct(c.avgPct)} of limit on average` : '—');
    setText('ctxPeak', num(c.peakUsed));
    setText('ctxPeakPct', c.peakPct !== null && c.peakPct !== undefined ? `${pct(c.peakPct)} of limit at peak` : '—');
    level(el('ctxPeak'), c.peakPct >= 0.95 ? 'is-crit' : c.peakPct >= 0.8 ? 'is-warn' : null);
    setText('ctxNear', c.nearLimit ?? '–');
    level(el('ctxNear'), c.nearLimit > 0 ? 'is-warn' : c.samples ? 'is-good' : null);
    setText('ctxReuse', pct(c.cacheReusePct));
    level(el('ctxReuse'), c.cacheReusePct === null || c.cacheReusePct === undefined ? null : c.cacheReusePct >= 0.6 ? 'is-good' : c.cacheReusePct < 0.3 ? 'is-warn' : null);
    setText('ctxMsgs', c.avgMessages ?? '–');
    setText('ctxMsgsMax', c.maxMessages ? `max ${c.maxMessages} in one request` : '—');
    setText('contextHint', c.samples ? `${c.samples} requests with context data` : 'no context data in this scope');

    const rows = Array.isArray(c.timeline) ? c.timeline : [];
    if (chart) {
        chart.$rows = rows;
        chart.data.labels = rows.map((r) => (r.ts ? String(r.ts).slice(5, 16) : ''));
        const promptTotal = (r) => Math.max(0, (r.used || 0) - (r.genTokens || 0));
        chart.data.datasets[0].data = rows.map((r) => Math.min(promptTotal(r), r.promptTokens || 0));
        chart.data.datasets[1].data = rows.map((r) => Math.max(0, promptTotal(r) - (r.promptTokens || 0)));
        chart.data.datasets[2].data = rows.map((r) => r.genTokens || 0);
        chart.data.datasets[3].data = rows.map((r) => r.limit || null);
        chart.update('none');
    }

    renderAdvice(buildAdvice(c, models || [], system));
}

/**
 * Turn the measurements into concrete, actionable tips. Each tip is
 * { level: 'crit'|'warn'|'good'|'info', html }.
 */
export function buildAdvice(c, models, system) {
    const tips = [];
    if (c.peakPct >= 0.95 || c.nearLimit > 0) {
        tips.push({ level: c.peakPct >= 0.95 ? 'crit' : 'warn', html: `${c.nearLimit} request${c.nearLimit === 1 ? '' : 's'} filled ≥80% of the context window (peak ${pct(c.peakPct)}). Older turns get dropped or the request fails — use the <code>bionic-rag</code> MCP search tool instead of reading whole files, and start a new chat per task.` });
    }
    const full = models.filter((m) => m.context && m.context.peakPct >= 0.95).map((m) => esc(m.name));
    if (full.length) tips.push({ level: 'warn', html: `Hit the context limit: <code>${full.join('</code>, <code>')}</code>. Raise its context length in LM Studio only if RAM/VRAM allows, otherwise retrieve less per turn.` });
    if (c.cacheReusePct !== null && c.cacheReusePct !== undefined) {
        if (c.cacheReusePct < 0.3) tips.push({ level: 'warn', html: `Only ${pct(c.cacheReusePct)} of prompt tokens come from the prompt cache. Keep the system prompt and tool list identical between turns and append new content at the end so llama.cpp can reuse the prefix.` });
        else if (c.cacheReusePct >= 0.6) tips.push({ level: 'good', html: `Prompt cache is working: ${pct(c.cacheReusePct)} of prompt tokens are reused, so only new content is re-processed.` });
    }
    if (c.avgMessages >= 25) tips.push({ level: 'info', html: `Conversations average ${c.avgMessages} messages per request (max ${c.maxMessages}). Long agent loops resend every tool output — summarise or restart after each finished sub-task.` });
    if (system && system.ram && system.ram.pct >= 85) tips.push({ level: 'crit', html: `RAM is at ${system.ram.pct.toFixed(0)}%. The OS will start paging and tok/s will collapse — lower context length, use a smaller quant (Q4_K_M → Q3_K_M / IQ3), or enable KV-cache quantization (Q8_0).` });
    if (system && system.gpu && system.gpu.memTotalMb && system.gpu.memUsedMb / system.gpu.memTotalMb >= 0.92) tips.push({ level: 'warn', html: 'VRAM is almost full: layers or KV cache spill into system RAM. Reduce GPU offload slightly or shrink the context.' });
    if (system && system.cpu && system.cpu.pct >= 90) tips.push({ level: 'warn', html: `CPU at ${system.cpu.pct.toFixed(0)}%: the model is CPU-bound. Leave 1–2 threads free in LM Studio's CPU thread setting so the UI and tools stay responsive.` });
    if (!tips.length) tips.push({ level: 'good', html: c.samples ? 'Context use and resources look healthy for this scope.' : 'No context data yet — run a request through Bionic.' });
    return tips;
}

function renderAdvice(tips) {
    const list = el('adviceList');
    if (!list) return;
    list.innerHTML = '';
    for (const t of tips) {
        const li = document.createElement('li');
        if (t.level !== 'info') li.className = `is-${t.level}`;
        li.innerHTML = t.html; // static strings; model names are escaped in buildAdvice
        list.appendChild(li);
    }
}
