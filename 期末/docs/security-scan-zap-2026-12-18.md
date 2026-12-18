# ZAP 登入後主動掃描：Render 展示站（2026-12-18）

工具：ZAP 2.17.1 桌面版（Java 21），用 REST API 操作。
對象：`https://web-library-qufr.onrender.com`（部署倉庫 `48adeac`：階段 7 桌寵上線、導覽列修正之後的版本）。
結論：**沒有找到真正的漏洞**。0 個高風險；中風險只有已知的「CSP 萬用字元」；低風險和資訊類都是誤報或刻意的設計。

## 一、掃描方式

- **登入**：使用者在 ZAP 開的代理 Chrome 裡自己註冊並登入測試帳號 `test`，然後手動瀏覽首頁、收藏、ACG、學習站、通知、AI 設定。ZAP 錄到 100 則請求，其中 21 則 API 請求帶 `X-WL-Token`。
- **爬蟲**：傳統 spider，限 3 分鐘，跑完共 191 則。
- **主動掃描**：預設規則，每台主機 2 條執行緒，上限 40 分鐘。實際花了 15 分鐘，24 條規則全部跑完，送出 7,771 個請求。主動掃描會重送錄到的請求，所以登入 token 會一起送出。
- **token 全程有效**：`/api/user/bookmarks` 的 149 個請求中，帶 token 的有 137 個回 200，掃描最後幾個也是 200。10 個 403 是注入字串（例如 `user=test AND 1=1 --`、`;cat /etc/passwd;`）被前端 WAF 回 HTML 擋下，不是 app 回的。
- **刻意排除**：`/api/user/logout`、`delete`、`clear`、`reset-password`、`register`，以免帳號失效，也避免灌垃圾帳號。

## 二、警示與結論

| 風險 | 警示 | 數量 | 結論 |
|---|---|---|---|
| 中 | CSP: Wildcard Directive | 14 | 已知、刻意的設計。`img/media/connect/frame-src *`，用來顯示外部封面、hls 直連和站內嵌入（見 `csp-strict-spec.md` 第 1 節）。`script-src`／`style-src` 已經是只允許 `'self'` 的嚴格版，12-16 那三項 unsafe-inline／unsafe-eval 都沒再出現 |
| 低 | 時間戳記洩漏 - Unix | 43 | 誤報。是 `app.js` 的 Unsplash 圖片編號和 `hls.min.js` 的格式代碼，與 12-16 相同 |
| 資訊 | 可疑註解 | 16 | 註解裡寫了 API 路徑，這些在前端本來就看得到 |
| 資訊 | sessionStorage／localStorage 內容 | 11 | `currentUser`、播放器音量、自訂規則等，都是一般 UI 狀態。登入 token 不在其中被報出 |
| 資訊 | URL 內含敏感資訊 | 5 | `?user=test`、`?username=test` 是使用者名稱，不是密碼或 token。後端以 token 判斷身分，改成別人的名稱會被拒絕 |
| 資訊 | 現代網頁應用程式、偵測到登入請求、Session 管理回應 | 6 | ZAP 的提示，不是問題 |

主動掃描跑的 24 條規則包含：SQL 注入、作業系統命令注入（含時間盲注）、伺服器端程式碼注入、SSTI（含盲注）、CRLF、XXE、XPath、遠端檔案引入、外部重新導向、參數竄改、雲端 metadata 等，**沒有一項打中**。
注意：這台 ZAP 的預設規則**沒有 XSS 和路徑穿越**（大概是這兩個附加元件沒裝或沒啟用）。這兩項以 12-16 第 3 次掃描（本機測試站，沒打中）和嚴格版 CSP 作為依據。下次要補的話，先在 ZAP 的 Marketplace 裝「Active scanner rules」再掃。

## 三、和 12-16 比較

- 12-16 第 3 次掃描（本機測試站）的 SQL 注入誤報已經消失，這次在正式站也沒有出現。
- 12-16 的 CSP unsafe-inline／unsafe-eval 三項已經消失（嚴格版 CSP `7813f5d`）。
- 這是第一次對 Render 做「登入後＋主動」掃描。之前對 Render 只做過被動掃描。

## 四、附註

- HTML 報告沒有放進專案，只存在當次 scratchpad（`render-auth-scan-2026-12-18.html`）。報告裡沒有 token 和密碼。
- 掃描可能在 Render 的 `test` 帳號留下垃圾收藏或資料。下次同步 Render 時會清空。
