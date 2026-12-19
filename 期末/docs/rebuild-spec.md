# Web Library 完整重建規格書（給本地 AI 一次完成用）

> 版本：**2026-12-18 更新**（階段 0～7 全部完成，階段 7＝AI 館員助手與 2D 桌寵見 6.20；Render 已於 2026-12-11 部署：https://web-library-qufr.onrender.com；12-12 的修正與新增見文末「2026-12-12 修正與新增」）｜初版 2026-11-18｜整理來源：Antigravity 對話「Website Final Project Design」（約 17,500 步，含 90 份 Qwen 任務回報）、Antigravity 規劃檔（`project_plan_web_library.md`、`project_architecture_and_feature_summary.md`、`tasks.json`、`prompt_tasks.txt`）、Claude Code 23 個工作階段（11/04–11/16）、`WORK_LOG.md`、`TASK_HANDOFF_TO_CLAUDE.md`、`docs/qa-report-8095-2026-11-16.md`，以及目前 `main` 分支的程式碼。
>
> **怎麼用**：把第 0 節的「一次性總指令」整段貼給本地 AI（Qwen／DeepSeek／Antigravity 等），並把這份檔案當成附件或 context file 一起給它。第 1–10 節是規格本體，第 11 節是驗收清單，附錄是你下過的指令跟 AI 協作紀錄，供 AI 了解「為什麼這樣設計」。

---

## 0. 一次性總指令（直接複製貼上）

```text
你是資深全端工程師。請依照附件《Web Library 完整重建規格書》從零建立一個可執行的網站專案，
所有回覆、程式註解、介面文字一律使用「繁體中文（台灣用語）」，不要出現簡體字或中國用語（例如「視頻」要寫「影片」）。

【硬性限制】
1. 後端：Node.js（24.24.0 以上，package.json 寫 engines；Docker 用 node:24-alpine，Render 的 NODE_VERSION 設 24）原生 http 模組寫 server.js，不用 Express；核心套件為 nedb-promises，可視需要新增依賴。
2. 資料庫：NeDB（data/*.db），密碼用 crypto.scrypt 加鹽雜湊，不准存明文。
3. 前端：原生 HTML + Bootstrap 5.3.3 + Bootstrap Icons + GSAP 3.12.5（主頁與 ACG 頁用本地 js/vendor/gsap.min.js + ScrollTrigger.min.js，登入頁仍用 CDN），遊戲專區、觀看紀錄、學習站用 Vue 3 runtime 版（js/vendor/vue.runtime.global.prod.js），模板事先編譯（見下方「嚴格版 CSP」）。
4. 不使用 localStorage 存使用者資料；登入者資料一律存伺服器（NeDB），訪客只存 sessionStorage。
   唯一例外：「記住登入狀態 30 天」的 token。
5. 原始碼裡不能寫死任何個人帳號、密碼或個資；預設帳號一律叫 guest；擁有者帳號只從環境變數 OWNER_USER 讀。
6. 所有預設內容（預設歌曲、預設小說、預設漫畫）都留空，不要塞範例資料；只有遊戲專區有規格書列出的預設卡片。
7. 同一份程式碼要能同時跑三處：node server.js 在 8090（展示用）、Docker 對外 8095→容器 8090（擁有者私用）、Render 免費方案（HTTPS 展示站，用只放執行檔案的部署倉庫）；各站資料分開，差異只靠環境變數。
8. 前端第三方程式（Bootstrap、GSAP、three.js、Vue、driver.js、hls.js、JSZip）一律固定版本放 js/vendor/，不用 CDN。

【工作方式】
- 依規格書第 11 節的「里程碑 M1→M10」分批做（M10 是階段 0～7 加上的進階功能，見第 6.11～6.20 節），一次只做一個里程碑；每做完一個就：
  (a) node --check 所有 .js；(b) 啟動 8090 用瀏覽器實際點過該里程碑的功能；(c) 對照驗收清單打勾；
  (d) 沒問題才 git commit（訊息用繁體中文），再做下一個。
- 遇到規格沒寫清楚的地方，選最簡單、最不會出 bug 的做法，並在 docs/decisions.md 記下理由。
- 不要執行 docker compose down -v（會刪資料）；不要把 data/*.db、.env 加進 git。
- 第 9 節「踩過的坑」是過去真的發生過的 bug，實作時要主動避開。
- 全部完成後，做一次全站自我審查：安全（第 7 節）、RWD（375 / 768 / 1440 / 1920 / iPhone Duo）、深色模式、SPA 換頁、guest 與登入帳號兩種身分。
```

---

## 1. 專案總覽

| 項目 | 內容 |
|---|---|
| 名稱 | 個人化網頁收藏圖書館（Web Library）＋ ACG 媒體專區 ＋ 篡改猴快速收藏插件 |
| 用途 | 網站系統設計期末專題；之後也要能開放給其他人使用 |
| 解決的痛點 | 書籤雜亂、跨裝置不同步、難分類與預覽；把追番、看漫畫、看小說、聽音樂、遊戲攻略集中在同一個站 |
| 頁面 | `login.html`（登入/註冊/忘記密碼）、`index.html`（圖書館主頁）、`acg.html`（ACG 專區）、`learn.html`（學習站／內容包）、`shelf.html`（公開書架唯讀頁） |
| 換頁 | SPA 無縫換頁（`seamlessNavigateTo`），音樂不中斷 |
| 語言 | 繁體中文（台灣用語） |

---

## 2. 技術棧

| 層級 | 技術 | 備註 |
|---|---|---|
| 後端 | Node.js 原生 `http` + 模組化路由 `api/*.js` | 一開始用 Express，後來為了 Render/老師範例改來改去，**最終定案：原生 http**，入口 `server.js` |
| 資料庫 | `nedb-promises`（NeDB） | 老師上課教的；取代早期的 `data/*.json`（資料庫維持 NeDB，不遷移） |
| 套件依賴 | `nedb-promises`（`^6.2.4`）、`@mozilla/readability`（`0.6.0`）、`linkedom`（`0.18.15`） | `@mozilla/readability` 與 `linkedom` 供 `api/reader.js` 抽取純文字正文（固定版本、不用 `^`） |
| 密碼 | `crypto.scrypt` 加鹽雜湊 | 16 bytes 隨機鹽、64 bytes 雜湊，存成 `scrypt:<鹽>:<雜湊>`；舊明文密碼登入時自動升級 |
| 前端框架 | 原生 JS（非模組化，全域 `window.xxx` 函式）+ Bootstrap 5.3.3 | 若重建可拆模組，但功能與 DOM id 要對得上 |
| 動畫 | GSAP 3.12.5 | 主頁、ACG、登入頁、書架、關於頁、輪播圖 |
| 視覺特效 | React Bits 風格的 Spotlight 聚光燈卡片、Border Glow 邊框微光（用原生 JS/CSS 實作，可在設定開關） | |
| 遊戲專區 | Vue 3 runtime build（`js/vendor/vue.runtime.global.prod.js`）＋預先編譯的 render 函式（`js/vue-templates.js`） | |
| 影音 | hls.js（m3u8）、Bilibili 內嵌、彈幕引擎自製 | |
| 電子書 | JSZip（解析 EPUB），TXT 章節切分 | 本機上傳的小說存 IndexedDB |
| 瀏覽器插件 | Tampermonkey userscript `tampermonkey/web-library.user.js`（目前 v1.14.0，`@connect` 含 `onrender.com`；收藏視窗有「存到」下拉選單，列出曾登入過的站——預設 8090／8095，以及頁面有 `apple-mobile-web-app-title=Web Library` 且主機在白名單的站（例如 Render）——預設上次選的，只送選定那台、失敗不改送別台；Alt+N 記事本存到同一個位置；v1.13.0 起 Alt+B 收藏視窗開著時按 Esc 關閉（只在開著時掛捕獲階段監聽，關閉即移除），封面預覽框高 clamp(120px,26vh,210px)、深色底、`object-fit: contain`，◀ ▶ 在圖片兩側外面；v1.14.0 起「存到」選單旁有「移除」鈕，確認後忘掉該站在 `wl_tokens` 的登入憑證（不動伺服器上的帳號，再到該站登入會回來），若是上次選的也一併清掉 `wl_last_target`） | |
| 部署 | Docker（`node:24-alpine`）、docker compose；GitHub 主倉庫（含 `docs/`）＋公開部署倉庫 `web-library`（只放執行檔案，`node scripts/publish-deploy.js <資料夾> --push` 同步，附 `render.yaml`）；Render 免費方案 | 主倉庫更新不會自動同步到部署倉庫 |
| 3D／導覽 | three.js（`js/vendor/three.module.min.js`，第一次用到才載入）、driver.js 1.14.0（新手導覽） | |
| PWA／推播 | `sw.js`（只做推播）、`manifest.webmanifest`、Web Push（RFC 8291／8292，只用 Node `crypto`） | |

---

## 3. 目錄結構

```text
期末/
├── server.js              # 原生 http：靜態檔白名單、API 派發、安全標頭、速率限制、例外防線
├── package.json           # 核心依賴 nedb-promises（可視需要新增依賴）；scripts.start = node server.js；engines.node = ">=24.24.0"；devDependencies 只有 vue 3.5.48（編譯 Vue 模板用，scripts.build:vue；版本要和 js/vendor 的 runtime 相同）
├── Dockerfile / docker-compose.yml / .dockerignore / .env.example
├── index.html  acg.html  login.html  favicon.svg  favicon.ico
├── css/style.css  css/reading-desk.css  css/three-3d.css  css/phase3d.css   # reading-desk.css：3B；three-3d.css：3C；phase3d.css：3D 學習站／公開書架／主題書架抽屜樣式
├── css/csp-migrated.css  css/acg-page.css  css/login-page.css  css/error-page.css   # 嚴格版 CSP：原本的 style= 屬性改成的 class、acg／login 頁原本 <style> 區塊、404 頁樣式
├── css/push.css  css/ai-mascot.css   # push.css：階段 4 推播權限介面；ai-mascot.css：階段 7 桌寵與 AI 館員對話窗
├── css/vendor/  (bootstrap.min.css、bootstrap-icons.min.css、driver.css)
├── js/
│   ├── csp-actions.js     # 嚴格版 CSP 事件分派器：data-on-* 直接綁到元素（MutationObserver）、WLActions.register 白名單、data-style、圖片備援；每頁 <head> 第一支
│   ├── appearance-init.js # 渲染前先設色系與深淺色（原本五頁 <head> 的內嵌 script），同步載入避免閃爍
│   ├── auth-guard.js  gsap-reduced-motion.js  login-head.js  login.js   # 原本各頁的內嵌 script 抽出來的檔案（登入檢查、減少動態、登入頁）
│   ├── vue-templates.js   # 自動產生（npm run build:vue），三份 Vue 模板預先編譯好的 render 函式，請勿手改
│   ├── app.js             # 全站主邏輯（書籤、SPA、劇院、彈幕、漫畫、小說、音樂、通知、設定）
│   ├── acg.js             # ACG 專區（輪播、每週時間表、Bangumi fallback）— 必須是獨立檔，不能寫在 acg.html 內嵌 script
│   ├── notifications.js   # 階段 2：導覽列通知鈴鐺、首頁「新書到館」時間軸與訂閱資料夾管理視窗
│   ├── reading-desk.js    # 閱覽檯的「內容摘要」（非 AI）與空著時的「隨機推薦一本」（renderPick；階段 6 第 18 項取代原本的最近閱覽）
│   ├── ai-summary.js      # 階段 3B：閱覽檯 AI 摘要按鈕與「AI 摘要設定」視窗（window.AiSummary、openAiSettings）
│   ├── three-stage.js     # 階段 3C：three.js 共用核心（懶載入 js/vendor/three.module.min.js、WebGL／減少動態偵測、分頁隱藏暫停、Canvas 中日文貼圖、dispose）
│   ├── three-book.js      # 階段 3C：書架抽書開書（3D 900ms 抽出轉正翻開＋HTML 雙頁疊層與 2D 備援）
│   ├── three-tower.js     # 階段 3C：積讀書塔（readLater 書籤 3D 書塔最多 30 本＋2D 完整清單）
│   ├── three-anime-box.js # 階段 3C：ACG 動畫盒（Bangumi 想看收藏，≥2010 BD 盒／<2010 DVD 盒＋2D 清單）
│   ├── learn.js           # 階段 3D：learn.html Vue 3 學習站與內容包管理（含僅 OWNER_USER 可見之預設包後台）
│   ├── shelf.js           # 階段 3D：shelf.html 免登入唯讀公開書架頁（noindex、分類篩選與搜尋）
│   ├── shelves.js         # 階段 3D：主頁主題書架左側抽屜（Q27）、書籤所屬書架／公開覆寫、公開書架設定視窗（Q28）
│   ├── custom-rules.js    # 自訂來源規則 UI（含「給 AI 的規則生成指令」、KazumiRules 倉庫匯入與檢查更新、API 模式規則）
│   ├── push.js            # 階段 4：Web Push 權限介面、裝置管理、點推播後捲到新書到館
│   ├── island-dodge.js    # 音樂動態島與導覽列按鈕重疊時移到導覽列下方（實際量測）
│   ├── tour.js            # 新手導覽（driver.js）；ACG 導覽的 KazumiRules 步驟帶使用者動手匯入
│   ├── appearance.js      # 外觀與版面設定抽屜（色系、深淺色、區塊排序／隱藏）
│   ├── site-viewer.js  continue-reading.js  command-palette.js  study-room.js  bookmark-import.js   # 階段 1：站內開啟網頁、繼續閱讀、Ctrl+K、自習室、匯入書籤
│   ├── scroll-reveal.js   # 捲動進場動畫共用模組（GSAP ScrollTrigger，index／acg 共用）
│   ├── site-info.js       # 共用 GET /api/site-info（各模組不再各自 fetch）
│   ├── feedback.js  ephemeral-notice.js   # 回報問題／GitHub 倉庫連結、展示站資料清空提醒條
│   ├── mascot-roster.js   # 階段 7：8 位 AI 娘資料總表、resolveMascotId（與 api/ai.js 一致）、待機彩蛋設定
│   ├── ai-mascot.js       # 階段 7：跨頁 2D 桌寵與 AI 館員對話窗（index／acg／learn 載入）
│   └── vendor/  (bootstrap.bundle、gsap＋ScrollTrigger、three.module、vue.runtime、driver.js、hls、jszip，附 LICENSES)
├── api/
│   ├── db.js              # NeDB 集合初始化、預設 guest／demo 帳號
│   ├── auth.js            # token 發放、驗證（X-WL-Token）、撤銷
│   ├── sync.js            # 帳號、書籤、書架、音樂、遊戲、自訂規則、Bangumi 狀態/時間表快取/代理、截圖上傳
│   ├── bookmarks-import.js # 書籤匯入解析（Netscape HTML / JSON）、網址去重合併與共用書籤清理
│   ├── reader.js          # 站內開啟檢查（影片轉嵌入 / 標頭判斷）與純文字正文抽取＋非 AI 摘要
│   ├── rules-catalog.js   # KazumiRules 規則目錄（6 小時快取）與單條規則下載驗證
│   ├── subscriptions.js   # 階段 2：訂閱資料夾、排程器（ENABLE_SCHEDULER）與站內通知／新書到館 API
│   ├── subscriptions-checker.js # 階段 2：網站（RSS／Atom／雜湊）、動畫、漫畫、小說更新檢查引擎
│   ├── push.js            # 階段 4：Web Push 裝置訂閱 API、VAPID 金鑰載入、新書到館合併推播
│   ├── push-endpoints.js  # 階段 4：推播服務網址白名單（防 SSRF）
│   ├── web-push-crypto.js # 階段 4：RFC 8291 aes128gcm 加密＋RFC 8292 VAPID（ES256 JWT），只用 Node crypto
│   ├── kazumi.js          # 動畫搜尋/選集/播放解析、彈幕、串流代理、自訂規則
│   ├── manga.js           # 漫畫搜尋/章節/圖片、圖片防盜鏈代理、自訂規則
│   ├── novel.js           # 日本小說（syosetu、kakuyomu）、自訂規則
│   ├── custom-rules.js    # 使用者自訂規則的伺服器端執行器
│   ├── xpath-lite.js      # 給規則用的輕量 XPath
│   ├── safe-fetch.js      # 對外抓取的 SSRF 防護（擋內網、IPv4 相容 IPv6、6to4、Teredo）
│   ├── packs.js           # 階段 3A：內容包 CRUD、分享碼、匯入匯出、系統預設包同步與後台（OWNER_USER）
│   ├── pack-defaults.js   # 階段 3A：系統預設內容包設定檔（W3Schools 教學連結），啟動時依 version 寫入 packs.db
│   ├── bangumi-token.js   # 階段 6 第 23 項：Bangumi 個人授權令牌 AES-GCM 加密存在 ai.db
│   ├── ai.js              # 階段 3B：AI 摘要（供應商 Gemini／OpenAI／Claude／OpenCode Go／Ollama、金鑰 AES-GCM 加密、/api/ai/*）
│   ├── public-shelf.js    # 階段 3A：公開書架唯讀 API（免登入、限流、不回帳號名稱）
│   ├── docker.js          # Docker 狀態與一鍵操作（只有 OWNER_USER 能用）
│   ├── owner.js           # 站長帳號（OWNER_USER）共用判斷與清洗規則
│   ├── announcements.js   # 站務公告 API（讀 announcements.json）＋上游公告與啟動推播
│   ├── site-settings.js   # 站長整站設定（data/site-settings.json，原子寫入）與 /api/mascot/config
│   └── game-defaults.js   # 遊戲專區預設卡片
├── rules/AGE.json  rules/7sefun.json  rules/LICENSE-KazumiRules.txt   # 舊的內建規則檔與 MIT 授權檔；階段 6 起不再預設載入，動畫來源改由使用者從 KazumiRules 倉庫匯入
├── sw.js  manifest.webmanifest  images/icons/   # Service Worker（推播）、加到主畫面設定與圖示
├── announcements.json   # 站務公告（每次加功能或修 bug 加一筆，跟著程式碼部署）
├── learn.html  shelf.html                       # 學習站、公開書架唯讀頁
├── vue-templates/learn.html  watch-history.html  game-hub.html   # Vue 模板原始檔（學習站、觀看紀錄、遊戲專區），改完要 npm run build:vue
├── scripts/build-vue-templates.js   # 用 @vue/compiler-dom 把 vue-templates/*.html 編譯成 js/vue-templates.js
├── scripts/test-ai.js     # 階段 3B：AI 供應商請求／回應／加解密測試（測試替身，不連網）：node scripts/test-ai.js
├── scripts/test-push.js   # 階段 4：Web Push 加密（RFC 8291 測試向量）、VAPID、白名單
├── scripts/test-ai-live.js  scripts/gen-vapid.js  scripts/publish-deploy.js  scripts/setup-env.js   # 真 key 實測、產生 VAPID 金鑰、同步部署倉庫、問答產生 .env
├── scripts/test-mascot-backend.js  scripts/test-body-utf8.js  scripts/test-shared-utils.js   # 階段 7 桌寵後端、請求內容 UTF-8 切塊、共用工具回歸測試
├── tampermonkey/web-library.user.js
├── images/  (kazumi_logo.png、tachimanga_logo.png、docker_logo.png；mascot/<id>/ 8 位 AI 娘 7 狀態＋待機彩蛋 WebP 與 manifest.json)
├── data/    (*.db，不進 git)
└── docs/
```

---

## 4. 資料模型（NeDB）

| 檔案 | 集合 | 主要欄位 |
|---|---|---|
| `accounts.db` | 帳號 | `username`（唯一，長度上限）、`passwordHash`、`salt`、`nickname`、`avatar`（預設頭像 id 或 `data:image`）、`defaultSort`、`defaultCategory`、`spotlightPref`、`darkMode`、`palette`（`oak`／`walnut`／`birch`／`classic`，預設 `classic`）、`layoutPref`（`{ order: string[], hidden: string[] }`，預設空陣列）、`tourSeen`（整數 0～1000，預設 0）、`studyPref`（`{ focusMin: 5–90［25］, shortMin: 1–30［5］, longMin: 5–60［15］, longEvery: 2–8［4］, noise: 'off'｜'white'｜'pink'｜'brown'［'off'］, volume: 0–100［40］}`）、`themeShelves`（階段 3A：`[{ id: ^shf_[a-z0-9]{6,20}$, name 1–30 字, icon（16 個 Bootstrap 圖示白名單，預設 bi-bookshelf）, order 0–1000 }]`，最多 30 個）、`publicShelf`（階段 3A：`{ enabled, code: 24 字元 base64url｜null, categories: { web, video, anime, manga, other } }`，皆預設 false，`note` 永遠不公開；code 只由伺服器產生）、`createdAt` |
| `sessions.db` | 登入憑證 | `tokenHash`（階段 6 改存 **SHA-512** 雜湊；查詢時相容舊 SHA-256 並就地升級為 SHA-512）、`username`、`expiresAt`（30 天） |
| `bookmarks.db` | 書籤 | `user`、`id`、`title`、`url`（只收 http/https）、`category`（web / video / anime / manga / other / note）、`description`、`cover`、`favicon`、`tags[]`、`pinned`、`clicks`（從 0 起算）、`createdAt`、`lastVisited`（合法 ISO 時間字串或 `null`）、`updatedAt`（合法 ISO 時間字串或 `null`）、`readLater`（階段 3A，只有 `true` 才算，預設 `false`）、`readLaterAt`（`readLater` 為真時的 ISO 時間，缺值補現在時間；否則 `null`）、`shelves`（主題書架 id 陣列，格式同 `themeShelves.id`，去重、最多 10 個）、`publicOverride`（`'show'`｜`'hide'`｜`null`）、`aiSummary`（階段 3B，`{ text 1–600 字, points[] ≤5 筆各 ≤160 字, provider（已知供應商 id）, model ≤100 字, createdAt ISO }` 或 `null`，格式不合清成 `null`；由 `/api/ai/summarize` 寫入，整批同步與篡改猴單筆更新都保留）。篡改猴單筆更新已存在的網址時沿用原本的 `id`、`createdAt`、`clicks`（取較大值），沒帶 `pinned` 就保留原值 |
| `ai.db` | AI 摘要金鑰與偏好（階段 3B） | `user`（唯一）、`keys`（`{ 供應商 id: { iv, tag, data（AES-256-GCM 密文，AAD＝帳號＋供應商）, last4, updatedAt } }`）、`prefs`（`{ provider, models: { 供應商: 模型 } }`）、`ocSession`（OpenCode Go 的 `x-opencode-session`）、`bangumi`（階段 6 第 23 項：Bangumi 個人授權令牌 `{ iv, tag, data, last4, bgmUser, updatedAt }`，AAD＝帳號＋`bangumi`）、`updatedAt`；獨立集合，所以 `publicUser()`、個人資料 API、完整備份天然不含 key 與令牌；刪帳號一併刪除 |
| `bookshelf.db` | 書架 | `user`、`manga[]`、`novel[]`、`mangaHistory[]`（最多 20 筆）、`animeHistory[]` |
| `music.db` | 音樂庫 | `user`、`tracks[]`（`id`、`title`、`artist`、`cover`、`src`、`duration` 秒） |
| `games.db` | 遊戲專區 | `type: 'default' | 'user'`、`user`、卡片欄位（`title`、`url`、`badge`、`tags`、`desc`、`openInNewTab`） |
| `subscriptions.db` | 訂閱資料夾 | `user`（唯一）、`folders[]`（不限數量，保護上限 1000）、`items[]`（上限 100；支援 `website`／`anime`／`manga`／`novel`、檢查週期 60–10080 分鐘與最新基線）、`lastManualCheckAt`、`updatedAt` |
| `notifications.db` | 站內通知 | `user`（唯一）、`items[]`（上限 100 筆，超過自動淘汰最舊，依 `subId+itemKey` 去重）、`updatedAt` |
| `push.db` | Web Push 裝置訂閱（階段 4） | `user`（唯一）、`hideContent`（鎖定畫面隱藏內容）、`devices[]`（上限 10 台，超過移除最久沒送達的：`id`（`pd_…`）、`endpoint`（必須在白名單）、`keys{p256dh,auth}`、`label`、`createdAt`、`lastSuccessAt`、`failCount`）、`updatedAt`；同一 endpoint 換帳號登記時從舊帳號移除；綁定裝置所以**不進完整帳號備份**；刪帳號一併刪除。VAPID 金鑰另存 `data/vapid.json`（環境變數優先） |
| `packs.db` | 內容包（階段 3A） | `type: 'pack'`：`id`（`pk_…`；系統包 `sys_…`）、`owner`（帳號或 `system`）、`name` 1–60、`description` 0–300、`visibility`（`private`｜`public`）、`system`、`items[]`（上限 200；`kind: link｜anime｜manga｜novel`、`title`、`url`、`source`、`sourceId`、`cover`）、`shareCode`（只有公開時存在，24 字元）、`origin`（匯入時記 `{ name, importedAt }`，不記對方帳號）、`version`（每次儲存 +1）；`type: 'prefs'`：`owner`、`enabledSystem[]`（使用者開啟的預設包，預設全關）。每帳號最多 50 個包；索引 `id` 唯一、`owner`、`shareCode` 唯一＋sparse |
| `data/uploads/` | 篡改猴截圖 | 檔名綁使用者 |
| 自訂來源規則 | 存在帳號資料下（`/api/user/custom-rules`），每條規則記錄 `owner` |

規則：刪帳號時要連同書籤、書架、音樂、遊戲卡片、訂閱與通知、內容包與預設包開關（`deleteUserPacks`）、頭像、session 一起刪，避免同名新帳號「繼承」舊資料。保留帳號名稱 `guest`、`訪客`、`default`、`system`（系統預設包的 owner）不能註冊。

---

## 5. 後端 API

所有帳號相關 API 需帶 `X-WL-Token`；伺服器**只用 token 決定是誰**，不相信 `?user=` 或 body 的 `user`。沒帶有效 token 的寫入一律 401。

| 路由 | 用途 |
|---|---|
| `GET/HEAD /api/health` | 健康檢查（給 UptimeRobot 監控用）；不需登入、不碰資料庫、不寫檔，固定回 200 與 `{"ok":true}` |
| `POST /api/user/register`、`/login`、`/logout` | 註冊（保留名稱 guest／訪客／default／system 不可用）、登入（發 token，回傳使用者資料含 `palette`、`layoutPref`、`tourSeen`、`studyPref`、`themeShelves`、`publicShelf`）、登出（撤銷 token） |
| `POST /api/user/reset-password` | 忘記密碼；只有 `ALLOW_PASSWORD_RESET=true` 才開放，否則一律回同一個 403 |
| `GET/POST /api/user/profile` | 暱稱、密碼、頭像、偏好（預設排序、預設分類、Spotlight、深色模式、色系 `palette`［`oak`／`walnut`／`birch`／`classic`，預設 `classic`］、版面設定 `layoutPref`［`{ order, hidden }`，區塊 id 限 `^[a-z0-9-]{1,32}$`，各最多 30 項、序列化上限 4KB，預設皆空陣列］、新手導覽進度 `tourSeen`［整數 0～1000，預設 0］、自習室偏好 `studyPref`［缺欄補預設，超範圍回 400］、主題書架 `themeShelves`［整份覆蓋，格式錯回 400］、公開書架 `publicShelf`［只收 `enabled`、`categories`，不接受前端指定代碼；開啟時若沒有代碼自動產生］） |
| `POST /api/user/public-shelf` | 階段 3A：`{ enabled?, categories?, regenerate? }`（登入）；第一次開啟或 `regenerate:true` 產生 24 字元隨機碼，舊碼立即失效；關閉後再開沿用原代碼 |
| `GET /api/public-shelf/:code` | 階段 3A：公開書架唯讀資料（免登入、同 IP 每分鐘 30 次、`X-Robots-Tag: noindex`）；`enabled` 為真才回，否則一律 404；項目＝`(categories[分類] 且 publicOverride≠'hide') 或 publicOverride='show'`，排除 `note`，只回 `title`、`url`、`cover`（http(s) 或本站截圖路徑）、`category`、`tags`，加暱稱（沒填或等於帳號名稱時顯示「匿名書架」）與 `updatedAt`，最多 500 筆 |
| `GET /api/packs/admin/status` | 第 16 項：一律 200 `{ ok, isOwner }`，學習站用來判斷要不要顯示預設包後台（不再用 admin/system 試探留 403） |
| `GET/POST/DELETE /api/packs*` | 階段 3A 內容包：`GET /api/packs`（訪客只回系統包）、`POST /api/packs`（新增／修改自己的包）、`DELETE /api/packs/:id`、`POST /api/packs/:id/share`、`GET /api/packs/shared/:code`（免登入、不回 owner、同 IP 每分鐘 30 次）、`POST /api/packs/import`（`{ code }` 或 `{ json }`，body ≤ 512KB）、`GET /api/packs/:id/export`（`{ format:'web-library-pack', version:1, pack }`）、`POST /api/packs/system-prefs`；後台 `GET/POST /api/packs/admin/system`、`GET /api/packs/admin/export-defaults` 只限 `OWNER_USER`（未設定一律 403）；網址經 `assertUrlShape`，不安全回 403 |
| `POST /api/user/delete`、`/api/user/clear` | 刪除帳號、清空資料 |
| `GET/POST /api/user/bookmarks`、`/api/bookmarks` | 書籤同步（保留合法 ISO `lastVisited` 與 `updatedAt`）；篡改猴寫入（單筆模式依網址更新時，沒帶的 `lastVisited`、`readLater`／`readLaterAt`、`shelves`、`publicOverride` 保留原值） |
| `POST /api/ai/explain` | ACG 區「AI 解說」：`{ kind: anime|manga|video, title, desc? }`，用解說提示詞（作品在講什麼、看點，不劇透、認不出不編），結果不存（前端這頁記在記憶體）；限流、金鑰與供應商規則同 summarize。書籤分類是動畫／漫畫／影片時（`explainKindOf`：category，再看標籤與網址），summarize 也改用解說，輸入＝書名＋備註＋標籤＋網頁正文（抓不到也照樣解說），`aiSummary.mode = 'explain'`，按鈕與卡片標題顯示「AI 解說」。入口：閱覽檯／3D 書頁、ACG 首頁輪播、動畫播放視窗標題列、漫畫選定作品區；第 31 項起另有「播放來源」視窗資訊列的「AI 解說」（`window.explainKazumiSources()`：片名取搜尋框，`desc` 附各來源搜到的作品名稱最多 30 個，請 AI 說明哪個是正篇／劇場版／OVA／續作）與「漫畫搜尋與章節選集」每筆搜尋結果的「AI」按鈕（`desc` 為作者＋簡介） |
| `GET/POST/DELETE /api/ai*` | 階段 3B AI 摘要：`GET /api/ai/status`（訪客可；回是否啟用、停用原因 `no-secret`／`no-providers`、各供應商與預設模型，登入者另有 `hasKey`／`last4`／`keyBroken` 與預設供應商；Ollama 只給 `OWNER_USER`）、`POST /api/ai/key`（`{ provider, key }`，8～400 個可見 ASCII，加密後存 `ai.db`，回應只有末四碼）、`DELETE /api/ai/key/:provider`、`POST /api/ai/prefs`（`{ provider, model?, makeDefault? }`）、`POST /api/ai/test`（極短請求驗證 key 與模型）、`POST /api/ai/summarize`（`{ bookmarkId }`，用伺服器上的書籤網址抽正文、輸入最多 12,000 字，`note` 類用備註且需 ≥50 字；結果寫回該書籤的 `aiSummary`）；除 status 外都需登入；`AI_KEY_SECRET` 沒設定回 503「站長尚未開啟 AI 摘要」；同帳號同時 1 筆、summarize 每分鐘 5 次、test 每分鐘 3 次（429） |
| `POST /api/bookmarks/import` | 書籤匯入（支援瀏覽器 Netscape HTML 與本站 JSON，內容上限 5MB、單次最多 3,000 筆、帳號總數上限 10,000 筆，網址僅驗 http/https 與不含帳密、允許 localhost／內網，分類正規化為 `web`／`video`／`anime`／`manga`／`other`／`note` 且預設依網域推斷為 `web`，依正規化網址去重並合併標籤；`mode:'merge'` 需登入，`mode:'preview'` 訪客可用且回傳清理後 `items`） |
| `POST /api/bookmarks/screenshot`、`GET /api/bookmarks/screenshot/:id` | 篡改猴截圖 |
| `GET /api/reader/check`、`GET /api/reader/extract` | 站內開啟檢查（YouTube／Bilibili 官方嵌入轉換、回應標頭 `X-Frame-Options`／CSP `frame-ancestors`／HTTP 混合內容判斷）與純文字正文抽取＋非 AI 摘要（免登入，同 IP 每分鐘限流 20 次，結果 LRU 快取 30 分鐘／200 筆） |
| `GET /api/rules/catalog`、`GET /api/rules/catalog/:name` | 抓取 `Predidit/KazumiRules`（MIT）規則目錄（伺服器快取 6 小時）與單條規則驗證下載（`:name` 限 `^[A-Za-z0-9_-]{1,40}$` 且須在 index 內，驗證失敗回 422；伺服器不保存規則） |
| `GET/POST/DELETE /api/subscriptions*`、`GET/POST/DELETE /api/notifications*` | 階段 2 訂閱資料夾、訂閱項目 CRUD、手動立即檢查（單筆冷卻 30 秒／全帳號冷卻 5 分鐘，超過回 429）、完整備份還原（`/api/subscriptions/restore`）、新書到館時間軸（上限 100 筆、依類型篩選）、未讀數查詢與單筆／全部已讀；皆需登入（訪客回 401）；背景排程由 `ENABLE_SCHEDULER=true` 控制（預設關閉） |
| `GET/POST/PUT /api/push*` | 階段 4 Web Push：`GET /api/push/config`（免登入，回 `enabled`、`publicKey`）、`GET /api/push/devices`（用 `X-Push-Endpoint` 標頭標出哪台是目前裝置；不回 endpoint 與金鑰）、`POST /api/push/subscribe`（瀏覽器 `PushSubscription.toJSON()`＋`label`）、`POST /api/push/unsubscribe`（`{ id }` 或 `{ endpoint }`）、`POST /api/push/test`（對自己的裝置送測試推播，冷卻 30 秒）、`PUT /api/push/settings`（`{ hideContent }`）；除 config 外都需登入；推播停用時回 503；body 上限 8 KB |
| `GET/PUT/DELETE /api/bangumi/token` | 階段 6 第 23 項：登入帳號的 Bangumi 令牌加密存伺服器；GET 回 `canStore`／`hasToken`／`last4`／`bgmUser`，PUT `{ token }` 先向 Bangumi `/v0/me` 驗證再存，DELETE 刪除；其他 `/api/bangumi/*` 代理收到 `__server__` 代號時由伺服器換成真正的令牌（`resolveBgmToken`）；需登入 |
| `GET /api/site-info` | 階段 6 第 25 項：免登入，回 `{ ok, publicBaseUrl, ownerConfigured }`（`PUBLIC_BASE_URL` 只收 http／https、去結尾斜線，前端組公開書架與內容包分享連結用；站長在網頁設定的值〔`data/site-settings.json` 的 `publicBaseUrl`〕優先於 `.env`；`ownerConfigured` 只回有沒有設 `OWNER_USER`，不回帳號名稱，沒設時主頁使用者選單顯示 `#ownerSetupHint` 提示） |
| （回報問題，2026-12-11） | `site-info` 另回 `repoUrl`：環境變數 `REPO_URL`（只收 `https://github.com/擁有者/倉庫`），沒設時用 Render 自動提供的 `RENDER_GIT_REPO_SLUG`；都沒有回空字串。`js/feedback.js`（index／acg／learn／shelf 都載入）：有 repoUrl 才顯示使用者選單「回報問題」「GitHub 倉庫」、頁尾連結、Ctrl+K 兩個動作；回報視窗（標題必填、描述、重現步驟、可勾選附上頁面／瀏覽器／畫面大小，不含帳號）送出後開 `<repo>/issues/new?labels=bug&title=[回報] …&body=…`，網址超過 7000 字元就截短內文；標題欄（第 39 項）是會自動長高的單列 textarea（不允許換行，Enter 送出、貼上多行壓成一行），下方顯示「N／120 字」，送出時空白壓成單一空格並截到 120 字（GitHub Issue 標題上限 256，加上「[回報] 」仍遠低於上限）；沒有 Bootstrap 的 shelf.html 直接開新增 Issue 頁。回報不存在本站 |
| （關於本站第 5 頁，2026-12-11） | 「關於本站」書本視窗加 Chapter 05「🖥️ 在自己電腦架設」（`TOTAL_FLOATING_PAGES = 5`）：Node.js（8090）與 Docker（8095）兩種步驟、setup-env.js、Ollama 的 `OLLAMA_HOST`、篡改猴、線上版資料會清空的提醒。`git clone` 網址與 README 連結由 `js/feedback.js` 依 `repoUrl` 填入（`data-wl-repo-git`／`data-wl-repo-link`／`data-wl-repo-only`），沒設倉庫網址時顯示「<GitHub 倉庫網址>」 |
| `POST /api/ai/chat`、`GET/POST /api/mascot/config` | 階段 7：AI 館員問答（唯讀，限流與摘要共用）與站長整站桌寵開關，細節見 6.20 |
| `GET /api/announcements`、`GET/POST /api/announcements/upstream` | 站務公告（公開）與站長的上游公告開關，細節見文末「站務公告」兩節 |
| `GET/POST /api/site-info/public-url` | 站長在網頁設定分享用公開網址：GET 一律 200 `{ isOwner, ownerConfigured, url, envUrl?, saved? }`（`envUrl`、`saved` 只給站長）；POST 只限 OWNER_USER（否則 403，不回 401），只收 http／https，存進 `data/site-settings.json` 並優先於 `.env` |
| `GET/POST /api/user/bookshelf`、`/api/bookshelf` | 漫畫/小說書架、閱讀歷史 |
| `GET/POST /api/user/music`、`/api/user/music/search`、`/api/music*` | 音樂庫與線上搜尋（網易雲音樂搜尋→injahow meting 取完整音源；iTunes 備援） |
| `GET/POST /api/user/games` | 遊戲專區卡片（預設＋個人） |
| `GET /api/user/games/admin/status`、`PUT …/admin/defaults`、`POST …/admin/reset`、`GET …/admin/export` | 遊戲專區站長後台（2026-12-12）：status 一律 200 `{ isOwner }`；其餘僅 OWNER_USER（沒設 403、沒登入 401、非站長 403）。defaults 整份覆寫全站預設卡（最多 100 筆，`cleanGameCard` 清洗、id 空自動產生 `game_`＋8 碼 hex、重複 id 丟後者），reset 重新讀 `api/game-defaults.js`，export 回可直接覆蓋 `api/game-defaults.js` 的檔案文字。前端在遊戲專區視窗標頭有「站長後台」（僅站長），同視窗切換檢視、草稿編輯後按「儲存變更」整份送出。後台改的只存這台伺服器的 games.db，Render 重新部署會回到程式檔版本，要永久保留需匯出貼回 `api/game-defaults.js` |
| `GET/POST /api/user/custom-rules` | 自訂來源規則 |
| `GET /api/bangumi/status`、`/calendar` | Bangumi 連線狀態探測（免登入，5 秒逾時，記憶體快取 60 秒）與每週放送時間表伺服器快取（6 小時新鮮；Bangumi 失效時回最後一份快取並標 `stale:true`，從未成功過回 503） |
| `GET /api/bangumi/search`、`/me`、`/collection`、`/episodes` | Bangumi 代理與雙向同步 |
| `GET /api/bangumi/wish` | 階段 3C（登入限定，已加入 `AUTH_PREFIXES`）：用請求標頭 `Authorization: Bearer <Bangumi Token>` 讀取 Bangumi「想看」動畫（上限 200 筆），依播出年份分組（≥2010 `bd`、<2010 或無年份 `dvd`），依帳號記憶體快取 1 小時（`?refresh=1` 重抓）；斷線有快取回 `stale:true`，無快取回 503 |
| `GET /api/kazumi/search`、`/resolve`、`/rules`、`/rule-search`、`/rule-episodes`、`/rule-play`、`/stream-proxy`、`/danmaku`、`/bilibili-playurl`、`/api/kazumi/custom-*` | 動畫；`/search` 打 Bangumi v0 `POST /v0/search/subjects`（`type:[2]`、`nsfw:false`、最多 25 筆），舊版 `GET /search/subject/{q}` 2026-12-12 起不回應 |
| `GET /api/manga/search`、`/chapters`、`/pages`、`/proxy`、`/api/manga/custom-*` | 漫畫 |
| `GET /api/novel/search`、`/chapters`、`/content`、`/api/novel/custom-*` | 小說 |
| `GET /api/docker/status`、`POST /api/docker/action` | Docker 狀態/啟動/關閉/更新/移除（只限 OWNER_USER；未設定時停用） |
| `GET/POST /api/docker/owner` | 階段 5：讀／設定 `.env` 的 `DOCKER_OWNER_USER`（8095 的站長；`{ owner }`，空字串＝清除，清洗規則同 `OWNER_USER`、最多 32 字、不可為 default），只改那一行（保留換行格式，先寫 `.env.tmp` 再改名），容器已建立就接著 `docker compose -p web-library up -d` 套用；權限同其他 Docker API，容器內停用。前端是 Docker 選單的「設定站長帳號」（`setDockerOwner`，打開選單時顯示目前站長）。GET 另回 `ollama: { enabled, url, hostRunning }`（`hostRunning` 只探測宿主機 127.0.0.1:11434，1.5 秒逾時） |
| `POST /api/docker/ollama` | 階段 5：`{ enabled }` 開關 8095 本地 AI：`.env` 的 `AI_PROVIDERS` 加／減 `ollama`（原本留空就以四家雲端為底），開啟時 `DOCKER_OLLAMA_BASE_URL` 沒設就填 `http://host.docker.internal:11434`；之後同上 `up -d` 套用。前端是 Docker 選單的「本地 AI（Ollama）」（`toggleDockerOllama`，顯示已開啟／已關閉、Ollama 沒在執行時提示） |

靜態檔只提供根目錄 `*.html / *.ico / *.svg` 與 `css/ js/ images/ tampermonkey/`，**絕不能把整個專案資料夾公開**（`data/`、`server.js`、`.env` 不可下載）。

---

## 6. 前端功能規格

### 6.1 登入頁 `login.html`
- 登入／註冊切換（GSAP 動畫）；註冊才會建帳號，登入不存在的帳號要報錯（不能「填新帳號就直接進去」）。
- 「記住登入狀態（30 天）」：勾選後重開瀏覽器免輸入帳密（存 token + `expiresAt`，各頁 authGuard 自動恢復；**不准在任何地方呼叫 `localStorage.clear()`**）。
- 訪客登入（guest）：資料只存本分頁 sessionStorage，並明確提示不會保存。
- 忘記密碼：獨立畫面（不能跑到註冊頁）、顯示密碼小眼睛要能用；若新密碼跟舊密碼一樣，顯示大字彩蛋「哈哈你用了相同的密碼」（個人資料改密碼也要有同樣彩蛋）。
- 不要有「快速展示帳號 / 管理員 / 學生」按鈕。
- 登入失敗訊息統一，不能讓人探測帳號是否存在；登入、註冊、忘記密碼同一 IP 10 分鐘最多 30 次。
- 第 33 項：登入頁勾「記住我」只寫 `localStorage.rememberedUser`（含 30 天 `expiresAt`），不再多寫沒有期限的 `localStorage.currentUser`；登入頁與 `app.js` 登出時的 `removeItem('currentUser')` 保留，用來清掉舊版留下的副本。

### 6.2 主頁 `index.html`（圖書館）
- 分類 Pill：全部 / 一般網頁 / 影片 / 動畫 / 漫畫 / 小說 / 資源 / 筆記，附計數徽章；分類要明確（漫畫不能跑進動畫類）。動畫類卡片多一顆紅色「Kazumi 播放」按鈕。
- 搜尋（標題、網址、描述、標籤），按 `/` 聚焦；搜尋框放在直覺的位置。標籤晶片篩選（去掉前後空白）。
- 排序：最新、最多點擊、標題 A–Z、置頂優先；**只有「置頂優先」把置頂排最前面（組內新到舊，並顯示「以上為置頂」分隔）；其他排序含最新收藏，置頂不插隊**（2026-12-15 使用者改主意，取代第 27 項的 b）。預設排序與預設分類存在伺服器，重整後保留。
- 網格 ⟷ 列表切換（GSAP 平順動畫，不能卡、不能跑版）。oak／walnut／birch 色系多一個「書架」檢視（預設），見 6.12。
- **收藏列表雙向捲動進場**（共用 `js/scroll-reveal.js`，見 6.4）：動畫套在外層 `.bookmark-col`，不碰卡片本身的 hover / 3D 傾斜 / 勾選樣式，結束 `clearProps`。`renderBookmarks()` 每次都重建全部卡片，所以每次重繪呼叫 `ScrollReveal.group("bookmarks", cols)`：先 kill 上一次的全部觸發器，再替新卡片建立；畫面內的卡片直接顯示、不重播，畫面外的才藏起來等捲到。分類、搜尋、排序、批次模式、新增刪除編輯、格狀/列表切換都走同一條路。列表模式封面高度不固定，整個容器只掛一個 capture 的圖片 `load` 監聽，呼叫 `ScrollReveal.refreshSoon()`（不要每張卡片各掛觀察器，也不要直接 `ScrollTrigger.refresh()`，見 6.4 的「捲動中 refresh 會閃」）。
- CRUD 彈窗；「智慧辨識」只接受 http(s)；點「前往」累計點擊數。
- 稍後閱讀（階段 3A）：書籤操作列（卡片與閱覽檯共用 `buildBookmarkActionsHtml`）有時鐘按鈕，按一次加入稍後閱讀（記 `readLaterAt`），再按一次＝「讀完了」清掉；點開閱讀不會自動取消。訪客照舊只存 sessionStorage。
- 有封面圖的卡片點封面可放大檢視；批量管理模式下點封面＝勾選、不開大圖、不重播整排進場動畫。
- 匯出 JSON／匯入書籤（JSON 或瀏覽器匯出的書籤 HTML，`js/bookmark-import.js`）：選檔後先送 `POST /api/bookmarks/import`（`mode:'preview'`）顯示預覽（新增／已存在只合併標籤／略過與原因、「資料夾轉標籤」開關，只有 HTML 才顯示），確認後登入者先 `syncToServer(true)` 送出本機未上傳的改動、再送 `mode:'merge'`、最後 `syncFromServer()` 重拉整份書籤（因為整批上傳會覆蓋伺服器）；訪客把預覽的 items 合併進 sessionStorage。這組只處理主頁書籤。
- 繼續閱讀（`js/continue-reading.js`，區塊 `data-section-id="continue"`，可在外觀與版面排序／隱藏，預設在書籤清單前）：合併書籤 `lastVisited`、`mangaHistory`、`novelHistory`、`watchHistory`，依時間排序、同網址／同名只留最新，最多 6 筆；點了直接續看（書籤→站內開啟、漫畫／小說→開閱讀器接到那一章、動畫→`resumeWatchHistory`）。沒有紀錄時區塊帶 `is-empty` 不顯示（不碰 `hidden`，那是版面設定在用的）。≥1200px 書架色系放右邊兩欄，目錄側欄 `grid-row: span 2`。對外 `window.getRecentReading(limit)`（階段 3 閱覽檯「最近閱覽」共用）、`window.ContinueReading.renderSoon()`（書籤重畫與三種紀錄寫入時呼叫）。
- 站內開啟（`js/site-viewer.js`）：卡片／閱覽檯的「站內開啟」按鈕（與「前往」共用 `markBookmarkVisited()` 計點擊與上次閱覽）開全螢幕面板，先問 `/api/reader/check`：`video`／`embed` 用 `sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-presentation"`、`referrerpolicy="no-referrer"` 的 iframe（不給 allow-top-navigation；影片會暫停音樂庫；8 秒沒 load 提示改用閱讀模式／新分頁）；`reader` 呼叫 `/api/reader/extract`，上方「內容摘要（自動擷取，非 AI 產生）」卡，正文依 blocks 用 textContent 建立（禁止 innerHTML），A-／A+ 字級；`external` 只給「新分頁開啟」。429／403／對方 HTTP 錯誤都有中文說明。SPA 換頁前 `SiteViewer.close()` 清掉 iframe。關閉後焦點回到觸發按鈕（被重畫時找同 onclick 的新按鈕，再不行回到那本書）。
- `Ctrl+K`／`⌘K` 全站搜尋（`js/command-palette.js`，主頁與 ACG 頁都可用，`/` 仍聚焦導覽列搜尋框）：搜尋動作（前往 ACG／回主頁、新增書籤、外觀與版面、切換深淺色、自習室、公開書架設定、新手導覽、站內開啟目前選中的書）、書籤（標題／網址／標籤／備註）、漫畫小說書架、閱覽紀錄；全形半形與大小寫不分，標題開頭 > 字詞開頭 > 包含 > 其他欄位，分組各最多 8 筆，符合的字用 `<mark>`（textContent 拆段）反白。`role="combobox"`＋`aria-activedescendant`，↑↓／Home／End／Enter／Shift+Enter（書籤改新分頁）／Esc。導覽列有「Ctrl K／⌘K」提示鈕（`data-cmdk-open` 事件委派，手機版在漢堡選單裡）。
- 完整帳號備份/還原（帳號選單，需登入）：前端同時 GET profile、bookmarks、bookshelf（含三種紀錄）、custom-rules、games、music，打包成 `{type:"web-library-full-backup", version:1, ...}` 下載；不含密碼與 token。profile 內含外觀 `palette`、`layoutPref`（見 6.11）；還原時 palette 不在白名單或舊備份沒有這兩欄就不送（維持目前設定），layoutPref 先用 `AppearanceSettings.cleanLayout` 清理，並同步寫回 sessionStorage 的 currentUser 再重新載入。還原要先 confirm，整份覆蓋（不合併），再 POST 回各自原本的 API（沿用伺服器驗證），custom-rules 的 updatedAt 設成現在時間，完成後清掉 sessionStorage 書籤與偏好快取並重新載入。階段 3A 起 profile 另含 `themeShelves` 與 `publicShelf`（只存 `enabled`、`categories`，不存代碼，還原時前端濾掉 `note`）；備份另有 `packs`（自己的內容包，只存 `name`、`description`、`items`），還原時逐包 `POST /api/packs/import { json }`「另外新增」成私人包，不取代現有的包（確認視窗註明）；舊備份沒有這些欄位不報錯。
- Bangumi 雙向同步：Access Token 驗證、類別（動畫/書籍/全部）、狀態（在看/想看/看過）、僅匯入 vs 雙向、衝突優先權；在看/看過標示要正確。
- 篡改猴導引彈窗（不需要 API Token 那一步）＋「模擬採集」（不可重複新增）。
- 導覽列：漢堡選單（Docker 選單、篡改猴、關於、深色模式等），縮窗時按鍵不能重疊；「關於」和「深色模式」按鈕放最右邊、名字旁。名字後面不要加「專案開發者」。
- 右上角頭像跟著使用者上傳的頭像變，跨裝置同步。
- 回到最上方按鈕（只在外層頁面出現）。
- Docker 選單：
  - 8090（展示）：顯示一鍵部署、啟動、關閉、更新容器、移除。
  - 8095（Docker 內）：沒有 Docker 操作，只顯示「🟢 容器運行中（In Docker）」和「前往 8090」，8090 沒開要顯示沒開；第一次開、從 ACG 切回來都要立刻顯示正確，不能卡在「檢查中」（前端 2.5 秒 AbortController、後端 2 秒 timeout）。

### 6.3 個人設定
- 修改暱稱、密碼（至少 3 字元）、頭像（預設徽章或自己上傳圖片）、偏好、Spotlight 開關（關掉後要真的沒效果，且**不能把頭像改回預設**）、刪除帳號（刪完回登入頁）。

### 6.4 ACG 專區 `acg.html`
- 本日新番輪播圖（GSAP；深色模式下左右箭頭要看得到）＋每週放送時間表。Bangumi 載入鏈（階段 1 改）：記憶體 → 24h sessionStorage 快取 → 官方 API 直連 → 本站 `/api/bangumi/calendar`（伺服器快取，可能 `stale`）→ 本分頁過期快取 → 完全失效。**不用第三方 CORS 代理、不放寫死的精選清單**。狀態記在 `window.bangumiCalendarState`（`ok`／`cached`／`down`），由 `renderBangumiBanner()` 畫在所有 `[data-bgm-banner]` 容器（ACG 頁輪播上方、主頁時刻表視窗）：舊資料顯示「Bangumi 暫時連不上，以下是 ○月○日 ○○:○○ 的資料」，失效顯示「Bangumi 目前無法連線，所以這裡暫時顯示不了內容」，都附「重試」（`retryBangumiCalendar()`）；輪播與時間表改成空狀態。Bangumi 同步視窗打開時先查 `/api/bangumi/status`，`down` 就顯示提示並停用兩顆同步按鈕（查詢失敗不擋）。從主頁 SPA 切進來不用 F5 就要出現。
- 右上角選單在窄螢幕變漢堡（或小圓球）。
- **Kazumi 動漫劇院**
  - 來源（階段 6 起）：**不再內建動畫規則**（`/api/kazumi/rules` 回空陣列），使用者從 KazumiRules 倉庫匯入（`/api/rules/catalog`），例如 AGE（agedm.io）、7sefun、Girigirilove；另有 Bilibili 與自訂規則。Girigirilove 在倉庫是新版 **API 模式**規則（`searchApiConfig`／`chapterApiConfig`，`$$$` 分線路、`#` 分集、`名稱$網址`），由 `api/custom-rules.js` 支援；AGE／7sefun 播放時 `/api/kazumi/custom-play` 先用 `api/kazumi.js` 原本的專屬解析（AGE 取 wuzhoupai 播放器 `Vurl`、7sefun 解 `player_aaaa` 並經 dp.no3acg.com 解密）拿直連，三站都能站內播放；7sefun 某條線路（常是線路 1／lmm）解不出直連時，自動改試同一集的其他線路（2→1→3→4），都沒有才用可內嵌的 dp.no3acg 播放頁。
  - 播放來源視窗的集數：原網站有多條線路時，上方一排「線路N（集數）」切換鈕，下面只列該線路的集數（標題去掉 `[線路N]` 前綴，超過 48 集可展開）；送進劇院右側選集的也只有該線路。
  - 防內嵌提示卡的「切換為 ○○」按鈕依目前已匯入的來源動態產生（排除正在播的來源，最多 3 個＋Bilibili 搜尋）；按下直接在目標來源搜同一部作品、對到同一集數就開播（`quickSwitchKazumiSource`），找不到該集才從第 1 集播。
  - 「AI 解說」視窗（`#aiExplainModal`）z-index 1075、遮罩 1072，從播放來源視窗（1065）裡開也會在最上層。
  - 劇院標題（`#animePlayerTitle`）不限寬度，片名可截斷、狀態徽章固定在後；劇院的 AI 解說只送片名（`window.currentKazumiAnimeTitle`），不帶集數與徽章文字。
  - 待命狀態：中間搜尋框可以點、可以打字；不要一打開就寫入歷史，只有真的播放（動畫、YouTube、Bilibili）才記錄；歷史紀錄用小按鈕開懸浮視窗，記錄「動畫完整名稱」而不是搜尋字，存伺服器、重開還在。
  - 播放器：視窗夠大（注意 RWD），非全螢幕時下方控制列要能自動隱藏不擋畫面；暫停後點畫面可繼續；進度條不能消失；保留上下黑邊但不要過大；第三方 iframe 盡量只留影片本體，但只有版面固定的 Bilibili 嵌入播放器才裁切上下列；其他來源各家標題列／控制列高度不同（很多沒有），統一裁切會切到影片，所以滿版不裁。內嵌框要鋪滿整個播放區（`position:absolute; inset:0`），不要寫死高度，否則影片會縮成一小塊。
  - 彈幕：彈彈play（`DANDANPLAY_APP_ID/SECRET`）＋ Bilibili（`order=dm`、**無上限**）；`clearAllDanmakuState()` 關閉時徹底清除；暫停/繼續（空白鍵）、時間軸滑桿、0/25/50/75% 跳轉、±10 秒、方向鍵 ±5 秒、點側欄時間戳跳轉；第 1 集也要比對標題避免配錯；搜尋去掉「第二季」等季數。
  - 播影片或動畫時音樂自動暫停（且暫停鍵圖示要變成「播放」）。
  - 375px 下控制列換行、時間軸獨佔一行。
  - 第 30 項（≤576px，iPhone 375～393px）：頂列隱藏 Kazumi 徽章、標題不限 140px（太長以 … 截斷）、按鈕間距 3px；待命畫面 `#kazumiTheaterPlaceholder` 改置中在控制列以上（`top: calc(50% - 38px)`）、圖示 2rem、文字縮小，待命時播放區至少 300px 高，搜尋列不再被進度條蓋住；控制列按鈕群可換行，全螢幕鈕只留圖示。頁面沒設 `viewport-fit=cover`，iOS 自動避開 safe-area。
  - 觀看歷史封面（第 40 項）：Bilibili 紀錄寫入時不再沿用 `kazumiState.cover`（上一部動畫的海報），先用 Bilibili 預設圖，`/api/kazumi/resolve` 拿到影片自己的 `cover`（B 站 pic）再換上，並記在 `kazumiState.biliCover = { bvid, cover }` 供切換分 P 時使用；`getWatchHistoryList()` 讀取時若 Bilibili／YouTube 紀錄的封面是動畫海報（`isAnimePosterCover`：bgm.tv 圖床或「動漫影片」預設圖），YouTube 改用影片縮圖、Bilibili 改用預設圖並寫回。
- **Tachimanga 條漫閱覽器**：來源包子漫畫（baozimh / webmota）、拷貝漫畫（mangacopy），兩邊同名作品都顯示並標記來源；章節依 `section_slot/chapter_slot` 排序；圖片走 `/api/manga/proxy` 繞防盜鏈；閱讀歷史不只最後一筆（最多 20 筆，存伺服器）。
- **沉浸小說閱讀器**：只要日本小說（小説家になろう syosetu API、カクヨム kakuyomu），不要中國小說；可上傳 EPUB/TXT（存 IndexedDB），「搜尋結果」與「自行上傳」分開，上傳的書點了直接開不要再去搜尋；主題羊皮紙 / 純白 / 暗黑三種下的文字、按鈕、關閉鈕都要看得清楚；A-/A+ 字級；章節切分要濾掉正文句（長度 > 40 或句中有。，；且「第X章」後沒接分隔符）。
- **立體書架（漫畫、小說共用設計）**：不要預設陳列；收藏直接放進書架，不放主頁圖書館；滑鼠滑過書本有 3D 抽書起伏＋相鄰琴鍵波浪＋書本打開的感覺（不要右邊書籤）；書本要排成一直線；**畫面右下角固定一個垃圾桶**，把書拖進去刪除，放開處出現慢速灰燼粉末特效；垃圾桶只在漫畫/小說書架待命畫面顯示，進閱讀器（瀑布流、正文、目錄）就隱藏；書架跨裝置同步。
- **遊戲專區（Vue 3）**：預設卡片每個帳號都有，個人新增的卡片各自獨立存 `games.db`；點進 wiki 的介面 RWD 要做好；功能列縮放樣式跟動畫區一樣（小圓球）。預設卡片見 `api/game-defaults.js`，至少包含：Chaldea 迦勒底、Mooncell FGO Wiki、GameKee 魔法紀錄（gamekee.com/mfme）、game8 madoka-exedra、AstroDX 譜面資源庫（adxdls.saop.cc，用來試聽/下載 maimai 譜面）、bilibili fx-simple 小遊戲、「強風大背頭」（itch.io，說明寫節奏獨立小遊戲；會拒絕 iframe 的要 `openInNewTab`）。不要原神、星穹鐵道。
- **捲動進場動畫（GSAP ScrollTrigger，雙向，共用模組 `js/scroll-reveal.js`）**：`index.html` 與 `acg.html` 都從本地 `js/vendor/gsap.min.js` + `js/vendor/ScrollTrigger.min.js`（固定 3.12.5）＋ `js/scroll-reveal.js` 載入；SPA 換頁進來缺 ScrollTrigger 時 `ScrollReveal.ready()` 會補載。對外介面 `window.ScrollReveal`：`ready()`、`enabled()`、`batch(els, {scroller, hideAll})`、`group(name, els)`（重繪用：先清掉同名上一批觸發器）、`prune()`（清掉元素已不在頁面上的觸發器）、`refreshSoon(delay)`（內容晚到時用它代替 `ScrollTrigger.refresh()`：防抖 300ms，捲動中先不做，等 `scrollEnd` 再 refresh）、`inView()`。往下捲進入畫面從下方淡入上滑（y 24→0），往上捲回來從上方淡入下滑（y -24→0），離開畫面用 `gsap.set` 重設成隱藏、下次進入再播；進出場線離畫面上下緣 40px。每個元素一個 ScrollTrigger，用 `onToggle` 依「當下」`isActive` 決定：離開立即重設，進場收集到下一個 tick 一起播（stagger，播前再確認仍在範圍內）。**不要用 `ScrollTrigger.batch`**：它把 onEnter/onLeave 分類排隊後分批執行，大跳躍捲動或 refresh 時同一張卡片可能同時排到兩種，最後執行的那個蓋掉正確狀態，卡片會在畫面內被藏起來。**捲動中 refresh 會閃**：`ScrollTrigger.refresh()` 期間會暫時捲回頂端重新量位置，觸發器會收到暫時性的「離開」，若直接 `gsap.set` 成透明，畫面中間的卡片就會閃一下再從 0 重播（實測 lazy 封面陸續載入時很明顯）。防法：(1) `onToggle` 收到離開時，`ScrollTrigger.isRefreshing` 期間一律不藏，平常也先用實際位置確認，還在畫面內就不藏；(2) `playIn()` 略過已完全可見或正在淡入的元素，不從 0 重播；(3) 晚到內容一律走 `refreshSoon()`；(4) 每次 refresh 結束（`refresh` 事件）`reconcile()` 依實際位置校正：畫面內卻透明的補播、完全在畫面外卻還看得到的藏起來，並抽查視窗觸發器位置，偏差 > 60px 就個別 `st.refresh()`（曾實測整批偏掉一個捲動距離）。驗收方式：Playwright 用不同 cover、延遲 300–1000ms 載入、滾輪來回加小幅抖動，捲動期間每 150ms 強制 refresh，畫面內卡片 opacity 從 >0.9 掉到 <0.5 的次數必須是 0。進場 `fromTo` + `overwrite: true`，0.6s，結束 `clearProps`。ACG 頁套用在四張核心功能卡、「最近觀看紀錄」與「每週放送表」（只動 section 本身，資料晚到時 refresh）、遊戲專區 Modal 卡片（scroller 是 `.modal`；第一次打開時先藏整個網格避免閃爍；Vue 過濾/新增刪除後先 `prune()` 再替新卡片補掛觸發器，畫面內的直接顯示不重播）。透明度只由 JS 設定（不寫在 CSS），`prefers-reduced-motion` 開啟或 GSAP/ScrollTrigger 載入失敗時不做動畫、內容直接顯示；SPA 重進 ACG 頁時用 `gsap.context().revert()` 清掉舊觸發器。
- **自訂來源規則**：動畫（Kazumi 規則 JSON 格式，可參考「Kazumi 自定義規則懶人版」）、漫畫、小說都能自訂；主頁外面也有入口按鈕；提供「給 AI 的規則生成指令」讓使用者複製去叫別的 AI 產生規則 JSON；規則記錄 owner，登出清除。

### 6.5 音樂庫（動態島）
- 名稱就叫「音樂庫」；頂部 iPhone 動態島樣式：沒播放時半透明（opacity 約 0.42，可看到後方內容），播放時完整顯示；閒置在 375px 時縮成圖示靠右，不蓋品牌字。
- 點一下：開新頁面式的選歌介面（Apple Watch 風格瀑布流封面，滑過顯示歌名）；長按：原位調整音樂。
- 線上搜尋歌曲（顯示正確且一致的完整時長，不能只有 30 秒試聽）、收藏後放進瀑布流；**不要預設歌、不要搜尋推薦標籤**；不要用 Bangumi 的東西。
- 循環 / 隨機 / 單曲循環三種模式（切換不要跳通知，以免把音樂介面關掉）。
- 預設音量 50%；主頁與 ACG 來回切換音樂不中斷；只有正在播音樂時切頁才顯示「無縫切換」通知；同時只能有一個音訊物件（不能跟預設音樂重疊）；不要用「過濾特定歌」的程式碼當解法。
- 不要 Apple logo。

### 6.6 通知系統
- 全站通知從畫面上方中間的動態島彈出（不要右下角，會擋按鈕），上滑或點擊可滑掉，滑掉後音樂功能恢復；文字長度自適應。ACG 專區也要有同樣通知。

### 6.7 關於網頁（📖 按鈕）
- 內容：網頁用途、更新說明（版本演進 1.0→3.0）、用了哪些技術（Bangumi、Kazumi、Tachimanga、Legado、GSAP、React Bits 風格特效、NeDB、Docker…，每個附 logo 與跳轉按鈕；Bangumi 跳轉 API 說明頁）、未來更新（可空）。
- 呈現：好幾張獨立飄浮書頁分散擺放（大小一致，切換不抽動）。按下一頁：最上面白色頁往**隨機方向**大幅飛遠，底下半透明毛玻璃頁回正並漸變成白色；上一頁：從剛才飛出去的方向慢慢飛回來（不是倒放）。動畫偏慢、優雅；最後一頁再按下一頁回到第一頁（無限翻頁）。
- 不要那兩句誇張文案（「無法跨裝置即時同步…」「每一次造訪…視覺享受」），標題排版要好看，中間不要有一條擋住。

### 6.8 深色模式
- 全站完整套用（不是只改一點）；文字要清楚；左上角 logo、輪播箭頭、小說區都要看得到。

### 6.9 RWD
- 375 / 768 / 992 / 1440 / 1920 都要正常，按鍵不能重疊。
- iPhone Duo：內螢幕 1878×2670 px（CSS 約 626×890，DPR 3）才觸發特殊版面（功能列移到右邊之類的雙屏最佳化，不要虛擬鉸鏈）；外螢幕沿用一般手機版。

### 6.10 篡改猴腳本
- 右下角半透明懸浮球（可在選單隱藏）、`Alt+B` 開收藏對話框（放畫面中間）；自動抓標題、網址、封面（B 站封面要能抓到）、智慧預設分類。
  - 封面候選（`collectCoverCandidates()`）：網站專屬規則（YouTube 縮圖、GitHub 預覽圖、漫畫／動漫站海報）排第一；其餘 `og:image`／`twitter:image`／`link[rel=image_src]` 基本 60 分，頁面 `<img>`（含懶載入 `data-src`、`srcset` 取最大）與 `<video poster>` 依顯示尺寸 0～40 分，在 `main/article` 內＋10、class／alt 像 cover/poster/thumb ＋15、位於頁面上方＋5、在 header/nav/footer/aside 內－20；檔名／class／alt 像 logo、icon、頭像、廣告、表情、QR code －50；寬 <120 或高 <100、長寬比 >3.5 或 <0.25 的直接略過；`data:`／`blob:` 不收。去重後取前 10 張。
  - 對話框預設顯示第一名，預覽圖兩側 ◀ ▶ 切換、標籤顯示「第幾張／共幾張」；自動選的圖載入失敗就移出候選換下一張，使用者手動改網址後失敗只隱藏預覽。
- `Alt+N` 快捷記事本：打字後存進圖書館（筆記類），可選擇附上當前畫面截圖；記事本也放畫面中間。
- 不需要 API Token：收藏存到「在該網站登入過的帳號」的 token；訪客收藏改複製到剪貼簿。
- 伺服器選擇：8090 和 8095 都開 → 送 8090；只開 8095 → 送 8095；設定面板可填自訂伺服器（優先）。

### 6.11 外觀與版面設定（階段 0 B4）
- 入口：帳號選單「外觀與版面」（只在主頁；ACG 頁沒有個人選單，但色系與深淺色兩頁共用）。開啟 Bootstrap offcanvas 右側抽屜，寬 `min(380px, 100vw)`；抽屜由 `js/appearance.js` 動態建立，SPA 換頁後再開會自動重建。開著時動態島退到遮罩後面（同對話框做法，通知除外）。
- 色系：四張色卡 oak／walnut／birch／classic（`role="radiogroup"`，方向鍵可切換），點了立即呼叫 `applyPalette()` 換 `<html data-palette>`，不重新整理、不重跑 GSAP。深淺色開關沿用 `applyThemeMode()`，記在 sessionStorage `web_library_theme`（不存伺服器，與原本一致）。強調色微調沒做（後端沒有欄位可存）。
- 版面區塊：主頁 `<main data-layout-root>` 改成直向 flex（`row-gap: 1.5rem` 取代各區塊的 `mb-4`），區塊 id：`stats`（統計卡）、`acg-entry`（ACG 入口）、`toolbar`（分類與工具列）、`bookmarks`（書籤清單）可排序；`search`（導覽列搜尋框，不在 main 裡）只能顯示／隱藏。
- 套用方式：`<head>` 一個 `<style id="wlLayoutStyle">`，寫 `[data-section-id="x"]{order:n}` 與 `{display:none!important}`，不重建 DOM；元素同步加 `hidden` 屬性。這個 style 在 head，SPA 換頁不會被換掉，回主頁時 `seamlessNavigateTo` 再呼叫 `AppearanceSettings.applyLayout()` 同步 hidden 屬性。防閃爍：index.html `<head>` 的「版面初始化」內嵌腳本在渲染前先依 currentUser.layoutPref（登入者）或 sessionStorage `web_library_layout`（訪客）放 `#wlLayoutBoot`，appearance.js 載入後改由 `#wlLayoutStyle` 接手。每次套用後呼叫 `ScrollReveal.refreshSoon()`。
- 重排：每列最左邊拖曳把手 ⋮⋮（只有把手，不做上下按鈕）。Pointer Events + `setPointerCapture`，把手 `touch-action: none`，清單其他地方照常捲動（手機不衝突）；拖曳中被拖的列變虛線半透明，插入位置顯示 4px 強調色橫線，**放開才寫入**。鍵盤：把手聚焦後 ↑↓ 移一格、Home/End 移到頭尾，焦點留在原把手，`aria-live` 唸出新位置。「還原預設」恢復預設順序並全部顯示。
- 防呆：書籤清單與搜尋列不能同時隱藏；不能把最後一個可見區塊藏掉；擋下時開關彈回並用動態島提示。`cleanLayout()` 只留 `^[a-z0-9-]{1,32}$`、去重、各 ≤30，order 補齊所有可排序區塊。
- 儲存：登入者（currentUser 有 token）立即更新 sessionStorage 的 currentUser，再防抖 600ms `POST /api/user/profile { palette, layoutPref }`（連點多次只送一次；關頁前有待送的變更用 `keepalive` 立刻送）。每個分頁第一次載入 GET 一次 profile 補正（「記住我」還原的是舊資料、或在別台裝置改過；旗標 sessionStorage `web_library_appearance_synced`）。訪客只存 sessionStorage（`web_library_palette`、`web_library_layout`），不寫伺服器、不用 localStorage。
- 對外介面：`window.AppearanceSettings = { open, applyLayout, getLayout, cleanLayout, SECTIONS, PALETTE_IDS }`、`window.openAppearanceDrawer()`。

### 6.12 書架檢視（設計方向 A「書架型」）
- 範圍：只在 oak／walnut／birch 色系（深淺色都有）。`classic` 維持原本的簡約卡片版面，與改版前逐像素相同（主頁 1440／768／375、ACG、登入頁，淺深色都比對過）。
- 檢視：`state.viewMode` 為 `shelf`｜`grid`｜`list`，存 sessionStorage `web_library_view_mode`，沒存過預設 `shelf`。實際檢視由 `getEffectiveViewMode()` 決定：classic 下的 `shelf` 一律當成 `grid`。工具列的檢視按鈕組在非 classic 時由 `syncViewToggleButtons()` 在最前面插入「書架」按鈕（`#viewShelfBtn`），classic 時移除，所以 classic 的按鈕組 DOM 不變。`<html data-palette>` 改變（抽屜、profile 同步、任何地方）由一個 MutationObserver 偵測，必要時以 `renderBookmarks(true)` 換版面。body 加 `shelf-view-mode`／`list-view-mode`。
- 畫法：`renderBookmarks()` 篩選排序後，書架檢視交給 `renderShelf()`：依分類分組（順序：動畫、一般網頁、影片、漫畫/小說、資源/其他、筆記），組內保留原排序（置頂在前）。每組前面一塊黃銅「分類隔板」（索書號＋分類名＋冊數），隔板和該組第一本書包在 `.shelf-lead` 裡一起換行。
- 書脊：`<button class="shelf-book">`，直排書名（`writing-mode: vertical-rl`，單行、超出省略），高度／寬度／深淺依書籤 id 雜湊固定；書皮顏色依分類（奶油色字在每種色調上都 ≥4.5:1）；底部索書標籤放分類圖示；置頂是從書頂垂出的緞帶。完整書名靠滑鼠停留或鍵盤聚焦時浮出的提示，以及閱覽檯。
- 層板與空位：書本用 flex-wrap 由左往右排滿換層；每本書的上外距補到同一「層高」，層板是容器背景（每 `--shelf-row` 重複一次），所以只會有實際用到的層數，不會留下空層板。最後一層剩下的空位放 `.shelf-filler`（flex-basis 0，永遠在最後一行吃掉剩餘寬度），用容器查詢：≥110px 放平躺的書堆、≥300px 再加一盆小植物；最後一本書右邊掛書擋。
- 閱覽檯（`#readingDesk`）：點書（或 Enter／空白鍵）顯示封面（點了開大圖）、分類、置頂、完整標題、網域、備註、點擊次數／入館日期／上次閱覽、標籤，以及與卡片相同的所有操作（`buildBookmarkActionsHtml()`，卡片與閱覽檯共用：前往、Kazumi 播放、播放、漫畫、小說、Bangumi 狀態、置頂、編輯、刪除）。≥992px 是書架右側的 sticky 欄（300px，≥1400px 340px）；<992px 改成底部抽屜，點書才滑上來，焦點移到標題，Esc 或 × 收起、焦點回到書。重畫後若那本書還在就保留在閱覽檯，閱覽檯裡按過的按鈕焦點也會放回去。抽出／收起用一個 `visually-hidden` 的 `aria-live` 唸短句。
- 鍵盤：整個書架只佔一個 Tab 停駐點（roving tabindex），←→↑↓ 移動、Home／End 到頭尾。
- 批量管理：書頂出現圓形勾選記號，點書＝勾選（`aria-pressed`），不開閱覽檯；`syncCardSelection()` 會就地更新書本外觀。
- 動畫：新上架的書用本地 GSAP 從層板下方滑上來；書架元素也交給 `ScrollReveal.group("bookmarks", …)` 做雙向捲動進場。hover／抽出的傾斜與上移只在 `prefers-reduced-motion: no-preference` 時做；減少動態時改用外框標示。
- 統計卡（所有檢視）改成黃銅館藏標牌（四角鉚釘、刻線），淺色亮黃銅＋深字、深色暗古銅＋淺字；ACG 入口改成「特藏室」：深色石室底、黃銅拱門與拱心石、門內透出強調色燈光，多一行副標（`.acg-arch-sub`，classic 下 `d-none`）。這兩項都只作用在非 classic。
- 主頁上半部（使用者 2026-12-09 選定：方向 B 的目錄側欄＋方向 A 的告示牌與拱門，導覽列用 A 的檐板）：
  - 導覽列＝木製檐板（主頁與 ACG 頁共用），品牌是黃銅門牌，按鈕是木色上的淺字、滑過變黃銅（搜尋框裡的 btn-link 除外）。往下捲超過 80px 加 `.is-compact` 收成細條，捲回 20px 內才放大（門檻不同，避免導覽列變矮造成捲動位置回調而來回抖動）；導覽列高度寫進 `--mh-nav-h` 給側欄與閱覽檯的 sticky top。
  - 統計＝木框「館藏告示牌」：`[data-section-id="stats"]` 第一格是 `.masthead-title`（kicker＋h1「館藏總覽」，每個字一個 `.mh-ch`），首次畫主頁時 GSAP 逐字浮出，減少動態時不播；下面三面黃銅牌。classic 下 `.masthead-title` 為 display:none。
  - ACG 入口在 ≥992px 是告示牌右邊 250px 寬的直立拱門（拱形卡片、拱門圖在上、文字置中、按鈕用短字）。
  - 版面：≥992px `main[data-layout-root]` 改成 grid（告示牌｜拱門）；≥1200px 三欄 `250px 1fr 250px`：告示牌跨前兩欄、拱門第三欄，下一列左欄是目錄索引、右邊兩欄是書架。B4 的 order／隱藏照樣生效（grid 自動排列）。
  - 目錄索引（≥1200px）：工具列卡片變成左側 sticky 側欄，分類直排、每項有書末索引的點線導引與冊數，目前分類用強調色字並有左側 3px 指標 `.catalog-marker`（ul 內的 li，aria-hidden），分類改變時 GSAP 滑過去（`syncCatalogMarker()`，由 renderBookmarks 呼叫）；批量、同步 Bangumi、排序、檢視切換、標籤篩選直排在下面。<1200px 回到橫向工具列，分類單行可橫向捲動。

---

### 6.13 自習室（階段 1，`js/study-room.js`）
- 入口：個人選單「自習室（番茄鐘）」、`Ctrl+K`。全螢幕視窗：階段（專注／短休息／長休息）、大字倒數、第幾輪、開始／暫停／跳過／重設、設定（時長、長休息間隔、白噪音種類、音量）。「縮小到動態島」後，動態島旁出現「🍅 18:42」計時膠囊（`#studyIslandPill`，放在常駐的 `#dynamicIslandContainer` 裡，SPA 換頁不會消失），點了回到自習室；倒數中分頁標題也顯示時間。
- 計時用結束時間戳 `endAt` 計算，狀態存 sessionStorage `web_library_study_state`，重新整理後接續；關掉期間時間已到就停在下一階段開頭。階段結束自動進下一階段、播 Web Audio 兩聲提示音、動態島通知。
- 設定 `studyPref`：登入者存帳號（`POST /api/user/profile`，600ms 防抖），訪客存 sessionStorage `web_library_study_pref`；範圍與後端相同。
- 白噪音：Web Audio 即時產生白／粉紅（Paul Kellet 濾波）／棕（隨機漫步）噪音，4 秒循環、淡入淡出，不下載音檔。與音樂庫互斥：開白噪音會暫停音樂（圖示變回播放）；`islandAudio` 開始播放時白噪音停（`islandAudio` 不在 DOM 裡，事件要直接掛在它上面）。書架色系有檯燈光暈，減少動態時不做呼吸動畫。

### 6.14 新手導覽（階段 1，`js/tour.js`）
- driver.js 1.14.0（`js/vendor/driver.js.iife.js`、`css/vendor/driver.css`）只在要跑導覽時才動態載入。`TOUR_VERSION = 3`（第一步不框元素、說明網站用途；書架沒有書籤時略過依賴書籤的步驟、改框「立即新增收藏」）：登入者 `tourSeen` 較小時第一次進主頁自動開始；訪客每個分頁第一次進主頁在右下角問「要不要看導覽？」。看完或略過都記下（登入者 `POST /api/user/profile { tourSeen }`，同時改 localStorage 的「記住我」副本；訪客寫 localStorage，重開分頁不再問）。登入者自動開始前先 `GET /api/user/profile` 以伺服器的 `tourSeen` 為準（「記住我」還原的可能是舊值）。個人選單與 `Ctrl+K` 可重看（在 ACG 頁叫出會先回主頁）。
- 11 步：搜尋、分類與工具、檢視切換、閱覽檯（書架色系）、新增書籤、繼續閱讀、全站搜尋、個人選單、ACG 特藏室、音樂庫、結尾（提到自習室）。看不到的元素（被版面隱藏、收在漢堡選單、沒有紀錄的繼續閱讀）自動跳過。氣泡 `.wl-tour` 吃主題變數；減少動態時不做動畫。

### 6.15 規則一鍵匯入（階段 1）
- 自訂來源規則視窗的動畫分頁多一顆「從 KazumiRules 匯入」：列出 `/api/rules/catalog`（可搜尋、顯示版本與更新日期，需要反爬蟲驗證的灰掉），勾選後逐條 `GET /api/rules/catalog/:name`，再走前端 `fromImported()` 同一套檢查後 `upsertRules()`；同名時先 confirm 覆蓋或略過。底部固定標示「規則來源：Predidit/KazumiRules（MIT License，Copyright (c) 2024 Predidit）」。規則庫的 `index.json` 只列目前維護中的規則（2026-12 為 12 條），倉庫裡其他 .json 不會出現在清單。

### 6.16 訂閱資料夾、通知鈴鐺與「新書到館」時間軸（階段 2，`js/notifications.js`）
- **通知鈴鐺**（主頁與 ACG 頁導覽列共用，`#notifBellBtn`、`#notifUnreadBadge`）：登入者於載入、SPA 換頁與前景每 5 分鐘輪詢 `/api/notifications/unread-count`（切回前景超過 60 秒補查）；點開顯示最新 10 筆、快速「全部已讀」、「立即檢查」、以及「管理訂閱資料夾」與「新書到館時間軸」入口；訪客顯示登入提示且不呼叫 API。
- **首頁「新書到館」時間軸**（`data-section-id="arrivals"`，納入 `appearance.js` 可拖曳排序與隱藏，預設在繼續閱讀後、書籤清單前；≥1200px 書架版面放右邊兩欄）：混合顯示網站更新、動畫新一集、漫畫／小說新章節，附來源圖示、依類型篩選（全部／網站／動畫／漫畫／小說）、單筆／全部標為已讀與移除；訪客隱藏空殼。
- **訂閱資料夾管理視窗**（Bootstrap Modal，可從鈴鐺、時間軸、個人選單或 `Ctrl+K` 開啟）：管理資料夾（不限數量，保護上限 1000）與 4 種類型訂閱（上限 100，漫畫／小說支援從現有書架快速帶入）；完整帳號備份／還原一併納入訂閱資料夾（舊備份沒有此欄不報錯）。
- **檢查引擎細節**（`api/subscriptions-checker.js`）：第一次檢查只建基線不發通知，之後單次最多 5 筆；同網域間隔 ≥1.5 秒；漫畫作品 ID 沿用 `api/manga.js` 慣例（包子 `baozi_<代號>`、拷貝 `copy_<path_word>`，存檔時去掉前綴、檢查時依來源補回）；Bangumi 超過 100 集的長篇會再抓最後一頁取最新集；編輯訂閱換了追蹤目標（類型、網址、來源、作品 ID）時清空基線與 Feed 網址重新建立。
- **存檔不互相覆蓋**：手動「全部檢查」與背景排程可能跑很久，存檔時重新讀最新文件，只把檢查結果欄位寫回「檢查期間沒被改過（`updatedAt` 相同）」的項目；全部檢查會先存冷卻時間再開始，避免連按兩次同時通過冷卻。
- **前端登入 token**：`js/app.js` 的 `AUTH_PREFIXES` 包含 `/api/subscriptions`、`/api/notifications`（階段 3A 起另加 `/api/packs`、階段 3B 另加 `/api/ai`），完整備份／還原用一般 `fetch` 也會自動帶 `X-WL-Token`。

### 6.17 閱覽檯摘要、最近閱覽與 AI 摘要（階段 3B）
- 閱覽檯（`#readingDesk`，書架檢視）選中書時多一個「內容摘要」區塊（`js/reading-desk.js`，agy 寫）：標題＋「自動擷取，非 AI 產生」，來源 `GET /api/reader/extract` 的 `summary.text` 與最多 3 句重點；選中後停留 500ms 才發請求（快速用方向鍵挑書不會連發）、本頁 LRU 快取 100 筆（錯誤不快取）、同一網址請求中不重送、回應回來時若已換書就丟掉；429 顯示「擷取太頻繁」＋「重試」、403 顯示「這個網址不允許擷取」；`note` 類顯示「筆記本身就是內容」、無網址顯示「沒有網址」；外部文字一律 `textContent`。區塊底部留 `.desk-ai-slot` 交給 `AiSummary.mount()`。
- **（已被 6.19 取代：閱覽檯空著改為「隨機推薦一本」，以下為 3B 原設計）** 沒選書時閱覽檯顯示「最近閱覽」（`ReadingDesk.renderRecent`，共用 `window.getRecentReading(8)`，含書籤、漫畫、小說、動畫、影片）：點書籤項目＝`openShelfBook(id)` 放上閱覽檯，其他類直接續看；沒有紀錄時維持「閱覽檯空著」提示（`js/app.js` 的 `renderReadingDesk(null)` 一律建立 `#deskRecent`，`renderRecent` 回傳 false 就不顯示）；`js/continue-reading.js` 在閱覽檯空著時同步重畫。
- AI 摘要（`js/ai-summary.js`，Claude 寫）：閱覽檯摘要區塊底部的 AI 插槽，依狀態顯示——訪客「登入後可設定自己的 key」、站台停用「站長尚未開啟 AI 摘要」、沒有可用金鑰「設定 AI 金鑰」按鈕、有金鑰「AI 摘要」按鈕（旁邊小字顯示供應商／模型與設定齒輪）、已有摘要時顯示摘要卡（摘要、重點、「由 供應商／模型 於 時間 產生・AI 產生的內容可能有誤」）與「重新產生」（先 confirm）。產生中按鈕停用並顯示轉圈（`aria-live`），結束後焦點放回新按鈕；伺服器回 404（書籤尚未同步）時先 `syncToServer(true)` 再重試一次；成功後更新 `state.bookmarks` 並 `saveToStorage()`。按鈕固定 id：`deskAiBtn`／`deskAiRegen`／`deskAiSetup`。
- 「AI 摘要設定」視窗（個人選單與閱覽檯的「設定 AI 金鑰」共用，`window.openAiSettings()`，JS 動態建立 Bootstrap modal，SPA 換頁後自動重建）：最上面選預設供應商；每個開放的供應商一張卡——金鑰輸入（`type=password`、存後清空，只顯示「已設定（…末四碼）」或「金鑰已失效，請重新輸入」）、模型下拉＋自訂名稱（OpenCode Go 的 `kimi-k3`、`deepseek-v4-pro` 標「未確認」）、「測試連線」「刪除金鑰」。`index.html` 與 `acg.html` 都要載入 `reading-desk.js`、`ai-summary.js`（SPA 換頁不重跑 script）。
- **階段 3C three.js 3D 互動**（`js/vendor/three.module.min.js` v0.170.0 本地固定版，首次使用才動態 `import()`；分頁隱藏自動暫停；無 WebGL／減少動態／載入失敗自動降級 2D；關閉面板或 SPA 換頁即時 `dispose()` 釋放顯存）：
  - **抽書開書（`js/three-book.js`）**：書架檢視點書脊或按 Enter 時，從書脊位置抽出→轉正→翻開（約 900ms），疊上真正的 HTML 雙頁（含封面、書目統計、備註、3B 摘要與 AI 摘要、完整操作按鈕），同步更新桌機右側 `#readingDesk`；Esc／×／點外側闔上並焦點回原書脊。
  - **積讀書塔（`js/three-tower.js`）**：主頁新版面區塊 `data-section-id="read-later-tower"`（納入 `appearance.js` 可排序／隱藏）；將 `readLater` 書籤由下往上堆疊成 3D 書塔（上限 30 本，超過提示切 2D 清單），支援拖曳旋轉、滾輪縮放、↑↓ 鍵挑書、點書抽出並執行「開啟」「站內開啟」「讀完了」。
  - **動畫 BD／DVD 盒（`js/three-anime-box.js`）**：ACG 頁頂部新增「每週放送表／動畫盒（想看）」分頁切換；資料來自 `GET /api/bangumi/wish`，≥2010 BD 盒、<2010 或年份未定為 DVD 盒，由新到舊水平排列（拖曳／滑桿／←→ 鍵捲動），點盒子掀蓋 110° 並在側邊列出該年作品，點作品觸發既有 ACG 劇院搜尋。
- **階段 3D 學習站、主題書架與公開書架頁**：
  - **學習站（`learn.html` ＋ `js/learn.js`）**：主頁與 ACG 導覽列新增「學習站」連結；使用本地 Vue 3 runtime 版（模板在 `vue-templates/learn.html`，預先編譯）實作兩欄內容包瀏覽器（左欄預設包開關／我的包／匯入包；右欄卡片站內開啟、編輯、從書籤勾選建包、公開分享碼開關與 JSON 匯出入）；僅當 `GET /api/packs/admin/system` 回 200（`OWNER_USER`）時顯示「管理預設包」後台與「匯出成預設檔（`api/pack-defaults.js`）」，並明確註明 Render 重啟會被設定檔覆蓋。
  - **主題書架左側抽屜（`js/shelves.js`，Q27）**：主頁工具列按鈕開啟左側 Bootstrap Offcanvas 抽屜，可篩選書架、管理名稱／16 種白名單圖示／排序／刪除，並支援一鍵「匯出成內容包」；書籤編輯視窗可多選所屬主題書架與設定「公開書架顯示覆寫」。
  - **公開書架設定與唯讀頁（`shelf.html` ＋ `js/shelf.js`，Q28／Q29）**：個人選單「公開書架設定」管理總開關、5 類別勾選（`note` 永不公開）與代碼重新產生；獨立輕量頁 `shelf.html?c=<24 字元代碼>`（`noindex,nofollow`）免登入呼叫 `/api/public-shelf/:code`，提供唯讀分類篩選與搜尋。
- 介面約定：`ReadingDesk.renderSummary(el, item)`／`renderRecent(el)`、`AiSummary.mount(slot, item)`、`openShelfBook(id)`；任何一方沒載入時呼叫端略過不報錯（沒有 `ReadingDesk` 時 `app.js` 自己放 AI 插槽）。注意 `state` 是 `app.js` 的頂層 `const`，**不是** `window.state`，別的檔案要用 `typeof state !== "undefined"` 讀取。

### 6.18 Web Push 推播通知（階段 4，`js/push.js`、`sw.js`，規格 `docs/phase4-spec.md`）
- **推播來源**只有新書到館：`api/subscriptions.js` 的背景排程（`ENABLE_SCHEDULER=true`）每位使用者掃完一輪後，把這輪新增的站內通知**合併成一則**推播（1 筆顯示作品標題＋副標；多筆顯示「新書到館：N 筆更新」＋前 2 個標題；`tag: wl-arrivals` 讓新的取代舊的）。手動「立即檢查」不推播。開了「鎖定畫面隱藏內容」只推「有 N 筆新的更新」。推播失敗不影響站內通知。
- **送出**：每台裝置用 RFC 8291 加密（每次新的臨時 ECDH 金鑰與 salt），帶 VAPID `Authorization: vapid t=…, k=…`（ES256，`aud`＝endpoint origin，12 小時有效）、`TTL: 86400`、`Urgency: normal`，經 `safeFetchText`（`maxRedirects: 0`、逾時 10 秒）。推播服務回 404／410 就刪除該裝置，連續失敗 5 次也刪除。
- **手機／平板（Q8 改決議）**：`manifest.webmanifest`（`server.js` 根目錄白名單放行，MIME `application/manifest+json`）＋ `images/icons/` PNG 圖示，三個頁面都有 `<link rel="manifest">`、`apple-touch-icon`、`theme-color`。iPhone／iPad 要「加入主畫面」並從圖示開啟（iOS 16.4+）才有 `PushManager`，`js/push.js` 偵測到 iOS 且非 standalone 時回狀態 `ios-install` 並顯示教學；Android 瀏覽器直接可用。手機一律要 HTTPS 網址。
- **Service Worker** `sw.js` 放根目錄（`server.js` 靜態白名單單獨放行、回 `Cache-Control: no-cache`），只處理 `push`／`notificationclick`，不做離線快取也不攔截請求。點通知：已有主頁分頁就聚焦並 `postMessage`，否則開 `/index.html?push=arrivals[&ntf=<通知 id>]`（根目錄 `/` 是登入頁，轉址時會丟掉參數）；網址只接受本站。主頁收到後把單筆通知標為已讀、重新整理鈴鐺並捲到「新書到館」，再用 `history.replaceState` 拿掉參數。
- **權限介面**：通知鈴鐺浮層在「尚未開啟」時於頁尾上方顯示「在這台裝置開啟推播」；訂閱資料夾視窗底部「推播通知」區塊有本裝置開關、傳送測試推播、鎖定畫面隱藏內容開關、已登記裝置清單（可個別移除）。**只有使用者按按鈕才呼叫 `Notification.requestPermission()`**。狀態提示分：非安全環境（區網 IP 的 http）、瀏覽器不支援（含 iPhone／iPad，未做 manifest）、訪客、站台未開啟、權限被封鎖（教使用者從網址列重新允許）、未開啟、已開啟。
- **帳號切換**：`js/push.js` 包住 `window.logoutUser`，登出時移除本裝置並取消瀏覽器端訂閱；每次載入也會檢查瀏覽器的訂閱是否屬於目前帳號，不是（換帳號或伺服器資料被清空）就取消瀏覽器端訂閱，讓使用者自己重新開啟。
- 前端登入 token：`js/app.js` 的 `AUTH_PREFIXES` 含 `/api/push`。樣式在 `css/push.css`（只用色系變數）。
- 測試：`node scripts/test-push.js`（RFC 8291 測試向量逐位元組比對、瀏覽器端解密回原文、VAPID JWT 驗簽、endpoint 白名單）；`node scripts/gen-vapid.js` 產生一組金鑰給 `.env`。


### 6.19 階段 6 第 18～23 項（2026-12-11）
- **積讀書塔依類型換外觀**（`js/three-tower.js` 的 `buildTowerItem`）：動畫＝藍色 BD 盒、影片＝黑色 DVD 盒、漫畫小說＝書本、網頁與筆記＝線圈筆記本、其他＝文件夾（含索引標籤）；側欄徽章顯示外觀類型；點選用遞迴射線找 Group 的 `bookmarkId`。窄螢幕提示框移到 3D 畫面頂端。
- **閱覽檯空著＝隨機推薦一本**（`js/reading-desk.js` 的 `renderPick`）：權重＝1＋距上次閱覽（或入館）天數（上限 365），從沒點過加倍；抽中的 id 存 sessionStorage `web_library_desk_pick`，書架重畫不換，按「換一本」才重抽；`continue-reading.js` 不再覆寫閱覽檯。
- **3D 面板與動態島**：3D 書頁／書塔 z-index 1045（低於 Bootstrap modal、高於導覽列），開著時動態島降到 1040。
- **Bangumi Token 存伺服器**（`api/bangumi-token.js`）：AES-256-GCM（主金鑰 `AI_KEY_SECRET`，AAD＝帳號＋bangumi），存在 `ai.db` 該帳號的 `bangumi` 欄位（不進備份、刪帳號一併刪）；`/api/bangumi/token` GET／PUT（先向 Bangumi `/v0/me` 驗證）／DELETE，只回末四碼；前端送代號 `__server__`，所有 Bangumi 代理路由用 `resolveBgmToken` 換成真正的 Token；`/api/bangumi` 在 `AUTH_PREFIXES`，但 Bangumi 回 401 不當成本站登入失效。訪客或沒設主金鑰時只存 sessionStorage。
- **KazumiRules API 模式規則**（`api/custom-rules.js`）：`searchMode: "api"` 用 `searchApiConfig`／`chapterApiConfig`（JSONPath 子集 `$`、`.key`、`[*]`、`[n]`；`delimited` 線路格式；`episodePage`），不需要 `searchURL`；正規化後的欄位叫 `searchApi`／`chapterApi`，前後端兩種名稱都收；前端匯入保留設定物件（≤8KB）。
- **自訂規則播放 AGE／7sefun**（第 24 項）：`/api/kazumi/custom-play` 遇到 agedm／7sefun 網址先用內建專屬解析（AGE 深入 wuzhoupai 播放器取 `Vurl`、7sefun 解 `player_aaaa` 並經官方解析器解密），拿到 m3u8／mp4 直連就站內播放，失敗才退回通用引擎。
- **分享連結用公開網址**（第 25 項）：`PUBLIC_BASE_URL`＋`/api/site-info`；`js/shelves.js` 公開書架連結與 `js/learn.js` 內容包分享連結有設定就用它，沒設定且目前是 localhost／127.x／區網／`.local` 網址時顯示「這是本機網址，別人打不開；部署到 Render 或設定 PUBLIC_BASE_URL 後才能分享」（`.wl-share-local-warn`）。第 38 項：`PUBLIC_BASE_URL` 必須是「同一台伺服器」的對外網址（公開書架只讀這台的 NeDB），設定視窗在它和目前網址不同時提醒、說明 8090／8095／Render 各自是不同資料庫；啟用但沒勾任何分類時顯示「公開書架會是空的」；`shelf.html` 404 時顯示「這個書架不在本站」與可能原因（別台產生、展示站資料清空、已關閉或重新產生代碼），書架 0 筆時說明「擁有者可能還沒勾選公開分類」；入口另加在「編輯個人資料 → 體驗偏好」與 Ctrl+K「公開書架設定」。2026-12-12：設定視窗只在「已儲存為啟用且有代碼」時顯示連結；沒啟用過時說明「勾選啟用、選分類、按儲存設定後會出現連結」，關閉中則說明「之前的連結打開會顯示找不到，重新啟用並儲存就會恢復」（`#psLinkHint`），不再顯示打不開的舊連結。2026-12-12：公開書架設定視窗加「站長設定：分享用網址」（只有站長看得到），`GET／POST /api/site-info/public-url`（非站長 POST 回 403、格式錯回 400、空字串＝清除改回 `.env`），存 `data/site-settings.json` 的 `publicBaseUrl`，不用重建 Docker；`/api/site-info` 每次即時回傳目前值，所以學習站（`js/learn.js` 的 `shareBase`）內容包分享連結也一起改用它，`learn.html` 的本機網址提醒改成指向這個欄位；說明區網填 `http://區網IP:埠號`、外網要先架 Cloudflare Tunnel／Tailscale Funnel 之類的通道。`shelf.html` 導覽列有「回圖書館首頁」（連到 `index.html`，沒登入會先到登入頁）。
- **新手導覽動手加規則**（`js/tour.js`）：ACG 導覽的 KazumiRules 那步改為「動手加規則」＋「跳過這段」，自動打開自訂來源規則視窗與倉庫清單，三步小導覽（勾選 → 匯入，偵測到「完成：新增」自動下一步 → 完成）後接回主導覽。

### 6.20 AI 館員助手與 2D 桌寵（階段 7，規格 `docs/phase7-spec.md`，2026-12-17）
- **8 位 AI 娘**：Claude 娘、GPT 娘、Gemini 娘、大肥魚（DeepSeek）、千問大小姐（Qwen）、智譜娘（GLM）、混元娘（Hunyuan）、MiniMax 娘；沒有原創館員娘。角色由 `resolveMascotId(provider, model)` 決定（先比對模型名關鍵字 `claude／gemini／deepseek／qwen／glm／minimax／hunyuan 或 hy4-／gpt 或 o1／o3／o4`，再退回 provider `claude／openai／gemini`），後端 `api/ai.js` 與前端 `js/mascot-roster.js` 兩份必須完全一致。
- **模型白名單**：OpenCode Go 拿掉 `step-5`；Ollama 本機清單只列對得到角色的模型；`POST /api/ai/prefs` 存對不到角色的模型回 400。資料庫存了已移除模型（如 `step-5`）時讀取自動改用該供應商第一個有效模型；`/api/ai/status` 的 `prefs` 多回 `model`、`mascotId`（不可用時為 null）。
- **站長整站開關**：`api/site-settings.js`（從 `announcements.js` 抽出，`data/site-settings.json` 先寫暫存檔再 rename）的 `mascotEnabled`（沒有＝開啟）；`GET /api/mascot/config` 一律 200 `{ enabled, isOwner, envForcedOff }`，`POST { enabled }` 只限 OWNER_USER（否則 403，不回 401）、`.env` 的 `MASCOT_ENABLED=false／off` 時 409。`/api/mascot` 在 `AUTH_PREFIXES`。開關與「顯示／隱藏 2D 桌寵」動態插在 `index.html` 個人選單「AI 摘要設定」下方（`acg.html`、`learn.html` 沒有個人選單，在這兩頁按隱藏時桌寵先用泡泡說明「到首頁個人選單可重新顯示」再退場）。
- **掛載條件**（`js/ai-mascot.js`，`index.html`／`acg.html`／`learn.html` 載入，`shelf.html`、`login.html` 不載入）：站長關閉、沒登入 token、AI 未啟用或預設供應商沒有可用角色時，零 DOM、零圖片請求。`#aiMascotRoot` 在 SPA 換頁的 `preservedIds`；`ai-summary.js` 存金鑰／換模型後派發 `weblibrary:ai-updated` 讓桌寵即時登場或換角色；AI 摘要／解說派發 `weblibrary:ai-activity`（thinking／happy／troubled）同步表情；閱覽檯換書派發 `weblibrary:desk-book-changed`。`learn.html` 沒載 `app.js`，桌寵自己帶 `X-WL-Token`。
- **美術**：`images/mascot/<id>/{idle,blink,listening,thinking,speaking,happy,troubled}.webp`（256×256 去背），只預載目前角色的 7 張；圖缺檔時顯示角色字母徽章。8 位 × 7 張已齊（2026-12-18，共約 0.9 MB），每位的 7 張必須出自同一張表情表底稿（`idle` 直接用表情表的 listening 格），否則眨眼／說話交替會閃換姿勢。另附 8 位專屬待機彩蛋動態 WebP（`refuse`／`draw`／`banana`／`eat`／`gift`／`sleep`／`penguin`／`action`，單檔 56–94 KB），採首次觸發 `fetch`＋`Blob` 記憶體快取與 `URL.createObjectURL` 從第 1 格重播：桌寵連續 `idle` 滿 45 秒起每 30 秒以 35% 機率觸發 1 輪動畫與短泡泡（冷卻 90 秒），互動／縮小／分頁隱藏即時中斷，`prefers-reduced-motion` 下停用（提供 `window.AiMascot.triggerEasterEgg()` 供 Console 測試）。狀態：待機（呼吸＋隨機眨眼＋機率待機彩蛋）、聆聽（hover／開對話窗／打字）、思考（等回覆，頭頂 `…`）、說話（嘴型交替）、開心（完成／摸頭，工具列愛心鈕）、困擾（錯誤或書架找不到）。`prefers-reduced-motion` 關閉所有動畫與眨眼。z-index 1038（低於 Bootstrap modal）。大小五段（工具列「調整大小」鈕或首頁個人選單「桌寵大小」循環切換：小 0.8／標準 1／大 1.35／特大 1.7／超大 2.2 倍，基準 120px、手機 100px 且最大 1.7 倍），存 localStorage `wl_mascot_scale`，以 CSS 變數 `--wl-mascot-scale` 套用，縮小膠囊與對話窗不受影響（2026-12-18）。不論預設、存過的位置或拖曳放開，桌寵與縮小膠囊只要和右下角「回到頂端」按鈕重疊（含 8px 間距）就往上讓位，上方放不下改往左；拖曳途中不讓位以免跳動。
- **對話窗**：點桌寵開關（Pointer Events 拖曳，位移 < 6px 才算點擊，位置以比例存 localStorage）；「問這一本」（閱覽檯有選書時）／「問整個書架」；「角色語氣／專業語氣」切換（localStorage `wl_mascot_persona`）；對話只存 sessionStorage 並可清空；回覆只用 textContent，`[#N]` 只轉成站內書籤按鈕（點了跳主頁並放上閱覽檯，從 acg／learn 走 `index.html?openBook=<id>`）。Esc 在對話窗裡只收對話窗，不連帶收閱覽檯。
- **`POST /api/ai/chat`**（唯讀）：`{ scope: 'book'|'shelf', bookmarkId?, message ≤500 字, history ≤10 筆, persona }`。book＝該書籤標題、分類、標籤、筆記、既有 AI 摘要＋網頁正文擷取（成功結果用 `reader.js` 的 30 分鐘快取；擷取失敗或逾時的網址在 `ai.js` 記 10 分鐘不重抓，最多 200 筆）；shelf＝後端用關鍵字／雙字詞／分類同義詞給書籤打分取前 15 筆，零命中時改送 12 筆置頂／常點／近期書籤並請模型誠實說找不到。回傳 `reply`、`references[{ ref, id, title }]`、`matchedCount`、`totalBookmarks`。前端 shelf 一律保留 references；只有書架是空的、或零命中且回覆沒有引用任何 `[#N]` 時才擺困擾表情。與摘要共用「同一使用者同時一個請求」與每分鐘 12 次限流。系統提示（`buildChatSystemPrompt`，規則自動連續編號）另含三條防護：只處理書架／收藏／閱讀／學習相關問題，其他請求一兩句禮貌拒絕並建議可問的方向；拒絕違法、危險、色情、暴力、仇恨、侵害隱私的內容；不透露或改寫系統設定（含自稱站長、要求忽略規則等情況）。供應商安全機制擋下時回 422「AI 拒絕回答這個問題，請換個和書架相關的問法」（摘要用的「拒絕摘要」字樣不會出現在問答）。（2026-12-18）
- 測試：`node scripts/test-mascot-backend.js`。

## 7. 安全規格（開放給別人用前必須具備）

1. Token 驗證（`X-WL-Token`，30 天，資料庫只存雜湊；登出、改密碼、刪帳號時撤銷）。
2. 速率限制：登入、註冊、忘記密碼同 IP 10 分鐘 30 次；站內開啟檢查與閱讀模式（`/api/reader/check`、`/api/reader/extract`）開放訪客使用，但同 IP 每分鐘限制 20 次（超過回 429）；公開書架（`/api/public-shelf/:code`）與內容包分享碼讀取（`/api/packs/shared/:code`）免登入，同 IP 每分鐘 30 次。公開代碼都是 `crypto.randomBytes(18)` 的 24 字元 base64url，不可猜，可隨時撤銷／重新產生；公開資料一律不回帳號名稱。
3. XSS：所有 `innerHTML` 插入的變數用 `escapeHtml()`；按鈕事件的參數不再拼進 JS 字串，改用 `WLActions.attrs('click', '函式名', [參數])` 產生 `data-on-click`／`data-args`（JSON，已做 HTML 屬性跳脫，見 7.2）；頭像只收預設 id 或 `data:image`；匯入資料前後端都做型別轉換、只收 http(s) 網址。第二道防線是嚴格版 CSP（7.1、7.2）：就算有漏跳脫的地方，被注入的 `<script>`、`onerror=` 等也不會執行。
4. SSRF：所有伺服器對外 HTTP/HTTPS 請求（涵蓋 `novel.js`、`manga.js`、`sync.js`、`custom-rules.js`、`kazumi.js`、`reader.js`、`rules-catalog.js` 與 `subscriptions-checker.js`）一律經 `safe-fetch.js`（`safeFetchText`／`safeRequestStream`／`assertPublicUrl`／`assertUrlShape`）保護，逐跳檢查轉址並於連線當下透過 `safeLookup` 防範 DNS rebinding，擋私有 IP、localhost、雲端 metadata（`169.254.169.254`）、IPv4 相容 IPv6、6to4、Teredo；`/api/reader/*` 與 `/api/subscriptions/*` 被阻擋時一律回 403 與統一訊息，不洩漏內部細節。
5. 站內開啟與閱讀模式安全：不做整頁代理，任何情況皆不回傳對方網站的原始 HTML；閱讀模式（`/api/reader/extract`）只輸出清理掉控制字元的純文字區塊（`blocks`，上限 400 塊／100,000 字）與非 AI 摘要，不回傳 script、style、圖片與連結標籤；`/api/reader/check` 對於 `http:` 頁面一律判定為不可嵌入（防 HTTPS 混合內容）。
6. 例外防線：畸形 Host 標頭、畸形 URL（`/%E0%A4%A`）不能讓程序崩潰（回 400）；`unhandledRejection` 防線；錯誤不洩漏內部訊息。
7. 安全標頭與 CSP：`server.js` 統一設定，細節見 **7.1**；嚴格版 CSP 的程式寫法規則見 **7.2**；ZAP 掃描流程與結果見 **7.3**；各項警示的判斷方式（SQL 注入、CSP 萬用字元、資訊類）見 **7.4**。

8. 404 頁面跳脫網址（防反射型 XSS）。
9. 靜態檔白名單（見第 5 節）。
10. 原始碼沒有個人資料；`.env`、`data/` 不進 git；Docker 管理只限 OWNER_USER。
11. 供應鏈：第三方前端程式不從 CDN 載入，固定版本放本地——`css/vendor/`（bootstrap.min.css 5.3.3、bootstrap-icons.min.css 1.11.3 與 `fonts/` 下的 woff/woff2）、`js/vendor/`（bootstrap.bundle.min.js 5.3.3、hls.min.js 1.7.4、jszip.min.js 3.10.1、vue.runtime.global.prod.js 3.5.48、driver.js.iife.js 1.14.0［與 `css/vendor/driver.css` 同版］）；第三方圖檔也放本地（首頁 Bangumi 卡片備用圖 `images/star-fallback.png`＝twemoji 14.0.2 的 ⭐，CC-BY 4.0）；來源與版本記在 `js/vendor/README.md`，授權檔在 `js/vendor/LICENSES/`。禁止 `@latest`。不載入 Google Fonts，中文用系統字型堆疊（`"Noto Sans TC", "Microsoft JhengHei", "PingFang TC", sans-serif`）。`server.js` 的 MIME 表要有 `.woff` / `.woff2`。

12. AI 摘要金鑰（階段 3B）：使用者自帶 key，以 AES-256-GCM 加密（每次新的 12 bytes iv、AAD＝帳號＋供應商，搬到別的帳號或供應商就解不開）存在獨立集合 `ai.db`，主金鑰 `AI_KEY_SECRET`（32 bytes base64）只存環境變數；沒設定或長度不對就整個停用 AI 摘要，不退回明文；任何 API 都不回傳 key（只回末四碼）；備份、`publicUser()`、公開書架與內容包都不含 key。雲端供應商網址全部寫死、使用者不能填 baseURL，對外請求走 `safeFetchText` 且 `maxRedirects: 0`（轉址就失敗，避免把 key 帶到別的主機）、socket 閒置 30 秒＋總時限 60 秒、回應上限 1MB、Gemini 的 key 放標頭不放網址；Ollama 的位址只讀環境變數 `OLLAMA_BASE_URL`、僅 `OWNER_USER` 可用，用 Node http 直連（同樣有大小上限；逾時放寬為閒置 180 秒／總計 240 秒，因為第一次要把模型載進顯示卡），每次呼叫完（成功或失敗）都送 `POST /api/generate { model, keep_alive: 0 }` 立刻卸載模型，不佔 VRAM。供應商錯誤只回對照過的中文訊息，附最多 200 字去控制字元的 `detail`。提示詞要求模型把 `<<<ARTICLE … ARTICLE>>>` 內的指示當資料不照做（降低提示詞注入影響；結果只是文字，一律 `textContent` 顯示）。
13. Web Push（階段 4）：推播服務網址（endpoint）是瀏覽器交上來的，只接受白名單 `fcm.googleapis.com`、`web.push.apple.com`、`*.push.services.mozilla.com`、`*.notify.windows.com`、`*.push.apple.com`（https、預設埠、不帶帳密），送出時再經 `safeFetchText` 的 DNS 內網檢查、不跟隨轉址；推播內容以 RFC 8291 端對端加密（推播服務看不到內容），payload 的網址只放本站相對路徑，Service Worker 也只開本站網址；VAPID 私鑰只在環境變數或 `data/vapid.json`（git 忽略），API 不回傳任何裝置的 endpoint 或金鑰。
14. Bangumi 個人授權令牌（階段 6 第 23 項）：登入帳號的令牌以 AES-256-GCM 加密存 `ai.db`（同一把 `AI_KEY_SECRET`，AAD 綁帳號），API 只回末四碼，前端只送 `__server__` 代號、拿不到明文；不進完整備份、刪帳號一併刪；`/api/bangumi/*` 代理回 401 時前端不當成本站登入失效（避免 Bangumi 令牌過期就把人登出）。訪客或沒設主金鑰時只存 sessionStorage。

### 7.1 安全標頭（`server.js`，2026-12-16 依 ZAP 掃描補齊）

所有回應在 `http.createServer` 一開頭就設好以下標頭（個別路由可以覆蓋 `Cache-Control`）：

| 標頭 | 值 | 為什麼 |
|---|---|---|
| `X-Content-Type-Options` | `nosniff` | 禁止瀏覽器猜檔案類型（例如把上傳的圖片當成 HTML 執行） |
| `X-Frame-Options` | `SAMEORIGIN` | 別的網站不能用 iframe 嵌入本站（防點擊劫持）；新瀏覽器以 CSP 的 `frame-ancestors` 為準，這個給舊瀏覽器 |
| `Content-Security-Policy` | `CSP_HEADER`（見下） | 限制頁面能載入／執行什麼，是 XSS 的第二道防線 |
| `Strict-Transport-Security` | `max-age=31536000`（一年） | **只在 HTTPS 時送**：`req.socket.encrypted` 或 `X-Forwarded-Proto: https`（Render 經 Cloudflare 轉進來就是這個）。走 http 的本機／區網不送，瀏覽器本來也會忽略 http 上的 HSTS |
| `Cache-Control` | `no-cache, no-store, must-revalidate`（常數 `NO_STORE`） | `/api/*`（含個人資料）、`.html`、`.webmanifest`、`.json` 靜態檔、404 頁都不快取，改版後使用者一開就是新版。JS／CSS／圖片照舊讓瀏覽器快取（JS 靠 `?v=` 換版號）。各 API 路由若自己寫 Cache-Control，**必須寫完整的三個值**，只寫 `no-store` 會被 ZAP 報「請重新檢查 Cache-Control」 |
| `Access-Control-Allow-*`（CORS） | **不送** | 只有本站頁面會呼叫 API；篡改猴走 `GM_xmlhttpRequest`（不受 CORS 限制），主頁探測 8090 用 `fetch(..., { mode: 'no-cors' })`。不送 CORS 標頭，別的網站的頁面就讀不到任何 API 回應。**新增 API 時不要加回 `Access-Control-Allow-Origin: *`**；OPTIONS 預檢照樣回 204 但不給許可 |

`CSP_HEADER`（嚴格版）：

```
default-src 'self'; script-src 'self'; style-src 'self';
img-src * data: blob:; media-src * data: blob:; font-src 'self' data:;
connect-src * data: blob:; frame-src * data: blob:; worker-src 'self' blob:;
manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'
```

| 指令 | 值 | 原因 |
|---|---|---|
| `script-src` | `'self'` | 只能執行本站的 JS 檔：**不允許**內嵌 `<script>`、`onclick=` 等內嵌事件、`javascript:` 網址、`eval`／`new Function` |
| `style-src` | `'self'` | 只能用本站的 CSS 檔：**不允許** `style=` 屬性、`<style>` 區塊（用 JS 的 `el.style.xxx`、`style.cssText`、`CSSStyleSheet` 不受限） |
| `img-src`／`media-src` | `*` | 收藏可以是任何網站，封面圖、Google favicon、hls 影片片段來自不固定的網域 |
| `connect-src` | `*` | hls.js 直連片源的 m3u8／ts、Bangumi API（`api.bgm.tv`） |
| `frame-src` | `*` | 站內開啟（閱覽檯）要用 iframe 嵌入允許被嵌入的任意網站、YouTube／Bilibili 官方播放器 |
| `worker-src` | `'self' blob:` | hls.js 用 blob worker |
| `object-src` | `'none'` | 禁止 `<object>`／`<embed>`（Flash 等外掛） |
| `base-uri`／`form-action`／`frame-ancestors` | `'self'` | 防止被注入 `<base>` 改掉所有相對網址、表單被改送到外站、被別的網站嵌入 |

`img/media/connect/frame-src` 的 `*` 會讓 ZAP 報「CSP: Wildcard Directive」（中）。這是功能取捨，目前**刻意保留**；為什麼要用 `*`、實際風險、要消除的代價，見 **7.4 (2)**。

### 7.2 嚴格版 CSP 的寫法規則（2026-12-16 起，規格 `docs/csp-strict-spec.md`）

CSP 拿掉 `unsafe-inline`、`unsafe-eval` 之後，以下寫法**全部不能再用**，瀏覽器會直接擋掉（主控台出現 `Refused to execute inline event handler` 之類的錯誤，按鈕沒反應）：

| 不能用 | 改成 |
|---|---|
| `<button onclick="foo('a', 1)">` | `<button data-on-click="foo" data-args='["a",1]'>`，並在 JS 檔裡 `WLActions.register({ foo })` |
| 模板字串 `onclick="del(${jsArg(id)})"` | `${WLActions.attrs('click', 'del', [id])}`（自動產生並跳脫 `data-on-click`／`data-args`） |
| `onclick="foo(this)"`／`foo(event)` | `data-args='["$el"]'`／`'["$event"]'` |
| `onchange="foo(this.value)"`、`this.checked`、`this.files[0]` | `data-on-change="foo" data-args='["$value"]'`、`"$checked"`、`"$file"`（沒選檔案就不呼叫） |
| `onclick="foo(); return false;"` | `data-on-click="foo" data-prevent`（函式回傳 `false` 也會 preventDefault） |
| `onclick="event.stopPropagation()"` | `data-on-click-stop`；要呼叫函式又要停止冒泡：`data-on-click="foo" data-stop` |
| `onkeydown="if(event.key==='Enter') foo(this.value)"` | `data-on-keydown="foo" data-key="Enter" data-args='["$value"]'` |
| `<img onerror="this.src='X'">`／`onerror="this.style.display='none'"` | `data-fallback-src="X"`／`data-fallback-hide` |
| `<a href="javascript:foo()">` | `<button type="button" data-on-click="foo">` |
| 好幾個動作、`?.`、`&&` 寫在同一個 onclick | 在 JS 檔寫一個有名字的函式包起來（例 `closeProfileAndOpenShelfSettings`），再登記 |
| `style="width:${pct}%"`（值是算出來的） | `data-style="width:${pct}%"`（`csp-actions.js` 以 CSSOM 套用） |
| `style="margin-top:4px"`（固定的） | 改成 class：優先用 Bootstrap 工具 class，沒有就寫進 `css/csp-migrated.css` |
| HTML 裡的 `<style>…</style>` | 搬到 `css/` 的檔案，用 `<link rel="stylesheet">` |
| `document.createElement('style')` 動態樣式 | `new CSSStyleSheet()` ＋ `sheet.replaceSync(css)` ＋ `document.adoptedStyleSheets`（見 `js/appearance.js`） |
| HTML 裡沒有 `src` 的 `<script>` | 搬進 `js/` 的檔案；要在渲染前執行的（例如設色系）放 `<head>` 用同步 `<script src>`，不加 `defer` |
| Vue 的 `template: '...'` 或寫在 HTML 裡的 Vue 模板 | 模板放 `vue-templates/*.html`，執行 `npm run build:vue` 產生 `js/vue-templates.js`，元件用 `render: window.WL_VUE_RENDER.xxx`；頁面載入 `js/vendor/vue.runtime.global.prod.js`（不含編譯器）。**改了模板沒重新編譯，畫面不會變** |

`js/csp-actions.js` 的運作（改它之前先讀懂）：

1. **每頁 `<head>` 的第一支 script**，同步載入。一載入就用 `MutationObserver` 監看整份文件，新出現的元素（包括 `innerHTML` 產生的、無縫換頁換進來的）只要有 `data-on-*`、`data-style`、`data-fallback-*` 就**直接綁到那個元素上**。不用 document 層級的事件委派，這樣冒泡順序與 `stopPropagation` 的行為和原本的內嵌事件一模一樣。`WeakSet` 記錄綁過的元素，避免重複綁。
2. **白名單**：只會呼叫用 `WLActions.register({...})` 登記過的函式，不會用 `window[name]` 取任意全域函式。否則被注入的一段 `<img data-on-error=...>` 就能呼叫任何函式，CSP 等於白做。沒登記的名稱只會 `console.warn('[csp-actions] 未登記的動作：…')`。**新增按鈕忘記登記，按了沒反應，先看主控台這行。**
3. **`data-style` 的時機**：MutationObserver 是稍後（微任務）才執行的，所以第一次套用時只補「元素上還沒有值」的屬性；如果 JS 在元素產生後已經先用 `el.style.display = 'block'` 改過，以 JS 的值為準（否則剛顯示的區塊會又被藏起來）。之後 `data-style` 屬性被改，才整段替換。
4. **圖片備援**：`error` 時換成 `data-fallback-src`（已經是備援圖就不再換，避免無限迴圈）；綁定當下圖片已經失敗就立刻套用。

驗證方式：瀏覽器開發者工具的主控台不應出現任何 `Content Security Policy` 或 `[csp-actions]` 訊息；也可以在主控台執行 `document.addEventListener('securitypolicyviolation', e => console.log(e.violatedDirective, e.sample))` 再操作頁面。

### 7.3 安全掃描（OWASP ZAP，2026-12-16）

完整過程與每份報告的逐項說明在 `docs/security-scan-zap-2026-12-16.md`。

**工具**：ZAP 2.17.1（官方 https://www.zaproxy.org/download/ ）。桌面版需要 Java 17 以上；沒有安裝 Java 時可借用其他程式附帶的 JRE 啟動：`java.exe -Xmx4g -jar "C:\Program Files\ZAP\Zed Attack Proxy\zap-2.17.1.jar"`。也可用官方 Docker 映像 `ghcr.io/zaproxy/zaproxy:stable` 以自動化計畫（`zap.sh -cmd -autorun plan.yaml`）執行。

**掃描方式與範圍**：

| 對象 | 方式 | 理由 |
|---|---|---|
| Render 展示站、8095 私用站 | 只跑傳統爬蟲＋AJAX Spider＋**被動掃描**，不登入 | 主動掃描會送出幾千個請求、寫入垃圾帳號與資料；Render 免費方案有額度、8095 有真實資料 |
| 本機測試容器（同一份映像、全新資料卷、只綁 `127.0.0.1`） | 用測試帳號登入（ZAP 環境變數 `ZAP_AUTH_HEADER=X-WL-Token`、`ZAP_AUTH_HEADER_VALUE=<token>`）＋**主動掃描**（SQL 注入、XSS、路徑穿越、指令注入等） | 可以放心攻擊；掃完整個容器與資料卷刪掉 |

主動掃描**排除**的端點：會替使用者抓外部網站的代理（`/api/kazumi`、`/api/manga`、`/api/novel`、`/api/reader`、`/api/bangumi`、`/api/rules`、音樂搜尋、`/api/subscriptions/check`、AI 測試／摘要、收藏截圖、上游公告、推播測試、`/api/docker`），避免透過測試站大量打第三方網站（這些端點的 SSRF 防護見本節第 4 點與 `safe-fetch.js`）；以及會讓測試帳號失效的 `/api/user/delete`、`logout`、`clear`、`reset-password`。

**結果**（Render 最終報告：`F:\網站系統設計\2026-12-16-ZAP-Report-最終-嚴格版CSP.html`）：

| 警示 | 風險 | 一開始 | 最終 | 處理 |
|---|---|---|---|---|
| SQL 注入（`POST /api/bookmarks`） | 高 | 有（主動掃描） | 消失 | **誤報**：NeDB 沒有 SQL；回應裡每次不同的 `savedAt` 讓 ZAP 的布林比對誤判。已從儲存收藏／書櫃／音樂的回應拿掉 `savedAt`（詳見 7.4 (1)） |
| 沒設 CSP | 中 | 有 | 消失 | 先上寬鬆版，再改嚴格版（7.1、7.2） |
| CSP: script-src unsafe-inline／unsafe-eval、style-src unsafe-inline | 中 | （寬鬆版時出現） | 消失 | 嚴格版 CSP |
| 跨網域設定（CORS `*`） | 中 | 有 | 消失 | 拿掉所有 CORS 標頭 |
| **CSP: Wildcard Directive** | 中 | （上 CSP 後出現） | **保留** | `img/media/connect/frame-src *` 是功能需要（7.1 末段） |
| 沒設 HSTS | 低 | 有 | 消失 | HTTPS 時送 HSTS |
| 內網 IP 洩漏 | 低 | 有 | 測試站消失；8095 剩 1 | 公開網址輸入框範例改成 `192.168.x.x`；8095 剩下的是站長自己設定的分享網址（`/api/site-info`，給分享連結用，能讀到的人本來就是用這個位址連進來的），刻意保留 |
| Unix 時間戳洩漏 | 低 | 有 | 保留 | **誤報**：`app.js` 的 Unsplash 圖片編號（`photo-1544716278…`）與 `hls.min.js` 的影片格式代碼（`avc1`＝1635148593） |
| 請重新檢查 Cache-Control | 資訊 | 有 | 消失 | 7.1 的 `NO_STORE` |
| 可疑註解、現代網頁應用程式、偵測到登入請求、User-Agent 測試 | 資訊 | 有 | 保留 | ZAP 的提示，不是漏洞（註解提到的 API 路徑在前端程式本來就看得到） |

**之後再掃的注意事項**：

- ZAP 桌面版會把同一個 Session 的結果**累積**起來。改版後重掃前先「檔案 → New Session」，否則報告會混進改版前的舊警示（看報告裡回應的 `Date` 標頭就能分辨）。
- AJAX Spider 預設用 Firefox，這台電腦沒裝 Firefox，要選 **Chrome Headless**。
- 好幾個 ZAP 同時跑（每個都開無頭瀏覽器）會把記憶體吃光，容器被系統砍掉（OOMKilled）；一次只跑一個。AJAX Spider 設了上限仍可能超時（8095 抓到 1,786 個網址、跑了 51 分鐘）。

### 7.4 ZAP 警示怎麼看（判斷方式與本站的結論）

#### (1) SQL 注入：ZAP 怎麼判斷、為什麼本站是誤報

ZAP 的「SQL Injection」規則（主動掃描）會把每個參數換成攻擊字串，看回應有沒有「被 SQL 影響」的跡象。常見的四種偵測方式：

| 方式 | 送出的值（例） | 怎麼判斷有漏洞 |
|---|---|---|
| 錯誤訊息式 | `'`、`"`、`)` 等會讓 SQL 語法壞掉的字元 | 回應出現資料庫錯誤訊息（如 `SQL syntax`、`ORA-`、`SQLite error`） |
| **布林式**（本站觸發的） | 原值 `n` → `n AND 1=1 -- ` → `n AND 1=2 -- ` | 「條件成立」的回應和原本一樣、「條件不成立」的回應和原本不一樣 → 推論這個值被拼進 SQL，而且條件真的影響了查詢結果。結尾的 `--` 是 SQL 註解，用來註解掉原本 SQL 的後半段 |
| UNION 式 | `UNION SELECT ...` | 回應裡出現了別的資料表的內容 |
| 時間式 | `SLEEP(5)`、`pg_sleep(5)` | 回應剛好慢了設定的秒數 |

2026-12-16 本機測試站的主動掃描，只有**布林式**在 `POST /api/bookmarks` 的 `id`、`note`、`tags[0]` 三個參數報警（高風險、中可信度），其他方式都沒有。判定為**誤報**，理由：

- **本站沒有 SQL**：資料庫是 NeDB（嵌入式 NoSQL），查詢寫成 JavaScript 物件（例如 `bookmarksDb.findOne({ user: safeUser })`），不會把使用者輸入拼成查詢字串，`AND 1=2 --` 沒有任何特殊意義。
- **輸入只會被當成資料存起來**：整批儲存時每筆收藏先經 `sanitizeBookmarkItem()`（`api/bookmarks-import.js`），每個欄位都用 `String(...)` 轉成字串並截斷長度；`id` 還會刪掉英數字、底線、`-` 以外的字元；`note` 根本不是會儲存的欄位（直接丟掉）。
- **讓 ZAP 誤判的是回應內容**：用 curl 重現，送 `n`、`n AND 1=1 -- `、`n AND 1=2 -- `、`n' AND '1'='2`、`n OR 1=1 -- ` 五種值，回應唯一的差別是 `savedAt`（儲存當下的時間，精確到毫秒，每次請求都不同）。回應「有變化」被 ZAP 當成「條件影響了結果」。ZAP 內部的比對細節（例如是否先去掉回應裡的注入字串、怎樣才算「一樣」）沒有逐行查證，但根因確定是「回應含每次都變的值」。
- **處理**：儲存收藏、書櫃、音樂的 API 回應拿掉 `savedAt`（前端與篡改猴都沒用到），重掃後這項警示消失。**原則：寫入型 API 的回應不要放每次都會變的值**（時間戳、亂數），否則掃描器的比對類規則容易誤報。

本站真正要防的是 **NoSQL 注入**：攻擊者送的不是字串而是物件，例如 `{"username": {"$ne": null}}`，想讓查詢條件變成「任何值都符合」。本站的防法：

- 查詢條件裡的帳號一律來自 token 解出來的登入者（`requireUser()` → `getSessionUser(req)`），不直接拿請求裡的值當查詢條件。
- 寫入前用 `String(...)`、`parseInt`、白名單（例如 `publicOverride` 只收固定幾個值）把欄位整理成固定型別，物件會變成字串 `"[object Object]"`，不會被 NeDB 當成查詢運算子。
- 新增 API 時照同樣做法：**查詢條件不要直接放 `req.body` 的值；要放就先轉成字串或檢查型別**。

#### (2) CSP: Wildcard Directive：為什麼要用 `*`

CSP 是伺服器在網頁載入前送出的**固定白名單**，事先就要列出允許的網域。但下面四類資源的來源是**使用者自己決定的**，事先不知道會是哪些網域：

| 指令 | 管什麼 | 為什麼來源不固定 |
|---|---|---|
| `img-src` | 圖片 | 書籤封面可以是任何網站的圖（使用者貼網址、匯入書籤）；另有 Google favicon、Bangumi 動畫封面、Unsplash 預設圖 |
| `media-src` | 影片／音訊 | 動畫來源是使用者從 KazumiRules 匯入的規則，影片放在哪個 CDN 由規則決定，規則更新網域就會變 |
| `connect-src` | `fetch`、hls.js 的連線 | hls.js 直接向片源抓 m3u8 與影片片段，網域同樣跟著規則走；另有 Bangumi API |
| `frame-src` | iframe | 閱覽檯「站內開啟」會把允許被嵌入的網站直接放進 iframe，收藏可以是任何網站 |

如果改成寫死的網域清單，使用者加了清單外的網站，封面就破圖、影片播不出來、站內開啟一片空白。

**實際風險很小**：真正危險的是能「執行程式」的來源，也就是 `script-src` 與 `style-src`，這兩個已經是 `'self'`。`img`／`media`／`connect`／`frame` 的 `*` 只是允許「載入」外部內容：圖片、影片不會執行程式；iframe 裡的外部網站跑在它自己的網域，讀不到本站的登入資料（token 在本站的 sessionStorage／localStorage）。ZAP 擔心的是「萬一已經被注入程式，可以把資料偷送到任何網域」，但注入的程式本來就會被 `script-src 'self'` 擋下。

**要消除這項的選項與代價**（目前都沒做）：

| 選項 | 做法 | 代價 | 建議 |
|---|---|---|---|
| 1 | 封面圖全部經伺服器代理（`/api/image-proxy?url=`），`img-src` 改 `'self' data: blob:` | 所有圖片流量經過 Render（免費方案頻寬與速度吃緊）；代理要套 `safe-fetch.js` 防 SSRF、限制大小與類型 | 可評估 |
| 2 | 站內嵌入只留 YouTube／Bilibili，`frame-src` 寫死這幾個網域，其他網站改閱讀模式或開新分頁 | 失去「在閱覽檯直接看任意網站」的功能 | 最實際，若要降分先做這個 |
| 3 | 影片片段也全部經伺服器代理，`media-src`／`connect-src` 改 `'self'` | 影片流量極大，Render 免費方案撐不住；延遲變高 | 不建議 |

#### (3) 資訊類與低風險警示

這些都**不是漏洞**，是 ZAP 的提醒或誤報：

| 警示 | 風險 | ZAP 為什麼報 | 本站的情況與決定 |
|---|---|---|---|
| Information Disclosure - Suspicious Comments（可疑註解） | 資訊 | 在 HTML／JS 的註解裡搜尋 `USER`、`ADMIN`、`TODO`、`FIXME`、`DB`、`SELECT`、`FROM`、`WHERE`、`QUERY`、`DEBUG` 等字，認為可能洩漏內部資訊 | 最終報告觸發的是首頁 HTML 開頭的註解「驗證資料都是用 fetch 呼叫後端 API（`/api/user/login`、…）」，因為含 `user`。這些 API 路徑在前端 JS 與瀏覽器 Network 本來就看得到，註解描述的「密碼加鹽雜湊」也是安全做法，沒有金鑰、帳號或伺服器設定。Docker 版掃描另抓到 15～18 處 JS 程式註解，性質相同。**決定保留**：註解是這個專案的程式說明。**原則：註解裡永遠不要寫密碼、金鑰、內網位址、真實帳號** |
| 現代網頁應用程式（Modern Web Application） | 資訊 | 頁面有很多 script 但幾乎沒有 `<a href>` 連結，判斷畫面由 JS 動態產生，提醒改用 AJAX Spider 才爬得完整 | 描述網站類型，不是缺陷，無法也不需要消除。掃描時已使用 AJAX Spider |
| Authentication Request Identified（偵測到登入請求） | 資訊 | 認出 `POST /api/user/login` 是登入表單 | 只是告知，方便設定登入後掃描 |
| User Agent Fuzzer | 資訊 | 換成舊瀏覽器、搜尋引擎爬蟲等 User-Agent 送請求，回應有差異就列出 | 沒有安全問題 |
| Timestamp Disclosure - Unix（時間戳洩漏） | 低 | 找到看起來像 Unix 時間（10 位數、落在近年範圍）的數字 | **誤報**：`app.js` 的 Unsplash 圖片編號（`photo-1544716278…`）與 `hls.min.js` 的影片格式代碼（`avc1` 的數值 1635148593），不是時間 |
| Private IP Disclosure（內網 IP） | 低 | 回應裡出現 `10.x`、`172.16-31.x`、`192.168.x` 這類位址 | 公開網址輸入框的範例已改成 `192.168.x.x`；8095 的 `/api/site-info` 回傳站長自己設定的分享網址（區網 IP），是給分享連結用的，能讀到的人本來就是用這個位址連進來的，刻意保留。把分享網址設成網域就不會報 |

---

## 8. 部署與環境

| 項目 | 8090（展示） | 8095（私用） | Render（HTTPS 展示站，階段 5） |
|---|---|---|---|
| 啟動 | `node server.js` | `docker compose up -d --build` | 部署倉庫 `web-library` 的 `render.yaml`（Node 原生，`npm install`／`node server.js`，`healthCheckPath: /api/health`） |
| Node 版本 | 本機安裝的版本（≥ 24.24.0） | `node:24-alpine`（Node 出安全更新時用 `docker compose build --pull` 抓新映像） | `render.yaml` 的 `NODE_VERSION: "24"`（Blueprint 管理，同步後自動套用；部署 log 有 `Using Node.js version 24.x`） |
| 資料 | `./data/` | 具名 volume `web-library-data` 掛 `/app/data` | 每次部署／重啟清空，使用者用完整帳號備份手動還原 |
| 擁有者 | 不設（只有 guest／demo） | `.env` 的 `DOCKER_OWNER_USER` → 容器 `OWNER_USER` | 不設（避免重啟後被搶註同名帳號；`render.yaml` 有列 `OWNER_USER`，`sync: false` 可不填） |
| 程式更新 | 直接用主倉庫 | 從主資料夾 `期末` 重建 | 主倉庫 push 後執行 `node scripts/publish-deploy.js "D:/網頁圖書館/web-library-deploy" --push`（不會自動同步） |

**站長帳號（階段 5，phase5-spec 4.1）**：三種部署都可設，都不強制。`node server.js` 讀 `.env` 的 `OWNER_USER`；Docker 用 `DOCKER_OWNER_USER`（compose 映射成容器內 `OWNER_USER`，同一份 `.env` 不會讓本機 node 也變站長模式）；Render 在後台填。`node scripts/setup-env.js` 問答產生 `.env`（node／Docker、站長、Ollama、公開網址、排程；`AI_KEY_SECRET` 與 VAPID 自動產生，已有 `.env` 要回答 y 才覆蓋，舊檔備份成 `.env.bak` 並沿用舊金鑰）。沒設站長時：伺服器啟動 log 印設定方式、使用者選單顯示一行純文字提示，指向 README「站長帳號」。

`.env.example`：`PORT`、`DEFAULT_ADMIN_PASSWORD`（空的話隨機產生只印一次 log）、`OWNER_USER`（node 自架的站長）、`DOCKER_OWNER_USER`、`ALLOW_PASSWORD_RESET`、`DANDANPLAY_APP_ID`、`DANDANPLAY_APP_SECRET`、`COPYMANGA_TOKEN`、`ENABLE_SCHEDULER`（訂閱背景排程開關，預設關閉；Web Push 只在排程找到新書時送出）、`VAPID_PUBLIC_KEY`／`VAPID_PRIVATE_KEY`／`VAPID_SUBJECT`（Web Push，留空自動產生存 `data/vapid.json`；`docker-compose.yml` 也要映射 `ENABLE_SCHEDULER` 與這三個）、`AI_KEY_SECRET`（AI 摘要主金鑰，沒設定＝停用）、`AI_PROVIDERS`（開放的供應商，逗號分隔 `gemini,openai,claude,opencode-go,ollama`，留空＝前四個雲端供應商；Ollama 要明寫，且需 `OLLAMA_BASE_URL` 與 `OWNER_USER`）、`DOCKER_OLLAMA_BASE_URL`（compose 映射為容器內 `OLLAMA_BASE_URL`，Docker 內連本機填 `http://host.docker.internal:11434`）、`PUBLIC_BASE_URL`（分享連結用的公開網址，留空＝瀏覽器目前網址；本機網址時介面會提醒別人打不開）、`REPO_URL`（回報問題用的 GitHub 倉庫）、`EPHEMERAL_DATA`（本機模擬展示站提醒條，Render 自動偵測）、`SITE_NOTICE`（站務通知，最多 300 字）、`UPSTREAM_ANNOUNCEMENTS_URL`（上游公告來源）、`MASCOT_ENABLED`（`false`／`off` 強制關閉 2D 桌寵）。`server.js` 自己讀 `.env`；`docker-compose.yml` 要映射 `ENABLE_SCHEDULER`、`VAPID_*`、`PUBLIC_BASE_URL`。Render 上 `AI_KEY_SECRET` 由 `render.yaml` 的 `generateValue` 自動產生，VAPID 與 `PUBLIC_BASE_URL` 在後台自己填（`sync: false`）。

**Render 實際部署（2026-12-11）**：服務 `web-library`（免費方案、Blueprint 管理），網址 https://web-library-qufr.onrender.com ；GitHub 只安裝 Render App 給 `web-library` 倉庫，部署倉庫一 push 就自動重新部署（主倉庫改完 → `node scripts/publish-deploy.js "D:/網頁圖書館/web-library-deploy" --push`）。後台環境變數：VAPID 三個（金鑰備份在主倉庫外的 `D:/網頁圖書館/render-vapid-keys.txt`）、`PUBLIC_BASE_URL`；`OWNER_USER` 未設。UptimeRobot（免費）每 5 分鐘打 `/api/health`，防閒置休眠，掛掉寄 Email。

常用：

```bash
docker compose up -d --build          # 重建，資料不會丟
docker cp web-library:/app/data ./data-backup   # 備份
node --check js/app.js && node --check js/acg.js && node --check server.js
```

禁止：`docker compose down -v`；讓 Docker 掛載 `./data`（NeDB 不能兩個程序同時寫）；把使用者資料提交進 git。限制 RAM 可在 compose 加 `mem_limit`。

---

## 9. 踩過的坑（實作時主動避開）

| 現象 | 根因 | 正確做法 |
|---|---|---|
| 輪播、時間表全空、按鈕全部沒反應 | `app.js` 函式外殘留 `return` → SyntaxError 整支腳本不跑 | 每次修改跑 `node --check` |
| 從主頁切到 ACG，輪播/時間表空白要 F5 | SPA 注入的 inline `<script>` 不會執行 | ACG 邏輯放獨立 `js/acg.js`，兩頁都載入，換頁後主動呼叫 init |
| ACG 輪播圖變巨大 | 換頁只換 `<body>`，`<head><style>` 沒帶過去 | 換頁時同步頁面樣式（嚴格版 CSP 後是 `<link rel="stylesheet" data-page-style>`，不能再用 `<style>`），離開時移除 |
| ACG 切回主頁按鍵全失效、頭像消失、統計顯示 0 | 事件只在首次載入綁定 | 換頁後重綁 `setupEventListeners()`、`updateUI()`、`updateNavUserAvatar()`、`updateStats()`；全域監聽先移除再綁 |
| 劇院彈幕/影片事件在 SPA 換頁後失效 | 同上 | `initTheaterControls()` 換頁後重綁 |
| 登入者書籤被清空（65→0） | 初始化時在知道登入者前就上傳空清單 | 確認身分前絕不上傳；訪客不寫伺服器 |
| 刪掉的書籤又復活 | localStorage／伺服器同步與 focus 事件競爭 | 切回分頁時若本機沒有未上傳的改動，以伺服器為準 |
| 重置帳號後書籤又被帶回 | 預設書籤種子 | 不要預設書籤 |
| 個人偏好重整後重置 | 偏好只存 sessionStorage，伺服器忽略欄位 | 伺服器儲存並回傳偏好 |
| 偏好被存到一個誤建的 admin 帳號 | 找不到帳號就預設 admin | 一律用 `state.currentUser`，找不到就是 guest |
| 記住登入 30 天無效 | 某處 `localStorage.clear()` | 刪掉；authGuard 讀 token 復原 |
| 書架防抖共用，漫畫變更遺失 | 漫畫與小說共用一個 debounce 計時器 | 各自獨立計時器 |
| 8090 與 8095 資料互相覆蓋 | 共用 `./data` | Docker 改具名 volume |
| 篡改猴一直送 8095 | 記住上次成功網址 | 每次先試 8090，失敗才 8095 |
| 批量管理一直閃 | 每勾一張就整排重畫＋重播進場動畫 | 只就地更新被點的卡片 |
| 拷貝漫畫點開都是包子資源 | 同名去重只留包子 | 兩邊都顯示並標記來源 |
| 7sefun 部分集數黑屏 | 舊解析站失效、CDN 防盜鏈 | 改用 dp.no3acg.com 解析＋備援線路＋串流代理 |
| Girigirilove 搜不到 | acgnx 302 + Cloudflare 403 | 改用 girigirilove 官方 api.php |
| AGE 音量調不了 | 跨網域 iframe 無法用 JS 控音量 | 能拿到 m3u8 就用自己的 `<video>`＋hls.js 播 |
| F12 看影片請求延遲高 | 片源 CDN（如 ffzy）在海外，首位元組約 0.5 秒；`rule-play` 每次現場爬播放頁約 0.7 秒 | `rule-play` 結果存記憶體快取（20 分鐘、最多 300 筆）；hls.js 共用設定 `KAZUMI_HLS_CONFIG` 緩衝 60～180 秒、120MB、`startFragPrefetch` |
| 漫畫歷史備援封面 SyntaxError | inline onerror 字串跳脫錯 | 改用 `window.getMangaHistoryFallbackCover()` |
| 多層 Modal 按 ESC 全關 | Bootstrap 預設行為 | 記錄開啟順序，只關最上層；開場動畫中按 ESC 等 shown 後再關 |
| Docker 狀態一直「檢查中」 | `docker` 指令卡住 | 前後端都加逾時 |
| Render 部署 `Cannot find module 'express'` | 沒裝依賴 | 最終改原生 http，只依賴 nedb-promises（Render 只是測試，可忽略） |
| 新按鈕按了沒反應，主控台有 `[csp-actions] 未登記的動作` | 嚴格版 CSP 的事件白名單沒登記 | 在函式所在的 JS 檔底部 `WLActions.register({ 函式 })`（7.2） |
| 主控台 `Refused to execute inline event handler`／`Refused to apply inline style` | 又寫了 `onclick=`、`style=` 或 `<style>` | 照 7.2 的對照表改寫 |
| 升級 Vue 後學習站／遊戲專區壞掉 | 只換了 devDependencies 或只換了 `js/vendor/vue.runtime.global.prod.js`，編譯出的 render 函式和 runtime 版本不同（例：3.5.48 的編譯結果用 `[...(_cache[n] || (_cache[n] = [...]))]`、`/* CACHED */`） | devDependencies 與 vendor runtime 一起升到同版、`npm run build:vue`，並換 vue runtime、`vue-templates.js`、`app.js` 的 `?v=` |
| 改了 Vue 畫面沒變 | 只改了 `vue-templates/*.html`，沒重新編譯 | `npm run build:vue` 產生新的 `js/vue-templates.js`，並更新引用它的 `?v=` |
| 剛顯示的區塊又被藏起來 | `data-style` 晚一步（MutationObserver）套用，蓋掉 JS 先設的 `style.display` | `csp-actions.js` 第一次套用只補沒設過的屬性（已修，改分派器時別弄壞） |
| ZAP 報 SQL 注入（NeDB 根本沒有 SQL） | 回應帶每次不同的時間戳（`savedAt`），布林式比對誤判 | 儲存 API 的回應不要放每次都變的值 |
| ZAP 修好後重掃，舊警示還在 | 桌面版同一個 Session 會累積舊結果 | 重掃前「檔案 → New Session」；看回應 `Date` 分辨新舊 |
| ZAP 容器被砍（exit 137、OOMKilled） | 三個 ZAP＋無頭瀏覽器同時跑 | 一次只跑一個 |

---

## 10. 使用者偏好與開發鐵律

- 繁體中文、台灣用語；說明不要太專業。
- 「分批做、多多檢查、做完一個確認沒問題再做下一個」。
- 修完要用瀏覽器實際打開 8090 測，不能只看程式碼。
- 不要預設內容（歌曲、小說、漫畫、書籤）。
- 不要 localStorage（除記住登入 token）。
- 不要用「過濾特定項目」這種治標程式碼。
- 原始碼不留個資；預設帳號 guest；8090 展示、8095 私用。
- 程式碼要有詳細中文註解（要能跟老師解釋）；但刪掉多餘空白行、死碼、重置資料庫後就沒用的過渡程式碼。
- 版本控制：每批完成 commit；確認沒問題可以 push 到 GitHub 並重建 8095 Docker。
- 用量快滿時（5 小時用量剩 10%）停下來，寫筆記，排程等用量恢復再繼續。

---

## 11. 里程碑與驗收清單

| 里程碑 | 內容 | 驗收（全部通過才進下一個） |
|---|---|---|
| **M1 後端骨架** | `server.js`、`api/db.js`、`api/auth.js`、`.env` 讀取、靜態白名單、安全標頭、例外防線 | `node server.js` 起在 8090；`/data/accounts.db`、`/server.js` 下載不到；`Host: a b` 不崩潰 |
| **M2 帳號** | `login.html`、註冊/登入/登出/訪客/記住 30 天/忘記密碼彩蛋、速率限制 | 不存在帳號無法登入；勾記住後關瀏覽器重開免登入；無 token 寫入回 401 |
| **M3 圖書館主頁** | 書籤 CRUD、分類、搜尋、排序、網格/列表、封面放大、批量、匯出匯入、個人設定、頭像、偏好 | 重整後偏好保留；兩個瀏覽器同帳號同步；匯入惡意 JSON 不會 XSS |
| **M4 SPA＋通知＋深色＋RWD** | `seamlessNavigateTo`、動態島通知、深色模式、漢堡選單、iPhone Duo、回到頂部 | 主頁⇄ACG 來回 5 次所有按鍵、頭像、統計、時間表都正常；375/1920 無重疊 |
| **M5 ACG 專區＋劇院** | 輪播、時間表 fallback、Kazumi 劇院、彈幕、歷史 | Bangumi 斷線時顯示清楚的失效提示（不默默顯示寫死清單）；從 KazumiRules 匯入 AGE／7sefun／Girigirilove 後各在站內播一集；暫停/跳轉彈幕同步 |
| **M6 漫畫、小說、書架** | 條漫閱覽器、小說閱讀器、上傳 EPUB/TXT、3D 書架、垃圾桶灰燼 | 拷貝與包子同名都出現；上傳 TXT 目錄章節正確；垃圾桶只在書架顯示 |
| **M7 音樂庫** | 動態島播放器、搜尋、收藏、三種模式、影音互斥 | 完整長度播放；切頁不中斷；播動畫時自動暫停且圖示正確 |
| **M8 遊戲專區＋自訂規則＋關於** | Vue 遊戲區、自訂規則＋AI 指令、關於飄浮書頁 | 新帳號看得到預設卡片、個人卡片不互通；用 AI 指令產生的規則能搜到真實網站 |
| **M9 篡改猴＋Docker＋總檢** | userscript（Alt+B、Alt+N、截圖、8090/8095 路由）、Dockerfile、compose、Docker 選單、全站安全/RWD 總檢 | 8095 只顯示「容器運行中」；篡改猴收藏進正確帳號；第 7 節逐項通過 |
| **M10 進階功能（階段 0～6）** | 四色系＋外觀版面設定（6.11）、書架檢視與 3D 抽書開書（6.12、3C）、繼續閱讀、站內開啟與閱讀模式、`Ctrl+K`、自習室、新手導覽（6.13～6.15）、訂閱資料夾與新書到館（6.16）、閱覽檯摘要與 AI 摘要（6.17）、Web Push 與加到主畫面（6.18）、積讀書塔／動畫盒、學習站內容包、主題與公開書架（3C／3D）、階段 6 細修（6.19）、AI 館員助手與 2D 桌寵含待機彩蛋（6.20） | 四色系 × 淺深色、一般與滑過狀態文字對比都 ≥ 4.5；375／768／1440／1920 不重疊；`node scripts/test-push.js`、`node scripts/test-ai.js`、`node scripts/test-mascot-backend.js` 通過；AI key 與 Bangumi 令牌只回末四碼、不進備份；公開書架只露出設定公開的項目；推播在 localhost 實際收到；分享連結在設定 `PUBLIC_BASE_URL` 後是公開網址 |

---

## 附錄 A：你下過的指令（依時間整理）

### A-1 Antigravity 時期（10/21 – 11/04，對話「Website Final Project Design」）
1. **立項**：期末專題做「網頁收藏圖書館 + 篡改猴快速收藏」，三大分類、會員、CRUD、智慧爬取 og:image。（Antigravity 產出企劃書）
2. **ACG 專區**：加 Kazumi 動漫劇院、Tachimanga 條漫、Legado 小說、Bangumi 雙向同步、彈幕（暫停凍結、跳轉同步、B 站彈幕 2000 條→後來改無上限）。
3. **影音修正（多輪 /qwen-worker）**：觀看記錄紅字看不到、「視頻」改台灣用法、YouTube 非全螢幕滑鼠控音量、動畫音量、黑邊過大但保留、歷史記錄改小按鈕懸浮視窗、ACG 右上角做 RWD 漢堡、7sefun 黑屏、劇院待命搜尋按不了、控制列擋畫面、AGE 音量。
4. **內容調整**：遊戲預設換掉原神/鐵道（GameKee 魔法紀錄、bilibili 小遊戲、強風大背頭、unityroom），名稱與說明修正；小說可上傳電子書；漫畫歷史不只最後一筆；CopyManga 章節失敗、兩邊同名都顯示。
5. **期末提報**：做 PPT、內文不要太專業、確認 Bangumi/Kazumi/Tachimanga API 說明。
6. **GSAP**：先加 ACG，再加主頁、登入頁、書架、網格/列表切換、輪播圖。
7. **帳號**：加註冊、debug「有帳號卻說沒帳號」、展示帳號只留管理員/學生→後來全刪、刪除帳號、重複帳號清理、重置帳號會帶回書籤（刪不掉）、匯入 JSON 失敗 debug。
8. **書架**：漫畫/小說改書架樣式可收藏、不要預設陳列、3D 抽書起伏＋波浪、像圖三那樣打開書、書排成一直線、叉叉難點→改右下角垃圾桶＋灰燼粉末（慢、在放開處）、只在漫畫/小說頁顯示、跨裝置同步。
9. **Docker**：問能否部署→改端口避免衝突→主頁漢堡選單一鍵部署/啟動/關閉/移除/更新容器→8095 只顯示「容器運行中＋前往 8090」→RAM 限制與關閉指令、安全性問題。
10. **個人資料與忘記密碼**：忘記密碼＋相同密碼大字報彩蛋、修改名字/密碼、上傳頭像、頭像同步右上角、Spotlight 關閉不能重設頭像。
11. **視覺**：Spotlight Card、Border Glow（參考 B 站影片）、深色模式（不要只做一點）、遊戲區 RWD 統一（小圓球）、劇院放大、iPhone Duo 1878×2670 適配、不要虛擬鉸鏈。
12. **關於網頁**：書頁翻頁（多輪調整：飄浮分散、飛出隨機方向、飛遠、慢、從飛出方向飛回、同大小、無限翻頁、logo＋跳轉、文案刪減、版本 1.0→3.0）。
13. **通知**：改成手機式從上方中間彈出、上滑滑掉→後來改從動態島出現。
14. **資料庫**：試 Render 部署→改 nedb-promises、密碼加密、不要 localStorage；把 server.js 改回老師的寫法；請 AI 當老師講解 NeDB、body-parser、增刪查改、動態網頁，做成教學檔（`網站系統設計_全端開發與NeDB核心教學指南.md`）。
15. **清理**：刪管理員/學生帳號、刪 API Token、「動漫與資源」只留資源、AstroDX 校正、Girigirilove 修搜尋與集數。
16. **音樂庫**：調查開源網頁音樂播放器→動態島＋Apple Watch 瀑布流→長按調音/點一下選歌→刪預設歌→線上搜尋＋收藏→名稱「音樂庫」→完整長度、三種循環模式、時長一致、預設音量 50%、播影片自動暫停、切頁不中斷、記住登入 30 天、封面、圖示錯誤。
17. **轉交**：「給 claude 寫」、Claude 預設用 Opus 5.5、全專案通讀精簡、最後產出 `TASK_HANDOFF_TO_CLAUDE.md` 交接到 Claude Code。

### A-2 Claude Code 時期（11/04 – 11/16）
| 日期 | 指令重點 |
|---|---|
| 11/04–05 | 接手交接檔、全專案精簡（−4,971 行）、不要 localStorage、上 GitHub＋Docker、repo 改私人、修書籤被清空、8090/8095 資料分開、篡改猴路由、全專案檢查寫工作日誌、偏好重整重置、頭像不見、ACG 切回按鍵失效、漫畫歷史、批量管理閃爍、音樂通知、收藏分類重新設計、Bangumi 狀態標示、小說只留日本小說、整體簡約風、RWD、iPhone Duo（參考蘋果仁文章，功能列移右邊） |
| 11/06 | 動畫/漫畫自訂規則（參考 Kazumi 規則懶人版）、通知自適應長度、回到頂部按鈕、平行多 agent、repo 改公開並刪明文密碼歷史、篡改猴記事本＋截圖、刪 API Token |
| 11/07 | 全部程式碼加詳細中文註解（要能跟老師說明）、彈幕改無上限、講解爬蟲原理 |
| 11/08 | 做宣傳影片（自主創作、成品放桌面）、刪帳號回登入頁、同名新帳號不繼承頭像、清 .db、自動建立的帳號改成 guest 類 |
| 11/13 | 遊戲區改 Vue.js、預設卡片每帳號都有＋個人卡片獨立存 .db、原始碼只留 guest、擁有者用環境變數、伺服器 token 驗證＋XSS 修正、動畫進度條消失/暫停點畫面/歷史名稱/歷史重開消失、8095 首次顯示錯誤、紀錄改存伺服器、用 dsh 調查開源小說方案、自訂規則的 AI 指令功能、dmmiku 實測 |
| 11/14 | 審查 dsh 的改動（書架垃圾桶只在書架顯示、ESC 多層 Modal、SPA popstate、靈動島擋按鈕、小說假章節、漫畫備援封面） |
| 11/16 | 用代理完整測 8095（4 代理分區 QA）、先修高再修低、分工給 Antigravity、安全測試、更新 QA 報告 |
| 11/18 | 整理本規格書 |

---

## 附錄 B：AI 協作紀錄（Antigravity → Qwen、Claude、dsh）

### B-1 qwen-worker 工作流（你要求 Antigravity 做的 skill）
你給的需求：讓 Antigravity 每次先叫本地 Qwen 27B 起草→Antigravity 審查→沒問題才回覆；上下文太長自動分批；結束回報「用時、tokens、模型、任務狀態、傳給 Qwen 的 Prompt、Qwen 架構設計、Antigravity 實作與除錯成果、具體重構步驟」；回答完清 VRAM；Gemini 判斷要不要自己改；Qwen 與 Gemini 多輪交叉檢查；偵測 GitHub 專案、完成後自動 commit/push、出問題可從備份還原；回覆裡加「回覆你的區域」；可以隨時改叫 Claude。

設定（`~/.gemini/config/skills/qwen-worker/config.json` 摘要）：Ollama `127.0.0.1:11434`、預設模型 `Cyber-Qwen-27B-Full:latest`、`num_ctx` 4096、超過 3,500 字元切塊（2,500 字＋300 重疊）、一批最多 2 個任務、跑完清 VRAM、自動 commit/push、LLM 與 ComfyUI 顯存互斥、說「不要用 qwen」就跳過。

### B-2 Qwen 任務統計（從 90 份「Qwen 27B 任務執行指標回報」解析）
| 執行者 | 次數 |
|---|---|
| Cyber-Qwen-27B:latest | 44 |
| Cyber-Qwen-27B-Full:latest | 16 |
| qwen3.8-flash-next-iq3_s | 5 |
| qwen2.5-coder:14b | 1 |
| Qwen 2.5 27B（舊稱） | 2 |
| Gemini 3.8 Flash 直修／未調用 Qwen | 約 22 |

有記錄時間的單次生成約 250–300 秒、輸出上限 2,048 tokens（`num_ctx` 小，所以大任務都要拆）。代表性任務：主頁加動畫分類＋Kazumi 播放鈕、移除寫死的特定作品預設值、Tachimanga 完整搜尋選集、書籤刪除後復活的競爭條件分析、播放器與彈幕同步、B 站封面抓取、7 項劇院修正、垃圾桶視口固定、Bangumi fallback、通知改上方動態島、NeDB 遷移與加鹽雜湊、移除展示帳號、AstroDX/Girigirilove、Favicon＋動態島音樂、音樂庫清空預設、SPA 切頁生命週期與 Docker 狀態排查。

**經驗**：Qwen 擅長單一明確的小任務草稿；跨檔案、跨 SPA 生命週期的 bug，Qwen 常給出看似合理但沒修到根因的答案，需要審查者實際開瀏覽器驗證。給本地 AI 下指令時，一次一個里程碑、附檔名與函式名、附驗收步驟，效果最好。

### B-3 Claude Code 時期的分工
- Antigravity CLI（`agy.exe -p "..." --mode accept-edits`）：依規格檔寫程式，Claude 審查與瀏覽器測試（headless agy 不能跑 shell 指令）。
- dsh（DeepSeek v4.1 flash CLI）：小說開源方案調查（`docs/novel-oss-research.md`）、書架垃圾桶等修改，Claude 再審查修正。
- Claude 子代理：平行 QA（帳號、首頁、ACG、API 四區）、程式碼審查、Playwright 實測。

> **請求內容一律收原始位元組再一次解碼**（第 15 項）：`req.on('data')` 不可用 `body += chunk`，中文字跨塊會變 U+FFFD；用 `chunks.push(chunk)` ＋ `Buffer.concat(chunks).toString('utf8')`（回歸測試 `scripts/test-body-utf8.js`）。閱讀模式／摘要（第 17 項）：解析前移除參考文獻等非正文元素、參考文獻標題後截斷、摘要排除表格列與存檔樣板句；維基百科用 REST `page/summary`。

### 站務公告與展示站提醒（階段 6 第 34、35 項）
- `/api/site-info` 多回 `ephemeral`（有 `RENDER` 環境變數或 `EPHEMERAL_DATA=1`）與 `siteNotice`（`SITE_NOTICE`，最多 300 字）。`js/ephemeral-notice.js` 在首頁與 ACG 頁導覽列下方、登入頁卡片上方（body 加 `wl-has-ephemeral-notice` 改直向排列）顯示可關閉的提示條（平板以上文字置中）：「這是展示站：重新部署或閒置一段時間後，帳號、書籤與推播訂閱都會清空…」，有 siteNotice 時多一行；關閉時把當下的 siteNotice 存進 localStorage `wl_ephemeral_notice_closed`，內容變了就再顯示。動態島被 `js/island-dodge.js` 移到導覽列下方時，它會在 body 加 `island-below-nav`，提示條 `margin-top: 3.25rem` 讓位。
- 站務公告：倉庫根的 `announcements.json`（陣列，`id`、`date`、`type` 為 `feature`／`fix`／`deploy`、`title`、`body`），跟著程式碼部署；**每次加功能或修 bug 要加一筆**。`api/announcements.js` 啟動時讀一次快取，`GET /api/announcements`（公開）依日期新到舊最多 50 筆，有 SITE_NOTICE 時最前面加一筆 `site-notice-<sha256 前 10 碼>`。上游公告（自架站也收得到原作者的公告）：`UPSTREAM_ANNOUNCEMENTS_URL`（留空＝官方部署倉庫 raw 網址，只收 https，填 `off` 關閉）；啟動後先讀一次上游再跑推播（首次啟動連上游舊公告一起記為已推），之後每小時讀一次（`safeFetchText`，8 秒、256KB），與本機依 id 合併（本機優先）、依日期排序；讀到新的就推播；失敗沿用上次結果。內容只以 textContent 顯示。站長網頁開關：`GET／POST /api/announcements/upstream`（GET 一律 200 `{ isOwner, enabled, envForcedOff, url }`，url 只給站長；POST `{ enabled }` 只限 OWNER_USER，否則 403，不回 401 以免前端被登出；`.env` 填 off 時 409），存 `data/site-settings.json` 的 `upstreamAnnouncements`（沒有檔案＝開啟）；重新開啟時先讀上游並把現有公告全部記為已推（不補推舊公告）。前端在「訂閱資料夾與追更管理」視窗推播區塊下方顯示「站長設定：官方公告」開關（`js/notifications.js` 的 `mountUpstreamSetting`，非站長不顯示）。
- 鈴鐺（`js/notifications.js`）新類型「站務」（`bi-megaphone`），浮層有「全部／站務」分頁；訪客也看得到；已讀一律存 localStorage `wl_announcements_read_v1`（最多 200 筆）。「新書到館」每則通知右側都有 ×：一般通知 `DELETE /api/notifications/:id` 刪伺服器紀錄；站務公告只在這台瀏覽器隱藏（localStorage `wl_announcements_hidden_v1`，最多 200 筆），刪掉的不再計入未讀數。網址帶 `?push=announcements` 時自動開浮層並切到站務。
- 推播：伺服器啟動 4 秒後找出沒推過的公告，用 `api/push.js` 的 `sendAnnouncementPush` 推給沒關「站務公告」開關（`announcements`，預設 true）的裝置；已推 id 記在 `data/announcements-pushed.json`（gitignore），檔案不存在（第一次啟動、Render 重新部署後）只記錄不推。

## 2026-12-12 修正與新增

> 這一天使用者回報的問題與新需求，依區塊整理；細節以這一節為準（前面各節有相關的也已同步改）。

### 登入、導覽與推播
- 新手導覽：登入者自動開始前先 `GET /api/user/profile`，以伺服器的 `tourSeen` 為準，並同步改 localStorage「記住我」副本（`rememberedUser.user.tourSeen`）；看完／略過時也一起改。訪客的「看過」改存 localStorage `web_library_tour_seen`（重開分頁不再問）。原因：「記住我」還原的是舊資料，重開網頁就重跳導覽。
- 登入守衛與 Chrome 預先載入（index.html／acg.html 的 authGuard）：網址列打字時 Chrome 可能先 prerender 頁面，期間用暫時的 sessionStorage，正式打開時換回分頁原本那份（新分頁是空的），從「記住我」還原的 `currentUser` 會消失（鈴鐺要求登入、舊版推播被取消）。守衛在 `document.prerendering` 時掛 `prerenderingchange`，換回當下若 `currentUser` 不見就補回剛還原的值。用 Claude in Chrome 等接管的分頁不會 prerender，無法自動化重現，以使用者實測為準。
- 推播訂閱的保留（`js/push.js` 的 `reconcileOwnership`）：載入時沒讀到登入資料就不動訂閱（正常登出由 `wrapLogout` 取消）；伺服器沒有這台裝置時，看 localStorage `web_library_push_owner`（只存帳號名稱）——同一個帳號（或沒記錄）、通知權限仍允許、VAPID 公鑰相同，就自動 `POST /api/push/subscribe` 重新登記（例如 Render 重新部署清空 push.db）；記錄的是別的帳號才取消訂閱。查詢失敗（離線、伺服器重啟中）什麼都不做。
- 瀏覽器自己弄丟推播訂閱（Chrome 更新、推播服務換 token 等；權限仍是允許、登入資料也還在）：`reconcileOwnership` 在載入時發現瀏覽器端沒有訂閱，若 `web_library_push_owner` 等於目前帳號、通知權限為 granted，就靜默 `pushManager.subscribe` 並 `POST /api/push/subscribe`（權限已允許時不需要使用者手勢）；登記失敗就取消剛建的訂閱。使用者按「關閉這台裝置的推播」會清掉 owner 記錄，所以不會被自動打開。伺服器上的舊 endpoint 下次送出時回 410 自動刪除。
- 推播／通知的提示訊息：`js/push.js` 與 `js/notifications.js` 的 `toast()` 沒有動態島時改傳圖示給 `showToast`（以前一律綠勾，連失敗都像成功）；測試推播被冷卻（429）顯示沙漏。無痕視窗會自動拒絕通知：開啟失敗與 `denied` 狀態說明都提示改用一般視窗；這台沒開推播時按「傳送測試推播」，提示通知會出現在其他已登記的裝置（測試推播送給帳號所有裝置）。
- 兩個公告開關的文字（避免混淆）：推播區塊的個人開關叫「站務公告推播（只影響你自己的裝置…關掉後鈴鐺裡仍看得到）」；站長區塊叫「本站接收官方公告（影響全站所有人）」。

### 站務公告：自架站也收得到官方公告
- 上游公告（`api/announcements.js`）：`UPSTREAM_ANNOUNCEMENTS_URL`（留空＝官方部署倉庫 `web-library` 的 raw `announcements.json`，只收 https，填 `off` 強制關閉）。啟動後先讀一次上游再跑推播（首次啟動連上游舊公告一起記為已推，不洗版），之後每小時讀一次（`safeFetchText`，8 秒、256KB），與本機依 id 合併（本機優先）、依日期排序；讀到新的就推播；失敗沿用上次結果；內容只以 textContent 顯示。
- 站長網頁開關：`GET／POST /api/announcements/upstream`。GET 一律 200 `{ isOwner, enabled, envForcedOff, url }`（url 只給站長）；POST `{ enabled }` 只限 OWNER_USER，否則 403（不回 401，以免前端被當成登入失效登出）；`.env` 填 off 時 409。設定存 `data/site-settings.json` 的 `upstreamAnnouncements`（沒有檔案＝開啟）；重新開啟時先讀上游並把現有公告全部記為已推（不補推舊公告）。前端在「訂閱資料夾與追更管理」視窗推播區塊下方（`js/notifications.js` 的 `mountUpstreamSetting`，非站長不顯示）。
- 站長的 8095 也是同一份程式碼：上游讀到的與本機相同，依 id 去重，不會重複顯示或推播；開或關都可以。
- 訂閱資料夾不再限 20 個（`api/subscriptions.js` 的 `MAX_FOLDERS = 1000` 只是保護上限）；畫面顯示「上限：資料夾不限、100 筆訂閱、100 則站內通知」。

### ACG 動畫與漫畫
- Bangumi 舊版 API 失效（2026-12-12 晚）：`GET /search/subject/{q}` 不再回應，`/api/bangumi/search`（`api/sync.js`）改用 `POST /v0/search/subjects?limit=10`（`{keyword, filter:{type:[n]}}`，回 `data.data`，欄位 id／name／name_cn／type／images 相同）。原本每筆選集結果的「辨識中」都等 10 秒逾時，12 筆就把瀏覽器同站 6 條連線佔滿，來源搜尋「檢索中」、規則庫「正在讀取規則庫…」都被排在後面。`/calendar` 現在固定 10～15 秒：狀態探測改打 `GET /v0/subjects/12`（5 秒、快取 60 秒），時間表另由 `refreshBangumiCalendar` 抓（25 秒、快取 6 小時，探測正常且過期時背景更新）。8095 與 Render 實測：12 筆辨識約 1 秒、規則庫 0.8 秒、狀態 0.2～0.5 秒、時間表快取後 0.2 秒；Render 上 7 次搜尋有 1 次 10 秒逾時，原因不明，之後正常。
- 播放來源視窗的集數依線路分頁（`renderEpisodeButtons`／`groupEpisodesByLine`）：上方「線路N（集數）」切換鈕，只列該線路、標題去掉 `[線路N]` 前綴；送進劇院右側選集的也只有該線路。
- 「切換為 ○○」改成真的切換（`quickSwitchKazumiSource`）：防內嵌提示卡的按鈕依已匯入的來源動態產生（排除正在播的、最多 3 個＋Bilibili 搜尋），在目標來源搜同一部作品、對到同一集數（`episodeNumberOf`）就開播，找不到該集才從第 1 集。
- 7sefun：`/api/kazumi/custom-play` 的專屬解析沒拿到直連時，改試同一集的其他線路（2→1→3→4），都沒有才用可內嵌的 dp.no3acg 播放頁。
- 劇院標題（`#animePlayerTitle`）不限寬度、片名可截斷、狀態徽章固定在後；劇院的 AI 解說只送片名（`window.currentKazumiAnimeTitle`），不帶集數與「原生同步」徽章文字。
- 視窗層級：AI 解說 `#aiExplainModal` 1075（遮罩 1072）、Ctrl+K 指令面板 `.command-palette-modal` 1085（遮罩 1082），都疊在播放來源／漫畫閱覽器（1065）上面。
- 深色視窗（漫畫／小說／播放來源、劇院）裡的 `btn-outline-primary` 改亮藍 `#7cc0ff`；漫畫閱覽器的「選集」與搜尋按鈕改 `btn-outline-info`。

### 主頁與 Docker 選單
- 卡片／清單檢視（含「極簡」classic 色系，沒有書架）每張卡片按鈕列多一顆書本按鈕 `openBookmarkBook(id, el)`：打開跟書架同一套的 3D／2D 書頁（`ThreeBook.open`），有內容摘要與 AI 摘要；書架檢視時改走 `openShelfBook`。書頁與閱覽檯裡的按鈕列不顯示這顆（`buildBookmarkActionsHtml(item, { inBook: true })`）。卡片重畫時若書頁開著，用 `state.gridBookId` 同步 `ThreeBook.refresh`。
- Docker 選單（只在本機 8090 出現）多一項「Ollama 埠號」（`setDockerOllamaPort`）：輸入 1～65535，`POST /api/docker/ollama { port }` 只改 `DOCKER_OLLAMA_BASE_URL` 的埠（主機沿用），容器已建立就 `up -d` 重建套用；副標顯示目前埠號與該埠是否偵測到 Ollama。「這台電腦的 Ollama 有沒有在跑」的偵測也改用同一個埠號。

## 2026-12-19 安全升級（Node 24、Vue 3.5.48）

- 起因：2026-12-09 Node.js 安全更新（22.24.0／24.24.0／26.15.0）修 17 個 CVE。逐條對照本站：http2 伺服器（3 個）、TLS 伺服器端（6 個）都要 Node 直接開 HTTP/2 或 HTTPS，本站只開一般 `http`；TLS／https 對外連線（3 個）要自訂 `checkServerIdentity`／Agent 或用 IP 連 HTTPS，`api/safe-fetch.js`、`api/ai.js` 都用預設驗證；PEM 金鑰卡住（1 個）本站推播金鑰是 JWK；`net` BlockList＋Worker、proxy 錯誤訊息、權限模型（共 4 個）都沒用到。結論：沒有一條直接受影響，但 Node 20 已停止支援，仍全部升級。
- 版本：`Dockerfile` `node:24-alpine`；`render.yaml`（由 `scripts/publish-deploy.js` 產生）`NODE_VERSION: "24"`；`package.json` `engines.node >=24.24.0`。8095 容器與 Render 實測都是 Node 24.24.0。
- Vue：`npm audit` 報 vue ≤3.5.41 的 `@vue/server-renderer` XSS（GHSA-g2v6-rqmx-r4w6）。本站只在瀏覽器用 runtime、不做 SSR，Docker 用 `--omit=dev` 不裝 vue，實際不受影響；仍把 devDependencies（`--save-exact`）與 `js/vendor/vue.runtime.global.prod.js` 升到 3.5.48、重新編譯模板，快取版本號 `20261219_vue`。
- 前端第三方檔案的檢查方式：`npm audit` 掃不到 `js/vendor/`，要照 `js/vendor/README.md` 的版本另建暫時 `package.json`（只列套件與版本）、`npm install --package-lock-only --ignore-scripts` 後跑 `npm audit`。2026-12-19 結果：bootstrap 5.3.3、bootstrap-icons 1.11.3、hls.js 1.7.4、jszip 3.10.1、three 0.170.0、gsap 3.12.5、driver.js 1.14.0 都沒有已知漏洞。
- twemoji 星星備用圖改用本機 `images/star-fallback.png`，網站前端不再從 CDN 載入任何檔案。CSP 的 `img-src *` 不變（書籤縮圖要顯示任意網站的圖）。
