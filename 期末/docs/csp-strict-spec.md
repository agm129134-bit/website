# 嚴格版 CSP 規格（給 Antigravity 實作，Claude 審查）

> 2026-12-16 撰寫。背景見 `docs/security-scan-zap-2026-12-16.md`。
> 目標：拿掉 CSP 裡的 `script-src 'unsafe-inline' 'unsafe-eval'` 與 `style-src 'unsafe-inline'`，讓 ZAP 不再報這三項（中風險）。
> 所有註解、介面文字用**繁體中文（台灣用語）**，註解風格比照現有程式（說明「做什麼、為什麼」）。

## 0. 工作方式（Antigravity 必讀）

- 在 `csp-strict` 分支上做（Claude 已切好），工作目錄 `D:\網頁圖書館\website\期末`。
- **只用讀寫檔工具，不要執行任何 shell 指令**（npm、node、git 都不要）。需要執行的步驟（安裝套件、跑編譯腳本、測試、commit）由 Claude 做，本文件標了【Claude】。
- 不要改 `js/vendor/` 底下的任何檔案。
- 不要改功能、文案、版面。這是「換寫法、行為不變」的重構；看到別的 bug 記在回報裡，不要順手修。
- 每改一個檔案，把該檔案裡所有用到的 `?v=` 版本號更新成 `20261217_csp`（HTML 裡引用到的 JS／CSS）。
- 做完寫回報到 `docs/csp-strict-agy-report.md`：改了哪些檔、每一節的完成狀況、第 8 節的 grep 自我檢查結果、沒做完或不確定的地方。

## 1. 最終 CSP（`server.js` 的 `CSP_HEADER`）

```
default-src 'self'; script-src 'self'; style-src 'self';
img-src * data: blob:; media-src * data: blob:; font-src 'self' data:;
connect-src * data: blob:; frame-src * data: blob:; worker-src 'self' blob:;
manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'
```

- 也就是現在的版本拿掉 `'unsafe-inline'`、`'unsafe-eval'`。`img/media/connect/frame` 的 `*` **這次不動**（任意網站的封面、hls 直連、站內嵌入任意網站都需要；是否收窄另案決議）。
- 更新 `CSP_HEADER` 上方的註解，說明為什麼 script/style 已經不需要 unsafe-inline。
- 第 2～6 節全部做完才改這一節。

## 2. 共用的「事件分派器」`js/csp-actions.js`（新檔）

取代所有 `onclick=` 等內嵌事件。**每個 HTML 頁都要在 `<head>` 最前面（第一個 `<script>`）同步載入它**：`<script src="js/csp-actions.js?v=20261217_csp"></script>`。

### 2.1 標記寫法

| 原本 | 改成 |
|---|---|
| `onclick="foo()"` | `data-on-click="foo"` |
| `onclick="foo('a', 1, true)"` | `data-on-click="foo" data-args='["a",1,true]'` |
| `onclick="foo(this)"`、`foo(event)` | `data-args='["$el"]'`、`'["$event"]'` |
| `onchange="foo(this.value)"`、`this.checked`、`this.files[0]` | `data-on-change="foo" data-args='["$value"]'`、`"$checked"`、`"$file"` |
| `onclick="foo(); return false;"` | `data-on-click="foo" data-prevent` |
| `onclick="event.stopPropagation()"` | `data-on-click-stop`（不呼叫函式，只停止冒泡） |
| `onclick="foo()"` 又要停止冒泡 | `data-on-click="foo" data-stop` |
| `onkeydown="if(event.key==='Enter') foo(this.value)"` | `data-on-keydown="foo" data-key="Enter" data-args='["$value"]'` |
| `onfocus="foo()"` | `data-on-focus="foo"` |
| `onsubmit="foo(event); return false;"` | `data-on-submit="foo" data-args='["$event"]' data-prevent` |
| `onerror="this.src='X'"`（img） | `data-fallback-src="X"` |
| `onerror="this.onerror=null;this.src=getX()"` | `data-fallback-src` 填算好的網址；JS 模板裡直接算好塞進去 |
| `onerror="this.style.display='none'"` | `data-fallback-hide` |
| `<a href="javascript:foo()">` | `<a href="#" data-on-click="foo" data-prevent>` 或改成 `<button type="button">` |

支援的事件：`click`、`change`、`input`、`keydown`、`focus`、`submit`（`data-on-<事件>`）。

- `data-args` 必須是合法 JSON 陣列。特殊字串：`"$el"`（元素本身，取代 `this`）、`"$event"`、`"$value"`（`el.value`）、`"$checked"`（`el.checked`）、`"$file"`（`el.files[0]`，沒有檔案時**不呼叫**函式，比照原本的 `if(this.files[0])`）。
- 內容比「呼叫一個函式」複雜的（多個呼叫、`?.`、`&&`、讀別的元素），在該頁的 JS 檔裡**寫一個有名字的函式**包起來，再用上面的寫法呼叫。例：`bootstrap.Modal.getInstance(...)?.hide(); openPublicShelfSettings()` → 寫 `closeProfileAndOpenShelfSettings()`。

### 2.2 白名單（安全重點，一定要照做）

分派器**只能呼叫有登記的函式**，不能用 `window[name]` 任意取全域函式，也不能支援 `a.b.c` 這種路徑。否則攻擊者注入一段 `<img data-on-error=... data-args=...>` 就能呼叫任何全域函式，CSP 等於白做。

- 提供 `window.WLActions.register({ 名稱: 函式, ... })`，可多次呼叫、累加。重複名稱以後者為準並 `console.warn`。
- 每個用到 `data-on-*` 的 JS 檔，在檔案底部把**該檔被 HTML 或模板呼叫的函式**登記進去（例如 `app.js` 底部一個 `WLActions.register({ switchCalendarWeekday, adjustDanmakuOffset, ... })`）。原本為了給 inline 呼叫而掛在 `window` 上的函式可以保留，不要刪。
- 找不到登記的名稱 → `console.warn('[csp-actions] 未登記的動作：' + name)`，不丟例外。

### 2.3 綁定方式（行為要和內嵌事件一模一樣）

不要用 document 層級的事件委派（中間的元素若 `stopPropagation()` 會壞、冒泡順序也會變）。改成**直接綁在元素上**：

1. 用 `MutationObserver` 觀察 `document.documentElement`（`childList: true, subtree: true`），一載入就開始觀察（腳本在 `<head>` 最前面，所以連解析中的初始 HTML 也收得到）。
2. 每個新加入的元素（含其子孫，用 `querySelectorAll('[data-on-click],[data-on-change],...,[data-fallback-src],[data-fallback-hide],[data-style]')`）綁上對應的 `addEventListener`。用 `WeakSet` 記錄已綁過的元素，避免重複綁。
3. `DOMContentLoaded` 時再整頁掃一次（保險）。
4. 監聽器內：`this`／`$el` 是元素；有 `data-key` 時 `event.key` 不符就略過；呼叫函式；函式回傳 `false` 或有 `data-prevent` → `event.preventDefault()`；有 `data-stop` → `event.stopPropagation()`。
5. 圖片備援：`error` 事件時，若有 `data-fallback-src` 且目前的 `src` 還不是它 → 換成它（避免無限迴圈）；`data-fallback-hide` → `el.style.display = 'none'`。綁定當下若圖片已經載入失敗（`img.complete && img.naturalWidth === 0 && img.getAttribute('src')`），立刻套用備援。
6. `data-style`（見第 4 節）：綁定時 `el.style.cssText = el.dataset.style`。屬性之後被改也要重新套用：observer 加上 `attributes: true, attributeFilter: ['data-style']`。

## 3. 內嵌 `<script>` 抽成檔案

| 檔案 | 內嵌區塊 | 做法 |
|---|---|---|
| `index.html`、`acg.html`、`login.html`、`learn.html`、`shelf.html` | `<head>` 的「外觀初始化」（設 `data-palette`、`data-bs-theme`） | 五頁內容相同或幾乎相同 → 合成一支 `js/appearance-init.js`，放在 `csp-actions.js` 後面、**同步載入**（不要 `defer`／`async`，否則會閃一下預設樣式）。有差異的地方用參數或判斷頁面處理，行為不能變 |
| `index.html`（15、17、1 行三段）、`acg.html`（15、1 行）、`login.html`（1、35 行） | 其他小段 | 依用途搬進該頁現有的 JS 檔，或新建 `js/<頁名>-inline.js`；注意原本的執行時機（在 body 中間的就改成 `DOMContentLoaded` 或放在原位置的同步 `<script src>`） |
| `login.html` | 495 行的大段 | 搬到 `js/login.js` |

搬完後所有 HTML 裡**不能有沒有 `src` 的 `<script>`**（JSON 資料用的 `type="application/json"` 例外，但目前應該沒有）。

## 4. 內嵌樣式

### 4.1 `<style>` 區塊
`acg.html`（2）、`index.html`（1）、`login.html`（2）的 `<style>` 內容搬到 `css/` 下對應的檔案（現有的頁面 CSS，或新建 `css/<頁名>-page.css`），HTML 改用 `<link rel="stylesheet">`。

### 4.2 `style="..."` 屬性
- **HTML 檔裡的靜態樣式**（index 117、acg 88、login 6、learn 4、shelf 1）：改成 class。有完全等價的 Bootstrap 工具 class 就用它（例 `style="display:none"` → `d-none`，但要確認原本的 JS 是用 `style.display` 還是 class 來切換，切換方式不同就不能換成 `d-none`，改用 4.3 的 `data-style`）；沒有的就寫進新檔 `css/csp-migrated.css`，依用途命名（例 `.history-cover-thumb`），相同的樣式共用一個 class。新 CSS 檔要在每頁 `<link>` 進來。
- **JS 模板字串裡的樣式**（`app.js` 70、`shelf.js` 4、`three-anime-box.js` 2、`acg.js` 1、`appearance.js` 1、`custom-rules.js` 1、`shelves.js` 1、`three-tower.js` 1）：靜態的同上改 class；**值是算出來的**（例 `style="width:${pct}%"`）改成 `data-style="width:${pct}%"`，由分派器用 `style.cssText` 套用（CSSOM 不受 CSP 限制）。
- **例外**：Vue 模板（第 5 節移出去的那三份）裡的 `style` / `:style` **保持原樣**，Vue 是用 CSSOM 設樣式，不受影響。
- 用 JS 直接設 `el.style.xxx = ...` 的既有程式碼不用改。

### 4.3 動態產生的 `<style>` 元素
`js/appearance.js` 第 150 行 `document.createElement("style")` 改成可建構樣式表：`const sheet = new CSSStyleSheet(); sheet.replaceSync(cssText); document.adoptedStyleSheets = [...document.adoptedStyleSheets.filter(s => s !== 舊的), sheet];`（保留一個模組層級變數記住目前那張，更新時替換）。行為要和原本一樣（會覆蓋其他樣式的優先順序：adoptedStyleSheets 排在所有 `<link>`／`<style>` 之後，等同原本 append 到 `<head>` 尾端）。

### 4.4 伺服器產生的 404 頁
`server.js` 的 404 HTML 拿掉所有 `style=` 屬性，改 `<link rel="stylesheet" href="/css/error-page.css">`（新檔，樣式照原本）。

## 5. Vue 改成「預先編譯」，不再需要 eval

Vue 的完整版（`vue.global.prod.js`）在瀏覽器裡把模板字串編譯成函式，要用 `new Function`，所以需要 `unsafe-eval`。改法：模板事先編譯成 render 函式，瀏覽器只載入不含編譯器的 runtime 版。

用到 Vue 的三處：

| 元件 | 模板現在在哪 | 掛載程式 |
|---|---|---|
| 學習站 | `learn.html` 的 `<div id="learnApp" v-cloak>` 裡（約 400 行） | `js/learn.js` 第 44 行 `createApp({...})` |
| 觀看紀錄 | `js/app.js` 第 14163 行 `watchHistoryGridComponent.template` 字串 | `app.js` 第 14219 行 |
| 遊戲專區 | `acg.html` 的 `#gameHubApp` 裡（第 1957 行起） | `app.js` 第 15303 行 |

### 5.1 Antigravity 做
1. 新資料夾 `vue-templates/`，把三份模板**原封不動**搬成 `vue-templates/learn.html`、`vue-templates/watch-history.html`、`vue-templates/game-hub.html`（只放模板內容本身，不含外層掛載元素；檔案開頭用 HTML 註解說明這是 Vue 模板原始檔、改完要跑編譯腳本）。
2. 原本放模板的地方：`learn.html` 的 `#learnApp`、`acg.html` 的 `#gameHubApp` 只留空的掛載元素（保留 id、class 與 `v-cloak`）；`watchHistoryGridComponent` 拿掉 `template`。
3. 三個元件改用 `render: window.WL_VUE_RENDER.learn`（`.watchHistory`、`.gameHub`）。
4. 新寫 `scripts/build-vue-templates.js`（Node，CommonJS）：
   - 用 `require('@vue/compiler-dom').compile(原始碼, { mode: 'function', prefixIdentifiers: true, hoistStatic: true })` 編譯三份模板。
   - 輸出 `js/vue-templates.js`：開頭註解寫「自動產生，請勿手改，改 `vue-templates/*.html` 後執行 `node scripts/build-vue-templates.js`」；內容為 `window.WL_VUE_RENDER = window.WL_VUE_RENDER || {};` 加上每份 `window.WL_VUE_RENDER.learn = (function (Vue) { <編譯結果的 code> })(window.Vue);`（function 模式的輸出本身就是會 `return render` 的函式本體）。
   - 編譯有錯就印出檔名與錯誤並以非 0 結束。
5. 載入順序：`learn.html` 把 `vue.global.prod.js` 換成 `js/vendor/vue.runtime.global.prod.js`，後面接 `js/vue-templates.js`，再接 `learn.js`；`app.js` 的 `ensureVueLoaded()`（約第 14920 行）改成依序載入 runtime 版與 `js/vue-templates.js` 兩支，兩支都好了才 resolve。
6. `package.json` 加 `"devDependencies": { "vue": "3.5.13" }` 與 `"scripts": { ..., "build:vue": "node scripts/build-vue-templates.js" }`（版本必須和現有 vendor 的 3.5.13 一樣）。

### 5.2 【Claude】做
- `npm install`、把 `node_modules/vue/dist/vue.runtime.global.prod.js` 複製到 `js/vendor/`（並更新 `js/vendor/README.md`、`LICENSES`）、執行編譯腳本產生 `js/vue-templates.js`、確認三個畫面正常。
- 舊的 `vue.global.prod.js` 確認沒人引用後刪除。

## 6. JS 模板字串裡的內嵌事件

`app.js`（75）、`acg.js`（4）、`three-book.js`（3）、`shelf.js`（1）用模板字串產生的 HTML 也照第 2 節改。現在參數是用 `jsArg(...)`／`novelJsArg(...)` 產生「放進 JS 字串的跳脫」，改成 JSON：

- 新增共用函式（放在 `csp-actions.js`，掛 `window.WLActions.attrs`）：`WLActions.attrs('click', 'deleteBookmark', [item.id])` 回傳 `data-on-click="deleteBookmark" data-args="[&quot;...&quot;]"` 這樣**已經做好 HTML 屬性跳脫**的字串（`JSON.stringify` 後再把 `& " ' < >` 轉成實體）。模板裡改用 `${WLActions.attrs(...)}`。
- 改完後 `jsArg`、`novelJsArg` 若已沒人用就刪掉（有人用就留著）。
- 這是安全改善：資料不再被當成 JS 原始碼拼接。

## 7. 不要動的東西
- `tampermonkey/`（在別的網站上執行，不受本站 CSP 影響）。
- `js/vendor/`（Claude 會處理 Vue runtime）。
- `sw.js`、所有 `api/*.js`（只有 `server.js` 的 404 頁和 `CSP_HEADER` 要改）。

## 8. 自我檢查（寫進回報）

做完用讀檔／搜尋工具確認以下結果都是 0，把結果貼進回報：

1. `*.html`、`js/*.js`（不含 `js/vendor/`）裡的 `\son[a-z]+=`（內嵌事件屬性；`csp-actions.js` 的說明註解除外）
2. `*.html` 裡沒有 `src` 的 `<script>`
3. `*.html`（不含 `vue-templates/`）與 `js/*.js` 模板字串裡的 `style=`（`data-style=` 不算）
4. `*.html` 裡的 `<style`
5. `javascript:`（`custom-rules.js` 說明註解除外）
6. `js/*.js` 裡的 `createElement("style")`
7. 每個 `data-on-*` 用到的函式名稱，都有出現在某個 `WLActions.register({...})` 裡（列出沒登記的）

## 9. 驗收【Claude】

- 本機開測試容器，用瀏覽器（含 `securitypolicyviolation` 監聽）逐頁操作：首頁（收藏卡片、批次分類、編輯／刪除、外觀抽屜、匯入匯出、個人資料）、ACG（行事曆星期切換、播放器、彈幕設定、小說閱讀器、漫畫、遊戲專區 Vue、觀看紀錄 Vue）、學習站 Vue、登入頁三張表單、公開書架、404 頁、導覽教學（driver.js）。**0 個 CSP 違規、0 個 JS 錯誤**。
- 無縫換頁（首頁 ↔ ACG）後的按鈕仍可用。
- 篡改猴腳本在本站頁面仍能取得登入資料。
- 部署到 8095 與 Render 後重跑 ZAP，確認 `script-src unsafe-inline`、`script-src unsafe-eval`、`style-src unsafe-inline` 三項消失；`Wildcard Directive` 預期仍在（第 1 節說明）。
- 更新 `docs/rebuild-spec.md`（標頭、事件寫法、Vue 預先編譯流程）與 `docs/security-scan-zap-2026-12-16.md`。
