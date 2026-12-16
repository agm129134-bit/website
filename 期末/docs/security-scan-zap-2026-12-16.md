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

## 四、修正與複掃（同日）

1. **CSP 寬鬆版**：`server.js` 的 `CSP_HEADER`，所有回應都帶。script 允許 `'unsafe-inline' 'unsafe-eval'`（約 400 個內嵌 onclick、學習頁 Vue 需要 eval）；img／media／connect／frame 允許 `*`（封面、hls 直連、站內嵌入）；收緊 `object-src 'none'`、`base-uri 'self'`、`form-action 'self'`、`frame-ancestors 'self'`。
2. **拿掉 `savedAt`**：儲存收藏／書櫃／音樂的 API 回應不再帶每次都變的時間戳（前端與篡改猴都沒用到）。
3. **瀏覽器驗證**：訪客與登入後跑過首頁、登入頁、ACG、學習頁、公開書架；外部封面、Vue、YouTube／Bilibili 嵌入、Bangumi API、blob worker 都正常，0 個 CSP 違規；刻意插入的 `<object>` 確實被擋。
4. **複掃結果**（同一份計畫，登入＋主動掃描）：SQL 注入誤報消失，「沒設 CSP」消失；改報 4 項「CSP: Wildcard Directive／script-src unsafe-inline／script-src unsafe-eval／style-src unsafe-inline」（中），這是寬鬆版必然會有的。其餘與第 3 次相同。要消除這 4 項需做嚴格版 CSP（內嵌事件改 addEventListener、內嵌 script 抽檔、Vue 改預先編譯的寫法）。

## 五、第二輪修正（同日，`492eaca`、`51fe422`）

1. **移除 CORS**：所有 `Access-Control-Allow-*` 標頭都拿掉（`server.js` 靜態檔、`api/sync.js`、`manga`、`novel`、`kazumi`、`rules-catalog`、`docker`）。篡改猴只用 `GM_xmlhttpRequest`（不受 CORS 限制），`app.js` 探測 8090 用 `no-cors`，所以沒有任何功能需要 CORS；拿掉後別的網站的頁面也讀不到 API。
2. **HSTS**：HTTPS 時（`X-Forwarded-Proto: https`）送 `Strict-Transport-Security: max-age=31536000`；http 不送（瀏覽器本來也忽略）。
3. **Cache-Control**：`/api/*`、HTML、manifest、404 頁一律 `no-cache, no-store, must-revalidate`；原本只寫 `no-store` 的路由（site-info、ai、announcements、packs、public-shelf、push、subscriptions）統一成同一個值。JS／CSS／圖片維持原本的快取。
4. **內網 IP 範例**：公開書架設定的 placeholder 改成 `http://192.168.x.x:8095`。
5. **驗證**：測試容器檢查標頭（跨網域預檢不再拿到許可）；瀏覽器跑過各頁，註冊、存讀收藏、規則、訂閱 API 正常，只有原本就有的站長限定 403 與 Google favicon 404。已部署到 8095 與 Render。

## 六、最終掃描結果

| 警示 | 風險 | 本機測試站（登入＋主動） | 8095（被動） | Render（被動） | 說明 |
|---|---|---|---|---|---|
| SQL 注入 | 高 | ✅ 消失 | — | — | 已修 |
| 沒設 CSP | 中 | ✅ 消失 | ✅ 消失 | ✅ 消失 | 已修 |
| CORS `*` | 中 | ✅ 消失 | ✅ 消失 | ✅ 消失 | 已修 |
| 沒設 HSTS | 低 | — | — | ✅ 消失 | 已修（只有 HTTPS 會檢查） |
| Cache-Control | 資訊 | — | — | ✅ 消失 | 已修（只有 HTTPS 會檢查） |
| 內網 IP | 低 | ✅ 消失 | 剩 1 | — | 8095 的 `/api/site-info` 回傳站長設定的分享網址 `192.168.x.x:8095`；是刻意給分享連結用的，能讀到的人本來就是用這個位址連進來的。改設網域就不會報 |
| CSP 太寬（4 項：萬用字元、script unsafe-inline、unsafe-eval、style unsafe-inline） | 中 | 有 | 有 | 有 | 寬鬆版必然會有，要消除需做嚴格版 |
| Unix 時間戳 | 低 | 有 | 有 | 有 | 誤報：`app.js` 的 Unsplash 圖片編號（`photo-1544716278…`）與 `hls.min.js` 的影片格式代碼（`avc1` = 1635148593），不是時間 |
| 可疑註解 | 資訊 | 有 | 有 | 有 | 程式註解提到 user／API 路徑；這些在前端程式本來就看得到，註解是專案的說明文件，不移除 |
| 現代網頁應用程式、偵測到登入請求、User-Agent 測試 | 資訊 | 有 | 有 | 有 | ZAP 的提示，不是問題 |

**結論**：能修的都修了；剩下的中風險只有「CSP 太寬」（要做嚴格版才會消失），低風險與資訊類都是誤報或刻意設計。

## 七、嚴格版 CSP（同日，`7813f5d`）

- 規格 `docs/csp-strict-spec.md`，Antigravity 實作，回報 `docs/csp-strict-agy-report.md`。
- `CSP_HEADER` 改為 `script-src 'self'; style-src 'self'`（拿掉 unsafe-inline、unsafe-eval）；其餘同前。
- 內嵌事件改 `data-on-*`＋`js/csp-actions.js`（只呼叫 `WLActions.register` 登記過的函式）；內嵌 script／style／`<style>` 全部移到檔案；Vue 改 runtime 版＋預先編譯模板。
- **Claude 審查時修正**：`data-style` 第一次套用改成「只補 JS 還沒設過的屬性」，避免 MutationObserver 稍後執行時蓋掉 JS 剛設的值（例如剛產生就被改成顯示的區塊又被藏起來）。
- **驗收**：
  - 自我檢查（內嵌事件、無 src 的 script、style 屬性、`<style>`、`javascript:`、動態 `<style>`）全部 0；167 個動作名稱全部有登記。
  - 測試容器與 main 版並排比對：首頁／ACG 的可點元素一對一對應、頁面文字相同；學習站、遊戲專區（18 張卡）、觀看紀錄的 Vue 畫面與 main 完全相同；四頁截圖逐像素比對只差測試帳號名稱。
  - 實際操作：登入頁三張表單切換、行事曆星期切換、換色系、新手導覽、無縫換頁（首頁→ACG）後按鈕可用、卡片底部動作列不會誤開書，全程 0 個 CSP 違規、0 個 JS 錯誤。
  - 已部署 8095 與 Render，訪客瀏覽首頁、ACG、學習站、公開書架 0 違規、0 錯誤。
- **ZAP 預期**：`script-src unsafe-inline`、`script-src unsafe-eval`、`style-src unsafe-inline` 三項消失；`Wildcard Directive` 仍在（`img/media/connect/frame-src *`，見規格第 1 節）。結果見第八節。
- agy 順帶發現（未修）：`index.html` 書籤表單 Modal 標題附近有一個多餘的 `</h6>`。

## 八、嚴格版 CSP 上線後的最終掃描（使用者以 ZAP 桌面版掃 Render）

**掃描設定**：ZAP 2.17.1 桌面版、Automated Scan、`https://web-library-qufr.onrender.com`、Scan Policy「Dev Standard」、傳統爬蟲＋AJAX Spider（Chrome Headless）。共 24 個端點，警示全部來自被動掃描。

**第一次重掃（19:24）是無效的**：報告仍列出 `script-src unsafe-inline`、`unsafe-eval`、`style-src unsafe-inline`。查報告裡被標記的回應，`Date` 標頭都是 10:22 UTC（台灣 18:22），帶的還是寬鬆版 CSP。原因是 ZAP 桌面版沿用了 18:21 開的 Session，會把舊的掃描結果累積進報告。當時 Render 實際送出的已經是嚴格版。

**改開新 Session 重掃（19:31）**：報告裡的回應都是 11:26 UTC 取得、帶嚴格版 CSP。

| 警示 | 風險 | 早上第一份（14:06） | 寬鬆版 CSP 後（18:27） | 最終（19:31） |
|---|---|---|---|---|
| 沒設 CSP | 中 | 有 | 消失 | 消失 |
| 跨網域設定（CORS `*`） | 中 | 有 | 消失 | 消失 |
| 沒設 HSTS | 低 | 有 | 消失 | 消失 |
| 請重新檢查 Cache-Control | 資訊 | 有 | 消失 | 消失 |
| CSP: script-src unsafe-inline | 中 | — | 有 | **消失** |
| CSP: script-src unsafe-eval | 中 | — | 有 | **消失** |
| CSP: style-src unsafe-inline | 中 | — | 有 | **消失** |
| CSP: Wildcard Directive | 中 | — | 有 | 有（刻意保留） |
| 可疑註解 | 資訊 | 有 | 有 | 有 |
| 現代網頁應用程式 | 資訊 | 有 | 有 | 有 |

**結論**：Render 展示站最終只剩 1 項中風險（CSP 萬用字元）與 2 項資訊提示，沒有高、低風險。剩下的萬用字元來自 `img-src`、`connect-src`、`frame-src`、`media-src` 的 `*`，是「收藏任意網站、站內嵌入、hls 直連」的功能需要；要消除只能改成封面全部走伺服器代理，或拿掉站內嵌入任意網站（見 `docs/rebuild-spec.md` 7.1）。

**報告檔案位置**：

| 報告 | 位置 |
|---|---|
| 早上第一份（Render，傳統爬蟲） | 使用者上傳，未另存 |
| AJAX Spider 版（Render） | 使用者上傳，未另存 |
| 寬鬆版 CSP 後（Render，18:27） | `F:\網站系統設計\2026-12-16-ZAP-Report-.html`（檔案在 19:24 被覆寫成「沿用舊 Session」的那份，內容含舊警示，僅供對照） |
| **最終版（Render，19:31，新 Session）** | **`F:\網站系統設計\2026-12-16-ZAP-Report-最終-嚴格版CSP.html`** |
| 報告的樣式檔（兩份 HTML 共用） | `F:\網站系統設計\2026-12-16-ZAP-Report-\`（同資料夾的 `-2` 是相同內容的副本） |
| Claude 用 Docker 跑的 8095、Render、本機測試站報告 | 當時存在 Claude 的暫存資料夾，已在對話中傳給使用者 |

## 九、待辦

1. ~~HSTS~~：已上（第五節）。
2. ~~CSP~~：嚴格版已上（第七節）；只剩 `Wildcard Directive`，要消除需收窄圖片／iframe 來源（功能取捨，未決議）。
3. ~~刪除測試站~~：測試容器與 `zapnet` 網路都已刪除。要重掃時照第三節重建（同映像、新資料卷、只綁 127.0.0.1）。
4. ~~ZAP Docker 映像~~：已刪除。要重掃時從官方下載頁列的 `ghcr.io/zaproxy/zaproxy:stable` 重新抓。
5. ZAP 的 AJAX Spider 對 8095 掃到 1,786 個網址，雖設 5 分鐘上限仍跑了 51 分鐘；三個 ZAP 同時跑會記憶體不足（OOM），之後一次只跑一個。
