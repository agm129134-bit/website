// scripts/setup-env.js：用問答方式產生 .env（階段 5「部署時可設定站長帳號」）
// 執行（在專案資料夾）：node scripts/setup-env.js
// 會問：部署方式（node／Docker）、站長帳號、要不要用本地 AI（Ollama）、公開網址；
// AI_KEY_SECRET 與 VAPID 金鑰自動產生。全部可以按 Enter 跳過，之後再手動改 .env。
// 已經有 .env 時，必須明確回答 y 才會覆蓋（覆蓋前會先備份成 .env.bak）。
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const readline = require("readline");
const { generateVapidKeys } = require("../api/web-push-crypto");

const ROOT = path.join(__dirname, "..");
const ENV_PATH = path.join(ROOT, ".env");

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
// 用逐行迭代器讀答案：從管線輸入（echo … | node …）時也不會漏行；輸入結束就當成按 Enter
const lineIter = rl[Symbol.asyncIterator]();
async function ask(q) {
  process.stdout.write(q);
  const { value, done } = await lineIter.next();
  if (done) process.stdout.write("\n");
  return done ? "" : String(value || "").trim();
}
const yes = (a) => /^y(es)?$/i.test(a);

// 帳號名稱的清洗規則與後端一致（api/docker.js、api/ai.js、api/packs.js）
function cleanUser(name) {
  return String(name || "").replace(/[^a-zA-Z0-9_\-一-龥]/g, "").trim().toLowerCase();
}

// 讀 KEY=VALUE（忽略註解與空行；值去掉前後引號）
function parseEnv(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
  return out;
}

function cleanUrl(raw) {
  if (!raw) return "";
  try {
    const u = new URL(raw);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return (u.origin + u.pathname).replace(/\/+$/, "");
  } catch (_) {
    return null;
  }
}

async function main() {
  console.log("\n=== Web Library：產生 .env ===\n（每一題都可以直接按 Enter 用預設值或跳過）\n");

  // 舊 .env 的金鑰沿用：換掉 AI_KEY_SECRET 會讓使用者存的 AI key 全部解不開，換掉 VAPID 會讓推播訂閱失效
  let old = {};
  if (fs.existsSync(ENV_PATH)) {
    const ans = await ask("已經有 .env 了。要覆蓋嗎？舊檔會備份成 .env.bak，舊的 AI 主金鑰與推播金鑰會沿用（y/N）：");
    if (!yes(ans)) {
      console.log("沒有變更。要改設定請直接編輯 .env（說明見 .env.example）。");
      return;
    }
    try { old = parseEnv(fs.readFileSync(ENV_PATH, "utf8")); } catch (_) { old = {}; }
  }

  const modeAns = await ask("部署方式：1) node server.js　2) Docker（預設 1）：");
  const docker = modeAns === "2";

  let owner = "";
  for (;;) {
    const raw = await ask("站長帳號名稱（留空＝不設站長；設了之後用這個名稱註冊的人就是站長）：");
    owner = cleanUser(raw);
    if (raw && !owner) { console.log("  名稱只能用英數字、底線、連字號或中文，請再輸入一次。"); continue; }
    if (raw && owner !== raw.toLowerCase()) console.log(`  已整理成：${owner}`);
    break;
  }

  const useOllama = yes(await ask("要用本地 AI（Ollama）嗎？只有站長能用（y/N）："));
  let ollamaUrl = "";
  if (useOllama) {
    const def = docker ? "http://host.docker.internal:11434" : "http://localhost:11434";
    for (;;) {
      const raw = await ask(`Ollama 位址（預設 ${def}）：`);
      ollamaUrl = cleanUrl(raw || def);
      if (ollamaUrl) break;
      console.log("  要是 http／https 網址，請再輸入一次。");
    }
    if (!owner) console.log("  提醒：沒有設站長的話，沒有人能用 Ollama。");
  }

  let publicUrl = "";
  for (;;) {
    const raw = await ask("網站對外的公開網址（給別人開的分享連結用；只在自己電腦用就留空）：");
    publicUrl = cleanUrl(raw);
    if (publicUrl !== null) break;
    console.log("  要是 http／https 網址，請再輸入一次。");
  }

  const scheduler = yes(await ask("要開訂閱背景排程嗎？（新書到館通知、手機推播要開；y/N）："));

  const aiSecret = old.AI_KEY_SECRET || crypto.randomBytes(32).toString("base64");
  const vapid = old.VAPID_PUBLIC_KEY && old.VAPID_PRIVATE_KEY
    ? { publicKey: old.VAPID_PUBLIC_KEY, privateKey: old.VAPID_PRIVATE_KEY }
    : generateVapidKeys();
  const providers = useOllama ? "gemini,openai,claude,opencode-go,ollama" : "";

  const lines = [
    "# 由 node scripts/setup-env.js 產生。欄位說明見 .env.example",
    "# 這個檔案有金鑰，不要上傳或分享",
    "",
    "# 站長帳號（用同名帳號註冊的人就是站長）",
    docker ? `DOCKER_OWNER_USER=${owner}` : `OWNER_USER=${owner}`,
    "",
    "# AI 摘要主金鑰：設定後不要更換，換了之前存的 AI key 都會失效",
    `AI_KEY_SECRET=${aiSecret}`,
    `AI_PROVIDERS=${providers}`,
    docker ? `DOCKER_OLLAMA_BASE_URL=${ollamaUrl}` : `OLLAMA_BASE_URL=${ollamaUrl}`,
    "",
    "# Web Push 金鑰（換掉後已開啟推播的裝置要重新開啟）",
    `VAPID_PUBLIC_KEY=${vapid.publicKey}`,
    `VAPID_PRIVATE_KEY=${vapid.privateKey}`,
    `VAPID_SUBJECT=${old.VAPID_SUBJECT || ""}`,
    "",
    `ENABLE_SCHEDULER=${scheduler ? "true" : ""}`,
    `PUBLIC_BASE_URL=${publicUrl}`,
    "",
  ];

  if (fs.existsSync(ENV_PATH)) fs.copyFileSync(ENV_PATH, ENV_PATH + ".bak");
  fs.writeFileSync(ENV_PATH, lines.join("\n"), { encoding: "utf8", mode: 0o600 });

  console.log(`\n已寫入 ${ENV_PATH}`);
  console.log("下一步：");
  if (docker) console.log("  docker compose up -d --build，然後打開 http://localhost:8095");
  else console.log("  node server.js，然後打開 http://localhost:8090");
  if (owner) console.log(`  到網站註冊帳號「${owner}」，就是站長。`);
  if (useOllama) console.log("  Ollama 要允許外部連線：啟動 Ollama 前設環境變數 OLLAMA_HOST=0.0.0.0");
}

main()
  .catch((err) => { console.error("產生失敗：", err && err.message ? err.message : err); process.exitCode = 1; })
  .finally(() => rl.close());
