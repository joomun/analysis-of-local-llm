'use strict';

/* =========================================================================
 * logParser.js — parse LM Studio (Bionic) server logs directly in Node.
 *
 * This is the dashboard's own data source. It reads the raw .log files
 * under the LM Studio server-logs directory and never depends on the
 * PowerShell/bat report (that stays the standalone CLI tool).
 *
 * Log layout (as produced by LM Studio Bionic):
 *   <root>/YYYY-MM/YYYY-MM-DD.N.log
 *
 * Every line is prefixed with a local timestamp:
 *   [2026-11-08 03:05:45][DEBUG] ...
 * A model is loaded with:
 *   ... load_model: loading model '<absolute/path/to/model.gguf>'
 * Per-task summaries look like:
 *   ... prompt eval time = 15420.59 ms / 6592 tokens (2.34 ms per token, 427.48 tokens per second)
 *   ... eval time = 8145.54 ms / 64 tokens (129.29 ms per token, 7.73 tokens per second)
 *   ... draft acceptance = 0.57971 (40 accepted / 69 generated), mean len = 2.74
 *
 * NOTE: "prompt eval time" lines contain the substring "eval time", so the
 * prompt pattern must always be tested first.
 * ========================================================================= */

const fs = require('fs');
const path = require('path');

const LOG_ROOT_ENV = path.join(
    process.env.USERPROFILE || '',
    '.lmstudio', 'apps', 'bionic', 'server-logs'
);
const SAMPLE_ROOT = path.join(__dirname, '..', 'sample log');

const TIMESTAMP_RE = /^\[(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})\]/;
const FILE_DATE_RE = /^(\d{4}-\d{2}-\d{2})/;
const MODEL_RE = /loading model\s+'([^']+?)'/;
const MMPROJ_RE = /loaded multimodal model,\s*'([^']+?)'/;
const MODEL_LOADED_RE = /model loaded/;
const LISTEN_RE = /listening on https?:\/\/[^:]+:(\d+)/;
const INIT_RE = /n_slots\s*=\s*(\d+),\s*n_ctx_slot\s*=\s*(\d+)/;
const THREADS_RE = /n_threads\s*=\s*(\d+)/;
// "prompt eval time = 15420.59 ms /  6592 tokens (    2.34 ms per token,   427.48 tokens per second)"
const PROMPT_EVAL_RE = /prompt eval time =\s*([\d.]+)\s*ms\s+\/\s*(\d+) tokens \(.*?([\d.]+) tokens per second/;
// "       eval time =    8145.54 ms /    64 tokens (  129.29 ms per token,     7.73 tokens per second)"
// Negative lookbehind ensures "prompt eval time" lines are NEVER matched as generation eval.
const GEN_EVAL_RE = /(?<!prompt\s)eval time =\s*([\d.]+)\s*ms\s+\/\s*(\d+) tokens \(.*?([\d.]+) tokens per second/;
const DRAFT_RE = /draft acceptance = ([\d.]+)\s*\(\s*(\d+)\s*accepted\s+\/\s*(\d+)\s*generated\s*\),\s*mean len\s*=\s*([\d.]+)/;
const TRUNCATED_RE = /truncated = (\d)/;
const TASK_START_RE = /processing task, is_child = \d/;
const TASK_END_RE = /stop processing:/;
const WARN_RE = /\bW\s+([A-Za-z_][A-Za-z0-9_]*):\s*(.+)/;
// Context-window / prompt-cache signals (llama.cpp server inside LM Studio Bionic)
//   "stop processing: n_tokens = 6529, truncated = 0"   -> tokens held in the slot's KV cache
//   "selected slot by LCP similarity, f_sim_best = 0.98 (> 0.10 thold), f_keep = 0.97" -> prompt cache reuse
//   "selected slot by LRU, n_tokens = 0, t_last = -1"   -> no cached prefix reused
//   "Running chat completion on conversation with 34 messages."
const RELEASE_RE = /stop processing:\s*n_tokens\s*=\s*(\d+)/;
const LCP_RE = /selected slot by LCP similarity,\s*f_sim_best\s*=\s*([\d.]+).*?f_keep\s*=\s*([\d.]+)/;
const LRU_RE = /selected slot by LRU/;
const MESSAGES_RE = /Running chat completion on conversation with (\d+) messages/;
const ERROR_RE = /\[ERROR\](?:\[([^\]]+)\])?\s*(.+)/;

// Per-file cache so repeated refreshes don't re-read unchanged logs.
const fileCache = new Map();

// How many health events to keep per file (newest kept, see parseTextToData).
const MAX_EVENTS_PER_FILE = 400;
const MAX_EVENT_MESSAGE = 240;

function getLogRoot() {
    if (fs.existsSync(LOG_ROOT_ENV)) return LOG_ROOT_ENV;
    if (fs.existsSync(SAMPLE_ROOT)) return SAMPLE_ROOT;
    return LOG_ROOT_ENV;
}

function leafName(p) {
    return String(p || '').split(/[\\/]/).filter(Boolean).pop() || p;
}

/**
 * List .log files, optionally filtered to a single YYYY-MM-DD date.
 * Returns an array of { path, name, date }.
 */
// Directory-walk cache. Creating, deleting or renaming a file updates its
// parent directory's mtime, so re-statting just the directories (root + one
// per month) tells us whether the file list changed — much cheaper than
// re-walking and statting every log file on each request / live tick.
let walkCache = null; // { root, dirs: Map<dir, mtimeMs>, files }

function walkCacheValid(root) {
    if (!walkCache || walkCache.root !== root) return false;
    for (const [dir, mtimeMs] of walkCache.dirs) {
        let st;
        try { st = fs.statSync(dir); } catch { return false; }
        if (st.mtimeMs !== mtimeMs) return false;
    }
    return true;
}

function listLogFiles({ date = null } = {}) {
    const root = getLogRoot();
    if (!fs.existsSync(root)) return [];

    if (!walkCacheValid(root)) {
        const files = [];
        const dirs = new Map();
        // Recursive walk to collect .log files regardless of directory depth
        function walk(dir) {
            try { dirs.set(dir, fs.statSync(dir).mtimeMs); } catch { return; }
            for (const name of fs.readdirSync(dir, { withFileTypes: true })) {
                const fullPath = path.join(dir, name.name);
                let isDir = name.isDirectory();
                if (name.isSymbolicLink()) { try { isDir = fs.statSync(fullPath).isDirectory(); } catch { continue; } }
                if (isDir) {
                    walk(fullPath);
                } else if (/\.log$/i.test(name.name)) {
                    const fileDate = (name.name.match(FILE_DATE_RE) || [])[1] || null;
                    files.push({ path: fullPath, name: name.name, date: fileDate });
                }
            }
        }
        walk(root);
        files.sort((a, b) => a.path.localeCompare(b.path));
        walkCache = { root, dirs, files };
    }
    const all = walkCache.files;
    return (date ? all.filter((f) => f.date === date) : all).map((f) => ({ ...f }));
}

/** Unique log dates (YYYY-MM-DD), newest first. */
function listDates() {
    const set = new Set();
    for (const f of listLogFiles()) if (f.date) set.add(f.date);
    return [...set].sort().reverse();
}

function parseTs(ts) {
    if (!ts) return null;
    const m = String(ts).match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/);
    if (!m) return null;
    return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
}

/**
 * Turn raw log text into structured data:
 *   {
 *     tasks:    [{ model, ts, promptTps, promptTokens, genTps, genTokens,
 *                  draftAcceptance, draftAccepted, draftGenerated, draftMeanLen,
 *                  truncated }],
 *     sessions: [{ model, startTs, endTs, loadSeconds, ctx, slots, threads,
 *                  vision, port }],
 *     events:   [{ ts, level: 'warn'|'error', model, message }]
 *   }
 *
 * A "task" is one prompt+generation job (a print_timing block). Prompt and
 * generation throughput are tracked separately because they differ by an
 * order of magnitude and mean different things.
 */
function parseTextToData(text) {
    const tasks = [];
    const sessions = [];
    const events = [];

    let lastTs = null;          // wall-clock of the last prefixed line
    let session = null;         // current model session (loading model -> model loaded)
    let task = null;            // in-flight task accumulator
    let currentModel = null;    // most recent loaded model (leaf name)
    let pendingCacheKeep = null; // slot-selection info, attached to the next task
    let pendingMessages = null;  // message count of the next chat completion

    const flushTask = () => {
        if (!task) return;
        const t = task;
        task = null;
        // Only keep tasks that actually produced a measurable summary.
        if (t.promptTps === null && t.genTps === null) return;
        tasks.push(t);
    };

    const newTask = (ts) => {
        flushTask();
        task = {
            model: currentModel,
            ts: ts || lastTs,
            promptTps: null,
            promptTokens: 0,
            genTps: null,
            genTokens: 0,
            draftAcceptance: null,
            draftAccepted: 0,
            draftGenerated: 0,
            draftMeanLen: null,
            truncated: false,
            ctxTokens: null,                       // tokens in the slot at release
            ctxLimit: session ? session.ctx : null, // n_ctx_slot of the loaded model
            cacheKeep: pendingCacheKeep,           // fraction of cached prefix kept (null = unknown)
            messages: pendingMessages,             // chat messages sent in the request
        };
        pendingCacheKeep = null;
        pendingMessages = null;
    };

    const pushEvent = (level, model, message) => {
        events.push({
            ts: lastTs,
            level,
            model: model || null,
            message: String(message || '').replace(/\s+/g, ' ').trim().slice(0, MAX_EVENT_MESSAGE),
        });
    };

    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line) continue;

        const tsMatch = line.match(TIMESTAMP_RE);
        if (tsMatch) lastTs = `${tsMatch[1]} ${tsMatch[2]}`;

        // --- session / model lifecycle -----------------------------------
        const mMatch = line.match(MODEL_RE);
        if (mMatch) {
            flushTask();
            currentModel = leafName(mMatch[1]);
            session = {
                model: currentModel,
                startTs: lastTs,
                endTs: null,
                loadSeconds: null,
                ctx: null,
                slots: null,
                threads: null,
                vision: false,
                port: null,
            };
            sessions.push(session);
            continue;
        }

        if (MODEL_LOADED_RE.test(line) && session && !session.endTs) {
            session.endTs = lastTs;
            const a = parseTs(session.startTs);
            const b = parseTs(session.endTs);
            if (a !== null && b !== null) {
                session.loadSeconds = Math.max(0, Math.round((b - a) / 10) / 100);
            }
            continue;
        }

        if (session) {
            if (MMPROJ_RE.test(line)) session.vision = true;
            const init = line.match(INIT_RE);
            if (init) {
                session.slots = parseInt(init[1], 10);
                session.ctx = parseInt(init[2], 10);
            }
            const threads = line.match(THREADS_RE);
            if (threads) session.threads = parseInt(threads[1], 10);
            const port = line.match(LISTEN_RE);
            if (port) session.port = parseInt(port[1], 10);
        }

        // --- context / cache signals ---------------------------------------
        const msgs = line.match(MESSAGES_RE);
        if (msgs) { pendingMessages = parseInt(msgs[1], 10); continue; }
        const lcp = line.match(LCP_RE);
        if (lcp) { pendingCacheKeep = parseFloat(lcp[2]); continue; }
        if (LRU_RE.test(line)) { pendingCacheKeep = 0; continue; }

        // --- task timing ---------------------------------------------------
        const prompt = line.match(PROMPT_EVAL_RE);
        if (prompt) {
            if (!task || task.promptTps !== null) newTask(lastTs);
            task.promptTps = parseFloat(prompt[3]);
            task.promptTokens = parseInt(prompt[2], 10);
            continue;
        }

        const gen = line.match(GEN_EVAL_RE);
        if (gen) {
            if (!task || task.genTps !== null) newTask(lastTs);
            task.genTps = parseFloat(gen[3]);
            task.genTokens = parseInt(gen[2], 10);
            continue;
        }

        const draft = line.match(DRAFT_RE);
        if (draft) {
            if (!task) newTask(lastTs);
            task.draftAcceptance = parseFloat(draft[1]);
            task.draftAccepted = parseInt(draft[2], 10);
            task.draftGenerated = parseInt(draft[3], 10);
            task.draftMeanLen = parseFloat(draft[4]);
            continue;
        }

        const trunc = line.match(TRUNCATED_RE);
        if (trunc) {
            if (trunc[1] === '1' && task) task.truncated = true;
        }

        if (TASK_START_RE.test(line)) { newTask(lastTs); continue; }
        if (TASK_END_RE.test(line)) {
            const rel = line.match(RELEASE_RE);
            if (rel && task) task.ctxTokens = parseInt(rel[1], 10);
            flushTask();
            continue;
        }

        // --- health events -------------------------------------------------
        if (line.includes('[ERROR]')) {
            const e = line.match(ERROR_RE);
            // Attribute to the loaded model file (the [ERROR][tag] is a short alias).
            pushEvent('error', currentModel, e ? (e[1] ? `[${e[1]}] ${e[2]}` : e[2]) : line);
            continue;
        }
        const w = line.match(WARN_RE);
        if (w) {
            pushEvent('warn', currentModel, `${w[1]}: ${w[2]}`);
        }
    }
    flushTask();

    // Keep the newest events when a file is chatty.
    if (events.length > MAX_EVENTS_PER_FILE) {
        const events2 = events.slice(events.length - MAX_EVENTS_PER_FILE);
        return { tasks, sessions, events: events2 };
    }
    return { tasks, sessions, events };
}

/** Parsed data for a file, cached by size + mtime. */
function getDataForFile(filePath) {
    let stat;
    try { stat = fs.statSync(filePath); } catch { return { tasks: [], sessions: [], events: [] }; }
    const key = `${stat.size}:${stat.mtimeMs}`;
    const cached = fileCache.get(filePath);
    if (cached && cached.key === key) return cached.data;

    let text;
    try { text = fs.readFileSync(filePath, 'utf8'); } catch { return { tasks: [], sessions: [], events: [] }; }
    const data = parseTextToData(text);
    fileCache.set(filePath, { key, data });
    return data;
}

function mean(arr) {
    if (!arr.length) return null;
    let sum = 0;
    for (let i = 0; i < arr.length; i++) sum += arr[i];
    return sum / arr.length;
}

function round(v, digits = 2) {
    if (v === null || v === undefined || Number.isNaN(v)) return null;
    const f = Math.pow(10, digits);
    return Math.round(v * f) / f;
}

/**
 * Context-window figures for one task.
 *   used      = tokens held in the KV cache when the task finished
 *   pct       = used / n_ctx_slot
 *   reusedPct = share of the prompt served from the prompt cache
 *               (prompt total = used - generated; evaluated = promptTokens)
 */
function taskContext(t) {
    const used = t.ctxTokens;
    const limit = t.ctxLimit;
    const pct = used !== null && limit ? used / limit : null;
    let reusedPct = null;
    if (used !== null) {
        const promptTotal = used - (t.genTokens || 0);
        if (promptTotal > 0) reusedPct = Math.min(1, Math.max(0, 1 - (t.promptTokens || 0) / promptTotal));
    }
    return { used, limit, pct, reusedPct };
}

/** Context-window summary over a list of tasks. */
function summarizeContext(tasks) {
    const rows = tasks.map((t) => ({ t, c: taskContext(t) })).filter((r) => r.c.used !== null);
    const used = rows.map((r) => r.c.used);
    const pcts = rows.map((r) => r.c.pct).filter((v) => v !== null);
    const reuse = rows.map((r) => r.c.reusedPct).filter((v) => v !== null);
    const msgs = tasks.map((t) => t.messages).filter((v) => v !== null && v !== undefined);
    const limits = rows.map((r) => r.c.limit).filter(Boolean);
    return {
        samples: rows.length,
        limit: limits.length ? limits[limits.length - 1] : null,
        avgUsed: used.length ? Math.round(mean(used)) : null,
        peakUsed: used.length ? Math.max(...used) : null,
        avgPct: round(mean(pcts), 3),
        peakPct: pcts.length ? round(Math.max(...pcts), 3) : null,
        nearLimit: pcts.filter((p) => p >= 0.8).length,   // tasks at >= 80% of n_ctx
        cacheReusePct: round(mean(reuse), 3),
        avgMessages: msgs.length ? round(mean(msgs), 1) : null,
        maxMessages: msgs.length ? Math.max(...msgs) : null,
    };
}

/**
 * Aggregate tasks/sessions/events into the dashboard payload.
 * @param {{ tasks: Array, sessions: Array, events: Array }} data
 * @param {number} fileCount
 */
function aggregate(data, fileCount) {
    const { tasks, sessions, events } = data;

    const byModelTasks = new Map();
    const byModelSessions = new Map();
    for (const t of tasks) {
        if (!byModelTasks.has(t.model)) byModelTasks.set(t.model, []);
        byModelTasks.get(t.model).push(t);
    }
    for (const s of sessions) {
        if (!byModelSessions.has(s.model)) byModelSessions.set(s.model, []);
        byModelSessions.get(s.model).push(s);
    }
    const byModelEvents = new Map();
    for (const e of events) {
        if (!byModelEvents.has(e.model)) byModelEvents.set(e.model, []);
        byModelEvents.get(e.model).push(e);
    }

    const models = [];
    for (const [name, modelTasks] of byModelTasks) {
        const promptVals = modelTasks.filter((t) => t.promptTps !== null).map((t) => t.promptTps);
        const genVals = modelTasks.filter((t) => t.genTps !== null).map((t) => t.genTps);

        const draftAccepted = modelTasks.reduce((a, t) => a + t.draftAccepted, 0);
        const draftGenerated = modelTasks.reduce((a, t) => a + t.draftGenerated, 0);

        const modelSessions = byModelSessions.get(name) || [];
        const loadVals = modelSessions.map((s) => s.loadSeconds).filter((v) => v !== null);

        const ctx = summarizeContext(modelTasks);
        const ctxLimits = modelSessions.map((s) => s.ctx).filter(Boolean);
        const modelEvents = byModelEvents.get(name) || [];
        const taskTs = modelTasks.map((t) => t.ts).filter(Boolean).sort();
        const sessTs = modelSessions.map((s) => s.startTs).filter(Boolean).sort();
        const lastSession = modelSessions.filter((s) => s.startTs).sort((a, b) => String(a.startTs).localeCompare(String(b.startTs))).pop();

        models.push({
            name,
            tasks: modelTasks.length,
            context: { ...ctx, limit: ctxLimits.length ? Math.max(...ctxLimits) : ctx.limit },
            promptTps: round(mean(promptVals)),
            promptTpsMin: promptVals.length ? round(Math.min(...promptVals)) : null,
            promptTpsMax: promptVals.length ? round(Math.max(...promptVals)) : null,
            genTps: round(mean(genVals)),
            genTpsMin: genVals.length ? round(Math.min(...genVals)) : null,
            genTpsMax: genVals.length ? round(Math.max(...genVals)) : null,
            promptTokens: modelTasks.reduce((a, t) => a + t.promptTokens, 0),
            genTokens: modelTasks.reduce((a, t) => a + t.genTokens, 0),
            truncated: modelTasks.filter((t) => t.truncated).length,
            vision: modelSessions.some((s) => s.vision),
            sessions: modelSessions.length,
            warnings: modelEvents.filter((e) => e.level === 'warn').length,
            errors: modelEvents.filter((e) => e.level === 'error').length,
            firstUsed: taskTs[0] || sessTs[0] || null,
            lastUsed: [taskTs[taskTs.length - 1], sessTs[sessTs.length - 1]].filter(Boolean).sort().pop() || null,
            lastCtx: lastSession ? lastSession.ctx : null,
            lastSlots: lastSession ? lastSession.slots : null,
            lastThreads: lastSession ? lastSession.threads : null,
            avgPromptTokens: modelTasks.length ? Math.round(modelTasks.reduce((a, t) => a + t.promptTokens, 0) / modelTasks.length) : null,
            avgLoadSeconds: round(mean(loadVals), 1),
            draft: draftGenerated > 0
                ? {
                    acceptance: round(draftAccepted / draftGenerated, 3),
                    accepted: draftAccepted,
                    generated: draftGenerated,
                    meanLen: round(mean(modelTasks.filter((t) => t.draftMeanLen !== null).map((t) => t.draftMeanLen)), 2),
                }
                : null,
        });
    }
    // Fastest generation first — that's the number users care about most.
    models.sort((a, b) => (b.genTps ?? 0) - (a.genTps ?? 0));

    const promptAll = tasks.filter((t) => t.promptTps !== null).map((t) => t.promptTps);
    const genAll = tasks.filter((t) => t.genTps !== null).map((t) => t.genTps);

    // Newest-first event list, capped for the dashboard.
    const eventsDesc = [...events].reverse().slice(0, 150);
    const warnCount = events.filter((e) => e.level === 'warn').length;
    const errCount = events.filter((e) => e.level === 'error').length;

    // Sessions in chronological order.
    const sessionsAsc = [...sessions]
        .filter((s) => s.startTs)
        .sort((a, b) => String(a.startTs).localeCompare(String(b.startTs)));

    return {
        overall: {
            promptTps: round(mean(promptAll)),
            genTps: round(mean(genAll)),
        },
        models,
        sessions: sessionsAsc,
        context: {
            ...summarizeContext(tasks),
            // Most recent tasks for the context-fill timeline (oldest -> newest).
            timeline: tasks
                .filter((t) => t.ctxTokens !== null)
                .slice(-80)
                .map((t) => {
                    const c = taskContext(t);
                    return {
                        ts: t.ts,
                        model: t.model,
                        used: c.used,
                        limit: c.limit,
                        promptTokens: t.promptTokens,
                        genTokens: t.genTokens,
                        reusedPct: round(c.reusedPct, 3),
                        messages: t.messages,
                    };
                }),
        },
        health: {
            warnings: warnCount,
            errors: errCount,
            truncated: tasks.filter((t) => t.truncated).length,
            recent: eventsDesc,
        },
        stats: {
            totalLogFiles: fileCount,
            modelsDetected: models.length,
            totalTasks: tasks.length,
            totalPromptTokens: tasks.reduce((a, t) => a + t.promptTokens, 0),
            totalGenTokens: tasks.reduce((a, t) => a + t.genTokens, 0),
        },
    };
}

/**
 * Full dashboard payload, scoped to a date or all logs.
 * @param {{ date?: string|null }} opts  date = "YYYY-MM-DD" or null for all.
 */
// Last aggregated payload per scope, reused while no log file has changed.
const payloadCache = new Map(); // scope -> { sig, data }

function getPerformanceData({ date = null } = {}) {
    const root = getLogRoot();
    const files = listLogFiles({ date });
    const scopeKey = `${root}|${date || 'all'}`;
    const sig = files.map((f) => {
        try { const st = fs.statSync(f.path); return `${f.path}:${st.size}:${st.mtimeMs}`; } catch { return f.path; }
    }).join('|');
    const hit = payloadCache.get(scopeKey);
    if (hit && hit.sig === sig) return hit.data;

    const tasks = [];
    const sessions = [];
    const events = [];
    const perFile = [];

    for (const f of files) {
        const d = getDataForFile(f.path);
        tasks.push(...d.tasks);
        sessions.push(...d.sessions);
        events.push(...d.events);
        perFile.push({
            name: path.relative(root, f.path) || f.name,
            tasks: d.tasks.length,
        });
    }

    const data = aggregate({ tasks, sessions, events }, files.length);
    data.scope = date || 'all';
    data.logRoot = root;

    const dates = files.map((f) => f.date).filter(Boolean).sort();
    data.stats.dateRange = dates.length
        ? { from: dates[0], to: dates[dates.length - 1] }
        : null;
    data.stats.files = perFile;
    data.dates = listDates();

    payloadCache.set(scopeKey, { sig, data });
    if (payloadCache.size > 64) payloadCache.delete(payloadCache.keys().next().value);
    return data;
}

/** The most recently modified log file — the "active" one for live tailing. */
function findActiveLogFile() {
    const files = listLogFiles();
    if (!files.length) return null;
    let best = null;
    for (const f of files) {
        let st;
        try { st = fs.statSync(f.path); } catch { continue; }
        if (!best || st.mtimeMs > best.mtimeMs) best = { path: f.path, mtimeMs: st.mtimeMs };
    }
    return best ? best.path : null;
}

/**
 * Read newly appended bytes [offset, size) from a file. Only consumes up to
 * the last complete newline so a half-written final line is never emitted.
 * Returns { lines, nextOffset }.
 */
function readNewLines(filePath, offset, size) {
    if (size <= offset) return { lines: [], nextOffset: offset };
    const fd = fs.openSync(filePath, 'r');
    const len = size - offset;
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, offset);
    fs.closeSync(fd);

    const text = buf.toString('utf8');
    const lastNl = text.lastIndexOf('\n');
    if (lastNl === -1) return { lines: [], nextOffset: offset };

    const consumedBytes = Buffer.byteLength(text.slice(0, lastNl + 1), 'utf8');
    const nextOffset = offset + consumedBytes;
    const lines = text.slice(0, lastNl + 1).split('\n').filter((l) => l.trim().length);
    return { lines, nextOffset };
}

/**
 * Create a fresh per-client parser state object.
 * Each SSE client must use its own independent state so that
 * concurrent clients never share or corrupt each other's task accumulators.
 */
function createLiveParserState() {
    return {
        currentModel: null,
        lastTs: null,
        task: null,          // in-flight task accumulator (survives between poll cycles)
        newModel: null,      // model name reported on the next sample flush
        ctxLimit: null,      // n_ctx_slot of the currently loaded model
    };
}

/**
 * Incrementally parse a stream of new log lines (live tailing).
 * Parser state is carried in and out via `state` so it survives between
 * polling cycles.  Each SSE client must maintain its own independent state.
 *
 * @param {string[]} lines   – newly appended log lines
 * @param {object}   state   – per-client parser state (from createLiveParserState or prior call)
 * @returns {{
 *   samples: Array<{ts:string|null, model:string|null, tps:number|null, promptTps:number|null}>,
 *   model:   string|null,
 *   events:  Array<{ts:string|null, level:string, model:string|null, message:string}>,
 *   state:   object
 * }}
 */
function parseLiveLines(lines, state) {
    if (!state) state = createLiveParserState();

    const samples = [];
    const events = [];

    // Mutable references for this call
    let currentModel = state.currentModel;
    let lastTs = state.lastTs;
    let task = state.task;
    let newModel = state.newModel;
    let ctxLimit = state.ctxLimit === undefined ? null : state.ctxLimit;
    const mkTask = () => ({ model: currentModel, ts: lastTs, promptTps: null, genTps: null, ctxTokens: null, ctxLimit });

    const flush = () => {
        if (!task) return;
        const t = task;
        task = null;
        // Only keep tasks that actually produced a measurable summary.
        if (t.promptTps === null && t.genTps === null) return;
        samples.push(liveSample(t));
    };

    for (const line of lines) {
        if (!line) continue;
        const tsMatch = line.match(TIMESTAMP_RE);
        if (tsMatch) lastTs = `${tsMatch[1]} ${tsMatch[2]}`;

        const mMatch = line.match(MODEL_RE);
        if (mMatch) {
            flush();
            currentModel = leafName(mMatch[1]);
            newModel = currentModel;
            task = null;
            continue;
        }

        const init = line.match(INIT_RE);
        if (init) { ctxLimit = parseInt(init[2], 10); continue; }

        const prompt = line.match(PROMPT_EVAL_RE);
        if (prompt) {
            if (!task || task.promptTps !== null) {
                flush();
                task = mkTask();
            }
            task.promptTps = parseFloat(prompt[3]);
            continue;
        }

        const gen = line.match(GEN_EVAL_RE);
        if (gen) {
            if (!task || task.genTps !== null) {
                flush();
                task = mkTask();
            }
            task.genTps = parseFloat(gen[3]);
            continue;
        }

        if (TASK_START_RE.test(line)) { flush(); task = mkTask(); continue; }
        if (TASK_END_RE.test(line)) {
            const rel = line.match(RELEASE_RE);
            if (rel && task) task.ctxTokens = parseInt(rel[1], 10);
            flush();
            continue;
        }

        if (line.includes('[ERROR]')) {
            const e = line.match(ERROR_RE);
            events.push({ ts: lastTs, level: 'error', model: currentModel, message: (e ? e[2] : line).slice(0, MAX_EVENT_MESSAGE) });
            continue;
        }
        const w = line.match(WARN_RE);
        if (w) events.push({ ts: lastTs, level: 'warn', model: currentModel, message: `${w[1]}: ${w[2]}`.slice(0, MAX_EVENT_MESSAGE) });
    }
    // Do NOT flush here — an incomplete task must be preserved in state
    // so it can be completed when the next poll cycle delivers more lines.
    // The task will be flushed when:
    //   - a new task boundary arrives (TASK_START_RE, MODEL_RE, new prompt/gen),
    //   - TASK_END_RE arrives, or
    //   - the client disconnects (server calls flushLiveTask on state).

    // Write back mutated state
    state.currentModel = currentModel;
    state.lastTs = lastTs;
    state.task = task;
    state.newModel = newModel;
    state.ctxLimit = ctxLimit;

    return { samples, model: newModel, events, state };
}

/**
 * Force-flush any in-flight task on a parser state.
 * Called on client disconnect to avoid losing a partially-collected task.
 * @param {object} state – per-client parser state
 * @returns {Array<{ts, model, tps, promptTps}>} flushed samples
 */
function flushLiveTask(state) {
    if (!state || !state.task) return [];
    const t = state.task;
    state.task = null;
    if (t.promptTps === null && t.genTps === null) return [];
    return [liveSample(t)];
}

/** Shape of a live/tail sample sent to the dashboard. */
function liveSample(t) {
    return {
        ts: t.ts,
        model: t.model,
        tps: t.genTps,
        promptTps: t.promptTps,
        ctxTokens: t.ctxTokens === undefined ? null : t.ctxTokens,
        ctxLimit: t.ctxLimit === undefined ? null : t.ctxLimit,
    };
}

/**
 * Trailing task samples from a file for seeding the live chart.
 * Reads a bounded tail and returns up to `maxSamples` most recent tasks.
 */
function readTailSamples(filePath, maxBytes = 1024 * 1024, maxSamples = 240) {
    let stat;
    try { stat = fs.statSync(filePath); } catch { return []; }
    const size = stat.size;
    const start = Math.max(0, size - maxBytes);
    const fd = fs.openSync(filePath, 'r');
    const len = size - start;
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, start);
    fs.closeSync(fd);

    let text = buf.toString('utf8');
    if (start > 0) {
        const nl = text.indexOf('\n');
        if (nl !== -1) text = text.slice(nl + 1); // drop a possibly-partial first line
    }

    const tasks = parseTextToData(text).tasks;
    return tasks.slice(-maxSamples).map(liveSample);
}

module.exports = {
    getLogRoot,
    listLogFiles,
    listDates,
    parseTextToData,
    getDataForFile,
    aggregate,
    taskContext,
    summarizeContext,
    getPerformanceData,
    findActiveLogFile,
    readNewLines,
    parseLiveLines,
    createLiveParserState,
    flushLiveTask,
    readTailSamples,
    clearCache: () => { fileCache.clear(); },
};