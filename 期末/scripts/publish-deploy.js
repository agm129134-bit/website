// scripts/publish-deploy.js：把「執行用」的檔案同步到部署倉庫（階段 5，給 Render 用）
// 規格：docs/phase5-spec.md。部署倉庫只放執行用內容，不放 docs/、data/、design-mockups/、測試腳本、.env。
//
// 用法（在 期末 資料夾執行）：
//   node scripts/publish-deploy.js <部署倉庫資料夾>            只複製並 commit
//   node scripts/publish-deploy.js <部署倉庫資料夾> --push     複製、commit 並 push
// 部署倉庫資料夾要先 git clone 好（或已 git init 並設好 origin）。
"use strict";
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const args = process.argv.slice(2);
const target = args.find((a) => !a.startsWith("--"));
const doPush = args.includes("--push");
if (!target) {
  console.error("用法：node scripts/publish-deploy.js <部署倉庫資料夾> [--push]");
  process.exit(1);
}
const TARGET = path.resolve(target);

const EXCLUDE = [/^docs\//, /^data\//, /^design-mockups\//, /^scripts\/test-/, /^\.claude\//, /^README\.md$/, /(^|\/)\.env$/];

function git(cwd, ...a) {
  return execFileSync("git", ["-c", "safe.directory=*", ...a], { cwd, encoding: "utf8" });
}

// 1. 以 git 追蹤的檔案為準（未 commit 的修改不會被帶過去）
const files = git(ROOT, "ls-files", "-z").split("\0").filter(Boolean)
  .map((f) => f.replace(/\\/g, "/"))
  .filter((f) => !EXCLUDE.some((re) => re.test(f)));

if (!fs.existsSync(path.join(TARGET, ".git"))) {
  console.error(`${TARGET} 不是 git 倉庫，請先 git clone 部署倉庫`);
  process.exit(1);
}

// 2. 清掉部署倉庫裡除了 .git 以外的舊檔案，再複製
for (const name of fs.readdirSync(TARGET)) {
  if (name === ".git") continue;
  fs.rmSync(path.join(TARGET, name), { recursive: true, force: true });
}
for (const f of files) {
  const dst = path.join(TARGET, f);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(path.join(ROOT, f), dst);
}

// 3. 部署倉庫專用檔案
fs.writeFileSync(path.join(TARGET, "render.yaml"), `# Render Blueprint（階段 5）：免費方案 Node 原生環境
# 機密值（VAPID 金鑰）標成 sync: false，要在 Render 後台自己填；AI_KEY_SECRET 由 Render 自動產生。
services:
  - type: web
    name: web-library
    runtime: node
    plan: free
    buildCommand: npm install
    startCommand: node server.js
    healthCheckPath: /api/health
    envVars:
      - key: NODE_VERSION
        value: "20"
      - key: AI_KEY_SECRET
        generateValue: true
      - key: AI_PROVIDERS
        value: gemini,openai,claude,opencode-go
      - key: ENABLE_SCHEDULER
        value: "true"
      - key: VAPID_PUBLIC_KEY
        sync: false
      - key: VAPID_PRIVATE_KEY
        sync: false
      - key: VAPID_SUBJECT
        sync: false
      - key: PUBLIC_BASE_URL
        sync: false
`);

fs.writeFileSync(path.join(TARGET, "README.md"), `# Web Library 個人網頁收藏圖書館

書籤圖書館＋ACG 影音漫讀專區＋學習站內容包＋訂閱追更與 Web Push 推播。Node.js 原生 http 伺服器＋NeDB，前端不用打包工具。

## 在本機執行

\`\`\`
npm install
node server.js
\`\`\`

預設網址 http://localhost:8090。資料存在 \`data/\`（第一次執行自動建立，不會進 git）。

## 部署到 Render（免費方案）

1. Render 後台 → New → Blueprint，選這個倉庫，會讀取 \`render.yaml\`。
2. 在 Environment 填 \`VAPID_PUBLIC_KEY\`、\`VAPID_PRIVATE_KEY\`、\`VAPID_SUBJECT\`（用 \`node scripts/gen-vapid.js\` 產生）。
3. \`AI_KEY_SECRET\` 由 Render 自動產生，不要改（改了之後使用者存的 AI key 會全部失效）。

注意：免費方案每次部署或重啟都會清空 \`data/\`，帳號與書籤需要用網站的「完整帳號備份」手動還原。

## 環境變數

完整說明見 \`.env.example\`。常用：\`PORT\`、\`OWNER_USER\`（站長帳號，展示站請留空）、\`ENABLE_SCHEDULER\`（訂閱背景排程）、\`AI_KEY_SECRET\`／\`AI_PROVIDERS\`（AI 摘要）、\`VAPID_*\`（Web Push）。

## 健康檢查

\`GET /api/health\` → \`{"ok":true}\`（給 UptimeRobot 等監控用）。
`);

// 4. commit（有變更才 commit）
const srcHead = git(ROOT, "rev-parse", "--short", "HEAD").trim();
git(TARGET, "add", "-A");
const changed = git(TARGET, "status", "--porcelain").trim();
if (!changed) {
  console.log("沒有變更，不需要 commit。");
} else {
  git(TARGET, "commit", "-q", "-m", `同步自主倉庫 ${srcHead}\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`);
  console.log(`已 commit：同步自主倉庫 ${srcHead}（${files.length} 個檔案）`);
}
if (doPush) {
  git(TARGET, "push", "-q", "origin", "HEAD");
  console.log("已 push。");
}
