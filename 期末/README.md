# 🌐 個人化網頁收藏圖書館 (Web Library)

網站系統設計期末專題：把書籤收藏、追番、看漫畫、看小說、聽音樂、遊戲攻略集中在同一個網站，登入後跨裝置同步。

- **後端**：Node.js 原生 `http` 模組（不用 Express）＋ NeDB（`nedb-promises`，唯一的 npm 依賴）
- **前端**：原生 JavaScript ＋ Bootstrap 5.3.3 ＋ GSAP 3.12.5（含 ScrollTrigger）＋ Vue 3（遊戲專區）
- **部署**：`node server.js`（8090）或 Docker（8095）

---

## 📁 目錄結構

```text
期末/
├── server.js               # 伺服器入口：靜態檔白名單、API 派發、安全標頭、速率限制
├── package.json
├── Dockerfile / docker-compose.yml / .env.example
├── login.html              # 登入 / 註冊 / 忘記密碼
├── index.html              # 圖書館主頁
├── acg.html                # ACG 專區（新番、動畫劇院、漫畫、小說、遊戲）
├── css/
│   ├── style.css           # 全站樣式（含深色模式、RWD）
│   └── vendor/             # Bootstrap、Bootstrap Icons（固定版本，放本地）
├── js/
│   ├── app.js              # 全站主邏輯（書籤、SPA 換頁、劇院、彈幕、漫畫、小說、音樂、通知、設定）
│   ├── acg.js              # ACG 專區（輪播、每週放送表）
│   ├── custom-rules.js     # 自訂來源規則介面
│   ├── scroll-reveal.js    # 捲動進場動畫共用模組
│   └── vendor/             # GSAP、hls.js、JSZip、Vue 等第三方程式（固定版本，放本地）
├── api/
│   ├── db.js               # NeDB 集合、密碼雜湊、舊資料遷移
│   ├── auth.js             # 登入憑證 (token) 發放、驗證、撤銷
│   ├── sync.js             # 帳號、書籤、書架、音樂、遊戲、自訂規則、Bangumi 代理
│   ├── kazumi.js           # 動畫搜尋、選集、播放解析、彈幕
│   ├── manga.js            # 漫畫搜尋、章節、圖片代理
│   ├── novel.js            # 日本小說（小説家になろう、カクヨム）
│   ├── custom-rules.js     # 自訂規則的伺服器端執行器
│   ├── xpath-lite.js       # 規則用的輕量 XPath
│   ├── safe-fetch.js       # 對外抓取的 SSRF 防護
│   ├── docker.js           # Docker 狀態與一鍵操作（只限擁有者帳號）
│   └── game-defaults.js    # 遊戲專區預設卡片
├── rules/                  # 內建動畫來源規則（Kazumi 格式）
├── tampermonkey/
│   └── web-library.user.js # 篡改猴一鍵收藏腳本
├── images/
├── data/                   # NeDB 資料庫檔（不進 git）
└── docs/
    └── rebuild-spec.md     # 完整重建規格書（功能、API、資料模型、驗收清單）
```

---

## ✨ 功能

### 1. 帳號
- 註冊、登入、登出、訪客模式；可勾選「記住登入狀態 30 天」。
- 訪客資料只存在目前分頁，不會寫到伺服器。
- 個人設定：暱稱、密碼、頭像（預設徽章或自行上傳）、預設排序與分類、Spotlight 特效開關、刪除帳號。

### 2. 圖書館主頁
- 分類：一般網頁、影片、動畫、漫畫、小說、資源、筆記，各分類有數量徽章。
- 搜尋標題、網址、描述、標籤（按 `/` 直接聚焦搜尋框），也能用標籤篩選。
- 排序：最新、最多點擊、標題 A–Z、置頂優先（任何排序都先排置頂）。
- 網格／列表兩種檢視、批次管理、點封面放大、捲動進場動畫。
- 新增時可用「智慧辨識」依網址自動判斷分類與標籤；點「前往」會累計點擊數。
- Bangumi 同步：只匯入，或雙向同步追番狀態（在看、想看、看過）。

### 3. 匯出、備份與還原（右上角帳號選單）
| 選項 | 內容 |
|---|---|
| 匯出書籤 (JSON) | 只有主頁書籤，訪客也能用 |
| 匯入書籤 (JSON) | 匯入書籤檔，網址或 id 相同就更新，否則新增 |
| 完整帳號備份 (JSON) | 需要登入。內容包括個人資料與偏好、主頁書籤、漫畫和小說書架、觀看與閱讀紀錄、自訂來源規則、遊戲專區自訂卡片、音樂庫；不含密碼與登入憑證 |
| 還原完整備份 | 需要登入。用備份檔**整份取代**目前帳號的資料，還原前會再確認一次 |

### 4. ACG 專區
- 本日新番輪播與每週放送表（Bangumi 資料，連不上時有離線備援）。
- **動畫劇院**：多個來源的搜尋與播放，搭配彈幕（彈彈play、Bilibili），有觀看紀錄。
- **條漫閱覽器**：多個漫畫來源，閱讀歷史會同步到伺服器。
- **小說閱讀器**：日本小說網站，也可以上傳 EPUB／TXT；有三種閱讀主題和字級調整。
- **立體書架**：漫畫和小說的收藏用 3D 書架呈現，把書拖到垃圾桶就能刪除。
- **遊戲專區**（Vue 3）：預設攻略卡片，也可以新增自己的卡片。
- **自訂來源規則**：動畫、漫畫、小說都能加自己的來源，另外提供「給 AI 的規則生成指令」。

### 5. 音樂庫（頂部動態島）
- 線上搜尋歌曲、收藏、循環／隨機／單曲循環。
- 主頁和 ACG 專區之間換頁，音樂不會中斷；開始播影片時，音樂會自動暫停。
- 全站通知也從動態島彈出。

### 6. 篡改猴 (Tampermonkey) 收藏腳本
- 安裝 `tampermonkey/web-library.user.js` 後，在任何網頁按 <kbd>Alt</kbd>+<kbd>B</kbd> 就能收藏，自動抓標題、網址和封面。
- <kbd>Alt</kbd>+<kbd>N</kbd> 開啟快捷記事本，可以附上目前畫面的截圖。
- 不用填 API Token：只要先在瀏覽器登入 Web Library 一次，收藏就會存進那個帳號；訪客的收藏改複製到剪貼簿。

### 7. 其他
- 深色模式全站套用；手機、平板、桌機都能用（375–1920px）。
- 「關於網頁」用飄浮書頁介紹網站用途、版本演進與使用的技術。

---

## 🔒 安全設計

- 密碼以 `scrypt` 加鹽雜湊儲存。
- 登入後伺服器發一組 token，所有帳號 API 都要在 `X-WL-Token` 標頭帶它。伺服器只依 token 判斷是哪個帳號，沒有有效 token 就回 401，所以無法讀寫別人的資料。token 30 天有效，資料庫只存雜湊；登出、改密碼、刪帳號時會作廢。
- 登入、註冊、忘記密碼都有速率限制：同一 IP 10 分鐘內最多 30 次。
- 沒有 Email 驗證，所以「忘記密碼」預設不能改成新密碼，要設定 `ALLOW_PASSWORD_RESET=true` 才會開放。請只在信任的私人環境開啟。
- 伺服器對外抓取一律經過 SSRF 防護；靜態檔採白名單，`data/`、`.env`、`server.js` 都無法下載。
- 第三方前端程式固定版本、放在本地，不從 CDN 載入。

---

## 🚀 啟動方式

需要 Node.js 20 以上。

### 本機（8090，展示用）

```bash
npm install
npm start          # 開啟 http://localhost:8090
```

資料存在 `./data/`。

### Docker（8095，私用）

```bash
cp .env.example .env   # 依需要填入設定
docker compose up -d --build   # 開啟 http://localhost:8095
```

資料存在 Docker 具名 volume `web-library-data`，和 8090 分開。重建容器不會遺失資料，但**不要**執行 `docker compose down -v`，這會把資料一起刪掉。

伺服器資料的備份方式：

```bash
docker cp web-library:/app/data ./data-backup
```

### 環境變數（`.env`）

| 變數 | 用途 |
|---|---|
| `PORT` | 伺服器埠號，預設 8090 |
| `DEFAULT_ADMIN_PASSWORD` | 第一次啟動時建立的示範帳號 `demo` 的密碼；沒設定就隨機產生，只印在 log |
| `DOCKER_OWNER_USER` | 擁有者帳號（只給 Docker 用），可以使用 Docker 管理選單 |
| `ALLOW_PASSWORD_RESET` | 設 `true` 才開放忘記密碼直接改新密碼 |
| `DANDANPLAY_APP_ID` / `DANDANPLAY_APP_SECRET` | 彈彈play 彈幕 API |
| `COPYMANGA_TOKEN` | 拷貝漫畫登入 token（選填） |

---

更完整的規格（API 列表、資料模型、驗收清單）請見 [`docs/rebuild-spec.md`](docs/rebuild-spec.md)。
