// ================================================================
// tour.js — 階段 1 B6「新手導覽」（driver.js 1.14.0，本地 vendor）
// ----------------------------------------------------------------
// 什麼時候出現：
//   - 登入者：帳號的 tourSeen 小於目前導覽版本 TOUR_VERSION 時，第一次進主頁自動開始。
//   - 訪客：每個分頁第一次進主頁時，右下角出現一張小卡問「要不要看導覽？」，不直接跳出整套。
//   - 隨時可以從個人選單「新手導覽」或 Ctrl+K 重看。
// 看完或略過都會記下來：登入者寫回帳號（POST /api/user/profile { tourSeen }），訪客寫 sessionStorage。
// driver.js 只在真的要跑導覽時才載入（平常不多下載任何東西）。
// 找不到的元素、被「外觀與版面」隱藏的區塊、手機版收在漢堡選單裡看不到的按鈕，那一步會自動跳過。
// 對外介面：window.WebLibraryTour = { start(force) }
// ================================================================
(function () {
  "use strict";

  const TOUR_VERSION = 1;
  const GUEST_SEEN_KEY = "web_library_tour_seen";
  const ASKED_KEY = "web_library_tour_asked"; // 本分頁已經問過／自動開過，不再打擾

  function readUser() {
    try { return JSON.parse(sessionStorage.getItem("currentUser") || "null"); } catch (e) { return null; }
  }
  function seenVersion() {
    const u = readUser();
    if (u && u.token) return Number(u.tourSeen) || 0;
    try { return Number(sessionStorage.getItem(GUEST_SEEN_KEY)) || 0; } catch (e) { return 0; }
  }
  /** 記下「看過這一版導覽」 */
  function markSeen() {
    const u = readUser();
    try {
      if (u && u.token) {
        u.tourSeen = TOUR_VERSION;
        sessionStorage.setItem("currentUser", JSON.stringify(u));
        fetch("/api/user/profile", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tourSeen: TOUR_VERSION }),
        }).catch(() => { });
      } else {
        sessionStorage.setItem(GUEST_SEEN_KEY, String(TOUR_VERSION));
      }
    } catch (e) { }
  }

  // ---------------- 載入 driver.js（只載一次） ----------------
  let loading = null;
  function loadDriver() {
    if (window.driver && window.driver.js) return Promise.resolve(window.driver.js.driver);
    if (loading) return loading;
    loading = new Promise((resolve, reject) => {
      if (!document.querySelector('link[data-driver-css]')) {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = "css/vendor/driver.css?v=1.14.0";
        link.dataset.driverCss = "";
        document.head.appendChild(link);
      }
      const s = document.createElement("script");
      s.src = "js/vendor/driver.js.iife.js?v=1.14.0";
      s.onload = () => (window.driver && window.driver.js ? resolve(window.driver.js.driver) : reject(new Error("driver.js 載入失敗")));
      s.onerror = () => reject(new Error("driver.js 載入失敗"));
      document.head.appendChild(s);
    }).catch((e) => { loading = null; throw e; });
    return loading;
  }

  // ---------------- 步驟 ----------------
  /** 元素存在而且看得到（不是 display:none、不在收起的漢堡選單裡、沒被版面設定隱藏） */
  function visible(el) {
    if (!el) return false;
    if (el.closest("[hidden], .is-empty")) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
  }
  const isShelfPalette = () => {
    const p = document.documentElement.getAttribute("data-palette");
    return p && p !== "classic";
  };
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

  // 每步 ≤ 2 句。el 是函式：執行當下才找元素（版面可能被使用者調整過）
  const STEPS = [
    { el: () => document.querySelector('[data-section-id="search"]'), title: "搜尋收藏", text: "輸入標題、網址或標籤就能即時篩選。按 / 可以直接跳到這裡。" },
    { el: () => document.querySelector('[data-section-id="toolbar"]'), title: "分類與工具", text: "依分類瀏覽、排序或批量管理。寬螢幕時它是左邊的目錄索引。" },
    { el: () => document.getElementById("viewShelfBtn") || document.getElementById("viewGridBtn"), title: "切換檢視", text: "書架、網格、列表三種看法，隨時可換。" },
    { el: () => (isShelfPalette() ? document.getElementById("readingDesk") : null), title: "閱覽檯", text: "在書架上點一本書，詳細資料和所有操作都會出現在這裡。" },
    { el: () => document.getElementById("openAddModalBtn"), title: "新增書籤", text: "把喜歡的網頁收進圖書館；裝了篡改猴腳本也能在任何網站一鍵收藏。" },
    { el: () => document.querySelector('[data-section-id="continue"]'), title: "繼續閱讀", text: "最近開過的網頁、漫畫、小說、動畫，點一下從上次的地方繼續。" },
    { el: () => document.querySelector(".cmdk-hint-inline, .cmdk-hint-btn"), title: "全站搜尋", text: `按 ${isMac ? "⌘K" : "Ctrl+K"} 可以同時找書籤、書架、紀錄，也能直接執行各種功能。` },
    { el: () => document.getElementById("userMenuBtn"), title: "個人選單", text: "外觀與版面（色系、深淺色、區塊排序）、自習室與這份導覽都在這裡。" },
    { el: () => document.querySelector('[data-section-id="acg-entry"]'), title: "ACG 特藏室", text: "動畫劇院、漫畫、小說與遊戲攻略都在這扇門後面。" },
    { el: () => document.getElementById("dynamicIsland"), title: "音樂庫", text: "畫面上方的動態島：點一下選歌，長按調整播放。" },
    { el: null, title: "準備好了！", text: "想專心讀書時，試試個人選單裡的「自習室」番茄鐘。祝你逛得愉快。" },
  ];

  function buildSteps() {
    const out = [];
    STEPS.forEach((s) => {
      if (!s.el) { out.push({ popover: { title: s.title, description: s.text } }); return; }
      const el = s.el();
      if (!visible(el)) return;
      out.push({ element: el, popover: { title: s.title, description: s.text } });
    });
    return out;
  }

  // ---------------- 開始 ----------------
  let running = null;
  /**
   * 開始導覽
   * @param {boolean} force true＝使用者自己要看（不管看過沒有）
   */
  async function start(force) {
    if (running) return;
    if (!document.getElementById("bookmarkContainer")) {
      // 導覽是介紹主頁的；在 ACG 頁叫出來就先回主頁再開始
      if (typeof seamlessNavigateTo === "function") {
        await seamlessNavigateTo("index.html");
        setTimeout(() => start(force), 600);
      }
      return;
    }
    if (!force && seenVersion() >= TOUR_VERSION) return;
    removeAskCard();
    let driverFn;
    try {
      driverFn = await loadDriver();
    } catch (e) {
      if (typeof showToast === "function") showToast("新手導覽載入失敗，請重新整理再試", "bi-exclamation-triangle text-warning");
      return;
    }
    const steps = buildSteps();
    if (!steps.length) return;
    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: "instant" });
    running = driverFn({
      steps,
      animate: !reduce,
      smoothScroll: !reduce,
      showProgress: true,
      progressText: "{{current}} / {{total}}",
      nextBtnText: "下一步",
      prevBtnText: "上一步",
      doneBtnText: "完成",
      allowClose: true, // Esc 或點遮罩可略過
      popoverClass: "wl-tour",
      stagePadding: 6,
      stageRadius: 10,
      onDestroyed: () => {
        running = null;
        markSeen();
        if (window.ScrollReveal) window.ScrollReveal.refreshSoon();
      },
    });
    running.drive();
  }

  // ---------------- 訪客：右下角小卡 ----------------
  function removeAskCard() {
    const c = document.getElementById("tourAskCard");
    if (c) c.remove();
  }
  function showAskCard() {
    if (document.getElementById("tourAskCard")) return;
    const card = document.createElement("div");
    card.id = "tourAskCard";
    card.className = "tour-ask-card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "新手導覽");
    card.innerHTML = `
      <p class="tour-ask-title"><i class="bi bi-signpost-split" aria-hidden="true"></i> 第一次來嗎？</p>
      <p class="tour-ask-text">花 30 秒看看圖書館怎麼用。</p>
      <div class="tour-ask-actions">
        <button type="button" class="btn btn-sm tour-ask-yes">看導覽</button>
        <button type="button" class="btn btn-sm tour-ask-no">不用了</button>
      </div>`;
    card.querySelector(".tour-ask-yes").addEventListener("click", () => start(true));
    card.querySelector(".tour-ask-no").addEventListener("click", () => { removeAskCard(); markSeen(); });
    document.body.appendChild(card);
  }

  /** 進主頁時判斷要不要自動開始／問訪客（每個分頁只做一次） */
  function maybeAutoStart() {
    if (!document.getElementById("bookmarkContainer")) return;
    let asked = false;
    try { asked = sessionStorage.getItem(ASKED_KEY) === "1"; } catch (e) { }
    if (asked || seenVersion() >= TOUR_VERSION) return;
    try { sessionStorage.setItem(ASKED_KEY, "1"); } catch (e) { }
    const u = readUser();
    // 等主頁的書籤、動畫都畫好再開始，位置才準
    setTimeout(() => (u && u.token ? start(false) : showAskCard()), 1500);
  }

  window.WebLibraryTour = { start, version: TOUR_VERSION };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", maybeAutoStart);
  else maybeAutoStart();
})();
