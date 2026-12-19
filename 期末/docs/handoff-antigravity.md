# 交接檔：給 Antigravity 接手做完剩下的階段（2026-12-10）

> 寫給接手的 Antigravity。專案在 `D:\網頁圖書館\website\期末`（git repo 根目錄是 `D:\網頁圖書館\website`，main 已推到 GitHub `origin`）。所有介面文字、註解、commit 訊息用**繁體中文（台灣用語）**。
> 目標：做完階段 3C、3D、4、5、6，最後整理文件。每一段開工前都要先和使用者確認細節（見第 3 節）。


## 0. 最新交接（2026-12-10 晚，Claude 用量到 10% 停手）

**2026-12-19（Claude）安全升級**：查 2026-12-09 Node.js 安全更新（22.24.0／24.24.0／26.15.0，17 個 CVE：http2 伺服器、TLS 伺服器／對外連線、PEM 金鑰、net BlockList、proxy 錯誤訊息、權限模型）。逐條比對程式碼：本站只開一般 http（HTTPS 由 Render／外層處理）、對外 https 用預設驗證、推播金鑰是 JWK，**沒有一條直接打到**；但 Docker 原本用已停止支援的 `node:20-alpine`、Render 的 `NODE_VERSION` 也是 `"20"`，所以全部升到 Node 24：`Dockerfile` 改 `node:24-alpine`、`scripts/publish-deploy.js` 產生的 `render.yaml` 改 `NODE_VERSION: "24"`、`package.json` 加 `engines: { node: ">=24.24.0" }`。`npm audit` 唯一警告是 vue 3.5.13（`@vue/server-renderer` XSS，本站沒用 SSR、Docker 也不裝 devDependencies，實際不受影響），仍把開發套件與 `js/vendor/vue.runtime.global.prod.js` 一起升到 3.5.48 並重跑 `npm run build:vue`（新版編譯結果要配新版 runtime，兩者必須同版），vue／`vue-templates.js`／`app.js` 快取版本號換 `20261219_vue`；學習站、觀看紀錄、遊戲專區（搜尋篩選）實測正常。前端第三方檔案（bootstrap、hls.js、jszip、three、gsap、driver.js）另外用版本清單跑 audit 都沒有漏洞。首頁 Bangumi 卡片的 twemoji 星星備用圖改用本機 `images/star-fallback.png`（CC-BY 4.0，授權在 `js/vendor/LICENSES/twemoji-graphics.txt`），網站前端不再從 CDN 載入任何檔案（篡改猴的 html2canvas 1.4.1 仍走 jsdelivr，固定版本）。main `7c0717b`、`999848e`；8095 已重建（容器 Node v24.24.0）；部署倉庫 `5526529`、之後再同步一次，Render log 確認 `Using Node.js version 24.24.0 via environment variable NODE_VERSION`（Render 資料因兩次同步清空）。本機 Node 也從官網 MSI 升到 24.24.0（winget 的 `OpenJS.NodeJS.24` 當時最新只有 24.22.3，還沒修）。之後 Node 出安全更新：本機裝新版、`docker compose build --pull && docker compose up -d`（要加 `--pull`，否則會沿用本機快取的舊 `node:24-alpine`）、Render 重新部署即會用最新 24.x。

**2026-12-18（Claude）**：階段 7 全部完成並上線——agy 做的 7B／7C／7D 經 Claude 審查修正，7A 補齊 8 位 AI 娘 × 7 狀態共 56 張圖（`idle` 改用同一張表情表的 listening 格，避免眨眼／說話閃換姿勢；agy 原始單張 idle 留在 F 槽未進專案），加「AI 館員桌寵登場」公告，`app.js`／`ai-summary.js`／桌寵檔案快取版本號換 `20261218_mascot`。main `75dd4df`（`feat/phase7-ai-mascot` 已快轉合併）；8095 已重建、部署倉庫 `4bf1f15` 與 Render 已同步。首頁導覽列 992–1499px 撐出橫向捲軸已修（`d21cf46`，這段寬度按鈕只留圖示；8095 已重建、部署倉庫 `fa51cd6` 與 Render 已同步）。ACG 頁導覽列約 1024px 寬時按鈕文字被擠成直排的問題已修（`ea51e5a`：按鈕不換行，992–1279px 只留圖示；8095 已重建、部署倉庫 `48adeac` 與 Render 已同步，Render 資料因此清空）。同日對 Render 跑了 ZAP 登入後主動掃描：0 個高風險，中風險只有已知的 CSP 萬用字元，其餘是誤報。這台 ZAP 沒有 XSS 和路徑穿越規則，詳見 `docs/security-scan-zap-2026-12-18.md`。桌寵加了大小設定（小／標準／大／特大／超大，`96cd6e7`、`cd61482`）、對話窗放大到 420×560（`4be9da3`）；AI 館員問答加話題限制、拒絕有害內容、不透露系統設定（`3fc988f`）；桌寵與縮小膠囊自動避開回到頂端按鈕（`9372538`）。8095 已重建、部署倉庫 `7968b0c` 與 Render 已同步，Render 資料再次清空。agy 做的 8 位 AI 娘待機彩蛋動畫（`6cd4f80`）經 Claude 審查，修正卸載時狀態沒重置導致眨眼／彩蛋卡住、拆幀原始檔加入 `.gitignore`／`.dockerignore`（`da55116`），已快轉合併 main；部署倉庫 `12562c9` 與 Render 已同步（Render 資料再次清空），8095 已重建。

**2026-12-16（Claude）**：動畫播放器內嵌畫面不再被裁切／偏小（內嵌框與直連影片鋪滿播放區，只有 Bilibili 裁切；快取版本號換 `20261217_player`），main `26af66e`；8095 已重建、部署倉庫與 Render 已同步到 `26af66e`。

**2026-12-15（Claude）**：排序修正——「最新收藏」不再強制置頂排前面，只有「置頂優先」才排並顯示分隔，main `1422105`；8095 已重建、部署倉庫與 Render 已同步到 `1422105`。

**2026-12-15（Claude）**：篡改猴 1.14.0（「存到」選單可移除用不到的站），main `bc8dab9`；8095 已重建、部署倉庫與 Render 已同步到 `bc8dab9`。

**2026-12-12 狀態（Claude）**：main `8bf0026` 之後的 docs commit；8095 已重建；部署倉庫與 Render 已同步到 `8bf0026`（Render 每次同步都會重新部署並清空資料，**同步前要先問使用者**）。這天修的內容細節見 `docs/rebuild-spec.md` 文末「2026-12-12 修正與新增」，重點：
- 登入／推播：重開網頁重跳導覽（改以伺服器 `tourSeen` 為準）、Chrome 預先載入造成登入資料消失（authGuard 的 `prerenderingchange`）、推播不再因一次沒讀到登入或伺服器資料清空就被取消（同帳號自動重新登記）、Chrome 自己弄丟推播訂閱時開頁自動靜默重新訂閱（權限仍允許且使用者沒手動關閉才補）、推播提示圖示與無痕視窗說明。
- 站務公告：自架站每小時讀官方部署倉庫的 `announcements.json`（`UPSTREAM_ANNOUNCEMENTS_URL`，填 off 關閉），站長也能在「訂閱資料夾與追更管理」視窗用「本站接收官方公告」開關（`/api/announcements/upstream`、`data/site-settings.json`）。**發公告的方式不變**：在 `announcements.json` 加一筆 → commit／push → 同步部署倉庫；別人的站最多一小時內收到（他的程式要是 12-12 之後的版本）。
- ACG：集數依線路分頁、「切換來源」真的切換到同一集、7sefun 換線路取直連、劇院標題不截斷、AI 解說只送片名且疊在最上層、Ctrl+K 疊在漫畫／播放視窗上、深色視窗按鈕顏色；Bangumi 舊版搜尋 API 失效改用 v0（選集視窗「辨識中」不再卡住整個視窗），`/calendar` 很慢所以狀態探測與時間表分開抓。
- 主頁：卡片（極簡）版面的書本按鈕可開書頁看摘要與 AI 摘要；訂閱資料夾不限 20 個。
- Docker 選單（只在 8090）：「Ollama 埠號」可直接改，自動改 `.env` 並重建 8095。
- 分享用網址：站長可在「公開書架設定」視窗直接填（`/api/site-info/public-url`，存 `data/site-settings.json`，優先於 `.env` 的 `PUBLIC_BASE_URL`），Docker 自架不用改 `.env` 重建；學習站內容包的分享連結也走同一個 `/api/site-info`，一起生效（已實測）。
- 8090（`node server.js`）目前沒有在跑；要用時自己在終端機啟動。

main 目前 `684b9f5` 之後的 docs commit，8095 已從**主資料夾**重建（之後一律從主資料夾 `期末` 執行 `docker compose up -d --build`；Claude 的 worktree 已移除）。

**2026-12-11 專案搬到 D 槽**：工作位置改成 `D:\網頁圖書館`（F 槽隨身碟那份是舊的，之後由使用者自己刪）。
- `D:\網頁圖書館\website`：主倉庫，用 sparse-checkout 只取出 `期末`（上課的資料夾仍在 git 歷史裡，只是不放到硬碟上；commit／push 照常，不會刪到它們）。NTFS 不用再加 `safe.directory`。
- `D:\網頁圖書館\web-library-deploy`：部署倉庫；`render-vapid-keys.txt`、`帳號備份\`、`宣傳與設計\` 也在 `D:\網頁圖書館`。
- 8095 Docker 的資料在 volume，從 `D:\網頁圖書館\website\期末` 執行 `docker compose up -d --build` 會接回同一個容器與資料。

**2026-12-11 最新狀態（Claude）**：
- 階段 6 待修清單第 1～40 項已全部完成並合併 main（見 `docs/phase0-spec.md` 第七輪）。
- README 與規格書已改成最終版：`docs/rebuild-spec.md`（技術棧、目錄、資料模型、API、三站台部署、安全第 14 條、里程碑 M10）、各 `docs/phaseN-spec.md` 開頭補了「最終狀態」。
- 公開部署倉庫 `web-library` 已同步到 main `e412190`（部署倉庫 `190f91b`）。主倉庫之後有改動，要在 `期末` 執行 `node scripts/publish-deploy.js "D:/網頁圖書館/web-library-deploy" --push` 才會同步（先不加 `--push` 檢查 diff）。
- 「部署時可設定站長帳號」與自架 Docker 說明已完成（2026-12-11，`docs/phase5-spec.md` 4.1：`.env.example` 的 `OWNER_USER`、`scripts/setup-env.js`、`/api/site-info` 的 `ownerConfigured`、使用者選單提示、部署倉庫 README）。
- **Render 已部署（2026-12-11）**：https://web-library-qufr.onrender.com ，GitHub 自動部署（同步腳本 push 部署倉庫後 Render 會自己更新）。流程不變：在主倉庫改，改完跑同步腳本。
- UptimeRobot 已建立（2026-12-11）：HTTP 監控 `https://web-library-qufr.onrender.com/api/health`，每 5 分鐘，掛掉寄 Email。
- 待修清單第 1～40 項全部完成（2026-12-12；第 30～40 項：iPhone 播放器版面、ACG／漫畫 AI 解說、空書架導覽、移除多餘的 localStorage.currentUser、展示站提示條、站務公告與推播、篡改猴 1.13.0 Esc 與預覽圖、公開書架說明、回報標題自動長高、觀看紀錄封面）。之後每次加功能或修 bug，在 `announcements.json` 加一筆站務公告（使用者說不用發的就不加）。
- 剩下：使用者自己測登入／AI／手機推播。
- 暫緩（使用者說先不用）：小說閱讀視窗、3D 動畫盒、ACG 觀看紀錄也加「AI 解說」（目前有的：書架動畫／漫畫／影片書籤、ACG 輪播、動畫播放視窗、漫畫選定作品區）。

**接下來要做（依序）**
1. **階段 6 待修清單第 18～20 項**（`docs/phase0-spec.md` 第七輪清單；使用者已決定，開工前不用再問大方向，細節照清單）：
   - 18 閱覽檯空著改「隨機推薦一本」＋「換一本」（`js/reading-desk.js`、`js/app.js` 的 `renderReadingDesk(null)`）。
   - 19 積讀書塔依類型換外觀：動畫／影片＝BD／DVD 盒、漫畫／小說＝書本、一般網頁＝筆記本或文件夾（`js/three-tower.js`，參考 `js/three-anime-box.js`）。**使用者已在問進度，優先做。**
   - 20 動態島蓋在 3D 面板上（CSS 一條規則）。
   - 15、16、17 也在清單上（書名 U+FFFD、學習站 403、維基百科摘要挑到參考文獻）。
2. **階段 5 剩下的部分**（規格 `docs/phase5-spec.md`，Q1～Q8 已決議；Q9 決議：由 AI 代為操作使用者已登入的 Chrome，**每一步建立／送出前先問使用者**，金鑰與密碼一律由使用者自己貼）：
   - 已完成：公開倉庫 https://github.com/agm129134-bit/web-library （本機 clone 在 `D:\網頁圖書館\web-library-deploy`）、同步腳本 `node scripts/publish-deploy.js "D:/網頁圖書館/web-library-deploy" --push`、`render.yaml`（Node 原生、`npm install`／`node server.js`、`AI_KEY_SECRET` 由 Render 自動產生、`ENABLE_SCHEDULER=true`、VAPID 三個變數 `sync: false`）、篡改猴 1.11.0 允許 `onrender.com`。
   - 待做：Render 後台 New → Blueprint 選 `web-library` 倉庫建立服務（`OWNER_USER` **不設**）；用 `node scripts/gen-vapid.js` 產生 VAPID 金鑰存到本機檔案，**請使用者自己貼**進 Render；部署後驗證 `/api/health`、登入、書籤、ACG、學習站、公開書架、AI 摘要、手機 Web Push（https）、manifest；UptimeRobot（使用者沒帳號就請他自己註冊）每 5 分鐘打 `https://<服務>.onrender.com/api/health`；最後更新 `docs/rebuild-spec.md` 第 8 節與 README。
3. 主倉庫有改動要同步到 Render 時，先 commit／push 主倉庫，再跑上面的同步腳本。

## 1. 目前進度（main `0336c53`，已 push，8095 Docker 已重建）

| 階段 | 狀態 |
|---|---|
| 0、1、2 | 完成 |
| 3A 資料基礎（內容包、稍後閱讀、主題書架、公開書架後端） | 完成（規格見 `docs/phase3-spec.md` 第 4 節） |
| 3B AI 摘要＋閱覽檯改版 | 完成（規格見 `docs/phase3-spec.md` 第 5 節）。**8095 已開啟 AI 摘要**（`.env` 已設 `AI_KEY_SECRET`）；五家供應商都還沒用真的 key 實測過（階段 6 清單第 14 項） |
| **3C three.js：抽書開書、積讀書塔、動畫 BD／DVD 盒** | **下一步，未開始** |
| 3D Vue 學習站（`learn.html`）、主題書架與公開書架頁（`shelf.html`）、預設包後台 | 未開始 |
| 4 Web Push（後端＋Service Worker、通知權限介面） | **完成**（2026-12-10，Claude；規格 `docs/phase4-spec.md`，main `ca7c33a`，8095 已重建並開啟 `ENABLE_SCHEDULER`）。**3D 合併前要先拉最新 main**：會和 `index.html`／`acg.html` 的 `<link>`／`<script>`、`?v=`、`js/app.js` 的 `AUTH_PREFIXES`（已有 `/api/push`）、`docs/rebuild-spec.md`（新增 6.18 與安全規格第 13 條）衝突 |
| 5 新 GitHub 倉庫＋Render 免費方案部署＋UptimeRobot | 未開始 |
| 6 細節修正 | 未開始，清單在 `docs/phase0-spec.md` 第七輪「階段 6 待修清單」（目前 14 項） |
| 全部做完後 | 更新 `docs/rebuild-spec.md`、各 `docs/phaseN-spec.md`、`README.md` 中過時的描述，讓它們反映最終實作 |

## 1.5 分工（2026-12-10 使用者決定）

- **Antigravity 做 3C、3D**；**Claude（另一個新對話）做階段 4 Web Push**，兩邊同時進行。
- 為了不互相衝突：
  - 階段 4 主要動新檔（`api/push.js`、`sw.js`、通知權限介面的 JS／CSS），加上 `api/subscriptions.js`（新通知時順便推播）、`js/notifications.js`、`server.js` 掛路由。
  - 3C／3D 主要動 `js/app.js`（閱覽檯）、`acg.html`、新頁面與 three.js／Vue 相關新檔。
  - 兩邊都會改的只有 `index.html`／`acg.html` 的 `<script>`、`<link>` 引用與 `?v=`、`js/app.js` 的 `AUTH_PREFIXES`、`docs/rebuild-spec.md`：各自在自己的分支改，**後合併的那一邊負責解衝突**，合併前先 `git fetch` 並把 main 合進自己的分支。
  - 階段 6 待修清單（`docs/phase0-spec.md` 第七輪）兩邊都可能新增項目：編號接續現有最後一號，合併時如果撞號就重新編號。
- 做完的一方合併進 main 並 push 後，另一方開始合併前要先拉最新的 main。

## 2. 必讀文件

1. `docs/phase0-spec.md`：文末「後續階段」表與第一～七輪決議（**已決議的事不要再改**）。階段 4、5 的決議也在這裡。
2. `docs/phase3-spec.md`：
   - 第 1 節：已決議表（three.js 共同要求、積讀書塔、動畫盒、抽書開書都在這）。
   - 第 2 節：Q1～Q12 已決議，**3C 看 Q9（書塔）、Q10（動畫盒）、Q11（抽書動畫）；3D 看 Q2、Q4、Q7、Q8**。
   - 第 3 節：子階段分工表。
   - 第 4、5 節：3A、3B 實作規格，**3C、3D 規格照這個寫法寫成第 6、7 節**。
3. `docs/phase2-spec.md` 第 0 節：共同規則。
4. `docs/rebuild-spec.md`：整站重建規格書，**每做完一個功能要同步更新**。

## 3. 工作流程（使用者定的規矩）

- **每個新階段／子階段開工前**：先在規格書寫該段規格，把需要使用者決定的細節列成問題表（「問題｜建議｜另一個選項」三欄），問使用者，決議寫進規格後才動手。第六輪特別註明：積讀書塔、動畫盒的互動方式、外觀、和抽書開書共用的部分，**3C 開工前要再和使用者討論**。
- 不直接改 `main`：每個部分開新分支，做完測試、審查後才合併。
- 使用者途中提到的 bug 或小細節，一律記進 `docs/phase0-spec.md` 的「階段 6 待修清單」（寫日期與相關檔案），不在當下順手修。
- **commit 可以；push 與 `docker compose up -d --build` 要先驗證過才做**。永遠不要 `docker compose down -v`；不要把 `data/*.db`、`.env` 加進 git。
- 原始碼不放任何個人資料：擁有者只從環境變數 `OWNER_USER` 讀（Docker 用 `.env` 的 `DOCKER_OWNER_USER`），預設身分 `guest`。

## 4. 技術規則與踩過的坑

- 後端 Node.js 原生 http＋NeDB（`nedb-promises`），**不換資料庫**；盡量不加套件。第三方前端函式庫一律放 `js/vendor/`（不用 CDN），授權寫進 `js/vendor/LICENSES`。
- **所有對外請求一律經 `api/safe-fetch.js`**（`safeFetchText`／`assertPublicUrl`／`assertUrlShape`），防 SSRF。
- 登入者資料存伺服器，訪客只用 sessionStorage；不用 localStorage 存使用者資料。
- **新增需要登入的 API 路徑，一定要加進 `js/app.js` 的 `AUTH_PREFIXES`**，否則一般 `fetch` 不會帶 `X-WL-Token`，會被當成訪客；而且 API 常常還是回 200，所以測不出來。階段 2 和 3A 都踩過。
- 書籤新增欄位要加進 `api/bookmarks-import.js` 的 `sanitizeBookmarkItem` 白名單（否則儲存時被丟掉），也要加進 `PHASE3_BOOKMARK_FIELDS`，篡改猴單筆更新才會保留舊值。
- 前端組字串一律 `textContent` 或 `escapeHtml`，不拼未跳脫的 `innerHTML`。
- 改過的 JS／CSS 要更新 `index.html`、`acg.html` 引用的 `?v=` 版本號。
- 閱覽檯（`#readingDesk`）由 `js/app.js` 的 `renderReadingDesk()` 畫，摘要區塊是 `js/reading-desk.js`，AI 區塊是 `js/ai-summary.js`；3C 的抽書開書要沿用同一份書頁 HTML（第六輪決議）。
- 測試時**不要和 8090 共用 `data/`**（兩個程序同時寫 NeDB 會壞檔）：把 git 追蹤的檔案＋`node_modules` 複製到暫存資料夾，用 `PORT=<未占用埠> node server.js` 啟動。`server.js` 埠被占會自動換下一個埠，要看啟動輸出的「訪問網址」確認，不然會測到舊版。
- F: 槽的 git worktree 會報 dubious ownership：用 `git -c safe.directory=* …`。F: 不能建 junction，`node_modules` 要整個複製進 worktree。
- Windows 偶爾會鎖住 `js/app.js`，`git checkout` 只做一半（報 `unable to create file … File exists`）：先確認內容都已 commit，再對目標分支 `git reset --hard`。
- 篡改猴腳本 `tampermonkey/web-library.user.js`（目前 1.10.0）沒有 `@updateURL`，改版後要請使用者從網站導覽列「篡改猴 插件」按鈕重新安裝。

## 5. 站台與設定

| 埠 | 用途 |
|---|---|
| 8090 | 本機展示站（guest-only，`node server.js`）。**目前那個 node 程序還在跑 3A 之前的後端**，要請使用者自己重開（不是這邊開的程序），重開後才有內容包、公開書架、AI 摘要 API |
| 8095 | Docker 私用站（`docker compose up -d --build`），已是 main `0336c53`，AI 摘要已開啟 |
| Render | 階段 5 才部署 |

- `期末\.env`（git 忽略）目前只有 `AI_KEY_SECRET`。**這把主金鑰不要換**，換掉的話使用者存的 AI key 全部解不開。階段 5 部署 Render 時，要在 Render 的環境變數另外設一把（Render 和本機的 key 本來就分開存）。
- 其他環境變數：`OWNER_USER`／`DOCKER_OWNER_USER`、`ENABLE_SCHEDULER`（訂閱背景排程，預設關）、`AI_PROVIDERS`、`OLLAMA_BASE_URL`／`DOCKER_OLLAMA_BASE_URL` 等，見 `.env.example`。

## 6. 各階段要點（細節以規格書為準）

- **3C three.js**（第 1 節、第六輪、Q9～Q11）：
  - 抽書開書：從書脊位置抽出→轉正→翻開，約 900ms；書頁內容用 HTML 疊上去（按鈕可點、文字可選、螢幕閱讀器可讀）；Esc／×／點外面闔上，焦點回書脊。
  - 積讀書塔：資料來自 `readLater`，主頁按鈕開全螢幕面板，最多 30 本。
  - 動畫盒：ACG 頁新分頁，Bangumi「想看」收藏，播出年份 ≥2010 用 BD 盒、<2010 用 DVD 盒，每年一盒。
  - 共同要求：three.js 固定版本放 `js/vendor/`、第一次用到才載入；中日文書名用 canvas 貼圖；分頁隱藏時暫停；沒有 WebGL、使用者設定減少動態或載入失敗時改用 2D；一定要有鍵盤操作與 2D 清單替代。
- **3D**：`learn.html` 用已有的 `js/vendor/vue.global.prod.js`，透過 `/api/packs` 讀寫；主題書架介面（資料是書籤的 `shelves` 欄位＋帳號的 `themeShelves`）；公開書架頁 `shelf.html?c=<代碼>`（讀 `/api/public-shelf/:code`）；預設包後台（只限 `OWNER_USER`，API 已在 `/api/packs/admin/*`）。
- **4 Web Push**：只有「後端＋Service Worker＋通知權限介面」這一列，細節開工前問使用者。新書到館通知（階段 2）是推播的主要來源。
- **5 部署**（第二、五輪）：新 GitHub 倉庫只放執行用內容（不放 `docs/`、`data/`）；Render 免費方案；UptimeRobot 每 5 分鐘打 `/api/health`；Render 重啟會清空 `data/*.db`，已決議**採手動還原**（使用者用完整帳號備份還原），Render 定位為展示站；`AI_PROVIDERS=gemini,openai,claude,opencode-go`（Render 不開 Ollama）。
- **6 細節修正**：照 `docs/phase0-spec.md` 第七輪清單逐項做，每項先確認範圍。

## 7. 審查清單（每個子階段合併前都照這份驗收）

1. 規格書對應的節已寫好，使用者已回答其中的問題。
2. `node --check` 所有改到的 `.js`；有測試腳本就跑（例如 `node scripts/test-ai.js`）。
3. 在暫存複本實際啟動測試：
   - 權限：訪客、未登入、別人的資料都擋得住。
   - 新的登入 API 已加進 `AUTH_PREFIXES`；新的書籤欄位已加進白名單。
   - 刪帳號時新資料一併清掉；完整帳號備份／還原沒有遺漏。
   - 四色系（oak／walnut／birch／classic）× 淺深色都看得清楚。
   - 375／768／1440／1920 寬度下按鈕不重疊。
   - 主頁↔ACG 的 SPA 換頁後功能正常；console 沒有新錯誤。
4. 合併進 main → 再驗一次 → push → `docker compose up -d --build` → 檢查 8095 的 `/api/health` 與新功能 → 更新 `docs/rebuild-spec.md`。
