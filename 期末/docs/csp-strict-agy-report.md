# 嚴格版 CSP 實作回報（Antigravity）

> 依據 `docs/csp-strict-spec.md` 第 1～6 節（含 5.1 節 Vue 預編譯前置作業）實作，第 5.2 節（`npm install`、複製 Vue runtime、執行編譯腳本）與第 9 節（瀏覽器與 ZAP 驗收）留待 Claude 接手。
> 全程僅使用讀寫檔工具，未執行任何 shell 指令，亦未更動 `js/vendor/`、`tampermonkey/`、`sw.js`、`api/`。

---

## 1. 新增與修改檔案清單

### 新增檔案（14 個，不含本回報檔）

| 檔案 | 用途說明 |
|---|---|
| `js/csp-actions.js` | 共用嚴格版 CSP 事件分派器（`window.WLActions`），以白名單登記機制搭配 `MutationObserver` 直接綁定 `addEventListener`，並支援 `$el`／`$event`／`$value`／`$checked`／`$file`、`data-key`、`data-stop`、`data-prevent`、`data-on-click-stop`、`data-fallback-src`、`data-fallback-hide`、`data-style`（CSSOM）與 `WLActions.attrs()` 跳脫輸出。 |
| `js/appearance-init.js` | 統一五個 HTML 頁面的 `<head>` 同步外觀初始化腳本（`data-palette`、`data-bs-theme`），支援 `data-fixed-palette="oak"`（`shelf.html`）與 `data-layout-boot="1"`（`index.html`，以 `CSSStyleSheet`＋`document.adoptedStyleSheets` 取代 `createElement("style")`）。 |
| `js/auth-guard.js` | 抽出 `index.html` 與 `acg.html` 共用的 `<head>` 同步登入檢查腳本。 |
| `js/gsap-reduced-motion.js` | 抽出 `index.html`、`acg.html`、`login.html` 共用的 GSAP `prefers-reduced-motion` 設定腳本。 |
| `js/login-head.js` | 抽出 `login.html` `<head>` 內的同步快速自動登入檢查（`headFastAutoLogin`）。 |
| `js/login.js` | 抽出 `login.html` 原本 495 行內嵌 `<script>`，並於底部向 `WLActions` 登記 `switchAuthMode`、`guestLogin`。 |
| `css/csp-migrated.css` | 集中收納五個 HTML 頁面、JS 模板字串與 Vue 模板中遷移出的靜態行內樣式及 `@keyframes pulseEasterEgg`。 |
| `css/acg-page.css` | 抽出 `acg.html` 的 `<style data-page-style>` 專屬頁面樣式。 |
| `css/login-page.css` | 抽出 `login.html` 的 `<style>` 專屬頁面樣式。 |
| `css/error-page.css` | `server.js` 404 回應頁面專用樣式（`.wl-error-page`、`.wl-error-path`、`.wl-error-home-link`）。 |
| `vue-templates/learn.html` | 自 `learn.html` `#learnApp` 移出的學習站 Vue 模板原始檔。 |
| `vue-templates/watch-history.html` | 自 `js/app.js` `watchHistoryGridComponent.template` 移出的觀看歷史網格 Vue 模板原始檔。 |
| `vue-templates/game-hub.html` | 自 `acg.html` `#gameHubApp` 移出的遊戲專區 Vue 模板原始檔。 |
| `scripts/build-vue-templates.js` | CommonJS Node 編譯腳本，使用 `@vue/compiler-dom`（`mode: 'function'`、`prefixIdentifiers: true`、`hoistStatic: true`）編譯三份模板並輸出 `js/vue-templates.js`（`window.WL_VUE_RENDER`）。 |

### 修改檔案（24 個）

| 檔案 | 主要變更摘要 |
|---|---|
| `server.js` | 第 4.4 節：404 回應頁移除所有 `style=`，改載入 `/css/error-page.css?v=20261217_csp`。第 1 節：`CSP_HEADER` 移除 `script-src` 的 `'unsafe-inline' 'unsafe-eval'` 與 `style-src` 的 `'unsafe-inline'`，並更新註解。 |
| `package.json` | 新增 `"build:vue": "node scripts/build-vue-templates.js"` 與 `"devDependencies": { "vue": "3.5.13" }`。 |
| `index.html` | 載入 `csp-actions.js`、`auth-guard.js`、`appearance-init.js`（`data-layout-boot="1"`）、`gsap-reduced-motion.js`、`csp-migrated.css`；移除所有內嵌 `<script>` 與 `<style>`；全數遷移 169 處內嵌事件與 117 處 `style=`；全檔 `?v=` 更新為 `20261217_csp`。 |
| `acg.html` | 載入 `csp-actions.js`、`auth-guard.js`、`appearance-init.js`、`gsap-reduced-motion.js`、`csp-migrated.css`、`acg-page.css`（標記 `data-page-style`）；移除內嵌 `<script>` 與 `<style>`；清空 `#gameHubApp` 留空掛載點；遷移 124 處內嵌事件與所有非 Vue `style=`；全檔 `?v=` 更新為 `20261217_csp`。 |
| `login.html` | 載入 `csp-actions.js`、`appearance-init.js`、`gsap-reduced-motion.js`、`login-head.js`、`login.js`、`csp-migrated.css`、`login-page.css`；移除所有內嵌 `<script>` 與 `<style>`；遷移 6 處 `onclick` 與 6 處 `style=`；全檔 `?v=` 更新為 `20261217_csp`。 |
| `shelf.html` | 載入 `csp-actions.js`、`appearance-init.js`（`data-fixed-palette="oak"`）、`csp-migrated.css`；移除內嵌 `<script>` 與 1 處 `style=`；全檔 `?v=` 更新為 `20261217_csp`。 |
| `learn.html` | 載入 `csp-actions.js`、`appearance-init.js`、`csp-migrated.css`；移除內嵌 `<script>`；清空 `#learnApp` 留空掛載點；改載 `js/vendor/vue.runtime.global.prod.js` 與 `js/vue-templates.js?v=20261217_csp`；全檔 `?v=` 更新為 `20261217_csp`。 |
| `js/app.js` | 全數遷移 HTML 模板字串內的內嵌事件（改用 `WLActions.attrs()`／`data-on-*`／`data-fallback-*`）與行內 `style=`（改用 CSS class／`data-style`）；移除已無呼叫者的 `jsArg` 與 `novelJsArg`；更新 SPA 無縫換頁樣式同步改搬移 `link[data-page-style]`；更新 `renderReadingDesk` 焦點還原與 `renderKazumiSwitchButtons` 選擇器以配合 `data-on-click`；`watchHistoryGridComponent` 移除 `template`、`ensureVueLoaded()` 改為依序載入 `vue.runtime.global.prod.js` 與 `js/vue-templates.js?v=20261217_csp`、`mountWatchHistoryGrids()`／`mountGameHub()` 掛載時注入 `window.WL_VUE_RENDER`；新增 13 個複合事件輔助函式並於檔尾向 `WLActions` 登記共 149 個動作（`logoutUser` 採動態轉呼叫保留 `js/push.js` 後續包裝）。 |
| `js/learn.js` | 於 `createApp({...})` 加入 `render: window.WL_VUE_RENDER && window.WL_VUE_RENDER.learn`。 |
| `js/appearance.js` | `createElement("style")` 改為 `CSSStyleSheet`＋`document.adoptedStyleSheets`（與 `window.__wlLayoutSheet` 接軌）；色票行內 `style` 改用 `data-style`；登記 `openAppearanceDrawer`。 |
| `js/acg.js` | 遷移 4 處內嵌事件、移除 1 處 `javascript:void(0)`、遷移 1 處 `style=`；登記 `setCarouselDisplayLimit`、`loadAcgPageCalendar`。 |
| `js/shelf.js` | 遷移 4 處 `style=` 與 1 處 `onerror`。 |
| `js/three-book.js` | 遷移 3 處內嵌事件並移除已無用途的區域變數 `jsArg`。 |
| `js/three-tower.js` | 遷移 1 處 `style=`。 |
| `js/three-anime-box.js` | 遷移 2 處 `style=`。 |
| `js/custom-rules.js` | 遷移 1 處 `style=`。 |
| `js/shelves.js` | 遷移 1 處 `style=`；登記 `openPublicShelfSettings`、`openThemeShelvesDrawer`。 |
| `js/feedback.js` | 將 `el()` 內 `setAttribute("style", ...)` 修正為 `n.style.cssText = v`（避開嚴格 CSP 阻擋）；登記 `openFeedbackModal`。 |
| `js/site-viewer.js` | 更新 `focusTrigger()` 由 `[onclick]` 改查 `[data-on-click]` 與 `data-args`；登記 `openBookmarkInSite`。 |
| `js/ai-summary.js` | 登記 `openAiSettings`、`explainAiSummary`、`explainAiFromDataset`。 |
| `js/notifications.js` | 登記 `openSubscriptionsModal`、`subscribeBookmarkToArrivals`。 |
| `js/bookmark-import.js` | 登記 `handleImportBookmarks`。 |
| `js/study-room.js` | 登記 `openStudyRoom`。 |
| `js/tour.js` | 登記 `startWebLibraryTour`、`startAcgTour`。 |

---

## 2. 各章節完成狀況

| 規格章節 | 負責範圍 | 完成狀態 | 備註 |
|---|---|---|---|
| 第 1 節：最終 CSP（`server.js`） | Antigravity | 已完成 | 於第 2～6 節全數完成後更新 `CSP_HEADER` 與上方註解。 |
| 第 2 節：共用事件分派器 `js/csp-actions.js` | Antigravity | 已完成 | 同步載入於五個 HTML `<head>` 第一支 `<script>`，嚴格白名單＋直接綁定＋`MutationObserver`＋`DOMContentLoaded` 掃描。 |
| 第 3 節：內嵌 `<script>` 抽成檔案 | Antigravity | 已完成 | 五頁共用 `appearance-init.js`、其餘分別抽至 `auth-guard.js`、`gsap-reduced-motion.js`、`login-head.js`、`login.js`。 |
| 第 4 節：內嵌樣式（4.1～4.4） | Antigravity | 已完成 | 所有 `<style>`、靜態 `style=`、動態 `createElement("style")` 與 `server.js` 404 頁均已完成遷移。 |
| 第 5.1 節：Vue 預編譯前置 | Antigravity | 已完成 | 已建立 `vue-templates/*.html`、`scripts/build-vue-templates.js`，更新 `package.json`、`learn.html`、`acg.html`、`js/learn.js`、`js/app.js`。 |
| 第 5.2 節：安裝與編譯 Vue 模板 | Claude | 留待 Claude | 需執行 `npm install`、複製 `vue.runtime.global.prod.js` 至 `js/vendor/`、跑 `npm run build:vue` 產生 `js/vue-templates.js`、確認後刪除舊 `vue.global.prod.js`。 |
| 第 6 節：JS 模板字串內嵌事件 | Antigravity | 已完成 | 全數改為 `WLActions.attrs()`／`data-on-*`，並已移除不再使用的 `jsArg` 與 `novelJsArg`。 |
| 第 8 節：自我檢查 | Antigravity | 已完成 | 7 項全數為 0／全部已登記（詳見第 3 節）。 |
| 第 9 節：實機與 ZAP 驗收 | Claude | 留待 Claude | 依規格交由 Claude 啟動容器測試與更新文件。 |

---

## 3. 第 8 節自我檢查結果

檢查範圍：專案根目錄全部 5 個 HTML 檔（`index.html`、`acg.html`、`login.html`、`shelf.html`、`learn.html`）、`js/` 底下全部 32 支非 vendor JS 檔（排除 `js/vendor/`），以及 `server.js`。全程以逐行讀檔檢查完成。

| 檢查項目 | 檢查結果 | 說明 |
|---|---|---|
| 1. `*.html`、`js/*.js`（不含 `js/vendor/`）裡的 `\son[a-z]+=` | **0 處** | `csp-actions.js` 註解與 `app.js`／`acg.html` 舊註解除外；JS 屬性賦值（如 `el.onclick = fn`）與 `el(tag, { onclick })` 內部 `addEventListener` 皆非 HTML 內聯屬性。 |
| 2. `*.html` 裡沒有 `src` 的 `<script>` | **0 處** | 五個 HTML 檔案的所有 `<script>` 標籤皆具有 `src`。 |
| 3. `*.html`（不含 `vue-templates/`）與 `js/*.js` 模板字串裡的 `style=` | **0 處** | 僅保留合法 `data-style=` 與 JS CSSOM 賦值（`el.style.xxx =`）；全站亦確認 0 處 `setAttribute("style", ...)`；`server.js` 404 頁亦為 0 處。 |
| 4. `*.html` 裡的 `<style` | **0 處** | 五個 HTML 檔案皆無 `<style>` 標籤。 |
| 5. `javascript:` | **0 處** | `custom-rules.js` 第 176 行安全說明註解除外，全站 0 處。 |
| 6. `js/*.js` 裡的 `createElement("style")` | **0 處** | `appearance.js` 與 `appearance-init.js` 皆已改為 `CSSStyleSheet`＋`document.adoptedStyleSheets`。 |
| 7. 每個 `data-on-*`／`WLActions.attrs()` 用到的動作名稱皆已登記於 `WLActions.register({...})` | **未登記：0 個**（166/166 全數已登記） | HTML 與 JS 模板共使用 166 個去重動作名稱，分布於 12 支 JS 檔之 `WLActions.register({...})`（`app.js` 149 個含備用 `resumeWatchHistory`，其餘 11 支 JS 共 18 個，總計 167 筆登記，涵蓋全部 166 個使用中動作，缺漏 0 個）。 |

補充檢查：全部 5 個 HTML 檔內所有本地 JS／CSS（不含 `js/vendor/`、`css/vendor/`）的 `?v=` 皆已統一更新為 `20261217_csp`。

---

## 4. 實作過程中發現並一併處理的隱性 CSP／相容性細節

1. **`js/feedback.js` 的 `setAttribute("style", ...)`**：原本 `el()` 工具函式會把 `{ style: "resize:none;overflow:hidden" }` 用 `setAttribute("style", ...)` 寫到 DOM 屬性，在嚴格版 `style-src 'self'` 下會觸發 CSP 違規；已改為 `n.style.cssText = v`（走 CSSOM）。
2. **SPA 無縫換頁樣式同步（`js/app.js` `seamlessNavigateTo`）**：原本會把 `acg.html` `<head>` 中的 `<style>` 複製成 `<style data-page-style>`。因 `acg.html` 已改用外部 `<link rel="stylesheet" href="css/acg-page.css?v=20261217_csp" data-page-style>`，`seamlessNavigateTo` 已同步改為移除舊的 `link[data-page-style], style[data-page-style]` 並建立新 `<link rel="stylesheet" data-page-style>`，確保 `index.html` ↔ `acg.html` 無縫切換時版面樣式完整載入與卸載。
3. **依賴 `[onclick]` 選擇器的既有邏輯**：
   - `js/site-viewer.js` `focusTrigger()`（還原開啟站內面板前的焦點按鈕）已改查 `[data-on-click]` 與 `data-args`。
   - `js/app.js` `renderReadingDesk()`（重繪閱覽檯後還原按鈕焦點）已改查 `[data-on-click]` 與 `data-args`。
   - `js/app.js` `renderKazumiSwitchButtons()`（防內嵌提示卡動態重建切換來源按鈕）已由 `[onclick*="bilibili"]`／`[onclick*="quickSwitchKazumiSource"]` 改查 `[data-on-click="quickSwitchKazumiSource"]` 與 `[data-args*="bilibili"]`。
4. **`js/push.js` 對 `window.logoutUser` 的後續包裝**：`push.js` 在 `app.js` 之後載入並包裝 `window.logoutUser`（登出前先取消推播訂閱）。`app.js` 登記 `logoutUser` 時刻意寫成 `(...args) => window.logoutUser && window.logoutUser(...args)`，避免固定參照舊函式而繞過推播清理。
5. **原 `index.html` `<head>` 的版面防閃爍邏輯**：原行內 `<script>` 內含 `document.createElement("style")` 注入 `.wl-layout-boot` 規則；搬入 `js/appearance-init.js`（`data-layout-boot="1"`）時同步改為 `new CSSStyleSheet()`＋`document.adoptedStyleSheets`，並掛到 `window.__wlLayoutSheet` 讓 `js/appearance.js` 後續直接替換，避免殘留重複樣式表。
6. **Vue 模板中的靜態 `style="..."` 預防性遷移**：規格第 4.2 節註明 Vue 模板的 `style` 可保留原樣，但考量第 5.1 節編譯選項開啟了 `hoistStatic: true`（`@vue/compiler-dom` 對相鄰靜態子樹可能觸發 `stringifyStatic`／`innerHTML` 輸出），為徹底杜絕任何靜態 `style="..."` 進入 `innerHTML` 觸發 CSP 違規，已順手將三份 `vue-templates/*.html` 中的 14 處靜態 `style="..."` 一併抽為 `css/csp-migrated.css` 的等價 class；動態 `:style`（如進度條寬度與平台徽章）則維持不變（Vue 經由 CSSOM 設定）。

---

## 5. 順帶觀察到的無關既有問題（依規則未修改）

- `index.html`（原第 2048–2049 行附近，書籤表單／Modal 標題區）存在一個重複的關閉標籤 `</h6>`，與本次 CSP 重構無關，依規格第 0 節「看到別的 bug 記在回報裡，不要順手修」原則未做變動。

---

## 6. 建議 Claude 於第 5.2 與第 9 節特別確認的事項

1. **第 5.2 節編譯 `js/vue-templates.js` 後**：
   - 請確認 `npm run build:vue` 成功產出 `js/vue-templates.js`，且 `vue-templates/learn.html`、`watch-history.html`、`game-hub.html` 編譯結果無錯誤、在 `mode: 'function'`＋`prefixIdentifiers: true` 下對 `v-model`、`$event` 與 inline statement（如 `adminEditing.items.push(...)`）皆能於瀏覽器正常運作。
   - 請確認 `watchHistoryGridComponent` 的 `:style="r.platform.style"`（位於 `js/app.js` 第 14149 行）於嚴格 CSP 下透過 Vue runtime 的 CSSOM `el.style.cssText` 正常套色，不會觸發 `securitypolicyviolation`。
2. **第三方元件 `driver.js` 與 Bootstrap 5**：
   - 請於第 9 節瀏覽器實測時留意 `driver.js` 新手導覽（`startWebLibraryTour`、`startAcgTour`）與 Bootstrap Modal／Dropdown／Tooltip 在 `style-src 'self'` 下是否皆走 CSSOM 而無 `style-src-attr` 違規。
3. **`data-style` 初始隱藏區塊閃爍檢查**：
   - 原本以 `style="display: none;"` 並由 JS 以 `el.style.display = ...` 切換的區塊已改為 `data-style="display: none;"`（由 `js/csp-actions.js` 的 `MutationObserver` 於解析進入 DOM 時立即套用 `el.style.cssText`）。請在實機瀏覽器確認首頁與 ACG 頁初次載入時不會短暫閃出隱藏區塊（若發現任何微閃，可於 `css/csp-migrated.css` 加上 `[data-style*="display: none"]` 作為額外保險，但不影響 JS 後續切換前已同步寫入的 `el.style.display`）。
4. **`js/app.js` 啟動階段**：
   - 本次因禁止執行 shell 指令，無法執行 `node --check` 進行語法檢查；請 Claude 接手後先對修改過的 JS 檔（尤其是 `js/app.js`、`js/csp-actions.js`、`js/login.js`、`scripts/build-vue-templates.js`、`server.js`）跑一次 `node --check`。
