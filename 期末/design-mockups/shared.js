/**
 * Web Library 圖書館風格設計稿 — 共用互動控制器（僅供 design-mockups/ 使用）
 * 依賴：mock-data.js (window.WL_MOCK)
 * 功能：
 * 1. 深淺主題切換：支援 ?theme=dark / ?theme=light（便於截圖驗證）與 localStorage 記憶。
 * 2. GSAP reduced-motion 守衛：系統開啟減少動態效果時自動跳過補間動畫。
 * 3. 共用輕量對話框與 Toast 提示：讓導覽列（新增收藏、觀看歷史、篡改猴、Docker、個人選單、關於、ACG 專區）
 *    三個方向都能真實點擊互動，且新增假書籤可即時寫入當前頁面的館藏清單。
 * 4. 下拉選單開合、按 `/` 聚焦搜尋框、按 `Escape` 關閉彈窗與選單。
 */
(function (global) {
  "use strict";

  const PAGE_ID = (location.pathname.split("/").pop() || "mockup").replace(/\.html$/i, "");
  const THEME_KEY = "wl-mockup-theme-" + PAGE_ID;

  // ---------- 1. 深淺主題管理 ----------
  function resolveInitialTheme() {
    const param = new URLSearchParams(location.search).get("theme");
    if (param === "dark" || param === "light") return param;
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === "dark" || saved === "light") return saved;
    } catch (e) {}
    if (global.matchMedia && global.matchMedia("(prefers-color-scheme: dark)").matches) {
      return "dark";
    }
    return "light";
  }

  function applyTheme(theme) {
    const t = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", t);
    try {
      localStorage.setItem(THEME_KEY, t);
    } catch (e) {}
    document.querySelectorAll("[data-theme-toggle]").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(t === "dark"));
      btn.setAttribute("title", t === "dark" ? "切換為淺色模式" : "切換為深色模式");
      const label = btn.querySelector("[data-theme-label]");
      if (label) label.textContent = t === "dark" ? "淺色" : "深色";
    });
    document.dispatchEvent(new CustomEvent("wl:themechange", { detail: { theme: t } }));
    return t;
  }

  function toggleTheme() {
    const cur = document.documentElement.getAttribute("data-theme") || "light";
    return applyTheme(cur === "dark" ? "light" : "dark");
  }

  // 立即套用初始主題，避免畫面閃爍
  applyTheme(resolveInitialTheme());

  // ---------- 2. GSAP reduced-motion 與安全包裝 ----------
  function isReducedMotion() {
    return !!(global.WL_MOCK && global.WL_MOCK.prefersReducedMotion());
  }

  function initGsapGuard() {
    if (typeof global.gsap === "undefined") return;
    if (typeof global.ScrollTrigger !== "undefined") {
      global.gsap.registerPlugin(global.ScrollTrigger);
    }
    if (global.gsap.matchMedia) {
      global.gsap.matchMedia().add("(prefers-reduced-motion: reduce)", () => {
        global.gsap.globalTimeline.timeScale(1000);
        return () => global.gsap.globalTimeline.timeScale(1);
      });
    } else if (isReducedMotion()) {
      global.gsap.globalTimeline.timeScale(1000);
    }
  }

  // ---------- 3. 共用 Toast 通知 ----------
  let toastTimer = null;
  function showToast(message) {
    let el = document.getElementById("wlMockToast");
    if (!el) {
      el = document.createElement("div");
      el.id = "wlMockToast";
      el.setAttribute("role", "status");
      el.setAttribute("aria-live", "polite");
      Object.assign(el.style, {
        position: "fixed",
        left: "50%",
        bottom: "24px",
        transform: "translateX(-50%) translateY(16px)",
        padding: "10px 18px",
        borderRadius: "4px",
        fontSize: "13px",
        letterSpacing: "0.03em",
        zIndex: "9999",
        opacity: "0",
        pointerEvents: "none",
        transition: "opacity 0.22s ease, transform 0.22s ease",
        maxWidth: "min(92vw, 440px)",
        textAlign: "center",
        boxShadow: "0 10px 28px rgba(0, 0, 0, 0.28)",
      });
      document.body.appendChild(el);
    }
    const dark = document.documentElement.getAttribute("data-theme") === "dark";
    el.style.background = dark ? "#F2EAD9" : "#221C16";
    el.style.color = dark ? "#1C1712" : "#FAF5EA";
    el.style.border = dark ? "1px solid rgba(28,23,18,0.2)" : "1px solid rgba(250,245,234,0.18)";
    el.textContent = message;
    el.style.opacity = "1";
    el.style.transform = "translateX(-50%) translateY(0)";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.style.opacity = "0";
      el.style.transform = "translateX(-50%) translateY(10px)";
    }, 2400);
  }

  // ---------- 4. 共用輕量對話框（原生 <dialog>） ----------
  function ensureDialog() {
    let dlg = document.getElementById("wlMockDialog");
    if (dlg) return dlg;
    dlg = document.createElement("dialog");
    dlg.id = "wlMockDialog";
    dlg.className = "wl-mock-dialog";
    dlg.innerHTML = `
      <div class="wl-dlg-shell">
        <div class="wl-dlg-head">
          <h3 class="wl-dlg-title" id="wlDlgTitle"></h3>
          <button type="button" class="wl-dlg-close" id="wlDlgClose" aria-label="關閉視窗">✕</button>
        </div>
        <div class="wl-dlg-body" id="wlDlgBody"></div>
      </div>
    `;
    document.body.appendChild(dlg);

    // 注入與深淺主題連動的基本對話框樣式
    const style = document.createElement("style");
    style.textContent = `
      .wl-mock-dialog {
        padding: 0;
        border: 1px solid rgba(120, 95, 68, 0.35);
        border-radius: 6px;
        max-width: min(92vw, 520px);
        width: 100%;
        background: #FAF6EE;
        color: #231C16;
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.35);
        font-family: "PingFang TC", "Microsoft JhengHei", "Noto Sans TC", sans-serif;
      }
      html[data-theme="dark"] .wl-mock-dialog {
        background: #201B16;
        color: #EFE7D8;
        border-color: rgba(214, 185, 138, 0.28);
      }
      .wl-mock-dialog::backdrop {
        background: rgba(15, 11, 8, 0.62);
        backdrop-filter: blur(3px);
      }
      .wl-dlg-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 16px 20px;
        border-bottom: 1px solid rgba(120, 95, 68, 0.22);
      }
      .wl-dlg-title {
        margin: 0;
        font-family: "Noto Serif TC", "Songti TC", "PMingLiU", Georgia, serif;
        font-size: 1.08rem;
        font-weight: 700;
        letter-spacing: 0.03em;
      }
      .wl-dlg-close {
        background: transparent;
        border: 1px solid currentColor;
        color: inherit;
        opacity: 0.65;
        width: 30px;
        height: 30px;
        border-radius: 4px;
        cursor: pointer;
        font-size: 14px;
        line-height: 1;
      }
      .wl-dlg-close:hover { opacity: 1; }
      .wl-dlg-body {
        padding: 18px 20px 22px;
        font-size: 0.9rem;
        line-height: 1.65;
      }
      .wl-dlg-field { display: flex; flex-direction: column; gap: 6px; margin-bottom: 12px; }
      .wl-dlg-field label { font-size: 0.8rem; font-weight: 600; opacity: 0.8; }
      .wl-dlg-field input, .wl-dlg-field select, .wl-dlg-field textarea {
        font: inherit;
        padding: 8px 10px;
        border-radius: 4px;
        border: 1px solid rgba(120, 95, 68, 0.35);
        background: rgba(255, 255, 255, 0.72);
        color: inherit;
      }
      html[data-theme="dark"] .wl-dlg-field input,
      html[data-theme="dark"] .wl-dlg-field select,
      html[data-theme="dark"] .wl-dlg-field textarea {
        background: rgba(0, 0, 0, 0.28);
        border-color: rgba(214, 185, 138, 0.28);
      }
      .wl-dlg-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
      .wl-dlg-btn {
        font: inherit;
        font-size: 0.85rem;
        padding: 8px 16px;
        border-radius: 4px;
        border: 1px solid rgba(120, 95, 68, 0.4);
        background: transparent;
        color: inherit;
        cursor: pointer;
      }
      .wl-dlg-btn.primary {
        background: #2C221A;
        color: #FAF5EA;
        border-color: #2C221A;
      }
      html[data-theme="dark"] .wl-dlg-btn.primary {
        background: #D8B472;
        color: #1A140F;
        border-color: #D8B472;
      }
      .wl-dlg-list { list-style: none; padding: 0; margin: 0; display: grid; gap: 10px; }
      .wl-dlg-list li {
        padding: 10px 12px;
        border-radius: 4px;
        border: 1px solid rgba(120, 95, 68, 0.22);
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 10px;
      }
      .wl-dlg-meta { font-size: 0.76rem; opacity: 0.7; }
    `;
    document.head.appendChild(style);

    dlg.querySelector("#wlDlgClose").addEventListener("click", () => dlg.close());
    dlg.addEventListener("click", (e) => {
      if (e.target === dlg) dlg.close();
    });
    return dlg;
  }

  function openDialog(title, htmlContent) {
    const dlg = ensureDialog();
    dlg.querySelector("#wlDlgTitle").textContent = title;
    dlg.querySelector("#wlDlgBody").innerHTML = htmlContent;
    if (typeof dlg.showModal === "function") {
      dlg.showModal();
    } else {
      dlg.setAttribute("open", "");
    }
    return dlg;
  }

  // 共用導覽列互動處理（新增收藏、觀看歷史、篡改猴、關於、ACG 專區、下拉選單）
  function bindCommonNav(options) {
    const opts = options || {};
    const onAddBookmark = typeof opts.onAddBookmark === "function" ? opts.onAddBookmark : null;
    const searchInput = opts.searchInput || document.getElementById("searchInput");

    // 1. 深淺切換按鈕
    document.querySelectorAll("[data-theme-toggle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = toggleTheme();
        showToast(next === "dark" ? "已切換為深色閱覽模式" : "已切換為淺色閱覽模式");
      });
    });

    // 2. 下拉選單（Docker / 個人選單）
    const dropdowns = Array.from(document.querySelectorAll("[data-dropdown]"));
    function closeAllDropdowns(except) {
      dropdowns.forEach((wrap) => {
        if (wrap === except) return;
        wrap.classList.remove("is-open");
        const trigger = wrap.querySelector("[data-dropdown-trigger]");
        if (trigger) trigger.setAttribute("aria-expanded", "false");
      });
    }
    dropdowns.forEach((wrap) => {
      const trigger = wrap.querySelector("[data-dropdown-trigger]");
      if (!trigger) return;
      trigger.addEventListener("click", (e) => {
        e.stopPropagation();
        const willOpen = !wrap.classList.contains("is-open");
        closeAllDropdowns(wrap);
        wrap.classList.toggle("is-open", willOpen);
        trigger.setAttribute("aria-expanded", String(willOpen));
      });
    });
    document.addEventListener("click", () => closeAllDropdowns(null));

    // 下拉選單內動作項目
    document.querySelectorAll("[data-mock-action]").forEach((item) => {
      item.addEventListener("click", (e) => {
        e.preventDefault();
        closeAllDropdowns(null);
        const action = item.getAttribute("data-mock-action");
        if (action === "add") {
          openAddBookmarkDialog(onAddBookmark);
        } else if (action === "history") {
          openDialog(
            "觀看歷史紀錄（示意）",
            `<p class="wl-dlg-meta" style="margin-top:0">最近開啟的 3 筆影音與動畫收藏：</p>
             <ul class="wl-dlg-list">
               <li><div><strong>葬送的芙莉蓮 — 第 28 話</strong><div class="wl-dlg-meta">ani.gamer.com.tw · 進度 19:42 / 24:10</div></div><span>今日</span></li>
               <li><div><strong>日本書籍裝幀師如何運用紙張肌理</strong><div class="wl-dlg-meta">youtube.com · 進度 31:05 / 42:18</div></div><span>昨日</span></li>
               <li><div><strong>低延遲影音串流與彈幕同步架構</strong><div class="wl-dlg-meta">bilibili.com · 進度 12:18 / 58:04</div></div><span>3 天前</span></li>
             </ul>`
          );
        } else if (action === "tampermonkey") {
          openDialog(
            "篡改猴一鍵收藏插件（示意）",
            `<p style="margin-top:0">安裝 <code>Web Library Helper.user.js</code> 後，在任何網頁按下快捷鍵即可入館典藏：</p>
             <ul class="wl-dlg-list">
               <li><span><strong>Alt + S</strong> — 一鍵擷取當前網頁標題、網址與摘要入庫</span><span class="wl-dlg-meta">收藏</span></li>
               <li><span><strong>Alt + N</strong> — 隨時呼出浮動記事本，自動歸檔至「筆記」分類</span><span class="wl-dlg-meta">筆記</span></li>
             </ul>
             <div class="wl-dlg-actions"><button type="button" class="wl-dlg-btn primary" onclick="document.getElementById('wlMockDialog').close()">我知道了</button></div>`
          );
        } else if (action === "about") {
          openDialog(
            "關於 Web Library 網頁收藏圖書館",
            `<p style="margin-top:0"><strong>Web Library</strong> 是一座面向個人知識典藏、影音追番與設計靈感整理的線上圖書館。此頁面為 <code>design-mockups/</code> 靜態視覺與結構原型，完全離線運作，不影響正式站資料。</p>
             <p class="wl-dlg-meta">設計稿切換快速傳送門：</p>
             <ul class="wl-dlg-list">
               <li><span>方向 A · 書架型（木紋層板與書脊抽閱）</span><a href="a-bookshelf.html" style="color:inherit;font-weight:700">前往檢視 →</a></li>
               <li><span>方向 B · 紙頁疊放型（棉紙堆疊與抬頁落頁）</span><a href="b-paper-stack.html" style="color:inherit;font-weight:700">前往檢視 →</a></li>
               <li><span>方向 C · 目錄卡櫃型（索引抽屜與借閱卡）</span><a href="c-card-catalog.html" style="color:inherit;font-weight:700">前往檢視 →</a></li>
             </ul>`
          );
        } else if (action === "acg") {
          openDialog(
            "ACG 影音漫讀專區入口（示意）",
            `<p style="margin-top:0">正式站中點擊此入口會以無縫 SPA 切換至 <code>acg.html</code>，保留頂部靈動島背景音樂不中斷。</p>
             <ul class="wl-dlg-list">
               <li><span><strong>每日新番放送表</strong> · Bangumi 即時追番同步</span><span class="wl-dlg-meta">動漫</span></li>
               <li><span><strong>劇院播放器</strong> · HLS 串流與即時彈幕軸</span><span class="wl-dlg-meta">劇院</span></li>
               <li><span><strong>條漫與小說書房</strong> · 本地 EPUB 與 3D 閱讀模式</span><span class="wl-dlg-meta">漫讀</span></li>
             </ul>
             <div class="wl-dlg-actions"><button type="button" class="wl-dlg-btn primary" onclick="document.getElementById('wlMockDialog').close()">返回本頁設計稿</button></div>`
          );
        } else {
          const msg = item.getAttribute("data-mock-msg") || "此為靜態設計稿示意操作，正式站將連接既有功能。";
          showToast(msg);
        }
      });
    });

    // 3. 手機版選單切換
    const navToggle = document.querySelector("[data-nav-toggle]");
    const navDrawer = document.querySelector("[data-nav-drawer]");
    if (navToggle && navDrawer) {
      navToggle.addEventListener("click", () => {
        const open = navDrawer.classList.toggle("is-open");
        navToggle.setAttribute("aria-expanded", String(open));
      });
    }

    // 4. 鍵盤快捷鍵：`/` 聚焦搜尋、`Escape` 關閉下拉選單
    document.addEventListener("keydown", (e) => {
      if (e.key === "/" && searchInput && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
        e.preventDefault();
        searchInput.focus();
      } else if (e.key === "Escape") {
        closeAllDropdowns(null);
      }
    });
  }

  function openAddBookmarkDialog(onAddBookmark) {
    const dlg = openDialog(
      "新增館藏書籤（設計稿即時體驗）",
      `<form id="wlMockAddForm">
         <div class="wl-dlg-field">
           <label for="wlAddTitle">館藏標題</label>
           <input id="wlAddTitle" required placeholder="例如：W3C CSS Color Module Level 5 規格書" />
         </div>
         <div class="wl-dlg-field">
           <label for="wlAddUrl">網址（自動擷取網域）</label>
           <input id="wlAddUrl" type="url" value="https://www.w3.org/TR/css-color-5/" required />
         </div>
         <div class="wl-dlg-field">
           <label for="wlAddCat">館藏分類</label>
           <select id="wlAddCat">
             <option value="web">一般網頁</option>
             <option value="anime">動畫</option>
             <option value="video">影片</option>
             <option value="manga">漫畫/小說</option>
             <option value="other">資源/其他</option>
             <option value="note">筆記</option>
           </select>
         </div>
         <div class="wl-dlg-field">
           <label for="wlAddTags">標籤（以逗號分隔）</label>
           <input id="wlAddTags" value="設計, 參考文件" />
         </div>
         <div class="wl-dlg-field">
           <label for="wlAddDesc">藏書摘錄</label>
           <textarea id="wlAddDesc" rows="2" placeholder="簡短記下收藏理由或重點章節...">新入庫的參考條目，支援即時展示於當前圖書館介面。</textarea>
         </div>
         <div class="wl-dlg-actions">
           <button type="button" class="wl-dlg-btn" onclick="document.getElementById('wlMockDialog').close()">取消</button>
           <button type="submit" class="wl-dlg-btn primary">登錄入館</button>
         </div>
       </form>`
    );

    const form = dlg.querySelector("#wlMockAddForm");
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const title = dlg.querySelector("#wlAddTitle").value.trim();
      const url = dlg.querySelector("#wlAddUrl").value.trim();
      const category = dlg.querySelector("#wlAddCat").value;
      const tags = dlg
        .querySelector("#wlAddTags")
        .value.split(/[,，、]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const desc = dlg.querySelector("#wlAddDesc").value.trim();

      let domain = "library.local";
      try {
        domain = new URL(url).hostname.replace(/^www\./, "");
      } catch (err) {}

      const meta = (global.WL_MOCK && global.WL_MOCK.CATEGORY_META[category]) || { dewey: "000.0" };
      const toneMap = {
        anime: "#8E3128",
        web: "#1E3F5E",
        video: "#8D521B",
        manga: "#523B72",
        other: "#265943",
        note: "#7A4C30",
      };
      const item = {
        id: "bm-new-" + Date.now(),
        title,
        domain,
        url,
        category,
        tags: tags.length ? tags : ["新入藏"],
        clicks: 1,
        pinned: false,
        createdAt: new Date().toISOString(),
        callNo: `${meta.dewey} / N${String(Math.floor(Math.random() * 89 + 10))}`,
        pages: 240,
        spineTone: toneMap[category] || "#2D4F4A",
        spineText: "#FAF4E8",
        desc: desc || "新登錄的館藏條目。",
        cover: "",
      };

      if (onAddBookmark) onAddBookmark(item);
      dlg.close();
      showToast(`已登錄《${title}》至館藏目錄`);
    });
  }

  // 初始化 GSAP 守衛
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initGsapGuard);
  } else {
    initGsapGuard();
  }

  global.WL_SHARED = {
    applyTheme,
    toggleTheme,
    isReducedMotion,
    showToast,
    openDialog,
    bindCommonNav,
  };
})(window);
