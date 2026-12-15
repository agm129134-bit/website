# 階段 0 規格：SSRF 補洞 ＋ 圖書館主題 ＋ 版面設定

> **最終狀態（2026-12-12）**：階段 0～6 全部完成；Render 展示站與 UptimeRobot 已上線（見 `phase5-spec.md`），「部署時可設定站長帳號」也已完成。第七輪「階段 6 待修清單」第 1～40 項全部完成（第 32、34、35 項由 Antigravity 撰寫、Claude 審查）。2026-12-12 另修：展示站提示條置中並依動態島實際位置讓位、登入頁也顯示；公開書架設定沒有可用連結時說明怎麼做、`shelf.html` 加「回圖書館首頁」；新書到館的站務公告可按 × 刪除。最新整體規格以 `docs/rebuild-spec.md` 為準。

> 日期：2026-12-09｜整體路線見文末「後續階段」。
> 分兩條互不重疊的工作線：**A 線（agy，只動後端）**、**B 線（Claude Opus，只動前端）**。兩邊各開自己的 git worktree 與分支，完成後由 Claude 審查、測試、合併。

## 0. 共同規則

- 所有介面文字、註解、commit 訊息一律**繁體中文（台灣用語）**。
- 專案規則更新：**不再限制「唯一依賴是 nedb-promises」**，需要時可加套件（本階段用不到）。資料庫**維持 NeDB**，不遷移。
- 原始碼不寫死任何個人帳號、密碼、金鑰；預設身分是 `guest`；擁有者只從環境變數 `OWNER_USER` 讀。
- 不使用 localStorage 存使用者資料；登入者存伺服器（NeDB），訪客只用 sessionStorage。
- 不執行 `docker compose down -v`；不把 `data/*.db`、`.env` 加進 git。
- 做完一個項目就 `node --check` 所有改到的 .js，再實際在瀏覽器（`node server.js`，8090）點過，通過才 commit。
- 分支與目錄所有權（**不可越界，避免合併衝突**）：

| 線 | 分支 | 可修改 | 禁止修改 |
|---|---|---|---|
| A（agy） | `agy/phase0-backend` | `api/*`、`server.js` | `css/`、`js/`、`*.html` |
| B（Opus） | `claude/phase0-theme` | `css/`、`js/`、`index.html`、`acg.html`、`login.html` | `api/*`、`server.js` |

- 若某一線發現必須動對方的檔案，**停下來在回報裡說明**，不要自己動。

---

## A 線（agy）：後端

### A1. 補 SSRF 漏洞（最優先）

`api/safe-fetch.js` 已提供 `safeFetchText`、`safeRequestStream`、`assertPublicUrl`（擋私有 IP、IPv6 變形、DNS rebinding、每跳轉址）。`api/kazumi.js` 的 `fetchWithTimeout` 已經先呼叫 `assertPublicUrl` 並手動跟轉址，**不用改**。以下兩支直接呼叫原生 `fetch`、沒有任何檢查，需要補：

| 檔案 | 位置 | 現況 |
|---|---|---|
| `api/novel.js` | `fetchRemote()`（約第 57 行） | 原生 `fetch`，`redirect: 'follow'` |
| `api/manga.js` | `searchBaoziManga()`（約第 222 行）、`getBaoziChapters()`（約第 271 行） | 原生 `fetch`，無檢查 |

要求：
1. 先用 `grep -rn "fetch(\|https\.get\|http\.get\|https\.request\|http\.request" api/` 把 `api/` 下所有對外請求列出來，逐一確認是否都經過 `safe-fetch.js`（`safe-fetch.js` 自己除外）；本表以外若還有漏網的一併補。
2. 改法優先用 `safeFetchText`（它已處理轉址、逾時、大小上限、gzip/br 解壓與編碼）。`novel.js` 的 `fetchRemote` 需保留現有的 `{ url, text }` 回傳格式與 `SourceError` 錯誤語意，呼叫端不要連帶改。需要特殊編碼時 `safeFetchText` 已會依 charset 解碼，確認 `fetchRemote` 的 `encoding` 參數行為不退步。
3. 圖片代理（`/api/manga/proxy`）原本若已走 `safeRequestStream` 就不動。
4. 每個被改到的來源，**用現有功能實際跑一次**：漫畫搜尋、章節、頁面；小說搜尋、章節、內文（syosetu、kakuyomu 各一）。
5. 新增一份簡短的手動驗證紀錄：試著讓這些端點去抓 `http://127.0.0.1`、`http://169.254.169.254`、`http://[::1]` 與一個轉址到內網的網址，確認都被擋（回 403 或既有的錯誤格式）。把結果寫在最後回報裡。

驗收：以上驗證全過；既有漫畫、小說功能行為不變。

### A2. 帳號資料新增外觀欄位

現況：`api/sync.js` 的 `/api/user/profile` 已會讀寫 `themePref`（`dark`/`light`）。新增兩個欄位，沿用同一支路由與同樣的驗證風格（只認登入 token 查出的身分）：

| 欄位 | 型別 | 說明 |
|---|---|---|
| `palette` | 字串 | 色系 id，只接受 `oak`、`walnut`、`birch`、`classic`（`classic` = 目前的極簡風），其他值回 400；預設 `classic` |
| `layoutPref` | 物件 | `{ order: string[], hidden: string[] }`，區塊 id 陣列；每個 id 限 `^[a-z0-9-]{1,32}$`，兩個陣列各最多 30 項，整體序列化後上限 4KB；預設 `{ order: [], hidden: [] }` |

要求：
1. `GET /api/user/profile`（以及登入、註冊回傳的 profile 物件）要回傳這兩個欄位，舊帳號沒有值時給預設值。
2. `POST /api/user/profile` 可更新其中任一個，其他欄位不動。
3. **完整帳號備份／還原**（README 與 `docs/rebuild-spec.md` 都有提到這功能）要把這兩個欄位一起帶進去，還原時也要驗證格式；舊備份檔沒有這兩個欄位不能報錯。
4. 訪客不寫伺服器（維持原行為），前端用 sessionStorage。

驗收：用 `curl` 或瀏覽器開發者工具驗證寫入、讀回、非法值被拒、備份還原往返不遺失。

### A3. 健康檢查路由（給 UptimeRobot 用）

- 新增 `GET /api/health`，回 `200` 與 `{"ok":true}`，**不需要登入、不碰資料庫、不寫任何檔**。
- 掛在 `server.js` 的 `API_ROUTES` 表；`HEAD` 方法也要回 200（UptimeRobot 免費版預設用 HEAD 或 GET 皆可）。

驗收：`curl -i http://localhost:8090/api/health` 回 200。

### A 線完成後

- 更新 `docs/rebuild-spec.md`：第 5 節（後端 API）加 `/api/health`、profile 新欄位；第 7 節（安全）註明所有對外請求都經 `safe-fetch.js`；第 2 節把「唯一依賴 nedb-promises」改成「可視需要新增依賴」。
- 回報格式：改了哪些檔、每項驗證指令與結果、任何沒做或不確定的地方。

---

## B 線（Claude Opus）：前端

### B1. CSS 變數收斂（先做，是其他項目的地基）

`css/style.css` 約 5,600 行，目前有約 74 處寫死的 `#fff`／`#ffffff`，另有許多寫死色碼與 `!important`（例如 `.navbar`）。

要求：
1. 盤點所有寫死的顏色（`#fff`、`#ffffff`、`white`、`rgb(255…)`、各種灰與藍），把「屬於背景、卡片、邊框、文字、強調色」的全部換成 `var(--…)`。第二個 `:root`（檔案後半）也要一併納入檢查。
2. 變數名稱沿用現有的 `--bg-page`、`--bg-surface`、`--bg-subtle`、`--bg-hover`、`--border`、`--border-strong`、`--text-primary`、`--text-secondary`、`--text-tertiary`；新增 `--accent`、`--accent-contrast`（強調色上的文字）、`--shelf-wood`、`--shelf-wood-hi`、`--paper-noise-opacity`。
3. 分類色（`--cat-web-*`、`--cat-video-*`、`--cat-res-*`）保留，但要跟著主題調整。
4. 小說閱讀器自己的主題（`.novel-theme-*`）、影片播放器、遊戲專區的專屬配色**不在本次範圍**，保持原樣，只確保不被新主題弄壞。
5. 純重構：切到 `classic` 色系 ＋ 現有淺／深色後，畫面與改版前**視覺上一致**（用截圖前後比對主頁、ACG 頁、登入頁各一張，淺深色都要）。

### B2. 色系與深淺色架構

`<html>` 同時有兩個屬性：`data-palette`（色系）與 `data-bs-theme`（`light`/`dark`，沿用現有機制）。兩者互相獨立、可任意組合。

四組色系（淺色／深色各一套變數，用 `html[data-palette="…"][data-bs-theme="…"]` 覆寫）：

**oak 橡木羊皮紙（新預設）**
| 變數 | 淺色 | 深色 |
|---|---|---|
| 畫布 `--bg-page` | `#F6F1E7` | `#1B1714` |
| 卡片 `--bg-surface` | `#FFFDF8` | `#25201B` |
| 次背景 `--bg-subtle` | `#EDE4D3` | `#2F2822` |
| 邊框 `--border` | `#D8CBB5` | `#3F362E` |
| 主字 `--text-primary` | `#2C221B` | `#EFE6D8` |
| 次字 `--text-secondary` | `#6B5B4D` | `#B0A190` |
| 強調 `--accent` | `#9A5B25` | `#D49B54` |
| 木紋層板 `--shelf-wood` | `#8B5E3C` | `#4A3321` |

**walnut 胡桃木 × 銀行家綠燈**
| 變數 | 淺色 | 深色 |
|---|---|---|
| 畫布 | `#F3EFE6` | `#141916` |
| 卡片 | `#FAF7F0` | `#1C231F` |
| 次背景 | `#E6DFD1` | `#252F29` |
| 邊框 | `#CFC5B2` | `#34423A` |
| 主字 | `#1E2420` | `#E8E4DA` |
| 次字 | `#566159` | `#9EABA3` |
| 強調 | `#245943` | `#4FA882` |
| 木紋層板 | `#5C3D2E` | `#3B261C` |

**birch 北歐白樺 × 燕麥紙**
| 變數 | 淺色 | 深色 |
|---|---|---|
| 畫布 | `#F7F5F0` | `#181715` |
| 卡片 | `#FFFFFF` | `#22201D` |
| 次背景 | `#EFECE4` | `#2B2925` |
| 邊框 | `#DFDAD0` | `#3C3933` |
| 主字 | `#26231F` | `#F0ECE4` |
| 次字 | `#6E685F` | `#A8A298` |
| 強調 | `#A64B3C` | `#D97B6C` |
| 木紋層板 | `#C2A687` | `#52463A` |

**classic 極簡（沿用現有 `:root` 的值，不改）**

要求：
1. 檢查所有「文字壓在強調色或木紋上」的組合，對比度要達 WCAG AA（一般文字 4.5:1）；不達標就調整 `--accent-contrast` 或色值，並在回報中列出調過哪些。
2. 深色模式**不用反色濾鏡**；聚光燈（spotlight）、動態島等原本偏冷藍的光暈要改跟 `--accent` 走，不殘留冷藍。
3. 初次載入不能閃爍：`<head>` 裡現有的內嵌小腳本（約第 24 行）在渲染前就設好 `data-palette` 與 `data-bs-theme`。登入者的值來自 profile、訪客來自 sessionStorage；拿不到時預設 `oak` ＋ 沿用現有深淺色判斷。
4. 切換時不重新整理頁面，也不重載 GSAP 動畫。

### B3. 圖書館質感

> **使用者 2026-12-09 決定：B3 擴大為「整體風格改版」**，不侷限於現有簡約風格只換顏色。oak／walnut／birch 三組色系可以整體換成圖書館風格（字型、卡片造型、導覽列、按鈕、標籤、區塊標題、空狀態、圖示搭配等都可重做）；`classic` 保留現在的簡約風當作「原樣」選項。下列 1～4 是最低要求。

1. **紙張質感**：在頁面畫布加一層極淡的雜訊，用內嵌 SVG `feTurbulence` 轉 data-URI 當背景，不新增網路請求；不透明度由 `--paper-noise-opacity` 控制（約 0.03～0.05，深色可更低），可關閉。
2. **書架層板**：書籤卡片列的底部做一條「木紋層板」，純 CSS（多層 `repeating-linear-gradient` ＋ 上緣高光 ＋ 下方柔和陰影），顏色吃 `--shelf-wood`、`--shelf-wood-hi`。**不要鋪滿整頁背景**，避免影響文字可讀性。立體書架（ACG 專區）已有的書架若風格不搭，只做最小調整讓它吃新變數。
3. 尊重 `prefers-reduced-motion`；不新增大圖片檔（本階段木紋全用 CSS）。
4. `classic` 色系下關閉紙張雜訊與層板裝飾，維持原樣。

### B4. 外觀與版面設定抽屜

入口：個人選單（`#userMenuBtn`）新增「外觀與版面」。點開是側邊抽屜（Bootstrap offcanvas）。內容：

1. **色系**：四張色卡（oak、walnut、birch、classic），點選即時套用。
2. **深淺色**：沿用現有的深淺切換，整合到這裡。
3. **強調色微調（選用）**：只開放強調色，且限制在預設色盤選項內，不給任意色票；附「一鍵還原」。
4. **版面區塊**：主頁各大區塊標上 `data-section-id`，在抽屜以清單呈現，每項最左邊有「拖曳把手 ⋮⋮」與「顯示／隱藏」開關（使用者 2026-12-09 決定：**只做拖曳把手，不做上下按鈕**）。拖曳限定在把手上觸發（用 Pointer Events，把手加 `touch-action: none`，其餘區域照常捲動），這樣手機也不會與捲動衝突；拖曳時要有明顯的插入位置提示，放開後才寫入順序。以 CSS `order` ＋ `hidden` 套用，不重建 DOM。需要有「還原預設」。請同時支援鍵盤操作（把手聚焦後用方向鍵移動），以免無法用滑鼠或觸控的人完全不能調整。
5. 套用後呼叫 `ScrollReveal.refreshSoon()`（`js/scroll-reveal.js`），避免 GSAP ScrollTrigger 觸發點跑偏。
6. 儲存：登入者 `POST /api/user/profile`（A2 完成前先用假的 mock 函式包住，等 A 線合併後接真的）；訪客存 sessionStorage。儲存要有防抖（約 600ms），不要每點一下就送。
7. 預設區塊 id（需與實際頁面對得上，先盤點 `index.html` 的主要區塊，**至少涵蓋**以下，其餘依盤點補上）：統計卡、ACG 入口、書籤清單。清單不得讓使用者把「書籤清單」與「搜尋列」都隱藏到無法復原；隱藏最後一個可見區塊要擋下並提示。

### B5. 驗收（B 線全部）

- 視窗寬度 375／768／1440／1920 各檢查一次；iPhone Duo（雙螢幕折疊）版面不壞。
- 四個色系 × 淺深色 = 8 種組合，在主頁、ACG 頁、登入頁、小說閱讀器開啟、播放器開啟各看一次，無「死白方塊」「看不見的字」。
- SPA 換頁（主頁↔ACG 頁）後主題不丟、不閃。
- guest 與登入帳號兩種身分各驗一次（登入帳號需換瀏覽器登入後設定仍在）。
- 版面隱藏、重排後捲動動畫位置正確。
- 修改過的 CSS／JS 引用要更新 `?v=` 版本號，避免吃到舊快取。
- 完成後更新 `docs/rebuild-spec.md` 的第 6 節（前端功能）：色系、版面設定、紙張與層板。

---

## 合併順序與整合測試

1. A 線、B 線各自完成並自測。
2. Claude 先審 A 線 diff、跑 A 線驗證，合併 `agy/phase0-backend` 進 `main`。
3. B 線 rebase 到新的 `main`，把 B4 第 6 點的 mock 換成真的 profile API，補整合測試。
4. Claude 審 B 線 diff、跑 B5 全部驗收，合併 `claude/phase0-theme`。
5. 兩邊都合併後才算階段 0 完成；**不要直接 push**，push 前由使用者確認。

## 後續階段與已決議的功能（2026-12-09）

| 階段 | A 線（後端） | B 線（前端） |
|---|---|---|
| 1 | 非 AI 內容摘要、書籤匯入 API、規則一鍵匯入（KazumiRules，先確認授權；經 `custom-rules.js` 驗證與 `safe-fetch.js`）、Bangumi 狀態回報（`/api/bangumi/status`，只做失效判斷，不做備援站）、**站內開啟檢查 API**（檢查對方是否允許嵌入＋閱讀模式正文抽取，見第五輪） | 新手導覽（driver.js 本地 vendor）、`Ctrl+K` 全站搜尋、「繼續閱讀」卡片、自習室模式（番茄鐘＋白噪音，接音樂動態島）、Bangumi 失效橫幅、**站內開啟網頁**（閱覽檯／全螢幕面板，見第五輪） |
| 2 | 訂閱資料夾、排程、站內通知；「新書到館」時間軸資料（每人上限 100 筆） | 通知鈴鐺、訂閱資料夾介面、新書到館時間軸（來源圖示、依類型篩選、全部標為已讀） |
| 3 | Vue 學習站 API、AI 摘要（使用者自帶 key）、主題書架（項目新增「所屬書架」欄位，可屬於多個）、稍後閱讀狀態、公開書架（唯讀連結，預設關閉） | 學習站、摘要介面、主題書架、積讀書塔（three.js 3D）、動畫 BD／DVD 盒（three.js 3D）、公開書架頁、**抽書開書（three.js 3D）＋閱覽檯改版**（見第六輪） |
| 4 | Web Push 後端 | Service Worker、通知權限介面 |
| 5 | 新 GitHub 倉庫（只放執行用內容，不放 `docs/`、`data/`）、部署 Render 免費方案、UptimeRobot 每 5 分鐘呼叫 `/api/health`；部署前要解決免費方案重啟清空 `data/*.db` 的問題 | |
| 6 | 細節修正（最後階段，清單見第七輪） | 細節修正（最後階段，清單見第七輪） |

### 已決議
- **公共空間**：只做「公開書架」（唯讀、預設關閉）。**不做**討論串與即時聊天。
- **Bangumi 掛掉**：只做失效顯示（正常／顯示快取並標示資料時間／完全失效時顯示「Bangumi 目前無法連線，所以這裡暫時顯示不了內容」），**不做備援站**；不再默默顯示寫死的精選清單而不告知。
- **版面調整**：拖曳把手，不做上下按鈕。
- **積讀書塔**：three.js 3D 書本疊成書塔，點書本會翻開顯示名稱；資料來源是「稍後閱讀」標記。
- **動畫盒**：「想看」分類的動畫，依年份做成 BD 盒與 DVD 盒兩種，點盒子打開看作品名稱；**規則：播出年份 ≥ 2010 用 BD 盒，< 2010 用 DVD 盒**（使用者 2026-12-09 決定，每個年份一個盒子）；資料來源是 Bangumi 收藏狀態（需連線，掛掉時顯示失效提示）。
- **新書到館**：首頁時間軸，混合顯示網站更新、新一集、新章節；通知鈴鐺顯示未讀數。
- **three.js 實作要求（階段 3）**：本地放 `js/vendor/`（不用 CDN）、只在開啟書塔／動畫盒頁面時才載入；書名文字用 canvas 貼圖（需支援中日文）；分頁隱藏時暫停渲染；偵測不到 WebGL 或使用者設定減少動態時，改顯示 2D 清單；必須有鍵盤與 2D 清單替代操作。

### 已決議（第二輪，2026-12-09）
- **階段順序**：照 0～5 做。
- **AI 摘要供應商**：用環境變數 `AI_PROVIDERS` 控制可選供應商。~~Render 只開 `gemini`~~（第五輪改為與 Docker 相同）；Docker 開多種（`gemini,openai,claude,opencode-go,ollama`，Ollama 僅限 `OWNER_USER`）。供應商介面分兩類：OpenAI 相容（OpenAI、OpenCode Go、Ollama、OpenRouter 等，只需 baseURL＋key＋model）與各家原生（Claude Messages API、Gemini）。OpenCode Go 的 baseURL 為 `https://opencode.ai/zen/go/v1`（部分模型走 `/v1/responses` 或 `/v1/messages`，實作前先查官方文件）。使用者自帶 key，加密存放（AES-GCM，主金鑰來自環境變數），備份匯出與 `publicUser()` 一律不得含 key。
- **學習站**：預設先放 W3Schools（只放連結，不複製內容）。學習站改為「內容包」瀏覽器：預設包（擁有者提供、預設關閉）＋使用者自己的包＋匯入公開包。內容包與「主題書架」、「公開書架」共用同一份資料結構（細節待下一輪討論）。
- **公開書架**：使用者可逐項勾選要公開的項目（類別總開關＋單項覆寫），預設全不公開；連結用不可猜的隨機代碼，可隨時撤銷。
- **Render 資料**：階段 5 先採手動還原（使用者用既有的完整帳號備份還原）；自動備份列為之後可加的選項。
- **站台**：8090 展示、8095 Docker、Render 三者保留，同一份程式碼。用環境變數區分行為（`OWNER_USER`、`AI_PROVIDERS`、`ENABLE_SCHEDULER`），避免多個站台重複爬同一來源。

### 已決議（第三輪，2026-12-09）：內容包（階段 3）
- **做法 A：獨立的「內容包」集合**（`packs.db`）。欄位：`id`、`owner`、`name`、`description`、`visibility`（`private`／`public`）、`system`（是否為擁有者提供的預設包）、`items[]`、`shareCode`（不可猜的隨機代碼）、`updatedAt`、`version`。
- 項目存快照：書籤＝網址＋標題；動漫／漫畫／小說＝來源＋id＋標題＋封面。每包上限 200 筆；每個網址過 `assertUrlShape`。
- 使用者從自己的書架**勾選項目**放進包；也支援**有版本號的 JSON 匯入／匯出**（匯入要驗證格式與大小）。
- 匯入別人的包＝**複製成自己的一份**，之後互相獨立。公開包先只能用分享連結進入（不做公開廣場）。
- 預設包（先放 W3Schools，只放連結）為 `system: true`，使用者預設關閉、按需開啟。
- 前端（Vue）只是介面，**一律透過 API 讀寫**，權限由後端判斷；前端不得直接碰資料庫。擁有者編輯預設包的方式見下一輪決議。

### 已決議（第四輪，2026-12-09）：預設包的編輯方式
- 預設包的來源是設定檔（比照 `api/game-defaults.js`，例如 `api/pack-defaults.js`），**每次啟動都寫入／更新資料庫**（以 id 與版本號比對），Render 重啟後會自動恢復。
- 同時提供僅限 `OWNER_USER` 的「管理預設包」後台編輯頁（後端 API 檢查身分，前端不可直接碰資料庫）。
- 後台頁提供「匯出成預設檔」按鈕，產生可直接放進倉庫的設定檔內容；匯出前要驗證格式。
- 後台改的內容在 Render 上重啟後會被設定檔覆蓋，這是預期行為，需在介面上註明。

### 已決議（第五輪，2026-12-09）
- **階段 0 已完成**：A 線＋B 線（色系、外觀與版面抽屜、書架型主頁與上半部改版）已合併 main（`09c2ebe`）並推送、Docker 已重建。
- **AI 摘要（階段 3）**：閱覽檯按「AI 摘要」**手動**產生，結果存在書籤上（含模型、產生時間），可重新產生，不自動觸發；**只限登入帳號**（key 以 AES-GCM 加密存伺服器，主金鑰來自環境變數；訪客看到「登入後可設定自己的 key」）。備份匯出與 `publicUser()` 一律不含 key。Ollama 的 baseURL 只能由環境變數設定（使用者不能填內網網址，避免 SSRF）。**Render 開放與 Docker 相同的雲端供應商**（`AI_PROVIDERS=gemini,openai,claude,opencode-go`，使用者自帶 key，費用由使用者自己的 key 負擔）；唯一例外是 **Ollama**：它跑在使用者自己的電腦上，Render 連不到，所以 Render 不列 Ollama，Docker 照舊開給 `OWNER_USER`。
- **新任務：站內開啟網頁（階段 1）**：採「內嵌預覽＋閱讀模式備援」。後端用 `safe-fetch.js` 檢查對方的 `X-Frame-Options`／CSP `frame-ancestors`：允許嵌入就在閱覽檯或全螢幕面板用 `sandbox` iframe 開；不允許就顯示伺服器抽出、清理過的純文字「閱讀模式」，並提供「新分頁開啟」。YouTube／Bilibili 自動轉官方嵌入播放器。**不做整頁代理**（對方程式會跑在本站網域，可能偷到登入 token）。閱讀模式的正文抽取與「非 AI 內容摘要」共用。
- **Render 資料**：維持手動還原。已確認 UptimeRobot 只能防閒置 15 分鐘休眠，Render 每次部署、重啟（官方說免費方案可能隨時重啟）都會清空 `data/*.db`，且 Render 官方不鼓勵用 ping 保持喚醒；通知等即時資料在 Render 上接受會遺失，Render 定位為展示站。

### 已決議（第六輪，2026-12-10）：抽書開書＋閱覽檯改版（階段 3 B 線）
- **抽書開書**：書架檢視點書（或 Enter／空白鍵）時，不再把內容放進右側閱覽檯，改成 three.js 動畫：那本書從層板上抽出（起點對齊書脊在畫面上的位置，尺寸與書皮顏色沿用書脊）、轉成封面朝前、翻開。
- **書頁內容用 HTML**：three.js 只負責抽出／轉正／翻開／闔上的動畫與書本外觀；翻開後把真正的 HTML（封面圖、分類、完整標題、網域、備註、點擊次數／入館日期／上次閱覽、標籤、`buildBookmarkActionsHtml()` 的全部操作）疊在書頁位置上，按鈕可點、文字可選、螢幕閱讀器可讀。Esc、× 或點書外面闔上並放回層板，焦點回到原本的書脊。
- **閱覽檯改版**：右側 `#readingDesk` 改顯示兩種內容——
  1. **選中書時：摘要**。先用階段 1 的正文抽取做「非 AI 內容摘要」；同一區塊加「AI 摘要」按鈕（手動產生、存在書籤上、只限登入帳號，規則見第五輪）。
  2. **沒選書時：最近閱覽／繼續閱讀**。列出最近開過的書，點了直接抽出那本書；與階段 1 的「繼續閱讀」卡片共用資料。
- **沿用 three.js 實作要求**（見「已決議」）：本地 `js/vendor/`、只在第一次開書時才載入、分頁隱藏暫停渲染；偵測不到 WebGL、使用者設定減少動態、或載入失敗時，改用 2D 版（不播動畫，直接顯示同一份 HTML 書頁面板），鍵盤操作與現在的閱覽檯相同。classic 色系沒有書架檢視，不受影響。
- **分工**：Claude 開分支做 three.js 抽書開書＋2D 備援；agy 依規格寫閱覽檯改版（摘要區塊、最近閱覽），Claude 審查與測試。
- **待討論**：其他 three.js 動畫（積讀書塔、動畫 BD／DVD 盒）目前只有「已決議」裡的初步規則，階段 3 開工前要再和使用者討論細節（互動方式、外觀、與抽書開書共用的部分），討論完才寫規格、才動手。

### 已決議（第七輪，2026-12-10）：工作流程與最後的「細節修正」階段
- **每個新階段開工前**：先和使用者再確認一次該階段的細節，討論完、決議寫進規格後才動手。每個階段開一個新對話做。
- **階段 6：細節修正（最後階段）**：使用者之後提到的 bug 或細節修改，一律先記在下面的清單，不在當下的階段順手修；階段 0～5 全部做完後再統一處理。清單每項記下提出日期與相關檔案或畫面。
- **階段 6 待修清單**：
  1. （2026-12-10）**新手導覽補內容並講詳細一點、把功能教齊**：(a) 導覽列的「篡改猴 插件」按鈕，說明它是什麼、怎麼安裝和使用；(b) ACG 專區的教學；(c) 階段 1～4 新增功能與操作（站內開啟與閱讀模式、書籤匯入預覽、KazumiRules 規則一鍵匯入與更新、通知鈴鐺／新書到館／訂閱資料夾、學習站內容包、AI 摘要、公開書架、3D 抽書與書塔／動畫盒、Web Push 通知權限設定，以及主頁獨立的番茄鐘按鈕）一併補進導覽步驟；**(d) 說明文字放寬原本「每步 ≤ 2 句」限制，講詳細一點把操作方式與功能教齊**。新手導覽是階段 1 B6 做的（driver.js，`js/tour.js`），在主頁之外要確認 ACG 頁能不能接著導覽，並視需要提高 `TOUR_VERSION`。
  2. （2026-12-10）**音樂沒辦法「關掉」**：選過歌之後只能暫停，動態島會一直顯示目前歌曲。要在 (a) 音樂庫視窗（底部播放列）和 (b) 動態島上各加一個「停止並關閉」的操作：停止播放、清掉目前歌曲，動態島回到沒放歌的狀態。和自習室白噪音的互斥邏輯要一起檢查。(c) 新手導覽的「音樂庫」那一步（目前寫「點一下選歌，長按調整播放」）補上怎麼關掉音樂。
  3. （2026-12-10）**播放器的播放控制條顯示不出來**：Kazumi Engine 播放器（例：名偵探光之美少女第 44 集），影片下方應該有進度條／控制列，但只看到黑色區塊（「還是」顯示不出來，表示之前修過但沒修好，修之前先查之前的修正為什麼沒效）。
  4. （2026-12-10）**切換作品後選集列表沒更新**：在播放器裡從「歷史」切到某部動畫後，右側「選集列表」仍是原本影片的清單（例：顯示「P1: MC強兼元氣騎士」），不會換成該動畫的集數；從 Bilibili 影片切到 YouTube 影片也一樣。切換時要清空並重建選集列表（彈幕列表、標題也要一起檢查）。
  5. （2026-12-10）**動態島音樂膠囊按右鍵也會開音樂庫**：右鍵（contextmenu）不該觸發開啟音樂庫，把這個觸發拿掉，只留單擊開音樂庫、長按微調。注意觸控長按在部分瀏覽器會同時送出 contextmenu，拿掉時別把長按也弄壞；提示文字（「單擊：開啟音樂庫｜長按：微調音樂控制」）維持不變。
  6. （2026-12-10）**「匯入書籤」視窗的「確認匯入」按鈕文字看不到**：在 oak 淺色主題下，匯入書籤預覽視窗右下角的「確認匯入」（開始匯入）按鈕背景與白字幾乎融合，文字看不清楚（`js/bookmark-import.js`／`css/style.css` 需檢查四色系 × 淺深色的按鈕配色對比）。
  7. （2026-12-10）**主頁新增「自習室（番茄鐘）」獨立入口按鈕**：目前自習室（番茄鐘）收在個人選單裡（`index.html` `#userMenuBtn` 下拉選單）與 `Ctrl+K`，要在主頁上加一個獨立直接好點的入口按鈕（需注意 375px 窄螢幕 RWD 不重疊）。
  8. （2026-12-10）**KazumiRules 倉庫新增「更新現有規則」功能**：階段 1 已在「自訂來源規則」視窗（`js/custom-rules.js`）加入「從 KazumiRules 匯入」（`/api/rules/catalog`），但目前只能手動重勾並確認覆蓋；需補上比對已安裝規則的 `version`／`lastUpdate`，標示「有新版本」並提供單條更新與「一鍵更新全部可更新規則」功能（`api/rules-catalog.js`、`js/custom-rules.js`）。
  9. （2026-12-10）**移除 3 個預設內建動畫規則，改由新手導覽引導從 KazumiRules 倉庫加回**：目前內建的 3 個規則（`rules/AGE.json`、`rules/7sefun.json`、`api/kazumi.js` 的 `Girigirilove`）與 KazumiRules 倉庫重複；階段 6 時改為預設不內建這 3 個規則（改由使用者自行匯入），並在「新手導覽」介紹自訂來源規則／KazumiRules 倉庫功能時，一步一步教使用者怎麼從倉庫把這三個規則加回來（需確認 `KazumiRules` 倉庫裡這三個名稱與可用性，若其中有需要自訂或特殊 API 處理的要在實作前先核對）。
  10. （2026-12-10）**登入 token 雜湊由 SHA-256 改成 SHA-512**：`api/auth.js` 的 `hashToken`（`sessions.db` 的 `tokenHash`）改用 SHA-512。要做舊資料相容：查 token 時先用 SHA-512 找，找不到再用 SHA-256 找，找到就就地換成 SHA-512，避免改版後所有人被強制登出（30 天後舊格式自然消失，可再移除相容碼）。**不要動** `api/kazumi.js` 的 SHA-256（那是對方網站 API 要求的簽章格式，改了會壞）；`api/subscriptions-checker.js` 的網頁內容比對雜湊只用來偵測變動、與安全無關，維持 SHA-256（若要改，每個訂閱第一次檢查會誤報一次「網站內容已更新」）。密碼本身是 `crypto.scrypt` 加鹽，不受影響。完成後同步更新 `docs/rebuild-spec.md`（順便補上 scrypt 細節：16 bytes 鹽、64 bytes 雜湊、`scrypt:鹽:雜湊` 格式、舊明文密碼登入時自動升級）。
  11. （2026-12-10）**「清空書籤」要不要連訂閱與通知一起清**：`docs/phase2-spec.md` A1.3 寫 `/api/user/clear` 要一併刪除 `subscriptions.db`、`notifications.db`，但實作沒做；現有 `/api/user/clear` 只清書籤（書架、音樂庫也不清），連訂閱一起清反而和其他資料不一致。階段 2 審查時維持「只清書籤」，請使用者決定：(a) 維持現狀並把 phase2-spec 改成符合實作；或 (b) 改成清空全部帳號資料（書籤、書架、音樂、訂閱、通知），並把按鈕文字改清楚。相關檔案：`api/sync.js`、`js/app.js` 的清空按鈕。
  12. （2026-12-10，階段 3B 順手發現）**`window.state` 是 `undefined`，幾處判斷永遠為假**：`js/app.js` 的 `state` 是頂層 `const`，不會變成 `window.state`，但 `js/app.js` 約 4349～4355 行的 `window.getFallbackAnimeCover`（想反查書籤庫真實封面）、`js/notifications.js` 約 1170 行（取書籤清單）、`js/custom-rules.js` 約 202 行（取目前使用者）都用 `window.state`，所以那些分支從沒執行過。修法二選一：在 `app.js` 宣告 `state` 後加 `window.state = state;`，或把這幾處改成 `typeof state !== "undefined"`（階段 3B 的 `js/ai-summary.js` 用後者）。修之前先確認改成有效後不會出現新行為（例如備用封面開始出現書籤的封面）。
  13. （2026-12-10，階段 3B）**閱覽檯「最近閱覽」小細節**：(a) `.reading-desk.has-recent` 只在 `renderReadingDesk(null)` 時更新，閱覽檯空著時才新增第一筆閱讀紀錄，提示文字改由 CSS `:has()` 收起，舊瀏覽器要確認行為；(b) 摘要的 `summary.method === 'extractive'`（網頁沒有 ≥40 字的描述）時，段落與重點清單內容會重複，側欄只有 300px 看起來贅，可改成只列重點（`js/reading-desk.js` 的 `paintSummaryContent`）；(c) 閱覽檯摘要與站內開啟面板各自呼叫 `/api/reader/extract`，都計入同 IP 每分鐘 20 次的限流，可考慮共用前端快取。
  14. （2026-12-10，階段 3B）**AI 供應商實測**：OpenCode Go 官方文件只確認 `claude-haiku-5-5` 的模型 id，`kimi-k3`、`deepseek-v4-pro` 是依 Zen 文件推測（介面已標「未確認」）；Gemini 的 `x-goog-api-key` 標頭是依官方慣例，文件擷取沒讀到該頁尾端。三者都要等站長拿到真的 key 實測一輪（`/inference/go/openai/v1/chat/completions` 對各模型是否都通、`x-opencode-session` 要求），再更新 `api/ai.js` 的 `PROVIDERS`。3B 的測試只到「送出的請求內容正確＋回應解析＋錯誤處理」（測試替身），沒打過真的供應商。
  15. **【已完成 2026-12-11，Claude：真正原因是 `api/sync.js` 的 `parseRequestBody` 用 `body += chunk` 逐塊把位元組轉字串，中文字的 UTF-8 位元組被切在兩塊之間就變「���」，大量書籤同步時隨機壞字（不只標題，備註也有）；改成收原始位元組最後一次解碼，`api/docker.js` 兩處同樣修正；新增 `scripts/test-body-utf8.js` 回歸測試，並用 785KB 中文書籤實際上傳、讀回確認 0 個替代字元。已經壞掉的舊資料救不回來】** （2026-12-10，使用者在 8095 發現）**書名出現亂碼「第4���」**：例如書脊提示「Fate/Grand Order 藤丸立香想不明白 第4���」。查過不是顯示問題：`bookmarks.db` 裡那筆標題本身就存了三個 U+FFFD（替代字元），是收藏當下就壞了，推測是擷取標題時把多位元組字元切在中間或用錯編碼解碼（可能來源：篡改猴 `tampermonkey/web-library.user.js` 的標題截斷、`api/safe-fetch.js` 的 `decodeBody` 編碼判斷、或書籤匯入）。要做：(a) 找出是哪條收藏路徑產生的並修好；(b) 儲存時去掉結尾的 U+FFFD；(c) 視需要提供一次性清理舊資料（只能刪掉替代字元，原字救不回來）。
  16. **【已完成 2026-12-11，Claude：新增一律回 200 的 `GET /api/packs/admin/status`（`{ ok, isOwner }`），`js/learn.js` 先問它，是站長才讀 `admin/system`】** （2026-12-10，Claude 審查 3D 時發現）**學習站每次開啟都在 console 留一筆紅色 403**：`js/learn.js` 啟動時用 `GET /api/packs/admin/system` 試探是否為 `OWNER_USER`，非站長一律回 403，瀏覽器 console 會記成錯誤（功能正常）。可改成在 `/api/packs` 或 `/api/user/profile` 回傳 `isOwner`，或新增不回錯誤碼的 `GET /api/packs/admin/status`。相關檔案：`js/learn.js`、`api/packs.js`。
  17. **【已完成 2026-12-11，Claude：`api/reader.js` 解析前移除參考文獻／導航框／資訊框等元素、「參考文獻／外部連結／References…」標題之後截掉、摘要排除表格列與存檔樣板句並去掉 [18] 引用標記；維基百科條目改用 REST API `page/summary` 的導言（`method: 'wikipedia'`，中文送 zh-tw）。實測化物語、臺北101、Taipei 101 參考文獻區塊都變 0】** （2026-12-10）**維基百科的「內容摘要」挑到參考文獻**：讀到維基百科頁面後（429 已修：改送誠實的 User-Agent），非 AI 的抽取式摘要選出的句子是「（原始內容存檔於2019-02-05）」這類參考文獻行。`api/reader.js` 的抽取式摘要要排除參考文獻／外部連結區塊與這類樣板句（可考慮維基百科改用 REST API `/api/rest_v1/page/summary/<標題>` 的 `extract`）。
  18. **【已完成 2026-12-11，Claude】** （2026-12-10，使用者決定）**閱覽檯空著時改成「隨機推薦一本」**：現在空著時顯示「最近閱覽」，和主頁「繼續閱讀」重複。改成整個閱覽檯只放一本隨機抽出的書（優先挑入館很久、很久沒開或從沒點過的），顯示封面、標題、分類、入館日期，附「換一本」按鈕，點書直接抽出那本。相關檔案：`js/reading-desk.js`、`js/app.js` 的 `renderReadingDesk(null)`。第六輪「沒選書時：最近閱覽」的決議以此取代。
  19. **【已完成 2026-12-11，Claude】** （2026-12-10，使用者決定）**積讀書塔依類型換外觀**：現在每本都畫成一樣的書。改成依書籤分類換 3D 外觀：動畫／影片＝BD／DVD 盒（可沿用動畫盒的做法）、漫畫／小說＝書本、一般網頁＝筆記本或文件夾、資源／其他再定。相關檔案：`js/three-tower.js`（可參考 `js/three-anime-box.js`）。
  20. **【已完成 2026-12-11，Claude】** （2026-12-10）**音樂動態島蓋在積讀書塔／3D 書頁上面**：3D 面板 z-index 已改成 1045（讓「站內開啟」等 Bootstrap 視窗能蓋在上面），但動態島是 1080，所以開書塔時動態島浮在 3D 畫面上方。比照 `css/style.css` 的 `body.modal-open .dynamic-island-container { z-index: 1040 }`，3D 面板開著時也把動態島降到 1040（例如 `body:has(.wl-tower-overlay, .wl-book3d-overlay) .dynamic-island-container:not(:has(.notifying)) { z-index: 1040; }`）。
  21. **【已完成 2026-12-11，Claude】** （2026-12-10，使用者回報）**從 KazumiRules 倉庫匯入 giriGiriLove 失敗**：訊息「規則驗證失敗：規則缺少 searchURL」。階段 6 第 9 項移除了內建的 Girigirilove（原本在 `api/kazumi.js` 有特殊處理），但倉庫版規則格式不同（推測沒有一般的 `searchURL`，改用其他欄位或 POST 搜尋），`api/custom-rules.js` 的驗證不接受，導致使用者加不回來。要做：核對倉庫裡 giriGiriLove 規則的實際欄位，讓驗證與搜尋支援它（或保留它的特殊處理）；AGE、7sefun 一併實測匯入與搜尋播放。
  22. **【已完成 2026-12-11，Claude】** （2026-12-10，使用者決定）**新手導覽的 KazumiRules 那一步改成「動手做」**：現在第 3／5 步只用文字說明匯入步驟。改成導覽到這步時直接開啟「自訂來源規則」視窗並切到「從 KazumiRules 匯入」，依序高亮要按的地方（搜尋框、勾選 AGE／Girigirilove／7sefun、「匯入勾選的規則」按鈕），讓使用者自己按完再進下一步；按「下一步」或跳過也要能繼續。相關檔案：`js/tour.js`、`js/custom-rules.js`。需要第 21 項先修好，Girigirilove 才加得進去。
  23. **【已完成 2026-12-11，Claude】** （2026-12-10，使用者回報）**Bangumi 個人授權令牌（Token）重進 ACG 區就不見**：「同步 Bangumi 追番清單」視窗填的 Token 沒有保存。比照 AI 摘要 key 的做法：登入帳號把 Token 以 AES-GCM 加密存伺服器（主金鑰 `AI_KEY_SECRET`，獨立欄位或集合、`publicUser()` 與完整備份都不含、API 只回末四碼與「已設定」，刪帳號一併刪除）；Bangumi 代理請求改由伺服器帶上解密後的 Token，前端不再拿到明文；訪客只存 sessionStorage。相關檔案：`js/acg.js`（同步視窗）、`api/sync.js`（`/api/bangumi` 代理）、`api/ai.js` 的加解密可抽出共用。
  24. **【已完成 2026-12-11，Claude：自訂規則播放遇到 agedm／7sefun 網址時先用 `api/kazumi.js` 原本的 `crawlAgePlayer`／`crawl7sefunPlayer` 取直連，失敗才退回通用引擎；實測兩站都能站內播放】** （2026-12-11，Claude 實測時發現）**AGE、7sefun 從 KazumiRules 匯入後只能「另開分頁」播放**：通用規則引擎（`api/custom-rules.js` 的 `animePlay`）從這兩站的播放頁找不到影片直連，回 `isBlockedIframe`（Girigirilove 是 API 模式、可直接在站內播）。階段 6 第 9 項移除內建規則前，`api/kazumi.js` 的內建 AGE／7sefun 爬蟲（`crawlAgeEpisodes` 等）可能有專屬的播放處理，要比對兩者差異，看能不能讓通用引擎（或保留內建處理）也直接在站內播放。
  25. **【已完成 2026-12-11，Claude：新增 `PUBLIC_BASE_URL`＋`/api/site-info`；公開書架與內容包分享連結有設定就用它，本機網址時顯示提醒】** （2026-12-11，使用者問）**公開書架／內容包的分享連結在 localhost 上給別人沒用**：`js/shelves.js` 的公開書架連結與 `js/learn.js` 的內容包分享連結都用 `location.origin` 組成，在 8090／8095 會變成 `http://localhost:…`，別人電腦打不開。加環境變數 `PUBLIC_BASE_URL`（例如 Render 的 `https://…onrender.com` 或區網／通道網址），由後端（例如 `/api/health` 旁的 `/api/site-info` 或個人資料 API）提供給前端，有設定就用它組分享連結，沒設定時維持 `location.origin` 並在設定視窗提示「這是本機網址，別人打不開」。
  26. **【已完成 2026-12-11，Claude：採 b——桌機關掉 3D 書頁後閱覽檯保留剛看的那本（`state.deskKeepId`），按閱覽檯的 × 才回到隨機推薦；導覽拆成「3D 抽書開書與站內閱讀模式」（框書架）與「閱覽檯：剛看的書與隨機推薦」（框閱覽檯）兩步】** （2026-12-11，使用者回報）**新手導覽第 10 步「3D 抽書開書、閱覽檯摘要與站內閱讀模式」說明和框的位置對不上**：桌機書架配色時這一步框的是右側閱覽檯（`#readingDesk`，沒選書時是「隨機推薦一本」），文字卻大多在講「在書架檢視點書脊或按 Enter 抽書」。另外說明寫「桌機右側閱覽檯會同步顯示這本書的摘要」，但實際上 3D 書頁打開時會蓋住閱覽檯，看不到；關掉書頁後閱覽檯又變回「隨機推薦一本」，等於使用者從來看不到「同步顯示」。相關檔案：`js/tour.js`（第 125～129 行）、`js/app.js` 的 `renderReadingDesk`、`js/reading-desk.js`。修法候選（修之前和使用者確認）：(a) 拆成兩步，一步框書架講抽書開書，一步框閱覽檯講隨機推薦，並刪掉「同步顯示」那句；(b) 關掉書頁後閱覽檯保留剛看的那本，讓「同步顯示」有意義。
  27. **【已完成 2026-12-11，Claude：使用者選 b——置頂維持排最前面，書架檢視在置頂與一般書之間放金色書擋（`.shelf-pin-sep`），卡片／清單檢視加「以上為置頂」虛線分隔（`.bookmark-pin-sep`）】** （2026-12-11，使用者回報）**「最新收藏」看起來沒有按新到舊排**：查過排序本身正確，是置頂（橘色書籤緞帶）的書在任何排序下都固定排最前面（`js/app.js` 的 `getFilteredBookmarks` 最後一次 sort），置頂書比較舊，所以看起來亂。待使用者決定置頂要不要在「最新收藏」下也排最前面。 **2026-12-15 改：使用者回報選「最新收藏」跟「置頂優先」一樣，改成只有「置頂優先」才把置頂排前面並顯示分隔，其他排序置頂不插隊。**
  28. **【已完成 2026-12-11，Claude：使用者選 a——篡改猴 1.12.0 收藏視窗加「存到」下拉選單（列出有登入憑證的站：8090、8095、Render 等，標示帳號），記住上次選的，只送選定那台；腳本會自動認得 localhost／127.0.0.1／*.onrender.com 上的 Web Library 頁面並記下登入；Alt+N 記事本存到同一個位置。用替身 GM 函式在瀏覽器實測：選項正確、存到選定站、記住選擇、選的站失敗時不會改存別台】** （2026-12-11，使用者回報）**同時開 Render 和 8095 時，Alt+B 收藏一律存到 8095**：篡改猴 `submitBookmark` 依固定順序（設定面板自訂網址 → 8090 → 8095 → 127.0.0.1）送給第一個有登入憑證的伺服器；Render 只有在設定面板把網址改成 Render 時才是候選，而且那時會排第一、永遠蓋過 8095。沒有「這次要存到哪一台」的選擇。相關檔案：`tampermonkey/web-library.user.js`（`WL_DEFAULT_API_URLS`、`wlCandidateUrls`、`wlBindTokenFromSite`、`submitBookmark`、收藏對話框）。修法待使用者決定。
  29. **【已完成 2026-12-11，Claude：Bangumi API 本身回傳的標題／簡介就帶 HTML 實體（例如「威尔什&amp;榭达」）。前端新增 `decodeBgmText()`（`js/app.js`，用 textarea 還原，顯示時照常 escapeHtml），用在 ACG 每日放送、首頁輪播、Bangumi 收藏同步成書籤、手動綁定 Bangumi；後端 `api/sync.js` 動畫盒資料與 `api/kazumi.js` Bangumi 搜尋用 `decodeHtmlEntities`。實測 ACG 區顯示「苍蓝传承 威尔什&榭达」；現有書籤沒有帶實體的，不用清理】** （2026-12-11，Claude 測試時發現）**ACG 區有作品標題顯示成「&amp;」**：例如「苍蓝传承 魔导师&amp;蝴蝶」（ACG 首頁的作品卡片）。可能是來源資料本身就帶 HTML 實體、前端又跳脫一次；要查是哪個來源（Bangumi 每日放送／番劇資料）並在後端還原實體（可用 `api/xpath-lite.js` 的 `decodeHtmlEntities`）。
  30. **【已完成 2026-12-11，Claude：≤576px 隱藏 Kazumi 徽章、標題不限 140px；待命畫面搜尋框改置中在控制列以上並縮小，播放區待命時至少 300px；控制列按鈕可換行、全螢幕只留圖示。375／393px 與放大字級 115% 實測無重疊、無溢出（頁面沒設 viewport-fit=cover，iOS 會自動避開 safe-area）】** （2026-12-11，使用者回報）**iPhone 15 Pro 上 Kazumi 動漫劇院播放器的控制列互相重疊、切到選項**：Render 站以 iOS 瀏覽器（Instagram 內建瀏覽器）開啟時，播放器頂列標題被擠成「動漫劇院播…」，「搜尋動漫片名／搜尋來源」那一列被進度條蓋住看不到，時間、-10s／+10s、全螢幕按鈕擠成一排。要檢查 393px 寬（含 iOS safe-area）下播放器面板的版面：頂列按鈕換行或收進選單、搜尋列不要和進度條疊在一起。相關檔案：動漫劇院播放器的 HTML／CSS（`acg.html` 與對應 js）。
  31. **【已完成 2026-12-11，Claude：選擇：「播放來源」視窗資訊列加一顆「AI 解說」（片名取搜尋框，簡介附各來源搜到的作品名稱，請 AI 說明哪個是正篇／劇場版／OVA），漫畫搜尋結果每筆加「AI」按鈕（帶作者＋簡介）；都沿用 AiSummary.explain 與 /api/ai/explain】** （2026-12-11，使用者要求）**動畫與漫畫區也加 AI 解說**：目前 AI 解說只在部分地方有；希望 ACG 的「播放來源」清單（動畫作品，例如光之美少女搜尋結果）與條漫閱覽器的「漫畫搜尋與章節選集」結果也能叫出 AI 解說（介紹這部作品在講什麼、哪一部是正篇／劇場版等）。沿用現有 AI 解說的 API 與 UI，開工前先確認要放在哪個按鈕、解說內容範圍。
  32. **【已完成 2026-12-11，Antigravity 撰寫、Claude 審查：導覽第一步不框元素、說明網站用途；書架空時略過依賴書籤的步驟、改框「立即新增收藏」；TOUR_VERSION 升為 3】** （2026-12-11，使用者回報）**沒有收藏時，新手導覽沒教到網站在做什麼**：書架空著時（只有「繼續閱讀」、積讀書塔 0 本、「找不到符合的收藏網頁」空狀態），導覽的步驟因為要框的元素不存在而跳過或講不到重點，使用者看完不知道這網站是做什麼的。修法方向：空書架時導覽改用示範內容或改寫步驟，先說明網站用途（收藏網頁、閱覽、ACG 區、學習站等）並帶到「立即新增收藏」。相關檔案：`js/tour.js`、空狀態區塊。
  33. **【已完成 2026-12-11，Claude：刪掉 login.html 的 localStorage.setItem('currentUser')，removeItem 保留；全站沒有讀 localStorage.currentUser（只讀 sessionStorage）。8090 勾記住我登入後確認 localStorage 只有 rememberedUser】** （2026-12-11，使用者在 8095 DevTools 看到後詢問）**登入頁勾「記住我」時多寫一份 `localStorage.currentUser`**：`login.html` 第 731 行把含 token 的使用者資料寫進 localStorage 的 `currentUser`，但全站只從 sessionStorage 讀 `currentUser`，免登入靠的是 `rememberedUser`（有 30 天 `expiresAt`）。這份冗餘副本沒有到期時間，`rememberedUser` 過期後 token 仍留在本機。修法：刪掉第 731 行（第 735 行的 removeItem 與 `app.js` 登出時的 removeItem 保留，用來清掉舊資料）。
  34. **【已完成 2026-12-11，Antigravity 撰寫、Claude 審查：`/api/site-info` 回 `ephemeral`、`siteNotice`；`js/ephemeral-notice.js` 在首頁與 ACG 頁顯示可關閉提示條；2026-12-12 補登入頁（卡片上方），平板以上文字置中，動態島被 `js/island-dodge.js` 移到導覽列下方時（body 加 `island-below-nav`）才往下讓位，不再用寫死的寬度判斷】** （2026-12-11，使用者要求）**Render 展示站要提醒使用者：重新部署後帳號與書籤會不見**：Render 免費方案的檔案系統是暫時的，NeDB 資料在重新部署（以及閒置休眠後重啟）時都會清空，目前站上沒有任何提示。「部署完再通知」沒有用，因為那時帳號已經不見了，所以要事先提醒。做法：(a) 後端 `/api/site-info` 多回 `ephemeral: true`（偵測到 `RENDER` 環境變數，或另設 `EPHEMERAL_DATA=1`）；(b) 登入／註冊頁與首頁頂部顯示可關閉的提示條：「這是展示站，重新部署或閒置重啟後帳號與書籤會清空，重要資料請用匯出功能備份」，關閉後記在 localStorage，不要每次都跳；(c) 可選的環境變數 `SITE_NOTICE`，有設就在提示條顯示那段文字，用來事先公告「預計某日重新部署」。相關檔案：`server.js`（site-info）、`js/site-info.js`、`login.html`、`index.html`。
  35. **【已完成 2026-12-11，Antigravity 撰寫、Claude 審查：`announcements.json`＋公開 `GET /api/announcements`；鈴鐺「站務」分類（訪客可看，已讀存 localStorage `wl_announcements_read_v1`）；啟動時推播未推過的公告，`data/announcements-pushed.json` 記錄，首次啟動只記錄不推；推播設定加「站務公告」開關。之後每次加功能／修 bug 在 announcements.json 加一筆】** （2026-12-11，使用者要求，和第 34 項一起做）**站務公告：新功能、修 bug、重新部署都放進站內通知，並能推送系統通知**：現有的通知鈴鐺（`js/notifications.js`，類型有網站／動畫／漫畫／小說）與 Web Push（`api/push.js`，目前只推新書到館）擴充一種「站務公告」類型。做法：(a) 公告來源是倉庫裡的檔案（例如 `announcements.json`：id、日期、類型 新功能／修正／部署、標題、內文），跟著程式碼一起部署，所以 Render 重新部署後新公告會自動出現；第 34 項的 `SITE_NOTICE` 也併進來，顯示成一則「部署」公告；(b) `GET /api/announcements` 公開讀取，訪客也看得到；已讀狀態：登入者存伺服器、訪客存 localStorage；(c) 伺服器啟動時找出還沒推播過的公告 id，推給有開推播的裝置（推播設定加「站務公告」開關，預設開），已推播的 id 記在 data，避免重啟重複推；Render 資料清空後推播訂閱也會不見，這是預期行為，要寫在第 34 項的提示裡（請重新開啟推播）；(d) 每次 commit 新功能／修 bug 時順手在 `announcements.json` 加一筆，寫進 rebuild-spec 與工作流程。相關檔案：`js/notifications.js`、`js/push.js`、`api/push.js`、`api/subscriptions.js`、`server.js`、`sw.js`（推播點擊開啟的網址）。
  36. **【已完成 2026-12-11，Claude：篡改猴 1.13.0：收藏視窗打開時才掛捕獲階段 Esc 監聽，取消／×／點外面／送出成功都走 wlCollectorHide() 並移除監聽；替身 GM 函式實測 Esc 關閉、關閉後 Esc 不再被攔】** （2026-12-11，使用者回報）**篡改猴 Alt+B 收藏視窗按 Esc 不會關閉，Alt+N 記事本會**：兩個視窗行為要一致——Alt+B 的「收藏至 Web Library」對話框也要支援 Esc 關閉（等同按「取消」），關閉時移除 keydown 監聽，避免和網頁本身的 Esc 衝突（例如 Instagram）。可直接沿用 Alt+N 的 Esc 處理寫法。相關檔案：`tampermonkey/web-library.user.js`，改完版本號加一。
  37. **【已完成 2026-12-11，Claude：和第 36 項同版 1.13.0：預覽框 clamp(120px, 26vh, 210px)、深色底、object-fit: contain，◀ ▶ 移到圖片左右外側】** （2026-12-11，使用者回報）**篡改猴收藏視窗的封面預覽圖太小、圖被切掉**：「已自動偵測封面圖」的預覽框很扁（約 110px 高），圖片用裁切填滿，看不出整張圖是什麼，左右切換箭頭又壓在圖上。改成較高的預覽框（例如 180～220px，視窗高度不夠時縮小）、圖片完整顯示（`object-fit: contain`，留邊用深色背景），箭頭移到圖片外側或加半透明底以免擋圖。相關檔案：`tampermonkey/web-library.user.js`，與第 36 項一起改、版本號只加一次。
  38. **【已完成 2026-12-11，Claude：查到的原因：(a) 公開書架開關只在主頁「個人選單 → 公開書架設定」，ACG／學習站頁與「編輯個人資料」裡都沒有入口（8095 的 Docker 前端是最新的，入口有在）；(b) 8095 的 PUBLIC_BASE_URL 目前是空的，所以這次不是它造成；同一台伺服器上用測試帳號實測公開書架正常，但「啟用卻沒勾任何分類」時書架會是空的，連結指到別台或資料被清空時是 404。修法：設定視窗說明 PUBLIC_BASE_URL 必須是同一台、和目前網址不同時提醒、沒勾分類時警告；shelf.html 404 顯示「這個書架不在本站」與可能原因、0 筆時說明擁有者可能沒勾分類；入口另加在「編輯個人資料 → 體驗偏好」與 Ctrl+K。Render 上的實際狀況需要使用者確認是不是沒勾分類】** （2026-12-11，使用者回報）**公開書架設定有問題：8095 找不到設成公開的設定、Render 上看不到書籤**：要先查清楚兩件事——(a) 8095（Docker 私用）的設定視窗裡為什麼沒有「公開書架」開關（是被站長／帳號類型條件藏起來、Docker 版前端沒更新，還是入口被移到別處）；(b) 公開書架連結在 Render 打開看不到書籤：可能原因是第 25 項的 `PUBLIC_BASE_URL` 讓 8095 產生的分享連結指向 Render，但書籤資料只在 8095 的資料庫，Render 是另一台伺服器、查不到這個帳號；若是這樣，分享連結必須指向「資料所在的那台」，`PUBLIC_BASE_URL` 只能設成同一台伺服器的對外網址（區網 IP、通道網址），設定視窗要說清楚，並在 Render 上找不到公開書架時顯示「這個書架不在本站」而不是空白。也要確認 Render 本身的帳號開公開書架、用 Render 的連結打開是否正常。相關檔案：`js/shelves.js`、`api/` 公開書架路由、`/api/site-info`。
  39. **【已完成 2026-12-11，Claude：標題改成自動長高、不允許換行的 textarea（Enter 送出），下方顯示 N／120 字；送出時截到 120 字（GitHub Issue 標題上限 256，加「[回報] 」仍在上限內）】** （2026-12-11，使用者回報）**「回報問題」視窗的標題欄打太多字時後面的字看不到**：標題輸入框是單行，長標題超出寬度後看不到後半段。改成會自動長高的多行輸入（或保留單行但顯示字數與上限、送出前預覽完整標題），並確認帶到 GitHub Issues 的標題長度上限（過長時截斷並提示）。相關檔案：`js/feedback.js`。
  40. **【已完成 2026-12-11，Claude：原因：saveWatchHistory 的 Bilibili 分支在沒有封面時用了 kazumiState.cover（上一部動畫的海報），切分 P 也直接傳 kazumiState.cover。改為先用 Bilibili 預設圖，resolve 拿到影片自己的 cover 再換上並記在 kazumiState.biliCover；讀取時偵測 Bilibili／YouTube 紀錄的封面是 bgm.tv 或動畫預設圖就改回（YouTube 用縮圖）】** （2026-12-11，使用者回報）**ACG「最近觀看歷史紀錄」部分封面顯示錯誤**：Bilibili 影片（「超輝夜姬！-番剧-全集…」、「Bilibili 影片 (BV1ZvJa6MEQY)」）的封面顯示成光之美少女的海報，和動漫劇院那筆「名侦探光之美少女！」同一張；YouTube 與另一筆 Bilibili（BV1Vrxv6pEM7）封面正確。疑似寫入歷史紀錄時封面取自「目前播放器／最後一次搜尋的作品海報」這類共用變數，而不是該影片自己的縮圖。要查寫入歷史的地方：Bilibili 應用影片自己的封面（B 站 API `pic`，沒有就用 Bilibili 圖示預設圖），不要沿用上一部作品的海報；已存的錯誤紀錄可在讀取時偵測（來源是 Bilibili／YouTube 但封面網址是 Bangumi 圖）並改用預設圖。相關檔案：ACG 頁的觀看歷史（`acg.html` 與對應 js、`saveWatchHistory` 之類函式）。
