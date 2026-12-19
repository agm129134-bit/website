// ==================== 共用工具函式 (Shared Helpers) ====================
// 本檔案是整個網站的主程式：書籤圖書館、雲端同步、Bangumi 串接、音樂靈動島、Kazumi 動畫劇場。
// 這個區塊放的是「到處都會用到的小工具函式」，後面的功能都會呼叫它們。
// HTML 特殊字元跳脫 (XSS 防護)
// 為什麼要做：把使用者輸入的文字塞進 innerHTML 前，必須把 < > & " ' 換成安全的實體，
// 否則有人在書籤標題輸入 <script> 就會被瀏覽器當成程式執行（XSS 攻擊）。
// 參數 str：任意值；回傳：跳脫後的字串（空值回傳空字串）。
function escapeHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// 還原 Bangumi API 文字裡的 HTML 實體（待修清單第 29 項）。
// Bangumi 回傳的標題、簡介本身就帶實體，例如「威尔什&amp;榭达」；不還原的話再經過 escapeHtml 就會顯示成「&amp;」。
// 用 <textarea> 解析：textarea 的內容只當純文字，不會建立元素或執行程式；還原後顯示時照常 escapeHtml。
const _bgmEntityDecoder = document.createElement("textarea");
function decodeBgmText(s) {
  if (s == null) return "";
  s = String(s);
  if (s.indexOf("&") === -1) return s;
  _bgmEntityDecoder.innerHTML = s;
  return _bgmEntityDecoder.value;
}
window.decodeBgmText = decodeBgmText;

// ==================== 登入憑證 (session token) ====================
// 登入 / 註冊成功時伺服器會發一組 token，登入頁把它存在 currentUser（勾「記住我」時也在 rememberedUser）。
// 伺服器只認 token 不認帳號名稱，所以所有帳號相關 API 都要在 X-WL-Token 標頭帶上它。
// 這裡把全站的 fetch 包一層：呼叫本站的帳號 API 時自動補上標頭，各功能原本的 fetch 寫法都不用改。
// 訪客沒有 token，帳號 API 會回 401，訪客資料本來就只留在瀏覽器。
function getAuthToken() {
  try {
    const u = JSON.parse(sessionStorage.getItem("currentUser") || "null");
    if (u && u.token) return u.token;
  } catch (e) {}
  try {
    const r = JSON.parse(localStorage.getItem("rememberedUser") || "null");
    if (r && r.user && r.user.token && (!r.expiresAt || Date.now() < r.expiresAt)) return r.user.token;
  } catch (e) {}
  return "";
}

(function installAuthFetch() {
  if (window._wlAuthFetchInstalled) return;
  window._wlAuthFetchInstalled = true;
  const AUTH_PREFIXES = ["/api/user", "/api/bookmarks", "/api/bookshelf", "/api/music", "/api/docker", "/api/subscriptions", "/api/notifications", "/api/packs", "/api/ai", "/api/mascot", "/api/bangumi", "/api/push"];
  const nativeFetch = window.fetch.bind(window);
  let expiredHandled = false;

  window.fetch = function (input, init) {
    let url;
    try {
      url = new URL(typeof input === "string" || input instanceof URL ? input : input.url, location.href);
    } catch (e) {
      return nativeFetch(input, init);
    }
    const token = getAuthToken();
    const isAuthApi = url.origin === location.origin && AUTH_PREFIXES.some((p) => url.pathname.startsWith(p));
    if (!isAuthApi || !token) return nativeFetch(input, init);

    const headers = new Headers((init && init.headers) || (input instanceof Request ? input.headers : undefined));
    headers.set("X-WL-Token", token);
    return nativeFetch(input, { ...(init || {}), headers }).then((res) => {
      // 帶了 token 卻被拒 = 登入已失效（過期、在別處改了密碼或帳號已刪除）→ 請使用者重新登入
      // /api/bangumi 是代理：401 可能是 Bangumi 那邊的 Token 失效，不是本站登入失效，所以不在這裡登出
      if (res.status === 401 && !expiredHandled && !url.pathname.startsWith("/api/user/logout") && !url.pathname.startsWith("/api/bangumi")) {
        expiredHandled = true;
        sessionStorage.removeItem("currentUser");
        localStorage.removeItem("rememberedUser");
        localStorage.removeItem("currentUser");
        if (typeof showToast === "function") {
          showToast("登入已失效，請重新登入", "bi-shield-exclamation text-warning");
        }
        setTimeout(() => window.location.replace("login.html"), 1500);
      }
      return res;
    });
  };
})();

// "MM:SS" 時間格式 (彈幕時間軸、觀看紀錄進度)；非數值/負值一律回傳 "00:00"
function formatMmSs(sec) {
  const s = Math.floor(Number(sec));
  if (!(s > 0)) return "00:00";
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
}

// 移除書籤上舊的觀看/閱讀狀態標籤 (同步 Bangumi 狀態前清理用)
// 這些是「觀看/閱讀狀態」的標籤文字清單，用 Set 是為了查詢速度快（has 為 O(1)）。
const WATCH_STATUS_TAGS = new Set([
  "想看", "在看", "看過", "已看", "已看過", "已在看",
  "想讀", "在讀", "讀過", "已讀", "已讀過", "已在讀",
  "在看/在讀", "看過/讀過", "想看/想讀", "#在看/在讀", "#看過/讀過", "#想看/想讀",
  "擱置", "拋棄",
]);
// 參數 tags：標籤字串陣列；回傳：把上面清單裡的狀態標籤濾掉之後的新陣列。
function stripWatchStatusTags(tags) {
  return tags.filter((t) => !WATCH_STATUS_TAGS.has(t));
}

// Bangumi 收藏狀態代碼 (v0 API CollectionType)：1 想看, 2 看過, 3 在看, 4 擱置, 5 拋棄
// 動畫用「看」、書籍 (漫畫/小說, subject_type=1) 用「讀」
const BGM_STATUS_LABELS = {
  watch: { 1: "想看", 2: "已看過", 3: "已在看", 4: "擱置", 5: "拋棄" },
  read: { 1: "想讀", 2: "已讀過", 3: "已在讀", 4: "擱置", 5: "拋棄" },
};
// 把狀態代碼轉成中文字：type 是 1~5 的代碼，isBook 為 true 時用「讀」否則用「看」；查不到回傳空字串。
function bgmStatusLabel(type, isBook) {
  return BGM_STATUS_LABELS[isBook ? "read" : "watch"][parseInt(type, 10)] || "";
}
// 依狀態代碼回傳對應的 Bootstrap 文字顏色 class（在看=綠、看過=藍、想看=紅、擱置=黃、拋棄=灰）。
function bgmStatusClass(type) {
  const t = parseInt(type, 10);
  if (t === 3) return "text-success fw-bold";
  if (t === 2) return "text-primary fw-bold";
  if (t === 1) return "text-danger fw-bold";
  if (t === 4) return "text-warning fw-bold";
  if (t === 5) return "text-secondary fw-bold";
  return "text-white-50";
}
// 由標籤推斷收藏狀態代碼 (無 bangumiStatus 的舊資料用)，找不到回傳 0
function bgmStatusFromTags(tags) {
  if (!Array.isArray(tags)) return 0;
  // 判斷順序有意義：先判斷「拋棄、擱置、在看」再判斷「看過、想看」，
  // 避免像「在看」被「看」字誤判；同時相容簡體與繁體寫法。
  const has = (re) => tags.some((t) => typeof t === "string" && re.test(t));
  if (has(/拋棄|抛弃/)) return 5;
  if (has(/擱置|搁置/)) return 4;
  if (has(/在看|在讀|在读/)) return 3;
  if (has(/看過|看过|已看|讀過|读过|已讀/)) return 2;
  if (has(/想看|想讀|想读/)) return 1;
  return 0;
}

// 從書籤取得已綁定的 Bangumi subject ID (bangumiSubjectId 或 bgm.tv / bangumi.tv / chii.in 條目網址)
// 參數 b：書籤物件；回傳：條目 ID 字串，沒綁定就回傳空字串。
function bgmBoundSubjectId(b) {
  if (!b) return "";
  if (b.bangumiSubjectId) return String(b.bangumiSubjectId);
  // 正規表示式：比對網址中 /subject/ 後面的數字，那串數字就是條目 ID
  const m = /(?:bgm\.tv|bangumi\.tv|chii\.in)\/subject\/(\d+)/i.exec(b.url || "");
  return m ? m[1] : "";
}

// 產生唯一 ID：<prefix>_<timestamp>_<隨機碼>
// 隨機碼用 Math.random().toString(36) 轉成英數字，再取 randLen 位；時間戳加隨機碼可降低重複機率。
function genId(prefix, randLen = 5, ts = Date.now()) {
  return `${prefix}_${ts}_${Math.random().toString(36).slice(2, 2 + randLen)}`;
}

// ==================== 播放模式 (循環 / 隨機 / 單曲循環) ====================
// 目前播放模式存在 localStorage（鍵名 islandPlayMode），重新整理頁面後還能記住使用者選擇。
let islandPlayMode = localStorage.getItem("islandPlayMode") || "repeat"; // "repeat" | "shuffle" | "repeat-1"

// 切換播放模式，順序：清單循環 -> 隨機播放 -> 單曲循環 -> 回到清單循環。
// 由播放列的模式按鈕與靈動島抽屜的模式按鈕點擊時呼叫。
function toggleIslandPlayMode() {
  if (islandPlayMode === "repeat") {
    islandPlayMode = "shuffle";
  } else if (islandPlayMode === "shuffle") {
    islandPlayMode = "repeat-1";
  } else {
    islandPlayMode = "repeat";
  }
  localStorage.setItem("islandPlayMode", islandPlayMode);
  // 直接平滑就地更新圖標與文字，絕不彈出通知以防關閉抽屜與音樂介面
  updatePlayModeUI();
}

// 依目前的 islandPlayMode 更新兩個地方的按鈕外觀：底部播放列(watchBar)與靈動島抽屜(islandDrawer)。
// 元素不存在（例如在別的頁面）就跳過，所以每個都先 if 檢查。
function updatePlayModeUI() {
  const configs = {
    "repeat": { icon: "bi-repeat", title: "清單循環 (點擊切換為隨機播放)", text: "清單循環" },
    "shuffle": { icon: "bi-shuffle", title: "隨機播放 (點擊切換為單曲循環)", text: "隨機播放" },
    "repeat-1": { icon: "bi-repeat-1", title: "單曲循環 (點擊切換為清單循環)", text: "單曲循環" }
  };
  const cfg = configs[islandPlayMode] || configs["repeat"];

  const barModeBtn = document.getElementById("watchBarModeBtn");
  const barModeIcon = document.getElementById("watchBarModeIcon");
  if (barModeBtn && barModeIcon) {
    barModeIcon.className = `bi ${cfg.icon} fs-6`;
    barModeBtn.title = cfg.title;
    if (islandPlayMode === "repeat-1") {
      barModeBtn.className = "btn btn-dark text-warning shadow-sm watch-mode-btn";
    } else if (islandPlayMode === "shuffle") {
      barModeBtn.className = "btn btn-dark text-info shadow-sm watch-mode-btn";
    } else {
      barModeBtn.className = "btn btn-dark text-white-50 shadow-sm watch-mode-btn";
    }
  }

  const drawerModeBtn = document.getElementById("islandDrawerModeBtn");
  const drawerModeIcon = document.getElementById("islandDrawerModeIcon");
  const drawerModeText = document.getElementById("islandDrawerModeText");
  if (drawerModeBtn && drawerModeIcon && drawerModeText) {
    drawerModeIcon.className = `bi ${cfg.icon} me-1`;
    drawerModeText.textContent = cfg.text;
    drawerModeBtn.title = cfg.title;
  }
}
// ==================== 主頁與 ACG 專區無縫切換 (SPA / PJAX 動態局部抽換) ====================
// 初始化「無縫換頁」：點 index.html / acg.html 的連結時不整頁重載，
// 而是用 fetch 抓新頁面再局部替換，這樣頂部的音樂靈動島不會中斷播放。
// 同時監聽瀏覽器的上一頁/下一頁(popstate)，讓歷史紀錄也能正常運作。
function initSeamlessPageTransitions() {
  // 記住目前 SPA 所在的頁面路徑，用來判斷 popstate 是否為「真的換頁」。
  window._lastSpaPath = window.location.pathname;

  // 事件委派：把監聽器綁在 document 上，用 closest("a") 找到被點的連結，新換上的元素也不用重綁
  document.addEventListener("click", (e) => {
    const link = e.target.closest("a");
    if (!link) return;
    const href = link.getAttribute("href");
    if (!href) return;

    // 僅攔截 index.html 與 acg.html 之間的導航跳轉，其他外部網址與錨點保持原生行為
    const isTargetIndex = href === "index.html" || href === "./index.html" || href === "/index.html";
    const isTargetAcg = href === "acg.html" || href === "./acg.html" || href === "/acg.html";

    if (isTargetIndex || isTargetAcg) {
      e.preventDefault();
      seamlessNavigateTo(href);
    }
  });

  window.addEventListener("popstate", () => {
    const pathName = window.location.pathname;
    if (!(pathName.includes("acg.html") || pathName.includes("index.html"))) return;

    // 只有「路徑真的變了」才重繪。像 <a href="#"> 這種純錨點（下拉選單項目、品牌 logo）只會改變
    // hash、路徑不變，若也拿來重繪，會把整個頁面重新 fetch/替換，批量模式等前端狀態就被清掉
    // （實測批量「變更分類」會退出批量模式）。
    if (pathName === window._lastSpaPath) return;

    seamlessNavigateTo(pathName, true);
  });
}

// 實際執行無縫換頁。url：目標頁面；isPopState：是否由上一頁/下一頁觸發（是的話不再 pushState，避免歷史紀錄重複）。
// 流程：fetch 取得 HTML -> 解析成 Document -> 換樣式、導航列、內容 -> 重新初始化該頁的功能。
// 任何一步失敗都 fallback 成一般整頁跳轉（window.location.href），確保一定換得過去。
async function seamlessNavigateTo(url, isPopState = false) {
  // 站內開啟面板與通知浮層開著就先關掉（清掉 iframe，避免影片在背景繼續播）
  if (window.SiteViewer) window.SiteViewer.close();
  if (window.NotificationsCenter && window.NotificationsCenter.closePopover) window.NotificationsCenter.closePopover(false);
  try {
    const res = await fetch(url);
    if (!res.ok) {
      window.location.href = url;
      return;
    }
    const htmlText = await res.text();
    const parser = new DOMParser();
    const newDoc = parser.parseFromString(htmlText, "text/html");

    // 保留頂部常駐的 dynamicIslandContainer、全螢幕選歌模態框 watchMusicModal 與階段 7 跨頁 2D 桌寵 aiMascotRoot
    const preservedIds = new Set(["dynamicIslandContainer", "watchMusicModal", "aiMascotRoot"]);

    // 0. 同步頁面專屬樣式（如 acg.html 的外部 css/acg-page.css），否則只換 body 會讓專屬版面樣式遺失
    document.head.querySelectorAll("link[data-page-style], style[data-page-style]").forEach(s => s.remove());
    newDoc.head.querySelectorAll("link[data-page-style]").forEach(l => {
      const link = document.createElement("link");
      link.rel = l.getAttribute("rel") || "stylesheet";
      link.href = l.getAttribute("href") || "";
      link.setAttribute("data-page-style", "");
      document.head.appendChild(link);
    });

    // 1. 替換頂部導航列 (Navbar)
    const newNav = newDoc.querySelector("nav.navbar");
    const curNav = document.querySelector("nav.navbar");
    if (newNav && curNav) {
      curNav.replaceWith(document.importNode(newNav, true));
      // 新導覽列上的 Ctrl+K 提示鈕要依作業系統改成 ⌘K／Ctrl K
      if (window.CommandPalette && window.CommandPalette.syncHint) window.CommandPalette.syncHint();
    }

    // 2. 替換主要內容與相關彈窗 (保留常駐音樂組件)
    const curChildren = Array.from(document.body.children).filter(c => !preservedIds.has(c.id) && c.tagName !== "SCRIPT");
    curChildren.forEach(node => {
      if (node.tagName !== "NAV") node.remove();
    });

    const newChildren = Array.from(newDoc.body.children).filter(c => !preservedIds.has(c.id) && c.tagName !== "SCRIPT" && c.tagName !== "NAV");
    newChildren.forEach(node => {
      document.body.appendChild(document.importNode(node, true));
    });

    // 舊頁面節點已移除：清掉仍在跑、但目標已脫離畫面的 GSAP 動畫
    if (typeof gsap !== "undefined") {
      gsap.globalTimeline.getChildren(true, true, false).forEach((tween) => {
        if (tween.targets().some((t) => t instanceof Element && !t.isConnected)) tween.kill();
      });
    }
    // 舊頁面的遊戲專區 (Vue) 也已被移除：卸載它的 Vue app；新頁面的會在第一次打開遊戲專區時再掛載
    if (typeof window.cleanupDetachedGameHub === "function") window.cleanupDetachedGameHub();
    // 階段 3C：SPA 換頁前釋放已開啟的 three.js WebGL context
    if (window.ThreeBook && window.ThreeBook.isOpen()) window.ThreeBook.close({ skipDeskReset: true });
    if (window.ThreeTower && typeof window.ThreeTower.close === "function") window.ThreeTower.close();
    if (window.ThreeAnimeBox && typeof window.ThreeAnimeBox.dispose === "function") window.ThreeAnimeBox.dispose();

    // 換頁時若有 Modal 還開著，Bootstrap 加在 body 上的捲動鎖 (modal-open、overflow:hidden、padding-right)
    // 不會跟著舊節點一起消失，新頁面就無法捲動。留下來的常駐視窗都沒開著時才清除。
    if (!document.querySelector(".modal.show")) {
      document.body.classList.remove("modal-open");
      document.body.style.removeProperty("overflow");
      document.body.style.removeProperty("padding-right");
    }

    document.title = newDoc.title;
    if (!isPopState) {
      history.pushState({ url }, newDoc.title, url);
    }
    // 更新「目前 SPA 路徑」，讓 popstate 能分辨是換頁還是單純 hash 變更
    window._lastSpaPath = window.location.pathname;

    // 重新初始化新頁面組件
    // （換上來的是新 DOM，舊的事件監聽與動畫都不在了，所以要重跑各頁面的初始化函式；
    //   用 typeof === "function" 檢查是因為這些函式可能定義在別的 js 檔，不一定載入）
    if (url.includes("acg.html")) {
      if (typeof window.initAcgPageCarousel === "function") window.initAcgPageCarousel(true);
      if (typeof window.initAcgTabs === "function") window.initAcgTabs();
      // 切換至 ACG 專區時自動即時載入每週完整放送時間表與動態效果
      if (typeof window.loadAcgPageCalendar === "function") window.loadAcgPageCalendar();
      if (typeof window.initAcgGsapAnimations === "function") window.initAcgGsapAnimations();
      if (typeof window.syncBookshelfFromServer === "function") window.syncBookshelfFromServer();
      if (typeof window.initTheaterControls === "function") window.initTheaterControls();
      if (window.ThreeAnimeBox && typeof window.ThreeAnimeBox.init === "function") window.ThreeAnimeBox.init();
    } else {
      // 首頁區塊的順序與隱藏靠 <head> 的 #wlLayoutStyle（換頁不會被換掉）；這裡再同步新 DOM 的 hidden 屬性
      if (window.AppearanceSettings) window.AppearanceSettings.applyLayout();
      // 首頁的 DOM 是新換上的，原本綁在舊元素上的事件 (分類、搜尋、排序、視圖切換…) 都已失效，必須重綁
      if (document.getElementById("categoryNav") && typeof setupEventListeners === "function") setupEventListeners();
      // 切回首頁時完整更新 UI (包含統計計數 updateStats、標籤 renderTagChips、卡片 renderBookmarks、右上角使用者名稱與自訂頭像)
      if (typeof updateUI === "function") {
        updateUI();
      } else {
        window.renderBookmarks();
      }
      if (typeof updateNavUserAvatar === "function") updateNavUserAvatar();
      if (typeof window.initSpotlightSearch === "function") window.initSpotlightSearch();
      if (window.ThemeShelves && typeof window.ThemeShelves.updateActiveBadge === "function") window.ThemeShelves.updateActiveBadge();
    }

    // 導覽列是從 HTML 重新換上的，Docker 選單會變回預設的完整管理選單；8095 要立刻換回 In Docker 選單
    if (document.getElementById("dockerDropdownWrapper") && typeof window.checkDockerStatus === "function") {
      window.checkDockerStatus();
    }
    // 導覽列與 body 換掉了：重新套用站長提示、回報問題選單項目與頁尾（js/feedback.js）、展示站提醒條（js/ephemeral-notice.js）
    if (typeof window.initOwnerSetupHint === "function") window.initOwnerSetupHint();
    if (window.WLFeedback && typeof window.WLFeedback.refresh === "function") window.WLFeedback.refresh();
    if (window.WLEphemeralNotice && typeof window.WLEphemeralNotice.refresh === "function") window.WLEphemeralNotice.refresh();
    // 階段 2：同步新頁面的通知鈴鐺未讀數與首頁「新書到館」時間軸
    if (window.NotificationsCenter && typeof window.NotificationsCenter.init === "function") {
      window.NotificationsCenter.init();
    }
    // 階段 7C：同步跨頁 2D 桌寵的個人選單項目、閱覽檯選書狀態與視窗安全區
    if (window.AiMascot && typeof window.AiMascot.onPageChanged === "function") {
      window.AiMascot.onPageChanged();
    }

    window.scrollTo({ top: 0, behavior: "instant" });

    // 新頁面不會延續舊頁面的閱讀器書架狀態：清掉殘留的 body class 並重算垃圾桶可見度，
    // 避免舊頁面在閱讀中換頁時 bookshelf-reader-mode 留下來、讓新頁面的垃圾桶永遠被 CSS 藏住。
    document.body.classList.remove("bookshelf-shelf-mode", "bookshelf-reader-mode");
    if (typeof window.updateBookshelfTrashVisibility === "function") {
      window.updateBookshelfTrashVisibility();
    }
    // 舊頁面的 Modal 節點已脫離畫面：對新頁面的節點重新掛上觀察器
    if (typeof window.ensureBookshelfTrashObserver === "function") {
      window.ensureBookshelfTrashObserver();
    }

    // 只有正在播音樂時才提示「音樂持續播放」；沒播就靜默切換
    const musicPlaying = typeof islandAudio !== "undefined" && islandAudio.src && !islandAudio.paused && !islandAudio.ended;
    if (musicPlaying) {
      showToast(url.includes("acg.html") ? "🚀 已無縫切換至 ACG 專區 (音樂持續播放)" : "📚 已無縫切換至圖書館主頁 (音樂持續播放)", "bi-music-note-beamed text-info");
    }
  } catch (e) {
    console.warn("[Seamless Nav Error]:", e);
    window.location.href = url;
  }
}

// [30天免登入保護] 嚴格保留 localStorage.rememberedUser 與使用者播放偏好，禁止執行任何 localStorage.clear()

// 建立安全記憶體快取，確保立體書架與偏好設定不污染磁碟
window._mangaBookshelfMemory = window._mangaBookshelfMemory || [];
window._novelBookshelfMemory = window._novelBookshelfMemory || [];

// ==========================================
// 2. 狀態管理器 (State)
// ==========================================

// 全站唯一的「狀態物件」：畫面上顯示什麼都根據它來決定。
// bookmarks 書籤陣列；activeCategory/activeTag 目前分類與標籤篩選；searchQuery 搜尋字；
// sortMode 排序方式；viewMode 卡片/列表檢視；currentUser 目前登入帳號；
// isBatchMode/selectedBookmarkIds 批次選取模式與已選取的書籤 ID。
// 為什麼用 sessionStorage：關閉分頁就清除，不會把登入資訊長期留在共用電腦上。
const state = {
  bookmarks: [],
  activeCategory: "all",
  activeTag: "all",
  searchQuery: "",
  sortMode: "newest",
  viewMode: sessionStorage.getItem("web_library_view_mode") || "shelf", // 'shelf' | 'grid' | 'list' (持久化視圖偏好；classic 色系沒有書架，shelf 會當成 grid)
  shelfOpenId: null, // 書架檢視：目前放在閱覽檯上的書籤 id
  deskKeepId: null, // 第 26 項：桌機關掉 3D 書頁後，閱覽檯繼續放著剛看的那本（按閱覽檯的 × 才回到隨機推薦）
  currentUser: sessionStorage.getItem("web_library_user") || "guest",
  isBatchMode: false,
  selectedBookmarkIds: new Set(),
};
// 階段 6（第 12 項）：讓外部模組（notifications.js、custom-rules.js、getFallbackAnimeCover）可讀取共用狀態
window.state = state;

// ==========================================
// 3. 初始化與本地存儲 (Storage) & 跨電腦同步
// ==========================================

// 網站啟動入口：先讀本機資料，若在首頁就初始化 UI 與事件，最後向伺服器拉雲端書籤。
// 由檔案最後面的 document.addEventListener("DOMContentLoaded", initApp) 在頁面載入完成後呼叫。
function initApp() {
  loadFromStorage();

  // 只有在首頁（存在 bookmarkContainer 與 categoryNav）時才初始化首頁 UI 與事件監聽
  if (
    document.getElementById("bookmarkContainer") &&
    document.getElementById("categoryNav")
  ) {
    // 防止瀏覽器 Autofill 將帳號誤填入搜尋輸入框
    const sInput = document.getElementById("searchInput");

    if (sInput) {
      sInput.value = "";
      state.searchQuery = "";

      setTimeout(() => {
        const u = (state.currentUser || "").toLowerCase().trim();

        if (sInput.value && u && sInput.value.toLowerCase().trim() === u) {
          sInput.value = "";
          state.searchQuery = "";
          const clearBtn = document.getElementById("clearSearchBtn");

          if (clearBtn) clearBtn.classList.add("d-none");

          renderBookmarks();
        }
      }, 300);
    }

    // 載入使用者自訂的預設排序與預設啟動分類分頁
    const curU = (state.currentUser || 'guest').toLowerCase().trim();
    const applyHomePrefs = (sort, cat) => {
      cat = normalizeCategoryFilter(cat);
      state.sortMode = sort;
      state.activeCategory = cat;

      const sortEl = document.getElementById("sortSelect");
      if (sortEl) {
        sortEl.value = (sort === 'custom' || sort === 'time-desc') ? 'newest' : sort;
        if (!sortEl.value) sortEl.value = 'newest';
      }

      const catNav = document.getElementById("categoryNav");
      if (catNav) {
        catNav.querySelectorAll(".nav-link").forEach((l) => {
          l.classList.toggle("active", l.getAttribute("data-category") === cat);
        });
      }
    };
    const sortKey = 'web_library_default_sort_' + curU;
    const catKey = 'web_library_default_category_' + curU;
    applyHomePrefs(sessionStorage.getItem(sortKey) || 'newest', sessionStorage.getItem(catKey) || 'all');

    setupEventListeners();

    updateUI();

    // 新分頁 / 重新登入時 sessionStorage 是空的 → 從伺服器帳號取回偏好
    if (curU !== 'guest' && curU !== '訪客' && !sessionStorage.getItem(sortKey)) {
      fetch(`/api/user/profile?username=${encodeURIComponent(curU)}`)
        .then(res => res.ok ? res.json() : null)
        .then(data => {
          const p = data && data.success && data.profile;
          if (!p || sessionStorage.getItem(sortKey)) return; // 期間使用者已自行修改則不覆蓋
          if (p.defaultSort) sessionStorage.setItem(sortKey, p.defaultSort);
          if (p.defaultCategory) sessionStorage.setItem(catKey, p.defaultCategory);
          if (typeof p.spotlightPref === 'boolean') {
            sessionStorage.setItem('web_library_spotlight_pref', p.spotlightPref ? 'true' : 'false');
            if (typeof applySpotlightPref === 'function') applySpotlightPref(p.spotlightPref);
          }
          if (p.defaultSort || p.defaultCategory) {
            applyHomePrefs(p.defaultSort || 'newest', p.defaultCategory || 'all');
            updateUI();
          }
        })
        .catch(() => {});
    }
  }

  // 啟動時自動背景向伺服器拉取最新跨電腦雲端同步書籤
  if (state.currentUser && state.currentUser !== "訪客" && state.currentUser !== "guest") {
    syncFromServer(state.currentUser);
  }

  // 當使用者自其他分頁使用篡改猴 (Alt+B) 收藏後切回本網頁時，自動即時拉取最新書籤 (無須手動重整)
  window.addEventListener("focus", () => {
    if (_isLocalMutationActive) return; // 避免刪除彈窗復焦時誤觸發拉取競態

    if (state.currentUser && state.currentUser !== "訪客" && state.currentUser !== "guest") {
      syncFromServer(state.currentUser, true);
    }
  });
}

// 從 sessionStorage 讀回書籤與登入身分，寫入 state。
// 登入身分來源優先順序：sessionStorage.currentUser（登入頁寫入）> web_library_user（舊的備援）。
// 注意 state.currentUser 一律存「乾淨的 username」，因為它會當成伺服器 API 的帳號識別碼。
function loadFromStorage() {
  const saved = sessionStorage.getItem("web_library_bookmarks");

  if (saved) {
    try {
      const parsed = JSON.parse(saved);

      // 若為先前的預設假資料，則主動清空，保持乾淨
      if (
        Array.isArray(parsed) &&
        parsed.some((b) => b.id === "bm_1" && b.title.includes("bootstrap"))
      ) {
        state.bookmarks = [];
      } else {
        state.bookmarks = parsed;
      }
    } catch (e) {
      console.error("解析存儲資料失敗，重置為空資料", e);
      state.bookmarks = [];
    }
  } else {
    // 注意：此時還不知道登入者，絕不能 saveToStorage() (會把空清單上傳到預設帳號)
    state.bookmarks = [];
  }

  // 優先讀取登入驗證身分 (currentUser)
  const authUserStr = sessionStorage.getItem("currentUser");

  if (authUserStr) {
    try {
      const authUser = JSON.parse(authUserStr);

      if (authUser) {
        // 關鍵修復：state.currentUser 一律用純淨的 username 當伺服器同步識別碼！
        let rawU = (authUser.username || authUser.name || "").trim();
        // 正規表示式：移除所有「不是英數字、底線、中文」的字元（空白、括號等），避免帳號字串夾雜雜訊
        let cleanU = rawU.replace(/[^a-zA-Z0-9_\u4e00-\u9fa5]/g, "").trim();
        state.currentUser = (authUser.username || cleanU).toLowerCase().trim();
        let rawDisp = authUser.name || authUser.username || state.currentUser;

        // displayUserName 是畫面上顯示的名字，這裡把「(專案開發者)」這種後綴拿掉，只留名字
        state.displayUserName = rawDisp
          .replace(/\s*[\(（]專案開發者[\)）]/g, "")
          .trim();
      }
    } catch (e) {}
  } else {
    const savedUser = sessionStorage.getItem("web_library_user");

    if (savedUser) state.currentUser = savedUser.toLowerCase().trim();
    state.displayUserName = state.currentUser;
  }

  // 記下已解析的登入身分 (只寫身分，不觸發伺服器同步)；個人資料視窗等處依此判斷帳號
  sessionStorage.setItem("web_library_user", state.currentUser);
}

// 帳號登出函數
// 清掉 sessionStorage/localStorage 裡的登入資訊（含「30天免登入」的 rememberedUser），0.5 秒後導回 login.html。
window.logoutUser = function () {
  if (confirm("確定要登出個人圖書館帳號嗎？")) {
    // 先通知伺服器撤銷登入憑證（要在清掉本機 token 之前送出；keepalive 讓頁面跳走後請求仍會送完）
    fetch("/api/user/logout", { method: "POST", keepalive: true }).catch(() => {});
    sessionStorage.removeItem("currentUser");
    localStorage.removeItem("rememberedUser");
    localStorage.removeItem("currentUser");
    localStorage.removeItem("web_library_user");
    // 自訂來源規則存在不分帳號的 localStorage，登出要清掉，否則下一個登入者會看到並上傳到他的帳號
    localStorage.removeItem("web_library_custom_rules_v1");

    showToast(
      "已成功登出帳號，正在返回登入頁面...",
      "bi-box-arrow-right text-warning",
    );

    setTimeout(() => {
      window.location.replace("login.html");
    }, 500);
  }
};

// 刪除當前帳號函數 (雙重確認 + 伺服器端資料徹底刪除)
// 流程：confirm 確認 -> POST /api/user/delete 通知伺服器刪資料 -> 把帳號加入本機 deletedUsers 黑名單
// （避免之後被同步又復活）-> 清本機快取 -> 導回登入頁。就算伺服器請求失敗，也會清本機並登出。
window.confirmDeleteCurrentAccount = async function () {
  const user = state.currentUser;

  // 訪客（含 guest）帳號僅留在瀏覽器，無需刪除
  if (!user || user === "訪客" || user === "guest") {
    showToast("訪客帳號無需刪除", "bi-info-circle text-info");

    return;
  }

  const confirmMsg = `⚠️ 警告：確定要徹底刪除當前帳號【${user}】嗎？\n\n• 將永久清空該帳號的所有書籤收藏與雲端備份。\n• 此操作無法復原！\n\n請點擊「確定」執行刪除。`;

  if (!confirm(confirmMsg)) return;

  try {
    // 1. 向伺服器發送刪除請求（伺服器依登入憑證判斷要刪誰，不看網址帳號）
    const delRes = await fetch("/api/user/delete", { method: "POST" });
    if (!delRes.ok) {
      // 401 會由 fetch 包裝自動導回登入頁；其他錯誤就提示、不假裝已刪除
      if (delRes.status !== 401) showToast("帳號刪除失敗，請稍後再試", "bi-exclamation-triangle text-danger");
      return;
    }

    // 2. 清除本機 registeredUsers 清單中的此帳號，並加入永久刪除黑名單
    try {
      let deletedUsers = [];

      try {
        const rawDeleted = sessionStorage.getItem("deletedUsers");

        if (rawDeleted) deletedUsers = JSON.parse(rawDeleted);

        if (!Array.isArray(deletedUsers)) deletedUsers = [];
      } catch (e) {
        deletedUsers = [];
      }

      if (!deletedUsers.some((d) => d.toLowerCase() === user.toLowerCase())) {
        deletedUsers.push(user);

        sessionStorage.setItem("deletedUsers", JSON.stringify(deletedUsers));
      }

      const rawUsers = sessionStorage.getItem("registeredUsers");

      if (rawUsers) {
        let users = JSON.parse(rawUsers);

        if (Array.isArray(users)) {
          users = users.filter(
            (u) =>
              (u.username || "").toLowerCase() !== user.toLowerCase() &&
              (u.name || "").toLowerCase() !== user.toLowerCase(),
          );

          sessionStorage.setItem("registeredUsers", JSON.stringify(users));
        }
      }
    } catch (e) {}

    // 3. 清理本機當前快取（含「記住我」的 localStorage 憑證，否則 login.html 會自動還原登入又跳回首頁）
    clearLoginStorage();

    // 清掉此帳號的頭像 / 偏好快取，否則之後註冊同名帳號會沿用舊頭像
    const userKey = user.toLowerCase().trim();
    ["web_library_custom_avatar_", "web_library_default_sort_", "web_library_default_category_"]
      .forEach((k) => sessionStorage.removeItem(k + userKey));

    // 這些資料不分帳號存在本機，也屬於被刪帳號：自訂來源規則 (會自動同步回同名新帳號)、觀看/漫畫歷史、自訂遊戲
    localStorage.removeItem("web_library_custom_rules_v1");
    localStorage.removeItem("web_library_watch_history_" + userKey);
    ["web_library_watch_history", "web_library_anime_history", "web_library_manga_history", "web_library_novel_history",
     "web_library_custom_games", "web_library_hidden_default_games", "web_library_games_owner"]
      .forEach((k) => sessionStorage.removeItem(k));

    sessionStorage.removeItem("web_library_user");

    sessionStorage.removeItem("web_library_bookmarks");

    showToast(
      `帳號【${user}】已永久刪除，正在返回登入頁面...`,
      "bi-trash-fill text-danger",
    );

    setTimeout(() => {
      window.location.replace("login.html");
    }, 800);
  } catch (err) {
    console.error("刪除帳號失敗:", err);

    clearLoginStorage();
    window.location.replace("login.html");
  }
};

// 清除所有登入狀態：sessionStorage 本次登入 + localStorage「30天免登入」憑證
function clearLoginStorage() {
  sessionStorage.removeItem("currentUser");
  localStorage.removeItem("rememberedUser");
  localStorage.removeItem("currentUser");
  localStorage.removeItem("web_library_user");
  // 登出時清掉遊戲專區的本頁工作副本
  sessionStorage.removeItem("web_library_custom_games");
  sessionStorage.removeItem("web_library_hidden_default_games");
  sessionStorage.removeItem("web_library_games_owner");
}

// 跨電腦雲端自動同步計時器 (支援防抖 Debounce 與刪除操作立即同步)
let _cloudSyncDebounceTimer = null;

let _isLocalMutationActive = false; // 本地主動修改鎖 (避免 confirm 彈窗關閉導致 window.focus 誤拉取舊書籤復活)

// 把目前所有書籤上傳到伺服器 (POST /api/user/bookmarks)，讓不同電腦登入同帳號能看到同樣資料。
// immediate=false：用「防抖 (debounce)」延遲 500ms，連續快速修改多次只會送出最後一次，省流量；
// immediate=true：立刻送出並等待完成（例如刪除操作，避免還沒送出就被別處同步拉回舊資料）。
// 失敗時只印警告，不影響本機使用（離線模式）。
// 本機有改動但還沒成功寫到伺服器時為 true；這段期間切回分頁不能拿伺服器資料覆蓋本機
let _hasPendingLocalSync = false;
async function syncToServer(immediate = false) {
  const user = state.currentUser;

  // 訪客 (username "guest") 的收藏只留在 sessionStorage，不寫伺服器
  if (!user || user === "訪客" || user === "guest") return;

  clearTimeout(_cloudSyncDebounceTimer);
  _hasPendingLocalSync = true;

  const doSync = async () => {
    try {
      const res = await fetch("/api/user/bookmarks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user: user,
          bookmarks: state.bookmarks,
        }),
      });
      const data = await res.json();

      if (data && data.success) {
        _hasPendingLocalSync = false;
        console.log(
          `[Cloud Sync] 跨電腦同步：已成功持久化至伺服器 (${data.count} 筆)`,
        );
      }
    } catch (e) {
      console.warn("[Cloud Sync] 同步至伺服器提示 (離線模式):", e.message);
    }
  };

  if (immediate) {
    await doSync();
  } else {
    _cloudSyncDebounceTimer = setTimeout(doSync, 500);
  }
}

// 從伺服器拉取跨裝置收藏 (支援平滑雙向合併，防止已被刪除的項目復活)
// username：要拉的帳號；isFocusSync：true 表示是「切回分頁」觸發的背景同步。
// 兩種模式：
//  - 登入/整頁重整 (false)：直接以伺服器資料覆蓋本機。
//  - 切回分頁 (true)：只把伺服器上「本機沒有」的新書籤（以 id 或 url 判斷）加到最前面，
//    不覆蓋本機，這樣不會把剛在本機刪除的東西又蓋回來。
// API：GET /api/user/bookmarks?user=帳號
async function syncFromServer(username, isFocusSync = false) {
  if (_isLocalMutationActive) return; // 正在進行本地刪除/修改，不覆蓋

  let user = username || state.currentUser;

  if (!user || user === "default") user = "guest";

  if (user === "訪客" || user === "guest") return;

  try {
    const res = await fetch(
      `/api/user/bookmarks?user=${encodeURIComponent(user)}`,
    );

    if (!res.ok) return;
    const data = await res.json();

    if (data && data.success && Array.isArray(data.bookmarks)) {
      if (!isFocusSync) {
        // 登入或整頁刷新：以伺服器端實際儲存為準
        state.bookmarks = data.bookmarks;

        sessionStorage.setItem(
          "web_library_bookmarks",
          JSON.stringify(state.bookmarks),
        );

        updateUI();
      } else if (!_hasPendingLocalSync) {
        // 切回分頁時本機沒有未上傳的改動：以伺服器為準，這樣別台裝置的刪除與編輯也會反映過來，
        // 不會因為本機留著舊資料、之後整份上傳而讓刪掉的書籤復活
        const before = JSON.stringify(state.bookmarks);
        if (before !== JSON.stringify(data.bookmarks)) {
          const beforeCount = state.bookmarks.length;
          state.bookmarks = data.bookmarks;
          sessionStorage.setItem("web_library_bookmarks", JSON.stringify(state.bookmarks));
          updateUI();
          const diff = state.bookmarks.length - beforeCount;
          if (diff > 0) {
            showToast(`☁️ 跨電腦同步：已從伺服器合併新增 ${diff} 部新收藏！`, "bi-cloud-download-fill text-success");
          }
        }
      } else {
        // 本機還有改動沒上傳：只合併伺服器端真正新加入的書籤（Alt+B 外部擴充新增）
        let added = 0;

        const existingUrls = new Set(
          state.bookmarks.map((b) => b.url).filter(Boolean),
        );

        const existingIds = new Set(
          state.bookmarks.map((b) => b.id).filter(Boolean),
        );

        data.bookmarks.forEach((sb) => {
          const has =
            (sb.id && existingIds.has(sb.id)) ||
            (sb.url && existingUrls.has(sb.url));

          if (!has) {
            state.bookmarks.unshift(sb);

            added++;
          }
        });

        if (added > 0) {
          sessionStorage.setItem(
            "web_library_bookmarks",
            JSON.stringify(state.bookmarks),
          );

          updateUI();

          showToast(
            `☁️ 跨電腦同步：已從伺服器合併新增 ${added} 部新收藏！`,
            "bi-cloud-download-fill text-success",
          );
        }
      }
    }
  } catch (e) {
    console.warn(
      "[Cloud Sync] 從伺服器拉取失敗 (若為純靜態環境屬正常):",
      e.message,
    );
  }
}

// 儲存書籤：寫入 sessionStorage（本機暫存）並觸發雲端同步。
// 所有新增/編輯/刪除書籤的地方，最後都會呼叫它。
function saveToStorage(immediate = false) {
  sessionStorage.setItem(
    "web_library_bookmarks",
    JSON.stringify(state.bookmarks),
  );

  sessionStorage.setItem("web_library_user", state.currentUser);

  // 自動觸發跨電腦伺服器端同步備份
  syncToServer(immediate);
}

// ==========================================
// 3.1 Bangumi 雙向同步 (Token 管理與 API 代理回寫)
// ==========================================

// 切換密碼欄位的顯示/隱藏（眼睛按鈕）：input 的 type 在 password 與 text 之間互換，並換按鈕圖示。
window.toggleTokenVisibility = function (inputId, btnEl) {
  const input = document.getElementById(inputId);

  if (!input) return;

  if (input.type === "password") {
    input.type = "text";

    if (btnEl) btnEl.innerHTML = '<i class="bi bi-eye-slash"></i>';
  } else {
    input.type = "password";

    if (btnEl) btnEl.innerHTML = '<i class="bi bi-eye"></i>';
  }
};

// Bangumi 的 Access Token（個人授權令牌）存在 sessionStorage 的 bangumi_access_token，
// 用 sessionStorage 而不是 localStorage，是為了關掉分頁後令牌就消失，降低外洩風險。
// 以下四個小函式是 token 與「衝突時以誰為準」(bangumi_conflict_priority，預設 bangumi) 的讀寫。
// 階段 6 第 23 項：登入帳號的 Token 加密存在伺服器（/api/bangumi/token），瀏覽器只記「這個帳號已存」的旗標；
// 呼叫 Bangumi 代理時送 "__server__" 代號，由伺服器解密換成真正的 Token。訪客或伺服器不能存時才把明文放 sessionStorage。
const BGM_SERVER_TOKEN = "__server__";
function bgmCurrentUser() {
  try {
    const u = JSON.parse(sessionStorage.getItem("currentUser") || "null");
    return u && u.token ? String(u.username || u.user || u.id || "") || "?" : "";
  } catch (e) {
    return "";
  }
}

window.getBangumiToken = function () {
  const plain = sessionStorage.getItem("bangumi_access_token");
  if (plain) return plain;
  const owner = sessionStorage.getItem("bangumi_server_token");
  return owner && owner === bgmCurrentUser() ? BGM_SERVER_TOKEN : "";
};

// 回傳 Promise<boolean>：true＝已存到伺服器
window.setBangumiToken = function (token) {
  const t = String(token || "").trim();
  const user = bgmCurrentUser();
  if (t === BGM_SERVER_TOKEN) return Promise.resolve(true);
  if (!t) {
    sessionStorage.removeItem("bangumi_access_token");
    sessionStorage.removeItem("bangumi_server_token");
    sessionStorage.removeItem("bangumi_server_last4");
    if (user) fetch("/api/bangumi/token", { method: "DELETE" }).catch(() => {});
    return Promise.resolve(false);
  }
  sessionStorage.setItem("bangumi_access_token", t); // 先暫存，伺服器存好再刪掉明文
  if (!user) return Promise.resolve(false);
  return fetch("/api/bangumi/token", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: t }),
  })
    .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
    .then(({ ok, d }) => {
      if (ok && d && d.success && d.hasToken) {
        sessionStorage.setItem("bangumi_server_token", user);
        sessionStorage.setItem("bangumi_server_last4", d.last4 || "");
        sessionStorage.removeItem("bangumi_access_token");
        return true;
      }
      return false;
    })
    .catch(() => false);
};

// 載入頁面時問伺服器這個帳號有沒有存 Token（只回末四碼）
window.syncBangumiTokenStatus = async function () {
  const user = bgmCurrentUser();
  if (!user) return;
  try {
    const r = await fetch("/api/bangumi/token");
    const d = await r.json();
    if (r.ok && d.success && d.hasToken) {
      sessionStorage.setItem("bangumi_server_token", user);
      sessionStorage.setItem("bangumi_server_last4", d.last4 || "");
    } else if (r.ok) {
      sessionStorage.removeItem("bangumi_server_token");
      sessionStorage.removeItem("bangumi_server_last4");
    }
  } catch (e) {}
};
document.addEventListener("DOMContentLoaded", () => { window.syncBangumiTokenStatus(); });

window.saveBgmPriority = function (val) {
  sessionStorage.setItem("bangumi_conflict_priority", val || "bangumi");
};

window.getBgmPriority = function () {
  return sessionStorage.getItem("bangumi_conflict_priority") || "bangumi";
};

// 驗證 Bangumi 個人授權令牌 (Token) 是否有效
// 為什麼不直接在瀏覽器呼叫 Bangumi：會有跨網域 (CORS) 問題，所以改 POST 給自家伺服器 /api/bangumi/me，
// 由伺服器代理去問 Bangumi 的 /v0/me。成功就存下 token 並顯示使用者名稱，失敗顯示原因。
// finally 區塊保證無論成功失敗，驗證按鈕都會恢復可按。
window.verifyBangumiToken = async function () {
  const tokenInput = document.getElementById("bgmTokenInput");
  const statusBox = document.getElementById("bgmTokenStatus");
  const verifyBtn = document.getElementById("btnVerifyBgmToken");
  const usernameInput = document.getElementById("bgmUsernameInput");
  const token = (tokenInput ? tokenInput.value.trim() : "") || (window.getBangumiToken() === BGM_SERVER_TOKEN ? BGM_SERVER_TOKEN : "");

  if (!token) {
    if (statusBox) {
      statusBox.className = "small mt-1 text-danger d-block";

      statusBox.innerHTML =
        '<i class="bi bi-exclamation-circle"></i> 請先貼上 Bangumi Access Token 再進行驗證。';
    }

    showToast(
      "請先輸入 Bangumi Access Token",
      "bi-exclamation-circle text-warning",
    );

    return;
  }

  if (verifyBtn) {
    verifyBtn.disabled = true;

    verifyBtn.innerHTML =
      '<span class="spinner-border spinner-border-sm me-1" role="status"></span> 驗證中...';
  }

  if (statusBox) {
    statusBox.className = "small mt-1 text-muted d-block";

    statusBox.innerHTML =
      '<span class="spinner-border spinner-border-sm me-1"></span> 正在向 Bangumi /v0/me 驗證令牌...';
  }

  try {
    const res = await fetch("/api/bangumi/me", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
    const result = await res.json();

    if (res.ok && result.success && result.user) {
      const user = result.user;
      const savedOnServer = await window.setBangumiToken(token);
      if (tokenInput && savedOnServer) {
        tokenInput.value = "";
        tokenInput.placeholder = `已加密存在伺服器（末四碼 ${sessionStorage.getItem("bangumi_server_last4") || "****"}），要更換再貼新的`;
      }
      const displayName = user.nickname || user.username || "Bangumi 用戶";
      const uidStr = user.username || user.id || "";

      if (statusBox) {
        statusBox.className = "small mt-1 text-success fw-semibold d-block";
        statusBox.innerHTML = `<i class="bi bi-check-circle-fill"></i> 令牌驗證成功！使用者：<strong>${escapeHtml(displayName)}</strong> (@${escapeHtml(uidStr)})`;
      }

      // 若使用者名稱輸入框為空或預設值，自動填入對應的 Bangumi 用戶名
      if (
        usernameInput &&
        (!usernameInput.value.trim() || usernameInput.value.trim() === "sai")
      ) {
        usernameInput.value = uidStr;
      }

      showToast(
        `🎉 Bangumi 令牌驗證成功：${displayName}`,
        "bi-shield-check text-success",
      );
    } else {
      const errMsg =
        result.error ||
        (result.details && result.details.description) ||
        "令牌無效或已過期";

      if (statusBox) {
        statusBox.className = "small mt-1 text-danger fw-semibold d-block";
        statusBox.innerHTML = `<i class="bi bi-x-circle-fill"></i> 驗證失敗：${escapeHtml(errMsg)}`;
      }

      showToast(`❌ 令牌驗證失敗：${errMsg}`, "bi-x-circle text-danger");
    }
  } catch (err) {
    console.error("驗證 Bangumi Token 出錯", err);

    if (statusBox) {
      statusBox.className = "small mt-1 text-danger fw-semibold d-block";
      statusBox.innerHTML = `<i class="bi bi-wifi-off"></i> 連線伺服器失敗：${escapeHtml(err.message)}`;
    }

    showToast("伺服器連線失敗", "bi-wifi-off text-danger");
  } finally {
    if (verifyBtn) {
      verifyBtn.disabled = false;
      verifyBtn.innerHTML = '<i class="bi bi-shield-check"></i> 驗證令牌';
    }
  }
};

// 雙向同步：向 Bangumi 官方回寫收藏狀態 (1:想看, 2:看過, 3:在看, 4:擱置, 5:拋棄)
// 參數：subjectId 條目 ID、statusType 狀態代碼、rating 評分、comment 短評、isBook 是否為書籍（只影響提示文字）。
// 透過自家伺服器 POST /api/bangumi/collection 代理轉送；沒有 token 就提示使用者去設定。
// 回傳 true/false 表示是否成功，呼叫端可據此決定要不要更新畫面。
window.syncStatusToBangumi = async function (
  subjectId,
  statusType = 3,
  rating = null,
  comment = null,
  isBook = false,
) {
  const token = window.getBangumiToken();

  if (!token) {
    showToast(
      "尚未填寫 Bangumi Token，請在「同步 Bangumi」設定個人令牌以啟用雙向回寫",
      "bi-key text-warning",
    );
    return false;
  }

  try {
    const res = await fetch("/api/bangumi/collection", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token,
        subjectId,
        type: statusType,
        rating,
        comment,
      }),
    });
    const data = await res.json();

    if (data.success) {
      showToast(
        `🎉 已成功同步回寫 Bangumi：狀態改為「${bgmStatusLabel(statusType, isBook) || "已收藏"}」！`,
        "bi-cloud-check-fill text-success",
      );
      return true;
    } else {
      showToast(
        `Bangumi 同步失敗: ${data.error || "授權已過期"}`,
        "bi-exclamation-triangle text-danger",
      );
      return false;
    }
  } catch (e) {
    console.error("同步至 Bangumi 失敗", e);

    showToast(
      "同步至 Bangumi 網路錯誤: " + e.message,
      "bi-wifi-off text-danger",
    );
    return false;
  }
};

// 雙向同步：向 Bangumi 官方自動更新集數/話數進度
// episodeId：單集 ID；watchedEpisodes：看到第幾集（兩者擇一傳即可）。
// 透過 POST /api/bangumi/episodes；這是背景自動執行，沒 token 或失敗都靜默回傳 false，不打擾使用者。
window.syncEpisodeProgressToBangumi = async function (
  subjectId,
  episodeId = null,
  watchedEpisodes = null,
) {
  const token = window.getBangumiToken();

  if (!token) return false;

  try {
    const payload = { token, subjectId };

    if (episodeId) payload.episodeId = episodeId;

    if (watchedEpisodes !== null && watchedEpisodes !== undefined)
      payload.watchedEpisodes = watchedEpisodes;

    const res = await fetch("/api/bangumi/episodes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();

    if (data.success) {
      showToast(
        `🎉 已自動雙向同步進度至 Bangumi (第 ${watchedEpisodes || episodeId} 集/話)！`,
        "bi-check2-all text-primary",
      );
      return true;
    }
  } catch (e) {
    console.warn("自動同步 Bangumi 集數進度失敗:", e.message);
  }

  return false;
};

// ==========================================
// 4. UI 渲染邏輯 (Card Rendering)
// ==========================================

// 一次刷新首頁所有畫面：統計數字 -> 標籤晶片 -> 書籤卡片 -> 右上角使用者名稱與頭像。
// 資料變動（新增/刪除/同步）後呼叫它即可。不在首頁（沒有 bookmarkContainer）就直接略過。
function updateUI() {
  if (!document.getElementById("bookmarkContainer")) return;

  updateStats();

  renderTagChips();

  renderBookmarks();
  const navUsername = document.getElementById("navUsername");

  if (navUsername) {
    let cleanName = (state.displayUserName || state.currentUser || "訪客")
      .replace(/\s*[\(（]專案開發者[\)）]/g, "")
      .trim();
    navUsername.textContent = cleanName;
  }

  updateNavUserAvatar();
}

// ==========================================
// 書籤分類方案 (單一來源：每個書籤恰好屬於一個分類)
// anime 動畫 · manga 漫畫/小說 · video 影片 · web 一般網頁 · other 資源/其他
// 規則：
//   1. 已存的 category 若是新方案中的有效值 → 直接採用 (含使用者手動設定)
//   2. 舊值 (resource / 空值 / 未知值) → 依網域清單 + 關鍵字推斷，推斷不出則歸 other
//   推斷只在讀取時進行，不會改寫使用者資料
// ==========================================
// 有效的分類代碼清單（note 是篡改猴記事本存進來的筆記）
const BOOKMARK_CATEGORIES = ["anime", "manga", "video", "web", "other", "note"];

// 每個分類在畫面上的中文名稱、Bootstrap Icons 圖示 class、卡片徽章 CSS class
const BOOKMARK_CATEGORY_META = {
  anime: { label: "動畫", icon: "bi-broadcast", badge: "badge-cat-anime" },
  manga: { label: "漫畫 / 小說", icon: "bi-book-half", badge: "badge-cat-manga" },
  video: { label: "影片影音", icon: "bi-play-btn-fill", badge: "badge-cat-video" },
  web: { label: "一般網頁", icon: "bi-globe2", badge: "badge-cat-web" },
  other: { label: "資源 / 其他", icon: "bi-box-seam-fill", badge: "badge-cat-resource" },
  // 篡改猴 Alt+N 快捷記事本存進來的筆記 (desc 為全文、cover 為可選的畫面截圖)
  note: { label: "筆記", icon: "bi-journal-text", badge: "badge-cat-note" },
};

// 舊分類值 → 新分類 (resource 為舊版「動漫與資源」，需再依內容細分)
const LEGACY_CATEGORY_MAP = { resource: "other" };

// 依「網站網域」自動判斷分類用的對照表：網址的 hostname 命中哪一組，就歸到哪一類。
const CATEGORY_HOSTS = {
  manga: [
    "manga.bilibili.com", "copymanga", "mangacopy", "dm5.com", "manhuagui.com",
    "mangadex.org", "comick.io", "comick.app", "baozimh.com", "dmzj.com",
    "idmzj.com", "zaimanhua.com", "kuaikanmanhua.com", "ac.qq.com",
    "webtoons.com", "comic.naver.com", "manhuaren.com", "mangabz.com",
    "wenku8", "bilinovel.com", "linovelib.com", "esjzone", "syosetu.com",
    "kakuyomu.jp",
  ],
  anime: [
    "ani.gamer.com.tw", "anime1.me", "anime1.in", "myself-bbs.com",
    "agefans", "agedm", "7sefun", "bimiacg", "bimi", "girigirilove",
    "omofun", "crunchyroll.com", "hidive.com", "animeone",
  ],
  bangumi: ["bgm.tv", "bangumi.tv", "chii.in"],
  video: [
    "youtube.com", "youtu.be", "bilibili.com", "b23.tv", "nicovideo.jp",
    "vimeo.com", "twitch.tv", "iqiyi.com", "youku.com", "v.qq.com",
    "tiktok.com", "douyin.com",
  ],
  other: [
    "pan.quark.cn", "pan.baidu.com", "drive.google.com", "mega.nz",
    "aliyundrive.com", "alipan.com", "115.com", "lanzou", "mediafire.com",
    "nyaa.si", "dmhy.org", "mikanani.me", "acg.rip",
  ],
};

// 關鍵字正規表示式（i = 不分大小寫），同時涵蓋繁體、簡體與英文，用來從標題/標籤猜分類。
const MANGA_KEYWORDS = /漫畫|漫画|条漫|條漫|書籍|书籍|小說|小说|輕小說|轻小说|文庫|manga|comic|webtoon|novel/i;
const ANIME_KEYWORDS = /動畫|动画|番劇|番剧|新番|anime/i;

// 判斷 hostname 是否命中清單。清單項目含「.」(完整網域) 就要完全相同或是其子網域(endsWith)；
// 不含「.」(只是關鍵字，如 "agefans") 就只要 host 包含該字串，因為這類網站常常換網址尾碼。
function hostMatchesList(host, list) {
  return list.some((d) =>
    d.includes(".") ? host === d || host.endsWith("." + d) : host.includes(d),
  );
}

// 由網址 / 標題 / 標籤推斷分類，推斷不出回傳 null
function detectCategoryFromSignals(url, title, tags) {
  let host = "";
  let path = "";

  try {
    const parsed = new URL(url || "");
    host = parsed.hostname.toLowerCase();
    path = parsed.pathname.toLowerCase();
  } catch (e) {}
  const tagText = Array.isArray(tags) ? tags.join(" ") : tags || "";

  if (host) {
    if (hostMatchesList(host, CATEGORY_HOSTS.manga)) return "manga";
    if (host.endsWith("bilibili.com") && path.startsWith("/bangumi/"))
      return "anime";
    if (hostMatchesList(host, CATEGORY_HOSTS.anime)) return "anime";
    if (hostMatchesList(host, CATEGORY_HOSTS.bangumi)) {
      // Bangumi 條目同時有書籍與動畫，依標籤/標題區分，預設為動畫
      if (MANGA_KEYWORDS.test(tagText)) return "manga";
      if (ANIME_KEYWORDS.test(tagText)) return "anime";
      return MANGA_KEYWORDS.test(title || "") ? "manga" : "anime";
    }
    if (hostMatchesList(host, CATEGORY_HOSTS.video)) return "video";
    if (hostMatchesList(host, CATEGORY_HOSTS.other)) return "other";
  }

  if (MANGA_KEYWORDS.test(tagText)) return "manga";
  if (ANIME_KEYWORDS.test(tagText)) return "anime";
  return null;
}

// 取得書籤的有效分類 (唯讀，不修改 item)
// 優先順序：使用者存的有效 category > 依網址/標題/標籤推斷 > 舊值對照 > "other"。
function getBookmarkCategory(item) {
  if (!item) return "other";
  const stored = String(item.category || "").trim().toLowerCase();

  if (BOOKMARK_CATEGORIES.includes(stored)) return stored;

  return (
    detectCategoryFromSignals(item.url, item.title, item.tags) ||
    LEGACY_CATEGORY_MAP[stored] ||
    "other"
  );
}

// 篩選鍵正規化 (舊偏好值 resource → other，未知值 → all)
function normalizeCategoryFilter(cat) {
  const key = String(cat || "all").trim().toLowerCase();

  if (key === "all" || BOOKMARK_CATEGORIES.includes(key)) return key;
  return LEGACY_CATEGORY_MAP[key] || "all";
}

// 掛到 window，讓其他 js 檔 (例如 acg 頁面) 也能呼叫同一套分類規則
window.getBookmarkCategory = getBookmarkCategory;

// 動畫項目判定 (統一走分類方案，避免漫畫因 Bangumi 標籤被誤判為動畫)
function isAnimeItem(item) {
  return getBookmarkCategory(item) === "anime";
}

// 統計數量更新
// 逐一計算每個分類有幾筆書籤，寫進頂部統計卡與分類按鈕上的數字徽章。
// 每筆書籤只算一個分類，所以各數字加起來等於總數。每個元素都先檢查是否存在，因為不同頁面 DOM 不同。
function updateStats() {
  const statWeb = document.getElementById("statWebCount");

  if (!statWeb) return;
  // 每個書籤只計入一個分類，按鈕數字與篩選結果一致
  const catCounts = { anime: 0, manga: 0, video: 0, web: 0, other: 0, note: 0 };

  state.bookmarks.forEach((b) => {
    catCounts[getBookmarkCategory(b)]++;
  });
  const animeCount = catCounts.anime;
  const webCount = catCounts.web;
  const videoCount = catCounts.video;
  const mangaCount = catCounts.manga;
  const otherCount = catCounts.other;
  const noteCount = catCounts.note;
  const totalCount = state.bookmarks.length;
  // 第一張統計卡：一般網頁 + 筆記（三卡加總應等於總數）
  statWeb.textContent = webCount + noteCount;
  const statVideo = document.getElementById("statVideoCount");

  if (statVideo) statVideo.textContent = videoCount;
  const statRes = document.getElementById("statResCount");

  // 第三張統計卡：動畫 + 漫畫 + 資源/其他 (三張卡合計 = 全部收藏)
  if (statRes) statRes.textContent = animeCount + mangaCount + otherCount;
  const bManga = document.getElementById("badgeMangaCount");

  if (bManga) bManga.textContent = mangaCount;
  const bOther = document.getElementById("badgeOtherCount");

  if (bOther) bOther.textContent = otherCount;
  const bNote = document.getElementById("badgeNoteCount");

  if (bNote) bNote.textContent = catCounts.note;
  const bAll = document.getElementById("badgeAllCount");

  if (bAll) bAll.textContent = totalCount;
  const bAnime = document.getElementById("badgeAnimeCount");

  if (bAnime) bAnime.textContent = animeCount;
  const bWeb = document.getElementById("badgeWebCount");

  if (bWeb) bWeb.textContent = webCount;
  const bVideo = document.getElementById("badgeVideoCount");

  if (bVideo) bVideo.textContent = videoCount;
  const bRes = document.getElementById("badgeResCount");

  if (bRes) bRes.textContent = otherCount;
}

// 標籤篩選晶片動態渲染
// 把所有書籤的標籤收集起來（Set 自動去重），為每個標籤產生一顆可點擊的按鈕；點擊後設定 activeTag 並重畫。
// 每次呼叫都會重寫 container.innerHTML，所以「全部標籤」按鈕的事件要在最後重新綁一次。
function renderTagChips() {
  const container = document.getElementById("tagFiltersContainer");

  if (!container) return;
  const allTags = new Set();

  state.bookmarks.forEach((b) => {
    if (Array.isArray(b.tags)) {
      b.tags.forEach((t) => allTags.add(t.trim()));
    }
  });

  // 若目前篩選標籤已不在現存標籤集合中，重設為全部標籤
  if (state.activeTag !== "all" && !allTags.has(state.activeTag)) {
    state.activeTag = "all";
  }

  // 保留 "全部標籤" 按鈕
  container.innerHTML = `
        <span class="small text-muted d-flex align-items-center gap-1">
            <i class="bi bi-tags-fill"></i> 標籤篩選：
        </span>
        <button class="btn btn-xs rounded-pill tag-chip ${state.activeTag === "all" ? "active" : ""}" data-tag="all">全部標籤</button>
    `;

  allTags.forEach((tag) => {
    if (!tag) return;
    const btn = document.createElement("button");
    btn.className = `btn btn-xs rounded-pill tag-chip ${state.activeTag === tag ? "active" : ""}`;

    btn.setAttribute("data-tag", tag);
    btn.textContent = tag;

    btn.addEventListener("click", () => {
      state.activeTag = tag;

      renderTagChips();

      renderBookmarks();
    });

    container.appendChild(btn);
  });

  // 重新綁定 "全部標籤" 點擊
  container.querySelector('[data-tag="all"]').addEventListener("click", () => {
    state.activeTag = "all";

    renderTagChips();

    renderBookmarks();
  });
}

// 篩選與排序核心運算
// 不會改動原始 state.bookmarks（先用 [...] 複製一份），依序套用：分類 -> 標籤 -> 搜尋字串 -> 排序。
// 回傳：處理完的書籤陣列，給 renderBookmarks 畫卡片使用。
function getFilteredAndSortedBookmarks() {
  let result = [...state.bookmarks];

  // 1. 分類過濾 (與 updateStats 共用 getBookmarkCategory)
  const activeCat = normalizeCategoryFilter(state.activeCategory);

  if (activeCat !== "all") {
    result = result.filter((b) => getBookmarkCategory(b) === activeCat);
  }

  // 1.5 主題書架過濾（階段 3D：由左側抽屜選取）
  const activeShelfId = window.ThemeShelves && typeof window.ThemeShelves.getActiveShelfId === "function"
    ? window.ThemeShelves.getActiveShelfId()
    : null;
  if (activeShelfId) {
    result = result.filter((b) => Array.isArray(b.shelves) && b.shelves.includes(activeShelfId));
  }

  // 2. 標籤過濾（比對時兩邊皆轉為字串並去空白）
  if (state.activeTag !== "all") {
    const targetTag = String(state.activeTag).trim();
    result = result.filter(
      (b) => Array.isArray(b.tags) && b.tags.some((t) => String(t).trim() === targetTag),
    );
  }

  // 3. 搜尋字串比對 (標題、網址、描述或標籤)
  const rawSearch = (state.searchQuery || "").trim();
  const currentU = (state.currentUser || "").toLowerCase().trim();

  // 智慧防護：若搜尋詞與當前登入者帳號完全相同（因瀏覽器 Autofill 誤填），自動忽略過濾
  if (rawSearch !== "" && rawSearch.toLowerCase() !== currentU) {
    const q = rawSearch.toLowerCase();

    result = result.filter((b) => {
      const inTitle = b.title && b.title.toLowerCase().includes(q);
      const inUrl = b.url && b.url.toLowerCase().includes(q);
      const inDesc = b.desc && b.desc.toLowerCase().includes(q);

      const inTags =
        Array.isArray(b.tags) &&
        b.tags.some((t) => t.toLowerCase().includes(q));
      return inTitle || inUrl || inDesc || inTags;
    });
  }

  // 4. 排序方式
  // 多個 case 疊在一起代表「新舊版本的排序代號都支援」；預設（含 newest）依建立時間由新到舊。
  // 中文標題排序用 localeCompare("zh-Hant") 才會依注音/筆畫習慣排。
  switch (state.sortMode) {
    case "pinned":
      // 置頂優先：先依建立時間新到舊，再把置頂移到最前面（穩定排序，兩組內都維持新到舊）
      result.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      result.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
      break;

    case "clicks":
    case "clicks-desc":
      result.sort((a, b) => (b.clicks || 0) - (a.clicks || 0));
      break;

    case "title":
    case "title-asc":
      result.sort((a, b) => a.title.localeCompare(b.title, "zh-Hant"));
      break;

    case "time-asc":
      result.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
      break;

    case "custom":
    case "time-desc":
    case "newest":
    default:
      result.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      break;
  }
  // 只有「置頂優先」才把置頂排最前面；其他排序（含最新收藏）照排序條件走，置頂不插隊

  return result;
}

// 一鍵清除所有搜尋與篩選條件
// 把 state 的搜尋/分類/標籤都還原，同步清輸入框與分類按鈕的 active 樣式，再重畫。
window.resetAllFilters = function () {
  state.searchQuery = "";
  state.activeCategory = "all";
  state.activeTag = "all";
  const searchInput = document.getElementById("searchInput");

  if (searchInput) searchInput.value = "";
  const clearBtn = document.getElementById("clearSearchBtn");

  if (clearBtn) clearBtn.classList.add("d-none");
  const categoryNav = document.getElementById("categoryNav");

  if (categoryNav) {
    categoryNav.querySelectorAll(".nav-link").forEach((link) => {
      if (link.getAttribute("data-category") === "all")
        link.classList.add("active");
      else link.classList.remove("active");
    });
  }

  renderTagChips();

  renderBookmarks();

  showToast(
    "已重置所有篩選，顯示全部收藏作品！",
    "bi-check-circle-fill text-success",
  );
};

// 收藏列表的雙向捲動進場：動畫套在外層 .bookmark-col，不碰卡片本身的 hover / 勾選樣式。
// 沒載入 scroll-reveal.js、GSAP，或開了「減少動態效果」時什麼都不做，卡片照常顯示。
function revealBookmarkCols(cols) {
  if (!window.ScrollReveal) return;
  window.ScrollReveal.group("bookmarks", cols);
  // 列表模式封面高度不固定，圖片晚到會改變卡片位置：整個容器只掛一個 load 監聽（capture）。
  // 不直接 refresh：捲動中途 refresh 會讓畫面內的卡片被誤判離開而閃一下，所以交給 refreshSoon（防抖、等捲動停止）
  const container = document.getElementById("bookmarkContainer");
  if (container && !container._srImgBound && window.ScrollReveal.enabled()) {
    container._srImgBound = true;
    container.addEventListener("load", () => window.ScrollReveal.refreshSoon(), true);
  }
}

// 卡片底部與閱覽檯共用的操作按鈕（前往、播放、漫畫、小說、Bangumi 狀態、置頂、編輯、刪除）。
// 卡片版與書架閱覽檯輸出同一段 HTML，功能完全一致。
function buildBookmarkActionsHtml(item, { inBook = false } = {}) {
  return `<div class="d-flex align-items-center gap-1 flex-wrap">
                            <button class="btn btn-dark btn-sm action-jump-btn d-flex align-items-center gap-1" ${WLActions.attrs("click", "jumpToBookmark", [item.id])}>
                                <i class="bi bi-box-arrow-up-right"></i> 前往
                            </button>
                            <button class="btn btn-outline-secondary btn-sm action-jump-btn d-flex align-items-center gap-1" ${WLActions.attrs("click", "openBookmarkInSite", [item.id, "$el"])} title="在本站裡開啟（可嵌入就直接顯示，不行就用閱讀模式）">
                                <i class="bi bi-window"></i> 站內開啟
                            </button>
                            <button class="btn btn-outline-secondary btn-sm action-jump-btn d-flex align-items-center gap-1" ${WLActions.attrs("click", "subscribeBookmarkToArrivals", [item.id, "$el"])} title="加入「新書到館」訂閱追蹤">
                                <i class="bi bi-bell-plus"></i> 追更
                            </button>
                            ${
                              isAnimeItem(item)
                                ? `
                            <button class="btn btn-outline-danger btn-sm action-jump-btn d-flex align-items-center gap-1" ${WLActions.attrs("click", "playAnimeBookmark", [item.id])} title="透過 Kazumi 全網檢索並開播">
                                <i class="bi bi-play-circle-fill"></i> Kazumi 播放
                            </button>`
                                : ""
                            }
                            ${
                              (item.category === "video" ||
                                (item.url &&
                                  (item.url.includes("bilibili.com") ||
                                    item.url.includes("youtube.com") ||
                                    item.url.includes("youtu.be")))) &&
                              !isAnimeItem(item)
                                ? `
                            <button class="btn btn-outline-danger btn-sm action-jump-btn d-flex align-items-center gap-1" ${WLActions.attrs("click", "playVideoBookmark", [item.id])}>
                                <i class="bi bi-play-circle-fill"></i> 播放
                            </button>`
                                : ""
                            }
                            ${
                              Array.isArray(item.tags) &&
                              item.tags.some(
                                (t) => t.includes("漫畫") || t.includes("条漫"),
                              )
                                ? `
                            <button class="btn btn-outline-primary btn-sm action-jump-btn d-flex align-items-center gap-1" ${WLActions.attrs("click", "readMangaBookmark", [item.id])}>
                                <i class="bi bi-journal-richtext"></i> 漫畫
                            </button>`
                                : ""
                            }
                            ${
                              Array.isArray(item.tags) &&
                              item.tags.some(
                                (t) => t.includes("小說") || t.includes("文庫"),
                              )
                                ? `
                            <button class="btn btn-outline-success btn-sm action-jump-btn d-flex align-items-center gap-1" ${WLActions.attrs("click", "openLegadoWithTitle", [item.title])}>
                                <i class="bi bi-book-half"></i> 小說
                            </button>`
                                : ""
                            }
                            ${
                              isAnimeItem(item) ||
                              (Array.isArray(item.tags) &&
                                item.tags.some(
                                  (t) =>
                                    t.includes("漫畫") ||
                                    t.includes("条漫") ||
                                    t.includes("動畫") ||
                                    t.includes("番劇"),
                                ))
                                ? `
                            <div class="dropdown d-inline-block">
                                <button class="btn btn-outline-info btn-sm action-jump-btn dropdown-toggle d-flex align-items-center gap-1 bookmark-watch-status-btn" type="button" data-bs-toggle="dropdown" aria-expanded="false" title="變更是否看/讀過並同步至 Bangumi">
                                    <i class="bi bi-bookmark-check"></i> <span id="bmWatchStatusText_${item.id}">${getBookmarkWatchStatusLabel(item)}</span>
                                </button>
                                <ul class="dropdown-menu dropdown-menu-dark shadow-sm wl-bgm-dropdown-1050">
                                    <li><h6 class="dropdown-header small wl-bgm-dropdown-header">Bangumi 狀態同步</h6></li>
                                    <li><a class="dropdown-item" href="#" ${WLActions.attrs("click", "updateCardWatchStatus", [item.id, 3], { prevent: true })}><i class="bi bi-play-circle text-success me-1"></i> ${isMangaItem(item) ? "已在讀" : "已在看"}</a></li>
                                    <li><a class="dropdown-item" href="#" ${WLActions.attrs("click", "updateCardWatchStatus", [item.id, 1], { prevent: true })}><i class="bi bi-heart text-danger me-1"></i> ${isMangaItem(item) ? "想讀" : "想看"}</a></li>
                                    <li><a class="dropdown-item" href="#" ${WLActions.attrs("click", "updateCardWatchStatus", [item.id, 2], { prevent: true })}><i class="bi bi-check2-circle text-primary me-1"></i> ${isMangaItem(item) ? "已讀過" : "已看過"}</a></li>
                                </ul>
                            </div>`
                                : ""
                            }
                        </div>
                        <div class="btn-group btn-group-sm">
                            ${inBook ? "" : `<button class="btn btn-outline-secondary" ${WLActions.attrs("click", "openBookmarkBook", [item.id, "$el"])} title="打開書頁：看摘要、用 AI 摘要／解說" aria-label="打開書頁看摘要">
                                <i class="bi bi-book"></i>
                            </button>`}
                            <button class="btn btn-outline-secondary" ${WLActions.attrs("click", "toggleReadLaterBookmark", [item.id])} title="${item.readLater ? "讀完了（移出稍後閱讀）" : "稍後閱讀"}" aria-label="${item.readLater ? "讀完了（移出稍後閱讀）" : "稍後閱讀"}" aria-pressed="${item.readLater ? "true" : "false"}">
                                <i class="bi bi-clock${item.readLater ? "-fill text-info" : "-history"}"></i>
                            </button>
                            <button class="btn btn-outline-secondary" ${WLActions.attrs("click", "togglePinBookmark", [item.id])} title="${item.pinned ? "取消置頂" : "設為置頂"}">
                                <i class="bi bi-pin-angle${item.pinned ? "-fill text-warning" : ""}"></i>
                            </button>
                            <button class="btn btn-outline-secondary" ${WLActions.attrs("click", "editBookmark", [item.id])} title="編輯此收藏">
                                <i class="bi bi-pencil-square"></i>
                            </button>
                            <button class="btn btn-outline-danger" ${WLActions.attrs("click", "deleteBookmark", [item.id])} title="刪除此收藏">
                                <i class="bi bi-trash3"></i>
                            </button>
                        </div>`;
}

// ==========================================
// 書架檢視（oak / walnut / birch 色系的主頁預設版面）
// ==========================================
// 書籤變成直排書脊，依分類排在木頭層板上；點書（或鍵盤 Enter）在右側「閱覽檯」顯示詳情與所有操作按鈕。
// - 書本用 flex-wrap 由左往右排、排滿換下一層，層板是容器背景每隔一層高重複一次，所以書少時不會留下一整排空層板。
// - 每本書的 margin-top 補足到同一層高，flex 每一行因此一樣高，剛好對上背景的層板。
// - classic 色系不提供書架（維持原本卡片版面），檢視偏好是 shelf 時自動當成 grid。
const SHELF_CATEGORY_ORDER = ["anime", "web", "video", "manga", "other", "note"];
// 索書號（仿杜威十進位分類），只是裝飾
const SHELF_CALL_NUMBERS = { anime: "791.4", web: "004.6", video: "791.43", manga: "741.5", other: "020", note: "080" };
const SHELF_SHEET_MQ = "(max-width: 991.98px)"; // 這個寬度以下閱覽檯改成底部抽屜

function isShelfPalette() {
  const p = document.documentElement.getAttribute("data-palette");
  return !!p && p !== "classic";
}

// 實際使用的檢視：grid | list | shelf
function getEffectiveViewMode() {
  const m = state.viewMode;
  if (m === "list") return "list";
  if (m === "shelf" && isShelfPalette()) return "shelf";
  return "grid";
}

function applyViewModeClasses() {
  const m = getEffectiveViewMode();
  document.body.classList.toggle("list-view-mode", m === "list");
  document.body.classList.toggle("shelf-view-mode", m === "shelf");
}

// 檢視切換按鈕：非 classic 色系才插入「書架」按鈕（classic 的按鈕組與改版前完全相同）
function syncViewToggleButtons() {
  const gridBtn = document.getElementById("viewGridBtn");
  const listBtn = document.getElementById("viewListBtn");
  if (!gridBtn || !listBtn) return;
  let shelfBtn = document.getElementById("viewShelfBtn");
  if (isShelfPalette()) {
    if (!shelfBtn) {
      shelfBtn = document.createElement("button");
      shelfBtn.type = "button";
      shelfBtn.className = "btn btn-outline-secondary";
      shelfBtn.id = "viewShelfBtn";
      shelfBtn.title = "書架檢視";
      shelfBtn.setAttribute("aria-label", "書架檢視");
      shelfBtn.innerHTML = '<i class="bi bi-bookshelf"></i>';
      shelfBtn.addEventListener("click", () => {
        if (typeof window.switchBookmarkView === "function") window.switchBookmarkView("shelf");
      });
      gridBtn.parentNode.insertBefore(shelfBtn, gridBtn);
    }
  } else if (shelfBtn) {
    shelfBtn.remove();
    shelfBtn = null;
  }
  const m = getEffectiveViewMode();
  [[shelfBtn, "shelf"], [gridBtn, "grid"], [listBtn, "list"]].forEach(([btn, mode]) => {
    if (!btn) return;
    btn.classList.toggle("active", m === mode);
    btn.setAttribute("aria-pressed", m === mode ? "true" : "false");
  });
}

// 色系切換（抽屜、profile 同步、任何地方改 data-palette）時，檢視可能要在書架與卡片之間換
if (!window._shelfPaletteObserver && typeof MutationObserver !== "undefined") {
  window._shelfPaletteObserver = new MutationObserver(() => {
    const container = document.getElementById("bookmarkContainer");
    if (!container) return;
    syncViewToggleButtons();
    applyViewModeClasses();
    syncMastheadScroll();
    requestAnimationFrame(syncCatalogMarker);
    if (container._renderedView !== getEffectiveViewMode()) renderBookmarks(true);
  });
  window._shelfPaletteObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-palette"] });
}

// 字串雜湊：讓同一本書每次的高度、寬度、色調都固定
function shelfHash(str) {
  let h = 2166136261;
  const s = String(str || "");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function shelfCallNumber(item) {
  const cat = getBookmarkCategory(item);
  const code = (shelfHash(item.id) % 90) + 10;
  const initial = (String(item.title || "").trim().charAt(0) || "#").toUpperCase();
  return `${SHELF_CALL_NUMBERS[cat] || "000"} / ${initial}${code}`;
}

function shelfHostname(url) {
  try {
    return new URL(url).hostname;
  } catch (e) {
    return url || "";
  }
}

function shelfFormatDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "—";
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
}

function shelfReducedMotion() {
  return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}

function shelfIsSheet() {
  return !!(window.matchMedia && window.matchMedia(SHELF_SHEET_MQ).matches);
}

function renderShelfBook(item, rovingId) {
  const cat = getBookmarkCategory(item);
  const meta = BOOKMARK_CATEGORY_META[cat];
  const h = shelfHash(item.id || item.title);
  const hr = (0.78 + (h % 23) / 100).toFixed(2); // 高度比例 0.78～1.00
  const wr = (0.8 + ((h >>> 7) % 21) / 100).toFixed(2); // 寬度比例 0.80～1.00
  const tone = (h >>> 13) % 3;
  const title = item.title && String(item.title).trim() ? item.title : "（未命名）";
  const isOpen = !state.isBatchMode && state.shelfOpenId === item.id;
  const isSel = state.isBatchMode && state.selectedBookmarkIds.has(item.id);
  const label = `${title}（${meta.label}${item.pinned ? "，已置頂" : ""}）`;
  const stateAttr = state.isBatchMode
    ? `aria-pressed="${isSel ? "true" : "false"}"`
    : `aria-expanded="${isOpen ? "true" : "false"}" aria-controls="readingDesk"`;
  return `<button type="button" class="shelf-book${isOpen ? " is-open" : ""}${isSel ? " is-selected" : ""}" data-id="${escapeHtml(item.id)}" data-cat="${cat}" data-tone="${tone}" data-style="--hr:${hr};--wr:${wr}" tabindex="${item.id === rovingId ? 0 : -1}" aria-label="${escapeHtml(label)}" ${stateAttr}>${
    item.pinned ? '<span class="shelf-book-ribbon" aria-hidden="true"></span>' : ""
  }<span class="shelf-book-title" aria-hidden="true">${escapeHtml(title)}</span><span class="shelf-book-label" aria-hidden="true"><i class="bi ${meta.icon}"></i></span>${
    state.isBatchMode ? '<span class="shelf-book-check" aria-hidden="true"><i class="bi bi-check-lg"></i></span>' : ""
  }</button>`;
}

// 畫書架；items 已經過篩選與排序（置頂在前），這裡只依分類分組、組內保持原順序
function renderShelf(container, items, skipAnimation) {
  const layout = document.getElementById("shelfLayout");
  if (layout) layout.classList.remove("is-empty");

  const groups = new Map(SHELF_CATEGORY_ORDER.map((c) => [c, []]));
  items.forEach((it) => {
    const c = getBookmarkCategory(it);
    (groups.get(c) || groups.get("other")).push(it);
  });

  if (state.shelfOpenId && !items.some((it) => it.id === state.shelfOpenId)) state.shelfOpenId = null;
  if (state.deskKeepId && !items.some((it) => it.id === state.deskKeepId)) state.deskKeepId = null;

  // 重畫會換掉所有書本：記下焦點所在的書／閱覽檯按鈕，畫完再放回去
  const active = document.activeElement;
  const focusBook = active && active.closest ? active.closest("#bookmarkContainer .shelf-book") : null;
  const focusId = focusBook ? focusBook.dataset.id : null;
  const prevRoving = container.querySelector('.shelf-book[tabindex="0"]');
  const ids = new Set(items.map((it) => it.id));
  let rovingId = focusId || state.shelfOpenId || (prevRoving && prevRoving.dataset.id);
  if (!rovingId || !ids.has(rovingId)) rovingId = items[0].id;

  let html = `<div class="shelf-case"><div class="shelf-case-head"><span class="shelf-plate">館藏書架</span><span class="shelf-case-count">顯示 ${items.length} / ${state.bookmarks.length} 冊</span></div><div class="shelf-books">`;
  groups.forEach((list, cat) => {
    if (!list.length) return;
    const meta = BOOKMARK_CATEGORY_META[cat];
    html += `<div class="shelf-group" role="group" aria-label="${escapeHtml(meta.label)}，${list.length} 冊"><div class="shelf-lead"><div class="shelf-divider" data-cat="${cat}" aria-hidden="true"><span class="shelf-divider-code">${SHELF_CALL_NUMBERS[cat]}</span><span class="shelf-divider-name">${escapeHtml(meta.label)}</span><span class="shelf-divider-count">${list.length}</span></div>${renderShelfBook(list[0], rovingId)}</div>`;
    list.slice(1).forEach((it, i) => {
      // 第 27 項：置頂的書排最前面，和一般的書之間放一個書擋，看得出是兩組
      if (state.sortMode === "pinned" && list[i].pinned && !it.pinned) html += '<span class="shelf-pin-sep" role="separator" aria-label="以上為置頂" title="以上為置頂"><i class="bi bi-pin-angle-fill" aria-hidden="true"></i></span>';
      html += renderShelfBook(it, rovingId);
    });
    html += "</div>";
  });
  // 最後一層剩下的空位：平放的書堆（空位夠寬時再加一盆小植物），不讓層板空蕩蕩
  html += '<div class="shelf-filler" aria-hidden="true"><span class="shelf-stack"><i></i><i></i><i></i></span><span class="shelf-plant"></span></div>';
  html += '</div><div class="shelf-tip" role="tooltip" hidden></div></div>';
  container.innerHTML = html;
  bindShelfEvents(container);

  if (focusId) {
    const again = container.querySelector(`.shelf-book[data-id="${CSS.escape(focusId)}"]`);
    if (again) again.focus({ preventScroll: true });
  }

  const deskId = state.shelfOpenId || state.deskKeepId;
  renderReadingDesk(deskId ? items.find((it) => it.id === deskId) || null : null, { keepFocus: true });

  const prevIds = container._renderedIds;
  const viewChanged = container._renderedView !== "shelf";
  container._renderedIds = ids;
  container._renderedView = "shelf";

  const revealEls = Array.from(container.querySelectorAll(".shelf-divider, .shelf-book"));
  revealBookmarkCols(revealEls);

  if (!skipAnimation && typeof gsap !== "undefined" && !shelfReducedMotion()) {
    const fresh = Array.from(container.querySelectorAll(".shelf-book")).filter(
      (el) => !prevIds || viewChanged || !prevIds.has(el.dataset.id),
    );
    if (fresh.length > 0) {
      // 新上架的書從層板下方滑上來
      gsap.fromTo(
        fresh,
        { y: 14, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.3,
          stagger: Math.min(0.015, 0.35 / fresh.length),
          ease: "power2.out",
          clearProps: "transform,opacity",
        },
      );
    }
  }
}

// 書架的事件都掛在容器上（事件委派），容器重畫內容不必重綁；SPA 換頁後是新容器，用旗標判斷
function bindShelfEvents(container) {
  if (container._shelfBound) return;
  container._shelfBound = true;

  container.addEventListener("click", (e) => {
    const book = e.target.closest(".shelf-book");
    if (!book || !container.contains(book)) return;
    const id = book.dataset.id;
    if (state.isBatchMode) {
      toggleSelectBookmark(id);
      return;
    }
    openShelfBook(id);
  });

  // 方向鍵在書本之間移動（roving tabindex：整排書只佔一個 Tab 停駐點）
  container.addEventListener("keydown", (e) => {
    const book = e.target.closest(".shelf-book");
    if (!book) return;
    const books = Array.from(container.querySelectorAll(".shelf-book"));
    const i = books.indexOf(book);
    let next = -1;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = Math.min(books.length - 1, i + 1);
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = Math.max(0, i - 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = books.length - 1;
    if (next < 0) return;
    e.preventDefault();
    books.forEach((b) => (b.tabIndex = -1));
    books[next].tabIndex = 0;
    books[next].focus();
  });

  const showTip = (book) => {
    const tip = container.querySelector(".shelf-tip");
    const box = container.querySelector(".shelf-case");
    const item = state.bookmarks.find((b) => b.id === book.dataset.id);
    if (!tip || !box || !item) return;
    tip.textContent = item.title || "（未命名）";
    tip.hidden = false;
    const r = book.getBoundingClientRect();
    const c = box.getBoundingClientRect();
    const half = tip.offsetWidth / 2;
    let left = r.left - c.left + r.width / 2;
    left = Math.max(half + 6, Math.min(c.width - half - 6, left));
    tip.style.left = `${left}px`;
    tip.style.top = `${r.top - c.top - 8}px`;
  };
  const hideTip = () => {
    const tip = container.querySelector(".shelf-tip");
    if (tip) tip.hidden = true;
  };
  container.addEventListener("pointerover", (e) => {
    const book = e.target.closest(".shelf-book");
    if (book && e.pointerType !== "touch") showTip(book);
  });
  container.addEventListener("pointerout", (e) => {
    const book = e.target.closest(".shelf-book");
    if (book && !book.contains(e.relatedTarget)) hideTip();
  });
  container.addEventListener("focusin", (e) => {
    const book = e.target.closest(".shelf-book");
    if (book && book.matches(":focus-visible")) showTip(book);
  });
  container.addEventListener("focusout", hideTip);
}

function buildShelfBookHelpers(item) {
  const cat = getBookmarkCategory(item);
  const meta = BOOKMARK_CATEGORY_META[cat];
  let catLabel = meta.label;
  if (cat === "anime") {
    const tags = Array.isArray(item.tags) ? item.tags.join(" ") : item.tags || "";
    if (/新番/i.test(tags)) catLabel = "動畫新番";
  }
  return {
    catLabel,
    badgeClass: meta.badge,
    catIcon: meta.icon,
    callNumber: shelfCallNumber(item),
    hostname: shelfHostname(item.url),
    isNote: cat === "note",
    createdText: shelfFormatDate(item.createdAt),
    visitedText: shelfFormatDate(item.lastVisited),
    actionsHtml: buildBookmarkActionsHtml(item, { inBook: true })
  };
}

// 卡片／清單檢視（含「極簡」色系）沒有書架：按卡片上的書本按鈕，打開跟書架同一套的 3D／2D 書頁（摘要、AI 摘要都在裡面）
window.openBookmarkBook = function (id, el) {
  const item = state.bookmarks.find((b) => b.id === id);
  if (!item) return;
  if (getEffectiveViewMode() === "shelf") return openShelfBook(id);
  if (!(window.ThreeBook && typeof window.ThreeBook.open === "function")) return;
  state.gridBookId = id;
  const origin = (el && el.closest(".bookmark-card, .card, .list-group-item")) || el || null;
  window.ThreeBook.open(item, origin, buildShelfBookHelpers(item));
};

// 抽出一本書：書脊標成「已抽出」、同步右側閱覽檯，並透過 3C ThreeBook 播抽書開書（或 2D 備援）
function openShelfBook(id) {
  const item = state.bookmarks.find((b) => b.id === id);
  if (!item) return;
  state.shelfOpenId = id;
  let originEl = null;
  document.querySelectorAll("#bookmarkContainer .shelf-book").forEach((b) => {
    const on = b.dataset.id === id;
    if (on) originEl = b;
    b.classList.toggle("is-open", on);
    b.setAttribute("aria-expanded", on ? "true" : "false");
    b.tabIndex = on ? 0 : -1;
  });
  renderReadingDesk(item);
  const status = document.getElementById("readingDeskStatus");
  if (status) status.textContent = `閱覽檯：${item.title || "（未命名）"}`;

  const hasThreeBook = !!(window.ThreeBook && typeof window.ThreeBook.open === "function");
  if (hasThreeBook) {
    window.ThreeBook.open(item, originEl, buildShelfBookHelpers(item));
  }

  const desk = document.getElementById("readingDesk");
  if (!desk) return;
  const sheet = shelfIsSheet();
  // 手機寬度有 ThreeBook 時改由全螢幕書頁呈現，不重複彈底部抽屜（Q20）
  if (!sheet || !hasThreeBook) {
    desk.classList.add("is-open");
    const body = document.getElementById("readingDeskBody");
    if (body && typeof gsap !== "undefined" && !shelfReducedMotion()) {
      gsap.fromTo(body, { opacity: 0, x: sheet ? 0 : 10, y: sheet ? 10 : 0 }, { opacity: 1, x: 0, y: 0, duration: 0.25, ease: "power2.out", clearProps: "transform,opacity" });
    }
    if (sheet) {
      const title = document.getElementById("readingDeskTitle");
      if (title) title.focus({ preventScroll: true });
    }
  }
}

window.closeReadingDesk = function (opts) {
  const fromThreeBook = !!(opts && opts.fromThreeBook);
  if (!fromThreeBook && window.ThreeBook && window.ThreeBook.isOpen()) {
    window.ThreeBook.close({ skipDeskReset: true });
  }
  const desk = document.getElementById("readingDesk");
  const openId = state.shelfOpenId;
  state.shelfOpenId = null;
  // 第 26 項：桌機上是關掉 3D 書頁（不是按閱覽檯的 ×）時，閱覽檯繼續放著這本，使用者才看得到它的摘要；
  // 手機的閱覽檯是底部抽屜，關書就一起收起來。按閱覽檯的 × 才回到「隨機推薦一本」。
  const keepItem = fromThreeBook && openId && !shelfIsSheet() ? state.bookmarks.find((b) => b.id === openId) : null;
  state.deskKeepId = keepItem ? openId : null;
  if (desk) desk.classList.remove("is-open");
  document.querySelectorAll("#bookmarkContainer .shelf-book.is-open").forEach((b) => {
    b.classList.remove("is-open");
    b.setAttribute("aria-expanded", "false");
  });
  renderReadingDesk(keepItem || null);
  const status = document.getElementById("readingDeskStatus");
  if (status) status.textContent = keepItem ? `已闔上書，閱覽檯保留：${keepItem.title || "（未命名）"}` : "已收起閱覽檯";
  if (openId && !fromThreeBook) {
    const book = document.querySelector(`#bookmarkContainer .shelf-book[data-id="${CSS.escape(openId)}"]`);
    if (book) book.focus({ preventScroll: true });
  }
};

// 階段 7C：從 AI 館員對話窗點擊書籤引用 [#N] 時，跳到該書籤並放上閱覽檯
window.openBookmarkFromMascot = async function (id) {
  const targetId = String(id || "").trim();
  if (!targetId) return;
  if (!document.getElementById("bookmarkContainer")) {
    if (typeof seamlessNavigateTo === "function") {
      await seamlessNavigateTo("index.html");
    } else {
      window.location.href = `index.html?openBook=${encodeURIComponent(targetId)}`;
      return;
    }
  }
  const item = state.bookmarks.find((b) => b && b.id === targetId);
  if (!item) {
    if (typeof showToast === "function") showToast("找不到該書籤，可能尚未同步", "bi-info-circle text-info");
    return;
  }
  if (document.getElementById("readingDesk")) {
    openShelfBook(targetId);
    const desk = document.getElementById("readingDesk");
    if (desk && typeof desk.scrollIntoView === "function") {
      desk.scrollIntoView({ behavior: shelfReducedMotion() ? "auto" : "smooth", block: "nearest" });
    }
  } else {
    const card = document.querySelector(`[data-id="${CSS.escape(targetId)}"]`);
    if (card && typeof card.scrollIntoView === "function") {
      card.scrollIntoView({ behavior: shelfReducedMotion() ? "auto" : "smooth", block: "center" });
    }
  }
};

// 若從 learn.html 帶著 ?openBook=<id> 跳回主頁，待書籤載入完成後自動開啟該書籤
(function consumeMascotOpenBookParam() {
  try {
    const params = new URLSearchParams(window.location.search);
    const openId = params.get("openBook");
    if (!openId) return;
    params.delete("openBook");
    const nextSearch = params.toString();
    history.replaceState(history.state, "", window.location.pathname + (nextSearch ? "?" + nextSearch : "") + window.location.hash);
    let tries = 0;
    const timer = setInterval(() => {
      tries++;
      if (state.bookmarks && state.bookmarks.some((b) => b && b.id === openId)) {
        clearInterval(timer);
        window.openBookmarkFromMascot(openId);
      } else if (tries >= 25) {
        clearInterval(timer);
      }
    }, 200);
  } catch (_) {}
})();

// Esc 收起底部抽屜式的閱覽檯（有對話框開著時交給對話框處理）
if (!window._shelfEscBound) {
  window._shelfEscBound = true;
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const desk = document.getElementById("readingDesk");
    if (!desk || !desk.classList.contains("is-open") || !shelfIsSheet()) return;
    if (document.querySelector(".modal.show, .offcanvas.show")) return;
    window.closeReadingDesk();
  });
}

// 閱覽檯內容：完整標題、封面、索書號、網域、備註、點擊數、日期、標籤，以及與卡片相同的所有操作按鈕
function renderReadingDesk(item, { keepFocus = false } = {}) {
  const body = document.getElementById("readingDeskBody");
  const desk = document.getElementById("readingDesk");
  if (!body || !desk) return;

  // 重畫前記下閱覽檯裡有焦點的按鈕（例如按了置頂），畫完放回同一個按鈕
  let focusKey = null;
  const active = document.activeElement;
  if (keepFocus && active && body.contains(active)) {
    if (active.id) {
      focusKey = `#${CSS.escape(active.id)}`;
    } else if (active.hasAttribute("data-on-click")) {
      const act = active.getAttribute("data-on-click");
      const args = active.getAttribute("data-args");
      focusKey = args != null
        ? `[data-on-click="${CSS.escape(act)}"][data-args="${CSS.escape(args)}"]`
        : `[data-on-click="${CSS.escape(act)}"]`;
    }
  }

  if (!item) {
    desk.classList.remove("has-book", "is-open");
    body.innerHTML = `
      <div class="desk-empty">
        <div class="desk-empty-icon" aria-hidden="true"><i class="bi bi-book"></i></div>
        <p class="desk-empty-title">閱覽檯空著</p>
        <p class="desk-empty-hint">點一下書脊，或用 Tab 移到書架、方向鍵挑書、Enter 抽出來看。</p>
      </div>
      <div class="desk-recent" id="deskRecent"></div>`;
    // 階段 6 第 18 項：沒選書時改顯示「隨機推薦一本」（原本的「最近閱覽」和主頁「繼續閱讀」重複）；
    // js/reading-desk.js 提供，館藏是空的回傳 false，維持原本的空提示
    const recentEl = document.getElementById("deskRecent");
    const RD = window.ReadingDesk;
    const hasRecent = !!(RD && recentEl && (RD.renderPick ? RD.renderPick(recentEl) : RD.renderRecent(recentEl)));
    desk.classList.toggle("has-recent", hasRecent);
    window.dispatchEvent(new CustomEvent("weblibrary:desk-book-changed", { detail: null }));
    return;
  }

  desk.classList.add("has-book");
  desk.classList.remove("has-recent");
  const cat = getBookmarkCategory(item);
  const meta = BOOKMARK_CATEGORY_META[cat];
  let catLabel = meta.label;
  if (cat === "anime") {
    const tags = Array.isArray(item.tags) ? item.tags.join(" ") : item.tags || "";
    if (/新番/i.test(tags)) catLabel = "動畫新番";
  }
  const hostname = shelfHostname(item.url);
  const faviconUrl = escapeHtml(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=32`);
  const fallbackCover = "https://images.unsplash.com/photo-1526374965328-7f61d4dc18c5?auto=format&fit=crop&w=700&q=80";
  const coverSrc = item.cover && item.cover.trim() !== "" ? item.cover : fallbackCover;
  const isNote = cat === "note";
  const tagsHtml = (item.tags || []).map((t) => `<span class="tag-badge">#${escapeHtml(t)}</span>`).join("");

  body.innerHTML = `
    <div class="desk-head">
      <span class="desk-kicker">閱覽檯 · 索書號 ${escapeHtml(shelfCallNumber(item))}</span>
      <button type="button" class="btn-close desk-close" aria-label="收起閱覽檯，改回隨機推薦" title="收起，改回隨機推薦" data-on-click="closeReadingDesk"></button>
    </div>
    <button type="button" class="desk-cover" ${WLActions.attrs("click", "openImagePreview", [coverSrc, item.title])} aria-label="放大預覽封面">
      <img src="${escapeHtml(coverSrc)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-fallback-src="${escapeHtml(fallbackCover)}">
    </button>
    <div class="desk-badges">
      <span class="desk-cat ${meta.badge}"><i class="bi ${meta.icon} me-1"></i>${escapeHtml(catLabel)}</span>
      ${item.pinned ? '<span class="desk-pin"><i class="bi bi-pin-angle-fill"></i> 置頂</span>' : ""}
    </div>
    <h3 class="desk-title" id="readingDeskTitle" tabindex="-1">${escapeHtml(item.title || "（未命名）")}</h3>
    <div class="desk-site">
      <img src="${faviconUrl}" alt="" data-fallback-hide>
      <span>${escapeHtml(hostname)}</span>
    </div>
    <p class="desk-desc${isNote ? " note-desc-text" : ""}">${escapeHtml(item.desc || (isNote ? "（空白筆記）" : "暫無備註資訊。"))}</p>
    <dl class="desk-stats">
      <div><dt>點擊次數</dt><dd>${Number(item.clicks) || 0}</dd></div>
      <div><dt>入館日期</dt><dd>${shelfFormatDate(item.createdAt)}</dd></div>
      <div><dt>上次閱覽</dt><dd>${shelfFormatDate(item.lastVisited)}</dd></div>
    </dl>
    ${tagsHtml ? `<div class="desk-tags card-tags">${tagsHtml}</div>` : ""}
    <section class="desk-summary" id="deskSummary" data-bookmark-id="${escapeHtml(item.id)}" aria-label="內容摘要"></section>
    <div class="desk-actions card-actions-footer">
      ${buildBookmarkActionsHtml(item, { inBook: true })}
    </div>`;

  // 階段 3B：摘要區塊（agy 的 js/reading-desk.js 畫非 AI 摘要並留出 AI 插槽；沒載入時自己放插槽，AI 按鈕照常可用）
  const summaryEl = document.getElementById("deskSummary");
  if (summaryEl) {
    if (window.ReadingDesk && typeof window.ReadingDesk.renderSummary === "function") {
      window.ReadingDesk.renderSummary(summaryEl, item);
    } else if (window.AiSummary) {
      const slot = document.createElement("div");
      slot.className = "desk-ai-slot";
      summaryEl.appendChild(slot);
      window.AiSummary.mount(slot, item);
    }
  }
  // 階段 3C：若 3D／2D 開書面板正在開著同一本書，同步更新其操作按鈕與狀態
  if (window.ThreeBook && window.ThreeBook.isOpen()) {
    window.ThreeBook.refresh(item, buildShelfBookHelpers(item));
  }
  // 階段 7C：通知 2D 桌寵閱覽檯已切換書籤（提供「問這一本」選項）
  window.dispatchEvent(new CustomEvent("weblibrary:desk-book-changed", {
    detail: { id: item.id, title: item.title || "" }
  }));

  if (focusKey) {
    const again = body.querySelector(focusKey);
    if (again) again.focus({ preventScroll: true });
  }
}

// ==========================================
// 主頁上半部（館門檐板、館藏告示牌、目錄索引）的動態效果，只在 oak / walnut / birch
// ==========================================
// - 檐板：往下捲超過 80px 加 .is-compact 收成細條（捲回 20px 內才放大）；同時把導覽列高度寫進 --mh-nav-h，給側欄與閱覽檯的 sticky top 用。
// - 告示牌標題「館藏總覽」：第一次畫主頁時逐字從下方浮出（減少動態時不播）。
// - 目錄索引：目前分類左邊的強調色指標，分類改變時用 GSAP 滑過去。
// 由 renderBookmarks() 呼叫，SPA 換頁回主頁、重設篩選等情況都會經過這裡。
function mastheadActive() {
  return isShelfPalette();
}

function syncMastheadScroll() {
  const nav = document.querySelector(".navbar");
  if (!nav) return;
  // 收細會讓導覽列變矮、捲動位置跟著被瀏覽器往回調；收和放用不同門檻(80／20px)，避免在門檻上來回抖動
  const y = window.scrollY;
  const compact = nav.classList.contains("is-compact") ? y > 20 : y > 80;
  nav.classList.toggle("is-compact", mastheadActive() && compact);
  document.documentElement.style.setProperty("--mh-nav-h", `${Math.round(nav.getBoundingClientRect().height)}px`);
}

function revealMastheadTitle() {
  const box = document.querySelector(".masthead-title");
  if (!box || box._revealed) return;
  box._revealed = true;
  if (!mastheadActive() || typeof gsap === "undefined" || shelfReducedMotion()) return;
  gsap.from(box.querySelectorAll(".mh-ch"), { yPercent: 110, opacity: 0, duration: 0.7, ease: "power3.out", stagger: 0.06, delay: 0.1, clearProps: "transform,opacity" });
  gsap.from(box.querySelector(".masthead-kicker"), { opacity: 0, y: 6, duration: 0.5, delay: 0.05, clearProps: "transform,opacity" });
}

function syncCatalogMarker() {
  const nav = document.getElementById("categoryNav");
  const marker = nav && nav.querySelector(".catalog-marker");
  const link = nav && nav.querySelector(".nav-link.active");
  if (!marker || !link || getComputedStyle(marker).display === "none" || typeof gsap === "undefined") return;
  const props = { y: link.getBoundingClientRect().top - nav.getBoundingClientRect().top, height: link.offsetHeight };
  const cat = link.getAttribute("data-category");
  const changed = marker._cat !== undefined && marker._cat !== cat;
  marker._cat = cat;
  if (changed && !shelfReducedMotion()) gsap.to(marker, { ...props, duration: 0.35, ease: "power3.out", overwrite: true });
  else gsap.set(marker, props);
}

if (!window._mastheadBound) {
  window._mastheadBound = true;
  let mhTicking = false;
  window.addEventListener("scroll", () => {
    if (mhTicking) return;
    mhTicking = true;
    requestAnimationFrame(() => {
      mhTicking = false;
      syncMastheadScroll();
    });
  }, { passive: true });
  window.addEventListener("resize", () => {
    syncMastheadScroll();
    syncCatalogMarker();
  });
  // 襯線字型載入後分類列高度會變，指標重新對齊一次
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => syncCatalogMarker());
}

// 收藏卡片生成渲染
// （首頁最核心的畫面函式）
// 做法：取得篩選排序後的書籤 -> 清空容器 -> 每筆書籤組出一張卡片的 HTML 字串（template literal）-> 塞進容器。
// skipAnimation：true 時不播進場動畫。沒有資料時改顯示「空狀態」提示。
// 重要：所有來自使用者的文字都先用 escapeHtml() 處理再放進 HTML，防止 XSS。
function renderBookmarks(skipAnimation = false) {
  if (window.ContinueReading) window.ContinueReading.renderSoon(); // 階段 1：繼續閱讀卡片跟著更新
  if (window.ThreeTower) window.ThreeTower.refresh(state.bookmarks); // 階段 3C：積讀書塔入口與已開啟面板同步更新
  // 自動連動更新頂部統計計數與分類標籤數字，杜絕統計歸零
  if (typeof updateStats === "function") updateStats();
  applyViewModeClasses();
  syncMastheadScroll();
  syncCatalogMarker();
  revealMastheadTitle();

  const container = document.getElementById("bookmarkContainer");
  const emptyState = document.getElementById("emptyState");
  const items = getFilteredAndSortedBookmarks();
  container.innerHTML = "";

  if (items.length === 0) {
    emptyState.classList.remove("d-none");
    const descEl = document.getElementById("emptyStateDescription");
    const resetBtn = document.getElementById("resetFiltersBtn");

    const hasFilters =
      (state.searchQuery && state.searchQuery.trim() !== "") ||
      state.activeCategory !== "all" ||
      state.activeTag !== "all";

    if (descEl) {
      if (state.searchQuery && state.searchQuery.trim() !== "") {
        descEl.innerHTML = `目前搜尋關鍵字：<span class="badge bg-secondary">"${escapeHtml(state.searchQuery)}"</span>，未找到相符作品。`;
      } else if (state.activeCategory !== "all" || state.activeTag !== "all") {
        descEl.textContent =
          "目前分類或標籤下暫無作品，點擊下方按鈕可清除篩選恢復全部作品。";
      } else {
        descEl.textContent =
          "嘗試更換搜尋關鍵字、標籤分類，或者點擊上方按鈕新增第一篇收藏！";
      }
    }

    if (resetBtn) {
      if (hasFilters) resetBtn.classList.remove("d-none");
      else resetBtn.classList.add("d-none");
    }

    container._renderedIds = new Set();
    container._renderedView = getEffectiveViewMode();
    const shelfLayout = document.getElementById("shelfLayout");
    if (shelfLayout) shelfLayout.classList.add("is-empty");
    if (state.shelfOpenId || state.deskKeepId) renderReadingDesk(null);
    state.shelfOpenId = null;
    state.deskKeepId = null;
    revealBookmarkCols([]); // 清掉舊卡片的捲動觸發器
    return;
  }

  emptyState.classList.add("d-none");

  // 書架檢視另外畫（只在 oak / walnut / birch）
  if (getEffectiveViewMode() === "shelf") {
    renderShelf(container, items, skipAnimation);
    return;
  }
  const shelfLayoutEl = document.getElementById("shelfLayout");
  if (shelfLayoutEl) shelfLayoutEl.classList.remove("is-empty");
  const isList = getEffectiveViewMode() === "list";

  const colClass = isList
    ? "col-12 bookmark-col"
    : "col-12 col-md-6 col-xl-4 bookmark-col";

  items.forEach((item, idx) => {
    // 第 27 項：置頂和一般書籤之間加一條分隔（只在「置頂優先」排序時置頂才排最前面）
    if (state.sortMode === "pinned" && idx > 0 && items[idx - 1].pinned && !item.pinned) {
      const sep = document.createElement("div");
      sep.className = "col-12 bookmark-pin-sep";
      sep.setAttribute("role", "separator");
      sep.innerHTML = '<span><i class="bi bi-pin-angle-fill" aria-hidden="true"></i> 以上為置頂</span>';
      container.appendChild(sep);
    }
    const col = document.createElement("div");
    col.className = colClass;

    // 分類徽章與圖示設定
    const itemCat = getBookmarkCategory(item);
    const catMeta = BOOKMARK_CATEGORY_META[itemCat];
    const catBadgeClass = catMeta.badge;
    let catLabel = catMeta.label;
    const catIcon = catMeta.icon;

    if (itemCat === "anime") {
      const tags = Array.isArray(item.tags)
        ? item.tags.join(" ")
        : item.tags || "";

      if (/新番/i.test(tags)) catLabel = "動畫新番";
    }

    // 解析網域名稱與 Favicon
    let hostname = "";

    try {
      hostname = new URL(item.url).hostname;
    } catch (e) {
      hostname = item.url;
    }

    // 網站小圖示直接用 Google 的 favicon 服務，依網域取得，不用自己存圖
    const faviconUrl = escapeHtml(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=32`);

    // 標籤 HTML
    const tagsHtml = (item.tags || [])
      .map((t) => `<span class="tag-badge">#${escapeHtml(t)}</span>`)
      .join("");

    // 預設封面圖備援
    const fallbackCover =
      "https://images.unsplash.com/photo-1526374965328-7f61d4dc18c5?auto=format&fit=crop&w=700&q=80";

    const coverSrc =
      item.cover && item.cover.trim() !== "" ? item.cover : fallbackCover;
    const isNote = itemCat === "note";

    // 批量選取狀態
    const isSelected = state.selectedBookmarkIds.has(item.id);

    const batchSelectedClass =
      state.isBatchMode && isSelected ? "batch-selected" : "";

    const checkboxHtml = state.isBatchMode
      ? `
            <div class="bookmark-batch-checkbox position-absolute top-0 start-0 m-2" data-on-click-stop>
                <input class="form-check-input shadow" type="checkbox" id="check_${item.id}" ${isSelected ? "checked" : ""} ${WLActions.attrs("change", "toggleSelectBookmark", [item.id, "$checked"])}>
            </div>
        `
      : "";

    const cardClickAttr = state.isBatchMode
      ? WLActions.attrs("click", "toggleSelectBookmark", [item.id])
      : "";
    const cardCursorClass = state.isBatchMode ? "wl-cursor-pointer" : "";

    // 批量模式下封面不開大圖：不綁點擊，讓點擊冒泡到卡片 = 勾選這張
    const coverClickAttr = state.isBatchMode
      ? ""
      : WLActions.attrs("click", "openImagePreview", [coverSrc, item.title], { stop: true });

    // 下面是一張卡片的完整 HTML 模板。按鈕透過 data-on-click（由 js/csp-actions.js 統一派發）呼叫對應函式
    // （jumpToBookmark、editBookmark、deleteBookmark 等，定義在後面的「使用者互動事件」區塊）。
    // 「Kazumi 播放 / 播放 / 漫畫 / 小說 / 狀態同步」按鈕會依分類與標籤條件才顯示。
    col.innerHTML = `
            <div class="card bookmark-card spotlight-card border-glow shadow-sm h-100 position-relative ${batchSelectedClass} ${cardCursorClass}" ${cardClickAttr}>
                ${checkboxHtml}
                <!-- 封面圖區域 (點擊放大查看大圖) -->
                <div class="card-cover-wrapper" ${coverClickAttr}>
                    <img src="${escapeHtml(coverSrc)}" class="card-cover-img" alt="${escapeHtml(item.title)}" loading="lazy" referrerpolicy="no-referrer" data-fallback-src="${escapeHtml(fallbackCover)}">
                    ${state.isBatchMode ? "" : `<div class="cover-zoom-badge" title="點擊放大預覽圖片"><i class="bi bi-arrows-fullscreen"></i></div>`}
                    ${item.pinned ? `<div class="pin-badge"><i class="bi bi-pin-angle-fill"></i> 置頂</div>` : ""}
                    <div class="category-floating-badge ${catBadgeClass}">
                        <i class="bi ${catIcon} me-1"></i>${catLabel}
                    </div>
                </div>
                <!-- 卡片主要內容 -->
                <div class="card-content-body">
                    <!-- 網站來源 Meta -->
                    <div class="card-site-meta">
                        <img src="${faviconUrl}" class="site-favicon" alt="icon" data-fallback-hide>
                        <span>${escapeHtml(hostname)}</span>
                        <span class="ms-auto click-counter-badge" title="累計跳轉次數">
                            <i class="bi bi-cursor-fill text-primary"></i> ${Number(item.clicks) || 0} 次點擊
                        </span>
                    </div>
                    <!-- 標題 -->
                    <h6 class="card-title-text" title="${escapeHtml(item.title)}">
                        ${escapeHtml(item.title)}
                    </h6>
                    <!-- 描述備註 -->
                    <p class="card-desc-text${isNote ? " note-desc-text" : ""}">${escapeHtml(item.desc || (isNote ? "（空白筆記）" : "暫無備註資訊。"))}</p>
                    <!-- 標籤列表 -->
                    <div class="card-tags">
                        ${tagsHtml}
                    </div>
                    <!-- 底部操作列 -->
                    <div class="card-actions-footer" data-on-click-stop>
                        ${buildBookmarkActionsHtml(item)}
                    </div>
                </div>
            </div>
        `;

    container.appendChild(col);
  });

  // 進場動畫只給「這次新出現」的卡片 (首次載入、切換分類/搜尋後新符合的卡片)。
  // 點擊次數、置頂、批量勾選、狀態變更等原地重繪不再整片重播，避免閃爍。
  const prevIds = container._renderedIds;
  const viewChanged = container._renderedView !== getEffectiveViewMode();
  container._renderedIds = new Set(items.map((it) => it.id));
  container._renderedView = getEffectiveViewMode();

  // 卡片檢視開著的書頁（openBookmarkBook）：資料變了（置頂、AI 摘要完成…）就同步更新書頁
  if (state.gridBookId && window.ThreeBook && window.ThreeBook.isOpen()) {
    const openItem = state.bookmarks.find((b) => b.id === state.gridBookId);
    if (openItem) window.ThreeBook.refresh(openItem, buildShelfBookHelpers(openItem));
  }

  // 雙向捲動進場（js/scroll-reveal.js）：每次重繪都是全新的卡片，舊觸發器整批清掉再替新卡片建立；
  // 畫面內的卡片直接顯示不重播，畫面外的等捲到再進場
  revealBookmarkCols(Array.from(container.children));

  if (!skipAnimation && typeof gsap !== "undefined") {
    const cols = container.children;
    const freshCards = items
      .map((it, i) =>
        !prevIds || viewChanged || !prevIds.has(it.id)
          ? cols[i] && cols[i].querySelector(".bookmark-card")
          : null,
      )
      .filter(Boolean);

    if (freshCards.length > 0) {
      const isList = getEffectiveViewMode() === "list";
      gsap.fromTo(
        freshCards,
        isList ? { x: -8, opacity: 0 } : { y: 8, opacity: 0 },
        {
          x: 0,
          y: 0,
          opacity: 1,
          duration: 0.25,
          // 總錯開時間上限 0.3s，卡片再多也不會拖長
          stagger: Math.min(0.02, 0.3 / freshCards.length),
          ease: "power2.out",
          clearProps: "transform,opacity",
        },
      );
    }
  }
}

// ==========================================
// 圖片大圖檢視器 (Lightbox Image Preview)
// ==========================================

// 開啟封面大圖預覽：把圖片網址與標題填進 #imagePreviewModal，用 Bootstrap Modal 顯示，並用 GSAP 做淡入縮放。
// 由卡片封面的 onclick 呼叫。
window.openImagePreview = function (imgSrc, title = "圖片預覽") {
  if (!imgSrc) return;

  const modalEl = document.getElementById("imagePreviewModal");

  if (!modalEl) return;

  const imgEl = document.getElementById("imagePreviewImg");

  const titleEl = document.getElementById("imagePreviewTitle");

  const openTabBtn = document.getElementById("imagePreviewOpenTabBtn");

  if (imgEl) imgEl.src = imgSrc;

  if (titleEl) titleEl.textContent = title || "圖片預覽";

  if (openTabBtn) openTabBtn.href = imgSrc;

  const modal = bootstrap.Modal.getOrCreateInstance(modalEl);

  modal.show();

  if (typeof gsap !== "undefined") {
    gsap.fromTo(
      "#imagePreviewImg",
      { scale: 0.98, opacity: 0 },
      { scale: 1, opacity: 1, duration: 0.2, ease: "power2.out" },
    );
  }
};

// ==========================================
// 5. 使用者互動事件 (Actions & Events)
// ==========================================

// 綁定首頁所有按鈕／輸入框的事件（分類、搜尋、排序、視圖切換、新增書籤表單、批次操作等）。
// 在 initApp 與「無縫換頁切回首頁」時呼叫；因為換頁會換掉 DOM，舊事件會失效，所以要重綁。
function setupEventListeners() {
  // 1. 分類導航點擊
  const categoryNav = document.getElementById("categoryNav");

  categoryNav.querySelectorAll(".nav-link").forEach((link) => {
    link.addEventListener("click", (e) => {
      e.preventDefault();

      categoryNav
        .querySelectorAll(".nav-link")
        .forEach((l) => l.classList.remove("active"));

      link.classList.add("active");

      state.activeCategory = link.getAttribute("data-category");

      renderBookmarks();
    });
  });

  // 2. 搜尋框輸入 (增強 Autofill 隔離與防護)
  const searchInput = document.getElementById("searchInput");

  const clearSearchBtn = document.getElementById("clearSearchBtn");

  if (searchInput) {
    searchInput.addEventListener("input", (e) => {
      const val = e.target.value;

      const currentU = (state.currentUser || "").toLowerCase().trim();

      // 若剛觸發 input 時值恰為帳號名 (瀏覽器 Autofill 誤填)，清空並忽略
      if (val && currentU && val.toLowerCase().trim() === currentU) {
        searchInput.value = "";

        state.searchQuery = "";

        if (clearSearchBtn) clearSearchBtn.classList.add("d-none");

        renderBookmarks();

        return;
      }

      state.searchQuery = val;

      if (state.searchQuery.trim() !== "") {
        if (clearSearchBtn) clearSearchBtn.classList.remove("d-none");
      } else {
        if (clearSearchBtn) clearSearchBtn.classList.add("d-none");
      }

      renderBookmarks();
    });

    if (clearSearchBtn) {
      clearSearchBtn.addEventListener("click", () => {
        searchInput.value = "";

        state.searchQuery = "";

        clearSearchBtn.classList.add("d-none");

        renderBookmarks();

        searchInput.focus();
      });
    }
  }

  // 用 window._slashSearchBound 當旗標：window 的事件不會隨換頁消失，重複綁定會觸發多次，所以只綁一次。
  // 按 '/' 快捷鍵聚焦搜尋框 (window 層只綁一次；SPA 切回首頁重綁時不重複，並即時取最新的搜尋框)
  if (!window._slashSearchBound) {
    window._slashSearchBound = true;
    window.addEventListener("keydown", (e) => {
      const input = document.getElementById("searchInput");
      if (
        input &&
        e.key === "/" &&
        document.activeElement !== input &&
        !["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)
      ) {
        e.preventDefault();

        input.focus();
      }
    });
  }

  // 3. 排序切換
  document.getElementById("sortSelect").addEventListener("change", (e) => {
    state.sortMode = e.target.value;

    renderBookmarks();
  });

  // 4. 視圖切換 (書架 / 卡片 / 清單；偏好存 sessionStorage，重整後還原)
  // 書架按鈕只在 oak / walnut / birch 色系出現（由 syncViewToggleButtons 插入）；classic 維持卡片 / 清單兩顆。
  const gridBtn = document.getElementById("viewGridBtn");

  const listBtn = document.getElementById("viewListBtn");

  if (gridBtn && listBtn) {
    // 依照持久化狀態初始化按鈕外觀與 body class
    applyViewModeClasses();
    syncViewToggleButtons();

    // 帶有 GSAP 容器無縫轉場效果的視圖切換器 (徹底杜絕卡頓與跑版破格)
    // 流程：容器淡出 -> 趁看不見時切換檢視並重畫 -> 容器淡入。
    // isSwitchingView 是「動畫進行中」的鎖，避免使用者連點造成動畫疊在一起。
    // 檢視偏好存在 sessionStorage 的 web_library_view_mode，重整後還原。
    let isSwitchingView = false;

    const commitViewMode = (targetMode) => {
      state.viewMode = targetMode;
      sessionStorage.setItem("web_library_view_mode", targetMode);
      applyViewModeClasses();
    };

    const switchViewWithAnimation = (targetMode) => {
      if (getEffectiveViewMode() === targetMode || isSwitchingView) return;

      isSwitchingView = true;

      const container = document.getElementById("bookmarkContainer");

      // 1. 立即更新按鈕狀態 (給予使用者即時點擊反饋)
      [["viewShelfBtn", "shelf"], ["viewGridBtn", "grid"], ["viewListBtn", "list"]].forEach(([btnId, mode]) => {
        const btn = document.getElementById(btnId);
        if (!btn) return;
        btn.classList.toggle("active", mode === targetMode);
        btn.setAttribute("aria-pressed", mode === targetMode ? "true" : "false");
      });

      if (
        typeof gsap !== "undefined" &&
        container &&
        container.children.length > 0
      ) {
        // 2. 容器快速平滑淡出 (0.12s 毫無卡頓)
        gsap.to(container, {
          opacity: 0,
          y: targetMode === "list" ? -8 : 8,
          duration: 0.12,
          ease: "power2.in",
          onComplete: () => {
            // 3. 在完全隱形狀態下切換模式，絕不破版！
            commitViewMode(targetMode);

            // 4. 重繪新版面
            renderBookmarks(true);

            // 5. 容器流暢滑入進場 (0.2s 絲滑銜接)
            gsap.fromTo(
              container,
              { opacity: 0, y: targetMode === "list" ? 8 : -8 },
              {
                opacity: 1,
                y: 0,
                duration: 0.22,
                ease: "power2.out",
                clearProps: "all",
                onComplete: () => {
                  isSwitchingView = false;
                },
              },
            );
          },
        });
      } else {
        commitViewMode(targetMode);

        renderBookmarks();

        isSwitchingView = false;
      }
    };
    window.switchBookmarkView = switchViewWithAnimation;

    gridBtn.addEventListener("click", () => switchViewWithAnimation("grid"));

    listBtn.addEventListener("click", () => switchViewWithAnimation("list"));
  }

  // 5. 新增 / 編輯表單送出
  const bookmarkForm = document.getElementById("bookmarkForm");

  bookmarkForm.addEventListener("submit", (e) => {
    e.preventDefault();

    saveBookmarkFromForm();
  });

  // 智慧辨識按鈕
  document.getElementById("autoDetectBtn").addEventListener("click", () => {
    const urlInput = document.getElementById("bmUrl").value.trim();

    if (!urlInput) {
      showToast(
        "請先輸入網址以進行辨識！",
        "bi-exclamation-triangle-fill text-warning",
      );

      return;
    }

    autoDetectUrl(urlInput);
  });

  // 重置 Modal
  document.getElementById("openAddModalBtn").addEventListener("click", () => {
    document.getElementById("bookmarkForm").reset();

    document.getElementById("editBookmarkId").value = "";
    if (window.ThemeShelves && typeof window.ThemeShelves.renderBookmarkModalPicker === "function") {
      window.ThemeShelves.renderBookmarkModalPicker([], null);
    }

    document.getElementById("bookmarkModalLabel").innerHTML =
      `<i class="bi bi-bookmark-plus-fill text-primary"></i> <span>新增網頁收藏</span>`;
  });

  // 下載 / 檢視 Userscript 腳本
  document
    .getElementById("downloadUserscriptBtn")
    .addEventListener("click", () => {
      window.open("tampermonkey/web-library.user.js", "_blank");
    });

  // 7. 模擬篡改猴採集
  document.getElementById("testScriptSimBtn").addEventListener("click", () => {
    simulateTampermonkeyCollect();
  });

  // 8. 匯出 JSON
  document.getElementById("exportDataBtn").addEventListener("click", (e) => {
    e.preventDefault();

    exportDataAsJSON();
  });

  // 9. 重置清空帳號書籤資料
  const resetBtn = document.getElementById("resetDemoBtn");

  if (resetBtn) {
    resetBtn.addEventListener("click", async (e) => {
      e.preventDefault();
      const user = state.currentUser;
      const isGuest = !user || user === "訪客" || user === "guest";

      // 清空流程：先上「本地修改鎖」_isLocalMutationActive，訪客只清本機，登入者同步清伺服器。
      // 鎖的用途：confirm 視窗關閉會觸發 window 的 focus 事件，進而去伺服器拉資料，可能把剛清掉的書籤又拉回來。
      if (
        confirm(
          `⚠️ 確定要清空當前帳號【${user}】的所有收藏書籤嗎？\n\n• 本機與伺服器端將同步清空（0 筆）。\n• 絕不會重新載入任何範例書籤！\n• 此操作無法復原。\n\n點擊「確定」執行清空。`,
        )
      ) {
        _isLocalMutationActive = true;

        // 登入者同步向伺服器清空（訪客資料只在 sessionStorage，不要呼叫 API）
        if (!isGuest) {
          try {
            const res = await fetch("/api/user/clear", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ user: user }),
            });
            if (!res.ok) {
              showToast("清空失敗，請稍後再試", "bi-exclamation-triangle-fill text-danger");
              _isLocalMutationActive = false;
              return;
            }
          } catch (err) {
            console.warn("向伺服器發送清空指令失敗:", err);
            showToast("清空失敗，無法連線至伺服器", "bi-exclamation-triangle-fill text-danger");
            _isLocalMutationActive = false;
            return;
          }
        }

        // 1. 本地儲存立即清空
        state.bookmarks = [];
        state.selectedBookmarkIds.clear();
        sessionStorage.setItem("web_library_bookmarks", JSON.stringify([]));

        updateUI();

        showToast(
          `已成功清空帳號【${user}】的所有書籤！`,
          "bi-trash3-fill text-success",
        );

        // 鎖定 3 秒，徹底防範 confirm 關閉引起的 focus 事件誤拉取舊書籤競態
        setTimeout(() => {
          _isLocalMutationActive = false;
        }, 3000);
      }
    });
  }

  // 10. 會員登入 / 註冊切換模擬 (完整支援多帳號隔離與切換專屬書庫)
  document.getElementById("loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const username = document.getElementById("loginUsername").value.trim();

    if (username) {
      state.currentUser = username;

      sessionStorage.setItem("web_library_user", username);
      const modalEl = document.getElementById("authModal");

      if (modalEl) bootstrap.Modal.getInstance(modalEl)?.hide();

      showToast(
        `正在切換至【${username}】的個人書庫...`,
        "bi-person-check text-primary",
      );

      // 立即從伺服器拉取該帳號的專屬書庫
      await syncFromServer(username, false);

      updateUI();

      showToast(
        `歡迎回來，${username}！已成功載入個人專屬收藏。`,
        "bi-check-circle-fill text-success",
      );
    }
  });

  document
    .getElementById("registerForm")
    .addEventListener("submit", async (e) => {
      e.preventDefault();
      const username = document.getElementById("regUsername").value.trim();

      if (username) {
        state.currentUser = username;

        sessionStorage.setItem("web_library_user", username);

        const modalEl = document.getElementById("authModal");

        if (modalEl) bootstrap.Modal.getInstance(modalEl)?.hide();

        // 新註冊帳號：初始化獨立個人書庫並即時同步至伺服器
        state.bookmarks = [];

        saveToStorage(true);

        updateUI();

        showToast(
          `帳號 ${username} 註冊成功！已建立專屬獨立書庫。`,
          "bi-check-circle-fill text-success",
        );
      }
    });
}

// ==========================================
// 6. 收藏 CRUD 核心函式
// ==========================================
// 跳轉連結並累計計數
// 以新分頁開啟書籤網址；"noopener,noreferrer" 讓新頁面拿不到本站的 window 物件，比較安全。
// 同時把 clicks +1、記錄 lastVisited，並同步存檔，卡片上的「N 次點擊」就是這樣來的。
// 記一次「閱覽」：點擊數 +1、更新上次閱覽時間並存檔重畫。「前往」與「站內開啟」共用。
window.markBookmarkVisited = function (id) {
  const item = state.bookmarks.find((b) => b.id === id);

  if (!item) return null;
  item.clicks = (item.clicks || 0) + 1;
  item.lastVisited = new Date().toISOString();

  saveToStorage();

  renderBookmarks();
  return item;
};

window.jumpToBookmark = function (id) {
  const item = window.markBookmarkVisited(id);

  if (!item) return;
  window.open(item.url, "_blank", "noopener,noreferrer");
};

// 置頂切換
window.togglePinBookmark = function (id) {
  const item = state.bookmarks.find((b) => b.id === id);

  if (!item) return;
  item.pinned = !item.pinned;

  saveToStorage();

  renderBookmarks();

  showToast(
    item.pinned ? "已將網頁設為置頂！" : "已取消置頂",
    "bi-pin-angle text-warning",
  );
};

// 稍後閱讀切換（階段 3A）：第一次按＝加入稍後閱讀（記下時間），再按一次＝「讀完了」清掉標記。
// 點開閱讀不會自動取消，一定要手動按「讀完了」。訪客一樣只存在 sessionStorage（saveToStorage 照舊處理）。
window.toggleReadLaterBookmark = function (id) {
  const item = state.bookmarks.find((b) => b.id === id);

  if (!item) return;
  item.readLater = !item.readLater;
  item.readLaterAt = item.readLater ? new Date().toISOString() : null;

  saveToStorage();

  renderBookmarks();

  showToast(
    item.readLater ? "已加入稍後閱讀" : "讀完了，已移出稍後閱讀",
    item.readLater ? "bi-clock-fill text-info" : "bi-check2-circle text-success",
  );
};

// 編輯開啟 Modal
// 依 id 找到書籤，把資料填回表單欄位（標籤陣列用逗號串回字串），再顯示 Bootstrap 彈窗。
// 隱藏欄位 editBookmarkId 有值代表「編輯模式」，saveBookmarkFromForm 會據此決定是更新還是新增。
window.editBookmark = function (id) {
  const item = state.bookmarks.find((b) => b.id === id);

  if (!item) return;
  document.getElementById("editBookmarkId").value = item.id;
  document.getElementById("bmUrl").value = item.url;
  document.getElementById("bmTitle").value = item.title;
  document.getElementById("bmCategory").value = getBookmarkCategory(item);
  document.getElementById("bmTags").value = (item.tags || []).join(", ");
  document.getElementById("bmCover").value = item.cover || "";
  document.getElementById("bmDesc").value = item.desc || "";
  document.getElementById("bmPinned").checked = !!item.pinned;
  if (window.ThemeShelves && typeof window.ThemeShelves.renderBookmarkModalPicker === "function") {
    window.ThemeShelves.renderBookmarkModalPicker(item.shelves, item.publicOverride);
  }

  document.getElementById("bookmarkModalLabel").innerHTML =
    `<i class="bi bi-pencil-fill text-primary"></i> <span>編輯網頁收藏</span>`;
  const modal = new bootstrap.Modal(document.getElementById("bookmarkModal"));

  modal.show();
};

// 刪除
// 確認後從 state.bookmarks 濾掉該筆，並用 saveToStorage(true) 立即同步伺服器。
// _isLocalMutationActive 鎖住 1.5 秒，原因同「清空書籤」：避免 confirm 關閉後的 focus 事件把已刪書籤拉回來。
window.deleteBookmark = function (id) {
  const item = state.bookmarks.find((b) => b.id === id);

  if (!item) return;

  if (confirm(`確定要刪除「${item.title}」這篇收藏嗎？`)) {
    _isLocalMutationActive = true;

    state.bookmarks = state.bookmarks.filter((b) => b.id !== id);

    saveToStorage(true); // 立即同步至伺服器

    updateUI();

    showToast("收藏已成功刪除", "bi-trash3 text-danger");

    // 設定 1.5 秒冷卻，避免 confirm 彈窗關閉觸發 window.focus 時誤將已被刪除的書籤重新合併
    setTimeout(() => {
      _isLocalMutationActive = false;
    }, 1500);
  }
};

// 從表單儲存 (新增或更新)
// 讀取表單各欄位；標籤字串用正規表示式 /[,，\s]+/ 以半形逗號、全形逗號或空白切開。
// 有 id -> 更新既有書籤；沒有 id -> 新增（id 用 "bm_"+時間戳，並放到陣列最前面）。
// 存完後刷新畫面並關閉彈窗。
function saveBookmarkFromForm() {
  const id = document.getElementById("editBookmarkId").value;
  const url = document.getElementById("bmUrl").value.trim();
  const title = document.getElementById("bmTitle").value.trim();
  const category = document.getElementById("bmCategory").value;
  const tagsStr = document.getElementById("bmTags").value.trim();
  const cover = document.getElementById("bmCover").value.trim();
  const desc = document.getElementById("bmDesc").value.trim();
  const pinned = document.getElementById("bmPinned").checked;
  const tags = tagsStr ? tagsStr.split(/[,，\s]+/).filter(Boolean) : [];
  const shelfVals = window.ThemeShelves && typeof window.ThemeShelves.readBookmarkModalValues === "function"
    ? window.ThemeShelves.readBookmarkModalValues()
    : { shelves: null, publicOverride: undefined };

  // 標題為空檢查
  if (!title) {
    showToast("請輸入標題", "bi-exclamation-triangle-fill text-warning");
    return;
  }

  // 網址必須以 http:// 或 https:// 開頭
  if (!/^https?:\/\//i.test(url)) {
    showToast("網址必須以 http:// 或 https:// 開頭", "bi-exclamation-triangle-fill text-warning");
    return;
  }

  if (id) {
    // 更新現有項目
    const item = state.bookmarks.find((b) => b.id === id);

    if (item) {
      item.url = url;
      item.title = title;
      item.category = category;
      item.tags = tags;
      item.cover = cover;
      item.desc = desc;
      item.pinned = pinned;
      if (Array.isArray(shelfVals.shelves)) item.shelves = shelfVals.shelves;
      if (shelfVals.publicOverride !== undefined) item.publicOverride = shelfVals.publicOverride;
      item.updatedAt = new Date().toISOString();
    }

    showToast("收藏資料已更新！", "bi-check-circle-fill text-success");
  } else {
    // 新增項目
    const newBookmark = {
      id: "bm_" + Date.now(),
      title,
      url,
      category,
      tags,
      cover,
      desc,
      pinned,
      shelves: Array.isArray(shelfVals.shelves) ? shelfVals.shelves : [],
      publicOverride: shelfVals.publicOverride !== undefined ? shelfVals.publicOverride : null,
      clicks: 0,
      createdAt: new Date().toISOString(),
    };
    state.bookmarks.unshift(newBookmark);

    showToast("已成功收藏新網頁！", "bi-plus-circle-fill text-success");
  }

  saveToStorage();

  updateUI();

  // 關閉 Modal
  const modalEl = document.getElementById("bookmarkModal");
  const modalInstance = bootstrap.Modal.getInstance(modalEl);

  if (modalInstance) modalInstance.hide();
}

// 智慧解析網址 (自動推斷分類與預設標籤)
// 使用者按「智慧辨識」按鈕時呼叫：依網站網域幫忙填好分類、標題、標籤、封面（只填空白欄位，不覆蓋已輸入的內容）。
// YouTube 用正規表示式抓出 11 碼影片 ID，組出縮圖網址；GitHub 用 opengraph 服務產生預覽圖。
// 網址格式錯誤時 new URL() 會丟例外，由 catch 提示使用者。
function autoDetectUrl(url) {
  // 網址格式驗證：必須以 http:// 或 https:// 開頭
  if (!url || !/^https?:\/\//i.test(url)) {
    showToast(
      "請輸入有效的完整網址 (例如 https://...)",
      "bi-exclamation-circle text-danger",
    );
    return;
  }

  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    let guessedCategory = "web";
    let defaultTags = [];
    let guessedTitle = "";
    let guessedCover = "";

    if (host.includes("bilibili.com")) {
      guessedCategory = "video";
      defaultTags = ["Bilibili", "B站", "影音影片"];
      guessedTitle = "Bilibili 精彩影片";
    } else if (host.includes("youtube.com") || host.includes("youtu.be")) {
      guessedCategory = "video";
      defaultTags = ["YouTube", "影音串流"];
      guessedTitle = "YouTube 熱門影音";

      const ytMatch = url.match(
        /(?:v=|\/embed\/|youtu\.be\/)([a-zA-Z0-9_-]{11})/,
      );

      if (ytMatch && ytMatch[1]) {
        guessedCover = `https://img.youtube.com/vi/${ytMatch[1]}/hqdefault.jpg`;
      }
    } else if (host.includes("github.com")) {
      guessedCategory = "web";
      defaultTags = ["GitHub", "開源項目", "代碼倉庫"];
      const parts = parsed.pathname.split("/").filter(Boolean);

      if (parts.length >= 2) {
        guessedTitle = `${parts[0]} / ${parts[1]} - 開源專案`;
        guessedCover = `https://opengraph.githubassets.com/1/${parts[0]}/${parts[1]}`;
      }
    } else if (
      host.includes("ani.gamer.com.tw") ||
      host.includes("bangumi.tv") ||
      host.includes("bgm.tv") ||
      host.includes("agefans") ||
      host.includes("7sefun") ||
      host.includes("bimi")
    ) {
      guessedCategory = "anime";
      defaultTags = ["動畫", "新番", "Kazumi播放"];
      guessedTitle = "動畫新番番劇";
    } else if (host.includes("dm5.com") || host.includes("copymanga")) {
      guessedCategory = "manga";
      defaultTags = ["漫畫", "ACG資源"];
      guessedTitle = "漫畫閱讀資源";
    }

    // 以統一的網域清單 + 關鍵字方案為準 (與首頁篩選一致)
    guessedCategory =
      detectCategoryFromSignals(url, "", defaultTags) || guessedCategory;

    document.getElementById("bmCategory").value = guessedCategory;

    if (!document.getElementById("bmTitle").value && guessedTitle) {
      document.getElementById("bmTitle").value = guessedTitle;
    }

    if (!document.getElementById("bmTags").value && defaultTags.length > 0) {
      document.getElementById("bmTags").value = defaultTags.join(", ");
    }

    if (!document.getElementById("bmCover").value && guessedCover) {
      document.getElementById("bmCover").value = guessedCover;
    }

    const catMeta = BOOKMARK_CATEGORY_META[guessedCategory];

    showToast(
      `已辨識網站來源：自動切換至「${catMeta ? catMeta.label : "一般網頁"}」分類！`,
      "bi-magic text-primary",
    );
  } catch (e) {
    showToast(
      "請輸入有效的完整網址 (例如 https://...)",
      "bi-exclamation-circle text-danger",
    );
  }
}

// 模擬篡改猴一鍵採集
// 展示用：不用真的安裝油猴腳本，隨機挑一筆範例資料加進書籤，示範「從別的網站一鍵收藏」的效果。
function simulateTampermonkeyCollect() {
  const mockSites = [
    {
      title: "【Bilibili】2026 最新推薦動漫排行榜 TOP 10 精彩盤點",
      url: "https://www.bilibili.com/video/BV1xx411c7m9",
      category: "video",
      tags: ["B站", "新番動漫", "排行榜"],
      cover:
        "https://images.unsplash.com/photo-1534447677768-be436bb09401?auto=format&fit=crop&w=700&q=80",
      desc: "由篡改猴油猴腳本一鍵抓取之網頁收藏。",
    },
    {
      title: "expressjs / express: 快速、無拘束、極簡的 Node.js 網頁架構",
      url: "https://github.com/expressjs/express",
      category: "web",
      tags: ["GitHub", "Node.js", "Express", "後端框架"],
      cover:
        "https://images.unsplash.com/photo-1555066931-4365d14bab8c?auto=format&fit=crop&w=700&q=80",
      desc: "由篡改猴一鍵採集至 Web Library 圖書館。",
    },
  ];
  // 優先挑還沒收藏過的範例；都收過了就提示，不重複新增同一個網址
  const existingUrls = new Set(state.bookmarks.map((b) => b.url));
  const candidates = mockSites.filter((m) => !existingUrls.has(m.url));
  if (!candidates.length) {
    showToast("範例網頁都已經收藏過了，不會重複新增", "bi-info-circle text-info");
    return;
  }
  const randomPick = candidates[Math.floor(Math.random() * candidates.length)];

  const newItem = {
    id: "bm_" + Date.now(),
    ...randomPick,
    pinned: false,
    clicks: 0,
    createdAt: new Date().toISOString(),
  };
  state.bookmarks.unshift(newItem);

  saveToStorage();

  updateUI();

  // 關閉 Modal
  const tmModal = bootstrap.Modal.getInstance(
    document.getElementById("tampermonkeyModal"),
  );

  if (tmModal) tmModal.hide();

  showToast(
    `🎯 篡改猴腳本模擬成功！已採集「${newItem.title}」`,
    "bi-browser-chrome text-warning",
  );
}

// 匯出 JSON
// 把所有書籤轉成格式化的 JSON 字串，用 data: URI 放進一個隱形 <a download> 並程式點擊，就會下載備份檔，
// 不需要伺服器。檔名帶當天日期（toISOString 前 10 碼 = YYYY-MM-DD）。
function exportDataAsJSON() {
  const dataStr =
    "data:text/json;charset=utf-8," +
    encodeURIComponent(JSON.stringify(state.bookmarks, null, 2));
  const downloadAnchor = document.createElement("a");

  downloadAnchor.setAttribute("href", dataStr);

  downloadAnchor.setAttribute(
    "download",
    `web_library_backup_${new Date().toISOString().slice(0, 10)}.json`,
  );
  document.body.appendChild(downloadAnchor);

  downloadAnchor.click();

  downloadAnchor.remove();

  showToast("書籤備份 JSON 已開始下載！", "bi-download text-success");
}

// ==================== 完整帳號備份 / 還原 ====================
// 「匯出書籤」只有主頁書籤；完整備份把帳號在伺服器上的所有資料打包成一個 JSON：
// 個人資料與偏好、主頁書籤、漫畫/小說書架與三種閱讀/觀看紀錄、ACG 自訂來源規則、遊戲專區自訂卡片與隱藏清單、音樂庫。
// 直接沿用各功能原本的 GET / POST API，伺服器端的欄位驗證與上限一樣有效。密碼、登入憑證不在備份內。
const FULL_BACKUP_TYPE = "web-library-full-backup";

function isLoggedInAccount() {
  const u = state.currentUser;
  return !!(u && u !== "guest" && u !== "訪客" && u !== "default" && getAuthToken());
}

async function fetchJsonOrThrow(url, label) {
  const res = await fetch(url);
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || !data.success) throw new Error(`${label}讀取失敗`);
  return data;
}

async function exportFullBackup() {
  if (!isLoggedInAccount()) {
    showToast("完整備份需要登入帳號；訪客模式請用「匯出書籤」", "bi-exclamation-triangle text-warning");
    return;
  }
  showToast("正在打包完整帳號備份…", "bi-hourglass-split text-info");
  try {
    const [profile, bookmarks, shelf, rules, games, music, subs, packs] = await Promise.all([
      fetchJsonOrThrow("/api/user/profile", "個人資料"),
      fetchJsonOrThrow("/api/user/bookmarks", "書籤"),
      fetchJsonOrThrow("/api/user/bookshelf", "書架"),
      fetchJsonOrThrow("/api/user/custom-rules", "自訂規則"),
      fetchJsonOrThrow("/api/user/games", "遊戲專區"),
      fetchJsonOrThrow("/api/user/music", "音樂庫"),
      fetch("/api/subscriptions").then((r) => r.json().catch(() => null)).catch(() => null),
      fetch("/api/packs").then((r) => r.json().catch(() => null)).catch(() => null),
    ]);
    const p = profile.profile || {};
    const backup = {
      type: FULL_BACKUP_TYPE,
      version: 1,
      exportedAt: new Date().toISOString(),
      user: p.username || state.currentUser,
      profile: {
        name: p.name, bio: p.bio, avatar: p.avatar,
        sortPref: p.sortPref, themePref: p.themePref,
        defaultSort: p.defaultSort, defaultCategory: p.defaultCategory,
        spotlightPref: p.spotlightPref,
        // 外觀與版面設定（階段 0 B4 新增；舊備份沒有這兩欄，還原時會略過）
        palette: p.palette, layoutPref: p.layoutPref,
        // 新手導覽看過的版本、自習室設定（階段 1 新增；舊備份沒有也不影響還原）
        tourSeen: p.tourSeen, studyPref: p.studyPref,
        // 主題書架與公開書架設定（階段 3A；公開代碼不備份，還原後若有開啟會產生新代碼）
        themeShelves: p.themeShelves,
        publicShelf: p.publicShelf ? { enabled: !!p.publicShelf.enabled, categories: p.publicShelf.categories || {} } : undefined,
      },
      bookmarks: bookmarks.bookmarks || [],
      bookshelf: {
        manga: shelf.manga || [],
        novel: shelf.novel || [],
        mangaHistory: shelf.mangaHistory || [],
        watchHistory: shelf.watchHistory || [],
        novelHistory: shelf.novelHistory || [],
      },
      customRules: rules.rules || [],
      games: { custom: games.custom || [], hidden: games.hidden || [] },
      music: music.tracks || [],
      // 階段 2：訂閱資料夾與訂閱清單（不含暫態通知；舊備份沒有此欄不影響還原）
      subscriptions: subs && subs.ok ? { folders: subs.folders || [], items: subs.items || [] } : { folders: [], items: [] },
      // 階段 3A：自己的內容包（只存名稱、說明與項目；還原時逐包匯入成新的私人包；舊備份沒有此欄不影響還原）
      packs: packs && packs.ok && Array.isArray(packs.mine)
        ? packs.mine.map((pk) => ({ name: pk.name, description: pk.description || "", items: pk.items || [] }))
        : [],
    };

    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `web_library_full_${backup.user}_${backup.exportedAt.slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);

    showToast(
      `完整備份已下載：書籤 ${backup.bookmarks.length}、書架 ${backup.bookshelf.manga.length + backup.bookshelf.novel.length}、音樂 ${backup.music.length} 首、內容包 ${backup.packs.length} 個`,
      "bi-cloud-arrow-down-fill text-success",
    );
  } catch (err) {
    showToast(`完整備份失敗：${err.message}`, "bi-x-circle text-danger");
  }
}

async function postJsonOrThrow(url, body, label) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || !data.success) {
    throw new Error(`${label}：${(data && data.error) || "HTTP " + res.status}`);
  }
}

// 還原：整份覆蓋目前帳號的資料（不是合併），所以先確認；完成後重新載入頁面，讓各功能從伺服器讀回新資料。
window.handleImportFullBackup = function (event) {
  const input = event.target;
  const file = input.files && input.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async (e) => {
    try {
      if (!isLoggedInAccount()) {
        showToast("還原完整備份需要先登入帳號", "bi-exclamation-triangle text-warning");
        return;
      }
      let b;
      try { b = JSON.parse(e.target.result); } catch (_) { b = null; }
      if (!b || b.type !== FULL_BACKUP_TYPE) {
        showToast("這不是完整帳號備份檔（單純書籤請用「匯入書籤」）", "bi-exclamation-triangle text-warning");
        return;
      }
      const arr = (v) => (Array.isArray(v) ? v : []);
      const shelf = b.bookshelf || {};
      const games = b.games || {};
      const from = b.user && b.user !== state.currentUser ? `（備份來自帳號 ${b.user}）` : "";
      const ok = confirm(
        `確定要用這份備份覆蓋帳號「${state.currentUser}」目前的所有資料嗎？${from}\n\n` +
          `書籤 ${arr(b.bookmarks).length} 筆、漫畫書架 ${arr(shelf.manga).length}、小說書架 ${arr(shelf.novel).length}、` +
          `自訂規則 ${arr(b.customRules).length}、遊戲自訂卡 ${arr(games.custom).length}、音樂 ${arr(b.music).length} 首、` +
          `內容包 ${arr(b.packs).length} 個（內容包會另外新增，不會取代現有的包）\n\n` +
          `目前的資料會被取代，無法復原。建議先做一次完整備份。`,
      );
      if (!ok) return;

      showToast("正在還原完整備份…", "bi-hourglass-split text-info");
      const failed = [];
      const step = (fn) => fn().catch((err) => failed.push(err.message));
      const prof = b.profile || {};
      const profileBody = {};
      ["name", "bio", "avatar", "sortPref", "themePref", "defaultSort", "defaultCategory"].forEach((k) => {
        if (typeof prof[k] === "string" && prof[k]) profileBody[k] = prof[k];
      });
      if (typeof prof.spotlightPref === "boolean") profileBody.spotlightPref = prof.spotlightPref;
      // 外觀與版面：舊備份沒有就不送（維持目前設定）；有的話先清理成後端接受的格式
      if (APPEARANCE_PALETTES.includes(prof.palette)) profileBody.palette = prof.palette;
      if (prof.layoutPref && typeof prof.layoutPref === "object" && window.AppearanceSettings) {
        profileBody.layoutPref = window.AppearanceSettings.cleanLayout(prof.layoutPref);
      }
      // 階段 1：導覽版本與自習室設定（格式不對就不送，由後端維持目前值）
      if (Number.isInteger(prof.tourSeen) && prof.tourSeen >= 0 && prof.tourSeen <= 1000) profileBody.tourSeen = prof.tourSeen;
      if (prof.studyPref && typeof prof.studyPref === "object" && !Array.isArray(prof.studyPref)) {
        const sp = {};
        const lim = { focusMin: [5, 90], shortMin: [1, 30], longMin: [5, 60], longEvery: [2, 8], volume: [0, 100] };
        Object.keys(lim).forEach((k) => {
          const n = Number(prof.studyPref[k]);
          if (Number.isInteger(n) && n >= lim[k][0] && n <= lim[k][1]) sp[k] = n;
        });
        if (["off", "white", "pink", "brown"].includes(prof.studyPref.noise)) sp.noise = prof.studyPref.noise;
        if (Object.keys(sp).length) profileBody.studyPref = sp;
      }
      // 階段 3A：主題書架與公開書架設定（格式由後端驗證；舊備份沒有就不送）
      if (Array.isArray(prof.themeShelves)) profileBody.themeShelves = prof.themeShelves;
      if (prof.publicShelf && typeof prof.publicShelf === "object") {
        const ps = {};
        if (typeof prof.publicShelf.enabled === "boolean") ps.enabled = prof.publicShelf.enabled;
        const cats = prof.publicShelf.categories;
        if (cats && typeof cats === "object") {
          ps.categories = {};
          ["web", "video", "anime", "manga", "other"].forEach((k) => {
            if (typeof cats[k] === "boolean") ps.categories[k] = cats[k];
          });
        }
        profileBody.publicShelf = ps;
      }

      await Promise.all([
        step(() => postJsonOrThrow("/api/user/profile", profileBody, "個人資料")),
        step(() => postJsonOrThrow("/api/user/bookmarks", { bookmarks: arr(b.bookmarks) }, "書籤")),
        step(() =>
          postJsonOrThrow("/api/user/bookshelf", {
            manga: arr(shelf.manga), novel: arr(shelf.novel),
            mangaHistory: arr(shelf.mangaHistory), watchHistory: arr(shelf.watchHistory), novelHistory: arr(shelf.novelHistory),
          }, "書架"),
        ),
        // updatedAt 用現在時間，讓伺服器版本比本機快取新，重新載入後以還原的規則為準
        step(() => postJsonOrThrow("/api/user/custom-rules", { rules: arr(b.customRules), updatedAt: new Date().toISOString() }, "自訂規則")),
        step(() => postJsonOrThrow("/api/user/games", { custom: arr(games.custom), hidden: arr(games.hidden) }, "遊戲專區")),
        step(() => postJsonOrThrow("/api/user/music", { tracks: arr(b.music) }, "音樂庫")),
        ...(b.subscriptions && typeof b.subscriptions === "object"
          ? [step(async () => {
              const r = await fetch("/api/subscriptions/restore", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  folders: arr(b.subscriptions.folders),
                  items: arr(b.subscriptions.items),
                }),
              });
              const d = await r.json().catch(() => null);
              if (!r.ok || !d || !d.ok) throw new Error(`訂閱資料夾：${(d && d.error) || "HTTP " + r.status}`);
            })]
          : []),
      ]);

      // 階段 3A：內容包逐包匯入（一次一包，避免同時寫入超過 50 包上限的判斷出錯）
      for (const pk of arr(b.packs)) {
        if (!pk || typeof pk !== "object") continue;
        await step(async () => {
          const r = await fetch("/api/packs/import", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              json: { format: "web-library-pack", version: 1, pack: { name: pk.name, description: pk.description || "", items: arr(pk.items) } },
            }),
          });
          const d = await r.json().catch(() => null);
          if (!r.ok || !d || !d.ok) throw new Error(`內容包「${pk.name || "未命名"}」：${(d && d.error) || "HTTP " + r.status}`);
        });
      }

      // 清掉本分頁的偏好快取，重新載入後從伺服器拿還原後的版本
      sessionStorage.removeItem("web_library_bookmarks");
      const u = state.currentUser;
      sessionStorage.removeItem("web_library_default_sort_" + u);
      sessionStorage.removeItem("web_library_default_category_" + u);
      // 重新載入時 <head> 會先讀 currentUser 的色系與版面，所以把還原的值寫回去；並讓外觀設定重新向伺服器同步一次
      try {
        const cu = JSON.parse(sessionStorage.getItem("currentUser") || "null");
        if (cu && cu.token) {
          if (profileBody.palette) cu.palette = profileBody.palette;
          if (profileBody.layoutPref) cu.layoutPref = profileBody.layoutPref;
          if (profileBody.tourSeen !== undefined) cu.tourSeen = profileBody.tourSeen;
          if (profileBody.studyPref) cu.studyPref = { ...(cu.studyPref || {}), ...profileBody.studyPref };
          sessionStorage.setItem("currentUser", JSON.stringify(cu));
        }
        sessionStorage.removeItem("web_library_appearance_synced");
      } catch (_) {}

      if (failed.length) {
        showToast(`部分資料還原失敗：${failed.join("；")}`, "bi-exclamation-triangle text-warning");
        setTimeout(() => location.reload(), 4000);
      } else {
        showToast("完整備份已還原，正在重新載入…", "bi-check-circle-fill text-success");
        setTimeout(() => location.reload(), 1500);
      }
    } finally {
      input.value = "";
    }
  };
  reader.readAsText(file);
};

// ==================== iPhone 靈動島 (Dynamic Island) 通知與音樂控制中心 ====================
// 「靈動島」是頁面頂端仿 iPhone Dynamic Island 的膠囊：平常顯示音樂狀態，有通知時展開顯示訊息。
// 它同時取代了傳統的 toast 通知，整個網站的提示都由 showToast 顯示在這裡。
// _islandNotifTimer：通知自動收起的計時器，用來在新通知進來時取消舊計時。
let _islandNotifTimer = null;

// 全域訊息通知
// 參數 message：要顯示的文字(可含 HTML)；iconClass：Bootstrap Icons 圖示與顏色 class。
// 找不到靈動島元素(例如登入頁)就退而求其次只印在 console。
// 全域訊息通知：直接從頂部動態島以彈性形變動畫展開
function showToast(message, iconClass = "bi-check-circle-fill text-success") {
  const island = document.getElementById("dynamicIsland");
  const notifIcon = document.getElementById("islandNotifIcon");
  const notifText = document.getElementById("islandNotifText");

  if (island && notifIcon && notifText) {
    notifIcon.innerHTML = `<i class="bi ${iconClass}"></i>`;
    // 用 textContent 而非 innerHTML：訊息常夾帶書名、彈幕、伺服器錯誤等外部資料，當純文字顯示才不會被注入 HTML/腳本 (XSS)
    notifText.textContent = message;
    presentIslandNotification(island);
    return;
  }

  console.log(`[Toast Fallback] ${message}`);
}

// 依通知文字量測靈動島尺寸：寬度隨文字伸展 (上限為可用寬度減邊距)，超過一行自動換行並長高
function sizeIslandNotification(island) {
  const notifEl = document.getElementById("islandNotification");
  const container = island.parentElement;
  if (!notifEl || !container) return;

  // 可用寬度以靈動島容器中心點為準，自動扣掉 iPhone Duo 右側功能列與捲軸
  const viewportW = document.documentElement.clientWidth || window.innerWidth;
  const rect = container.getBoundingClientRect();
  const centerX = rect.width ? rect.left + rect.width / 2 : viewportW / 2;
  const available = 2 * Math.min(centerX, viewportW - centerX);
  const maxW = Math.max(200, Math.min(560, available - 24));

  // 做法：複製通知節點(probe)放到畫面上量尺寸，量完就移除；量出的寬高存成 CSS 變數，
  // 讓 CSS 動畫能展開到正確大小。
  // 在容器內放一份隱形副本量測自然尺寸 (不能放進靈動島本體，它有 overflow: hidden)
  const probe = notifEl.cloneNode(true);
  probe.removeAttribute("id");
  probe.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
  probe.classList.add("island-notification-probe");
  probe.style.maxWidth = `${maxW - 2}px`; // 扣掉靈動島 1px 邊框
  container.appendChild(probe);
  const probeText = probe.querySelector(".island-notif-text");
  const w = Math.ceil(probe.getBoundingClientRect().width) + 2;
  const textH = probeText ? Math.ceil(probeText.getBoundingClientRect().height) : 0;
  probe.remove();

  // 單行維持原本 44px 膠囊；多行時上下各留約 11px
  const width = Math.min(maxW, Math.max(220, w));
  const height = Math.max(44, textH + 24);
  island.style.setProperty("--island-notif-w", `${width}px`);
  island.style.setProperty("--island-notif-h", `${height}px`);
  island.style.setProperty("--island-notif-radius", height > 44 ? "22px" : "9999px");
}

// 通知結束後回到原本狀態 (expanded / playing / paused / idle)
function restoreIslandAfterNotification(island) {
  island.className = "dynamic-island idle";
  if (typeof window.updateIslandUI === "function") {
    window.updateIslandUI();
  } else if (typeof islandMusicState !== "undefined" && islandMusicState.isExpanded) {
    island.className = "dynamic-island expanded";
  } else if (typeof islandMusicState !== "undefined" && islandMusicState.isPlaying) {
    island.className = "dynamic-island playing";
  }
}

// 以形變動畫展開通知；顯示時間依字數略延長 (基礎 2.8 秒，每字 +50ms，最多 8 秒)
function presentIslandNotification(island) {
  if (_islandNotifTimer) clearTimeout(_islandNotifTimer);

  sizeIslandNotification(island);
  island.className = "dynamic-island notifying";

  const textEl = document.getElementById("islandNotifText");
  const len = textEl ? textEl.textContent.trim().length : 0;
  const duration = Math.min(8000, 2800 + Math.max(0, len - 20) * 50);

  _islandNotifTimer = setTimeout(() => {
    _islandNotifTimer = null;
    restoreIslandAfterNotification(island);
  }, duration);
}

// 靈動島通知手勢滑動 / 點擊快速清除 (恢復音樂膠囊或待命狀態)
window.dismissIslandNotification = function () {
  if (_islandNotifTimer) {
    clearTimeout(_islandNotifTimer);
    _islandNotifTimer = null;
  }
  const island = document.getElementById("dynamicIsland");
  if (!island || !island.classList.contains("notifying")) return;

  island.classList.add("swipe-up-dismiss");
  setTimeout(() => {
    island.classList.remove("swipe-up-dismiss");
    restoreIslandAfterNotification(island);
  }, 200);
};

// 全域影音播放互斥監聽器：當播放影片或動畫時，音樂播放器自動暫停
// 避免背景音樂和影片聲音同時出現。只有音樂「正在播放」時才會動作並提示。
function pauseIslandMusicForVideo() {
  if (typeof islandMusicState !== "undefined" && islandMusicState.isPlaying) {
    if (typeof islandAudio !== "undefined" && islandAudio) {
      islandAudio.pause();
    }
    islandMusicState.isPlaying = false;
    // 立即更新所有播放按鈕為播放箭頭 (▶ bi-play-fill)，並切換動態島為 paused 狀態
    if (typeof window.updateIslandUI === "function") {
      window.updateIslandUI();
    }
    showToast("🎬 檢測到影片播放，背景音樂已自動暫停 (點擊箭頭可恢復)", "bi-pause-circle-fill text-warning");
  }
}

// 1. 全域捕獲任何 HTML5 <video> 或非音樂播放事件
// play 事件不會冒泡(bubble)，所以第三個參數用 true 改成「捕獲階段」監聽，才能攔到頁面上任何媒體元素的播放。
document.addEventListener("play", (e) => {
  if (typeof islandAudio !== "undefined" && e.target !== islandAudio) {
    pauseIslandMusicForVideo();
  }
}, true);

// ==================== 音樂庫 & iPhone 動態島雙模核心 (開源線上串流引擎) ====================

// userMusicTracks：目前帳號的音樂清單(從伺服器載入)；islandAudio：整站共用的唯一 Audio 播放器物件；
// islandCurrentIndex：目前播到清單第幾首；islandMusicState：是否播放中、抽屜是否展開。
let userMusicTracks = [];
let islandAudio = new Audio();
islandAudio.preload = "auto";
islandAudio.volume = 0.5; // 音樂音量預設改 50%
let islandCurrentIndex = 0;
let islandMusicState = {
  isPlaying: false,
  isExpanded: false
};

// 秒數轉成 "分:秒" 顯示（例如 125 -> "2:05"）；無效數字回傳 "0:00"。
function formatIslandTime(seconds) {
  if (isNaN(seconds) || seconds < 0) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

// 靈動島音樂系統的初始化：先抓好所有需要的 DOM 元素，再在函式內定義播放、搜尋、清單渲染等內部函式並綁定事件。
// （函式很長，內部分為：載入清單、渲染氣泡牆、播放控制、線上搜尋、進度條/音量、抽屜開關…）
// 沒有靈動島元素的頁面會直接 return，不影響其他頁面。
function initDynamicIslandMusic() {
  const island = document.getElementById("dynamicIsland");
  const bar = document.getElementById("islandBar");
  const quickPlayBtn = document.getElementById("islandQuickPlayBtn");
  const quickPlayIcon = document.getElementById("islandQuickPlayIcon");
  const mainPlayIcon = document.getElementById("islandMainPlayIcon");
  const playToggleBtn = document.getElementById("islandPlayToggleBtn");
  const prevBtn = document.getElementById("islandPrevBtn");
  const nextBtn = document.getElementById("islandNextBtn");
  const closeDrawerBtn = document.getElementById("islandCloseDrawerBtn");
  const openWatchBtn = document.getElementById("islandOpenWatchBtn");
  const titleEl = document.getElementById("islandTitle");
  const subEl = document.getElementById("islandSub");
  const coverMini = document.getElementById("islandCoverMini");
  const drawerTitle = document.getElementById("islandDrawerTitle");
  const drawerArtist = document.getElementById("islandDrawerArtist");
  const drawerCover = document.getElementById("islandDrawerCover");
  const volumeSlider = document.getElementById("islandVolumeSlider");
  const curTimeEl = document.getElementById("islandCurrentTime");
  const totTimeEl = document.getElementById("islandTotalTime");
  const progressFill = document.getElementById("islandProgressFill");
  const progressBar = document.getElementById("islandProgressBar");

  // 音樂庫浮層元件
  const watchModal = document.getElementById("watchMusicModal");
  const watchBackdrop = document.getElementById("watchMusicBackdrop");
  const watchCloseBtn = document.getElementById("watchMusicModalCloseBtn");
  const watchHoneycombCluster = document.getElementById("watchHoneycombCluster");
  const watchBarCover = document.getElementById("watchBarCover");
  const watchBarTitle = document.getElementById("watchBarTitle");
  const watchBarArtist = document.getElementById("watchBarArtist");
  const watchBarPlayIcon = document.getElementById("watchBarPlayIcon");
  const watchBarPlayBtn = document.getElementById("watchBarPlayBtn");
  const watchBarPrevBtn = document.getElementById("watchBarPrevBtn");
  const watchBarNextBtn = document.getElementById("watchBarNextBtn");

  // 線上搜尋相關元件
  const searchInput = document.getElementById("watchMusicSearchInput");
  const searchBtn = document.getElementById("watchMusicSearchBtn");
  const searchDrawer = document.getElementById("watchSearchDrawer");
  const searchList = document.getElementById("watchSearchList");
  const closeSearchBtn = document.getElementById("watchCloseSearchBtn");

  if (!island || !bar) return;

  // 公開至全域以支援影音互斥回調與狀態同步
  window.updateIslandUI = updateIslandUI;
  window.pauseIslandTrack = pauseIslandTrack;
  window.toggleIslandPlay = toggleIslandPlay;
  window.stopAndCloseIslandMusic = stopAndCloseIslandMusic;

  // 階段 6（第 2 項）：停止播放並清空目前歌曲，讓動態島回到沒放歌的 idle 狀態
  function stopAndCloseIslandMusic() {
    if (islandAudio) {
      try {
        islandAudio.pause();
        islandAudio.removeAttribute("src");
        islandAudio.load();
      } catch (e) {}
    }
    islandMusicState.isPlaying = false;
    islandMusicState.isExpanded = false;
    if (progressFill) progressFill.style.width = "0%";
    if (curTimeEl) curTimeEl.textContent = "0:00";
    if (totTimeEl) totTimeEl.textContent = "0:00";
    updateIslandUI();
    showToast("已停止並關閉音樂", "bi-stop-circle text-secondary");
  }

  // 模式按鈕點擊綁定
  const barModeBtn = document.getElementById("watchBarModeBtn");
  if (barModeBtn) {
    barModeBtn.addEventListener("click", toggleIslandPlayMode);
  }
  const drawerModeBtn = document.getElementById("islandDrawerModeBtn");
  if (drawerModeBtn) {
    drawerModeBtn.addEventListener("click", toggleIslandPlayMode);
  }
  updatePlayModeUI();

  // 音量拉桿與音效預設 50%
  if (volumeSlider) {
    volumeSlider.value = "0.5";
  }
  if (islandAudio) {
    islandAudio.volume = 0.5;
  }

  // 通知上滑手勢監聽 (Swipe-Up to Dismiss Notification)
  // 用 Pointer Events(同時支援滑鼠與觸控)：按下記錄起點 Y，移動時若往上超過 14px 就關閉通知。
  const notifEl = document.getElementById("islandNotification");
  if (notifEl) {
    let startY = 0;
    let isDragging = false;

    notifEl.addEventListener("pointerdown", (e) => {
      if (!island.classList.contains("notifying")) return;
      startY = e.clientY;
      isDragging = true;
    });

    notifEl.addEventListener("pointermove", (e) => {
      if (!isDragging) return;
      const diffY = e.clientY - startY;
      // 向上滑動超過 14px 即判定為上滑滑掉
      if (diffY < -14) {
        isDragging = false;
        window.dismissIslandNotification();
      }
    });

    notifEl.addEventListener("pointerup", () => { isDragging = false; });
    notifEl.addEventListener("pointercancel", () => { isDragging = false; });

    // 點擊通知亦可快速滑掉
    notifEl.addEventListener("click", () => {
      if (island.classList.contains("notifying")) {
        window.dismissIslandNotification();
      }
    });
  }

  // 監聽 Kazumi 動漫劇場與影片燈箱彈窗展示事件，互斥暫停音樂
  // show.bs.modal 是 Bootstrap 彈窗「即將顯示」時觸發的事件。
  ["kazumiModal", "videoPlayerModal", "kazumiTheaterModal"].forEach((modalId) => {
    const el = document.getElementById(modalId);
    if (el) {
      el.addEventListener("show.bs.modal", pauseIslandMusicForVideo);
    }
  });

  // 取得目前登入使用者名稱 (優先讀取全域狀態與有效 session 會話，杜絕跨帳號串位)
  // 登入身分 (sessionStorage.currentUser) 優先：模組初始化時 state.currentUser 可能還是預設的 "guest"
  // 訪客回傳 null → 音樂庫只留在本頁，不讀寫伺服器
  function getCurrentUser() {
    let user = null;
    try {
      const sessionStored = sessionStorage.getItem("currentUser");
      const remStored = localStorage.getItem("rememberedUser");
      if (sessionStored) user = JSON.parse(sessionStored)?.username;
      else if (remStored) user = JSON.parse(remStored)?.user?.username;
    } catch (e) {}
    user = (user || (state && state.currentUser) || "").toLowerCase().trim();
    return !user || user === "訪客" || user === "guest" ? null : user;
  }

  // 1. 自 NeDB 資料庫非同步載入音樂清單 (留白設計，無假歌)
  // NeDB 是伺服器端使用的輕量檔案型資料庫；這裡透過 GET /api/user/music?user=帳號 取得，
  // 每個帳號各自有自己的音樂庫。訪客不讀伺服器，清單維持空的。
  async function loadMusicFromNeDB() {
    const user = getCurrentUser();
    if (!user) {
      userMusicTracks = [];
      updateIslandUI();
      renderWatchHoneycomb();
      return;
    }
    try {
      const res = await fetch(`/api/user/music?user=${encodeURIComponent(user)}`);
      if (res.ok) {
        const data = await res.json();
        if (data.success && Array.isArray(data.tracks)) {
          userMusicTracks = data.tracks;
        } else {
          userMusicTracks = [];
        }
      }
    } catch (err) {
      console.warn("[NeDB Music Load]: 資料庫載入異常，留空白", err);
      userMusicTracks = [];
    }
    updateIslandUI();
    renderWatchHoneycomb();
  }

  // 儲存音樂庫至 NeDB
  // 清單有增減時，把整份 tracks 以 POST /api/user/music 送到伺服器覆蓋儲存；失敗只警告不中斷播放。
  async function saveMusicToNeDB(tracksToSave) {
    const user = getCurrentUser();
    if (!user) return;
    try {
      await fetch("/api/user/music", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user, tracks: tracksToSave })
      });
    } catch (err) {
      console.warn("[NeDB Music Save Error]:", err);
    }
  }

  // 2. 渲染音樂庫圓形氣泡流 (完全留白設計)
  function renderWatchHoneycomb() {
    if (!watchHoneycombCluster) return;
    watchHoneycombCluster.innerHTML = "";

    if (!userMusicTracks || userMusicTracks.length === 0) {
      watchHoneycombCluster.innerHTML = `
        <div class="text-center text-white-50 py-5 my-4">
          <i class="bi bi-music-note-beamed fs-1 text-info opacity-50 mb-3 d-block"></i>
          <h6 class="text-white fw-bold">音樂庫目前是空的</h6>
          <div class="fs-xs text-white-50 mt-1">請於上方搜尋欄輸入歌名或歌手，搜尋線上真實歌曲並加入！</div>
        </div>
      `;
      return;
    }

    // 依據六角錯落排列法：奇數行與偶數行交錯
    // rowCapacity 規定每一排放幾顆氣泡(4、5 交替)，偶數排用 CSS 平移半格，看起來像蜂巢。
    // while 迴圈每次切出一排的歌曲(slice)並產生一排 DOM。
    const rowCapacity = [4, 5, 4, 5, 4, 5];
    let trackPointer = 0;
    let rowIndex = 0;

    while (trackPointer < userMusicTracks.length) {
      const currentCapacity = rowCapacity[rowIndex % rowCapacity.length];
      const rowTracks = userMusicTracks.slice(trackPointer, trackPointer + currentCapacity);
      if (rowTracks.length === 0) break;

      const rowEl = document.createElement("div");
      rowEl.className = `watch-honeycomb-row ${rowIndex % 2 === 1 ? "even" : "odd"}`;

      rowTracks.forEach((track, rIdx) => {
        const actualIdx = trackPointer + rIdx;
        const isCurrent = actualIdx === islandCurrentIndex;

        const bubble = document.createElement("div");
        bubble.className = `watch-bubble-item ${isCurrent ? "active" : ""}`;
        bubble.setAttribute("data-index", actualIdx);
        bubble.title = `${track.title} - ${track.artist}`;

        bubble.innerHTML = `
          <div class="watch-bubble-circle">
            <img src="${track.cover || 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=300&q=80'}" alt="${track.title}" loading="lazy" referrerpolicy="no-referrer" data-fallback-src="https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=300&q=80" />
            <div class="watch-bubble-overlay">
              <i class="bi ${isCurrent && islandMusicState.isPlaying ? "bi-pause-fill" : "bi-play-fill"} text-white fs-4"></i>
            </div>
          </div>
          <!-- 懸停微膠囊 Tooltip (顯示曲名、歌手與精準時長，與搜尋結果完全對齊) -->
          <div class="watch-bubble-tooltip">
            <div class="fw-bold text-truncate wl-max-w-170">${track.title}</div>
            <div class="text-white-50 text-truncate d-flex align-items-center gap-1 justify-content-center wl-honeycomb-sub">
              ${track.duration && track.duration > 0 ? `<span class="text-info font-monospace fw-semibold"><i class="bi bi-clock me-1"></i>${formatIslandTime(track.duration)}</span><span>·</span>` : ''}
              <span>${track.artist}</span>
            </div>
          </div>
          <!-- 氣泡右上角刪除按鈕 -->
          <button type="button" class="watch-bubble-del" title="自音樂庫刪除" data-del-id="${track.id}">
            <i class="bi bi-x"></i>
          </button>
        `;

        // 點擊氣泡選歌播放 (真實原音)
        bubble.addEventListener("click", (e) => {
          if (e.target.closest(".watch-bubble-del")) return;
          if (islandCurrentIndex === actualIdx && islandMusicState.isPlaying) {
            pauseIslandTrack();
          } else {
            loadAndPlayTrack(actualIdx);
          }
        });

        // 點擊刪除按鈕
        const delBtn = bubble.querySelector(".watch-bubble-del");
        if (delBtn) {
          delBtn.addEventListener("click", async (e) => {
            e.stopPropagation();
            await deleteTrackFromLibrary(track.id, track.title);
          });
        }

        rowEl.appendChild(bubble);
      });

      watchHoneycombCluster.appendChild(rowEl);
      trackPointer += rowTracks.length;
      rowIndex++;
    }
  }

  // 3. 自資料庫刪除曲目
  async function deleteTrackFromLibrary(trackId, title) {
    const user = getCurrentUser();
    userMusicTracks = userMusicTracks.filter(t => t.id !== trackId);
    if (islandCurrentIndex >= userMusicTracks.length) {
      islandCurrentIndex = Math.max(0, userMusicTracks.length - 1);
    }
    try {
      if (user) await fetch(`/api/user/music?user=${encodeURIComponent(user)}&id=${encodeURIComponent(trackId)}`, {
        method: "DELETE"
      });
      showIslandNotice(`已自音樂庫移除 [${title || '歌曲'}]`);
    } catch (e) {
      console.warn("[NeDB Delete Error]:", e);
    }
    renderWatchHoneycomb();
    updateIslandUI();
  }

  // 4. 載入並開播曲目 (播放正確的真實原聲音訊)
  // index 超出範圍會首尾相接（-1 跳到最後一首、超過最後一首回到第一首）。
  // audio.play() 回傳 Promise：瀏覽器可能因「使用者尚未互動」而拒絕自動播放，所以用 .catch 處理並提示使用者點擊。
  function loadAndPlayTrack(index) {
    if (!userMusicTracks || userMusicTracks.length === 0) return;
    if (index < 0) index = userMusicTracks.length - 1;
    if (index >= userMusicTracks.length) index = 0;
    islandCurrentIndex = index;

    const track = userMusicTracks[islandCurrentIndex];
    if (track.src && track.src.trim().length > 5) {
      if (islandAudio.src !== track.src) {
        islandAudio.src = track.src;
      }
      islandAudio.play().then(() => {
        islandMusicState.isPlaying = true;
        updateIslandUI();
        renderWatchHoneycomb();
      }).catch(err => {
        console.warn("[Audio Play Notice]:", err.message);
        islandMusicState.isPlaying = false;
        updateIslandUI();
        renderWatchHoneycomb();
        showIslandNotice("點擊播放即可開始聆聽");
      });
    } else {
      islandMusicState.isPlaying = false;
      updateIslandUI();
      renderWatchHoneycomb();
      showIslandNotice("此歌曲尚無音訊連結");
    }
  }

  // 暫停目前曲目並更新所有按鈕/氣泡牆的圖示
  function pauseIslandTrack() {
    islandAudio.pause();
    islandMusicState.isPlaying = false;
    updateIslandUI();
    renderWatchHoneycomb();
  }

  // 播放/暫停切換：播放中就暫停；還沒載入過任何歌就從目前索引開始播；否則直接 resume。
  function toggleIslandPlay() {
    if (islandMusicState.isPlaying) {
      pauseIslandTrack();
    } else {
      if (!islandAudio.src || islandAudio.src === "" || islandAudio.src === window.location.href) {
        if (userMusicTracks.length > 0) {
          loadAndPlayTrack(islandCurrentIndex);
        } else {
          showIslandNotice("音樂庫尚無歌曲，請搜尋線上歌曲加入！");
        }
      } else {
        islandAudio.play().then(() => {
          islandMusicState.isPlaying = true;
          updateIslandUI();
          renderWatchHoneycomb();
        }).catch(() => {
          if (userMusicTracks.length > 0) loadAndPlayTrack(islandCurrentIndex);
        });
      }
    }
  }

  // 5. 更新 UI 狀態
  // 把「目前曲目」的資訊同步到三個地方（靈動島膠囊、長按抽屜、全螢幕音樂庫底部列），
  // 並依狀態切換靈動島的 CSS class：expanded(展開抽屜) / playing / paused / idle。
  // 通知(notifying)顯示中不動 class，避免打斷通知動畫。
  function updateIslandUI() {
    const hasLoadedSrc = !!(islandAudio && islandAudio.getAttribute("src") && islandAudio.getAttribute("src").length > 5);
    const activeTrack = hasLoadedSrc ? userMusicTracks[islandCurrentIndex] : null;
    const track = activeTrack || {
      title: "音樂庫",
      artist: "單擊選歌 · 長按音控",
      cover: "https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=300&q=80"
    };

    const durationFormatted = track.duration && track.duration > 0 ? formatIslandTime(track.duration) : "";
    const artistDisplay = durationFormatted ? `${track.artist} · ${durationFormatted}` : track.artist;
    if (titleEl) titleEl.textContent = track.title;
    if (subEl) subEl.textContent = artistDisplay;
    if (coverMini) coverMini.src = track.cover;

    // 長按抽屜內部資訊
    if (drawerTitle) drawerTitle.textContent = track.title;
    if (drawerArtist) drawerArtist.textContent = artistDisplay;
    if (drawerCover) drawerCover.src = track.cover;

    // 浮層底部資訊
    if (watchBarTitle) watchBarTitle.textContent = track.title;
    if (watchBarArtist) watchBarArtist.textContent = artistDisplay;
    if (watchBarCover) watchBarCover.src = track.cover;

    // 同步更新時間軸總長度 (確保與搜尋結果與收藏完全一致)
    if (totTimeEl && (!islandAudio.duration || isNaN(islandAudio.duration)) && durationFormatted) {
      totTimeEl.textContent = durationFormatted;
    }

    // 圖標顯示：播放中顯示暫停圖標 (||)，暫停時顯示播放箭頭 (▶)
    const playIconClass = islandMusicState.isPlaying ? "bi-pause-fill" : "bi-play-fill";
    if (quickPlayIcon) quickPlayIcon.className = `bi ${playIconClass}`;
    if (mainPlayIcon) mainPlayIcon.className = `bi ${playIconClass} fs-5`;
    if (watchBarPlayIcon) watchBarPlayIcon.className = `bi ${playIconClass} fs-5`;

    // 膠囊狀態：暫停時若有曲目資訊則保持 paused 膠囊顯示歌名與播放箭頭，音波停止
    if (!island.classList.contains("notifying")) {
      if (islandMusicState.isExpanded) {
        island.className = "dynamic-island expanded";
      } else if (islandMusicState.isPlaying) {
        island.className = "dynamic-island playing";
      } else if (hasLoadedSrc && (userMusicTracks.length > 0 || islandAudio.currentTime > 0)) {
        island.className = "dynamic-island paused";
      } else {
        island.className = "dynamic-island idle";
      }
    }
  }

  // 6. 開啟與關閉音樂庫全螢幕模態
  // 開啟時鎖住背景捲動(body overflow hidden)，關閉時還原；這個浮層是自己用 display 控制，不是 Bootstrap Modal。
  function openWatchMusicModal() {
    if (!watchModal) return;
    renderWatchHoneycomb();
    watchModal.style.display = "flex";
    watchModal.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
  }

  function closeWatchMusicModal() {
    if (!watchModal) return;
    watchModal.style.display = "none";
    watchModal.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
    if (searchDrawer) searchDrawer.style.display = "none";
  }

  // 7. 長按（Long Press ~450ms）vs 單擊（Click）事件判定
  // 階段 6（第 5 項）：滑鼠右鍵（button !== 0）不觸發開啟音樂庫；觸控長按不因 contextmenu 被破壞
  let islandLongPressTimer = null;
  let isLongPressTriggered = false;
  let activeIslandPointerId = null;

  bar.addEventListener("pointerdown", (e) => {
    if (e.target.closest("#islandQuickPlayBtn")) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    activeIslandPointerId = e.pointerId;
    isLongPressTriggered = false;

    islandLongPressTimer = setTimeout(() => {
      isLongPressTriggered = true;
      islandMusicState.isExpanded = true;
      updateIslandUI();
    }, 450);
  });

  bar.addEventListener("pointerup", (e) => {
    if (islandLongPressTimer) clearTimeout(islandLongPressTimer);
    if (e.target.closest("#islandQuickPlayBtn")) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (activeIslandPointerId !== null && e.pointerId !== activeIslandPointerId) return;
    activeIslandPointerId = null;

    if (!isLongPressTriggered) {
      // 點一下：在當前頁面打開音樂庫
      openWatchMusicModal();
    }
  });

  bar.addEventListener("contextmenu", (e) => {
    if (isLongPressTriggered) e.preventDefault();
  });

  bar.addEventListener("pointerleave", () => {
    if (islandLongPressTimer) clearTimeout(islandLongPressTimer);
    activeIslandPointerId = null;
  });
  bar.addEventListener("pointercancel", () => {
    if (islandLongPressTimer) clearTimeout(islandLongPressTimer);
    activeIslandPointerId = null;
  });

  // 快播與抽屜內按鈕事件
  if (quickPlayBtn) {
    quickPlayBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleIslandPlay();
    });
  }

  if (playToggleBtn) {
    playToggleBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleIslandPlay();
    });
  }

  if (prevBtn) {
    prevBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      loadAndPlayTrack(islandCurrentIndex - 1);
    });
  }

  if (nextBtn) {
    nextBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      loadAndPlayTrack(islandCurrentIndex + 1);
    });
  }

  if (closeDrawerBtn) {
    closeDrawerBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      islandMusicState.isExpanded = false;
      updateIslandUI();
    });
  }

  if (openWatchBtn) {
    openWatchBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      islandMusicState.isExpanded = false;
      updateIslandUI();
      openWatchMusicModal();
    });
  }

  const islandStopBtn = document.getElementById("islandStopBtn");
  if (islandStopBtn) {
    islandStopBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      stopAndCloseIslandMusic();
    });
  }

  // 音量拉桿
  if (volumeSlider) {
    volumeSlider.addEventListener("input", (e) => {
      const val = parseFloat(e.target.value);
      islandAudio.volume = val;
    });
  }

  // 點擊島外部收起長按抽屜
  document.addEventListener("click", (e) => {
    if (islandMusicState.isExpanded && !e.target.closest("#dynamicIslandContainer")) {
      islandMusicState.isExpanded = false;
      updateIslandUI();
    }
  });

  // 浮層事件綁定
  if (watchBackdrop) watchBackdrop.addEventListener("click", closeWatchMusicModal);
  if (watchCloseBtn) watchCloseBtn.addEventListener("click", closeWatchMusicModal);
  if (watchBarPlayBtn) watchBarPlayBtn.addEventListener("click", toggleIslandPlay);
  if (watchBarPrevBtn) watchBarPrevBtn.addEventListener("click", () => loadAndPlayTrack(islandCurrentIndex - 1));
  if (watchBarNextBtn) watchBarNextBtn.addEventListener("click", () => loadAndPlayTrack(islandCurrentIndex + 1));
  const watchBarStopBtn = document.getElementById("watchBarStopBtn");
  if (watchBarStopBtn) watchBarStopBtn.addEventListener("click", stopAndCloseIslandMusic);

  // 8. 開源線上真實歌曲搜尋與原曲播放 (借鏡 APlayer/Meting 架構)
  // kw：搜尋關鍵字。向自家伺服器 /api/user/music/search?q= 查詢（失敗改試 /api/music/search），
  // 伺服器負責去外部音樂來源找歌，避免瀏覽器跨網域限制。
  // 每筆結果做成一張卡片，有「試聽」(直接播放)與「收藏」(加進自己的音樂庫並存伺服器)兩顆按鈕。
  async function performOnlineMusicSearch(kw) {
    if (!kw || !kw.trim()) return;
    kw = kw.trim();
    if (searchDrawer) searchDrawer.style.display = "block";
    if (searchList) {
      searchList.innerHTML = `
        <div class="text-center text-white-50 py-3 w-100 col-12">
          <span class="spinner-border spinner-border-sm text-info me-2"></span>
          正在線上搜尋真實原聲歌曲 [${kw}]...
        </div>
      `;
    }

    try {
      // 雙通道自動重試：優先走 /api/user/music/search，備援 /api/music/search
      let res = await fetch(`/api/user/music/search?q=${encodeURIComponent(kw)}`);
      if (!res.ok) {
        res = await fetch(`/api/music/search?q=${encodeURIComponent(kw)}`);
      }
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || `伺服器回應異常 (${res.status})`);
      }
      const json = await res.json();
      const list = (json.tracks && Array.isArray(json.tracks)) ? json.tracks : [];

      if (!searchList) return;
      if (list.length === 0) {
        searchList.innerHTML = `<div class="text-white-50 small py-3 col-12 text-center">找不到與「${kw}」相關的線上歌曲</div>`;
        return;
      }

      searchList.innerHTML = "";
      list.forEach(item => {
        const card = document.createElement("div");
        card.className = "watch-search-card";
        const durationText = item.duration && item.duration > 0 ? formatIslandTime(item.duration) : "--:--";
        card.innerHTML = `
          <img src="${item.cover}" class="watch-search-thumb" alt="${item.title}" loading="lazy" referrerpolicy="no-referrer" data-fallback-src="https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=100&q=80" />
          <div class="flex-grow-1 wl-min-w-0">
            <div class="fw-bold text-white small text-truncate mb-1" title="${item.title}">${item.title}</div>
            <div class="d-flex align-items-center gap-2 fs-xs">
              <span class="badge bg-info-subtle text-info border border-info border-opacity-25 px-2 py-1 rounded-pill font-monospace wl-music-duration-badge">
                <i class="bi bi-clock me-1"></i>${durationText}
              </span>
              <span class="text-white-50 text-truncate" title="${item.artist} · ${item.album || '單曲'}">${item.artist} · ${item.album || '單曲'}</span>
            </div>
          </div>
          <div class="d-flex align-items-center gap-1 flex-shrink-0 ms-1">
            <button type="button" class="btn btn-sm btn-outline-info rounded-pill px-2 py-0 fs-xs watch-listen-btn" title="試聽此首原曲">
              <i class="bi bi-play-fill me-1"></i>試聽
            </button>
            <button type="button" class="btn btn-sm btn-info text-white rounded-pill px-2 py-0 fs-xs watch-fav-btn" title="收藏至音樂庫">
              <i class="bi bi-star-fill me-1"></i>收藏
            </button>
          </div>
        `;

        // 點擊「試聽」：直接播放這首歌的真實原聲音訊
        const listenBtn = card.querySelector(".watch-listen-btn");
        listenBtn.addEventListener("click", () => {
          islandAudio.src = item.src;
          const previewDuration = item.duration && item.duration > 0 ? formatIslandTime(item.duration) : "";
          islandAudio.play().then(() => {
            islandMusicState.isPlaying = true;
            if (watchBarTitle) watchBarTitle.textContent = item.title;
            if (watchBarArtist) watchBarArtist.textContent = previewDuration ? `${item.artist} · ${previewDuration}` : item.artist;
            if (watchBarCover) watchBarCover.src = item.cover;
            if (titleEl) titleEl.textContent = item.title;
            if (subEl) subEl.textContent = previewDuration ? `${item.artist} · ${previewDuration}` : item.artist;
            if (coverMini) coverMini.src = item.cover;
            if (drawerTitle) drawerTitle.textContent = item.title;
            if (drawerArtist) drawerArtist.textContent = previewDuration ? `${item.artist} · ${previewDuration}` : item.artist;
            if (drawerCover) drawerCover.src = item.cover;
            if (totTimeEl && previewDuration) totTimeEl.textContent = previewDuration;
            updateIslandUI();
            showIslandNotice(`正在試聽原曲：${item.title}`);
          }).catch(err => {
            console.warn("[Listen Audio Error]:", err);
            islandMusicState.isPlaying = false;
            updateIslandUI();
            showIslandNotice("點擊播放即可開始聆聽");
          });
        });

        // 點擊「⭐ 收藏」：將真實歌曲儲存至 NeDB 並動態加入氣泡網格
        const favBtn = card.querySelector(".watch-fav-btn");
        favBtn.addEventListener("click", async () => {
          const newTrack = {
            id: item.id || genId("track"),
            title: item.title,
            artist: item.artist,
            cover: item.cover,
            src: item.src,
            duration: item.duration || 0
          };

          const exists = userMusicTracks.some(t => t.id === newTrack.id || (t.title === newTrack.title && t.artist === newTrack.artist));
          if (!exists) {
            userMusicTracks.unshift(newTrack);
            await saveMusicToNeDB(userMusicTracks);
            renderWatchHoneycomb();
            favBtn.className = "btn btn-sm btn-success text-white rounded-pill px-2 py-0 fs-xs";
            favBtn.innerHTML = `<i class="bi bi-check-lg me-1"></i>已收藏`;
            showIslandNotice(`已收藏 [${item.title}] 至音樂庫！`);
          } else {
            showIslandNotice(`[${item.title}] 已在您的音樂庫中`);
          }
        });

        searchList.appendChild(card);
      });
    } catch (e) {
      if (searchList) {
        searchList.innerHTML = `<div class="text-danger small py-3 col-12 text-center">搜尋發生錯誤：${e.message}</div>`;
      }
    }
  }

  if (searchBtn && searchInput) {
    searchBtn.addEventListener("click", () => performOnlineMusicSearch(searchInput.value));
    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") performOnlineMusicSearch(searchInput.value);
    });
  }

  if (closeSearchBtn && searchDrawer) {
    closeSearchBtn.addEventListener("click", () => {
      searchDrawer.style.display = "none";
    });
  }

  // 快捷推薦標籤
  const quickTags = document.querySelectorAll(".watch-tag-pill");
  quickTags.forEach(pill => {
    pill.addEventListener("click", () => {
      const kw = pill.getAttribute("data-kw");
      if (searchInput) searchInput.value = kw;
      performOnlineMusicSearch(kw);
    });
  });

  // 9. 動態島提示訊息
  // 音樂模組專用的簡易通知，借用靈動島的通知膠囊顯示一段文字。
  function showIslandNotice(text) {
    if (!island) return;
    const notifText = document.getElementById("islandNotifText");
    if (notifText) notifText.textContent = text;
    presentIslandNotification(island);
  }

  // 10. 音訊時間軸與真實狀態雙向同步 (Single Source of Truth)
  // 為什麼監聽 audio 本身的 play/pause 事件：播放狀態可能被別的來源改變（如影片互斥暫停、瀏覽器媒體鍵），
  // 以 audio 物件的真實事件為準來更新畫面，才不會畫面與實際狀態不一致。
  islandAudio.addEventListener("play", () => {
    islandMusicState.isPlaying = true;
    updateIslandUI();
    renderWatchHoneycomb();
  });

  islandAudio.addEventListener("pause", () => {
    islandMusicState.isPlaying = false;
    updateIslandUI();
    renderWatchHoneycomb();
  });

  islandAudio.addEventListener("error", (e) => {
    console.warn("[islandAudio Error]: 音訊串流或解碼失敗", e);
    islandMusicState.isPlaying = false;
    updateIslandUI();
    renderWatchHoneycomb();
  });

  // 音訊載入後，以真實解碼時長作為權威依據，同步副標題與進度條，消除時間落差
  islandAudio.addEventListener("loadedmetadata", () => {
    if (islandAudio.duration && !isNaN(islandAudio.duration) && isFinite(islandAudio.duration)) {
      const realSeconds = Math.round(islandAudio.duration);
      if (userMusicTracks[islandCurrentIndex]) {
        userMusicTracks[islandCurrentIndex].duration = realSeconds;
      }
      if (totTimeEl) totTimeEl.textContent = formatIslandTime(realSeconds);
      updateIslandUI();
    }
  });

  islandAudio.addEventListener("timeupdate", () => {
    if (curTimeEl) curTimeEl.textContent = formatIslandTime(islandAudio.currentTime);
    if (totTimeEl && islandAudio.duration && isFinite(islandAudio.duration)) {
      totTimeEl.textContent = formatIslandTime(islandAudio.duration);
    }
    if (progressFill && islandAudio.duration && isFinite(islandAudio.duration)) {
      const pct = (islandAudio.currentTime / islandAudio.duration) * 100;
      progressFill.style.width = `${pct}%`;
    }
  });

  // 歌曲播完：依播放模式決定下一步（單曲循環／隨機（避免重複同一首）／清單循環）
  islandAudio.addEventListener("ended", () => {
    if (islandPlayMode === "repeat-1") {
      // 單曲循環：回到開頭繼續播放
      islandAudio.currentTime = 0;
      islandAudio.play().catch(() => {});
    } else if (islandPlayMode === "shuffle") {
      // 隨機播放：自音樂庫中隨機挑選一首
      if (userMusicTracks.length <= 1) {
        islandAudio.currentTime = 0;
        islandAudio.play().catch(() => {});
      } else {
        let randIdx = Math.floor(Math.random() * userMusicTracks.length);
        if (randIdx === islandCurrentIndex) {
          randIdx = (randIdx + 1) % userMusicTracks.length;
        }
        loadAndPlayTrack(randIdx);
      }
    } else {
      // 清單循環：下一首，至結尾循環回第一首
      loadAndPlayTrack(islandCurrentIndex + 1);
    }
  });

  if (progressBar) {
    progressBar.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!islandAudio.duration) return;
      const rect = progressBar.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const pct = Math.max(0, Math.min(1, clickX / rect.width));
      islandAudio.currentTime = pct * islandAudio.duration;
    });
  }

  // 點擊進度條跳轉：用點擊位置佔進度條寬度的比例，換算成要跳到的秒數
  // 首次自 NeDB 載入音樂數據 (若空則留白)
  loadMusicFromNeDB();
}

// 腳本載入時 DOM 可能還沒好(loading)也可能已好(例如無縫換頁後)，兩種情況都要確保初始化剛好執行一次。
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initDynamicIslandMusic);
} else {
  initDynamicIslandMusic();
}

// ==========================================
// 7. ACG 專用模組邏輯 (Kazumi / Tachimanga / Legado)
// ==========================================
// --- 0. Kazumi 播放來源規則引擎 (仿 Kazumi 原生播放來源抽屜) ---
// Kazumi 是一款動漫聚合播放器的概念：輸入片名後，同時到多個「播放來源網站」搜尋，
// 使用者再選擇來源、選集數播放。這裡的 id 會當成參數傳給伺服器 /api/kazumi/rule-search。
// 階段 6（第 9 項）：不再預設內建 AGE／Girigirilove／7sefun 三個動畫規則，
// 改由使用者於「自訂來源規則 → 從 KazumiRules 匯入」一鍵匯入並隨時更新。
const KAZUMI_SOURCES = [];

// 內建來源 + 使用者自訂的 Kazumi XPath 規則 (js/custom-rules.js)
function getKazumiSources() {
  const custom =
    window.CustomRules && typeof window.CustomRules.animeSources === "function"
      ? window.CustomRules.animeSources()
      : [];
  return KAZUMI_SOURCES.concat(custom);
}

// Kazumi 來源彈窗的執行期狀態：目前搜尋的片名、封面、每個來源的搜尋狀態與結果(Map，key 是來源 id)、目前選的集數。
let kazumiState = {
  title: "",
  cover: "",
  sources: new Map(), // id -> { status: 'loading'|'done'|'empty'|'error', results: [], expanded: false, episodes: {} }
  currentEpisode: null,
};

// 安全開啟動畫播放來源 (透過 bookmark ID 查詢物件，徹底解決 title 內含撇號/引號破壞 HTML onclick 的問題)
window.playAnimeBookmark = function (id) {
  const item = state.bookmarks.find((b) => b.id === id);

  if (!item) {
    showToast("找不到該動畫收藏資訊", "bi-exclamation-circle text-warning");

    return;
  }

  openKazumiSourceModal(item.title, item.cover || "");
};

// 安全開啟影片播放 (透過 ID)
window.playVideoBookmark = function (id) {
  const item = state.bookmarks.find((b) => b.id === id);

  if (!item) return;

  openKazumiPlayer(item.title, item.url);
};

// 安全開啟漫畫閱讀 (透過 ID)
window.readMangaBookmark = function (id) {
  const item = state.bookmarks.find((b) => b.id === id);

  if (!item) return;

  openTachimangaReader(item.title);
};

// 以下三個 *FromElement 函式：把資料放在 HTML 的 data-* 屬性，再由元素傳入讀取，
// 這樣標題含單引號/雙引號時也不會弄壞 onclick="..." 的字串。
// 從 DOM 元素安全讀取屬性開啟 Kazumi 來源
window.openKazumiFromElement = function (el) {
  const title = el.getAttribute("data-title") || "";
  const cover = el.getAttribute("data-cover") || "";

  openKazumiSourceModal(title, cover);
};

// 從 DOM 元素安全讀取屬性收藏 Bangumi
window.collectBangumiFromElement = function (el) {
  const title = el.getAttribute("data-title") || "";
  const url = el.getAttribute("data-url") || "";
  const cover = el.getAttribute("data-cover") || "";

  collectBangumiAnime(title, url, cover);
};

// 從 DOM 元素安全啟動觀看
window.watchKazumiFromElement = function (el) {
  const title = el.getAttribute("data-title") || "";
  const detailUrl = el.getAttribute("data-url") || "";
  const source = el.getAttribute("data-source") || "";

  watchKazumiAnime(title, detailUrl, source);
};

// 從來源 Modal 重新檢索番劇
window.searchKazumiFromModal = function (q) {
  if (!q || !q.trim()) return;

  openKazumiSourceModal(q.trim(), kazumiState.cover);
};

// 智能獲取備用封面（優先反查書籤庫真實封面，無符合則使用中性 SVG 海報，絕不使用無關手辦圖）
window.getFallbackAnimeCover = function (title = "", platform = "") {
  if (
    title &&
    window.state &&
    Array.isArray(window.state.bookmarks) &&
    window.state.bookmarks.length > 0
  ) {
    const cleanT = title.trim().toLowerCase();

    const found = window.state.bookmarks.find(
      (b) =>
        b &&
        b.title &&
        (b.title.toLowerCase().includes(cleanT) ||
          cleanT.includes(b.title.toLowerCase())) &&
        b.cover &&
        !b.cover.includes("photo-1578632767115"),
    );

    if (found && found.cover) return found.cover;
  }

  if (platform === "youtube") {
    return "data:image/svg+xml;charset=UTF-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='320' height='180' viewBox='0 0 320 180'%3E%3Crect fill='%231f2937' width='320' height='180'/%3E%3Cpath fill='%23ef4444' d='M180 90l-30-17.3v34.6z'/%3E%3Ctext x='50%25' y='80%25' fill='%239ca3af' font-family='system-ui,sans-serif' font-size='13' font-weight='bold' text-anchor='middle'%3EYouTube 影片%3C/text%3E%3C/svg%3E";
  }

  if (platform === "bilibili") {
    return "data:image/svg+xml;charset=UTF-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='320' height='180' viewBox='0 0 320 180'%3E%3Crect fill='%231e293b' width='320' height='180'/%3E%3Cpath fill='%2300aeec' d='M140 70h40v30h-40z'/%3E%3Ctext x='50%25' y='75%25' fill='%2300aeec' font-family='system-ui,sans-serif' font-size='14' font-weight='bold' text-anchor='middle'%3EBilibili 影片%3C/text%3E%3C/svg%3E";
  }

  return "data:image/svg+xml;charset=UTF-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='320' height='450' viewBox='0 0 320 450'%3E%3Crect fill='%231e293b' width='320' height='450'/%3E%3Ccircle cx='160' cy='200' r='50' fill='%23dc2626' opacity='0.8'/%3E%3Cpolygon points='150,180 180,200 150,220' fill='%23ffffff'/%3E%3Ctext x='50%25' y='70%25' fill='%23e2e8f0' font-family='system-ui,sans-serif' font-size='18' font-weight='bold' text-anchor='middle'%3E動漫影片%3C/text%3E%3C/svg%3E";
};

// 開啟「播放來源」彈窗並對所有來源同時發動搜尋（Kazumi 的核心入口）。
// 步驟：1) 決定封面（沒有就先用備用圖，並背景呼叫 /api/bangumi/search 補官方海報、順便更新觀看紀錄的封面）
//       2) 為每個來源建立 loading 狀態 -> renderSourceList 畫出清單
//       3) forEach 同時對每個來源呼叫 fetchRuleSearch（不用 await，所以是「並發」）
//       4) 顯示 Bootstrap Modal。沒給片名就顯示空狀態讓使用者自己輸入。
window.openKazumiSourceModal = function (animeTitle = "", animeCover = "") {
  const title = (animeTitle || "").trim();
  kazumiState.title = title;
  let cover = animeCover;

  if (!cover || cover.includes("photo-1578632767115")) {
    cover = window.getFallbackAnimeCover(title, "anime");
  }

  kazumiState.cover = cover;
  const titleEl = document.getElementById("kazumiSourceTitle");
  const coverEl = document.getElementById("kazumiSourceCover");
  const summaryEl = document.getElementById("kazumiSourceSummary");
  const kwInput = document.getElementById("kazumiModalKeywordInput");

  if (coverEl) coverEl.src = kazumiState.cover;

  if (kwInput) kwInput.value = title;

  // 若尚未取得真實封面，非同步向 Bangumi API 搜尋補全官方高清海報
  if (title && (!animeCover || animeCover.includes("photo-1578632767115"))) {
    fetch(`/api/bangumi/search?q=${encodeURIComponent(title)}&type=2`)
      .then((r) => r.json())
      .then((res) => {
        if (
          res.success &&
          res.data &&
          Array.isArray(res.data.data) &&
          res.data.data.length > 0
        ) {
          const match =
            res.data.data.find(
              (s) =>
                (s.name_cn &&
                  (s.name_cn.trim() === title ||
                    s.name_cn.includes(title) ||
                    title.includes(s.name_cn))) ||
                (s.name &&
                  (s.name.trim() === title ||
                    s.name.includes(title) ||
                    title.includes(s.name))),
            ) || res.data.data[0];

          const realImg =
            (match.images &&
              (match.images.large ||
                match.images.common ||
                match.images.medium ||
                match.images.small)) ||
            match.image ||
            "";

          if (realImg) {
            kazumiState.cover = realImg;

            if (coverEl) coverEl.src = realImg;

            let hist = window.getWatchHistoryList
              ? window.getWatchHistoryList()
              : [];
            let updated = false;

            hist.forEach((h) => {
              if (
                h.platform === "anime" &&
                (h.title === title ||
                  h.title.includes(title) ||
                  title.includes(h.title))
              ) {
                if (
                  !h.cover ||
                  h.cover.includes("photo-1578632767115") ||
                  h.cover.startsWith("data:image/svg")
                ) {
                  h.cover = realImg;
                  updated = true;
                }
              }
            });

            if (updated) {
              window.writeWatchHistoryStore(hist);

              if (typeof window.renderAnimeHistoryStandby === "function")
                window.renderAnimeHistoryStandby();

              if (typeof window.renderWatchHistoryGrid === "function")
                window.renderWatchHistoryGrid();
            }
          }
        }
      })
      .catch(() => {});
  }

  if (title) {
    if (titleEl) titleEl.textContent = title;

    const sources = getKazumiSources();

    if (summaryEl)
      summaryEl.textContent = `${sources.length} 個來源 · 正在檢索...`;

    kazumiState.sources = new Map(
      sources.map((s) => [
        s.id,
        { status: "loading", results: [], expanded: false, episodes: {} },
      ]),
    );

    renderSourceList();

    // 同步並發向後端請求各來源
    sources.forEach((s) => fetchRuleSearch(s.id, title));
  } else {
    if (titleEl) titleEl.textContent = "動漫播放來源檢索";

    if (summaryEl) summaryEl.textContent = "請輸入動漫片名檢索播放來源";

    kazumiState.sources = new Map(
      getKazumiSources().map((s) => [
        s.id,
        { status: "empty", results: [], expanded: false, episodes: {} },
      ]),
    );

    renderSourceList();
  }

  // 自訂「搜尋跳轉」規則：在來源清單上方多一排一鍵跳轉按鈕
  if (window.CustomRules) window.CustomRules.onAnimeSearch(title);

  const modalEl = document.getElementById("kazumiSourceModal");

  if (modalEl) {
    bootstrap.Modal.getOrCreateInstance(modalEl).show();
  }
};

// 向單一來源搜尋片名。內建來源走 GET /api/kazumi/rule-search?q=片名&source=來源id（伺服器代為爬取），
// 使用者自訂規則的來源則在瀏覽器端用 CustomRules 處理。
// 第 31 項：「播放來源」視窗的 AI 解說。片名用目前搜尋的關鍵字，簡介附上各來源搜到的作品名稱，
// 讓 AI 說明這部作品在講什麼、哪一筆是正篇／劇場版／OVA（沿用 AiSummary.explain 的 API 與視窗）。
window.explainKazumiSources = function () {
  const kw = document.getElementById("kazumiModalKeywordInput");
  const title = ((kw && kw.value) || kazumiState.title || "").trim();
  if (!title || !window.AiSummary) return;
  const names = [];
  if (kazumiState.sources instanceof Map) {
    kazumiState.sources.forEach((s) => (s.results || []).forEach((r) => {
      const t = r && String(r.title || "").trim();
      if (t && !names.includes(t)) names.push(t);
    }));
  }
  const desc = names.length
    ? `播放來源搜到的作品名稱：${names.slice(0, 30).join("、")}。請順便說明這些名稱裡哪個是正篇（TV 版）、哪些是劇場版、OVA 或續作。`
    : "";
  window.AiSummary.explain({ kind: "anime", title, desc });
};

// 結果寫入 kazumiState.sources 並重畫清單：有結果->done（預設展開）、沒結果->empty、例外->error。
async function fetchRuleSearch(sourceId, title) {
  const state = kazumiState.sources.get(sourceId);

  if (!state) return;
  state.status = "loading";

  renderSourceList();

  try {
    let data;

    if (window.CustomRules && window.CustomRules.isCustomSource(sourceId)) {
      data = await window.CustomRules.animeSearch(sourceId, title);
    } else {
      const res = await fetch(
        `/api/kazumi/rule-search?q=${encodeURIComponent(title)}&source=${sourceId}`,
      );

      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      data = await res.json();
    }

    const results = Array.isArray(data.results)
      ? data.results
      : Array.isArray(data)
        ? data
        : [];
    state.results = results;
    state.status = results.length > 0 ? "done" : "empty";

    if (results.length > 0) {
      state.expanded = true; // 預設展開有結果的來源
    }
  } catch (err) {
    console.error(`來源 ${sourceId} 檢索失敗：`, err);
    state.status = "error";
    state.results = [];
  }

  renderSourceList();

  updateSourceSummary();
}

// 更新彈窗上方的摘要文字：「N 個來源 · 正在檢索… / 找到 X 個作品 / 無符合結果」
function updateSourceSummary() {
  const summaryEl = document.getElementById("kazumiSourceSummary");

  if (!summaryEl) return;
  const total = getKazumiSources().length;

  const loading = [...kazumiState.sources.values()].some(
    (s) => s.status === "loading",
  );

  const found = [...kazumiState.sources.values()]
    .filter((s) => s.status === "done")
    .reduce((sum, s) => sum + s.results.length, 0);
  let text = `${total} 個來源 · `;

  if (loading) text += "正在檢索...";
  else if (found > 0) text += `找到 ${found} 個作品`;
  else text += "無符合結果";
  summaryEl.textContent = text;
}

// 依 kazumiState 把每個來源畫成一張可展開的卡片：標題列(狀態徽章) + 搜尋結果列表。
// 每筆結果有「收藏」「Bangumi 狀態」「取得選集」按鈕；第一筆結果會自動載入選集，省一次點擊。
// 狀態改變(展開/收合/搜尋完成)就整個重畫，簡單但不需要手動維護每個元素。
function renderSourceList() {
  const list = document.getElementById("kazumiSourceList");

  if (!list) return;
  list.innerHTML = "";

  getKazumiSources().forEach((source) => {
    const state = kazumiState.sources.get(source.id) || {
      status: "loading",
      results: [],
      expanded: false,
    };
    const card = document.createElement("div");

    card.className =
      "border border-secondary rounded-3 bg-black bg-opacity-40 p-3 mb-2";

    // 來源頂部摘要列
    const header = document.createElement("div");

    header.className =
      "d-flex align-items-center justify-content-between flex-wrap gap-2";
    header.style.cursor = state.status === "done" ? "pointer" : "default";
    const badgeHtml = getStatusBadge(state.status, state.results.length);

    header.innerHTML = `
            <div class="d-flex align-items-center gap-2">
                <span class="fw-bold text-light">${escapeHtml(source.name)}</span>
                <small class="ms-1 wl-text-slate-300-fw500">${escapeHtml(source.desc)}</small>
            </div>
            <div class="d-flex align-items-center gap-2">
                ${badgeHtml}
                ${state.status === "done" ? `<i class="bi bi-chevron-${state.expanded ? "up" : "down"} text-white-50"></i>` : ""}
            </div>
        `;

    if (state.status === "done") {
      header.onclick = () => {
        state.expanded = !state.expanded;

        renderSourceList();
      };
    }

    card.appendChild(header);

    // 展開搜尋結果列表
    if (state.expanded && state.status === "done") {
      const resultsBox = document.createElement("div");

      resultsBox.className =
        "mt-3 pt-3 border-top border-secondary d-flex flex-column gap-2";

      state.results.forEach((item, rIdx) => {
        const itemDiv = document.createElement("div");

        itemDiv.className =
          "p-2 rounded-2 bg-dark bg-opacity-50 border border-secondary";

        const statusTagId = `animeBgmStatusTxt_${source.id}_${rIdx}`;
        const itemHeader = document.createElement("div");

        itemHeader.className =
          "d-flex align-items-center justify-content-between flex-wrap gap-2 mb-2";

        itemHeader.innerHTML = `
                    <div class="d-flex align-items-center gap-2 text-truncate wl-max-w-52pct">
                        <span class="badge bg-danger-subtle text-danger px-1">#${rIdx + 1}</span>
                        <span class="fw-semibold text-white small text-truncate" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</span>
                    </div>
                    <div class="d-flex align-items-center gap-1 flex-wrap">
                        <button class="btn btn-xs btn-outline-success text-truncate" ${WLActions.attrs("click", "addAnimeSearchResultToLibrary", [item.title, kazumiState.cover || "", item.detailUrl || ""])} title="收藏作品至個人圖書館">
                            <i class="bi bi-bookmark-plus"></i> +收藏
                        </button>
                        <div class="dropdown d-inline-block">
                            <button class="btn btn-xs btn-outline-info dropdown-toggle d-flex align-items-center gap-1 bookmark-watch-status-btn" type="button" data-bs-toggle="dropdown" aria-expanded="false" title="檢視或更改 Bangumi 狀態">
                                <i class="bi bi-bookmark-heart"></i> <span id="${escapeHtml(statusTagId)}">辨識中...</span>
                            </button>
                            <ul class="dropdown-menu dropdown-menu-dark dropdown-menu-end shadow-sm wl-bgm-dropdown-1060">
                                <li><h6 class="dropdown-header small wl-bgm-dropdown-header">Bangumi 狀態變更</h6></li>
                                <li><a class="dropdown-item" href="#" ${WLActions.attrs("click", "applyBangumiStatusChange", [item.title, 3, false, statusTagId], { prevent: true })}><i class="bi bi-play-circle text-success me-1"></i> 已在看</a></li>
                                <li><a class="dropdown-item" href="#" ${WLActions.attrs("click", "applyBangumiStatusChange", [item.title, 1, false, statusTagId], { prevent: true })}><i class="bi bi-heart text-danger me-1"></i> 想看</a></li>
                                <li><a class="dropdown-item" href="#" ${WLActions.attrs("click", "applyBangumiStatusChange", [item.title, 2, false, statusTagId], { prevent: true })}><i class="bi bi-check2-circle text-primary me-1"></i> 已看過</a></li>
                            </ul>
                        </div>
                        <button class="btn btn-xs btn-outline-danger" id="epBtn_${source.id}_${rIdx}">
                            <i class="bi bi-list-ul"></i> 取得選集
                        </button>
                    </div>
                `;

        setTimeout(() => {
          checkAndRenderBangumiStatus(item.title, 2, statusTagId);
        }, 20);
        const epContainer = document.createElement("div");
        epContainer.id = `episodes_${source.id}_${rIdx}`;
        epContainer.className = "d-flex flex-wrap gap-1 mt-2";

        const fetchEpisodesBtn = itemHeader.querySelector(
          `#epBtn_${source.id}_${rIdx}`,
        );

        fetchEpisodesBtn.onclick = (e) => {
          e.stopPropagation();

          loadEpisodesForSource(
            source.id,
            rIdx,
            item,
            epContainer,
            fetchEpisodesBtn,
          );
        };

        // 自動為第一個搜尋結果載入選集，體驗極佳！
        if (rIdx === 0 && (!state.episodes || !state.episodes[rIdx])) {
          setTimeout(() => {
            loadEpisodesForSource(
              source.id,
              rIdx,
              item,
              epContainer,
              fetchEpisodesBtn,
            );
          }, 50);
        } else if (state.episodes && state.episodes[rIdx]) {
          renderEpisodeButtons(
            source.id,
            item,
            state.episodes[rIdx],
            epContainer,
          );
          fetchEpisodesBtn.innerHTML = `<i class="bi bi-check-circle"></i> 共 ${state.episodes[rIdx].length} 集`;
        }

        itemDiv.appendChild(itemHeader);

        itemDiv.appendChild(epContainer);

        resultsBox.appendChild(itemDiv);
      });

      card.appendChild(resultsBox);
    }

    list.appendChild(card);
  });
}

// 依來源狀態回傳對應的徽章 HTML（檢索中 / 找到 N 個 / 無結果 / 連線異常）
function getStatusBadge(status, count) {
  switch (status) {
    case "loading":
      return `<span class="badge bg-secondary"><span class="spinner-border spinner-border-sm me-1 wl-spinner-xs"></span>檢索中...</span>`;

    case "done":
      return `<span class="badge bg-success">找到 ${count} 個作品</span>`;

    case "empty":
      return `<span class="badge border text-white-50 wl-bgm-status-empty">無符合結果</span>`;

    case "error":
      return `<span class="badge bg-danger">來源連線異常</span>`;

    default:
      return "";
  }
}

// 取得某筆搜尋結果的集數清單。參數：來源 id、結果索引、結果物件(含 detailUrl)、放集數按鈕的容器、觸發的按鈕。
// 呼叫 GET /api/kazumi/rule-episodes?detailUrl=...（伺服器解析作品頁），成功後快取到 state.episodes 並畫出集數按鈕；
// 失敗時按鈕變成「重試」。快取的目的：來源清單重畫時不必再請求一次。
async function loadEpisodesForSource(sourceId, rIdx, item, epContainer, btn) {
  btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span>解析劇集...`;
  btn.disabled = true;

  try {
    let data;

    if (window.CustomRules && window.CustomRules.isCustomSource(sourceId)) {
      data = await window.CustomRules.animeEpisodes(sourceId, item.detailUrl);
    } else {
      const res = await fetch(
        `/api/kazumi/rule-episodes?detailUrl=${encodeURIComponent(item.detailUrl)}`,
      );

      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      data = await res.json();
    }
    const eps = Array.isArray(data.episodes) ? data.episodes : [];
    const state = kazumiState.sources.get(sourceId);

    if (state) {
      if (!state.episodes) state.episodes = {};
      state.episodes[rIdx] = eps;
    }

    renderEpisodeButtons(sourceId, item, eps, epContainer);
    btn.innerHTML = `<i class="bi bi-check-circle"></i> 共 ${eps.length} 集`;
  } catch (err) {
    console.error("載入劇集失敗：", err);
    epContainer.innerHTML = `<div class="text-danger small p-2"><i class="bi bi-exclamation-triangle"></i> 解析選集失敗，請重試</div>`;
    btn.disabled = false;
    btn.innerHTML = `<i class="bi bi-arrow-repeat"></i> 重試`;
  }
}

// 「[線路2] 第05集」→ 線路「線路2」、顯示名稱「第05集」；沒有線路前綴的整份算同一條
function splitEpisodeLine(ep) {
  const raw = String(ep.title || ep.name || "").trim();
  const m = /^\[([^\]]+)\]\s*(.*)$/.exec(raw);
  return { line: m ? m[1] : String(ep.line || ""), name: m ? m[2] || raw : raw };
}

// 依線路分組：回傳 [{ line, episodes:[...] }]，每集的 title 已去掉線路前綴（line 欄位保留）
function groupEpisodesByLine(episodes) {
  const groups = new Map();
  (episodes || []).forEach((ep) => {
    const { line, name } = splitEpisodeLine(ep);
    const key = line || "1";
    if (!groups.has(key)) groups.set(key, { line: key, episodes: [], seen: new Set() });
    const g = groups.get(key);
    const dedupKey = name || ep.playUrl || "";
    if (g.seen.has(dedupKey)) return; // 同一線路內依集數名稱去重
    g.seen.add(dedupKey);
    g.episodes.push({ ...ep, title: name || ep.title, line: key });
  });
  return [...groups.values()].map(({ line, episodes: eps }) => ({ line, episodes: eps }));
}

// 從集數名稱抓出集數（第05集 → 5、18.5 → 18.5），抓不到回傳 null
function episodeNumberOf(ep) {
  const name = splitEpisodeLine(ep || {}).name;
  const m = name.match(/第\s*(\d+(?:\.\d+)?)\s*[話话集]/) || name.match(/(\d+(?:\.\d+)?)/);
  return m ? parseFloat(m[1]) : null;
}

// 把集數畫成按鈕放進 container；點按鈕就呼叫 playRuleEpisode 播放該集。
// 原網站有多條播放線路時，上方先出一排「線路」切換鈕，下面只列目前這條線路的集數（不再一長串全部混在一起）。
// 超過 48 集時預設只顯示前 48 個，並出現「展開/收起」按鈕（狀態存在 container 的 data-expanded 屬性）。
function renderEpisodeButtons(sourceId, animeItem, episodes, container) {
  container.innerHTML = "";

  if (!episodes || episodes.length === 0) {
    container.innerHTML = `<div class="text-secondary small p-2">暫無可用選集</div>`;

    return;
  }

  const groups = groupEpisodesByLine(episodes);
  let current = groups.find((g) => g.line === container.getAttribute("data-line")) || groups[0];

  if (groups.length > 1) {
    const bar = document.createElement("div");
    bar.className = "d-flex flex-wrap align-items-center gap-1 w-100 mb-1";
    bar.innerHTML = `<small class="text-white-50 me-1"><i class="bi bi-signpost-split"></i> 線路</small>`;
    groups.forEach((g) => {
      const b = document.createElement("button");
      b.type = "button";
      const active = g === current;
      b.className = `btn btn-xs ${active ? "btn-info text-dark fw-semibold" : "btn-outline-secondary text-light"}`;
      b.setAttribute("aria-pressed", active ? "true" : "false");
      b.textContent = `${g.line}（${g.episodes.length}）`;
      b.onclick = (e) => {
        e.stopPropagation();
        container.setAttribute("data-line", g.line);
        container.setAttribute("data-expanded", "false");
        renderEpisodeButtons(sourceId, animeItem, episodes, container);
      };
      bar.appendChild(b);
    });
    container.appendChild(bar);
  }

  const uniqueEpisodes = current.episodes;
  const isExpanded = container.getAttribute("data-expanded") === "true";

  const displayEps =
    isExpanded || uniqueEpisodes.length <= 48
      ? uniqueEpisodes
      : uniqueEpisodes.slice(0, 48);

  displayEps.forEach((ep, idx) => {
    const epBtn = document.createElement("button");
    epBtn.className = "btn btn-xs btn-outline-light text-truncate";
    epBtn.style.minWidth = "56px";
    epBtn.textContent = ep.title || `第${idx + 1}話`;
    epBtn.title = groups.length > 1 ? `[${current.line}] ${ep.title}` : ep.title;

    epBtn.onclick = () =>
      playRuleEpisode(sourceId, animeItem, ep, uniqueEpisodes);

    container.appendChild(epBtn);
  });

  if (uniqueEpisodes.length > 48) {
    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = `btn btn-xs ${isExpanded ? "btn-outline-secondary" : "btn-outline-info"} align-self-center text-truncate`;
    toggleBtn.innerHTML = isExpanded
      ? `<i class="bi bi-chevron-double-up"></i> 收起多餘集數`
      : `<i class="bi bi-chevron-double-down"></i> + 尚有 ${uniqueEpisodes.length - 48} 集 (點擊展開)`;
    toggleBtn.onclick = (e) => {
      e.stopPropagation();
      container.setAttribute("data-expanded", isExpanded ? "false" : "true");
      renderEpisodeButtons(sourceId, animeItem, episodes, container);
    };
    container.appendChild(toggleBtn);
  }
}

// 播放指定的一集。參數：來源 id、動畫資訊(title/cover)、該集物件(含 playUrl)、全部集數(給選集抽屜用)。
// 流程：呼叫 GET /api/kazumi/rule-play?playUrl=... 讓伺服器解析出真正的播放器網址(playerUrl)
//       -> 關閉來源彈窗 -> openTheaterWithUrl 開劇院播放
//       -> 若有綁定 Bangumi Token，從集數標題用正規表示式抓出集數，背景回寫觀看進度(失敗不影響播放)。
// sourceId 為空字串代表是從劇院右側選集抽屜換集；此時改看 episode.customSourceId 判斷是不是自訂規則。
async function playRuleEpisode(sourceId, animeItem, episode, allEpisodes) {
  showToast(
    `正在透過 Kazumi Rules 解析「${animeItem.title} - ${episode.title}」...`,
    "bi-broadcast text-danger",
  );

  try {
    // 劇院選集抽屜換集時 sourceId 是空的，自訂規則的集數身上會帶 customSourceId
    const customId = sourceId || episode.customSourceId || "";
    let data;

    if (window.CustomRules && window.CustomRules.isCustomSource(customId)) {
      data = await window.CustomRules.animePlay(customId, episode.playUrl);
    } else {
      const res = await fetch(
        `/api/kazumi/rule-play?playUrl=${encodeURIComponent(episode.playUrl)}`,
      );
      data = await res.json();
    }

    if (data.success && data.playerUrl) {
      const sourceModal = bootstrap.Modal.getInstance(
        document.getElementById("kazumiSourceModal"),
      );

      if (sourceModal) sourceModal.hide();

      const isCustom = !!(window.CustomRules && window.CustomRules.isCustomSource(customId));
      const epData = {
        ...episode,
        isBlockedIframe: data.isBlockedIframe,
        isDirectStream: data.isDirectStream,
        // 自訂規則來源：記下來源 id，防內嵌提示要顯示不同說明
        ...(isCustom ? { customSourceId: customId } : {}),
      };

      const animeCover =
        (animeItem && animeItem.cover) || kazumiState.cover || "";

      openTheaterWithUrl(
        animeItem.title,
        episode.title,
        data.playerUrl,
        allEpisodes,
        epData,
        animeCover,
      );

      // 自動雙向回寫 Bangumi 觀看進度 (若綁定 Token 且為 Bangumi 作品)
      try {
        const token = window.getBangumiToken ? window.getBangumiToken() : null;

        if (token) {
          let subjId = null;

          if (
            animeItem &&
            animeItem.url &&
            /bgm\.tv\/subject\/(\d+)/.test(animeItem.url)
          ) {
            subjId = animeItem.url.match(/bgm\.tv\/subject\/(\d+)/)[1];
          } else if (animeItem && animeItem.title) {
            const matched = state.bookmarks.find(
              (b) =>
                (b.title === animeItem.title ||
                  (b.title && b.title.includes(animeItem.title))) &&
                b.url &&
                /bgm\.tv\/subject\/(\d+)/.test(b.url),
            );

            if (matched)
              subjId = matched.url.match(/bgm\.tv\/subject\/(\d+)/)[1];
          }

          if (subjId) {
            const epMatch = (episode.title || "").match(
              /(?:第\s*(\d+)\s*[話集]|(\d+))/,
            );

            const epNum = epMatch
              ? parseInt(epMatch[1] || epMatch[2], 10)
              : null;

            if (epNum) {
              window.syncEpisodeProgressToBangumi(subjId, null, epNum);
            }
          }
        }
      } catch (syncErr) {
        console.warn("[Bangumi Sync Progress] 忽略非致命錯誤:", syncErr);
      }
    } else {
      throw new Error(data.error || "解析播放器網址失敗");
    }
  } catch (err) {
    console.error("播放失敗：", err);

    showToast(
      `解析「${episode.title}」失敗：${err.message}`,
      "bi-exclamation-octagon text-danger",
    );
  }
}

// hls.js 共用設定：片源 CDN 多在海外（首位元組約 0.5 秒），所以多緩衝一點、起播前先抓第一段，減少卡頓。
const KAZUMI_HLS_CONFIG = {
  enableWorker: true,
  maxBufferLength: 60, // 預設 30 秒：至少先緩衝 60 秒
  maxMaxBufferLength: 180,
  maxBufferSize: 120 * 1000 * 1000, // 預設 60MB
  startFragPrefetch: true,
};

// 開啟「動漫劇院」播放器並開始播放。參數：動畫名、集數名、播放器網址、全部集數、目前集物件、封面。
// 依網址類型選三種播放方式：
//  1) isBlocked：站方禁止被 iframe 內嵌 -> 只顯示「新分頁播放」的備用卡片
//  2) isDirectVideo：.mp4 / .m3u8 直連 -> 用 <video> 原生播放；m3u8 需 hls.js（Safari 原生就支援）
//  3) 其他 -> 用 <iframe> 內嵌對方的播放器頁面
// 另外：存觀看紀錄、重建右側選集清單、啟動彈幕、顯示 Bootstrap 彈窗。
// 階段 6（第 4 項）：切換作品（含歷史紀錄、B站、YouTube、動畫）時，一律先清空右側選集、全螢幕選集、彈幕清單與舊畫面彈幕
function clearTheaterSidePanels(currentTitle = "", currentEpLabel = "") {
  const listContainer = document.querySelector(".episode-list-container");
  if (listContainer) {
    listContainer.innerHTML = currentTitle
      ? `<div class="small text-white-50 p-2 border border-secondary border-opacity-50 rounded-3">
           <div class="fw-semibold text-white text-truncate">${escapeHtml(currentTitle)}</div>
           ${currentEpLabel ? `<div class="mt-1">${escapeHtml(currentEpLabel)}</div>` : ""}
         </div>`
      : '<div class="text-secondary small p-3 text-center w-100" id="kazumiEpisodePlaceholder">請先由來源清單選擇集數開播</div>';
  }
  const fsEpList = document.getElementById("kazumiFsEpisodeList");
  if (fsEpList) fsEpList.innerHTML = "";
  const dmkList = document.getElementById("danmakuListItemsContainer");
  if (dmkList) {
    dmkList.innerHTML = '<div class="text-center py-5 text-white-50 small"><i class="bi bi-chat-dots fs-3 d-block mb-2 text-warning opacity-75"></i><div>正在載入彈幕或本片暫無彈幕</div></div>';
  }
  const dmkOverlay = document.getElementById("danmakuOverlay");
  if (dmkOverlay) dmkOverlay.innerHTML = "";
  const b1 = document.getElementById("dmkListTotalBadge");
  if (b1) b1.textContent = "0 則";
  const b2 = document.getElementById("dmkSidebarCountBadge");
  if (b2) b2.textContent = "0";
  const fsTitle = document.getElementById("kazumiFsTitle");
  if (fsTitle && currentTitle) {
    fsTitle.textContent = currentEpLabel ? `${currentTitle} - ${currentEpLabel}` : currentTitle;
  }
}

function openTheaterWithUrl(
  animeTitle,
  epTitle,
  playerUrl,
  allEpisodes = [],
  currentEp = null,
  animeCover = "",
) {
  clearTheaterSidePanels(animeTitle, epTitle);
  window.currentKazumiPlayingUrl = playerUrl;
  window.currentKazumiAnimeTitle = animeTitle;
  window.currentKazumiEpTitle = epTitle;
  window.currentKazumiEpData = currentEp; // 「切換來源」要用來對到同一集

  if (animeCover) kazumiState.cover = animeCover;

  const coverToSave =
    animeCover ||
    kazumiState.cover ||
    (window.getFallbackAnimeCover
      ? window.getFallbackAnimeCover(animeTitle, "anime")
      : "");

  if (typeof window.saveAnimePlayHistory === "function") {
    window.saveAnimePlayHistory(
      animeTitle,
      coverToSave,
      epTitle,
      playerUrl,
      0,
      0,
    );
  }

  const modalTitle = document.getElementById("animePlayerTitle");

  const isDirectVideo =
    /\.(mp4|m3u8)(\?.*)?$/i.test(playerUrl) ||
    playerUrl.includes(".mp4") ||
    playerUrl.includes(".m3u8") ||
    (currentEp && currentEp.isDirectStream);

  const isBlocked =
    (currentEp && currentEp.isBlockedIframe) ||
    (playerUrl &&
      playerUrl.includes("lmm85.com") &&
      !playerUrl.includes("dp.no3acg.com"));

  if (modalTitle) {
    // 片名放進可截斷的 span（滑過顯示全名），狀態徽章固定在後面不跟著被截掉
    const fullTitle = epTitle ? `${animeTitle} - ${epTitle}` : animeTitle;
    modalTitle.title = fullTitle;
    modalTitle.innerHTML =
      `<span class="text-truncate">${escapeHtml(fullTitle)}</span>` +
      (isBlocked
        ? currentEp && currentEp.customSourceId
          ? `<span class="badge bg-warning-subtle text-warning border border-warning-subtle ms-2 flex-shrink-0 wl-fs-072" title="自訂來源沒有解析出影片網址，請於新分頁觀看"><i class="bi bi-exclamation-triangle-fill"></i> 無法站內播放</span>`
          : `<span class="badge bg-warning-subtle text-warning border border-warning-subtle ms-2 flex-shrink-0 wl-fs-072" title="此來源設有防內嵌保護，請於新分頁觀看"><i class="bi bi-shield-lock-fill"></i> 防內嵌保護</span>`
        : isDirectVideo
          ? `<span class="badge bg-success-subtle text-success border border-success-subtle ms-2 flex-shrink-0 wl-fs-072" title="原生播放器：支援畫面直接點擊暫停/播放與進度條雙向同步"><i class="bi bi-play-circle-fill"></i> 原生同步</span>`
          : `<span class="badge bg-secondary-subtle text-secondary border ms-2 flex-shrink-0 wl-fs-072" title="內嵌播放器：受跨域安全限制，請用【空白鍵 Space】或下方控制條進行同步"><i class="bi bi-window"></i> 內嵌模式</span>`);
  }

  const video = document.getElementById("kazumiVideoPlayer");
  const iframe = document.getElementById("kazumiIframePlayer");
  const iframeWrapper = document.getElementById("kazumiIframeWrapper");
  const placeholder = document.getElementById("kazumiTheaterPlaceholder");
  const fallbackCard = document.getElementById("kazumiBlockedFallback");

  if (placeholder) placeholder.style.display = "none";
  const histBox = document.getElementById("animeRecentHistoryBox");

  if (histBox) histBox.style.display = "none";
  const listContainer = document.querySelector(".episode-list-container");

  if (listContainer) listContainer.style.display = "flex";
  const screenCont = document.getElementById("kazumiScreenContainer");

  if (screenCont) {
    screenCont.classList.remove("is-standby");

    startFsIdleTimer();
  }

  // 處理受 SAMEORIGIN 阻擋之線路（如 lmm85 封鎖）
  if (isBlocked) {
    if (screenCont) screenCont.classList.add("has-blocked-fallback");

    if (window.kazumiHlsInstance) {
      window.kazumiHlsInstance.destroy();
      window.kazumiHlsInstance = null;
    }

    if (video) {
      video.pause();
      video.style.display = "none";
    }

    if (iframeWrapper) iframeWrapper.style.display = "none";

    if (iframe) {
      iframe.src = "";
      iframe.style.display = "none";
    }

    // 自訂規則來源走到這裡，是因為後端沒從播放頁解析出可直接播放的影片網址（不是 lmm85 的防內嵌），提示要說清楚
    const isCustomSource = !!(currentEp && currentEp.customSourceId);
    let customHost = "";
    try {
      customHost = new URL(playerUrl).hostname;
    } catch (_) {}

    if (fallbackCard) {
      fallbackCard.style.display = "block";
      const openBtn = document.getElementById("kazumiBlockedOpenTabBtn");
      const titleEl = fallbackCard.querySelector("h5");
      const msgEl = document.getElementById("kazumiBlockedMessage");

      if (openBtn) openBtn.href = playerUrl;
      if (titleEl)
        titleEl.textContent = isCustomSource ? "無法在站內播放這個自訂來源" : "此播放來源設有防內嵌保護";
      renderKazumiSwitchButtons(currentEp && currentEp.customSourceId);
      if (msgEl)
        msgEl.textContent = isCustomSource
          ? `自訂規則來源（${customHost || "未知網站"}）的播放頁沒有解析出可直接播放的影片網址，可能是網站用 JavaScript 產生播放器，或影片本身已失效。可以在新分頁開啟原網站試試，或切換其他來源。`
          : "此番劇來源（lmm85 / 站方安全源）限制在第三方內嵌播放。請點擊下方按鈕在新分頁順暢開啟，或一鍵切換至其他免跳轉來源！";
    }

    showToast(
      isCustomSource
        ? "💡 這個自訂來源無法在站內播放，請點擊中央【在新分頁開啟播放】或切換其他源"
        : "💡 此集來源因站方安全保護無法直接內嵌，請點擊中央【新分頁播放】或切換其他源！",
      "bi-info-circle-fill text-warning",
    );
  } else if (isDirectVideo) {
    if (screenCont) screenCont.classList.remove("has-blocked-fallback");

    if (fallbackCard) fallbackCard.style.display = "none";

    if (iframeWrapper) iframeWrapper.style.display = "none";

    if (iframe) {
      iframe.src = "";
      iframe.style.display = "none";
    }

    if (video) {
      video.style.display = "block";
      video.controls = false;

      video.removeAttribute("controls");

      // m3u8 是分段串流格式，多數瀏覽器不能直接播，要靠 hls.js 把它轉成瀏覽器能吃的資料；
      // 換集前要先 destroy 舊的 hls 實例，避免記憶體洩漏與兩個串流同時載入。
      if (playerUrl.includes(".m3u8")) {
        if (window.Hls && Hls.isSupported()) {
          if (window.kazumiHlsInstance) {
            window.kazumiHlsInstance.destroy();
          }

          const hls = new Hls(KAZUMI_HLS_CONFIG);

          hls.loadSource(playerUrl);

          hls.attachMedia(video);
          window.kazumiHlsInstance = hls;

          hls.on(Hls.Events.MANIFEST_PARSED, function () {
            video.play().catch(() => {});
          });
        } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
          video.src = playerUrl;
          video.currentTime = 0;

          video.play().catch(() => {});
        } else {
          video.src = playerUrl;
          video.currentTime = 0;

          video.play().catch(() => {});
        }
      } else {
        if (window.kazumiHlsInstance) {
          window.kazumiHlsInstance.destroy();
          window.kazumiHlsInstance = null;
        }

        video.src = playerUrl;
        video.currentTime = 0;

        video.play().catch(() => {});
      }
    }
  } else {
    if (window.kazumiHlsInstance) {
      window.kazumiHlsInstance.destroy();
      window.kazumiHlsInstance = null;
    }

    if (video) {
      video.pause();
      video.style.display = "none";
    }

    if (fallbackCard) fallbackCard.style.display = "none";

    if (iframeWrapper) {
      iframeWrapper.style.display = "block";

      if (playerUrl && playerUrl.includes("bilibili")) {
        iframeWrapper.classList.add("is-bilibili");
      } else {
        iframeWrapper.classList.remove("is-bilibili");
      }
    }

    if (iframe) {
      iframe.style.display = "block";
      iframe.src = playerUrl;
    }
  }

  // 注入動漫劇院右側選集抽屜 (進行集數防重保護)
  if (listContainer && allEpisodes.length > 0) {
    listContainer.innerHTML = "";
    const seen = new Set();
    const uniqueEps = [];

    allEpisodes.forEach((ep) => {
      const key = (ep.title || ep.name || ep.playUrl || "").trim();

      if (!seen.has(key)) {
        seen.add(key);

        uniqueEps.push(ep);
      }
    });

    uniqueEps.forEach((ep) => {
      const isActive = currentEp && currentEp.playUrl === ep.playUrl;
      const btn = document.createElement("button");
      btn.className = `btn btn-sm ${isActive ? "btn-primary active" : "btn-outline-secondary"} ep-btn text-truncate text-start w-100 mb-1`;
      btn.style.width = "100%";
      btn.title = ep.title;
      btn.innerHTML = `<i class="bi bi-play-fill"></i> ${escapeHtml(ep.title)}`;

      btn.onclick = () => {
        playRuleEpisode(
          "",
          { title: animeTitle, cover: coverToSave },
          ep,
          uniqueEps,
        );
      };

      listContainer.appendChild(btn);
    });
  }

  // 啟動彈幕流
  // 用正規表示式 /\d+/ 從集數標題抓第一組數字當集數（抓不到就當第 1 集），彈幕依「片名 + 集數」查詢。
  const epMatch = (epTitle || "").match(/\d+/);
  const epNo = epMatch ? parseInt(epMatch[0], 10) : 1;

  startDanmakuStream(animeTitle, null, epNo);

  const theaterModal = bootstrap.Modal.getOrCreateInstance(
    document.getElementById("animePlayerModal"),
  );

  theaterModal.show();

  setTimeout(() => {
    if (typeof window.applyKazumiVolume === "function")
      window.applyKazumiVolume(false);
  }, 100);
}

// 劇院內一鍵搜尋番劇（支援待命畫面與 Header 搜尋，具備 Bootstrap 5 模態框異步防衝突機制）
// 參數 keyword：片名，沒給就從待命畫面或標題列的搜尋框取值。
// 為什麼要等 hidden.bs.modal：Bootstrap 同時開兩個彈窗會讓遮罩(backdrop)錯亂，
// 所以先關劇院、等「完全關閉」事件觸發後（事件只用一次，觸發後立刻移除監聽）再開來源彈窗。
window.searchAnimeFromTheater = function (keyword) {
  let term = keyword;

  if (!term || typeof term !== "string") {
    const standbyInput = document.getElementById("theaterStandbySearchInput");
    const headerInput = document.getElementById("theaterHeaderSearchInput");

    term =
      (standbyInput && standbyInput.value.trim()) ||
      (headerInput && headerInput.value.trim()) ||
      "";
  }

  term = term.trim();

  if (!term) {
    showToast("請輸入動漫片名進行搜尋！", "bi-info-circle text-info");

    return;
  }

  const theaterModalEl = document.getElementById("animePlayerModal");

  const isShown =
    theaterModalEl &&
    (theaterModalEl.classList.contains("show") ||
      theaterModalEl.style.display === "block");

  if (isShown) {
    const theaterModal =
      bootstrap.Modal.getInstance(theaterModalEl) ||
      bootstrap.Modal.getOrCreateInstance(theaterModalEl);

    // 等待劇院關閉過渡動畫完全結束，避免 Bootstrap 多重 Modal 衝突與 Backdrop 閃退問題
    const onHidden = function () {
      theaterModalEl.removeEventListener("hidden.bs.modal", onHidden);

      setTimeout(() => {
        openKazumiSourceModal(term);
      }, 60);
    };

    theaterModalEl.addEventListener("hidden.bs.modal", onHidden);

    theaterModal.hide();
  } else {
    openKazumiSourceModal(term);
  }
};

// 重置動漫劇院為純淨黑底空白待命狀態
window.resetKazumiTheater = function () {
  if (window.kazumiHlsInstance) {
    window.kazumiHlsInstance.destroy();
    window.kazumiHlsInstance = null;
  }

  const video = document.getElementById("kazumiVideoPlayer");
  const iframe = document.getElementById("kazumiIframePlayer");
  const iframeWrapper = document.getElementById("kazumiIframeWrapper");
  const placeholder = document.getElementById("kazumiTheaterPlaceholder");
  const fallback = document.getElementById("kazumiBlockedFallback");
  const titleEl = document.getElementById("animePlayerTitle");
  const listContainer = document.querySelector(".episode-list-container");
  const standbyInput = document.getElementById("theaterStandbySearchInput");
  const headerInput = document.getElementById("theaterHeaderSearchInput");

  if (standbyInput) standbyInput.value = "";

  if (headerInput) headerInput.value = "";

  if (fallback) fallback.style.display = "none";

  if (video) {
    video.pause();

    video.removeAttribute("src");

    video.load();
    video.style.display = "none";
    video.controls = false;

    video.removeAttribute("controls");
  }

  if (iframeWrapper) iframeWrapper.style.display = "none";

  if (iframe) {
    iframe.src = "";
    iframe.style.display = "none";
  }

  if (placeholder) {
    placeholder.style.display = "block";
  }

  const histBox = document.getElementById("animeRecentHistoryBox");

  if (histBox) {
    histBox.style.display = "flex";

    if (typeof window.renderAnimeHistoryStandby === "function") {
      window.renderAnimeHistoryStandby();
    }
  }

  if (titleEl) {
    titleEl.textContent = "動漫劇院播放器（待命狀態）";
  }

  const container = document.getElementById("kazumiScreenContainer");

  if (container) {
    container.classList.add("is-standby");

    container.classList.remove("fs-controls-hidden");
  }

  if (listContainer) {
    listContainer.style.display = "none";

    listContainer.innerHTML =
      '<div class="text-secondary small p-3 text-center w-100" id="kazumiEpisodePlaceholder">請先由來源清單選擇集數開播</div>';
  }

  if (typeof window.clearAllDanmakuState === "function") {
    window.clearAllDanmakuState();
  }
};

// --- A. Kazumi 動漫劇院播放器 ---
// danmakuInterval：彈幕定時發射的計時器；danmakuEnabled：彈幕開關。
let danmakuInterval = null;

let danmakuEnabled = false; // 彈幕預設關閉

// 開啟播放器播放「一般影片」（書籤的「播放」按鈕呼叫它）。參數 title 標題、src 影片網址。
// 依網址判斷：
//  - 沒有可直接播的網址（或是 bgm.tv 條目頁）-> 轉去「來源檢索」彈窗，或開空白待命劇院
//  - Bilibili -> 向 /api/kazumi/bilibili-playurl 取原生 MP4 串流；失敗退回官方 iframe 內嵌播放器；
//                再向 /api/kazumi/resolve 取真實標題、分 P 選集與封面
//  - YouTube -> 用 youtube-nocookie.com 內嵌，網址參數 controls=0 等是為了隱藏原控制列，改用自製控制列
//  - 其他 -> 當 mp4 之類的原生影片，直接放進 <video>
window.openKazumiPlayer = function (title = "", src = "") {
  // 若無提供直接串流/外嵌網址，一律跳出播放來源檢索抽屜
  if (
    !src ||
    src === "" ||
    src.includes("bgm.tv") ||
    (!src.includes("bilibili") &&
      !src.includes("youtube") &&
      !src.includes("youtu.be") &&
      !src.includes(".mp4") &&
      !src.includes(".m3u8"))
  ) {
    if (title && title.trim()) {
      return openKazumiSourceModal(title);
    }

    // 純空白待命狀態開啟
    resetKazumiTheater();

    const modal = bootstrap.Modal.getOrCreateInstance(
      document.getElementById("animePlayerModal"),
    );

    modal.show();

    return;
  }

  clearTheaterSidePanels(title, "");
  window.currentKazumiPlayingUrl = src;
  window.currentKazumiAnimeTitle = title;
  window.currentKazumiEpTitle = "";
  const modalTitleEl = document.getElementById("animePlayerTitle");
  if (modalTitleEl) modalTitleEl.textContent = title;
  const video = document.getElementById("kazumiVideoPlayer");
  const iframe = document.getElementById("kazumiIframePlayer");
  const iframeWrapper = document.getElementById("kazumiIframeWrapper");
  const placeholder = document.getElementById("kazumiTheaterPlaceholder");

  if (placeholder) placeholder.style.display = "none";
  const histBox = document.getElementById("animeRecentHistoryBox");

  if (histBox) histBox.style.display = "none";
  const listContainer = document.querySelector(".episode-list-container");

  if (listContainer) listContainer.style.display = "flex";
  const screenCont = document.getElementById("kazumiScreenContainer");

  if (screenCont) {
    screenCont.classList.remove("is-standby");

    startFsIdleTimer();
  }

  // 下面用多個正規表示式（match）從網址抓出影片 ID，依序嘗試，用 || 取第一個成功的結果。
  // 辨識是否為 Bilibili 影片 (支援 BV號、av號、番劇 ss/ep 或一般網址)
  const biliMatch =
    src.match(/bilibili\.com\/video\/(BV[a-zA-Z0-9]+)/i) ||
    src.match(/(BV[a-zA-Z0-9]{10})/i) ||
    src.match(/bilibili\.com\/bangumi\/play\/(ss\d+|ep\d+)/i) ||
    (src.includes("bilibili.com") && !src.includes("live.bilibili"));

  // 辨識是否為 YouTube 影片
  const ytMatch = src.match(
    /(?:v=|\/embed\/|\/shorts\/|youtu\.be\/)([a-zA-Z0-9_-]{11})/,
  );

  if (biliMatch) {
    // Bilibili 播放處理：優先請求官方原生 MP4 串流，消除 iframe 裁切黑邊，支援原生音量與進度控制！
    const bvid =
      biliMatch[1] && biliMatch[1].startsWith("BV") ? biliMatch[1] : "";
    const playUrlApi = `/api/kazumi/bilibili-playurl?bvid=${encodeURIComponent(bvid)}&url=${encodeURIComponent(src)}`;

    // 即刻儲存觀看歷史 (使用台灣用語「影片」)
    if (typeof window.saveWatchHistory === "function") {
      window.saveWatchHistory(
        title,
        "",
        "Bilibili 影片",
        src,
        0,
        0,
        "bilibili",
      );
    }

    fetch(playUrlApi)
      .then((r) => r.json())
      .then((res) => {
        if (res.success && res.isDirectStream && res.streamUrl) {
          if (iframeWrapper) iframeWrapper.style.display = "none";

          if (iframe) {
            iframe.src = "";
            iframe.style.display = "none";
          }

          video.style.display = "block";
          video.controls = false;

          video.removeAttribute("controls");
          video.src = res.streamUrl;
          video.currentTime = 0;

          // 即刻同步音量狀態
          if (typeof window.applyKazumiVolume === "function") {
            window.applyKazumiVolume(false);
          }

          video.addEventListener(
            "loadedmetadata",
            () => {
              if (typeof window.applyKazumiVolume === "function")
                window.applyKazumiVolume(false);
            },
            { once: true },
          );

          video.play().catch(() => {});

          showToast(
            "🎉 已成功取得 Bilibili 原生高畫質串流！支援完美原生音量與進度控制！",
            "bi-play-circle-fill text-success",
          );
        } else {
          video.pause();
          video.style.display = "none";

          if (iframeWrapper) {
            iframeWrapper.style.display = "block";

            iframeWrapper.classList.add("is-bilibili");
          }

          iframe.style.display = "block";

          const fallbackUrl =
            res.fallbackIframeUrl ||
            `https://player.bilibili.com/player.html?bvid=${encodeURIComponent(bvid || "BV1xx411c7m9")}&page=1&high_quality=1&as_wide=1&danmaku=0`;
          iframe.src = fallbackUrl;

          setTimeout(() => {
            if (typeof window.applyKazumiVolume === "function")
              window.applyKazumiVolume(false);
          }, 200);

          showToast(
            "已載入 Bilibili 外嵌播放器！",
            "bi-info-circle text-warning",
          );
        }
      })
      .catch(() => {
        video.pause();
        video.style.display = "none";

        if (iframeWrapper) {
          iframeWrapper.style.display = "block";

          iframeWrapper.classList.add("is-bilibili");
        }

        iframe.style.display = "block";
        iframe.src = `https://player.bilibili.com/player.html?bvid=${encodeURIComponent(bvid || "BV1xx411c7m9")}&page=1&high_quality=1&as_wide=1&danmaku=0`;

        setTimeout(() => {
          if (typeof window.applyKazumiVolume === "function")
            window.applyKazumiVolume(false);
        }, 200);
      });

    // 呼叫後端 Kazumi 模組解析真實標題、分P選集、官方高清封面與 CID (若為 BV 影片)
    if (bvid) {
      fetch(`/api/kazumi/resolve?bvid=${bvid}`)
        .then((r) => r.json())
        .then((res) => {
          if (res.success && res.data) {
            const realTitle = res.data.title || title;
            const realCover = res.data.cover || "";

            if (realTitle) {
              window.currentKazumiAnimeTitle = realTitle;
              const tEl = document.getElementById("animePlayerTitle");

              if (tEl) tEl.textContent = realTitle;
            }

            if (realCover) kazumiState.cover = realCover;
            // 第 40 項：記下「這支影片自己的封面」，切換分 P 寫歷史時用它，不用共用的 kazumiState.cover
            kazumiState.biliCover = { bvid, cover: realCover };

            let hist = window.getWatchHistoryList
              ? window.getWatchHistoryList()
              : [];
            let updated = false;

            hist.forEach((h) => {
              if (
                h.platform === "bilibili" &&
                (h.playUrl === src || (bvid && h.playUrl.includes(bvid)))
              ) {
                if (realTitle) h.title = realTitle;

                if (realCover) h.cover = realCover;
                updated = true;
              }
            });

            if (updated) {
              window.writeWatchHistoryStore(hist);

              if (typeof window.renderAnimeHistoryStandby === "function")
                window.renderAnimeHistoryStandby();

              if (typeof window.renderWatchHistoryGrid === "function")
                window.renderWatchHistoryGrid();
            }

            if (
              Array.isArray(res.data.episodes) &&
              res.data.episodes.length > 0
            ) {
              renderKazumiEpisodes(bvid, res.data.episodes);

              if (res.data.episodes[0].cid) {
                startDanmakuStream(
                  realTitle || title,
                  res.data.episodes[0].cid,
                );
              }
            }
          }
        })
        .catch(() => {});
    }
  } else if (ytMatch) {
    // YouTube 官方無 Cookie 安全內嵌播放器 (純淨化：隱藏原控制項、關閉鍵盤衝突)
    const ytId = ytMatch[1];
    const ytCover = `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`;

    if (typeof window.saveWatchHistory === "function") {
      window.saveWatchHistory(
        title,
        ytCover,
        "YouTube 影片",
        src,
        0,
        0,
        "youtube",
      );
    }

    video.pause();
    video.style.display = "none";

    if (iframeWrapper) {
      iframeWrapper.style.display = "block";

      iframeWrapper.classList.remove("is-bilibili");
    }

    iframe.style.display = "block";

    iframe.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
    const originParam = encodeURIComponent(window.location.origin);
    iframe.src = `https://www.youtube-nocookie.com/embed/${ytId}?autoplay=1&enablejsapi=1&origin=${originParam}&widget_referrer=${originParam}&rel=0&controls=0&disablekb=1&iv_load_policy=3&modestbranding=1&playsinline=1`;

    showToast("已載入 YouTube 官方純淨內嵌劇院！", "bi-youtube text-danger");

    setTimeout(() => {
      if (typeof window.applyKazumiVolume === "function")
        window.applyKazumiVolume(false);
    }, 200);
  } else {
    // 原生 HTML5 影片 / 代理串流
    if (typeof window.saveWatchHistory === "function") {
      window.saveWatchHistory(title, "", "原生串流", src, 0, 0, "anime");
    }

    if (iframeWrapper) {
      iframeWrapper.style.display = "none";

      iframeWrapper.classList.remove("is-bilibili");
    }

    iframe.src = "";
    iframe.style.display = "none";
    video.style.display = "block";
    video.controls = false;

    video.removeAttribute("controls");
    video.src = src;
    video.currentTime = 0;

    video.play().catch(() => {});
  }

  const modal = bootstrap.Modal.getOrCreateInstance(
    document.getElementById("animePlayerModal"),
  );

  modal.show();

  setTimeout(() => {
    if (typeof window.applyKazumiVolume === "function")
      window.applyKazumiVolume(false);
  }, 100);

  // 清空彈幕覆蓋層（無預設彈幕）
  clearInterval(danmakuInterval);
  const overlay = document.getElementById("danmakuOverlay");

  if (overlay) overlay.innerHTML = "";
};

// 動態渲染分P選集按鈕
// Bilibili 一支影片可能有多個分 P；為每個分 P 做一顆按鈕，點擊後切換播放、更新觀看紀錄、重新載入該 P 的彈幕。
// 參數 bvid：影片 BV 號；episodes：分 P 陣列（含 page 頁碼、part 名稱、cid 彈幕/串流用 ID）。
function renderKazumiEpisodes(bvid, episodes) {
  const container = document.querySelector(".episode-list-container");

  if (!container) return;
  container.innerHTML = "";

  episodes.forEach((ep, idx) => {
    const btn = document.createElement("button");
    btn.className = `btn btn-sm ${idx === 0 ? "btn-primary active" : "btn-outline-secondary"} ep-btn text-truncate text-start`;
    btn.style.maxWidth = "100%";
    btn.title = ep.part;
    btn.innerHTML = `<i class="bi bi-play-fill"></i> P${ep.page}: ${escapeHtml(ep.part)}`;

    btn.onclick = async () => {
      document.querySelectorAll(".ep-btn").forEach((b) => {
        b.classList.remove("btn-primary", "active");

        b.classList.add("btn-outline-secondary");
      });

      btn.classList.remove("btn-outline-secondary");

      btn.classList.add("btn-primary", "active");

      showToast(
        `正在切換至 P${ep.page}「${ep.part}」...`,
        "bi-play-circle text-info",
      );
      const baseTitle = window.currentKazumiAnimeTitle || "Bilibili 影片";
      const epTitle = `P${ep.page}: ${ep.part}`;
      const tEl = document.getElementById("animePlayerTitle");

      if (tEl) tEl.textContent = `${baseTitle} - ${epTitle}`;

      if (typeof window.saveWatchHistory === "function") {
        window.saveWatchHistory(
          baseTitle,
          (kazumiState.biliCover && kazumiState.biliCover.bvid === bvid && kazumiState.biliCover.cover) || "",
          epTitle,
          `https://www.bilibili.com/video/${bvid}?p=${ep.page}`,
          0,
          0,
          "bilibili",
        );
      }

      // 優先請求原生 MP4 直連串流，支援原生播放器控制
      try {
        const streamRes = await fetch(
          `/api/kazumi/bilibili-playurl?bvid=${bvid}&cid=${ep.cid || 0}`,
        );
        const streamData = await streamRes.json();

        if (
          streamData.success &&
          streamData.isDirectStream &&
          streamData.streamUrl
        ) {
          const video = document.getElementById("kazumiVideoPlayer");
          const iframe = document.getElementById("kazumiIframePlayer");
          const iframeWrapper = document.getElementById("kazumiIframeWrapper");

          if (iframeWrapper) iframeWrapper.style.display = "none";

          if (iframe) {
            iframe.src = "";
            iframe.style.display = "none";
          }

          if (video) {
            video.style.display = "block";
            video.controls = false;

            video.removeAttribute("controls");
            video.src = streamData.streamUrl;
            video.currentTime = 0;

            video.play().catch(() => {});
          }

          showToast(
            `Kazumi: 已切換至 P${ep.page} 原生高畫質串流！`,
            "bi-play-circle-fill text-success",
          );

          createBulletDanmaku(
            `--- 切換至 P${ep.page}「${ep.part}」 ---`,
            "#f59e0b",
          );

          if (ep.cid) startDanmakuStream(ep.part, ep.cid);

          return;
        }
      } catch (e) {}

      // 降級回退至官方內嵌播放器
      const iframe = document.getElementById("kazumiIframePlayer");
      const iframeWrapper = document.getElementById("kazumiIframeWrapper");
      const video = document.getElementById("kazumiVideoPlayer");

      if (video) {
        video.pause();
        video.style.display = "none";
      }

      if (iframeWrapper) {
        iframeWrapper.style.display = "block";

        iframeWrapper.classList.add("is-bilibili");
      }

      if (iframe) {
        iframe.style.display = "block";
        iframe.src = `https://player.bilibili.com/player.html?bvid=${bvid}&page=${ep.page}&high_quality=1&as_wide=1&danmaku=0`;
      }

      showToast(
        `Kazumi: 已切換至 P${ep.page}「${ep.part}」！`,
        "bi-play-circle-fill text-danger",
      );

      createBulletDanmaku(
        `--- 切換至 P${ep.page}「${ep.part}」 ---`,
        "#f59e0b",
      );

      if (ep.cid) {
        startDanmakuStream(ep.part, ep.cid);
      }
    };

    container.appendChild(btn);
  });
}

// 關閉劇院播放器時的清理工作：先存目前觀看進度、清掉控制列隱藏計時器、銷毀 hls 實例、
// 暫停並卸載 <video>（removeAttribute("src") + load() 才能真正停止下載串流）、清空 iframe 網址（停止內嵌播放器聲音）、清彈幕。
window.closeAnimePlayer = function () {
  try {
    if (typeof window.saveCurrentAnimeProgressNow === "function") {
      window.saveCurrentAnimeProgressNow();
    }
  } catch (e) {}

  if (fsHideTimer) {
    clearTimeout(fsHideTimer);
    fsHideTimer = null;
  }

  const cont = document.getElementById("kazumiScreenContainer");

  if (cont) {
    cont.classList.remove("fs-controls-hidden", "has-blocked-fallback");
  }

  if (window.kazumiHlsInstance) {
    window.kazumiHlsInstance.destroy();
    window.kazumiHlsInstance = null;
  }

  const video = document.getElementById("kazumiVideoPlayer");
  const iframe = document.getElementById("kazumiIframePlayer");
  const iframeWrapper = document.getElementById("kazumiIframeWrapper");
  const fallback = document.getElementById("kazumiBlockedFallback");

  if (fallback) fallback.style.display = "none";

  if (video) {
    video.pause();

    video.removeAttribute("src");

    video.load();
    video.controls = false;

    video.removeAttribute("controls");
  }

  if (iframeWrapper) iframeWrapper.style.display = "none";

  if (iframe) iframe.src = ""; // 停止播放

  if (typeof window.clearAllDanmakuState === "function") {
    window.clearAllDanmakuState();
  }
};

// 防內嵌提示卡上的「切換為 ○○」按鈕：列出目前播放來源以外的其他來源（最多 3 個）＋ Bilibili 搜尋
function renderKazumiSwitchButtons(currentSourceId) {
  const box = document.querySelector("#kazumiBlockedFallback .d-flex.flex-wrap");
  if (!box) return;
  box.querySelectorAll("[data-switch-source]").forEach((b) => b.remove());
  const biliBtn = box.querySelector('[data-on-click="quickSwitchKazumiSource"][data-args*="bilibili"]');
  box.querySelectorAll('[data-on-click="quickSwitchKazumiSource"]').forEach((b) => { if (b !== biliBtn) b.remove(); });
  getKazumiSources()
    .filter((s) => s.id !== currentSourceId)
    .slice(0, 3)
    .forEach((s) => {
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.switchSource = s.id;
      b.className = "btn btn-outline-info fw-semibold px-3 py-2 rounded-pill shadow-sm";
      b.innerHTML = `<i class="bi bi-arrow-repeat me-1"></i> 切換為 ${escapeHtml(s.name)}`;
      b.onclick = () => window.quickSwitchKazumiSource(s.id);
      box.insertBefore(b, biliBtn || null);
    });
}

// 一鍵切換來源：直接在目標來源搜尋同一部作品、找到同一集就開播（不再關掉播放器重新搜尋一輪）。
// targetSource 可以是來源 id，也可以是名稱／網域片段（例如 "agedm"）；"bilibili" 則開新分頁搜尋 B 站。
window.quickSwitchKazumiSource = async function (targetSource) {
  const title =
    window.currentKazumiAnimeTitle ||
    kazumiState.title ||
    (document.getElementById("animePlayerTitle")
      ? document
          .getElementById("animePlayerTitle")
          .textContent.split(" - ")[0]
          .trim()
      : "");

  if (!title) {
    showToast(
      "無當前番劇片名可切換來源",
      "bi-exclamation-triangle text-warning",
    );

    return;
  }

  if (targetSource === "bilibili") {
    window.open(
      `https://search.bilibili.com/all?keyword=${encodeURIComponent(title)}`,
      "_blank",
    );

    return;
  }

  const want = String(targetSource || "").toLowerCase();
  const source =
    getKazumiSources().find((s) => s.id === targetSource) ||
    getKazumiSources().find((s) => `${s.name} ${s.desc}`.toLowerCase().includes(want));

  if (!source) {
    showToast("找不到這個來源，請到「自訂規則」確認已匯入", "bi-exclamation-triangle text-warning");
    return;
  }

  const curEp = window.currentKazumiEpData || null;
  const wantNum = episodeNumberOf(curEp || { title: window.currentKazumiEpTitle || "" });
  showToast(`正在切換到 ${source.name}${wantNum ? `（第 ${wantNum} 集）` : ""}…`, "bi-arrow-repeat text-info");

  try {
    // 1) 目標來源的搜尋結果：同一部作品已搜過就沿用，否則現在搜
    if (kazumiState.title !== title || !kazumiState.sources.has(source.id)) {
      if (kazumiState.title !== title) {
        kazumiState.title = title;
        kazumiState.sources = new Map();
      }
      kazumiState.sources.set(source.id, { status: "loading", results: [], expanded: false, episodes: {} });
    }
    let st = kazumiState.sources.get(source.id);
    if (st.status !== "done") {
      await fetchRuleSearch(source.id, title);
      st = kazumiState.sources.get(source.id);
    }
    if (!st || st.status !== "done" || !st.results.length) throw new Error(`${source.name} 找不到「${title}」`);

    // 2) 第一筆結果的集數（有快取就用快取）
    const item = st.results[0];
    let eps = st.episodes && st.episodes[0];
    if (!eps) {
      let data;
      if (window.CustomRules && window.CustomRules.isCustomSource(source.id)) {
        data = await window.CustomRules.animeEpisodes(source.id, item.detailUrl);
      } else {
        const res = await fetch(`/api/kazumi/rule-episodes?detailUrl=${encodeURIComponent(item.detailUrl)}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        data = await res.json();
      }
      eps = Array.isArray(data.episodes) ? data.episodes : [];
      if (!st.episodes) st.episodes = {};
      st.episodes[0] = eps;
    }
    const groups = groupEpisodesByLine(eps);
    if (!groups.length) throw new Error(`${source.name} 沒有可用的集數`);

    // 3) 找同一集：依線路順序找集數相同的那一集；找不到就從第一集開始
    let pick = null;
    if (wantNum !== null) {
      for (const g of groups) {
        const hit = g.episodes.find((e) => episodeNumberOf(e) === wantNum);
        if (hit) { pick = { ep: hit, list: g.episodes }; break; }
      }
    }
    if (!pick) {
      pick = { ep: groups[0].episodes[0], list: groups[0].episodes };
      if (wantNum !== null) showToast(`${source.name} 沒有第 ${wantNum} 集，改從第一集播放`, "bi-info-circle text-warning");
    }

    await playRuleEpisode(source.id, { title, cover: kazumiState.cover || "" }, pick.ep, pick.list);
  } catch (err) {
    console.error("切換來源失敗：", err);
    showToast(`切換失敗：${err.message}`, "bi-exclamation-octagon text-danger");
  }
};

// 關閉當前動畫，退回待命搜尋狀態 (不關閉劇院 Modal)
window.closeCurrentAnime = function () {
  resetKazumiTheater();

  if (typeof window.clearAllDanmakuState === "function") {
    window.clearAllDanmakuState();
  }

  showToast("已關閉當前動畫，回到待命搜尋狀態", "bi-stop-circle text-danger");
};

// ==========================================
// Kazumi 彈幕引擎與設置核心 (外觀/播放/時間軸嚴格對齊)
// ==========================================

// 【本區塊總覽】彈幕 (Danmaku) 引擎：負責「從後端抓彈幕 -> 依影片時間排序 -> 每 200ms 檢查該放哪幾則 -> 在畫面上飄過去」。
// 設定值存在 sessionStorage（關掉分頁就會重置），鍵名為下面的 DANMAKU_SETTINGS_KEY。
const DANMAKU_SETTINGS_KEY = "kazumi_danmaku_settings";

// 彈幕的預設設定；使用者在「彈幕設定」視窗改的值會合併蓋掉這些預設
// 彈幕出廠設定只寫這一份：宣告與「恢復預設」共用（以前兩處各寫一份，恢復預設漏了 sourcePreference）
const DANMAKU_DEFAULTS = Object.freeze({
  sourcePreference: "bilibili", // "bilibili" (免金鑰官方直連) 或 "dandanplay" (需金鑰全網聚合)
  fontSize: 24, // 14 ~ 38 px
  opacity: 100, // 20 ~ 100 %
  displayArea: 100, // 25, 50, 75, 100 %
  lineHeight: 1.6, // 1.0 ~ 2.4
  duration: 8, // 4 ~ 15 秒
  syncSpeed: true, // 跟隨影片倍速
  timeOffset: 0.0, // 彈幕時間校準 (-10.0 ~ +10.0s)
  blockWords: "", // 屏蔽關鍵字 (逗號分隔)
  scrollDanmaku: true,
  topDanmaku: true,
  bottomDanmaku: true,
});
let danmakuConfig = { ...DANMAKU_DEFAULTS };

/**
 * 從 sessionStorage 讀回之前存的彈幕設定，用 Object.assign 合併進 danmakuConfig。
 * 用 try/catch 是因為 JSON 壞掉或瀏覽器禁用儲存時不要讓整個網頁當掉。
 */
function loadDanmakuSettings() {
  try {
    const saved = sessionStorage.getItem(DANMAKU_SETTINGS_KEY);

    if (saved) {
      danmakuConfig = Object.assign(danmakuConfig, JSON.parse(saved));
    }
  } catch (e) {}
}

/** 把目前的 danmakuConfig 存進 sessionStorage，並立刻把新設定套用到畫面 (CSS 變數)。 */
function saveDanmakuSettings() {
  try {
    sessionStorage.setItem(DANMAKU_SETTINGS_KEY, JSON.stringify(danmakuConfig));
  } catch (e) {}

  applyDanmakuConfigToCSS();
}

/**
 * 把設定（字體大小、透明度、行高、飛行時間）寫成 CSS 自訂變數 (--danmaku-xxx) 放到彈幕圖層上，
 * 這樣 CSS 動畫會自動讀到新值，不必逐個彈幕重設樣式。
 * 飛行時間會除以影片倍速：影片 2 倍速時彈幕也飛得快一倍，看起來才同步。
 */
function applyDanmakuConfigToCSS() {
  const overlay = document.getElementById("danmakuOverlay");

  if (!overlay) return;

  overlay.style.setProperty(
    "--danmaku-font-size",
    `${danmakuConfig.fontSize}px`,
  );

  overlay.style.setProperty(
    "--danmaku-opacity",
    `${danmakuConfig.opacity / 100}`,
  );

  overlay.style.setProperty(
    "--danmaku-line-height",
    `${danmakuConfig.lineHeight}`,
  );

  // 計算速度 (若開啟跟隨倍速，依據 video.playbackRate 計算飛行時間)
  const video = document.getElementById("kazumiVideoPlayer");

  const rate =
    video && danmakuConfig.syncSpeed && video.playbackRate > 0
      ? video.playbackRate
      : 1.0;
  const effectiveDuration = (danmakuConfig.duration / rate).toFixed(2);

  overlay.style.setProperty("--danmaku-duration", `${effectiveDuration}s`);
}

// 清除螢幕上現存的所有彈幕
function clearDanmakuScreen() {
  const overlay = document.getElementById("danmakuOverlay");

  if (overlay) overlay.innerHTML = "";
}

// 徹底清空所有彈幕狀態（佇列、畫面、側邊欄列表、徽章、時間軸計時器）
window.clearAllDanmakuState = function () {
  if (danmakuInterval) {
    clearInterval(danmakuInterval);
    danmakuInterval = null;
  }

  clearDanmakuScreen();
  currentDanmakuQueue = [];
  window.currentPlayingAnime = null;
  virtualDanmakuTime = 0;
  lastSyncVideoTime = 0;
  isDanmakuPaused = true;

  // 清空側邊欄彈幕清單與計數徽章
  const container = document.getElementById("danmakuListItemsContainer");

  if (container) {
    container.innerHTML = `
            <div class="text-center py-5 text-white-50 small">
                <i class="bi bi-chat-dots fs-3 d-block mb-2 text-warning opacity-75"></i>
                <div>動漫劇院待命中，未載入彈幕</div>
            </div>
        `;
  }

  const badge = document.getElementById("dmkSidebarCountBadge");

  if (badge) badge.textContent = "0";
  const totalBadge = document.getElementById("dmkListTotalBadge");

  if (totalBadge) totalBadge.textContent = "0 則";
  const srcLabel = document.getElementById("dmkCurrentSourceLabel");

  if (srcLabel) srcLabel.textContent = "來源：待命中";

  // 重設時間軸顯示
  updateDanmakuTimeDisplay(0, 1440);

  updatePlayPauseButtonUI(true);

  // 切回選集列表分頁
  if (typeof window.switchTheaterSidebarTab === "function") {
    window.switchTheaterSidebarTab("episodes");
  }
};

// 彈幕發送與飄字動畫 (支援顯示區域與屏蔽詞過濾)
// 參數：text 文字內容；color 顏色；mode 彈幕類型 (1=滾動、4=底部固定、5=頂部固定，沿用 B 站/彈彈play 的定義)。
// 做法：建立一個 div 放進彈幕圖層，飛行動畫由 CSS 的 .danmaku-bullet 負責，動畫結束後自己移除。
function createBulletDanmaku(text, color = "#ffffff", mode = 1) {
  if (!danmakuEnabled || !text) return;

  // 關鍵字過濾
  if (danmakuConfig.blockWords) {
    const blocked = danmakuConfig.blockWords.split(/[,，\s]+/).filter(Boolean);

    if (blocked.some((word) => text.includes(word))) return;
  }

  // 彈幕類型過濾 (mode: 1 滾動, 4 底部, 5 頂部)
  if (mode === 1 && !danmakuConfig.scrollDanmaku) return;

  if (mode === 5 && !danmakuConfig.topDanmaku) return;

  if (mode === 4 && !danmakuConfig.bottomDanmaku) return;
  const overlay = document.getElementById("danmakuOverlay");

  if (!overlay) return;
  const bullet = document.createElement("div");
  bullet.className = "danmaku-bullet";
  bullet.textContent = text;
  bullet.style.color = color;

  // 依據「顯示區域」限制垂直分佈
  const maxArea = Math.min(Math.max(danmakuConfig.displayArea, 20), 100) / 100;
  const topPct = (Math.random() * (maxArea * 0.75) + 0.05) * 100;
  bullet.style.top = topPct.toFixed(1) + "%";

  if (mode === 5) {
    bullet.classList.add("danmaku-top");
    bullet.style.top = "8%";
  } else if (mode === 4) {
    bullet.classList.add("danmaku-bottom");
    bullet.style.top = "85%";
  }

  overlay.appendChild(bullet);

  // 當 CSS 動畫自然播放結束後安全移除 DOM 節點 (暫停凍結時不會觸發 animationend，避免暫停時文字提早消失)
  bullet.addEventListener("animationend", () => bullet.remove(), {
    once: true,
  });

  // 保險 Fallback：若瀏覽器未觸發事件，在超長時限後清理
  const maxFallbackMs = (danmakuConfig.duration + 15) * 1000;

  setTimeout(() => {
    if (bullet.parentNode) bullet.remove();
  }, maxFallbackMs);
}

// 彈幕狀態變數：
//  currentDanmakuQueue：目前這集的全部彈幕（已按時間排序）
//  lastSyncVideoTime：上一次同步時的影片時間，用來判斷「秒數有沒有變」才更新時間顯示
//  virtualDanmakuTime：iframe 播放器抓不到真實時間時，自己累加的「虛擬時間」
//  isDanmakuPaused：彈幕是否凍結中
let currentDanmakuQueue = [];
let lastSyncVideoTime = 0;
let virtualDanmakuTime = 0;
let isDanmakuPaused = false;

// 串接 Kazumi 後端彈幕流 (支援 彈彈play 全網聚合與 B站官方即時彈幕)
// 參數：animeTitle 動漫名稱；cid B 站影片的彈幕 ID（可為 null）；episodeNo 第幾集。
// 流程：先清掉舊彈幕 -> 呼叫後端 /api/kazumi/danmaku 取得彈幕陣列 -> 依時間排序 -> 啟動 200ms 輪詢迴圈。
// 抓不到彈幕時只是安靜地回傳（不會報錯，影片照常播放）。
async function startDanmakuStream(animeTitle, cid = null, episodeNo = 1) {
  if (danmakuInterval) {
    clearInterval(danmakuInterval);
    danmakuInterval = null;
  }

  clearDanmakuScreen();
  const overlay = document.getElementById("danmakuOverlay");

  if (overlay) {
    overlay.style.display = danmakuEnabled ? "block" : "none";

    overlay.classList.remove("danmaku-paused");
  }

  applyDanmakuConfigToCSS();
  window.currentPlayingAnime = { title: animeTitle, cid: cid, ep: episodeNo };
  // 彈彈play 需要使用者自己申請的 AppId/AppSecret（存在 sessionStorage），沒填就走免金鑰的 B 站來源
  const appId = sessionStorage.getItem("dandanplay_app_id") || "";
  const appSecret = sessionStorage.getItem("dandanplay_app_secret") || "";

  if (!animeTitle && !cid) return;
  let danmakuQueue = [];

  try {
    let queryParams = [];

    const sourcePref =
      danmakuConfig.sourcePreference ||
      sessionStorage.getItem("danmaku_source_preference") ||
      "bilibili";

    queryParams.push(`source=${encodeURIComponent(sourcePref)}`);

    if (animeTitle)
      queryParams.push(
        `anime=${encodeURIComponent(animeTitle)}&ep=${episodeNo}`,
      );

    if (cid) queryParams.push(`cid=${cid}`);

    if (appId && appSecret)
      queryParams.push(
        `appId=${encodeURIComponent(appId)}&appSecret=${encodeURIComponent(appSecret)}`,
      );
    const res = await fetch(`/api/kazumi/danmaku?${queryParams.join("&")}`);

    if (res.ok) {
      const data = await res.json();

      if (
        data.success &&
        Array.isArray(data.danmaku) &&
        data.danmaku.length > 0
      ) {
        danmakuQueue = data.danmaku;

        // 自訂來源無法站內播放時，畫面正顯示「請於新分頁觀看」的提示，不要用彈幕訊息把它蓋掉
        const blockedCard = document.getElementById("kazumiBlockedFallback");
        const playbackBlocked = blockedCard && getComputedStyle(blockedCard).display !== "none";
        if (playbackBlocked) {
          // 不顯示彈幕載入提示
        } else if (data.source === "dandanplay") {
          showToast(
            `已載入彈彈play全網聚合彈幕 (${data.count} 則)`,
            "bi-chat-dots-fill text-warning",
          );
        } else if (data.source === "bilibili_live") {
          showToast(
            `已載入 Bilibili 官方即時彈幕 (${data.count} 則)`,
            "bi-play-btn-fill text-info",
          );
        }
      }
    }
  } catch (e) {
    console.warn("Real danmaku fetch error:", e);
  }

  if (danmakuQueue.length === 0) {
    currentDanmakuQueue = [];

    renderDanmakuList([]);

    return;
  }

  // 嚴格依照時間 (秒) 升冪排序，並初始化發送狀態
  danmakuQueue.sort(
    (a, b) => (parseFloat(a.time) || 0) - (parseFloat(b.time) || 0),
  );

  danmakuQueue.forEach((item) => {
    item._fired = false;
    item.numericTime = parseFloat(item.time) || 0;
  });
  currentDanmakuQueue = danmakuQueue;
  lastSyncVideoTime = 0;
  virtualDanmakuTime = 0;
  isDanmakuPaused = false;

  // 即時將載入之全量彈幕渲染至側邊欄清單與計數徽章
  renderDanmakuList(danmakuQueue);

  updateDanmakuTimeDisplay(0);

  updatePlayPauseButtonUI(false);

  startDanmakuLoop();
}

// 基於影片 currentTime 或 iframe 虛擬時間軸與時間校準 offset 嚴格對齊彈幕
// 由 startDanmakuLoop 的 setInterval 每 200ms 呼叫一次，是整個彈幕系統的核心。
// 兩種模式：1) 原生 <video>：直接讀 video.currentTime；2) iframe：讀不到時間，只好每次 +0.2 秒自己計時。
function syncDanmakuWithVideoTime() {
  if (
    !danmakuEnabled ||
    !currentDanmakuQueue ||
    currentDanmakuQueue.length === 0 ||
    isDanmakuPaused
  )
    return;
  const video = document.getElementById("kazumiVideoPlayer");
  const iframe = document.getElementById("kazumiIframePlayer");
  const isVideoMode = video && video.style.display !== "none";
  const isIframeMode = iframe && iframe.style.display !== "none";
  let currentBaseTime = 0;

  if (isVideoMode) {
    if (video.paused || video.ended || video.seeking) {
      window.pauseDanmaku();

      return;
    }

    currentBaseTime = video.currentTime;
    virtualDanmakuTime = currentBaseTime;
  } else if (isIframeMode) {
    if (isDanmakuPaused) return;

    // iframe 播放模式下，使用虛擬播放時間軸推進 (每 200ms = 0.2s)
    virtualDanmakuTime += 0.2;
    currentBaseTime = virtualDanmakuTime;
  } else {
    return;
  }

  const effectiveTime = currentBaseTime + (danmakuConfig.timeOffset || 0);

  // 每秒更新一次時間軸 UI 顯示 (避免每 200ms 造成過多 DOM repaint)
  if (Math.floor(effectiveTime) !== Math.floor(lastSyncVideoTime)) {
    updateDanmakuTimeDisplay(effectiveTime);
  }

  // 彈幕佇列已按時間排序，所以從頭掃，遇到「還沒到時間」的就可以直接 break（省效能）。
  // _fired 旗標避免同一則彈幕被重複發射。
  // 找出落在 [effectiveTime - 1.2, effectiveTime + 0.3] 之間且尚未發送的彈幕
  for (let i = 0; i < currentDanmakuQueue.length; i++) {
    const item = currentDanmakuQueue[i];

    if (item.numericTime > effectiveTime + 0.3) break; // 已排序，後續必定超過

    if (!item._fired && item.numericTime >= effectiveTime - 1.5) {
      createBulletDanmaku(
        item.content,
        item.color || "#ffffff",
        item.mode || 1,
      );
      item._fired = true;
    }
  }

  lastSyncVideoTime = effectiveTime;
}

/** 啟動彈幕的「心跳」：每 200 毫秒呼叫一次 syncDanmakuWithVideoTime 檢查該放哪些彈幕。 */
function startDanmakuLoop() {
  if (danmakuInterval) clearInterval(danmakuInterval);

  if (!currentDanmakuQueue || currentDanmakuQueue.length === 0) return;

  // 確保彈幕圖層為可見
  const overlay = document.getElementById("danmakuOverlay");

  if (overlay) overlay.style.display = "block";

  // 每 200ms 高頻精準對齊時間軸
  danmakuInterval = setInterval(syncDanmakuWithVideoTime, 200);
}

// 廣播跨域與通用播放器指令給 iframe 內嵌播放器 (相容 Bilibili, YouTube Iframe API, DPlayer, ArtPlayer 等)
// 參數：cmd 為 "play" / "pause" / "seek"；time 為要跳到的秒數（只有 seek 用到）。
// 因為 iframe 裡的播放器是別人的網站（跨網域），我們碰不到它的 video 元素，只能用 postMessage「丟訊息」請它配合；
// 每個播放器聽的格式都不一樣，所以把各種常見格式全部都送一遍，哪個認得就會動作。
function sendIframePlaybackCommand(cmd, time = 0) {
  const iframe = document.getElementById("kazumiIframePlayer");

  if (!iframe || !iframe.contentWindow) return;
  const targetSec = Math.max(0, Math.floor(time));

  try {
    // 0. Tampermonkey Bridge 專屬高優先度直達控制
    iframe.contentWindow.postMessage(
      {
        target: "kazumi_iframe_video",
        action: cmd,
        time: targetSec,
      },
      "*",
    );

    if (cmd === "pause") {
      // YouTube
      iframe.contentWindow.postMessage(
        '{"event":"command","func":"pauseVideo","args":""}',
        "*",
      );

      // DPlayer / ArtPlayer / Bilibili / HTML5 PostMessage
      iframe.contentWindow.postMessage({ type: "pause" }, "*");

      iframe.contentWindow.postMessage({ event: "pause" }, "*");

      iframe.contentWindow.postMessage({ action: "pause" }, "*");
    } else if (cmd === "play") {
      // YouTube
      iframe.contentWindow.postMessage(
        '{"event":"command","func":"playVideo","args":""}',
        "*",
      );

      iframe.contentWindow.postMessage({ type: "play" }, "*");

      iframe.contentWindow.postMessage({ event: "play" }, "*");

      iframe.contentWindow.postMessage({ action: "play" }, "*");
    } else if (cmd === "seek") {
      // YouTube
      iframe.contentWindow.postMessage(
        JSON.stringify({
          event: "command",
          func: "seekTo",
          args: [targetSec, true],
        }),
        "*",
      );

      // DPlayer / ArtPlayer / Bilibili
      iframe.contentWindow.postMessage({ type: "seek", time: targetSec }, "*");

      iframe.contentWindow.postMessage(
        { type: "setCurrentTime", value: targetSec },
        "*",
      );

      iframe.contentWindow.postMessage(
        { action: "seek", time: targetSec },
        "*",
      );
    }
  } catch (e) {}
}

// 核心主控播放與暫停協調器：徹底實現「按下暫停/空白鍵時，影片與彈幕 100% 同時凍結/恢復」
window.toggleMasterPlayPause = function () {
  const video = document.getElementById("kazumiVideoPlayer");
  const iframe = document.getElementById("kazumiIframePlayer");
  const isVideoMode = video && video.style.display !== "none";
  const isIframeMode = iframe && iframe.style.display !== "none";

  if (isVideoMode) {
    if (video.paused) {
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  } else if (isIframeMode) {
    if (isDanmakuPaused) {
      window.resumeDanmaku();

      sendIframePlaybackCommand("play");

      showToast("▶️ 已繼續播放影片與彈幕", "bi-play-fill text-success");
    } else {
      window.pauseDanmaku();

      sendIframePlaybackCommand("pause");

      showToast("⏸️ 已暫停影片與凍結彈幕", "bi-pause-fill text-warning");
    }
  } else {
    if (isDanmakuPaused) {
      window.resumeDanmaku();
    } else {
      window.pauseDanmaku();
    }
  }
};
window.toggleDanmakuPlayPause = window.toggleMasterPlayPause;

// 影片暫停時立即凍結動畫與停止發射 (徹底解決影片暫停彈幕仍一直播出的問題)
window.pauseDanmaku = function () {
  isDanmakuPaused = true;

  if (danmakuInterval) {
    clearInterval(danmakuInterval);
    danmakuInterval = null;
  }

  const overlay = document.getElementById("danmakuOverlay");

  if (overlay) {
    overlay.classList.add("danmaku-paused");

    // 強制將畫面上所有正在飛行的彈幕 animationPlayState 設為 paused
    const bullets = overlay.querySelectorAll(".danmaku-bullet");

    bullets.forEach((b) => {
      b.style.animationPlayState = "paused";
    });
  }

  updatePlayPauseButtonUI(true);
};

// 影片播放時立即解凍並恢復時間軸同步
window.resumeDanmaku = function () {
  isDanmakuPaused = false;
  const overlay = document.getElementById("danmakuOverlay");

  if (overlay) {
    overlay.classList.remove("danmaku-paused");
    const bullets = overlay.querySelectorAll(".danmaku-bullet");

    bullets.forEach((b) => {
      b.style.animationPlayState = "running";
    });
  }

  applyDanmakuConfigToCSS();

  updatePlayPauseButtonUI(false);

  if (danmakuEnabled && currentDanmakuQueue && currentDanmakuQueue.length > 0) {
    startDanmakuLoop();
  }
};

/** 依 paused 狀態切換「暫停/繼續」按鈕的樣式、圖示與文字（只改畫面，不控制播放）。 */
function updatePlayPauseButtonUI(paused) {
  const btn = document.getElementById("danmakuPlayPauseBtn");
  const btnText = document.getElementById("danmakuPlayPauseBtnText");
  const miniIcon = document.getElementById("danmakuMiniPlayPauseIcon");
  const mainIcon = btn ? btn.querySelector("i") : null;

  if (paused) {
    if (btn) {
      btn.className =
        "btn btn-sm btn-warning text-dark fw-bold rounded-pill px-2";
      btn.title = "繼續彈幕飄動 (快捷鍵: 空白鍵 Space)";
    }

    if (mainIcon) mainIcon.className = "bi bi-play-fill";

    if (btnText) btnText.textContent = "繼續";

    if (miniIcon) miniIcon.className = "bi bi-play-fill";
  } else {
    if (btn) {
      btn.className = "btn btn-sm btn-outline-warning rounded-pill px-2";
      btn.title = "暫停彈幕飄動 (快捷鍵: 空白鍵 Space)";
    }

    if (mainIcon) mainIcon.className = "bi bi-pause-fill";

    if (btnText) btnText.textContent = "暫停";

    if (miniIcon) miniIcon.className = "bi bi-pause-fill";
  }
}

// 計算目前彈幕佇列的最大時間（影片總長度估計，預設至少 24 分鐘 = 1440 秒）
function getDanmakuMaxDuration() {
  let maxSec = 1440;

  if (currentDanmakuQueue && currentDanmakuQueue.length > 0) {
    const lastItem = currentDanmakuQueue[currentDanmakuQueue.length - 1];

    if (lastItem && lastItem.numericTime > 60) {
      maxSec = Math.max(maxSec, Math.ceil(lastItem.numericTime + 60));
    }
  }

  const video = document.getElementById("kazumiVideoPlayer");

  if (video && video.duration && !isNaN(video.duration) && video.duration > 0) {
    maxSec = Math.ceil(video.duration);
  }

  return maxSec;
}

/** 更新「00:12 / 24:00」文字與時間軸滑桿位置。totalSec 沒給就用 getDanmakuMaxDuration() 估算。 */
function updateDanmakuTimeDisplay(currentSec, totalSec = null) {
  const maxSec = totalSec || getDanmakuMaxDuration();
  const cur = Math.max(0, Math.min(currentSec, maxSec));
  const timeDisplay = document.getElementById("theaterDanmakuTimeDisplay");

  if (timeDisplay) {
    timeDisplay.textContent = `${formatMmSs(cur)} / ${formatMmSs(maxSec)}`;
  }

  const slider = document.getElementById("danmakuTimelineSlider");

  if (slider) {
    slider.max = maxSec;
    slider.value = Math.floor(cur);
  }
}

// 核心跳轉協調器：徹底實現跳轉時間點「影片（HTML5 / iframe）與彈幕 100% 同步」
window.seekMasterTimeline = function (targetSec) {
  const sec = Math.max(0, parseFloat(targetSec) || 0);

  clearDanmakuScreen();
  const video = document.getElementById("kazumiVideoPlayer");
  const iframe = document.getElementById("kazumiIframePlayer");
  const isVideoMode = video && video.style.display !== "none";
  const isIframeMode = iframe && iframe.style.display !== "none";
  virtualDanmakuTime = sec;
  lastSyncVideoTime = sec;

  if (isVideoMode) {
    try {
      video.currentTime = sec;
    } catch (e) {}
  } else if (isIframeMode) {
    sendIframePlaybackCommand("seek", sec);
  }

  if (currentDanmakuQueue && currentDanmakuQueue.length > 0) {
    currentDanmakuQueue.forEach((item) => {
      // 跳轉時間點之前的彈幕標記為已發(_fired = true)，該時間點之後的彈幕標記為未發(_fired = false)
      item._fired = item.numericTime < sec;
    });
  }

  updateDanmakuTimeDisplay(sec);
};

// 跳到指定秒數；沒給秒數就「以目前時間重新對齊」（例如使用者調整完時間校準後呼叫）
window.seekDanmaku = function (targetSec = null) {
  if (targetSec !== null && !isNaN(targetSec)) {
    window.seekMasterTimeline(targetSec);
  } else {
    const video = document.getElementById("kazumiVideoPlayer");
    const isVideoMode = video && video.style.display !== "none";
    const cur = isVideoMode ? video.currentTime || 0 : virtualDanmakuTime;
    window.seekMasterTimeline(cur);
  }
};

// 點擊側邊欄彈幕時間戳記直接跳轉 (影片與彈幕同步)
window.jumpToDanmakuTime = function (sec) {
  window.seekMasterTimeline(sec);

  if (isDanmakuPaused) {
    window.toggleMasterPlayPause();
  }

  showToast(
    `⏱️ 影片與彈幕已跳轉至 ${formatMmSs(sec)}！`,
    "bi-clock-history text-info",
  );
};

// 相對快進/快退秒數 (+10s, -10s) (影片與彈幕同步)
window.jumpDanmakuRelative = function (deltaSec) {
  const target = Math.max(0, virtualDanmakuTime + deltaSec);
  window.seekMasterTimeline(target);

  showToast(
    `⏱️ 影片與彈幕 ${deltaSec > 0 ? "+" : ""}${deltaSec}s (${formatMmSs(target)})`,
    "bi-arrow-left-right text-info",
  );
};

// 滑桿拖動時即時反饋
window.onDanmakuTimelineSliderInput = function (val) {
  const sec = parseFloat(val) || 0;
  const timeDisplay = document.getElementById("theaterDanmakuTimeDisplay");

  if (timeDisplay) {
    timeDisplay.textContent = `${formatMmSs(sec)} / ${formatMmSs(getDanmakuMaxDuration())}`;
  }
};

// 滑桿放開時正式跳轉同步 (影片與彈幕同步)
window.onDanmakuTimelineSliderChange = function (val) {
  const sec = parseFloat(val) || 0;
  window.seekMasterTimeline(sec);

  if (isDanmakuPaused) {
    window.toggleMasterPlayPause();
  }

  showToast(
    `⏱️ 影片與彈幕已對齊至 ${formatMmSs(sec)}`,
    "bi-sliders text-success",
  );
};

// ==========================================
// Kazumi 動漫劇院純淨化：音量控制系統 (按鈕、拉桿、滾輪、鍵盤方向鍵 ↑↓、M 鍵靜音)
// ==========================================

// 音量狀態：目前音量 (0~100) 與是否靜音，存在 sessionStorage，換集或重整後仍記得。
// 底下三行是防呆：讀到亂碼 (NaN) 或超出範圍就修正回 0~100。
let kazumiCurrentVolume = parseInt(
  sessionStorage.getItem("kazumi_theater_volume") || "100",
  10,
);

if (isNaN(kazumiCurrentVolume) || kazumiCurrentVolume < 0)
  kazumiCurrentVolume = 100;

if (kazumiCurrentVolume > 100) kazumiCurrentVolume = 100;
let kazumiIsMuted = sessionStorage.getItem("kazumi_theater_muted") === "true";
let kazumiVolumeHudTimer = null;

// 廣播音量給 iframe (相容 YouTube Iframe API, Bilibili, DPlayer, ArtPlayer, Tampermonkey Bridge)
// 原理同 sendIframePlaybackCommand：跨網域 iframe 只能用 postMessage 傳話，各播放器格式不同所以全送。
// 靜音時直接把音量當 0 送出。
function sendIframeVolumeCommand(vol, isMuted) {
  const iframe = document.getElementById("kazumiIframePlayer");

  if (!iframe || !iframe.contentWindow) return;
  const effectiveVol = isMuted ? 0 : Math.max(0, Math.min(100, vol));

  try {
    // Tampermonkey Bridge
    iframe.contentWindow.postMessage(
      {
        target: "kazumi_iframe_video",
        action: "volume",
        volume: effectiveVol / 100,
        muted: isMuted,
      },
      "*",
    );

    // YouTube Iframe API
    iframe.contentWindow.postMessage(
      JSON.stringify({
        event: "command",
        func: isMuted ? "mute" : "unMute",
        args: "",
      }),
      "*",
    );

    iframe.contentWindow.postMessage(
      JSON.stringify({
        event: "command",
        func: "setVolume",
        args: [effectiveVol],
      }),
      "*",
    );

    // Bilibili / DPlayer / ArtPlayer / xgplayer / HTML5
    const ratio = effectiveVol / 100;

    iframe.contentWindow.postMessage({ type: "volume", volume: ratio }, "*");

    iframe.contentWindow.postMessage({ type: "setVolume", value: ratio }, "*");

    iframe.contentWindow.postMessage({ action: "volume", data: ratio }, "*");

    iframe.contentWindow.postMessage(
      { type: "artplayer:volume", data: ratio },
      "*",
    );

    iframe.contentWindow.postMessage(
      { type: "dplayer", action: "volume", volume: ratio },
      "*",
    );

    iframe.contentWindow.postMessage(
      { from: "kazumi_theater", type: "volume", value: ratio },
      "*",
    );
  } catch (e) {}
}

// 在影片畫面上顯示「音量 xx%」的浮動提示 (HUD)，1.2 秒後自動隱藏；
// 每次呼叫會先 clearTimeout，避免連續調音量時被前一次的計時器提早關掉。
window.showKazumiVolumeHud = function (vol, isMuted) {
  const hud = document.getElementById("kazumiVolumeHud");
  const icon = document.getElementById("volumeHudIcon");
  const text = document.getElementById("volumeHudText");

  if (!hud) return;
  const effectiveVol = isMuted ? 0 : vol;

  if (text) text.textContent = isMuted ? "靜音" : `${effectiveVol}%`;

  if (icon) {
    if (isMuted || effectiveVol === 0) {
      icon.className = "bi bi-volume-mute-fill text-danger";
    } else if (effectiveVol <= 50) {
      icon.className = "bi bi-volume-down-fill text-warning";
    } else {
      icon.className = "bi bi-volume-up-fill text-success";
    }
  }

  hud.classList.remove("d-none");

  hud.classList.add("d-flex");

  if (kazumiVolumeHudTimer) clearTimeout(kazumiVolumeHudTimer);

  kazumiVolumeHudTimer = setTimeout(() => {
    hud.classList.add("d-none");

    hud.classList.remove("d-flex");
  }, 1200);
};

// 音量的「總套用」函式：把 kazumiCurrentVolume / kazumiIsMuted 同步到 <video>、iframe、滑桿與圖示，並存進 sessionStorage。
// 所有音量操作 (按鈕、滑桿、滾輪、鍵盤) 最後都會呼叫它。showHud=true 時會順便顯示畫面提示。
window.applyKazumiVolume = function (showHud = false) {
  const video = document.getElementById("kazumiVideoPlayer");
  const slider = document.getElementById("danmakuVolumeSlider");
  const label = document.getElementById("danmakuVolumeLabel");
  const icon = document.getElementById("danmakuVolumeIcon");
  const effectiveVol = kazumiIsMuted ? 0 : kazumiCurrentVolume;

  // 1. 套用至 HTML5 video
  if (video) {
    video.volume = Math.max(0, Math.min(1, kazumiCurrentVolume / 100));
    video.muted = kazumiIsMuted;
    video.controls = false;

    video.removeAttribute("controls");
  }

  // 2. 廣播給 iframe
  sendIframeVolumeCommand(kazumiCurrentVolume, kazumiIsMuted);

  // 3. 更新 UI 元件狀態
  if (slider) slider.value = effectiveVol;

  if (label) label.textContent = `${effectiveVol}%`;

  if (icon) {
    if (kazumiIsMuted || effectiveVol === 0) {
      icon.className = "bi bi-volume-mute-fill text-danger";
    } else if (effectiveVol <= 50) {
      icon.className = "bi bi-volume-down-fill text-warning";
    } else {
      icon.className = "bi bi-volume-up-fill";
    }
  }

  // 4. 持久化至 localStorage
  sessionStorage.setItem("kazumi_theater_volume", kazumiCurrentVolume);

  sessionStorage.setItem(
    "kazumi_theater_muted",
    kazumiIsMuted ? "true" : "false",
  );

  if (showHud) {
    window.showKazumiVolumeHud(kazumiCurrentVolume, kazumiIsMuted);
  }
};

// 切換靜音 (M 鍵或喇叭按鈕)
window.toggleKazumiVolumeMute = function () {
  kazumiIsMuted = !kazumiIsMuted;
  window.applyKazumiVolume(true);
};

// 拖動音量滑桿時觸發；若原本靜音且拖到大於 0，自動解除靜音
window.onKazumiVolumeInput = function (val) {
  const v = parseInt(val, 10);

  if (!isNaN(v)) {
    kazumiCurrentVolume = Math.max(0, Math.min(100, v));

    if (kazumiIsMuted && kazumiCurrentVolume > 0) {
      kazumiIsMuted = false;
    }

    window.applyKazumiVolume(true);
  }
};

window.onKazumiVolumeChange = function (val) {
  window.onKazumiVolumeInput(val);
};

// 相對調整音量 (鍵盤 ↑↓ 或滑鼠滾輪)，delta 為正負增減量；結果限制在 0~100
window.adjustKazumiVolume = function (delta) {
  if (kazumiIsMuted) kazumiIsMuted = false;
  kazumiCurrentVolume = Math.max(0, Math.min(100, kazumiCurrentVolume + delta));
  window.applyKazumiVolume(true);
};

// ==========================================
// 彈幕列表側邊欄功能 (右側完全不遮擋左側畫面，即時瀏覽與搜尋)
// ==========================================

// 切換劇院右側欄分頁：tabName 為 "danmaku"（彈幕列表）或其他（預設顯示選集）。
// 做法是切換按鈕樣式，並用 Bootstrap 的 d-none / d-flex 類別顯示或隱藏兩個面板。
window.switchTheaterSidebarTab = function (tabName) {
  const tabEp = document.getElementById("tabBtnEpisodes");
  const tabDm = document.getElementById("tabBtnDanmaku");
  const panelEp = document.getElementById("kazumiEpisodesPanel");
  const panelDm = document.getElementById("kazumiDanmakuPanel");

  if (tabName === "danmaku") {
    if (tabDm) {
      tabDm.className =
        "btn btn-sm btn-primary rounded-pill fw-bold text-white theater-sidebar-tab active";
    }

    if (tabEp) {
      tabEp.className =
        "btn btn-sm btn-outline-light border-0 rounded-pill fw-semibold text-white theater-sidebar-tab";
    }

    if (panelEp) panelEp.classList.add("d-none");

    if (panelDm) {
      panelDm.classList.remove("d-none");

      panelDm.classList.add("d-flex");
    }

    renderDanmakuList(currentDanmakuQueue || []);
    const input = document.getElementById("dmkSidebarSearchInput");

    if (input) input.focus();
  } else {
    if (tabEp) {
      tabEp.className =
        "btn btn-sm btn-primary rounded-pill fw-bold text-white theater-sidebar-tab active";
    }

    if (tabDm) {
      tabDm.className =
        "btn btn-sm btn-outline-light border-0 rounded-pill fw-semibold text-white theater-sidebar-tab";
    }

    if (panelDm) {
      panelDm.classList.remove("d-flex");

      panelDm.classList.add("d-none");
    }

    if (panelEp) panelEp.classList.remove("d-none");
  }
};

// 彈幕列表的搜尋框：依關鍵字（不分大小寫）過濾目前這集的彈幕後重新繪製清單
window.filterDanmakuList = function (keyword) {
  const kw = (keyword || "").trim().toLowerCase();

  if (!currentDanmakuQueue || currentDanmakuQueue.length === 0) {
    renderDanmakuList([]);

    return;
  }

  if (!kw) {
    renderDanmakuList(currentDanmakuQueue);

    return;
  }

  const filtered = currentDanmakuQueue.filter((item) =>
    (item.content || "").toLowerCase().includes(kw),
  );

  renderDanmakuList(filtered, kw);
};

// 把彈幕陣列畫成右側清單（時間標籤可點擊跳轉、色點、內容、「試發」按鈕），並更新數量徽章與來源標示。
// 內容一律經過 escapeHtml 再放進 innerHTML，避免彈幕裡有惡意 HTML/腳本 (XSS)。
function renderDanmakuList(list, keyword = "") {
  const container = document.getElementById("danmakuListItemsContainer");
  const countBadge = document.getElementById("dmkListTotalBadge");
  const sidebarBadge = document.getElementById("dmkSidebarCountBadge");
  const sourceLabel = document.getElementById("dmkCurrentSourceLabel");

  if (!container) return;
  const countStr = `${list ? list.length : 0} 則`;

  if (countBadge) countBadge.textContent = countStr;

  if (sidebarBadge) sidebarBadge.textContent = `${list ? list.length : 0}`;

  const pref =
    danmakuConfig.sourcePreference ||
    sessionStorage.getItem("danmaku_source_preference") ||
    "bilibili";

  if (sourceLabel) {
    sourceLabel.textContent =
      pref === "dandanplay"
        ? "來源：彈彈play 全網聚合"
        : "來源：Bilibili 官方即時";
  }

  if (!list || list.length === 0) {
    container.innerHTML = `
            <div class="text-center py-5 text-white-50 small">
                <i class="bi bi-chat-dots fs-3 d-block mb-2 text-warning opacity-75"></i>
                <div>${keyword ? "未找到符合關鍵字的彈幕" : "當前集數尚未載入彈幕或來源為空"}</div>
            </div>
        `;

    return;
  }

  container.innerHTML = list
    .map((item, idx) => {
      const timeStr = formatMmSs(item.numericTime || item.time || 0);
      const color = item.color || "#ffffff";

      return `
            <div class="p-2 rounded bg-black bg-opacity-40 border border-secondary border-opacity-50 d-flex align-items-center justify-content-between gap-2 hover-bg-light transition-all">
                <div class="d-flex align-items-center gap-2 overflow-hidden flex-grow-1">
                    <span class="badge bg-dark border border-secondary text-info font-monospace flex-shrink-0 wl-danmaku-time-badge" ${WLActions.attrs("click", "jumpToDanmakuTime", [item.numericTime || 0])} title="點擊直接將彈幕時間軸同步至此時間點">${timeStr}</span>
                    <span class="rounded-circle flex-shrink-0" data-style="width: 10px; height: 10px; background-color: ${color}; box-shadow: 0 0 4px ${color};"></span>
                    <span class="small text-white text-truncate" title="${escapeHtml(item.content)}">${escapeHtml(item.content)}</span>
                </div>
                <button type="button" class="btn btn-outline-success btn-xs rounded-pill flex-shrink-0 px-2" ${WLActions.attrs("click", "fireTestDanmaku", [item.content, color])} title="立即在畫面上飄送此條彈幕">
                    <i class="bi bi-play-fill"></i> 試發
                </button>
            </div>
        `;
    })
    .join("");
}

// 清單上的「試發」按鈕：不管時間，立刻把這則彈幕飄一次給使用者看
window.fireTestDanmaku = function (text, color) {
  createBulletDanmaku(text, color || "#ffffff");

  showToast(
    `🚀 已在畫面上飄送彈幕：「${text.slice(0, 15)}...」`,
    "bi-send-check text-success",
  );
};

// ==========================================
// Kazumi 彈幕設置面板 UI 交互
// ==========================================

// 開啟彈幕設定視窗：先讀取已存設定、把值填進各控制項，再用 Bootstrap Modal 顯示
window.openDanmakuSettingsModal = function () {
  loadDanmakuSettings();

  updateDanmakuSettingsModalUI();
  const modalEl = document.getElementById("danmakuSettingsModal");

  if (modalEl) {
    const modal = new bootstrap.Modal(modalEl);

    modal.show();
  }
};

// 把 danmakuConfig 的值回填到設定視窗的滑桿、文字、開關。setVal / setText / setChecked 是小工具：找不到元素就略過。
function updateDanmakuSettingsModalUI() {
  // 外觀
  const setVal = (id, val) => {
    const el = document.getElementById(id);

    if (el) el.value = val;
  };

  const setText = (id, text) => {
    const el = document.getElementById(id);

    if (el) el.textContent = text;
  };

  const setChecked = (id, bool) => {
    const el = document.getElementById(id);

    if (el) el.checked = !!bool;
  };

  setVal("dmkFontSize", danmakuConfig.fontSize);

  setText("val-dmkFontSize", danmakuConfig.fontSize);

  setVal("dmkOpacity", danmakuConfig.opacity);

  setText("val-dmkOpacity", `${danmakuConfig.opacity}%`);

  setVal("dmkDisplayArea", danmakuConfig.displayArea);

  setText("val-dmkDisplayArea", `${danmakuConfig.displayArea}%`);

  setVal("dmkLineHeight", danmakuConfig.lineHeight);

  setText("val-dmkLineHeight", danmakuConfig.lineHeight);

  setChecked("dmkTypeScroll", danmakuConfig.scrollDanmaku);

  setChecked("dmkTypeTop", danmakuConfig.topDanmaku);

  setChecked("dmkTypeBottom", danmakuConfig.bottomDanmaku);

  // 播放
  setVal("dmkDuration", danmakuConfig.duration);

  setText("val-dmkDuration", `${danmakuConfig.duration} 秒`);

  setChecked("dmkSyncSpeed", danmakuConfig.syncSpeed);

  setVal("dmkTimeOffsetRange", danmakuConfig.timeOffset);

  const offsetStr =
    danmakuConfig.timeOffset === 0
      ? "0.0s (無偏移)"
      : `${danmakuConfig.timeOffset > 0 ? "+" : ""}${danmakuConfig.timeOffset.toFixed(1)}s`;

  setText("val-dmkTimeOffset", offsetStr);
  const blockInput = document.getElementById("dmkBlockWords");

  if (blockInput) blockInput.value = danmakuConfig.blockWords || "";
  const appIdInput = document.getElementById("dmkDandanAppId");

  if (appIdInput)
    appIdInput.value = sessionStorage.getItem("dandanplay_app_id") || "";
  const appSecretInput = document.getElementById("dmkDandanAppSecret");

  if (appSecretInput)
    appSecretInput.value = sessionStorage.getItem("dandanplay_app_secret") || "";

  // 彈幕來源單選狀態同步
  const currentPref =
    danmakuConfig.sourcePreference ||
    sessionStorage.getItem("danmaku_source_preference") ||
    "bilibili";
  const biliRadio = document.getElementById("dmkSourceBili");
  const dandanRadio = document.getElementById("dmkSourceDandan");

  if (biliRadio && dandanRadio) {
    if (currentPref === "dandanplay") {
      dandanRadio.checked = true;
    } else {
      biliRadio.checked = true;
    }
  }
}

// 切換彈幕來源 ("bilibili" 免金鑰 / "dandanplay" 需金鑰)：存起來、提示使用者，
// 並且若正在看某集，就用新來源重新抓一次彈幕 (window.initDanmakuForCurrentEpisode 由別處定義，所以先檢查它存在)
window.onDanmakuSourcePreferenceChanged = function (src) {
  danmakuConfig.sourcePreference = src || "bilibili";

  sessionStorage.setItem(
    "danmaku_source_preference",
    danmakuConfig.sourcePreference,
  );

  saveDanmakuSettings();

  const label =
    danmakuConfig.sourcePreference === "dandanplay"
      ? "彈彈play 全網聚合彈幕 (需金鑰)"
      : "Bilibili 官方即時彈幕 (免金鑰)";

  showToast(`📡 已切換彈幕模式：${label}`, "bi-broadcast text-success");

  // 若有當前播放中的動畫與集數，自動以新來源重新載入彈幕
  if (
    window.currentAnimeTitle &&
    typeof window.initDanmakuForCurrentEpisode === "function"
  ) {
    window.initDanmakuForCurrentEpisode(
      window.currentAnimeTitle,
      window.currentEpisodeIndex || 1,
    );
  }
};

// 設定視窗中「滑桿類」設定共用的處理函式：key 是 danmakuConfig 的欄位名 (如 fontSize)，val 是滑桿值。
// 它會更新設定、同步旁邊的數字標籤 (元素 id 規則 val-dmk + 欄位名首字大寫)，時間校準變動時要重新對齊彈幕。
window.onDanmakuSettingInput = function (key, val) {
  const num = parseFloat(val);

  danmakuConfig[key] = num;

  const textMap = {
    fontSize: num,
    opacity: `${num}%`,
    displayArea: `${num}%`,
    lineHeight: num,
    duration: `${num} 秒`,
    timeOffset:
      num === 0 ? "0.0s (無偏移)" : `${num > 0 ? "+" : ""}${num.toFixed(1)}s`,
  };

  const targetValEl = document.getElementById(
    `val-dmk${key.charAt(0).toUpperCase() + key.slice(1)}`,
  );

  if (targetValEl && textMap[key] !== undefined) {
    targetValEl.textContent = textMap[key];
  }

  if (key === "timeOffset") {
    window.seekDanmaku();
  }

  saveDanmakuSettings();
};

// 開關類設定 (滾動/頂部/底部彈幕、跟隨倍速) 的處理：直接把 true/false 存進設定
window.onDanmakuSettingToggle = function (key, checked) {
  danmakuConfig[key] = checked;

  saveDanmakuSettings();
};

// 儲存屏蔽關鍵字（逗號或空白分隔）；實際過濾在 createBulletDanmaku 內
window.onDanmakuSettingBlockWords = function (val) {
  danmakuConfig.blockWords = (val || "").trim();

  saveDanmakuSettings();

  showToast("已更新彈幕屏蔽關鍵字！", "bi-shield-check text-info");
};

// 微調彈幕時間校準 (+/- 按鈕)：彈幕比畫面快或慢時用。限制在 -10 ~ +10 秒，toFixed(1) 避免浮點數誤差 (0.1+0.2)。
window.adjustDanmakuOffset = function (delta) {
  let current = parseFloat(danmakuConfig.timeOffset) || 0;
  current = Math.min(Math.max(current + delta, -10), 10);
  danmakuConfig.timeOffset = parseFloat(current.toFixed(1));
  const range = document.getElementById("dmkTimeOffsetRange");

  if (range) range.value = danmakuConfig.timeOffset;

  const offsetStr =
    danmakuConfig.timeOffset === 0
      ? "0.0s (無偏移)"
      : `${danmakuConfig.timeOffset > 0 ? "+" : ""}${danmakuConfig.timeOffset.toFixed(1)}s`;
  const label = document.getElementById("val-dmkTimeOffset");

  if (label) label.textContent = offsetStr;

  saveDanmakuSettings();
  window.seekDanmaku();

  showToast(`⏱️ 彈幕時間校準：${offsetStr}`, "bi-clock-history text-info");
};

// 把時間校準歸零
window.resetDanmakuOffset = function () {
  danmakuConfig.timeOffset = 0;
  const range = document.getElementById("dmkTimeOffsetRange");

  if (range) range.value = 0;
  const label = document.getElementById("val-dmkTimeOffset");

  if (label) label.textContent = "0.0s (無偏移)";

  saveDanmakuSettings();
  window.seekDanmaku();

  showToast("⏱️ 已重置彈幕時間偏移！", "bi-check-circle text-success");
};

// 「恢復預設」按鈕：把所有彈幕設定改回出廠值並重新套用
window.resetDanmakuSettingsDefault = function () {
  danmakuConfig = { ...DANMAKU_DEFAULTS };

  saveDanmakuSettings();

  updateDanmakuSettingsModalUI();
  window.seekDanmaku();

  showToast(
    "已恢復 Kazumi 預設彈幕設置！",
    "bi-arrow-counterclockwise text-success",
  );
};

// 把使用者填的彈彈play AppId / AppSecret 存進 sessionStorage（只存在這個分頁，關閉就消失，不會上傳到伺服器儲存）
window.saveDandanplayFromModal = function () {
  const appIdInput = document.getElementById("dmkDandanAppId");
  const appSecretInput = document.getElementById("dmkDandanAppSecret");

  if (appIdInput && appSecretInput) {
    sessionStorage.setItem("dandanplay_app_id", appIdInput.value.trim());

    sessionStorage.setItem("dandanplay_app_secret", appSecretInput.value.trim());

    showToast(
      "🎉 彈彈play 官方 API 金鑰已成功儲存！",
      "bi-key-fill text-success",
    );
  }
};

// 彈幕按鈕事件綁定
// 網頁載入完成後一次性綁定：發送彈幕按鈕/Enter、彈幕開關、全螢幕變化、<video> 的各種事件（播放/暫停/跳轉/倍速/結束）、
// iframe 的 postMessage 回報、鍵盤快速鍵、滑鼠滾輪調音量。目的都是讓「影片」與「彈幕」永遠同步。
// 全域（document / window）監聽器重綁時先移除舊的，避免無縫換頁後重跑初始化造成重複觸發
function _rebindGlobal(target, type, fn) {
  const key = "_wlTheater_" + type;
  if (target[key]) target.removeEventListener(type, target[key]);
  target[key] = fn;
  target.addEventListener(type, fn);
}

// 無縫換頁 (seamlessNavigateTo) 換上新的 acg DOM 後也要重跑，否則彈幕按鈕與 <video> 事件都綁在舊元素上而失效
window.initTheaterControls = function () {
  const danmakuBtn = document.getElementById("sendDanmakuBtn");
  // 同一組元素只綁一次
  if (danmakuBtn) {
    if (danmakuBtn.dataset.wlBound) return;
    danmakuBtn.dataset.wlBound = "1";
  }
  const danmakuInput = document.getElementById("danmakuInput");
  const toggleBtn = document.getElementById("danmakuToggleBtn");

  if (danmakuBtn && danmakuInput) {
    danmakuBtn.addEventListener("click", () => {
      const val = danmakuInput.value.trim();

      if (val) {
        createBulletDanmaku(val, "#22c55e");
        danmakuInput.value = "";

        showToast("彈幕發送成功！", "bi-chat-dots-fill text-success");
      }
    });

    danmakuInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") danmakuBtn.click();
    });
  }

  if (toggleBtn) {
    toggleBtn.addEventListener("click", () => {
      window.toggleDanmaku();
    });
  }

  // 全螢幕狀態變化監聽
  document.addEventListener("fullscreenchange", handleFullscreenChange);
  document.addEventListener("webkitfullscreenchange", handleFullscreenChange);
  document.addEventListener("mozfullscreenchange", handleFullscreenChange);
  document.addEventListener("MSFullscreenChange", handleFullscreenChange);
  const animeModalEl = document.getElementById("animePlayerModal");

  if (animeModalEl) {
    animeModalEl.addEventListener("hidden.bs.modal", () => {
      closeAnimePlayer();
    });
  }

  // 監聽播放器播放/暫停/跳轉事件，實現彈幕與畫面嚴格同步
  const kazumiVideo = document.getElementById("kazumiVideoPlayer");

  if (kazumiVideo) {
    kazumiVideo.addEventListener("click", (e) => {
      e.preventDefault();
      window.toggleDanmakuPlayPause();
    });

    kazumiVideo.addEventListener("dblclick", (e) => {
      e.preventDefault();
      window.toggleKazumiFullscreen();
    });

    kazumiVideo.addEventListener("pause", () => {
      // 暫停時立刻叫出控制列（進度條），恢復播放後再照常閒置隱藏
      const sc = document.getElementById("kazumiScreenContainer");

      if (sc) sc.classList.remove("fs-controls-hidden");

      if (fsHideTimer) clearTimeout(fsHideTimer);
      window.pauseDanmaku();
      window.saveCurrentAnimeProgressNow();
    });

    const syncKazumiVideoVolume = () => {
      if (typeof window.applyKazumiVolume === "function") {
        window.applyKazumiVolume(false);
      }
    };

    kazumiVideo.addEventListener("loadedmetadata", syncKazumiVideoVolume);

    kazumiVideo.addEventListener("canplay", syncKazumiVideoVolume);

    kazumiVideo.addEventListener("play", () => {
      window.resumeDanmaku();

      startFsIdleTimer();

      syncKazumiVideoVolume();
    });

    kazumiVideo.addEventListener("playing", syncKazumiVideoVolume);

    kazumiVideo.addEventListener("timeupdate", () => {
      if (!kazumiVideo.paused && !kazumiVideo.seeking) {
        updateDanmakuTimeDisplay(
          kazumiVideo.currentTime,
          kazumiVideo.duration || getDanmakuMaxDuration(),
        );

        window.throttleSaveAnimeProgress(
          kazumiVideo.currentTime,
          kazumiVideo.duration,
        );
      }
    });

    kazumiVideo.addEventListener("seeking", () => {
      window.seekMasterTimeline(kazumiVideo.currentTime);
    });

    kazumiVideo.addEventListener("seeked", () => {
      window.seekMasterTimeline(kazumiVideo.currentTime);

      if (!kazumiVideo.paused) {
        window.resumeDanmaku();
      }
    });

    kazumiVideo.addEventListener("ratechange", () => {
      applyDanmakuConfigToCSS();
    });

    kazumiVideo.addEventListener("ended", () => {
      window.pauseDanmaku();
      window.saveCurrentAnimeProgressNow();
    });
  }

  // 支援 iframe 播放器透過 postMessage 進行暫停/播放/時間軸雙向通知 (相容 Tampermonkey Bridge 與通用協議)
  // 這是「接收」方向：iframe 內的播放器（或篡改猴腳本）把狀態丟回來，我們據此暫停/恢復彈幕、更新時間。
  // 外層 try/catch 是因為別人傳來的資料格式不可預期，出錯就忽略，不要中斷頁面。
  _rebindGlobal(window, "message", (event) => {
    try {
      const data = event.data;

      if (!data) return;

      // 1. 優先處理來自 Tampermonkey Bridge 的高精度雙向回報
      if (data.source === "kazumi_player_bridge") {
        if (data.type === "wheel") {
          if (
            typeof window.isKazumiStandby === "function" &&
            window.isKazumiStandby()
          )
            return;

          if (typeof window.adjustKazumiVolume === "function") {
            window.adjustKazumiVolume(data.delta || 5);
          }

          return;
        } else if (data.type === "fullscreen") {
          if (typeof window.toggleKazumiFullscreen === "function") {
            window.toggleKazumiFullscreen();
          }

          return;
        }

        const time = Number(data.currentTime);
        const duration = Number(data.duration) || getDanmakuMaxDuration();

        if (data.type === "pause") {
          window.pauseDanmaku();
        } else if (data.type === "play") {
          window.resumeDanmaku();
        } else if (
          data.type === "timeupdate" ||
          data.type === "seek" ||
          data.type === "seeking" ||
          data.type === "seeked" ||
          data.type === "ready"
        ) {
          if (!isNaN(time) && time >= 0) {
            virtualDanmakuTime = time;

            updateDanmakuTimeDisplay(time, duration);
          }

          if (data.type === "seek" || data.type === "seeked") {
            // 彈幕隊列同步跳轉重對齊
            if (currentDanmakuQueue && currentDanmakuQueue.length > 0) {
              currentDanmakuQueue.forEach((item) => {
                item._fired = item.numericTime < time;
              });
            }
          }
        }

        return;
      }

      // 2. 通用 postMessage 協議 (Bilibili, YouTube, DPlayer, ArtPlayer)
      if (
        data === "pause" ||
        data?.event === "pause" ||
        data?.type === "pause" ||
        data?.action === "pause"
      ) {
        window.pauseDanmaku();
      } else if (
        data === "play" ||
        data?.event === "play" ||
        data?.type === "play" ||
        data?.action === "play"
      ) {
        window.resumeDanmaku();
      } else if (data?.type === "timeupdate" || data?.event === "timeupdate") {
        const curTime =
          typeof data.time === "number"
            ? data.time
            : parseFloat(data.currentTime);

        if (!isNaN(curTime)) {
          updateDanmakuTimeDisplay(curTime);
          virtualDanmakuTime = curTime;
        }
      }
    } catch (e) {}
  });

  // 待命狀態精準判定：劇院處於待命模式且無正在播放的影片或串流
  // 回傳 true 表示「劇院開著但沒在播東西」，此時快速鍵/滾輪不該生效 (避免誤觸)。
  window.isKazumiStandby = function () {
    const theaterModal = document.getElementById("animePlayerModal");

    if (!theaterModal) return false;

    const isOpen =
      theaterModal.classList.contains("show") ||
      theaterModal.style.display === "block";

    if (!isOpen) return false;
    const placeholder = document.getElementById("kazumiTheaterPlaceholder");

    if (placeholder && placeholder.style.display !== "none") return true;
    const video = document.getElementById("kazumiVideoPlayer");
    const iframe = document.getElementById("kazumiIframePlayer");

    // 暫停中的影片仍算「有在播」，否則點畫面無法取消暫停
    const isVideoActive =
      video && video.style.display !== "none" && video.src;

    const isIframeActive =
      iframe && iframe.style.display !== "none" && iframe.src;
    return !isVideoActive && !isIframeActive;
  };

  // 支援劇院快速鍵 (空白鍵暫停/繼續影片與彈幕、左右鍵快退/快進 5 秒，待命狀態僅保留按 F 全螢幕)
  _rebindGlobal(document, "keydown", (e) => {
    const tag =
      e.target && e.target.tagName ? e.target.tagName.toLowerCase() : "";

    if (tag === "input" || tag === "textarea") return;
    const theaterModal = document.getElementById("animePlayerModal");
    const isOpen = theaterModal && theaterModal.classList.contains("show");

    if (!isOpen) return;

    // 待命狀態守衛：待命模式下全面禁止空白鍵暫停/播放、左右鍵跳轉、上下鍵調音量與 M 鍵靜音，【僅保留按 F 鍵全螢幕】
    if (
      typeof window.isKazumiStandby === "function" &&
      window.isKazumiStandby()
    ) {
      if (e.code === "KeyF" || e.key === "f" || e.key === "F") {
        e.preventDefault();

        if (typeof window.toggleKazumiFullscreen === "function") {
          window.toggleKazumiFullscreen();
        }
      }

      return;
    }

    if (e.code === "Space" || e.key === " ") {
      e.preventDefault();

      if (typeof window.toggleMasterPlayPause === "function") {
        window.toggleMasterPlayPause();
      }
    } else if (e.code === "ArrowLeft") {
      e.preventDefault();

      if (typeof window.jumpDanmakuRelative === "function") {
        window.jumpDanmakuRelative(-5);
      }
    } else if (e.code === "ArrowRight") {
      e.preventDefault();

      if (typeof window.jumpDanmakuRelative === "function") {
        window.jumpDanmakuRelative(5);
      }
    } else if (e.code === "KeyF" || e.key === "f" || e.key === "F") {
      e.preventDefault();

      if (typeof window.toggleKazumiFullscreen === "function") {
        window.toggleKazumiFullscreen();
      }
    } else if (e.code === "ArrowUp") {
      e.preventDefault();

      if (typeof window.adjustKazumiVolume === "function") {
        window.adjustKazumiVolume(5);
      }
    } else if (e.code === "ArrowDown") {
      e.preventDefault();

      if (typeof window.adjustKazumiVolume === "function") {
        window.adjustKazumiVolume(-5);
      }
    } else if (e.code === "KeyM" || e.key === "m" || e.key === "M") {
      e.preventDefault();

      if (typeof window.toggleKazumiVolumeMute === "function") {
        window.toggleKazumiVolumeMute();
      }
    }
  });

  // 綁定動漫劇院畫面滑鼠滾輪調音量 (滾輪上下各 5%，待命模式不響應)
  const screenContainer = document.getElementById("kazumiScreenContainer");

  if (screenContainer) {
    screenContainer.addEventListener(
      "wheel",
      (e) => {
        const theaterModal = document.getElementById("animePlayerModal");

        const isOpen =
          theaterModal &&
          (theaterModal.classList.contains("show") ||
            theaterModal.style.display === "block");

        const isFs = !!(
          document.fullscreenElement === screenContainer ||
          document.webkitFullscreenElement === screenContainer
        );

        if (!isOpen && !isFs) return;

        if (
          typeof window.isKazumiStandby === "function" &&
          window.isKazumiStandby()
        )
          return;

        e.preventDefault();
        const delta = e.deltaY < 0 ? 5 : -5;

        if (typeof window.adjustKazumiVolume === "function") {
          window.adjustKazumiVolume(delta);
        }

        if (isFs && typeof window.onFullscreenMouseMove === "function") {
          window.onFullscreenMouseMove();
        }
      },
      { passive: false },
    );
  }

  // 全螢幕上下感應區與中央事件代理層事件綁定
  initKazumiFullscreenInteractions();

  // 初始化劇院音量狀態
  if (typeof window.applyKazumiVolume === "function") {
    window.applyKazumiVolume(false);
  }
};
document.addEventListener("DOMContentLoaded", () => window.initTheaterControls());

// 取得劇院播放器狀態：劇院 Modal 是否開啟、播放容器是否全螢幕
function getTheaterViewState() {
  const container = document.getElementById("kazumiScreenContainer");
  const theaterModal = document.getElementById("animePlayerModal");
  const isOpen = !!(
    theaterModal &&
    (theaterModal.classList.contains("show") || theaterModal.style.display === "block")
  );
  const isFs = !!(
    container &&
    (document.fullscreenElement === container || document.webkitFullscreenElement === container)
  );
  return { container, theaterModal, isOpen, isFs };
}

// 全螢幕沉浸式互動感應區初始化
// 全螢幕時控制列會自動隱藏；滑鼠移動/進入頂部、底部感應區就「喚醒」控制列並重設閒置計時器。
// 中央透明代理層 (screenOverlay) 負責：單擊=播放/暫停、雙擊=全螢幕。
// 單擊用 250ms 延遲 setTimeout 判斷，如果 250ms 內又點一次就視為雙擊，取消單擊動作，避免雙擊時先暫停又全螢幕。
function initKazumiFullscreenInteractions() {
  const topHover = document.getElementById("kazumiFsTopHoverZone");
  const bottomHover = document.getElementById("kazumiFsBottomHoverZone");
  const screenOverlay = document.getElementById("kazumiFsScreenOverlay");
  const topBar = document.getElementById("kazumiFsTopBar");
  const timelineBar = document.getElementById("danmakuTimelineBar");

  const wakeUpAndResetTimer = (e) => {
    if (typeof window.onFullscreenMouseMove === "function") {
      window.onFullscreenMouseMove(e);
    }
  };

  const handleHoverWheel = (e) => {
    const { isOpen, isFs } = getTheaterViewState();

    if (!isOpen && !isFs) return;

    if (
      typeof window.isKazumiStandby === "function" &&
      window.isKazumiStandby()
    )
      return;

    e.preventDefault();

    e.stopPropagation();
    const delta = e.deltaY < 0 ? 5 : -5;

    if (typeof window.adjustKazumiVolume === "function") {
      window.adjustKazumiVolume(delta);
    }

    wakeUpAndResetTimer(e);
  };

  // 頂部與底部懸浮感應區：支援滑鼠滑入/移動喚醒
  [topHover, bottomHover].forEach((el) => {
    if (!el) return;

    el.addEventListener("mousemove", wakeUpAndResetTimer);

    el.addEventListener("mouseenter", wakeUpAndResetTimer);

    el.addEventListener("wheel", handleHoverWheel, { passive: false });
  });
  const screenContainerEl = document.getElementById("kazumiScreenContainer");

  if (screenContainerEl) {
    screenContainerEl.addEventListener("mousemove", wakeUpAndResetTimer);

    screenContainerEl.addEventListener("mouseleave", () => {
      if (!screenContainerEl.classList.contains("is-standby")) {
        const drawer = document.getElementById("kazumiFsEpisodeDrawer");
        const drawerOpen = drawer && !drawer.classList.contains("d-none");

        if (!drawerOpen && !isTheaterPlaybackPaused()) {
          screenContainerEl.classList.add("fs-controls-hidden");
        }
      }
    });
  }

  // 中央代理層：僅監聽真實滑鼠移動與滾輪，嚴禁監聽 mouseenter (避免 pointer-events auto 瞬間觸發虛假合成事件導致反覆抖動死循環)
  if (screenOverlay) {
    screenOverlay.addEventListener("mousemove", wakeUpAndResetTimer);

    screenOverlay.addEventListener("wheel", handleHoverWheel, {
      passive: false,
    });
  }

  if (topBar) {
    topBar.addEventListener("mousemove", wakeUpAndResetTimer);

    topBar.addEventListener("mouseenter", wakeUpAndResetTimer);

    topBar.addEventListener("wheel", handleHoverWheel, { passive: false });
  }

  if (timelineBar) {
    timelineBar.addEventListener("mousemove", wakeUpAndResetTimer);

    timelineBar.addEventListener("mouseenter", () => {
      if (fsHideTimer) clearTimeout(fsHideTimer);

      if (screenContainerEl)
        screenContainerEl.classList.remove("fs-controls-hidden");
    });

    timelineBar.addEventListener("mouseleave", () => {
      startFsIdleTimer();
    });

    timelineBar.addEventListener("wheel", handleHoverWheel, { passive: false });
  }

  if (screenOverlay) {
    // 中央點擊切換播放/暫停，雙擊切換全螢幕
    let clickTimeout = null;

    screenOverlay.addEventListener("click", (e) => {
      const { isOpen, isFs } = getTheaterViewState();

      if (!isFs && !isOpen) return;

      if (
        typeof window.isKazumiStandby === "function" &&
        window.isKazumiStandby()
      )
        return;

      // 若點擊位置在畫面頂部 60px 或底部 85px (控制軸與時間列區域)，忽略中央代理層點擊，留給真實控制列
      const rect = screenOverlay.getBoundingClientRect();
      const y = e.clientY - rect.top;

      if (y > rect.height - 85 || y < 60) return;

      if (clickTimeout) {
        clearTimeout(clickTimeout);
        clickTimeout = null;

        return;
      }

      clickTimeout = setTimeout(() => {
        clickTimeout = null;

        if (typeof window.toggleDanmakuPlayPause === "function") {
          window.toggleDanmakuPlayPause();
        }

        wakeUpAndResetTimer();
      }, 250);
    });

    screenOverlay.addEventListener("dblclick", (e) => {
      e.preventDefault();

      if (clickTimeout) {
        clearTimeout(clickTimeout);
        clickTimeout = null;
      }

      if (typeof window.toggleKazumiFullscreen === "function") {
        window.toggleKazumiFullscreen();
      }
    });
  }

  // 全域滾輪備援監聽：若處於全螢幕或劇院開啟狀態且滑鼠在播放器上方，攔截滾輪即時調整音量 (待命狀態不響應)
  window.addEventListener(
    "wheel",
    (e) => {
      const { container, isOpen, isFs } = getTheaterViewState();

      if (isFs) {
        if (
          typeof window.isKazumiStandby === "function" &&
          window.isKazumiStandby()
        )
          return;

        e.preventDefault();
        const delta = e.deltaY < 0 ? 5 : -5;

        if (typeof window.adjustKazumiVolume === "function") {
          window.adjustKazumiVolume(delta);
        }

        wakeUpAndResetTimer();
      } else if (isOpen && container) {
        const rect = container.getBoundingClientRect();

        if (
          e.clientX >= rect.left &&
          e.clientX <= rect.right &&
          e.clientY >= rect.top &&
          e.clientY <= rect.bottom
        ) {
          if (
            typeof window.isKazumiStandby === "function" &&
            window.isKazumiStandby()
          )
            return;

          e.preventDefault();
          const delta = e.deltaY < 0 ? 5 : -5;

          if (typeof window.adjustKazumiVolume === "function") {
            window.adjustKazumiVolume(delta);
          }
        }
      }
    },
    { passive: false },
  );
}

// ==========================================
// Kazumi 彈幕開關與全域控制
// ==========================================

// 彈幕總開關（「彈幕: 開/關」按鈕）：切換 danmakuEnabled、更新一般與全螢幕兩組按鈕的文字樣式、顯示/隱藏圖層；
// 重新開啟時若佇列已有資料就直接重啟迴圈，沒資料但有正在播的動漫就重新向後端抓。
window.toggleDanmaku = function () {
  danmakuEnabled = !danmakuEnabled;
  const toggleBtn = document.getElementById("danmakuToggleBtn");
  const fsToggleBtn = document.getElementById("kazumiFsDanmakuToggleBtn");
  const fsStatusText = document.getElementById("kazumiFsDanmakuStatusText");

  if (toggleBtn) {
    toggleBtn.innerHTML = danmakuEnabled
      ? `<i class="bi bi-chat-square-dots-fill text-warning"></i> 彈幕: 開`
      : `<i class="bi bi-chat-square-dots text-muted"></i> 彈幕: 關`;
  }

  if (fsStatusText) {
    fsStatusText.textContent = danmakuEnabled ? "彈幕: 開" : "彈幕: 關";
  }

  if (fsToggleBtn) {
    if (danmakuEnabled) {
      fsToggleBtn.classList.remove("btn-outline-secondary");

      fsToggleBtn.classList.add("btn-outline-light");
    } else {
      fsToggleBtn.classList.remove("btn-outline-light");

      fsToggleBtn.classList.add("btn-outline-secondary");
    }
  }

  const overlay = document.getElementById("danmakuOverlay");

  if (overlay) overlay.style.display = danmakuEnabled ? "block" : "none";

  if (danmakuEnabled) {
    if (currentDanmakuQueue && currentDanmakuQueue.length > 0) {
      startDanmakuLoop();
    } else if (window.currentPlayingAnime) {
      startDanmakuStream(
        window.currentPlayingAnime.title,
        window.currentPlayingAnime.cid,
        window.currentPlayingAnime.ep,
      );
    }

    showToast("已開啟彈幕顯示", "bi-chat-dots-fill text-warning");
  } else {
    showToast("已關閉彈幕顯示", "bi-chat-dots text-secondary");
  }
};

// ==========================================
// Kazumi 全螢幕與沈浸式浮動控制核心
// ==========================================

// fsHideTimer：全螢幕控制列「閒置幾秒後自動隱藏」的計時器編號
let fsHideTimer = null;

// 切換全螢幕：全螢幕的對象是整個播放容器 (kazumiScreenContainer) 而不是 video，
// 這樣自訂的控制列與彈幕圖層才會一起進入全螢幕。為了相容舊瀏覽器，同時寫了 webkit/moz/ms 前綴版本。
window.toggleKazumiFullscreen = function () {
  const container = document.getElementById("kazumiScreenContainer");

  if (!container) return;

  const isFs =
    document.fullscreenElement ||
    document.webkitFullscreenElement ||
    document.mozFullScreenElement ||
    document.msFullscreenElement;

  if (isFs) {
    if (document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    } else if (document.webkitExitFullscreen) {
      document.webkitExitFullscreen();
    }
  } else {
    if (container.requestFullscreen) {
      container.requestFullscreen().catch(() => {});
    } else if (container.webkitRequestFullscreen) {
      container.webkitRequestFullscreen();
    } else if (container.mozRequestFullScreen) {
      container.mozRequestFullScreen();
    } else if (container.msRequestFullscreen) {
      container.msRequestFullscreen();
    }
  }
};

// 全螢幕狀態改變時 (fullscreenchange 事件) 觸發：進入全螢幕就顯示頂部列/彈幕發送列/選集按鈕並啟動閒置計時；
// 離開就把這些隱藏、按鈕文字改回「全螢幕」。
function handleFullscreenChange() {
  const container = document.getElementById("kazumiScreenContainer");

  if (!container) return;

  const isFs = !!(
    document.fullscreenElement === container ||
    document.webkitFullscreenElement === container
  );
  const topBar = document.getElementById("kazumiFsTopBar");
  const danmakuBar = document.getElementById("kazumiFsDanmakuBar");
  const drawerBtn = document.getElementById("kazumiFsDrawerBtn");
  const icon = document.getElementById("kazumiFsIcon");
  const btnText = document.getElementById("kazumiFsBtnText");
  const titleEl = document.getElementById("kazumiFsTitle");
  const drawer = document.getElementById("kazumiFsEpisodeDrawer");

  if (isFs) {
    container.classList.add("is-fullscreen");

    if (topBar) {
      topBar.classList.remove("d-none");

      topBar.classList.add("d-flex");
    }

    if (danmakuBar) {
      danmakuBar.classList.remove("d-none");

      danmakuBar.classList.add("d-flex");
    }

    if (drawerBtn) drawerBtn.classList.remove("d-none");

    if (icon) icon.className = "bi bi-fullscreen-exit";

    if (btnText) btnText.textContent = "退出";
    const theaterTitle = document.getElementById("animePlayerTitle");

    if (titleEl && theaterTitle) {
      titleEl.textContent = theaterTitle.textContent || "動漫劇院播放中";
    }

    window.syncFullscreenEpisodeDrawer();

    startFsIdleTimer();
  } else {
    container.classList.remove("is-fullscreen");

    if (topBar) {
      topBar.classList.add("d-none");

      topBar.classList.remove("d-flex");
    }

    if (danmakuBar) {
      danmakuBar.classList.add("d-none");

      danmakuBar.classList.remove("d-flex");
    }

    if (drawer) drawer.classList.add("d-none");

    if (drawerBtn) drawerBtn.classList.add("d-none");

    if (icon) icon.className = "bi bi-fullscreen";

    if (btnText) btnText.textContent = "全螢幕";

    if (!container.classList.contains("is-standby")) {
      startFsIdleTimer();
    } else {
      container.classList.remove("fs-controls-hidden");
    }
  }
}

// 記住上一次滑鼠位置，用來判斷滑鼠是不是「真的有移動」
let lastFsMouseX = -1;
let lastFsMouseY = -1;

// 滑鼠在全螢幕播放器上移動：喚醒（顯示）控制列並重新開始閒置倒數。
// 位移小於 3px 的事件直接忽略，因為控制列顯示/隱藏會讓瀏覽器產生「假的」滑鼠事件，不過濾會造成控制列反覆閃爍。
window.onFullscreenMouseMove = function (e) {
  const container = document.getElementById("kazumiScreenContainer");

  if (!container) return;

  // 嚴格座標位移判定：過濾 pointer-events 切換引起的虛假合成事件 (位移 < 3px 忽略，杜絕控制項反覆出現消失之抖動)
  if (e && typeof e.clientX === "number" && typeof e.clientY === "number") {
    const dx = Math.abs(e.clientX - lastFsMouseX);
    const dy = Math.abs(e.clientY - lastFsMouseY);

    if (dx < 3 && dy < 3) {
      return;
    }

    lastFsMouseX = e.clientX;
    lastFsMouseY = e.clientY;
  }

  container.classList.remove("fs-controls-hidden");

  startFsIdleTimer();
};

// 影片（或 iframe 模式下的彈幕）是否處於暫停：暫停時控制列一律保持顯示，不自動隱藏
function isTheaterPlaybackPaused() {
  const video = document.getElementById("kazumiVideoPlayer");

  if (video && video.style.display !== "none" && video.src) return video.paused;

  return typeof isDanmakuPaused !== "undefined" && isDanmakuPaused;
}

// 開始（或重新開始）3 秒閒置倒數，時間到就替容器加上 fs-controls-hidden 類別，CSS 會把控制列藏起來。
// 待命畫面或選集抽屜開著時不隱藏。
function startFsIdleTimer() {
  const container = document.getElementById("kazumiScreenContainer");

  if (!container) return;

  if (fsHideTimer) clearTimeout(fsHideTimer);

  // 待命狀態下絕不隱藏控制項與搜尋介面
  if (container.classList.contains("is-standby")) {
    container.classList.remove("fs-controls-hidden");

    return;
  }

  fsHideTimer = setTimeout(() => {
    const drawer = document.getElementById("kazumiFsEpisodeDrawer");
    const drawerOpen = drawer && !drawer.classList.contains("d-none");

    if (
      !drawerOpen &&
      !container.classList.contains("is-standby") &&
      !isTheaterPlaybackPaused()
    ) {
      // 全螢幕或非全螢幕播放中，閒置 3 秒自動隱藏底部/頂部控制列，避免擋住影片！
      container.classList.add("fs-controls-hidden");
    }
  }, 3000);
}

// 快速選集抽屜切換
window.toggleFullscreenEpisodesDrawer = function (force) {
  const drawer = document.getElementById("kazumiFsEpisodeDrawer");

  if (!drawer) return;

  const shouldOpen =
    force !== undefined ? !!force : drawer.classList.contains("d-none");

  if (shouldOpen) {
    drawer.classList.remove("d-none");
    window.syncFullscreenEpisodeDrawer();
    const container = document.getElementById("kazumiScreenContainer");

    if (container) container.classList.remove("fs-controls-hidden");
  } else {
    drawer.classList.add("d-none");

    startFsIdleTimer();
  }
};

// 同步選集清單至全螢幕快速抽屜
// 做法：把原本選集面板 (.episode-list-container .ep-btn) 的按鈕複製一份到抽屜，點抽屜按鈕就等於點原按鈕。
window.syncFullscreenEpisodeDrawer = function () {
  const targetList = document.getElementById("kazumiFsEpisodeList");

  if (!targetList) return;
  targetList.innerHTML = "";

  const originButtons = document.querySelectorAll(
    ".episode-list-container .ep-btn",
  );

  if (originButtons.length === 0) {
    targetList.innerHTML = `<div class="text-white-50 small p-3 text-center">暫無選集清單</div>`;

    return;
  }

  originButtons.forEach((btn) => {
    const itemBtn = document.createElement("button");

    const isActive =
      btn.classList.contains("active") || btn.classList.contains("btn-primary");
    itemBtn.className = `btn btn-sm text-start text-truncate ${isActive ? "btn-primary active" : "btn-outline-secondary text-white"}`;
    itemBtn.innerHTML = btn.innerHTML;
    itemBtn.title = btn.title || btn.textContent.trim();

    itemBtn.onclick = () => {
      btn.click();
      window.syncFullscreenEpisodeDrawer();
    };

    targetList.appendChild(itemBtn);
  });
};

// 全螢幕即時彈幕發送
window.sendFsDanmaku = function () {
  const input = document.getElementById("kazumiFsDanmakuInput");

  if (!input) return;
  const val = input.value.trim();

  if (!val) return;

  createBulletDanmaku(val, "#22c55e");
  input.value = "";

  showToast(`彈幕已在全螢幕發送：「${val}」`, "bi-chat-dots-fill text-success");
};

// ==========================================
// B. Tachimanga 條漫閱讀器與全網檢索模組
// ==========================================

// 【本區塊總覽】漫畫 (Tachimanga 條漫) 閱讀器與書架：搜尋漫畫、選章節、卷軸式連續閱讀、縮放；
// 以及「立體書架」的收藏/同步功能。
// currentMangaZoom：目前閱讀縮放倍率
let currentMangaZoom = 1.0;

// 漫畫閱讀器的整體狀態：目前這本、章節清單、目前章節、當章圖片網址、最近一次搜尋結果
let mangaState = {
  currentManga: null, // { id, title, cover, author }
  chapters: [], // [ { id, title, index } ]
  currentChapterIdx: -1, // 目前閱讀章節索引
  pages: [], // 目前章節所有頁面 URL
  searchResults: [], // 最近搜尋結果
};

// ==========================================
// 全域立體書架管理輔助函式 (相容 acg.html 與 index.html)
// ==========================================

// 書架資料只存在記憶體 (window._mangaBookshelfMemory)，真正的持久化靠 syncBookshelfToServer 存到伺服器資料庫，
// 這樣換裝置登入也看得到同一份書架。
window.getMangaBookshelf = function () {
  return Array.isArray(window._mangaBookshelfMemory) ? window._mangaBookshelfMemory : [];
};

// 獨立防抖計時器：漫畫與小說分開防抖，避免連續儲存時漫畫變更被小說覆蓋遺失
let _mangaShelfSyncTimer = null;
let _novelShelfSyncTimer = null;

// 解析書架同步帳號 (session 登入者 → web_library_user → 預設)；訪客回傳 null
function resolveBookshelfUser(explicitUser) {
  let user = explicitUser;
  if (!user) {
    try {
      const uStr = sessionStorage.getItem("currentUser");
      if (uStr) user = JSON.parse(uStr).username;
    } catch (e) {}
  }
  user = (user || sessionStorage.getItem("web_library_user") || "guest").toLowerCase().trim();
  return !user || user === "訪客" || user === "guest" ? null : user;
}

// 跨裝置立體書架同步核心：將本地漫畫/小說書架推送到 NeDB 伺服器端
window.syncBookshelfToServer = function(type, list) {
  const user = resolveBookshelfUser();
  if (!user) return;

  if (type === 'manga') {
    clearTimeout(_mangaShelfSyncTimer);
    _mangaShelfSyncTimer = setTimeout(async () => {
      try {
        const payload = { user: user, manga: list };
        await fetch('/api/user/bookshelf', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        console.log(`[Bookshelf Sync] manga 立體書架已跨裝置持久化至 NeDB 資料庫`);
      } catch (e) {
        console.warn('[Bookshelf Sync] 同步至伺服器提示 (離線模式):', e.message);
      }
    }, 350);
  } else if (type === 'novel') {
    clearTimeout(_novelShelfSyncTimer);
    _novelShelfSyncTimer = setTimeout(async () => {
      try {
        const payload = { user: user, novel: list };
        await fetch('/api/user/bookshelf', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        console.log(`[Bookshelf Sync] novel 立體書架已跨裝置持久化至 NeDB 資料庫`);
      } catch (e) {
        console.warn('[Bookshelf Sync] 同步至伺服器提示 (離線模式):', e.message);
      }
    }, 350);
  } else {
    clearTimeout(_mangaShelfSyncTimer);
    clearTimeout(_novelShelfSyncTimer);
    setTimeout(async () => {
      try {
        const payload = {
          user: user,
          manga: window.getMangaBookshelf ? window.getMangaBookshelf() : [],
          novel: window.getNovelBookshelf ? window.getNovelBookshelf() : []
        };
        await fetch('/api/user/bookshelf', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        console.log(`[Bookshelf Sync] 全部立體書架已跨裝置持久化至 NeDB 資料庫`);
      } catch (e) {
        console.warn('[Bookshelf Sync] 同步至伺服器提示 (離線模式):', e.message);
      }
    }, 350);
  }
};

// 跨裝置立體書架同步核心：從 NeDB 伺服器端拉取書架並合併更新至本地記憶體
window.syncBookshelfFromServer = async function(username) {
  const user = resolveBookshelfUser(username);
  if (!user) return;

  try {
    const res = await fetch(`/api/user/bookshelf?user=${encodeURIComponent(user)}`);
    if (!res.ok) return;
    const data = await res.json();
    if (data && data.success) {
      if (Array.isArray(data.manga)) {
        window._mangaBookshelfMemory = data.manga;
        if (typeof window.renderMangaBookshelf === "function") {
          window.renderMangaBookshelf();
        }
      }
      if (Array.isArray(data.novel)) {
        window._novelBookshelfMemory = data.novel;
        if (typeof window.renderNovelBookshelf === "function") {
          window.renderNovelBookshelf();
        }
      }
      // 動漫觀看紀錄：伺服器是權威來源。伺服器還沒有紀錄時，把本機舊紀錄
      // (上一版的 localStorage 或本分頁快取) 上傳一次，之後清掉 localStorage 舊鍵
      if (Array.isArray(data.watchHistory)) {
        let list = data.watchHistory;
        const legacyKey = legacyWatchHistoryLocalKey(user);
        if (list.length === 0) {
          let local = [];
          try {
            local = JSON.parse(localStorage.getItem(legacyKey) || "null") ||
              JSON.parse(window.readWatchHistoryStore());
          } catch (e) {}
          if (Array.isArray(local) && local.length > 0) {
            list = local;
            window.writeWatchHistoryStore(list, true);
          }
        }
        try { localStorage.removeItem(legacyKey); } catch (e) {}
        window.writeWatchHistoryStore(list, false);
        if (typeof window.renderWatchHistoryGrid === "function") window.renderWatchHistoryGrid();
        if (typeof window.renderAnimeHistoryStandby === "function") window.renderAnimeHistoryStandby();
      }
      // 小說閱讀紀錄：同漫畫，伺服器是權威來源
      if (Array.isArray(data.novelHistory)) {
        sessionStorage.setItem(NOVEL_HISTORY_KEY, JSON.stringify(data.novelHistory));
    if (window.ContinueReading) window.ContinueReading.renderSoon(); // 階段 1：繼續閱讀卡片跟著更新
        if (typeof window.renderNovelHistoryStandby === "function") window.renderNovelHistoryStandby();
      }
      // 漫畫閱讀歷史：伺服器是權威來源 (只寫快取，不回傳伺服器)
      if (Array.isArray(data.mangaHistory)) {
        sessionStorage.setItem("web_library_manga_history", JSON.stringify(data.mangaHistory));
    if (window.ContinueReading) window.ContinueReading.renderSoon(); // 階段 1：繼續閱讀卡片跟著更新
        if (typeof window.renderMangaHistoryStandby === "function") {
          window.renderMangaHistoryStandby();
        }
      }
    }
  } catch (e) {
    console.warn('[Bookshelf Sync] 從伺服器拉取立體書架失敗 (離線屬正常):', e.message);
  }
};

// 儲存漫畫書架：更新記憶體 -> 重畫書架畫面 -> 排程同步到伺服器
window.saveMangaBookshelf = function (list) {
  window._mangaBookshelfMemory = list || [];
  if (typeof window.renderMangaBookshelf === "function") {
    window.renderMangaBookshelf();
  }
  if (typeof window.syncBookshelfToServer === "function") {
    window.syncBookshelfToServer('manga', list);
  }
};

window.getNovelBookshelf = function () {
  return Array.isArray(window._novelBookshelfMemory) ? window._novelBookshelfMemory : [];
};

// 儲存小說書架（流程同 saveMangaBookshelf）
window.saveNovelBookshelf = function (list) {
  window._novelBookshelfMemory = list || [];
  if (typeof window.renderNovelBookshelf === "function") {
    window.renderNovelBookshelf();
  }
  if (typeof window.syncBookshelfToServer === "function") {
    window.syncBookshelfToServer('novel', list);
  }
};

// 「放進書架 / 移出書架」切換按鈕：以書名判斷是否已在書架；
// 參數 title 書名、cover 封面網址（沒有就用預設圖）、btnEl 被點的按鈕（用來更新文字樣式）。
window.toggleMangaBookshelfItem = function (title, cover, btnEl) {
  if (!title) return;
  let shelf = window.getMangaBookshelf();

  const exists = shelf.some((b) => b.title === title);

  if (exists) {
    shelf = shelf.filter((b) => b.title !== title);
    window.saveMangaBookshelf(shelf);

    if (btnEl) {
      btnEl.className = "btn btn-xs btn-outline-primary rounded-pill px-2";
      btnEl.innerHTML = `<i class="bi bi-bookmark-plus"></i> + 放進書架`;
      btnEl.title = "將此漫畫放進條漫立體書架";
    }

    showToast(`已將《${title}》移出條漫書架`, "bi-trash text-warning");
  } else {
    shelf.unshift({
      title: title.trim(),
      cover:
        cover ||
        "https://images.unsplash.com/photo-1578632767115-351597cf2477?auto=format&fit=crop&w=400&q=80",
      tag: "條漫",
    });
    window.saveMangaBookshelf(shelf);

    if (btnEl) {
      btnEl.className = "btn btn-xs btn-primary rounded-pill px-2";
      btnEl.innerHTML = `<i class="bi bi-bookmark-check-fill"></i> 已在書架`;
      btnEl.title = "已在條漫書架中，點擊可移出";
    }

    const isGuest = !resolveBookshelfUser();
    const guestHint = isGuest ? "（訪客模式不會保存，重新整理後會消失）" : "";
    showToast(
      `🎉 成功將《${title}》收藏進條漫立體書架！${guestHint}`,
      "bi-star-fill text-warning",
    );
  }

  if (typeof window.renderMangaBookshelf === "function") {
    window.renderMangaBookshelf();
  }
};

// ============================================================
// 3D 擬真立體書架全域核心引擎 (支援琴鍵式相鄰波浪聯動 & 3D 抽書起伏)
// ============================================================

// 書本的「波浪」特效目前已停用，只負責清掉殘留的 transform，讓書本維持水平排列
function bindBookshelfWaveEffect(bookEl) {
  if (!bookEl) return;
  // 書本嚴格水平在一條直線上，移除殘留琴鍵波浪與不對稱旋轉
  bookEl.style.transform = '';
}

// 渲染條漫立體書架

// 判斷元素在畫面上是否真的可見（display:none / hidden / 不在版面流上都算不可見）
function isElementShown(el) {
  if (!el) return false;
  if (el.hidden) return false;
  const style = window.getComputedStyle(el);
  if (!style || style.display === "none" || style.visibility === "hidden") return false;
  // offsetParent 為 null 代表被祖先 display:none 藏住；position:fixed 的元素例外（它本來就沒有 offsetParent）
  return el.offsetParent !== null || style.position === "fixed";
}

// 判斷目標 Modal 是否真的開著（Bootstrap 會加 .show；某些舊流程用 inline display:block）
function isModalShown(id) {
  const modal = document.getElementById(id);
  return !!modal && (modal.classList.contains("show") || modal.style.display === "block");
}

// 判斷當前是否處於「漫畫或小說的立體書架畫面」。
// 重要：只有在書架待命畫面才算，進入閱讀（條漫瀑布流／小說正文）後一律不算。
//   - 漫畫：開始閱讀時 renderMangaWaterfall() 會把整個 #mangaPageWrapper 換成圖片，
//     #tachimangaPlaceholder 會消失；所以「placeholder 存在且可見」才是書架畫面。
//   - 小說：開始閱讀時 legadoPlaceholder 被設為 display:none，正文區 novelReadingArea 顯示。
// 首頁、ACG 專區等其他分頁沒有這兩個 placeholder 或 Modal 沒開，自然回傳 false。
window.isBookshelfPageActive = function() {
  const isMangaShelfVisible = isModalShown("mangaReaderModal") && isElementShown(document.getElementById("tachimangaPlaceholder"));
  const isNovelShelfVisible = isModalShown("novelReaderModal") && isElementShown(document.getElementById("legadoPlaceholder"));
  return !!(isMangaShelfVisible || isNovelShelfVisible);
};

// 判斷現在是否「在閱讀畫面」（Modal 開著但書架畫面不在）：用來加 body class，讓 CSS 也能強制藏垃圾桶
function isReaderViewActive() {
  const anyReaderOpen = isModalShown("mangaReaderModal") || isModalShown("novelReaderModal");
  return anyReaderOpen && !(typeof window.isBookshelfPageActive === "function" && window.isBookshelfPageActive());
}

// Bootstrap 5 的 ESC 關閉邏輯綁在「Modal 元素」上，不是 document：按 ESC 時事件只會送給
// 「目前有焦點」的那個 Modal。同時開兩層（閱讀器＋章節目錄、遊戲專區＋自訂加入）時，
// 若焦點留在底層，ESC 就會關掉底層、上層卻留在畫面上。
// 這裡在 capture 階段先攔 ESC：依實際開啟順序關掉最上層的 Modal。只有「單層 Modal 且焦點
// 就在該 Modal 裡面」時才放行給 Bootstrap 原生處理，其餘情況（多層、或焦點跑到 body）都由
// 這裡統一關閉，避免關錯層或 ESC 完全失效。
window.ensureStackedModalEscGuard = function() {
  if (window._stackedModalEscGuardBound) return;
  window._stackedModalEscGuardBound = true;

  // 記錄 Modal 的實際開啟順序（DOM 順序不等於開啟順序），關閉時移除。
  // 同時監聽 show 與 shown：若使用者在開場動畫還沒結束就按 ESC，開啟順序也已經記錄好了。
  const modalOpenOrder = (window._modalOpenOrder = window._modalOpenOrder || []);
  const rememberModalOpen = (e) => {
    const id = e.target && e.target.id;
    if (!id) return;
    const i = modalOpenOrder.indexOf(id);
    if (i !== -1) modalOpenOrder.splice(i, 1);
    modalOpenOrder.push(id);
  };
  document.addEventListener("show.bs.modal", rememberModalOpen);
  document.addEventListener("shown.bs.modal", rememberModalOpen);
  document.addEventListener("hidden.bs.modal", (e) => {
    const id = e.target && e.target.id;
    const i = modalOpenOrder.indexOf(id);
    if (i !== -1) modalOpenOrder.splice(i, 1);
    // Bootstrap 關閉任一層時會無條件移除 body.modal-open（即使底下還有 Modal 開著），這裡補回
    if (document.querySelector(".modal.show")) document.body.classList.add("modal-open");
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" && e.key !== "Esc") return;
    // 輸入法組字中的 ESC 是在取消組字，不要插手
    if (e.isComposing || e.keyCode === 229) return;

    // 「開著」包含兩個階段：已經有 .show，或 Bootstrap 剛把 display 設成 block、動畫還沒播完。
    // 只檢查畫面上可見的 modal 還不夠：上層 Modal 開場動畫中按 ESC 時它可能還沒套上 .show，
    // 因此另外參考 _modalOpenOrder（show.bs.modal 已經記錄開啟順序）判斷是不是「正在疊第二層」。
    const isOpenModal = (m) => !!m && (m.classList.contains("show") || m.style.display === "block");
    const visibleModals = Array.from(document.querySelectorAll(".modal")).filter(isOpenModal);
    const orderedModals = modalOpenOrder
      .map((id) => document.getElementById(id))
      // 只留真的開著（或 Bootstrap 正在開啟中，_isShown 已為 true）的 Modal，
      // 過濾掉換頁等情況沒觸發 hidden.bs.modal 而殘留的過期紀錄
      .filter((m) => {
        if (!m || !m.classList.contains("modal")) return false;
        const inst = window.bootstrap && bootstrap.Modal ? bootstrap.Modal.getInstance(m) : null;
        return isOpenModal(m) || !!(inst && inst._isShown);
      });
    const hasStackedModal = orderedModals.length > 1;

    if (!visibleModals.length && !hasStackedModal) return;

    // 只有一層、而且焦點就在該 Modal 裡面：交給 Bootstrap 原生處理（行為完全一致）
    if (visibleModals.length === 1 && !hasStackedModal && visibleModals[0].contains(e.target)) return;

    // 到這裡代表：①多層 Modal（含正在開場動畫的上層），焦點可能留在底層，原生會關錯層，或
    // ②只有一層但焦點已跑到 Modal 外面（例如剛關掉上層目錄後焦點回到 body，ESC 會失效）。
    // 兩種情況都統一由這裡關閉最上層那一個。
    e.preventDefault();
    if (typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
    e.stopPropagation();

    // 依實際開啟順序找最上層；順序資料缺失時退回畫面上最後一個
    const top = orderedModals.length
      ? orderedModals[orderedModals.length - 1]
      : visibleModals[visibleModals.length - 1];
    try {
      if (window.bootstrap && bootstrap.Modal) {
        const instance = bootstrap.Modal.getOrCreateInstance(top);
        // 上層 Modal 可能還在開場動畫中（還沒套上 .show）：直接 hide() 會被 Bootstrap 的
        // _isTransitioning 擋掉，改成等 shown 之後再關，避免「按了 ESC 卻沒反應」。
        if (!isOpenModal(top) || instance._isTransitioning) {
          top.addEventListener("shown.bs.modal", () => {
            bootstrap.Modal.getOrCreateInstance(top).hide();
          }, { once: true });
        } else {
          instance.hide();
        }
      } else {
        top.classList.remove("show");
        top.style.display = "none";
        top.setAttribute("aria-hidden", "true");
      }
    } catch (err) {
      console.warn("關閉上層 Modal 失敗：", err);
    }
  }, true);
};

window.ensureStackedModalEscGuard();

// 灰燼粉末慢速升騰特效 (出現在垃圾桶/滑鼠放開處，調慢至 1.4~1.8 秒浪漫慢速漂浮)
window.disintegrateBookToPowder = function(bookElement, onComplete, originCoords) {
  // 1. 書架上的書本原地平滑縮小淡出
  if (bookElement) {
    bookElement.classList.add('book-disintegrating');
  }

  // 2. 取得粉末生成的發射中心點：優先取滑鼠放開處座標，次之取垃圾桶中心
  let originX = window.innerWidth - 80;
  let originY = window.innerHeight - 60;
  if (originCoords && typeof originCoords.x === 'number' && typeof originCoords.y === 'number') {
    originX = originCoords.x;
    originY = originCoords.y;
  } else {
    const trashEl = document.getElementById("globalBookshelfTrashBin");
    if (trashEl) {
      const tRect = trashEl.getBoundingClientRect();
      originX = tRect.left + tRect.width / 2;
      originY = tRect.top + tRect.height / 2;
    }
  }

  // 3. 建立全螢幕最高層級透明繪圖 Canvas
  const canvas = document.createElement('canvas');
  canvas.style.position = 'fixed';
  canvas.style.top = '0';
  canvas.style.left = '0';
  canvas.style.width = '100vw';
  canvas.style.height = '100vh';
  canvas.style.pointerEvents = 'none';
  canvas.style.zIndex = '99999';
  document.body.appendChild(canvas);

  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  const ctx = canvas.getContext('2d');

  // 4. 在垃圾桶滑鼠處生成 180 顆緩慢升騰飄浮的灰燼微塵
  const particleCount = 180;
  const particles = [];
  const colors = [
    '#ef4444', '#f97316', '#f59e0b', '#fbbf24', '#ffffff', '#fecaca',
    'rgba(239, 68, 68, 0.95)', 'rgba(249, 115, 22, 0.9)', 'rgba(251, 191, 36, 0.85)'
  ];

  for (let i = 0; i < particleCount; i++) {
    const px = originX + (Math.random() - 0.5) * 44;
    const py = originY + (Math.random() - 0.5) * 36;
    const size = Math.random() * 2.8 + 1.4;

    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.1;
    const speed = Math.random() * 2.4 + 0.8; // 大幅調慢初速度
    particles.push({
      x: px,
      y: py,
      vx: Math.cos(angle) * speed + (Math.random() - 0.5) * 1.2,
      vy: Math.sin(angle) * speed - Math.random() * 1.4,
      radius: size,
      color: colors[Math.floor(Math.random() * colors.length)],
      alpha: 1.0,
      decay: Math.random() * 0.008 + 0.006, // 壽命調慢延長至 1.4 ~ 1.8 秒
      sway: (Math.random() - 0.5) * 0.15,
      life: 0
    });
  }

  // 5. 慢速流體灰燼動畫循環
  // 用 requestAnimationFrame 每一幀重畫：每顆粒子位置 += 速度、透明度遞減、半徑縮小，
  // 全部粒子透明度都消失 (alive 為 0) 後，移除 canvas 並呼叫 onComplete（真正把書從書架資料刪掉）。
  let animId;
  function renderDust() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    let alive = 0;

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (p.alpha > 0.01) {
        alive++;
        p.life++;
        p.x += p.vx + Math.sin(p.life * 0.06) * 0.45;
        p.y += p.vy;
        p.vy += 0.015;
        p.alpha -= p.decay;
        p.radius = Math.max(0.2, p.radius * 0.992);

        ctx.save();
        ctx.globalAlpha = Math.max(0, p.alpha);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    if (alive > 0) {
      animId = requestAnimationFrame(renderDust);
    } else {
      cancelAnimationFrame(animId);
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
      if (typeof onComplete === 'function') onComplete();
    }
  }

  renderDust();
};

// 綁定全螢幕右下角固定懸浮垃圾桶 Drag & Drop 事件
// 垃圾桶元素不存在就動態建立；用 dataset.bound 旗標確保事件只綁一次（因為每次渲染書架都會呼叫這個函式）。
// 書本拖曳時用 dataTransfer 帶著 {type, title}，放開 (drop) 時據此判斷要從漫畫或小說書架刪除。
window.setupGlobalBookshelfTrashBin = function() {
  let trash = document.getElementById("globalBookshelfTrashBin");
  if (!trash) {
    trash = document.createElement("div");
    trash.id = "globalBookshelfTrashBin";
    trash.className = "global-bookshelf-trash";
    trash.title = "拖曳書本至此丟入垃圾桶刪除";
    trash.innerHTML = `
      <div class="trash-icon-wrap">
        <i class="bi bi-trash3-fill"></i>
      </div>
      <div class="trash-label">
        <span class="trash-title">拖曳丟入垃圾桶</span>
        <span class="trash-desc">放開後化作粉末移出書架</span>
      </div>
    `;
    document.body.appendChild(trash);
  }
  if (trash.dataset.bound === 'true') return;
  trash.dataset.bound = 'true';

  trash.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    trash.classList.add('trash-hover');
  });

  trash.addEventListener('dragleave', (e) => {
    if (!trash.contains(e.relatedTarget)) {
      trash.classList.remove('trash-hover');
    }
  });

  trash.addEventListener('drop', (e) => {
    e.preventDefault();
    trash.classList.remove('trash-hover', 'trash-ready');
    trash.classList.add('trash-dumped');
    setTimeout(() => trash.classList.remove('trash-dumped'), 350);
    try {
      const raw = e.dataTransfer.getData('text/plain');
      if (raw) {
        const data = JSON.parse(raw);
        if (data && data.title) {
          const targetBook = window._currentlyDraggedBookEl || document.querySelector(`.bookshelf-book[data-book-title="${data.title}"]`);
          // 獲取滑鼠放開時在垃圾桶上的座標
          const mouseCoords = { x: e.clientX, y: e.clientY };
          window.disintegrateBookToPowder(targetBook, () => {
            if (data.type === 'manga' && typeof window.removeBookFromMangaShelf === 'function') {
              window.removeBookFromMangaShelf(data.title);
            } else if (data.type === 'novel' && typeof window.removeBookFromNovelShelf === 'function') {
              window.removeBookFromNovelShelf(data.title);
            }
          }, mouseCoords);
        }
      }
    } catch (err) {
      console.error("Global trash drop error:", err);
    }
  });

  trash.addEventListener('click', () => {
    showToast('💡 提示：將任何書本長按拖曳丟進右下角垃圾桶，即可在垃圾桶處化作粉末移出', 'bi-trash text-warning');
  });

  // Modal 監聽確保首頁與關閉時隱藏垃圾桶
  ['mangaReaderModal', 'novelReaderModal'].forEach(id => {
    const modal = document.getElementById(id);
    if (modal && !modal.dataset.trashBound) {
      modal.dataset.trashBound = 'true';
      modal.addEventListener('hidden.bs.modal', () => {
        // 關閉閱讀器時交給統一函式處理：一併隱藏垃圾桶並清掉 body 的狀態 class
        if (typeof window.updateBookshelfTrashVisibility === 'function') {
          window.updateBookshelfTrashVisibility();
        } else {
          const t = document.getElementById("globalBookshelfTrashBin");
          if (t) t.style.display = "none";
        }
      });
      modal.addEventListener('shown.bs.modal', () => {
        window.ensureBookshelfTrashObserver();
        if (typeof window.updateBookshelfTrashVisibility === 'function') {
          window.updateBookshelfTrashVisibility();
        }
      });
    }
  });

  // 記錄閱讀器畫面的任何 DOM 變化（換章節、切回書架…），自動重算垃圾桶可見度
  window.ensureBookshelfTrashObserver();
};

// 更新右下角垃圾桶可見度：嚴格限定只有在漫畫或小說的「立體書架畫面」才顯示。
// 閱讀畫面（條漫瀑布流、小說正文、章節目錄）一律隱藏，並同步切換 body 的
// bookshelf-shelf-mode / bookshelf-reader-mode 兩個 class，讓 CSS 也有一層保險，
// 即使未來新增的流程漏呼叫這段，垃圾桶也不會壓在閱讀內容上。
// （多層 Modal 關閉後遺失 body.modal-open 的修復統一由 ensureStackedModalEscGuard 的
//   hidden.bs.modal 監聽處理，不在這裡重複做。）
window.updateBookshelfTrashVisibility = function() {
  const trash = document.getElementById("globalBookshelfTrashBin");
  const shelfActive = typeof window.isBookshelfPageActive === "function" && window.isBookshelfPageActive();

  if (document.body) {
    document.body.classList.toggle("bookshelf-shelf-mode", shelfActive);
    document.body.classList.toggle("bookshelf-reader-mode", !shelfActive && isReaderViewActive());
  }

  if (!trash) return;

  // 不是書架畫面（閱讀中、Modal 關閉、其他任何頁面）：強制隱藏並清掉拖曳狀態
  if (!shelfActive) {
    trash.style.display = "none";
    trash.classList.remove("trash-ready", "trash-hover", "trash-dumped");
    return;
  }

  // 書架畫面：有書才顯示（空書架沒有東西可以拖進去）
  const isMangaOpen = isModalShown("mangaReaderModal");
  const isNovelOpen = isModalShown("novelReaderModal");

  const mangaCount = (typeof window.getMangaBookshelf === 'function' ? window.getMangaBookshelf().length : 0);
  const novelCount = (typeof window.getNovelBookshelf === 'function' ? window.getNovelBookshelf().length : 0);

  if ((isMangaOpen && mangaCount > 0) || (isNovelOpen && novelCount > 0)) {
    trash.style.display = "flex";
  } else {
    trash.style.display = "none";
  }
};

// 監聽兩個閱讀器 Modal 的 DOM 變化（漫畫換章節會整塊換掉 wrapper、小說切換正文區…）。
// 任何畫面切換都自動重算一次垃圾桶可見度；用 requestAnimationFrame 合併同一影格的多筆觸發。
// 注意：SPA 無縫換頁（seamlessNavigateTo）會把整個 body 內容換掉，舊的 Modal 節點會脫離畫面，
// 因此每次書架重新渲染時都「先斷開舊 Observer 再對目前的節點重綁」，避免監聽失效。
window.ensureBookshelfTrashObserver = function() {
  if (typeof MutationObserver === "undefined") return;

  if (window._bookshelfTrashObserver) {
    try { window._bookshelfTrashObserver.disconnect(); } catch (e) {}
    window._bookshelfTrashObserver = null;
  }

  let scheduled = false;
  const scheduleUpdate = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      if (typeof window.updateBookshelfTrashVisibility === "function") {
        window.updateBookshelfTrashVisibility();
      }
    });
  };

  const observer = new MutationObserver(scheduleUpdate);
  // 只監聽兩個閱讀器 Modal：樹狀目錄／選集抽屜屬於「上層 Modal」，關閉時的 body.modal-open
  // 修復由 ensureStackedModalEscGuard 的 hidden.bs.modal 監聽負責，不需要在這裡重複觀察整棵子樹。
  ["mangaReaderModal", "novelReaderModal"].forEach((id) => {
    const modal = document.getElementById(id);
    if (modal) {
      observer.observe(modal, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["style", "class", "hidden"],
      });
    }
  });
  window._bookshelfTrashObserver = observer;
};

// 綁定書本拖曳至垃圾桶的事件；回傳 { active } 供點擊事件判斷是否正在拖曳
function bindBookshelfDrag(bookEl, type, title) {
  const drag = { active: false };
  const trash = () => document.getElementById("globalBookshelfTrashBin");
  bookEl.addEventListener("dragstart", (e) => {
    drag.active = true;
    window._currentlyDraggedBookEl = bookEl;
    bookEl.classList.add("dragging-book");
    e.dataTransfer.setData("text/plain", JSON.stringify({ type, title }));
    e.dataTransfer.effectAllowed = "move";
    const t = trash();
    if (t) {
      t.style.display = "flex";
      t.classList.add("trash-ready");
    }
  });
  bookEl.addEventListener("dragend", () => {
    bookEl.classList.remove("dragging-book");
    const t = trash();
    if (t) t.classList.remove("trash-ready", "trash-hover");
    setTimeout(() => {
      drag.active = false;
      window._currentlyDraggedBookEl = null;
      window.updateBookshelfTrashVisibility();
    }, 100);
  });
  return drag;
}

// 渲染漫畫書架：清空容器後，替書架中每本書建立一個 3D 書本 DOM（封面、書脊、內頁），
// 設定可拖曳 (draggable) 以便丟進垃圾桶，點擊則開啟該漫畫的搜尋/選集抽屜；沒有書時顯示空書架提示。
// 最後用 GSAP（動畫函式庫，若有載入）做依序彈出的進場動畫。
window.renderMangaBookshelf = function () {
  const grid = document.getElementById("mangaBookshelfGrid");
  if (!grid) return;
  const shelf = window.getMangaBookshelf ? window.getMangaBookshelf() : [];
  grid.innerHTML = "";
  window.setupGlobalBookshelfTrashBin();
  window.updateBookshelfTrashVisibility();

  if (shelf.length === 0) {
    grid.innerHTML = `
            <div class="text-white-50 py-5 small text-center w-100 d-flex flex-column align-items-center justify-content-center">
                <i class="bi bi-collection fs-1 text-primary opacity-50 mb-2"></i>
                <div class="fw-semibold fs-6 text-white mb-1">條漫書架目前尚無藏書</div>
                <div class="text-white-50 small mb-3">可在上方搜尋漫畫或選集抽屜點擊「+ 放進書架」，即可將喜愛的作品陳列於此！</div>
                <button class="btn btn-sm btn-outline-primary rounded-pill px-3" data-on-click="openMangaSearchModal" data-args='[""]'>
                    <i class="bi bi-search me-1"></i> 前往搜尋漫畫
                </button>
            </div>
        `;
    return;
  }

  shelf.forEach((book) => {
    const bookEl = document.createElement("div");
    bookEl.className = "bookshelf-book";
    bookEl.setAttribute("draggable", "true");
    bookEl.setAttribute("data-book-title", book.title);
    bookEl.setAttribute("title", "點擊開卷 · 長按拖曳至右下角垃圾桶可粉碎刪除");

    bookEl.innerHTML = `
            <span class="bookshelf-badge bg-primary text-white">${escapeHtml(book.tag || "條漫")}</span>
            <div class="book-3d-chassis">
                <div class="book-3d-pages">
                    <div class="book-3d-inner-page">
                        <div class="book-inner-sketch">MANGA</div>
                        <div class="book-inner-content">
                            <div class="book-inner-vol">Vol.01</div>
                            <div class="book-inner-title">${escapeHtml(book.title)}</div>
                            <div class="book-inner-desc">EPISODE · START</div>
                        </div>
                    </div>
                </div>
                <div class="book-3d-spine"></div>
                <div class="book-3d-cover">
                    <img src="${escapeHtml(book.cover)}" alt="${escapeHtml(book.title)}" loading="lazy" data-fallback-src="https://images.unsplash.com/photo-1578632767115-351597cf2477?auto=format&fit=crop&w=400&q=80">
                    <div class="book-cover-crease"></div>
                    <div class="book-cover-gloss"></div>
                </div>
            </div>
            <div class="bookshelf-book-title" title="${escapeHtml(book.title)}">${escapeHtml(book.title)}</div>
            <div class="bookshelf-book-sub">點擊開卷</div>
        `;

    const drag = bindBookshelfDrag(bookEl, "manga", book.title);

    bookEl.onclick = () => {
      if (drag.active) return;
      if (typeof window.openMangaSearchModal === "function") {
        window.openMangaSearchModal(book.title);
      }
    };

    bindBookshelfWaveEffect(bookEl);

    grid.appendChild(bookEl);
  });

  if (typeof gsap !== "undefined") {
    gsap.from("#mangaBookshelfGrid .bookshelf-book", {
      y: 20,
      opacity: 0,
      duration: 0.4,
      stagger: 0.04,
      ease: "power2.out",
      clearProps: "all"
    });
  }
};

// 依書名把漫畫從書架移除（垃圾桶粉碎動畫結束後呼叫）
window.removeBookFromMangaShelf = function (title) {
  let shelf = window.getMangaBookshelf();
  shelf = shelf.filter((b) => b.title !== title);
  window.saveMangaBookshelf(shelf);
  if (typeof window.renderMangaBookshelf === "function") {
    window.renderMangaBookshelf();
  }
  showToast(`✨ 《${title}》已化為粉末微塵，自條漫書架移出`, "bi-trash3-fill text-danger");
};

// 渲染小說立體書架 (智能區分本機上傳與線上搜尋開卷)
window.renderNovelBookshelf = function () {
  const grid = document.getElementById("novelBookshelfGrid");
  if (!grid) return;
  if (typeof window.renderNovelHistoryStandby === "function") window.renderNovelHistoryStandby();
  const shelf = window.getNovelBookshelf ? window.getNovelBookshelf() : [];
  grid.innerHTML = "";
  window.setupGlobalBookshelfTrashBin();
  window.updateBookshelfTrashVisibility();

  if (shelf.length === 0) {
    grid.innerHTML = `
            <div class="text-muted py-5 small text-center w-100 d-flex flex-column align-items-center justify-content-center">
                <i class="bi bi-book-half fs-1 text-success opacity-50 mb-2"></i>
                <div class="fw-bold fs-6 novel-empty-tip-title mb-1">小說書房目前尚無藏書</div>
                <div class="novel-empty-tip-desc small mb-3">可在上方搜尋輕小說或點擊「上傳電子書」，即可將喜愛的作品陳列於此！</div>
                <div class="d-flex gap-2">
                    <button class="btn btn-sm btn-success rounded-pill px-3 fw-semibold shadow-sm" data-on-click="openNovelSearchModal" data-args='[""]'>
                        <i class="bi bi-search me-1"></i> 搜尋線上小說
                    </button>
                    <button class="btn btn-sm btn-success rounded-pill px-3" data-on-click="triggerElementClick" data-args='["novelLocalFileInput"]'>
                        <i class="bi bi-upload me-1"></i> 上傳本機小說
                    </button>
                </div>
            </div>
        `;
    return;
  }

  shelf.forEach((book) => {
    const bookEl = document.createElement("div");
    bookEl.className = "bookshelf-book";
    bookEl.setAttribute("draggable", "true");
    bookEl.setAttribute("data-book-title", book.title);
    bookEl.setAttribute("title", "點擊開卷 · 長按拖曳至右下角垃圾桶可粉碎刪除");

    const isLocal = !!(
      book.isLocal ||
      book.source === "local" ||
      (book.tag && book.tag.includes("本機"))
    );

    const badgeClass = isLocal
      ? "bg-info text-dark fw-bold"
      : "bg-success text-white";
    const badgeText = isLocal ? "本機上傳" : "線上輕小說";
    const subText = isLocal ? "點擊開卷 (本機)" : "點擊翻閱 (線上)";

    bookEl.innerHTML = `
            <span class="bookshelf-badge ${badgeClass}">${escapeHtml(book.tag || badgeText)}</span>
            <div class="book-3d-chassis">
                <div class="book-3d-pages">
                    <div class="book-3d-inner-page">
                        <div class="book-inner-sketch">NOVEL</div>
                        <div class="book-inner-content">
                            <div class="book-inner-vol">${isLocal ? "本機檔" : "第 1 卷"}</div>
                            <div class="book-inner-title">${escapeHtml(book.title)}</div>
                            <div class="book-inner-desc">CHAPTER · OPEN</div>
                        </div>
                    </div>
                </div>
                <div class="book-3d-spine"></div>
                <div class="book-3d-cover">
                    <img src="${escapeHtml(book.cover)}" alt="${escapeHtml(book.title)}" loading="lazy" data-fallback-src="https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=400&q=80">
                    <div class="book-cover-crease"></div>
                    <div class="book-cover-gloss"></div>
                </div>
            </div>
            <div class="bookshelf-book-title text-dark" title="${escapeHtml(book.title)}">${escapeHtml(book.title)}</div>
            <div class="bookshelf-book-sub ${isLocal ? "text-primary fw-semibold" : ""}">${subText}</div>
        `;

    const drag = bindBookshelfDrag(bookEl, "novel", book.title);

    bookEl.onclick = async () => {
      if (drag.active) return;
      if (isLocal) {
        // 本機電子書開卷邏輯：自 IndexedDB 讀取完整章節
        // （本機上傳的 txt/epub 內容很大，不能放 localStorage，所以存瀏覽器的 IndexedDB 資料庫）
        const bookId = book.id || "local_" + book.title.replace(/\s+/g, "_");
        let localData = await getLocalNovelFromDB(bookId);

        // 若未找到，嘗試按標題查詢
        if (
          !localData &&
          window.novelState &&
          window.novelState.currentNovel &&
          window.novelState.currentNovel.title === book.title
        ) {
          localData = {
            title: book.title,
            chapters: window.novelState.chapters,
          };
        }

        if (
          localData &&
          Array.isArray(localData.chapters) &&
          localData.chapters.length > 0
        ) {
          loadLocalBookIntoReader(localData.title, localData.chapters, bookId);

          // 切換為閱讀中畫面
          const placeholder = document.getElementById("legadoPlaceholder");
          if (placeholder) placeholder.style.display = "none";
          const readingArea = document.getElementById("novelReadingArea");
          if (readingArea) readingArea.style.display = "block";
        } else {
          showToast(
            `⚠️ 未在本地快取找到《${book.title}》的內容，請點擊「上傳電子書」重新載入！`,
            "bi-exclamation-triangle text-warning",
          );
        }
      } else {
        // 線上小說：開啟搜尋與選集抽屜
        if (typeof window.openNovelSearchModal === "function") {
          window.openNovelSearchModal(book.title);
        }
      }
    };

    bindBookshelfWaveEffect(bookEl);

    grid.appendChild(bookEl);
  });

  if (typeof gsap !== "undefined") {
    gsap.from("#novelBookshelfGrid .bookshelf-book", {
      y: 20,
      opacity: 0,
      duration: 0.4,
      stagger: 0.04,
      ease: "power2.out",
      clearProps: "all"
    });
  }
};

// 依書名把小說從書架移除
window.removeBookFromNovelShelf = function (title) {
  let shelf = window.getNovelBookshelf();
  shelf = shelf.filter((b) => b.title !== title);
  window.saveNovelBookshelf(shelf);
  if (typeof window.renderNovelBookshelf === "function") {
    window.renderNovelBookshelf();
  }
  showToast(`✨ 《${title}》已化為粉末微塵，自小說書房移出`, "bi-trash3-fill text-danger");
};

// 監聽 Modal 開啟自動觸發書架渲染與 GSAP 彈性擺入
document.addEventListener("DOMContentLoaded", () => {
  const mangaModal = document.getElementById("mangaReaderModal");

  if (mangaModal) {
    mangaModal.addEventListener("shown.bs.modal", () => {
      if (typeof window.renderMangaBookshelf === "function") {
        window.renderMangaBookshelf();
      }
    });
  }

  const novelModal = document.getElementById("novelReaderModal");

  if (novelModal) {
    novelModal.addEventListener("shown.bs.modal", () => {
      if (typeof window.setNovelTheme === "function") window.setNovelTheme(novelState.theme || "sepia");
      if (typeof window.renderNovelBookshelf === "function") {
        window.renderNovelBookshelf();
      }
    });
  }

  // 初次載入渲染待命書架
  setTimeout(() => {
    if (typeof window.renderMangaBookshelf === "function")
      window.renderMangaBookshelf();

    if (typeof window.renderNovelBookshelf === "function")
      window.renderNovelBookshelf();
  }, 200);
});

// 小說版的「放進書房 / 移出書房」切換，邏輯與 toggleMangaBookshelfItem 相同
window.toggleNovelBookshelfItem = function (title, cover, btnEl) {
  if (!title) return;
  let shelf = window.getNovelBookshelf();

  const exists = shelf.some((b) => b.title === title);

  if (exists) {
    shelf = shelf.filter((b) => b.title !== title);
    window.saveNovelBookshelf(shelf);

    if (btnEl) {
      btnEl.className = "btn btn-xs btn-outline-success rounded-pill px-2";
      btnEl.innerHTML = `<i class="bi bi-bookmark-plus"></i> + 放進書房`;
      btnEl.title = "將此小說放進立體書房";
    }

    showToast(`已將《${title}》移出小說書房`, "bi-trash text-warning");
  } else {
    shelf.unshift({
      title: title.trim(),
      cover:
        cover ||
        "https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=400&q=80",
      tag: "小說",
    });
    window.saveNovelBookshelf(shelf);

    if (btnEl) {
      btnEl.className = "btn btn-xs btn-success rounded-pill px-2";
      btnEl.innerHTML = `<i class="bi bi-bookmark-check-fill"></i> 已在書房`;
      btnEl.title = "已在小說書房中，點擊可移出";
    }

    const isGuest = !resolveBookshelfUser();
    const guestHint = isGuest ? "（訪客模式不會保存，重新整理後會消失）" : "";
    showToast(
      `🎉 成功將《${title}》收藏進小說立體書房！${guestHint}`,
      "bi-star-fill text-warning",
    );
  }

  if (typeof window.renderNovelBookshelf === "function") {
    window.renderNovelBookshelf();
  }
};

// 開啟 Tachimanga 閱覽器
// 有給漫畫名稱 -> 直接開搜尋抽屜；沒給 -> 顯示閱覽器視窗，沒有內容時顯示待命書架，有頁面圖片則畫卷軸式長條漫畫。
window.openTachimangaReader = function (title = "", pages = []) {
  if (title && title !== "漫畫閱覽器" && title.trim() !== "") {
    // 如果帶有漫畫名稱，直接喚起搜尋與選集抽屜
    openMangaSearchModal(title.trim());

    return;
  }

  const titleEl = document.getElementById("mangaModalTitle");
  const chapterBadge = document.getElementById("mangaCurrentChapterBadge");
  const wrapper = document.getElementById("mangaPageWrapper");

  if (titleEl)
    titleEl.textContent = mangaState.currentManga
      ? mangaState.currentManga.title
      : "Tachimanga 條漫閱覽器";

  if (chapterBadge) {
    chapterBadge.textContent =
      mangaState.currentChapterIdx >= 0 &&
      mangaState.chapters[mangaState.currentChapterIdx]
        ? mangaState.chapters[mangaState.currentChapterIdx].title
        : "尚未選擇章節";
  }

  currentMangaZoom = 1.0;

  if (wrapper) {
    wrapper.style.transform = `scale(${currentMangaZoom})`;
  }

  if (!pages || pages.length === 0) {
    if (!mangaState.pages || mangaState.pages.length === 0) {
      renderMangaStandby();
    }
  } else {
    renderMangaWaterfall(pages);
  }

  updateMangaNavButtons();

  const modal = bootstrap.Modal.getOrCreateInstance(
    document.getElementById("mangaReaderModal"),
  );

  modal.show();
};

// 渲染純淨待命搜尋畫面 (3D 擬真立體書架)
function renderMangaStandby() {
  const indicatorEl = document.getElementById("mangaPageIndicator");
  const wrapper = document.getElementById("mangaPageWrapper");

  if (indicatorEl) indicatorEl.textContent = "";

  if (wrapper) {
    wrapper.innerHTML = `
            <div class="bookshelf-container py-4 text-start w-100" id="tachimangaPlaceholder">
                <div class="d-flex align-items-center justify-content-between mb-3 flex-wrap gap-2 px-2">
                    <div class="d-flex align-items-center gap-2">
                        <i class="bi bi-collection-fill fs-4 text-primary"></i>
                        <div>
                            <h5 class="fw-bold text-white mb-0">條漫立體藏書閣</h5>
                            <span class="text-white-50 small">點選書本立即開卷 · 搜尋漫畫即可收入書架</span>
                        </div>
                    </div>
                    <div class="d-flex gap-2">
                        <div class="input-group input-group-sm wl-w-260">
                            <input type="text" id="mangaStandbySearchInput" class="form-control bg-dark text-white border-secondary" placeholder="搜尋漫畫加入書架..." data-on-keydown="searchMangaFromStandby" data-key="Enter">
                            <button class="btn btn-primary" type="button" data-on-click="searchMangaFromStandby"><i class="bi bi-search"></i> 搜尋</button>
                        </div>
                    </div>
                </div>
                <!-- 書架層架 -->
                <div class="bookshelf-shelf">
                    <div class="bookshelf-books-row" id="mangaBookshelfGrid">
                        <!-- 由 JS 動態注入 3D 漫畫書本 -->
                    </div>
                    <div class="bookshelf-plank"></div>
                </div>
                <!-- 漫畫閱讀歷史紀錄區 -->
                <div id="mangaRecentHistoryBox" class="mt-2 text-start w-100" data-style="display: none;"></div>
            </div>
        `;

    if (typeof window.renderMangaBookshelf === "function") {
      window.renderMangaBookshelf();
    }

    if (typeof window.renderMangaHistoryStandby === "function") {
      window.renderMangaHistoryStandby();
    }
  }
}

// 待命畫面觸發搜尋
window.searchMangaFromStandby = function () {
  const input = document.getElementById("mangaStandbySearchInput");
  const q = input ? input.value.trim() : "";

  if (!q) {
    showToast("請輸入漫畫作品名稱！", "bi-exclamation-circle text-warning");

    return;
  }

  openMangaSearchModal(q);
};

// 頂部導航列觸發搜尋
window.searchMangaFromHeader = function (val) {
  const q = (val || "").trim();

  if (!q) {
    showToast("請輸入欲搜尋的漫畫名稱！", "bi-exclamation-circle text-warning");

    return;
  }

  openMangaSearchModal(q);
};

// 開啟漫畫來源與選集抽屜
window.openMangaSearchModal = function (defaultKeyword = "") {
  const input = document.getElementById("mangaDrawerKeywordInput");

  if (input && defaultKeyword) input.value = defaultKeyword;
  const modalEl = document.getElementById("mangaSourceModal");

  if (modalEl) {
    bootstrap.Modal.getOrCreateInstance(modalEl).show();
  }

  if (defaultKeyword) {
    searchMangaFromDrawer(defaultKeyword);
  }
};

// 在抽屜中進行漫畫搜尋
window.searchMangaFromDrawer = async function (keyword) {
  const q = (
    keyword ||
    (document.getElementById("mangaDrawerKeywordInput")
      ? document.getElementById("mangaDrawerKeywordInput").value
      : "")
  ).trim();

  if (!q) {
    showToast("請輸入漫畫名稱！", "bi-exclamation-circle text-warning");

    return;
  }

  const container = document.getElementById("mangaSearchResultsContainer");
  const summaryBox = document.getElementById("mangaSelectedSummaryBox");

  if (summaryBox) summaryBox.classList.add("d-none");

  if (container) {
    container.innerHTML = `
            <div class="text-center py-5 text-secondary">
                <div class="spinner-border text-primary spinner-border-sm mb-2" role="status"></div>
                <div>正在全網漫畫庫檢索《${escapeHtml(q)}》...</div>
            </div>
        `;
  }

  // 自訂「搜尋跳轉」規則按鈕列
  if (window.CustomRules) window.CustomRules.onMangaSearch(q);

  try {
    // 先啟動自訂規則搜尋（不 await，讓它與內建 API 請求並行），之後再一起合併結果
    // 內建來源與使用者自訂 XPath 規則同時搜尋，自訂規則失敗不影響內建結果
    const customPromise = window.CustomRules
      ? window.CustomRules.mangaSearchAll(q).catch(() => [])
      : Promise.resolve([]);
    // GET /api/manga/search?q=關鍵字：後端幫忙搜尋漫畫來源 (前端不能直接跨網域爬別人網站，所以經由自己的後端代理)
    const res = await fetch(`/api/manga/search?q=${encodeURIComponent(q)}`);

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    mangaState.searchResults = (data.results || []).concat(await customPromise);

    renderMangaSearchResults(mangaState.searchResults, q);
  } catch (err) {
    console.error("漫畫搜尋失敗：", err);

    if (container) {
      container.innerHTML = `<div class="text-danger text-center py-4"><i class="bi bi-exclamation-triangle"></i> 搜尋失敗：${escapeHtml(err.message)}</div>`;
    }
  }
};

// 渲染漫畫搜尋結果清單
// 把漫畫搜尋結果畫成卡片清單（封面、書名、來源徽章、作者、「放進書架」、Bangumi 閱讀狀態下拉、「選集」按鈕）。
// 來源判斷：id 以 "copy_" 開頭 = CopyManga；以 "crule:" 開頭 = 使用者自訂規則；其餘當作包子漫畫。
// 所有文字都先 escapeHtml 再放進 innerHTML，防止 XSS。
function renderMangaSearchResults(results, q) {
  const container = document.getElementById("mangaSearchResultsContainer");

  if (!container) return;

  if (!results || results.length === 0) {
    container.innerHTML = `
            <div class="text-secondary text-center py-4">
                <i class="bi bi-inbox fs-3 d-block mb-2"></i>
                未找到與「${escapeHtml(q)}」相符的漫畫，請更換關鍵字嘗試。
            </div>
        `;

    return;
  }

  container.innerHTML = "";

  results.forEach((m) => {
    const card = document.createElement("div");

    card.className =
      "p-2 rounded-3 bg-black bg-opacity-40 border border-secondary d-flex align-items-center gap-3";

    const coverUrl =
      m.cover ||
      "https://images.unsplash.com/photo-1578632767115-351597cf2477?auto=format&fit=crop&w=300&q=80";
    const statusTagId = `mangaBgmStatusTxt_${m.id || Math.random().toString(36).substr(2, 6)}`;

    const isCopy =
      m.source === "CopyManga" || (m.id && m.id.startsWith("copy_"));
    const isCustom = m.id && m.id.startsWith("crule:");
    const sourceName = m.source || (isCopy ? "CopyManga" : "包子漫畫");

    const sourceBadgeHtml = isCustom
      ? `<span class="badge bg-info bg-opacity-75 text-dark px-2 py-0 border border-info border-opacity-50 wl-source-tag-badge"><i class="bi bi-sliders me-1"></i>${escapeHtml(sourceName)}</span>`
      : isCopy
      ? `<span class="badge bg-primary bg-opacity-75 text-light px-2 py-0 border border-primary border-opacity-50 wl-source-tag-badge"><i class="bi bi-c-circle me-1"></i>CopyManga</span>`
      : `<span class="badge bg-warning bg-opacity-75 text-dark px-2 py-0 border border-warning border-opacity-50 wl-source-tag-badge"><i class="bi bi-box-seam me-1"></i>包子漫畫</span>`;

    const inShelf =
      typeof window.getMangaBookshelf === "function" &&
      window.getMangaBookshelf().some((b) => b.title === m.title);
    const shelfBtnClass = inShelf ? "btn-primary" : "btn-outline-primary";

    const shelfBtnText = inShelf
      ? '<i class="bi bi-bookmark-check-fill"></i> 已在書架'
      : '<i class="bi bi-bookmark-plus"></i> + 放進書架';

    const shelfBtnTitle = inShelf
      ? "已在條漫書架中，點擊可移出"
      : "將此漫畫放進條漫立體書架";

    card.innerHTML = `
            <img src="${escapeHtml(coverUrl)}" class="rounded shadow-sm wl-manga-result-thumb" alt="${escapeHtml(m.title)}" data-fallback-src="https://images.unsplash.com/photo-1578632767115-351597cf2477?auto=format&fit=crop&w=300&q=80">
            <div class="overflow-hidden flex-grow-1">
                <div class="d-flex align-items-center gap-2 mb-1">
                    <h6 class="fw-bold text-white mb-0 text-truncate" title="${escapeHtml(m.title)}">${escapeHtml(m.title)}</h6>
                    ${sourceBadgeHtml}
                </div>
                <div class="small text-truncate mb-1 wl-text-slate-300">
                    <span class="text-primary me-2"><i class="bi bi-person"></i> ${escapeHtml(m.author || "未知作者")}</span>
                    <span class="text-muted wl-fs-075">來源：${escapeHtml(sourceName)}</span>
                </div>
                <div class="small text-truncate wl-text-slate-400-fs080">${escapeHtml(m.brief || "全網精選條漫資源")}</div>
            </div>
            <div class="d-flex flex-column align-items-end gap-1 flex-shrink-0">
                <div class="d-flex align-items-center gap-1">
                    <button class="btn btn-xs btn-outline-warning rounded-pill px-2" ${WLActions.attrs("click", "explainAiSummary", ["manga", m.title, `作者：${m.author || "未知"}${m.brief ? "；簡介：" + m.brief : ""}`])} title="用 AI 解說這部漫畫在講什麼"><i class="bi bi-stars"></i> AI</button>
                    <button class="btn btn-xs ${shelfBtnClass} rounded-pill px-2" ${WLActions.attrs("click", "toggleMangaBookshelfItem", [m.title, coverUrl, "$el"])} title="${shelfBtnTitle}">
                        ${shelfBtnText}
                    </button>
                    <div class="dropdown d-inline-block">
                        <button class="btn btn-xs btn-outline-info dropdown-toggle rounded-pill px-2 bookmark-watch-status-btn" type="button" data-bs-toggle="dropdown" aria-expanded="false" title="檢視或更改 Bangumi 閱讀狀態">
                            <i class="bi bi-book"></i> <span id="${escapeHtml(statusTagId)}">辨識中...</span>
                        </button>
                        <ul class="dropdown-menu dropdown-menu-dark dropdown-menu-end shadow-sm wl-bgm-dropdown-1060">
                            <li><h6 class="dropdown-header small wl-bgm-dropdown-header">Bangumi 閱讀狀態</h6></li>
                            <li><a class="dropdown-item" href="#" ${WLActions.attrs("click", "applyBangumiStatusChange", [m.title, 3, true, statusTagId], { prevent: true })}><i class="bi bi-play-circle text-success me-1"></i> 已在讀</a></li>
                            <li><a class="dropdown-item" href="#" ${WLActions.attrs("click", "applyBangumiStatusChange", [m.title, 1, true, statusTagId], { prevent: true })}><i class="bi bi-heart text-danger me-1"></i> 想讀</a></li>
                            <li><a class="dropdown-item" href="#" ${WLActions.attrs("click", "applyBangumiStatusChange", [m.title, 2, true, statusTagId], { prevent: true })}><i class="bi bi-check2-circle text-primary me-1"></i> 已讀過</a></li>
                        </ul>
                    </div>
                </div>
                <button class="btn btn-sm btn-outline-primary text-nowrap rounded-pill px-3 w-100" ${WLActions.attrs("click", "selectManga", [m.id, m.title, coverUrl, m.author || "", m.alias || "", sourceName])}>
                    <i class="bi bi-list-ol"></i> 選集
                </button>
            </div>
        `;

    container.appendChild(card);

    // 稍微延遲 20ms 等卡片真的進到 DOM，再去 Bangumi 查這部漫畫的閱讀狀態並填入按鈕文字
    setTimeout(() => {
      checkAndRenderBangumiStatus(m.title, 1, statusTagId);
    }, 20);
  });
}

// 選擇一部漫畫並載入章節列表 (支援別名與繁簡智慧自癒)
// 參數：mangaId/title/cover/author 漫畫基本資料；alias 別名；source 來源名稱。
// 流程：記到 mangaState -> 顯示摘要區 -> 向後端要章節 -> renderMangaChaptersGrid 畫出章節按鈕。
window.selectManga = async function (
  mangaId,
  title,
  cover,
  author,
  alias = "",
  source = "",
) {
  mangaState.currentManga = {
    id: mangaId,
    title,
    cover,
    author,
    alias,
    source,
  };
  const summaryBox = document.getElementById("mangaSelectedSummaryBox");
  const container = document.getElementById("mangaSearchResultsContainer");

  const isCopy =
    source === "CopyManga" || (mangaId && mangaId.startsWith("copy_"));
  const isCustom = mangaId && mangaId.startsWith("crule:");

  const badgeHtml = isCustom
    ? `<span class="badge bg-info bg-opacity-75 text-dark px-2 py-0 border border-info border-opacity-50 wl-source-tag-badge"><i class="bi bi-sliders me-1"></i>${escapeHtml(source || "自訂規則")}</span>`
    : isCopy
    ? `<span class="badge bg-primary bg-opacity-75 text-light px-2 py-0 border border-primary border-opacity-50 wl-source-tag-badge"><i class="bi bi-c-circle me-1"></i>CopyManga</span>`
    : `<span class="badge bg-warning bg-opacity-75 text-dark px-2 py-0 border border-warning border-opacity-50 wl-source-tag-badge"><i class="bi bi-box-seam me-1"></i>包子漫畫</span>`;

  if (summaryBox) {
    summaryBox.classList.remove("d-none");

    summaryBox.classList.add("d-flex");
    document.getElementById("mangaSelectedCover").src = cover;
    document.getElementById("mangaSelectedTitle").textContent = title;

    document.getElementById("mangaSelectedAuthor").innerHTML =
      `${escapeHtml(author || "漫畫原作")} <span class="ms-2">${badgeHtml}</span>`;

    document.getElementById("mangaSelectedChapterCount").textContent =
      "正在載入話數...";
  }

  if (container) {
    container.innerHTML = `
            <div class="text-center py-5 text-secondary">
                <div class="spinner-border text-primary spinner-border-sm mb-2" role="status"></div>
                <div>正在載入《${escapeHtml(title)}》的章節清單...</div>
            </div>
        `;
  }

  try {
    let data;

    if (isCustom && window.CustomRules) {
      data = await window.CustomRules.mangaChapters(mangaId);
    } else {
      // GET /api/manga/chapters：向後端取得這部漫畫的章節清單；title/alias 讓後端在找不到時用別名、繁簡轉換重試
      const res = await fetch(
        `/api/manga/chapters?mangaId=${encodeURIComponent(mangaId)}&title=${encodeURIComponent(title || "")}&alias=${encodeURIComponent(alias || "")}`,
      );

      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      data = await res.json();
    }
    mangaState.chapters = data.chapters || [];
    const countBadge = document.getElementById("mangaSelectedChapterCount");

    if (countBadge)
      countBadge.textContent =
        mangaState.chapters.length > 0
          ? `共 ${mangaState.chapters.length} 話`
          : "暫無在線話數";

    renderMangaChaptersGrid(mangaId, mangaState.chapters);
  } catch (err) {
    console.error("載入章節失敗：", err);

    if (container) {
      container.innerHTML = `<div class="text-danger text-center py-4"><i class="bi bi-exclamation-triangle"></i> 載入章節失敗：${escapeHtml(err.message)}</div>`;
    }
  }
};

// 回到漫畫搜尋結果列表
window.backToMangaSearchResults = function () {
  const summaryBox = document.getElementById("mangaSelectedSummaryBox");

  if (summaryBox) summaryBox.classList.add("d-none");

  renderMangaSearchResults(mangaState.searchResults, "");
};

// 渲染章節選集按鈕網格
function renderMangaChaptersGrid(mangaId, chapters) {
  const container = document.getElementById("mangaSearchResultsContainer");

  if (!container) return;

  if (!chapters || chapters.length === 0) {
    container.innerHTML = `
            <div class="text-secondary text-center py-5">
                <i class="bi bi-shield-lock text-warning fs-3 mb-2 d-block"></i>
                <div class="fw-bold mb-1 text-light">暫無可用線上章節</div>
                <div class="small text-muted mb-3">此作品可能受源站官方 APP 權限保護或線上暫無庫存，建議返回更換關鍵字或點擊其他備援條目。</div>
                <button class="btn btn-sm btn-outline-info rounded-pill px-3" data-on-click="backToMangaSearchResults">
                    <i class="bi bi-arrow-left"></i> 返回搜尋結果
                </button>
            </div>
        `;

    return;
  }

  const grid = document.createElement("div");
  grid.className = "d-flex flex-wrap gap-2 p-1";

  chapters.forEach((ch, idx) => {
    const btn = document.createElement("button");
    btn.className = `btn btn-sm ${mangaState.currentChapterIdx === idx ? "btn-primary" : "btn-outline-light"} text-truncate`;
    btn.style.minWidth = "88px";
    btn.style.maxWidth = "130px";
    btn.textContent = ch.title || `第 ${idx + 1} 話`;
    btn.title = ch.title;

    btn.onclick = () => loadMangaChapter(mangaId, ch.id, ch.title, idx);

    grid.appendChild(btn);
  });
  container.innerHTML = "";

  container.appendChild(grid);
}

// 載入指定章節並在條漫閱讀器中垂直瀑布流展開
window.loadMangaChapter = async function (
  mangaId,
  chapterId,
  chapterTitle,
  chapterIndex,
) {
  mangaState.currentChapterIdx = chapterIndex;

  // 關閉來源抽屜
  const sourceModalEl = document.getElementById("mangaSourceModal");

  if (sourceModalEl) {
    const sourceModal = bootstrap.Modal.getInstance(sourceModalEl);

    if (sourceModal) sourceModal.hide();
  }

  // 開啟閱讀器 Modal
  const readerModal = bootstrap.Modal.getOrCreateInstance(
    document.getElementById("mangaReaderModal"),
  );

  readerModal.show();

  // 更新頂部資訊
  const titleEl = document.getElementById("mangaModalTitle");
  const chapterBadge = document.getElementById("mangaCurrentChapterBadge");
  const indicatorEl = document.getElementById("mangaPageIndicator");
  const wrapper = document.getElementById("mangaPageWrapper");

  if (titleEl && mangaState.currentManga)
    titleEl.textContent = mangaState.currentManga.title;

  if (chapterBadge)
    chapterBadge.textContent = chapterTitle || `第 ${chapterIndex + 1} 話`;

  if (indicatorEl) indicatorEl.textContent = "載入中...";

  // 紀錄漫畫閱讀歷史
  if (mangaState.currentManga) {
    window.saveMangaReadHistory(
      mangaId,
      mangaState.currentManga.title,
      mangaState.currentManga.cover,
      chapterTitle,
      chapterIndex,
    );
  }

  if (wrapper) {
    wrapper.innerHTML = `
            <div class="text-center py-5 my-5 text-secondary">
                <div class="spinner-border text-primary mb-3 wl-spinner-lg" role="status"></div>
                <h5 class="fw-bold text-white mb-1">正在載入【${escapeHtml(chapterTitle)}】條漫長圖...</h5>
                <p class="small text-secondary">穿透防盜鏈並建立垂直無縫畫布</p>
            </div>
        `;
  }

  updateMangaNavButtons();

  try {
    let data;

    if (String(mangaId).startsWith("crule:") && window.CustomRules) {
      data = await window.CustomRules.mangaPages(mangaId, chapterId);
    } else {
      // GET /api/manga/pages：取得這一話所有圖片的網址陣列，再交給 renderMangaWaterfall 一張張排下來
      const res = await fetch(
        `/api/manga/pages?mangaId=${encodeURIComponent(mangaId)}&chapterId=${encodeURIComponent(chapterId)}`,
      );

      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      data = await res.json();
    }
    mangaState.pages = data.pages || [];

    renderMangaWaterfall(mangaState.pages);
  } catch (err) {
    console.error("載入漫畫頁面失敗：", err);

    if (wrapper) {
      wrapper.innerHTML = `
                <div class="text-center py-5 my-5 text-danger">
                    <i class="bi bi-exclamation-triangle fs-1 d-block mb-3"></i>
                    <h5 class="fw-bold mb-1">條漫載入失敗</h5>
                    <p class="small text-secondary mb-3">${escapeHtml(err.message)}</p>
                    <button class="btn btn-outline-light btn-sm rounded-pill px-3" ${WLActions.attrs("click", "loadMangaChapter", [mangaId, chapterId, chapterTitle, chapterIndex])}>
                        <i class="bi bi-arrow-repeat"></i> 重試
                    </button>
                </div>
            `;
    }
  }
};

// 渲染條漫垂直瀑布流長圖：pages 是圖片網址陣列，依序建立 <img> 垂直排列。
// referrerpolicy="no-referrer" 是為了繞過圖床的防盜鏈（不送出來源網址）；前 3 張 eager，其餘 lazy 滾到才載入以省流量。
// scroll 事件裡用「可視區中心點落在哪張圖」來計算目前頁碼，顯示「第 N 頁 / 共 M 頁」。
function renderMangaWaterfall(pages) {
  const wrapper = document.getElementById("mangaPageWrapper");
  const indicatorEl = document.getElementById("mangaPageIndicator");
  const scrollBox = document.getElementById("mangaScrollContainer");

  if (!wrapper) return;
  wrapper.innerHTML = "";

  // 一進入條漫瀑布流閱讀，「立體書架畫面」就結束了：立刻把右下角垃圾桶收起來
  if (typeof window.updateBookshelfTrashVisibility === "function") {
    window.updateBookshelfTrashVisibility();
  }

  if (!pages || pages.length === 0) {
    wrapper.innerHTML = `<div class="text-secondary text-center py-5">本話暫無可顯示的條漫長圖</div>`;

    if (indicatorEl) indicatorEl.textContent = "";

    return;
  }

  pages.forEach((src, idx) => {
    const img = document.createElement("img");
    img.className = "manga-page-img w-100 d-block shadow-sm";
    img.style.margin = "0 auto";
    img.style.maxWidth = "820px";
    img.src = src;
    img.alt = `Page ${idx + 1}`;

    img.setAttribute("referrerpolicy", "no-referrer"); // 繞過大部分防盜鏈

    img.loading = idx < 3 ? "eager" : "lazy"; // 前三張立即載入，其餘滾動懶載入

    wrapper.appendChild(img);
  });

  if (indicatorEl) indicatorEl.textContent = `第 1 頁 / 共 ${pages.length} 頁`;

  if (scrollBox) {
    scrollBox.scrollTop = 0;

    scrollBox.onscroll = () => {
      const imgs = wrapper.querySelectorAll("img.manga-page-img");

      if (imgs.length === 0) return;
      const containerTop = scrollBox.scrollTop;
      const containerHeight = scrollBox.clientHeight;
      const viewCenter = containerTop + containerHeight / 2;
      let currentPage = 1;

      imgs.forEach((img, index) => {
        const imgTop = img.offsetTop;
        const imgBottom = imgTop + img.offsetHeight;

        if (viewCenter >= imgTop && viewCenter <= imgBottom) {
          currentPage = index + 1;
        }
      });

      if (indicatorEl) {
        indicatorEl.textContent = `第 ${currentPage} 頁 / 共 ${pages.length} 頁`;
      }
    };
  }
}

// 上一話
window.prevMangaChapter = function () {
  if (!mangaState.currentManga || mangaState.currentChapterIdx <= 0) {
    showToast("已經是第一話了！", "bi-info-circle text-primary");

    return;
  }

  const targetIdx = mangaState.currentChapterIdx - 1;
  const targetCh = mangaState.chapters[targetIdx];

  if (targetCh) {
    loadMangaChapter(
      mangaState.currentManga.id,
      targetCh.id,
      targetCh.title,
      targetIdx,
    );
  }
};

// 下一話
window.nextMangaChapter = function () {
  if (
    !mangaState.currentManga ||
    mangaState.currentChapterIdx >= mangaState.chapters.length - 1
  ) {
    showToast("已經是最新一話了！", "bi-info-circle text-primary");

    return;
  }

  const targetIdx = mangaState.currentChapterIdx + 1;
  const targetCh = mangaState.chapters[targetIdx];

  if (targetCh) {
    loadMangaChapter(
      mangaState.currentManga.id,
      targetCh.id,
      targetCh.title,
      targetIdx,
    );
  }
};

// 切換章節選單抽屜
window.openMangaChapterPicker = function () {
  if (!mangaState.currentManga) {
    openMangaSearchModal();

    return;
  }

  selectManga(
    mangaState.currentManga.id,
    mangaState.currentManga.title,
    mangaState.currentManga.cover,
    mangaState.currentManga.author,
  );
  const modalEl = document.getElementById("mangaSourceModal");

  if (modalEl) bootstrap.Modal.getOrCreateInstance(modalEl).show();
};

// 更新上一話/下一話按鈕狀態
function updateMangaNavButtons() {
  const prevBtn = document.getElementById("mangaPrevChapterBtn");
  const nextBtn = document.getElementById("mangaNextChapterBtn");

  if (prevBtn) {
    prevBtn.disabled = mangaState.currentChapterIdx <= 0;
  }

  if (nextBtn) {
    nextBtn.disabled =
      mangaState.currentChapterIdx < 0 ||
      mangaState.currentChapterIdx >= mangaState.chapters.length - 1;
  }
}

// 縮放漫畫：delta 為增減量，倍率限制在 0.6 ~ 1.8，用 CSS transform: scale 實作
window.zoomManga = function (delta) {
  currentMangaZoom = Math.min(1.8, Math.max(0.6, currentMangaZoom + delta));
  const wrapper = document.getElementById("mangaPageWrapper");

  if (wrapper) wrapper.style.transform = `scale(${currentMangaZoom})`;
};

// 縮放還原為 100%
window.resetZoomManga = function () {
  currentMangaZoom = 1.0;
  const wrapper = document.getElementById("mangaPageWrapper");

  if (wrapper) wrapper.style.transform = `scale(1.0)`;
};

// 關閉當前漫畫，退回待命搜尋狀態 (不關閉閱覽器 Modal)
window.closeCurrentManga = function () {
  mangaState.currentManga = null;
  mangaState.chapters = [];
  mangaState.currentChapterIdx = -1;
  mangaState.pages = [];
  const titleEl = document.getElementById("mangaModalTitle");

  if (titleEl) titleEl.textContent = "Tachimanga 條漫閱覽器";
  const chapterBadge = document.getElementById("mangaCurrentChapterBadge");

  if (chapterBadge) chapterBadge.textContent = "尚未選擇章節";
  const indicatorEl = document.getElementById("mangaPageIndicator");

  if (indicatorEl) indicatorEl.textContent = "";
  const headerSearch = document.getElementById("mangaHeaderSearchInput");

  if (headerSearch) headerSearch.value = "";

  renderMangaStandby();

  updateMangaNavButtons();

  showToast("已關閉當前漫畫，回到待命狀態", "bi-x-circle text-primary");
};

// ==========================================
// --- C. Legado 沉浸小說閱讀器全功能引擎 ---
// ==========================================

// 【本區塊總覽】Legado 風格小說閱讀器：搜尋日本小說站、選章節、閱讀（可換主題/字級/字色），也支援本機 txt/epub。
// novelState 是閱讀器的整體狀態；主題與字色從 sessionStorage 還原（用立即執行函式 + try/catch 防止讀取失敗）。
let novelState = {
  currentNovel: null, // { id, title, author, cover, intro, category }
  chapters: [], // [ { id, title, index } ]
  currentChapterIdx: -1, // 目前閱讀章節索引
  currentParagraphs: [], // 目前章節段落
  searchResults: [], // 最近搜尋結果
  theme: (function () {
    try {
      return (
        sessionStorage.getItem("novel_theme") ||
        (document.documentElement.getAttribute("data-bs-theme") === "dark"
          ? "dark"
          : "sepia")
      );
    } catch (e) {
      return "sepia";
    }
  })(), // 'sepia' | 'white' | 'dark'
  fontSize: 18, // 14 ~ 28 px
  customTextColor: (function () {
    try {
      return sessionStorage.getItem("novel_text_color") || null;
    } catch (e) {
      return null;
    }
  })(), // 使用者自訂正文字體顏色
};

// 待命畫面觸發搜尋
window.searchNovelFromStandby = function () {
  const input = document.getElementById("novelStandbySearchInput");
  const q = input ? input.value.trim() : "";

  if (!q) {
    showToast(
      "請輸入小說作品或作者名稱！",
      "bi-exclamation-circle text-warning",
    );

    return;
  }

  openNovelSearchModal(q);
};

// 頂部導航列觸發搜尋
window.searchNovelFromHeader = function (val) {
  const q = (val || "").trim();

  if (!q) {
    showToast("請輸入欲搜尋的小說名稱！", "bi-exclamation-circle text-warning");

    return;
  }

  openNovelSearchModal(q);
};

// 開啟小說搜尋與選集抽屜 Modal
window.openNovelSearchModal = function (defaultKeyword = "") {
  const input = document.getElementById("novelDrawerKeywordInput");

  if (input && defaultKeyword) input.value = defaultKeyword;

  updateNovelSourcePills();
  const modalEl = document.getElementById("novelSourceModal");

  if (modalEl) {
    bootstrap.Modal.getOrCreateInstance(modalEl).show();
  }

  if (defaultKeyword) {
    searchNovelFromDrawer(defaultKeyword);
  }
};

// ============================================================
// 小說線上書源切換與檢索核心 (只收日本小說：小説家になろう syosetu / カクヨム kakuyomu)
// ============================================================

const NOVEL_SOURCES = {
  syosetu: { name: "小説家になろう", badge: "📖 なろう" },
  kakuyomu: { name: "カクヨム", badge: "📚 カクヨム" },
};

// 自訂規則書源 (id 為 custom-xxx)：由 js/custom-rules.js 管理，和內建書源一起當成小說書源
function customNovelSources() {
  return window.CustomRules && window.CustomRules.novelSources ? window.CustomRules.novelSources() : [];
}

// 取書源資訊 { name, badge }；內建書源查 NOVEL_SOURCES，自訂規則查 CustomRules；都找不到回傳 null
function novelSourceInfo(key) {
  if (NOVEL_SOURCES[key]) return NOVEL_SOURCES[key];
  const custom = customNovelSources().find((src) => src.id === key);
  return custom ? { name: custom.name, badge: `🧩 ${custom.name}`, custom: true } : null;
}

// 呼叫小說 API（action 為 search / chapters / content，20 秒逾時）：
// 內建書源走 GET /api/novel/<action>；自訂規則書源把整份規則 POST 到 /api/novel/custom-<action>。
// 兩者回傳格式相同，所以呼叫端都用 readNovelApi 讀結果。
function fetchNovelApi(action, source, params) {
  const signal = AbortSignal.timeout(20000);

  if (window.CustomRules && window.CustomRules.isCustomSource(source)) {
    return fetch(`/api/novel/custom-${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rule: window.CustomRules.novelRule(source), ...params }),
      signal,
    });
  }

  return fetch(`/api/novel/${action}?${new URLSearchParams({ ...params, source })}`, { signal });
}

// 舊書源 (wenku8 / bilinovel / piaotia / ixdzs) 已移除，sessionStorage 若存舊值則改回預設書源。
// 自訂規則書源先保留 (此時規則可能還沒載入)，真正搜尋時找不到才改回預設。
let currentNovelSource = (() => {
  const saved = sessionStorage.getItem("novel_preferred_source") || "";
  return NOVEL_SOURCES[saved] || saved.startsWith("custom-") ? saved : "syosetu";
})();

// 讀取後端錯誤訊息；後端未啟動或回傳非 JSON 時給通用訊息
// 回傳 { ok:true, json } 或 { ok:false, error }，讓呼叫端統一用 if (!r.ok) 處理，不必每次寫 try/catch。
async function readNovelApi(resp) {
  let json = null;

  try {
    json = await resp.json();
  } catch (e) {}

  if (resp.ok && json && json.success) return { ok: true, json };

  return {
    ok: false,
    error:
      (json && json.error) ||
      `小說服務回應異常 (HTTP ${resp.status})`,
  };
}

// 在指定容器顯示一個置中的提示卡（找不到結果或連線錯誤用）；isError 為 true 時換成紅色斷線圖示
function renderNovelNotice(container, title, detail, isError) {
  if (!container) return;

  container.innerHTML = `
            <div class="text-center py-5 text-secondary">
                <i class="bi ${isError ? "bi-wifi-off text-danger" : "bi-journal-x text-warning"} fs-2 d-block mb-2 opacity-75"></i>
                <div class="text-white fw-bold">${escapeHtml(title)}</div>
                ${detail ? `<div class="small text-white-50 mt-1">${escapeHtml(detail)}</div>` : ""}
            </div>
        `;
}

// 依目前書源 (currentNovelSource) 高亮對應的書源按鈕，並更新「當前：xxx」文字。
// 自訂規則書源的按鈕在這裡動態補在內建按鈕後面，最後再加一顆「自訂規則」管理按鈕。
function updateNovelSourcePills() {
  const group = document.querySelector('[aria-label="小說書源切換"]');

  if (group) {
    group.querySelectorAll(".novel-custom-pill").forEach((el) => el.remove());

    customNovelSources().forEach((src) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.id = `sourcePill-${src.id}`;
      btn.innerHTML = `<i class="bi bi-puzzle me-1"></i> ${escapeHtml(src.name)}`;
      btn.addEventListener("click", () => window.setNovelSource(src.id));
      group.appendChild(btn);
    });

    const manage = document.createElement("button");
    manage.type = "button";
    manage.className = "btn btn-sm btn-outline-info rounded-pill px-2 py-1 novel-custom-pill";
    manage.dataset.customRulesOpen = "novel";
    manage.title = "新增或管理自訂小說書源規則";
    manage.innerHTML = `<i class="bi bi-sliders"></i> 自訂規則`;
    group.appendChild(manage);
  }

  const keys = [...Object.keys(NOVEL_SOURCES), ...customNovelSources().map((src) => src.id)];

  keys.forEach((key) => {
    const pill = document.getElementById(`sourcePill-${key}`);

    if (!pill) return;

    pill.className =
      (key === currentNovelSource
        ? "btn btn-sm btn-success rounded-pill px-3 py-1 fw-bold novel-source-pill"
        : "btn btn-sm btn-outline-light rounded-pill px-3 py-1 text-white novel-source-pill") +
      (NOVEL_SOURCES[key] ? "" : " novel-custom-pill");
  });

  const badge = document.getElementById("currentNovelSourceBadge");
  const info = novelSourceInfo(currentNovelSource);

  if (badge) badge.textContent = `當前：${info ? info.name : "未知書源"}`;
}
window.updateNovelSourcePills = updateNovelSourcePills;

// 切換小說書源（syosetu / kakuyomu）：記進 sessionStorage，並用抽屜裡已有的關鍵字重新搜尋
window.setNovelSource = function (src) {
  currentNovelSource = novelSourceInfo(src) ? src : "syosetu";

  sessionStorage.setItem("novel_preferred_source", currentNovelSource);

  updateNovelSourcePills();

  showToast(
    `📚 已切換至書源【${novelSourceInfo(currentNovelSource).name}】`,
    "bi-journal-bookmark-fill text-success",
  );

  // 有關鍵字才重新檢索，否則僅提示輸入
  const input = document.getElementById("novelDrawerKeywordInput");
  const kw = input ? input.value.trim() : "";

  searchNovelFromDrawer(kw);
};
// 在抽屜中進行小說檢索（小説家になろう / カクヨム）
window.searchNovelFromDrawer = async function (keyword) {
  const q = (
    keyword !== undefined && keyword !== null
      ? keyword
      : document.getElementById("novelDrawerKeywordInput")
        ? document.getElementById("novelDrawerKeywordInput").value
        : ""
  ).trim();
  // 自訂規則被刪除或停用時，改回預設書源
  if (!novelSourceInfo(currentNovelSource)) {
    currentNovelSource = "syosetu";
    updateNovelSourcePills();
  }

  const source = currentNovelSource;
  const sourceName = novelSourceInfo(source).name;
  const container = document.getElementById("novelSearchResultsContainer");

  if (window.CustomRules && window.CustomRules.onNovelSearch) window.CustomRules.onNovelSearch(q);
  const summaryBox = document.getElementById("novelSelectedSummaryBox");

  if (summaryBox) {
    summaryBox.classList.remove("d-flex");

    summaryBox.classList.add("d-none");
  }

  if (!q) {
    novelState.searchResults = [];
    renderNovelNotice(
      container,
      "請輸入小說名稱或作者",
      `目前書源：${sourceName}（日文原版），可用日文或漢字搜尋，例如「転生」、「薬屋のひとりごと」。`,
      false,
    );

    return;
  }

  // 避免快速連續搜尋時，較慢的舊回應覆蓋新結果
  // 做法：每次搜尋產生一個獨一無二的 Symbol 當「令牌」，回應回來時若令牌已被新一次搜尋換掉，就丟棄這個過期結果。
  const searchToken = Symbol("novelSearch");

  novelState.searchToken = searchToken;

  if (container) {
    container.innerHTML = `
            <div class="text-center py-5 text-secondary">
                <div class="spinner-border text-success spinner-border-sm mb-2" role="status"></div>
                <div>正在【${escapeHtml(sourceName)}】檢索《${escapeHtml(q)}》...</div>
            </div>
        `;
  }

  let results = [];
  let errorMsg = "";

  try {
    // GET /api/novel/search：由後端去查日本小說站；AbortSignal.timeout(20000) 表示超過 20 秒就中止，避免畫面一直轉圈
    const resp = await fetchNovelApi("search", source, { q });
    const r = await readNovelApi(resp);

    if (r.ok) {
      results = Array.isArray(r.json.results) ? r.json.results : [];
      // 自訂規則的結果沒有帶書源，補上目前書源，之後開書才知道要用哪條規則
      results.forEach((n) => {
        if (!n.source) n.source = source;
      });
    } else {
      errorMsg = r.error;
    }
  } catch (err) {
    console.warn("小說搜尋失敗：", err);
    errorMsg =
      err && err.name === "TimeoutError"
        ? "搜尋逾時，書源回應過慢"
        : "無法連線到小說服務，請確認伺服器已啟動";
  }

  if (novelState.searchToken !== searchToken) return;

  novelState.searchResults = results;

  if (errorMsg) {
    renderNovelNotice(
      container,
      `書源【${sourceName}】暫時無法使用`,
      `${errorMsg}。可切換上方其他書源再試一次。`,
      true,
    );

    return;
  }

  renderNovelSearchResults(results, q, sourceName);
};

// 渲染小說搜尋結果清單 (包含書源標籤)
function renderNovelSearchResults(novels, q = "", sourceName = "") {
  const container = document.getElementById("novelSearchResultsContainer");

  if (!container) return;

  if (!novels || novels.length === 0) {
    renderNovelNotice(
      container,
      `【${sourceName || "此書源"}】找不到${q ? `「${q}」` : ""}相關作品`,
      "請試試日文原名或關鍵字",
      false,
    );

    return;
  }

  container.innerHTML = novels
    .map((n) => {
      const srcInfo = novelSourceInfo(n.source) || { badge: "📖 書源" };
      const sourceBadge = `<span class="badge bg-success-subtle text-success border border-success-subtle small me-1">${escapeHtml(srcInfo.badge)}</span>`;

      const inShelf =
        typeof window.getNovelBookshelf === "function" &&
        window.getNovelBookshelf().some((b) => b.title === n.title);
      const shelfBtnClass = inShelf ? "btn-success" : "btn-outline-success";

      const shelfBtnText = inShelf
        ? '<i class="bi bi-bookmark-check-fill me-1"></i> 已在書房'
        : '<i class="bi bi-bookmark-plus me-1"></i> + 放進書房';

      const shelfBtnTitle = inShelf
        ? "已在小說書房中，點擊可移出"
        : "將此小說放進立體書房";

      return `
        <div class="card bg-black bg-opacity-50 border-secondary mb-3 hover-shadow transition-all">
            <div class="row g-0 align-items-center">
                <div class="col-3 col-sm-2 text-center p-2">
                    <img src="${escapeHtml(n.cover || "https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?w=200")}" 
                         alt="${escapeHtml(n.title)}" 
                         class="img-fluid rounded-2 shadow-sm wl-novel-result-cover" 
                         data-fallback-src="https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?w=200">
                </div>
                <div class="col-9 col-sm-10">
                    <div class="card-body py-2 pe-3 ps-1">
                        <div class="d-flex align-items-center justify-content-between mb-1">
                            <h6 class="card-title fw-bold text-white mb-0 text-truncate">
                                ${sourceBadge}
                                ${escapeHtml(n.title)}
                            </h6>
                            <span class="badge bg-success-subtle text-success small">${escapeHtml(n.status || "完結")}</span>
                        </div>
                        <div class="small mb-1 wl-text-slate-300">
                            <span><i class="bi bi-person text-success"></i> ${escapeHtml(n.author || "佚名")}</span>
                            <span class="mx-2">·</span>
                            <span><i class="bi bi-tag text-success"></i> ${escapeHtml(n.category || n.sourceName || "小說")}</span>
                        </div>
                        <p class="card-text small text-truncate mb-2 wl-text-slate-400-max480">${escapeHtml(n.intro || "")}</p>
                        <div class="d-flex align-items-center gap-2 flex-wrap">
                            <button class="btn btn-sm btn-success rounded-pill px-3" ${WLActions.attrs("click", "selectNovel", [n.id, n.title, n.cover || "", n.author || "", n.intro || "", n.source || ""])}>
                                <i class="bi bi-book-half me-1"></i> 開始閱讀 / 選集
                            </button>
                            <button class="btn btn-sm ${shelfBtnClass} rounded-pill px-3" ${WLActions.attrs("click", "toggleNovelBookshelfItem", [n.title, n.cover || "", "$el"])} title="${shelfBtnTitle}">
                                ${shelfBtnText}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
        `;
    })
    .join("");
}

// 選擇某部小說並載入章節目錄（支援多分卷標題展示）
// 參數：novelId、title、cover、author、intro、sourceKey（來自哪個書源）。
// 流程：顯示摘要卡 -> GET /api/novel/chapters 取得目錄 -> renderNovelChapterList 畫出章節按鈕。
window.selectNovel = async function (
  novelId,
  title,
  cover,
  author,
  intro = "",
  sourceKey = "",
) {
  const source = novelSourceInfo(sourceKey) ? sourceKey : currentNovelSource;

  novelState.currentNovel = {
    id: novelId,
    title,
    cover,
    author,
    intro,
    source,
  };

  // 顯示上方摘要卡
  const summaryBox = document.getElementById("novelSelectedSummaryBox");

  if (summaryBox) {
    summaryBox.classList.remove("d-none");

    summaryBox.classList.add("d-flex");
    const coverEl = document.getElementById("novelSelectedCover");
    const titleEl = document.getElementById("novelSelectedTitle");
    const authorEl = document.getElementById("novelSelectedAuthor");
    const introEl = document.getElementById("novelSelectedIntro");

    if (coverEl)
      coverEl.src =
        cover ||
        "https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?w=200";

    if (titleEl) titleEl.textContent = title;

    if (authorEl) authorEl.textContent = author || "佚名";

    if (introEl) introEl.textContent = intro;
  }

  const container = document.getElementById("novelSearchResultsContainer");

  if (container) {
    container.innerHTML = `
            <div class="text-center py-5 text-secondary">
                <div class="spinner-border text-success spinner-border-sm mb-2" role="status"></div>
                <div>正在載入《${escapeHtml(title)}》分卷與章節目錄...</div>
            </div>
        `;
  }

  let chapters = [];
  let errorMsg = "";

  try {
    // GET /api/novel/chapters：向後端要這部小說的章節目錄
    const resp = await fetchNovelApi("chapters", source, { novelId });
    const r = await readNovelApi(resp);

    if (r.ok) {
      chapters = Array.isArray(r.json.chapters) ? r.json.chapters : [];
    } else {
      errorMsg = r.error;
    }
  } catch (err) {
    console.warn("載入後端小說章節失敗：", err);
    errorMsg =
      err && err.name === "TimeoutError"
        ? "載入目錄逾時，書源回應過慢"
        : "無法連線到小說服務";
  }

  // 使用者已改選其他作品時，丟棄過期回應
  if (!novelState.currentNovel || novelState.currentNovel.id !== novelId)
    return;

  novelState.chapters = chapters;
  const countEl = document.getElementById("novelSelectedChapterCount");

  if (countEl) countEl.textContent = `共 ${chapters.length} 章`;

  if (errorMsg) {
    renderNovelNotice(
      container,
      `無法載入《${title}》的章節目錄`,
      `${errorMsg}。請稍後再試，或切換其他書源。`,
      true,
    );

    return;
  }

  renderNovelChapterList(chapters, novelId, title);
};

// 渲染抽屜內的章節按鈕清單（高對比度徽章修正）
function renderNovelChapterList(chapters, novelId, title) {
  const container = document.getElementById("novelSearchResultsContainer");

  if (!container) return;

  if (!chapters || chapters.length === 0) {
    container.innerHTML = `
            <div class="text-center py-5 text-secondary">
                <i class="bi bi-journal-x fs-2 d-block mb-2 text-warning opacity-75"></i>
                <div class="text-white fw-bold">很抱歉，此書源暫無《${escapeHtml(title)}》的章節資料</div>
                <div class="small text-white-50 mt-1">請嘗試切換上方其他書源或檢索其他小說作品。</div>
            </div>
        `;

    return;
  }

  container.innerHTML = `
        <div class="d-flex align-items-center justify-content-between mb-2">
            <span class="small text-secondary"><i class="bi bi-list-check"></i> 點選章節立即進入閱讀：</span>
            <span class="badge bg-secondary border border-secondary text-white">${chapters.length} 個章節</span>
        </div>
        <div class="row g-2">
            ${chapters
              .map(
                (ch, idx) => `
                <div class="col-12 col-sm-6">
                    <button class="btn btn-sm btn-outline-secondary w-100 text-start text-truncate py-2 px-3 d-flex align-items-center justify-content-between chapter-select-btn ${novelState.currentChapterIdx === idx ? "border-success text-success bg-success bg-opacity-10 active" : ""}"
                            ${WLActions.attrs("click", "loadNovelChapter", [novelId, ch.id, idx, title])}>
                        <span class="text-truncate">${escapeHtml(ch.title)}</span>
                        <i class="bi bi-chevron-right small opacity-50 ms-2"></i>
                    </button>
                </div>
            `,
              )
              .join("")}
        </div>
    `;
}

// 抽屜中返回搜尋結果列表（用先前存下的 novelState.searchResults 重畫，不必重新搜尋）
window.backToNovelSearchResults = function () {
  const summaryBox = document.getElementById("novelSelectedSummaryBox");

  if (summaryBox) {
    summaryBox.classList.remove("d-flex");

    summaryBox.classList.add("d-none");
  }

  if (novelState.searchResults && novelState.searchResults.length > 0) {
    renderNovelSearchResults(novelState.searchResults);
  }
};

// 核心：載入指定小說的特定章節正文（具備本地備援正文生成引擎）

// 渲染小說章節段落並立即套用使用者已保存的自訂字色
// paragraphs 是字串陣列，每段變成一個 <p>（首行縮排 2 字元、行高 2.2），內容經 escapeHtml 防 XSS。
function renderNovelParagraphs(paragraphsEl, paragraphs) {
  if (!paragraphsEl) return;
  paragraphsEl.innerHTML = paragraphs
    .map(
      (p) => `
            <p class="mb-4 text-justify wl-novel-paragraph">${escapeHtml(p)}</p>
        `,
    )
    .join("");
  const savedColor =
    novelState.customTextColor || sessionStorage.getItem("novel_text_color");
  if (savedColor) window.setNovelCustomTextColor(savedColor);
}

// 載入並顯示某一章的正文。參數：novelId、chapterId、chapterIdx（第幾章，從 0 起算）、novelTitle。
// 流程：關掉目錄抽屜、開啟閱讀器 -> 顯示載入中 -> GET /api/novel/content 取正文 ->
// 失敗時顯示「章節載入失敗」的說明段落（而不是白畫面）-> 更新標題並捲到頂端。
window.loadNovelChapter = async function (
  novelId,
  chapterId,
  chapterIdx,
  novelTitle = "",
) {
  showToast(
    `正在翻閱《${novelTitle || (novelState.currentNovel ? novelState.currentNovel.title : "小說")}》...`,
    "bi-book-half text-success",
  );

  // 關閉抽屜 Modal (如果有開啟)
  const drawerEl = document.getElementById("novelSourceModal");

  if (drawerEl) {
    const drawerInstance = bootstrap.Modal.getInstance(drawerEl);

    if (drawerInstance) drawerInstance.hide();
  }

  // 確保小說閱讀器 Modal 處於開啟狀態
  const readerEl = document.getElementById("novelReaderModal");

  if (readerEl) {
    bootstrap.Modal.getOrCreateInstance(readerEl).show();
  }

  const titleEl = document.getElementById("novelBookTitle");
  const badgeEl = document.getElementById("novelChapterBadge");
  const headingEl = document.getElementById("novelChapterHeading");
  const paragraphsEl = document.getElementById("novelChapterParagraphs");
  const readingArea = document.getElementById("novelReadingArea");
  const placeholder = document.getElementById("legadoPlaceholder");

  if (placeholder) placeholder.style.display = "none";
  const histBox = document.getElementById("animeRecentHistoryBox");

  if (histBox) histBox.style.display = "none";
  const listContainer = document.querySelector(".episode-list-container");

  if (listContainer) listContainer.style.display = "flex";
  const screenCont = document.getElementById("kazumiScreenContainer");

  if (screenCont) {
    screenCont.classList.remove("is-standby");

    startFsIdleTimer();
  }

  if (readingArea) readingArea.style.display = "block";

  // 已切換到沉浸閱讀畫面：隱藏右下角垃圾桶（只在立體書架畫面顯示）
  if (typeof window.updateBookshelfTrashVisibility === "function") {
    window.updateBookshelfTrashVisibility();
  }

  if (paragraphsEl) {
    paragraphsEl.innerHTML = `
            <div class="text-center py-5 text-secondary">
                <div class="spinner-border text-success spinner-border-sm mb-2" role="status"></div>
                <div>正在載入章節正文...</div>
            </div>
        `;
  }

  let loadedParagraphs = null;
  let loadedChapterTitle = "";
  // 章節屬於「開啟該書時」的書源，不受之後切換書源影響
  const source =
    novelState.currentNovel &&
    novelState.currentNovel.id === novelId &&
    novelSourceInfo(novelState.currentNovel.source)
      ? novelState.currentNovel.source
      : currentNovelSource;
  let errorMsg = "";

  try {
    // GET /api/novel/content：取得章節正文（paragraphs 段落陣列）；source 用「開書當下的書源」，不受之後切換影響
    const resp = await fetchNovelApi("content", source, { novelId, chapterId });
    const r = await readNovelApi(resp);

    if (r.ok && Array.isArray(r.json.paragraphs) && r.json.paragraphs.length) {
      loadedParagraphs = r.json.paragraphs;
      loadedChapterTitle = r.json.title;
    } else {
      errorMsg = r.ok ? "此章節沒有正文" : r.error;
    }
  } catch (err) {
    console.warn("後端章節內容獲取失敗：", err);
    errorMsg =
      err && err.name === "TimeoutError"
        ? "載入正文逾時，書源回應過慢"
        : "無法連線到小說服務";
  }

  if (!loadedParagraphs || loadedParagraphs.length === 0) {
    const chTitle =
      novelState.chapters && novelState.chapters[chapterIdx]
        ? novelState.chapters[chapterIdx].title
        : `第 ${chapterIdx + 1} 章`;

    loadedParagraphs = [
      `【書源暫時無法使用】無法載入《${novelTitle || "本作品"}》${chTitle} 的正文。`,
      `原因：${errorMsg || "未知錯誤"}。`,
      `請稍後再按一次章節重試，或從「目錄」切換到其他書源重新搜尋。`,
    ];
    loadedChapterTitle = `章節載入失敗`;
  }

  novelState.currentChapterIdx = chapterIdx;
  novelState.currentParagraphs = loadedParagraphs;

  // 章節成功載入才記入小說閱讀紀錄（本機上傳的小說無法從伺服器重新開啟，不記錄）
  if (loadedChapterTitle !== "章節載入失敗" && typeof window.saveNovelReadHistory === "function") {
    window.saveNovelReadHistory(chapterId, chapterIdx, loadedChapterTitle);
  }

  const effectiveTitle =
    novelTitle ||
    (novelState.currentNovel ? novelState.currentNovel.title : "沉浸小說閱讀");

  if (titleEl) titleEl.textContent = effectiveTitle;

  if (badgeEl)
    badgeEl.textContent = loadedChapterTitle || `第 ${chapterIdx + 1} 章`;

  if (headingEl)
    headingEl.textContent = loadedChapterTitle || `第 ${chapterIdx + 1} 章`;

  renderNovelParagraphs(paragraphsEl, loadedParagraphs);

  // 捲動至頂部
  const bodyWrapper = document.getElementById("novelBodyWrapper");

  if (bodyWrapper) bodyWrapper.scrollTop = 0;

  updateNovelNavButtons();
};

// 切換上一章 / 下一章（delta = -1 或 +1）；本機電子書與線上小說走不同的載入函式
window.switchNovelChapter = function (delta) {
  if (
    !novelState.currentNovel ||
    !novelState.chapters ||
    novelState.chapters.length === 0
  ) {
    showToast("尚未選擇小說或章節", "bi-info-circle text-warning");

    return;
  }

  const nextIdx = novelState.currentChapterIdx + delta;

  if (nextIdx < 0) {
    showToast("已經是第一章囉！", "bi-info-circle text-info");

    return;
  }

  if (nextIdx >= novelState.chapters.length) {
    showToast("已閱讀至最新章節！", "bi-check-all text-success");

    return;
  }

  if (novelState.currentNovel.isLocal) {
    loadLocalNovelChapter(nextIdx);

    return;
  }

  const targetCh = novelState.chapters[nextIdx];

  if (targetCh) {
    loadNovelChapter(
      novelState.currentNovel.id,
      targetCh.id,
      nextIdx,
      novelState.currentNovel.title,
    );
  }
};

// 開啟選集目錄抽屜：本機書直接畫本機章節清單；線上小說則重新呼叫 selectNovel 取目錄
window.openNovelChapterPicker = function () {
  if (!novelState.currentNovel) {
    openNovelSearchModal();

    return;
  }

  if (novelState.currentNovel.isLocal) {
    const summaryBox = document.getElementById("novelSelectedSummaryBox");

    if (summaryBox) {
      summaryBox.classList.remove("d-none");

      summaryBox.classList.add("d-flex");
      const titleEl = document.getElementById("novelSelectedTitle");
      const authorEl = document.getElementById("novelSelectedAuthor");
      const introEl = document.getElementById("novelSelectedIntro");
      const coverEl = document.getElementById("novelSelectedCover");

      if (coverEl)
        coverEl.src =
          "https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?w=200";

      if (titleEl) titleEl.textContent = novelState.currentNovel.title;

      if (authorEl) authorEl.textContent = "本機電子書";

      if (introEl) introEl.textContent = novelState.currentNovel.intro;
    }

    renderLocalNovelChapterList();
    const modalEl = document.getElementById("novelSourceModal");

    if (modalEl) bootstrap.Modal.getOrCreateInstance(modalEl).show();

    return;
  }

  selectNovel(
    novelState.currentNovel.id,
    novelState.currentNovel.title,
    novelState.currentNovel.cover,
    novelState.currentNovel.author,
    novelState.currentNovel.intro,
    novelState.currentNovel.source,
  );
  const modalEl = document.getElementById("novelSourceModal");

  if (modalEl) bootstrap.Modal.getOrCreateInstance(modalEl).show();
};

// 渲染本機電子書抽屜章節目錄
function renderLocalNovelChapterList() {
  const container = document.getElementById("novelSearchResultsContainer");

  if (!container) return;
  const chapters = novelState.chapters || [];
  const countEl = document.getElementById("novelSelectedChapterCount");

  if (countEl) countEl.textContent = `共 ${chapters.length} 章`;

  container.innerHTML = `
        <div class="row g-2">
            ${chapters
              .map(
                (ch, idx) => `
                <div class="col-12 col-md-6 col-lg-4">
                    <button class="btn btn-sm ${novelState.currentChapterIdx === idx ? "btn-success fw-bold text-white shadow-sm" : "btn-outline-light text-white-50"} w-100 text-truncate text-start px-3 py-2 border rounded-3"
                            ${WLActions.attrs("click", "selectLocalNovelChapter", [idx])}
                            title="${escapeHtml(ch.title)}">
                        <i class="bi ${novelState.currentChapterIdx === idx ? "bi-bookmark-check-fill text-white" : "bi-file-text"} me-2"></i>
                        <span>${escapeHtml(ch.title)}</span>
                    </button>
                </div>
            `,
              )
              .join("")}
        </div>
    `;
}

// 在本機電子書目錄點某章：載入該章並關閉抽屜
window.selectLocalNovelChapter = function (idx) {
  loadLocalNovelChapter(idx);
  const modalEl = document.getElementById("novelSourceModal");

  if (modalEl) {
    const m = bootstrap.Modal.getInstance(modalEl);

    if (m) m.hide();
  }
};

// 關閉當前小說，回到待命搜尋狀態 (支援 silent 靜默模式)
window.closeCurrentNovel = function (silent = false) {
  novelState.currentNovel = null;
  novelState.chapters = [];
  novelState.currentChapterIdx = -1;
  novelState.currentParagraphs = [];
  const fileInput = document.getElementById("novelLocalFileInput");

  if (fileInput) fileInput.value = "";
  const titleEl = document.getElementById("novelBookTitle");

  if (titleEl) titleEl.textContent = "沉浸小說閱讀";
  const badgeEl = document.getElementById("novelChapterBadge");

  if (badgeEl) badgeEl.textContent = "尚未選擇章節";
  const headerSearch = document.getElementById("novelHeaderSearchInput");

  if (headerSearch) headerSearch.value = "";
  const standbySearch = document.getElementById("novelStandbySearchInput");

  if (standbySearch) standbySearch.value = "";
  const placeholder = document.getElementById("legadoPlaceholder");

  if (placeholder) placeholder.style.display = "block";
  const readingArea = document.getElementById("novelReadingArea");

  if (readingArea) readingArea.style.display = "none";
  const paragraphsEl = document.getElementById("novelChapterParagraphs");

  if (paragraphsEl) paragraphsEl.innerHTML = "";

  // 回到小說立體書房畫面：重新計算垃圾桶可見度（書架有藏書才顯示）
  if (typeof window.updateBookshelfTrashVisibility === "function") {
    window.updateBookshelfTrashVisibility();
  }

  updateNovelNavButtons();

  if (!silent) {
    showToast("已關閉當前小說，回到待命狀態", "bi-x-circle text-success");
  }
};

// ==========================================
// 本機電子書解析引擎 (.txt / .epub)
// ==========================================

// 處理使用者上傳的電子書檔案：先檢查副檔名（只收 .txt / .epub），再交給對應的解析函式。
// 副檔名取法：lastIndexOf(".") 配合 >>> 0 無號位移，檔名沒有「.」時結果會變成空字串。
window.handleNovelFileUpload = async function (file) {
  if (!file) return;
  const fileName = file.name;

  const ext = fileName
    .slice(((fileName.lastIndexOf(".") - 1) >>> 0) + 2)
    .toLowerCase();

  if (ext !== "txt" && ext !== "epub") {
    showToast(
      "僅支援上傳 .txt 或 .epub 格式的電子書！",
      "bi-exclamation-triangle-fill text-warning",
    );

    return;
  }

  showToast(
    `正在讀取並解析電子書《${fileName}》...`,
    "bi-hourglass-split text-info",
  );
  const bookTitle = fileName.replace(/\.[^/.]+$/, "");

  if (ext === "txt") {
    parseAndLoadTxtBook(file, bookTitle);
  } else if (ext === "epub") {
    await parseAndLoadEpubBook(file, bookTitle);
  }
};

// TXT 電子書智慧正則切分
// 用 FileReader 在瀏覽器端讀檔（檔案不會上傳到伺服器），讀完後把整本書切成章節陣列，
// 每章為 { id, title, index, paragraphs }，最後交給 loadLocalBookIntoReader 顯示。
function parseAndLoadTxtBook(file, bookTitle) {
  const reader = new FileReader();

  reader.onload = function (e) {
    const content = e.target.result;

    if (!content || !content.trim()) {
      showToast("此電子書檔案為空！", "bi-x-circle text-danger");

      return;
    }

    // 章節正則匹配：支援 第X章、第X回、第X卷、第X節、Chapter X 等
    // 正規表示式拆解：(?:^|\r?\n) 從行首開始；[\t 　]* 允許前面有空白/全形空格；
    // 第[數字或中文數字]+[章回節卷集話篇]... 抓「第一章 標題」；或 Chapter\s*\d+... 抓英文章名；
    // g 旗標讓 exec 能連續找下一個符合處，i 表示不分大小寫。
    const chapterRegex =
      /(?:^|\r?\n)[\t \u3000]*(第[\s0-9一二三四五六七八九十百千]+[章回節卷集話篇][^\r\n]*|Chapter\s*\d+[^\r\n]*)/gi;
    const matches = [];
    let m;

    while ((m = chapterRegex.exec(content)) !== null) {
      const candidate = m[1].trim();

      // 正文裡也可能出現「第二章開始了。他在書架間穿梭……」這種以第X章開頭的一般句子，
      // 這裡用兩個條件把它濾掉，避免目錄多出不存在的章節：
      //  1. 標題太長（超過 40 字）通常是句子，不是章名
      //  2. 句中出現句號／逗號／分號，而且「第X章」後面沒有接分隔符（空白、冒號、頓號…）
      // 注意：合法章名可能以 ！？. 結尾（例如「第一章 相遇！」），所以不能只看結尾標點，
      //       否則會把真正的章節併進上一章。
      const hasChapterSeparator = /^(第[\s0-9一二三四五六七八九十百千]+[章回節卷集話篇]|Chapter\s*\d+)([\s\u3000：:、.\-]|$)/i.test(candidate);
      if (candidate.length > 40 || (/[。，；]/.test(candidate) && !hasChapterSeparator)) continue;

      matches.push({
        title: candidate,
        index: m.index,
      });
    }

    const chapters = [];

    if (matches.length > 0) {
      // 前言或序章
      if (matches[0].index > 0) {
        const introText = content.slice(0, matches[0].index).trim();

        if (introText) {
          chapters.push({
            id: "ch_0",
            title: "前言 / 序章",
            index: 0,
            paragraphs: splitTextIntoParagraphs(introText),
          });
        }
      }

      for (let i = 0; i < matches.length; i++) {
        const start = matches[i].index;

        const end =
          i + 1 < matches.length ? matches[i + 1].index : content.length;
        const rawChText = content.slice(start, end).trim();
        const firstLineEnd = rawChText.indexOf("\n");

        const chBody =
          firstLineEnd !== -1
            ? rawChText.slice(firstLineEnd).trim()
            : rawChText;

        chapters.push({
          id: "ch_" + chapters.length,
          title: matches[i].title,
          index: chapters.length,
          paragraphs: splitTextIntoParagraphs(chBody || rawChText),
        });
      }
    } else {
      // 無明顯章節標記，按每 4000 字智慧切分
      // （切點若 500 字內有換行就順延到換行處，避免把一句話從中間切斷）
      const chunkSize = 4000;
      let start = 0;
      let chNum = 1;

      while (start < content.length) {
        let end = Math.min(start + chunkSize, content.length);

        if (end < content.length) {
          const newlineIdx = content.indexOf("\n", end);

          if (newlineIdx !== -1 && newlineIdx - end < 500) {
            end = newlineIdx;
          }
        }

        const chunkText = content.slice(start, end).trim();

        chapters.push({
          id: "ch_" + chapters.length,
          title: `第 ${chNum} 部分`,
          index: chapters.length,
          paragraphs: splitTextIntoParagraphs(chunkText),
        });
        start = end;

        chNum++;
      }
    }

    loadLocalBookIntoReader(bookTitle, chapters);
  };

  reader.readAsText(file, "UTF-8");
}

// 把一大段文字依換行拆成段落陣列，並去掉空白行（供 TXT/EPUB 解析共用）
function splitTextIntoParagraphs(text) {
  return text
    .split(/\r?\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
}

// EPUB 電子書解析
// EPUB 其實是一個 zip 壓縮檔，裡面是很多 xhtml 章節檔。做法：
// 1) 沒載入 JSZip 套件就動態插入本地 js/vendor/jszip.min.js 載入；2) 解壓、挑出 html 檔（排除封面）並依檔名「自然排序」；
// 3) 每個檔用 DOMParser 解析，標題取 h1~h3/title，段落取所有 <p>。
async function parseAndLoadEpubBook(file, bookTitle) {
  if (typeof JSZip === "undefined") {
    showToast(
      "正在載入 EPUB 解密元件，請稍候...",
      "bi-hourglass-split text-info",
    );

    try {
      await new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = "js/vendor/jszip.min.js";
        s.onload = resolve;
        s.onerror = reject;
        document.head.appendChild(s);
      });
    } catch (e) {
      showToast(
        "載入 EPUB 解析器失敗，請重新整理頁面再試！",
        "bi-x-circle text-danger",
      );

      return;
    }
  }

  try {
    const zip = await JSZip.loadAsync(file);
    const htmlFiles = [];

    zip.forEach((relativePath, zipEntry) => {
      if (
        /\.(xhtml|html|htm)$/i.test(zipEntry.name) &&
        !zipEntry.name.includes("cover")
      ) {
        htmlFiles.push(zipEntry);
      }
    });

    htmlFiles.sort((a, b) =>
      a.name.localeCompare(b.name, undefined, {
        numeric: true,
        sensitivity: "base",
      }),
    );

    if (htmlFiles.length === 0) {
      showToast(
        "此 EPUB 檔案未包含可辨識章節！",
        "bi-exclamation-triangle text-warning",
      );

      return;
    }

    const chapters = [];

    for (let i = 0; i < htmlFiles.length; i++) {
      const rawHtml = await htmlFiles[i].async("text");
      const parser = new DOMParser();
      const doc = parser.parseFromString(rawHtml, "text/html");
      const h = doc.querySelector("h1, h2, h3, title");
      const title = (h ? h.textContent.trim() : "") || `第 ${i + 1} 節`;
      const pEls = doc.querySelectorAll("p");
      let paragraphs = [];

      if (pEls.length > 0) {
        pEls.forEach((p) => {
          const txt = p.textContent.trim();

          if (txt) paragraphs.push(txt);
        });
      } else {
        paragraphs = splitTextIntoParagraphs(doc.body.textContent || "");
      }

      if (paragraphs.length > 0) {
        chapters.push({
          id: "ch_" + chapters.length,
          title: title,
          index: chapters.length,
          paragraphs: paragraphs,
        });
      }
    }

    if (chapters.length === 0) {
      showToast("無法解析此 EPUB 章節正文！", "bi-x-circle text-danger");

      return;
    }

    loadLocalBookIntoReader(bookTitle, chapters);
  } catch (err) {
    console.error("EPUB 解析失敗:", err);

    showToast(
      "解析 EPUB 檔案失敗，請確認檔案未損壞",
      "bi-x-circle text-danger",
    );
  }
}

// 載入本機書籍到閱讀器
// ============================================================
// 本機小說 IndexedDB 永續存儲引擎 (突破 localStorage 5MB 限制)
// ============================================================

// 【說明】本機上傳的 .txt / .epub 小說內容很大，localStorage 只有約 5MB 放不下，
// 所以改存到瀏覽器內建的資料庫 IndexedDB。下面兩個常數是資料庫名稱與「資料表」(object store) 名稱。
const LOCAL_NOVEL_DB_NAME = "WebLibraryLocalNovels";
const LOCAL_NOVEL_STORE_NAME = "novel_chapters";

/**
 * 開啟（必要時建立）IndexedDB 資料庫。
 * 回傳 Promise：成功回傳 db 物件；瀏覽器不支援或開啟失敗則回傳 null（不丟錯，
 * 讓呼叫端可以走備援方案）。
 * onupgradeneeded 只有第一次建立或版本升級時才會觸發，用來建立資料表，主鍵是 id。
 */
function getLocalNovelDB() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      resolve(null);

      return;
    }

    const req = indexedDB.open(LOCAL_NOVEL_DB_NAME, 1);

    req.onupgradeneeded = (e) => {
      const db = e.target.result;

      if (!db.objectStoreNames.contains(LOCAL_NOVEL_STORE_NAME)) {
        db.createObjectStore(LOCAL_NOVEL_STORE_NAME, { keyPath: "id" });
      }
    };

    req.onsuccess = (e) => resolve(e.target.result);

    req.onerror = (e) => {
      console.warn("IndexedDB 開啟失敗:", e.target.error);

      resolve(null);
    };
  });
}

/**
 * 把一本本機小說（含所有章節）存進 IndexedDB。
 * @param {Object} novelData 需含 id、title、chapters 等欄位，用 id 當主鍵（put = 新增或覆蓋）
 * 若 IndexedDB 不能用，退而求其次存到 sessionStorage（關掉分頁就沒了）。
 * 由 loadLocalBookIntoReader 在開卷時自動呼叫。
 */
async function saveLocalNovelToDB(novelData) {
  try {
    const db = await getLocalNovelDB();

    if (!db) {
      // 優雅降級：若 IndexedDB 不可用則嘗試使用記憶體或 localStorage
      try {
        sessionStorage.setItem(
          "novel_cache_" + novelData.id,
          JSON.stringify(novelData),
        );
      } catch (e) {}

      return;
    }

    return new Promise((resolve) => {
      const tx = db.transaction(LOCAL_NOVEL_STORE_NAME, "readwrite");
      const store = tx.objectStore(LOCAL_NOVEL_STORE_NAME);

      store.put(novelData);

      tx.oncomplete = () => resolve(true);

      tx.onerror = () => resolve(false);
    });
  } catch (e) {
    console.warn("儲存本機小說失敗:", e);
  }
}

/**
 * 依 id 從 IndexedDB 讀出一本本機小說；找不到或失敗都回傳 null。
 * 備援邏輯與 saveLocalNovelToDB 對應（讀 sessionStorage）。
 */
async function getLocalNovelFromDB(id) {
  try {
    const db = await getLocalNovelDB();

    if (!db) {
      try {
        const raw = sessionStorage.getItem("novel_cache_" + id);
        return raw ? JSON.parse(raw) : null;
      } catch (e) {
        return null;
      }
    }

    return new Promise((resolve) => {
      const tx = db.transaction(LOCAL_NOVEL_STORE_NAME, "readonly");
      const store = tx.objectStore(LOCAL_NOVEL_STORE_NAME);
      const req = store.get(id);

      req.onsuccess = () => resolve(req.result || null);

      req.onerror = () => resolve(null);
    });
  } catch (e) {
    console.warn("讀取本機小說失敗:", e);
    return null;
  }
}

/**
 * 把解析好的本機電子書載入閱讀器。
 * @param {string} bookTitle 書名
 * @param {Array} chapters 章節陣列，每章 { title, paragraphs[] }
 * @param {string|null} existingId 若是從 IndexedDB 還原舊書就傳原 id，否則用書名產生 id
 * 流程：設定 novelState -> 背景存進 IndexedDB -> 顯示第 1 章 -> 跳出提示。
 */
function loadLocalBookIntoReader(bookTitle, chapters, existingId = null) {
  const bookId = existingId || "local_" + bookTitle.replace(/\s+/g, "_");

  novelState.currentNovel = {
    id: bookId,
    title: bookTitle,
    author: "本機上傳",
    cover:
      "https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=400&q=80",
    intro: `本機上傳電子書《${bookTitle}》，共收錄 ${chapters.length} 個章節。`,
    isLocal: true,
  };
  novelState.chapters = chapters;

  // 自動異步持久化至 IndexedDB
  saveLocalNovelToDB({
    id: bookId,
    title: bookTitle,
    chapters: chapters,
    isLocal: true,
    updatedAt: new Date().toISOString(),
  });
  const countEl = document.getElementById("novelSelectedChapterCount");

  if (countEl) countEl.textContent = `共 ${chapters.length} 章`;

  loadLocalNovelChapter(0);

  showToast(
    `📖 已開卷《${bookTitle}》，共 ${chapters.length} 章！`,
    "bi-journal-check text-success",
  );
}

// 載入本機特定章節：idx 是章節在陣列中的位置（從 0 開始）。
// 會更新書名/章名、渲染段落、把捲軸拉回頂端，並刷新上下章按鈕。超出範圍就直接忽略。
function loadLocalNovelChapter(idx) {
  if (!novelState.chapters || idx < 0 || idx >= novelState.chapters.length)
    return;
  const ch = novelState.chapters[idx];
  novelState.currentChapterIdx = idx;
  novelState.currentParagraphs = ch.paragraphs || [];
  const placeholder = document.getElementById("legadoPlaceholder");

  if (placeholder) placeholder.style.display = "none";
  const readingArea = document.getElementById("novelReadingArea");

  if (readingArea) readingArea.style.display = "block";

  // 已切換到沉浸閱讀畫面：隱藏右下角垃圾桶（只在立體書架畫面顯示）
  if (typeof window.updateBookshelfTrashVisibility === "function") {
    window.updateBookshelfTrashVisibility();
  }

  const titleEl = document.getElementById("novelBookTitle");
  const badgeEl = document.getElementById("novelChapterBadge");
  const headingEl = document.getElementById("novelChapterHeading");
  const paragraphsEl = document.getElementById("novelChapterParagraphs");

  if (titleEl) titleEl.textContent = novelState.currentNovel.title;

  if (badgeEl) badgeEl.textContent = ch.title;

  if (headingEl) headingEl.textContent = ch.title;

  renderNovelParagraphs(paragraphsEl, ch.paragraphs || []);

  const bodyWrapper = document.getElementById("novelBodyWrapper");

  if (bodyWrapper) bodyWrapper.scrollTop = 0;

  updateNovelNavButtons();
}

// 關閉閱讀器 Modal
window.closeNovelReader = function () {
  // 預留可做進度暫存
};

// 更新上一章/下一章按鈕狀態：第一章時「上一章」變灰，最後一章時「下一章」變灰。
// 頂部與底部各有一組按鈕，所以四顆一起處理。
function updateNovelNavButtons() {
  const headerPrev = document.getElementById("novelHeaderPrevBtn");
  const headerNext = document.getElementById("novelHeaderNextBtn");
  const bottomPrev = document.getElementById("novelBottomPrevBtn");
  const bottomNext = document.getElementById("novelBottomNextBtn");
  const hasPrev = novelState.currentChapterIdx > 0;

  const hasNext =
    novelState.currentNovel &&
    novelState.currentChapterIdx >= 0 &&
    novelState.currentChapterIdx < novelState.chapters.length - 1;

  if (headerPrev) headerPrev.disabled = !hasPrev;

  if (headerNext) headerNext.disabled = !hasNext;

  if (bottomPrev) bottomPrev.disabled = !hasPrev;

  if (bottomNext) bottomNext.disabled = !hasNext;
}

// 主題切換 (sepia 護眼米黃, white 白, dark 夜間)。
// 把主題記在 sessionStorage 的 novel_theme，並換掉容器的 CSS class（novel-theme-xxx）。
// 注意：若使用者已自訂字色，要保留 novel-custom-color 這個 class。
window.setNovelTheme = function (theme) {
  novelState.theme = theme;
  try {
    sessionStorage.setItem("novel_theme", theme);
  } catch (e) {}

  const container = document.getElementById("novelContentContainer");

  if (container) {
    const isCustom = container.classList.contains("novel-custom-color");
    container.className = `modal-content border-0 novel-theme-${theme}${isCustom ? " novel-custom-color" : ""}`;
  }

  // 更新按鈕 active 樣式
  ["sepia", "white", "dark"].forEach((t) => {
    const btn = document.getElementById(
      `novelTheme${t.charAt(0).toUpperCase() + t.slice(1)}Btn`,
    );

    if (btn) {
      if (t === theme) {
        btn.classList.add("active");
      } else {
        btn.classList.remove("active");
      }
    }
  });

  // 若使用者未自訂顏色，將調色盤同調至該主題的預設文字顏色
  if (!novelState.customTextColor) {
    const defaultColor =
      theme === "sepia" ? "#2d241e" : theme === "white" ? "#1e293b" : "#e4e4e7";
    const picker = document.getElementById("novelCustomColorPicker");

    if (picker) picker.value = defaultColor;
  }
};

// 使用者自訂正文字體顏色即時套用與持久化
window.setNovelCustomTextColor = function (color) {
  if (!color) return;
  novelState.customTextColor = color;

  try {
    sessionStorage.setItem("novel_text_color", color);
  } catch (e) {}

  const container = document.getElementById("novelContentContainer");

  if (container) {
    container.style.setProperty("--novel-custom-text-color", color);

    container.classList.add("novel-custom-color");
  }

  const headingEl = document.getElementById("novelChapterHeading");
  const paragraphsEl = document.getElementById("novelChapterParagraphs");

  if (headingEl) headingEl.style.setProperty("color", color, "important");

  if (paragraphsEl) {
    paragraphsEl.style.setProperty("color", color, "important");

    paragraphsEl
      .querySelectorAll("p")
      .forEach((p) => p.style.setProperty("color", color, "important"));
  }

  const picker = document.getElementById("novelCustomColorPicker");

  if (picker) picker.value = color;
};

// 重置自訂字色為主題預設
window.resetNovelCustomTextColor = function () {
  novelState.customTextColor = null;

  try {
    sessionStorage.removeItem("novel_text_color");
  } catch (e) {}

  const container = document.getElementById("novelContentContainer");

  if (container) {
    container.style.removeProperty("--novel-custom-text-color");

    container.classList.remove("novel-custom-color");
  }

  const headingEl = document.getElementById("novelChapterHeading");
  const paragraphsEl = document.getElementById("novelChapterParagraphs");

  if (headingEl) headingEl.style.removeProperty("color");

  if (paragraphsEl) {
    paragraphsEl.style.removeProperty("color");

    paragraphsEl
      .querySelectorAll("p")
      .forEach((p) => p.style.removeProperty("color"));
  }

  const theme = novelState.theme || "sepia";

  const defaultColor =
    theme === "sepia" ? "#2d241e" : theme === "white" ? "#1e293b" : "#e4e4e7";
  const picker = document.getElementById("novelCustomColorPicker");

  if (picker) picker.value = defaultColor;

  showToast(
    "已重置為主題預設文字顏色",
    "bi-arrow-counterclockwise text-secondary",
  );
};

// 字級大小調整：delta 為增減的 px（例如 +2 / -2），並用 min/max 限制在 14~28px 之間。
window.adjustNovelFontSize = function (delta) {
  novelState.fontSize = Math.min(28, Math.max(14, novelState.fontSize + delta));
  const articleBox = document.getElementById("novelArticleContent");

  if (articleBox) {
    articleBox.style.fontSize = novelState.fontSize + "px";
  }
};

// 外部由卡片或搜尋跳轉開啟小說 (相容 openLegadoReader)
window.openLegadoReader = function (arg = null) {
  if (typeof arg === "string" && arg.trim()) {
    openNovelSearchModal(arg.trim());

    return;
  }

  // 如果當前已有小說正文，則直接打開閱讀器
  if (novelState.currentNovel && novelState.currentChapterIdx >= 0) {
    const modal = bootstrap.Modal.getOrCreateInstance(
      document.getElementById("novelReaderModal"),
    );

    modal.show();

    return;
  }

  // 否則開啟純淨待命閱讀器 (靜默進入待命，不彈出干擾通知)
  closeCurrentNovel(true);

  const modal = bootstrap.Modal.getOrCreateInstance(
    document.getElementById("novelReaderModal"),
  );

  modal.show();
};

// 以書名直接開啟「小說搜尋」視窗（給卡片上的按鈕使用）
window.openLegadoWithTitle = function (title) {
  openNovelSearchModal(title);
};

// --- D. Bangumi 官方每日新番時刻表模組 ---
window.bangumiCalendarData = window.bangumiCalendarData || null;
let currentCalendarDay = 1;

// 開啟「每日新番時刻表」視窗：資料只在第一次抓取（有快取就不再發 API），
// 預設切到「今天」的分頁。fetchCalendarDataWithFallback 定義在 acg.js，失敗會自動用離線資料。
window.openBangumiCalendar = async function () {
  const modalEl = document.getElementById("bangumiCalendarModal");

  if (!modalEl) return;
  const modal = new bootstrap.Modal(modalEl);

  modal.show();

  // 今天是星期幾 (0 = 週日 -> 7)
  const today = new Date().getDay() || 7;
  currentCalendarDay = today;

  // 若尚未載入過數據，則發送 API
  if (!window.bangumiCalendarData) {
    const loadingEl = document.getElementById("bgmCalLoading");

    if (loadingEl) loadingEl.classList.remove("d-none");
    const grid = document.getElementById("bangumiAnimeGrid");

    if (grid) grid.innerHTML = "";

    // 共用 acg.js 的多來源載入（快取 / 官方 / 本站後端 / 舊資料），不會 throw；
    // 異常狀態由視窗頂端的 [data-bgm-banner] 橫幅說明，不再另外跳通知
    await window.fetchCalendarDataWithFallback();
    if (loadingEl) loadingEl.classList.add("d-none");
  }
  if (typeof window.renderBangumiBanner === "function") window.renderBangumiBanner();

  // 啟動當天標籤與渲染
  const targetTab = document.querySelector(
    `#bangumiWeekdayTabs [data-day="${today}"]`,
  );

  switchCalendarWeekday(today, targetTab);
};

// 切換星期分頁：dayId 為 1~7（週一~週日），btn 是被點的按鈕，用來標示 active 外觀。
window.switchCalendarWeekday = function (dayId, btn) {
  currentCalendarDay = dayId;
  window.currentCalendarDayId = dayId; // 給 acg.js 的「重試」用：重抓後停在同一天

  document
    .querySelectorAll("#bangumiWeekdayTabs .nav-link")
    .forEach((b) => b.classList.remove("active", "bg-dark", "text-white"));

  if (btn) {
    btn.classList.add("active", "bg-dark", "text-white");
  } else {
    const found = document.querySelector(
      `#bangumiWeekdayTabs [data-day="${dayId}"]`,
    );

    if (found) found.classList.add("active", "bg-dark", "text-white");
  }

  renderCalendarDayAnime(dayId);
};

// 把某一天的新番渲染成卡片格狀。資料來自 Bangumi 的 calendar API：
// 陣列每項是 { weekday: {id}, items: [番劇...] }。用 escapeHtml 防止標題內含 HTML 造成 XSS。
function renderCalendarDayAnime(dayId) {
  const grid = document.getElementById("bangumiAnimeGrid");

  if (!grid) return;
  grid.innerHTML = "";
  const calData = window.bangumiCalendarData;

  if (!calData) {
    // 完全失效：說明文字與重試按鈕在上方橫幅，這裡只放空狀態
    grid.innerHTML = `<div class="col-12 text-center text-muted py-4"><i class="bi bi-cloud-slash d-block fs-2 mb-2" aria-hidden="true"></i>Bangumi 目前無法連線，所以這裡暫時顯示不了內容</div>`;

    return;
  }

  // Bangumi API 陣列中的 weekday.id 為 1~7
  const dayData = calData.find(
    (d) => d.weekday && d.weekday.id === Number(dayId),
  );

  if (!dayData || !dayData.items || dayData.items.length === 0) {
    grid.innerHTML = `<div class="col-12 text-center text-muted py-4">本日暫無新番放送數據</div>`;

    return;
  }

  dayData.items.forEach((anime) => {
    const col = document.createElement("div");
    col.className = "col-6 col-md-4 col-lg-3 col-xl-2";
    const title = decodeBgmText(anime.name_cn || anime.name);

    let cover =
      anime.images?.large ||
      anime.images?.common ||
      anime.images?.medium ||
      "https://images.unsplash.com/photo-1578632767115-351597cf2477?auto=format&fit=crop&w=700&q=80";

    // 修正 Mixed Content
    cover = cover.replace(/^http:\/\//i, "https://");

    const score =
      anime.rating && anime.rating.score
        ? `⭐ ${anime.rating.score.toFixed(1)}`
        : "新番評分中";

    const bgmUrl = anime.url
      ? anime.url.replace(/^http:\/\//i, "https://")
      : `https://bgm.tv/subject/${anime.id}`;

    col.innerHTML = `
            <div class="card bgm-anime-card shadow-sm">
                <div class="bgm-anime-cover-box wl-cursor-pointer" data-title="${escapeHtml(title)}" data-cover="${escapeHtml(cover)}" data-on-click="openKazumiFromElement" data-args='["$el"]'>
                    <img src="${escapeHtml(cover)}" class="bgm-anime-cover-img" alt="${escapeHtml(title)}" loading="lazy" referrerpolicy="no-referrer" data-fallback-src="https://images.unsplash.com/photo-1578632767115-351597cf2477?auto=format&fit=crop&w=700&q=80">
                    <div class="bgm-rating-badge">${score}</div>
                </div>
                <div class="p-2 d-flex flex-column flex-grow-1">
                    <h6 class="small fw-bold text-truncate mb-2 wl-cursor-pointer" title="${escapeHtml(title)}" data-title="${escapeHtml(title)}" data-cover="${escapeHtml(cover)}" data-on-click="openKazumiFromElement" data-args='["$el"]'>${escapeHtml(title)}</h6>
                    <div class="mt-auto d-flex flex-column gap-1">
                        <button class="btn btn-outline-primary btn-xs w-100" data-title="${escapeHtml(title)}" data-url="${escapeHtml(bgmUrl)}" data-cover="${escapeHtml(cover)}" data-on-click="collectBangumiFromElement" data-args='["$el"]'>
                            <i class="bi bi-bookmark-plus"></i> 一鍵收藏
                        </button>
                        <button class="btn btn-outline-danger btn-xs w-100" data-title="${escapeHtml(title)}" data-cover="${escapeHtml(cover)}" data-on-click="openKazumiFromElement" data-args='["$el"]'>
                            <i class="bi bi-broadcast"></i> 播放來源與觀看
                        </button>
                    </div>
                </div>
            </div>
        `;

    grid.appendChild(col);
  });
}

// 將 Bangumi 新番直接存入個人圖書館（unshift 放到清單最前面），
// 然後存檔 (saveToStorage) 並重畫畫面 (updateUI)。
window.collectBangumiAnime = function (title, url, cover) {
  const newBookmark = {
    id: "bm_" + Date.now(),
    title: title,
    url: url,
    category: "anime",
    tags: ["本季新番", "Bangumi同步", "動畫"],
    cover: cover,
    desc: "由 Bangumi 官方每日新番時刻表一鍵同步收錄至個人圖書館，支援 Kazumi 全網多源高速播放。",
    pinned: false,
    clicks: 0,
    createdAt: new Date().toISOString(),
  };
  state.bookmarks.unshift(newBookmark);

  saveToStorage();

  updateUI();

  showToast(
    `🎉 已成功收藏《${title}》至個人圖書館【動畫】分類！`,
    "bi-check-circle-fill text-success",
  );
};

// ==========================================
// 8. Bangumi 帳號追番清單一鍵同步核心 (支援單向匯入與雙向衝突優先同步)
// ==========================================

/**
 * 從 Bangumi（番組計劃，日本動漫資料站）抓使用者的收藏清單，合併進本站圖書館。
 * @param {string} mode "import" = 只匯入；"two-way" = 雙向同步（需要 Token，
 *   本地集數比 Bangumi 多時會透過本站後端 /api/bangumi/episodes 回寫過去）。
 * 流程：讀表單 -> 檢查 Token/帳號 -> 分頁抓 API -> 逐筆比對（已存在就更新、沒有就新增）
 *   -> 存檔、重畫、提示、1.8 秒後關閉視窗。按鈕在 finally 一定會恢復，避免卡在「載入中」。
 * 由 Bangumi 同步視窗的「僅匯入」「雙向全量同步」按鈕觸發。
 */
window.triggerBangumiUserSync = async function (mode = "import") {
  const usernameInput = document.getElementById("bgmUsernameInput");
  const syncTypeSelect = document.getElementById("bgmSyncType");
  const subjectTypeSelect = document.getElementById("bgmSubjectType");
  const alertBox = document.getElementById("bgmSyncResultAlert");
  const syncBtn = document.getElementById("startBgmSyncBtn");
  const importOnlyBtn = document.getElementById("startBgmImportOnlyBtn");
  const twoWayBtn = document.getElementById("startBgmTwoWaySyncBtn");
  const username = (usernameInput ? usernameInput.value : "").trim();
  const syncType = syncTypeSelect ? syncTypeSelect.value : "3";
  const subjectType = subjectTypeSelect ? subjectTypeSelect.value : "2";

  // 儲存 Bangumi Personal Access Token (若有填寫)
  const tokenInput = document.getElementById("bgmTokenInput");

  if (tokenInput && tokenInput.value.trim()) {
    window.setBangumiToken(tokenInput.value.trim());
  }

  const token = window.getBangumiToken ? window.getBangumiToken() : "";
  const priority = window.getBgmPriority ? window.getBgmPriority() : "bangumi";

  // 雙向同步必須持有有效 Token
  if (mode === "two-way" && !token) {
    if (alertBox) {
      alertBox.className = "alert alert-warning py-2 small";

      alertBox.innerHTML =
        '<i class="bi bi-shield-exclamation"></i> <strong>雙向全量同步需要授權令牌！</strong> 請先在上方貼上 Bangumi Access Token 並點擊「驗證令牌」後再試。若無需回寫 Bangumi，請點擊「僅從 Bangumi 匯入網頁」。';

      alertBox.classList.remove("d-none");
    }

    showToast("雙向同步需填寫 Bangumi Token", "bi-key-fill text-warning");

    return;
  }

  if (!username) {
    if (alertBox) {
      alertBox.className = "alert alert-warning py-2 small";
      alertBox.textContent = "請輸入 Bangumi 使用者名稱或數字 UID！";

      alertBox.classList.remove("d-none");
    }

    return;
  }

  const typeNames = { 1: "想看/想讀", 2: "看過/讀過", 3: "在看/在讀" };
  const currentTypeName = typeNames[syncType] || "在看/在讀";

  // 進入載入狀態與 UI 提示
  const isTwoWay = mode === "two-way";

  if (syncBtn) {
    syncBtn.disabled = true;
    syncBtn.innerHTML = `<span class="spinner-border spinner-border-sm me-1" role="status"></span> 連線中...`;
  }

  if (importOnlyBtn) {
    importOnlyBtn.disabled = true;

    if (!isTwoWay)
      importOnlyBtn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span> 匯入中...`;
  }

  if (twoWayBtn) {
    twoWayBtn.disabled = true;

    if (isTwoWay)
      twoWayBtn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span> 雙向比對回寫中...`;
  }

  if (alertBox) {
    alertBox.className = "alert alert-info py-2 small";
    alertBox.innerHTML = `<div class="d-flex align-items-center gap-2"><div class="spinner-border spinner-border-sm text-primary"></div><span>正在${isTwoWay ? "進行雙向同步比對" : "自 Bangumi 取得"}【${escapeHtml(username)}】的「${currentTypeName}」數據...</span></div>`;

    alertBox.classList.remove("d-none");
  }

  try {
    const typesToFetch =
      subjectType === "all" ? [2, 1] : [parseInt(subjectType, 10)];
    let allItems = [];

    // subject_type：1 = 書籍、2 = 動畫；選「全部」時兩種都抓。
    // type（syncType）：1 想看 / 2 看過 / 3 在看。
    // v0 API 每頁上限 50 筆，需依 total/offset 逐頁取回 (最多 20 頁，避免無限迴圈)
    const PAGE_LIMIT = 50;
    const MAX_PAGES = 20;

    for (const sType of typesToFetch) {
      try {
        for (let page = 0; page < MAX_PAGES; page++) {
          const offset = page * PAGE_LIMIT;
          const apiUrl = `https://api.bgm.tv/v0/users/${encodeURIComponent(username)}/collections?subject_type=${sType}&type=${syncType}&limit=${PAGE_LIMIT}&offset=${offset}`;
          const res = await fetch(apiUrl, {
            headers: { Accept: "application/json" },
          });

          if (!res.ok) {
            if (res.status === 404 && page === 0 && typesToFetch.length === 1) {
              throw new Error(
                `找不到使用者【${username}】，請檢查使用者名稱或數字 UID 是否正確。`,
              );
            }
            break;
          }

          const data = await res.json();
          const pageItems = Array.isArray(data.data) ? data.data : [];

          allItems = allItems.concat(
            pageItems.map((d) => ({ ...d, requestedSubjectType: sType })),
          );

          const total = parseInt(data.total, 10) || 0;
          if (pageItems.length < PAGE_LIMIT || offset + pageItems.length >= total) break;
        }
      } catch (fetchErr) {
        if (typesToFetch.length === 1) throw fetchErr;
      }
    }

    if (allItems.length === 0) {
      if (alertBox) {
        alertBox.className = "alert alert-warning py-2 small";
        alertBox.textContent = `使用者【${username}】目前沒有符合條件的 Bangumi 記錄。`;
      }

      return;
    }

    let addedCount = 0;
    let updatedCount = 0;
    let pushedCount = 0;

    // 逐筆處理抓回來的作品：整理標題/封面/進度 -> 比對本地是否已有 -> 更新或新增
    for (const item of allItems) {
      const subject = item.subject || {};
      const subjectId = item.subject_id || subject.id;
      const isBook = item.requestedSubjectType === 1 || subject.type === 1;

      const title = decodeBgmText(
        subject.name_cn || subject.name || `Bangumi 作品 #${subjectId}`);
      const bgmUrl = `https://bgm.tv/subject/${subjectId}`;

      let cover =
        subject.images?.large ||
        subject.images?.common ||
        subject.images?.medium ||
        subject.images?.small ||
        "https://images.unsplash.com/photo-1578632767115-351597cf2477?auto=format&fit=crop&w=1000&q=80";
      cover = cover.replace(/^http:\/\//i, "https://");
      let currentEp = item.ep_status || 0;
      const totalEps = subject.eps || subject.total_episodes || "?";
      const scoreStr = subject.score ? `⭐ 評分 ${subject.score}` : "";
      // 以 API 回傳的實際收藏狀態為準 (1 想看, 2 看過, 3 在看, 4 擱置, 5 拋棄)
      const statusNum =
        parseInt(item.type, 10) || parseInt(syncType, 10) || 3;

      const specificStatusLabel = bgmStatusLabel(statusNum, isBook);
      const category = isBook ? "manga" : "anime";
      const tags = ["Bangumi同步", specificStatusLabel, currentTypeName];

      if (isBook) tags.push("書籍", "漫畫", "小說");
      else tags.push("動畫");

      // 檢查圖書館中是否已存在：優先以 subject ID 比對；
      // 僅在同為動畫/同為書籍、且尚未綁定其他條目時才以標題比對
      // (避免同名的動畫與漫畫/小說互相覆蓋狀態)
      const boundSubjectId = bgmBoundSubjectId;
      let existingIdx = state.bookmarks.findIndex(
        (b) => b.url === bgmUrl || boundSubjectId(b) === String(subjectId),
      );
      if (existingIdx === -1) {
        existingIdx = state.bookmarks.findIndex(
          (b) =>
            b.title === title &&
            !boundSubjectId(b) &&
            ["anime", "resource", "manga", "novel"].includes(b.category) &&
            isMangaItem(b) === isBook,
        );
      }

      if (existingIdx !== -1) {
        const existing = state.bookmarks[existingIdx];

        // 雙向全量同步且以「網頁優先」：比對本地是否有更進一步的集數觀看記錄
        if (isTwoWay && priority === "local" && token) {
          let localEp = 0;
          // 本地的集數記在 desc 文字裡，格式像「[5/12 集]」；這個正規表示式抓出斜線前的數字 5
          const epMatch = (existing.desc || "").match(/\[(\d+)\//);

          if (epMatch) localEp = parseInt(epMatch[1], 10) || 0;

          if (localEp > currentEp) {
            try {
              await fetch("/api/bangumi/episodes", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  token,
                  subjectId,
                  watchedEpisodes: localEp,
                }),
              });

              pushedCount++;

              currentEp = localEp; // 本地優先
            } catch (pushErr) {
              console.warn("回寫 Bangumi 集數失敗:", pushErr);
            }
          }
        }

        const desc = isBook
          ? `Bangumi 書籍進度：[${currentEp}/${totalEps} 卷/話] ${scoreStr} · ${decodeBgmText(subject.short_summary)}`.trim()
          : `Bangumi 追番進度：[${currentEp}/${totalEps} 集] ${scoreStr} · ${decodeBgmText(subject.short_summary)}`.trim();
        existing.cover = cover;
        existing.desc = desc;
        existing.category = category;
        existing.bangumiStatus = statusNum;
        existing.bangumiSubjectId = subjectId;
        existing.bangumiSubjectType = isBook ? 1 : 2;

        if (!Array.isArray(existing.tags)) existing.tags = [];

        // 清理舊的狀態標籤並加入最新的精確標籤
        existing.tags = stripWatchStatusTags(existing.tags);

        tags.forEach((t) => {
          if (!existing.tags.includes(t)) existing.tags.push(t);
        });

        updatedCount++;
      } else {
        const desc = isBook
          ? `Bangumi 書籍進度：[${currentEp}/${totalEps} 卷/話] ${scoreStr} · ${decodeBgmText(subject.short_summary)}`.trim()
          : `Bangumi 追番進度：[${currentEp}/${totalEps} 集] ${scoreStr} · ${decodeBgmText(subject.short_summary)}`.trim();

        const newBookmark = {
          id:
            "bm_bgm_" +
            subjectId +
            "_" +
            Date.now() +
            "_" +
            Math.floor(Math.random() * 1000),
          title: title,
          url: bgmUrl,
          category: category,
          tags: tags,
          cover: cover,
          desc: desc,
          bangumiStatus: statusNum,
          bangumiSubjectId: subjectId,
          bangumiSubjectType: isBook ? 1 : 2,
          pinned: false,
          clicks: 0,
          createdAt: new Date().toISOString(),
        };
        state.bookmarks.unshift(newBookmark);

        addedCount++;
      }
    }

    saveToStorage();

    updateUI();

    const priorityLabel =
      priority === "bangumi" ? "Bangumi 雲端" : "本網頁 本地";

    if (alertBox) {
      alertBox.className = "alert alert-success py-2 small";

      if (isTwoWay) {
        alertBox.innerHTML = `🎉 <b>雙向同步完成！</b> 新增 <b>${addedCount}</b> 部、更新 <b>${updatedCount}</b> 部，回寫 <b>${pushedCount}</b> 部至 Bangumi（衝突優先權：<b>${priorityLabel}</b>）。`;
      } else {
        alertBox.innerHTML = `🎉 <b>匯入完成！</b> 已成功將 <b>${addedCount}</b> 部新作品加入圖書館，更新 <b>${updatedCount}</b> 部「${currentTypeName}」作品。`;
      }
    }

    const toastMsg = isTwoWay
      ? `🎉 雙向全量同步成功！(新增 ${addedCount} / 更新 ${updatedCount} / 回寫 ${pushedCount})`
      : `🎉 成功自 Bangumi 匯入 ${addedCount + updatedCount} 部作品！`;

    showToast(toastMsg, "bi-check-circle-fill text-success");

    // 1.8 秒後自動關閉 Modal
    setTimeout(() => {
      const modalEl = document.getElementById("bangumiSyncModal");

      if (modalEl) {
        const modal = bootstrap.Modal.getInstance(modalEl);

        if (modal) modal.hide();
      }

      if (alertBox) alertBox.classList.add("d-none");
    }, 1800);
  } catch (err) {
    console.error("Bangumi 同步失敗", err);

    if (alertBox) {
      alertBox.className = "alert alert-danger py-2 small";
      alertBox.textContent = `❌ 同步失敗：${err.message || "網路連線異常，請稍後重試"}`;
    }
  } finally {
    if (syncBtn) {
      syncBtn.disabled = false;
      syncBtn.innerHTML = `<i class="bi bi-cloud-arrow-down-fill"></i> 開始同步匯入`;
    }

    if (importOnlyBtn) {
      importOnlyBtn.disabled = false;
      importOnlyBtn.innerHTML = `<i class="bi bi-cloud-arrow-down"></i> 僅從 Bangumi 匯入網頁`;
    }

    if (twoWayBtn) {
      twoWayBtn.disabled = false;
      twoWayBtn.innerHTML = `<i class="bi bi-arrow-repeat"></i> 雙向全量同步`;
    }
  }
};

// ==========================================
// 9. 批量管理 (Batch Management) 核心邏輯
// ==========================================

// 開/關批量管理模式。forceState 不給就是反向切換；退出時清空已勾選項目。
// 所有選取的書籤 id 存在 state.selectedBookmarkIds（Set，不會重複）。
window.toggleBatchMode = function (forceState) {
  state.isBatchMode =
    forceState !== undefined ? forceState : !state.isBatchMode;

  if (!state.isBatchMode) {
    state.selectedBookmarkIds.clear();
  }

  updateBatchUI();

  // 切換模式只需重畫一次 (加/移除勾選框)，不重播整排卡片的進場動畫，避免整片閃爍
  renderBookmarks(true);

  // 進入批量模式時讓勾選框輕巧地彈入
  const batchMarks = document.querySelectorAll("#bookmarkContainer .bookmark-batch-checkbox, #bookmarkContainer .shelf-book-check");
  if (state.isBatchMode && typeof gsap !== "undefined" && batchMarks.length) {
    gsap.fromTo(
      batchMarks,
      { scale: 0.8, opacity: 0 },
      { scale: 1, opacity: 1, duration: 0.2, stagger: 0.01, ease: "power2.out", clearProps: "transform,opacity" },
    );
  }

  if (state.isBatchMode) {
    showToast(
      "已進入批量管理模式，點擊卡片即可勾選項目！",
      "bi-check2-square text-primary",
    );
  }
};

// 依目前是否為批量模式，更新工具列的顯示/隱藏、按鈕樣式與「已選幾個」的數字
window.updateBatchUI = function () {
  const bar = document.getElementById("batchActionBar");
  const btn = document.getElementById("batchModeBtn");
  const btnText = document.getElementById("batchBtnText");
  const countBadge = document.getElementById("batchCountBadge");

  if (state.isBatchMode) {
    if (bar) bar.classList.remove("d-none");

    if (btn) {
      btn.className =
        "btn btn-sm btn-primary rounded-pill d-flex align-items-center gap-1 px-3 shadow-sm";
    }

    if (btnText) btnText.textContent = "退出批量";

    if (countBadge) countBadge.textContent = state.selectedBookmarkIds.size;
  } else {
    if (bar) bar.classList.add("d-none");

    if (btn) {
      btn.className =
        "btn btn-sm btn-outline-primary rounded-pill d-flex align-items-center gap-1 px-3";
    }

    if (btnText) btnText.textContent = "批量管理";
  }
};

// 勾選/取消勾選單一書籤。explicitChecked 有給就照它設定（來自 checkbox），沒給就反轉。
window.toggleSelectBookmark = function (id, explicitChecked) {
  if (!state.isBatchMode) return;

  if (explicitChecked !== undefined) {
    if (explicitChecked) state.selectedBookmarkIds.add(id);
    else state.selectedBookmarkIds.delete(id);
  } else {
    if (state.selectedBookmarkIds.has(id)) {
      state.selectedBookmarkIds.delete(id);
    } else {
      state.selectedBookmarkIds.add(id);
    }
  }

  updateBatchUI();

  // 只更新被點的那張卡 (原本整排重畫 + 重播進場動畫 → 每點一下全部閃一次)
  syncCardSelection(id);
};

// 就地同步單張卡片的勾選外觀；找不到卡片 (不在目前篩選畫面) 則不動
function syncCardSelection(id) {
  const book = document.querySelector(`#bookmarkContainer .shelf-book[data-id="${CSS.escape(id)}"]`);
  if (book) {
    const on = state.selectedBookmarkIds.has(id);
    book.classList.toggle("is-selected", on);
    book.setAttribute("aria-pressed", on ? "true" : "false");
    return;
  }
  const checkbox = document.getElementById("check_" + id);
  const card = checkbox && checkbox.closest(".bookmark-card");
  if (!card) return;
  const selected = state.selectedBookmarkIds.has(id);
  checkbox.checked = selected;
  card.classList.toggle("batch-selected", selected);
}

// 全選/全不選：只針對「目前篩選後看得到的」書籤，不會選到被篩掉的
window.batchSelectAll = function (selectAll = true) {
  const currentItems = getFilteredAndSortedBookmarks();

  if (selectAll) {
    currentItems.forEach((b) => state.selectedBookmarkIds.add(b.id));
  } else {
    state.selectedBookmarkIds.clear();
  }

  updateBatchUI();

  currentItems.forEach((b) => syncCardSelection(b.id));
};

// 批量改分類：把選取的書籤全部改成 newCategory（必須是合法分類），然後存檔重畫
window.batchChangeCategory = function (newCategory) {
  if (state.selectedBookmarkIds.size === 0) {
    showToast(
      "請先勾選欲修改的書籤項目！",
      "bi-exclamation-circle text-warning",
    );

    return;
  }

  if (!BOOKMARK_CATEGORIES.includes(newCategory)) return;
  let count = 0;

  state.bookmarks.forEach((b) => {
    if (state.selectedBookmarkIds.has(b.id)) {
      b.category = newCategory;

      count++;
    }
  });

  saveToStorage();

  updateUI();

  updateBatchUI();

  showToast(
    `🎉 成功將 ${count} 個項目變更為「${BOOKMARK_CATEGORY_META[newCategory].label}」！`,
    "bi-check-circle-fill text-success",
  );
};

// 開啟「批量加標籤」視窗（沒有選任何項目時先提醒）
window.openBatchTagsModal = function () {
  if (state.selectedBookmarkIds.size === 0) {
    showToast(
      "請先勾選欲新增標籤的書籤！",
      "bi-exclamation-circle text-warning",
    );

    return;
  }

  const countSpan = document.getElementById("batchTagCountText");

  if (countSpan) countSpan.textContent = state.selectedBookmarkIds.size;
  const input = document.getElementById("batchNewTagInput");

  if (input) input.value = "";
  const modalEl = document.getElementById("batchTagsModal");

  if (modalEl) {
    const modal = new bootstrap.Modal(modalEl);

    modal.show();
  }
};

// 把輸入的標籤追加到所有選取的書籤（已有的標籤不重複加）
window.applyBatchTags = function () {
  const input = document.getElementById("batchNewTagInput");
  const rawVal = input ? input.value.trim() : "";

  if (!rawVal) {
    showToast("請輸入要新增的標籤名稱！", "bi-exclamation-circle text-warning");

    return;
  }

  // 用半形逗號、全形逗號或空白切開，支援一次輸入多個標籤；再濾掉空字串
  const tagsToAdd = rawVal.split(/[,，\s]+/).filter((t) => t.trim() !== "");

  if (tagsToAdd.length === 0) return;
  let count = 0;

  state.bookmarks.forEach((b) => {
    if (state.selectedBookmarkIds.has(b.id)) {
      if (!Array.isArray(b.tags)) b.tags = [];

      tagsToAdd.forEach((t) => {
        if (!b.tags.includes(t)) b.tags.push(t);
      });

      count++;
    }
  });

  saveToStorage();

  updateUI();

  updateBatchUI();
  const modalEl = document.getElementById("batchTagsModal");

  if (modalEl) {
    const modal = bootstrap.Modal.getInstance(modalEl);

    if (modal) modal.hide();
  }

  showToast(
    `🏷️ 成功為 ${count} 個書籤追加標籤：${tagsToAdd.join(", ")}！`,
    "bi-tags-fill text-success",
  );
};

// 批量切換置頂：每個選取項目各自反轉 pinned（原本置頂的變不置頂，反之亦然）
window.batchTogglePin = function () {
  if (state.selectedBookmarkIds.size === 0) {
    showToast("請先勾選項目！", "bi-exclamation-circle text-warning");

    return;
  }

  let count = 0;

  state.bookmarks.forEach((b) => {
    if (state.selectedBookmarkIds.has(b.id)) {
      b.pinned = !b.pinned;

      count++;
    }
  });

  saveToStorage();

  updateUI();

  updateBatchUI();

  showToast(
    `📌 已批量切換 ${count} 個項目的置頂狀態！`,
    "bi-pin-angle-fill text-primary",
  );
};

// 批量刪除：先 confirm 確認，再用 filter 保留「沒被選到」的書籤，並立即同步到伺服器。
window.batchDeleteBookmarks = function () {
  const count = state.selectedBookmarkIds.size;

  if (count === 0) {
    showToast("請先勾選欲刪除的書籤！", "bi-exclamation-circle text-warning");

    return;
  }

  if (
    !confirm(`⚠️ 確定要批量刪除選取的 ${count} 個書籤收藏嗎？此操作無法還原！`)
  ) {
    return;
  }

  // 這個旗標告訴「跨裝置同步」邏輯：本機正在修改資料，先別把伺服器舊資料合併回來
  _isLocalMutationActive = true;

  state.bookmarks = state.bookmarks.filter(
    (b) => !state.selectedBookmarkIds.has(b.id),
  );
  state.selectedBookmarkIds.clear();

  saveToStorage(true); // 立即同步至伺服器

  updateUI();

  updateBatchUI();

  showToast(
    `🗑️ 已成功批量刪除 ${count} 個書籤！`,
    "bi-trash3-fill text-danger",
  );

  // 設定 1.5 秒冷卻，避免 confirm 彈窗關閉觸發 window.focus 時誤將已被刪除的書籤重新合併
  setTimeout(() => {
    _isLocalMutationActive = false;
  }, 1500);
};

// ==========================================
// 8. KazumiRules 前端即時搜尋與播放
// ==========================================

/**
 * 在 ACG 頁面用「Kazumi 規則」搜尋動漫。
 * @param {string|null} keyword 有給就用它搜；沒給就讀搜尋框的內容
 * 流程：呼叫本站後端 /api/kazumi/rule-search（後端去爬各家動漫站，前端不能直接跨網站爬，
 * 會被瀏覽器的 CORS 擋住），拿到結果後畫成卡片。標題一律 escapeHtml 防 XSS。
 * 每張卡片的「在線觀看全集」按鈕會呼叫 watchKazumiFromElement -> watchKazumiAnime。
 */
window.searchKazumiAnime = async function (keyword = null) {
  const input = document.getElementById("kazumiSearchInput");
  const q = (keyword !== null ? keyword : input ? input.value : "").trim();

  if (!q) {
    showToast("請輸入欲搜尋的動漫片名！", "bi-exclamation-circle text-warning");

    return;
  }

  if (input) input.value = q;
  const sourceSelect = document.getElementById("kazumiSourceSelect");
  const source = sourceSelect ? sourceSelect.value : "AGE";
  const loading = document.getElementById("kazumiSearchLoading");
  const grid = document.getElementById("kazumiResultsGrid");

  if (!grid) return;

  if (loading) loading.classList.remove("d-none");
  grid.innerHTML = "";

  try {
    const res = await fetch(
      `/api/kazumi/rule-search?q=${encodeURIComponent(q)}&source=${source}`,
    );
    const data = await res.json();

    if (loading) loading.classList.add("d-none");

    if (
      data.success &&
      Array.isArray(data.results) &&
      data.results.length > 0
    ) {
      data.results.forEach((item) => {
        const col = document.createElement("div");
        col.className = "col";

        const cover =
          item.cover ||
          "https://images.unsplash.com/photo-1578632767115-351597cf2477?auto=format&fit=crop&w=600&q=80";

        col.innerHTML = `
                    <div class="card bgm-anime-card shadow-sm h-100">
                        <div class="bgm-anime-cover-box">
                            <img src="${escapeHtml(cover)}" class="bgm-anime-cover-img" alt="${escapeHtml(item.title)}" loading="lazy" referrerpolicy="no-referrer" data-fallback-src="https://images.unsplash.com/photo-1578632767115-351597cf2477?auto=format&fit=crop&w=600&q=80">
                            <div class="bgm-rating-badge bg-danger text-white border-0">${data.source} 源</div>
                        </div>
                        <div class="p-2 d-flex flex-column flex-grow-1">
                            <h6 class="small fw-bold text-truncate mb-2" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</h6>
                            <div class="mt-auto">
                                <button class="btn btn-danger btn-xs w-100 d-flex align-items-center justify-content-center gap-1" data-title="${escapeHtml(item.title)}" data-url="${escapeHtml(item.detailUrl)}" data-source="${escapeHtml(data.source)}" data-on-click="watchKazumiFromElement" data-args='["$el"]'>
                                    <i class="bi bi-play-circle-fill"></i> 在線觀看全集
                                </button>
                            </div>
                        </div>
                    </div>
                `;

        grid.appendChild(col);
      });

      showToast(
        `已透過 ${data.source} 規則搜獲 ${data.results.length} 部「${q}」系列番劇！`,
        "bi-check-circle-fill text-success",
      );
    } else {
      grid.innerHTML = `
                <div class="col-12 text-center py-4 text-muted">
                    <i class="bi bi-search fs-3 d-block mb-2"></i>
                    <span>未搜到「${escapeHtml(q)}」相關番劇，可嘗試切換備用規則源。</span>
                </div>
            `;
    }
  } catch (e) {
    if (loading) loading.classList.add("d-none");
    grid.innerHTML = `<div class="col-12 text-danger text-center py-3">搜尋失敗：${e.message}</div>`;
  }
};

// 點擊「在線觀看全集」：先打開播放 Modal（先隱藏原生 video、清空 iframe），
// 再向後端 /api/kazumi/rule-episodes 取得這部番的集數清單，畫出集數按鈕並自動播放第 1 集。
// title 片名、detailUrl 作品詳情頁網址、source 規則來源（預設 AGE）。
window.watchKazumiAnime = async function (title, detailUrl, source = "AGE") {
  showToast(`正在解析《${title}》選集清單...`, "bi-hourglass-split text-info");

  // 1. 打開 Modal
  document.getElementById("animePlayerTitle").textContent =
    `【Kazumi 在線】${title}`;
  const video = document.getElementById("kazumiVideoPlayer");
  const iframe = document.getElementById("kazumiIframePlayer");
  const iframeWrapper = document.getElementById("kazumiIframeWrapper");

  video.pause();
  video.controls = false;

  video.removeAttribute("controls");
  video.style.display = "none";

  if (iframeWrapper) iframeWrapper.style.display = "block";
  iframe.style.display = "block";
  iframe.src = "";

  const modal = new bootstrap.Modal(
    document.getElementById("animePlayerModal"),
  );

  modal.show();

  setTimeout(() => {
    if (typeof window.applyKazumiVolume === "function")
      window.applyKazumiVolume(false);
  }, 100);

  // 2. 請求後端解析劇集
  try {
    const epRes = await fetch(
      `/api/kazumi/rule-episodes?detailUrl=${encodeURIComponent(detailUrl)}&source=${source}`,
    );
    const epData = await epRes.json();

    if (
      epData.success &&
      Array.isArray(epData.episodes) &&
      epData.episodes.length > 0
    ) {
      renderKazumiRuleEpisodes(title, epData.episodes, source);

      // 自動開播第 1 集
      playKazumiRuleEpisode(
        epData.episodes[0].playUrl,
        epData.episodes[0].title,
        source,
      );
    } else {
      showToast(
        "此動畫暫無可用選集或被站方隱藏",
        "bi-exclamation-triangle text-warning",
      );
    }
  } catch (e) {
    showToast("解析劇集失敗：" + e.message, "bi-x-circle text-danger");
  }
};

// 在播放視窗的集數區畫出每一集的按鈕；第一集預設為選中（藍色）。
// 點某集時：切換按鈕的選中樣式、更新視窗標題、呼叫 playKazumiRuleEpisode 播放。
function renderKazumiRuleEpisodes(animeTitle, episodes, source) {
  window.currentKazumiAnimeTitle = animeTitle;
  const modalTitle = document.getElementById("animePlayerTitle");

  if (modalTitle && episodes.length > 0)
    modalTitle.textContent = `${animeTitle} - ${episodes[0].title}`;
  const container = document.querySelector(".episode-list-container");

  if (!container) return;
  container.innerHTML = "";

  episodes.forEach((ep, idx) => {
    const btn = document.createElement("button");
    btn.className = `btn btn-sm ${idx === 0 ? "btn-primary active" : "btn-outline-secondary"} ep-btn text-truncate text-start`;
    btn.style.maxWidth = "100%";
    btn.title = ep.title;
    btn.innerHTML = `<i class="bi bi-play-fill"></i> ${escapeHtml(ep.title)}`;

    btn.onclick = () => {
      document.querySelectorAll(".ep-btn").forEach((b) => {
        b.classList.remove("btn-primary", "active");

        b.classList.add("btn-outline-secondary");
      });

      btn.classList.remove("btn-outline-secondary");

      btn.classList.add("btn-primary", "active");

      if (modalTitle) modalTitle.textContent = `${animeTitle} - ${ep.title}`;

      playKazumiRuleEpisode(ep.playUrl, ep.title, source);
    };

    container.appendChild(btn);
  });
}

/**
 * 播放指定的一集。向後端 /api/kazumi/rule-play 把「集數頁網址」換成真正可播的網址。
 * 兩種播放方式：
 *  1. 直接串流（.mp4 / .m3u8）：用原生 <video>；.m3u8 是 HLS 格式，
 *     瀏覽器多半不能直接播，所以用 hls.js 函式庫（Safari 則原生支援）。
 *  2. 其他網址：用 <iframe> 嵌入第三方播放器。
 * 播放後會用集數數字去抓彈幕（startDanmakuStream）。
 */
async function playKazumiRuleEpisode(playUrl, epTitle, source) {
  showToast(`正在載入 ${epTitle}...`, "bi-play-circle-fill text-danger");

  try {
    const res = await fetch(
      `/api/kazumi/rule-play?playUrl=${encodeURIComponent(playUrl)}&source=${source}`,
    );
    const data = await res.json();

    if (data.success && data.playerUrl) {
      window.currentKazumiPlayingUrl = data.playerUrl;

      // 檢查是否為直接串流 (.mp4, .m3u8, 或後端標記 isDirectStream)
      // 正規表示式：網址以 .mp4 或 .m3u8 結尾（後面可接 ?參數）就視為直接串流
      const isDirect =
        data.isDirectStream || /\.(mp4|m3u8)(\?.*)?$/i.test(data.playerUrl);
      const video = document.getElementById("kazumiVideoPlayer");
      const iframe = document.getElementById("kazumiIframePlayer");
      const iframeWrapper = document.getElementById("kazumiIframeWrapper");
      const fallbackCard = document.getElementById("kazumiBlockedFallback");

      if (fallbackCard) fallbackCard.style.display = "none";

      if (isDirect) {
        // 原生播放器模式：支援原生音量調控、全螢幕面板無縫互動
        if (iframeWrapper) iframeWrapper.style.display = "none";

        if (iframe) {
          iframe.src = "";
          iframe.style.display = "none";
        }

        if (video) {
          video.style.display = "block";
          video.controls = false;

          video.removeAttribute("controls");

          if (data.playerUrl.includes(".m3u8")) {
            if (window.Hls && Hls.isSupported()) {
              if (window.kazumiHlsInstance) {
                window.kazumiHlsInstance.destroy();
                window.kazumiHlsInstance = null;
              }

              const hls = new Hls(KAZUMI_HLS_CONFIG);

              hls.loadSource(data.playerUrl);

              hls.attachMedia(video);
              window.kazumiHlsInstance = hls;

              hls.on(Hls.Events.MANIFEST_PARSED, () => {
                video.play().catch(() => {});
              });
            } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
              if (window.kazumiHlsInstance) {
                window.kazumiHlsInstance.destroy();
                window.kazumiHlsInstance = null;
              }

              video.src = data.playerUrl;
              video.currentTime = 0;

              video.play().catch(() => {});
            } else {
              video.src = data.playerUrl;
              video.currentTime = 0;

              video.play().catch(() => {});
            }
          } else {
            if (window.kazumiHlsInstance) {
              window.kazumiHlsInstance.destroy();
              window.kazumiHlsInstance = null;
            }

            video.src = data.playerUrl;
            video.currentTime = 0;

            video.play().catch(() => {});
          }
        }

        showToast(
          `已載入 ${epTitle}，原生高畫質串流開播！`,
          "bi-check-circle-fill text-success",
        );
      } else {
        // iframe 模式
        if (window.kazumiHlsInstance) {
          window.kazumiHlsInstance.destroy();
          window.kazumiHlsInstance = null;
        }

        if (video) {
          video.pause();
          video.style.display = "none";
        }

        if (iframeWrapper) {
          iframeWrapper.style.display = "block";

          if (data.playerUrl && data.playerUrl.includes("bilibili")) {
            iframeWrapper.classList.add("is-bilibili");
          } else {
            iframeWrapper.classList.remove("is-bilibili");
          }
        }

        if (iframe) {
          iframe.style.display = "block";
          iframe.src = data.playerUrl;
        }

        showToast(
          `已載入 ${epTitle}，即刻開播！`,
          "bi-check-circle-fill text-success",
        );

        if (
          data.playerUrl.includes("lmm85.com") &&
          !data.playerUrl.includes("dp.no3acg.com")
        ) {
          showToast(
            "💡 此集來源因站方安全保護無法內嵌，請點擊【新分頁播放】即可開播！",
            "bi-info-circle-fill text-warning",
          );
        }
      }

      setTimeout(() => {
        if (typeof window.applyKazumiVolume === "function")
          window.applyKazumiVolume(false);
      }, 100);

      // 啟動彈幕流：從集數標題（如「第12集」）抓第一串數字當集數編號，抓不到就當第 1 集
      const epMatch = (epTitle || "").match(/\d+/);
      const epNo = epMatch ? parseInt(epMatch[0], 10) : 1;

      const cleanAnime =
        (window.currentKazumiAnimeTitle || "").split("-")[0].trim() || "動漫";

      startDanmakuStream(cleanAnime, null, epNo);
    } else {
      showToast("此集暫無播放器資源", "bi-exclamation-triangle text-warning");
    }
  } catch (e) {
    showToast("載入播放器失敗", "bi-x-circle text-danger");
  }
}

// 另開新分頁播放 (完美解決第三方播放器 X-Frame-Options SAMEORIGIN / Cloudflare 防護阻擋內嵌問題)
window.openCurrentInNewTab = function () {
  const iframe = document.getElementById("kazumiIframePlayer");
  const video = document.getElementById("kazumiVideoPlayer");

  const url =
    window.currentKazumiPlayingUrl ||
    (iframe && iframe.src) ||
    (video && video.src);

  if (!url || url === "about:blank" || url.endsWith("/")) {
    showToast(
      "目前尚無可播放的外部網址",
      "bi-exclamation-triangle text-warning",
    );

    return;
  }

  window.open(url, "_blank", "noopener,noreferrer");

  showToast("已在新分頁開啟播放頁面！", "bi-box-arrow-up-right text-info");
};

// 若在 ACG 頁面，綁定 Enter 鍵快速搜尋 (保持初始乾淨空白待命)
document.addEventListener("DOMContentLoaded", () => {
  const searchInput = document.getElementById("kazumiSearchInput");

  if (searchInput) {
    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") searchKazumiAnime();
    });
  }
});

// 自動預填 Bangumi 個人令牌與帳號以及衝突優先權
// （每次同步視窗要顯示前 show.bs.modal 事件觸發，把已存的設定填回輸入框、清掉舊提示）
document.addEventListener("DOMContentLoaded", () => {
  const bgmModal = document.getElementById("bangumiSyncModal");

  if (bgmModal) {
    bgmModal.addEventListener("show.bs.modal", () => {
      const tokenInput = document.getElementById("bgmTokenInput");

      if (tokenInput) {
        const tk = window.getBangumiToken ? window.getBangumiToken() : "";
        tokenInput.value = tk === BGM_SERVER_TOKEN ? "" : tk;
        tokenInput.placeholder = tk === BGM_SERVER_TOKEN
          ? `已加密存在伺服器（末四碼 ${sessionStorage.getItem("bangumi_server_last4") || "****"}），要更換再貼新的`
          : "貼上 Bangumi Access Token (可選)";
      }

      const priority = window.getBgmPriority
        ? window.getBgmPriority()
        : "bangumi";
      const priorityBangumiRadio = document.getElementById("priorityBangumi");
      const priorityLocalRadio = document.getElementById("priorityLocal");

      if (priority === "local" && priorityLocalRadio) {
        priorityLocalRadio.checked = true;
      } else if (priorityBangumiRadio) {
        priorityBangumiRadio.checked = true;
      }

      const statusBox = document.getElementById("bgmTokenStatus");

      if (statusBox) statusBox.classList.add("d-none");
      const alertBox = document.getElementById("bgmSyncResultAlert");

      if (alertBox) alertBox.classList.add("d-none");
    });
  }
});

// 初始化小說閱讀器自訂字體顏色與書源狀態：頁面載入完成後，載入彈幕設定、
// 還原小說書源下拉選單，並把 sessionStorage 記住的自訂字色重新套用到閱讀器。
document.addEventListener("DOMContentLoaded", () => {
  try {
    loadDanmakuSettings();

    applyDanmakuConfigToCSS();

    updateNovelSourcePills();
    const novelSourceSelect = document.getElementById("novelSourceSelect");

    if (novelSourceSelect) {
      novelSourceSelect.value = currentNovelSource;
    }
  } catch (e) {}

  try {
    const savedColor = sessionStorage.getItem("novel_text_color");

    if (savedColor) {
      novelState.customTextColor = savedColor;
      const picker = document.getElementById("novelCustomColorPicker");

      if (picker) picker.value = savedColor;
      const container = document.getElementById("novelContentContainer");

      if (container) {
        container.style.setProperty("--novel-custom-text-color", savedColor);

        container.classList.add("novel-custom-color");
      }
    }
  } catch (e) {}
});

// ==========================================
// C. 歷史紀錄、Bangumi 狀態辨識/同步與書籤匯入
// ==========================================

// 判斷一筆書籤是不是「書籍類」(漫畫/小說) 而不是動畫。
// 優先看 Bangumi 匯入時記的 bangumiSubjectType；沒有的話再看分類與標籤文字猜。
function isMangaItem(item) {
  if (!item) return false;

  // Bangumi 匯入時記錄的 subject_type：1 = 書籍 (漫畫/小說)、2 = 動畫
  const st = parseInt(item.bangumiSubjectType, 10);
  if (st === 1) return true;
  if (st === 2) return false;

  return (
    item.category === "manga" ||
    item.category === "novel" ||
    item.category === "resource" ||
    (Array.isArray(item.tags) &&
      item.tags.some(
        (t) =>
          typeof t === "string" &&
          (t.includes("漫畫") ||
            t.includes("条漫") ||
            t.includes("Tachimanga") ||
            t.includes("小說") ||
            t.includes("書籍")),
      ))
  );
}

// 取得卡片上要顯示的「觀看狀態」文字（想看/在看/看過…）。
// 依序嘗試：書籤欄位 -> 標籤 -> 快取，都沒有就顯示「標記狀態」。
window.getBookmarkWatchStatusLabel = function (item) {
  if (!item) return "狀態";
  const isManga = isMangaItem(item);

  // 1. 優先檢查 bangumiStatus 數值 (1 想看, 2 看過, 3 在看, 4 擱置, 5 拋棄)
  const fromField = bgmStatusLabel(item.bangumiStatus, isManga);
  if (fromField) return fromField;

  // 2. 檢查 tags 標籤陣列 (支援複合標籤如「在看/在讀」、「#已看」等)
  const fromTags = bgmStatusLabel(bgmStatusFromTags(item.tags), isManga);
  if (fromTags) return fromTags;

  // 3. 檢查快取 (以 subject ID 或「類型 + 完整標題」為鍵，避免不同季/同名動畫漫畫混用)
  const cache = window.bangumiSubjectStatusCache || {};
  const cached =
    (item.bangumiSubjectId && cache[bgmSubjectCacheKey(item.bangumiSubjectId)]) ||
    (item.title && cache[bgmTitleCacheKey(item.title, isManga ? 1 : 2)]);

  if (cached && cached.type > 0) {
    const fromCache = bgmStatusLabel(cached.type, isManga);
    if (fromCache) return fromCache;
  }

  return "標記狀態";
};

/**
 * 使用者在卡片上改「觀看狀態」（想看/在看/看過…）。
 * @param {string} bookmarkId 書籤 id
 * @param {number} newType Bangumi 狀態代碼 1 想看 / 2 看過 / 3 在看 / 4 擱置 / 5 拋棄
 * 先改本地（標籤 + bangumiStatus），再如果有綁 Token 就回寫 Bangumi 官方帳號。
 * 沒有作品 ID 時會先用標題去搜尋（fetchBangumiSubjectStatus）。
 */
window.updateCardWatchStatus = async function (bookmarkId, newType) {
  const item = state.bookmarks.find((b) => b.id === bookmarkId);

  if (!item) return;
  const isManga = isMangaItem(item);

  const typeLabel = bgmStatusLabel(newType, isManga);
  if (!typeLabel) return;

  if (!Array.isArray(item.tags)) item.tags = [];

  item.tags = stripWatchStatusTags(item.tags);

  item.tags.push(typeLabel);
  item.bangumiStatus = newType;

  saveBookmarksLocally();

  renderBookmarks();

  showToast(
    `已將《${item.title}》標記為「${typeLabel}」`,
    "bi-bookmark-check-fill text-info",
  );

  // 同步回寫 Bangumi
  const token = window.getBangumiToken ? window.getBangumiToken() : "";

  if (token) {
    let subjectId = null;

    if (item.url && /bgm\.tv\/subject\/(\d+)/.test(item.url)) {
      subjectId = item.url.match(/bgm\.tv\/subject\/(\d+)/)[1];
    } else if (item.bangumiSubjectId) {
      subjectId = item.bangumiSubjectId;
    } else {
      const statusInfo = await window.fetchBangumiSubjectStatus(
        item.title,
        isManga ? 1 : 2,
      );

      if (statusInfo && statusInfo.subjectId) {
        subjectId = statusInfo.subjectId;
        item.bangumiSubjectId = subjectId;

        saveBookmarksLocally();
      }
    }

    if (subjectId) {
      await window.syncStatusToBangumi(subjectId, newType, null, null, isManga);
    } else {
      showToast(
        "已更新本地標記（未找到對應 Bangumi 作品 ID）",
        "bi-info-circle text-muted",
      );
    }
  } else {
    showToast(
      "提示：綁定 Bangumi Token 可自動回寫官方收藏狀態！",
      "bi-key text-warning",
    );
  }
};

// 搜尋結果加入圖書館（以標題判斷是否已收藏過，避免重複加入）
window.addAnimeSearchResultToLibrary = function (title, cover, url) {
  if (!title) return;

  const newBookmark = {
    id: genId("bm"),
    title: title.trim(),
    url:
      url || `https://bgm.tv/subject_search/${encodeURIComponent(title)}?cat=2`,
    cover:
      cover ||
      "https://images.unsplash.com/photo-1578632767115-351597cf2477?auto=format&fit=crop&w=700&q=80",
    category: "anime",
    tags: ["動畫", "動漫劇院", "Kazumi播放"],
    desc: `從動漫來源庫收藏之作品《${title.trim()}》`,
    pinned: false,
    clicks: 0,
    createdAt: new Date().toISOString(),
  };

  const exists = state.bookmarks.some((b) => b.title === newBookmark.title);

  if (exists) {
    showToast(
      `《${title}》已在您的圖書館收藏中！`,
      "bi-bookmark-check-fill text-warning",
    );

    return;
  }

  state.bookmarks.unshift(newBookmark);

  saveBookmarksLocally();

  renderBookmarks();

  renderCategoryTabs();

  showToast(
    `🎉 已成功將《${title}》收藏至個人圖書館！`,
    "bi-bookmark-plus-fill text-success",
  );
};

// Bangumi 狀態辨識與快速修改快取
window.bangumiSubjectStatusCache = window.bangumiSubjectStatusCache || {};

// 清理標題以利搜尋：把【】[]（）《》等括號內容，以及「第2季、S2、1080p、劇場版」這類
// 季數/畫質標記用正規表示式拿掉，只留作品本名，這樣 Bangumi 才搜得到。
function cleanBangumiQueryTitle(rawTitle) {
  if (!rawTitle) return "";
  let t = String(rawTitle).trim();

  // 移除常見的包裝括號與前綴後綴標記
  t = t.replace(
    /【.*?】|\[.*?\]|（.*?）|\(.*?\)|〔.*?〕|〈.*?〉|《.*?》|「.*?」|『.*?』/g,
    " ",
  );

  // 移除季數、話數、分P、畫質標記
  t = t.replace(
    /(第[0-9一二三四五六七八九十百]+[季期部話集]|Season\s*\d+|S\d+|Part\s*\d+|P\d+|TV(動畫|版)?|劇場版|特別篇|OVA|OAD|全\d+[集話]|\d+話全|\d+集全|1080[pP]|720[pP]|4[kK]|BDRip|BD)/gi,
    " ",
  );
  t = t.replace(/\s+/g, " ").trim();
  return t;
}

// 標題正規化：只去除空白與標點、統一大小寫；保留季數/篇章等資訊，避免不同季別被視為同一作品
function bgmNormTitle(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[\s　·・:：;；!！?？。.,，、~～\-_'"‘’“”「」『』()（）\[\]【】<>《》〈〉♪☆★♥♡]/g, "");
}
// 快取鍵：以「條目類型 (1 書籍 / 2 動畫) + 完整標題」或 subject ID 區分，避免同名動畫與漫畫/小說互相覆蓋
function bgmTitleCacheKey(title, typeId) {
  return `t${parseInt(typeId, 10) === 1 ? 1 : 2}|${bgmNormTitle(title)}`;
}
function bgmSubjectCacheKey(subjectId) {
  return `id|${subjectId}`;
}
// 含季數/篇章標記的標題不可退回「去除季數後」的模糊搜尋，否則會對到第一季等其他條目
const BGM_SEASON_RE =
  /第[0-9一二三四五六七八九十百]+[季期部]|Season\s*\d+|\bS\d+\b|Part\s*\d+|劇場版|剧场版|特別篇|OVA|OAD/i;

/**
 * 用作品標題查出它在 Bangumi 的條目 ID 與使用者的收藏狀態。
 * @param {string} title 作品標題
 * @param {number} typeId 1 = 書籍、2 = 動畫
 * @returns {Promise<{subjectId, type, title}|null>} type 為收藏狀態 (0 = 未收藏)；查不到回傳 null
 * 步驟：先查快取 -> 看本地書籤是否已綁定 ID -> 否則呼叫後端 /api/bangumi/search 搜尋
 *   (優先完全比對標題) -> 有 Token 就再問 /api/bangumi/collection 取得狀態。
 * 結果存進 window.bangumiSubjectStatusCache，避免重複發 API。
 */
window.fetchBangumiSubjectStatus = async function (title, typeId = 2) {
  const rawTitle = String(title || "").trim();
  if (!rawTitle) return null;

  const isBook = parseInt(typeId, 10) === 1;
  const subjectType = isBook ? 1 : 2;
  const cache = window.bangumiSubjectStatusCache;
  const titleKey = bgmTitleCacheKey(rawTitle, subjectType);

  if (cache[titleKey]) return cache[titleKey];

  const token = window.getBangumiToken ? window.getBangumiToken() : "";
  const norm = bgmNormTitle(rawTitle) || rawTitle;

  // 檢查本地書籤庫：只接受「完整標題相同」且「同為動畫 / 同為書籍」的書籤
  let knownSubjectId = null;
  let localColType = 0;

  const existingBm = (state.bookmarks || []).find(
    (b) =>
      b &&
      b.title &&
      (bgmNormTitle(b.title) || b.title.trim()) === norm &&
      isMangaItem(b) === isBook,
  );

  if (existingBm) {
    knownSubjectId = bgmBoundSubjectId(existingBm) || null;

    localColType =
      parseInt(existingBm.bangumiStatus, 10) ||
      bgmStatusFromTags(existingBm.tags);
    if (!(localColType >= 1 && localColType <= 5)) localColType = 0;
  }

  const searchSubjects = async (q) => {
    const r = await fetch(
      `/api/bangumi/search?q=${encodeURIComponent(q)}&type=${subjectType}${token ? `&token=${encodeURIComponent(token)}` : ""}`,
    );
    const d = await r.json();
    const list =
      d && d.success && d.data && Array.isArray(d.data.data) ? d.data.data : [];
    // 只保留同類型條目 (1 書籍 / 2 動畫)
    return list.filter(
      (s) => s && s.id && (!s.type || parseInt(s.type, 10) === subjectType),
    );
  };
  const exactMatch = (list, n) =>
    list.find(
      (s) =>
        (s.name_cn && bgmNormTitle(s.name_cn) === n) ||
        (s.name && bgmNormTitle(s.name) === n),
    );

  try {
    let subjectId = knownSubjectId;
    let subjectTitle = rawTitle;

    // 若尚未知曉 subjectId，則向後端 Bangumi Search 檢索 (先用完整標題)
    if (!subjectId) {
      let list = await searchSubjects(rawTitle);
      let picked = exactMatch(list, norm) || list[0] || null;

      if (!picked) {
        const cleaned = cleanBangumiQueryTitle(rawTitle);

        if (cleaned && cleaned !== rawTitle && !BGM_SEASON_RE.test(rawTitle)) {
          list = await searchSubjects(cleaned);
          picked = exactMatch(list, bgmNormTitle(cleaned)) || null;
        }
      }

      if (picked) {
        subjectId = String(picked.id);
        subjectTitle = decodeBgmText(picked.name_cn || picked.name || rawTitle);
      }
    }

    if (subjectId) {
      let colType = 0; // 0 = 未收藏
      let remoteKnown = false;

      if (token) {
        try {
          const colRes = await fetch(
            `/api/bangumi/collection?subjectId=${encodeURIComponent(subjectId)}&token=${encodeURIComponent(token)}`,
          );
          const colData = await colRes.json();

          if (
            colData.success &&
            colData.data &&
            typeof colData.data.type !== "undefined"
          ) {
            colType = parseInt(colData.data.type, 10) || 0;
            remoteKnown = true;
          }
        } catch (colErr) {
          console.warn("查詢 Bangumi 收藏狀態失敗:", colErr.message);
        }
      }

      // Bangumi 查詢失敗 / 未綁定 Token，或使用者設定「本地優先」時，採用本地書籤標記
      const preferLocal =
        (window.getBgmPriority ? window.getBgmPriority() : "bangumi") === "local";
      if (localColType > 0 && (!remoteKnown || preferLocal)) {
        colType = localColType;
      }

      const resObj = { subjectId, type: colType, title: subjectTitle };
      cache[titleKey] = resObj;
      cache[bgmSubjectCacheKey(subjectId)] = resObj;

      if (existingBm && !existingBm.bangumiSubjectId) {
        existingBm.bangumiSubjectId = subjectId;

        if (colType > 0 && !existingBm.bangumiStatus) {
          existingBm.bangumiStatus = colType;
        }
      }

      return resObj;
    }
  } catch (e) {
    console.warn("查詢 Bangumi 狀態失敗:", e.message);
  }

  if (localColType > 0) {
    const fallbackObj = {
      subjectId: knownSubjectId,
      type: localColType,
      title: rawTitle,
    };
    cache[titleKey] = fallbackObj;
    return fallbackObj;
  }

  return null;
};

// 查詢並把狀態文字顯示在指定 id 的 DOM 元素上（例如播放器標題旁的「在看」）
window.checkAndRenderBangumiStatus = async function (title, typeId, elementId) {
  const el = document.getElementById(elementId);

  if (!el) return;
  const isManga = parseInt(typeId, 10) === 1;
  const info = await window.fetchBangumiSubjectStatus(title, typeId);

  if (!info) {
    el.textContent = "未標記";
    el.className = "text-white-50";

    return;
  }

  const label = bgmStatusLabel(info.type, isManga);

  if (label) {
    el.textContent = label;
    el.className = bgmStatusClass(info.type);
  } else {
    el.textContent = "未收藏";
    el.className = "text-white-50";
  }
};

// 使用者從播放器等處修改某作品的 Bangumi 收藏狀態：需有 Token，
// 成功回寫後同步更新快取、本地書籤的標籤，以及畫面上指定的狀態元素。
window.applyBangumiStatusChange = async function (
  title,
  statusType,
  isManga = false,
  elementId = null,
) {
  const info = await window.fetchBangumiSubjectStatus(title, isManga ? 1 : 2);

  if (!info || !info.subjectId) {
    showToast(
      "未找到對應的 Bangumi 作品條目！",
      "bi-exclamation-triangle text-warning",
    );

    return;
  }

  const token = window.getBangumiToken ? window.getBangumiToken() : "";

  if (!token) {
    showToast(
      "請在個人設定「同步 Bangumi」中綁定 Access Token，即可啟用雙向回寫！",
      "bi-key text-warning",
    );

    return;
  }

  const success = await window.syncStatusToBangumi(
    info.subjectId,
    statusType,
    null,
    null,
    isManga,
  );

  if (success) {
    info.type = statusType;
    window.bangumiSubjectStatusCache[bgmTitleCacheKey(title, isManga ? 1 : 2)] =
      info;
    window.bangumiSubjectStatusCache[bgmSubjectCacheKey(info.subjectId)] = info;

    // 同步更新本地書籤庫中「同一條目」的狀態標記與卡片
    const typeLabel = bgmStatusLabel(statusType, isManga);
    const norm = bgmNormTitle(title);
    let updatedAnyBookmark = false;

    (state.bookmarks || []).forEach((bm) => {
      if (!bm) return;
      const bound = bgmBoundSubjectId(bm);
      const sameSubject = bound && bound === String(info.subjectId);
      const sameTitleUnbound =
        !bound &&
        bm.title &&
        bgmNormTitle(bm.title) === norm &&
        isMangaItem(bm) === !!isManga;

      if (sameSubject || sameTitleUnbound) {
        bm.bangumiSubjectId = info.subjectId;
        bm.bangumiStatus = statusType;

        if (!Array.isArray(bm.tags)) bm.tags = [];

        bm.tags = stripWatchStatusTags(bm.tags);

        if (typeLabel) bm.tags.push(typeLabel);
        updatedAnyBookmark = true;
      }
    });

    if (updatedAnyBookmark) {
      saveBookmarksLocally();

      renderBookmarks();
    }

    if (elementId) {
      const el = document.getElementById(elementId);

      if (el) {
        el.textContent = typeLabel || "已收藏";
        el.className = bgmStatusClass(statusType);
      }
    }
  }
};

// ==================== 全方位觀看歷史紀錄系統 (支援動漫/YouTube/Bilibili/直連串流) ====================

// 觀看歷史：sessionStorage 只當本分頁快取；登入帳號另存到伺服器 (bookshelf.watchHistory)，
// 重開網頁後由 syncBookshelfFromServer 取回。訪客只留在本分頁（同漫畫紀錄的做法）。
const WATCH_HISTORY_KEY = "web_library_watch_history";
let _watchHistorySyncTimer = null;

// 上一版暫存在 localStorage 的鍵（依帳號分開），只用來把舊紀錄搬到伺服器
function legacyWatchHistoryLocalKey(user) {
  return "web_library_watch_history_" + String(user || "guest").toLowerCase().trim();
}

window.readWatchHistoryStore = function () {
  return sessionStorage.getItem(WATCH_HISTORY_KEY) || "[]";
};

// 寫入觀看歷史：更新本分頁快取與 Vue 畫面；sync 為 true 且有登入時，1.5 秒防抖後送到伺服器
window.writeWatchHistoryStore = function (list, sync = true) {
  list = Array.isArray(list) ? list : [];
  sessionStorage.setItem(WATCH_HISTORY_KEY, JSON.stringify(list));
  if (window._watchHistoryStore) window._watchHistoryStore.list = list;
  if (window.ContinueReading) window.ContinueReading.renderSoon(); // 階段 1：繼續閱讀卡片跟著更新
  if (!sync) return;
  const user = resolveBookshelfUser();
  if (!user) return;
  clearTimeout(_watchHistorySyncTimer);
  _watchHistorySyncTimer = setTimeout(() => {
    fetch("/api/user/bookshelf", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user, watchHistory: list }),
    }).catch((e) => console.warn("[Watch History] 同步至伺服器失敗 (離線屬正常):", e.message));
  }, 1500);
};

// 這張封面是不是「動畫作品海報」：Bangumi 圖床（bgm.tv）或動畫用的「動漫影片」預設圖。
// 影片（Bilibili／YouTube）紀錄的封面若是這種，就是寫入時沿用了上一部動畫的海報（第 40 項）。
function isAnimePosterCover(url) {
  if (!url) return false;
  return /^(?:https?:)?\/\/(?:[\w-]+\.)*bgm\.tv\//i.test(url) ||
    (url.startsWith("data:image/svg") && url.includes("動漫影片"));
}

// 取得「觀看歷史」陣列（來源見上方 readWatchHistoryStore）。
// 讀取時順便做資料清洗（舊格式遷移、補封面、清掉無效的待命紀錄），有修正就寫回去。
// 壞掉的 JSON 會被 try/catch 接住，回傳空陣列。
window.getWatchHistoryList = function () {
  try {
    let list = JSON.parse(window.readWatchHistoryStore());

    if (list.length === 0) {
      // 自動遷移舊版 web_library_anime_history 紀錄
      const oldAnime = JSON.parse(
        sessionStorage.getItem("web_library_anime_history") || "[]",
      );

      if (oldAnime.length > 0) {
        list = oldAnime.map((a) => ({
          id: genId("wh", 4, a.updatedAt || Date.now()),
          title: a.animeTitle,
          epTitle: a.epTitle || "第 1 話",
          playUrl: a.playUrl || "",
          cover: a.cover || "",
          platform: "anime",
          currentTime: a.currentTime || 0,
          duration: a.duration || 0,
          updatedAt: a.updatedAt || Date.now(),
        }));
      }
    }

    // 舊資料自動清洗：如果封面含有明日香照片 (photo-1578632767115)，自動由書籤庫或中性海報替換；並將舊資料中之「視頻」替換為台灣用語「影片」
    let hasFixed = false;

    list.forEach((item) => {
      // 第 40 項：舊版把動畫海報（Bangumi 圖或「動漫影片」預設圖）誤存成 Bilibili／YouTube 影片的封面，讀取時改回該平台的圖
      if (
        (item.platform === "bilibili" || item.platform === "youtube") &&
        isAnimePosterCover(item.cover)
      ) {
        item.cover = "";
      }

      if (!item.cover || item.cover.includes("photo-1578632767115")) {
        const ytId = item.platform === "youtube" && item.playUrl
          ? (item.playUrl.match(/(?:v=|\/embed\/|\/shorts\/|youtu\.be\/)([a-zA-Z0-9_-]{11})/) || [])[1]
          : "";
        item.cover = ytId
          ? `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`
          : window.getFallbackAnimeCover
            ? window.getFallbackAnimeCover(item.title, item.platform)
            : "";
        hasFixed = true;
      } else if (item.platform === "youtube" && item.playUrl) {
        // 正規表示式：從 YouTube 各種網址格式（?v= / embed / shorts / youtu.be）抓 11 碼影片 ID，
        // 用來組出縮圖網址 img.youtube.com/vi/<ID>/hqdefault.jpg
        const ytMatch = item.playUrl.match(
          /(?:v=|\/embed\/|\/shorts\/|youtu\.be\/)([a-zA-Z0-9_-]{11})/,
        );

        if (
          ytMatch &&
          (!item.cover || item.cover.startsWith("data:image/svg"))
        ) {
          item.cover = `https://img.youtube.com/vi/${ytMatch[1]}/hqdefault.jpg`;
          hasFixed = true;
        }
      }

      if (item.epTitle && item.epTitle.includes("視頻")) {
        item.epTitle = item.epTitle.replace(/視頻/g, "影片");
        hasFixed = true;
      }

      if (item.title && item.title.includes("視頻")) {
        item.title = item.title.replace(/視頻/g, "影片");
        hasFixed = true;
      }
    });

    // 自動清洗待命狀態髒資料與無播放來源項目
    const prevCount = list.length;

    list = list.filter(
      (item) =>
        item &&
        item.title &&
        !item.title.includes("待命") &&
        item.title !== "動漫劇院播放器" &&
        item.playUrl &&
        item.playUrl.trim() !== "",
    );

    if (list.length !== prevCount) {
      hasFixed = true;
    }

    if (hasFixed) {
      window.writeWatchHistoryStore(list, false);
    }

    return list;
  } catch (e) {
    return [];
  }
};

// 切換動漫劇院「最近觀看紀錄」懸浮視窗 (Floating Panel)
window.toggleTheaterFloatingHistory = function (forceState) {
  const panel = document.getElementById("theaterFloatingHistoryPanel");

  if (!panel) return;
  const isShown = panel.style.display !== "none";
  const nextState = typeof forceState === "boolean" ? forceState : !isShown;
  panel.style.display = nextState ? "flex" : "none";

  if (nextState) {
    panel.classList.add("flex-column");

    if (typeof window.renderAnimeHistoryStandby === "function") {
      window.renderAnimeHistoryStandby();
    }
  }
};

// 點擊懸浮面板外部自動收合：全頁面監聽 click，點到面板或開關按鈕以外的地方就隱藏
document.addEventListener("click", (e) => {
  const panel = document.getElementById("theaterFloatingHistoryPanel");
  const btn = document.getElementById("theaterHistoryFloatingToggleBtn");

  if (!panel || panel.style.display === "none") return;

  if (panel.contains(e.target) || (btn && btn.contains(e.target))) return;
  panel.style.display = "none";
});

/**
 * 新增/更新一筆觀看歷史（動漫、YouTube、Bilibili 通用）。
 * 參數：片名、封面、集數標題、播放網址、目前秒數、總秒數、平台（不給就依網址判斷）。
 * 規則：待命狀態或沒有網址不記錄；同片名/同網址的舊紀錄先刪除（去重）再放到最前面；
 * 最多保留 30 筆。存完後重畫兩處歷史畫面。
 */
window.saveWatchHistory = function (
  title,
  cover,
  epTitle,
  playUrl,
  currentTime = 0,
  duration = 0,
  platform = "",
) {
  // 嚴格守衛：待命狀態、純空白片名或無播放網址時絕不寫入歷史紀錄
  if (
    !title ||
    title.trim() === "" ||
    title.includes("待命") ||
    title.trim() === "動漫劇院播放器"
  )
    return;

  if (!playUrl || playUrl.trim() === "") return;

  try {
    let history = window.getWatchHistoryList();
    const cleanTitle = title.trim();

    // 智能識別平台來源
    let detectedPlatform = platform;

    if (!detectedPlatform) {
      if (playUrl.includes("youtube") || playUrl.includes("youtu.be")) {
        detectedPlatform = "youtube";
      } else if (playUrl.includes("bilibili")) {
        detectedPlatform = "bilibili";
      } else {
        detectedPlatform = "anime";
      }
    }

    // 封面智能補全（杜絕無關手辦圖，精準抓取官方封面/YouTube縮圖/中性SVG）
    let finalCover = cover;

    if (!finalCover || finalCover.includes("photo-1578632767115")) {
      if (detectedPlatform === "youtube") {
        const ytMatch = playUrl.match(
          /(?:v=|\/embed\/|\/shorts\/|youtu\.be\/)([a-zA-Z0-9_-]{11})/,
        );

        if (ytMatch)
          finalCover = `https://img.youtube.com/vi/${ytMatch[1]}/hqdefault.jpg`;
        else
          finalCover = window.getFallbackAnimeCover
            ? window.getFallbackAnimeCover(cleanTitle, "youtube")
            : "";
      } else if (detectedPlatform === "bilibili") {
        // 第 40 項：不要沿用 kazumiState.cover（那是上一部動畫的海報），先用 Bilibili 預設圖，
        // 等 /api/kazumi/resolve 拿到影片自己的封面（B 站 pic）再換上
        finalCover = window.getFallbackAnimeCover
          ? window.getFallbackAnimeCover(cleanTitle, "bilibili")
          : "";
      } else {
        finalCover =
          kazumiState &&
          kazumiState.cover &&
          !kazumiState.cover.includes("photo-1578632767115")
            ? kazumiState.cover
            : window.getFallbackAnimeCover
              ? window.getFallbackAnimeCover(cleanTitle, "anime")
              : "";
      }
    }

    // 移除同標題或同播放地址之舊紀錄 (去重)
    history = history.filter(
      (h) => h.title !== cleanTitle && h.playUrl !== playUrl,
    );

    const newRecord = {
      id: genId("wh", 4),
      title: cleanTitle,
      cover: finalCover,
      epTitle:
        epTitle || (detectedPlatform === "anime" ? "第 1 話" : "完整影片"),
      playUrl: playUrl || "",
      platform: detectedPlatform,
      currentTime: Math.floor(currentTime || 0),
      duration: Math.floor(duration || 0),
      updatedAt: Date.now(),
    };

    history.unshift(newRecord);

    if (history.length > 30) history = history.slice(0, 30);

    window.writeWatchHistoryStore(history);

    // 觸發雙向 UI 渲染
    window.renderAnimeHistoryStandby();
    window.renderWatchHistoryGrid();
  } catch (e) {
    console.error("儲存觀看歷史失敗:", e);
  }
};

// 向下相容動畫劇院專用歷史調用
window.saveAnimePlayHistory = function (
  animeTitle,
  cover,
  epTitle,
  playUrl,
  currentTime = 0,
  duration = 0,
) {
  window.saveWatchHistory(
    animeTitle,
    cover,
    epTitle,
    playUrl,
    currentTime,
    duration,
    "anime",
  );
};
let lastAnimeThrottleTime = 0;

// 節流：影片播放時 timeupdate 事件一秒觸發好幾次，這裡限制每 4 秒才真的存一次進度
window.throttleSaveAnimeProgress = function (currentTime, duration) {
  const now = Date.now();

  if (now - lastAnimeThrottleTime > 4000) {
    lastAnimeThrottleTime = now;
    window.saveCurrentAnimeProgressNow();
  }
};

// 立刻把目前動漫劇院的播放進度存進歷史（從播放器標題「片名 - 集數」拆出資料）。
// 若是原生 video 取 currentTime；iframe 播放沒辦法讀時間，改用彈幕的虛擬時間。
window.saveCurrentAnimeProgressNow = function () {
  const video = document.getElementById("kazumiVideoPlayer");

  // 先用實際開播的完整片名，搜尋關鍵字 (kazumiState.title) 只當備援
  const animeTitle =
    window.currentKazumiAnimeTitle ||
    kazumiState.title ||
    (document.getElementById("animePlayerTitle")?.textContent || "")
      .split("-")[0]
      ?.trim() ||
    "";

  const epTitle =
    window.currentKazumiEpTitle ||
    (document.getElementById("animePlayerTitle")?.textContent || "")
      .split(" - ")[1]
      ?.trim() ||
    "";
  const playUrl = window.currentKazumiPlayingUrl || "";

  // 嚴格守衛：待命狀態或無播放來源時絕不記錄
  if (
    !playUrl ||
    playUrl.trim() === "" ||
    !animeTitle ||
    animeTitle.includes("待命") ||
    animeTitle === "動漫劇院播放器"
  )
    return;
  let cur = 0;
  let dur = 0;

  if (video && video.style.display !== "none" && !isNaN(video.currentTime)) {
    cur = video.currentTime;
    dur = video.duration || 0;
  } else {
    cur = typeof virtualDanmakuTime === "number" ? virtualDanmakuTime : 0;
    dur = 0;
  }

  const currentCover =
    kazumiState.cover ||
    (window.getFallbackAnimeCover
      ? window.getFallbackAnimeCover(animeTitle, "anime")
      : "");
  window.saveWatchHistory(animeTitle, currentCover, epTitle, playUrl, cur, dur);
};

// 劇院待命畫面中渲染最近觀看摘要 (支援懸浮視窗與抽屜，寬度舒展展示所有紀錄並支援平滑向下滾動)
// 做法：把歷史陣列用 .map() 轉成 HTML 字串再 .join("") 塞進容器的 innerHTML。
// 進度百分比 = 目前秒數 / 總秒數；使用者內容都經過 escapeHtml，避免被注入惡意 HTML。
window.renderAnimeHistoryStandby = function () {
  const box = document.getElementById("animeRecentHistoryBox");

  if (!box) return;

  try {
    const history = window.getWatchHistoryList();

    // 即時同步懸浮按鈕計數徽章
    const fBadge = document.getElementById("theaterFloatingHistoryBadge");

    if (fBadge) fBadge.textContent = history.length;

    if (history.length === 0) {
      box.innerHTML = `
                <div class="card bg-black bg-opacity-70 border border-secondary border-opacity-50 p-4 text-center rounded-3">
                    <i class="bi bi-clock-history fs-3 text-danger opacity-75 mb-2"></i>
                    <div class="text-white-50 small mb-1">暫無最近觀看紀錄</div>
                    <div class="text-secondary wl-fs-072">播放過的動漫、B站或 YouTube 影片將自動記錄於此</div>
                </div>
            `;

      return;
    }

    box.innerHTML = `
            <div class="d-flex flex-column gap-2 overflow-auto pe-1 wl-history-scroll-420">
                ${history
                  .map((item) => {
                    const pct =
                      item.duration > 0 && item.currentTime > 0
                        ? Math.min(
                            100,
                            Math.round(
                              (item.currentTime / item.duration) * 100,
                            ),
                          )
                        : 0;

                    const timeStr =
                      item.currentTime > 0
                        ? `${formatMmSs(item.currentTime)} / ${item.duration > 0 ? formatMmSs(item.duration) : "--:--"}`
                        : "剛開始";

                    let platformBadge =
                      item.platform === "youtube"
                        ? `<span class="badge bg-danger text-nowrap wl-fs-068"><i class="bi bi-youtube me-1"></i>YT</span>`
                        : item.platform === "bilibili"
                          ? `<span class="badge text-nowrap wl-history-bili-badge"><i class="bi bi-tv me-1"></i>B站</span>`
                          : `<span class="badge bg-warning text-dark text-nowrap wl-fs-068"><i class="bi bi-film me-1"></i>動漫</span>`;

                    const defaultImg = window.getFallbackAnimeCover
                      ? window.getFallbackAnimeCover(item.title, item.platform)
                      : "";

                    return `
                        <div class="d-flex align-items-center gap-2 p-2 rounded bg-black bg-opacity-60 border border-secondary border-opacity-40 hover-bg-light transition-all position-relative shadow-sm">
                            <img src="${escapeHtml(item.cover || defaultImg)}" 
                                 class="wl-history-anime-thumb" 
                                 data-fallback-src="${escapeHtml(defaultImg)}"
                                 alt="${escapeHtml(item.title)}">
                            <div class="flex-grow-1 overflow-hidden wl-min-w-0">
                                <div class="d-flex align-items-center gap-1 mb-1">
                                    ${platformBadge}
                                    <div class="fw-semibold text-white small text-truncate" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</div>
                                </div>
                                <div class="d-flex align-items-center justify-content-between text-secondary small wl-fs-075">
                                    <span class="history-ep-title-badge text-truncate me-2 wl-max-w-140" title="${escapeHtml(item.epTitle || "正片")}">${escapeHtml(item.epTitle || "正片")}</span>
                                    <span class="font-monospace text-warning text-nowrap">${pct > 0 ? pct + "%" : timeStr}</span>
                                </div>
                            </div>
                            <div class="d-flex align-items-center gap-1 flex-shrink-0 ms-1">
                                <button class="btn btn-sm btn-danger px-2 text-nowrap rounded-pill py-0 d-flex align-items-center gap-1 wl-history-resume-btn" ${WLActions.attrs("click", "resumeWatchHistoryAndClosePanel", [item.id])} title="繼續播放此進度">
                                    <i class="bi bi-play-fill"></i> 續播
                                </button>
                                <button type="button" class="btn btn-xs btn-outline-secondary border-0 p-1 text-white-50 hover-text-danger" ${WLActions.attrs("click", "deleteWatchHistoryItem", [item.id, "$event"])} title="刪除此紀錄">
                                    <i class="bi bi-x-lg"></i>
                                </button>
                            </div>
                        </div>
                    `;
                  })
                  .join("")}
            </div>
        `;
  } catch (e) {
    console.error("渲染動畫歷史失敗:", e);
  }
};

// 觀看歷史網格改用 Vue 3：兩個網格 (#watchHistoryGrid 動漫專區、#modalWatchHistoryGrid 歷史視窗)
// 各掛一個小 Vue app，共用同一份 Vue.reactive 資料 (window._watchHistoryStore)，
// 紀錄一改 (writeWatchHistoryStore 會更新 store.list)，兩個網格就自動重畫，不用再手動拼 HTML。
const watchHistoryGridComponent = {
  data() {
    return { store: window._watchHistoryStore };
  },
  computed: {
    // 把每筆紀錄算好畫面要用的進度百分比、時間字串、平台標籤
    items() {
      return this.store.list.map((item) => {
        const pct =
          item.duration > 0 && item.currentTime > 0
            ? Math.min(100, Math.round((item.currentTime / item.duration) * 100))
            : 0;
        const timeStr =
          item.currentTime > 0
            ? `${formatMmSs(item.currentTime)} / ${item.duration > 0 ? formatMmSs(item.duration) : "--:--"}`
            : "剛剛開始";
        const platform =
          item.platform === "youtube"
            ? { cls: "bg-danger", style: "", icon: "bi-youtube", label: "YouTube" }
            : item.platform === "bilibili"
              ? { cls: "", style: "background-color: #00aeec !important; color: #fff;", icon: "bi-tv", label: "Bilibili" }
              : { cls: "bg-warning text-dark", style: "", icon: "bi-film", label: "動漫劇院" };
        const fallback = window.getFallbackAnimeCover
          ? window.getFallbackAnimeCover(item.title, item.platform)
          : "";
        return { item, pct, timeStr, platform, fallback };
      });
    },
  },
  methods: {
    resume(id) {
      window.resumeWatchHistory(id);
    },
    remove(id, e) {
      window.deleteWatchHistoryItem(id, e);
    },
    // 封面載入失敗就換成備用圖（只換一次，避免備用圖也失敗時無限觸發）
    useFallback(e, fallback) {
      if (fallback && e.target.src !== fallback) e.target.src = fallback;
    },
  },
  // 模板已移至 vue-templates/watch-history.html 預編譯為 window.WL_VUE_RENDER.watchHistory，
  // 掛載時於 mountWatchHistoryGrids() 注入 render，以符合嚴格版 CSP（免 runtime 編譯、無 'unsafe-eval'）。
};

// 已掛載的網格：[{ el, app }]。無縫換頁後舊元素離開頁面，就卸載它的 app 再掛到新元素
let watchHistoryGridMounts = [];

function mountWatchHistoryGrids() {
  watchHistoryGridMounts = watchHistoryGridMounts.filter((m) => {
    if (m.el.isConnected) return true;
    m.app.unmount();
    return false;
  });
  const pending = ["watchHistoryGrid", "modalWatchHistoryGrid"]
    .map((id) => document.getElementById(id))
    .filter((el) => el && !watchHistoryGridMounts.some((m) => m.el === el));
  if (pending.length === 0) return Promise.resolve();

  return ensureVueLoaded().then((Vue) => {
    if (!window._watchHistoryStore) {
      window._watchHistoryStore = Vue.reactive({ list: window.getWatchHistoryList() });
    }
    pending.forEach((el) => {
      // 等 Vue 載入期間元素可能已被換掉或已被另一次呼叫掛好
      if (!el.isConnected || watchHistoryGridMounts.some((m) => m.el === el)) return;
      el.innerHTML = "";
      const app = Vue.createApp({
        ...watchHistoryGridComponent,
        render: window.WL_VUE_RENDER && window.WL_VUE_RENDER.watchHistory,
      });
      app.mount(el);
      watchHistoryGridMounts.push({ el, app });
    });
  });
}

// 更新觀看歷史網格：同步 Vue 資料、更新計數徽章，並確保網格已掛上 Vue
window.renderWatchHistoryGrid = function () {
  const history = window.getWatchHistoryList();

  if (window._watchHistoryStore) window._watchHistoryStore.list = history;

  [
    document.getElementById("watchHistoryBadge"),
    document.getElementById("modalWatchHistoryBadge"),
    document.getElementById("navWatchHistoryBadge"),
  ]
    .filter(Boolean)
    .forEach((b) => {
      b.textContent = `${history.length} 部`;
    });

  mountWatchHistoryGrids().catch((e) => console.error("觀看歷史網格載入 Vue 失敗:", e));
};

// 接續恢復觀看：依 id 找到歷史紀錄，動漫走劇院播放器、其餘（YouTube/B站）走一般播放器。
// 播放器載入需要時間，所以先監聽 loadedmetadata（影片資訊載入完成）事件，
// 一觸發就把 currentTime 跳到上次看到的秒數，並立刻移除監聽器（只跳一次）。
window.resumeWatchHistory = function (id) {
  const history = window.getWatchHistoryList();

  const item = history.find((h) => h.id === id) || history[parseInt(id, 10)];

  if (!item) return;

  // 關閉歷史模態框 (若處於開啟狀態)
  const modalEl = document.getElementById("watchHistoryModal");

  if (modalEl) {
    const m = bootstrap.Modal.getInstance(modalEl);

    if (m) m.hide();
  }

  if (
    item.platform === "anime" &&
    item.playUrl &&
    !item.playUrl.includes("bilibili") &&
    !item.playUrl.includes("youtube")
  ) {
    openTheaterWithUrl(
      item.title,
      item.epTitle,
      item.playUrl,
      [],
      null,
      item.cover || "",
    );
    const video = document.getElementById("kazumiVideoPlayer");

    if (video && item.currentTime > 0) {
      const onLoaded = () => {
        video.removeEventListener("loadedmetadata", onLoaded);
        video.currentTime = item.currentTime;
      };

      video.addEventListener("loadedmetadata", onLoaded);
    }
  } else {
    openKazumiPlayer(item.title, item.playUrl);
    const video = document.getElementById("kazumiVideoPlayer");

    if (video && item.currentTime > 0) {
      const onLoaded = () => {
        video.removeEventListener("loadedmetadata", onLoaded);
        video.currentTime = item.currentTime;
      };

      video.addEventListener("loadedmetadata", onLoaded);
    }
  }
};

// 刪除單筆觀看紀錄。stopPropagation 避免點叉叉時同時觸發卡片本身的點擊事件。
window.deleteWatchHistoryItem = function (id, e) {
  if (e) {
    e.preventDefault();
    e.stopPropagation();
  }

  let history = window.getWatchHistoryList();

  history = history.filter((h) => h.id !== id);

  window.writeWatchHistoryStore(history);
  window.renderWatchHistoryGrid();
  window.renderAnimeHistoryStandby();

  showToast("已刪除該筆觀看紀錄", "bi-trash text-secondary");
};

// 清空全部觀看紀錄（含舊版 key），先 confirm 讓使用者確認
window.clearAllWatchHistory = function () {
  if (!confirm("確定要清空所有動漫、Bilibili 與 YouTube 的播放歷史紀錄嗎？"))
    return;

  sessionStorage.removeItem("web_library_watch_history");

  sessionStorage.removeItem("web_library_anime_history");

  window.writeWatchHistoryStore([]);
  window.renderWatchHistoryGrid();
  window.renderAnimeHistoryStandby();

  showToast("已清空全部觀看紀錄！", "bi-trash-fill text-danger");
};

// 開啟「觀看歷史」視窗。如果動漫劇院視窗也開著（兩個 Modal 疊在一起），
// 要手動調高 z-index，確保歷史視窗與遮罩會蓋在劇院上面。
window.openWatchHistoryModal = function (e) {
  if (e) {
    try {
      e.preventDefault();
      e.stopPropagation();
    } catch (_) {}
  }

  window.renderWatchHistoryGrid();
  const modalEl = document.getElementById("watchHistoryModal");

  if (modalEl) {
    const theaterModal = document.getElementById("animePlayerModal");

    const isTheaterOpen =
      theaterModal &&
      (theaterModal.classList.contains("show") ||
        theaterModal.style.display === "block");

    if (isTheaterOpen) {
      document.body.classList.add("has-multi-modal");
      modalEl.style.zIndex = "1070";
    }

    const modal = bootstrap.Modal.getOrCreateInstance(modalEl, {
      focus: false,
    });

    modal.show();

    if (isTheaterOpen) {
      setTimeout(() => {
        const backdrops = document.querySelectorAll(".modal-backdrop");

        if (backdrops.length > 1) {
          backdrops[backdrops.length - 1].style.zIndex = "1065";
        }
      }, 50);
    }
  }
};

// 確保歷史模態框關閉時若劇院仍開啟，維持 body.modal-open 防止畫面滑動或焦點錯亂
const whModalEl = document.getElementById("watchHistoryModal");

if (whModalEl) {
  whModalEl.addEventListener("hidden.bs.modal", () => {
    document.body.classList.remove("has-multi-modal");
    const theaterModal = document.getElementById("animePlayerModal");

    if (
      theaterModal &&
      (theaterModal.classList.contains("show") ||
        theaterModal.style.display === "block")
    ) {
      document.body.classList.add("modal-open");
    }
  });
}

// 漫畫歷史紀錄系統
// sessionStorage 只當本分頁快取；登入帳號另存到伺服器 (bookshelf.mangaHistory)，關掉瀏覽器再開仍保留。訪客只留在本分頁。
const MANGA_HISTORY_KEY = "web_library_manga_history";
let _mangaHistorySyncTimer = null;

// 讀取漫畫閱讀歷史（陣列）；資料壞掉時回傳空陣列
function getMangaHistory() {
  try {
    const list = JSON.parse(sessionStorage.getItem(MANGA_HISTORY_KEY) || "[]");
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

// 寫入漫畫歷史：先存 sessionStorage；若有登入帳號，300ms 後再 POST 到後端
// /api/user/bookshelf（防抖 debounce：短時間連續呼叫只會送最後一次，省流量）。
function setMangaHistory(history) {
  sessionStorage.setItem(MANGA_HISTORY_KEY, JSON.stringify(history));
  if (window.ContinueReading) window.ContinueReading.renderSoon(); // 階段 1：繼續閱讀卡片跟著更新
  const user = resolveBookshelfUser();
  if (!user) return;
  // 獨立計時器，不與書架同步共用 (共用會互相取消)
  clearTimeout(_mangaHistorySyncTimer);
  _mangaHistorySyncTimer = setTimeout(() => {
    fetch("/api/user/bookshelf", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user, mangaHistory: history }),
    }).catch((e) => console.warn("[Manga History] 同步至伺服器失敗 (離線屬正常):", e.message));
  }, 300);
}

// 記錄漫畫閱讀進度：同一部漫畫先刪舊的再放最前面，最多保留 20 筆
window.saveMangaReadHistory = function (
  mangaId,
  title,
  cover,
  chapterTitle,
  chapterIndex,
) {
  if (!title || title.trim() === "") return;

  try {
    let history = getMangaHistory();

    history = history.filter((h) => h.mangaId !== mangaId && h.title !== title);

    history.unshift({
      mangaId,
      title: title.trim(),
      cover: cover || "",
      chapterTitle: chapterTitle || "第 1 話",
      chapterIndex: chapterIndex || 0,
      updatedAt: Date.now(),
    });

    if (history.length > 20) history = history.slice(0, 20);

    setMangaHistory(history);
    window.renderMangaHistoryStandby();
  } catch (e) {
    console.error("儲存漫畫閱讀歷史失敗:", e);
  }
};

// 漫畫閱讀歷史列表的封面備援圖（data URI）。原本直接寫在 inline onerror 裡，
// 裡面未跳脫的單引號會讓瀏覽器編譯事件處理器時丟出 SyntaxError；
// 改成由函式回傳字串就沒有跳脫問題。
const MANGA_HISTORY_FALLBACK_COVER =
  "data:image/svg+xml;charset=UTF-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='300' height='400' viewBox='0 0 300 400'%3E%3Crect fill='%231e293b' width='300' height='400'/%3E%3Cpath d='M150 180c-20-10-50-10-70 0v60c20-10 50-10 70 0m0-60c20-10 50-10 70 0v60c-20-10-50-10-70 0' stroke='%230284c7' stroke-width='6' fill='none'/%3E%3Ctext x='50%25' y='75%25' fill='%2394a3b8' font-family='sans-serif' font-size='14' text-anchor='middle'%3E漫畫書籍%3C/text%3E%3C/svg%3E";

window.getMangaHistoryFallbackCover = function () {
  return MANGA_HISTORY_FALLBACK_COVER;
};
// 在漫畫待命畫面渲染閱讀歷史清單（沒有紀錄就整個隱藏）；idx 是陣列位置，供「閱讀/刪除」按鈕使用
window.renderMangaHistoryStandby = function () {
  const box = document.getElementById("mangaRecentHistoryBox");

  if (!box) return;

  try {
    const history = getMangaHistory();

    if (history.length === 0) {
      box.style.display = "none";
      box.innerHTML = "";

      return;
    }

    box.style.display = "block";

    const fallbackMangaCover = window.getMangaHistoryFallbackCover();

    box.innerHTML = `
            <div class="card bg-black bg-opacity-75 border border-primary border-opacity-50 p-2 shadow-sm rounded-3">
                <div class="d-flex align-items-center justify-content-between mb-2 pb-1 border-bottom border-secondary border-opacity-25">
                    <small class="text-primary fw-bold"><i class="bi bi-clock-history me-1"></i>漫畫閱讀歷史紀錄 (${history.length})</small>
                    <button type="button" class="btn btn-link btn-xs text-secondary p-0 text-decoration-none" data-on-click="clearMangaHistory" title="清除全部紀錄">清除全部</button>
                </div>
                <div class="d-flex flex-column gap-2 wl-history-scroll-220">
                    ${history
                      .map(
                        (item, idx) => `
                        <div class="d-flex align-items-center gap-2 p-1 rounded-2 bg-dark bg-opacity-50 border border-secondary border-opacity-25 wl-history-row-hover">
                            <img src="${escapeHtml(item.cover || MANGA_HISTORY_FALLBACK_COVER)}" class="wl-history-book-thumb" data-fallback-src="${escapeHtml(fallbackMangaCover)}" alt="${escapeHtml(item.title)}">
                            <div class="flex-grow-1 overflow-hidden">
                                <div class="fw-semibold text-white small text-truncate" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</div>
                                <div class="text-primary small text-truncate wl-fs-075">${escapeHtml(item.chapterTitle || "第 1 話")}</div>
                            </div>
                            <div class="d-flex align-items-center gap-1 flex-shrink-0">
                                <button class="btn btn-xs btn-primary px-2 text-nowrap rounded-pill" ${WLActions.attrs("click", "resumeMangaHistory", [idx])}>
                                    <i class="bi bi-book-half"></i> 閱讀
                                </button>
                                <button class="btn btn-xs btn-link text-white-50 p-1" ${WLActions.attrs("click", "removeMangaHistoryItem", [idx])} title="刪除此紀錄">
                                    <i class="bi bi-x-lg wl-fs-075"></i>
                                </button>
                            </div>
                        </div>
                    `,
                      )
                      .join("")}
                </div>
            </div>
        `;
  } catch (e) {
    console.error("渲染漫畫歷史失敗:", e);
  }
};

// 刪除第 idx 筆漫畫歷史（splice 就地移除）
window.removeMangaHistoryItem = function (idx) {
  try {
    let history = getMangaHistory();

    if (idx >= 0 && idx < history.length) {
      history.splice(idx, 1);

      setMangaHistory(history);
      window.renderMangaHistoryStandby();
    }
  } catch (e) {
    console.error("刪除單筆漫畫歷史失敗:", e);
  }
};

// 接續閱讀漫畫：先開啟該漫畫（selectManga 會非同步載入章節清單），
// 等 700ms 後章節才抓好，再跳到上次的章節；找不到該序號就用章名比對，再不行就第 1 章。
window.resumeMangaHistory = function (idx = 0) {
  try {
    const history = getMangaHistory();
    const item = history[idx];

    if (!item) return;

    selectManga(item.mangaId, item.title, item.cover, "");

    setTimeout(() => {
      if (mangaState.chapters && mangaState.chapters[item.chapterIndex]) {
        const targetCh = mangaState.chapters[item.chapterIndex];

        loadMangaChapter(
          item.mangaId,
          targetCh.id,
          targetCh.title,
          item.chapterIndex,
        );
      } else if (mangaState.chapters && mangaState.chapters.length > 0) {
        const matched = mangaState.chapters.find(
          (c) => c.title === item.chapterTitle,
        );
        const target = matched || mangaState.chapters[0];

        loadMangaChapter(item.mangaId, target.id, target.title, 0);
      }
    }, 700);
  } catch (e) {
    console.error("恢復閱讀失敗:", e);
  }
};

// 清除全部漫畫歷史
window.clearMangaHistory = function () {
  setMangaHistory([]);
  window.renderMangaHistoryStandby();

  showToast("已清除漫畫閱讀歷史！", "bi-trash text-secondary");
};

// 小說閱讀紀錄系統（做法同漫畫）：sessionStorage 當本分頁快取，登入帳號另存到伺服器 (bookshelf.novelHistory)
const NOVEL_HISTORY_KEY = "web_library_novel_history";
let _novelHistorySyncTimer = null;

function getNovelHistory() {
  try {
    const list = JSON.parse(sessionStorage.getItem(NOVEL_HISTORY_KEY) || "[]");
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

function setNovelHistory(history) {
  sessionStorage.setItem(NOVEL_HISTORY_KEY, JSON.stringify(history));
  if (window.ContinueReading) window.ContinueReading.renderSoon(); // 階段 1：繼續閱讀卡片跟著更新
  const user = resolveBookshelfUser();
  if (!user) return;
  clearTimeout(_novelHistorySyncTimer);
  _novelHistorySyncTimer = setTimeout(() => {
    fetch("/api/user/bookshelf", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user, novelHistory: history }),
    }).catch((e) => console.warn("[Novel History] 同步至伺服器失敗 (離線屬正常):", e.message));
  }, 300);
}

// 記錄目前這本線上小說讀到哪一章：同一本先刪舊的再放最前面，最多 20 筆
window.saveNovelReadHistory = function (chapterId, chapterIdx, chapterTitle) {
  const n = novelState.currentNovel;
  if (!n || !n.id || !n.title || n.isLocal || n.source === "local") return;

  let history = getNovelHistory().filter(
    (h) => !(h.novelId === n.id && h.source === n.source) && h.title !== n.title,
  );
  history.unshift({
    novelId: n.id,
    title: n.title,
    cover: n.cover || "",
    author: n.author || "",
    source: n.source || "",
    chapterId,
    chapterIdx,
    chapterTitle: chapterTitle || `第 ${chapterIdx + 1} 章`,
    updatedAt: Date.now(),
  });
  if (history.length > 20) history = history.slice(0, 20);
  setNovelHistory(history);
  window.renderNovelHistoryStandby();
};

// 在小說書房下方列出閱讀紀錄（沒有紀錄就整個隱藏）
window.renderNovelHistoryStandby = function () {
  const box = document.getElementById("novelRecentHistoryBox");
  if (!box) return;
  const history = getNovelHistory();

  if (history.length === 0) {
    box.style.display = "none";
    box.innerHTML = "";
    return;
  }

  box.style.display = "block";
  box.innerHTML = `
            <div class="card border border-success border-opacity-50 p-2 shadow-sm rounded-3">
                <div class="d-flex align-items-center justify-content-between mb-2 pb-1 border-bottom border-secondary border-opacity-25">
                    <small class="text-success fw-bold"><i class="bi bi-clock-history me-1"></i>小說閱讀歷史紀錄 (${history.length})</small>
                    <button type="button" class="btn btn-link btn-xs text-secondary p-0 text-decoration-none" data-on-click="clearNovelHistory" title="清除全部紀錄">清除全部</button>
                </div>
                <div class="d-flex flex-column gap-2 wl-history-scroll-220">
                    ${history
                      .map(
                        (item, idx) => `
                        <div class="d-flex align-items-center gap-2 p-1 rounded-2 border border-secondary border-opacity-25">
                            ${item.cover ? `<img src="${escapeHtml(item.cover)}" class="wl-history-book-thumb" data-fallback-hide alt="">` : `<i class="bi bi-book fs-3 text-success flex-shrink-0"></i>`}
                            <div class="flex-grow-1 overflow-hidden">
                                <div class="fw-semibold small text-truncate" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</div>
                                <div class="text-success small text-truncate wl-fs-075">${escapeHtml(item.chapterTitle || "")}</div>
                            </div>
                            <div class="d-flex align-items-center gap-1 flex-shrink-0">
                                <button class="btn btn-xs btn-success px-2 text-nowrap rounded-pill" ${WLActions.attrs("click", "resumeNovelHistory", [idx])}>
                                    <i class="bi bi-book-half"></i> 續讀
                                </button>
                                <button class="btn btn-xs btn-link text-secondary p-1" ${WLActions.attrs("click", "removeNovelHistoryItem", [idx])} title="刪除此紀錄">
                                    <i class="bi bi-x-lg wl-fs-075"></i>
                                </button>
                            </div>
                        </div>
                    `,
                      )
                      .join("")}
                </div>
            </div>
        `;
};

window.removeNovelHistoryItem = function (idx) {
  const history = getNovelHistory();
  if (idx < 0 || idx >= history.length) return;
  history.splice(idx, 1);
  setNovelHistory(history);
  window.renderNovelHistoryStandby();
};

// 接續閱讀：先用 selectNovel 開啟作品並載入目錄，再直接跳到上次的章節
window.resumeNovelHistory = async function (idx = 0) {
  const item = getNovelHistory()[idx];
  if (!item) return;
  try {
    await window.selectNovel(item.novelId, item.title, item.cover, item.author, "", item.source);
    const chapters = novelState.chapters || [];
    const target =
      chapters.find((c) => c.id === item.chapterId) ||
      chapters.find((c) => c.title === item.chapterTitle);
    const targetIdx = target ? chapters.indexOf(target) : item.chapterIdx;
    await window.loadNovelChapter(
      item.novelId,
      target ? target.id : item.chapterId,
      targetIdx,
      item.title,
    );
  } catch (e) {
    console.error("恢復小說閱讀失敗:", e);
  }
};

window.clearNovelHistory = function () {
  setNovelHistory([]);
  window.renderNovelHistoryStandby();
  showToast("已清除小說閱讀歷史！", "bi-trash text-secondary");
};

// 相容性全域函式守護 (預防歷史模組與 ACG 擴充調用 ReferenceError)
// （別名）其他模組呼叫的「存書籤」，實際上就是 saveToStorage(true) 立即存檔並同步伺服器
window.saveBookmarksLocally = function () {
  saveToStorage(true);
};

window.renderCategoryTabs = function () {
  updateUI();
};

// 匯入書籤：階段 1 起改由 js/bookmark-import.js 的 window.handleImportBookmarks 處理（支援瀏覽器書籤 HTML 與本站 JSON，先預覽再匯入）。

// 頁面初始化自動渲染歷史紀錄（延遲 100ms 等其他模組與 DOM 就緒）
document.addEventListener("DOMContentLoaded", () => {
  setTimeout(() => {
    if (typeof window.renderAnimeHistoryStandby === "function")
      window.renderAnimeHistoryStandby();

    if (typeof window.renderWatchHistoryGrid === "function")
      window.renderWatchHistoryGrid();

    if (typeof window.renderMangaHistoryStandby === "function")
      window.renderMangaHistoryStandby();
  }, 100);
});

// 啟動應用
document.addEventListener("DOMContentLoaded", initApp);

// ==========================================
// ACG 專區：遊戲專區與工具攻略庫 (Game Hub)
// ==========================================

// ---------- 遊戲專區 Vue 3 版 ----------
// 卡片版面寫在 acg.html 的 #gameHubApp（Vue 模板），這裡只管資料與動作。
// 資料來源：
//  1. 8 張系統預設卡片：存在伺服器 NeDB (data/games.db)，前端透過 GET /api/user/games 取得並快取於 gameHubDefaults。
//  2. 使用者自訂卡片與隱藏預設卡：登入帳號各自獨立儲存於 games.db，跨電腦可見；
//     本分頁同時存在 sessionStorage (web_library_custom_games / web_library_hidden_default_games) 作為工作副本。
//  3. 訪客 (guest / 訪客 / 沒登入)：維持只存本頁 sessionStorage，不寫入伺服器。
const GAME_HUB_HIDDEN_KEY = "web_library_hidden_default_games";
const GAME_HUB_CUSTOM_KEY = "web_library_custom_games";
const GAME_HUB_OWNER_KEY = "web_library_games_owner";

// 伺服器給的預設卡片清單快取（從 /api/user/games 取得，存於 games.db）
let gameHubDefaults = [];
// 目前登入者是否為站長（從 /api/user/games/admin/status 取得，永遠回 200）
let gameHubIsOwner = false;
let gameHubDraftSeq = 1;

// 站長後台徽章樣式選項（涵蓋 api/game-defaults.js 實際用到的柔色框樣式與常用實心樣式）
const GAME_HUB_BADGE_CLASSES = [
  { value: "bg-danger text-white", label: "紅色（實心）" },
  { value: "bg-primary text-white", label: "藍色（實心）" },
  { value: "bg-warning text-dark", label: "黃色（實心）" },
  { value: "bg-success text-white", label: "綠色（實心）" },
  { value: "bg-info text-dark", label: "青色（實心）" },
  { value: "bg-secondary text-white", label: "灰色（實心）" },
  { value: "bg-danger-subtle text-danger border border-danger-subtle", label: "淺紅（柔色框）" },
  { value: "bg-info-subtle text-info border border-info-subtle", label: "淺青（柔色框）" },
  { value: "bg-success-subtle text-success border border-success-subtle", label: "淺綠（柔色框）" },
  { value: "bg-warning-subtle text-warning border border-warning-subtle", label: "淺黃（柔色框）" },
];

function createEmptyGameHubAdminForm() {
  return {
    id: "",
    title: "",
    url: "",
    badge: "",
    badgeClass: "bg-primary text-white",
    tagsText: "",
    desc: "",
    openInNewTab: false,
  };
}

function cloneGameHubCardForDraft(card) {
  return {
    _draftKey: "d_" + (gameHubDraftSeq++),
    id: String((card && card.id) || "").trim(),
    title: String((card && card.title) || "").trim(),
    url: String((card && card.url) || "").trim(),
    badge: String((card && card.badge) || "").trim(),
    badgeClass: String((card && card.badgeClass) || "").trim(),
    tags: Array.isArray(card && card.tags) ? card.tags.map((t) => String(t)) : [],
    desc: String((card && card.desc) || "").trim(),
    openInNewTab: !!(card && card.openInNewTab),
  };
}

// 取得目前登入使用者名稱（優先順序：sessionStorage currentUser -> localStorage rememberedUser -> state.currentUser）
// 轉小寫去空白；若為訪客（guest / 訪客）或未登入則回傳 null（只存本分頁 sessionStorage，不寫伺服器）
function getGameHubUser() {
  let user = null;
  try {
    const sessionStored = sessionStorage.getItem("currentUser");
    const remStored = localStorage.getItem("rememberedUser");
    if (sessionStored) user = JSON.parse(sessionStored)?.username;
    else if (remStored) user = JSON.parse(remStored)?.user?.username;
  } catch (e) {}
  user = (user || (typeof state !== "undefined" && state && state.currentUser) || "").toLowerCase().trim();
  return !user || user === "訪客" || user === "guest" ? null : user;
}

// 從伺服器拉取最新遊戲專區資料（預設卡片 + 使用者自訂/隱藏清單）
// 登入者會同步更新 sessionStorage 快取；訪客只拉取預設卡片
async function pullGameHubFromServer() {
  const user = getGameHubUser();
  gameHubIsOwner = false;

  // sessionStorage 的工作副本屬於誰：換了帳號（或登出變訪客）就先清掉，避免看到前一個人的自訂卡
  const ownerTag = user || "guest";
  if (sessionStorage.getItem(GAME_HUB_OWNER_KEY) !== ownerTag) {
    sessionStorage.removeItem(GAME_HUB_CUSTOM_KEY);
    sessionStorage.removeItem(GAME_HUB_HIDDEN_KEY);
    sessionStorage.setItem(GAME_HUB_OWNER_KEY, ownerTag);
  }

  const url = "/api/user/games" + (user ? `?user=${encodeURIComponent(user)}` : "");
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`伺服器回應錯誤 (${res.status})`);
  }
  const data = await res.json();
  if (!data || !data.success) {
    throw new Error((data && data.error) || "拉取遊戲專區資料失敗");
  }

  gameHubDefaults = Array.isArray(data.defaults) ? data.defaults : [];

  if (user !== null) {
    const customList = Array.isArray(data.custom) ? data.custom : [];
    const hiddenList = Array.isArray(data.hidden) ? data.hidden : [];
    sessionStorage.setItem(GAME_HUB_CUSTOM_KEY, JSON.stringify(customList));
    sessionStorage.setItem(GAME_HUB_HIDDEN_KEY, JSON.stringify(hiddenList));
  }

  // 檢查站長狀態（一律回 200，非站長或訪客為 false，不會在 console 留 403）
  try {
    const statusRes = await fetch("/api/user/games/admin/status");
    if (statusRes.ok) {
      const statusData = await statusRes.json();
      gameHubIsOwner = !!(statusData && statusData.success && statusData.isOwner);
    }
  } catch (e) {
    gameHubIsOwner = false;
  }
}

// 將本頁 sessionStorage 的自訂卡片與隱藏預設卡同步回伺服器 NeDB (games.db)
// 訪客 (user === null) 不會同步；若網路連線中斷或失敗，提示使用者已暫存在本頁，不中斷前端流程
function pushGameHubToServer() {
  const user = getGameHubUser();
  if (!user) return;

  const payload = {
    user,
    custom: readGameHubList(GAME_HUB_CUSTOM_KEY),
    hidden: readGameHubList(GAME_HUB_HIDDEN_KEY),
  };

  fetch("/api/user/games", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
    .then((res) => {
      if (!res.ok) {
        showToast(
          "遊戲專區變更未能同步到伺服器（已暫存在本頁）",
          "bi-cloud-slash text-warning"
        );
      }
    })
    .catch((err) => {
      console.warn("同步遊戲專區至伺服器失敗:", err);
      showToast(
        "遊戲專區變更未能同步到伺服器（已暫存在本頁）",
        "bi-cloud-slash text-warning"
      );
    });
}

// 讀 sessionStorage 裡的陣列；壞掉或不是陣列就當成空陣列，避免整個遊戲專區打不開
function readGameHubList(key) {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) || "[]");
    return Array.isArray(value) ? value : [];
  } catch (e) {
    return [];
  }
}

// 需要時才載入本地的 Vue runtime（js/vendor/vue.runtime.global.prod.js）與預編譯模板（js/vue-templates.js）。
// 嚴格版 CSP 禁止 'unsafe-eval'，不能使用內含編譯器的完整版 Vue；
// 首頁 index.html 沒放 Vue，而且從首頁「無縫換頁」進 ACG 時，新頁面的 <script> 不會被執行，
// 所以一律由這裡確保 runtime 與預編譯 render 函式都已載入。載入失敗會清掉快取，下次可重試。
let vueLoadingPromise = null;
function loadScriptOnce(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      reject(new Error(`腳本載入失敗：${src}`));
    };
    document.head.appendChild(script);
  });
}
function ensureVueLoaded() {
  if (window.Vue && window.WL_VUE_RENDER) return Promise.resolve(window.Vue);
  if (!vueLoadingPromise) {
    vueLoadingPromise = (async () => {
      try {
        if (!window.Vue) {
          await loadScriptOnce("js/vendor/vue.runtime.global.prod.js?v=20261219_vue");
        }
        if (!window.WL_VUE_RENDER) {
          await loadScriptOnce("js/vue-templates.js?v=20261219_vue");
        }
        return window.Vue;
      } catch (err) {
        vueLoadingPromise = null;
        throw err;
      }
    })();
  }
  return vueLoadingPromise;
}

// Vue 元件設定：data 是畫面用到的狀態，computed 會在狀態改變時自動重算，methods 是按鈕動作
const gameHubComponent = {
  data() {
    return {
      keyword: "",
      defaults: gameHubDefaults,
      hiddenIds: readGameHubList(GAME_HUB_HIDDEN_KEY),
      customGames: readGameHubList(GAME_HUB_CUSTOM_KEY),
      isOwner: gameHubIsOwner,
      adminMode: false,
      adminDraft: [],
      adminDirty: false,
      adminBusy: false,
      adminFormOpen: false,
      adminEditIndex: -1,
      adminForm: createEmptyGameHubAdminForm(),
      exportContent: "",
      exportFilename: "game-defaults.js",
    };
  },
  computed: {
    // 要顯示的所有卡片 =「沒被隱藏的預設卡片」+「使用者自訂卡片」
    allGames() {
      return [
        ...this.defaults.filter((g) => !this.hiddenIds.includes(g.id)),
        ...this.customGames,
      ];
    },
    // 依搜尋關鍵字過濾（比對標題 / 說明 / 標籤，不分大小寫）；keyword 一變畫面就自動更新
    filteredGames() {
      const term = this.keyword.trim().toLowerCase();
      if (!term) return this.allGames;
      return this.allGames.filter(
        (g) =>
          String(g.title || "").toLowerCase().includes(term) ||
          String(g.desc || "").toLowerCase().includes(term) ||
          (Array.isArray(g.tags) &&
            g.tags.some((t) => String(t).toLowerCase().includes(term))),
      );
    },
    // 站長後台徽章樣式下拉清單（若既有卡片有非表列樣式，保留該選項以免編輯時遺失）
    adminBadgeClassOptions() {
      const cur = String((this.adminForm && this.adminForm.badgeClass) || "").trim();
      if (cur && !GAME_HUB_BADGE_CLASSES.some((opt) => opt.value === cur)) {
        return [...GAME_HUB_BADGE_CLASSES, { value: cur, label: `自訂樣式 (${cur})` }];
      }
      return GAME_HUB_BADGE_CLASSES;
    },
  },
  methods: {
    // 從 sessionStorage 重新讀資料；clearKeyword 為 true 時順便清空搜尋框並回到清單模式（打開視窗時用）
    reload(clearKeyword = false) {
      this.defaults = gameHubDefaults;
      this.hiddenIds = readGameHubList(GAME_HUB_HIDDEN_KEY);
      this.customGames = readGameHubList(GAME_HUB_CUSTOM_KEY);
      this.isOwner = gameHubIsOwner;
      if (clearKeyword || !this.isOwner) {
        this.adminMode = false;
        this.adminDraft = [];
        this.adminDirty = false;
        this.adminFormOpen = false;
        this.adminEditIndex = -1;
        this.adminForm = createEmptyGameHubAdminForm();
        this.exportContent = "";
      }
      if (clearKeyword) this.keyword = "";
    },
    // itch.io、unityroom、B站小遊戲禁止被 iframe 嵌入，只能另開分頁
    isExternal(game) {
      const url = String(game.url || "");
      return !!(
        game.openInNewTab ||
        url.includes("itch.io") ||
        url.includes("unityroom.com") ||
        url.includes("bilibili.com/toy")
      );
    },
    openNewTab(url) {
      window.open(url, "_blank", "noopener,noreferrer");
    },
    openInline(game) {
      window.openGameToolViewer(game.title, game.url);
    },
    openAddForm() {
      window.openAddCustomGameModal();
    },
    removeGame(game) {
      window.deleteGameHubCard(game.id, !!game.isCustom);
    },
    resetDefaults() {
      window.resetDefaultGames();
    },
    // ===== 站長後台：管理全站預設卡片 =====
    enterAdminMode() {
      if (!this.isOwner) return;
      this.adminDraft = (Array.isArray(this.defaults) ? this.defaults : []).map(cloneGameHubCardForDraft);
      this.adminDirty = false;
      this.adminFormOpen = false;
      this.adminEditIndex = -1;
      this.adminForm = createEmptyGameHubAdminForm();
      this.exportContent = "";
      this.exportFilename = "game-defaults.js";
      this.adminMode = true;
    },
    exitAdminMode() {
      if (this.adminDirty && !confirm("您有尚未儲存的變更，確定要放棄並回到遊戲清單嗎？")) {
        return;
      }
      this.adminMode = false;
      this.adminFormOpen = false;
      this.adminEditIndex = -1;
      this.adminForm = createEmptyGameHubAdminForm();
      this.adminDirty = false;
      this.exportContent = "";
    },
    openAdminCreateForm() {
      this.adminEditIndex = -1;
      this.adminForm = createEmptyGameHubAdminForm();
      this.adminFormOpen = true;
    },
    openAdminEditForm(idx) {
      const card = this.adminDraft[idx];
      if (!card) return;
      this.adminEditIndex = idx;
      this.adminForm = {
        id: card.id || "",
        title: card.title || "",
        url: card.url || "",
        badge: card.badge || "",
        badgeClass: card.badgeClass || "bg-primary text-white",
        tagsText: Array.isArray(card.tags) ? card.tags.join(", ") : "",
        desc: card.desc || "",
        openInNewTab: !!card.openInNewTab,
      };
      this.adminFormOpen = true;
    },
    cancelAdminForm() {
      this.adminFormOpen = false;
      this.adminEditIndex = -1;
      this.adminForm = createEmptyGameHubAdminForm();
    },
    submitAdminForm() {
      const title = String(this.adminForm.title || "").trim();
      const url = String(this.adminForm.url || "").trim();
      if (!title) {
        showToast("請填寫卡片標題", "bi-exclamation-triangle text-warning");
        return;
      }
      if (!url || (!url.startsWith("http://") && !url.startsWith("https://"))) {
        showToast("網址必須以 http:// 或 https:// 開頭", "bi-exclamation-triangle text-warning");
        return;
      }
      if (this.adminEditIndex < 0 && this.adminDraft.length >= 100) {
        showToast("全站預設卡片最多 100 張", "bi-exclamation-triangle text-warning");
        return;
      }

      const tags = String(this.adminForm.tagsText || "")
        .split(/[,，]+/)
        .map((t) => t.trim().slice(0, 40))
        .filter(Boolean)
        .slice(0, 20);

      const isEdit = this.adminEditIndex >= 0 && this.adminEditIndex < this.adminDraft.length;
      const prevCard = isEdit ? this.adminDraft[this.adminEditIndex] : null;
      const nextCard = {
        _draftKey: prevCard ? prevCard._draftKey : "d_" + (gameHubDraftSeq++),
        id: isEdit ? String(this.adminForm.id || "").trim() : "",
        title: title.slice(0, 100),
        url: url.slice(0, 2000),
        badge: String(this.adminForm.badge || "").trim().slice(0, 100),
        badgeClass: String(this.adminForm.badgeClass || "").trim().slice(0, 200),
        tags,
        desc: String(this.adminForm.desc || "").trim().slice(0, 500),
        openInNewTab: !!this.adminForm.openInNewTab,
      };

      if (isEdit) {
        this.adminDraft.splice(this.adminEditIndex, 1, nextCard);
      } else {
        this.adminDraft.push(nextCard);
      }
      this.adminDirty = true;
      this.adminFormOpen = false;
      this.adminEditIndex = -1;
      this.adminForm = createEmptyGameHubAdminForm();
    },
    moveAdminCard(idx, delta) {
      const target = idx + delta;
      if (target < 0 || target >= this.adminDraft.length) return;
      const list = [...this.adminDraft];
      const temp = list[idx];
      list[idx] = list[target];
      list[target] = temp;
      this.adminDraft = list;
      if (this.adminEditIndex === idx) this.adminEditIndex = target;
      else if (this.adminEditIndex === target) this.adminEditIndex = idx;
      this.adminDirty = true;
    },
    deleteAdminCard(idx) {
      const card = this.adminDraft[idx];
      if (!card) return;
      if (!confirm(`確定要刪除預設卡片「${card.title}」嗎？（按下「儲存變更」後才會正式生效）`)) {
        return;
      }
      this.adminDraft.splice(idx, 1);
      if (this.adminEditIndex === idx) {
        this.adminFormOpen = false;
        this.adminEditIndex = -1;
        this.adminForm = createEmptyGameHubAdminForm();
      } else if (this.adminEditIndex > idx) {
        this.adminEditIndex -= 1;
      }
      this.adminDirty = true;
    },
    async saveAdminDefaults() {
      if (this.adminBusy) return;
      if (this.adminFormOpen && !confirm("目前尚有未套用的表單編輯，直接儲存不會包含該表單內的修改，確定繼續儲存嗎？")) {
        return;
      }
      this.adminBusy = true;
      try {
        const payloadDefaults = this.adminDraft.map((c) => {
          const item = {
            id: c.id || "",
            title: c.title,
            url: c.url,
            badge: c.badge,
            badgeClass: c.badgeClass,
            tags: Array.isArray(c.tags) ? c.tags : [],
            desc: c.desc,
          };
          if (c.openInNewTab) item.openInNewTab = true;
          return item;
        });

        const res = await fetch("/api/user/games/admin/defaults", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ defaults: payloadDefaults }),
        });
        let data = null;
        try { data = await res.json(); } catch (e) {}
        if (!res.ok || !data || !data.success) {
          const errMsg = (data && data.error) || `儲存失敗 (${res.status})`;
          showToast(escapeHtml(errMsg), "bi-x-circle text-danger");
          return;
        }

        const saved = Array.isArray(data.defaults) ? data.defaults : [];
        gameHubDefaults = saved;
        this.defaults = saved;
        this.adminDraft = saved.map(cloneGameHubCardForDraft);
        this.adminDirty = false;
        this.adminFormOpen = false;
        this.adminEditIndex = -1;
        this.adminForm = createEmptyGameHubAdminForm();
        this.exportContent = "";
        showToast("已更新全站預設卡片", "bi-check-circle-fill text-success");
      } catch (e) {
        showToast("儲存失敗：" + escapeHtml((e && e.message) || "連線錯誤"), "bi-x-circle text-danger");
      } finally {
        this.adminBusy = false;
      }
    },
    async resetAdminDefaults() {
      if (this.adminBusy) return;
      if (!confirm("確定要將全站預設卡片還原成 api/game-defaults.js 的原始內容嗎？這會立刻覆蓋目前資料庫中的全站預設卡片。")) {
        return;
      }
      this.adminBusy = true;
      try {
        const res = await fetch("/api/user/games/admin/reset", { method: "POST" });
        let data = null;
        try { data = await res.json(); } catch (e) {}
        if (!res.ok || !data || !data.success) {
          const errMsg = (data && data.error) || `還原失敗 (${res.status})`;
          showToast(escapeHtml(errMsg), "bi-x-circle text-danger");
          return;
        }

        const resetList = Array.isArray(data.defaults) ? data.defaults : [];
        gameHubDefaults = resetList;
        this.defaults = resetList;
        this.adminDraft = resetList.map(cloneGameHubCardForDraft);
        this.adminDirty = false;
        this.adminFormOpen = false;
        this.adminEditIndex = -1;
        this.adminForm = createEmptyGameHubAdminForm();
        this.exportContent = "";
        showToast("已還原成程式檔預設卡片", "bi-arrow-counterclockwise text-success");
      } catch (e) {
        showToast("還原失敗：" + escapeHtml((e && e.message) || "連線錯誤"), "bi-x-circle text-danger");
      } finally {
        this.adminBusy = false;
      }
    },
    async exportAdminDefaults() {
      if (this.adminBusy) return;
      if (this.adminDirty) {
        showToast("提醒：匯出內容為目前已儲存的資料庫版本，若要包含剛才的修改請先按「儲存變更」", "bi-info-circle text-info");
      }
      this.adminBusy = true;
      try {
        const res = await fetch("/api/user/games/admin/export");
        let data = null;
        try { data = await res.json(); } catch (e) {}
        if (!res.ok || !data || !data.success) {
          const errMsg = (data && data.error) || `匯出失敗 (${res.status})`;
          showToast(escapeHtml(errMsg), "bi-x-circle text-danger");
          return;
        }

        this.exportFilename = data.filename || "game-defaults.js";
        this.exportContent = String(data.content || "");
      } catch (e) {
        showToast("匯出失敗：" + escapeHtml((e && e.message) || "連線錯誤"), "bi-x-circle text-danger");
      } finally {
        this.adminBusy = false;
      }
    },
    async copyExportContent() {
      if (!this.exportContent) return;
      try {
        await navigator.clipboard.writeText(this.exportContent);
        showToast("已複製程式檔內容到剪貼簿", "bi-clipboard-check text-success");
      } catch (e) {
        showToast("無法自動複製，請手動選取文字框內容複製", "bi-exclamation-triangle text-warning");
      }
    },
    downloadExportContent() {
      if (!this.exportContent) return;
      try {
        const blob = new Blob([this.exportContent], { type: "application/javascript;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = this.exportFilename || "game-defaults.js";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showToast("已開始下載 " + escapeHtml(this.exportFilename || "game-defaults.js"), "bi-download text-success");
      } catch (e) {
        showToast("下載失敗：" + escapeHtml((e && e.message) || "瀏覽器不支援"), "bi-x-circle text-danger");
      }
    },
  },
};

// 目前掛載的狀態：{ el: 掛載的元素, app: Vue app, vm: 元件實例, promise: 掛載中的 Promise }
let gameHubMount = null;

// 把 Vue 掛到 #gameHubApp。同一個元素只掛一次；
// 無縫換頁後 #gameHubApp 會變成新的元素，這時先卸載舊的 app（釋放記憶體），再掛到新元素上。
function mountGameHub() {
  const el = document.getElementById("gameHubApp");
  if (!el) return Promise.resolve(null);
  if (gameHubMount && gameHubMount.el === el) return gameHubMount.promise;

  unmountGameHub();
  const entry = { el, app: null, vm: null, promise: null };
  entry.promise = ensureVueLoaded()
    .then((Vue) => {
      // 等 Vue 載入的期間如果又換頁了，這次掛載就作廢
      if (gameHubMount !== entry || !el.isConnected) return null;
      entry.app = Vue.createApp({
        ...gameHubComponent,
        render: window.WL_VUE_RENDER && window.WL_VUE_RENDER.gameHub,
      });
      entry.vm = entry.app.mount(el);
      return entry.vm;
    })
    .catch((e) => {
      if (gameHubMount === entry) gameHubMount = null;
      throw e;
    });
  gameHubMount = entry;
  return entry.promise;
}

// 卸載目前的 Vue app（無縫換頁把遊戲專區的 DOM 換掉時呼叫）
function unmountGameHub() {
  if (gameHubMount && gameHubMount.app) gameHubMount.app.unmount();
  gameHubMount = null;
}

// 無縫換頁換完 DOM 後呼叫：舊的 #gameHubApp 已經不在頁面上，就把它的 Vue app 卸載掉
window.cleanupDetachedGameHub = function () {
  if (gameHubMount && !gameHubMount.el.isConnected) unmountGameHub();
};

// 開啟遊戲專區視窗：先確保 Vue 掛好、重新讀取資料並清空搜尋，再顯示 Bootstrap Modal。
// Vue 載入失敗就不打開（否則會看到還沒處理的 {{ }} 模板），改顯示錯誤提示。
window.openGameHubModal = async function () {
  const modalEl = document.getElementById("gameHubModal");
  if (!modalEl) return;
  let vm = null;
  try {
    vm = await mountGameHub();
    if (!vm) return; // 沒掛上 Vue 就不開，避免露出 {{ }} 模板
  } catch (e) {
    console.error("遊戲專區載入失敗:", e);
    showToast("遊戲專區載入失敗，請重新整理頁面再試", "bi-x-circle text-danger");
    return;
  }

  try {
    await pullGameHubFromServer();
  } catch (e) {
    console.warn("無法連線伺服器拉取遊戲資料:", e);
    showToast("無法連線伺服器，顯示本頁暫存的遊戲清單", "bi-wifi-off text-warning");
  }

  if (vm) vm.reload(true);

  // await 期間可能已經換頁，元素不在了就不開
  if (!modalEl.isConnected) return;
  bootstrap.Modal.getOrCreateInstance(modalEl).show();
};

// 讓 Vue 重新從 sessionStorage 讀資料（保留目前搜尋字）。
// 新增 / 刪除 / 恢復預設這些舊函式改完 sessionStorage 後都會呼叫它；還沒掛載就什麼都不做，下次打開時會重新讀。
window.renderGameHubGrid = function () {
  if (gameHubMount && gameHubMount.vm) gameHubMount.vm.reload(false);
};

// 在站內的 iframe 視窗開啟某個工具網站：先收起清單視窗，再顯示工具視窗。
// iframe 的 onload 觸發時才把「載入中」提示藏起來。網址記在 window.currentGameToolUrl 供重新整理/新分頁用。
window.openGameToolViewer = function (title, url) {
  if (!url) return;

  if (
    url.includes("itch.io") ||
    url.includes("unityroom.com") ||
    url.includes("bilibili.com/toy")
  ) {
    window.open(url, "_blank");

    return;
  }

  window.currentGameToolUrl = url;

  const modalTitle = document.getElementById("gameToolModalTitle");

  const iframe = document.getElementById("gameToolIframe");

  const indicator = document.getElementById("gameToolLoadingIndicator");

  if (modalTitle) modalTitle.textContent = title;

  if (indicator) indicator.style.display = "block";

  if (iframe) {
    iframe.onload = () => {
      if (indicator) indicator.style.display = "none";
    };

    iframe.src = url;
  }

  // 關閉清單 Modal 並展示工具視窗
  const hubModalEl = document.getElementById("gameHubModal");

  if (hubModalEl) {
    const hubModal = bootstrap.Modal.getInstance(hubModalEl);

    if (hubModal) hubModal.hide();
  }

  const toolModalEl = document.getElementById("gameToolModal");

  if (toolModalEl) {
    const toolModal = bootstrap.Modal.getOrCreateInstance(toolModalEl);

    toolModal.show();
  }
};

// 重新載入目前的工具頁面（把同一個網址再指定給 iframe.src）
window.reloadGameToolIframe = function () {
  const iframe = document.getElementById("gameToolIframe");

  const indicator = document.getElementById("gameToolLoadingIndicator");

  if (iframe && window.currentGameToolUrl) {
    if (indicator) indicator.style.display = "block";

    iframe.src = window.currentGameToolUrl;
  }
};

// 另開新分頁；noopener,noreferrer 防止新頁面透過 window.opener 控制本站（安全做法）
window.openGameToolInNewTab = function () {
  if (window.currentGameToolUrl) {
    window.open(window.currentGameToolUrl, "_blank", "noopener,noreferrer");
  }
};

// 從工具視窗返回遊戲清單：關閉工具視窗、把 iframe 設成 about:blank 釋放記憶體，
// 等工具視窗的關閉動畫真的結束 (hidden.bs.modal) 再開遊戲庫
window.backToGameHub = function () {
  const toolModalEl = document.getElementById("gameToolModal");
  const iframe = document.getElementById("gameToolIframe");

  if (iframe) iframe.src = "about:blank"; // 釋放記憶體

  // 等工具視窗的關閉動畫真的結束 (hidden.bs.modal) 再開遊戲庫；
  // 用固定 150ms 會在動畫中途開新視窗，舊視窗結束時把 body 的 modal-open 一起拿掉。
  if (toolModalEl && toolModalEl.classList.contains("show")) {
    toolModalEl.addEventListener("hidden.bs.modal", () => window.openGameHubModal(), { once: true });
    bootstrap.Modal.getOrCreateInstance(toolModalEl).hide();
  } else {
    window.openGameHubModal();
  }
};

// 關閉工具視窗時清空 iframe，停止網站繼續在背景執行（例如影音）
window.closeGameToolViewer = function () {
  const iframe = document.getElementById("gameToolIframe");

  if (iframe) iframe.src = "about:blank";
};

// 開啟「新增自訂遊戲」表單視窗，並先把四個輸入框清空
window.openAddCustomGameModal = function () {
  const nameInput = document.getElementById("customGameNameInput");

  const urlInput = document.getElementById("customGameUrlInput");

  const tagsInput = document.getElementById("customGameTagsInput");

  const descInput = document.getElementById("customGameDescInput");

  if (nameInput) nameInput.value = "";

  if (urlInput) urlInput.value = "";

  if (tagsInput) tagsInput.value = "";

  if (descInput) descInput.value = "";

  const modalEl = document.getElementById("addCustomGameModal");

  if (modalEl) {
    const modal = bootstrap.Modal.getOrCreateInstance(modalEl);

    modal.show();
  }
};

// 儲存使用者自訂的遊戲/Wiki 卡片。名稱與網址必填；網址若沒有 http(s):// 開頭就自動補 https://。
// 標籤用逗號/空白分隔（沒填預設「自定義」）。存入 sessionStorage 的 web_library_custom_games。
window.saveCustomGame = function () {
  const nameInput = document.getElementById("customGameNameInput");

  const urlInput = document.getElementById("customGameUrlInput");

  const tagsInput = document.getElementById("customGameTagsInput");

  const descInput = document.getElementById("customGameDescInput");

  const title = nameInput ? nameInput.value.trim() : "";

  let url = urlInput ? urlInput.value.trim() : "";

  const tagsStr = tagsInput ? tagsInput.value.trim() : "";

  const desc = descInput ? descInput.value.trim() : "";

  if (!title || !url) {
    showToast(
      "請填寫遊戲名稱與工具網址！",
      "bi-exclamation-triangle text-warning",
    );

    return;
  }

  if (!url.startsWith("http://") && !url.startsWith("https://")) {
    url = "https://" + url;
  }

  const tags = tagsStr ? tagsStr.split(/[,，\s]+/).filter(Boolean) : ["自定義"];

  const newGame = {
    id: "custom_game_" + Date.now(),
    title,
    url,
    badge: "自定義",
    badgeClass: "bg-secondary text-white",
    tags,
    desc: desc || "使用者自定義加入之遊戲工具或 Wiki 資料庫。",
    isCustom: true,
  };

  try {
    const stored = JSON.parse(
      sessionStorage.getItem("web_library_custom_games") || "[]",
    );

    stored.push(newGame);

    sessionStorage.setItem("web_library_custom_games", JSON.stringify(stored));

    showToast(
      `🎉 已成功加入《${escapeHtml(title)}》至遊戲專區！`, // showToast 用 innerHTML，使用者輸入要先跳脫
      "bi-check-circle-fill text-success",
    );
    const modalEl = document.getElementById("addCustomGameModal");

    if (modalEl) {
      const modal = bootstrap.Modal.getInstance(modalEl);

      if (modal) modal.hide();
    }

    pushGameHubToServer();
    window.renderGameHubGrid();
  } catch (e) {
    showToast("儲存失敗：" + e.message, "bi-x-circle text-danger");
  }
};

// 刪除卡片：自訂卡片直接從清單移除；預設卡片因為寫死在程式裡，只能把 id 記到「隱藏清單」，
// 之後可用「恢復預設」(resetDefaultGames) 還原。
window.deleteGameHubCard = function (id, isCustom) {
  if (
    !confirm(
      isCustom
        ? "確定要刪除此自定義遊戲卡片嗎？"
        : "確定要從清單移除此預設遊戲卡片嗎？（之後可點擊上方「恢復預設」隨時還原）",
    )
  )
    return;

  try {
    if (isCustom) {
      let stored = JSON.parse(
        sessionStorage.getItem("web_library_custom_games") || "[]",
      );

      stored = stored.filter((g) => g.id !== id);

      sessionStorage.setItem("web_library_custom_games", JSON.stringify(stored));

      showToast("已刪除該自定義遊戲卡片", "bi-trash3 text-info");
    } else {
      let hidden = JSON.parse(
        sessionStorage.getItem("web_library_hidden_default_games") || "[]",
      );

      if (!hidden.includes(id)) {
        hidden.push(id);

        sessionStorage.setItem(
          "web_library_hidden_default_games",
          JSON.stringify(hidden),
        );
      }

      showToast(
        "已移除該預設遊戲卡片（可隨時點擊「恢復預設」還原）",
        "bi-trash3 text-warning",
      );
    }

    pushGameHubToServer();
    window.renderGameHubGrid();
  } catch (e) {
    console.error("移除遊戲卡片失敗:", e);
  }
};

// 恢復預設卡片：清掉「隱藏清單」即可，被移除的預設卡就會重新出現
window.resetDefaultGames = function () {
  sessionStorage.removeItem("web_library_hidden_default_games");

  showToast(
    "🎉 已成功恢復所有預設遊戲卡片！",
    "bi-arrow-counterclockwise text-success",
  );
  pushGameHubToServer();
  window.renderGameHubGrid();
};

// 當前漫畫一鍵收進書架（以書名判斷是否已收藏，避免重複）
window.toggleCurrentMangaToBookshelf = function () {
  const cur = mangaState.currentManga;
  if (!cur || !cur.title) {
    showToast("目前尚未開啟任何漫畫！", "bi-exclamation-circle text-info");
    return;
  }
  const shelf = window.getMangaBookshelf();
  if (shelf.some((b) => b.title === cur.title)) {
    showToast(`《${cur.title}》已在您的書架中！`, "bi-bookmark-check text-success");
    return;
  }
  shelf.unshift({
    title: cur.title,
    cover:
      cur.cover ||
      "https://images.unsplash.com/photo-1578632767115-351597cf2477?auto=format&fit=crop&w=400&q=80",
    tag: "已收藏",
  });
  window.saveMangaBookshelf(shelf);
  const isGuest = !resolveBookshelfUser();
  const guestHint = isGuest ? "（訪客模式不會保存，重新整理後會消失）" : "";
  showToast(`🎉 成功將《${cur.title}》收藏進條漫立體書架！${guestHint}`, "bi-star-fill text-warning");
};

// 當前小說一鍵收進書房 (全域通用：支援線上與本機電子書)
window.toggleCurrentNovelToBookshelf = async function () {
  if (!novelState.currentNovel || !novelState.currentNovel.title) {
    showToast("目前尚未開啟任何小說！", "bi-exclamation-circle text-info");

    return;
  }

  const cur = novelState.currentNovel;
  let shelf = window.getNovelBookshelf ? window.getNovelBookshelf() : [];

  if (shelf.some((b) => b.title === cur.title)) {
    showToast(
      `《${cur.title}》已在您的小說書房中！`,
      "bi-bookmark-check text-success",
    );

    return;
  }

  const isLocal = !!cur.isLocal;

  const bookId =
    cur.id ||
    (isLocal
      ? "local_" + cur.title.replace(/\s+/g, "_")
      : "online_" + cur.title);

  // 書架只存書名/封面等摘要，本機書的完整章節要靠 IndexedDB 才能日後再開，所以收藏前先確保寫入
  if (isLocal && novelState.chapters && novelState.chapters.length > 0) {
    await saveLocalNovelToDB({
      id: bookId,
      title: cur.title,
      chapters: novelState.chapters,
      isLocal: true,
      updatedAt: new Date().toISOString(),
    });
  }

  shelf.unshift({
    id: bookId,
    title: cur.title,
    cover:
      cur.cover ||
      "https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=400&q=80",
    tag: isLocal ? "本機上傳" : "線上輕小說",
    isLocal: isLocal,
    source: isLocal ? "local" : cur.source || "online",
  });

  if (window.saveNovelBookshelf) {
    window.saveNovelBookshelf(shelf);
  }

  const isNovelGuest = !resolveBookshelfUser();
  const novelGuestHint = isNovelGuest ? "（訪客模式不會保存，重新整理後會消失）" : "";
  showToast(
    `🎉 成功將${isLocal ? "本機小說" : "線上小說"}《${cur.title}》收藏進小說立體書房！${novelGuestHint}`,
    "bi-star-fill text-warning",
  );
};

// ==================== Docker 容器生命週期控制 (Port 8095) ====================

// 記住最近一次 Docker 指令的結果，給「執行紀錄」視窗顯示
let lastDockerOutput = { cmd: "", output: "", status: "" };

// Docker API 只開放給站台擁有者（伺服器有設 OWNER_USER 時），或沒設時只開放本機直接開的 8090；其他人會收到 401 / 403。
// 讀出伺服器給的說明文字；不是權限錯誤就回傳空字串。
async function readDockerDenied(res) {
  if (res.status !== 401 && res.status !== 403) return "";
  let msg = "";
  try {
    msg = (await res.json()).message || "";
  } catch (e) {}
  return msg || (res.status === 401 ? "請先以擁有者帳號登入" : "只有站台擁有者可以管理 Docker 容器");
}

/**
 * 向後端 /api/docker/status 詢問 Docker 容器狀態，更新導覽列的徽章。
 * @param {boolean} isManual 使用者手動按「檢測」時為 true，才跳出提示訊息
 * 用 AbortController + setTimeout 設定 2.5 秒逾時（fetch 本身沒有逾時功能，要自己中止）。
 * 若網站本身已經跑在 Docker 容器內（port 8095），就改顯示簡化版選單，
 * 並用 mode:"no-cors" 探測宿主機 8090 是否有開（no-cors 拿不到內容，但能連上就代表有開）。
 */
// 畫出 8095（容器內）用的簡化 Docker 選單。port8090Active：null=檢查中、true/false=宿主機 8090 有沒有開
function renderInDockerMenu(dropdownWrapper, port8090Active) {
  dropdownWrapper.innerHTML = `
            <div class="dropdown">
                <button class="btn btn-outline-success btn-sm d-flex align-items-center gap-1.5 px-2.5 py-1.5 dropdown-toggle" type="button" id="dockerMenuBtn" data-bs-toggle="dropdown" aria-expanded="false" title="Docker 容器運行中">
                    <i class="bi bi-hdd-network-fill text-success"></i>
                    <span class="d-none d-xl-inline">Docker</span>
                    <span class="badge bg-success-subtle text-success border border-success-subtle rounded-pill fs-xs">In Docker</span>
                </button>
                <ul class="dropdown-menu dropdown-menu-end shadow-sm wl-min-w-270" aria-labelledby="dockerMenuBtn">
                    <li><h6 class="dropdown-header d-flex justify-content-between align-items-center">
                        <span><i class="bi bi-box-seam me-1"></i> 當前容器狀態</span>
                        <span class="badge bg-success rounded-pill">運行中</span>
                    </h6></li>
                    <li class="px-3 py-2 text-muted small border-bottom">
                        <div class="fw-semibold text-dark"><i class="bi bi-check-circle-fill text-success me-1"></i> 🟢 容器運行中 (In Docker)</div>
                        <div class="fs-xs mt-1">目前正透過 Port 8095 Docker 容器瀏覽本圖書館。</div>
                    </li>
                    <li><h6 class="dropdown-header mt-1">宿主機本地伺服器 (Port 8090)</h6></li>
                    <li>
                        ${
                          port8090Active === null
                            ? `
                            <div class="dropdown-item d-flex align-items-center gap-2 py-2 text-muted wl-cursor-default">
                                <span class="spinner-border spinner-border-sm text-secondary"></span>
                                <div class="fw-semibold text-secondary">正在檢查 8090...</div>
                            </div>
                        `
                            : port8090Active
                            ? `
                            <a class="dropdown-item d-flex align-items-center gap-2 py-2 text-primary" href="http://localhost:8090" target="_blank">
                                <i class="bi bi-box-arrow-up-right fs-6"></i>
                                <div>
                                    <div class="fw-semibold">前往 8090 原生首頁</div>
                                    <div class="text-success fs-xs"><i class="bi bi-record-fill"></i> 🟢 8090 伺服器正在運行</div>
                                </div>
                            </a>
                        `
                            : `
                            <div class="dropdown-item d-flex align-items-center gap-2 py-2 text-muted wl-cursor-default-muted">
                                <i class="bi bi-slash-circle text-danger fs-6"></i>
                                <div>
                                    <div class="fw-semibold text-secondary">前往 8090 (目前未開啟)</div>
                                    <div class="text-danger fs-xs"><i class="bi bi-x-circle-fill"></i> 🔴 8090 本機尚未啟動 node</div>
                                </div>
                            </div>
                        `
                        }
                    </li>
                    <li><hr class="dropdown-divider my-1"></li>
                    <li class="px-3 py-1.5 text-secondary fs-xs">
                        <i class="bi bi-info-circle me-1"></i>如需關閉此容器，請在終端機輸入：<br>
                        <code class="text-dark bg-light px-1 py-0.5 rounded border">docker compose -p web-library stop</code>
                    </li>
                </ul>
            </div>
        `;
}

// 用 mode:"no-cors" 探測宿主機 8090 是否有開（拿不到內容，但能連上就代表有開），1.5 秒逾時
async function probeHost8090() {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 1500);
    await fetch("http://localhost:8090/api/docker/status", {
      method: "GET",
      mode: "no-cors",
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    return true;
  } catch (err) {
    return false;
  }
}

window.checkDockerStatus = async function (isManual = false) {
  const dropdownWrapper = document.getElementById("dockerDropdownWrapper");
  // 頁面上無 Docker 選單容器 (例如 ACG 專區) 時直接返回，避免多餘請求
  if (!dropdownWrapper) return;

  const badge = document.getElementById("dockerStatusBadge");
  const navBadge = document.getElementById("navDockerBadge");

  // 8095 一定是在 Docker 容器內：不等 API（第一次載入可能逾時而卡在完整管理選單），直接換成 In Docker 選單
  if (window.location.port === "8095") {
    renderInDockerMenu(dropdownWrapper, null);
    renderInDockerMenu(dropdownWrapper, await probeHost8090());
    return;
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2500);
    const res = await fetch("/api/docker/status", { signal: controller.signal });
    clearTimeout(timeoutId);
    const denied = await readDockerDenied(res);
    const isPort8095 = window.location.port === "8095";
    if (denied && !isPort8095) {
      if (badge) {
        badge.className = "badge bg-secondary rounded-pill";
        badge.textContent = res.status === 401 ? "需擁有者登入" : "無權限";
        badge.title = denied;
      }
      if (navBadge) navBadge.textContent = "8095";
      if (isManual) showToast(`Docker 管理：${denied}`, "bi-shield-lock text-warning");
      return;
    }
    // 8095（容器內）的 Docker API 停用，但能回應就代表容器在跑，照樣顯示下方的「In Docker」簡化選單
    if (!denied && !res.ok) throw new Error("伺服器未運行");
    const data = denied ? { inContainer: true } : await res.json();

    // 偵測是否運行在 8095 Docker 容器環境
    const inDocker = !!(data.inContainer || isPort8095);

    if (inDocker && dropdownWrapper) {
      renderInDockerMenu(dropdownWrapper, await probeHost8090());
      return;
    }

    // 一般 8090 宿主機環境：顯示完整的 Docker 管理控制台
    if (badge) {
      if (data.inContainer) {
        badge.className = "badge bg-success rounded-pill";
        badge.textContent = "容器運行中 (In Docker)";
      } else if (data.running) {
        badge.className = "badge bg-success rounded-pill";
        badge.textContent = "運行中 (Running)";
      } else if (data.exists) {
        badge.className = "badge bg-warning text-dark rounded-pill";
        badge.textContent = "已停止 (Stopped)";
      } else {
        badge.className = "badge bg-secondary rounded-pill";
        badge.textContent = "未建立 (Not Built)";
      }
    }
    if (navBadge) {
      navBadge.textContent = data.running ? "8095 (Up)" : "8095";
    }

    if (isManual) {
      showToast(
        `Docker 狀態：${badge ? badge.textContent : "檢測完成"}`,
        "bi-box-seam text-primary",
      );
    }
  } catch (e) {
    if (badge) {
      badge.className = "badge bg-secondary rounded-pill";
      badge.textContent = "離線 (8095)";
    }
  }
};
// 對後端 /api/docker/action 送出 Docker 操作指令（up 部署 / start / stop / restart / down 等）。
// "update" 在後端等同 "up"（會重新 build）。結果存到 lastDockerOutput 並開執行紀錄視窗；
// 後端連不上時，產生可直接複製到終端機執行的 docker compose 指令當替代方案。
window.executeDockerAction = async function (action) {
  const actionNames = {
    up: "一鍵部署並啟動 (Up)",
    update: "更新容器 (Update & Rebuild)",
    start: "啟動容器 (Start)",
    stop: "關閉容器 (Stop)",
    restart: "重啟容器 (Restart)",
    down: "移除容器 (Down)",
  };
  const title = actionNames[action] || action;

  showToast(
    `正在執行 Docker ${title}... 請稍候`,
    "bi-hourglass-split text-info",
  );

  try {
    const res = await fetch("/api/docker/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: action === "update" ? "up" : action }),
    });

    const denied = await readDockerDenied(res);
    if (denied) {
      showToast(`無法執行 Docker ${title}：${denied}`, "bi-shield-lock text-warning");
      return;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    if (data.inContainer) {
      lastDockerOutput = {
        cmd: data.command || `docker compose -p web-library ${action}`,
        output: data.output,
        status: "容器沙盒提示 (In Docker)",
      };

      showToast("當前正在 Docker 容器內部運行", "bi-box-seam text-primary");

      window.checkDockerStatus();
      window.openDockerLogsModal();

      return;
    }

    lastDockerOutput = {
      cmd: data.command || `docker compose ${action}`,
      output: data.output || (data.success ? "指令執行成功！" : data.message),
      status: data.success ? "成功 (Success)" : "警告/錯誤 (Error)",
    };

    if (data.success) {
      showToast(
        `Docker ${title} 成功完成！`,
        "bi-check-circle-fill text-success",
      );
    } else {
      showToast(
        `Docker 執行警報：${data.error || "請檢查日誌"}`,
        "bi-exclamation-triangle-fill text-warning",
      );
    }

    window.checkDockerStatus();
    window.openDockerLogsModal();
  } catch (e) {
    lastDockerOutput = {
      cmd: `docker compose -p web-library ${action === "up" || action === "update" ? "up -d --build" : action}`,
      output: `無法連線至本地後端 API (/api/docker/action)。\n原因：${e.message}\n\n【提示】若您正在離線瀏覽或伺服器尚未啟動，您可直接在終端機中執行：\n  docker compose -p web-library ${action === "up" || action === "update" ? "up -d --build" : action}`,
      status: "離線提示",
    };

    showToast(
      `後端未連線，已生成終端機指令`,
      "bi-info-circle text-secondary",
    );

    window.openDockerLogsModal();
  }
};

// 階段 5：Docker 選單「設定站長帳號」——讀／寫 .env 的 DOCKER_OWNER_USER（8095 的站長），容器已建立時後端會接著 up -d 套用
let dockerEnvInfo = null; // 最近一次 GET /api/docker/owner 的結果（站長＋本地 AI 設定）
async function loadDockerOwner() {
  const sub = document.getElementById("dockerOwnerSub");
  const aiSub = document.getElementById("dockerOllamaSub");
  try {
    const res = await fetch("/api/docker/owner");
    if (!res.ok) return null;
    const data = await res.json();
    dockerEnvInfo = data;
    if (sub) sub.textContent = data.owner ? `目前：${data.owner}` : "目前：未設定";
    if (aiSub && data.ollama) {
      const state = data.ollama.enabled ? "已開啟" : "已關閉";
      aiSub.textContent = data.ollama.enabled && !data.ollama.hostRunning ? `${state} · 這台電腦的 Ollama 沒在執行` : `${state}（只給站長）`;
    }
    const portSub = document.getElementById("dockerOllamaPortSub");
    if (portSub && data.ollama) {
      const port = dockerOllamaPort(data.ollama.url);
      portSub.textContent = `目前：${port}${data.ollama.hostRunning ? "（偵測到 Ollama）" : "（這個埠沒偵測到 Ollama）"}`;
    }
    return data.owner || "";
  } catch (_) {
    return null;
  }
}

window.toggleDockerOllama = async function () {
  if ((await loadDockerOwner()) === null || !dockerEnvInfo || !dockerEnvInfo.ollama) {
    showToast("只有在本機直接開 http://localhost:8090（或站長登入）時才能設定", "bi-shield-lock text-warning");
    return;
  }
  const { enabled, hostRunning } = dockerEnvInfo.ollama;
  const next = !enabled;
  const msg = next
    ? `開啟 8095 的本地 AI（Ollama）？\n只有站長帳號（目前：${dockerEnvInfo.owner || "未設定"}）能用。容器會自動重建（約數秒）。\n\n另外 Ollama 要在這台電腦開著，並設定環境變數 OLLAMA_HOST=0.0.0.0 後重開 Ollama，容器才連得到。`
    : "關閉 8095 的本地 AI（Ollama）？容器會自動重建（約數秒）。";
  if (!confirm(msg)) return;
  showToast("正在儲存並重建容器…", "bi-hourglass-split text-info");
  try {
    const res = await fetch("/api/docker/ollama", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: next }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      showToast(`設定失敗：${data.message || data.error || `HTTP ${res.status}`}`, "bi-exclamation-triangle-fill text-warning");
      return;
    }
    let text = next ? "本地 AI 已開啟" : "本地 AI 已關閉";
    text += data.applied ? "，8095 已重建套用" : `（${data.output}）`;
    if (next && !dockerEnvInfo.owner) text += "。提醒：還沒設定站長帳號，沒有人能用";
    else if (next && !hostRunning) text += "。這台電腦的 Ollama 目前沒在執行";
    showToast(text, "bi-check-circle-fill text-success");
    loadDockerOwner();
    window.checkDockerStatus();
  } catch (e) {
    showToast(`設定失敗：${e.message}`, "bi-exclamation-triangle-fill text-warning");
  }
};

// 從 DOCKER_OLLAMA_BASE_URL 取出埠號（沒設就是預設 11434）
function dockerOllamaPort(url) {
  try { return Number(new URL(url || "http://host.docker.internal:11434").port) || 11434; } catch (_) { return 11434; }
}

// Docker 選單「Ollama 埠號」：Ollama 不是跑在 11434 時在這裡改，後端改 .env 並重建 8095
window.setDockerOllamaPort = async function () {
  if ((await loadDockerOwner()) === null || !dockerEnvInfo || !dockerEnvInfo.ollama) {
    showToast("只有在本機直接開 http://localhost:8090（或站長登入）時才能設定", "bi-shield-lock text-warning");
    return;
  }
  const current = dockerOllamaPort(dockerEnvInfo.ollama.url);
  const input = prompt(
    `Ollama 的埠號（預設 11434）\n你的 Ollama 改跑在別的埠（例如 OLLAMA_HOST=0.0.0.0:11500）就填那個數字。\n容器會自動重建套用（約數秒）。\n\n目前：${current}`,
    String(current),
  );
  if (input === null) return;
  const port = Number(input.trim());
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    showToast("埠號要是 1～65535 的整數", "bi-exclamation-triangle-fill text-warning");
    return;
  }
  if (port === current) return;
  showToast("正在儲存並重建容器…", "bi-hourglass-split text-info");
  try {
    const res = await fetch("/api/docker/ollama", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ port }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      showToast(`設定失敗：${data.message || data.error || `HTTP ${res.status}`}`, "bi-exclamation-triangle-fill text-warning");
      return;
    }
    let text = `Ollama 埠號已改成 ${port}`;
    text += data.applied ? "，8095 已重建套用" : `（${data.output}）`;
    if (data.ollama && !data.ollama.hostRunning) text += `。這台電腦的 ${port} 埠目前沒偵測到 Ollama`;
    showToast(text, "bi-check-circle-fill text-success");
    loadDockerOwner();
    window.checkDockerStatus();
  } catch (e) {
    showToast(`設定失敗：${e.message}`, "bi-exclamation-triangle-fill text-warning");
  }
};

window.setDockerOwner = async function () {
  const current = await loadDockerOwner();
  if (current === null) {
    showToast("只有在本機直接開 http://localhost:8090（或站長登入）時才能設定", "bi-shield-lock text-warning");
    return;
  }
  const input = prompt(
    `設定 Docker（8095）的站長帳號\n設好後到 8095 註冊或登入同名帳號，就能用預設包後台、本地 AI。\n留空＝清除站長。容器已建立的話會自動重建套用（約數秒）。\n\n目前：${current || "未設定"}`,
    current,
  );
  if (input === null) return;
  const owner = input.trim();
  if (owner === current) return;
  showToast("正在儲存並重建容器…", "bi-hourglass-split text-info");
  try {
    const res = await fetch("/api/docker/owner", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ owner }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      showToast(`設定失敗：${data.message || data.error || `HTTP ${res.status}`}`, "bi-exclamation-triangle-fill text-warning");
      if (data.output) {
        lastDockerOutput = { cmd: data.command || "docker compose -p web-library up -d", output: data.output, status: "警告/錯誤 (Error)" };
        window.openDockerLogsModal();
      }
      return;
    }
    const who = data.owner ? `站長帳號已設為 ${data.owner}` : "已清除站長帳號";
    showToast(data.applied ? `${who}，8095 已重建套用` : `${who}（${data.output}）`, "bi-check-circle-fill text-success");
    loadDockerOwner();
    window.checkDockerStatus();
  } catch (e) {
    showToast(`設定失敗：${e.message}`, "bi-exclamation-triangle-fill text-warning");
  }
};

// 打開 Docker 選單時順便更新「目前站長」小字
document.addEventListener("show.bs.dropdown", (e) => {
  if (e.target && e.target.id === "dockerMenuBtn") loadDockerOwner();
});

// 移除容器是危險操作，先用 confirm 讓使用者確認（資料放在 ./data 目錄，不會被刪）
window.confirmDockerDown = function () {
  if (
    confirm(
      "確定要移除 (Down) Web Library Docker 容器嗎？\n（放心：./data 目錄中的書籤與帳號會完整保留，不會遺失）",
    )
  ) {
    window.executeDockerAction("down");
  }
};

// 顯示最近一次 Docker 指令與輸出；狀態含「成功」顯示綠色、含「錯誤」顯示紅色，其他藍色
window.openDockerLogsModal = function () {
  const modalEl = document.getElementById("dockerOutputModal");

  if (!modalEl) return;
  const cmdEl = document.getElementById("dockerOutputCmd");
  const contentEl = document.getElementById("dockerOutputContent");
  const badgeEl = document.getElementById("dockerOutputStatusBadge");

  if (cmdEl)
    cmdEl.textContent = `指令：${lastDockerOutput.cmd || "docker compose ..."}`;

  if (contentEl)
    contentEl.textContent =
      lastDockerOutput.output || "尚無執行紀錄，請從右上角選單派發操作。";

  if (badgeEl) {
    badgeEl.textContent = lastDockerOutput.status || "就緒";

    badgeEl.className = lastDockerOutput.status?.includes("成功")
      ? "badge bg-success"
      : lastDockerOutput.status?.includes("錯誤")
        ? "badge bg-danger"
        : "badge bg-primary";
  }

  const modal = bootstrap.Modal.getOrCreateInstance(modalEl);

  modal.show();
};

// 頁面載入後自動偵測一次 Docker 狀態（延遲 1.2 秒，等導覽列等元素先渲染好）；
// 8095 容器內則立刻切換選單，避免一開始先看到錯的管理選項
setTimeout(() => {
  if (typeof window.checkDockerStatus === "function") {
    window.checkDockerStatus();
  }
}, window.location.port === "8095" ? 0 : 1200);

// ==================== Task 2: 個人資料維護、頭像庫與偏好設定 ====================

// ==================== Spotlight 偏好套用函式 ====================
// 開啟/關閉滑鼠聚光燈特效：在 <body> 加/移除 spotlight-disabled 這個 class，由 CSS 決定是否顯示特效
window.applySpotlightPref = function(enabled) {
    if (enabled) {
        document.body.classList.remove('spotlight-disabled');
    } else {
        document.body.classList.add('spotlight-disabled');
    }
};

// ==================== 強化版個人資料彈窗與頭像持久化 (徹底解決頭像消失問題) ====================
// 內建頭像選項：每個有 id、名稱、Bootstrap Icons 圖示 HTML 與背景色。
// 使用者也可上傳自訂圖片，那種頭像會以 data:image/... (base64) 字串儲存。
const AVATAR_PRESETS = [
    { id: 'default', label: '預設頭像', icon: '<i class="bi bi-person-fill fs-4"></i>', bg: '#475569' },
    { id: 'avatar-1', label: '探索星際', icon: '<i class="bi bi-rocket-takeoff-fill fs-4"></i>', bg: '#3b82f6' },
    { id: 'avatar-2', label: '魔法精靈', icon: '<i class="bi bi-stars fs-4"></i>', bg: '#8b5cf6' },
    { id: 'avatar-3', label: '極速電競', icon: '<i class="bi bi-controller fs-4"></i>', bg: '#ec4899' },
    { id: 'avatar-4', label: '智慧閱讀', icon: '<i class="bi bi-book-half fs-4"></i>', bg: '#10b981' },
    { id: 'avatar-5', label: '咖啡時光', icon: '<i class="bi bi-cup-hot-fill fs-4"></i>', bg: '#f59e0b' },
    { id: 'avatar-6', label: '音律節奏', icon: '<i class="bi bi-music-note-beamed fs-4"></i>', bg: '#06b6d4' }
];

// 右上角導航列使用者頭像即時同步 (支援多設備雲端自動拉取與快取相容)
// avatar 可以是：內建頭像 id、圖片網址(http)、或 base64 圖片(data:image/)；不傳就從 sessionStorage 讀。
// 顯示完先畫一次，再背景向後端 /api/user/profile 查最新頭像（換裝置登入時自動補上）；
// _avatarSyncLock 是防重入鎖，避免同時發出多個請求。
function updateNavUserAvatar(avatar) {
    const wrapper = document.getElementById('navUserAvatarWrapper');
    if (!wrapper) return;
    // 登入身分 (sessionStorage.currentUser) 優先，避免剛登入時誤顯示預設帳號的頭像
    let loginUser = null;
    try { loginUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null')?.username; } catch (e) {}
    const effectiveUser = (loginUser || state.currentUser || 'guest').toLowerCase().trim();
    if (!avatar) {
        avatar = sessionStorage.getItem('web_library_custom_avatar_' + effectiveUser) || 'default';
    }
    if (avatar && (avatar.startsWith('data:image/') || avatar.startsWith('http'))) {
        wrapper.innerHTML = `<img src="${escapeHtml(avatar)}" class="wl-nav-avatar-img" alt="avatar">`;
    } else {
        const preset = AVATAR_PRESETS.find(p => p.id === avatar) || AVATAR_PRESETS[0];
        const iconHtml = (preset.icon || '<i class="bi bi-person-fill"></i>').replace(/fs-4/g, 'fs-6');
        wrapper.innerHTML = `<span data-style="width: 22px; height: 22px; border-radius: 50%; background: ${preset.bg}; color: #ffffff; display: inline-flex; align-items: center; justify-content: center; font-size: 11px; overflow: hidden;">${iconHtml}</span>`;
    }

    // 背景非同步向伺服器驗證與拉取最新使用者 Profile (若不同設備登入自動補齊自訂頭像)
    if (!window._avatarSyncLock && effectiveUser && effectiveUser !== '訪客' && effectiveUser !== 'guest') {
        window._avatarSyncLock = true;
        fetch(`/api/user/profile?username=${encodeURIComponent(effectiveUser)}`)
            .then(res => res.ok ? res.json() : null)
            .then(data => {
                window._avatarSyncLock = false;
                if (data && data.success && data.profile && data.profile.avatar) {
                    const serverAvatar = data.profile.avatar;
                    const cachedAvatar = sessionStorage.getItem('web_library_custom_avatar_' + effectiveUser);
                    if (serverAvatar && serverAvatar !== 'default' && serverAvatar !== cachedAvatar) {
                        sessionStorage.setItem('web_library_custom_avatar_' + effectiveUser, serverAvatar);
                        if (serverAvatar.startsWith('data:image/') || serverAvatar.startsWith('http')) {
                            wrapper.innerHTML = `<img src="${escapeHtml(serverAvatar)}" class="wl-nav-avatar-img" alt="avatar">`;
                        } else {
                            const preset = AVATAR_PRESETS.find(p => p.id === serverAvatar) || AVATAR_PRESETS[0];
                            const iconHtml = (preset.icon || '<i class="bi bi-person-fill"></i>').replace(/fs-4/g, 'fs-6');
                            wrapper.innerHTML = `<span data-style="width: 22px; height: 22px; border-radius: 50%; background: ${preset.bg}; color: #ffffff; display: inline-flex; align-items: center; justify-content: center; font-size: 11px; overflow: hidden;">${iconHtml}</span>`;
                        }
                    }
                }
            })
            .catch(() => { window._avatarSyncLock = false; });
    }
};

// 個人資料彈窗中的頭像大圖預覽
function updateProfileModalAvatarPreview(avatar) {
    const preview = document.getElementById('profileAvatarPreview');
    if (!preview) return;
    if (avatar && (avatar.startsWith('data:image/') || avatar.startsWith('http'))) {
        preview.innerHTML = `<img src="${escapeHtml(avatar)}" class="wl-avatar-cover-circle">`;
        preview.style.backgroundColor = 'transparent';
    } else {
        const preset = AVATAR_PRESETS.find(p => p.id === avatar) || AVATAR_PRESETS[0];
        preview.innerHTML = preset.icon;
        preview.style.backgroundColor = preset.bg;
        preview.style.color = '#ffffff';
    }
};

// 把使用者資料填進「個人資料」表單：暱稱、簡介、偏好（預設排序/分類/聚光燈），
// 並動態產生頭像選擇格（若有自訂上傳圖會排在最前面）。點頭像會更新隱藏欄位 profileSelectedAvatar 與預覽。
// 密碼欄位每次開啟都清空，避免殘留。
function populateProfileForm(profileData, savedCustomAvatar) {
    const userInput = document.getElementById('profileUsernameInput');
    const nameInput = document.getElementById('profileNameInput');
    const bioInput = document.getElementById('profileBioInput');
    const oldPwdInput = document.getElementById('profileOldPasswordInput');
    const newPwdInput = document.getElementById('profileNewPasswordInput');
    const confirmPwdInput = document.getElementById('profileConfirmPasswordInput');
    const displayUser = document.getElementById('profileModalDisplayUser');
    const userRole = document.getElementById('profileModalUserRole');
    const glowPrefSwitch = document.getElementById('profileCardGlowPref');

    if (userInput) userInput.value = profileData.username;
    if (nameInput) nameInput.value = profileData.name || profileData.username;
    if (bioInput) bioInput.value = profileData.bio || '';
    if (oldPwdInput) oldPwdInput.value = '';
    if (newPwdInput) newPwdInput.value = '';
    if (confirmPwdInput) confirmPwdInput.value = '';
    if (displayUser) displayUser.textContent = profileData.name || profileData.username;
    if (userRole) userRole.textContent = profileData.role || '個人帳號';
    const isSpotlightOn = sessionStorage.getItem('web_library_spotlight_pref') !== 'false';
    if (glowPrefSwitch) glowPrefSwitch.checked = isSpotlightOn;

    const curPrefUser = (profileData.username || sessionStorage.getItem('web_library_user') || 'guest').toLowerCase().trim();
    const savedSortPref = sessionStorage.getItem('web_library_default_sort_' + curPrefUser) || profileData.defaultSort || 'newest';
    const savedCatPref = sessionStorage.getItem('web_library_default_category_' + curPrefUser) || profileData.defaultCategory || 'all';

    const prefSortEl = document.getElementById('profileDefaultSortSelect');
    if (prefSortEl) {
        prefSortEl.value = (savedSortPref === 'custom' || savedSortPref === 'time-desc') ? 'newest' : savedSortPref;
        if (!prefSortEl.value) prefSortEl.value = 'newest';
    }

    const prefCatEl = document.getElementById('profileDefaultCategorySelect');
    if (prefCatEl) {
        prefCatEl.value = normalizeCategoryFilter(savedCatPref);
        if (!prefCatEl.value) prefCatEl.value = 'all';
    }
    const selectedAvatarInput = document.getElementById('profileSelectedAvatar');
    if (selectedAvatarInput) selectedAvatarInput.value = profileData.avatar;
    const avatarContainer = document.getElementById('avatarPickerContainer');
    if (avatarContainer) {
        avatarContainer.innerHTML = '';
        if (savedCustomAvatar) {
            const customBtn = document.createElement('div');
            customBtn.className = `avatar-choice-item ${profileData.avatar === savedCustomAvatar ? 'selected' : ''}`;
            customBtn.style.overflow = 'hidden';
            customBtn.title = '自訂上傳圖片';
            customBtn.innerHTML = `<img src="${escapeHtml(savedCustomAvatar)}" alt="custom avatar" class="wl-avatar-cover-circle">`;
            customBtn.onclick = () => {
                document.querySelectorAll('.avatar-choice-item').forEach(el => el.classList.remove('selected'));
                customBtn.classList.add('selected');
                document.getElementById('profileSelectedAvatar').value = savedCustomAvatar;
                updateProfileModalAvatarPreview(savedCustomAvatar);
            };
            avatarContainer.appendChild(customBtn);
        }

        AVATAR_PRESETS.forEach(av => {
            const btn = document.createElement('div');
            btn.className = `avatar-choice-item ${profileData.avatar === av.id ? 'selected' : ''}`;
            btn.style.backgroundColor = av.bg;
            btn.style.color = '#ffffff';
            btn.title = av.label;
            btn.innerHTML = av.icon;
            btn.onclick = () => {
                document.querySelectorAll('.avatar-choice-item').forEach(el => el.classList.remove('selected'));
                btn.classList.add('selected');
                document.getElementById('profileSelectedAvatar').value = av.id;
                updateProfileModalAvatarPreview(av.id);
            };
            avatarContainer.appendChild(btn);
        });
    }

    updateProfileModalAvatarPreview(profileData.avatar || 'default');
}

// 開啟「編輯個人資料」視窗。訪客不能改。
// 策略：先用本機資料（sessionStorage 的 registeredUsers）立刻填表並顯示，不讓使用者等；
// 同時背景向後端抓最新資料，抓到後再重填一次（後端沒開就靜默略過）。
window.openEditProfileModal = function() {
    const modalEl = document.getElementById('editProfileModal');
    if (!modalEl) {
        console.warn('editProfileModal not found');
        return;
    }

    // 用已解析的登入身分；過去預設 'admin' 會讓使用者的修改被存進 admin 帳號
    const username = state.currentUser || sessionStorage.getItem('web_library_user');
    if (!username || username === 'guest' || username === '訪客') {
        showToast('訪客模式無法修改個人資料，請先登入', 'bi-info-circle text-info');
        return;
    }
    let savedCustomAvatar = sessionStorage.getItem('web_library_custom_avatar_' + username);

    let profileData = {
        username: username,
        name: username,
        bio: '',
        avatar: savedCustomAvatar || 'default',
        role: '本地使用者',
        defaultSort: 'custom',
        defaultCategory: 'all'
    };

    try {
        const list = JSON.parse(sessionStorage.getItem('registeredUsers') || '[]');
        const local = list.find(u => (u.username || '').toLowerCase() === username.toLowerCase());
        if (local) {
            profileData.name = local.name || local.username;
            profileData.bio = local.bio || '';
            profileData.avatar = savedCustomAvatar || local.avatar || 'default';
            profileData.role = local.role || '本地使用者';
        }
    } catch (_) {}

    // 立即填表並立即顯示，杜絕任何卡死無反應
    populateProfileForm(profileData, savedCustomAvatar);
    const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
    modal.show();

    // 背景非同步同步後端最新設定 (若服務未啟動則自動跳過)
    fetch(`/api/user/profile?username=${encodeURIComponent(username)}`)
        .then(res => res.ok ? res.json() : null)
        .then(data => {
            if (data && data.success && data.profile) {
                profileData = { ...profileData, ...data.profile };
                if (savedCustomAvatar && (!profileData.avatar || profileData.avatar === 'default' || profileData.avatar === 'avatar-1')) {
                    profileData.avatar = savedCustomAvatar;
                }
                // 伺服器上存的是自訂圖片 → 也放進下方頭像選單 (新分頁 sessionStorage 是空的)
                const serverAvatar = profileData.avatar || '';
                if (serverAvatar.startsWith('data:image') || serverAvatar.startsWith('http')) {
                    savedCustomAvatar = serverAvatar;
                    sessionStorage.setItem('web_library_custom_avatar_' + username, serverAvatar);
                }
                populateProfileForm(profileData, savedCustomAvatar);
            }
        })
        .catch(() => {});
};

/**
 * 儲存個人資料表單（表單 submit 時呼叫）。
 * 步驟：讀欄位 -> 先把偏好（預設排序/分類）存好並立即套用到首頁 -> 驗證（暱稱必填、
 * 新密碼至少 4 字且兩次相同）-> POST /api/user/profile 存到後端 ->
 * 不論後端成功與否，也同步寫進本地 registeredUsers（後端離線時的備援）-> 更新導覽列與頭像。
 * 另有一個小彩蛋：新密碼和舊密碼一樣時會跳出彩蛋視窗。
 */
window.saveUserProfile = async function(e) {
    if (e && e.preventDefault) e.preventDefault();
    const saveBtn = document.getElementById('saveProfileBtn');
    const statusEl = document.getElementById('profileSaveStatus');
    const username = document.getElementById('profileUsernameInput')?.value || sessionStorage.getItem('web_library_user');
    const name = document.getElementById('profileNameInput')?.value.trim();
    const bio = document.getElementById('profileBioInput')?.value.trim();

    // 嚴格讀取選取的頭像，絕不可遺失自訂圖片
    let avatar = document.getElementById('profileSelectedAvatar')?.value;
    if (!avatar) {
        avatar = sessionStorage.getItem('web_library_custom_avatar_' + username) || 'default';
    }

    const oldPassword = document.getElementById('profileOldPasswordInput')?.value;
    const newPassword = document.getElementById('profileNewPasswordInput')?.value;
    const confirmPassword = document.getElementById('profileConfirmPasswordInput')?.value;
    const defaultSort = document.getElementById('profileDefaultSortSelect')?.value || 'newest';
    const defaultCategory = document.getElementById('profileDefaultCategorySelect')?.value || 'all';
    const glowPref = document.getElementById('profileCardGlowPref')?.checked;

    // 同步儲存個人首頁書籤偏好
    const curSaveUser = (username || sessionStorage.getItem('web_library_user') || 'guest').toLowerCase().trim();
    sessionStorage.setItem('web_library_default_sort_' + curSaveUser, defaultSort);
    sessionStorage.setItem('web_library_default_category_' + curSaveUser, defaultCategory);

    // 即時套用至當前首頁狀態與 UI
    state.sortMode = defaultSort;
    state.activeCategory = defaultCategory;

    const curSortSelect = document.getElementById('sortSelect');
    if (curSortSelect) {
        curSortSelect.value = (defaultSort === 'custom' || defaultSort === 'time-desc') ? 'newest' : defaultSort;
        if (!curSortSelect.value) curSortSelect.value = 'newest';
    }

    const curCategoryNav = document.getElementById('categoryNav');
    if (curCategoryNav) {
        curCategoryNav.querySelectorAll('.nav-link').forEach((l) => {
            if (l.getAttribute('data-category') === defaultCategory) {
                l.classList.add('active');
            } else {
                l.classList.remove('active');
            }
        });
    }

    renderBookmarks();
    // 比對是否設定了相同的密碼 (含目前密碼、已有密碼或預設密碼)
    const curRegList = JSON.parse(sessionStorage.getItem('registeredUsers') || '[]');
    const curTargetUser = curRegList.find(u => (u.username || '').toLowerCase() === username.toLowerCase());
    const existingPwdVal = curTargetUser?.password || '';
    const isSamePassword = !!newPassword && (
        (oldPassword && newPassword === oldPassword) ||
        (existingPwdVal && newPassword === existingPwdVal) ||
        (!existingPwdVal && !oldPassword && (newPassword === '123456' || newPassword === 'admin'))
    );

    if (!name) {
        alert('請填寫顯示暱稱');
        return;
    }

    if (newPassword) {
        if (newPassword.length < 4) {
            alert('新密碼長度至少需 4 個字元');
            return;
        }
        if (newPassword !== confirmPassword) {
            alert('兩次輸入的新密碼不一致，請再次確認');
            return;
        }
    }

    // 儲存 Spotlight 偏好開關
    sessionStorage.setItem('web_library_spotlight_pref', glowPref ? 'true' : 'false');
    applySpotlightPref(glowPref);

    if (saveBtn) saveBtn.disabled = true;
    if (statusEl) statusEl.textContent = '正在儲存資料...';

    try {
        let savedSuccess = false;
        try {
            const res = await fetch('/api/user/profile', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    username,
                    name,
                    bio,
                    avatar,
                    oldPassword,
                    newPassword,
                    defaultSort,
                    defaultCategory,
                    spotlightPref: !!glowPref
                })
            });
            const data = await res.json();
            if (res.ok && data.success) {
                savedSuccess = true;
            } else if (!res.ok) {
                alert(data.message || '儲存失敗，請檢查密碼是否正確');
                if (saveBtn) saveBtn.disabled = false;
                if (statusEl) statusEl.textContent = '';
                return;
            }
        } catch (netErr) {
            console.log('後端離線，轉由本地帳號庫同步儲存');
        }

        // 本地註冊清單同步持久化
        const list = JSON.parse(sessionStorage.getItem('registeredUsers') || '[]');
        const target = list.find(u => (u.username || '').toLowerCase() === username.toLowerCase());
        if (target) {
            target.name = name;
            target.bio = bio;
            target.avatar = avatar;
            if (newPassword) {
                target.password = newPassword;
            }
            target.defaultSort = defaultSort;
            target.defaultCategory = defaultCategory;
            sessionStorage.setItem('registeredUsers', JSON.stringify(list));
            savedSuccess = true;
        }

        // 若為自訂上傳圖片，雙保險寫入獨立持久化
        if (avatar && (avatar.startsWith('data:image') || avatar.startsWith('http'))) {
            sessionStorage.setItem('web_library_custom_avatar_' + username, avatar);
        }

        if (savedSuccess) {
            const navUserName = document.getElementById('currentUsernameDisplay');
            if (navUserName) navUserName.textContent = name;
            const topNavUser = document.getElementById('navUsername');
            if (topNavUser) topNavUser.textContent = name;

            // 右上角導覽列頭像即時同步
            updateNavUserAvatar(avatar);

            const modalEl = document.getElementById('editProfileModal');
            if (modalEl) {
                const modal = bootstrap.Modal.getInstance(modalEl);
                if (modal) modal.hide();
            }

            if (isSamePassword) {
                // 觸發大字報彩蛋 Modal！
                const easterEggModalEl = document.getElementById('samePasswordEasterEggModal');
                if (easterEggModalEl) {
                    const easterEggModal = bootstrap.Modal.getOrCreateInstance(easterEggModalEl);
                    easterEggModal.show();
                } else {
                    showToast('🎉 哈哈！你用了跟原本一模一樣的密碼！個人資料已更新。', 'bi-emoji-laughing text-warning');
                }
            } else {
                showToast('個人資料與偏好設定已成功更新！');
            }
        }
    } catch (err) {
        alert('儲存過程發生錯誤: ' + err.message);
    } finally {
        if (saveBtn) saveBtn.disabled = false;
        if (statusEl) statusEl.textContent = '';
    }
};

// 處理自訂頭像上傳：檢查是圖片 -> FileReader 讀成 data URL -> 用 <canvas> 從正中央裁成正方形，
// 縮成 128x128 並轉 JPEG(品質 0.85)，這樣存起來的 base64 字串很小，不會塞爆儲存空間。
// 按「儲存個人資料」後才會真正寫到後端。
window.handleCustomAvatarUpload = function(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
        alert('請選擇有效的圖片檔案 (JPG / PNG / WebP)');
        return;
    }

    const reader = new FileReader();
    reader.onload = function(e) {
        const img = new Image();
        img.onload = function() {
            const canvas = document.createElement('canvas');
            const size = 128;
            canvas.width = size;
            canvas.height = size;
            const ctx = canvas.getContext('2d');
            const minDim = Math.min(img.width, img.height);
            const sx = (img.width - minDim) / 2;
            const sy = (img.height - minDim) / 2;
            ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);
            const base64Url = canvas.toDataURL('image/jpeg', 0.85);

            // 寫入當前選中值與本地持久化
            const username = state.currentUser || sessionStorage.getItem('web_library_user');
            sessionStorage.setItem('web_library_custom_avatar_' + username, base64Url);

            document.querySelectorAll('.avatar-choice-item').forEach(el => el.classList.remove('selected'));
            document.getElementById('profileSelectedAvatar').value = base64Url;
            updateProfileModalAvatarPreview(base64Url);

            // 即刻反映在右上角頭像預覽
            updateNavUserAvatar(base64Url);

            showToast('已載入自訂圖片！點擊下方「儲存個人資料」即可永久生效');
        };
        img.src = e.target.result;
    };
    reader.readAsDataURL(file);
};

// ==================== 獨立飄浮層疊書頁 3D 翻頁動效 (Stacked Floating Pages Flip) ====================
// 「關於本站」書本視窗共 5 頁（Chapter 01~05；05 是在自己電腦架設的步驟），currentFloatingPage 是目前頁碼
let currentFloatingPage = 1;
const TOTAL_FLOATING_PAGES = 5;

const FLOATING_PAGE_META = [
    { badge: 'Chapter 01', title: '📖 本站緣起與設計初衷' },
    { badge: 'Chapter 02', title: '🚀 全端架構與重大版本演進歷程' },
    { badge: 'Chapter 03', title: '🧩 核心功能架構與開源生態整合' },
    { badge: 'Chapter 04', title: '🔮 未來版本展望與規劃藍圖 (Roadmap)' },
    { badge: 'Chapter 05', title: '🖥️ 在自己電腦架設' }
];

// 開啟「關於本站」書本視窗：重置回第 1 頁，其他頁隱藏，並用 GSAP 把動畫位置/旋轉歸零
window.openAboutBookModal = function() {
    const modalEl = document.getElementById('aboutBookModal');
    if (!modalEl) return;
    currentFloatingPage = 1;
    updateFloatingPageMeta();
    for (let i = 1; i <= TOTAL_FLOATING_PAGES; i++) {
        const p = document.getElementById(`bookPage${i}`);
        if (p) {
            p.classList.toggle('d-none', i !== 1);
            if (typeof gsap !== 'undefined') {
                gsap.set(p, { x: 0, y: 0, rotation: 0, scale: 1, opacity: 1 });
            }
        }
    }
    const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
    modal.show();
};

// 擬真紙張飄飛音效合成器 (Web Audio API 合成，零外部依賴)
// 原理：產生 0.12 秒的隨機白噪音，音量隨時間指數衰減（像「沙」一聲），
// 再通過帶通濾波器(bandpass, 800Hz)只留下類似紙張摩擦的頻段，最後接到喇叭輸出。
// 瀏覽器不支援或被自動播放政策擋住時，try/catch 會靜默忽略，不影響翻頁。
function playPageFlipSound() {
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const bufferSize = ctx.sampleRate * 0.12;
        const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
            data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.035));
        }
        const noise = ctx.createBufferSource();
        noise.buffer = buffer;
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(800, ctx.currentTime);
        filter.Q.setValueAtTime(3.0, ctx.currentTime);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.12, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
        noise.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        noise.start();
    } catch (_) {}
}

// 翻頁動畫進行中的旗標：動畫還沒跑完時忽略新的翻頁點擊，避免動畫疊在一起
let isFloatingPageAnimating = false;

// 隨機多方向物理航線庫 (Random Trajectory Matrix)
// 每筆是「書頁飛出畫面的終點」：x/y 位移(px)、旋轉角度、縮放。下一頁時隨機抽一條。
const FLOATING_PAGE_FLIGHT_TRAJECTORIES = [
    { id: 'top-left',     x: -1200, y: -260, rotation: -32, scale: 0.65 },
    { id: 'top-right',    x: 1200,  y: -260, rotation: 32,  scale: 0.65 },
    { id: 'bottom-left',  x: -1150, y: 280,  rotation: -22, scale: 0.68 },
    { id: 'bottom-right', x: 1150,  y: 280,  rotation: 22,  scale: 0.68 },
    { id: 'far-left',     x: -1300, y: -50,  rotation: -26, scale: 0.70 },
    { id: 'far-right',    x: 1300,  y: -50,  rotation: 26,  scale: 0.70 }
];
window.floatingPageFlightHistory = window.floatingPageFlightHistory || {};

/**
 * 書本翻頁動畫。direction：+1 下一頁、-1 上一頁（頭尾會循環）。
 * 下一頁：複製(cloneNode)目前頁面當「飛行替身」，用 GSAP 時間軸讓它飛出畫面並淡出，
 *   同時底下的主卡片已換成新頁面內容，從歪斜的毛玻璃狀態回正。
 * 上一頁：反過來，從當初飛出去的方向(記在 floatingPageFlightHistory)飛回中央。
 * 沒有載入 GSAP 動畫庫時，直接切換頁面不做動畫（降級處理）。
 */
window.flipFloatingPage = function(direction) {
    if (isFloatingPageAnimating) return;
    let targetPage = currentFloatingPage + direction;
    if (targetPage > TOTAL_FLOATING_PAGES) {
        targetPage = 1;
    } else if (targetPage < 1) {
        targetPage = TOTAL_FLOATING_PAGES;
    }
    const oldPageEl = document.getElementById(`bookPage${currentFloatingPage}`);
    const newPageEl = document.getElementById(`bookPage${targetPage}`);
    const mainCard = document.getElementById('floatingBookMain');
    const stack1 = document.getElementById('stackedCard1');
    isFloatingPageAnimating = true;
    playPageFlipSound();

    if (typeof gsap !== 'undefined' && oldPageEl && newPageEl && mainCard) {
        const isDark = document.body.getAttribute('data-bs-theme') === 'dark' || document.body.classList.contains('dark-theme');
        const activeCardBg = isDark ? '#1e293b' : '#ffffff';
        const frostedBg = isDark ? 'rgba(30, 41, 59, 0.85)' : 'rgba(255, 255, 255, 0.78)';

        if (direction > 0) {
            // === 下一頁：當前白頁沿隨機方向（左上/右上/左下/右下等）飛向螢幕深處 ===
            // 隨機抽選一條航線並記錄在歷史中
            const traj = FLOATING_PAGE_FLIGHT_TRAJECTORIES[Math.floor(Math.random() * FLOATING_PAGE_FLIGHT_TRAJECTORIES.length)];
            window.floatingPageFlightHistory[currentFloatingPage] = traj;

            const flyingClone = mainCard.cloneNode(true);
            flyingClone.id = 'floatingBookFlyingClone';
            flyingClone.style.position = 'absolute';
            flyingClone.style.top = '0';
            flyingClone.style.left = '0';
            flyingClone.style.width = mainCard.offsetWidth + 'px';
            flyingClone.style.height = mainCard.offsetHeight + 'px';
            flyingClone.style.zIndex = '15';
            flyingClone.style.pointerEvents = 'none';
            flyingClone.style.boxSizing = 'border-box';
            mainCard.parentNode.appendChild(flyingClone);

            // 主卡片在底層即時切換為目標頁面內容，並以毛玻璃堆疊姿態就位
            currentFloatingPage = targetPage;
            updateFloatingPageMeta();
            oldPageEl.classList.add('d-none');
            newPageEl.classList.remove('d-none');
            const mainBody = mainCard.querySelector('.card-body');
            if (mainBody) mainBody.scrollTop = 0;

            gsap.set(mainCard, {
                x: -18,
                y: -12,
                rotation: -3.2,
                scale: 0.98,
                opacity: 0.86,
                backgroundColor: frostedBg,
                zIndex: 4
            });

            const tl = gsap.timeline({
                onComplete: () => {
                    flyingClone.remove();
                    gsap.set(mainCard, { clearProps: 'all' });
                    if (stack1) gsap.set(stack1, { clearProps: 'all' });
                    const cb = mainCard.querySelector('.card-body');
                    if (cb) cb.scrollTop = 0;
                    isFloatingPageAnimating = false;
                }
            });

            // 1. 克隆白頁沿隨機方向飛向畫面外 (放慢至 0.86s，優雅飄揚，呼吸感極致)
            tl.to(flyingClone, {
                x: traj.x,
                y: traj.y,
                rotation: traj.rotation,
                scale: traj.scale,
                opacity: 0,
                duration: 0.86,
                ease: "power2.inOut"
            }, 0);

            // 2. 底下原本歪斜堆疊的書頁向中央回正歸位，並順暢漸變轉為實體白色主頁 (放慢至 0.82s)
            tl.to(mainCard, {
                x: 0,
                y: 0,
                rotation: 0,
                scale: 1,
                opacity: 1,
                backgroundColor: activeCardBg,
                duration: 0.82,
                ease: "power2.out"
            }, 0.05);

            if (stack1) {
                tl.fromTo(stack1, { scale: 0.96 }, { scale: 0.98, duration: 0.78, ease: "power1.out" }, 0.05);
            }
        } else {
            // === 上一頁：從當初飛出去的隨機方向「由畫面外」優雅俯衝飄回中央 ===
            // 讀取該頁飛出的航線，若無紀錄則自外部隨機方向飛入
            const originTraj = window.floatingPageFlightHistory[targetPage] || FLOATING_PAGE_FLIGHT_TRAJECTORIES[Math.floor(Math.random() * FLOATING_PAGE_FLIGHT_TRAJECTORIES.length)];

            currentFloatingPage = targetPage;
            updateFloatingPageMeta();
            oldPageEl.classList.add('d-none');
            newPageEl.classList.remove('d-none');
            const mainBody = mainCard.querySelector('.card-body');
            if (mainBody) mainBody.scrollTop = 0;

            // 建立由畫面外飛回的頁面克隆
            const incomingFlyer = mainCard.cloneNode(true);
            incomingFlyer.id = 'floatingBookIncomingFlyer';
            incomingFlyer.style.position = 'absolute';
            incomingFlyer.style.top = '0';
            incomingFlyer.style.left = '0';
            incomingFlyer.style.width = mainCard.offsetWidth + 'px';
            incomingFlyer.style.height = mainCard.offsetHeight + 'px';
            incomingFlyer.style.zIndex = '15';
            incomingFlyer.style.pointerEvents = 'none';
            incomingFlyer.style.boxSizing = 'border-box';
            mainCard.parentNode.appendChild(incomingFlyer);

            // 暫時還原主卡片顯示剛才的頁面，沉入毛玻璃堆疊
            oldPageEl.classList.remove('d-none');
            newPageEl.classList.add('d-none');

            // 關鍵：將 incomingFlyer 定位在當初飛出去的螢幕極外側起點
            gsap.set(incomingFlyer, {
                x: originTraj.x,
                y: originTraj.y,
                rotation: originTraj.rotation,
                scale: originTraj.scale,
                opacity: 0
            });

            const tl = gsap.timeline({
                onComplete: () => {
                    incomingFlyer.remove();
                    oldPageEl.classList.add('d-none');
                    newPageEl.classList.remove('d-none');
                    gsap.set(mainCard, { clearProps: 'all' });
                    if (stack1) gsap.set(stack1, { clearProps: 'all' });
                    const cb = mainCard.querySelector('.card-body');
                    if (cb) cb.scrollTop = 0;
                    isFloatingPageAnimating = false;
                }
            });

            // 1. 上一頁自畫面外該方向「真・俯衝飄回」至中央 (放慢至 0.96s，超柔順慢速滑行著陸，杜絕倒帶與抽動感)
            tl.to(incomingFlyer, {
                x: 0,
                y: 0,
                rotation: 0,
                scale: 1,
                opacity: 1,
                duration: 0.96,
                ease: "power3.out"
            }, 0);

            // 2. 當前白頁平滑轉為毛玻璃，柔順沉入下方堆疊 (放慢至 0.88s)
            tl.to(mainCard, {
                x: -18,
                y: -12,
                rotation: -3.2,
                scale: 0.98,
                opacity: 0.86,
                backgroundColor: frostedBg,
                duration: 0.88,
                ease: "power2.inOut"
            }, 0);

            if (stack1) {
                tl.fromTo(stack1, { scale: 0.98 }, { scale: 0.96, duration: 0.82, ease: "power1.inOut" }, 0.05);
            }
        }
    } else {
        if (oldPageEl) oldPageEl.classList.add('d-none');
        if (newPageEl) newPageEl.classList.remove('d-none');
        currentFloatingPage = targetPage;
        updateFloatingPageMeta();
        isFloatingPageAnimating = false;
    }
};

// 更新書本視窗的章節徽章、標題、頁碼、「下一頁」按鈕文字（最後一頁會變成「回首頁」），
// 以及底部圓點指示器（目前頁放大成藍色）。
function updateFloatingPageMeta() {
    const badgeEl = document.getElementById('aboutPageBadge');
    const titleEl = document.getElementById('aboutPageTitle');
    const pageNumEl = document.getElementById('aboutPageNumberBadge');
    const prevBtn = document.getElementById('bookPrevPageBtn');
    const nextBtn = document.getElementById('bookNextPageBtn');
    const meta = FLOATING_PAGE_META[currentFloatingPage - 1];
    if (badgeEl) badgeEl.textContent = meta.badge;
    if (titleEl) titleEl.textContent = meta.title;
    if (pageNumEl) pageNumEl.textContent = `頁碼 ${currentFloatingPage} / ${TOTAL_FLOATING_PAGES}`;

    if (prevBtn) prevBtn.disabled = false;
    if (nextBtn) {
        nextBtn.disabled = false;
        if (currentFloatingPage === TOTAL_FLOATING_PAGES) {
            nextBtn.innerHTML = '下一頁 (回首頁) <i class="bi bi-arrow-repeat ms-1"></i>';
        } else {
            nextBtn.innerHTML = '下一頁 <i class="bi bi-chevron-right ms-1"></i>';
        }
    }
    const indicators = document.querySelectorAll('#bookPageIndicators span');
    indicators.forEach((dot, idx) => {
        if (idx === currentFloatingPage - 1) {
            dot.className = 'badge bg-primary rounded-circle p-1';
            dot.style.transform = 'scale(1.35)';
        } else {
            dot.className = 'badge bg-secondary-subtle text-secondary rounded-circle p-1';
            dot.style.transform = 'scale(1)';
        }
    });
}

// ==================== 全域深色模式主題管理 (Dark / Light Mode) ====================
// 套用主題：theme 為 'dark' 或 'light'。同時設定 Bootstrap 5 的 data-bs-theme 屬性（讓 Bootstrap
// 元件自動換色）、自訂的 data-theme 與 body 的 dark-theme class（給本站自己的 CSS 用），並更新按鈕圖示。
function applyThemeMode(theme) {
    const htmlEl = document.documentElement;
    const bodyEl = document.body;
    const isDark = (theme === 'dark');

    // 色系(data-palette)由 <head> 的外觀初始化腳本先設好；這裡只補防呆，不覆蓋使用者選的色系
    if (!htmlEl.getAttribute('data-palette')) htmlEl.setAttribute('data-palette', 'oak');

    if (isDark) {
        htmlEl.setAttribute('data-bs-theme', 'dark');
        htmlEl.setAttribute('data-theme', 'dark');
        bodyEl.classList.add('dark-theme');
    } else {
        htmlEl.setAttribute('data-bs-theme', 'light');
        htmlEl.setAttribute('data-theme', 'light');
        bodyEl.classList.remove('dark-theme');
    }

    const themeBtn = document.getElementById('themeToggleBtn');
    if (themeBtn) {
        themeBtn.innerHTML = isDark
            ? '<i class="bi bi-sun-fill text-warning fs-5"></i>'
            : '<i class="bi bi-moon-stars-fill text-secondary fs-5"></i>';
        themeBtn.title = isDark ? '切換為淺色模式' : '切換為深色模式';
    }
};

// 套用色系：palette 為 oak / walnut / birch / classic。只改 <html> 的 data-palette，所有顏色靠 CSS 變數即時換掉，
// 不重新整理頁面、不重跑 GSAP。訪客記在 sessionStorage 的 web_library_palette；登入者同步更新 currentUser.palette
// (寫回伺服器 profile 的部分留給「外觀與版面」設定抽屜做)。回傳實際套用的色系。
const APPEARANCE_PALETTES = ['oak', 'walnut', 'birch', 'classic'];
function applyPalette(palette) {
    const p = APPEARANCE_PALETTES.includes(palette) ? palette : 'oak';
    document.documentElement.setAttribute('data-palette', p);
    try {
        const user = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
        if (user && user.token) {
            user.palette = p;
            sessionStorage.setItem('currentUser', JSON.stringify(user));
        } else {
            sessionStorage.setItem('web_library_palette', p);
        }
    } catch (e) {}
    return p;
}
window.applyPalette = applyPalette;

// 切換深/淺色：讀目前主題、反轉後套用，並記到 sessionStorage 的 web_library_theme
function toggleThemeMode() {
    const htmlEl = document.documentElement;
    const bodyEl = document.body;
    const currentTheme = htmlEl.getAttribute('data-bs-theme') || (bodyEl.classList.contains('dark-theme') ? 'dark' : 'light');
    const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
    window.applyThemeMode(newTheme);
    sessionStorage.setItem('web_library_theme', newTheme);
};

// 頁面載入時還原上次的主題（預設淺色）
function initThemeMode() {
    const savedTheme = sessionStorage.getItem('web_library_theme') || 'light';
    window.applyThemeMode(savedTheme);
};
// 密碼強度計：依長度(>=4、>=8)、大小寫混合、含數字、含特殊符號累加分數(滿分 100)，
// 分數 <40 紅色偏弱、<75 黃色良好、其餘綠色極高，顯示在進度條與文字上。val 是目前輸入的密碼。
window.checkPasswordStrength = function(val) {
    const bar = document.getElementById('pwdStrengthBar');
    const text = document.getElementById('pwdStrengthText');
    if (!bar || !text) return;
    if (!val) {
        bar.style.width = '0%';
        bar.className = 'progress-bar bg-danger';
        text.textContent = '強度：尚未輸入';
        text.className = 'text-muted fs-xs';
        return;
    }
    let score = 0;
    if (val.length >= 4) score += 20;
    if (val.length >= 8) score += 30;
    if (/[a-z]/.test(val) && /[A-Z]/.test(val)) score += 20;
    if (/[0-9]/.test(val)) score += 15;
    if (/[^a-zA-Z0-9]/.test(val)) score += 15;
    bar.style.width = Math.min(score, 100) + '%';
    if (score < 40) {
        bar.className = 'progress-bar bg-danger';
        text.textContent = '強度：偏弱 (建議混合數字或英文)';
        text.className = 'text-danger fs-xs fw-semibold';
    } else if (score < 75) {
        bar.className = 'progress-bar bg-warning';
        text.textContent = '強度：良好 (已達標，可加入特殊符號)';
        text.className = 'text-warning-emphasis fs-xs fw-semibold';
    } else {
        bar.className = 'progress-bar bg-success';
        text.textContent = '強度：極高 (堅不可摧 🛡️)';
        text.className = 'text-success fs-xs fw-semibold';
    }
};

// ==================== React Bits Spotlight 跟隨與 3D 阻尼微動效 ====================
// 聚光燈跟隨滑鼠特效：滑鼠移到 .spotlight-card 卡片上時，把滑鼠在卡片內的座標寫成
// CSS 變數 --mouse-x / --mouse-y（CSS 用它畫跟著游標的光暈），並用 GSAP 讓卡片依游標位置微傾斜 3D 效果。
// 用 requestAnimationFrame 合併高頻的 mousemove，每個畫面影格最多更新一次，避免卡頓。
function initSpotlightTracking() {
    let activeCard = null;
    let rafId = null;
    let targetX = 0;
    let targetY = 0;

    document.addEventListener('mousemove', (e) => {
        const card = e.target.closest('.spotlight-card');
        if (!card) {
            if (activeCard) {
                activeCard.style.removeProperty('--mouse-x');
                activeCard.style.removeProperty('--mouse-y');
                if (typeof gsap !== 'undefined') {
                    gsap.to(activeCard, { rotateX: 0, rotateY: 0, duration: 0.3, ease: "power2.out" });
                }
                activeCard = null;
            }
            return;
        }

        if (document.body.classList.contains('spotlight-disabled')) return;
        activeCard = card;
        const rect = card.getBoundingClientRect();
        targetX = e.clientX - rect.left;
        targetY = e.clientY - rect.top;

        if (!rafId) {
            rafId = requestAnimationFrame(() => {
                if (activeCard) {
                    activeCard.style.setProperty('--mouse-x', `${targetX}px`);
                    activeCard.style.setProperty('--mouse-y', `${targetY}px`);

                    if (typeof gsap !== 'undefined') {
                        const centerX = rect.width / 2;
                        const centerY = rect.height / 2;
                        const tiltX = ((targetY - centerY) / centerY) * -2.5;
                        const tiltY = ((targetX - centerX) / centerX) * 2.5;
                        gsap.to(activeCard, {
                            rotateX: tiltX,
                            rotateY: tiltY,
                            transformPerspective: 900,
                            duration: 0.2,
                            ease: "power1.out"
                        });
                    }
                }
                rafId = null;
            });
        }
    }, { passive: true });

    document.addEventListener('mouseleave', () => {
        if (activeCard) {
            activeCard.style.removeProperty('--mouse-x');
            activeCard.style.removeProperty('--mouse-y');
            if (typeof gsap !== 'undefined') {
                gsap.to(activeCard, { rotateX: 0, rotateY: 0, duration: 0.3, ease: "power2.out" });
            }
            activeCard = null;
        }
    });
}

// 頁面載入完成後的總初始化：啟動聚光燈、還原主題、顯示頭像、從伺服器同步書架、套用聚光燈偏好
document.addEventListener('DOMContentLoaded', () => {
    initSpotlightTracking();
    window.initThemeMode();
    window.updateNavUserAvatar();
    if (typeof window.syncBookshelfFromServer === 'function') {
        window.syncBookshelfFromServer();
    }
    if (typeof applySpotlightPref === 'function') {
        applySpotlightPref(sessionStorage.getItem('web_library_spotlight_pref') !== 'false');
    }
});

// 啟動主頁與 ACG 專區無縫換頁防中斷監聽
// （如果 DOM 還在載入就等 DOMContentLoaded，已載入完成就直接執行，兩種情況都能正確啟動）
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initSeamlessPageTransitions);
} else {
  initSeamlessPageTransitions();
}

// ==========================================
// 回到頂端浮動按鈕 (主頁 / ACG 專區外層頁面)
// 按鈕寫在兩個頁面的 HTML 裡，無縫切換頁面時會被換成新頁面的那顆，
// 所以每次都用 id 重新取得，事件用 document / window 層級監聽。
// 內頁 (Bootstrap 對話框、選歌頁、批次模式) 的隱藏條件寫在 CSS。
// ==========================================
// 這是 IIFE（立即執行函式），變數都包在函式內不污染全域。
// 捲動超過 0.9 個螢幕高就顯示按鈕（加 is-visible class）；點擊平滑捲回頂端，
// 若使用者系統設定「減少動態效果」(prefers-reduced-motion) 則改為瞬間跳轉。
// 捲動事件用 requestAnimationFrame + ticking 旗標節流，避免每次捲動都重算。
(function initBackToTop() {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let ticking = false;

  const update = () => {
    ticking = false;
    const btn = document.getElementById("backToTopBtn");
    if (btn) btn.classList.toggle("is-visible", window.scrollY > window.innerHeight * 0.9);
  };
  const schedule = () => {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(update);
    }
  };

  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule, { passive: true });
  window.addEventListener("popstate", schedule);

  document.addEventListener("click", (e) => {
    if (!e.target.closest("#backToTopBtn")) return;
    window.scrollTo({ top: 0, behavior: reduceMotion.matches ? "auto" : "smooth" });
    // 鍵盤觸發 (Enter / 空白鍵) 時把焦點移到頁首，避免焦點停在即將隱藏的按鈕上
    if (e.detail === 0) {
      const first = document.querySelector("nav.navbar a[href], nav.navbar button");
      if (first) first.focus({ preventScroll: true });
    }
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", update);
  } else {
    update();
  }
})();

// ================================================================
// 階段 1 B1：Bangumi 同步視窗打開時先檢查 Bangumi 狀態
// 問後端 /api/bangumi/status（伺服器快取 60 秒，不會狂打 Bangumi）。
// 回報 down 時：視窗頂端顯示失效提示，並停用兩顆「開始同步」按鈕，避免使用者按了只得到一堆錯誤。
// 用 document 層級的事件委派（Bootstrap 的 show.bs.modal 會冒泡），SPA 換頁、視窗被重建都照樣有效。
// 後端還沒有這支 API（404）或查詢本身失敗時，一律當作「不知道」，不擋使用者。
// ================================================================
document.addEventListener("show.bs.modal", async (e) => {
  const modal = e.target;
  if (!modal || modal.id !== "bangumiSyncModal") return;
  const body = modal.querySelector(".modal-body");
  if (!body) return;

  let box = modal.querySelector("#bgmSyncStatusBanner");
  if (!box) {
    box = document.createElement("div");
    box.id = "bgmSyncStatusBanner";
    box.setAttribute("role", "status");
    box.hidden = true;
    body.prepend(box);
  }
  const btns = ["startBgmImportOnlyBtn", "startBgmTwoWaySyncBtn"]
    .map((id) => document.getElementById(id))
    .filter(Boolean);
  // 先恢復成可用（只恢復自己停用過的按鈕，不動其他程式設定的狀態）
  const resetUi = () => {
    box.hidden = true;
    box.replaceChildren();
    btns.forEach((b) => {
      if (b.dataset.bgmDownDisabled) {
        b.disabled = false;
        delete b.dataset.bgmDownDisabled;
      }
    });
  };
  resetUi();

  let info = null;
  try {
    const res = await fetch("/api/bangumi/status", { signal: AbortSignal.timeout(6000) });
    info = res.ok ? await res.json() : null;
  } catch (err) {
    info = null;
  }
  if (!info || info.state !== "down") return;

  const icon = document.createElement("i");
  icon.className = "bi bi-cloud-slash bgm-banner-icon";
  icon.setAttribute("aria-hidden", "true");
  const msg = document.createElement("span");
  msg.textContent = "Bangumi 目前無法連線，所以暫時不能同步。請稍後再試。";
  box.className = "bgm-banner is-down";
  box.append(icon, msg);
  box.hidden = false;
  btns.forEach((b) => {
    if (!b.disabled) {
      b.disabled = true;
      b.dataset.bgmDownDisabled = "1";
    }
  });
});

// 階段 5：沒有設定站長帳號（OWNER_USER）時，在使用者選單顯示一行提示（只提示，不擋任何操作）
async function initOwnerSetupHint() {
  const li = document.getElementById("ownerSetupHint");
  if (!li) return;
  try {
    const info = await window.WLSiteInfo.get(); // 共用 js/site-info.js
    if (info && info.ok && info.ownerConfigured === false) li.hidden = false;
  } catch (_) {
    /* 讀不到就不顯示 */
  }
}
document.addEventListener("DOMContentLoaded", initOwnerSetupHint);
window.initOwnerSetupHint = initOwnerSetupHint; // 換頁後重新套用（導覽列會被換掉）

// ================================================================
// 嚴格版 CSP 動作輔助函式與白名單登記（配合 js/csp-actions.js）
// ================================================================
// 以下具名函式用來取代原本寫在 HTML 內嵌事件裡的複合運算式（多函式呼叫、讀鄰近輸入框、?. 鏈結等），
// 並將 app.js 所有提供給 HTML 與動態模板觸發的函式顯式登記進 WLActions 白名單。
function triggerElementClick(id) {
  const el = document.getElementById(id);
  if (el) el.click();
}

function unlockSearchInputReadonly(el) {
  if (el) el.removeAttribute("readonly");
}

function closeProfileAndOpenShelfSettings() {
  const modalEl = document.getElementById("editProfileModal");
  if (modalEl && window.bootstrap) {
    const inst = bootstrap.Modal.getInstance(modalEl);
    if (inst) inst.hide();
  }
  if (typeof window.openPublicShelfSettings === "function") {
    window.openPublicShelfSettings();
  }
}

function closeImagePreviewModal() {
  const modalEl = document.getElementById("imagePreviewModal");
  if (modalEl && window.bootstrap) {
    const inst = bootstrap.Modal.getInstance(modalEl);
    if (inst) inst.hide();
  }
}

function searchKazumiFromModalInput() {
  const input = document.getElementById("kazumiModalKeywordInput");
  window.searchKazumiFromModal(input ? input.value : "");
}

function searchAnimeFromTheaterHeader() {
  const input = document.getElementById("theaterHeaderSearchInput");
  window.searchAnimeFromTheater(input ? input.value : "");
}

function searchMangaFromHeaderInput() {
  const input = document.getElementById("mangaHeaderSearchInput");
  window.searchMangaFromHeader(input ? input.value : "");
}

function searchMangaFromDrawerInput() {
  const input = document.getElementById("mangaDrawerKeywordInput");
  window.searchMangaFromDrawer(input ? input.value : "");
}

function searchNovelFromHeaderInput() {
  const input = document.getElementById("novelHeaderSearchInput");
  window.searchNovelFromHeader(input ? input.value : "");
}

function searchNovelFromDrawerInput() {
  const input = document.getElementById("novelDrawerKeywordInput");
  window.searchNovelFromDrawer(input ? input.value : "");
}

function explainCurrentKazumiAnime() {
  const title = window.currentKazumiAnimeTitle || "";
  if (window.AiSummary && title && title !== "動漫劇院播放器") {
    window.AiSummary.explain({ kind: "anime", title });
  }
}

function explainSelectedManga() {
  if (window.AiSummary) {
    const title = document.getElementById("mangaSelectedTitle")?.textContent || "";
    const author = document.getElementById("mangaSelectedAuthor")?.textContent || "";
    window.AiSummary.explain({ kind: "manga", title, desc: "作者：" + author });
  }
}

function resumeWatchHistoryAndClosePanel(id) {
  window.resumeWatchHistory(id);
  window.toggleTheaterFloatingHistory(false);
}

if (window.WLActions) {
  window.WLActions.register({
    // 13 個從複合內嵌事件抽出來的輔助動作
    triggerElementClick,
    unlockSearchInputReadonly,
    closeProfileAndOpenShelfSettings,
    closeImagePreviewModal,
    searchKazumiFromModalInput,
    searchAnimeFromTheaterHeader,
    searchMangaFromHeaderInput,
    searchMangaFromDrawerInput,
    searchNovelFromHeaderInput,
    searchNovelFromDrawerInput,
    explainCurrentKazumiAnime,
    explainSelectedManga,
    resumeWatchHistoryAndClosePanel,

    // js/push.js 載入後會再包裝 window.logoutUser（登出前先取消推播訂閱），
    // 因此這裡改為動態轉呼叫 window.logoutUser，避免繞過 push.js 的包裝。
    logoutUser: (...args) => window.logoutUser && window.logoutUser(...args),

    // app.js 既有提供給 HTML 與動態模板呼叫的所有動作函式
    addAnimeSearchResultToLibrary: window.addAnimeSearchResultToLibrary,
    adjustDanmakuOffset: window.adjustDanmakuOffset,
    adjustNovelFontSize: window.adjustNovelFontSize,
    applyBangumiStatusChange: window.applyBangumiStatusChange,
    applyBatchTags: window.applyBatchTags,
    backToGameHub: window.backToGameHub,
    backToMangaSearchResults: window.backToMangaSearchResults,
    backToNovelSearchResults: window.backToNovelSearchResults,
    batchChangeCategory: window.batchChangeCategory,
    batchDeleteBookmarks: window.batchDeleteBookmarks,
    batchSelectAll: window.batchSelectAll,
    batchTogglePin: window.batchTogglePin,
    checkPasswordStrength: window.checkPasswordStrength,
    clearAllWatchHistory: window.clearAllWatchHistory,
    clearMangaHistory: window.clearMangaHistory,
    clearNovelHistory: window.clearNovelHistory,
    closeAnimePlayer: window.closeAnimePlayer,
    closeCurrentAnime: window.closeCurrentAnime,
    closeCurrentManga: window.closeCurrentManga,
    closeCurrentNovel: window.closeCurrentNovel,
    closeGameToolViewer: window.closeGameToolViewer,
    closeNovelReader: window.closeNovelReader,
    closeReadingDesk: window.closeReadingDesk,
    collectBangumiFromElement: window.collectBangumiFromElement,
    confirmDeleteCurrentAccount: window.confirmDeleteCurrentAccount,
    confirmDockerDown: window.confirmDockerDown,
    deleteBookmark: window.deleteBookmark,
    deleteWatchHistoryItem: window.deleteWatchHistoryItem,
    editBookmark: window.editBookmark,
    executeDockerAction: window.executeDockerAction,
    explainKazumiSources: window.explainKazumiSources,
    exportFullBackup,
    filterDanmakuList: window.filterDanmakuList,
    fireTestDanmaku: window.fireTestDanmaku,
    flipFloatingPage: window.flipFloatingPage,
    handleCustomAvatarUpload: window.handleCustomAvatarUpload,
    handleImportFullBackup: window.handleImportFullBackup,
    handleNovelFileUpload: window.handleNovelFileUpload,
    jumpDanmakuRelative: window.jumpDanmakuRelative,
    jumpToBookmark: window.jumpToBookmark,
    jumpToDanmakuTime: window.jumpToDanmakuTime,
    loadMangaChapter: window.loadMangaChapter,
    loadNovelChapter: window.loadNovelChapter,
    nextMangaChapter: window.nextMangaChapter,
    onDanmakuSettingBlockWords: window.onDanmakuSettingBlockWords,
    onDanmakuSettingInput: window.onDanmakuSettingInput,
    onDanmakuSettingToggle: window.onDanmakuSettingToggle,
    onDanmakuSourcePreferenceChanged: window.onDanmakuSourcePreferenceChanged,
    onDanmakuTimelineSliderChange: window.onDanmakuTimelineSliderChange,
    onDanmakuTimelineSliderInput: window.onDanmakuTimelineSliderInput,
    onKazumiVolumeChange: window.onKazumiVolumeChange,
    onKazumiVolumeInput: window.onKazumiVolumeInput,
    openAboutBookModal: window.openAboutBookModal,
    openBatchTagsModal: window.openBatchTagsModal,
    openBookmarkBook: window.openBookmarkBook,
    openCurrentInNewTab: window.openCurrentInNewTab,
    openDanmakuSettingsModal: window.openDanmakuSettingsModal,
    openDockerLogsModal: window.openDockerLogsModal,
    openEditProfileModal: window.openEditProfileModal,
    openGameHubModal: window.openGameHubModal,
    openGameToolInNewTab: window.openGameToolInNewTab,
    openImagePreview: window.openImagePreview,
    openKazumiFromElement: window.openKazumiFromElement,
    openKazumiPlayer: window.openKazumiPlayer,
    openLegadoReader: window.openLegadoReader,
    openLegadoWithTitle: window.openLegadoWithTitle,
    openMangaChapterPicker: window.openMangaChapterPicker,
    openMangaSearchModal: window.openMangaSearchModal,
    openNovelChapterPicker: window.openNovelChapterPicker,
    openNovelSearchModal: window.openNovelSearchModal,
    openTachimangaReader: window.openTachimangaReader,
    openWatchHistoryModal: window.openWatchHistoryModal,
    playAnimeBookmark: window.playAnimeBookmark,
    playVideoBookmark: window.playVideoBookmark,
    prevMangaChapter: window.prevMangaChapter,
    quickSwitchKazumiSource: window.quickSwitchKazumiSource,
    readMangaBookmark: window.readMangaBookmark,
    reloadGameToolIframe: window.reloadGameToolIframe,
    removeMangaHistoryItem: window.removeMangaHistoryItem,
    removeNovelHistoryItem: window.removeNovelHistoryItem,
    resetAllFilters: window.resetAllFilters,
    resetDanmakuOffset: window.resetDanmakuOffset,
    resetDanmakuSettingsDefault: window.resetDanmakuSettingsDefault,
    resetNovelCustomTextColor: window.resetNovelCustomTextColor,
    resetZoomManga: window.resetZoomManga,
    resumeMangaHistory: window.resumeMangaHistory,
    resumeNovelHistory: window.resumeNovelHistory,
    resumeWatchHistory: window.resumeWatchHistory,
    saveBgmPriority: window.saveBgmPriority,
    saveCustomGame: window.saveCustomGame,
    saveDandanplayFromModal: window.saveDandanplayFromModal,
    saveUserProfile: window.saveUserProfile,
    searchAnimeFromTheater: window.searchAnimeFromTheater,
    searchKazumiFromModal: window.searchKazumiFromModal,
    searchMangaFromDrawer: window.searchMangaFromDrawer,
    searchMangaFromHeader: window.searchMangaFromHeader,
    searchMangaFromStandby: window.searchMangaFromStandby,
    searchNovelFromDrawer: window.searchNovelFromDrawer,
    searchNovelFromHeader: window.searchNovelFromHeader,
    searchNovelFromStandby: window.searchNovelFromStandby,
    selectLocalNovelChapter: window.selectLocalNovelChapter,
    selectManga: window.selectManga,
    selectNovel: window.selectNovel,
    sendFsDanmaku: window.sendFsDanmaku,
    setDockerOllamaPort: window.setDockerOllamaPort,
    setDockerOwner: window.setDockerOwner,
    setNovelCustomTextColor: window.setNovelCustomTextColor,
    setNovelSource: window.setNovelSource,
    setNovelTheme: window.setNovelTheme,
    switchCalendarWeekday: window.switchCalendarWeekday,
    switchNovelChapter: window.switchNovelChapter,
    switchTheaterSidebarTab: window.switchTheaterSidebarTab,
    toggleBatchMode: window.toggleBatchMode,
    toggleCurrentMangaToBookshelf: window.toggleCurrentMangaToBookshelf,
    toggleCurrentNovelToBookshelf: window.toggleCurrentNovelToBookshelf,
    toggleDanmaku: window.toggleDanmaku,
    toggleDanmakuPlayPause: window.toggleDanmakuPlayPause,
    toggleDockerOllama: window.toggleDockerOllama,
    toggleFullscreenEpisodesDrawer: window.toggleFullscreenEpisodesDrawer,
    toggleKazumiFullscreen: window.toggleKazumiFullscreen,
    toggleKazumiVolumeMute: window.toggleKazumiVolumeMute,
    toggleMangaBookshelfItem: window.toggleMangaBookshelfItem,
    toggleMasterPlayPause: window.toggleMasterPlayPause,
    toggleNovelBookshelfItem: window.toggleNovelBookshelfItem,
    togglePinBookmark: window.togglePinBookmark,
    toggleReadLaterBookmark: window.toggleReadLaterBookmark,
    toggleSelectBookmark: window.toggleSelectBookmark,
    toggleTheaterFloatingHistory: window.toggleTheaterFloatingHistory,
    toggleThemeMode,
    toggleTokenVisibility: window.toggleTokenVisibility,
    triggerBangumiUserSync: window.triggerBangumiUserSync,
    updateCardWatchStatus: window.updateCardWatchStatus,
    verifyBangumiToken: window.verifyBangumiToken,
    watchKazumiFromElement: window.watchKazumiFromElement,
    zoomManga: window.zoomManga,
  });
}
