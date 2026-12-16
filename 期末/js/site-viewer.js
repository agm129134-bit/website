// ================================================================
// site-viewer.js — 階段 1 B2「站內開啟網頁」面板
// ----------------------------------------------------------------
// 做什麼：在本站裡直接看書籤指向的網頁，不必另開分頁。
// 怎麼做（第五輪決議「內嵌預覽＋閱讀模式備援」）：
//   1. 先問後端 /api/reader/check：對方允許被嵌入（或是 YouTube／Bilibili）就用 sandbox iframe 顯示。
//   2. 不允許嵌入 → 改顯示「閱讀模式」：後端 /api/reader/extract 抽出的純文字正文＋非 AI 內容摘要。
//   3. 連正文都抽不到 → 只提供「新分頁開啟」。
// 安全重點：
//   - 不做整頁代理（對方的程式不會跑在本站網域，偷不到登入 token）。
//   - iframe 不給 allow-top-navigation，對方不能把整個分頁導走。
//   - 閱讀模式的每一段文字都用 textContent 放進去，絕不用 innerHTML。
// 對外介面：window.SiteViewer = { open(item, triggerEl), close() }、window.openBookmarkInSite(id, triggerEl)
// ================================================================
(function () {
  "use strict";

  const MODAL_ID = "siteViewerModal";
  const IFRAME_TIMEOUT_MS = 8000;
  const FONT_KEY = "web_library_reader_font";

  let current = null;     // { url, title, check, article, mode: 'web'|'reader'|'external' }
  let lastTrigger = null;
  let lastBookmarkId = null; // 從書籤開啟時記下 id，找不到原按鈕時用來把焦點放回那本書
  let iframeTimer = null;
  let loadToken = 0;      // 每次開新網頁 +1；舊請求晚回來時比對不符就丟掉

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }
  function hostOf(url) {
    try { return new URL(url).hostname.replace(/^www\./, ""); } catch (e) { return String(url || ""); }
  }

  async function api(path, url) {
    let res;
    try {
      res = await fetch(`${path}?url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(20000) });
    } catch (e) {
      throw new Error("連不上本站伺服器，請稍後再試");
    }
    if (res.status === 429) throw new Error("開得太頻繁了，請等一分鐘再試");
    if (res.status === 403) throw new Error("這個網址不允許從本站開啟");
    let json = null;
    try { json = await res.json(); } catch (e) { json = null; }
    if (!res.ok || !json) throw new Error((json && json.error) || "暫時無法讀取這個網頁");
    return json;
  }

  function ensureModal() {
    let modal = document.getElementById(MODAL_ID);
    if (modal) return modal;
    modal = el("div", "modal fade site-viewer-modal");
    modal.id = MODAL_ID;
    modal.tabIndex = -1;
    modal.setAttribute("aria-labelledby", "siteViewerTitle");
    modal.setAttribute("aria-hidden", "true");
    modal.innerHTML = `
      <div class="modal-dialog modal-fullscreen">
        <div class="modal-content">
          <div class="site-viewer-bar">
            <img class="site-viewer-favicon" alt="" width="20" height="20" referrerpolicy="no-referrer">
            <div class="site-viewer-heading">
              <h2 class="site-viewer-title" id="siteViewerTitle"></h2>
              <span class="site-viewer-host"></span>
            </div>
            <div class="btn-group btn-group-sm site-viewer-modes" role="group" aria-label="顯示方式">
              <button type="button" class="btn" data-sv-mode="web"><i class="bi bi-window" aria-hidden="true"></i> 網頁</button>
              <button type="button" class="btn" data-sv-mode="reader"><i class="bi bi-book" aria-hidden="true"></i> 閱讀模式</button>
            </div>
            <div class="site-viewer-font btn-group btn-group-sm" role="group" aria-label="閱讀模式字級">
              <button type="button" class="btn" data-sv-font="-1" aria-label="縮小字級">A-</button>
              <button type="button" class="btn" data-sv-font="1" aria-label="放大字級">A+</button>
            </div>
            <a class="btn btn-sm site-viewer-external" target="_blank" rel="noopener noreferrer">
              <i class="bi bi-box-arrow-up-right" aria-hidden="true"></i><span class="d-none d-md-inline"> 新分頁開啟</span>
            </a>
            <button type="button" class="btn-close site-viewer-close" data-bs-dismiss="modal" aria-label="關閉"></button>
          </div>
          <div class="site-viewer-body" aria-live="polite"></div>
        </div>
      </div>`;
    document.body.appendChild(modal);
    modal.addEventListener("click", (e) => {
      const modeBtn = e.target.closest("[data-sv-mode]");
      if (modeBtn && !modeBtn.disabled) { switchMode(modeBtn.dataset.svMode); return; }
      const fontBtn = e.target.closest("[data-sv-font]");
      if (fontBtn) changeFont(Number(fontBtn.dataset.svFont));
    });
    modal.addEventListener("hidden.bs.modal", () => {
      clearBody();
      current = null;
      focusTrigger();
      lastTrigger = null;
      lastBookmarkId = null;
    });
    return modal;
  }

  /**
   * 把焦點還給打開面板的按鈕。開啟時 markBookmarkVisited() 會重畫書籤，原本那顆按鈕可能已被換掉，
   * 這時用同樣的 data-on-click + data-args 內容在頁面上找「新的那顆」（閱覽檯優先）。
   */
  function focusTrigger() {
    let t = lastTrigger;
    if (t && !document.contains(t)) {
      const action = t.getAttribute && t.getAttribute("data-on-click");
      const args = t.getAttribute && t.getAttribute("data-args");
      const sig = action ? action + "|" + (args || "") : "";
      t = null;
      if (sig) {
        const same = [...document.querySelectorAll("[data-on-click]")].filter(
          (n) => (n.getAttribute("data-on-click") + "|" + (n.getAttribute("data-args") || "")) === sig
        );
        t = same.find((n) => n.closest("#readingDesk") && n.offsetParent !== null) || same.find((n) => n.offsetParent !== null) || null;
      }
      // 找不到可見的按鈕（例如窄螢幕閱覽檯抽屜已收起）→ 回到書架上那本書／那張卡片
      if (!t && lastBookmarkId) {
        const id = CSS.escape(lastBookmarkId);
        t = document.querySelector(`.shelf-book[data-id="${id}"]`) || document.querySelector(`[data-id="${id}"] button, [data-id="${id}"]`);
      }
    }
    if (t && typeof t.focus === "function") t.focus();
  }

  function bodyEl() { return document.querySelector(`#${MODAL_ID} .site-viewer-body`); }
  function clearBody() {
    clearTimeout(iframeTimer);
    const body = bodyEl();
    if (body) body.replaceChildren();
  }

  function showSkeleton() {
    const box = el("div", "site-viewer-skeleton");
    box.setAttribute("aria-label", "載入中");
    for (let i = 0; i < 6; i++) box.appendChild(el("div", "sv-skel-line"));
    bodyEl().replaceChildren(box);
  }

  function showNotice(icon, message, extra) {
    const box = el("div", "site-viewer-notice");
    const i = el("i", "bi " + icon);
    i.setAttribute("aria-hidden", "true");
    const p = el("p", null, message);
    const actions = el("div", "site-viewer-notice-actions");
    const open = el("a", "btn site-viewer-primary");
    open.href = current ? current.url : "#";
    open.target = "_blank";
    open.rel = "noopener noreferrer";
    open.innerHTML = '<i class="bi bi-box-arrow-up-right" aria-hidden="true"></i> 新分頁開啟';
    actions.appendChild(open);
    if (extra) actions.appendChild(extra);
    box.append(i, p, actions);
    bodyEl().replaceChildren(box);
  }

  function showIframe(src, isVideo) {
    const wrap = el("div", "site-viewer-frame-wrap" + (isVideo ? " is-video" : ""));
    const frame = document.createElement("iframe");
    frame.className = "site-viewer-frame";
    frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups allow-forms allow-presentation");
    frame.setAttribute("referrerpolicy", "no-referrer");
    frame.setAttribute("allow", "fullscreen; picture-in-picture");
    frame.setAttribute("allowfullscreen", "");
    frame.title = current ? current.title : "內嵌網頁";
    frame.src = src;
    const myToken = loadToken;
    clearTimeout(iframeTimer);
    iframeTimer = setTimeout(() => {
      if (myToken !== loadToken) return;
      const tip = el("div", "site-viewer-frame-tip");
      tip.appendChild(el("span", null, "這個網站可能沒辦法在這裡顯示。"));
      if (current && current.check && current.check.mode !== "video") {
        const b = el("button", "btn btn-sm", "改用閱讀模式");
        b.type = "button";
        b.addEventListener("click", () => switchMode("reader"));
        tip.appendChild(b);
      }
      const a = el("a", "btn btn-sm", "新分頁開啟");
      a.href = current ? current.url : "#";
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      tip.appendChild(a);
      wrap.appendChild(tip);
    }, IFRAME_TIMEOUT_MS);
    frame.addEventListener("load", () => clearTimeout(iframeTimer), { once: true });
    wrap.appendChild(frame);
    bodyEl().replaceChildren(wrap);
    if (isVideo && typeof pauseIslandMusicForVideo === "function") pauseIslandMusicForVideo();
  }

  async function showReader() {
    const myToken = loadToken;
    if (!current.article) {
      showSkeleton();
      try {
        // 階段 6（第 13c 項）：與 reading-desk.js 共用 /api/reader/extract 前端快取
        const sharedCache = (window.__wlExtractJsonCache = window.__wlExtractJsonCache || new Map());
        if (sharedCache.has(current.url)) {
          current.article = sharedCache.get(current.url);
        } else {
          current.article = await api("/api/reader/extract", current.url);
          if (current.article && current.article.ok) {
            if (sharedCache.size >= 100) {
              const oldest = sharedCache.keys().next().value;
              if (oldest !== undefined) sharedCache.delete(oldest);
            }
            sharedCache.set(current.url, current.article);
          }
        }
      } catch (e) {
        if (myToken !== loadToken) return;
        showNotice("bi-exclamation-triangle", e.message);
        return;
      }
      if (myToken !== loadToken) return;
    }
    const art = current.article;
    if (!art.ok) {
      // 後端說明為什麼沒有正文：不是網頁、對方網站回錯誤（例如 429 太頻繁、403 拒絕）、或真的沒有正文
      const why = art.reason === "not-html"
        ? "這個網址不是一般網頁，沒有可閱讀的正文"
        : art.reason === "http-error"
          ? `對方網站拒絕了本站的讀取（HTTP ${Number(art.status) || "錯誤"}），請改用新分頁開啟`
          : "這頁沒有可閱讀的正文";
      showNotice("bi-file-earmark-x", why);
      return;
    }
    const page = el("article", "site-viewer-reader");
    page.lang = art.lang || "";
    page.appendChild(el("h1", "sv-reader-title", art.title || current.title));
    const meta = [art.siteName || hostOf(art.url || current.url), art.byline].filter(Boolean).join(" · ");
    if (meta) page.appendChild(el("p", "sv-reader-meta", meta));
    if (art.summary && (art.summary.text || (art.summary.sentences || []).length)) {
      const card = el("section", "sv-summary");
      card.setAttribute("aria-label", "內容摘要");
      const head = el("div", "sv-summary-head");
      head.appendChild(el("strong", null, "內容摘要"));
      head.appendChild(el("span", "sv-summary-badge", "自動擷取，非 AI 產生"));
      card.appendChild(head);
      card.appendChild(el("p", null, art.summary.text || art.summary.sentences.join("")));
      page.appendChild(card);
    }
    const TAGS = { h: "h2", p: "p", li: "li", quote: "blockquote", pre: "pre" };
    let list = null;
    (art.blocks || []).forEach((b) => {
      const tag = TAGS[b.type] || "p";
      if (tag === "li") {
        if (!list) { list = el("ul"); page.appendChild(list); }
        list.appendChild(el("li", null, b.text));
        return;
      }
      list = null;
      page.appendChild(el(tag, null, b.text));
    });
    page.appendChild(el("p", "sv-reader-foot", "閱讀模式由本站從原網頁擷取文字，排版與圖片可能與原網頁不同。"));
    applyFont(page);
    bodyEl().replaceChildren(page);
    bodyEl().scrollTop = 0;
  }

  function syncToolbar() {
    const modal = document.getElementById(MODAL_ID);
    if (!modal || !current) return;
    const check = current.check || {};
    const webOk = check.mode === "embed" || check.mode === "video";
    const readerOk = check.mode === "embed" || check.mode === "reader";
    modal.querySelectorAll("[data-sv-mode]").forEach((b) => {
      const m = b.dataset.svMode;
      const ok = m === "web" ? webOk : readerOk;
      b.disabled = !ok || !current.check;
      b.classList.toggle("active", current.mode === m);
      b.setAttribute("aria-pressed", current.mode === m ? "true" : "false");
      b.title = ok ? "" : (m === "web" ? (check.reason || "對方網站不允許被嵌入") : "這頁沒有可閱讀的正文");
    });
    modal.querySelector(".site-viewer-font").hidden = current.mode !== "reader";
  }

  function switchMode(mode) {
    if (!current) return;
    current.mode = mode;
    clearTimeout(iframeTimer);
    if (mode === "web") showIframe(current.check.embedUrl || current.url, current.check.mode === "video");
    else if (mode === "reader") showReader();
    syncToolbar();
  }

  function readFont() {
    try { return Math.min(28, Math.max(14, Number(sessionStorage.getItem(FONT_KEY)) || 18)); } catch (e) { return 18; }
  }
  function applyFont(page) {
    const p = page || document.querySelector(".site-viewer-reader");
    if (p) p.style.setProperty("--sv-font", readFont() + "px");
  }
  function changeFont(delta) {
    const next = Math.min(28, Math.max(14, readFont() + delta * 2));
    try { sessionStorage.setItem(FONT_KEY, String(next)); } catch (e) { }
    applyFont();
  }

  async function open(item, triggerEl) {
    if (!item || !/^https?:\/\//i.test(item.url || "")) {
      if (typeof showToast === "function") showToast("這個書籤沒有有效的網址", "bi-exclamation-triangle text-warning");
      return;
    }
    const modal = ensureModal();
    loadToken++;
    const myToken = loadToken;
    lastTrigger = triggerEl || document.activeElement;
    current = { url: item.url, title: item.title || hostOf(item.url), check: null, article: null, mode: null };
    modal.querySelector(".site-viewer-title").textContent = current.title;
    modal.querySelector(".site-viewer-host").textContent = hostOf(item.url);
    modal.querySelector(".site-viewer-external").href = item.url;
    const fav = modal.querySelector(".site-viewer-favicon");
    fav.hidden = true; // 注意：不要用 Google favicon 服務（會把網域送給第三方）；若書籤有 favicon 欄位再用
    if (item.favicon && /^https:\/\//i.test(item.favicon)) {
      fav.onload = () => { fav.hidden = false; };
      fav.src = item.favicon;
    }
    syncToolbar();
    showSkeleton();
    bootstrap.Modal.getOrCreateInstance(modal).show();
    try {
      const check = await api("/api/reader/check", item.url);
      if (myToken !== loadToken) return;
      current.check = check;
      if (check.mode === "video" || check.mode === "embed") switchMode("web");
      else if (check.mode === "reader") switchMode("reader");
      else {
        current.mode = "external";
        syncToolbar();
        showNotice("bi-shield-lock", check.reason || "這個網站不允許在其他網站裡顯示，也沒有可閱讀的正文");
      }
    } catch (e) {
      if (myToken !== loadToken) return;
      current.check = { mode: "external" };
      current.mode = "external";
      syncToolbar();
      showNotice("bi-exclamation-triangle", e.message);
    }
  }

  function close() {
    const modal = document.getElementById(MODAL_ID);
    loadToken++;
    clearBody();
    if (!modal) return;
    const inst = bootstrap.Modal.getInstance(modal);
    if (inst) inst.dispose();
    modal.remove();
    document.querySelectorAll(".modal-backdrop").forEach((b) => b.remove());
    if (!document.querySelector(".modal.show")) {
      document.body.classList.remove("modal-open");
      document.body.style.removeProperty("overflow");
      document.body.style.removeProperty("padding-right");
    }
    current = null;
  }

  window.SiteViewer = { open, close };

  window.openBookmarkInSite = function (id, triggerEl) {
    const list = (typeof state !== "undefined" && state.bookmarks) || [];
    const item = list.find((b) => b.id === id);
    if (!item) return;
    if (typeof window.markBookmarkVisited === "function") window.markBookmarkVisited(id);
    lastBookmarkId = id;
    open({ url: item.url, title: item.title, favicon: item.favicon }, triggerEl);
  };
  if (window.WLActions) {
    window.WLActions.register({
      openBookmarkInSite: window.openBookmarkInSite
    });
  }
})();
