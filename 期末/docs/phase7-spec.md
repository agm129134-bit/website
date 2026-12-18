# 階段 7 規格：AI 館員助手與 2D 桌寵（8 位 Q 版 AI 娘）

> 日期：2026-12-17｜狀態：**7A／7B／7C／7D 全部完成於 `feat/phase7-ai-mascot`（Claude 審查修正後；2026-12-18 補齊 8 位 × 7 狀態共 56 張圖）**
>
> 審查修正（2026-12-17）：書架問答零命中時不再一律擺困擾表情、引用一律可點；`acg.html`／`learn.html` 沒有個人選單，隱藏時改用泡泡提示到首頁選單重新顯示；拿掉雙擊摸頭（會讓對話窗開了又關，摸頭改用工具列愛心鈕）；Esc 在對話窗裡不再連帶收起閱覽檯；「問這一本」正文擷取失敗的網址記 10 分鐘不重抓（成功結果本來就有 reader.js 30 分鐘快取）。
> 參考造型來源：Bilibili `BV1YZx36WEY8`（《目前各大主流AI拟人化-9.0更新》）

---

## 決議摘要

| # | 項目 | 採納決議 |
| :--- | :--- | :--- |
| D1 | 角色陣容規模 | **8 位 AI 娘**（Claude 娘、GPT 娘、Gemini 娘、大肥魚／DeepSeek、千問大小姐／Qwen、智譜娘／GLM、混元娘／Hunyuan、MiniMax 娘）；**不設原創館員娘** |
| D2 | 沒有對應角色的模型 | **從選單移除／過濾**：`opencode-go` 移除 `step-5`；`ollama` 動態清單套用同一份 8 位角色關鍵字白名單過濾，無對應角色之本機模型不顯示 |
| D3 | 訪客／未設定 AI 時 | **完全不顯示桌寵**（不掛載 DOM、不載入圖片）；等登入並具備可用 AI 設定後才登場 |
| D4 | 美術畫風與比例 | **現代日系二遊官方 SD 平塗細線 Q 版（2.5 頭身）**——乾淨細彩線、鮮明飽和發色＋俐落二分陰影（**零 AI 噴槍油光**），以 `BV1YZx36WEY8` 原圖裁切做圖生圖 100% 還原造型 |
| D5 | 角色語氣 | AI 回答預設帶**輕度角色人設語氣**，對話窗內提供**「切換回專業中立語氣」**開關（偏好存 `localStorage`） |
| D6 | 出現頁面範圍 | 跨頁出現在 `index.html`、`acg.html`、`learn.html`；公開書架 `shelf.html` 與登入頁 `login.html` 不載入 |
| D7 | 站長整站開關 | 站長（`OWNER_USER`）於**網頁選單一鍵開關**，同時支援 **Render、Docker 8095 與本機 8090**；共用 `data/site-settings.json` 持久化，並支援 `.env` 環境變數 `MASCOT_ENABLED=false` 強制關閉 |
| D8 | 美術產出方式 | 先以 Nano Banana 試畫 2 位代表角色（千問大小姐、大肥魚）確認畫風，定案後批量生成 8 位 × 7 狀態去背 WebP |

---

## 一、8 位 AI 娘角色設定與自動匹配規則

### 1.1 角色總表（資料驅動 `js/mascot-roster.js` / `images/mascot/manifest.json`）

| 角色 ID | 中文稱呼 | 匹配規則（優先比對 `model` 關鍵字，再比對 `provider`） | Q 版關鍵辨識元素（對齊 `BV1YZx36WEY8`） | 輕度語氣人設 |
| :--- | :--- | :--- | :--- | :--- |
| `claude` | **Claude 娘** | `model` 含 `claude`，或 `provider === 'claude'` | 銅橘捲髮、琥珀眼、黑絲帶花飾、奶油／焦橘維多利亞裙、**懷抱棕色精裝書** | 溫雅嚴謹、條理分明的知性優等生 |
| `gpt` | **GPT 娘** | `model` 含 `gpt` / `o1` / `o3` / `o4`，或 `provider === 'openai'` | 銀白長髮、淡紫眼、精靈耳、**白色彎龍角＋小龍尾**、白裙、身旁漂浮**藍色小精靈球** | 俐落自信、可靠的全能大前輩 |
| `gemini` | **Gemini 娘** | `model` 含 `gemini`，或 `provider === 'gemini'` | 紫粉漸層蓬鬆長髮、**貓耳＋貓尾**、深藍紫偶像套裝、周圍漂浮**四角星芒** | 元氣網感天才、偶爾小誇獎使用者 |
| `deepseek` | **大肥魚** | `model` 含 `deepseek` | 矢車菊藍長髮、呆毛＋頭鰭飾品、藍白女僕頭飾與圍裙、**深藍大鯨魚尾** | 輕鬆幽默、偶爾提摸魚與白飯梗的實力派 |
| `qwen` | **千問大小姐** | `model` 含 `qwen` | 深藍紫長髮＋右肩粗麻花辮、**白底青花瓷流蘇小帽**、靛藍白國風長裙、**折扇＋青花小錦囊** | 優雅熱心、有求必應的勤奮大小姐 |
| `glm` | **智譜娘** | `model` 含 `glm` | 黑藍長髮、暗紅眼、**黑白哥德狼／狐耳＋蕾絲頭飾**、黑白哥德裙、手抱 **`Z` 字黑書** | 冷靜神祕的哥德風圖書學者 |
| `hunyuan` | **混元娘** | `model` 含 `hy`（如 `hy4-`）或 `hunyuan` | 深藍黑直髮、冬裝黑毛領大衣、**鮮紅圍巾**、白百褶裙、腰間小企鵝吊飾 | 沉穩溫暖的冬裝書生感 |
| `minimax` | **MiniMax 娘** | `model` 含 `minimax` | 珊瑚橘捲髮、**白色報童帽**、短版風衣、斜背**場記板小包** | 活潑有鏡頭感的電影／ACG 導演少女 |

### 1.2 模型清單清理與舊資料相容（`api/ai.js`）

1. **`PROVIDERS['opencode-go'].models`**：
   - 現狀：`['deepseek-v4.1-flash', 'hy4-flash', 'step-5', 'glm-5.4', 'minimax-m4']`
   - 調整後：**移除 `step-5`** → `['deepseek-v4.1-flash', 'hy4-flash', 'glm-5.4', 'minimax-m4']`。
2. **`ollama` 本機模型過濾**：
   - `fetchOllamaModels()` 取得本機已安裝清單後，套用共用匹配函式 `resolveMascotId(provider, model)`，**僅回傳能匹配到 8 位角色之一的模型**。
   - 若本機 Ollama 沒有任何符合白名單的模型，AI 設定視窗清楚提示「目前本機 Ollama 尚未安裝對應角色之模型（支援 Qwen / DeepSeek / GLM / Hunyuan / MiniMax 等）」。
3. **舊設定平滑降級**：
   - 若既有使用者於資料庫 `aiDb` 存了已移除模型（如 `step-5`）或非白名單 Ollama 模型，讀取偏好時平滑降級至該供應商第一個有效模型；若該供應商無任何有效模型，則視為未就緒（桌寵不顯示，不報錯、不中斷頁面）。

---

## 二、美術資產與動畫狀態機規範

### 2.1 美術規格

- **畫風規範（已定案 v3 基準）**：現代日系二遊官方 SD 平塗細線 Q 版（2.5 頭身），乾淨細彩線＋鮮明飽和發色＋俐落二分陰影，杜絕 AI 噴槍油膩感與灰淡粉彩感。
- **產圖 SOP**：每隻角色皆從 `BV1YZx36WEY8` 裁切原立繪當角色設計參考（Character Reference），並同時鎖定已核准的 **v3 千問大小姐 / 大肥魚** 作為畫風錨點（Style Reference），單張循序生成以確保全 8 位線寬、頭身比與發色濃度完全一致。
- **輸出格式**：去背透明底 WebP（原始定稿 PNG 留存於備份／工作區，上線轉壓 WebP），統一畫布 `256×256`（2x 高清，網頁實際渲染寬高 `116px–132px`）。
- **四色系 × 淺深色適配**：前端對桌寵圖片施加極淡外層 `drop-shadow`（隨淺深色主題微調對比），確保深髮（智譜娘、混元娘）在深色模式、淺髮（GPT 娘）在淺色模式皆清晰不吃色。
- **目錄結構**：
  ```text
  期末/images/mascot/
    ├── claude/    (idle.webp, blink.webp, listening.webp, thinking.webp, speaking.webp, happy.webp, troubled.webp)
    ├── gpt/
    ├── gemini/
    ├── deepseek/
    ├── qwen/
    ├── glm/
    ├── hunyuan/
    └── minimax/
  ```

### 2.2 六大狀態 × 七張差分與 CSS 動畫

| 狀態 | 使用圖檔 | 觸發時機 | CSS 動畫行為 |
| :--- | :--- | :--- | :--- |
| `idle`（待機） | `idle.webp` + `blink.webp` | 預設待機；每 3.5~6.5 秒隨機閃爍 `blink.webp` 約 150ms | 緩慢柔和上下呼吸浮動（約 3.6s 週期） |
| `listening`（聆聽） | `listening.webp` | 滑鼠懸停、開啟對話窗、使用者正在輸入框打字 | 輕微前傾／抬頭聚焦感 |
| `thinking`（思考） | `thinking.webp` | 送出 AI 館員提問等待回覆、或閱覽檯執行「AI 摘要／解說」期間 | 左右輕微搖擺＋頭頂顯示動態 `…` 氣泡 |
| `speaking`（說話） | `speaking.webp`（與 `idle.webp` 交替） | AI 回覆剛送達並顯示於氣泡／對話窗期間（約 2.5~4 秒） | 輕快微彈跳＋嘴型交替 |
| `happy`（開心） | `happy.webp` | 回覆完成、AI 摘要完成、點擊摸頭彩蛋 | 開心輕跳一次＋淡出星光／小愛心微粒 |
| `troubled`（困擾） | `troubled.webp` | API 逾時、金鑰失效、頻率限制、或書架檢索不到相關收藏 | 輕微左右抖動一次＋提示原因泡泡 |

- **懶載入**：初始化只預載**目前出場的 1 位角色**（7 張 WebP 合計約 150~250 KB）；使用者切換 AI 供應商／模型時才動態載入新角色資源。
- **減少動態效果**：偵測 `@media (prefers-reduced-motion: reduce)` 時，全面停用呼吸、彈跳、搖擺、微粒等 CSS 動畫，僅做靜態表情切圖（眨眼亦改為靜止不閃）。

### 2.3 待機特殊動畫彩蛋（`easter` 狀態，2026-12-18）

- **專屬動態素材（8 位各 1 張合成動態 WebP，`256×256`、`loop=0`）**：
  - `claude/refuse.webp`（2750 ms）、`gpt/draw.webp`（2650 ms）、`gemini/banana.webp`（2620 ms）、`deepseek/eat.webp`（2620 ms）、`qwen/gift.webp`（2900 ms）、`glm/sleep.webp`（4100 ms）、`hunyuan/penguin.webp`（2700 ms）、`minimax/action.webp`（2600 ms）。
  - 僅收錄合成動態 WebP（不將拆幀原圖 `*-1..4.webp` 納入版本庫）。
- **觸發節奏與冷卻**：桌寵於未縮小、對話窗關閉、未懸停、分頁可見狀態下連續 `idle` 滿 **45 秒**起，每 **30 秒**以 **35% 機率**觸發一次；單次播 **1 輪完整動畫**（依各角色 `durationMs` 精準計時）並附上角色專屬短台詞泡泡，播畢自動切回 `idle` 並進入 **90 秒冷卻**。
- **懶載入與從第 1 格重播**：初始載入頁面對彩蛋檔零請求；首次觸發時才以 `fetch()` 取得當前角色之動態 WebP `Blob` 並快取於記憶體，每次播放產生新 `URL.createObjectURL(blob)` 確保必從第 1 格起播，結束／中斷／卸載時立即 `revokeObjectURL`。
- **中斷與無障礙**：滑鼠懸停、點擊、拖曳、摸頭、縮小、分頁切背景（`visibilitychange`）或 AI 活動事件均立即中斷彩蛋；`prefers-reduced-motion: reduce` 啟用時完全停用待機彩蛋排程。另於 `window.AiMascot.triggerEasterEgg()` 提供 Console 測試入口（工具列維持無多餘按鈕）。

---

## 三、站長整站開關（Render + Docker 8095 + 本機 8090 通用）

### 3.1 儲存層統一（抽離 `api/site-settings.js`）

- 將 [api/announcements.js](file:///f:/網站系統設計/website/期末/api/announcements.js) 現有的 `data/site-settings.json` 原子寫入邏輯（temp file + `fs.renameSync`）抽成共用模組 `api/site-settings.js`。
- 新增欄位 `mascotEnabled`（布林值，檔案缺省為 `true`）。
- 支援環境變數 `MASCOT_ENABLED`：若設為 `off / 0 / false / no`，則視為 `envForcedOff: true`，全站一律強制停用，網頁選單顯示「已由環境變數關閉」。

### 3.2 API 介面（沿用本站不誤踢登入規範）

- `GET /api/mascot/config`：
  - 一律回 `200 { ok: true, enabled, isOwner, envForcedOff }`（未登入或非站長不回 `401`，避免觸發前端登入失效導轉）。
- `POST /api/mascot/config`（Body：`{ enabled: boolean }`）：
  - 驗證 `OWNER_USER`（沿用 `api/owner.js`）；非站長回 `403`，未啟用 `OWNER_USER` 回 `403`。
  - 若 `envForcedOff` 為 `true` 回 `409` 說明由環境變數控制。
  - 更新 `data/site-settings.json` 並回傳最新狀態。
- **前端選單位置**：站長（`isOwner === true`）在個人選單看到「**整站 2D 桌寵（開／關）**」切換項——由於走純標準後端 API，**Render 與 Docker 8095 與本機 8090 的網頁選單都原生可用，無需重建容器**。

---

## 四、前端跨頁模組與雙層互動 UI

### 4.1 載入範圍與掛載條件

- 載入頁面：`index.html`、`acg.html`、`learn.html` 均引入 `css/ai-mascot.css` 與 `js/ai-mascot.js`。
- 不載入頁面：`shelf.html`（公開唯讀書架）、`login.html`。
- 掛載前檢查：
  1. `GET /api/mascot/config` → 若 `enabled === false`，直接結束（零 DOM、零圖片請求）。
  2. `GET /api/ai/status` → 若未登入、AI 未啟用、或沒有對應 8 位角色的可用預設供應商／模型，直接結束。
  3. 當使用者於 `window.openAiSettings()` 儲存新金鑰或切換模型後，派發自訂事件 `weblibrary:ai-updated`，桌寵即時登場或熱切換角色。

### 4.2 雙層互動體驗

1. **頭頂對話泡泡（短提示層）**：
   - 顯示待機閒聊短句（依角色性格）、狀態回饋（「思考中…」、「找到 3 篇相關書籤！」）、閱覽檯摘要完成通知。
   - 不搶焦點、不遮擋操作，數秒後自動淡出。
2. **精簡對話窗（AI 館員助手層）**：
   - 點擊桌寵展開／收合，自動貼齊桌寵左側或上方（確保不超出視窗邊界）。
   - **提問範圍切換**：
     - **問這一本**（僅在 `index.html` 閱覽檯目前選中書籤時顯示）：針對當前閱讀書籤的標題、網址、筆記、AI 摘要與正文擷取提問。
     - **問整個書架**：在所有書頁皆可用，後端依書籤標題、標籤、分類與已有 AI 摘要檢索相關條目送入 AI 回答，並於回答附上可點擊的書籤引用連結（點擊直接跳轉或開啟閱覽檯）。
   - **語氣切換鍵**：對話窗頂部一顆切換鈕「角色語氣／專業語氣」（預設開啟角色語氣，偏好存 `localStorage`）。
   - **隱私與安全邊界**：第一版**嚴格唯讀**，絕不修改任何書籤或標籤；對話紀錄僅存 `sessionStorage`（關閉分頁即清空），並提供「清空對話」鈕；所有回覆文字透過安全渲染（防 XSS，連結僅限站內書籤 ID 映射）。

### 4.3 拖曳、縮小、關閉與介面避讓

- **拖曳**：Pointer Events（同時支援滑鼠與手機觸控），區分「點擊（位移 < 6px）」與「拖曳」；位置以視窗相對百分比／安全偏移存於 `localStorage`，視窗 `resize` 時自動夾回可視安全區。
- **避讓現有元件**：預設停靠右下角，自動避開手機底欄、回到頂部鈕與動態島（`island-dodge.js`）。
- **縮小／隱藏**：
  - 桌寵 hover／工具小列提供「縮小」與「隱藏」鈕。
  - **縮小態**：收成一顆貼邊圓形小頭像膠囊（顯示當前角色頭像縮圖），點擊立刻恢復。
  - **個人隱藏態**：寫入 `localStorage`，使用者可隨時從個人選單重新「顯示 2D 桌寵」。

---

## 五、AI 館員問答後端設計（`POST /api/ai/chat`）

- **複用現有基礎設施**：直接複用 [api/ai.js](file:///f:/網站系統設計/website/期末/api/ai.js) 的金鑰解密（AES-GCM）、`transport()`、`safeFetchText`、限流與錯誤碼處理。
- **請求格式**：
  ```json
  {
    "scope": "book" | "shelf",
    "bookmarkId": "可選，scope=book 時必填",
    "message": "使用者問題（上限 500 字）",
    "history": [{ "role": "user" | "assistant", "content": "..." }],
    "persona": true
  }
  ```
- **Context 組裝（控制 Token 成本）**：
  - `scope === 'book'`：讀取該筆書籤的標題、分類、標籤、個人筆記、既有 `aiSummary`；若無正文且使用者允許，沿用既有 `/api/reader/extract` 邏輯擷取（受 `MAX_INPUT_CHARS` 上限保護）。
  - `scope === 'shelf'`：先於後端對該使用者書籤做輕量關鍵字／標籤／摘要相關度排序，挑選 Top 12~15 筆最相關書籤（含 id、標題、標籤、分類、摘要片段）作為檢索上下文，並指示模型引用時使用 `[#書籤編號]` 標記，由前端安全還原為站內書籤按鈕。
- **System Prompt 分層**：
  - 基底指令：繁體中文、僅根據提供的書架資料作答、不編造不存在的書籤、嚴格唯讀。
  - 若 `persona === true`：附加當前對應 AI 娘（8 選 1）的輕度口吻描述（保持資訊準確度第一、僅微調稱呼與語尾風格）。
  - 若 `persona === false`：純粹中立專業圖書管理員口吻。

---

## 六、分期實作與驗收計畫

1. **階段 7A — 美術定妝驗收（✅ 2026-12-18 完成）**
   - 先產出 **千問大小姐**、**大肥魚** 2 位 Q 版定妝圖確認畫風。
   - 確認畫風後批量生成全部 8 位 × 7 狀態，去背並壓縮為 `256×256` WebP，放置於 `期末/images/mascot/<id>/`。
   - 實際產出：agy 以 Nano Banana 3 每位生一張 3×2 表情表（blink／listening／thinking／speaking／happy／troubled），切格去背；56 張皆 256×256 RGBA、四角透明，每位約 106–132 KB（共 927 KB）。
   - **`idle.webp` 改用表情表的 `listening` 格**：agy 另外單獨生成的 idle 定妝圖和表情表不是同一張底稿（輪廓 IoU 僅 0.80–0.96，表情表內各格 0.94–0.99），眨眼與說話時 idle↔blink／speaking 交替會看到整個人閃換姿勢。原始單張 idle 定妝圖保留在 agy 產出資料夾，未放入專案。
2. **階段 7B — 後端模型清理、站長開關與聊天 API**
   - `api/ai.js`：移除 `step-5`、新增 `resolveMascotId()` 與 Ollama 白名單過濾、舊偏好降級保護。
   - `api/site-settings.js` + `api/announcements.js` 重構共用、`GET/POST /api/mascot/config`。
   - `POST /api/ai/chat` 實作與單元測試（複用 `__setTransportForTests`）。
3. **階段 7C — 前端 2D 桌寵與 AI 館員介面**
   - `js/ai-mascot.js` + `css/ai-mascot.css` 接入 `index.html`、`acg.html`、`learn.html`。
   - 閱覽檯 `js/ai-summary.js` 連動事件（摘要思考／完成／錯誤同步觸發桌寵表情）。
   - 個人選單加入站長「整站 2D 桌寵開關」與個人「顯示／隱藏桌寵」入口。
   - 同步更新 `index.html`「關於網頁」Roadmap 說明（對齊 8 位角色、拿掉原創館員娘描述）。
4. **階段 7D — 跨環境與視覺驗收**
   - 驗證四色系（`oak / walnut / birch / classic`）× 淺深色對比。
   - 驗證 `375 / 768 / 1440` RWD、觸控拖曳、`prefers-reduced-motion: reduce`。
   - 驗證 Render 與 Docker 8095 站長開關、非站長 403 防護、未登入不載入任何桌寵資源。
