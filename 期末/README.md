# 🌐 個人化網頁收藏圖書館 (Web Library)

網站系統設計期末專題：把書籤收藏、追番、看漫畫與小說、聽音樂、學習資源與訂閱追更集中在同一個網站，登入後跨裝置同步。外觀是一座「圖書館」：書籤是書架上的書，點書會用 3D 動畫抽出來翻開。

- **後端**：Node.js 原生 `http` 模組（不用 Express）＋ NeDB（`nedb-promises`）；另用 `@mozilla/readability`＋`linkedom` 抽取網頁正文
- **前端**：原生 JavaScript ＋ Bootstrap 5.3 ＋ GSAP ＋ three.js（3D 書本、書塔、動畫盒）＋ Vue 3（學習站、遊戲專區）＋ driver.js（新手導覽）；第三方程式固定版本放在 `js/vendor/`，不用 CDN
- **站台**：本機 `node server.js`（8090，展示）、Docker（8095，私用）、Render 免費方案（HTTPS 展示站，部署倉庫 [web-library](https://github.com/agm129134-bit/web-library)）

---

## ✨ 功能

### 圖書館主頁
- **四種色系**（oak／walnut／birch 書架型、classic 極簡）× 淺色／深色，在「外觀與版面」設定切換；主頁區塊可拖曳排序或隱藏。
- **書架檢視**：書籤變成書脊排在層板上，依分類分區、可用鍵盤挑書；點書會以 **3D 動畫抽出並翻開**，書頁上有封面、備註、操作按鈕、內容摘要與 AI 摘要（沒有 WebGL 或設定減少動態時改 2D）。卡片／清單檢視（含極簡色系）按卡片上的書本按鈕也能打開同一個書頁。
- **閱覽檯**：選中書時顯示摘要；沒選書時「隨機推薦一本」，優先挑很久沒開或從沒打開過的書。
- **繼續閱讀**：最近開過的書籤、漫畫、小說、動畫，點了直接續看。
- **積讀書塔**：標記「稍後閱讀」的書疊成 3D 塔，依類型顯示成書本、BD／DVD 盒、筆記本或文件夾，點一本抽出、讀完就移出。
- **新書到館＋訂閱資料夾**：訂閱網站（RSS／Atom 或網頁變動）、動畫、漫畫、小說，背景排程發現更新就進時間軸與通知鈴鐺；資料夾數量不限。
- **站務公告**：通知鈴鐺「站務」顯示新功能與修正；自己架的站也會每小時讀一次官方公告（站長可在「訂閱資料夾與追更管理」視窗關閉）。
- **Web Push**：訂閱有新內容時跳出系統通知（電腦、Android 與加到主畫面的 iPhone／iPad，需 HTTPS）。
- **主題書架**：自己建書架把書籤分組（一本可放多個書架），可匯出成內容包。
- **公開書架**：選擇要公開的分類或單本，產生不可猜的唯讀連結，可隨時撤銷。
- **站內開啟**：允許嵌入的網站在頁內開，不允許的改用伺服器抽出的純文字「閱讀模式」。
- **AI 摘要**：使用者自帶 API key（Gemini、OpenAI、Claude、OpenCode Go；私用 Docker 另可用本機 Ollama），key 加密存在伺服器。
- 搜尋、標籤篩選、排序、批次管理、`Ctrl+K` 全站搜尋、書籤匯入（瀏覽器書籤 HTML／本站 JSON，先預覽）。

### ACG 專區
- 本日新番輪播與每週放送表（Bangumi；連不上時清楚標示）。
- **動畫劇院**：從 KazumiRules 倉庫一鍵匯入來源規則（AGE、Girigirilove、7sefun 等，支援新版 API 模式規則）並可檢查更新；站內直接播放、彈幕（彈彈play、Bilibili）、觀看紀錄。多線路的集數分頁顯示；某個來源不能站內播放時，可一鍵切到別的來源的同一集。
- **動畫盒**：Bangumi「想看」的動畫依播出年份收進 3D BD／DVD 盒。
- **條漫閱覽器**、**小說閱讀器**（日本小說網站、EPUB／TXT）、3D 立體書架、**遊戲專區**。
- **Bangumi 同步**：匯入或雙向同步追番狀態；個人授權令牌加密存在伺服器。
- **自訂來源規則**：動畫、漫畫、小說都能加自己的 XPath 規則，也能用 AI 產生。

### 學習站（`learn.html`）
- 「內容包」瀏覽器：站長提供的預設包（例如 W3Schools）、自己建的包、用分享碼或 JSON 匯入別人的包；站長有預設包管理後台。

### 其他
- **音樂庫**（頂部動態島）：搜尋歌曲、收藏、循環播放，換頁不中斷；可「停止並關閉」。
- **自習室**：番茄鐘＋白噪音。
- **新手導覽**：主頁與 ACG 專區各一套，KazumiRules 那一步會帶你實際動手加來源。
- **篡改猴腳本**（`tampermonkey/web-library.user.js`）：任何網頁按 <kbd>Alt</kbd>+<kbd>B</kbd> 收藏、<kbd>Alt</kbd>+<kbd>N</kbd> 記事；沿用網站的登入。
- 手機、平板、桌機都能用（375–1920px），可「加到主畫面」。

### 匯出、備份與還原
- 匯出／匯入書籤（JSON）；**完整帳號備份**（個人資料與偏好、書籤、書架、紀錄、自訂規則、遊戲卡片、音樂庫、訂閱資料夾）可整份還原。備份不含密碼、登入憑證、AI key、Bangumi 令牌與推播裝置。

---

## 🔒 安全設計

- 密碼以 `scrypt` 加鹽雜湊；登入 token 只存 SHA-512 雜湊、30 天有效，帳號 API 一律依 `X-WL-Token` 判斷身分。
- 使用者的 AI key 與 Bangumi 令牌以 AES-256-GCM 加密（主金鑰在環境變數 `AI_KEY_SECRET`），API 只回末四碼。
- 對外請求一律經 `api/safe-fetch.js` 防 SSRF；Web Push 只接受白名單推播服務、內容端對端加密。
- 登入、註冊、忘記密碼有速率限制；「忘記密碼直接改新密碼」預設關閉。
- 靜態檔白名單：`data/`、`.env`、`api/`、`server.js` 無法下載。原始碼不含個人資料，站長帳號只從環境變數讀。

---

## 📁 目錄結構

```text
期末/
├── server.js                 # 伺服器入口：靜態檔白名單、API 派發、安全標頭、速率限制
├── index.html / acg.html     # 圖書館主頁、ACG 專區
├── learn.html / shelf.html   # 學習站（Vue）、公開書架唯讀頁
├── login.html                # 登入／註冊／忘記密碼
├── sw.js / manifest.webmanifest  # Service Worker（推播）、加到主畫面
├── css/                      # style.css（色系與全站）、three-3d.css、phase3d.css、push.css、reading-desk.css
├── js/                       # app.js（主邏輯）、three-*.js（3D）、learn.js、shelves.js、notifications.js、push.js、tour.js …
├── api/                      # sync.js（帳號、書籤、Bangumi 代理）、kazumi.js、manga.js、novel.js、custom-rules.js、
│                             # subscriptions*.js、packs.js、public-shelf.js、ai.js、push.js、reader.js、safe-fetch.js …
├── scripts/                  # test-*.js（測試）、gen-vapid.js、publish-deploy.js（同步部署倉庫）、setup-env.js（問答產生 .env）
├── tampermonkey/             # 篡改猴收藏腳本
├── data/                     # NeDB 資料庫檔（不進 git）
└── docs/                     # rebuild-spec.md（完整重建規格書）、phase0～6-spec.md（各階段規格與決議）
```

---

## 🚀 啟動與部署

需要 Node.js 24.24.0 以上（2026-12 安全更新版）。

### 本機（8090，展示用）

```bash
npm install
npm start          # http://localhost:8090
```

### Docker（8095，私用）

```bash
cp .env.example .env            # 依需要填入設定
docker compose up -d --build    # http://localhost:8095
```

資料存在 Docker volume `web-library-data`，和 8090 分開。**不要**執行 `docker compose down -v`（會刪掉資料）。在本機開 8090 時，右上角「Docker」選單可以啟動／停止／重建容器、設定站長帳號、開關本地 AI（Ollama）與改 Ollama 埠號（自動改 `.env` 並重建）。備份：`docker cp web-library:/app/data ./data-backup`。

### Render（HTTPS 展示站）

部署用的是另一個只放執行檔案的倉庫 [web-library](https://github.com/agm129134-bit/web-library)（含 `render.yaml`）。主倉庫更新後在 `期末` 執行：

```bash
node scripts/publish-deploy.js "D:/網頁圖書館/web-library-deploy" --push
```

免費方案每次重啟或重新部署都會清空資料（帳號、書籤、登入與推播裝置），需要用完整帳號備份手動還原。發站務公告：在 `announcements.json` 加一筆後同步部署倉庫，Render 與其他人自架的站（最多一小時內）都會收到。

### 環境變數（`.env`，完整說明見 `.env.example`）

| 變數 | 用途 |
|---|---|
| `PORT` | 埠號，預設 8090 |
| `OWNER_USER`（node）／`DOCKER_OWNER_USER`（Docker，容器內為 `OWNER_USER`） | 站長帳號：Docker 管理、預設包後台、本機 Ollama；展示站請留空。可用 `node scripts/setup-env.js` 問答產生 `.env` |
| `AI_KEY_SECRET` | 加密主金鑰（32 bytes base64）；沒設定就停用 AI 摘要，Bangumi 令牌也只能暫存在分頁 |
| `AI_PROVIDERS` / `DOCKER_OLLAMA_BASE_URL` | 開放的 AI 供應商；Ollama 位址 |
| `ENABLE_SCHEDULER` | 訂閱背景排程（Web Push 只在排程找到新書時送出） |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | Web Push 金鑰；留空自動產生存 `data/vapid.json`（`node scripts/gen-vapid.js` 可產生） |
| `ALLOW_PASSWORD_RESET` | 設 `true` 才開放忘記密碼直接改新密碼 |
| `DEFAULT_ADMIN_PASSWORD` | 第一次啟動建立的示範帳號 `demo` 的密碼 |
| `DANDANPLAY_APP_ID` / `DANDANPLAY_APP_SECRET`、`COPYMANGA_TOKEN` | 彈幕 API、拷貝漫畫（選填） |
| `PUBLIC_BASE_URL` | 這台伺服器對外的網址（組公開書架／內容包分享連結）；必須是同一台，指到別台會看不到書籤。站長也可以在「公開書架設定」視窗直接填，網頁設定優先 |
| `EPHEMERAL_DATA` | 設 `1` 時顯示展示站資料清空提醒條（Render 環境會自動偵測 `RENDER` 變數，無須手動設定） |
| `SITE_NOTICE` | 站務通知文字（最多 300 字）；會附加於展示站提醒條、置頂於通知鈴鐺「站務」分類並推播一次 |
| `UPSTREAM_ANNOUNCEMENTS_URL` | 上游公告網址：每小時讀一次原作者部署倉庫的 `announcements.json`，與本站公告合併、新的一則會推播；留空用官方網址，填 `off` 強制關閉；站長也能在網頁「訂閱資料夾與追更管理」視窗直接開關 |

### 測試

```bash
node scripts/test-push.js   # Web Push 加密與白名單
node scripts/test-ai.js     # AI 摘要請求與解析（測試替身）
```

---

更完整的規格（API、資料模型、各功能細節、踩過的坑）見 [`docs/rebuild-spec.md`](docs/rebuild-spec.md)。
