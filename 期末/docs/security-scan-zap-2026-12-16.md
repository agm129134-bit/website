# ZAP 安全掃描總整理（2026-12-16）

工具：ZAP 2.17.1（Checkmarx 版桌面程式＋官方 Docker 映像 `ghcr.io/zaproxy/zaproxy:stable`）。
結論：**三次掃描都沒有找到真正的漏洞**。唯一的「高風險」是誤報；值得做的只有補兩個安全標頭（HSTS、CSP）。

## 一、三次掃描比較

| | 第 1 次 | 第 2 次 | 第 3 次 |
|---|---|---|---|
| 對象 | Render 展示站 `web-library-qufr.onrender.com` | 同左 | 本機測試站（獨立 Docker 容器、空資料、無金鑰） |
| 方式 | 學校電腦 ZAP 桌面版，傳統爬蟲 | 同左＋AJAX Spider | 這台電腦跑 ZAP Docker，自動化計畫 |
| 有沒有登入 | 沒有（卡在登入頁） | 沒有 | 有，用測試帳號 token（`X-WL-Token` 標頭） |
| 有沒有主動攻擊 | 沒有，只被動看回應 | 沒有 | 有，主動掃描 8 分 37 秒 |
| 掃到的網址 | 14 | 20 | 178（爬蟲）＋預先送出的 32 個頁面／API 請求 |
| 警示數 | 6 種 | 6 種（同第 1 次） | 9 種 |
| 高風險 | 0 | 0 | 1（誤報） |

不對 Render 跑主動掃描的原因：主動掃描會送出幾千個請求，可能觸發限流、用掉免費額度，還會寫入垃圾帳號和收藏。

## 二、所有警示與結論

| 風險 | 警示 | 出現在 | 結論 | 處理 |
|---|---|---|---|---|
| 高 | SQL 注入（`POST /api/bookmarks` 的 `id`、`note`、`tags`） | 第 3 次 | **誤報**。資料庫是 NeDB，沒有 SQL；查詢只用 `{ user: 登入者 }`，傳入的值都當字串存（`api/sync.js` 收藏 POST）。ZAP 比對 `1 AND 1=1` 和 `1 AND 1=2` 的回應，但回應裡的 `savedAt` 每次都不同，所以被誤判成注入成功。 | 不用修 |
| 中 | 沒設 CSP 標頭 | 1、2、3 | 屬實。CSP 能限制頁面只載入允許來源的程式，是擋 XSS 的第二道防線。 | **建議做**：先用 `Content-Security-Policy-Report-Only` 只回報不攔截，確認內嵌 script、外部封面圖、YouTube／Bilibili iframe 都列進白名單再正式開 |
| 中 | 跨網域設定（CORS `Access-Control-Allow-Origin: *`） | 1、2、3 | 屬實但風險低。登入靠 `X-WL-Token` 標頭而非 cookie，別的網站無法冒用登入身分；靜態檔本來就公開。當初是為了篡改猴跨站呼叫才開的（`server.js` 靜態檔、`api/sync.js` 的 `sendJson`）。 | 可以不動 |
| 低 | 沒設 HSTS 標頭 | 1、2 | 屬實。Render＋Cloudflare 已強制 HTTPS，只是少了「以後一律走 HTTPS」的標頭。本機測試站走 http，所以第 3 次不會報。 | **建議做**：`server.js` 安全標頭處加 `Strict-Transport-Security: max-age=31536000`（只在 HTTPS 時送） |
| 低 | 洩漏內網 IP `192.168.1.5` | 3 | **誤報**。是 `js/shelves.js` 公開網址輸入框的 placeholder 範例文字。 | 不用修（想避免被掃到可改成 `http://192.168.x.x:8095`） |
| 低 | Unix 時間戳外洩 | 3 | 誤報，是 `app.js` 與 `hls.min.js` 裡本來就有的數字。 | 不用修 |
| 資訊 | 可疑註解 | 1、2、3 | HTML／JS 註解寫了 API 路徑與登入流程，但這些從前端程式本來就看得到，不是機密。 | 不用修 |
| 資訊 | Cache-Control 未設定 | 1、2 | manifest 等靜態檔，內容不敏感。 | 不用修 |
| 資訊 | 現代網頁應用程式 | 1、2、3 | ZAP 提示改用 AJAX Spider，第 2、3 次已用。 | 不用理 |
| 資訊 | 偵測到登入請求 | 3 | ZAP 認出 `/api/user/login`，提示而已。 | 不用理 |
| 資訊 | User-Agent 測試 | 3 | 換不同瀏覽器標頭時回應不同，沒有安全問題。 | 不用理 |

## 三、第 3 次掃描的範圍

- 測試站：`127.0.0.1:8099`，容器 `web-library-zaptest`、資料卷 `web-library-zaptest-data`，與 8095 私用站、Render 完全分開。
- 主動掃描測了 SQL 注入、XSS、路徑穿越、指令注入等，除上面的誤報外沒有打中任何一項。
- **刻意排除、沒有掃到的端點**：
  - 會替使用者抓外部網站的代理：`/api/kazumi`、`/api/manga`、`/api/novel`、`/api/reader`、`/api/bangumi`、`/api/rules`、音樂搜尋、`/api/subscriptions/check`、AI 測試／摘要、收藏截圖、上游公告、推播測試、`/api/docker`。避免透過測試站大量打第三方網站。這些端點主要風險是 SSRF，已由 `safe-fetch.js` 防護並在階段 1 測過（見 `phase1-a-report.md`）。
  - 會讓測試帳號失效的端點：`/api/user/delete`、`logout`、`clear`、`reset-password`。

## 四、待辦

1. 加 HSTS 標頭（一行，低風險）。
2. CSP 先上 Report-Only，觀察後再正式開。
3. ~~刪除測試站~~：已於 2026-12-16 刪除容器、資料卷與 `zapnet` 網路。要重掃時照第三節重建（同映像、新資料卷、只綁 127.0.0.1）。
