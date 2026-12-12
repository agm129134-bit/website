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
      # 站長帳號：公開展示站建議留空（免費方案重啟會清空帳號，別人可能搶先註冊同名帳號）
      - key: OWNER_USER
        sync: false
`);

fs.writeFileSync(path.join(TARGET, "README.md"), `# Web Library 個人網頁收藏圖書館

書籤圖書館＋ACG 影音漫讀專區＋學習站內容包＋訂閱追更與 Web Push 推播。Node.js 原生 http 伺服器＋NeDB，前端不用打包工具。

部署方式有三種：本機 \`node server.js\`、自己電腦上的 Docker、Render 免費方案。三種用的是同一份程式碼，差別只在環境變數。

## 快速設定：\`node scripts/setup-env.js\`

用問答方式產生 \`.env\`：部署方式（node／Docker）、站長帳號、AI 摘要主金鑰（自動產生）、要不要用本地 AI（Ollama）、Web Push 金鑰（自動產生）、公開網址。已經有 \`.env\` 時不會覆蓋，除非你明確同意。全部都可以按 Enter 跳過，之後再改 \`.env\`。

## 站長帳號

設定 \`OWNER_USER\`（Docker 是 \`DOCKER_OWNER_USER\`）後，**用同名帳號註冊的人就是站長**，可以使用：

- 學習站的預設包後台
- 本地 AI（Ollama，只給站長）
- 網頁上的 Docker 管理（在本機開 8090 時，右上角「Docker」選單可啟動／重建容器、設定站長、開關本地 AI、改 Ollama 埠號）
- 「本站接收官方公告」開關（在「訂閱資料夾與追更管理」視窗裡）

不設也能正常使用，只是沒有站長功能（網頁使用者選單會顯示一行提示）。設好之後到網站註冊同名帳號即可。

## 用 node 在本機執行

\`\`\`
npm install
node scripts/setup-env.js   # 選填；或複製 .env.example 成 .env 自己填
node server.js
\`\`\`

預設網址 http://localhost:8090。資料存在 \`data/\`（第一次執行自動建立，不會進 git）。

## 用 Docker 在自己電腦部署（可用本地 AI）

1. \`git clone\` 這個倉庫，進入資料夾。
2. 執行 \`node scripts/setup-env.js\` 選 Docker；或複製 \`.env.example\` 成 \`.env\`，填：
   - \`DOCKER_OWNER_USER=你的帳號名稱\`
   - \`AI_KEY_SECRET=\`（產生方式見 \`.env.example\`）
   - 要用本地 AI：\`AI_PROVIDERS=gemini,openai,claude,opencode-go,ollama\`、\`DOCKER_OLLAMA_BASE_URL=http://host.docker.internal:11434\`
3. \`docker compose up -d --build\`，打開 http://localhost:8095，註冊和 \`DOCKER_OWNER_USER\` 同名的帳號。

Ollama 注意事項：

- Ollama 要允許容器連線：啟動 Ollama 前設環境變數 \`OLLAMA_HOST=0.0.0.0\`（Windows 在「系統環境變數」加上後重開 Ollama）。
- Ollama 不是跑在 11434 時：把 \`DOCKER_OLLAMA_BASE_URL\` 的埠號改掉後重建，或在 8090 的「Docker」選單用「Ollama 埠號」直接改。
- 資料存在 Docker volume \`web-library-data\`，刪容器不會不見；**不要執行 \`docker compose down -v\`**（會連資料一起刪）。
- Render 版不能用本地 AI（雲端連不到你的電腦）。

## 部署到 Render（免費方案）

1. Render 後台 → New → Blueprint，選這個倉庫，會讀取 \`render.yaml\`。
2. 在 Environment 填 \`VAPID_PUBLIC_KEY\`、\`VAPID_PRIVATE_KEY\`、\`VAPID_SUBJECT\`（用 \`node scripts/gen-vapid.js\` 產生）與 \`PUBLIC_BASE_URL\`（服務網址）。
3. \`AI_KEY_SECRET\` 由 Render 自動產生，不要改（改了之後使用者存的 AI key 會全部失效）。
4. \`OWNER_USER\` 可以不填。公開展示站建議留空：免費方案重啟會清空帳號，別人可能比你先註冊同名帳號拿到站長權限；真的要設，請用別人猜不到的名稱。

注意：免費方案每次部署或重啟都會清空 \`data/\`，帳號與書籤需要用網站的「完整帳號備份」手動還原。

## 官方公告

自己架的站會每小時讀一次這個倉庫的 \`announcements.json\`，顯示在通知鈴鐺「站務」（新功能、修正、需要更新等），新的一則會推播給站上有開推播的人；第一次啟動時的舊公告不會推播。不想收：站長在「訂閱資料夾與追更管理」視窗關掉「本站接收官方公告」，或在 \`.env\` 填 \`UPSTREAM_ANNOUNCEMENTS_URL=off\`。這個功能只會讀公告文字，不會把你站上的任何資料傳出去。

## 環境變數

完整說明見 \`.env.example\`。常用：\`PORT\`、\`OWNER_USER\`／\`DOCKER_OWNER_USER\`（站長帳號）、\`ENABLE_SCHEDULER\`（訂閱背景排程）、\`AI_KEY_SECRET\`／\`AI_PROVIDERS\`／\`DOCKER_OLLAMA_BASE_URL\`（AI 摘要）、\`VAPID_*\`（Web Push）、\`PUBLIC_BASE_URL\`（分享連結用的公開網址）、\`UPSTREAM_ANNOUNCEMENTS_URL\`（官方公告，填 off 關閉）。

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
