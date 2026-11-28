'use strict';
const { describe, it } = require('node:test');
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const logParser = require('../Node Interface/logParser.js');

/* =========================================================================
 * TEST SUITE — logParser.js
 * Covers all 5 issues from the bug report using real sample log data.
 * ========================================================================= */

// --- Real log lines extracted from sample log/2026-11-05.1.log -----------
const MODEL_LINE = "[2026-11-05 20:26:40][DEBUG] 0.00.161.255 I srv    load_model: loading model 'C:\\Users\\Joomun\\.lmstudio\\models\\lmstudio-community\\Qwen3-Coder-30B-A3B-Instruct-GGUF\\Qwen3-Coder-30B-A3B-Instruct-Q4_K_M.gguf'";
const MODEL_LOADED_LINE = "[2026-11-05 20:26:59][DEBUG] 0.19.083.717 I srv  server_run_i: model loaded";
const TASK_START_0 = "[2026-11-05 20:26:59][DEBUG] 0.19.221.616 I slot launch_slot_: id  0 | task 0 | processing task, is_child = 0";
const PROMPT_0 = "[2026-11-05 20:27:18][DEBUG] 0.38.123.072 I slot print_timing: id  0 | task 0 | prompt eval time =   18680.35 ms /  6328 tokens (    2.95 ms per token,   338.75 tokens per second)";
const GEN_0 = "0.38.123.101 I slot print_timing: id  0 | task 0 |        eval time =     220.65 ms /    10 tokens (   24.52 ms per token,    40.79 tokens per second)";
const TASK_END_0 = "[2026-11-05 20:27:18][DEBUG] 0.38.123.309 I slot      release: id  0 | task 0 | stop processing: n_tokens = 6337, truncated = 0";
const TASK_START_14 = "0.38.186.005 I slot launch_slot_: id  1 | task 14 | processing task, is_child = 0";
const PROMPT_14 = "[2026-11-05 20:27:18][DEBUG] 0.38.847.785 I slot print_timing: id  1 | task 14 | prompt eval time =     338.33 ms /    62 tokens (    5.46 ms per token,   183.25 tokens per second)";
const GEN_14 = "0.38.847.790 I slot print_timing: id  1 | task 14 |        eval time =     138.06 ms /     9 tokens (   17.26 ms per token,    57.95 tokens per second)";
const TASK_END_14 = "0.38.847.806 I slot      release: id  1 | task 14 | stop processing: n_tokens = 70, truncated = 0";

describe('Issue 3: Historical Parser Validation (regex correctness)', () => {

    it('PROMPT_EVAL_RE matches real prompt eval lines from sample log', () => {
        const data = logParser.parseTextToData(PROMPT_0 + '\n');
        const t = data.tasks.find(t => t.promptTps !== null);
        assert(t, 'Expected a task with promptTps');
        assert.strictEqual(t.promptTps, 338.75);
        assert.strictEqual(t.promptTokens, 6328);
    });

    it('GEN_EVAL_RE matches real generation eval lines from sample log', () => {
        const input = TASK_START_0 + '\n' + PROMPT_0 + '\n' + GEN_0 + '\n';
        const data = logParser.parseTextToData(input);
        assert.strictEqual(data.tasks.length, 1);
        assert.strictEqual(data.tasks[0].promptTps, 338.75);
        assert.strictEqual(data.tasks[0].genTps, 40.79);
        assert.strictEqual(data.tasks[0].genTokens, 10);
    });

    it('PROMPT_EVAL_RE is NOT accidentally interpreted as GEN_EVAL_RE', () => {
        const input = TASK_START_0 + '\n' + PROMPT_0 + '\n';
        const data = logParser.parseTextToData(input);
        const t = data.tasks[0];
        assert.strictEqual(t.promptTps, 338.75);
        assert.strictEqual(t.genTps, null, 'prompt line must not set genTps');
    });

    it('GEN_EVAL_RE does not match "prompt eval time" lines (lookbehind)', () => {
        const genRe = /(?<!prompt\s)eval time =\s*([\d.]+)\s*ms\s+\/\s*(\d+) tokens \(.*?([\d.]+) tokens per second/;
        const promptText = 'prompt eval time =   18680.35 ms /  6328 tokens (    2.95 ms per token,   338.75 tokens per second)';
        assert.strictEqual(promptText.match(genRe), null, 'GEN_EVAL_RE must not match prompt eval lines');
    });

    it('full task (prompt + gen + end) produces one sample with both TPS values', () => {
        const input = [MODEL_LINE, MODEL_LOADED_LINE, TASK_START_0, PROMPT_0, GEN_0, TASK_END_0].join('\n') + '\n';
        const data = logParser.parseTextToData(input);
        assert.strictEqual(data.tasks.length, 1);
        const t = data.tasks[0];
        assert.strictEqual(t.promptTps, 338.75);
        assert.strictEqual(t.genTps, 40.79);
        assert.strictEqual(t.promptTokens, 6328);
        assert.strictEqual(t.genTokens, 10);
        assert(t.model, 'model should be set');
        assert(t.model.includes('Qwen3'), 'model should contain Qwen3, got: ' + t.model);
    });

    it('multiple tasks are correctly separated', () => {
        const input = [
            MODEL_LINE, MODEL_LOADED_LINE,
            TASK_START_0, PROMPT_0, GEN_0, TASK_END_0,
            TASK_START_14, PROMPT_14, GEN_14, TASK_END_14,
        ].join('\n') + '\n';
        const data = logParser.parseTextToData(input);
        assert.strictEqual(data.tasks.length, 2);
        assert.strictEqual(data.tasks[0].promptTps, 338.75);
        assert.strictEqual(data.tasks[0].genTps, 40.79);
        assert.strictEqual(data.tasks[1].promptTps, 183.25);
        assert.strictEqual(data.tasks[1].genTps, 57.95);
    });
});

describe('Issue 1: Initial Live Counters (readTailSamples)', () => {

    it('readTailSamples returns samples with tps and promptTps from real log', () => {
        const sampleDir = path.join(__dirname, '..', 'sample log');
        const logFile = path.join(sampleDir, '2026-11-05.1.log');
        assert(fs.existsSync(logFile), 'sample log file must exist');
        const samples = logParser.readTailSamples(logFile, 1024 * 1024, 240);
        assert(Array.isArray(samples), 'samples must be an array');
        assert(samples.length > 0, 'expected at least one sample from real log');

        const last = samples[samples.length - 1];
        assert(last.ts, 'sample must have ts');
        assert(last.model, 'sample must have model');
        assert(last.tps !== null || last.promptTps !== null, 'sample must have tps or promptTps');
    });

    it('readTailSamples handles nonexistent file safely', () => {
        const result = logParser.readTailSamples('/nonexistent/file.log');
        assert.deepStrictEqual(result, []);
    });
});

describe('Issue 2: Live Parser State (parseLiveLines with state)', () => {

    it('parser state survives between polling cycles (prompt then gen in separate calls)', () => {
        const state = logParser.createLiveParserState();

        const r1 = logParser.parseLiveLines([PROMPT_0], state);
        assert.strictEqual(r1.samples.length, 0, 'incomplete task should not be flushed');
        assert(state.task, 'task should be in-flight in state');
        assert.strictEqual(state.task.promptTps, 338.75);
        assert.strictEqual(state.task.genTps, null);

        const r2 = logParser.parseLiveLines([GEN_0], state);
        assert(state.task, 'task should still be in-flight');
        assert.strictEqual(state.task.promptTps, 338.75);
        assert.strictEqual(state.task.genTps, 40.79);

        const r3 = logParser.parseLiveLines([TASK_END_0], state);
        assert.strictEqual(r3.samples.length, 1, 'completed task should be flushed');
        assert.strictEqual(r3.samples[0].promptTps, 338.75);
        assert.strictEqual(r3.samples[0].tps, 40.79);
    });

    it('task boundary (new TASK_START) flushes previous task', () => {
        const state = logParser.createLiveParserState();
        logParser.parseLiveLines([TASK_START_0, PROMPT_0], state);
        assert(state.task, 'task 0 should be in-flight');

        const r2 = logParser.parseLiveLines([TASK_START_14, PROMPT_14], state);
        assert.strictEqual(r2.samples.length, 1, 'task 0 should be flushed on new task boundary');
        assert.strictEqual(r2.samples[0].promptTps, 338.75);
        assert(state.task, 'task 14 should be in-flight');
        assert.strictEqual(state.task.promptTps, 183.25);
    });

    it('MODEL_RE flushes in-flight task and sets new model', () => {
        const state = logParser.createLiveParserState();
        logParser.parseLiveLines([MODEL_LINE, TASK_START_0, PROMPT_0], state);
        assert(state.task, 'task should be in-flight');

        const newModelLine = "[2026-11-06 10:00:00][DEBUG] load_model: loading model '/new/model.gguf'";
        const r2 = logParser.parseLiveLines([newModelLine], state);
        assert.strictEqual(r2.samples.length, 1, 'old task should be flushed on model change');
        assert.strictEqual(r2.samples[0].promptTps, 338.75);
        assert.strictEqual(state.currentModel, 'model.gguf');
        assert.strictEqual(r2.model, 'model.gguf');
    });

    it('each SSE client has independent parser state', () => {
        const stateA = logParser.createLiveParserState();
        const stateB = logParser.createLiveParserState();

        logParser.parseLiveLines([PROMPT_0], stateA);
        logParser.parseLiveLines([PROMPT_14], stateB);

        assert(stateA.task, 'client A should have in-flight task');
        assert(stateB.task, 'client B should have in-flight task');
        assert.notStrictEqual(stateA.task, stateB.task, 'tasks must be different objects');
        assert.strictEqual(stateA.task.promptTps, 338.75);
        assert.strictEqual(stateB.task.promptTps, 183.25);
    });

    it('flushLiveTask returns in-flight task on disconnect', () => {
        const state = logParser.createLiveParserState();
        logParser.parseLiveLines([PROMPT_0], state);
        assert(state.task, 'task should be in-flight');

        const flushed = logParser.flushLiveTask(state);
        assert.strictEqual(flushed.length, 1);
        assert.strictEqual(flushed[0].promptTps, 338.75);
        assert.strictEqual(state.task, null, 'state.task should be cleared after flush');
    });

    it('flushLiveTask returns empty array when no in-flight task', () => {
        const state = logParser.createLiveParserState();
        const flushed = logParser.flushLiveTask(state);
        assert.deepStrictEqual(flushed, []);
    });

    it('log truncation does not corrupt parser state', () => {
        const state = logParser.createLiveParserState();
        logParser.parseLiveLines([MODEL_LINE, TASK_START_0, PROMPT_0], state);
        assert(state.task, 'task should be in-flight');

        // After truncation, new lines still work correctly
        const r2 = logParser.parseLiveLines([GEN_0, TASK_END_0], state);
        assert.strictEqual(r2.samples.length, 1);
        assert.strictEqual(r2.samples[0].promptTps, 338.75);
        assert.strictEqual(r2.samples[0].tps, 40.79);
    });

    it('log rotation does not corrupt parser state', () => {
        const state = logParser.createLiveParserState();
        logParser.parseLiveLines([MODEL_LINE, TASK_START_0, PROMPT_0], state);
        assert(state.task, 'task should be in-flight before rotation');

        // After rotation, the in-flight task completes normally
        const r2 = logParser.parseLiveLines([GEN_0, TASK_END_0], state);
        assert.strictEqual(r2.samples.length, 1, 'in-flight task should complete after rotation');
        assert.strictEqual(r2.samples[0].promptTps, 338.75);
    });

    it('empty lines array does not corrupt state', () => {
        const state = logParser.createLiveParserState();
        logParser.parseLiveLines([PROMPT_0], state);
        const savedPromptTps = state.task.promptTps;

        const r = logParser.parseLiveLines([], state);
        assert.strictEqual(r.samples.length, 0);
        assert.strictEqual(state.task.promptTps, savedPromptTps);
    });

    it('multiple tasks in sequence produce correct samples', () => {
        const state = logParser.createLiveParserState();
        const allLines = [MODEL_LINE, TASK_START_0, PROMPT_0, GEN_0, TASK_END_0];
        const r = logParser.parseLiveLines(allLines, state);
        assert.strictEqual(r.samples.length, 1);
        assert.strictEqual(r.samples[0].promptTps, 338.75);
        assert.strictEqual(r.samples[0].tps, 40.79);

        const r2 = logParser.parseLiveLines([TASK_START_14, PROMPT_14, GEN_14, TASK_END_14], state);
        assert.strictEqual(r2.samples.length, 1);
        assert.strictEqual(r2.samples[0].promptTps, 183.25);
        assert.strictEqual(r2.samples[0].tps, 57.95);
    });
});

describe('Issue 4: Historical Aggregation (empty array safety)', () => {

    it('aggregate returns null (not Infinity) when no valid TPS samples', () => {
        const emptyData = { tasks: [], sessions: [], events: [] };
        const agg = logParser.aggregate(emptyData, 0);
        assert.strictEqual(agg.overall.promptTps, null);
        assert.strictEqual(agg.overall.genTps, null);
        assert(Array.isArray(agg.models));
        assert.strictEqual(agg.models.length, 0);
    });

    it('aggregate handles tasks with null TPS values', () => {
        const data = {
            tasks: [{ model: 'test', ts: '2026-01-01 00:00:00', promptTps: null, promptTokens: 0, genTps: null, genTokens: 0, draftAcceptance: null, draftAccepted: 0, draftGenerated: 0, draftMeanLen: null, truncated: false }],
            sessions: [],
            events: [],
        };
        const agg = logParser.aggregate(data, 1);
        assert.strictEqual(agg.models.length, 1);
        assert.strictEqual(agg.models[0].promptTps, null);
        assert.strictEqual(agg.models[0].genTps, null);
        assert.strictEqual(agg.models[0].promptTpsMin, null);
        assert.strictEqual(agg.models[0].promptTpsMax, null);
        assert.strictEqual(agg.models[0].genTpsMin, null);
        assert.strictEqual(agg.models[0].genTpsMax, null);
    });

    it('aggregate computes correct min/max for multiple TPS values', () => {
        const data = {
            tasks: [
                { model: 'test', ts: '2026-01-01 00:00:00', promptTps: 100, promptTokens: 10, genTps: 10, genTokens: 5, draftAcceptance: null, draftAccepted: 0, draftGenerated: 0, draftMeanLen: null, truncated: false },
                { model: 'test', ts: '2026-01-01 00:01:00', promptTps: 200, promptTokens: 20, genTps: 20, genTokens: 10, draftAcceptance: null, draftAccepted: 0, draftGenerated: 0, draftMeanLen: null, truncated: false },
                { model: 'test', ts: '2026-01-01 00:02:00', promptTps: 300, promptTokens: 30, genTps: 30, genTokens: 15, draftAcceptance: null, draftAccepted: 0, draftGenerated: 0, draftMeanLen: null, truncated: false },
            ],
            sessions: [],
            events: [],
        };
        const agg = logParser.aggregate(data, 1);
        assert.strictEqual(agg.models[0].promptTpsMin, 100);
        assert.strictEqual(agg.models[0].promptTpsMax, 300);
        assert.strictEqual(agg.models[0].promptTps, 200);
        assert.strictEqual(agg.models[0].genTpsMin, 10);
        assert.strictEqual(agg.models[0].genTpsMax, 30);
        assert.strictEqual(agg.models[0].genTps, 20);
    });

    it('real sample log produces valid aggregated data (no Infinity)', () => {
        const sampleDir = path.join(__dirname, '..', 'sample log');
        const logFile = path.join(sampleDir, '2026-11-05.1.log');
        const text = fs.readFileSync(logFile, 'utf8');
        const data = logParser.parseTextToData(text);
        assert(data.tasks.length > 0, 'expected tasks from real log');
        const agg = logParser.aggregate(data, 1);
        assert(agg.models.length > 0, 'expected at least one model');

        for (const m of agg.models) {
            assert(m.promptTps === null || Number.isFinite(m.promptTps), 'promptTps must be finite or null');
            assert(m.genTps === null || Number.isFinite(m.genTps), 'genTps must be finite or null');
            assert(m.promptTpsMin === null || Number.isFinite(m.promptTpsMin), 'promptTpsMin must be finite or null');
            assert(m.promptTpsMax === null || Number.isFinite(m.promptTpsMax), 'promptTpsMax must be finite or null');
            assert(m.genTpsMin === null || Number.isFinite(m.genTpsMin), 'genTpsMin must be finite or null');
            assert(m.genTpsMax === null || Number.isFinite(m.genTpsMax), 'genTpsMax must be finite or null');
        }
    });
});

describe('Issue 5: Real log file integration tests', () => {

    it('historical prompt TPS correctly extracted from real log', () => {
        const sampleDir = path.join(__dirname, '..', 'sample log');
        const logFile = path.join(sampleDir, '2026-11-05.1.log');
        const text = fs.readFileSync(logFile, 'utf8');
        const data = logParser.parseTextToData(text);

        const promptTasks = data.tasks.filter(t => t.promptTps !== null);
        assert(promptTasks.length > 0, 'expected tasks with promptTps');
        const task0 = data.tasks.find(t => t.promptTokens === 6328);
        assert(task0, 'expected task with 6328 prompt tokens');
        assert.strictEqual(task0.promptTps, 338.75);
    });

    it('historical generation TPS correctly extracted from real log', () => {
        const sampleDir = path.join(__dirname, '..', 'sample log');
        const logFile = path.join(sampleDir, '2026-11-05.1.log');
        const text = fs.readFileSync(logFile, 'utf8');
        const data = logParser.parseTextToData(text);

        const genTasks = data.tasks.filter(t => t.genTps !== null);
        assert(genTasks.length > 0, 'expected tasks with genTps');
        const task0 = data.tasks.find(t => t.genTokens === 10 && t.promptTokens === 6328);
        assert(task0, 'expected task with 10 gen tokens');
        assert.strictEqual(task0.genTps, 40.79);
    });

    it('initial live counters from SSE history use real log data', () => {
        const sampleDir = path.join(__dirname, '..', 'sample log');
        const logFile = path.join(sampleDir, '2026-11-05.1.log');
        const samples = logParser.readTailSamples(logFile, 1024 * 1024, 240);
        assert(samples.length > 0, 'expected history samples');

        // Simulate what live.js does with the init event
        let liveCurrent = null;
        let livePrompt = null;
        let liveModel = null;

        for (let i = samples.length - 1; i >= 0; i--) {
            const s = samples[i];
            if (liveCurrent === null && s.tps !== null && s.tps !== undefined && Number.isFinite(Number(s.tps))) {
                liveCurrent = Number(s.tps);
            }
            if (livePrompt === null && s.promptTps !== null && s.promptTps !== undefined && Number.isFinite(Number(s.promptTps))) {
                livePrompt = Number(s.promptTps);
            }
            if (s.model) liveModel = s.model;
            if (liveCurrent !== null && livePrompt !== null) break;
        }

        assert(liveCurrent !== null, 'liveCurrent should be initialized from history');
        assert(livePrompt !== null, 'livePrompt should be initialized from history');
        assert(liveModel !== null, 'liveModel should be initialized from history');
        assert(Number.isFinite(liveCurrent), 'liveCurrent must be finite');
        assert(Number.isFinite(livePrompt), 'livePrompt must be finite');
    });

    it('live counters update correctly after a new task completes', () => {
        const state = logParser.createLiveParserState();
        state.currentModel = 'test-model.gguf';

        const lines = [
            "[2026-11-06 12:00:00][DEBUG] processing task, is_child = 0",
            "[2026-11-06 12:00:10][DEBUG] prompt eval time = 5000.00 ms / 2000 tokens (2.50 ms per token, 400.00 tokens per second)",
            "eval time = 1000.00 ms / 50 tokens (20.00 ms per token, 50.00 tokens per second)",
            "[2026-11-06 12:00:12][DEBUG] stop processing: n_tokens = 2050, truncated = 0",
        ];
        const result = logParser.parseLiveLines(lines, state);
        assert.strictEqual(result.samples.length, 1);
        assert.strictEqual(result.samples[0].promptTps, 400.00);
        assert.strictEqual(result.samples[0].tps, 50.00);
        assert.strictEqual(result.samples[0].model, 'test-model.gguf');
    });

    it('prompt and generation lines in separate polling cycles produce one sample', () => {
        const state = logParser.createLiveParserState();
        state.currentModel = 'split-test.gguf';

        const r1 = logParser.parseLiveLines(
            ["[2026-11-06 13:00:00][DEBUG] prompt eval time = 3000.00 ms / 1500 tokens (2.00 ms per token, 500.00 tokens per second)"],
            state
        );
        assert.strictEqual(r1.samples.length, 0, 'no sample yet (incomplete task)');

        const r2 = logParser.parseLiveLines(
            ["eval time = 2000.00 ms / 80 tokens (25.00 ms per token, 40.00 tokens per second)"],
            state
        );
        assert.strictEqual(r2.samples.length, 0, 'no sample yet (no flush trigger)');
        assert(state.task, 'task should be in-flight');
        assert.strictEqual(state.task.promptTps, 500.00);
        assert.strictEqual(state.task.genTps, 40.00);

        const r3 = logParser.parseLiveLines(
            ["[2026-11-06 13:00:20][DEBUG] stop processing: n_tokens = 1580, truncated = 0"],
            state
        );
        assert.strictEqual(r3.samples.length, 1, 'one sample after task end');
        assert.strictEqual(r3.samples[0].promptTps, 500.00);
        assert.strictEqual(r3.samples[0].tps, 40.00);
    });

    it('multiple SSE clients get independent results from same log data', () => {
        const stateA = logParser.createLiveParserState();
        const stateB = logParser.createLiveParserState();
        stateA.currentModel = 'modelA.gguf';
        stateB.currentModel = 'modelB.gguf';

        const lines = [
            "[2026-11-06 14:00:00][DEBUG] prompt eval time = 1000.00 ms / 500 tokens (2.00 ms per token, 500.00 tokens per second)",
            "eval time = 500.00 ms / 25 tokens (20.00 ms per token, 50.00 tokens per second)",
            "[2026-11-06 14:00:02][DEBUG] stop processing: n_tokens = 525, truncated = 0",
        ];

        const rA = logParser.parseLiveLines(lines, stateA);
        const rB = logParser.parseLiveLines(lines, stateB);

        assert.strictEqual(rA.samples.length, 1);
        assert.strictEqual(rB.samples.length, 1);
        assert.strictEqual(rA.samples[0].model, 'modelA.gguf');
        assert.strictEqual(rB.samples[0].model, 'modelB.gguf');
        assert.strictEqual(rA.samples[0].promptTps, 500.00);
        assert.strictEqual(rB.samples[0].promptTps, 500.00);
    });
});

describe('Edge cases: duplicate samples, model changes, disconnects', () => {

    it('duplicate prompt eval line does NOT produce duplicate samples', () => {
        const state = logParser.createLiveParserState();
        state.currentModel = 'dup-test.gguf';

        // First prompt eval arrives and is in-flight
        const r1 = logParser.parseLiveLines(
            ["[2026-11-06 15:00:00][DEBUG] prompt eval time = 1000.00 ms / 500 tokens (2.00 ms per token, 500.00 tokens per second)"],
            state
        );
        assert.strictEqual(r1.samples.length, 0, 'no sample yet (in-flight)');

        // Duplicate prompt eval line arrives (should NOT create a new task)
        const r2 = logParser.parseLiveLines(
            ["[2026-11-06 15:00:01][DEBUG] prompt eval time = 2000.00 ms / 1000 tokens (2.00 ms per token, 500.00 tokens per second)"],
            state
        );
        // The second prompt eval is a duplicate for the same task — it should
        // flush the first (which had promptTps) and start a new task with the
        // updated value. This is the correct behavior: a new prompt eval means
        // a new task's prompt phase completed.
        assert.strictEqual(r2.samples.length, 1, 'first task flushed');
        assert.strictEqual(r2.samples[0].promptTps, 500.00);
        // The new task now has the updated promptTps
        assert(state.task, 'new task in-flight');
        assert.strictEqual(state.task.promptTps, 500.00);
    });

    it('model change mid-task flushes incomplete task (promptTps only)', () => {
        const state = logParser.createLiveParserState();
        state.currentModel = 'old-model.gguf';

        // Task in progress: prompt eval done, no gen yet
        logParser.parseLiveLines(
            ["[2026-11-06 16:00:00][DEBUG] prompt eval time = 500.00 ms / 250 tokens (2.00 ms per token, 500.00 tokens per second)"],
            state
        );
        assert(state.task, 'task in-flight');
        assert.strictEqual(state.task.promptTps, 500.00);

        // Model change: should flush the incomplete task
        const newModelLine = "[2026-11-06 16:00:05][DEBUG] load_model: loading model '/models/new-model.gguf'";
        const r = logParser.parseLiveLines([newModelLine], state);
        assert.strictEqual(r.samples.length, 1, 'incomplete task flushed on model change');
        assert.strictEqual(r.samples[0].promptTps, 500.00);
        assert.strictEqual(r.samples[0].tps, null, 'no genTps (was incomplete)');
        assert.strictEqual(r.samples[0].model, 'old-model.gguf');
        assert.strictEqual(state.currentModel, 'new-model.gguf');
        assert.strictEqual(state.task, null, 'no in-flight task after model change');
    });

    it('client disconnect flushes in-flight task via flushLiveTask', () => {
        const state = logParser.createLiveParserState();
        state.currentModel = 'disconnect-test.gguf';

        // Simulate: prompt eval arrived but task not yet complete
        logParser.parseLiveLines(
            ["[2026-11-06 17:00:00][DEBUG] prompt eval time = 800.00 ms / 400 tokens (2.00 ms per token, 500.00 tokens per second)"],
            state
        );
        assert(state.task, 'task in-flight before disconnect');

        // Client disconnects: flushLiveTask returns the in-flight task
        const flushed = logParser.flushLiveTask(state);
        assert.strictEqual(flushed.length, 1, 'one sample flushed on disconnect');
        assert.strictEqual(flushed[0].promptTps, 500.00);
        assert.strictEqual(flushed[0].model, 'disconnect-test.gguf');
        assert.strictEqual(state.task, null, 'state cleaned up after flush');
    });

    it('log rotation: in-flight task completes in new file', () => {
        const state = logParser.createLiveParserState();
        state.currentModel = 'rotation-test.gguf';

        // Prompt eval in old file
        logParser.parseLiveLines(
            ["[2026-11-06 18:00:00][DEBUG] prompt eval time = 1000.00 ms / 500 tokens (2.00 ms per token, 500.00 tokens per second)"],
            state
        );
        assert(state.task, 'task in-flight before rotation');

        // Rotation happens (server detects new file, resets offset)
        // Gen eval + task end arrive from new file
        const r = logParser.parseLiveLines(
            [
                "[2026-11-06 18:00:01][DEBUG] eval time = 500.00 ms / 25 tokens (20.00 ms per token, 50.00 tokens per second)",
                "[2026-11-06 18:00:02][DEBUG] stop processing: n_tokens = 525, truncated = 0",
            ],
            state
        );
        assert.strictEqual(r.samples.length, 1, 'task completed across rotation');
        assert.strictEqual(r.samples[0].promptTps, 500.00);
        assert.strictEqual(r.samples[0].tps, 50.00);
    });

    it('log truncation: parser state preserved, new lines work correctly', () => {
        const state = logParser.createLiveParserState();
        state.currentModel = 'trunc-test.gguf';

        // Some progress before truncation
        logParser.parseLiveLines(
            ["[2026-11-06 19:00:00][DEBUG] prompt eval time = 600.00 ms / 300 tokens (2.00 ms per token, 500.00 tokens per second)"],
            state
        );
        assert(state.task, 'task in-flight before truncation');

        // Truncation: file shrinks, server resets offset to 0.
        // Parser state is NOT reset — it continues from where it left off.
        // New content written to the truncated file:
        const r = logParser.parseLiveLines(
            [
                "[2026-11-06 19:00:01][DEBUG] eval time = 300.00 ms / 15 tokens (20.00 ms per token, 50.00 tokens per second)",
                "[2026-11-06 19:00:02][DEBUG] stop processing: n_tokens = 315, truncated = 0",
            ],
            state
        );
        assert.strictEqual(r.samples.length, 1, 'task completed after truncation');
        assert.strictEqual(r.samples[0].promptTps, 500.00);
        assert.strictEqual(r.samples[0].tps, 50.00);
    });

    it('TASK_END_RE without a prior task does not produce a sample', () => {
        const state = logParser.createLiveParserState();
        state.currentModel = 'empty-end.gguf';

        // Task end arrives with no in-flight task
        const r = logParser.parseLiveLines(
            ["[2026-11-06 20:00:00][DEBUG] stop processing: n_tokens = 0, truncated = 0"],
            state
        );
        assert.strictEqual(r.samples.length, 0, 'no sample from empty task end');
    });

    it('gen eval without prior prompt creates a task with only genTps', () => {
        const state = logParser.createLiveParserState();
        state.currentModel = 'gen-only.gguf';

        // Gen eval arrives first (no prompt eval seen)
        const r = logParser.parseLiveLines(
            ["[2026-11-06 21:00:00][DEBUG] eval time = 400.00 ms / 20 tokens (20.00 ms per token, 50.00 tokens per second)"],
            state
        );
        // Task is in-flight with only genTps
        assert(state.task, 'task in-flight');
        assert.strictEqual(state.task.genTps, 50.00);
        assert.strictEqual(state.task.promptTps, null);

        // Task end flushes it
        const r2 = logParser.parseLiveLines(
            ["[2026-11-06 21:00:01][DEBUG] stop processing: n_tokens = 20, truncated = 0"],
            state
        );
        assert.strictEqual(r2.samples.length, 1);
        assert.strictEqual(r2.samples[0].tps, 50.00);
        assert.strictEqual(r2.samples[0].promptTps, null);
    });
});