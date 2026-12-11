# 階段 2 規格：訂閱資料夾、排程、站內通知 ＋ 新書到館時間軸

> **最終狀態（2026-12-11）**：本階段已完成。之後的改動：「清空書籤」維持只清書籤（階段 6 第 11 項決議，A1.3 已改）；新書到館在階段 4 加上 Web Push（背景排程找到新書時合併推播）；8095 已開啟 `ENABLE_SCHEDULER`，`docker-compose.yml` 補上映射。細節見 `docs/rebuild-spec.md` 6.16、6.18。

> 日期：2026-12-10｜依據：`docs/phase0-spec.md` 文末「後續階段」表第 2 列、第一輪（新書到館）、第二輪（`ENABLE_SCHEDULER` 環境變數）與第七輪（開工前確認規格）決議。
> 分支：`agy/phase2-subscriptions`（從 `main` 切出，不直接改 `main`、不 push）。
> 本階段由 agy 在同一分支**一次完成 A 線（後端）＋ B 線（前端）**，自測通過後列出修改檔案與測試方式，交給 Claude 審查與合併。
> **階段 2 不做**：Web Push／Service Worker（階段 4）、AI 摘要／內容包／three.js 3D 書架動畫（階段 3）、階段 6 待修清單內的既有 bug。

## 已決議（2026-12-10，使用者：「就照建議的部分做」）：Q1～Q6 全部採「建議」欄的做法

| # | 問題 | 建議（已採納） | 另一個選項 |
|---|---|---|---|
| Q1 | 本階段分工範圍 | 在同一個新分支上**一次完成 A 線（後端）＋ B 線（前端）**，自測完交付 Claude 審查 | 拆成 A 線（agy 後端）與 B 線（Claude 前端）兩條線 |
| Q2 | 一般網站的更新偵測方式 | 支援 **RSS／Atom Feed**（會先自動探索網頁 `<link rel="alternate">` Feed），找不到 Feed 時退回比對 `ETag`／`Last-Modified` 或正文雜湊變動；一律走 `safe-fetch.js` 防 SSRF，純 JS 解析不加重量級套件 | 只接受明確 RSS／Atom 網址，不做自動探索也不追蹤一般網頁 |
| Q3 | 動畫／漫畫／小說的追更來源 | 支援 4 種類型：`website`、`anime`（Kazumi 規則或 Bangumi 集數）、`manga`（包子／拷貝章節 API）、`novel`（syosetu／kakuyomu 章節 API）；記錄上次已知最新章／集並去重；各網域節流、單筆失敗記錯誤不中斷其他訂閱 | 動畫不打 Kazumi 規則，只依 Bangumi 放送時間表推算 |
| Q4 | 排程與 `ENABLE_SCHEDULER` | Node.js 內建計時器每 15 分鐘掃描到期訂閱（預設每 6 小時、最短 1 小時），由環境變數 `ENABLE_SCHEDULER=true` 開關（預設 `false`）；另提供手動「立即檢查更新」按鈕（同帳號冷卻 5 分鐘防洗頻） | 8090 本機與 8095 預設都開啟排程 |
| Q5 | 訪客權限與鈴鐺更新方式 | 訂閱資料夾、排程與站內通知**只限登入帳號**（存 NeDB `subscriptions.db`、`notifications.db`，通知每人上限 100 筆；完整帳號備份／還原納入訂閱資料夾）；訪客顯示登入提示。通知鈴鐺採頁面載入、SPA 換頁與前景每 5 分鐘輪詢未讀數 | 訪客可在 sessionStorage 建訂閱並手動檢查 |
| Q6 | 「新書到館」時間軸與通知鈴鐺介面 | 主頁新增版面區塊 `data-section-id="arrivals"`（納入 `appearance.js` 可排序／隱藏，預設在繼續閱讀後、書籤清單前），附來源圖示、依類型篩選與全部標為已讀；導覽列（主頁與 ACG 頁共用）新增通知鈴鐺顯示未讀數與快速清單 | 只放在通知鈴鐺抽屜裡，不做主頁區塊 |

---

## 0. 共同規則

- 所有介面文字、註解、commit 訊息一律**繁體中文（台灣用語）**。
- 資料庫**維持 NeDB**；本階段優先以 Node.js 原生能力實作（不新增外部套件；若確有必要則固定版本寫進 `package.json` 並確認 Docker 可裝）。
- 原始碼不寫死任何個人帳號、密碼、金鑰；預設身分 `guest`；擁有者只從環境變數 `OWNER_USER` 讀。
- 不使用 localStorage 存使用者資料；登入者存伺服器（NeDB），訪客只用 sessionStorage。
- **所有對外請求一律經 `api/safe-fetch.js`**（`safeFetchText`／`assertPublicUrl`／`assertUrlShape`），不可直接用原生 `fetch`、`http.get`。
- 不執行 `docker compose down -v`；不把 `data/*.db`、`.env` 加進 git。
- 做完一個項目就 `node --check` 所有改到的 `.js`，再實際啟動 `node server.js`（8090）驗證，通過才 commit；**不直接改 `main`，也不 push**。
- 途中若使用者提出其他 bug 或細節，一律記進 `docs/phase0-spec.md` 第七輪的「階段 6 待修清單」，不在本階段順手修改。

---

## A 線：後端

### A1. 資料庫集合與帳號生命週期整合

在 `api/db.js` 新增兩個 NeDB 集合，皆建立 `user` 唯一索引：

1. **`subscriptionsDb`**（`data/subscriptions.db`）：每人一筆文件
   ```json
   {
     "user": "username",
     "folders": [
       { "id": "fld_xxx", "name": "追番清單", "icon": "bi-folder2", "order": 0, "createdAt": "ISO" }
     ],
     "items": [
       {
         "id": "sub_xxx",
         "folderId": "fld_xxx",
         "type": "website|anime|manga|novel",
         "title": "顯示名稱",
         "url": "https://...",
         "feedUrl": "",
         "source": "rss|web|bangumi|kazumi|baozimh|copymanga|syosetu|kakuyomu",
         "sourceId": "",
         "ruleName": "",
         "checkIntervalMin": 360,
         "enabled": true,
         "lastCheckedAt": null,
         "nextCheckAt": "ISO",
         "lastItemKey": "",
         "lastItemTitle": "",
         "lastEtag": "",
         "lastModified": "",
         "lastContentHash": "",
         "lastError": "",
         "createdAt": "ISO",
         "updatedAt": "ISO"
       }
     ],
     "lastManualCheckAt": null,
     "updatedAt": "ISO"
   }
   ```
   - 限制：每人最多 **20 個資料夾**、最多 **100 筆訂閱**；資料夾名稱 1–40 字、訂閱標題 1–120 字；`checkIntervalMin` 限 `60`～`10080` 分鐘（預設 `360`＝6 小時）；所有網址經 `assertUrlShape` 檢查（僅允許 `http:`／`https:` 且不含帳密）。
2. **`notificationsDb`**（`data/notifications.db`）：每人一筆文件
   ```json
   {
     "user": "username",
     "items": [
       {
         "id": "ntf_xxx",
         "subId": "sub_xxx",
         "folderId": "fld_xxx",
         "type": "website|anime|manga|novel",
         "title": "作品或網站名稱",
         "subtitle": "新章節／新集數／文章標題",
         "url": "https://...",
         "source": "rss|web|bangumi|kazumi|baozimh|copymanga|syosetu|kakuyomu",
         "sourceName": "來源顯示名稱",
         "itemKey": "去重用唯一鍵",
         "read": false,
         "createdAt": "ISO"
       }
     ],
     "updatedAt": "ISO"
   }
   ```
   - 限制：每人上限 **100 筆**（依 `createdAt` 新到舊排列，超過 100 筆自動淘汰最舊）。
   - 去重規則：同一 `(subId, itemKey)` 不重複寫入。
3. **帳號刪除／清空／備份**：
   - `api/sync.js` 的 `/api/user/delete` 一併刪除該帳號在 `subscriptionsDb` 與 `notificationsDb` 的資料；`/api/user/clear` 維持只清書籤（不清訂閱、通知、書架與音樂庫，階段 6 Q1 決議）。
   - 完整帳號備份／還原納入 `subscriptions`（資料夾與訂閱清單，不含暫態通知）；舊備份無此欄位時不報錯。

### A2. 訂閱檢查引擎（`api/subscriptions-checker.js`）

所有對外網路請求一律經 `api/safe-fetch.js`（`safeFetchText`），被擋下（內網、metadata IP、私網轉址）直接回傳錯誤，不洩漏內部資訊。

1. **`website`（網站／RSS／Atom）**：
   - 若已有 `feedUrl` 直接抓 `feedUrl`；否則抓 `url`，判斷回應是否為 RSS 2.0（`<rss`／`<item>`）或 Atom（`<feed`／`<entry>`）。
   - 若為一般 HTML，掃描 `<link rel="alternate" type="application/rss+xml|application/atom+xml" href="...">` 自動解析並補全絕對網址，將結果記錄到 `feedUrl` 後抓取。
   - 內建純 JS 輕量 RSS／Atom 解析器（處理 `<![CDATA[...]]>`、HTML entity 解碼、取出 `guid`/`id`/`link`/`title`/`pubDate`/`updated`），只取純文字欄位，不保留任何 HTML。
   - 找不到 Feed 時退回一般網頁模式：比對回應的 `etag`、`last-modified`，或去除 `<script>/<style>` 後的純文字 SHA-256 雜湊；有變動時產生一筆「網站內容已更新」通知。
2. **`anime`（動畫）**：
   - `source: 'bangumi'`：以 `sourceId`（數字 subject ID）呼叫 `https://api.bgm.tv/v0/episodes?subject_id=...&type=0&limit=100`（經 `safeFetchText`），取 `airdate` 不晚於今天的最新已播集數當作 `itemKey`（如 `ep:12`）與標題。
   - `source: 'kazumi'`：沿用 `api/kazumi.js` 的規則選集抓取能力（若指定 `ruleName` 與 `url`），取最新集數與連結；抓取失敗記錯誤不中斷其他項目。
3. **`manga`（漫畫）**：
   - 支援 `baozimh`／`copymanga`，複用 `api/manga.js` 的章節列表查詢（走 `safeFetchText`），依現有排序取最新章節 id 與名稱。
4. **`novel`（小說）**：
   - 支援 `syosetu`／`kakuyomu`，複用 `api/novel.js` 的章節列表查詢（走 `safeFetchText`），取最新章節 id 與名稱。
5. **首次檢查基線（避免洗版）**：
   - 訂閱剛建立尚未有 `lastItemKey`／`lastContentHash` 時，第一次檢查只寫入基線狀態，**不產生歷史通知**；之後發現新項目才產生通知（單次檢查同一訂閱最多寫入 5 筆最新項目）。
6. **節流與容錯**：
   - 依目標網址 hostname 做同網域節流（至少間隔 1,500ms）；單筆逾時 10 秒、最大回應 2MB。
   - 失敗時寫入 `lastError`（中文簡短原因）並更新 `lastCheckedAt` 與 `nextCheckAt`，不影響同一輪其他訂閱。

### A3. 排程器與環境變數 `ENABLE_SCHEDULER`

- 在 `api/subscriptions.js` 實作 `startSubscriptionScheduler()`，於 `server.js` 啟動完成後呼叫。
- 只有 `process.env.ENABLE_SCHEDULER === 'true'` 時才啟動定時排程（預設關閉，避免 8090／8095／Render 重複爬同一來源）；同步在 `.env.example` 補上 `ENABLE_SCHEDULER=` 說明。
- 排程每 **15 分鐘**醒來掃描各帳號 `enabled: true` 且 `nextCheckAt <= now` 的訂閱，循序逐筆檢查（防重入鎖，避免上一輪未結束就重疊執行）。

### A4. 訂閱與站內通知 API（`api/subscriptions.js`）

掛載於 `server.js` 的 `API_ROUTES`：`[['/api/subscriptions', '/api/notifications'], handleSubscriptionsRoute]`。
全部路由皆需有效登入 `X-WL-Token`（`requireAuth`）；訪客與未登入一律回 `401`。

| 路由 | 用途 |
|---|---|
| `GET /api/subscriptions` | 取得該帳號的 `folders`、`items`、`schedulerEnabled`、`lastManualCheckAt`、`cooldownRemainSec` |
| `POST /api/subscriptions/folders` | 新增或修改資料夾（帶 `id` 為修改，無 `id` 為新增；支援批次更新順序 `{ reorder: [id...] }`） |
| `DELETE /api/subscriptions/folders/:id` | 刪除資料夾，該資料夾底下的訂閱自動移回未分類（`folderId: ''`） |
| `POST /api/subscriptions/items` | 新增或編輯訂閱項目（驗證類型、網址、檢查頻率、資料夾歸屬；新項目可選擇立即建立基線） |
| `DELETE /api/subscriptions/items/:id` | 刪除單筆訂閱 |
| `POST /api/subscriptions/check` | 手動「立即檢查更新」：`{ itemId }` 單筆檢查（冷卻 30 秒），或 `{}` 全帳號檢查（冷卻 5 分鐘，冷卻中回 `429` 與剩餘秒數）；回傳 `{ ok, checked, newCount, errors }` |
| `POST /api/subscriptions/restore` | 完整帳號備份還原用，驗證格式後覆寫該帳號的 `folders` 與 `items` |
| `GET /api/notifications` | 取得「新書到館」時間軸清單；支援 `?type=all\|website\|anime\|manga\|novel`、`?unreadOnly=1`、`?limit=100`，回傳 `{ ok, items, unreadCount, total }` |
| `GET /api/notifications/unread-count` | 輕量端點，回傳 `{ ok, unreadCount }` 供通知鈴鐺輪詢 |
| `POST /api/notifications/read` | `{ id }` 標記單筆已讀；`{ all: true, type? }` 全部標為已讀（可指定類型）；回傳最新 `unreadCount` |
| `DELETE /api/notifications/:id` | 刪除單筆通知 |

---

## B 線：前端

### B1. 通知鈴鐺（`js/notifications.js`，主頁與 ACG 頁共用）

1. 在 `index.html` 與 `acg.html` 的導覽列加入通知鈴鐺按鈕 `#notifBellBtn`（`bi-bell`）與未讀徽章 `#notifUnreadBadge`（`0` 隱藏，`>99` 顯示 `99+`）。
2. 未讀數輪詢：
   - 登入帳號於頁面載入、SPA 換頁完成（`seamlessNavigateTo`）與每 5 分鐘呼叫 `GET /api/notifications/unread-count`。
   - 偵測 `visibilitychange`：分頁隱藏時不輪詢，切回前景且距上次查詢超過 60 秒時補查一次；只保留單一定時器，SPA 換頁不重複註冊。
   - 訪客不呼叫 API，徽章隱藏。
3. 點擊鈴鐺開啟通知下拉面板／浮層：
   - 訪客顯示「登入帳號後可建立訂閱資料夾並接收新書到館通知」。
   - 登入者即時載入最新 10 筆通知（來源圖示、類型標籤、標題、副標、相對時間、未讀點），頂部提供「全部標為已讀」、「立即檢查」，底部提供「管理訂閱資料夾」與「前往新書到館時間軸」（在 ACG 頁點擊會切回主頁並捲動至時間軸）。
   - 點擊單筆通知會標記已讀並開啟目標（網站用站內開啟面板或新分頁、ACG 依類型導向或開新分頁）。
   - 支援 `Esc` 關閉且焦點回鈴鐺鈕，動態島與遮罩層級不衝突。

### B2. 「新書到館」首頁時間軸（`data-section-id="arrivals"`）

1. 主頁 `index.html` 的 `<main data-layout-root>` 新增區塊 `<section id="arrivalsSection" data-section-id="arrivals">`（放在 `continue` 繼續閱讀之後、`bookmarks` 書籤清單之前）。
2. `js/appearance.js` 的 `SECTIONS` 新增 `{ id: "arrivals", name: "新書到館", icon: "bi-bell" }`，舊帳號 `layoutPref` 沒有此 id 時由 `cleanLayout()` 自動補在預設位置；支援拖曳排序與顯示／隱藏，並同步呼叫 `ScrollReveal.refreshSoon()`。
3. 區塊內容：
   - 標頭：標題「新書到館」、未讀計數徽章、類型篩選 Pill（全部／網站／動畫／漫畫／小說）、「全部標為已讀」、「立即檢查」、「訂閱管理」按鈕。
   - 時間軸列表：每筆以 `textContent` 安全組裝（禁止未跳脫 `innerHTML`），呈現來源圖示、來源名稱、類型標籤、標題、更新副標、相對時間與未讀標記；超過 8 筆時提供「展開全部／收合」避免首頁過長。
   - 空狀態：訪客套用 `is-empty` 隱藏主頁區塊（由鈴鐺提供提示，不佔首頁空間）；登入者若還沒有任何訂閱，顯示精簡一行引導卡可一鍵開啟訂閱管理；有訂閱但尚無更新時顯示「目前沒有新書到館，可點『立即檢查』手動刷新」。
4. 視覺樣式：吃既有主題變數（`--bg-surface`、`--border`、`--accent`、`--text-primary` 等），在 oak／walnut／birch 書架色系與 classic 極簡風的淺／深色下皆清晰可讀；≥1200px 書架色系與 `continue` 一樣跨右邊兩欄不破壞目錄側欄。

### B3. 訂閱資料夾管理介面（Bootstrap Modal）

1. 入口：通知鈴鐺面板、「新書到館」區塊、個人選單「訂閱與通知」、`Ctrl+K` 全站搜尋動作（更新 `js/command-palette.js`）。
2. 版面結構：
   - 資料夾列／側欄：「全部訂閱」＋使用者自訂資料夾（含筆數）、新增資料夾、重新命名、刪除資料夾（刪除前確認，項目移回未分類）。
   - 訂閱項目清單：每筆顯示類型圖示、標題、網址／來源、檢查週期、上次檢查時間、錯誤提示（若 `lastError` 非空）、啟用切換開關、單筆「立即檢查」、編輯、刪除。
   - 新增／編輯表單：
     - 類型切換：一般網站／RSS、動畫（支援填 Bangumi Subject ID 或網址，亦可從現有書籤快速帶入）、漫畫（可從漫畫書架一鍵帶入）、小說（可從小說書架一鍵帶入）。
     - 欄位：標題、網址／來源、歸屬資料夾、檢查頻率（1／6／12／24 小時）。
3. 帳號備份／還原整合：更新 `js/app.js` 的完整帳號備份與還原，將 `/api/subscriptions` 納入打包並於還原時呼叫 `/api/subscriptions/restore`（舊備份沒有該欄位時略過不報錯）。

### B4. 驗收項目

- `node --check` 通過所有新增與修改的 `.js` 檔。
- **後端安全與功能驗證**（啟動 `node server.js` 於 8090 實測）：
  - 未登入／訪客存取 `/api/subscriptions`、`/api/notifications` 皆回 401。
  - SSRF 防護：新增或檢查 `http://127.0.0.1`、`http://169.254.169.254`、`http://[::1]` 與私網轉址皆被 `safe-fetch` 攔截。
  - 資料夾 CRUD、訂閱 CRUD、RSS／Atom 解析、一般網頁雜湊更新偵測、漫畫／小說／Bangumi 更新檢查、首次檢查不洗版、同 `(subId, itemKey)` 去重、通知上限 100 筆自動淘汰、單筆／全部標為已讀、手動檢查 5 分鐘冷卻回 429、`ENABLE_SCHEDULER` 預設關閉。
  - 刪帳號與清空資料後，`subscriptions.db` 與 `notifications.db` 同步清乾淨；完整備份／還原往返不遺失。
- **前端與 RWD 驗證**：
  - 視窗寬度 375／768／1440／1920 檢查，按鈕不重疊。
  - 四色系 × 淺深色 = 8 種組合下，通知鈴鐺、下拉面板、新書到館時間軸、訂閱管理視窗無「死白方塊」「看不見的字」。
  - SPA 換頁（主頁↔ACG）後鈴鐺未讀數正常、不重複建立輪詢計時器。
  - 外觀與版面抽屜可拖曳排序／隱藏「新書到館」，且不影響捲動動畫。
  - 修改過的 CSS／JS 引用更新 `?v=` 版本號。
- **文件更新**：
  - 更新 `docs/rebuild-spec.md`（第 3 節目錄結構、第 4 節 NeDB 集合、第 5 節後端 API、第 6 節前端功能、第 7 節安全規格）與 `.env.example`。
