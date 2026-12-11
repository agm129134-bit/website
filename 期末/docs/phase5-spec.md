# 階段 5 規格：新 GitHub 倉庫＋Render 免費方案部署＋UptimeRobot

> **最終狀態（2026-12-11）**：已完成公開部署倉庫 [web-library](https://github.com/agm129134-bit/web-library)（`render.yaml`、部署用 README）、同步腳本 `scripts/publish-deploy.js`、篡改猴 1.11.0 允許 `onrender.com`、`PUBLIC_BASE_URL`。**2026-12-11 UptimeRobot 已建立**（HTTP 監控 `/api/health`、5 分鐘、Email 通知）。**2026-12-11 已在 Render 建立服務**：https://web-library-qufr.onrender.com （Blueprint、GitHub 自動部署、VAPID 與 `PUBLIC_BASE_URL` 已設、`/api/health` 與各頁面 200、`.env`／資料檔 404、VAPID 公開金鑰與本機備份一致）。舊的「尚未完成」：在 Render 建立服務與填 VAPID／`PUBLIC_BASE_URL`、UptimeRobot 監控、部署驗證。第 4 節「自架 Docker 版」與「部署時可設定站長帳號」已於 2026-12-11 完成（見 4.1）。主倉庫更新不會自動同步到部署倉庫，要手動執行同步腳本。

> 日期：2026-12-10｜負責：Claude｜依據：`docs/phase0-spec.md`「後續階段」表第 5 列、第二輪與第五輪決議、`docs/handoff-antigravity.md` 第 6 節。
> **狀態：Q1～Q8 已決議（2026-12-10）**：Q1、Q2、Q3、Q5、Q7、Q8 採「建議」；**Q4 改為 Node 原生，Build 指令 `npm install`、Start 指令 `node server.js`**；**Q6 改為 `OWNER_USER` 留空**（重新討論時發現：Render 重啟會清空帳號資料，設了站長帳號名稱的話，任何人都能在你重新註冊前搶註同名帳號拿到站長權限）。Q9 待確認。

## 1. 已決議（不再改）

- **新 GitHub 倉庫只放執行用內容**：不放 `docs/`、`data/`（也不放 `design-mockups/`、`.env`、`node_modules/`）。
- **Render 免費方案**，定位為**展示站**；Render 每次部署、重啟都會清空 `data/*.db`，**採手動還原**（使用者用完整帳號備份還原）。
- **UptimeRobot 每 5 分鐘呼叫 `/api/health`**，只防閒置 15 分鐘休眠。
- **AI 供應商**：`AI_PROVIDERS=gemini,openai,claude,opencode-go`（Render 不開 Ollama）；Render 另設一把自己的 `AI_KEY_SECRET`（不要用本機那把）。
- 同一份程式碼，站台差異只靠環境變數（`OWNER_USER`、`AI_PROVIDERS`、`ENABLE_SCHEDULER`…）。

## 2. 問題與決議

| # | 問題 | 建議 | 另一個選項 |
|---|---|---|---|
| Q1 | 新倉庫的名稱與公開程度 | 名稱 `web-library`，**公開**（程式碼沒有任何個人資料與金鑰，公開方便給別人看與 Render 直接讀取） | **私人**倉庫（Render 要用 GitHub App 授權讀取私人倉庫） |
| Q2 | 新倉庫的程式碼怎麼從主倉庫同步 | 主倉庫加一支 `scripts/publish-deploy.ps1`：把執行用檔案複製到另一個資料夾、在那裡 commit 並 push 到新倉庫；**每次要更新 Render 時手動執行**（或請我執行） | 在主倉庫設 GitHub Actions：main 有新 commit 就自動同步過去（要在主倉庫存一把能寫入新倉庫的 token） |
| Q3 | Render 服務 | **新建一個 Web Service** 指向新倉庫（你的書籤裡已有一個叫 `website` 的舊服務，可以之後刪掉或留著） | 改用舊的 `website` 服務，把它的來源換成新倉庫 |
| Q4 | 部署方式 | Render 用 **Node 原生環境**（Build：`npm ci --omit=dev`、Start：`node server.js`），免費方案建置較快 | 用現有的 `Dockerfile` 走 Docker 部署（和 8095 環境一致，但建置較慢） |
| Q5 | Render 要不要開背景排程（`ENABLE_SCHEDULER`） | **要開**：Web Push 只在背景排程找到新書時才送，而**手機推播必須用 HTTPS 網址，目前只有 Render 有**；不開的話手機永遠收不到推播。代價是 8095 和 Render 會重複檢查同一批來源（個人用量很小） | 不開（維持第二輪「避免多站台重複爬」），Render 上的推播只能用「傳送測試推播」 |
| Q6 | Render 的擁有者帳號 `OWNER_USER` | **設成你的帳號**，你在 Render 上可以用站長功能（管理預設包等）；Docker 管理在 Render 上本來就不能用，會自動隱藏 | 留空，Render 上所有人都是一般使用者 |
| Q7 | Render 的 VAPID 金鑰 | **用環境變數固定**（我產生一組給你貼進 Render）：Render 重啟清空 `data/` 後，金鑰不變，瀏覽器端的推播訂閱不用先取消 | 不設，每次重啟自動產生新金鑰（每台裝置都要重新開啟推播） |
| Q8 | 篡改猴腳本連 Render | 腳本的 `@connect` 加上 `onrender.com`（網址可在腳本設定裡改成 Render 網址），版本升為 1.11.0，需要你重新安裝一次 | 篡改猴只連本機 8090／8095，不支援 Render |
| Q9 | Render 與 UptimeRobot 的帳號操作 | **你自己操作**：我把每一步（要填的欄位、環境變數）寫成清單；建立服務、貼金鑰、建立 UptimeRobot 監控由你在網頁上按 | 我用你的 Chrome 代為操作 Render 後台（需要你已登入；建立服務與設定環境變數前我會逐項向你確認） |

## 3. 實作（依決議調整）

1. `scripts/publish-deploy.ps1`：以 `git ls-files` 為準，排除 `docs/`、`data/`、`design-mockups/`、`scripts/test-*`；另外產生新倉庫的 `README.md`（部署說明、環境變數表）與 `.gitignore`。
2. 新倉庫加 `render.yaml`（Blueprint：服務類型、Build／Start 指令、`healthCheckPath: /api/health`、環境變數清單，機密值標成 `sync: false` 由你在後台填）。
3. `server.js` 已支援 `PORT` 與 `RENDER` 環境變數（不開瀏覽器）；確認 `data/` 目錄不存在時會自動建立（已有）。
4. 部署後驗證：`/api/health`、登入註冊、書籤、ACG、學習站、公開書架、AI 摘要（你的 key）、Web Push（手機實測）、manifest 與加到主畫面。
5. UptimeRobot：HTTP(s) 監控、5 分鐘間隔、網址 `https://<服務名稱>.onrender.com/api/health`。
6. 更新 `docs/rebuild-spec.md` 第 8 節（部署）、`README.md`、交接檔。

## 4. 之後要加：自架 Docker 版（2026-12-11，使用者提出）

讓別人從公開倉庫用 Docker 部署在自己電腦時，**自己就是站長、可以用自己電腦上的本地 AI（Ollama）**。8095 目前先不改（使用者說之後再加）。

- 部署倉庫 README 補「用 Docker 在自己電腦部署」：clone → 複製 `.env.example` 成 `.env` → 填 `DOCKER_OWNER_USER`（自己的帳號名稱）、`AI_PROVIDERS` 加 `ollama`、`DOCKER_OLLAMA_BASE_URL=http://host.docker.internal:11434`、`AI_KEY_SECRET` → `docker compose up -d --build` → 註冊同名帳號就是站長。
- 註明 Ollama 要允許容器連線（`OLLAMA_HOST=0.0.0.0`），以及 Render 版不能用本地 AI（連不到使用者電腦）。
- 可考慮：第一次啟動時沒有任何帳號就提示「第一個註冊的帳號可設為站長」，或提供產生 `.env` 的小腳本，降低設定難度（實作前再和使用者確認）。
- **（2026-12-11 使用者提出）部署時可設定站長帳號**：8090（`node server.js`）、Docker、Render 的部署選項都要能設定站長帳號（`OWNER_USER`），讓自架的人自己當站長、用本地 AI。做法候選（實作前和使用者確認）：(a) `.env.example`／`render.yaml` 與 README 清楚列出 `OWNER_USER`（8090 直接讀 `OWNER_USER`，Docker 用 `DOCKER_OWNER_USER`，Render 在後台填）；(b) 提供 `node scripts/setup-env.js` 互動產生 `.env`（站長帳號、`AI_KEY_SECRET`、Ollama 位址、VAPID）；(c) 第一次啟動且沒有站長時，在網站上提示設定方式。**Render 公開展示站**仍要提醒：重啟會清空帳號資料，設了站長名稱可能被搶註（第 2 節 Q6 的考量），建議站長名稱用別人猜不到的帳號。8095 目前尚未加入本地 AI 設定（使用者說之後再加）。

### 4.1 決議（2026-12-11）

- **順序**：先做站長設定與自架 Docker 說明，同步到部署倉庫後，再到 Render 建服務（Render 只需部署一次最終版）。
- **站長設定採 a＋b＋c，都不強制**：
  - a：`.env.example` 加 `OWNER_USER`（給 `node server.js` 自架用；8090 展示站保持留空）、`render.yaml` 列出 `OWNER_USER`（`sync: false`，可不填）、部署倉庫 README 補「自架（node／Docker）」與「站長帳號」說明。
  - b：`node scripts/setup-env.js` 問答產生 `.env`（部署方式 node／Docker、站長帳號、`AI_KEY_SECRET` 自動產生、是否用 Ollama 與位址、VAPID 自動產生、`PUBLIC_BASE_URL`）；**已有 `.env` 時預設不覆蓋**（要使用者明確回答 y）。
  - c：沒有站長時只「提示」，不擋任何操作：伺服器啟動 log 印出設定方式；`/api/site-info` 多回 `ownerConfigured`（只回有沒有設，不回帳號名稱）；網頁使用者選單顯示一行小字提示（純文字指向 README「站長帳號」，不寫死倉庫網址，避免個人資料進原始碼）。
- **Render 的 `OWNER_USER` 維持留空**（Q6）。
- **（2026-12-11 使用者追加）Docker 選單加「設定站長帳號」**：輸入名稱後後端只改 `.env` 的 `DOCKER_OWNER_USER` 一行，容器已建立就 `docker compose up -d` 重建套用；權限沿用 Docker 選單（沒站長時只限本機直接開 8090，有站長時只限站長），容器內停用；留空＝清除。8090 本身的 `OWNER_USER` 改了要重開 node，網頁無法自己重開，仍改 `.env`。
- **（2026-12-11 使用者追加）Docker 選單加「本地 AI（Ollama）」開關**：改 `.env` 的 `AI_PROVIDERS`（加／減 `ollama`）與 `DOCKER_OLLAMA_BASE_URL`（沒設就填 host.docker.internal），`up -d` 套用；選單顯示宿主機 Ollama 有沒有在跑。Ollama 仍要使用者自己設 `OLLAMA_HOST=0.0.0.0` 並重開（會對區網開放，留給使用者決定）。
