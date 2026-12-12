// ================================================================
// command-palette.js — 階段 1 B4「Ctrl+K 全站搜尋」
// ----------------------------------------------------------------
// 做什麼：按 Ctrl+K（Mac 是 ⌘K）跳出一個搜尋框，可以同時找：
//   動作（前往 ACG、外觀與版面、新增書籤、自習室、新手導覽、切換深淺色…）、書籤、漫畫／小說書架、最近閱覽紀錄。
// 全部在前端比對，不打 API。原本的「/ 聚焦導覽列搜尋框」不受影響。
// 無障礙：輸入框是 role="combobox"，清單是 role="listbox"，用 aria-activedescendant 標出目前選中的項目；
//   ↑↓ 移動、Enter 執行、Shift+Enter 對書籤改用新分頁開啟、Esc 關閉。
// 對外介面：window.CommandPalette = { open(), close() }
// ================================================================
(function () {
  "use strict";

  const MODAL_ID = "commandPaletteModal";
  const PER_GROUP = 8;

  let results = [];   // 目前畫出來的結果（扁平陣列，順序與畫面一致）
  let activeIdx = -1; // 目前選中第幾個
  let returnFocus = null;

  // ---------------- 比對 ----------------
  /** 正規化：全形轉半形、大小寫不分、去頭尾空白（讓「ＡＢＣ」「abc」都找得到） */
  function norm(s) {
    return String(s || "")
      .replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
      .replace(/　/g, " ")
      .toLowerCase()
      .trim();
  }

  /**
   * 計分：標題開頭符合 3 分 > 標題中某個字詞開頭符合 2 分 > 標題包含 1.5 分 > 其他欄位包含 1 分；不符合回傳 0
   * @param {string} q 已正規化的關鍵字
   * @param {string} title 標題
   * @param {string[]} extra 其他可搜尋的欄位（網址、標籤、備註）
   */
  function score(q, title, extra) {
    if (!q) return 1;
    const t = norm(title);
    if (t.startsWith(q)) return 3;
    if (t.split(/[\s\-_/・·:：、，,。]+/).some((w) => w.startsWith(q))) return 2;
    if (t.includes(q)) return 1.5;
    if ((extra || []).some((x) => norm(x).includes(q))) return 1;
    return 0;
  }

  /** 把符合的字反白：拆成「普通文字＋<mark>」的節點，全部用 textContent，不拼 HTML */
  function highlight(text, q) {
    const frag = document.createDocumentFragment();
    const src = String(text || "");
    const i = q ? norm(src).indexOf(q) : -1;
    // norm 只做一對一字元轉換（全形→半形、大小寫），所以索引可以直接對回原字串
    if (i < 0) { frag.appendChild(document.createTextNode(src)); return frag; }
    frag.appendChild(document.createTextNode(src.slice(0, i)));
    const mark = document.createElement("mark");
    mark.textContent = src.slice(i, i + q.length);
    frag.appendChild(mark);
    frag.appendChild(document.createTextNode(src.slice(i + q.length)));
    return frag;
  }

  // ---------------- 資料來源 ----------------
  const onHome = () => !!document.getElementById("bookmarkContainer");
  const goPage = (url) => (typeof seamlessNavigateTo === "function" ? seamlessNavigateTo(url) : (location.href = url));

  /** 動作清單；available() 回傳 false 的動作不顯示（例如 ACG 頁沒有「外觀與版面」） */
  function actions() {
    return [
      { title: "前往 ACG 專區", icon: "bi-collection-play", keys: ["acg", "動畫", "漫畫", "小說"], available: onHome, run: () => goPage("acg.html") },
      { title: "回圖書館主頁", icon: "bi-house", keys: ["home", "首頁", "主頁"], available: () => !onHome(), run: () => goPage("index.html") },
      { title: "新增書籤", icon: "bi-bookmark-plus", keys: ["add", "收藏"], available: () => !!document.getElementById("openAddModalBtn"), run: () => document.getElementById("openAddModalBtn").click() },
      { title: "外觀與版面", icon: "bi-palette", keys: ["色系", "主題", "版面", "appearance"], available: () => typeof window.openAppearanceDrawer === "function" && onHome(), run: () => window.openAppearanceDrawer() },
      { title: "切換深淺色", icon: "bi-moon-stars", keys: ["dark", "深色", "淺色", "主題"], available: () => typeof toggleThemeMode === "function", run: () => toggleThemeMode() },
      { title: "自習室（番茄鐘＋白噪音）", icon: "bi-hourglass-split", keys: ["study", "番茄", "專注", "pomodoro"], available: () => !!window.StudyRoom, run: () => window.StudyRoom.open() },
      { title: "訂閱資料夾與追更管理", icon: "bi-folder2-open", keys: ["訂閱", "rss", "通知", "追更", "subscriptions"], available: () => !!window.NotificationsCenter, run: () => window.NotificationsCenter.openModal() },
      { title: "新書到館時間軸", icon: "bi-stars", keys: ["新書", "到館", "通知", "arrivals", "timeline"], available: () => !!window.NotificationsCenter, run: () => window.NotificationsCenter.scrollToArrivals() },
      { title: "公開書架設定", icon: "bi-globe2", keys: ["公開", "分享", "書架", "public", "share"], available: () => typeof window.openPublicShelfSettings === "function", run: () => window.openPublicShelfSettings() },
      { title: "回報問題", icon: "bi-bug", keys: ["bug", "回報", "問題", "錯誤", "issue", "feedback"], available: () => !!(window.WLFeedback && window.WLFeedback.available), run: () => window.WLFeedback.open() },
      { title: "GitHub 倉庫", icon: "bi-github", keys: ["github", "原始碼", "倉庫", "repo", "source"], available: () => !!(window.WLFeedback && window.WLFeedback.available), run: () => window.WLFeedback.openRepo() },
      { title: "新手導覽", icon: "bi-signpost-split", keys: ["tour", "教學", "說明"], available: () => !!window.WebLibraryTour && onHome(), run: () => window.WebLibraryTour.start(true) },
      {
        title: "站內開啟目前選中的書",
        icon: "bi-window",
        keys: ["站內", "閱讀模式"],
        available: () => typeof state !== "undefined" && !!state.shelfOpenId && !!window.openBookmarkInSite,
        run: () => window.openBookmarkInSite(state.shelfOpenId),
      },
    ].filter((a) => {
      try { return a.available(); } catch (e) { return false; }
    });
  }

  /** 依關鍵字算出分組結果 */
  function search(rawQ) {
    const q = norm(rawQ);
    const groups = [];
    const pick = (list) => list.filter((x) => x._s > 0).sort((a, b) => b._s - a._s).slice(0, PER_GROUP);

    // 1. 動作
    groups.push({
      name: "動作",
      items: pick(actions().map((a) => ({ ...a, kind: "action", _s: score(q, a.title, a.keys) }))),
    });

    if (q) {
      // 2. 書籤：標題、網址、標籤、備註
      const bms = typeof state !== "undefined" && Array.isArray(state.bookmarks) ? state.bookmarks : [];
      groups.push({
        name: "書籤",
        items: pick(bms.map((b) => ({
          kind: "bookmark",
          id: b.id,
          url: b.url,
          title: b.title || b.url,
          sub: (() => { try { return new URL(b.url).hostname.replace(/^www\./, ""); } catch (e) { return ""; } })(),
          icon: b.pinned ? "bi-pin-angle" : "bi-bookmark",
          _s: score(q, b.title, [b.url, b.description, b.desc, ...(Array.isArray(b.tags) ? b.tags : [])]),
        }))),
      });

      // 3. 漫畫／小說書架（點了用書名開啟該閱讀器的搜尋，最穩定）
      const shelf = [];
      (Array.isArray(window._mangaBookshelfMemory) ? window._mangaBookshelfMemory : []).forEach((b) => {
        if (b && b.title) shelf.push({ kind: "shelf", title: b.title, sub: "漫畫書架", icon: "bi-journal-richtext", run: () => window.openTachimangaReader && window.openTachimangaReader(b.title), _s: score(q, b.title, [b.author]) });
      });
      (Array.isArray(window._novelBookshelfMemory) ? window._novelBookshelfMemory : []).forEach((b) => {
        if (b && b.title) shelf.push({ kind: "shelf", title: b.title, sub: "小說書架", icon: "bi-book-half", run: () => window.openLegadoReader && window.openLegadoReader(b.title), _s: score(q, b.title, [b.author]) });
      });
      groups.push({ name: "書架", items: pick(shelf) });
    }

    // 4. 最近閱覽紀錄（沒打字時也顯示，方便直接續看）
    const recent = typeof window.getRecentReading === "function" ? window.getRecentReading(20) : [];
    const KIND_LABEL = { bookmark: "網頁", manga: "漫畫", novel: "小說", anime: "動畫", video: "影片" };
    groups.push({
      name: q ? "閱覽紀錄" : "最近閱覽",
      items: pick(recent.map((r) => ({
        kind: "recent",
        title: r.title,
        sub: [KIND_LABEL[r.kind], r.progress].filter(Boolean).join(" · "),
        icon: "bi-clock-history",
        run: () => r.open(),
        _s: score(q, r.title, [r.progress]),
      }))).slice(0, q ? PER_GROUP : 5),
    });

    return { q, groups: groups.filter((g) => g.items.length) };
  }

  // ---------------- 畫面 ----------------
  function ensureModal() {
    let modal = document.getElementById(MODAL_ID);
    if (modal) return modal;
    modal = document.createElement("div");
    modal.className = "modal fade command-palette-modal";
    modal.id = MODAL_ID;
    modal.tabIndex = -1;
    modal.setAttribute("aria-label", "全站搜尋");
    modal.innerHTML = `
      <div class="modal-dialog modal-dialog-scrollable">
        <div class="modal-content">
          <div class="cmdk-input-row">
            <i class="bi bi-search" aria-hidden="true"></i>
            <input type="text" class="cmdk-input" role="combobox" aria-expanded="true" aria-controls="cmdkList"
              aria-autocomplete="list" aria-label="搜尋書籤、書架、紀錄或動作" placeholder="搜尋書籤、書架、紀錄或動作…"
              autocomplete="off" spellcheck="false">
            <kbd class="cmdk-esc">Esc</kbd>
          </div>
          <div class="modal-body cmdk-body">
            <div class="cmdk-list" id="cmdkList" role="listbox" aria-label="搜尋結果"></div>
          </div>
          <div class="cmdk-foot" aria-hidden="true">
            <span><kbd>↑</kbd><kbd>↓</kbd> 移動</span><span><kbd>Enter</kbd> 開啟</span><span><kbd>Shift</kbd>+<kbd>Enter</kbd> 新分頁</span>
          </div>
        </div>
      </div>`;
    document.body.appendChild(modal);

    const input = modal.querySelector(".cmdk-input");
    input.addEventListener("input", () => render(input.value));
    input.addEventListener("keydown", onKey);
    modal.addEventListener("shown.bs.modal", () => input.focus());
    modal.addEventListener("hidden.bs.modal", () => {
      if (returnFocus && document.contains(returnFocus)) returnFocus.focus();
      returnFocus = null;
    });
    // 滑鼠：移過去就選中，點了就執行
    modal.querySelector(".cmdk-list").addEventListener("mousemove", (e) => {
      const opt = e.target.closest("[data-idx]");
      if (opt) setActive(Number(opt.dataset.idx), false);
    });
    modal.querySelector(".cmdk-list").addEventListener("click", (e) => {
      const opt = e.target.closest("[data-idx]");
      if (opt) execute(Number(opt.dataset.idx), e.shiftKey);
    });
    return modal;
  }

  function render(rawQ) {
    const modal = document.getElementById(MODAL_ID);
    const list = modal.querySelector(".cmdk-list");
    const { q, groups } = search(rawQ);
    results = [];
    const frag = document.createDocumentFragment();
    groups.forEach((g, gi) => {
      const group = document.createElement("div");
      group.setAttribute("role", "group");
      group.setAttribute("aria-labelledby", `cmdkG${gi}`);
      const head = document.createElement("div");
      head.className = "cmdk-group";
      head.id = `cmdkG${gi}`;
      head.textContent = g.name;
      group.appendChild(head);
      g.items.forEach((it) => {
        const idx = results.length;
        results.push(it);
        const opt = document.createElement("div");
        opt.className = "cmdk-item";
        opt.id = `cmdkOpt${idx}`;
        opt.dataset.idx = idx;
        opt.setAttribute("role", "option");
        opt.setAttribute("aria-selected", "false");
        const icon = document.createElement("i");
        icon.className = "bi " + (it.icon || "bi-dot");
        icon.setAttribute("aria-hidden", "true");
        const text = document.createElement("span");
        text.className = "cmdk-text";
        const t = document.createElement("span");
        t.className = "cmdk-title";
        t.appendChild(highlight(it.title, q));
        text.appendChild(t);
        if (it.sub) {
          const s = document.createElement("span");
          s.className = "cmdk-sub";
          s.textContent = it.sub;
          text.appendChild(s);
        }
        opt.append(icon, text);
        group.appendChild(opt);
      });
      frag.appendChild(group);
    });
    if (!results.length) {
      const empty = document.createElement("div");
      empty.className = "cmdk-empty";
      empty.textContent = "找不到符合的項目";
      frag.appendChild(empty);
    }
    list.replaceChildren(frag);
    setActive(results.length ? 0 : -1, true);
  }

  function setActive(idx, scroll) {
    const modal = document.getElementById(MODAL_ID);
    if (!modal) return;
    const input = modal.querySelector(".cmdk-input");
    modal.querySelectorAll(".cmdk-item.is-active").forEach((n) => {
      n.classList.remove("is-active");
      n.setAttribute("aria-selected", "false");
    });
    activeIdx = idx;
    const opt = idx >= 0 ? document.getElementById(`cmdkOpt${idx}`) : null;
    if (opt) {
      opt.classList.add("is-active");
      opt.setAttribute("aria-selected", "true");
      input.setAttribute("aria-activedescendant", opt.id);
      if (scroll) opt.scrollIntoView({ block: "nearest" });
    } else {
      input.removeAttribute("aria-activedescendant");
    }
  }

  function onKey(e) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!results.length) return;
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((activeIdx + step + results.length) % results.length, true);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (activeIdx >= 0) execute(activeIdx, e.shiftKey);
    } else if (e.key === "Home" && results.length) {
      e.preventDefault(); setActive(0, true);
    } else if (e.key === "End" && results.length) {
      e.preventDefault(); setActive(results.length - 1, true);
    }
  }

  /** 執行第 idx 個結果：先關掉面板（等關閉動畫結束），再做事，避免兩個對話框疊在一起 */
  function execute(idx, newTab) {
    const it = results[idx];
    if (!it) return;
    const modal = document.getElementById(MODAL_ID);
    returnFocus = null; // 執行動作時焦點交給新開的東西，不還回去
    const run = () => {
      if (it.kind === "bookmark") {
        if (newTab) window.jumpToBookmark && window.jumpToBookmark(it.id);
        else if (window.openBookmarkInSite) window.openBookmarkInSite(it.id);
        else window.jumpToBookmark && window.jumpToBookmark(it.id);
      } else if (typeof it.run === "function") {
        it.run();
      }
    };
    modal.addEventListener("hidden.bs.modal", run, { once: true });
    bootstrap.Modal.getOrCreateInstance(modal).hide();
  }

  function open() {
    const modal = ensureModal();
    if (modal.classList.contains("show")) return;
    returnFocus = document.activeElement;
    const input = modal.querySelector(".cmdk-input");
    input.value = "";
    render("");
    bootstrap.Modal.getOrCreateInstance(modal).show();
    // 疊在其他視窗（例如漫畫閱覽器 z-index 1065）上面時，遮罩也要跟著蓋過去
    setTimeout(() => {
      const bds = document.querySelectorAll(".modal-backdrop");
      if (bds.length) bds[bds.length - 1].style.zIndex = "1082";
    }, 0);
  }

  function close() {
    const modal = document.getElementById(MODAL_ID);
    if (modal) bootstrap.Modal.getOrCreateInstance(modal).hide();
  }

  window.CommandPalette = { open, close };

  // Ctrl+K／⌘K：window 層只綁一次（SPA 換頁不會重綁）。在其他對話框裡也能叫出來；已開著就關掉。
  if (!window._cmdkBound) {
    window._cmdkBound = true;
    window.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        const m = document.getElementById(MODAL_ID);
        if (m && m.classList.contains("show")) close();
        else open();
      }
    });
    // 導覽列上的提示鈕（data-cmdk-open）用事件委派，SPA 換頁換掉導覽列也照樣有效
    document.addEventListener("click", (e) => {
      if (e.target.closest("[data-cmdk-open]")) {
        e.preventDefault();
        // 手機版：先收起漢堡選單
        const collapse = e.target.closest(".navbar-collapse.show");
        if (collapse && window.bootstrap) bootstrap.Collapse.getOrCreateInstance(collapse).hide();
        open();
      }
    });
  }
  // Mac 顯示 ⌘K，其他顯示 Ctrl K
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const syncHint = () => document.querySelectorAll("[data-cmdk-key]").forEach((k) => { k.textContent = isMac ? "⌘K" : "Ctrl K"; });
  syncHint();
  window.CommandPalette.syncHint = syncHint;
})();
