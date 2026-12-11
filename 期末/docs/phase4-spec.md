# 階段 4 規格：Web Push（後端＋Service Worker＋通知權限介面）

> **最終狀態（2026-12-11）**：已完成並部署到 8095（推播已在 Chrome 實測收到）。Q8 改決議（手機／平板，manifest 與 iPhone 加到主畫面教學）也已完成。限制：手機要用 HTTPS 網址才能推播，實際要等 Render 部署後才能在手機上使用。

> 日期：2026-12-10｜依據：`docs/phase0-spec.md` 文末「後續階段」表第 4 列、第二輪（`ENABLE_SCHEDULER`）、第五輪（Render 定位為展示站、資料可能遺失）、第七輪（開工前確認細節）；`docs/handoff-antigravity.md` 第 1.5 節分工。
> 負責：Claude（另一個對話）。同時 Antigravity 在做 3C／3D，**本階段不碰** `js/app.js` 閱覽檯、`acg.html` 主體、three.js／Vue 相關檔案。
> 分支：`claude/phase4-webpush`（用 git worktree 開在獨立資料夾，不切換主資料夾的分支，以免影響 Antigravity），做完測試、審查後才合併 main。
> **狀態：已決議（2026-12-10，使用者：「全部照建議」）：Q1～Q9 全部採「建議」欄的做法。**

---

## 1. 範圍與沿用的決議

- 推播內容＝**階段 2「新書到館」通知**（訂閱資料夾偵測到網站更新、新一集、新章節）。不新增其他推播來源。
- 推播**只限登入帳號**（沿用階段 2 Q5：訂閱與通知本來就只限登入）。訪客在權限介面看到「登入後可開啟推播」。
- 推播訂閱（每台裝置／瀏覽器一筆）存伺服器 NeDB，**不放 localStorage**。
- 所有對外請求經 `api/safe-fetch.js`；推播服務網址另加**白名單**（見 3.3），防止有人登記內網或任意網址當 endpoint 造成 SSRF。
- 盡量不加套件、不用 CDN。
- Render 上重啟會清空 `data/*.db`（第五輪），推播訂閱一起消失、使用者要重新開啟；這是可接受的行為，介面上不另外處理。
- 瀏覽器規定：推播需要安全環境（HTTPS 或 `localhost`）。8090／8095 用 `localhost` 開可以；用區網 IP（`http://192.168.x.x`）開時不支援，介面要顯示原因。

## 2. 已決議的問題（全部採「建議」）

| # | 問題 | 建議 | 另一個選項 |
|---|---|---|---|
| Q1 | 推播加密（RFC 8291 `aes128gcm`）與 VAPID 簽章（RFC 8292，ES256 JWT）怎麼做 | **用 Node 內建 `crypto` 自己寫**（約 150 行，ECDH P-256＋HKDF＋AES-128-GCM＋ES256），用 RFC 8291 附錄的測試向量寫測試腳本 `scripts/test-push.js` 驗證；不加套件 | 加 `web-push` 套件（固定版本），程式少、經過大量使用，但多帶幾個相依套件 |
| Q2 | VAPID 金鑰從哪來 | 環境變數 `VAPID_PUBLIC_KEY`／`VAPID_PRIVATE_KEY`／`VAPID_SUBJECT`；**沒設就在第一次啟動時自動產生並存 `data/vapid.json`**（git 忽略），之後沿用。另附 `node scripts/gen-vapid.js` 印出一組給 `.env` 用 | 沒設環境變數就**停用推播**（介面顯示「此站台未開啟推播」），必須手動設 `.env` |
| Q3 | 什麼時候送推播 | **只有背景排程**（`ENABLE_SCHEDULER=true`）偵測到新通知才推；使用者自己按「立即檢查」時人就在頁面上，不推（避免重複），結果照舊進鈴鐺 | 手動檢查與排程都推 |
| Q4 | 一次多筆更新怎麼推 | **同一輪掃描、同一使用者合併成一則**：1 筆就顯示該作品標題＋副標；多筆顯示「新書到館：3 筆更新」＋前 2 個標題。用同一個 `tag` 讓新的取代舊的，不會疊一整排 | 每一筆通知各推一則 |
| Q5 | 推播要不要顯示作品名稱 | **顯示**（推播服務只看到加密內容，但鎖定畫面會顯示）；在推播設定加一個「鎖定畫面隱藏內容」開關，開了就只推「有 N 筆新書到館」 | 一律只推數量，不顯示名稱，不做開關 |
| Q6 | 點推播之後去哪 | **開本站主頁並捲到「新書到館」區塊**（已有本站分頁就聚焦那個分頁），不直接開外部網址；單筆時把該通知標為已讀 | 單筆直接開該作品的網址，多筆才開主頁 |
| Q7 | 通知權限介面放哪 | **兩處**：(a) 通知鈴鐺浮層底部一行「在這台裝置開啟推播」（已開就不顯示）；(b) 訂閱資料夾面板新增「推播通知」區塊：本裝置開關、「傳送測試推播」、已登記裝置清單（瀏覽器＋登記日期，可個別移除）、Q5 的隱藏內容開關。**一定要使用者按按鈕才跳瀏覽器權限詢問**，不在載入時自動問 | 只放在外觀與版面設定抽屜裡一個開關 |
| Q8 | Service Worker 做到什麼程度 | **只做推播**（`push`／`notificationclick`），不做離線快取、不做 PWA 安裝 | 加 `manifest.webmanifest` 讓網站可「加到主畫面」——iPhone／iPad（iOS 16.4+）**只有加到主畫面後才收得到 Web Push**，不做的話 iOS 收不到 |

> **Q8 改決議（2026-12-10，使用者：「Q8 改一下，讓手機平版也能收」）**：改採「另一個選項」——加 `manifest.webmanifest`（`display: standalone`、`start_url: /index.html`）與 PNG 圖示（`images/icons/icon-192.png`、`icon-512.png`、`apple-touch-icon.png`，由 `favicon.svg` 轉出、補深色底），三個頁面（主頁、ACG、登入）都加 `<link rel="manifest">`、`apple-touch-icon` 與 `theme-color`。iPhone／iPad 在 Safari 沒加到主畫面時，權限介面與鈴鐺浮層改顯示「分享 → 加入主畫面」的教學。**限制**：手機與平板必須用 HTTPS 網址開啟（區網 IP 的 http 不是安全環境，Android 也一樣不能推播），所以實際要等階段 5 部署到 Render 才能在手機上用；Android 的 Chrome／Edge／Firefox 不用加到主畫面也能收。仍然不做離線快取。

| Q9 | 8095 Docker 要不要開背景排程 | 8095 目前 `.env` 沒開 `ENABLE_SCHEDULER`，**不開就永遠不會有推播**。建議 8095 的 `.env` 加 `ENABLE_SCHEDULER=true`（8090 展示站維持關，避免第二輪說的「多個站台重複爬同一來源」） | 維持不開，只用「測試推播」驗證功能；Render 的設定留到階段 5 再決定 |

## 3. 後端

### 3.1 資料

`api/db.js` 新增 `pushDb`（`data/push.db`），每人一筆：

```json
{
  "user": "username",
  "hideContent": false,
  "devices": [
    {
      "id": "pd_xxx",
      "endpoint": "https://fcm.googleapis.com/fcm/send/...",
      "keys": { "p256dh": "base64url", "auth": "base64url" },
      "label": "Chrome / Windows",
      "createdAt": "ISO",
      "lastSuccessAt": null,
      "failCount": 0
    }
  ],
  "updatedAt": "ISO"
}
```

- 每人最多 **10 台裝置**，超過時移除最久沒成功送達的。
- 同一個 `endpoint` 重複登記＝更新 keys，不新增。
- 刪帳號（`api/sync.js` 刪帳號流程）一併刪 `pushDb`；**完整帳號備份不含推播訂閱**（綁定裝置，還原到別台沒意義），`hideContent` 設定要不要進備份見實作時再確認。
- 登出時前端先把本裝置的訂閱移除（`DELETE`），再清 token。

### 3.2 API（`api/push.js`，路由前綴 `/api/push`）

| 方法 | 路徑 | 說明 |
|---|---|---|
| GET | `/api/push/config` | 免登入。回 `{ enabled, publicKey }`；推播停用時 `enabled:false` |
| GET | `/api/push/devices` | 登入。回裝置清單（不回 keys）與 `hideContent`，並標示哪一筆是目前這台（前端帶自己的 endpoint 比對） |
| POST | `/api/push/subscribe` | 登入。body＝瀏覽器 `PushSubscription.toJSON()`＋`label`；驗證 endpoint 白名單、keys 格式與長度 |
| POST | `/api/push/unsubscribe` | 登入。body `{ endpoint }` 或 `{ id }` |
| POST | `/api/push/test` | 登入。對自己所有裝置（或指定 id）送一則測試推播；同帳號冷卻 30 秒 |
| PUT | `/api/push/settings` | 登入。`{ hideContent }` |

- `/api/push` 加進 `js/app.js` 的 `AUTH_PREFIXES`（兩邊都會改這一行，後合併的一方解衝突）。
- body 上限 8 KB（`readJsonBody`）。

### 3.3 送出推播

- `sendPush(user, payload)`：對該使用者每台裝置加密 payload → `POST endpoint`（經 `safeFetchText`，帶 `TTL: 86400`、`Urgency: normal`、`Content-Encoding: aes128gcm`、`Authorization: vapid t=…, k=…`）。
- **endpoint 白名單**（只接受 `https:`）：`fcm.googleapis.com`、`*.push.services.mozilla.com`、`*.notify.windows.com`、`web.push.apple.com`、`*.push.apple.com`。不在白名單的登記一律拒絕。
- 回 `404`／`410` → 刪除該裝置；其他錯誤 `failCount+1`，連續 5 次失敗刪除。
- payload 只放 `{ title, body, tag, url, notifIds }`，`url` 一律是本站相對路徑。
- 觸發點：`api/subscriptions.js` 的 `runScheduledScan` 在每位使用者掃描完後，若該輪 `appendNotifications` 新增 >0 筆，呼叫 `sendPush`（依 Q3、Q4）。推播失敗不影響站內通知寫入。

## 4. 前端

- **`/sw.js`**（放根目錄，scope `/`）：`push` 事件顯示通知（圖示用 `favicon.svg`）；`notificationclick` 聚焦或開啟本站。`server.js` 靜態白名單目前根目錄只允許 html／ico／svg，要**單獨放行 `sw.js`**，並回 `Cache-Control: no-cache`。
- **`js/push.js`**（新檔）：偵測支援度（`serviceWorker`、`PushManager`、`Notification`、安全環境）→ 註冊 SW → 按鈕觸發 `Notification.requestPermission()` → `pushManager.subscribe({ userVisibleOnly:true, applicationServerKey })` → 送後端。各種狀態的提示文字：不支援、非安全環境、權限被封鎖（教使用者去網址列旁邊重新允許）、未登入、站台未開啟推播。
- 介面依 Q7 接到 `js/notifications.js` 的鈴鐺浮層與訂閱資料夾面板（`js/notifications.js` 只加掛載點，邏輯放 `js/push.js`）；樣式放 `css/push.css` 或併入既有 CSS（實作時看大小決定）。
- 主頁與 ACG 頁都載入 `js/push.js`（改 `index.html`／`acg.html` 的 `<script>` 與 `?v=`）；SPA 換頁後掛載點要重掛。
- 四色系 × 淺深色、375／768／1440／1920 寬度檢查。

## 5. 測試

- `scripts/test-push.js`：RFC 8291 測試向量（加密結果逐位元組比對）、VAPID JWT 可用公鑰驗簽、白名單拒絕內網與非白名單網址。
- 暫存複本實際啟動：Chrome 在 `localhost` 開啟推播 → 「傳送測試推播」收到 → 手動把排程間隔調短跑一次掃描收到合併推播 → 點推播開到主頁「新書到館」→ 撤銷權限／移除裝置後不再收到 → 刪帳號後 `push.db` 清掉。
- 權限：訪客、未登入、別人的裝置 id 都擋得住。

## 6. 合併注意（與 3C／3D 並行）

- 兩邊都會動：`index.html`／`acg.html` 的 `<script>`、`?v=`、`js/app.js` 的 `AUTH_PREFIXES`、`docs/rebuild-spec.md`。後合併的一方先 `git fetch`、把 main 合進自己分支解衝突。
- 階段 6 待修清單新增項目時編號接續（目前到 14）。
- 完成後同步更新 `docs/rebuild-spec.md`、`.env.example`（VAPID 與 `ENABLE_SCHEDULER` 說明）、新手導覽相關內容留給階段 6 第 1 項。
