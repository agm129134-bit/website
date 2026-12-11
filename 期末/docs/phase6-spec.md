# 階段 6 規格：細節修正（共 14 項）

> **最終狀態（2026-12-12）**：待修清單第 1～40 項全部完成（清單與每項做法見 `phase0-spec.md` 第七輪）。以下為 2026-12-11 當時的紀錄——本文件的第 1～14 項由 Antigravity 完成並合併。待修清單後來增加到第 25 項：第 18～25 項由 Claude 完成（積讀書塔依類型換外觀、閱覽檯隨機推薦、動態島與 3D 面板、Bangumi 令牌加密存伺服器、KazumiRules API 模式、新手導覽動手加規則、AGE／7sefun 站內播放、分享連結公開網址）；第 15～17 項當時尚未處理（後來已完成）。

> 日期：2026-12-10｜依據：`docs/phase0-spec.md` 第七輪「階段 6 待修清單」（第 1～14 項）。
> 分支：`agy/phase6-fixes`（從 `main` 切出；與另一對話的階段 5 Render 部署並行）。
> 狀態：**Q1～Q5 已決議（2026-12-10，使用者確認，Q5 另可提供 OpenCode Go 真實 key 實測）**。

## 決議摘要（Q1～Q5）

| # | 項目 | 採納決議 |
|---|---|---|
| Q1 | 第 11 項「清空書籤」範圍 | 維持現狀「只清書籤」（不連帶清除訂閱、通知、書架、音樂庫），同步更新 `docs/phase2-spec.md` A1.3 使規格與實作一致 |
| Q2 | 第 7 項「自習室（番茄鐘）」獨立入口 | 放置於主頁頂部導覽列（「學習站」按鈕旁，桌機顯示圖示＋「自習室」，窄螢幕 375px 縮為圖示不重疊），保留原有個人選單與 `Ctrl+K` 入口 |
| Q3 | 第 9 項「移除 3 個預設內建動畫規則」 | 先核對 KazumiRules 倉庫內 AGE／7sefun／Girigirilove 現況；移除預設內建規則清單，並在新手導覽詳細引導如何從 KazumiRules 倉庫一鍵匯入 |
| Q4 | 第 12 項 `window.state` 修復 | 在 `js/app.js` 宣告 `state` 後補 `window.state = state;`，並確認 `getFallbackAnimeCover`、`notifications.js`、`custom-rules.js` 三處無副作用 |
| Q5 | 第 14 項 AI 供應商實測 | 新增本機實測腳本 `scripts/test-ai-live.js`（僅從環境變數讀取 key，不寫入程式碼）；使用者提供 OpenCode Go key 後可即刻實測並更新 `api/ai.js` `PROVIDERS` |

## 逐項實作範圍

1. **新手導覽擴充（`js/tour.js`）**：放寬每步 ≤ 2 句限制、講詳細；補齊篡改猴插件安裝與使用、音樂庫停止與關閉、主頁自習室按鈕、站內開啟與閱讀模式、書籤匯入預覽、通知鈴鐺／新書到館／訂閱資料夾、學習站內容包、主題書架與公開書架、AI 摘要、3D 抽書／積讀書塔／動畫盒、Web Push 權限設定；並支援 ACG 頁接續導覽（含自訂來源規則／KazumiRules 倉庫一鍵匯入 AGE／7sefun／Girigirilove 與更新）；提高 `TOUR_VERSION`。
2. **音樂停止並關閉（`js/app.js`、`index.html`、`acg.html`）**：在音樂庫底部播放列與動態島展開面板各加「停止並關閉」按鈕，停止音訊、清空目前歌曲與進度、動態島回歸 `idle` 狀態，並確認與自習室白噪音互斥正常。
3. **Kazumi 播放器控制條顯示（`js/app.js`、`index.html`、`acg.html`、`css/style.css`）**：查明為何影片下方出現黑條且控制列不可見，修正容器高度／`controls`／CSS 遮蔽問題。
4. **切換作品後選集列表／彈幕／標題未更新（`js/app.js`）**：從歷史、Bilibili、YouTube 或不同動畫切換作品時，一律先清空並重建選集列表、清空舊彈幕與重設標題。
5. **動態島取消右鍵開音樂庫（`js/app.js`）**：移除 `contextmenu` 觸發開啟音樂庫（僅保留單擊開音樂庫、長按展開微調，且不破壞觸控長按）。
6. **匯入書籤「確認匯入」按鈕文字對比（`js/bookmark-import.js`、`css/style.css`）**：確保四色系 × 淺深色下確認匯入按鈕皆有高對比可讀文字（顯式使用 `--accent` 與 `--accent-contrast` 或 Bootstrap 標準主色對比）。
7. **主頁自習室（番茄鐘）獨立入口按鈕（`index.html`）**：導覽列新增獨立按鈕呼叫 `StudyRoom.open()`，確認 375／768／1440／1920 不重疊。
8. **KazumiRules 倉庫更新現有規則（`api/rules-catalog.js`、`js/custom-rules.js`）**：比對已安裝規則與倉庫最新 `version`／`lastUpdate`，標示「有新版本」並提供單條更新與「一鍵更新全部可更新規則」。
9. **移除 3 個預設內建動畫規則（`api/kazumi.js`）**：預設不再內建 AGE／7sefun／Girigirilove，改由使用者從 KazumiRules 倉庫匯入，並由新手導覽一步步教學。
10. **登入 token 雜湊改為 SHA-512（`api/auth.js`、`docs/rebuild-spec.md`）**：新產生的 session token 一律用 SHA-512 雜湊；查詢時先比對 SHA-512，找不到再比對 SHA-256 並就地升級為 SHA-512；不動 `api/kazumi.js` 與 `api/subscriptions-checker.js`；同步更新 `docs/rebuild-spec.md` 補上 scrypt 細節。
11. **「清空書籤」規格對齊（`docs/phase2-spec.md`）**：維持 `/api/user/clear` 只清書籤，更新 `docs/phase2-spec.md` A1.3 描述。
12. **`window.state` 修復（`js/app.js`）**：宣告 `state` 後補 `window.state = state;`，核對 3 處引用邏輯。
13. **閱覽檯「最近閱覽」與摘要小細節（`js/reading-desk.js`、`js/site-viewer.js`）**：(a) `renderRecent` 同步維護 `.reading-desk.has-recent` class（不單靠 `:has()`）；(b) `summary.method === 'extractive'` 時省略重複段落只列重點清單；(c) 與 `site-viewer.js` 共用 `/api/reader/extract` 前端快取，減少限流消耗。
14. **AI 供應商實測腳本（`scripts/test-ai-live.js`）**：提供免改碼、從環境變數讀 key 的實測工具，支援單測 OpenCode Go／Gemini／OpenAI／Claude／Ollama。
