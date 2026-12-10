# 階段 3 規格

> 日期：2026-12-10｜依據：`docs/phase0-spec.md` 文末「後續階段」表第 3 列，以及第二～六輪決議。
> 狀態：**第 2 節 Q1～Q12 已決議（2026-12-10，使用者：「都照建議做」），全部採「建議」欄的做法**。3A 的實作規格見第 4 節；3B～3D 的實作規格在各子階段開工時（新對話）補寫，若遇到本檔沒寫到的細節，先問使用者再寫進來。
> 階段 3 不做：Web Push／Service Worker（階段 4）、部署 Render（階段 5）、階段 6 待修清單。

---

## 1. 已決議（摘自 phase0-spec，不再重問）

| 項目 | 已決議內容 | 出處 |
|---|---|---|
| 內容包 | 獨立集合 `packs.db`（`id`、`owner`、`name`、`description`、`visibility`、`system`、`items[]`、`shareCode`、`updatedAt`、`version`）；項目存快照；每包上限 200 筆；可勾選書架項目建包；有版本號的 JSON 匯入／匯出；匯入別人的包＝複製一份；公開包只能用分享連結進入（不做廣場） | 第三輪 |
| 預設包 | 設定檔 `api/pack-defaults.js`，每次啟動寫入／更新資料庫；先放 W3Schools（只放連結）；`system: true`，使用者預設關閉；僅 `OWNER_USER` 的後台編輯頁＋「匯出成預設檔」；介面註明 Render 重啟會被設定檔覆蓋 | 第二、四輪 |
| 學習站 | 「內容包」瀏覽器，Vue 前端只透過 API 讀寫，權限由後端判斷 | 第二、三輪 |
| AI 摘要 | `AI_PROVIDERS` 環境變數控制供應商；分 OpenAI 相容與原生（Claude Messages、Gemini）兩類；使用者自帶 key，AES-GCM 加密存伺服器（主金鑰來自環境變數）；備份與 `publicUser()` 不含 key；Ollama baseURL 只能由環境變數設定且僅限 `OWNER_USER`；閱覽檯手動產生、存在書籤上（含模型、時間）、可重新產生；只限登入帳號 | 第二、五輪 |
| 公開書架 | 唯讀、預設全不公開；類別總開關＋單項覆寫；不可猜的隨機代碼，可隨時撤銷；不做討論串與聊天 | 第一、二輪 |
| 積讀書塔 | three.js 3D 書本疊成塔，點書翻開顯示名稱；資料來源是「稍後閱讀」標記 | 第一輪 |
| 動畫盒 | 「想看」的動畫依播出年份每年一個盒子，≥2010 BD 盒、<2010 DVD 盒；點盒子打開看作品名；資料來自 Bangumi 收藏狀態，掛掉時顯示失效提示 | 第一輪 |
| 抽書開書＋閱覽檯改版 | three.js 抽出、轉正、翻開，書頁內容用 HTML 疊上；閱覽檯選中書顯示摘要（非 AI＋AI 按鈕）、沒選書顯示最近閱覽；2D 備援；Claude 做 3D，agy 做閱覽檯改版 | 第六輪 |
| three.js 共同要求 | 本地 `js/vendor/`、用到才載入、canvas 貼圖支援中日文、分頁隱藏暫停、無 WebGL 或減少動態時改 2D、必須有鍵盤與 2D 清單替代 | 第一、六輪 |

---

## 2. 已決議問題（2026-12-10：Q1～Q12 全採「建議」）

| # | 問題 | 建議 | 另一個選項 |
|---|---|---|---|
| Q1 | 階段 3 範圍很大，要不要拆成子階段、每個子階段開一個新對話？ | 拆成 4 個子階段依序做：**3A** 資料基礎（稍後閱讀、主題書架、內容包＋預設包、公開書架後端）→ **3B** AI 摘要＋閱覽檯改版 → **3C** three.js（抽書開書、積讀書塔、動畫盒）→ **3D** Vue 學習站、主題書架／公開書架頁面與後台 | 照原表一次做完 A 線＋B 線 |
| Q2 | 「主題書架」用什麼資料結構？（第二輪說和內容包共用，第三輪又決定內容包存快照，兩者衝突） | 主題書架是**書籤上的欄位** `shelves: string[]`（可屬於多個，即時、不複製），書架清單（名稱、圖示、排序）存在帳號資料；內容包維持快照。另做「把主題書架匯出成內容包」一鍵轉換，兩邊因此能共用匯出格式 | 主題書架也存進 `packs.db`（項目變成快照，改書籤標題不會同步） |
| Q3 | 「稍後閱讀」怎麼標記？ | 書籤加 `readLater: boolean`＋`readLaterAt`；書籤操作列與閱覽檯各一個「稍後閱讀」切換鈕；點開閱讀後**不自動取消**，要手動按「讀完了」 | 開過一次就自動移出稍後閱讀 |
| Q4 | 公開書架以什麼為單位公開？ | 每個帳號一個公開書架頁：類別總開關（web／video／anime／manga／other；`note` 永遠不公開）＋單項覆寫 `publicOverride: 'show'｜'hide'｜null`；連結 `shelf.html?c=<24 字元隨機碼>`，可重新產生（舊連結立即失效）；頁面 `noindex`、同 IP 每分鐘限流 | 以「主題書架」為單位，每個主題書架各自一條公開連結 |
| Q5 | AI 摘要第一批要接哪些供應商、模型怎麼選？ | 第一批：Gemini、OpenAI、Claude、OpenCode Go（OpenAI 相容）、Ollama（僅 `OWNER_USER`）；每個供應商給 2～3 個預設模型名，也可自己輸入；摘要固定繁體中文、約 150～250 字＋3 個重點；輸入用階段 1 正文抽取結果，最多 12,000 字 | 只接 Gemini 一家，其他之後再加 |
| Q6 | AI 主金鑰環境變數名稱與沒設定時的行為？ | `AI_KEY_SECRET`（32 bytes 的 base64）；沒設定就把 AI 摘要整個停用，介面顯示「站長尚未開啟 AI 摘要」，不退回明文存 key | 沒設定時自動產生一把存在 `data/`（Render 重啟會遺失，所有 key 失效） |
| Q7 | 學習站放哪裡？ | 新頁面 `learn.html`（導覽列加「學習站」，SPA 換頁），用已有的 `js/vendor/vue.global.prod.js`；左側：預設包（預設關閉，按開關啟用）／我的包／匯入的包，右側：包內項目卡片，點了用站內開啟面板 | 放在主頁的一個版面區塊 |
| Q8 | W3Schools 預設包放哪些連結？ | HTML、CSS、JavaScript、Vue、Node.js、SQL、Python、Git、JSON、正規表示式等教學首頁共 10～15 筆（只放網址與標題，不複製內容） | 由使用者給清單 |
| Q9 | 積讀書塔的細節？ | 放在主頁新的版面區塊入口（按鈕「積讀書塔」開全螢幕面板）；最多疊 30 本（超過顯示「還有 N 本」與 2D 清單）；可拖曳旋轉視角；點書本翻開顯示名稱＋「開啟」「讀完了（移出稍後閱讀）」；書皮顏色沿用書架書脊配色 | 直接把書塔畫在主頁區塊裡（常駐 3D，較耗效能） |
| Q10 | 動畫 BD／DVD 盒的細節？ | 放在 ACG 頁的新分頁「動畫盒」；資料用使用者已連結的 Bangumi token 讀「想看」收藏，伺服器快取 1 小時；每年一個盒子排成一列（可左右捲動），點盒子掀蓋列出該年作品，點作品開既有的 ACG 搜尋；沒連結 Bangumi 時顯示「先到 ACG 專區連結 Bangumi」 | 也納入「在看」「看過」，用顏色區分 |
| Q11 | 抽書開書的動畫長度與 three.js 版本？ | 抽出＋轉正＋翻開合計約 900ms（減少動態時直接顯示 2D）；three.js 用固定版本的 `three.module.min.js` 放 `js/vendor/`，授權寫進 `js/vendor/LICENSES` | 動畫放慢到約 1.5 秒 |
| Q12 | 分工方式？ | 每個子階段：agy 做後端 API＋資料（例如 3A 的 `api/packs.js`、`api/shelves.js`），Claude 開另一個分支做前端（例如 3C 的 three.js），兩邊不碰同一批檔案；agy 交付後由 Claude 測試、審查、合併 | 每個子階段全部交給 agy，Claude 只審查 |

---

## 3. 子階段與分工總覽

每個子階段開一個新對話做；agy 與 Claude 各開一個分支，**不碰同一批檔案**（下表「負責檔案」以外的檔案不要改），完成後由 Claude 審查、測試、合併。所有子階段沿用 `docs/phase2-spec.md` 第 0 節的共同規則（繁中、NeDB、不寫死個人資料、對外請求走 `safe-fetch.js`、不改 `main`、不 push、不 `docker compose down -v`）。

| 子階段 | agy 分支與負責檔案 | Claude 分支與負責檔案 |
|---|---|---|
| **3A 資料基礎** | `agy/phase3a-packs`：新增 `api/packs.js`、`api/pack-defaults.js`；修改 `api/db.js`（新增 `packsDb`）、`server.js`（掛路由、啟動時同步預設包） | `claude/phase3a-bookmark-fields`：`api/bookmarks-import.js`（書籤欄位）、`api/sync.js`（帳號欄位、公開書架設定、刪帳號時呼叫 `deleteUserPacks`）、新增 `api/public-shelf.js`、`js/app.js`（稍後閱讀切換、備份納入內容包）；合併時由 Claude 在 `server.js` 補一行公開書架路由 |
| **3B AI 摘要＋閱覽檯改版** | 閱覽檯改版（摘要區塊、最近閱覽；第六輪） | AI 供應商後端（`api/ai.js`、金鑰加密）與 AI 摘要按鈕 |
| **3C three.js** | — | 抽書開書＋2D 備援、積讀書塔、動畫盒（agy 視情況分擔動畫盒的 Bangumi 資料 API） |
| **3D Vue 學習站與頁面** | 預設包後台頁（`OWNER_USER`） | `learn.html`（Vue 內容包瀏覽器）、主題書架介面、公開書架頁 `shelf.html` |

---

## 4. 3A 實作規格：資料基礎

### 4.1 agy：內容包後端（`agy/phase3a-packs`）

**資料（`api/db.js` 新增 `packsDb` → `data/packs.db`）**：同一集合用 `type` 分兩種文件，比照 `games.db`：

1. `type: 'pack'`：
   ```json
   {
     "type": "pack", "id": "pk_xxxxxxxxxxxx", "owner": "username 或 system",
     "name": "1–60 字", "description": "0–300 字",
     "visibility": "private|public", "system": false,
     "items": [
       { "id": "pi_xxxxxx", "kind": "link|anime|manga|novel", "title": "1–200 字",
         "url": "https://...", "source": "", "sourceId": "", "cover": "" }
     ],
     "shareCode": null, "origin": null,
     "version": 1, "createdAt": "ISO", "updatedAt": "ISO"
   }
   ```
   - `items` 上限 **200**；`url` 一律經 `assertUrlShape`（`link` 類必填，其他類可空）；`cover` 只收 http/https 或空字串；`source`／`sourceId` 各 ≤ 80 字；所有文字欄位去掉控制字元。
   - 每個帳號最多 **50** 個自己的包。`version` 每次儲存 +1。
   - `shareCode`：只有 `visibility: 'public'` 時才有，`crypto.randomBytes(18).toString('base64url')`（24 字元）；改回 `private` 就清成 `null`（舊連結立即失效）；可重新產生。
   - `origin`：匯入別人的包時記 `{ name, importedAt }`（不記對方帳號）。
2. `type: 'prefs'`：`{ type: 'prefs', owner, enabledSystem: ['sys_w3schools', ...], updatedAt }`，記錄使用者開啟了哪些預設包（預設全關）。
3. 索引：`id` 唯一；`owner` 一般索引；`shareCode` 唯一＋`sparse: true`。

**預設包（`api/pack-defaults.js`）**：比照 `api/game-defaults.js`，匯出 `[{ id: 'sys_w3schools', version: 1, name: 'W3Schools 教學', description, items }]`。`items` 放 W3Schools 的 HTML、CSS、JavaScript、Vue、Node.js、SQL、Python、Git、JSON、正規表示式等教學首頁 10～15 筆（只放標題＋網址，`kind: 'link'`，網址要實際存在的 `https://www.w3schools.com/...`）。`server.js` 啟動時呼叫 `syncSystemPacks()`：資料庫沒有該 id、或資料庫 `version` 小於設定檔，就用設定檔覆寫（`owner: 'system'`、`system: true`、`visibility: 'public'`、`shareCode: null`）。

**API（`api/packs.js`，`server.js` 的 `API_ROUTES` 加 `[['/api/packs'], handlePacksRoute]`）**：身分一律用 `getSessionUser(req)`（`X-WL-Token`），不信任 body／query 的使用者名稱。

| 路由 | 權限 | 用途 |
|---|---|---|
| `GET /api/packs` | 訪客可 | 回 `{ ok, system: [包＋enabled], mine: [...] }`；訪客只回 `system`（`enabled` 一律 `false`，`mine: []`） |
| `POST /api/packs` | 登入 | 新增（無 `id`）或修改自己的包（帶 `id`；不是自己的回 404）；不能改 `system` 包 |
| `DELETE /api/packs/:id` | 登入 | 刪除自己的包 |
| `POST /api/packs/:id/share` | 登入 | `{ public: true｜false, regenerate?: true }` → 回 `{ ok, visibility, shareCode }` |
| `GET /api/packs/shared/:code` | 免登入 | 用分享碼讀公開包（`:code` 限 `^[A-Za-z0-9_-]{24}$`）；只回 `name`、`description`、`items`、`version`、`updatedAt`，**不回 owner**；同 IP 每分鐘最多 30 次（超過 429），作法比照 `api/reader.js` 的限流 |
| `POST /api/packs/import` | 登入 | `{ code }`（複製公開包）或 `{ json }`（匯入檔，body ≤ 512KB）→ 存成自己的新 `private` 包並回傳；超過 50 包回 400 |
| `GET /api/packs/:id/export` | 登入 | 匯出自己的包或已開啟的預設包：`{ format: 'web-library-pack', version: 1, pack: { name, description, items } }` |
| `POST /api/packs/system-prefs` | 登入 | `{ enabled: [id...] }`，只收存在的系統包 id |
| `GET /api/packs/admin/system`、`POST /api/packs/admin/system` | 僅 `OWNER_USER` | 讀／改資料庫裡的預設包（改了 `version` +1）；判斷方式照 `api/docker.js`：`OWNER_USER` 沒設定時一律 403 |
| `GET /api/packs/admin/export-defaults` | 僅 `OWNER_USER` | 回傳可直接覆蓋 `api/pack-defaults.js` 的檔案文字（`text/plain`），輸出前先驗證每個包的格式 |

- 匯入 JSON 驗證：`format === 'web-library-pack'`、`version === 1`、`pack.items` 為陣列；逐筆用與 `POST /api/packs` 相同的清理函式，不合法的項目略過並回報略過筆數。
- 另外匯出 `deleteUserPacks(user)`（刪該帳號所有 `pack` 與 `prefs` 文件），由 Claude 在 `api/sync.js` 刪帳號時呼叫。**agy 不要改 `api/sync.js`、`js/` 底下任何檔案。**
- 錯誤一律回 `{ ok: false, error: '繁中訊息' }`；`UnsafeUrlError` 回 403。

**agy 自測（只用讀寫檔工具，不執行 shell；Claude 之後負責跑）**：在交付說明中列出修改檔案與測試方式。Claude 驗收項目：`node --check`、訪客／未登入權限、他人包回 404、上限（200 項、50 包）、內網網址被擋、分享碼開關與重新產生後舊碼 404、限流 429、匯入匯出往返、預設包啟動同步（改設定檔 version 後重啟會更新）、`OWNER_USER` 未設定時後台 403、刪帳號清乾淨。

### 4.2 Claude：書籤欄位與公開書架（`claude/phase3a-bookmark-fields`）

1. **書籤新欄位**（`api/bookmarks-import.js` 的 `sanitizeBookmarkItem` 白名單要加，不然儲存時會被丟掉）：
   - `readLater: boolean`（預設 `false`）、`readLaterAt: ISO｜null`
   - `shelves: string[]`（主題書架 id，格式 `^shf_[a-z0-9]{6,20}$`，每筆最多 10 個，去重）
   - `publicOverride: 'show'｜'hide'｜null`
   - 單筆模式（篡改猴快速收藏）更新已存在的網址時，**沒帶的新欄位要保留原值**（現在是 `{...prev, ...newBm}`，會把 `readLater` 等蓋回預設值）。
2. **帳號新欄位**（`api/sync.js`，`publicUser()` 一併回傳，個人資料 API 可讀寫並驗證）：
   - `themeShelves: [{ id, name 1–30 字, icon（白名單）, order }]`，最多 30 個。
   - `publicShelf: { enabled: false, code: null, categories: { web, video, anime, manga, other } }`（皆預設 `false`；`note` 類永遠不公開）。
3. **公開書架 API**：
   - `POST /api/user/public-shelf`（登入）：`{ enabled?, categories?, regenerate? }`；第一次開啟或 `regenerate` 時產生 24 字元隨機碼，舊碼立即失效。
   - `GET /api/public-shelf/:code`（新增 `api/public-shelf.js`，免登入）：`enabled` 為真才回；項目＝`(categories[分類] 為真且 publicOverride !== 'hide') 或 publicOverride === 'show'`，排除 `note`；只回 `title`、`url`、`cover`、`category`、`tags`、暱稱（不回帳號名稱）與更新時間；最多 500 筆；同 IP 每分鐘 30 次。
4. **前端（3A 只做最小部分）**：書籤操作列（`buildBookmarkActionsHtml`）加「稍後閱讀」切換鈕（再按一次＝「讀完了」，清掉 `readLater`），訪客存 sessionStorage 照舊；完整帳號備份／還原加入自己的內容包（`/api/packs` 的 `mine`，還原時逐包 `POST /api/packs/import { json }`，舊備份沒有此欄不報錯）。主題書架、公開書架頁面與學習站介面在 3D 做。
5. 合併 agy 分支後：`server.js` 加公開書架路由、`/api/user/delete` 呼叫 `deleteUserPacks`；`api/sync.js` 的保留帳號名稱 `GUEST_NAMES` 加入 `system`（系統預設包的 owner 是 `system`，避免一般帳號撞名；2026-12-10 使用者決議）；更新 `docs/rebuild-spec.md`（第 3、4、5、6、7 節）。
6. **實作時補定的細節**（2026-12-10，使用者：「照這樣定案」）：
   - 公開書架的暱稱沒填、或與帳號名稱相同（不分大小寫）時，一律顯示「匿名書架」，避免洩漏帳號。
   - 關閉公開後再開啟沿用原代碼；要讓舊連結失效須按「重新產生」（與內容包「改回私人就清掉代碼」不同）。
   - 個人資料 API 的 `publicShelf` 只收 `enabled`、`categories`，代碼一律由伺服器產生；完整備份不存代碼，還原時若為開啟狀態會產生新代碼。
   - 還原完整備份時，內容包是「另外新增」成新的私人包，不取代現有的包（同一份備份還原兩次會重複；確認視窗會註明）。
   - 主題書架圖示白名單 16 個：`bi-bookshelf`（預設）、`bi-bookmark-star`、`bi-book`、`bi-journal-text`、`bi-stars`、`bi-heart`、`bi-lightning`、`bi-collection-play`、`bi-tv`、`bi-globe2`、`bi-code-slash`、`bi-music-note-beamed`、`bi-controller`、`bi-palette`、`bi-mortarboard`、`bi-folder2`。
   - 公開書架的封面除 http/https 網址外，也接受本站截圖路徑 `/api/bookmarks/screenshot/<32 位 hex>.(jpg|png|webp)`（該路徑本來就免登入可讀）；其他值清成空字串。
