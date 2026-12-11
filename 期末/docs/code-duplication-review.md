# 重複程式碼檢查（2026-12-11）

用腳本掃 `js/`、`api/`、`server.js`（不含 `js/vendor/`）：同名函式、連續 8 行以上相同的區塊。

## 已修（兩份寫法不一致，造成或可能造成 bug）

| 位置 | 問題 | 處理 |
|---|---|---|
| `js/app.js` 彈幕設定 | 宣告處和「恢復預設」各寫一份預設值，恢復預設漏了 `sourcePreference`，按了之後彈幕來源變成 undefined | 改成一份 `DANMAKU_DEFAULTS`，兩處共用 |
| `api/sync.js` 帳號資料 | 登入回應（`publicUser`）和 `GET /api/user/profile` 各列一份欄位，預設身分一邊是「一般會員」、一邊是「使用者」 | profile 改用 `publicUser(acc)` 再加三個專屬欄位 |

## 檢查過、不用改

- **各前端模組自己的小工具**（`el`、`esc`、`toast`、`readUser`、`isLoggedIn`、`ensureModal`…）：除了 `js/app.js`，每個檔案都包在自己的 `(function () { … })()` 裡，同名函式互不影響，不會互相覆蓋。專案不用打包工具，這是刻意的寫法。
- **`js/app.js` 內**：沒有同名函式被定義兩次（後面的覆蓋前面的）。
- **後端各模組的 `sendJson`、`requireLogin`、`isRateLimited`、`decodeEntities`**：每支 API 各自一份，行為一致，屬於風格重複，沒有不一致。
- **`api/packs.js`、`api/kazumi.js`、`api/custom-rules.js`、`api/subscriptions-checker.js` 的相似區塊**：是不同端點或不同來源（漫畫／小說、B 站一般／番劇）的變體，內容本來就不同。
- **`js/app.js` 播放器區塊**（隱藏佔位圖、iframe 等重複幾行）：不同播放器各自切換畫面，沒有不一致。

## 之後可以考慮（不急）

- 後端 `sendJson`／`decodeEntities` 抽成共用模組（例如 `api/http-util.js`），減少五到十幾份相同的小函式。
- `js/learn.js` 與 `js/shelves.js` 的 `getSiteInfo`／`isLocalHostname`（第 25 項）完全相同，可移到共用檔。

## 第二次檢查（2026-12-11 晚）

用同一支腳本重掃（含新加的 `js/feedback.js`），再合併下面這些「同一件事寫了好幾份」的地方：

| 合併前 | 問題 | 合併後 |
|---|---|---|
| `/api/site-info` 在 `js/app.js`、`js/shelves.js`、`js/learn.js`、`js/feedback.js` 各 fetch 一次 | 主頁一開就打三次同一支 API；`getSiteInfo`／`isLocalHostname` 在 learn.js 與 shelves.js 一模一樣 | 新增 `js/site-info.js`（`window.WLSiteInfo.get()` 快取、`isLocalHostname()`），四頁都先載入；實測主頁、ACG、學習站、公開書架都只打一次 |
| `OWNER_USER` 清洗規則在 `api/ai.js`、`api/docker.js`、`api/packs.js`、`server.js` 各寫一份 | 有的把 'default' 當沒設、有的沒有，要靠呼叫端自己再判斷 | 新增 `api/owner.js`（`getOwnerUser()` 已把 'default' 當沒設、`cleanUsername()`） |
| `decodeEntities` 在 `api/kazumi.js`、`api/manga.js`、`api/novel.js`、`api/subscriptions-checker.js`、`api/xpath-lite.js` 各一份 | kazumi／manga 不支援數字實體（`&#8220;` 不會還原）；subscriptions-checker 先還原 `&amp;`，`&amp;lt;` 會被多還原成「<」 | 統一用 `api/xpath-lite.js` 的 `decodeHtmlEntities`（一次掃過、名稱與數字實體都支援、超出範圍保留原樣、`&nbsp;` 變一般空白）；subscriptions-checker 先拆 CDATA 再呼叫 |
| `api/docker.js` 的 `readSmallJson` | 和 `api/safe-fetch.js` 的 `readJsonBody` 一樣 | 改用 `readJsonBody(req, 4096)` |

回歸測試：`scripts/test-shared-utils.js`。

順便修掉的 bug：Docker 選單「設定站長帳號」「本地 AI 開關」「一鍵部署／更新」執行 `docker compose` 時，子程序繼承了 8090 啟動當下從 `.env` 讀進來的舊環境變數，而 compose 以環境變數優先，結果容器一直用舊設定；改成 `composeEnv()` 把 `.env` 裡的變數從子程序環境拿掉。

仍維持不合併：各前端模組閉包內的小工具（`el`、`esc`、`toast`、`readUser`…）與各 API 的 `sendJson`（行為一致、彼此不影響）。
