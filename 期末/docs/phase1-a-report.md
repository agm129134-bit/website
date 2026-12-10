# 階段 1 — A 線（後端）完成報告

> 實作依據：`docs/phase1-spec.md` 之「A 線（agy）：後端（A1～A6）」與「A 線完成後」規範。  
> 執行環境限制：僅使用讀寫檔工具，未執行任何 shell 指令、未執行 `git commit`，未修改 `css/`、`js/`、`*.html`、`package*.json`。

---

## 一、新增與修改檔案清單

| 狀態 | 檔案路徑 | 變更摘要 |
|---|---|---|
| 新增 | `api/reader.js` | **A1＋A2**：正文抽取與非 AI 摘要共用函式 `extractArticle(url)`，以及站內開啟檢查／閱讀模式路由 `handleReaderRoute`（含 LRU 快取、每 IP 每分鐘 20 次限流、SSRF 統一回 403） |
| 新增 | `api/bookmarks-import.js` | **A3＋A6 共用工具**：Netscape 書籤 HTML（Chrome／Edge／Firefox／Safari）與 JSON 解析、正規化網址去重合併、上限控管，以及與 `POST /api/user/bookmarks` 共用的 `sanitizeBookmarkItem`／`sanitizeIsoTimestamp` |
| 新增 | `api/rules-catalog.js` | **A4**：抓取 `Predidit/KazumiRules` 的 `index.json`（6 小時快取）與單條規則檔下載驗證（`normalizeRule(raw, 'anime')`），伺服器不保存匯入規則 |
| 新增 | `rules/LICENSE-KazumiRules.txt` | **A4**：`Predidit/KazumiRules` 之 MIT License 全文與著作權聲明（`Copyright (c) 2024 Predidit`） |
| 修改 | `rules/AGE.json` | **A4**：補上 `source`（`https://github.com/Predidit/KazumiRules`）與 `license`（MIT）出處標示 |
| 修改 | `rules/7sefun.json` | **A4**：補上 `source`（`https://github.com/Predidit/KazumiRules`）與 `license`（MIT）出處標示 |
| 修改 | `api/sync.js` | **A3**：新增 `POST /api/bookmarks/import`；**A5**：新增 `GET /api/bangumi/status` 與 `GET /api/bangumi/calendar`；**A6**：帳號新增 `tourSeen`、`studyPref` 驗證與輸出，以及 `POST /api/user/bookmarks` 保留合法 ISO 的 `lastVisited` 與 `updatedAt` |
| 修改 | `api/db.js` | **A6**：更新註解與 `autoMigrate()`，新建立或遷移之帳號補齊 `tourSeen: 0` 與預設 `studyPref` |
| 修改 | `server.js` | 載入並於 `API_ROUTES` 掛載 `[['/api/reader'], handleReaderRoute]` 與 `[['/api/rules'], handleRulesRoute]` |
| 修改 | `docs/rebuild-spec.md` | 依「A 線完成後」規範更新第 2 節（套件與固定版本）、第 3 節（目錄結構）、第 4 節（`accounts.db`、`bookmarks.db` 新欄位）、第 5 節（新 API 路由）、第 7 節（站內開啟不做整頁代理、閱讀模式純文字、速率限制與 SSRF） |
| 新增 | `phase1-a-report.md` | 本完成報告 |

確認未修改任何禁止項目：`css/`、`js/`、`*.html`、`package.json`、`package-lock.json` 皆未動。  
所有新增的對外 HTTP/HTTPS 請求一律走 `api/safe-fetch.js`（`safeFetchText`／`assertUrlShape`）。

---

## 二、各功能路由與回傳格式

### A1. 正文抽取與非 AI 摘要（`api/reader.js` 匯出 `extractArticle(url)`）
- 抓取參數：`assertUrlShape(url)` → `safeFetchText(url, { timeoutMs: 8000, maxBytes: 2 * 1024 * 1024 })`。
- 只處理 `Content-Type` 為 `text/html` 或 `application/xhtml+xml`，其他回傳 `{ "ok": false, "reason": "not-html" }`。
- 使用 `linkedom` + `@mozilla/readability` 抽取正文，轉為純文字 `blocks`（最多 400 塊、全文最多 100,000 字元、去除控制字元並合併連續空白；不回傳圖片、連結標籤、script、style 或任何原始 HTML）；正文不足 200 字回傳 `{ "ok": false, "reason": "no-article" }`。
- 非 AI 摘要（`summary`）：
  1. `meta[name=description]` 或 `og:description` ≥ 40 字 → `method: "meta"`（截 300 字），`sentences` 同時附抽取式前 3 句。
  2. 否則 → `method: "extractive"`（斷句依 `。！？!?` 與英文 `. `；詞頻採中日文相鄰兩字 bigram ＋英文單字去虛詞；前 3 句位置加分；取最高 3 句依原文順序排列，總長 ≤ 300 字）。
- LRU 記憶體快取：以跟過轉址後的「最後實際網址」為鍵，30 分鐘、最多 200 筆（同時維護轉址前網址別名表，避免 `/check` 與 `/extract` 重複抓取）。
- 成功回傳格式：
```json
{
  "ok": true,
  "url": "https://example.com/final-url",
  "title": "文章標題",
  "siteName": "網站名稱",
  "byline": "作者",
  "lang": "zh-TW",
  "blocks": [{ "type": "h|p|li|quote|pre", "text": "純文字內容" }],
  "wordCount": 1234,
  "summary": { "method": "meta|extractive", "text": "摘要文字", "sentences": ["句子1", "句子2", "句子3"] },
  "fetchedAt": "2026-12-10T08:00:00.000Z"
}
```

### A2. 站內開啟檢查與閱讀模式 API（`api/reader.js` 掛載 `/api/reader`）
- 免登入；同 IP 每分鐘限 20 次（`/check` 與 `/extract` 共用），超額回 `429`（`Retry-After: 60`）與 `{ "ok": false, "error": "請求次數過多，請一分鐘後再試" }`。
- 遭 `safe-fetch` 阻擋（內網、localhost、metadata、`::1`、非法協定、轉址到內網等）一律回 `403` 與統一訊息 `{ "ok": false, "error": "該網址不允許透過伺服器存取" }`。
- **`GET /api/reader/check?url=...`**：
  1. 影片官方嵌入（僅解析網址、不連線）：YouTube（`watch?v=`、`youtu.be/`、`shorts/`、`live/`，ID 限 `^[\w-]{11}$`，支援 `t=`/`start=` 轉 `start=`）→ `https://www.youtube-nocookie.com/embed/ID`；Bilibili（`bilibili.com/video/BV...`，支援 `?p=`）→ `https://player.bilibili.com/player.html?bvid=BV...&page=N&autoplay=0`；回傳 `mode: "video"`。
  2. 其他網址與 A1 共用快取抓一次，依最後一跳回應標頭判斷 `X-Frame-Options`（`DENY`/`SAMEORIGIN`/`ALLOW-FROM`）、所有 CSP `frame-ancestors`（含多標頭、逗號分隔多政策、分號分隔指令，比對 `*`／`https:`／由 `Host` 與協定組出的本站來源）與 `http:` 混合內容。可嵌入回 `mode: "embed"`。
  3. 不可嵌入時：A1 抽得到正文回 `mode: "reader"`，否則回 `mode: "external"`，均附中文 `reason`。
  - 回傳格式：
  ```json
  { "ok": true, "mode": "embed|video|reader|external", "embedUrl": "…", "reason": "…", "title": "…" }
  ```
- **`GET /api/reader/extract?url=...`**：直接回傳 A1 之結果（永不回傳原始 HTML）。

### A3. 書籤匯入 API（`api/sync.js` ＋ `api/bookmarks-import.js`）
- **`POST /api/bookmarks/import`**
  - 權限：`mode: "merge"` 需帶有效 `X-WL-Token`（未登入回 `401`）；`mode: "preview"` 免登入（訪客可用，不寫資料庫並回傳 `items`）。
  - 請求格式：
  ```json
  { "format": "auto|netscape-html|json", "content": "檔案內容字串", "mode": "preview|merge", "folderAsTag": true }
  ```
  - 上限與規則：`content` 上限 5MB（超額回 `413`）；單次最多 3,000 筆；帳號總書籤上限 10,000 筆；每筆網址須過 `assertUrlShape`（只驗形狀、不對外連線）；未提供分類時依網域判斷（youtube/bilibili → `video`、bgm.tv/bangumi → `anime`、其他 → `webpage`）；以正規化網址（去結尾 `/`、`#` 片段與 `utm_*` 參數）去重，重複者保留原資料只併入新標籤，新書籤放最前面。
  - 回傳格式：
  ```json
  {
    "ok": true,
    "added": 10,
    "updated": 2,
    "skipped": 1,
    "skippedReasons": [{ "url": "http://127.0.0.1/test", "reason": "不允許連線到本機或內網位址" }],
    "total": 50,
    "items": [ /* 僅 mode:'preview' 時回傳清理後清單 */ ]
  }
  ```

### A4. 規則一鍵匯入（`api/rules-catalog.js` 掛載 `/api/rules`）
- **`GET /api/rules/catalog`**（免登入，伺服器記憶體快取 6 小時）：
  - 回傳陣列：
  ```json
  [
    { "name": "age", "version": "1.5", "lastUpdate": "2026-01-01T00:00:00.000Z", "supported": true, "note": "" },
    { "name": "some_cf_site", "version": "1.0", "lastUpdate": "...", "supported": false, "note": "需要通過反爬蟲驗證，本站無法使用" }
  ]
  ```
- **`GET /api/rules/catalog/:name`**（免登入）：
  - `:name` 必須符合 `^[A-Za-z0-9_-]{1,40}$`（不符回 `400`）且存在於官方 `index.json`（不在名單回 `404`；`antiCrawlerEnabled: true` 回 `422`）。
  - 下載 `{name}.json` 經 `normalizeRule(raw, 'anime')` 驗證（驗證失敗回 `422` 與原因）；伺服器不保存規則。
  - 成功回傳格式：
  ```json
  {
    "rule": { "name": "...", "baseURL": "...", "searchURL": "...", "searchList": "...", "searchName": "...", "searchResult": "...", "chapterRoads": "...", "chapterResult": "..." },
    "source": { "repo": "https://github.com/Predidit/KazumiRules", "file": "age.json", "version": "1.5", "license": "MIT" }
  }
  ```

### A5. Bangumi 狀態回報與時間表快取（`api/sync.js`）
- **`GET /api/bangumi/status`**（免登入，5 秒逾時，記憶體快取 60 秒）：
  ```json
  { "ok": true, "state": "up|slow|down", "httpStatus": 200, "latencyMs": 420, "checkedAt": "2026-12-10T08:00:00.000Z" }
  ```
  - `slow`＝成功但 `latencyMs > 3000`；`down`＝逾時、連線錯誤、5xx 或無效回應。
- **`GET /api/bangumi/calendar`**（免登入，與 `status` 共用探測，成功時快取 6 小時）：
  - 成功或快取仍新鮮：`200` `{ "ok": true, "data": [ ... ], "cachedAt": "ISO", "stale": false }`
  - Bangumi 掛掉但有歷史成功快取：`200` `{ "ok": true, "data": [ ... ], "cachedAt": "ISO", "stale": true }`
  - 從未成功過且連線失敗：`503` `{ "ok": false, "error": "Bangumi 目前無法連線，且伺服器尚無快取資料" }`

### A6. 帳號資料新欄位與書籤欄位小修（`api/sync.js`、`api/db.js`）
- `GET /api/user/profile`、`POST /api/user/profile`、`POST /api/user/login`、`POST /api/user/register` 皆帶入：
  - `tourSeen`：整數 `0`～`1000`（預設 `0`），不合法回 `400`。
  - `studyPref`：`{ focusMin: 5–90 (25), shortMin: 1–30 (5), longMin: 5–60 (15), longEvery: 2–8 (4), noise: "off"|"white"|"pink"|"brown" ("off"), volume: 0–100 (40) }`，缺欄位自動補預設，任一欄位超範圍或型別錯誤回 `400`。
  - `POST /api/user/profile` 可單獨更新 `tourSeen` 或 `studyPref`，未傳入時維持原值（相容舊備份）。
- `POST /api/user/bookmarks`（整批與單筆模式）：改為保留 `lastVisited` 與 `updatedAt`（驗證為合法 ISO 8601 日期時間字串，否則設為 `null`）。

---

## 三、預期驗證方式與測試指令清單

請審查端啟動本機伺服器後依序執行下列檢查（建議在 `期末/` 目錄執行）：

### 1. 語法檢查
```bash
node --check server.js
node --check api/reader.js
node --check api/bookmarks-import.js
node --check api/rules-catalog.js
node --check api/sync.js
node --check api/db.js
```

### 2. A1 / A2 測試（啟動 `node server.js` 於 8090）
- **SSRF 防護（全部應回 HTTP `403` 與統一訊息，不洩漏內部資訊）**：
  - `curl -i "http://localhost:8090/api/reader/check?url=http%3A%2F%2F127.0.0.1%3A8090"`
  - `curl -i "http://localhost:8090/api/reader/check?url=http%3A%2F%2F169.254.169.254%2Flatest%2Fmeta-data%2F"`
  - `curl -i "http://localhost:8090/api/reader/check?url=http%3A%2F%2F%5B%3A%3A1%5D%3A8090"`
  - 轉址到內網測試（例如透過 `https://httpbin.org/redirect-to?url=http%3A%2F%2F127.0.0.1%3A8090` 或本機測試跳板）：預期回 `403`。
  - 同組網址測 `/api/reader/extract?url=...` 亦應全回 `403`。
- **影片官方嵌入（不發起對外連線，秒回 `mode: "video"`）**：
  - YouTube：`curl -s "http://localhost:8090/api/reader/check?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DdQw4w9WgXcQ%26t%3D1m30s"` → 預期 `embedUrl: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=90"`。
  - Bilibili：`curl -s "http://localhost:8090/api/reader/check?url=https%3A%2F%2Fwww.bilibili.com%2Fvideo%2FBV1xx411c7m9%3Fp%3D2"` → 預期 `embedUrl: "https://player.bilibili.com/player.html?bvid=BV1xx411c7m9&page=2&autoplay=0"`。
- **允許嵌入 vs 拒絕嵌入 vs 閱讀模式**：
  - 允許嵌入網站（例如 `https://example.com`）：預期 `mode: "embed"`。
  - `X-Frame-Options: DENY` 網站（例如 `https://github.com` 或含長文的技術部落格）：有足夠正文回 `mode: "reader"`，無正文回 `mode: "external"`。
  - 閱讀模式正文抽取：`curl -s "http://localhost:8090/api/reader/extract?url=https%3A%2F%2Fzh.wikipedia.org%2Fwiki%2FNode.js"` → 確認 `ok: true`、`blocks` 皆純文字無 HTML 標籤、`summary.method` 為 `meta` 或 `extractive`、`summary.sentences` 有值、`summary.text.length <= 300`。
  - 非 HTML 資源（例如圖片或 JSON URL）：預期 `/extract` 回 `{ ok: false, reason: "not-html" }`、`/check` 回 `mode: "external"`。
- **速率限制**：連續請求 `/api/reader/check`（可用 YouTube 網址避免外連）21 次，第 21 次應回 HTTP `429` 與 `Retry-After: 60`。

### 3. A3 書籤匯入測試
- 準備一份 Chrome 匯出格式之 Netscape HTML（內含「書籤列」根資料夾、自訂子資料夾「前端筆記」、含 `ADD_DATE`、含 `utm_source` 追蹤參數的重複網址、以及一筆內網 `http://127.0.0.1` 測試項目）：
  - 未帶 token 送 `POST /api/bookmarks/import` 且 `mode: "preview"` → 應回 `200`，含 `items`、略過「書籤列」只保留「前端筆記」為標籤、內網網址出現在 `skippedReasons`、`ADD_DATE` 轉成 `createdAt`。
  - 未帶 token 送 `mode: "merge"` → 應回 `401`。
  - 登入取得 token 後送 `mode: "merge"` → 應寫入 NeDB；再以相同內容帶不同子資料夾匯入一次 → 原書籤標題／備註不變，僅新標籤被併入（`updated` 增加），新書籤排在陣列最前面。
  - 送本站匯出之 JSON 陣列與 `{ bookmarks: [...] }` 皆可正確匯入。

### 4. A4 KazumiRules 目錄與匯入測試
- `curl -s "http://localhost:8090/api/rules/catalog"` → 應回傳規則陣列（約 90 條），含 `antiCrawlerEnabled: true` 者標示 `supported: false` 與指定中文 `note`。
- `curl -s "http://localhost:8090/api/rules/catalog/<合法名稱>"` → 應回傳 `{ rule, source: { repo, file, version, license: "MIT" } }`。
- `curl -i "http://localhost:8090/api/rules/catalog/..%2FREADME"` → 應回 `400`。
- `curl -i "http://localhost:8090/api/rules/catalog/nonexistent_rule_xyz"` → 應回 `404`。

### 5. A5 Bangumi 狀態與時間表快取測試
- `curl -s "http://localhost:8090/api/bangumi/status"` → 應回 `{ ok: true, state: "up"|"slow"|"down", httpStatus, latencyMs, checkedAt }`；60 秒內再次呼叫應回傳相同 `checkedAt`（命中快取）。
- `curl -s "http://localhost:8090/api/bangumi/calendar"` → 應回 `{ ok: true, data: [...], cachedAt, stale: false }`；若離線或模擬 Bangumi 失效，有舊快取應回 `200` 且 `stale: true`，無快取應回 `503` `{ ok: false }`。

### 6. A6 帳號新欄位與書籤欄位小修測試
- 註冊新帳號或登入既有帳號，確認回應之 `user` 及 `GET /api/user/profile` 均含 `tourSeen: 0` 與預設 `studyPref`。
- `POST /api/user/profile` 單獨送 `{ "tourSeen": 1 }` → 成功且 `studyPref` 維持原值；送 `{ "tourSeen": 1001 }` 或 `{ "tourSeen": -1 }` 或 `{ "tourSeen": 1.5 }` → 回 `400`。
- `POST /api/user/profile` 單獨送 `{ "studyPref": { "focusMin": 50, "noise": "pink" } }` → 成功且缺的欄位自動補齊預設值；送 `{ "studyPref": { "focusMin": 999 } }` 或 `{ "studyPref": { "noise": "rain" } }` → 回 `400`。
- `POST /api/user/profile` 送舊備份格式（不含 `tourSeen` 與 `studyPref`）→ 回 `200` 不報錯，原有 `tourSeen`／`studyPref` 不被覆蓋。
- `POST /api/user/bookmarks` 整批送入含合法 `lastVisited`、`updatedAt` 與非法字串（如 `"not-a-date"`、`"2026-02-30T00:00:00Z"`）的書籤，再 `GET /api/user/bookmarks` 確認合法者保留、非法者轉成 `null`。

---

## 四、沒做、須協調或不確定的地方

### 1. A6 第 2 點「完整帳號備份／還原」的前端打包端（需由 B 線處理）
- 後端 `GET /api/user/profile` 已回傳 `tourSeen` 與 `studyPref`，`POST /api/user/profile` 也已支援可選更新且舊備份缺少這兩欄時不報錯。
- 但完整備份打包與還原的程式位在 `js/app.js`（`exportFullBackup` 約第 3038–3051 行、`handleImportFullBackup` 約第 3128–3140 行），屬於禁止修改的前端目錄，依規格「不可越界、停下來在回報裡說明」未動 `js/app.js`。**需請 B 線（Claude）在 `js/app.js` 補上 `tourSeen` 與 `studyPref` 的匯出與還原邏輯（舊備份沒有時不送）。**

### 2. A6 第 3 點要求列出之「`POST /api/user/bookmarks` 其他被丟掉的書籤欄位」（依指示僅列出、未修改）
檢視 `api/sync.js`、`js/app.js` 與 `docs/rebuild-spec.md` 第 4 節，除本次已修正的 `lastVisited` 與 `updatedAt` 外，目前 `POST /api/user/bookmarks` 整批清理時仍會丟棄或更名以下欄位：
1. **`favicon`**：列於 `docs/rebuild-spec.md` 第 4 節 `bookmarks.db` 欄位清單，但後端從未儲存（前端目前於渲染時以網址 hostname 動態向 Google S2 favicon 取得）。
2. **`description`（與 `desc` 對應）**：`docs/rebuild-spec.md` 第 4 節寫 `description`，後端接收 `b.desc || b.description` 後統一存成 `desc`，原本的 `description` 鍵名不會保留（實際 `js/app.js` 讀寫皆使用 `desc`）。
3. **`coverUrl`（與 `cover` 對應）**：後端接收 `b.cover || b.coverUrl` 後統一存成 `cover`，原本的 `coverUrl` 鍵名不會保留。
4. **`bangumiSubjectId`**：`js/app.js` 第 138 行 `bgmBoundSubjectId(b)` 會優先讀取 `b.bangumiSubjectId`，但 `POST /api/user/bookmarks` 整批模式未保留此欄（若書籤網址不是 `bgm.tv/subject/ID` 而是手動綁定條目 ID，登入者重整後綁定會消失）。
5. **`bangumiStatus`**：`js/app.js` 第 120 行註解提及此欄位（Bangumi 收藏狀態代碼 1～5），若前端寫入於書籤物件上，整批模式未保留（現況靠 `bgmStatusFromTags` 從標籤推斷）。

### 3. A3 第 4 點預設分類 `'webpage'` 與既有前端 `'web'` 之相容性提醒
- `docs/phase1-spec.md` A3 第 4 點明確規定：「分類沒給時依網域簡單判斷（youtube/bilibili → `video`、bgm.tv/bangumi → `anime`、其他 `webpage`）」，目前 `api/bookmarks-import.js` 已嚴格照規格回傳 `'webpage'`。
- 但查閱 `js/app.js` 第 1126 行，現有前端的 `BOOKMARK_CATEGORIES` 為 `["anime", "manga", "video", "web", "other", "note"]`，不含 `'webpage'`（`api/sync.js` 原本預設也是 `'web'`）。若直接把 `'webpage'` 交給現有前端 `getBookmarkCategory()`，會因為不在清單內而改依網址猜測或歸入 `'other'`。建議審查時確認：要在後端改成 `'web'`，或由 B 線在前端 `LEGACY_CATEGORY_MAP` 補上 `webpage: "web"`。

### 4. 其他實作細節備註（供審查確認）
- **A1 `wordCount` 計算方式**：目前以所有純文字 `blocks` 去掉空白後的字元總數計算 `wordCount` 並比對 200 字門檻（中英文皆適用且與「300 字摘要」「100,000 字上限」單位一致）。
- **A2 `http:` 網頁判定**：一律將 `http:` 頁面視為不可嵌入（即使本機 8090 透過 HTTP 開啟亦同），讓本機展示與正式 HTTPS 環境的行為一致，避免上線後才被瀏覽器混合內容機制擋掉。
- **A3 重複網址且無新標籤時的計數**：若匯入項目的正規化網址已存在於帳號書籤中，且「有新標籤被併入」時計入 `updated`；若「完全沒有新標籤可併入」（或同份匯入檔內重複出現）時計入 `skipped` 並於 `skippedReasons` 註明原因，使 `added + updated + skipped` 恆等於匯入項目總數。
- **A4 `lastUpdate` 正規化**：若 `Predidit/KazumiRules` 的 `index.json` 中 `lastUpdate` 為 Unix 秒或毫秒數字，會轉為 ISO 8601 字串方便前端統一顯示；若原本即為字串則原樣保留。
- **未執行實機驗證**：因環境規則限制不可執行 shell 指令，上述第 三 節驗證指令尚未實際執行，請審查端代為執行 `node --check` 與實測。

---

## 五、審查修正（第 1 輪）

依 Claude 審查意見完成以下 5 項修正（未更動 `api/safe-fetch.js`，亦未執行 shell 或 `git commit`）：

1. **`api/reader.js` 移除 CORS 標頭與 `OPTIONS` 處理（限本站同源使用）**：
   - `sendJson()` 移除 `Access-Control-Allow-Origin`、`Access-Control-Allow-Methods`、`Access-Control-Allow-Headers` 三個標頭，避免外部網站將本站當成抓網頁代理。
   - `handleReaderRoute()` 移除 `OPTIONS` 預檢分支，並將 `405` 回應之 `Allow` 標頭改為 `GET`（因此 `OPTIONS` 請求會落入非 `GET` 檢查而回 `405`）。
2. **`api/reader.js` 區分目標網站 4xx／5xx HTTP 錯誤**：
   - `fetchAndAnalyzePage()` 在目標回應 `status >= 400` 時，將 `article` 改回傳 `{ ok: false, reason: 'http-error', status }`（不再回 `no-article`），`/api/reader/extract` 會原樣回傳給前端；`/api/reader/check` 維持原本回傳 `mode: 'external'` 與錯誤狀態說明之行為。
   - 同步更新 `extractArticle(url)` 之 JSDoc 註解。
3. **`api/bookmarks-import.js` 分類對齊前端實際 6 類白名單**：
   - 依前端實際分類 id `["anime", "manga", "video", "web", "other", "note"]` 新增 `VALID_CATEGORIES` 與 `CATEGORY_ALIAS_MAP`（`'webpage' → 'web'`、`'resource' → 'other'`）。
   - `inferCategoryFromUrl()` 預設回傳值由 `'webpage'` 改為 `'web'`。
   - 新增 `normalizeImportCategory(rawCategory, urlStr)`：匯入資料自帶分類在 6 類內則沿用（小寫正規化）；`'webpage'` 轉 `'web'`、`'resource'` 轉 `'other'`；缺漏或其他未知值皆退回 `inferCategoryFromUrl()` 依網址推斷。
   - （此項同步解決第四節第 3 點原列之 `'webpage'` 與 `'web'` 相容性待確認問題。）
4. **`api/bookmarks-import.js` 放寬匯入網址驗證，允許 localhost 與內網位址**：
   - 移除對 `api/safe-fetch.js` 之 `assertUrlShape` 依賴（未修改 `api/safe-fetch.js`），改以本檔內建 `assertImportUrl(urlStr)` 檢查「`new URL` 可解析、協定為 `http:` 或 `https:`、不含帳號密碼」。
   - 因匯入不會對外連線，不再阻擋 `localhost`、私網 IP 或開發用內網網址（原第三節 A3 測試案例請改以 `javascript:`、`file://` 或含帳密網址驗證略過行為，並確認 `http://localhost:8090` 可正常匯入）。
5. **`docs/rebuild-spec.md` 更新書籤分類與 A3 規格描述**：
   - 第 4 節 `bookmarks.db` 之 `category` 清單更新為 `web / video / anime / manga / other / note`。
   - 第 5 節 `POST /api/bookmarks/import`（A3）補充說明網址驗證規則與分類正規化至 6 類、預設為 `web`。
