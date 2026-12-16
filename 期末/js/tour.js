// ================================================================
// tour.js — 階段 6（第 1、2c、9、32 項）完整新手導覽（driver.js 1.14.0 本地 vendor）
// ----------------------------------------------------------------
// 什麼時候出現：
//   - 登入者：帳號的 tourSeen 小於目前導覽版本 TOUR_VERSION（3）時，第一次進主頁自動開始。
//   - 訪客：每個分頁第一次進主頁時，右下角出現一張小卡問「要不要看導覽？」，不直接跳出整套。
//   - 隨時可從個人選單「新手導覽」、Ctrl+K，或在 ACG 頁點擊導覽按鈕重看（依目前頁面自動切換主頁／ACG 專屬教學）。
// 看完或略過都會記下來：登入者寫回帳號（POST /api/user/profile { tourSeen }），訪客寫 localStorage（重開分頁不再問）。
// driver.js 只在真的要跑導覽時才載入（平常不多下載任何東西）。
// 對外介面：window.WebLibraryTour = { start(force), startAcgTour(), version }
// ================================================================
(function () {
  "use strict";

  const TOUR_VERSION = 3;
  const GUEST_SEEN_KEY = "web_library_tour_seen";
  const ASKED_KEY = "web_library_tour_asked";

  function readUser() {
    try { return JSON.parse(sessionStorage.getItem("currentUser") || "null"); } catch (e) { return null; }
  }
  function seenVersion() {
    const u = readUser();
    if (u && u.token) return Number(u.tourSeen) || 0;
    try { return Number(localStorage.getItem(GUEST_SEEN_KEY)) || 0; } catch (e) { return 0; }
  }
  // 「記住我」的副本也要一起改，不然重開分頁還原的是舊的 tourSeen，導覽又會跳出來
  function patchRemembered(username, tourSeen) {
    try {
      const r = JSON.parse(localStorage.getItem("rememberedUser") || "null");
      if (r && r.user && r.user.username === username) {
        r.user.tourSeen = tourSeen;
        localStorage.setItem("rememberedUser", JSON.stringify(r));
      }
    } catch (e) { }
  }
  function markSeen() {
    const u = readUser();
    try {
      if (u && u.token) {
        u.tourSeen = TOUR_VERSION;
        sessionStorage.setItem("currentUser", JSON.stringify(u));
        patchRemembered(u.username, TOUR_VERSION);
        fetch("/api/user/profile", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tourSeen: TOUR_VERSION }),
        }).catch(() => { });
      } else {
        localStorage.setItem(GUEST_SEEN_KEY, String(TOUR_VERSION));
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

  // 階段 6 第 32 項：偵測目前書架是否沒有任何書籤（app.js 的 state 是頂層 const，用 typeof 讀取）
  function isBookmarkEmpty() {
    const st = typeof state !== "undefined" ? state : null;
    if (st && Array.isArray(st.bookmarks)) return st.bookmarks.length === 0;
    const box = document.getElementById("bookmarkContainer");
    return !box || box.children.length === 0;
  }

  // ---------------- 主頁完整步驟 ----------------
  const INDEX_STEPS = [
    {
      // 階段 6 第 32 項：不框元素、置中顯示，先說明整個網站的用途
      el: null,
      title: "歡迎來到 Web Library（網頁收藏圖書館）",
      text: "把常用網頁收進個人圖書館，排成可 3D 翻閱的書架，支援站內閱讀與 AI 摘要。\n• ACG 專區：動畫播放、漫畫與小說閱覽、每週放送與 Bangumi 同步\n• 學習站：管理教學內容包、開啟自習室番茄鐘與白噪音\n• 篡改猴插件：逛任何網頁都能一鍵收藏或記事，自動同步回書架",
    },
    {
      el: () => document.querySelector('[data-section-id="search"]'),
      title: "即時搜尋與全站指令（Ctrl+K）",
      text: `輸入標題、網址或標籤即可即時篩選書籤（按 / 直接跳進搜尋框）。按下 ${isMac ? "⌘K" : "Ctrl+K"} 還能開啟全站命令面板，一次搜尋書籤、漫畫、小說、觀看紀錄，或直接啟動自習室、切換主題與開關功能。`,
    },
    {
      el: () => document.querySelector('a[href*="tampermonkey"], #tampermonkeyInstallBtn, [title*="篡改猴"]'),
      title: "篡改猴（Tampermonkey）一鍵收藏插件",
      text: "這是一支瀏覽器擴充腳本：先在瀏覽器安裝「Tampermonkey（篡改猴）」擴充功能，再點這顆按鈕就會自動安裝本站腳本。裝好後你在任何網站（含 YouTube／Bilibili／一般網頁）右下角都會出現懸浮按鈕，按一下即可抓標題、封面並同步收進圖書館，免手動複製貼上！",
    },
    {
      el: () => document.getElementById("dynamicIsland"),
      title: "靈動島音樂庫（選歌、微調與關閉）",
      text: "畫面上方的動態島負責背景音樂：左鍵單擊打開全螢幕音樂庫選歌或搜尋線上歌曲；長按約半秒可展開迷你音控（切歌、調音量、拖進度、切換循環模式）。想徹底「關掉」音樂時，按展開面板或音樂庫底部列的紅色停止鈕（■），就會停止播放並清空目前曲目回到待命狀態；播放音樂與自習室白噪音會自動互斥切換。",
    },
    {
      el: () => document.querySelector('a[href="learn.html"]'),
      title: "學習站與內容包（learn.html）",
      text: "點擊進入 Vue 學習站：左側可自由開關站長提供的預設包（如 W3Schools 教學連結，預設關閉）、建立或編輯「我的內容包」、從書籤批次勾選建包，也能用 24 字元分享碼或 JSON 檔匯入別人的包（複製成自己的私人包）。點項目卡片支援站內直接預覽。",
    },
    {
      el: () => document.getElementById("navStudyRoomBtn"),
      title: "自習室（番茄鐘＋白噪音）",
      text: "主頁獨立快速入口！點開可設定專注／休息時間、挑選雨聲或咖啡館等白噪音，也能縮小成動態島旁的計時膠囊，邊逛網站邊保持專注。個人選單與 Ctrl+K 同樣可以啟動。",
    },
    {
      el: () => document.getElementById("notifBellBtn"),
      title: "通知鈴鐺、訂閱資料夾與 Web Push 推播",
      text: "點鈴鐺可看「新書到館」未讀通知（網站 RSS／動畫新集／漫畫與小說新章），並進入「訂閱資料夾」管理追更來源與手動檢查更新。裡面也整合了 Web Push 通知權限設定，開啟後就算關掉分頁也能在系統通知收到新書到館提醒。",
    },
    {
      el: () => document.getElementById("userMenuBtn"),
      title: "個人選單：外觀、AI 摘要、公開書架與書籤匯入",
      text: "展開個人選單可進入：(1)「外觀與版面」切換四色系（oak／walnut／birch／classic）、深淺色與拖曳調整主頁區塊順序；(2)「AI 摘要設定」輸入自己的 Gemini／OpenAI／Claude／OpenCode Go／Ollama 金鑰（AES-GCM 加密存放）；(3)「公開書架設定」選擇要公開的分類並產生 shelf.html 唯讀分享連結（筆記永不公開）；(4)「匯入書籤」支援瀏覽器書籤 HTML 與本站 JSON 先預覽去重再確認匯入。",
    },
    {
      el: () => document.getElementById("btnOpenThemeShelves") || document.querySelector('[data-section-id="toolbar"]'),
      title: "分類篩選與「主題書架」左側抽屜",
      text: "工具列可依類型、標籤與排序瀏覽；點「主題書架」會滑出左側抽屜，讓你把書籤歸類到多個主題書架（自訂 16 種圖示與順序）、快速篩選，還能把整個主題書架一鍵「匯出成內容包」帶到學習站分享。",
    },
    {
      el: () => document.getElementById("readLaterTowerSection"),
      title: "積讀書塔（3D 書塔＋2D 清單）",
      text: "在書籤上點時鐘圖示標記「稍後閱讀」，它們就會自動疊進這裡的 3D 積讀書塔（最多疊 30 本，超過可切 2D 完整清單）。點「開啟積讀書塔」可拖曳旋轉、用方向鍵挑書、點書抽出開啟或按「讀完了」移出書塔。",
    },
    {
      // 階段 6 第 32 項：書架沒有書籤時，改框住空狀態的「立即新增收藏」按鈕（找不到則改框導覽列的新增按鈕）
      onlyWhenEmpty: true,
      el: () => {
        const emptyBtn = document.querySelector('#emptyState [data-bs-target="#bookmarkModal"]');
        return visible(emptyBtn) ? emptyBtn : document.getElementById("openAddModalBtn");
      },
      title: "新增你的第一本收藏",
      text: "目前書架還是空的！點擊這顆「立即新增收藏」（或右上角導覽列的「新增收藏」），貼上網址就會自動抓取標題與封面；加進第一本書之後，就能體驗 3D 抽書翻閱、站內閱讀模式、閱覽檯與 AI 摘要。",
    },
    {
      // 階段 6 第 26 項：原本一步同時講抽書和閱覽檯、框的卻是閱覽檯，拆成兩步：這一步框書架
      needsBookmarks: true,
      el: () => document.getElementById("bookmarkContainer"),
      title: "3D 抽書開書與站內閱讀模式",
      text: "在書架上點任一本書脊（或用方向鍵挑書、按 Enter），書會以 3D 動畫從層板抽出並翻開，顯示封面、備註、操作按鈕、自動擷取的內容摘要（非 AI）與「AI 摘要」按鈕；沒有 WebGL 或開了減少動態時改用 2D。按 Esc、× 或點外面闔上書。點「站內開啟」可在頁內用安全 iframe 或純文字「閱讀模式」直接看文章。",
    },
    {
      // 只在書架配色、桌機看得到閱覽檯時出現（看不到的步驟 buildSteps 會自動略過）
      needsBookmarks: true,
      el: () => (isShelfPalette() ? document.getElementById("readingDesk") : null),
      title: "閱覽檯：剛看的書與隨機推薦",
      text: "闔上書之後，剛看的那本會留在右側閱覽檯，可以繼續看摘要、按操作按鈕；按閱覽檯右上角的 × 收起。閱覽檯空著時改成「隨機推薦一本」：優先挑很久沒開或從沒打開過的書，按「換一本」重抽、按「抽出這本」直接翻開。最近看過的書在主頁上方的「繼續閱讀」。",
    },
    {
      el: () => document.getElementById("openAddModalBtn"),
      title: "新增與管理書籤",
      text: "點擊新增書籤，貼上網址可自動抓標題與封面；編輯視窗內還能同時勾選所屬「主題書架」與設定「公開書架覆寫」（跟隨分類／強制公開／強制隱藏）。",
    },
    {
      el: () => document.querySelector('[data-section-id="acg-entry"]'),
      title: "進入 ACG 專區（接著看 ACG 導覽）",
      text: "動畫劇院、條漫、小說、遊戲專區與 3D 動畫 BD／DVD 盒都在裡面！進入 ACG 專區後，點擊頂部導覽列的「ACG 導覽」或按 Ctrl+K 執行新手導覽，即可一步一步學會如何從 KazumiRules 倉庫匯入與更新動畫規則。",
    },
  ];

  // ---------------- ACG 專區完整步驟（含 KazumiRules 匯入 AGE／Girigirilove／7sefun 教學） ----------------
  const ACG_STEPS = [
    {
      el: () => document.getElementById("acgTodayCarousel"),
      title: "ACG 專區與今日放送焦點",
      text: "這裡即時同步 Bangumi 今日新番輪播與每週放送時刻表；若 Bangumi 暫時斷線，上方會顯示清楚的失效橫幅或快取時間並附「重試」按鈕，不再默默顯示過期清單。",
    },
    {
      el: () => document.getElementById("btnAcgTabAnimeBox"),
      title: "3D 動畫盒（BD／DVD 想看收藏）",
      text: "切到「動畫盒（想看）」分頁並連結 Bangumi 後，你的「想看」動畫會依播出年份自動整理成 3D 盒子（≥2010 年用藍色 BD 盒、<2010 年或年份未定用 DVD 盒）。滑鼠拖曳、拉滑桿或按左右鍵捲動，點盒子掀蓋即可看清單並直接開劇院搜尋！",
    },
    {
      el: () => document.querySelector('[data-custom-rules-open]'),
      handsOn: "kazumi",
      title: "重要：從 KazumiRules 倉庫匯入與更新動畫規則",
      text: "系統不再內建 AGE、Girigirilove、7sefun 三個動畫來源，改由你從 KazumiRules 倉庫自己加，之後倉庫有新版還能一鍵更新。按「動手加規則」，我會幫你打開這個視窗，一步一步帶你把這三個來源加進來；不想現在做可以按「跳過這段」，之後點這顆「自訂來源規則」按鈕隨時能加。",
    },
    {
      el: () => document.querySelector('[data-bs-target="#bangumiSyncModal"]'),
      title: "同步 Bangumi 追番與雙向進度",
      text: "點擊這裡輸入 Bangumi 帳號與 Access Token 驗證後，就能把「在看」清單匯入圖書館、啟用雙向集數進度同步，並解鎖「動畫盒（想看）」3D 展示。",
    },
    {
      el: () => document.getElementById("bangumiWeekdayTabs"),
      title: "每週放送表與動漫劇院播放器",
      text: "點週一～週日查看每日新番，點作品即可透過你匯入的 KazumiRules 來源搜尋播放；播放器下方常駐進度與音量控制列、支援彈幕與全螢幕，從歷史切換不同作品時也會自動刷新右側選集與彈幕清單。",
    },
  ];

  function buildSteps(rawSteps) {
    const out = [];
    const empty = isBookmarkEmpty();
    const usedEls = new Set();
    rawSteps.forEach((s, idx) => {
      if (s.onlyWhenEmpty && !empty) return;
      if (s.needsBookmarks && empty) return;
      if (!s.el) { out.push({ popover: { title: s.title, description: s.text } }); return; }
      const el = s.el();
      if (!visible(el) || usedEls.has(el)) return;
      usedEls.add(el);
      const step = { element: el, popover: { title: s.title, description: s.text } };
      // 階段 6 第 22 項：KazumiRules 這一步改成「動手做」
      if (s.handsOn === "kazumi" && window.CustomRules && typeof window.CustomRules.openManager === "function") {
        const rest = rawSteps.slice(idx + 1);
        step.popover.nextBtnText = "動手加規則";
        step.popover.onNextClick = () => startKazumiHandsOn(rest);
        step.popover.onPopoverRender = (popover) => {
          const skip = document.createElement("button");
          skip.type = "button";
          skip.className = "wl-tour-skip-btn";
          skip.textContent = "跳過這段";
          skip.addEventListener("click", () => { if (running) running.moveNext(); });
          if (popover.footerButtons) popover.footerButtons.prepend(skip);
        };
      }
      out.push(step);
    });
    return out;
  }

  // ---------------- 階段 6 第 22 項：動手從 KazumiRules 倉庫加入 AGE／Girigirilove／7sefun ----------------
  const HANDS_ON_RULES = ["AGE", "giriGiriLove", "7sefun"];

  function waitFor(fn, timeoutMs = 12000, gapMs = 200) {
    return new Promise((resolve) => {
      const t0 = Date.now();
      const tick = () => {
        let v = null;
        try { v = fn(); } catch (e) {}
        if (v) return resolve(v);
        if (Date.now() - t0 > timeoutMs) return resolve(null);
        setTimeout(tick, gapMs);
      };
      tick();
    });
  }

  function scrollParentOf(el) {
    let p = el && el.parentElement;
    while (p && p !== document.body) {
      const oy = getComputedStyle(p).overflowY;
      if ((oy === "auto" || oy === "scroll") && p.scrollHeight > p.clientHeight) return p;
      p = p.parentElement;
    }
    return el ? el.parentElement : null;
  }

  async function startKazumiHandsOn(restSteps) {
    let driverFn;
    try { driverFn = await loadDriver(); } catch (e) { return; }
    // 先收起主導覽，打開「自訂來源規則」→ 動畫 → 從 KazumiRules 匯入
    if (running) running.destroy();
    window.CustomRules.openManager("anime");
    const modal = await waitFor(() => document.querySelector(".modal.show"));
    const catalogBtn = modal && [...modal.querySelectorAll("button")].find((b) => b.textContent.includes("從 KazumiRules 匯入"));
    if (catalogBtn) catalogBtn.click();
    const firstBox = await waitFor(() => modal && modal.querySelector(`input[type="checkbox"][value="${HANDS_ON_RULES[0]}"]`));
    if (!firstBox) {
      if (typeof showToast === "function") showToast("讀不到 KazumiRules 倉庫清單，請稍後再試", "bi-exclamation-triangle text-warning");
      return;
    }
    const listEl = scrollParentOf(firstBox) || firstBox.parentElement;
    firstBox.scrollIntoView({ block: "center" });
    const importBtn = [...modal.querySelectorAll("button")].find((b) => /匯入勾選/.test(b.textContent));
    const doneRe = /完成：新增/;
    let finished = false;
    let poll = 0;

    running = driverFn({
      steps: [
        {
          element: listEl,
          popover: {
            title: "步驟 1／3：勾選要加的來源",
            description: "在這個清單裡把 AGE、giriGiriLove（就是 Girigirilove）、7sefun 三個打勾。清單可以捲動，也能用上方的搜尋框找。勾好了按「下一步」。",
          },
        },
        {
          element: importBtn || listEl,
          popover: {
            title: "步驟 2／3：匯入",
            description: "按這顆「匯入勾選的規則」。匯入完成後會自動跳到下一步。",
          },
          onHighlighted: () => {
            clearInterval(poll);
            poll = setInterval(() => {
              if (doneRe.test(modal.innerText) && running) {
                clearInterval(poll);
                running.moveNext();
              }
            }, 400);
          },
        },
        {
          popover: {
            title: "步驟 3／3：完成！",
            description: "來源加好了：在每週放送表點作品，就會用這些來源搜尋播放。之後倉庫有新版本，回到這裡按「檢查更新」就能一鍵更新。按「完成」繼續 ACG 導覽。",
          },
          onHighlighted: () => { finished = true; },
        },
      ],
      animate: true,
      showProgress: false,
      nextBtnText: "下一步",
      prevBtnText: "上一步",
      doneBtnText: "完成",
      allowClose: true,
      popoverClass: "wl-tour",
      stagePadding: 6,
      stageRadius: 10,
      onDestroyed: () => {
        clearInterval(poll);
        running = null;
        const inst = window.bootstrap && window.bootstrap.Modal.getInstance(modal);
        if (inst) inst.hide();
        // 走完才接著主導覽；中途按 × 關掉就停在這裡
        if (finished && restSteps.length) setTimeout(() => runSteps(restSteps, false), 450);
      },
    });
    running.drive();
  }

  let running = null;

  async function runSteps(rawSteps, markAsSeen) {
    if (running) return;
    removeAskCard();
    let driverFn;
    try {
      driverFn = await loadDriver();
    } catch (e) {
      if (typeof showToast === "function") showToast("新手導覽載入失敗，請重新整理再試", "bi-exclamation-triangle text-warning");
      return;
    }
    const steps = buildSteps(rawSteps);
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
      allowClose: true,
      popoverClass: "wl-tour",
      stagePadding: 6,
      stageRadius: 10,
      onDestroyed: () => {
        running = null;
        if (markAsSeen) markSeen();
        if (window.ScrollReveal) window.ScrollReveal.refreshSoon();
      },
    });
    running.drive();
  }

  async function start(force) {
    if (running) return;
    // 在 ACG 專區呼叫導覽時，直接執行 ACG 專屬導覽（不用硬跳回主頁）
    if (!document.getElementById("bookmarkContainer") && document.getElementById("acgTodayCarousel")) {
      return runSteps(ACG_STEPS, false);
    }
    if (!document.getElementById("bookmarkContainer")) {
      if (typeof seamlessNavigateTo === "function") {
        await seamlessNavigateTo("index.html");
        setTimeout(() => start(force), 600);
      }
      return;
    }
    if (!force && seenVersion() >= TOUR_VERSION) return;
    return runSteps(INDEX_STEPS, true);
  }

  function startAcgTour() {
    return runSteps(ACG_STEPS, false);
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
      <p class="tour-ask-text">花 1 分鐘快速上手圖書館、3D 書架與各項新功能。</p>
      <div class="tour-ask-actions">
        <button type="button" class="btn btn-sm tour-ask-yes">看導覽</button>
        <button type="button" class="btn btn-sm tour-ask-no">不用了</button>
      </div>`;
    card.querySelector(".tour-ask-yes").addEventListener("click", () => start(true));
    card.querySelector(".tour-ask-no").addEventListener("click", () => { removeAskCard(); markSeen(); });
    document.body.appendChild(card);
  }

  function maybeAutoStart() {
    if (!document.getElementById("bookmarkContainer")) return;
    let asked = false;
    try { asked = sessionStorage.getItem(ASKED_KEY) === "1"; } catch (e) { }
    if (asked || seenVersion() >= TOUR_VERSION) return;
    try { sessionStorage.setItem(ASKED_KEY, "1"); } catch (e) { }
    const u = readUser();
    if (!(u && u.token)) { setTimeout(showAskCard, 1500); return; }
    // 登入者：先跟伺服器確認真正的 tourSeen（本機那份可能是「記住我」還原的舊資料）
    fetch("/api/user/profile")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const seen = d && d.success && d.profile ? Number(d.profile.tourSeen) || 0 : null;
        if (seen !== null) {
          const cur = readUser();
          if (cur && cur.username === u.username) {
            cur.tourSeen = seen;
            try { sessionStorage.setItem("currentUser", JSON.stringify(cur)); } catch (e) { }
          }
          patchRemembered(u.username, seen);
          if (seen >= TOUR_VERSION) return;
        }
        setTimeout(() => start(false), 1500);
      })
      .catch(() => setTimeout(() => start(false), 1500));
  }

  window.WebLibraryTour = { start, startAcgTour, version: TOUR_VERSION };
  if (window.WLActions) {
    window.WLActions.register({
      startWebLibraryTour: start,
      startAcgTour
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", maybeAutoStart);
  else maybeAutoStart();
})();
