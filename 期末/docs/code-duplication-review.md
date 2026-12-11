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
