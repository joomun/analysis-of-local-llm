'use strict';

/* =========================================================================
 * lmstudio.js — talk to the LM Studio runtime that Bionic uses.
 *
 *   REST (official, LM Studio 0.4+):
 *     GET  /api/v1/models          list models + loaded instances & config
 *     POST /api/v1/models/load     load with context_length, flash_attention,
 *                                  offload_kv_cache_to_gpu, eval_batch_size
 *     POST /api/v1/models/unload   unload an instance
 *     POST /v1/chat/completions    OpenAI-compatible chat (used by QA tests)
 *   CLI (`lms`):
 *     lms load <key> --estimate-only --context-length N   memory estimate
 *     lms load <key> --context-length N --parallel 1 -y   parallel slots
 *       (parallel and K/V cache type are not settable over REST)
 *
 * Server URL, in order of priority:
 *   1. LMSTUDIO_URL environment variable
 *   2. URL saved from the control panel (data/settings.json)
 *   3. auto-detect: the first of localhost:1234 (LM Studio) / localhost:1235
 *      (Bionic's Local Model API default) that answers
 * Environment:
 *   LMSTUDIO_URL     e.g. http://localhost:1235   (Bionic → Settings → Local Model API → Base URL)
 *   LM_API_TOKEN     bearer token, if API auth is enabled
 *   LMS_PATH         path to the lms CLI (default: ~/.lmstudio/bin/lms[.exe] or "lms")
 * ========================================================================= */

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const CANDIDATES = ['http://localhost:1234', 'http://localhost:1235'];
const clean = (u) => String(u || '').trim().replace(/\/+$/, '').replace(/\/v1$/, '').replace(/\/+$/, '');
const settingsFile = () => path.join(process.env.QA_DATA_DIR || path.join(__dirname, 'data'), 'settings.json');

function readSettings() { try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { return {}; } }
function writeSettings(patch) {
    const next = { ...readSettings(), ...patch };
    fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
    fs.writeFileSync(settingsFile(), JSON.stringify(next, null, 1));
    return next;
}

let detected = null; // last auto-detected URL that answered

// Read lazily so tests (and tools) can set the environment after require().
function base() {
    if (process.env.LMSTUDIO_URL) return clean(process.env.LMSTUDIO_URL);
    const saved = readSettings().lmstudioUrl;
    if (saved) return clean(saved);
    return detected || CANDIDATES[0];
}
function urlSource() {
    if (process.env.LMSTUDIO_URL) return 'env';
    if (readSettings().lmstudioUrl) return 'saved';
    return 'auto';
}
const token = () => process.env.LM_API_TOKEN || '';

/** Probe the candidate ports (only when nothing is configured). */
async function autodetect() {
    if (urlSource() !== 'auto') return base();
    for (const c of [detected, ...CANDIDATES].filter(Boolean)) {
        try {
            const ctrl = new AbortController();
            const t = setTimeout(() => ctrl.abort(), 1500);
            const r = await fetch(`${c}/api/v1/models`, { headers: headers(), signal: ctrl.signal });
            clearTimeout(t);
            if (r.status < 500) { detected = c; return c; } // 401 = server is there but needs a token
        } catch { /* try next */ }
    }
    return base();
}

/** Save (or clear with null) the server URL chosen in the control panel. */
function setBaseUrl(url) {
    if (url === null || url === '') { writeSettings({ lmstudioUrl: null }); detected = null; return base(); }
    const u = clean(url);
    if (!/^https?:\/\/[\w.-]+(:\d{2,5})?$/.test(u)) throw Object.assign(new Error('URL must look like http://localhost:1235'), { status: 400 });
    writeSettings({ lmstudioUrl: u });
    return u;
}

function headers() {
    const h = { 'Content-Type': 'application/json' };
    if (token()) h.Authorization = `Bearer ${token()}`;
    return h;
}

async function request(method, url, body, timeoutMs = 15000) {
    if (!detected && urlSource() === 'auto') await autodetect();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
        const res = await fetch(`${base()}${url}`, {
            method,
            headers: headers(),
            body: body ? JSON.stringify(body) : undefined,
            signal: ctrl.signal,
        });
        const text = await res.text();
        let json = null;
        try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
        if (!res.ok) {
            const msg = (json && json.error && (json.error.message || json.error)) || text || `HTTP ${res.status}`;
            const err = new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
            err.status = res.status;
            throw err;
        }
        return json;
    } catch (err) {
        if (err.name === 'AbortError') throw Object.assign(new Error(`LM Studio did not answer within ${Math.round(timeoutMs / 1000)} s`), { status: 504 });
        if (err.status) throw err;
        throw Object.assign(new Error(`Cannot reach LM Studio at ${base()} — check Bionic → Settings → Local Model API is running and the URL/port matches (${err.cause ? err.cause.code || err.message : err.message})`), { status: 502 });
    } finally {
        clearTimeout(timer);
    }
}

async function listModels() {
    const json = await request('GET', '/api/v1/models');
    return Array.isArray(json && json.models) ? json.models : [];
}

async function status() {
    await autodetect();
    try {
        const models = await listModels();
        return { reachable: true, url: base(), source: urlSource(), auth: !!token(), models, cli: !!findLms() };
    } catch (err) {
        return { reachable: false, url: base(), source: urlSource(), tried: urlSource() === 'auto' ? CANDIDATES : [base()], auth: !!token(), error: err.message, models: [], cli: !!findLms() };
    }
}

async function loadModel(cfg) {
    const body = { model: cfg.model, echo_load_config: true };
    for (const k of ['context_length', 'eval_batch_size', 'num_experts']) if (cfg[k] != null) body[k] = cfg[k];
    for (const k of ['flash_attention', 'offload_kv_cache_to_gpu']) if (cfg[k] != null) body[k] = cfg[k];
    return request('POST', '/api/v1/models/load', body, 10 * 60 * 1000);
}

async function unloadInstance(instanceId) {
    return request('POST', '/api/v1/models/unload', { instance_id: instanceId }, 120000);
}

/** Unload every loaded instance of a model key. Returns the configs that were loaded. */
async function unloadAllOf(key) {
    const models = await listModels();
    const m = models.find((x) => x.key === key);
    const instances = (m && m.loaded_instances) || [];
    for (const inst of instances) await unloadInstance(inst.id);
    return instances;
}

// ------------------------------------------------------------------ downloads
/** Start a download: catalog id ("openai/gpt-oss-20b") or Hugging Face link (+ quantization). */
async function download({ model, quantization }) {
    const body = { model };
    if (quantization) body.quantization = quantization;
    return request('POST', '/api/v1/models/download', body, 60000);
}
async function downloadStatus(jobId) {
    return request('GET', `/api/v1/models/download/status/${encodeURIComponent(jobId)}`);
}

// ------------------------------------------------------------------ CLI
let lmsPathCache;
function findLms() {
    if (lmsPathCache !== undefined) return lmsPathCache;
    const candidates = [];
    if (process.env.LMS_PATH) candidates.push(process.env.LMS_PATH);
    const home = process.env.USERPROFILE || process.env.HOME || '';
    if (home) {
        candidates.push(path.join(home, '.lmstudio', 'bin', process.platform === 'win32' ? 'lms.exe' : 'lms'));
        candidates.push(path.join(home, '.cache', 'lm-studio', 'bin', 'lms'));
    }
    lmsPathCache = candidates.find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } }) || null;
    return lmsPathCache;
}

function runLms(args, timeoutMs = 120000) {
    const bin = findLms();
    if (!bin) return Promise.reject(Object.assign(new Error('lms CLI not found. Install it from LM Studio (Developer → "Install lms") or set LMS_PATH.'), { status: 501 }));
    return new Promise((resolve, reject) => {
        execFile(bin, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 2 * 1024 * 1024 }, (err, stdout, stderr) => {
            const out = `${stdout || ''}${stderr ? `\n${stderr}` : ''}`.replace(/\x1b\[[0-9;]*m/g, '').trim();
            if (err) return reject(Object.assign(new Error(out || err.message), { status: 500 }));
            resolve(out);
        });
    });
}

/** `lms load --estimate-only` → { gpuGb, totalGb, fits, raw } */
async function estimate({ model, context_length, gpu }) {
    const args = ['load', model, '--estimate-only'];
    if (context_length) args.push('--context-length', String(context_length));
    if (gpu) args.push('--gpu', String(gpu));
    const raw = await runLms(args, 60000);
    const g = raw.match(/GPU Memory:\s*([\d.]+)\s*GB/i);
    const t = raw.match(/Total Memory:\s*([\d.]+)\s*GB/i);
    return {
        gpuGb: g ? Number(g[1]) : null,
        totalGb: t ? Number(t[1]) : null,
        fits: /may be loaded/i.test(raw) ? true : /(not|cannot) be loaded|exceed/i.test(raw) ? false : null,
        raw,
    };
}

/** Load through the CLI (needed for --parallel). */
async function loadWithCli({ model, context_length, parallel, gpu }) {
    const args = ['load', model, '-y'];
    if (context_length) args.push('--context-length', String(context_length));
    if (parallel) args.push('--parallel', String(parallel));
    args.push('--gpu', gpu ? String(gpu) : 'max');
    return runLms(args, 10 * 60 * 1000);
}

// ------------------------------------------------------------------ chat (streaming, for QA)
/**
 * One chat completion with timing. Streams so we can measure time to first
 * token. Handles reasoning models (delta.reasoning / reasoning_content) and
 * streamed tool calls.
 */
async function chat({ model, messages, tools, max_tokens = 1024, temperature = 0, timeoutMs = 180000 }) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const t0 = Date.now();
    let ttftMs = null;
    let content = '';
    let reasoning = '';
    const toolCalls = [];
    let usage = null;
    let finish = null;
    try {
        const res = await fetch(`${base()}/v1/chat/completions`, {
            method: 'POST',
            headers: headers(),
            signal: ctrl.signal,
            body: JSON.stringify({
                model, messages, max_tokens, temperature, stream: true,
                stream_options: { include_usage: true },
                ...(tools ? { tools, tool_choice: 'auto' } : {}),
            }),
        });
        if (!res.ok) throw Object.assign(new Error(`${res.status}: ${(await res.text()).slice(0, 300)}`), { status: res.status });
        const decoder = new TextDecoder();
        let buf = '';
        for await (const chunk of res.body) {
            buf += decoder.decode(chunk, { stream: true });
            let nl;
            while ((nl = buf.indexOf('\n')) !== -1) {
                const line = buf.slice(0, nl).trim();
                buf = buf.slice(nl + 1);
                if (!line.startsWith('data:')) continue;
                const data = line.slice(5).trim();
                if (data === '[DONE]') continue;
                let j;
                try { j = JSON.parse(data); } catch { continue; }
                if (j.usage) usage = j.usage;
                const ch = j.choices && j.choices[0];
                if (!ch) continue;
                if (ch.finish_reason) finish = ch.finish_reason;
                const d = ch.delta || {};
                const r = d.reasoning || d.reasoning_content || '';
                if ((d.content || r || d.tool_calls) && ttftMs === null) ttftMs = Date.now() - t0;
                if (d.content) content += d.content;
                if (r) reasoning += r;
                for (const tc of d.tool_calls || []) {
                    const i = tc.index || 0;
                    toolCalls[i] = toolCalls[i] || { name: '', arguments: '' };
                    if (tc.function && tc.function.name) toolCalls[i].name += tc.function.name;
                    if (tc.function && tc.function.arguments) toolCalls[i].arguments += tc.function.arguments;
                }
            }
        }
    } catch (err) {
        if (err.name === 'AbortError') throw new Error(`timed out after ${Math.round(timeoutMs / 1000)} s`);
        if (err.status) throw err;
        throw new Error(`cannot reach LM Studio at ${base()}: ${err.message}`);
    } finally {
        clearTimeout(timer);
    }
    const durationMs = Date.now() - t0;
    const completionTokens = usage ? usage.completion_tokens : null;
    const genMs = ttftMs !== null ? durationMs - ttftMs : durationMs;
    return {
        content, reasoning, toolCalls: toolCalls.filter(Boolean), finish,
        ttftMs, durationMs,
        promptTokens: usage ? usage.prompt_tokens : null,
        completionTokens,
        // Too-short streams (cached/instant answers) give meaningless rates.
        tokPerSec: completionTokens && genMs >= 50 ? Math.round((completionTokens / (genMs / 1000)) * 10) / 10 : null,
    };
}

module.exports = { base, urlSource, setBaseUrl, autodetect, status, listModels, loadModel, unloadInstance, unloadAllOf, estimate, loadWithCli, chat, findLms, download, downloadStatus };
