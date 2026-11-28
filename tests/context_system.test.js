const { describe, it } = require('node:test');
const assert = require('assert');
const lp = require('../Node Interface/logParser.js');
const sys = require('../Node Interface/systemMonitor.js');
const rag = require('../tools/bionic-rag/bionic-rag.js');

const LOG = [
    "[2026-11-06 00:21:50][DEBUG] 0.0 I srv    load_model: loading model 'C:\\m\\Model-A.gguf'",
    "[2026-11-06 00:22:49][DEBUG] 0.5 I srv    load_model: initializing, n_slots = 4, n_ctx_slot = 16384, kv_unified = 'true'",
    '[2026-11-06 00:22:49][DEBUG] 0.5 I srv  server_run_i: model loaded',
    '[2026-11-06 00:22:50][INFO][model-a] Running chat completion on conversation with 12 messages.',
    '[2026-11-06 00:22:50][DEBUG] 0.6 I slot get_availabl: id  0 | task -1 | selected slot by LCP similarity, f_sim_best = 0.98 (> 0.10 thold), f_keep = 0.95',
    '[2026-11-06 00:22:50][DEBUG] 0.6 I slot launch_slot_: id  0 | task 7 | processing task, is_child = 0',
    '[2026-11-06 00:23:06][DEBUG] 1.1 I slot print_timing: id  0 | task 7 | prompt eval time =   1000.00 ms /  1000 tokens (    1.00 ms per token,   1000.00 tokens per second)',
    '1.1 I slot print_timing: id  0 | task 7 |        eval time =    2000.00 ms /   100 tokens (   20.00 ms per token,    50.00 tokens per second)',
    '[2026-11-06 00:23:06][DEBUG] 1.1 I slot      release: id  0 | task 7 | stop processing: n_tokens = 14100, truncated = 0',
].join('\n');

describe('Context-window metrics', () => {
    it('captures n_tokens, n_ctx, cache keep and message count per task', () => {
        const { tasks } = lp.parseTextToData(LOG);
        assert.strictEqual(tasks.length, 1);
        const t = tasks[0];
        assert.strictEqual(t.ctxTokens, 14100);
        assert.strictEqual(t.ctxLimit, 16384);
        assert.strictEqual(t.cacheKeep, 0.95);
        assert.strictEqual(t.messages, 12);
    });

    it('computes fill % and prompt-cache reuse', () => {
        const { tasks } = lp.parseTextToData(LOG);
        const c = lp.taskContext(tasks[0]);
        assert.ok(Math.abs(c.pct - 14100 / 16384) < 1e-9);
        // prompt total = 14100 - 100 = 14000; evaluated 1000 -> ~92.9% reused
        assert.ok(Math.abs(c.reusedPct - (1 - 1000 / 14000)) < 1e-9);
    });

    it('aggregates a context summary with nearLimit and timeline', () => {
        const data = lp.aggregate(lp.parseTextToData(LOG), 1);
        assert.strictEqual(data.context.samples, 1);
        assert.strictEqual(data.context.nearLimit, 1); // 86% >= 80%
        assert.strictEqual(data.context.timeline.length, 1);
        assert.strictEqual(data.models[0].context.limit, 16384);
    });

    it('handles tasks without context info', () => {
        const s = lp.summarizeContext([]);
        assert.strictEqual(s.samples, 0);
        assert.strictEqual(s.peakPct, null);
    });

    it('live parser reports ctxTokens and ctxLimit', () => {
        const state = lp.createLiveParserState();
        const { samples } = lp.parseLiveLines(LOG.split('\n'), state);
        assert.strictEqual(samples.length, 1);
        assert.strictEqual(samples[0].ctxTokens, 14100);
        assert.strictEqual(samples[0].ctxLimit, 16384);
    });
});

describe('System monitor', () => {
    it('returns CPU, RAM and process info', async () => {
        const info = await sys.getSystemInfo();
        assert.ok(info.ram.totalMb > 0);
        assert.ok(info.ram.pct >= 0 && info.ram.pct <= 100);
        assert.ok(info.cpu.pct === null || (info.cpu.pct >= 0 && info.cpu.pct <= 100));
        assert.ok(Array.isArray(info.llm.processes));
        assert.ok(Array.isArray(info.history));
        sys._stop();
    });
});

describe('bionic-rag helpers', () => {
    it('chunks files with line ranges and overlap', () => {
        const text = Array.from({ length: 100 }, (_, i) => `line ${i + 1}`).join('\n');
        const chunks = rag.chunkFile('a.js', text);
        assert.strictEqual(chunks[0].start, 1);
        assert.strictEqual(chunks[0].end, 40);
        assert.ok(chunks[1].start < chunks[0].end); // overlap
        assert.strictEqual(chunks[chunks.length - 1].end, 100);
    });

    it('ranks the matching chunk first with BM25 and splits camelCase', () => {
        const docs = [
            { file: 'a.js', text: 'function renderChart() {}' },
            { file: 'b.js', text: 'function parseLogLine(line) { return tokensPerSecond }' },
        ];
        const scores = rag.bm25Scores(docs, 'tokens per second parse');
        assert.ok(scores[1] > scores[0]);
        assert.ok(rag.tokenize('parseLogLine').includes('log'));
    });
});
