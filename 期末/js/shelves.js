/* ==========================================================================
 * js/shelves.js —— 階段 3D：主題書架左側抽屜（Q27）＋公開書架設定視窗（Q28）
 * --------------------------------------------------------------------------
 * - 主題書架清單存在帳號 profile.themeShelves（訪客存 sessionStorage）
 * - 書籤用 shelves: string[] 指向主題書架 id，可屬於多個
 * - 支援一鍵把主題書架匯出成內容包（POST /api/packs，Q2）
 * - 公開書架設定透過 POST /api/user/public-shelf 控制，分享頁為 shelf.html?c=<代碼>
 * ========================================================================== */
(function () {
  if (window.ThemeShelves) return;

  const GUEST_SHELVES_KEY = "web_library_theme_shelves";
  const ICONS = [
    "bi-bookshelf", "bi-bookmark-star", "bi-book", "bi-journal-text",
    "bi-stars", "bi-heart", "bi-lightning", "bi-collection-play",
    "bi-tv", "bi-globe2", "bi-code-slash", "bi-music-note-beamed",
    "bi-controller", "bi-palette", "bi-mortarboard", "bi-folder2"
  ];
  const PUBLIC_CATS = [
    { id: "web", label: "網頁" },
    { id: "video", label: "影片" },
    { id: "anime", label: "動漫" },
    { id: "manga", label: "漫畫" },
    { id: "other", label: "其他" }
  ];

  let shelves = [];
  let activeShelfId = null;
  let newShelfIcon = "bi-bookshelf";

  // 階段 6 第 25 項：分享連結用站台設定的公開網址（PUBLIC_BASE_URL）；沒設定就用目前網址，
  // 若目前是本機／區網網址，提醒別人打不開。站台資訊與判斷共用 js/site-info.js
  const getSiteInfo = () => window.WLSiteInfo.get();
  const isLocalHostname = (h) => window.WLSiteInfo.isLocalHostname(h);

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getCurrentUserObj() {
    try {
      const u = JSON.parse(sessionStorage.getItem("currentUser") || "null");
      if (u && u.token) return u;
    } catch (e) {}
    return null;
  }

  function isLoggedIn() {
    return !!getCurrentUserObj();
  }

  function getBookmarksList() {
    if (typeof state !== "undefined" && Array.isArray(state.bookmarks)) return state.bookmarks;
    return [];
  }

  function toast(msg, icon = "bi-check-circle-fill text-success") {
    if (typeof window.showToast === "function") window.showToast(msg, icon);
  }

  function loadShelvesFromLocal() {
    const u = getCurrentUserObj();
    if (u && Array.isArray(u.themeShelves)) {
      shelves = u.themeShelves.slice().sort((a, b) => (a.order || 0) - (b.order || 0));
      return shelves;
    }
    try {
      const raw = JSON.parse(sessionStorage.getItem(GUEST_SHELVES_KEY) || "[]");
      if (Array.isArray(raw)) {
        shelves = raw;
        return shelves;
      }
    } catch (e) {}
    shelves = [];
    return shelves;
  }

  async function syncShelvesFromServer() {
    if (!isLoggedIn()) {
      loadShelvesFromLocal();
      updateActiveBadge();
      return;
    }
    try {
      const res = await fetch("/api/user/profile");
      const data = await res.json().catch(() => ({}));
      const prof = data.profile || data.user;
      if (res.ok && prof && Array.isArray(prof.themeShelves)) {
        shelves = prof.themeShelves.slice().sort((a, b) => (a.order || 0) - (b.order || 0));
        const u = getCurrentUserObj();
        if (u) {
          u.themeShelves = shelves;
          if (prof.publicShelf) u.publicShelf = prof.publicShelf;
          sessionStorage.setItem("currentUser", JSON.stringify(u));
        }
      }
    } catch (e) {
      loadShelvesFromLocal();
    }
    updateActiveBadge();
  }

  async function persistShelves(nextList) {
    const normalized = nextList.slice(0, 30).map((s, idx) => ({
      id: s.id,
      name: String(s.name || "").trim().slice(0, 30),
      icon: ICONS.includes(s.icon) ? s.icon : "bi-bookshelf",
      order: idx
    }));

    if (!isLoggedIn()) {
      shelves = normalized;
      try { sessionStorage.setItem(GUEST_SHELVES_KEY, JSON.stringify(shelves)); } catch (e) {}
      return true;
    }

    const res = await fetch("/api/user/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ themeShelves: normalized })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success === false) {
      toast((data && data.error) || "儲存主題書架失敗", "bi-exclamation-triangle-fill text-danger");
      return false;
    }
    const prof = data.profile || data.user;
    shelves = (prof && Array.isArray(prof.themeShelves)) ? prof.themeShelves : normalized;
    const u = getCurrentUserObj();
    if (u) {
      u.themeShelves = shelves;
      sessionStorage.setItem("currentUser", JSON.stringify(u));
    }
    return true;
  }

  function updateActiveBadge() {
    const badge = document.getElementById("activeThemeShelfBadge");
    if (!badge) return;
    if (!activeShelfId) {
      badge.hidden = true;
      badge.innerHTML = "";
      return;
    }
    const found = shelves.find((s) => s.id === activeShelfId);
    if (!found) {
      activeShelfId = null;
      badge.hidden = true;
      badge.innerHTML = "";
      return;
    }
    badge.hidden = false;
    badge.innerHTML = `
      <i class="bi ${esc(found.icon)}" aria-hidden="true"></i>
      <span>主題書架：${esc(found.name)}</span>
      <button type="button" class="btn-close btn-close-white btn-sm ms-1 wl-fs-065" aria-label="清除主題書架篩選"></button>
    `;
    const closeBtn = badge.querySelector("button");
    if (closeBtn) closeBtn.addEventListener("click", clearFilter);
  }

  function setActiveShelf(id) {
    activeShelfId = id || null;
    updateActiveBadge();
    if (typeof window.renderBookmarks === "function") window.renderBookmarks();
  }

  function clearFilter() {
    setActiveShelf(null);
  }

  function getActiveShelfId() {
    return activeShelfId;
  }

  function ensureOffcanvasEl() {
    let el = document.getElementById("themeShelvesOffcanvas");
    if (el) return el;
    el = document.createElement("div");
    el.id = "themeShelvesOffcanvas";
    el.className = "offcanvas offcanvas-start";
    el.tabIndex = -1;
    el.setAttribute("aria-labelledby", "themeShelvesOffcanvasLabel");
    el.innerHTML = `
      <div class="offcanvas-header border-bottom">
        <h5 class="offcanvas-title fw-bold" id="themeShelvesOffcanvasLabel">
          <i class="bi bi-bookshelf me-2" aria-hidden="true"></i>主題書架
        </h5>
        <button type="button" class="btn-close" data-bs-dismiss="offcanvas" aria-label="關閉"></button>
      </div>
      <div class="offcanvas-body d-flex flex-column gap-3" id="themeShelvesOffcanvasBody"></div>
    `;
    document.body.appendChild(el);
    return el;
  }

  async function exportShelfToPack(shelf) {
    if (!isLoggedIn()) {
      toast("請先登入帳號才能將主題書架匯出成內容包", "bi-person-lock text-warning");
      return;
    }
    const items = getBookmarksList()
      .filter((b) => Array.isArray(b.shelves) && b.shelves.includes(shelf.id) && /^https?:\/\//i.test(b.url || ""))
      .slice(0, 200)
      .map((b) => ({
        kind: "link",
        title: b.title || b.url,
        url: b.url,
        cover: b.cover || ""
      }));
    if (items.length === 0) {
      toast("這個主題書架目前沒有可匯出的網址書籤", "bi-info-circle text-info");
      return;
    }
    const res = await fetch("/api/packs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: shelf.name,
        description: `由主題書架「${shelf.name}」匯出的內容包快照`,
        items
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      toast((data && data.error) || "匯出成內容包失敗", "bi-exclamation-triangle-fill text-danger");
      return;
    }
    toast(`已將「${shelf.name}」（${items.length} 筆）匯出成內容包，可到學習站檢視`);
  }

  function renderDrawerBody() {
    const body = document.getElementById("themeShelvesOffcanvasBody");
    if (!body) return;
    const bms = getBookmarksList();
    const countFor = (id) => bms.filter((b) => Array.isArray(b.shelves) && b.shelves.includes(id)).length;

    const listHtml = shelves.map((s, idx) => `
      <div class="wl-shelf-drawer-item ${activeShelfId === s.id ? "is-active" : ""}">
        <button type="button" class="wl-shelf-drawer-pick" data-pick-shelf="${esc(s.id)}">
          <i class="bi ${esc(s.icon)}" aria-hidden="true"></i>
          <span class="text-truncate fw-semibold">${esc(s.name)}</span>
          <span class="badge text-bg-secondary ms-auto">${countFor(s.id)}</span>
        </button>
        <div class="btn-group btn-group-sm">
          <button type="button" class="btn btn-outline-secondary" data-move-up="${idx}" ${idx === 0 ? "disabled" : ""} title="上移"><i class="bi bi-arrow-up"></i></button>
          <button type="button" class="btn btn-outline-secondary" data-move-down="${idx}" ${idx === shelves.length - 1 ? "disabled" : ""} title="下移"><i class="bi bi-arrow-down"></i></button>
          <button type="button" class="btn btn-outline-primary" data-export-pack="${esc(s.id)}" title="一鍵匯出成內容包"><i class="bi bi-box-arrow-up-right"></i></button>
          <button type="button" class="btn btn-outline-secondary" data-rename-shelf="${esc(s.id)}" title="改名"><i class="bi bi-pencil"></i></button>
          <button type="button" class="btn btn-outline-danger" data-delete-shelf="${esc(s.id)}" title="刪除"><i class="bi bi-trash"></i></button>
        </div>
      </div>
    `).join("");

    const iconsHtml = ICONS.map((ic) =>
      `<button type="button" class="wl-shelf-icon-btn ${ic === newShelfIcon ? "is-selected" : ""}" data-pick-icon="${ic}" title="${ic}" aria-label="${ic}"><i class="bi ${ic}"></i></button>`
    ).join("");

    body.innerHTML = `
      <div>
        <button type="button" class="btn btn-sm w-100 mb-2 ${!activeShelfId ? "btn-primary" : "btn-outline-secondary"}" id="btnShelfShowAll">
          <i class="bi bi-grid me-1" aria-hidden="true"></i>全部書籤（${bms.length}）
        </button>
        ${listHtml || '<p class="small text-muted mb-0">尚未建立任何主題書架。可在下方新增，並於書籤編輯視窗勾選歸類。</p>'}
      </div>
      <hr class="my-1" />
      <form id="formAddThemeShelf" class="d-flex flex-column gap-2">
        <label class="form-label fw-bold small mb-0" for="inputNewShelfName">新增主題書架（上限 30 個）</label>
        <div class="input-group input-group-sm">
          <input type="text" class="form-control" id="inputNewShelfName" maxlength="30" placeholder="例如：前端筆記、期末專題" required />
          <button type="submit" class="btn btn-primary" ${shelves.length >= 30 ? "disabled" : ""}>新增</button>
        </div>
        <div class="wl-shelf-icon-picker" id="newShelfIconPicker">${iconsHtml}</div>
      </form>
    `;

    const offcanvas = window.bootstrap.Offcanvas.getOrCreateInstance(ensureOffcanvasEl());
    body.querySelector("#btnShelfShowAll").addEventListener("click", () => {
      setActiveShelf(null);
      offcanvas.hide();
    });
    body.querySelectorAll("[data-pick-shelf]").forEach((btn) => {
      btn.addEventListener("click", () => {
        setActiveShelf(btn.dataset.pickShelf);
        offcanvas.hide();
      });
    });
    body.querySelectorAll("[data-move-up]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const i = Number(btn.dataset.moveUp);
        if (i <= 0) return;
        const copy = shelves.slice();
        [copy[i - 1], copy[i]] = [copy[i], copy[i - 1]];
        if (await persistShelves(copy)) renderDrawerBody();
      });
    });
    body.querySelectorAll("[data-move-down]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const i = Number(btn.dataset.moveDown);
        if (i >= shelves.length - 1) return;
        const copy = shelves.slice();
        [copy[i], copy[i + 1]] = [copy[i + 1], copy[i]];
        if (await persistShelves(copy)) renderDrawerBody();
      });
    });
    body.querySelectorAll("[data-export-pack]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = shelves.find((s) => s.id === btn.dataset.exportPack);
        if (target) exportShelfToPack(target);
      });
    });
    body.querySelectorAll("[data-rename-shelf]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const target = shelves.find((s) => s.id === btn.dataset.renameShelf);
        if (!target) return;
        const nextName = prompt("輸入新的主題書架名稱（1～30 字）：", target.name);
        if (!nextName || !nextName.trim()) return;
        const copy = shelves.map((s) => s.id === target.id ? { ...s, name: nextName.trim().slice(0, 30) } : s);
        if (await persistShelves(copy)) {
          updateActiveBadge();
          renderDrawerBody();
          toast("已更新主題書架名稱");
        }
      });
    });
    body.querySelectorAll("[data-delete-shelf]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const target = shelves.find((s) => s.id === btn.dataset.deleteShelf);
        if (!target || !confirm(`確定要刪除主題書架「${target.name}」？（書籤本身不會被刪除）`)) return;
        const copy = shelves.filter((s) => s.id !== target.id);
        if (await persistShelves(copy)) {
          if (activeShelfId === target.id) setActiveShelf(null);
          renderDrawerBody();
          toast("已刪除主題書架", "bi-trash3 text-danger");
        }
      });
    });
    body.querySelectorAll("[data-pick-icon]").forEach((btn) => {
      btn.addEventListener("click", () => {
        newShelfIcon = btn.dataset.pickIcon;
        body.querySelectorAll("[data-pick-icon]").forEach((b) => {
          b.classList.toggle("is-selected", b.dataset.pickIcon === newShelfIcon);
        });
      });
    });
    body.querySelector("#formAddThemeShelf").addEventListener("submit", async (e) => {
      e.preventDefault();
      const input = body.querySelector("#inputNewShelfName");
      const name = (input && input.value || "").trim().slice(0, 30);
      if (!name) return;
      const newId = "shf_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
      const copy = [...shelves, { id: newId, name, icon: newShelfIcon, order: shelves.length }];
      if (await persistShelves(copy)) {
        renderDrawerBody();
        toast(`已建立主題書架「${name}」`);
      }
    });
  }

  async function openDrawer() {
    await syncShelvesFromServer();
    const el = ensureOffcanvasEl();
    renderDrawerBody();
    window.bootstrap.Offcanvas.getOrCreateInstance(el).show();
  }

  function renderBookmarkModalPicker(selectedIds, publicOverride) {
    loadShelvesFromLocal();
    const host = document.getElementById("bmShelvesPicker");
    if (host) {
      const chosen = new Set(Array.isArray(selectedIds) ? selectedIds : []);
      if (shelves.length === 0) {
        host.innerHTML = `<span class="small text-muted">尚未建立主題書架（可由主頁「主題書架」抽屜新增）</span>`;
      } else {
        host.innerHTML = shelves.map((s) => `
          <label class="wl-bookmark-shelf-check">
            <input type="checkbox" class="form-check-input mt-0" value="${esc(s.id)}" ${chosen.has(s.id) ? "checked" : ""} />
            <i class="bi ${esc(s.icon)}" aria-hidden="true"></i>
            <span>${esc(s.name)}</span>
          </label>
        `).join("");
      }
    }
    const pubSel = document.getElementById("bmPublicOverride");
    if (pubSel) {
      pubSel.value = publicOverride === "show" || publicOverride === "hide" ? publicOverride : "";
    }
  }

  function readBookmarkModalValues() {
    const host = document.getElementById("bmShelvesPicker");
    const checked = host
      ? Array.from(host.querySelectorAll('input[type="checkbox"]:checked')).map((el) => el.value).slice(0, 10)
      : [];
    const pubSel = document.getElementById("bmPublicOverride");
    const rawPub = pubSel ? pubSel.value : "";
    const publicOverride = rawPub === "show" || rawPub === "hide" ? rawPub : null;
    return { shelves: checked, publicOverride };
  }

  /* ========================================================================
   * 公開書架設定視窗（Q28）：個人選單「公開書架設定」
   * ======================================================================== */
  function ensurePublicShelfModal() {
    let el = document.getElementById("publicShelfSettingsModal");
    if (el) return el;
    el = document.createElement("div");
    el.id = "publicShelfSettingsModal";
    el.className = "modal fade";
    el.tabIndex = -1;
    el.setAttribute("aria-hidden", "true");
    el.innerHTML = `
      <div class="modal-dialog modal-dialog-centered">
        <div class="modal-content">
          <div class="modal-header">
            <h5 class="modal-title fw-bold"><i class="bi bi-globe2 me-2" aria-hidden="true"></i>公開書架設定</h5>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="關閉"></button>
          </div>
          <div class="modal-body" id="publicShelfSettingsBody"></div>
        </div>
      </div>`;
    document.body.appendChild(el);
    return el;
  }

  async function openPublicShelfSettings() {
    const modalEl = ensurePublicShelfModal();
    const body = modalEl.querySelector("#publicShelfSettingsBody");
    window.bootstrap.Modal.getOrCreateInstance(modalEl).show();

    if (!isLoggedIn()) {
      body.innerHTML = `<p class="text-muted mb-0">請先登入帳號後再管理公開書架設定。</p>`;
      return;
    }

    body.innerHTML = `<div class="text-center py-4 text-muted">讀取設定中…</div>`;
    let ps = { enabled: false, code: null, categories: { web: false, video: false, anime: false, manga: false, other: false } };
    try {
      const res = await fetch("/api/user/profile");
      const data = await res.json().catch(() => ({}));
      const prof = data.profile || data.user;
      if (res.ok && prof && prof.publicShelf) ps = prof.publicShelf;
    } catch (e) {}

    const site = (await getSiteInfo()) || {};
    // 2026-12-12：站長可在這裡直接設定分享用網址（存 data/site-settings.json，優先於 .env 的 PUBLIC_BASE_URL）
    const tokenHeaders = () => {
      const u = getCurrentUserObj();
      return u && u.token ? { "X-WL-Token": u.token } : {};
    };
    let urlInfo = {};
    try { urlInfo = await fetch("/api/site-info/public-url", { headers: tokenHeaders() }).then((r) => r.json()); } catch (e) {}
    let shareBase, localOnly, otherHost;
    const computeBase = () => {
      shareBase = site.publicBaseUrl || location.origin;
      localOnly = !site.publicBaseUrl && isLocalHostname(location.hostname);
      // 第 38 項：分享連結的網址和目前開著的網站不同（PUBLIC_BASE_URL 設成別的網址）時提醒——
      // 公開書架只會從「書籤所在的這台伺服器」讀資料，連結若指到另一台（例如 Render），對方會看到「不在本站」
      otherHost = "";
      try { if (site.publicBaseUrl && new URL(site.publicBaseUrl).origin !== location.origin) otherHost = new URL(site.publicBaseUrl).host; } catch (e) {}
    };
    computeBase();
    const renderForm = () => {
      // 連結只在「已儲存為啟用」且有代碼時才有效；關閉中的舊代碼打開會顯示「找不到」，所以不顯示，改成說明怎麼做
      const shareUrl = ps.enabled && ps.code ? `${shareBase}/shelf.html?c=${encodeURIComponent(ps.code)}` : "";
      const linkHint = shareUrl ? "" : (ps.code
        ? "公開書架目前是關閉的，之前的連結打開會顯示「找不到」。勾選「啟用唯讀公開書架」並按「儲存設定」，原本的連結就會恢復。"
        : "勾選「啟用唯讀公開書架」、選好要公開的分類，再按「儲存設定」，這裡就會出現可以分享的連結。");
      const catsHtml = PUBLIC_CATS.map((c) => `
        <div class="form-check form-check-inline">
          <input class="form-check-input" type="checkbox" id="psCat_${c.id}" data-ps-cat="${c.id}" ${ps.categories && ps.categories[c.id] ? "checked" : ""} />
          <label class="form-check-label" for="psCat_${c.id}">${c.label}</label>
        </div>
      `).join("");

      body.innerHTML = `
        <div class="form-check form-switch mb-3">
          <input class="form-check-input" type="checkbox" id="psEnabledToggle" ${ps.enabled ? "checked" : ""} />
          <label class="form-check-label fw-bold" for="psEnabledToggle">啟用唯讀公開書架</label>
        </div>
        <div class="mb-3">
          <div class="fw-semibold small mb-2">要公開的分類（筆記 note 永遠不會公開）</div>
          <div>${catsHtml}</div>
          <div class="form-text">單一書籤可在編輯視窗使用「公開書架覆寫」強制公開或隱藏。</div>
          <p class="small text-warning-emphasis mb-0 mt-1" id="psNoCatWarn" role="note" hidden><i class="bi bi-exclamation-triangle" aria-hidden="true"></i> 還沒勾選任何分類：公開書架會是空的（除非個別書籤設了「強制公開」）。</p>
        </div>
        ${linkHint ? `<div class="mb-3">
          <div class="fw-semibold small mb-1">公開書架連結</div>
          <p class="small text-muted mb-0" id="psLinkHint"><i class="bi bi-link-45deg" aria-hidden="true"></i> ${esc(linkHint)}</p>
        </div>` : ""}
        <div class="mb-3" ${shareUrl ? "" : "hidden"}>
          <label class="form-label fw-semibold small">公開書架連結</label>
          <div class="input-group input-group-sm mb-2">
            <input type="text" class="form-control" id="psShareUrlInput" readonly value="${esc(shareUrl)}" />
            <button type="button" class="btn btn-outline-primary" id="btnPsCopyUrl">複製</button>
            <a class="btn btn-outline-secondary" href="${esc(shareUrl)}" target="_blank" rel="noopener noreferrer">預覽</a>
          </div>
          ${localOnly ? `<p class="wl-share-local-warn" role="note"><i class="bi bi-exclamation-triangle" aria-hidden="true"></i> 這是本機網址，別人打不開；${urlInfo.isOwner ? "在下方「分享用網址」" : "請站長在公開書架設定的「分享用網址」"}填這台伺服器的對外網址（區網 IP、通道網址）後才能分享，或部署到 Render。</p>` : ""}
          ${otherHost ? `<p class="wl-share-local-warn" role="note"><i class="bi bi-info-circle" aria-hidden="true"></i> 連結用的是分享用網址（${esc(otherHost)}）。它必須是這台伺服器的對外網址；若指到另一台伺服器（例如 Render），那邊沒有你在這裡的帳號與書籤，打開會顯示「這個書架不在本站」。</p>` : ""}
          <div class="form-text mb-2">公開書架只存在於產生連結的這台伺服器：8090、8095、Render 各自是不同的資料庫，要分享哪一台的書籤，就在那一台開啟並複製連結。</div>
          <button type="button" class="btn btn-sm btn-outline-warning" id="btnPsRegen">
            <i class="bi bi-arrow-repeat me-1" aria-hidden="true"></i>重新產生代碼（舊連結將立即失效）
          </button>
        </div>
        ${urlInfo.isOwner ? `<div class="mb-3 p-2 border rounded" id="psPublicUrlBox">
          <label class="form-label fw-semibold small mb-1" for="psPublicUrlInput">站長設定：分享用網址</label>
          <div class="input-group input-group-sm mb-1">
            <input type="url" class="form-control" id="psPublicUrlInput" placeholder="例如 http://192.168.x.x:8095" value="${esc(urlInfo.saved || "")}" />
            <button type="button" class="btn btn-outline-primary" id="btnPsSaveUrl">儲存網址</button>
          </div>
          <div class="form-text">別人要用哪個網址連到「這台伺服器」，分享連結就用它（公開書架、學習站內容包）。同一個 Wi-Fi／區網的人：填 <code>http://這台電腦的區網 IP:埠號</code>；外網的人：要先用 Cloudflare Tunnel、Tailscale Funnel 之類的通道把這台開到網路上，再填通道網址。留空＝用 .env 的 PUBLIC_BASE_URL（${urlInfo.envUrl ? esc(urlInfo.envUrl) : "目前沒設定"}）。</div>
        </div>` : ""}
        <div class="d-flex justify-content-end gap-2 pt-2 border-top">
          <button type="button" class="btn btn-sm btn-secondary" data-bs-dismiss="modal">關閉</button>
          <button type="button" class="btn btn-sm btn-primary" id="btnPsSave">儲存設定</button>
        </div>
      `;

      const noCatWarn = body.querySelector("#psNoCatWarn");
      const syncNoCatWarn = () => {
        const on = body.querySelector("#psEnabledToggle").checked;
        const any = !!body.querySelector("[data-ps-cat]:checked");
        if (noCatWarn) noCatWarn.hidden = !(on && !any);
      };
      body.querySelectorAll("#psEnabledToggle, [data-ps-cat]").forEach((cb) => cb.addEventListener("change", syncNoCatWarn));
      syncNoCatWarn();

      const copyBtn = body.querySelector("#btnPsCopyUrl");
      if (copyBtn) {
        copyBtn.addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(shareUrl);
            toast("已複製公開書架連結");
          } catch (e) {}
        });
      }

      const save = async (regenerate = false) => {
        const enabled = !!body.querySelector("#psEnabledToggle").checked;
        const categories = {};
        PUBLIC_CATS.forEach((c) => {
          const cb = body.querySelector(`[data-ps-cat="${c.id}"]`);
          categories[c.id] = !!(cb && cb.checked);
        });
        const res = await fetch("/api/user/public-shelf", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ enabled, categories, regenerate })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.ok === false) {
          toast((data && data.error) || "儲存公開書架設定失敗", "bi-exclamation-triangle-fill text-danger");
          return;
        }
        ps = data.publicShelf || ps;
        const u = getCurrentUserObj();
        if (u) {
          u.publicShelf = ps;
          sessionStorage.setItem("currentUser", JSON.stringify(u));
        }
        renderForm();
        toast(regenerate ? "已重新產生公開代碼（舊連結已失效）" : "公開書架設定已儲存");
      };

      body.querySelector("#btnPsSave").addEventListener("click", () => save(false));
      const saveUrlBtn = body.querySelector("#btnPsSaveUrl");
      if (saveUrlBtn) {
        saveUrlBtn.addEventListener("click", async () => {
          const url = body.querySelector("#psPublicUrlInput").value.trim();
          const res = await fetch("/api/site-info/public-url", {
            method: "POST",
            headers: Object.assign({ "Content-Type": "application/json" }, tokenHeaders()),
            body: JSON.stringify({ url })
          }).catch(() => null);
          const data = res ? await res.json().catch(() => ({})) : {};
          if (!res || !res.ok || data.ok === false) {
            toast((data && data.error) || "儲存分享用網址失敗", "bi-exclamation-triangle-fill text-danger");
            return;
          }
          urlInfo = data;
          site.publicBaseUrl = data.url || ""; // 共用的 site-info 物件一起更新，學習站等其他分享連結也會用新網址
          computeBase();
          renderForm();
          toast(url ? "分享用網址已儲存" : "已清除，改用 .env 的設定");
        });
      }
      const regenBtn = body.querySelector("#btnPsRegen");
      if (regenBtn) {
        regenBtn.addEventListener("click", () => {
          if (confirm("確定要重新產生代碼？舊的公開書架連結會立即失效。")) save(true);
        });
      }
    };

    renderForm();
  }

  document.addEventListener("DOMContentLoaded", () => {
    loadShelvesFromLocal();
    updateActiveBadge();
  });

  window.ThemeShelves = {
    ICONS,
    openDrawer,
    getActiveShelfId,
    setActiveShelf,
    clearFilter,
    syncFromServer: syncShelvesFromServer,
    renderBookmarkModalPicker,
    readBookmarkModalValues,
    updateActiveBadge
  };
  window.openPublicShelfSettings = openPublicShelfSettings;
  if (window.WLActions) {
    window.WLActions.register({
      openPublicShelfSettings,
      openThemeShelvesDrawer: openDrawer
    });
  }
})();
