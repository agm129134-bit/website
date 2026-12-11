# 階段 1 規格：正文抽取、匯入、站內開啟 ＋ 導覽、搜尋、自習室

> **最終狀態（2026-12-11）**：本階段已完成。之後的改動：新手導覽在階段 6 補齊所有功能並加入 ACG 導覽（第 1 項），KazumiRules 那一步改成帶使用者動手匯入（第 22 項）；規則一鍵匯入加上「檢查更新／一鍵更新」（第 8 項）並支援倉庫的新版 API 模式規則（第 21 項）；站內開啟在維基百科改送誠實的 User-Agent（否則回 429）。細節見 `docs/rebuild-spec.md`。

> 日期：2026-12-10｜依據：`docs/phase0-spec.md` 文末「後續階段」表第 1 列、第五輪（站內開啟網頁）與第六輪（閱覽檯改版排在階段 3）決議。
> 分兩條互不重疊的工作線：**A 線（agy，只動後端）**、**B 線（Claude Opus，只動前端）**。兩邊各開自己的 git worktree 與分支，完成後由 Claude 審查、測試、合併。
> **階段 1 不做**：AI 摘要、閱覽檯改版、three.js 抽書開書（都在階段 3）。本階段的「非 AI 摘要」只先在站內開啟面板的閱讀模式裡顯示，階段 3 再搬進閱覽檯。

## 已決議（2026-12-10，使用者：「照建議開工」）：Q1～Q4 全部採「建議」欄的做法



| # | 問題 | 建議 | 另一個選項 |
|---|---|---|---|
| Q1 | 正文抽取要不要加套件 | **建議**加 `@mozilla/readability`（Apache-2.0，Firefox 閱讀模式同一套）＋ `linkedom`（ISC，輕量 DOM），抽得準、維護少 | 不加套件，用現有 `xpath-lite.js` 自寫「文字密度」演算法，品質較差、要自己調 |
| Q2 | Bangumi 時間表的備援 | **建議**拿掉前端的第三方 CORS 代理與寫死的精選清單（後者第一輪已決議），改由後端新增 `/api/bangumi/calendar`（伺服器快取 6 小時）；連不上時顯示快取並標資料時間，沒快取就顯示失效訊息 | 保留第三方 CORS 代理當其中一層（多一個外部依賴，且使用者 IP 會送到第三方） |
| Q3 | 自習室白噪音 | **建議**用 Web Audio 即時產生白／粉紅／棕噪音，不放任何音檔（零授權問題、零流量）；與音樂庫互斥：開白噪音會暫停音樂，反之亦然 | 另外找 CC0 的雨聲、咖啡廳音檔放進 `images/` 旁的新資料夾（要擴充靜態白名單、增加檔案大小） |
| Q4 | 站內開啟／閱讀模式給不給訪客用 | **建議**給（8090 本來就只有 guest），但每個 IP 每分鐘 20 次、回應快取 30 分鐘 | 只限登入帳號 |

---

## 0. 共同規則

- 所有介面文字、註解、commit 訊息一律**繁體中文（台灣用語）**。
- 資料庫**維持 NeDB**；可視需要加 npm 套件，但要寫進 `package.json`（固定版本、不用 `^`／`latest`），並確認 Docker `npm install --omit=dev` 能裝。
- 原始碼不寫死任何個人帳號、密碼、金鑰；預設身分 `guest`；擁有者只從環境變數 `OWNER_USER` 讀。
- 不使用 localStorage 存使用者資料；登入者存伺服器（NeDB），訪客只用 sessionStorage。
- **所有對外請求一律經 `api/safe-fetch.js`**（`safeFetchText`／`safeRequestStream`／`assertPublicUrl`），不可直接用原生 `fetch`、`http.get`。
- 不執行 `docker compose down -v`；不把 `data/*.db`、`.env` 加進 git。
- 做完一個項目就 `node --check` 所有改到的 .js，再實際用瀏覽器（`node server.js`，8090）點過，通過才 commit。
- 分支與目錄所有權（**不可越界**）：

| 線 | 分支 | 可修改 | 禁止修改 |
|---|---|---|---|
| A（agy） | `agy/phase1-backend` | `api/*`（含新檔）、`server.js`、`package.json`、`package-lock.json`、`rules/` | `css/`、`js/`、`*.html` |
| B（Opus） | `claude/phase1-frontend` | `css/`（含 `css/vendor/`）、`js/`（含 `js/vendor/`）、`index.html`、`acg.html`、`login.html` | `api/*`、`server.js`、`package*.json` |

- 若某一線發現必須動對方的檔案，**停下來在回報裡說明**，不要自己動。

---

## A 線（agy）：後端

### A1. 正文抽取與非 AI 摘要（共用模組，最優先）

新檔 `api/reader.js`，對外提供函式 `extractArticle(url)`，A2、A3 都用它。

流程：
1. `assertUrlShape(url)` → `safeFetchText(url, { timeoutMs: 8000, maxBytes: 2 * 1024 * 1024 })`。只處理 `Content-Type` 為 `text/html` 或 `application/xhtml+xml` 的回應，其他回 `{ ok:false, reason:'not-html' }`。
2. 用 Q1 決定的方式抽正文（預設 Readability＋linkedom）。抽不到或正文少於 200 字回 `reason:'no-article'`。
3. 輸出**純文字結構**，不回傳任何 HTML：

```json
{
  "ok": true,
  "url": "最後實際網址（跟過轉址）",
  "title": "標題",
  "siteName": "網站名（og:site_name）",
  "byline": "作者（可空）",
  "lang": "zh-TW",
  "blocks": [ { "type": "h|p|li|quote|pre", "text": "…" } ],
  "wordCount": 1234,
  "summary": { "method": "meta|extractive", "text": "…", "sentences": ["…"] },
  "fetchedAt": "ISO 時間"
}
```

- `blocks` 最多 400 塊、全文最多 100,000 字；`text` 一律去掉控制字元、合併連續空白。不回傳圖片、連結、script、style。
- **非 AI 摘要**（`summary`）：
  1. 頁面有 `meta[name=description]` 或 `og:description` 且 ≥ 40 字 → `method:'meta'`，`text` 用它（截 300 字）。
  2. 否則 `method:'extractive'`：把正文斷句（`。！？!?` 與英文句點＋空白），每句計分＝詞頻分數（中日文用相鄰兩字、英文用單字，去掉常見虛詞）＋位置加分（前 3 句加分），取最高 3 句**依原文順序**排列，總長 ≤ 300 字。
  3. 兩種情況 `sentences` 都給（extractive 時就是那 3 句；meta 時給 extractive 的結果當補充）。
- 記憶體快取：以最後網址為鍵，30 分鐘、最多 200 筆（LRU）。

### A2. 站內開啟檢查 API

`GET /api/reader/check?url=…` → 判斷能不能用 iframe 嵌入：

```json
{ "ok": true, "mode": "embed|video|reader|external", "embedUrl": "…", "reason": "…", "title": "…" }
```

規則依序：
1. **影片轉官方嵌入**（只解析網址、不連線）：
   - YouTube：`youtube.com/watch?v=ID`、`youtu.be/ID`、`youtube.com/shorts/ID`、`youtube.com/live/ID` → `https://www.youtube-nocookie.com/embed/ID`（ID 限 `^[\w-]{11}$`；有 `t=` 秒數就帶 `start=`）。
   - Bilibili：`bilibili.com/video/BV…`（可帶 `?p=`）→ `https://player.bilibili.com/player.html?bvid=BV…&page=N&autoplay=0`。
   - 回 `mode:'video'`。
2. 其他網址用 `safeFetchText` 抓一次（與 A1 共用快取），看**最後一跳**的回應標頭：
   - `X-Frame-Options` 是 `DENY` 或 `SAMEORIGIN` → 不可嵌入。
   - CSP `frame-ancestors`：值是 `'none'`、`'self'`，或不含 `*`／`https:`／本站來源（用請求的 `Host` 與協定組出）→ 不可嵌入。CSP 可能有多個標頭或寫在一行，要都解析。
   - 頁面是 `http:`（本站若是 https 會被混合內容擋）→ 不可嵌入。
   - 可嵌入 → `mode:'embed'`、`embedUrl` 為最後網址。
3. 不可嵌入時：A1 抽得到正文 → `mode:'reader'`；抽不到 → `mode:'external'`（前端只給「新分頁開啟」）。`reason` 用中文短句說明（例如「對方網站不允許被嵌入」「這頁沒有可閱讀的正文」）。

`GET /api/reader/extract?url=…` → 直接回 A1 的結果（前端切到閱讀模式時用）。

共同要求：
- 兩支都**不需登入**（依 Q4），但加速率限制：同 IP 每分鐘 20 次，超過回 429（在 `server.js` 擴充現有限流機制，或在 `reader.js` 自己做一份，二擇一，選簡單的）。
- 被 `safe-fetch` 擋下（內網、metadata 位址等）一律回 403 與統一訊息，不洩漏內部細節。
- 掛在 `server.js` 的 `API_ROUTES`：新增 `[['/api/reader'], handleReaderRoute]`。
- **不做整頁代理**：任何情況都不回傳對方的原始 HTML。

### A3. 書籤匯入 API

`POST /api/bookmarks/import`（需登入；訪客可用 `mode:'preview'`，見下）

```json
{ "format": "auto|netscape-html|json", "content": "檔案內容字串", "mode": "preview|merge", "folderAsTag": true }
```

1. `content` 上限 5MB。`format:'auto'` 時：開頭含 `<!DOCTYPE NETSCAPE-Bookmark-file-1>` 或有 `<DT><A` 視為瀏覽器書籤 HTML（Chrome／Edge／Firefox／Safari 匯出格式），否則當 JSON。
2. **瀏覽器書籤 HTML**：解析 `<A HREF ADD_DATE>` 與上層 `<H3>` 資料夾；`folderAsTag` 為真時資料夾名稱變成標籤（略過「書籤列」「Bookmarks bar」「其他書籤」這類根資料夾名稱）。`ADD_DATE`（Unix 秒）轉成 `createdAt`。
3. **JSON**：接受本站「匯出書籤」格式（陣列或 `{ bookmarks: [] }`）。
4. 每筆都走與 `POST /api/user/bookmarks` 相同的欄位清理；網址必須過 `assertUrlShape` 形狀檢查（只檢查格式，**不連線**）；分類沒給時依網域簡單判斷（youtube/bilibili → `video`、bgm.tv/bangumi → `anime`、其他 `webpage`）。
5. 單次最多 3,000 筆；匯入後帳號書籤總數上限 10,000，超過的部分略過並回報。
6. 合併規則：以「正規化網址」（去掉結尾 `/`、`#` 片段、`utm_*` 參數）判斷重複；重複的**保留原有資料**，只把新標籤併進去；新的放最前面。
7. 回傳 `{ ok, added, updated, skipped, skippedReasons: [{ url, reason }]（最多 50 筆）, total, items? }`。`mode:'preview'` 不寫資料庫，並在 `items` 回傳清理後的清單（訪客用它匯入到 sessionStorage）。

### A4. 規則一鍵匯入（KazumiRules）

**授權已確認**：[Predidit/KazumiRules](https://github.com/Predidit/KazumiRules) 為 **MIT License（Copyright (c) 2024 Predidit）**，可使用與再散布，條件是保留著作權與授權聲明。目前倉庫約 90 條規則，根目錄有 `index.json`（名稱、版本、`antiCrawlerEnabled`、`lastUpdate` 等）。

1. 新增 `rules/LICENSE-KazumiRules.txt`（MIT 全文＋著作權行），並在 `rules/` 的兩個內建檔（`AGE.json`、`7sefun.json`）來源註明處補上出處（若它們原本就來自該倉庫）。
2. `GET /api/rules/catalog`：伺服器用 `safeFetchText` 抓 `https://raw.githubusercontent.com/Predidit/KazumiRules/main/index.json`，快取 6 小時；回傳 `[{ name, version, lastUpdate, supported, note }]`。`antiCrawlerEnabled:true` 的標 `supported:false`、`note:'需要通過反爬蟲驗證，本站無法使用'`。
3. `GET /api/rules/catalog/:name`：`name` 限 `^[A-Za-z0-9_-]{1,40}$` **而且必須出現在 index 裡**（防止被拿來抓任意路徑）；抓 `{name}.json`，經 `custom-rules.js` 的 `normalizeRule(raw, 'anime')` 驗證，回傳 `{ rule, source: { repo, file, version, license:'MIT' } }`。驗證失敗回 422 與原因。
4. 伺服器**不保存**匯入的規則；前端拿到後照現有流程存進 `/api/user/custom-rules`（登入者）或 sessionStorage（訪客）。
5. 掛 `API_ROUTES`：`[['/api/rules'], handleRulesRoute]`（新檔 `api/rules-catalog.js`）。

### A5. Bangumi 狀態回報

1. `GET /api/bangumi/status`（不需登入）：伺服器探測 `https://api.bgm.tv/calendar`（逾時 5 秒），結果在記憶體快取 60 秒（避免被拿來狂打 Bangumi）。回傳：
   ```json
   { "ok": true, "state": "up|slow|down", "httpStatus": 200, "latencyMs": 420, "checkedAt": "ISO" }
   ```
   `slow`＝成功但超過 3 秒；`down`＝逾時、連線錯誤或 5xx。
2. **（依 Q2）** `GET /api/bangumi/calendar`：同一次探測順便把時間表存進伺服器記憶體快取（6 小時）；回傳 `{ ok, data, cachedAt, stale }`。Bangumi 掛掉時回最後一份成功的資料並標 `stale:true`；從來沒成功過回 503 `{ ok:false }`。
3. 只做失效判斷，**不做備援站**。

### A6. 帳號資料新增欄位與書籤欄位小修

沿用 `/api/user/profile` 的驗證風格，新增：

| 欄位 | 型別 | 說明 |
|---|---|---|
| `tourSeen` | 整數 | 看過的新手導覽版本，0～1000，預設 0 |
| `studyPref` | 物件 | `{ focusMin: 5–90（預設 25）, shortMin: 1–30（5）, longMin: 5–60（15）, longEvery: 2–8（4）, noise: 'off'｜'white'｜'pink'｜'brown'（'off'）, volume: 0–100（40）}`；超出範圍回 400，缺的欄位補預設 |

1. `GET` profile、登入、註冊回傳的 profile 都帶這兩個欄位（舊帳號給預設）；`POST` 可單獨更新其中一個。
2. 完整帳號備份／還原（`rebuild-spec.md` 6.2）把這兩個欄位帶進去，舊備份沒有不報錯。
3. **書籤欄位小修**：`POST /api/user/bookmarks` 整批模式目前會把 `lastVisited` 丟掉（前端 `app.js` 約第 2680 行會寫它），導致登入者重整後「上次閱覽」消失，也讓 B3「繼續閱讀」沒資料。改為保留 `lastVisited` 與 `updatedAt`（必須是合法 ISO 時間字串，否則設 `null`）。其他被丟掉的欄位（例如 `favicon`、`description` 與 `desc` 的對應）**只在回報中列出，不要改**。

### A 線完成後

- 更新 `docs/rebuild-spec.md`：第 4 節（`bookmarks.db` 加 `lastVisited`、帳號加 `tourSeen`、`studyPref`）、第 5 節（新路由 `/api/reader/*`、`/api/bookmarks/import`、`/api/rules/catalog*`、`/api/bangumi/status`、`/api/bangumi/calendar`）、第 7 節（站內開啟不做整頁代理、閱讀模式只回純文字、速率限制）、第 2 節（新增的套件與版本）。
- 回報格式：改了哪些檔、每項驗證指令與結果（含：`/api/reader/check` 對 `http://127.0.0.1`、`http://169.254.169.254`、`http://[::1]` 與轉址到內網的網址都回 403；對 YouTube、Bilibili、一個允許嵌入的網站、一個 `X-Frame-Options: DENY` 的網站各測一次；匯入一份 Chrome 匯出的書籤 HTML）、任何沒做或不確定的地方。

---

## B 線（Claude Opus）：前端

### B1. Bangumi 失效橫幅（先做，最小）

1. `js/acg.js` 的時間表載入鏈改成（依 Q2）：記憶體 → sessionStorage 24h 快取 → 官方 API 直連 → 後端 `/api/bangumi/calendar`（含 stale 資料）→ 失效。**移除寫死的精選離線清單與第三方 CORS 代理**。
2. 三種狀態在輪播與時間表上方顯示一條橫幅（`role="status"`）：
   - 正常：不顯示。
   - 顯示快取：「Bangumi 暫時連不上，以下是 ○月○日 ○○:○○ 的資料」＋「重試」。
   - 完全失效：「Bangumi 目前無法連線，所以這裡暫時顯示不了內容」＋「重試」，輪播與時間表區塊改成空狀態，不留白框。
3. 主頁的 Bangumi 同步視窗打開時先問 `/api/bangumi/status`，`down` 時在視窗頂端顯示同一句提示並停用「開始同步」。
4. 橫幅配色吃主題變數（四色系 × 淺深色都看得清楚）。

### B2. 站內開啟網頁面板

1. `buildBookmarkActionsHtml()`（卡片與閱覽檯共用）新增「站內開啟」按鈕（`bi-window`）；點「前往」的原行為不變。站內開啟也要累計點擊與 `lastVisited`（沿用原本的計數函式）。
2. 面板：全螢幕 Bootstrap modal（`modal-fullscreen`），頂部工具列：網站圖示＋標題＋網域、模式切換（「網頁」／「閱讀模式」，不可用的那個停用並附原因提示）、「新分頁開啟」、關閉 ×。Esc 關閉，焦點回到觸發按鈕。動態島在面板開啟時退到遮罩後面（同其他對話框）。
3. 開啟時呼叫 `/api/reader/check`：
   - `video`／`embed` → `<iframe sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-presentation" referrerpolicy="no-referrer" allow="fullscreen; picture-in-picture" loading="lazy">`。**不給** `allow-top-navigation`（防止對方把整個分頁導走）。`video` 時自動暫停音樂庫（沿用「播影片音樂暫停、圖示變播放」的既有函式）。iframe 載入 8 秒沒有 `load` 事件時，顯示「這個網站可能沒辦法在這裡顯示」並提供切到閱讀模式／新分頁。
   - `reader` → 直接進閱讀模式。
   - `external` → 面板中間顯示原因與「新分頁開啟」大按鈕。
4. 閱讀模式：呼叫 `/api/reader/extract`，最上面一張「內容摘要」卡（`summary.text`，標「自動擷取，非 AI 產生」），下面依 `blocks` 用 `textContent` 逐塊建立元素（**禁止 innerHTML**）。字級 A-／A+、行寬約 40em、吃主題變數；長文用 `content-visibility: auto`。
5. 載入中顯示骨架；API 回 429／403／錯誤時顯示對應中文訊息，不要卡在轉圈。
6. SPA 換頁時若面板開著要先關掉、清掉 iframe（避免背景繼續播放）。

### B3. 「繼續閱讀」卡片

1. 主頁新增區塊 `data-section-id="continue"`（名稱「繼續閱讀」，圖示 `bi-clock-history`），加進 `js/appearance.js` 的 `SECTIONS`（可排序、可隱藏，預設放在書籤清單前面）；B4 的版面初始化與 `cleanLayout()` 要認得它，舊的 `layoutPref` 沒有這個 id 時自動補在預設位置。
2. 資料（全部是前端已有的資料，不新增 API）：書籤的 `lastVisited`、`mangaHistory`、`novelHistory`、`watchHistory`。依時間合併排序，最多 6 筆，去重（同一網址／同一作品只留最新）。
3. 每張卡：封面（沒有就用分類圖示）、標題、類型標籤、「○ 分鐘前／昨天」、進度（漫畫第幾話、小說第幾章、動畫第幾集，有才顯示）；點了直接續看（書籤開站內開啟面板、漫畫／小說／動畫開對應的閱讀器或劇院到該章集）。
4. 沒有任何紀錄時整個區塊不顯示（不是顯示空卡）。classic 用簡約卡片；書架色系做成「書桌上攤開的書」小卡（細節實作時給你看截圖再定）。
5. 抽出一個函式 `getRecentReading(limit)` 放在 `window`，階段 3 閱覽檯的「最近閱覽」直接共用。

### B4. `Ctrl+K` 全站搜尋

1. `Ctrl+K`（Mac `⌘K`）在主頁與 ACG 頁都能開；`/` 維持原本聚焦導覽列搜尋框的行為。輸入框、清單都在 modal 內，焦點鎖在裡面。
2. 搜尋範圍（純前端，不打 API）：書籤（標題、網址、標籤、備註）、漫畫／小說書架、三種閱讀紀錄、**動作**（前往 ACG／回主頁、外觀與版面、新增書籤、自習室、新手導覽、站內開啟目前選中的書、切換深淺色）。
3. 比對：全形半形、大小寫不分；標題開頭符合 > 單字開頭符合 > 包含；結果分組顯示（動作、書籤、書架、紀錄），每組最多 8 筆，符合的字反白（用 `textContent` 拆段，不用 innerHTML 拼）。
4. 鍵盤：↑↓ 移動、Enter 執行、`Shift+Enter` 對書籤改用新分頁開啟、Esc 關閉；採 `role="combobox"`＋`aria-activedescendant`。
5. 導覽列加一個小提示鈕「⌘K／Ctrl K」（手機版藏進漢堡選單），點了也能開。

### B5. 自習室模式

1. 入口：漢堡選單、`Ctrl+K` 動作。開啟後是全螢幕「自習室」畫面：大字倒數、目前階段（專注／短休息／長休息）、第幾輪、開始／暫停／跳過／重設、設定（時長、幾輪後長休息、白噪音種類與音量）。可「縮小到動態島」繼續倒數。
2. 番茄鐘：預設 25／5／15、每 4 輪長休息，數值來自 `studyPref`（登入者，A6）或 sessionStorage（訪客），改設定防抖 600ms 存。計時用「結束時間戳」計算剩餘時間（分頁切到背景或 SPA 換頁都不跑掉）；正在倒數的狀態存 sessionStorage，重新整理後可接續。
3. 動態島：倒數中顯示「🍅 18:42」樣式的計時（與音樂資訊共存時輪流或並排，實作時給截圖定）；階段結束時用既有通知從動態島彈出，並用 Web Audio 播一聲短提示音。
4. 白噪音（依 Q3）：Web Audio 產生白／粉紅／棕噪音，淡入淡出；與音樂庫互斥（開一個就暫停另一個，暫停的那邊圖示要正確）。
5. 減少動態時不做呼吸動畫；畫面吃主題變數（書架色系可加檯燈光暈，classic 純簡約）。

### B6. 新手導覽（driver.js）

1. vendor：`driver.js` **1.14.0**（MIT，寫規格時 npm 最新版）的 IIFE 檔與 CSS 放 `js/vendor/driver.js.iife.js`、`css/vendor/driver.css`，授權檔放 `js/vendor/LICENSES/`，`js/vendor/README.md` 記版本。**只在要跑導覽時才動態載入**，平常不載。
2. 時機：登入者 `tourSeen` 小於目前導覽版本（`TOUR_VERSION = 1`）時，第一次進主頁自動開始；訪客看 sessionStorage（每個分頁第一次進來問一次「要不要看導覽？」小卡，不直接跳出整套）。看完或略過都寫回 `tourSeen`。漢堡選單與 `Ctrl+K` 都能重看。
3. 步驟（找不到元素或被版面設定隱藏的步驟自動跳過）：搜尋列 → 分類與工具列（≥1200px 是目錄側欄）→ 書架／網格切換 → 閱覽檯（書架色系）→ 新增書籤 → 繼續閱讀 → `Ctrl+K` → 外觀與版面 → ACG 特藏室 → 音樂庫動態島 → 自習室。文字每步 ≤ 2 句。
4. 樣式吃主題變數（不出現 driver.js 預設白底）；按鈕「上一步／下一步／略過」中文；Esc 可略過；手機版氣泡不超出畫面。

### B7. 匯入介面接新 API、規則一鍵匯入介面

1. 「匯入書籤」改成同時接受 `.html`（瀏覽器匯出）與 `.json`：先送 `mode:'preview'` 顯示預覽（新增幾筆、重複幾筆、略過幾筆與原因、資料夾轉標籤開關），使用者確認後登入者送 `merge`、訪客把 `items` 寫進 sessionStorage。
2. 自訂來源規則視窗（`js/custom-rules.js`）新增「從 KazumiRules 匯入」分頁：列出 `/api/rules/catalog`（可搜尋、顯示版本與更新日期，不支援的灰掉並顯示原因），勾選後逐條呼叫 `/api/rules/catalog/:name`，成功的加進自訂規則（同名時詢問覆蓋或略過）。分頁底部固定顯示「規則來源：Predidit/KazumiRules（MIT License）」與倉庫連結。

### B8. 驗收（B 線全部）

- 視窗寬度 375／768／1440／1920 各檢查一次；iPhone Duo 版面不壞。
- 四色系 × 淺深色 = 8 種組合下：失效橫幅、站內開啟面板（網頁／閱讀模式）、繼續閱讀、`Ctrl+K`、自習室、導覽氣泡、匯入預覽，沒有「死白方塊」「看不見的字」。
- SPA 換頁（主頁↔ACG）後：`Ctrl+K` 還能用、自習室倒數不中斷、站內開啟面板已關且不在背景播放。
- guest 與登入帳號各驗一次（登入帳號換瀏覽器後 `tourSeen`、`studyPref`、繼續閱讀的「上次閱覽」都還在）。
- 鍵盤走完：`Ctrl+K` 全流程、導覽、自習室按鈕、站內開啟面板關閉後焦點回原位。
- `prefers-reduced-motion` 開啟時無多餘動畫。
- 修改過的 CSS／JS 引用要更新 `?v=` 版本號。
- 完成後更新 `docs/rebuild-spec.md` 第 6 節（6.2 加繼續閱讀、`Ctrl+K`、站內開啟、匯入預覽；6.4 改 Bangumi 載入鏈與橫幅；新增自習室、新手導覽小節）。

---

## 合併順序與整合測試

1. A 線、B 線各自完成並自測（B 線在 A 線合併前，對新 API 先用 mock 函式包住）。
2. Claude 先審 A 線 diff、跑 A 線驗證（含 SSRF 測試與真實網站測試），合併 `agy/phase1-backend` 進 `main`。
3. B 線 rebase 到新的 `main`，把 mock 換成真的 API，補整合測試。
4. Claude 審 B 線 diff、跑 B8 全部驗收，合併 `claude/phase1-frontend`。
5. 兩邊都合併後才算階段 1 完成；**不要直接 push**，push 與 Docker 重建前由使用者確認。

## 階段 1 與階段 3 的銜接（備忘）

- A1 的 `summary` 是第六輪「閱覽檯選中書時：摘要」的第一層資料來源；階段 3 會在書籤上快取摘要並加「AI 摘要」按鈕。
- B3 的 `getRecentReading()` 是第六輪「沒選書時：最近閱覽」的資料來源。
- 站內開啟面板在階段 3 可能改成從抽出的書頁裡開啟，屆時面板本身沿用不重做。
