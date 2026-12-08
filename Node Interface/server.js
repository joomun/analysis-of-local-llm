'use strict';
let httpServer = null; // reference to the underlying HTTP server instance

/* =========================================================================
 * server.js — Local LLM Performance Monitor
 *
 * Express server that serves the dashboard and exposes the log data.
 * It parses the raw LM Studio logs itself (see logParser.js) — it does NOT
 * run the PowerShell/bat and does NOT read the generated .txt reports.
 *
 * Endpoints:
 *   GET /api/dates                -> available log dates (newest first)
 *   GET /api/performance-data     -> metrics, optionally ?date=YYYY-MM-DD
 *   GET /api/live                 -> Server-Sent Events live throughput feed
 *                                    (+ 'system' events: CPU / RAM / LLM process / GPU)
 *   GET /api/system               -> one-shot CPU / RAM / LLM process / GPU reading
 * ========================================================================= */

const express = require('express');
const fs = require('fs');
const path = require('path');
const { logger } = require('./logger');
const systemMonitor = require('./systemMonitor');
const lm = require('./lmstudio');
const qa = require('./qa');

const {
    getLogRoot,
    listDates,
    getPerformanceData,
    findActiveLogFile,
    readNewLines,
    parseLiveLines,
    createLiveParserState,
    readTailSamples,
} = require('./logParser');

const app = express();
const PORT = process.env.PORT ? Number(process.env.PORT) : 3000;

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());

// Main dashboard page
app.get('/', (req, res) => {
    const indexPath = path.join(__dirname, 'public', 'index.html');
    if (fs.existsSync(indexPath)) res.sendFile(indexPath);
    else res.status(404).send('Dashboard not found');
});

// Available log dates for the filter dropdown
app.get('/api/dates', async (req, res, next) => {
    try {
        const data = { logRoot: getLogRoot(), dates: listDates() };
        res.json(data);
    } catch (err) {
        logger.warn(`Error listing log dates: ${err.message}`);
        next({ status: 500, message: 'Failed to list log dates' });
    }
});

// Metrics for a date (or all logs when no date is given)
app.get('/api/performance-data', async (req, res, next) => {
    try {
        const rawDate = typeof req.query.date === 'string' ? req.query.date.trim() : null;
        let dateParam = null;
        if (rawDate !== null && rawDate !== '') {
            // Validate YYYY-MM-DD format and calendar validity
            const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
            if (!dateRegex.test(rawDate)) {
                return res.status(400).json({ error: 'Invalid date format', details: rawDate });
            }
            // Further check for real calendar dates
            const [year, month, day] = rawDate.split('-').map(Number);
            const dt = new Date(Date.UTC(year, month - 1, day));
            if (dt.getUTCFullYear() !== year || dt.getUTCMonth() + 1 !== month || dt.getUTCDate() !== day) {
                return res.status(400).json({ error: 'Invalid calendar date', details: rawDate });
            }
            dateParam = rawDate;
        }

        const data = getPerformanceData({ date: dateParam });
        res.json({ timestamp: new Date().toISOString(), ...data });
    } catch (err) {
        logger.warn(`Error parsing logs: ${err.message}`);
        next({ status: 500, message: 'Failed to parse logs' });
    }
});

// Read-only access to a fixed list of repo docs for the home hub.
// Only these exact files can be served — no user-controlled paths.
const REPO_ROOT = path.join(__dirname, '..');
const DOCS = {
    'README.md': 'README.md',
    'BIONIC_CONTEXT_AND_RAG_GUIDE.md': 'docs/BIONIC_CONTEXT_AND_RAG_GUIDE.md',
    'BIONIC_SYSTEM_PROMPT_COMPACT.md': 'BIONIC_SYSTEM_PROMPT_COMPACT.md',
    'BIONIC_LOCAL_MODEL_SYSTEM_PROMPT.md': 'BIONIC_LOCAL_MODEL_SYSTEM_PROMPT.md',
    'tools/bionic-rag/mcp.example.json': 'tools/bionic-rag/mcp.example.json',
};
app.get('/docs/*', (req, res) => {
    const rel = DOCS[req.params[0]];
    if (!rel) return res.status(404).json({ error: 'Not found' });
    const file = path.join(REPO_ROOT, rel);
    if (!fs.existsSync(file)) return res.status(404).json({ error: 'Not found' });
    res.setHeader('Content-Type', `${rel.endsWith('.json') ? 'application/json' : 'text/plain'}; charset=utf-8`);
    fs.createReadStream(file).pipe(res);
});

// ---------------------------------------------------------------------------
// LM Studio control + QA (changes model state → protected)
//
// Mutating routes only accept requests that:
//   - come from this machine (loopback address), and
//   - are JSON with the X-LLM-Hub header, which a random website cannot send
//     cross-origin without a CORS preflight this server never approves.
// ---------------------------------------------------------------------------
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
function localOnly(req, res, next) {
    if (!LOOPBACK.has(req.socket.remoteAddress)) return res.status(403).json({ error: 'Control actions are only allowed from this computer' });
    if (req.method !== 'GET') {
        if (!req.is('application/json') || req.get('X-LLM-Hub') !== '1') return res.status(400).json({ error: 'Missing JSON body or X-LLM-Hub header' });
    }
    next();
}
const asyncRoute = (fn) => (req, res, next) => fn(req, res, next).catch((err) => {
    logger.warn(`${req.method} ${req.path}: ${err.message}`);
    res.status(err.status && err.status >= 400 && err.status < 600 ? err.status : 500).json({ error: err.message });
});
const intIn = (v, min, max) => (v == null || v === '' ? undefined : Number.isInteger(Number(v)) && Number(v) >= min && Number(v) <= max ? Number(v) : NaN);
const boolOrUndef = (v) => (v === true || v === false ? v : undefined);

async function requireModel(key) {
    if (typeof key !== 'string' || !key) throw Object.assign(new Error('model is required'), { status: 400 });
    const models = await lm.listModels();
    const m = models.find((x) => x.key === key);
    if (!m) throw Object.assign(new Error(`Unknown model "${key}"`), { status: 404 });
    return m;
}
function loadConfigFrom(body) {
    const cfg = {
        context_length: intIn(body.context_length, 512, 1048576),
        eval_batch_size: intIn(body.eval_batch_size, 1, 65536),
        flash_attention: boolOrUndef(body.flash_attention),
        offload_kv_cache_to_gpu: boolOrUndef(body.offload_kv_cache_to_gpu),
        parallel: intIn(body.parallel, 1, 32),
    };
    for (const [k, v] of Object.entries(cfg)) if (Number.isNaN(v)) throw Object.assign(new Error(`Invalid ${k}`), { status: 400 });
    return cfg;
}

app.get('/api/lms/status', localOnly, asyncRoute(async (req, res) => res.json(await lm.status())));
// Set / clear the LM Studio URL (e.g. Bionic's Local Model API on port 1235).
app.post('/api/lms/config', localOnly, asyncRoute(async (req, res) => {
    const url = req.body.url === null || req.body.url === '' ? null : String(req.body.url || '');
    lm.setBaseUrl(url);
    res.json(await lm.status());
}));

app.post('/api/lms/estimate', localOnly, asyncRoute(async (req, res) => {
    const m = await requireModel(req.body.model);
    const cfg = loadConfigFrom(req.body);
    res.json(await lm.estimate({ model: m.key, context_length: cfg.context_length }));
}));

app.post('/api/lms/unload', localOnly, asyncRoute(async (req, res) => {
    const m = await requireModel(req.body.model);
    const ids = (m.loaded_instances || []).map((i) => i.id);
    const target = req.body.instance_id ? ids.filter((id) => id === req.body.instance_id) : ids;
    if (!target.length) return res.status(404).json({ error: 'No loaded instance to unload' });
    for (const id of target) await lm.unloadInstance(id);
    res.json({ unloaded: target });
}));

// Load (or reload) a model with new settings. Unloads existing instances first.
app.post('/api/lms/load', localOnly, asyncRoute(async (req, res) => {
    const m = await requireModel(req.body.model);
    const cfg = loadConfigFrom(req.body);
    const previous = (m.loaded_instances || []).map((i) => ({ id: i.id, config: i.config }));
    for (const p of previous) await lm.unloadInstance(p.id);
    let result;
    if (cfg.parallel) {
        // Parallel slots are only settable through the CLI.
        const out = await lm.loadWithCli({ model: m.key, context_length: cfg.context_length, parallel: cfg.parallel });
        result = { via: 'cli', output: out };
    } else {
        const r = await lm.loadModel({ model: m.key, ...cfg });
        result = { via: 'rest', ...r };
    }
    const after = (await lm.listModels()).find((x) => x.key === m.key);
    logger.info(`Reloaded ${m.key} with ${JSON.stringify(cfg)}`);
    res.json({ previous, result, now: after ? after.loaded_instances : [] });
}));

// Downloads (LM Studio REST). Accepts a catalog id like "openai/gpt-oss-20b"
// or a https://huggingface.co/<org>/<repo> link, plus an optional quantization.
const CATALOG_ID_RE = /^[A-Za-z0-9][\w.-]*\/[\w.-]+$/;
const HF_RE = /^https:\/\/huggingface\.co\/[\w.-]+\/[\w.-]+\/?$/;
app.post('/api/lms/download', localOnly, asyncRoute(async (req, res) => {
    const model = typeof req.body.model === 'string' ? req.body.model.trim() : '';
    const quantization = typeof req.body.quantization === 'string' && req.body.quantization ? req.body.quantization.trim() : undefined;
    if (!CATALOG_ID_RE.test(model) && !HF_RE.test(model)) return res.status(400).json({ error: 'model must be a catalog id (publisher/name) or a https://huggingface.co/<org>/<repo> link' });
    if (quantization && !/^[A-Za-z0-9_]{2,16}$/.test(quantization)) return res.status(400).json({ error: 'Invalid quantization' });
    if (quantization && !HF_RE.test(model)) return res.status(400).json({ error: 'quantization is only supported with Hugging Face links' });
    logger.info(`Download requested: ${model}${quantization ? ` (${quantization})` : ''}`);
    res.json(await lm.download({ model, quantization }));
}));
app.get('/api/lms/download/:id', localOnly, asyncRoute(async (req, res) => {
    if (!/^[\w-]{1,80}$/.test(req.params.id)) return res.status(400).json({ error: 'Invalid job id' });
    res.json(await lm.downloadStatus(req.params.id));
}));

// First-run checklist: everything the server can detect on its own.
app.get('/api/setup-status', asyncRoute(async (req, res) => {
    const os = require('os');
    const root = getLogRoot();
    const usingSample = /sample log/i.test(root);
    const dates = usingSample ? [] : listDates();
    const st = await lm.status();
    const llms = st.models.filter((m) => m.type === 'llm' || !m.type);
    const loaded = llms.flatMap((m) => (m.loaded_instances || []).map((i) => ({ key: m.key, config: i.config || {} })));
    const embeddings = st.models.filter((m) => m.type === 'embedding');

    let rag = null;
    try { rag = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.bionic-rag', 'status.json'), 'utf8')); } catch { /* not started yet */ }
    let mcpMentions = false;
    try { mcpMentions = /bionic-rag/i.test(fs.readFileSync(path.join(os.homedir(), '.lmstudio', 'mcp.json'), 'utf8')); } catch { /* no mcp.json */ }

    const runs = qa.readResults();
    const last = runs[runs.length - 1] || null;
    res.json({
        logs: { found: !usingSample, root, days: dates.length },
        lms: { reachable: st.reachable, url: st.url, error: st.error || null, cli: st.cli },
        models: { available: llms.length, loaded },
        embedding: { available: embeddings.map((m) => m.key), loaded: embeddings.some((m) => (m.loaded_instances || []).length) },
        rag: { heartbeat: rag, inMcpJson: mcpMentions },
        qa: { runs: runs.length, last: last ? { model: last.model, startedAt: last.startedAt, summary: last.summary } : null },
    });
}));

app.get('/api/qa/tests', (req, res) => res.json({ tests: qa.listTests() }));
app.get('/api/qa/results', (req, res) => res.json({ runs: qa.readResults() }));
app.get('/api/qa/job', (req, res) => res.json({ job: qa.jobState() }));
app.post('/api/qa/run', localOnly, asyncRoute(async (req, res) => {
    const m = await requireModel(req.body.model);
    const testIds = Array.isArray(req.body.tests) ? req.body.tests.filter((t) => typeof t === 'string') : null;
    res.json({ job: qa.startRun({ model: m.key, testIds, loadIfNeeded: req.body.loadIfNeeded === true }) });
}));
app.post('/api/qa/ab', localOnly, asyncRoute(async (req, res) => {
    const m = await requireModel(req.body.model);
    const variants = Array.isArray(req.body.variants) ? req.body.variants.slice(0, 4) : [];
    if (variants.length < 2) return res.status(400).json({ error: 'Provide at least two variants' });
    const clean = variants.map((v, i) => {
        const c = loadConfigFrom(v || {});
        delete c.parallel; // REST loads only
        return { label: String((v && v.label) || `Variant ${String.fromCharCode(65 + i)}`).slice(0, 40), config: c };
    });
    const testIds = Array.isArray(req.body.tests) ? req.body.tests.filter((t) => typeof t === 'string') : null;
    res.json({ job: qa.startAB({ model: m.key, variants: clean, testIds }) });
}));
app.post('/api/qa/results/delete', localOnly, asyncRoute(async (req, res) => {
    if (typeof req.body.id !== 'string') return res.status(400).json({ error: 'id required' });
    qa.deleteRun(req.body.id);
    res.json({ ok: true });
}));

// Host resource usage (CPU, RAM, LM Studio/Bionic processes, NVIDIA GPU)
app.get('/api/system', async (req, res, next) => {
    try {
        res.json(await systemMonitor.getSystemInfo());
    } catch (err) {
        logger.warn(`System info error: ${err.message}`);
        next({ status: 500, message: 'Failed to read system info' });
    }
});

// Live throughput feed (Server-Sent Events)
const LIVE_POLL_MS = 1000;
const LIVE_HISTORY_MS = 5 * 60 * 1000; // seed with ~5 min of history
const LIVE_MAX_SAMPLES = 240;
const LIVE_ROTATION_CHECK_MS = 10000; // look for a newer log file this often (stat the active file every tick)


// Track active SSE clients and their polling intervals
const liveClients = new Set(); // set of response objects
const clientIntervals = new Map(); // res -> {poll, keepalive}
const clientParserStates = new Map(); // res -> per-client parser state object


app.get('/api/live', (req, res) => {
    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no',
    });
    res.write(': connected\n\n');

    // Register client
    liveClients.add(res);

    // Each SSE client gets its own independent parser state so that
    // concurrent clients never share or corrupt each other's task accumulators.
    const parserState = createLiveParserState();
    clientParserStates.set(res, parserState);

    let activeFile = findActiveLogFile();
    let offset = 0;
    if (activeFile) {
        try { offset = fs.statSync(activeFile).size; } catch { offset = 0; }
    }

    let unsubscribeSystem = () => {};
    let closed = false;

    const send = (event, data) => {
        if (closed || res.writableEnded) return;
        try { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); }
        catch (e) {
            logger.warn(`SSE write error: ${e.message}`);
            cleanUpClient();
        }
    };

    // Single, idempotent teardown for both 'close' and write errors.
    function cleanUpClient() {
        if (closed) return;
        closed = true;
        unsubscribeSystem();
        const intervals = clientIntervals.get(res);
        if (intervals) {
            clearInterval(intervals.poll);
            clearInterval(intervals.keepalive);
        }
        clientIntervals.delete(res);
        clientParserStates.delete(res);
        liveClients.delete(res);
    }

    // Initial state + trailing history so the chart isn't empty on load.
    let history = [];
    if (activeFile) {
        try { history = readTailSamples(activeFile, 1024 * 1024, LIVE_MAX_SAMPLES); } catch { history = []; }
        history = history.filter((s) => recentWithin(s, LIVE_HISTORY_MS));
    }
    // Also seed the parser's currentModel from the last history sample so
    // that early live samples (before the first "loading model" line) are
    // attributed to the correct model.
    if (history.length) {
        const last = history[history.length - 1];
        if (last.model) parserState.currentModel = last.model;
    }
    send('init', {
        file: activeFile,
        history,
        model: history.length ? history[history.length - 1].model : null,
        now: Date.now(),
    });

    // Stream CPU / RAM / process usage alongside throughput.
    unsubscribeSystem = systemMonitor.subscribe((snap) => send('system', snap));

    let lastRotationCheck = Date.now();
    const poll = setInterval(() => {
        // Detect log rotation (a newer file became the active one). Walking the
        // log folder is the expensive part, so only do it every few seconds —
        // or immediately if the active file has disappeared.
        let stat = null;
        if (activeFile) { try { stat = fs.statSync(activeFile); } catch { stat = null; } }
        const now = Date.now();
        if (!stat || now - lastRotationCheck >= LIVE_ROTATION_CHECK_MS) {
            lastRotationCheck = now;
            const latest = findActiveLogFile();
            if (latest && latest !== activeFile) {
                activeFile = latest;
                try { offset = fs.statSync(activeFile).size; } catch { offset = 0; }
                send('meta', { file: activeFile, rotated: true });
                return;
            }
        }
        if (!activeFile || !stat) return;

        if (stat.size < offset) offset = 0; // truncated
        if (stat.size === offset) return;   // nothing new

        let chunk;
        try {
            chunk = readNewLines(activeFile, offset, stat.size);
        } catch { return; }
        offset = chunk.nextOffset;
        if (!chunk.lines.length) return;

        const { samples, model, events, state: updatedState } = parseLiveLines(chunk.lines, parserState);
        if (model) send('model', { model, at: new Date().toISOString() });
        if (events.length) send('events', { events });
        if (samples.length) for (const s of samples) send('sample', s);
        // Ensure the map always points to the (mutated) state object
        clientParserStates.set(res, updatedState);
    }, LIVE_POLL_MS);

    // Keep‑alive ping to prevent idle timeouts
    const keepalive = setInterval(() => {
        if (!closed && !res.writableEnded) res.write(': ping\n\n');
    }, 15000);

    // Store intervals for cleanup
    clientIntervals.set(res, {poll, keepalive});
    if (closed) { clearInterval(poll); clearInterval(keepalive); clientIntervals.delete(res); }

    // The client is gone, so there is nobody to flush an in-flight task to.
    req.on('close', cleanUpClient);
});

function recentWithin(sample, windowMs) {
    if (!sample.ts) return true;
    const m = sample.ts.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/);
    if (!m) return true;
    const t = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
    return (Date.now() - t) <= windowMs;
}

// Simple health check
app.get('/api/health', async (req, res, next) => {
    try {
        res.json({ ok: true, logRoot: getLogRoot() });
    } catch (err) {
        logger.warn(`Health endpoint error: ${err.message}`);
        next({ status: 500, message: 'Health check failed' });
    }
});

if (require.main === module) {
    httpServer = app.listen(PORT, () => {
        console.log(`LLM Performance Monitor running on http://localhost:${PORT}`);
        console.log(`Log root: ${getLogRoot()}`);
    });

    let shuttingDown = false;
    const gracefulShutdown = () => {
        if (shuttingDown) return;
        shuttingDown = true;
        console.log('Graceful shutdown initiated...');
        // Stop accepting new connections
        httpServer.close(() => {
            console.log('HTTP server closed.');
            process.exit(0);
        });
        // Clean up SSE clients and their parser states
        for (const [res, intervals] of clientIntervals) {
            clearInterval(intervals.poll);
            clearInterval(intervals.keepalive);
            try { res.end(); } catch (_) {}
        }
        clientIntervals.clear();
        clientParserStates.clear();
        liveClients.clear();
    };
    process.on('SIGTERM', gracefulShutdown);
    process.on('SIGINT', gracefulShutdown);
}


app.getLiveClientCount = () => liveClients.size;

// Centralised error handling middleware
app.use((err, req, res, next) => {
    logger.error(`Unhandled error: ${err.message}`, err);
    const status = err.status || 500;
    const message = err.message || 'Internal server error';
    res.status(status).json({ error: message });
});

module.exports = app;
