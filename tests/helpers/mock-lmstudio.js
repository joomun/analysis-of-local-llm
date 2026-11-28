// Minimal fake of LM Studio's REST + OpenAI-compatible API for tests and demos.
//   node tests/helpers/mock-lmstudio.js [port]
const http = require('http');

function createMock() {
    const models = [
        { type: 'llm', publisher: 'openai', key: 'openai/gpt-oss-20b', display_name: 'gpt-oss 20B', quantization: { name: 'MXFP4', bits_per_weight: 4.25 }, size_bytes: 12.1e9, params_string: '20B', max_context_length: 131072, format: 'gguf', capabilities: { vision: false, trained_for_tool_use: true }, loaded_instances: [{ id: 'openai/gpt-oss-20b', config: { context_length: 131072, eval_batch_size: 512, parallel: 4, flash_attention: true, offload_kv_cache_to_gpu: true } }] },
        { type: 'llm', publisher: 'qwen', key: 'qwen/qwen3-coder-30b', display_name: 'Qwen3 Coder 30B', quantization: { name: 'Q4_K_M', bits_per_weight: 4.89 }, size_bytes: 18.6e9, params_string: '30B', max_context_length: 262144, format: 'gguf', capabilities: { vision: false, trained_for_tool_use: true }, loaded_instances: [] },
        { type: 'embedding', publisher: 'nomic', key: 'text-embedding-nomic-embed-text-v1.5', display_name: 'Nomic Embed', quantization: { name: 'F16', bits_per_weight: 16 }, size_bytes: 2.7e8, params_string: null, max_context_length: 2048, format: 'gguf', loaded_instances: [] },
    ];
    const calls = [];
    const downloads = new Map();

    function answer(messages, tools) {
        const text = messages.map((m) => m.content || '').join('\n');
        if (tools && /weather/i.test(text)) return { tool: { name: 'get_weather', arguments: '{"city":"Port Louis","unit":"celsius"}' } };
        if (/JSON object/.test(text)) return { content: '{"name":"Ana","years":5,"skills":["testing","automation","triage"]}' };
        if (/17 \* 23/.test(text)) return { content: '395' };
        if (/benefits of unit testing/.test(text)) return { content: '- Catches bugs early\n- Documents behaviour\n- Makes refactoring safer' };
        if (/JavaScript print/.test(text)) return { content: '18' };
        if (/line number/.test(text)) return { content: '3' };
        const code = text.match(/release code is ([A-Z]+-\d+)/);
        if (code) return { content: code[1] };
        return { content: 'OK' };
    }

    const server = http.createServer((req, res) => {
        let body = '';
        req.on('data', (d) => { body += d; });
        req.on('end', () => {
            const json = body ? JSON.parse(body) : {};
            calls.push({ method: req.method, url: req.url, body: json });
            const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
            if (req.method === 'GET' && req.url === '/api/v1/models') return send(200, { models });
            if (req.method === 'POST' && req.url === '/api/v1/models/load') {
                const m = models.find((x) => x.key === json.model);
                if (!m) return send(404, { error: { message: 'model not found' } });
                const config = { context_length: json.context_length || 4096, eval_batch_size: 512, parallel: 4, flash_attention: json.flash_attention ?? true, offload_kv_cache_to_gpu: json.offload_kv_cache_to_gpu ?? true };
                m.loaded_instances = [{ id: m.key, config }];
                return send(200, { type: 'llm', instance_id: m.key, load_time_seconds: 1.2, status: 'loaded', load_config: config });
            }
            if (req.method === 'POST' && req.url === '/api/v1/models/unload') {
                for (const m of models) m.loaded_instances = m.loaded_instances.filter((i) => i.id !== json.instance_id);
                return send(200, { instance_id: json.instance_id });
            }
            if (req.method === 'POST' && req.url === '/api/v1/models/download') {
                if (/gpt-oss-20b/.test(json.model)) return send(200, { status: 'already_downloaded' });
                const id = `job_${downloads.size + 1}`;
                downloads.set(id, { started: Date.now(), total: 5e9 });
                return send(200, { job_id: id, status: 'downloading', total_size_bytes: 5e9, started_at: new Date().toISOString() });
            }
            const dl = req.url.match(/^\/api\/v1\/models\/download\/status\/(.+)$/);
            if (req.method === 'GET' && dl) {
                const d = downloads.get(dl[1]);
                if (!d) return send(404, { error: { message: 'unknown job' } });
                const done = Math.min(d.total, (Date.now() - d.started) * 1e6);
                return send(200, { job_id: dl[1], status: done >= d.total ? 'completed' : 'downloading', total_size_bytes: d.total, downloaded_bytes: done, bytes_per_second: 1e9 });
            }
            if (req.method === 'POST' && req.url === '/v1/chat/completions') {
                const a = answer(json.messages || [], json.tools);
                res.writeHead(200, { 'Content-Type': 'text/event-stream' });
                const chunk = (o) => res.write(`data: ${JSON.stringify(o)}\n\n`);
                setTimeout(() => {
                    if (a.tool) {
                        chunk({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: a.tool.name, arguments: '' } }] } }] });
                        chunk({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: a.tool.arguments } }] } }] });
                        chunk({ choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] });
                    } else {
                        for (const part of a.content.match(/.{1,6}/gs)) chunk({ choices: [{ index: 0, delta: { content: part } }] });
                        chunk({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] });
                    }
                    chunk({ choices: [], usage: { prompt_tokens: 50, completion_tokens: 20, total_tokens: 70 } });
                    res.end('data: [DONE]\n\n');
                }, 15);
                return;
            }
            send(404, { error: { message: 'not found' } });
        });
    });
    return { server, models, calls };
}

module.exports = { createMock };

if (require.main === module) {
    const port = Number(process.argv[2] || 1234);
    createMock().server.listen(port, () => console.log(`mock LM Studio on http://localhost:${port}`));
}
