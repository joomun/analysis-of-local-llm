#!/usr/bin/env node
'use strict';

/* =========================================================================
 * bionic-rag.js — vector search for your codebase so Bionic's local model
 * only sees the few chunks it needs instead of whole files.
 *
 * Zero dependencies (Node 18+). Embeddings come from the LM Studio server
 * that Bionic already runs (OpenAI-compatible POST /v1/embeddings). If no
 * embedding model is available it falls back to BM25 keyword search, so it
 * always works.
 *
 *   node bionic-rag.js index  [--root DIR]          build / update the index
 *   node bionic-rag.js search "question" [--k 6] [--max-tokens 1500]
 *   node bionic-rag.js serve  [--root DIR]          MCP server over stdio (for Bionic)
 *
 * Environment (all optional):
 *   RAG_ROOT          folder to index                (default: cwd)
 *   LMSTUDIO_URL      OpenAI-compatible base URL     (default: try localhost:1235/v1 (Bionic), then :1234/v1 (LM Studio))
 *   RAG_EMBED_MODEL   embedding model id             (default: text-embedding-nomic-embed-text-v1.5)
 *   RAG_MAX_TOKENS    default token budget per search (default: 1500)
 *   RAG_CHUNK_LINES   lines per chunk                (default: 40, overlap 8)
 *   RAG_EXCLUDE       regex of relative paths to skip (e.g. "public/assets/")
 * ========================================================================= */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// ---------------------------------------------------------------- config
const args = process.argv.slice(2);
const cmd = args[0] && !args[0].startsWith('--') ? args[0] : 'help';
function flag(name, def) {
    const i = args.indexOf(`--${name}`);
    return i !== -1 && args[i + 1] !== undefined ? args[i + 1] : def;
}

const ROOT = path.resolve(flag('root', process.env.RAG_ROOT || process.cwd()));
const clean = (u) => { const x = String(u).trim().replace(/\/+$/, ''); return /\/v1$/.test(x) ? x : `${x}/v1`; };
// Bionic's Local Model API defaults to 1235, LM Studio to 1234; try both unless configured.
const URL_CANDIDATES = process.env.LMSTUDIO_URL ? [clean(process.env.LMSTUDIO_URL)] : ['http://localhost:1235/v1', 'http://localhost:1234/v1'];
let BASE_URL = URL_CANDIDATES[0];
const EMBED_MODEL = process.env.RAG_EMBED_MODEL || 'text-embedding-nomic-embed-text-v1.5';
const DEFAULT_BUDGET = Number(process.env.RAG_MAX_TOKENS || 1500);
const CHUNK_LINES = Number(process.env.RAG_CHUNK_LINES || 40);
const CHUNK_OVERLAP = Math.min(8, Math.floor(CHUNK_LINES / 4));
const INDEX_DIR = path.join(ROOT, '.bionic-rag');
const INDEX_FILE = path.join(INDEX_DIR, 'index.json');
const MAX_FILE_BYTES = 256 * 1024;
const EMBED_BATCH = 32;
const MAX_READ_LINES = 200;

const SKIP_DIRS = new Set(['node_modules', '.git', '.bionic-rag', 'dist', 'build', 'out', 'coverage',
    '.next', '.cache', '__pycache__', '.venv', 'venv', 'generated', 'graphify-out', 'sample log', 'logs']);
const TEXT_EXT = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.json', '.md', '.txt', '.css', '.scss',
    '.html', '.py', '.ps1', '.bat', '.sh', '.yml', '.yaml', '.toml', '.ini', '.sql', '.java', '.cs', '.go',
    '.rs', '.c', '.h', '.cpp', '.hpp', '.php', '.rb', '.vue', '.svelte', '.xml', '.env.example']);
const SKIP_FILES = /(^|[\\/])(package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$|\.min\.(js|css)$|\.map$/i;
// Extra exclusions, e.g. RAG_EXCLUDE="public/assets/|\.test\.js$" (regex on the relative path)
const EXCLUDE = process.env.RAG_EXCLUDE ? new RegExp(process.env.RAG_EXCLUDE, 'i') : null;

// Rough token estimate (≈4 chars/token for English + code).
const estTokens = (s) => Math.ceil(s.length / 4);
const log = (...m) => process.stderr.write(m.join(' ') + '\n'); // stdout is reserved for MCP

// ---------------------------------------------------------------- files & chunks
function walk(dir, out = []) {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
    for (const e of entries) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) {
            if (!SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) walk(full, out);
        } else if (e.isFile()) {
            const ext = path.extname(e.name).toLowerCase();
            const rel = path.relative(ROOT, full).split(path.sep).join('/');
            if ((TEXT_EXT.has(ext) || TEXT_EXT.has(e.name)) && !SKIP_FILES.test(full) && !(EXCLUDE && EXCLUDE.test(rel))) out.push(full);
        }
    }
    return out;
}

function chunkFile(rel, text) {
    const lines = text.split(/\r?\n/);
    const chunks = [];
    const step = Math.max(1, CHUNK_LINES - CHUNK_OVERLAP);
    for (let start = 0; start < lines.length; start += step) {
        const end = Math.min(lines.length, start + CHUNK_LINES);
        const body = lines.slice(start, end).join('\n');
        if (body.trim()) {
            chunks.push({
                file: rel,
                start: start + 1,
                end,
                text: body,
                hash: crypto.createHash('sha1').update(rel + '\0' + body).digest('hex').slice(0, 16),
            });
        }
        if (end === lines.length) break;
    }
    return chunks;
}

// ---------------------------------------------------------------- embeddings
async function embed(texts) {
    let res, lastErr;
    for (const url of [BASE_URL, ...URL_CANDIDATES.filter((u) => u !== BASE_URL)]) {
        try {
            res = await fetch(`${url}/embeddings`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...(process.env.LM_API_TOKEN ? { Authorization: `Bearer ${process.env.LM_API_TOKEN}` } : {}) },
                body: JSON.stringify({ model: EMBED_MODEL, input: texts }),
            });
            BASE_URL = url; // remember the one that answered
            break;
        } catch (err) { lastErr = err; res = null; }
    }
    if (!res) throw lastErr || new Error('LM Studio not reachable');
    if (!res.ok) throw new Error(`embeddings HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const json = await res.json();
    return json.data.sort((a, b) => a.index - b.index).map((d) => normalize(Float32Array.from(d.embedding)));
}
function normalize(v) {
    let n = 0;
    for (let i = 0; i < v.length; i++) n += v[i] * v[i];
    n = Math.sqrt(n) || 1;
    for (let i = 0; i < v.length; i++) v[i] /= n;
    return v;
}
const vecToB64 = (v) => Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('base64');
const b64ToVec = (s) => { const b = Buffer.from(s, 'base64'); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); };
function dot(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }

// ---------------------------------------------------------------- index
function loadIndex() {
    try {
        const idx = JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8'));
        for (const c of idx.chunks) c.vector = c.vec ? b64ToVec(c.vec) : null;
        return idx;
    } catch { return null; }
}

function saveIndex(idx) {
    fs.mkdirSync(INDEX_DIR, { recursive: true });
    const out = {
        version: 1, root: ROOT, model: idx.model, builtAt: new Date().toISOString(), files: idx.files,
        chunks: idx.chunks.map(({ vector, ...c }) => ({ ...c, vec: vector ? vecToB64(vector) : null })),
    };
    fs.writeFileSync(INDEX_FILE, JSON.stringify(out));
    try { fs.writeFileSync(path.join(INDEX_DIR, '.gitignore'), '*\n'); } catch { /* ignore */ }
}

/** Build or incrementally update the index. Only changed chunks are re-embedded. */
async function buildIndex({ quiet = false } = {}) {
    const prev = loadIndex();
    const prevByHash = new Map();
    if (prev && prev.model === EMBED_MODEL) for (const c of prev.chunks) if (c.vector) prevByHash.set(c.hash, c.vector);

    const files = {};
    const chunks = [];
    for (const full of walk(ROOT)) {
        let st;
        try { st = fs.statSync(full); } catch { continue; }
        if (st.size > MAX_FILE_BYTES) continue;
        const rel = path.relative(ROOT, full).split(path.sep).join('/');
        const text = fs.readFileSync(full, 'utf8');
        if (text.includes('\0')) continue; // binary
        files[rel] = st.mtimeMs;
        chunks.push(...chunkFile(rel, text));
    }

    const todo = [];
    for (const c of chunks) {
        c.vector = prevByHash.get(c.hash) || null;
        if (!c.vector) todo.push(c);
    }

    let model = EMBED_MODEL;
    if (todo.length) {
        try {
            for (let i = 0; i < todo.length; i += EMBED_BATCH) {
                const batch = todo.slice(i, i + EMBED_BATCH);
                // nomic models expect task prefixes; harmless for others.
                const vecs = await embed(batch.map((c) => `search_document: ${c.file}\n${c.text}`));
                batch.forEach((c, j) => { c.vector = vecs[j]; });
                if (!quiet) log(`  embedded ${Math.min(i + EMBED_BATCH, todo.length)}/${todo.length}`);
            }
        } catch (err) {
            model = null;
            for (const c of chunks) c.vector = null;
            log(`! Embeddings unavailable (${err.message}).\n  Falling back to keyword (BM25) search. Load an embedding model in LM Studio/Bionic and re-run "index" for semantic search.`);
        }
    }
    const idx = { model, files, chunks };
    saveIndex(idx);
    if (!quiet) log(`Indexed ${Object.keys(files).length} files → ${chunks.length} chunks (${todo.length} new) in ${INDEX_FILE}${model ? ` using ${model}` : ' (keyword only)'}`);
    return idx;
}

/** True when any indexed file changed, was added or was removed. */
function isStale(idx) {
    if (!idx) return true;
    const current = walk(ROOT);
    if (current.length !== Object.keys(idx.files).length) return true;
    for (const full of current) {
        const rel = path.relative(ROOT, full).split(path.sep).join('/');
        let st; try { st = fs.statSync(full); } catch { return true; }
        if (idx.files[rel] !== st.mtimeMs && st.size <= MAX_FILE_BYTES) return true;
    }
    return false;
}

let cached = null;
async function getIndex() {
    if (!cached) cached = loadIndex();
    if (isStale(cached)) cached = await buildIndex({ quiet: true });
    return cached;
}

// ---------------------------------------------------------------- search
// Identifiers are kept whole and also split on camelCase / snake_case.
const tokenize = (s) => {
    const out = [];
    for (const w of String(s).match(/[A-Za-z_][A-Za-z0-9_]+/g) || []) {
        out.push(w.toLowerCase());
        const parts = w.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split('_').filter((p) => p.length > 1);
        if (parts.length > 1) out.push(...parts);
    }
    return out;
};

function bm25Scores(chunks, query) {
    const q = [...new Set(tokenize(query))];
    if (!q.length) return chunks.map(() => 0);
    const docs = chunks.map((c) => tokenize(c.file + ' ' + c.text));
    const avgLen = docs.reduce((a, d) => a + d.length, 0) / (docs.length || 1);
    const df = new Map();
    for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) || 0) + 1);
    const N = docs.length, k1 = 1.2, b = 0.75;
    return docs.map((d) => {
        const tf = new Map();
        for (const t of d) tf.set(t, (tf.get(t) || 0) + 1);
        let s = 0;
        for (const t of q) {
            const f = tf.get(t);
            if (!f) continue;
            const idf = Math.log(1 + (N - df.get(t) + 0.5) / (df.get(t) + 0.5));
            s += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * d.length / avgLen));
        }
        return s;
    });
}

/**
 * Hybrid search: 0.7 × cosine similarity + 0.3 × normalised BM25, then pack
 * the best chunks into a token budget (merging neighbours from the same file).
 */
async function search(query, { k = 6, maxTokens = DEFAULT_BUDGET, pathFilter = null } = {}) {
    const idx = await getIndex();
    let chunks = idx.chunks;
    if (pathFilter) chunks = chunks.filter((c) => c.file.toLowerCase().includes(String(pathFilter).toLowerCase()));
    if (!chunks.length) return { query, mode: 'none', results: [], text: 'No indexed content matches.' };

    const kw = bm25Scores(chunks, query);
    const kwMax = Math.max(...kw, 1e-9);
    let sem = null;
    if (idx.model && chunks[0].vector) {
        try {
            const [qv] = await embed([`search_query: ${query}`]);
            sem = chunks.map((c) => (c.vector ? dot(qv, c.vector) : 0));
        } catch (err) { log(`! query embedding failed: ${err.message}`); }
    }
    const scored = chunks.map((c, i) => ({ c, score: sem ? 0.7 * sem[i] + 0.3 * (kw[i] / kwMax) : kw[i] / kwMax }))
        .sort((a, b) => b.score - a.score);

    // Pack into the budget, skipping chunks that overlap ones already chosen.
    const picked = [];
    let used = 0;
    for (const s of scored) {
        if (picked.length >= k) break;
        if (s.score <= 0) break;
        if (picked.some((p) => p.file === s.c.file && s.c.start <= p.end && s.c.end >= p.start)) continue;
        const cost = estTokens(s.c.text) + 12;
        if (used + cost > maxTokens) {
            // Trim the chunk to fit what's left rather than dropping it entirely.
            const room = (maxTokens - used - 12) * 4;
            if (room < 400) continue;
            const lines = s.c.text.slice(0, room).split('\n');
            lines.pop();
            picked.push({ file: s.c.file, start: s.c.start, end: s.c.start + lines.length - 1, score: s.score, text: lines.join('\n') + '\n…' });
            used = maxTokens;
            break;
        }
        picked.push({ file: s.c.file, start: s.c.start, end: s.c.end, score: s.score, text: s.c.text });
        used += cost;
    }
    picked.sort((a, b) => a.file.localeCompare(b.file) || a.start - b.start);

    const text = picked.map((p) => `### ${p.file}:${p.start}-${p.end}  (score ${p.score.toFixed(2)})\n\`\`\`\n${p.text}\n\`\`\``).join('\n\n')
        + `\n\n[${picked.length} chunks · ~${used} tokens · ${sem ? 'semantic+keyword' : 'keyword'} search. Use read_lines for more of a file.]`;
    return { query, mode: sem ? 'hybrid' : 'keyword', tokens: used, results: picked.map(({ text: _t, ...r }) => r), text };
}

/** Read a bounded line range so the agent never pulls a whole large file. */
function readLines(file, start = 1, end = start + 80) {
    const full = path.resolve(ROOT, file);
    if (!full.startsWith(ROOT + path.sep) && full !== ROOT) throw new Error('Path is outside the indexed root');
    const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
    start = Math.max(1, Number(start) || 1);
    end = Math.min(lines.length, Number(end) || start + 80, start + MAX_READ_LINES - 1);
    const body = lines.slice(start - 1, end).map((l, i) => `${String(start + i).padStart(5)}  ${l}`).join('\n');
    return `### ${file}:${start}-${end} of ${lines.length}\n${body}`;
}

// ---------------------------------------------------------------- MCP (stdio, JSON-RPC 2.0)
const TOOLS = [
    {
        name: 'search_codebase',
        description: 'Semantic + keyword search over the project. Returns only the most relevant code/doc chunks (with file:line ranges) within a small token budget. Use this INSTEAD of reading whole files or listing directories.',
        inputSchema: {
            type: 'object',
            properties: {
                query: { type: 'string', description: 'What you are looking for, in natural language or identifiers' },
                k: { type: 'number', description: 'Max chunks to return (default 6)' },
                max_tokens: { type: 'number', description: `Token budget for the result (default ${DEFAULT_BUDGET})` },
                path_filter: { type: 'string', description: 'Only search files whose path contains this text, e.g. "src/client"' },
            },
            required: ['query'],
        },
    },
    {
        name: 'read_lines',
        description: `Read a specific line range of a file (max ${MAX_READ_LINES} lines). Use after search_codebase to see more around a hit.`,
        inputSchema: {
            type: 'object',
            properties: { file: { type: 'string' }, start: { type: 'number' }, end: { type: 'number' } },
            required: ['file'],
        },
    },
    {
        name: 'index_status',
        description: 'Show what is indexed (files, chunks, embedding model) and whether it is up to date.',
        inputSchema: { type: 'object', properties: {} },
    },
    {
        name: 'reindex',
        description: 'Re-scan the project and embed changed files. Normally automatic.',
        inputSchema: { type: 'object', properties: {} },
    },
];

async function callTool(name, a = {}) {
    switch (name) {
        case 'search_codebase': {
            const r = await search(String(a.query || ''), { k: Number(a.k) || 6, maxTokens: Number(a.max_tokens) || DEFAULT_BUDGET, pathFilter: a.path_filter || null });
            return r.text;
        }
        case 'read_lines': return readLines(String(a.file), a.start, a.end);
        case 'index_status': {
            const idx = loadIndex();
            if (!idx) return 'No index yet — it will be built on the first search.';
            return `root: ${ROOT}\nfiles: ${Object.keys(idx.files).length}\nchunks: ${idx.chunks.length}\nembedding model: ${idx.model || 'none (keyword search)'}\nbuilt: ${idx.builtAt}\nstale: ${isStale(idx)}`;
        }
        case 'reindex': { cached = await buildIndex({ quiet: true }); return `Indexed ${Object.keys(cached.files).length} files, ${cached.chunks.length} chunks (${cached.model || 'keyword only'}).`; }
        default: throw Object.assign(new Error(`Unknown tool: ${name}`), { code: -32602 });
    }
}

// Heartbeat so the LLM Hub's setup checklist can see that Bionic started us.
const HEARTBEAT = path.join(require('os').homedir(), '.bionic-rag', 'status.json');
let lastBeat = 0;
function heartbeat(extra = {}) {
    if (Date.now() - lastBeat < 30000 && !extra.force) return;
    lastBeat = Date.now();
    try {
        fs.mkdirSync(path.dirname(HEARTBEAT), { recursive: true });
        let prev = {};
        try { prev = JSON.parse(fs.readFileSync(HEARTBEAT, 'utf8')); } catch { /* first run */ }
        fs.writeFileSync(HEARTBEAT, JSON.stringify({ ...prev, root: ROOT, pid: process.pid, embedModel: EMBED_MODEL, lastSeen: new Date().toISOString(), ...extra, force: undefined }, null, 1));
    } catch { /* never break the MCP server over this */ }
}

function serve() {
    heartbeat({ startedAt: new Date().toISOString(), force: true });
    const send = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');
    let buf = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (d) => {
        buf += d;
        let nl;
        while ((nl = buf.indexOf('\n')) !== -1) {
            const line = buf.slice(0, nl).trim();
            buf = buf.slice(nl + 1);
            if (line) { pending++; handle(line).finally(() => { pending--; maybeExit(); }); }
        }
    });
    let pending = 0;
    let ended = false;
    const maybeExit = () => { if (ended && pending === 0) process.exit(0); };
    process.stdin.on('end', () => { ended = true; maybeExit(); });

    async function handle(line) {
        let msg;
        try { msg = JSON.parse(line); } catch { return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
        const { id, method, params = {} } = msg;
        const reply = (result) => id !== undefined && send({ jsonrpc: '2.0', id, result });
        const fail = (code, message) => id !== undefined && send({ jsonrpc: '2.0', id, error: { code, message } });
        try {
            switch (method) {
                case 'initialize':
                    return reply({
                        protocolVersion: params.protocolVersion || '2025-06-18',
                        capabilities: { tools: { listChanged: false } },
                        serverInfo: { name: 'bionic-rag', version: '1.0.0' },
                        instructions: 'Use search_codebase to find relevant code instead of reading whole files; then read_lines for small ranges.',
                    });
                case 'notifications/initialized':
                case 'notifications/cancelled':
                    return;
                case 'ping': return reply({});
                case 'tools/list': return reply({ tools: TOOLS });
                case 'tools/call': {
                    heartbeat({ lastToolCall: new Date().toISOString(), lastTool: params.name, force: true });
                    try {
                        const text = await callTool(params.name, params.arguments || {});
                        return reply({ content: [{ type: 'text', text }] });
                    } catch (err) {
                        if (err.code === -32602) return fail(-32602, err.message);
                        return reply({ content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true });
                    }
                }
                default:
                    if (id !== undefined) return fail(-32601, `Method not found: ${method}`);
            }
        } catch (err) {
            fail(-32603, err.message);
        }
    }
    log(`bionic-rag MCP server ready (root: ${ROOT}, embeddings: ${BASE_URL} / ${EMBED_MODEL})`);
}

// ---------------------------------------------------------------- CLI
if (require.main === module) (async () => {
    try {
        if (cmd === 'index') await buildIndex();
        else if (cmd === 'search') {
            const q = args.slice(1).filter((a, i, all) => !a.startsWith('--') && !(all[i - 1] || '').startsWith('--')).join(' ');
            if (!q) throw new Error('Usage: bionic-rag.js search "your question"');
            const r = await search(q, { k: Number(flag('k', 6)), maxTokens: Number(flag('max-tokens', DEFAULT_BUDGET)), pathFilter: flag('path', null) });
            process.stdout.write(r.text + '\n');
        } else if (cmd === 'serve') serve();
        else {
            log('Usage:\n  node bionic-rag.js index  [--root DIR]\n  node bionic-rag.js search "question" [--k 6] [--max-tokens 1500] [--path src/]\n  node bionic-rag.js serve  [--root DIR]   (MCP stdio server for Bionic)');
        }
    } catch (err) {
        log(`Error: ${err.message}`);
        process.exit(1);
    }
})();

module.exports = { chunkFile, bm25Scores, tokenize };
