# 階段 3B 交付說明（agy：`agy/phase3b-desk` 閱覽檯改版）

> 日期：2026-12-10  
> 依據：`docs/phase3-spec.md` 第 5 節（5.1 介面約定與檔案所有權、5.2 agy 實作規格、5.5 Q15／Q16 決議）  
> 備註：依規範全程僅使用讀寫檔工具，未執行任何 shell 指令；亦未更動 Claude 負責之檔案（`js/app.js`、`index.html`、`css/style.css`、`api/*`）。

---

## 1. 修改與新增檔案清單

| 動作 | 檔案路徑 | 說明 |
|---|---|---|
| 新增 | `js/reading-desk.js` | 實作 `window.ReadingDesk`（`renderSummary`、`renderRecent`），負責閱覽檯非 AI 內容摘要、AI 插槽掛載點與「最近閱覽」清單。 |
| 新增 | `css/reading-desk.css` | 閱覽檯摘要區塊與最近閱覽清單樣式；所有選擇器皆以 `.reading-desk` 開頭、僅使用既有主題 CSS 變數、支援四色系 × 淺深色與 `prefers-reduced-motion`。 |
| 修改 | `js/continue-reading.js` | 書籤類最近閱覽項目新增 `bookmarkId: b.id`；`render()` 結束時若閱覽檯空著（`#deskRecent` 存在且未帶 `.reading-desk.has-book`）同步呼叫 `window.ReadingDesk.renderRecent(deskRecent)`。 |
| 新增 | `docs/phase3b-agy-report.md` | 本交付說明文件。 |

---

## 2. 各函式職責說明

### 2.1 `js/reading-desk.js`（掛載於 `window.ReadingDesk`）

#### 對外公開介面
- **`ReadingDesk.renderSummary(el, item)`**
  - 供 `js/app.js` 的 `renderReadingDesk()` 在選中書籤時呼叫（`el` 為 `#deskSummary`）。
  - **同步繪製**：立即寫入 `el.dataset.bookmarkId` 與 `el.dataset.summaryUrl`，建立標題列（「內容摘要」＋「自動擷取，非 AI 產生」）、`.desk-summary-body` 與底部的 `<div class="desk-ai-slot"></div>`，並在結束前同步呼叫 `window.AiSummary && window.AiSummary.mount(aiSlot, item)`（不寫任何 AI 按鈕邏輯）。
  - **分類與網址分流**：
    - `note` 類：不打 API，顯示「筆記本身就是內容」，保留 AI 插槽。
    - 非 `http://`／`https://` 網址：不打 API，顯示「這本書沒有網址，無法擷取摘要」，保留 AI 插槽。
    - 其餘有效網址：優先命中本頁 LRU 快取（`summaryCache`）直接同步繪製；若為同一本書原地重畫（`renderBookmarks` `keepFocus`）且正處於錯誤狀態，保留錯誤訊息與 `id="deskSummaryRetry"` 讓焦點可正確還原；若同一網址請求中則共用進行中的 Promise 不重複發送；否則先顯示載入中骨架並排程 500ms 防抖後呼叫 `GET /api/reader/extract?url=...`（依 Q15）。
  - **防覆蓋與隔離更新**：非同步回應只更新 `.desk-summary-body`（不觸碰 `.desk-ai-slot`），且寫入前先驗證 `el.isConnected`、`el.dataset.bookmarkId`、`el.dataset.summaryUrl` 與單調序號 `_deskRenderSeq`。
- **`ReadingDesk.renderRecent(el)`**
  - 供 `js/app.js` 在沒選書時呼叫，亦由 `js/continue-reading.js` 在閱覽檯空著時觸發更新（`el` 為 `#deskRecent`）。
  - 清除任何尚未送出的 500ms 摘要防抖排程與暫時錯誤狀態。
  - 向 `window.getRecentReading(8)` 取最多 8 筆紀錄（依 Q16，含書籤、漫畫、小說、動畫、影片）。
  - 無資料時清空 `el` 並回傳 `false`（讓 `app.js` 顯示「閱覽檯空著」）；有資料時同步繪製標題列、`<ul>` 清單（每項一顆可 Tab 到達的 `<button>`，不做 roving tabindex）並回傳 `true`。
  - 點擊行為：書籤類呼叫 `window.openShelfBook(it.bookmarkId)` 放上閱覽檯（不站內開啟）；漫畫／小說／動畫／影片呼叫原本的 `it.open(btn)` 直接續看。

#### 內部輔助函式
- `createEl(tag, className, text)`：以 DOM API 建立節點，所有外部文字一律經由 `textContent` 寫入（全檔零 `innerHTML`）。
- `getCategory(item)`：優先共用 `window.getBookmarkCategory(item)`，不存在時退回 `item.category`。
- `isHttpUrl(url)` / `safeCoverSrc(cover)`：驗證網址為 `http(s)://`；封面僅允許 `http(s)://`（升級為 `https://`）或本站截圖路徑 `/api/bookmarks/screenshot/<32位hex>.(jpg|png|webp)`。
- `getCachedSummary(url)` / `setCachedSummary(url, entry)`：實作本頁有效、上限 100 筆的 `Map` LRU 快取。
- `clearPendingJob()`：取消尚未送出的 500ms 防抖計時器。
- `relTime(ms)`：格式化相對時間（「剛剛」「N 分鐘前」「N 小時前」「昨天」「N 天前」「M/D」）。
- `normalizeSummaryData(json)`：正規化 `/api/reader/extract` 回應，整理 `summary.text` 與最多 3 句非空 `summary.sentences`，並區分可快取與不可快取結果（`http-error` 不快取）。
- `requestExtract(url)`：呼叫 `/api/reader/extract`（20 秒逾時），透過 `inFlight` Map 合併同一網址的並行請求；依 HTTP 429／403／其他錯誤映射規格文案，錯誤結果皆不寫入 `summaryCache`。
- `isStillCurrent(el, bookmarkId, url, seq)`：非同步回應回寫前的四重一致性檢查。
- `ensureStatusEl(bodyEl)` / `clearBodyExceptStatus(bodyEl, statusEl)`：維護單一 `aria-live="polite"` 狀態節點，確保僅播報載入中／錯誤狀態而非整段長文。
- `paintLoading` / `paintNotice` / `paintError` / `paintSummaryContent`：分別繪製載入中骨架、純提示訊息、錯誤＋`#deskSummaryRetry` 重試鈕、以及摘要段落與重點 `<ul>`。
- `applyExtractOutcome` / `retrySummary`：套用非同步擷取結果與處理使用者手動點擊「重試」（手動重試立即發送，不再等 500ms）。

### 2.2 `js/continue-reading.js`

- **`getRecentReading(limit)`**：書籤類項目補上 `bookmarkId: b.id`，供閱覽檯最近閱覽點擊書籤時呼叫 `window.openShelfBook(bookmarkId)`。
- **`syncDeskRecent()`**（新增內部輔助函式）：檢查 `#deskRecent` 是否存在且不位於 `.reading-desk.has-book` 內，若是且 `window.ReadingDesk.renderRecent` 存在，即同步重畫最近閱覽清單。
- **`render()`**：於無紀錄早退分支與正常渲染結尾皆呼叫 `syncDeskRecent()`，確保新增或清空閱讀紀錄時，空著的閱覽檯可即時同步。

### 2.3 `css/reading-desk.css`

- 全檔所有選擇器均以 `.reading-desk` 開頭，不影響頁面其他區塊。
- 僅使用既有 CSS 變數（`--bg-surface`、`--bg-subtle`、`--bg-hover`、`--text-primary`、`--text-secondary`、`--text-tertiary`、`--border`、`--accent`、`--accent-contrast`），無寫死色碼。
- `.reading-desk .desk-ai-slot:empty` 隱藏空分隔線，避免 Claude 尚未掛載或停用 AI 時出現空白虛線。
- 過場動畫與載入骨架脈動皆置於 `@media (prefers-reduced-motion: no-preference)`，並於 `@media (prefers-reduced-motion: reduce)` 明確關閉 `transition` 與 `animation`。

---

## 3. 建議的手動測試步驟（合併整合後執行）

1. **語法檢核**
   - 執行 `node --check js/reading-desk.js` 與 `node --check js/continue-reading.js`，確認無語法錯誤。
2. **確認 `index.html` 載入順序**
   - 合併後確認 `index.html` 已引入 `css/reading-desk.css` 與 `js/reading-desk.js`（並於 `js/app.js` 加上 `#deskSummary`、`#deskRecent` 容器及對外 `window.openShelfBook`）。
3. **非 AI 內容摘要（選中書時）**
   - 選中一般文章網頁書籤：先看到載入中骨架，停留約 500ms 後 Network 面板才出現一次 `GET /api/reader/extract?url=...`，接著顯示「內容摘要」「自動擷取，非 AI 產生」、摘要段落與最多 3 句重點清單。
   - 快速連點多本書（或用鍵盤方向鍵＋Enter 快速切換，每本停留 < 500ms）：Network 面板應只對最後停留超過 500ms 的書發請求，且不會顯示先前書本的摘要（亦可在 DevTools 節流網路測試晚到的舊回應是否被丟棄、僅寫入快取）。
   - 再次點回剛剛擷取過的書：應立即從快取顯示，不再發網路請求。
   - 選中 `note` 類書籤：不發 API，顯示「筆記本身就是內容」，AI 插槽仍正常顯示。
   - 選中非 http/https 網址（或無網址）書籤：不發 API，顯示「這本書沒有網址，無法擷取摘要」。
   - 選中無正文網頁（如影片頁／純圖片頁）：顯示「這頁抓不到可閱讀的正文」。
   - 測試錯誤狀態：
     - 連發超過每分鐘 20 次觸發 `429`：顯示「擷取太頻繁，請一分鐘後再試」＋「重試」按鈕（`id="deskSummaryRetry"`）；按「重試」後會立刻重新送出請求。
     - 測試內網／不安全網址觸發 `403`：顯示「這個網址不允許擷取」（無重試鈕）。
     - 斷網或後端回 502：顯示「暫時無法擷取摘要」＋「重試」按鈕；切走再切回該書時不會吃到錯誤快取，會重新擷取。
   - 測試焦點保留：錯誤狀態下以鍵盤聚焦到 `#deskSummaryRetry`，同時觸發書籤重畫（如按置頂或稍後閱讀），確認焦點可正確還原到 `#deskSummaryRetry` 且不意外重打 API。
   - 測試 XSS 防護：在模擬回應中塞入 `<img src=x onerror=alert(1)>` 字串，確認僅以純文字顯示。
4. **最近閱覽（沒選書時）**
   - 在桌機寬度（≥ 992px）關閉已選中的書（閱覽檯空著）：
     - 若尚無任何閱讀紀錄：`renderRecent` 回傳 `false`，閱覽檯照舊顯示「閱覽檯空著」提示。
     - 瀏覽數個書籤、漫畫、小說或動畫後：閱覽檯顯示最多 8 筆「最近閱覽」清單（含小封面或圖示、標題、類別標籤、進度、相對時間）。
     - 點擊書籤項目：將該書放上閱覽檯顯示詳情與摘要（不觸發站內開啟面板）。
     - 點擊漫畫／小說／動畫項目：直接進入對應閱讀器／劇院續看。
     - 以鍵盤 Tab 逐一移動：可依序到達每一項 `<button>`，並以 Enter／Space 觸發。
5. **版面與色系檢查**
   - 四色系（`oak`、`walnut`、`birch`、`classic`）× 淺色／深色共 8 種組合下，檢查摘要卡、重點清單、重試鈕與最近閱覽卡片的文字對比與焦點框是否清楚。
   - 桌機寬度（≥ 992px 側欄、≥ 1200px 三欄 300px 窄側欄）與手機／平板寬度（< 992px 底部抽屜）下皆無水平溢位或破版。
   - 開啟系統／DevTools「減少動態效果（`prefers-reduced-motion: reduce`）」：確認載入骨架不再閃爍、按鈕與卡片無過場動畫。

---

## 4. 不確定的地方（供合併與審查時確認）

1. **`summary.method === 'extractive'` 時的重複顯示**：
   - `api/reader.js` 在網頁沒有 ≥ 40 字的 `meta description` 時，會回傳 `method: 'extractive'`，此時 `summary.text` 是把 `summary.sentences` 串成單一段落。
   - 目前嚴格依規格 5.2-A #2「顯示回應的 `summary.text`；有 `summary.sentences` 時另列最多 3 句當重點（`<ul>`）」同時顯示段落與清單。如果實際檢視覺得 `extractive` 模式下在 300px 側欄略顯重複，可在 `paintSummaryContent()` 改成 `data.method === "extractive" && data.sentences.length > 0` 時只列 `<ul>`（或省略重複段落）。
2. **「最近閱覽」由有紀錄變成 0 筆時與 `app.js` 空狀態的銜接**：
   - `js/continue-reading.js` 的 `syncDeskRecent()` 在沒有紀錄時會呼叫 `ReadingDesk.renderRecent(deskRecent)`，後者會清空 `#deskRecent` 並回傳 `false`。
   - 若 Claude 在 `js/app.js` 採「同時保留 `#deskRecent` 與 `.desk-empty` 並透過樣式／狀態切換顯示」的寫法，0 ↔ N 筆的切換會完全自動；若 `app.js` 是只在空著且有資料時才建立 `#deskRecent`，則在「原本沒紀錄 → 剛新增第一筆紀錄」的情境下，會需要等下一次 `renderReadingDesk(null)` 才會出現 `#deskRecent`。
3. **非錯誤但無正文（`ok: false`）的快取邊界**：
   - 目前實作將 `no-article`、`not-html` 與空摘要視為正常的確定性結果寫入本頁 `summaryCache`（避免來回切換影片／圖片書籤時浪費 `/api/reader/extract` 每分鐘 20 次額度），而將 `http-error`、HTTP 429／403／5xx 與網路逾時視為錯誤不快取。若希望所有 `ok: false` 一律不快取，只要把 `normalizeSummaryData()` 中 `ok: false` 的 `cacheable` 改為 `false` 即可。
4. **站內開啟面板（`site-viewer.js`）與閱覽檯的快取各自獨立**：
   - 依檔案所有權未改動 `js/site-viewer.js`，因此兩邊目前各自快取（後端 `api/reader.js` 已有 30 分鐘 LRU 快取，但前端各自呼叫仍會計入同 IP 每分鐘 20 次的限流）。若日後想再省限流次數，可在合併後考慮讓兩者共用前端快取。
