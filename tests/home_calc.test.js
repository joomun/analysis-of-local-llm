const { describe, it } = require('node:test');
const assert = require('assert');
const path = require('path');
const { pathToFileURL } = require('url');

const load = () => import(pathToFileURL(path.join(__dirname, '../src/client/home/calc.js')).href);

describe('Home calculator', () => {
    it('parses model file names', async () => {
        const { parseModelName } = await load();
        const a = parseModelName('Qwen3-Coder-30B-A3B-Instruct-Q4_K_M.gguf');
        assert.deepStrictEqual([a.params, a.active, a.quant, a.moe], [30, 3, 'Q4_K_M', true]);
        const b = parseModelName('Qwen3.8-27B-Q4_K_M.gguf');
        assert.deepStrictEqual([b.params, b.active, b.quant], [27, null, 'Q4_K_M']);
        assert.strictEqual(parseModelName('gpt-oss-20b-MXFP4.gguf').quant, 'MXFP4');
        assert.strictEqual(parseModelName('Bonsai-27B-Q1_0.gguf').quant, 'Q1_0');
        assert.strictEqual(parseModelName('model.gguf').params, null);
    });

    it('estimates weights and KV cache with the standard formulas', async () => {
        const { estimate } = await load();
        // 8B @ 4.89 bpw ≈ 4.55 GiB; KV: 2*32*8*128*8192*2 bytes = 1 GiB
        const r = estimate({ params: 8, active: 8, bpw: 4.89, ctx: 8192, layers: 32, kvHeads: 8, headDim: 128, kvBytes: 2, vramGb: 16, ramGb: 32, gpuBw: 960, ramBw: 80 });
        assert.ok(Math.abs(r.weightsGb - 4.554) < 0.01, r.weightsGb);
        assert.ok(Math.abs(r.kvGb - 1) < 1e-9, r.kvGb);
        assert.strictEqual(r.fitsVram, true);
        assert.strictEqual(r.offloadPct, 100);
        assert.ok(r.genTps > 50 && r.genTps < 150, r.genTps);
    });

    it('flags models that do not fit', async () => {
        const { estimate } = await load();
        const r = estimate({ params: 70, bpw: 4.89, ctx: 32768, layers: 80, kvHeads: 8, headDim: 128, kvBytes: 2, vramGb: 8, ramGb: 16, gpuBw: 272, ramBw: 50 });
        assert.strictEqual(r.fitsTotal, false);
        assert.strictEqual(r.verdict.level, 'crit');
    });
});

describe('Docs route', () => {
    const app = require('../Node Interface/server.js');
    it('serves whitelisted docs only', async () => {
        const server = app.listen(0);
        const port = server.address().port;
        try {
            assert.strictEqual((await fetch(`http://localhost:${port}/docs/README.md`)).status, 200);
            assert.strictEqual((await fetch(`http://localhost:${port}/docs/server.js`)).status, 404);
            assert.strictEqual((await fetch(`http://localhost:${port}/docs/..%2Fserver.js`)).status, 404);
        } finally { server.close(); }
    });
});

describe('Model assessment', () => {
    const machine = { vramGb: 16, ramGb: 48, gpuBw: 960, ramBw: 80 };
    const base = { tasks: 50, genTokens: 10000, errors: 0, warnings: 0, sessions: 1, context: { peakPct: 0.3, nearLimit: 0, cacheReusePct: 0.8 } };

    it('recommends a fast model that fits in VRAM', async () => {
        const { assessModel } = await import(pathToFileURL(path.join(__dirname, '../src/client/home/calc.js')).href);
        const a = assessModel({ ...base, name: 'gpt-oss-20b-MXFP4.gguf', genTps: 120, lastCtx: 32768 }, machine);
        assert.strictEqual(a.archSource, 'preset');
        assert.strictEqual(a.est.fitsVram, true);
        assert.strictEqual(a.verdict.id, 'keep');
    });

    it('does not recommend a slow, error-prone model', async () => {
        const { assessModel } = await import(pathToFileURL(path.join(__dirname, '../src/client/home/calc.js')).href);
        const a = assessModel({ ...base, name: 'Some-70B-Q4_K_M.gguf', genTps: 2, errors: 10, lastCtx: 131072, context: { peakPct: 1, nearLimit: 9 } }, machine);
        assert.strictEqual(a.verdict.id, 'drop');
        assert.ok(a.actions.length > 0);
    });

    it('flags low data and uncertain estimates', async () => {
        const { assessModel } = await import(pathToFileURL(path.join(__dirname, '../src/client/home/calc.js')).href);
        const a = assessModel({ ...base, tasks: 2, name: 'Mystery-27B-Q1_0.gguf', genTps: 80, lastCtx: 131072 }, machine);
        assert.strictEqual(a.lowData, true);
        assert.strictEqual(a.uncertain, true);
    });
});

describe('Download advisor', () => {
    it('picks the best quant that fits VRAM, or flags it does not fit', async () => {
        const { CATALOG, adviseModel } = await import(pathToFileURL(path.join(__dirname, '../src/client/home/calc.js')).href);
        const m16 = { vramGb: 16, ramGb: 48, gpuBw: 960, ramBw: 80 };
        const q8b = adviseModel(CATALOG.find((e) => e.id === 'qwen3-8b'), 32768, m16);
        assert.strictEqual(q8b.fit, 'fits');
        assert.strictEqual(q8b.best.quant, 'Q8_0'); // 8B at Q8 + 32k ctx fits in 16 GB
        const big = adviseModel(CATALOG.find((e) => e.id === 'gpt-oss-120b'), 32768, { vramGb: 8, ramGb: 16, gpuBw: 272, ramBw: 50 });
        assert.strictEqual(big.fit, 'no');
        for (const e of CATALOG) assert.ok(e.download.model || /^https:\/\/huggingface\.co\//.test(e.download.hf), e.id);
    });
});
