// 階段 3B 測試：不連網，用測試替身驗證各供應商「送出的請求內容」「回應解析」「錯誤處理」與金鑰加解密。
// 執行：node scripts/test-ai.js
process.env.AI_KEY_SECRET = require('crypto').randomBytes(32).toString('base64');
process.env.OLLAMA_BASE_URL = 'http://127.0.0.1:11434';
process.env.OWNER_USER = 'boss';
const assert = require('assert');
const ai = require('../api/ai');

let pass = 0;
function t(name, fn) {
    return Promise.resolve().then(fn).then(() => { pass++; console.log('  ok  ' + name); }, (e) => { console.error('FAIL  ' + name + '\n' + (e && e.stack)); process.exitCode = 1; });
}
const OPTS = { title: '測試標題', text: '這是一篇文章。'.repeat(20) };

(async () => {
    // --- 請求內容 ---
    await t('claude 請求', () => {
        const r = ai.buildProviderRequest('claude', 'claude-haiku-5-5', 'sk-ant-test1234', OPTS);
        assert.strictEqual(r.url, 'https://api.anthropic.com/v1/messages');
        assert.strictEqual(r.headers['x-api-key'], 'sk-ant-test1234');
        assert.strictEqual(r.headers['anthropic-version'], '2026-10-21');
        const b = JSON.parse(r.body);
        assert.strictEqual(b.model, 'claude-haiku-5-5');
        assert.ok(b.max_tokens > 0 && typeof b.system === 'string');
        assert.strictEqual(b.temperature, undefined, '2026-10-21 版不能送 temperature');
        assert.strictEqual(b.messages.length, 1);
        assert.strictEqual(b.messages[0].role, 'user');
        assert.ok(b.messages[0].content.includes('<<<ARTICLE') && b.messages[0].content.includes('測試標題'));
        assert.strictEqual(r.trusted, false);
    });
    await t('gemini 請求（key 在標頭不在網址）', () => {
        const r = ai.buildProviderRequest('gemini', 'gemini-3.5-flash-lite', 'AIzaTESTKEY', OPTS);
        assert.strictEqual(r.url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
        assert.ok(!r.url.includes('AIza'));
        assert.strictEqual(r.headers['x-goog-api-key'], 'AIzaTESTKEY');
        const b = JSON.parse(r.body);
        assert.strictEqual(b.generationConfig.responseMimeType, 'application/json');
        assert.ok(b.generationConfig.maxOutputTokens > 0);
        assert.ok(b.systemInstruction.parts[0].text);
        assert.strictEqual(b.contents[0].role, 'user');
    });
    await t('openai 請求', () => {
        const r = ai.buildProviderRequest('openai', 'gpt-6-luna', 'sk-test1234', OPTS);
        assert.strictEqual(r.url, 'https://api.openai.com/v1/chat/completions');
        assert.strictEqual(r.headers.Authorization, 'Bearer sk-test1234');
        const b = JSON.parse(r.body);
        assert.ok(b.max_completion_tokens > 0);
        assert.strictEqual(b.max_tokens, undefined);
        assert.deepStrictEqual(b.response_format, { type: 'json_object' });
        assert.strictEqual(b.messages[0].role, 'system');
    });
    await t('opencode-go 請求', () => {
        const r = ai.buildProviderRequest('opencode-go', 'claude-haiku-5-5', 'oc_sk_test', { ...OPTS, session: 'wl_abc' });
        assert.strictEqual(r.url, 'https://opencode.ai/inference/go/openai/v1/chat/completions');
        assert.strictEqual(r.headers.Authorization, 'Bearer oc_sk_test');
        assert.strictEqual(r.headers['x-opencode-session'], 'wl_abc');
        assert.ok(/WebLibrary/.test(r.headers['User-Agent']));
    });
    await t('ollama 請求（只用環境變數的位址、不帶 key）', () => {
        const r = ai.buildProviderRequest('ollama', 'qwen3:8b', '', OPTS);
        assert.strictEqual(r.url, 'http://127.0.0.1:11434/v1/chat/completions');
        assert.strictEqual(r.trusted, true);
        assert.strictEqual(r.headers.Authorization, undefined);
        assert.ok(JSON.parse(r.body).max_tokens > 0);
    });
    await t('連線測試請求輸出上限 16、不要求 JSON', () => {
        const r = ai.buildProviderRequest('openai', 'gpt-6-luna', 'sk-test1234', { test: true });
        const b = JSON.parse(r.body);
        assert.strictEqual(b.max_completion_tokens, 16);
        assert.strictEqual(b.response_format, undefined);
    });
    await t('模型名稱驗證（Gemini 模型放進網址，不能有 / 或 ..）', () => {
        assert.throws(() => ai.buildProviderRequest('gemini', '../x', 'k', OPTS), /模型名稱/);
        assert.throws(() => ai.buildProviderRequest('gemini', 'a/b', 'k', OPTS), /模型名稱/);
        assert.throws(() => ai.buildProviderRequest('openai', 'bad model', 'k', OPTS), /模型名稱/);
        assert.throws(() => ai.buildProviderRequest('nope', 'm', 'k', OPTS), /不支援/);
    });

    // --- 回應解析 ---
    const okJson = JSON.stringify({ summary: '這是摘要。', points: ['一', '二', '三'] });
    await t('解析 claude 成功／拒絕／截斷', () => {
        assert.strictEqual(ai.parseProviderResponse('claude', 200, JSON.stringify({ content: [{ type: 'text', text: okJson }], stop_reason: 'end_turn' })), okJson);
        assert.throws(() => ai.parseProviderResponse('claude', 200, JSON.stringify({ content: [], stop_reason: 'refusal' })), /拒絕/);
        assert.throws(() => ai.parseProviderResponse('claude', 200, JSON.stringify({ content: [], stop_reason: 'max_tokens' })), /截斷/);
    });
    await t('解析 gemini 成功／封鎖／安全中止', () => {
        assert.strictEqual(ai.parseProviderResponse('gemini', 200, JSON.stringify({ candidates: [{ content: { parts: [{ text: okJson }] }, finishReason: 'STOP' }] })), okJson);
        assert.throws(() => ai.parseProviderResponse('gemini', 200, JSON.stringify({ promptFeedback: { blockReason: 'SAFETY' } })), /拒絕/);
        assert.throws(() => ai.parseProviderResponse('gemini', 200, JSON.stringify({ candidates: [{ finishReason: 'SAFETY' }] })), /拒絕/);
    });
    await t('解析 openai 系成功／空內容／content_filter', () => {
        assert.strictEqual(ai.parseProviderResponse('openai', 200, JSON.stringify({ choices: [{ message: { content: okJson }, finish_reason: 'stop' }] })), okJson);
        assert.throws(() => ai.parseProviderResponse('opencode-go', 200, JSON.stringify({ choices: [{ message: { content: '' }, finish_reason: 'length' }] })), /截斷/);
        assert.throws(() => ai.parseProviderResponse('ollama', 200, JSON.stringify({ choices: [{ message: { content: 'x' }, finish_reason: 'content_filter' }] })), /拒絕/);
        assert.throws(() => ai.parseProviderResponse('openai', 200, 'not json'), /無法解讀/);
    });
    await t('HTTP 錯誤對照', () => {
        const errOf = (status, body) => { try { ai.parseProviderResponse('openai', status, body || '{}'); } catch (e) { return e; } };
        assert.strictEqual(errOf(401).httpStatus, 502); assert.ok(/金鑰無效/.test(errOf(401).message));
        assert.ok(/金鑰無效/.test(errOf(403).message));
        assert.ok(/找不到這個模型/.test(errOf(404).message));
        assert.strictEqual(errOf(429).httpStatus, 429);
        assert.ok(/暫時無法使用/.test(errOf(500).message));
        const e = errOf(401, JSON.stringify({ error: { message: 'Incorrect API key sk-xxxx\u0007' } }));
        assert.ok(e.detail.includes('Incorrect API key') && !e.detail.includes('\u0007'));
        assert.ok(errOf(401, JSON.stringify({ error: { message: 'x'.repeat(500) } })).detail.length <= 200);
    });

    // --- 摘要輸出解析 ---
    await t('解析模型輸出（JSON／程式碼區塊／夾雜文字／純文字／空）', () => {
        assert.deepStrictEqual(ai.parseSummaryOutput(okJson), { text: '這是摘要。', points: ['一', '二', '三'] });
        assert.deepStrictEqual(ai.parseSummaryOutput('```json\n' + okJson + '\n```').points.length, 3);
        assert.strictEqual(ai.parseSummaryOutput('好的：\n' + okJson + '\n以上').text, '這是摘要。');
        assert.deepStrictEqual(ai.parseSummaryOutput('只是一段純文字摘要'), { text: '只是一段純文字摘要', points: [] });
        assert.throws(() => ai.parseSummaryOutput('   '), /空的/);
        const long = ai.parseSummaryOutput(JSON.stringify({ summary: 'a'.repeat(900), points: Array.from({ length: 9 }, (_, i) => 'p' + i + 'x'.repeat(300)) }));
        assert.strictEqual(long.text.length, 600);
        assert.strictEqual(long.points.length, 5);
        assert.ok(long.points.every(p => p.length <= 160));
    });

    // --- 金鑰加解密 ---
    await t('金鑰 AES-GCM：往返、換帳號／換供應商／換主金鑰都解不開', () => {
        const secret = Buffer.alloc(32, 7);
        const rec = ai.encryptKey(secret, 'alice', 'openai', 'sk-secret-123456');
        assert.ok(!JSON.stringify(rec).includes('sk-secret'));
        assert.strictEqual(ai.decryptKey(secret, 'alice', 'openai', rec), 'sk-secret-123456');
        assert.strictEqual(ai.decryptKey(secret, 'bob', 'openai', rec), null);
        assert.strictEqual(ai.decryptKey(secret, 'alice', 'claude', rec), null);
        assert.strictEqual(ai.decryptKey(Buffer.alloc(32, 8), 'alice', 'openai', rec), null);
        const rec2 = ai.encryptKey(secret, 'alice', 'openai', 'sk-secret-123456');
        assert.notStrictEqual(rec.iv, rec2.iv);
    });

    // --- callProvider 經過替身 transport ---
    await t('callProvider：送出請求並解析', async () => {
        let seen;
        ai.__setTransportForTests(async (req) => { seen = req; return { status: 200, text: JSON.stringify({ choices: [{ message: { content: okJson }, finish_reason: 'stop' }] }) }; });
        const out = await ai.callProvider('openai', 'gpt-6-luna', 'sk-test1234', OPTS);
        assert.strictEqual(out, okJson);
        assert.strictEqual(seen.url, 'https://api.openai.com/v1/chat/completions');
        assert.strictEqual(seen.method, 'POST');
        assert.ok(seen.timeoutMs <= 30000 && seen.maxBytes <= 1024 * 1024);
    });
    await t('callProvider：401／網路錯誤／逾時／轉址', async () => {
        ai.__setTransportForTests(async () => ({ status: 401, text: JSON.stringify({ error: { message: 'bad key' } }) }));
        await assert.rejects(ai.callProvider('claude', 'claude-haiku-5-5', 'k1234567', OPTS), /金鑰無效/);
        ai.__setTransportForTests(async () => { throw new Error('ECONNRESET'); });
        await assert.rejects(ai.callProvider('claude', 'claude-haiku-5-5', 'k1234567', OPTS), /連不上/);
        ai.__setTransportForTests(async () => { throw new Error('連線逾時 (30 秒)'); });
        await assert.rejects(ai.callProvider('claude', 'claude-haiku-5-5', 'k1234567', OPTS), /逾時/);
        ai.__setTransportForTests(async () => { throw new Error('轉址次數過多'); });
        await assert.rejects(ai.callProvider('claude', 'claude-haiku-5-5', 'k1234567', OPTS), /轉址/);
    });
    ai.__setTransportForTests(null);

    console.log(`\n${pass} 項通過${process.exitCode ? '，有失敗' : ''}`);
})();
