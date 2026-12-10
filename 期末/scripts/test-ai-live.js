#!/usr/bin/env node
/**
 * scripts/test-ai-live.js —— 階段 6（第 14 項）：AI 供應商真實 API Key 實測工具
 *
 * 用法（從環境變數讀 key，絕不把 key 寫進程式碼或檔案）：
 *   $env:OPENCODE_GO_API_KEY="..."; node scripts/test-ai-live.js opencode-go
 *   $env:GEMINI_API_KEY="...";      node scripts/test-ai-live.js gemini
 *   $env:OPENAI_API_KEY="...";      node scripts/test-ai-live.js openai
 *   $env:CLAUDE_API_KEY="...";      node scripts/test-ai-live.js claude
 *   $env:OLLAMA_BASE_URL="http://127.0.0.1:11434"; node scripts/test-ai-live.js ollama [model]
 *
 * 也可以加第二個參數指定模型名稱：
 *   $env:OPENCODE_GO_API_KEY="..."; node scripts/test-ai-live.js opencode-go kimi-k3
 */
'use strict';

const ai = require('../api/ai');

const KEY_ENV_MAP = {
  gemini: 'GEMINI_API_KEY',
  openai: 'OPENAI_API_KEY',
  claude: 'CLAUDE_API_KEY',
  'opencode-go': 'OPENCODE_GO_API_KEY',
  ollama: null
};

async function main() {
  const provider = (process.argv[2] || '').trim().toLowerCase();
  const customModel = (process.argv[3] || '').trim();

  if (!provider || !(provider in KEY_ENV_MAP)) {
    console.log('請指定供應商：gemini | openai | claude | opencode-go | ollama');
    console.log('範例（PowerShell）：$env:OPENCODE_GO_API_KEY="你的key"; node scripts/test-ai-live.js opencode-go');
    process.exit(1);
  }

  const envName = KEY_ENV_MAP[provider];
  const key = envName ? String(process.env[envName] || '').trim() : '';
  if (envName && !key) {
    console.error(`缺少環境變數 ${envName}`);
    process.exit(1);
  }

  const modelsToTest = customModel
    ? [customModel]
    : (ai.PROVIDERS && ai.PROVIDERS[provider] && ai.PROVIDERS[provider].models
        ? ai.PROVIDERS[provider].models.map((m) => (typeof m === 'string' ? m : m.id))
        : []);

  if (modelsToTest.length === 0) {
    console.error('找不到預設模型清單，請於第二個參數指定模型名稱。');
    process.exit(1);
  }

  const sampleText = 'Web Library 是一個本機優先的個人書籤與 ACG 圖書館系統，使用 Node.js 原生 HTTP 伺服器與 NeDB 資料庫，支援跨裝置同步、站內閱讀模式、訂閱追蹤與 AI 摘要功能。';

  for (const model of modelsToTest) {
    console.log(`\n=== 測試 ${provider} / ${model} ===`);
    try {
      const t0 = Date.now();
      const raw = await ai.callProvider(provider, model, key, {
        text: sampleText,
        session: 'wl-live-test-session',
        testOnly: false
      });
      const parsed = typeof raw === 'string' && ai.parseSummaryOutput ? ai.parseSummaryOutput(raw) : raw;
      console.log(`✅ 成功（${Date.now() - t0} ms）`);
      console.log('摘要：', parsed && (parsed.text || parsed.summary));
      console.log('重點：', parsed && parsed.points);
    } catch (err) {
      console.error(`❌ 失敗：${err.message || err}`, err.detail ? `(${err.detail})` : '');
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
