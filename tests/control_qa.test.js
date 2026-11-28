const { describe, it, before, after } = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createMock } = require('./helpers/mock-lmstudio');

// Point the app at a fake LM Studio before requiring it.
const mock = createMock();
let app, server, base;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-'));

const post = (url, body, headers = { 'Content-Type': 'application/json', 'X-LLM-Hub': '1' }) =>
    fetch(`${base}${url}`, { method: 'POST', headers, body: JSON.stringify(body) });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitJob() {
    for (let i = 0; i < 100; i++) {
        const { job } = await (await fetch(`${base}/api/qa/job`)).json();
        if (job && job.status !== 'running') return job;
        await wait(100);
    }
    throw new Error('job did not finish');
}

describe('Control panel & QA API (mock LM Studio)', () => {
    before(async () => {
        await new Promise((r) => mock.server.listen(0, r));
        process.env.LMSTUDIO_URL = `http://127.0.0.1:${mock.server.address().port}`;
        process.env.QA_DATA_DIR = tmp;
        app = require('../Node Interface/server.js');
        server = app.listen(0);
        base = `http://127.0.0.1:${server.address().port}`;
    });
    after(() => { server.close(); mock.server.close(); server.closeAllConnections && server.closeAllConnections(); mock.server.closeAllConnections();  });

    it('reports status with models and loaded instances', async () => {
        const s = await (await fetch(`${base}/api/lms/status`)).json();
        assert.strictEqual(s.reachable, true);
        assert.ok(s.models.some((m) => m.key === 'openai/gpt-oss-20b' && m.loaded_instances.length === 1));
    });

    it('rejects mutating calls without the X-LLM-Hub header', async () => {
        const r = await post('/api/lms/load', { model: 'openai/gpt-oss-20b' }, { 'Content-Type': 'application/json' });
        assert.strictEqual(r.status, 400);
    });

    it('validates model and settings', async () => {
        assert.strictEqual((await post('/api/lms/load', { model: 'nope' })).status, 404);
        assert.strictEqual((await post('/api/lms/load', { model: 'openai/gpt-oss-20b', context_length: 12 })).status, 400);
    });

    it('reloads a model with new settings (unload, then load)', async () => {
        const r = await post('/api/lms/load', { model: 'openai/gpt-oss-20b', context_length: 32768, flash_attention: true });
        assert.strictEqual(r.status, 200);
        const j = await r.json();
        assert.strictEqual(j.previous[0].config.context_length, 131072);
        assert.strictEqual(j.now[0].config.context_length, 32768);
        const urls = mock.calls.map((c) => c.url);
        assert.ok(urls.lastIndexOf('/api/v1/models/unload') < urls.lastIndexOf('/api/v1/models/load'));
    });

    it('runs the QA suite and stores results', async () => {
        const r = await post('/api/qa/run', { model: 'openai/gpt-oss-20b', tests: ['json', 'tool', 'math', 'instructions', 'code-trace', 'bug', 'needle-4k'] });
        assert.strictEqual(r.status, 200);
        const job = await waitJob();
        assert.strictEqual(job.status, 'done');
        const { runs } = await (await fetch(`${base}/api/qa/results`)).json();
        const run = runs.find((x) => x.id === job.runIds[0]);
        assert.strictEqual(run.summary.passed, 7, JSON.stringify(run.results.filter((t) => !t.pass)));
    });

    it('runs an A/B experiment and restores the original settings', async () => {
        const r = await post('/api/qa/ab', { model: 'openai/gpt-oss-20b', tests: ['math'], variants: [{ label: 'A', context_length: 16384 }, { label: 'B', context_length: 65536 }] });
        assert.strictEqual(r.status, 200);
        const job = await waitJob();
        assert.strictEqual(job.status, 'done');
        assert.strictEqual(job.runIds.length, 2);
        const s = await (await fetch(`${base}/api/lms/status`)).json();
        const inst = s.models.find((m) => m.key === 'openai/gpt-oss-20b').loaded_instances[0];
        assert.strictEqual(inst.config.context_length, 32768); // restored to what it was before the A/B
    });

    it('starts a download and reports status; validates input', async () => {
        assert.strictEqual((await post('/api/lms/download', { model: 'rm -rf /' })).status, 400);
        assert.strictEqual((await post('/api/lms/download', { model: 'openai/gpt-oss-20b', quantization: 'Q4_K_M' })).status, 400); // quant only with HF links
        const ok = await (await post('/api/lms/download', { model: 'openai/gpt-oss-20b' })).json();
        assert.strictEqual(ok.status, 'already_downloaded');
        const r = await (await post('/api/lms/download', { model: 'https://huggingface.co/lmstudio-community/Qwen3-8B-GGUF', quantization: 'Q4_K_M' })).json();
        assert.strictEqual(r.status, 'downloading');
        const st = await (await fetch(`${base}/api/lms/download/${r.job_id}`)).json();
        assert.ok(['downloading', 'completed'].includes(st.status));
        assert.strictEqual((await fetch(`${base}/api/lms/download/..%2F..%2Fx`)).status, 400);
    });

    it('reports setup status for the checklist', async () => {
        const s = await (await fetch(`${base}/api/setup-status`)).json();
        assert.strictEqual(s.lms.reachable, true);
        assert.ok(Array.isArray(s.embedding.available) && s.embedding.available.length === 1);
        assert.ok(s.qa.runs >= 1);
        assert.ok('found' in s.logs);
    });

    it('refuses a second job while one is running', async () => {
        await post('/api/qa/run', { model: 'openai/gpt-oss-20b', tests: ['needle-4k'] });
        const r = await post('/api/qa/run', { model: 'openai/gpt-oss-20b', tests: ['math'] });
        assert.strictEqual(r.status, 409);
        await waitJob();
    });
});

describe('QA checks (unit)', () => {
    const qa = require('../Node Interface/qa.js');
    const run = (id, r) => qa.TESTS.find((t) => t.id === id).check({ content: '', reasoning: '', toolCalls: [], ...r });
    it('detects bad JSON, wrong math and extra lines', () => {
        assert.strictEqual(run('json', { content: 'Sure! Here you go' }).pass, false);
        assert.strictEqual(run('json', { content: '```json\n{"name":"A","years":2,"skills":["a","b","c"]}\n```' }).pass, true);
        assert.strictEqual(run('math', { content: '391' }).pass, false);
        assert.strictEqual(run('instructions', { content: 'Here are three:\n- a\n- b\n- c' }).pass, false);
        assert.strictEqual(run('tool', { content: 'It is sunny' }).pass, false);
        assert.strictEqual(run('math', { content: '<think>17*23=391, +4</think>395' }).pass, true);
    });
});
