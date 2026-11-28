'use strict';

/* =========================================================================
 * systemMonitor.js — host CPU / RAM / LLM-process / GPU sampling.
 *
 * Used by the dashboard to show what a local model costs the machine while
 * LM Studio (Bionic) is serving it. Uses only Node built-ins:
 *   - CPU %   : diff of os.cpus() tick counters (overall + per core)
 *   - RAM     : os.totalmem() / os.freemem()
 *   - LLM procs: `Get-Process` (Windows) or `ps` (Linux/macOS), filtered by
 *               name (override with LLM_PROCESS_MATCH="regex")
 *   - GPU     : `nvidia-smi` when present (silently skipped otherwise)
 *
 * Sampling only runs while someone is subscribed (an open dashboard), and all
 * timers are unref()'d so they never keep the process alive.
 * ========================================================================= */

const os = require('os');
const { execFile } = require('child_process');
const { EventEmitter } = require('events');

const CPU_INTERVAL_MS = 2000;
const PROC_INTERVAL_MS = 5000;
const GPU_RETRY_MS = 60000;
const HISTORY_POINTS = 150; // 5 minutes at 2 s

// Process names that belong to LM Studio / Bionic / llama.cpp runtimes.
const DEFAULT_PROC_MATCH = /lm ?studio|lmstudio|bionic|llmster|llama|lms\b|ollama|mlx/i;
const PROC_MATCH = process.env.LLM_PROCESS_MATCH
    ? new RegExp(process.env.LLM_PROCESS_MATCH, 'i')
    : DEFAULT_PROC_MATCH;

const emitter = new EventEmitter();
emitter.setMaxListeners(50);

let subscribers = 0;
let cpuTimer = null;
let procTimer = null;
let prevCpu = null;
let prevProcCpu = new Map(); // pid -> { cpuSec, at }
let gpuDisabledUntil = 0;
let procBusy = false;

const history = []; // [{ t, cpu, ramPct, llmRamMb, gpuUtil }]
let latest = {
    at: null,
    cpu: { pct: null, cores: [], count: os.cpus().length, model: (os.cpus()[0] || {}).model || null },
    ram: { totalMb: Math.round(os.totalmem() / 1048576), usedMb: null, freeMb: null, pct: null },
    llm: { processes: [], rssMb: null, cpuPct: null, match: PROC_MATCH.source },
    gpu: null,
    host: { platform: process.platform, hostname: os.hostname(), uptimeSec: Math.round(os.uptime()) },
};

function cpuTicks() {
    return os.cpus().map((c) => {
        const t = c.times;
        const total = t.user + t.nice + t.sys + t.idle + t.irq;
        return { idle: t.idle, total };
    });
}

function sampleCpuRam() {
    const now = cpuTicks();
    if (prevCpu && prevCpu.length === now.length) {
        let idle = 0;
        let total = 0;
        const cores = now.map((c, i) => {
            const di = c.idle - prevCpu[i].idle;
            const dt = c.total - prevCpu[i].total;
            idle += di;
            total += dt;
            return dt > 0 ? round1(100 * (1 - di / dt)) : 0;
        });
        latest.cpu.pct = total > 0 ? round1(100 * (1 - idle / total)) : 0;
        latest.cpu.cores = cores;
    }
    prevCpu = now;

    const total = os.totalmem();
    const free = os.freemem();
    latest.ram = {
        totalMb: Math.round(total / 1048576),
        usedMb: Math.round((total - free) / 1048576),
        freeMb: Math.round(free / 1048576),
        pct: round1(100 * (1 - free / total)),
    };
    latest.at = new Date().toISOString();
    latest.host.uptimeSec = Math.round(os.uptime());

    if (latest.cpu.pct !== null) {
        history.push({
            t: Date.now(),
            cpu: latest.cpu.pct,
            ramPct: latest.ram.pct,
            llmRamMb: latest.llm.rssMb,
            llmCpu: latest.llm.cpuPct,
            gpuUtil: latest.gpu ? latest.gpu.utilPct : null,
            vramPct: latest.gpu && latest.gpu.memTotalMb ? round1(100 * latest.gpu.memUsedMb / latest.gpu.memTotalMb) : null,
        });
        if (history.length > HISTORY_POINTS) history.shift();
        emitter.emit('sample', snapshot());
    }
}

function run(cmd, args, timeout = 4000) {
    return new Promise((resolve) => {
        execFile(cmd, args, { timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
            resolve(err ? null : String(stdout));
        });
    });
}

/** List processes as [{ pid, name, rssMb, cpuSec|cpuPct }]. */
async function listProcesses() {
    if (process.platform === 'win32') {
        const ps = 'Get-Process | Select-Object Id,ProcessName,CPU,WorkingSet64 | ConvertTo-Json -Compress';
        const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], 8000);
        if (!out) return [];
        let rows;
        try { rows = JSON.parse(out); } catch { return []; }
        if (!Array.isArray(rows)) rows = [rows];
        return rows.map((r) => ({
            pid: r.Id,
            name: r.ProcessName,
            rssMb: Math.round((r.WorkingSet64 || 0) / 1048576),
            cpuSec: typeof r.CPU === 'number' ? r.CPU : null,
        }));
    }
    const out = await run('ps', ['-A', '-o', 'pid=,rss=,pcpu=,comm=']);
    if (!out) return [];
    return out.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
        const m = l.match(/^(\d+)\s+(\d+)\s+([\d.]+)\s+(.+)$/);
        if (!m) return null;
        return { pid: +m[1], rssMb: Math.round(+m[2] / 1024), cpuPct: +m[3], name: m[4].split('/').pop() };
    }).filter(Boolean);
}

async function sampleProcesses() {
    if (procBusy) return;
    procBusy = true;
    try {
        const all = await listProcesses();
        const now = Date.now();
        const cores = os.cpus().length || 1;
        const nextPrev = new Map();
        const matched = all
            .filter((p) => p.pid !== process.pid && PROC_MATCH.test(p.name || ''))
            .map((p) => {
                let cpuPct = p.cpuPct !== undefined ? p.cpuPct / cores : null; // ps reports per-core %
                if (p.cpuSec !== undefined && p.cpuSec !== null) {
                    const prev = prevProcCpu.get(p.pid);
                    if (prev && now > prev.at) cpuPct = (100 * (p.cpuSec - prev.cpuSec)) / ((now - prev.at) / 1000) / cores;
                    nextPrev.set(p.pid, { cpuSec: p.cpuSec, at: now });
                }
                return { pid: p.pid, name: p.name, rssMb: p.rssMb, cpuPct: cpuPct === null ? null : round1(Math.max(0, cpuPct)) };
            })
            .sort((a, b) => b.rssMb - a.rssMb);
        prevProcCpu = nextPrev;
        const cpuVals = matched.map((p) => p.cpuPct).filter((v) => v !== null);
        latest.llm = {
            processes: matched.slice(0, 12),
            rssMb: matched.length ? matched.reduce((a, p) => a + p.rssMb, 0) : null,
            cpuPct: cpuVals.length ? round1(cpuVals.reduce((a, v) => a + v, 0)) : null,
            match: PROC_MATCH.source,
        };
    } finally {
        procBusy = false;
    }
    await sampleGpu();
}

async function sampleGpu() {
    if (Date.now() < gpuDisabledUntil) return;
    const out = await run('nvidia-smi', [
        '--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw',
        '--format=csv,noheader,nounits',
    ]);
    if (!out) { latest.gpu = null; gpuDisabledUntil = Date.now() + GPU_RETRY_MS; return; }
    const first = out.split('\n').find((l) => l.trim());
    if (!first) { latest.gpu = null; return; }
    const [name, util, used, total, temp, power] = first.split(',').map((s) => s.trim());
    const num = (v) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
    latest.gpu = {
        name,
        utilPct: num(util),
        memUsedMb: num(used),
        memTotalMb: num(total),
        tempC: num(temp),
        powerW: num(power),
    };
}

function round1(v) { return Math.round(v * 10) / 10; }

/** One immediate nvidia-smi power reading in watts (null without an NVIDIA GPU). */
async function readGpuPower() {
    if (Date.now() < gpuDisabledUntil) return null;
    const out = await run('nvidia-smi', ['--query-gpu=power.draw,utilization.gpu', '--format=csv,noheader,nounits'], 3000);
    if (!out) { gpuDisabledUntil = Date.now() + GPU_RETRY_MS; return null; }
    const w = Number(String(out).split('\n')[0].split(',')[0]);
    return Number.isFinite(w) ? w : null;
}

/**
 * Sample GPU power every `intervalMs` while `promise` runs.
 * Returns { result, avgW, maxW, samples } — avgW is null without nvidia-smi.
 */
async function measurePower(promiseFactory, intervalMs = 1000) {
    const watts = [];
    let stopped = false;
    const loop = (async () => {
        while (!stopped) {
            const w = await readGpuPower();
            if (w !== null) watts.push(w);
            if (w === null && !watts.length) return; // no GPU: stop sampling
            await new Promise((r) => setTimeout(r, intervalMs));
        }
    })();
    try {
        const result = await promiseFactory();
        return { result, avgW: watts.length ? round1(watts.reduce((a, b) => a + b, 0) / watts.length) : null, maxW: watts.length ? Math.max(...watts) : null, samples: watts.length };
    } finally {
        stopped = true;
        await Promise.race([loop, new Promise((r) => setTimeout(r, 50))]);
    }
}

function snapshot() {
    return { ...latest, cpu: { ...latest.cpu }, ram: { ...latest.ram }, llm: { ...latest.llm } };
}

function start() {
    if (cpuTimer) return;
    prevCpu = cpuTicks();
    cpuTimer = setInterval(sampleCpuRam, CPU_INTERVAL_MS);
    procTimer = setInterval(sampleProcesses, PROC_INTERVAL_MS);
    cpuTimer.unref();
    procTimer.unref();
    sampleProcesses();
}

function stop() {
    clearInterval(cpuTimer);
    clearInterval(procTimer);
    cpuTimer = null;
    procTimer = null;
}

/** Subscribe to 'sample' snapshots. Returns an unsubscribe function. */
function subscribe(fn) {
    emitter.on('sample', fn);
    subscribers++;
    start();
    let done = false;
    return () => {
        if (done) return;
        done = true;
        emitter.off('sample', fn);
        subscribers = Math.max(0, subscribers - 1);
        if (subscribers === 0) stop();
    };
}

/**
 * One-shot reading for GET /api/system. If the sampler isn't running, take
 * a short CPU measurement so the first response is meaningful.
 */
async function getSystemInfo() {
    if (!cpuTimer || latest.cpu.pct === null) {
        prevCpu = cpuTicks();
        await new Promise((r) => setTimeout(r, 400));
        sampleCpuRam();
        if (!latest.llm.processes.length) await sampleProcesses();
    }
    return { ...snapshot(), history: history.slice() };
}

module.exports = { subscribe, getSystemInfo, snapshot, readGpuPower, measurePower, _sampleCpuRam: sampleCpuRam, _stop: stop };
