# 第三方前端資源（本地固定版本）

為了降低供應鏈風險（CDN 被竄改、`@latest` 自動換版），網站用到的第三方前端程式都放在本地，
不從 CDN 載入。檔案內容與 npm 套件裡的原檔完全相同（沒改過），原本的授權標頭都保留著。
套件授權全文在 `LICENSES/`（hls.js 的 min 檔本身沒有授權標頭，以 `LICENSES/hls.js.txt` 為準）。

| 本地檔案 | 套件 | 版本 | 套件內路徑 | 授權 |
|---|---|---|---|---|
| `js/vendor/bootstrap.bundle.min.js` | bootstrap | 5.3.3 | `dist/js/bootstrap.bundle.min.js` | MIT |
| `css/vendor/bootstrap.min.css` | bootstrap | 5.3.3 | `dist/css/bootstrap.min.css` | MIT |
| `css/vendor/bootstrap-icons.min.css` | bootstrap-icons | 1.11.3 | `font/bootstrap-icons.min.css` | MIT |
| `css/vendor/fonts/bootstrap-icons.woff2`、`.woff` | bootstrap-icons | 1.11.3 | `font/fonts/` | MIT |
| `js/vendor/hls.min.js` | hls.js | 1.7.4 | `dist/hls.min.js` | Apache-2.0 |
| `js/vendor/jszip.min.js` | jszip | 3.10.1 | `dist/jszip.min.js` | MIT 或 GPLv3（雙授權） |
| `js/vendor/vue.runtime.global.prod.js` | vue | 3.5.48 | `dist/vue.runtime.global.prod.js`（不含模板編譯器的 runtime 版；模板由 `scripts/build-vue-templates.js` 事先編譯成 `js/vue-templates.js`，嚴格版 CSP 不允許 eval） | MIT（`LICENSES/vue.txt`） |
| `js/vendor/driver.js.iife.js` | driver.js | 1.14.0 | `dist/driver.js.iife.js`（新手導覽；只在要跑導覽時才動態載入） | MIT |
| `css/vendor/driver.css` | driver.js | 1.14.0 | `dist/driver.css`（配色由 css/style.css 的 `.wl-tour` 覆寫成主題變數） | MIT |
| `js/vendor/three.module.min.js` | three | 0.170.0 | `build/three.module.min.js`（3D 抽書開書、積讀書塔、動畫盒；第一次用到才動態 `import()`） | MIT |

來源：官方 npm registry（`registry.npmjs.org`），用 `npm pack <套件>@<版本>` 下載後解出上表路徑。
GSAP 由另一個分支處理，不在這份清單。

`bootstrap-icons.min.css` 用相對路徑 `fonts/bootstrap-icons.woff2` 找字型，所以字型資料夾要跟 CSS 放在一起。

## 更新方式

1. 先在 npm 上確認新版本號（`npm view <套件> version`），寫死版本，**不要用 `@latest`**。
2. `npm pack <套件>@<新版本>`，解開 tgz，把上表路徑的檔案覆蓋過來。
3. 更新這份表格的版本號，以及 `LICENSES/` 裡的授權檔。
4. 用瀏覽器檢查 index、acg、login 三頁（版面、圖示、影片播放、EPUB 匯入）後再 commit。

hls.js 從 `@latest` 改成固定 1.7.4（2026-11 當下 `latest` 標籤指向的穩定版，也就是改之前網站實際載到的版本）。

## 其他第三方圖檔

| 本地檔案 | 來源 | 版本 | 原始路徑 | 授權 |
|---|---|---|---|---|
| `images/star-fallback.png` | twemoji | 14.0.2 | `assets/72x72/2b50.png`（⭐，首頁 Bangumi 卡片 logo 載入失敗時的備用圖） | CC-BY 4.0（`LICENSES/twemoji-graphics.txt`） |
