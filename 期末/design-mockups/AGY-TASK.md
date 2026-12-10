# agy 任務：圖書館風格設計稿（3 個方向）

只做設計稿：不要改 css/、js/、*.html（根目錄）、api/、server.js 任何既有檔案，不要動 git。只用讀寫檔工具，不要執行 shell 指令；截圖與驗證由 Claude 之後做。介面文字、註解用繁體中文（台灣用語）。

背景：目前新色系（oak/walnut/birch）只是在原本骨架上換色＋襯線字，使用者覺得「還是原本的風格」。這次要做出**版面結構層級**的不同，不是換皮。可唯讀參考現況：index.html、css/style.css。

三個方向（各一份獨立 HTML，放本資料夾 design-mockups/，需要的 css/js 也放這裡）：
1. a-bookshelf.html 書架型：書籤變成書脊排在木紋層板上，依分類分層；hover／點擊把書抽出來顯示詳情。
2. b-paper-stack.html 紙頁疊放型：參考 Obys' Design Books（https://library.obys.agency/）——疊放紙頁、紙紋、每類自己的強調色，點一張抬起再落下。
3. c-card-catalog.html 目錄卡櫃型：卡片目錄櫃抽屜＋索引卡，統計做成借閱卡／抽屜標籤。

每份都要有主頁真實內容：導覽列（品牌 Web Library、搜尋、新增收藏、觀看歷史、篡改猴插件、Docker、個人選單、關於、深淺切換）、三張統計（開源與一般網頁／影片與影音串流／動畫漫畫與資源）、ACG 專區入口、分類（全部、動畫、一般網頁、影片、漫畫/小說、資源/其他、筆記）、標籤篩選、排序、約 12 筆假書籤（標題、網域、分類、標籤、點擊數、部分有封面）、空狀態。淺色與深色可切換。動畫用本機 GSAP：`<script src="../js/vendor/gsap.min.js">` 與 `../js/vendor/ScrollTrigger.min.js`；不連任何 CDN、不連外部字型（中文襯線用 Noto Serif TC／新細明體等系統字型）。尊重 prefers-reduced-motion。手機 375 寬也要能用。避免「AI 範本感」，每個方向要有明確個性。

完成後寫 README.md：每個方向 3～4 行說明（概念、主要互動、實作到正式站的難度與風險，如對 js/app.js 書籤卡渲染的影響、效能、手機可用性）。
