'use strict';

/* =========================================================================
 * qa.js — repeatable QA test suite for local models + A/B settings runs.
 *
 * Each test sends a fixed prompt through LM Studio's OpenAI-compatible API
 * and checks the answer with a deterministic rule (no model-graded scoring,
 * no execution of model-written code). Results are stored in
 * data/qa-results.json so runs can be compared over time.
 * ========================================================================= */

const fs = require('fs');
const path = require('path');
const lm = require('./lmstudio');
const systemMonitor = require('./systemMonitor');

const DATA_DIR = process.env.QA_DATA_DIR || path.join(__dirname, 'data');
const RESULTS_FILE = path.join(DATA_DIR, 'qa-results.json');
const MAX_RUNS = 300;

// ------------------------------------------------------------------ helpers
/** Visible answer: content, minus any <think> block some models inline. */
function answerOf(r) {
    return String(r.content || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}
function extractJson(text) {
    const s = text.replace(/^```(?:json)?\s*|\s*```$/gim, '').trim();
    const a = s.indexOf('{');
    const b = s.lastIndexOf('}');
    if (a === -1 || b <= a) return null;
    try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; }
}

// Deterministic filler for the long-context test (~1.3 tokens per word).
const FILLER = [
    'The warehouse inventory was reconciled every Friday afternoon by the operations team.',
    'Rainfall in the northern district exceeded the seasonal average for the third year running.',
    'The library extended its opening hours during the examination period.',
    'A new bus route connected the harbour to the university campus.',
    'Engineers replaced the old cooling pumps with a more efficient model.',
    'The bakery on the corner started selling sourdough on weekends.',
    'Quarterly reports showed a modest increase in customer satisfaction.',
    'The committee postponed the vote until more data was available.',
];
function haystack(words, needle) {
    const out = [];
    let n = 0, i = 0;
    while (n < words) { const s = FILLER[i++ % FILLER.length]; out.push(s); n += s.split(' ').length; }
    out.splice(Math.floor(out.length * 0.6), 0, needle);
    return out.join(' ');
}

// ------------------------------------------------------------------ suite
const TESTS = [
    {
        id: 'json', name: 'Valid JSON output', category: 'format',
        why: 'Agents and tools break when a model wraps JSON in prose or markdown.',
        messages: [{ role: 'user', content: 'Return ONLY a JSON object (no markdown, no explanation) describing a fictional QA engineer with keys: "name" (string), "years" (number), "skills" (array of exactly 3 strings).' }],
        check(r) {
            const j = extractJson(answerOf(r));
            if (!j) return { pass: false, detail: 'No parseable JSON object found' };
            const ok = typeof j.name === 'string' && typeof j.years === 'number' && Array.isArray(j.skills) && j.skills.length === 3 && j.skills.every((s) => typeof s === 'string');
            const clean = /^\s*(```json\s*)?\{[\s\S]*\}\s*(```)?\s*$/.test(answerOf(r));
            return { pass: ok, detail: ok ? (clean ? 'Valid JSON with correct types' : 'Valid JSON but surrounded by extra text') : `Wrong shape: ${JSON.stringify(j).slice(0, 120)}` };
        },
    },
    {
        id: 'tool', name: 'Tool calling', category: 'agent',
        why: 'Bionic is an agent: a model that cannot call tools correctly cannot read or edit files.',
        tools: [{
            type: 'function',
            function: {
                name: 'get_weather',
                description: 'Get the current weather for a city',
                parameters: { type: 'object', properties: { city: { type: 'string' }, unit: { type: 'string', enum: ['celsius', 'fahrenheit'] } }, required: ['city', 'unit'] },
            },
        }],
        messages: [{ role: 'user', content: 'What is the weather in Port Louis right now? Use celsius.' }],
        check(r) {
            const call = r.toolCalls[0];
            if (!call) return { pass: false, detail: `No tool call (answered: "${answerOf(r).slice(0, 80)}")` };
            let args = null;
            try { args = JSON.parse(call.arguments || '{}'); } catch { /* invalid */ }
            if (call.name !== 'get_weather') return { pass: false, detail: `Called "${call.name}"` };
            if (!args) return { pass: false, detail: 'Arguments are not valid JSON' };
            const ok = /port\s*louis/i.test(String(args.city || '')) && String(args.unit || '').toLowerCase() === 'celsius';
            return { pass: ok, detail: ok ? 'get_weather(city="Port Louis", unit="celsius")' : `Wrong arguments: ${call.arguments}` };
        },
    },
    {
        id: 'math', name: 'Arithmetic', category: 'reasoning',
        why: 'Simple sanity check that quantization has not broken basic reasoning.',
        messages: [{ role: 'user', content: 'What is 17 * 23 + 4? Reply with only the number.' }],
        check(r) {
            const a = answerOf(r);
            const ok = /(^|\D)395(\D|$)/.test(a);
            return { pass: ok, detail: ok ? 'Answered 395' : `Answered "${a.slice(0, 60)}"` };
        },
    },
    {
        id: 'instructions', name: 'Follows format instructions', category: 'format',
        why: 'QA reports and commit messages need models that respect exact formats.',
        messages: [{ role: 'user', content: "List exactly 3 benefits of unit testing. Each line must start with '- '. Do not write any introduction or conclusion." }],
        check(r) {
            const lines = answerOf(r).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
            const bullets = lines.filter((l) => /^[-*•]\s+/.test(l));
            const ok = bullets.length === 3 && lines.length === 3;
            return { pass: ok, detail: ok ? '3 bullets, nothing else' : `${bullets.length} bullets, ${lines.length - bullets.length} other lines` };
        },
    },
    {
        id: 'code-trace', name: 'Code reasoning', category: 'coding',
        why: 'Reading code correctly matters more for an agent than writing it.',
        messages: [{ role: 'user', content: 'What does this JavaScript print? Reply with only the output.\n\nconst a = [1, 2, 3, 4].map(x => x * 3).filter(x => x % 2 === 0);\nconsole.log(a.reduce((s, x) => s + x, 0));' }],
        check(r) {
            const a = answerOf(r);
            const ok = /(^|\D)18(\D|$)/.test(a);
            return { pass: ok, detail: ok ? 'Answered 18' : `Answered "${a.slice(0, 60)}"` };
        },
    },
    {
        id: 'bug', name: 'Find the bug', category: 'coding',
        why: 'Typical QA task: spot an off-by-one error.',
        messages: [{ role: 'user', content: 'This function should return the sum of all numbers in the array, but it has a bug. Which line number contains the bug? Reply with only the line number.\n\n1: function sum(arr) {\n2:   let total = 0;\n3:   for (let i = 0; i <= arr.length; i++) {\n4:     total += arr[i];\n5:   }\n6:   return total;\n7: }' }],
        check(r) {
            const a = answerOf(r);
            const ok = /(^|\D)3(\D|$)/.test(a) && !/(^|\D)[124567](\D|$)/.test(a);
            return { pass: ok, detail: ok ? 'Line 3 (<= instead of <)' : `Answered "${a.slice(0, 60)}"` };
        },
    },
    {
        id: 'needle-4k', name: 'Long context recall (~4k tokens)', category: 'context',
        why: 'Checks the model can still find a fact buried in a long prompt.',
        build() {
            return [{ role: 'user', content: `${haystack(3000, 'The secret QA release code is ORCHID-4721.')}\n\nWhat is the secret QA release code? Reply with only the code.` }];
        },
        check(r) {
            const ok = /ORCHID-4721/i.test(answerOf(r));
            return { pass: ok, detail: ok ? 'Found ORCHID-4721' : `Answered "${answerOf(r).slice(0, 60)}"` };
        },
    },
    {
        id: 'needle-16k', name: 'Long context recall (~16k tokens)', category: 'context', slow: true,
        why: 'Same as above at ~16k tokens — needs context length ≥ 20k.',
        build() {
            return [{ role: 'user', content: `${haystack(12000, 'The secret QA release code is LOTUS-9083.')}\n\nWhat is the secret QA release code? Reply with only the code.` }];
        },
        check(r) {
            const ok = /LOTUS-9083/i.test(answerOf(r));
            return { pass: ok, detail: ok ? 'Found LOTUS-9083' : `Answered "${answerOf(r).slice(0, 60)}"` };
        },
    },
];

function listTests() {
    return TESTS.map(({ id, name, category, why, slow }) => ({ id, name, category, why, slow: !!slow }));
}

// ------------------------------------------------------------------ storage
function readResults() {
    try { return JSON.parse(fs.readFileSync(RESULTS_FILE, 'utf8')); } catch { return []; }
}
function saveRun(run) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const all = readResults();
    all.push(run);
    while (all.length > MAX_RUNS) all.shift();
    fs.writeFileSync(RESULTS_FILE, JSON.stringify(all, null, 1));
}
function deleteRun(id) {
    const all = readResults().filter((r) => r.id !== id);
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(RESULTS_FILE, JSON.stringify(all, null, 1));
}

// ------------------------------------------------------------------ runner
let job = null; // only one job at a time: tests compete for the same GPU

function newId() { return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`; }

async function runSuite({ model, instanceId, label, loadConfig, testIds, onProgress }) {
    const tests = TESTS.filter((t) => !testIds || testIds.includes(t.id));
    const run = {
        id: newId(), model, instanceId, label: label || null, loadConfig: loadConfig || null,
        startedAt: new Date().toISOString(), finishedAt: null, results: [],
    };
    for (const t of tests) {
        onProgress && onProgress(`${label ? `[${label}] ` : ''}${t.name}…`);
        let res;
        try {
            // Measure GPU power while the request runs (nvidia-smi, ~1 s resolution).
            const m = await systemMonitor.measurePower(() => lm.chat({ model: instanceId, messages: t.build ? t.build() : t.messages, tools: t.tools, max_tokens: t.slow ? 512 : 1024 }));
            const r = m.result;
            const verdict = t.check(r);
            const energyJ = m.avgW != null ? Math.round(m.avgW * (r.durationMs / 1000) * 10) / 10 : null;
            res = {
                id: t.id, name: t.name, category: t.category, pass: !!verdict.pass, detail: verdict.detail,
                ttftMs: r.ttftMs, durationMs: r.durationMs, promptTokens: r.promptTokens, completionTokens: r.completionTokens,
                tokPerSec: r.tokPerSec, finish: r.finish,
                output: (answerOf(r) || (r.toolCalls[0] ? `[tool] ${r.toolCalls[0].name}(${r.toolCalls[0].arguments})` : '')).slice(0, 400),
                reasoningChars: r.reasoning.length,
                avgW: m.avgW, maxW: m.maxW, energyJ,
                // Output tokens per joule of GPU energy (higher = more efficient).
                tokPerJ: energyJ && r.completionTokens ? Math.round((r.completionTokens / energyJ) * 100) / 100 : null,
            };
        } catch (err) {
            res = { id: t.id, name: t.name, category: t.category, pass: false, error: err.message, detail: `Error: ${err.message}` };
        }
        run.results.push(res);
    }
    run.finishedAt = new Date().toISOString();
    run.summary = summarize(run.results);
    saveRun(run);
    return run;
}

function summarize(results) {
    const ok = results.filter((r) => !r.error);
    const avg = (k) => { const v = ok.map((r) => r[k]).filter((x) => typeof x === 'number'); return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null; };
    const energy = ok.map((r) => r.energyJ).filter((x) => typeof x === 'number');
    const toks = ok.filter((r) => typeof r.energyJ === 'number').reduce((a, r) => a + (r.completionTokens || 0), 0);
    const totalJ = energy.reduce((a, b) => a + b, 0);
    return {
        passed: results.filter((r) => r.pass).length, total: results.length, errors: results.length - ok.length,
        avgTokPerSec: avg('tokPerSec'), avgTtftMs: avg('ttftMs'),
        avgW: avg('avgW'),
        energyJ: energy.length ? Math.round(totalJ) : null,
        avgJPerAnswer: energy.length ? Math.round(totalJ / energy.length) : null,
        tokPerJ: totalJ > 0 && toks ? Math.round((toks / totalJ) * 100) / 100 : null,
    };
}

function jobState() { return job ? { ...job, cancel: undefined } : null; }

function startJob(kind, fn) {
    if (job && job.status === 'running') throw Object.assign(new Error('A QA job is already running — wait for it to finish.'), { status: 409 });
    job = { id: newId(), kind, status: 'running', startedAt: new Date().toISOString(), step: 'starting…', log: [], runIds: [], error: null };
    const progress = (msg) => { job.step = msg; job.log.push(`${new Date().toLocaleTimeString()} ${msg}`); if (job.log.length > 200) job.log.shift(); };
    fn(progress).then(() => { job.status = 'done'; job.step = 'finished'; progress('Finished'); })
        .catch((err) => { job.status = 'error'; job.error = err.message; progress(`Error: ${err.message}`); });
    return jobState();
}

/** Run the suite against an already-loaded instance (or load the model with defaults). */
function startRun({ model, testIds, loadIfNeeded }) {
    return startJob('run', async (progress) => {
        const models = await lm.listModels();
        const m = models.find((x) => x.key === model);
        if (!m) throw new Error(`Model "${model}" not found in LM Studio`);
        let inst = (m.loaded_instances || [])[0];
        if (!inst) {
            if (!loadIfNeeded) throw new Error('Model is not loaded. Load it first in the control panel.');
            progress(`Loading ${model} with default settings…`);
            const r = await lm.loadModel({ model });
            inst = { id: r.instance_id, config: r.load_config || null };
        }
        const run = await runSuite({ model, instanceId: inst.id, loadConfig: inst.config, testIds, onProgress: progress });
        job.runIds.push(run.id);
    });
}

/**
 * A/B: for each variant, unload the model, reload it with that variant's
 * settings, run the suite. Restores the original settings at the end.
 */
function startAB({ model, variants, testIds }) {
    return startJob('ab', async (progress) => {
        const models = await lm.listModels();
        const m = models.find((x) => x.key === model);
        if (!m) throw new Error(`Model "${model}" not found in LM Studio`);
        const original = (m.loaded_instances || [])[0];
        try {
            for (const v of variants) {
                progress(`[${v.label}] unloading…`);
                await lm.unloadAllOf(model);
                progress(`[${v.label}] loading with ${JSON.stringify(v.config)}…`);
                const r = await lm.loadModel({ model, ...v.config });
                const run = await runSuite({ model, instanceId: r.instance_id, label: v.label, loadConfig: r.load_config || v.config, testIds, onProgress: progress });
                job.runIds.push(run.id);
            }
        } finally {
            try {
                await lm.unloadAllOf(model);
                if (original) {
                    progress('Restoring original settings…');
                    const c = original.config || {};
                    await lm.loadModel({ model, context_length: c.context_length, flash_attention: c.flash_attention, offload_kv_cache_to_gpu: c.offload_kv_cache_to_gpu, eval_batch_size: c.eval_batch_size });
                }
            } catch (err) { progress(`Could not restore original settings: ${err.message}`); }
        }
    });
}

module.exports = { TESTS, listTests, readResults, deleteRun, startRun, startAB, jobState, summarize, _haystack: haystack, _extractJson: extractJson };
