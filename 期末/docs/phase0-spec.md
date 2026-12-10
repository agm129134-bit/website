# 階段 0 規格：SSRF 補洞 ＋ 圖書館主題 ＋ 版面設定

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
