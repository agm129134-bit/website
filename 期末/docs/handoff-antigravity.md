# 交接檔：給 Antigravity 接手（2026-12-10）

> 寫給接手的 Antigravity。專案在 `F:\網站系統設計\website\期末`（git repo 根目錄是 `F:\網站系統設計\website`）。所有介面文字、註解、commit 訊息用**繁體中文（台灣用語）**。

## 1. 目前進度

| 階段 | 狀態 |
|---|---|
| 0、1、2 | 完成，已合併 main、push、Docker 8095 已重建 |
| 3A 資料基礎（內容包、稍後閱讀、主題書架、公開書架後端） | 完成，main `6484c0a`，已 push、8095 已重建 |
| **3B AI 摘要＋閱覽檯改版** | **進行中**：Claude 對話「階段 3B：AI 摘要與閱覽檯改版（用 Sonnet）」在 worktree `期末/.claude/worktrees/focused-knuth-919443` 寫第 5 節規格並開分支 `agy/phase3b-desk`（閱覽檯）、`claude/phase3b-ai`（AI 摘要）。接手前先看這兩條分支與 `docs/phase3-spec.md` 有沒有第 5 節 |
| 3C three.js（抽書開書、積讀書塔、動畫盒） | 未開始 |
| 3D Vue 學習站、主題書架／公開書架頁面、預設包後台 | 未開始 |
| 4 Web Push | 未開始 |
| 5 新倉庫＋Render 部署 | 未開始 |
| 6 細節修正 | 未開始，清單在 `docs/phase0-spec.md` 第七輪「階段 6 待修清單」（目前 11 項） |
| 全部做完後 | 更新 `docs/rebuild-spec.md`、各 `docs/phaseN-spec.md`、README 中過時的描述，讓它們反映最終實作 |

## 2. 必讀文件

1. `docs/phase0-spec.md`：文末「後續階段」表與第一～七輪決議（**已決議的事不要再改**）。
2. `docs/phase3-spec.md`：階段 3 的已決議問題（Q1～Q12 全採「建議」）、子階段分工表、3A 實作規格（第 4 節，可當寫法範本）。
3. `docs/phase2-spec.md` 第 0 節：共同規則。
4. `docs/rebuild-spec.md`：整站重建規格書，**每做完一個功能要同步更新**。

## 3. 工作流程（使用者定的規矩）

- **每個新階段／子階段開工前**，先在 `docs/phaseN-spec.md` 寫規格，把需要使用者決定的細節列成問題（附建議做法）問使用者，決議寫進規格後才動手。
- 不直接改 `main`：每個部分開新分支，做完測試、審查後才合併。
- 使用者途中提到的 bug 或小細節，一律記進 `docs/phase0-spec.md` 的「階段 6 待修清單」（寫日期與相關檔案），不在當下順手修。
- **commit 可以；push 與 `docker compose up -d --build` 要先驗證過才做**。永遠不要 `docker compose down -v`；不要把 `data/*.db`、`.env` 加進 git。
- 原始碼不放任何個人資料：擁有者只從環境變數 `OWNER_USER` 讀，預設身分 `guest`。

## 4. 技術規則與踩過的坑

- 後端 Node.js 原生 http＋NeDB（`nedb-promises`），**不換資料庫**；盡量不加套件。
- **所有對外請求一律經 `api/safe-fetch.js`**（`safeFetchText`／`assertPublicUrl`／`assertUrlShape`），防 SSRF。
- 登入者資料存伺服器，訪客只用 sessionStorage；不用 localStorage 存使用者資料。
- **新增需要登入的 API 路徑，一定要加進 `js/app.js` 的 `AUTH_PREFIXES`**，否則一般 `fetch` 不會帶 `X-WL-Token`，會被當成訪客；而且 API 常常還是回 200，所以測不出來。階段 2 的訂閱備份和 3A 的內容包備份都踩過。
- 書籤新增欄位要加進 `api/bookmarks-import.js` 的 `sanitizeBookmarkItem` 白名單（否則儲存時被丟掉），篡改猴單筆更新的 `mergeSingleBookmarkUpdate` 也要保留舊值。
- 前端組字串一律 `textContent` 或 `escapeHtml`，不拼未跳脫的 `innerHTML`。
- 改過的 JS／CSS 要更新 `index.html`、`acg.html` 引用的 `?v=` 版本號。
- 測試時**不要和 8090 共用 `data/`**（兩個程序同時寫 NeDB 會壞檔）：把 git 追蹤的檔案＋`node_modules` 複製到暫存資料夾，用 `PORT=<未占用埠> node server.js` 啟動。`server.js` 埠被占會自動換下一個埠，要看啟動輸出的「訪問網址」確認，不然會測到舊版。
- F: 槽的 git worktree 會報 dubious ownership：用 `git -c safe.directory=* …`。F: 不能建 junction，`node_modules` 要整個複製進 worktree。
- 篡改猴腳本 `tampermonkey/web-library.user.js`（目前 1.10.0）沒有 `@updateURL`，改版後要請使用者從網站導覽列「篡改猴 插件」按鈕重新安裝。

## 5. 站台

| 埠 | 用途 |
|---|---|
| 8090 | 本機展示站（guest-only，`node server.js`）。**目前那個 node 程序還在跑 3A 之前的後端**，重啟後才有內容包與公開書架 API |
| 8095 | Docker 私用站（`docker compose up -d --build`），已是 main `6484c0a` |
| Render | 階段 5 才部署 |

環境變數：`OWNER_USER`、`ENABLE_SCHEDULER`（訂閱背景排程，預設關）、`AI_PROVIDERS`、`AI_KEY_SECRET`（3B 新增）等，見 `.env.example`。

## 6. 待清理

- 已合併的 3A worktree 與分支還在：`期末/.claude/worktrees/jovial-tesla-42427a`（`agy/phase3a-packs`）、`期末/.claude/worktrees/optimistic-banach-3d28d4`（`claude/phase3a-bookmark-fields`）。可以用 `git worktree remove` 後 `git branch -d` 刪掉。
- 本機 Claude Code CLI 的登入已過期（背景對話會回「Login expired」），要在終端機跑 `claude` 再 `/login`。

## 7. 接手 3B 時的審查清單

1. 讀 `docs/phase3-spec.md` 第 5 節，確認使用者已回答其中的問題。
2. `node --check` 所有改到的 `.js`。
3. 在暫存複本測：
   - AI key 加密存放，`publicUser()` 與備份不含 key。
   - 沒設 `AI_KEY_SECRET` 時 AI 摘要停用。
   - Ollama 只限 `OWNER_USER`。
   - 新 API 已加進 `AUTH_PREFIXES`。
   - `aiSummary` 在白名單裡，篡改猴單筆更新不會洗掉它。
   - 閱覽檯在選中書／沒選書兩種狀態都正常。
   - 四色系 × 淺深色都看得清楚。
   - 375／768／1440 寬度下不重疊。
4. 合併 `agy/phase3b-desk` 與 `claude/phase3b-ai` 進 main → 驗證 → push → `docker compose up -d --build` → 更新 `docs/rebuild-spec.md`。
