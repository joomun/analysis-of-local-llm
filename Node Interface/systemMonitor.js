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
const { execFile, spawn } = require('child_process');
const readline = require('readline');
const { EventEmitter } = require('events');

const CPU_INTERVAL_MS = 2000;
const PROC_INTERVAL_MS = 5000;
const GPU_RETRY_MS = 60000;
const IDLE_LINGER_MS = 30000;   // keep sampling this long after the last /api/system read
const STREAM_MAX_RESTARTS = 3;  // persistent sampler restarts before falling back to one-shot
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
let procBusy = null;      // in-flight one-shot process sample (promise)
let lastTouch = 0;          // last getSystemInfo() call (keeps sampler warm between polls)
let idleTimer = null;
const streams = { proc: null, gpu: null };              // persistent child processes
const streamFails = { proc: 0, gpu: 0 };                // consecutive unexpected exits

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
/** Normalise PowerShell Get-Process JSON (object or array) into process rows. */
function parseWinProcessJson(out) {
    let rows;
    try { rows = JSON.parse(out); } catch { return null; }
    if (rows === null || rows === undefined || rows === '') return [];
    if (!Array.isArray(rows)) rows = [rows];
    return rows.map((r) => ({
        pid: r.Id,
        name: r.ProcessName,
        rssMb: Math.round((r.WorkingSet64 || 0) / 1048576),
        cpuSec: typeof r.CPU === 'number' ? r.CPU : null,
    }));
}

/** PowerShell -match pattern from PROC_MATCH (.NET regex is case-insensitive with -match). */
function psPattern() { return PROC_MATCH.source.replace(/'/g, "''"); }

/** List processes as [{ pid, name, rssMb, cpuSec|cpuPct }] with a one-shot command. */
async function listProcesses() {
    if (process.platform === 'win32') {
        // Filter inside PowerShell so only matching processes are serialised.
        const ps = `@(Get-Process | Where-Object { $_.ProcessName -match '${psPattern()}' } | Select-Object Id,ProcessName,CPU,WorkingSet64) | ConvertTo-Json -Compress`;
        const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-NoLogo', '-Command', ps], 8000);
        if (!out) return [];
        return parseWinProcessJson(out.trim() || '[]') || [];
    }
    const out = await run('ps', ['-A', '-o', 'pid=,rss=,pcpu=,comm=']);
    if (!out) return [];
    return out.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
        const m = l.match(/^(\d+)\s+(\d+)\s+([\d.]+)\s+(.+)$/);
        if (!m) return null;
        return { pid: +m[1], rssMb: Math.round(+m[2] / 1024), cpuPct: +m[3], name: m[4].split('/').pop() };
    }).filter(Boolean);
}

/** Update latest.llm from a full process list. */
function applyProcesses(all) {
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
}

/** One-shot process (+ GPU) sample. Used as a fallback and for the first reading. */
function sampleProcesses() {
    if (procBusy) return procBusy;
    procBusy = (async () => {
        try {
            applyProcesses(await listProcesses());
        } finally {
            procBusy = null;
        }
        if (!streams.gpu) await sampleGpu();
    })();
    return procBusy;
}

/** Parse one nvidia-smi CSV line (name,util,used,total,temp,power). */
function applyGpuLine(line) {
    if (!line || !line.trim()) return;
    const [name, util, used, total, temp, power] = line.split(',').map((x) => x.trim());
    const num = (v) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
    latest.gpu = { name, utilPct: num(util), memUsedMb: num(used), memTotalMb: num(total), tempC: num(temp), powerW: num(power) };
}

const GPU_QUERY = '--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw';

async function sampleGpu() {
    if (Date.now() < gpuDisabledUntil) return;
    const out = await run('nvidia-smi', [GPU_QUERY, '--format=csv,noheader,nounits']);
    if (!out) { latest.gpu = null; gpuDisabledUntil = Date.now() + GPU_RETRY_MS; return; }
    applyGpuLine(out.split('\n').find((l) => l.trim()));
}

// ---------------------------------------------------------------------------
// Persistent samplers: one long-lived child per source instead of spawning
// PowerShell / nvidia-smi every few seconds. Spawning powershell.exe costs
// roughly a core-second each time, which competes with llama.cpp's CPU
// threads when a model is partly offloaded to system RAM.
// ---------------------------------------------------------------------------
function startStream(kind, cmd, args, onLine) {
    if (streams[kind]) return true;
    let child;
    try {
        child = spawn(cmd, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch { return false; }
    streams[kind] = child;
    const rl = readline.createInterface({ input: child.stdout });
    rl.on('line', (line) => { streamFails[kind] = 0; try { onLine(line); } catch { /* ignore bad line */ } });
    const onGone = () => {
        if (streams[kind] !== child) return;   // already replaced / stopped
        streams[kind] = null;
        rl.close();
        if (!cpuTimer) return;                 // stopped on purpose
        streamFails[kind]++;
        if (child.__enoent) {                  // tool not installed: don't keep retrying
            streamFails[kind] = STREAM_MAX_RESTARTS + 1;
            if (kind === 'gpu') { latest.gpu = null; gpuDisabledUntil = Date.now() + GPU_RETRY_MS; }
            return;
        }
        if (streamFails[kind] <= STREAM_MAX_RESTARTS) {
            const t = setTimeout(() => { if (cpuTimer) startSources(); }, 5000);
            t.unref();
        }
    };
    child.on('error', (err) => { if (err && err.code === 'ENOENT') child.__enoent = true; onGone(); });
    child.on('exit', onGone);
    child.unref();
    if (child.stdout && child.stdout.unref) child.stdout.unref();
    return true;
}

function stopStreams() {
    for (const kind of Object.keys(streams)) {
        const c = streams[kind];
        streams[kind] = null;
        if (c) { try { c.kill(); } catch { /* already gone */ } }
    }
}

function startSources() {
    // GPU: nvidia-smi streams a CSV line every PROC_INTERVAL_MS.
    if (!streams.gpu && Date.now() >= gpuDisabledUntil && streamFails.gpu <= STREAM_MAX_RESTARTS) {
        startStream('gpu', 'nvidia-smi', [GPU_QUERY, '--format=csv,noheader,nounits', `--loop-ms=${PROC_INTERVAL_MS}`], applyGpuLine);
    }
    // Processes (Windows): one PowerShell loop printing filtered JSON per tick.
    if (process.platform === 'win32' && !streams.proc && streamFails.proc <= STREAM_MAX_RESTARTS) {
        const loop = `$ErrorActionPreference='SilentlyContinue'; while ($true) { $p = @(Get-Process | Where-Object { $_.ProcessName -match '${psPattern()}' } | Select-Object Id,ProcessName,CPU,WorkingSet64); if ($p.Count -eq 0) { '[]' } else { ConvertTo-Json -Compress -InputObject $p }; [Console]::Out.Flush(); Start-Sleep -Milliseconds ${PROC_INTERVAL_MS} }`;
        startStream('proc', 'powershell.exe', ['-NoProfile', '-NonInteractive', '-NoLogo', '-Command', loop], (line) => {
            const rows = parseWinProcessJson(line.trim());
            if (rows) applyProcesses(rows);
        });
    }
}

/** Fallback tick: one-shot sampling for any source without a live stream. */
function fallbackTick() {
    const needProc = process.platform !== 'win32' || !streams.proc;
    if (needProc) sampleProcesses();
    else if (!streams.gpu) sampleGpu();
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
    streamFails.proc = 0;
    streamFails.gpu = 0;
    cpuTimer = setInterval(sampleCpuRam, CPU_INTERVAL_MS);
    procTimer = setInterval(fallbackTick, PROC_INTERVAL_MS);
    cpuTimer.unref();
    procTimer.unref();
    startSources();
    sampleProcesses(); // immediate first reading
}

function stop() {
    clearInterval(cpuTimer);
    clearInterval(procTimer);
    clearTimeout(idleTimer);
    cpuTimer = null;
    procTimer = null;
    idleTimer = null;
    stopStreams();
}

/** Stop once nobody is subscribed and /api/system hasn't been read recently. */
function scheduleIdleStop() {
    clearTimeout(idleTimer);
    if (subscribers > 0) return;
    const wait = Math.max(0, lastTouch + IDLE_LINGER_MS - Date.now());
    idleTimer = setTimeout(() => {
        if (subscribers === 0 && Date.now() - lastTouch >= IDLE_LINGER_MS) stop();
        else scheduleIdleStop();
    }, wait + 50);
    idleTimer.unref();
}

/** Subscribe to 'sample' snapshots. Returns an unsubscribe function. */
function subscribe(fn) {
    emitter.on('sample', fn);
    subscribers++;
    clearTimeout(idleTimer);
    start();
    let done = false;
    return () => {
        if (done) return;
        done = true;
        emitter.off('sample', fn);
        subscribers = Math.max(0, subscribers - 1);
        if (subscribers === 0) scheduleIdleStop();
    };
}

/**
 * One-shot reading for GET /api/system. Keeps the sampler warm for
 * IDLE_LINGER_MS so periodic polling (home page) reuses the persistent
 * samplers instead of spawning a new PowerShell on every request.
 */
async function getSystemInfo() {
    lastTouch = Date.now();
    const cold = !cpuTimer || latest.cpu.pct === null;
    if (cold) {
        prevCpu = cpuTicks();
        await new Promise((r) => setTimeout(r, 400));
        sampleCpuRam();
        start();
        await sampleProcesses(); // resolves with the first reading started by start()
    }
    scheduleIdleStop();
    return { ...snapshot(), history: history.slice() };
}

module.exports = { subscribe, getSystemInfo, snapshot, readGpuPower, measurePower, _sampleCpuRam: sampleCpuRam, _stop: stop, _parseWinProcessJson: parseWinProcessJson, _applyGpuLine: applyGpuLine };
