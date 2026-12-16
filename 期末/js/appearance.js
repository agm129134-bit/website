// ==================== 外觀與版面設定抽屜 (Appearance & Layout Drawer) ====================
// 從個人選單「外觀與版面」打開的 Bootstrap offcanvas 側邊抽屜：
//   1. 色系：四張色卡(oak / walnut / birch / classic)，點了立刻換（沿用 app.js 的 applyPalette）。
//   2. 深淺色：沿用 app.js 的 applyThemeMode，記在 sessionStorage 的 web_library_theme。
//   3. 版面區塊：主頁區塊標了 data-section-id，可拖曳把手 ⋮⋮ 重排、開關顯示；方向鍵也能移動。
//      套用方式是在 <head> 放一個 <style id="wlLayoutStyle">，用 CSS order 與 display:none 控制，不重建 DOM；
//      這個 style 在 SPA 換頁時不會被換掉，所以主頁↔ACG 來回設定都不會丟。
// 儲存：登入者防抖 600ms 後 POST /api/user/profile（palette、layoutPref），同時更新 sessionStorage 的 currentUser；
//       訪客只存 sessionStorage（web_library_palette、web_library_layout），不寫伺服器、不用 localStorage。
// 對外介面：window.AppearanceSettings = { open, applyLayout, getLayout, cleanLayout, SECTIONS }
//           window.openAppearanceDrawer()（給選單 onclick 用）
(function () {
  "use strict";

  const PALETTES = [
    { id: "oak", name: "橡木羊皮紙", desc: "溫暖米黃・預設", sw: ["#F6F1E7", "#FFFDF8", "#9A5B25", "#8B5E3C"] },
    { id: "walnut", name: "胡桃木", desc: "銀行家綠燈", sw: ["#F3EFE6", "#FAF7F0", "#245943", "#5C3D2E"] },
    { id: "birch", name: "北歐白樺", desc: "燕麥紙・磚紅", sw: ["#F7F5F0", "#FFFFFF", "#A64B3C", "#C2A687"] },
    { id: "classic", name: "極簡", desc: "原本的簡約風", sw: ["#F8FAFC", "#FFFFFF", "#2563EB", "#CBD5E1"] },
  ];
  const PALETTE_IDS = PALETTES.map((p) => p.id);

  // 主頁區塊（順序 = 預設順序）。fixed: true 表示不在 <main> 裡（導覽列的搜尋列），只能顯示／隱藏、不能排序。
  const SECTIONS = [
    { id: "stats", name: "統計卡", icon: "bi-bar-chart-line" },
    { id: "acg-entry", name: "ACG 專區入口", icon: "bi-collection-play" },
    { id: "toolbar", name: "分類與工具列", icon: "bi-funnel" },
    { id: "continue", name: "繼續閱讀", icon: "bi-clock-history" },
    { id: "arrivals", name: "新書到館", icon: "bi-stars" },
    { id: "read-later-tower", name: "積讀書塔", icon: "bi-stack" },
    { id: "bookmarks", name: "書籤清單", icon: "bi-bookmarks" },
    { id: "search", name: "導覽列搜尋列", icon: "bi-search", fixed: true },
  ];
  const ORDERABLE = SECTIONS.filter((s) => !s.fixed).map((s) => s.id);
  const KNOWN = new Set(SECTIONS.map((s) => s.id));
  // 這兩個不能同時隱藏，否則使用者找不到任何書籤
  const ESSENTIAL = ["bookmarks", "search"];
  const ID_RE = /^[a-z0-9-]{1,32}$/;
  const SAVE_DELAY = 600;
  const LAYOUT_KEY = "web_library_layout";
  const SYNC_FLAG = "web_library_appearance_synced";

  // ---------- 資料 ----------
  function readUser() {
    try { return JSON.parse(sessionStorage.getItem("currentUser") || "null"); } catch (e) { return null; }
  }
  function isAccount(u) { return !!(u && u.token); }

  // 清理版面設定：只留格式正確的 id、去重、各最多 30 項；未知 id 保留（之後新增區塊時舊設定還能用），
  // 但 order 一定補齊目前所有可排序區塊，hidden 只留目前認得的區塊。
  function cleanLayout(raw) {
    const list = (v) => {
      const out = [];
      (Array.isArray(v) ? v : []).forEach((id) => {
        if (typeof id === "string" && ID_RE.test(id) && !out.includes(id) && out.length < 30) out.push(id);
      });
      return out;
    };
    const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    const order = list(src.order).filter((id) => ORDERABLE.includes(id));
    // 舊設定沒有的區塊（例如階段 1 新增的「繼續閱讀」）補在「預設位置」：
    // 插在預設順序裡排在它後面、而且已在清單中的第一個區塊前面；都沒有才放最後。
    ORDERABLE.forEach((id, i) => {
      if (order.includes(id)) return;
      const next = ORDERABLE.slice(i + 1).find((x) => order.includes(x));
      if (next) order.splice(order.indexOf(next), 0, id);
      else order.push(id);
    });
    let hidden = list(src.hidden).filter((id) => KNOWN.has(id));
    // 防呆：舊資料若把書籤清單與搜尋列都藏了，就把書籤清單放出來
    if (ESSENTIAL.every((id) => hidden.includes(id))) hidden = hidden.filter((id) => id !== "bookmarks");
    return { order, hidden };
  }

  function getLayout() {
    const u = readUser();
    if (isAccount(u)) return cleanLayout(u.layoutPref);
    try { return cleanLayout(JSON.parse(sessionStorage.getItem(LAYOUT_KEY) || "null")); } catch (e) { return cleanLayout(null); }
  }

  function getPalette() {
    const p = document.documentElement.getAttribute("data-palette");
    return PALETTE_IDS.includes(p) ? p : "oak";
  }

  // 把設定寫進本分頁（登入者寫 currentUser；訪客寫自己的 key）
  function storeLocal(layout) {
    const u = readUser();
    try {
      if (isAccount(u)) {
        u.layoutPref = layout;
        u.palette = getPalette();
        sessionStorage.setItem("currentUser", JSON.stringify(u));
      } else {
        sessionStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      }
    } catch (e) {}
  }

  // ---------- 儲存到伺服器（防抖） ----------
  let saveTimer = 0;
  function scheduleSave() {
    if (!isAccount(readUser())) return; // 訪客不寫伺服器
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DELAY);
  }
  async function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = 0; // 0 = 沒有待送的變更（pagehide 與 syncFromServer 都靠它判斷）
    if (!isAccount(readUser())) return;
    try {
      // app.js 的 fetch 包裝會自動帶 X-WL-Token
      const res = await fetch("/api/user/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ palette: getPalette(), layoutPref: getLayout() }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || !data.success) throw new Error((data && data.error) || "HTTP " + res.status);
    } catch (err) {
      toast(`外觀設定沒有存到伺服器：${err.message}`, "bi-exclamation-triangle text-warning");
    }
  }
  // 關頁前還有沒送的變更就立刻送（keepalive 讓請求在頁面關掉後仍能送出）
  window.addEventListener("pagehide", () => {
    if (!saveTimer) return;
    clearTimeout(saveTimer);
    saveTimer = 0;
    const u = readUser();
    if (!isAccount(u)) return;
    try {
      fetch("/api/user/profile", {
        method: "POST",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ palette: getPalette(), layoutPref: getLayout() }),
      });
    } catch (e) {}
  });

  function toast(msg, icon) {
    if (typeof window.showToast === "function") window.showToast(msg, icon);
    else if (typeof showToast === "function") showToast(msg, icon);
  }

  // ---------- 套用版面 ----------
  // 使用可建構樣式表（CSSStyleSheet + document.adoptedStyleSheets），取代動態 <style> 元素以符合嚴格版 CSP。
  // adoptedStyleSheets 排在所有 <link> 樣式表之後，覆蓋優先順序與原本附加於 <head> 尾端一致。
  let layoutSheet = window.__wlLayoutSheet || null;

  function applyLayout(layout) {
    const l = layout ? cleanLayout(layout) : getLayout();
    let css = "";
    l.order.forEach((id, i) => { css += `[data-section-id="${id}"]{order:${i}}`; });
    l.hidden.forEach((id) => { css += `[data-section-id="${id}"]{display:none!important}`; });
    if (typeof CSSStyleSheet !== "undefined" && "adoptedStyleSheets" in document) {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      const prev = layoutSheet || window.__wlLayoutSheet || null;
      document.adoptedStyleSheets = [...document.adoptedStyleSheets.filter((s) => s !== prev), sheet];
      layoutSheet = sheet;
      window.__wlLayoutSheet = sheet;
    }
    // 同步 hidden 屬性（給輔助科技看）；CSS 已經處理顯示
    document.querySelectorAll("[data-section-id]").forEach((el) => {
      el.hidden = l.hidden.includes(el.getAttribute("data-section-id"));
    });
    if (window.ScrollReveal && typeof window.ScrollReveal.refreshSoon === "function") window.ScrollReveal.refreshSoon();
    return l;
  }

  function commitLayout(layout) {
    const l = cleanLayout(layout);
    storeLocal(l);
    applyLayout(l);
    scheduleSave();
    renderSections();
    return l;
  }

  // ---------- 抽屜 ----------
  let drawerEl = null;
  let liveEl = null;

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function buildDrawer() {
    // SPA 換頁會移除 body 裡的舊節點，所以每次打開都確認抽屜還在
    if (drawerEl && drawerEl.isConnected) return drawerEl;
    drawerEl = document.createElement("div");
    drawerEl.className = "offcanvas offcanvas-end appearance-drawer";
    drawerEl.id = "appearanceDrawer";
    drawerEl.tabIndex = -1;
    drawerEl.setAttribute("aria-labelledby", "appearanceDrawerTitle");
    drawerEl.innerHTML = `
      <div class="offcanvas-header border-bottom">
        <h5 class="offcanvas-title d-flex align-items-center gap-2" id="appearanceDrawerTitle"><i class="bi bi-palette2"></i> 外觀與版面</h5>
        <button type="button" class="btn-close" data-bs-dismiss="offcanvas" aria-label="關閉"></button>
      </div>
      <div class="offcanvas-body">
        <section class="mb-4" aria-labelledby="appearancePaletteTitle">
          <h6 class="appearance-heading" id="appearancePaletteTitle">色系</h6>
          <div class="appearance-palettes" role="radiogroup" aria-labelledby="appearancePaletteTitle">
            ${PALETTES.map((p) => `
              <button type="button" class="appearance-palette" role="radio" aria-checked="false" data-palette-id="${p.id}">
                <span class="appearance-swatches" aria-hidden="true">${p.sw.map((c) => `<span data-style="background:${c}"></span>`).join("")}</span>
                <span class="appearance-palette-name">${esc(p.name)}</span>
                <span class="appearance-palette-desc">${esc(p.desc)}</span>
              </button>`).join("")}
          </div>
        </section>

        <section class="mb-4" aria-labelledby="appearanceModeTitle">
          <h6 class="appearance-heading" id="appearanceModeTitle">深淺色</h6>
          <div class="form-check form-switch d-flex align-items-center gap-2 ps-0">
            <input class="form-check-input ms-0" type="checkbox" role="switch" id="appearanceDarkSwitch" />
            <label class="form-check-label" for="appearanceDarkSwitch"><i class="bi bi-moon-stars"></i> 深色模式</label>
          </div>
        </section>

        <section aria-labelledby="appearanceLayoutTitle">
          <div class="d-flex align-items-center justify-content-between mb-1">
            <h6 class="appearance-heading mb-0" id="appearanceLayoutTitle">主頁區塊</h6>
            <button type="button" class="btn btn-sm btn-outline-secondary rounded-pill" id="appearanceLayoutReset">
              <i class="bi bi-arrow-counterclockwise"></i> 還原預設
            </button>
          </div>
          <p class="appearance-hint">按住 <i class="bi bi-grip-vertical"></i> 拖曳調整順序；或點一下把手後用 ↑ ↓ 鍵移動。</p>
          <ul class="appearance-sections list-unstyled mb-2" id="appearanceSectionList"></ul>
          <ul class="appearance-sections list-unstyled" id="appearanceFixedList"></ul>
        </section>
        <div class="visually-hidden" aria-live="polite" id="appearanceLive"></div>
      </div>`;
    document.body.appendChild(drawerEl);
    liveEl = drawerEl.querySelector("#appearanceLive");

    drawerEl.querySelectorAll(".appearance-palette").forEach((btn) => {
      btn.addEventListener("click", () => setPalette(btn.dataset.paletteId));
      btn.addEventListener("keydown", onPaletteKey);
    });
    drawerEl.querySelector("#appearanceDarkSwitch").addEventListener("change", (e) => {
      const theme = e.target.checked ? "dark" : "light";
      if (typeof window.applyThemeMode === "function") window.applyThemeMode(theme);
      try { sessionStorage.setItem("web_library_theme", theme); } catch (err) {}
    });
    drawerEl.querySelector("#appearanceLayoutReset").addEventListener("click", () => {
      commitLayout({ order: ORDERABLE.slice(), hidden: [] });
      announce("主頁區塊已還原預設");
    });
    // 主題被別處（導覽列的深淺按鈕）切換時，抽屜開著也要同步
    drawerEl.addEventListener("show.bs.offcanvas", syncControls);
    return drawerEl;
  }

  function announce(msg) { if (liveEl) liveEl.textContent = msg; }

  function syncControls() {
    if (!drawerEl) return;
    const cur = getPalette();
    drawerEl.querySelectorAll(".appearance-palette").forEach((btn) => {
      const on = btn.dataset.paletteId === cur;
      btn.setAttribute("aria-checked", on ? "true" : "false");
      btn.tabIndex = on ? 0 : -1;
    });
    const dark = document.documentElement.getAttribute("data-bs-theme") === "dark";
    drawerEl.querySelector("#appearanceDarkSwitch").checked = dark;
    renderSections();
  }

  function setPalette(id) {
    if (!PALETTE_IDS.includes(id)) return;
    if (typeof window.applyPalette === "function") window.applyPalette(id);
    else document.documentElement.setAttribute("data-palette", id);
    storeLocal(getLayout());
    scheduleSave();
    syncControls();
    const p = PALETTES.find((x) => x.id === id);
    announce(`已套用色系：${p ? p.name : id}`);
  }

  // radiogroup 的方向鍵：左右上下切換色系
  function onPaletteKey(e) {
    const keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    if (!(e.key in keys)) return;
    e.preventDefault();
    const i = PALETTE_IDS.indexOf(e.currentTarget.dataset.paletteId);
    const next = PALETTE_IDS[(i + keys[e.key] + PALETTE_IDS.length) % PALETTE_IDS.length];
    setPalette(next);
    const btn = drawerEl.querySelector(`[data-palette-id="${next}"]`);
    if (btn) btn.focus();
  }

  function rowHtml(s, layout, orderable) {
    const visible = !layout.hidden.includes(s.id);
    const handle = orderable
      ? `<button type="button" class="appearance-handle" aria-label="移動「${esc(s.name)}」：用上下方向鍵調整順序" aria-describedby="appearanceLive"><i class="bi bi-grip-vertical" aria-hidden="true"></i></button>`
      : `<span class="appearance-handle is-static" aria-hidden="true"><i class="bi bi-pin-angle"></i></span>`;
    return `
      <li class="appearance-row${visible ? "" : " is-hidden"}" data-id="${s.id}">
        ${handle}
        <i class="bi ${s.icon} appearance-row-icon" aria-hidden="true"></i>
        <span class="appearance-row-name">${esc(s.name)}${orderable ? "" : '<small class="d-block">固定在導覽列</small>'}</span>
        <div class="form-check form-switch m-0">
          <input class="form-check-input" type="checkbox" role="switch" ${visible ? "checked" : ""} aria-label="顯示「${esc(s.name)}」" />
        </div>
      </li>`;
  }

  function renderSections(focusId) {
    if (!drawerEl || !drawerEl.isConnected) return;
    const layout = getLayout();
    const byId = Object.fromEntries(SECTIONS.map((s) => [s.id, s]));
    const list = drawerEl.querySelector("#appearanceSectionList");
    const fixed = drawerEl.querySelector("#appearanceFixedList");
    list.innerHTML = layout.order.map((id) => rowHtml(byId[id], layout, true)).join("");
    fixed.innerHTML = SECTIONS.filter((s) => s.fixed).map((s) => rowHtml(s, layout, false)).join("");
    drawerEl.querySelectorAll(".appearance-row").forEach((row) => {
      const id = row.dataset.id;
      row.querySelector('input[type="checkbox"]').addEventListener("change", (e) => toggleSection(id, e.target));
      const h = row.querySelector("button.appearance-handle");
      if (h) {
        h.addEventListener("keydown", (e) => onHandleKey(e, id));
        h.addEventListener("pointerdown", (e) => startDrag(e, row));
      }
    });
    if (focusId) {
      const h = list.querySelector(`[data-id="${focusId}"] .appearance-handle`);
      if (h) h.focus();
    }
  }

  function toggleSection(id, input) {
    const layout = getLayout();
    const name = (SECTIONS.find((s) => s.id === id) || {}).name || id;
    if (input.checked) {
      layout.hidden = layout.hidden.filter((x) => x !== id);
    } else {
      const next = layout.hidden.concat(id);
      const visibleLeft = SECTIONS.filter((s) => !next.includes(s.id)).length;
      let reason = "";
      if (visibleLeft === 0) reason = "至少要留一個區塊顯示";
      else if (ESSENTIAL.every((x) => next.includes(x))) reason = "書籤清單與搜尋列不能同時隱藏，否則會找不到書籤";
      if (reason) {
        input.checked = true;
        toast(reason, "bi-exclamation-triangle text-warning");
        announce(reason);
        return;
      }
      layout.hidden = next;
    }
    commitLayout(layout);
    announce(`${name}已${input.checked ? "顯示" : "隱藏"}`);
    const sw = drawerEl.querySelector(`.appearance-row[data-id="${id}"] input[type="checkbox"]`);
    if (sw) sw.focus();
  }

  function moveSection(id, to) {
    const layout = getLayout();
    const from = layout.order.indexOf(id);
    to = Math.max(0, Math.min(layout.order.length - 1, to));
    if (from < 0 || from === to) return false;
    layout.order.splice(from, 1);
    layout.order.splice(to, 0, id);
    commitLayout(layout);
    return true;
  }

  function onHandleKey(e, id) {
    const order = getLayout().order;
    const i = order.indexOf(id);
    let to = null;
    if (e.key === "ArrowUp") to = i - 1;
    else if (e.key === "ArrowDown") to = i + 1;
    else if (e.key === "Home") to = 0;
    else if (e.key === "End") to = order.length - 1;
    if (to === null) return;
    e.preventDefault();
    if (moveSection(id, to)) {
      renderSections(id);
      const name = (SECTIONS.find((s) => s.id === id) || {}).name || id;
      const pos = getLayout().order.indexOf(id) + 1;
      announce(`${name}移到第 ${pos} 個，共 ${order.length} 個`);
    }
  }

  // ---------- 拖曳（Pointer Events，只在把手上觸發） ----------
  let drag = null;

  function startDrag(e, row) {
    if (e.button !== undefined && e.button !== 0) return;
    const handle = e.currentTarget;
    const list = row.parentElement;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const line = document.createElement("li");
    line.className = "appearance-drop-line";
    line.setAttribute("aria-hidden", "true");
    drag = { id: row.dataset.id, row, list, handle, line, startY: e.clientY, index: null, moved: false };
    row.classList.add("is-dragging");
    handle.addEventListener("pointermove", onDragMove);
    handle.addEventListener("pointerup", endDrag);
    handle.addEventListener("pointercancel", cancelDrag);
    handle.addEventListener("lostpointercapture", cancelDrag);
  }

  function onDragMove(e) {
    if (!drag) return;
    if (!drag.moved && Math.abs(e.clientY - drag.startY) < 4) return;
    drag.moved = true;
    // 依其他列的中線決定插入位置，插入線就是放開後的位置
    const others = Array.from(drag.list.querySelectorAll(".appearance-row")).filter((r) => r !== drag.row);
    let index = others.length;
    for (let i = 0; i < others.length; i++) {
      const r = others[i].getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) { index = i; break; }
    }
    if (index !== drag.index) {
      drag.index = index;
      if (index < others.length) drag.list.insertBefore(drag.line, others[index]);
      else drag.list.appendChild(drag.line);
    }
  }

  function cleanupDrag() {
    if (!drag) return null;
    const d = drag;
    drag = null;
    d.handle.removeEventListener("pointermove", onDragMove);
    d.handle.removeEventListener("pointerup", endDrag);
    d.handle.removeEventListener("pointercancel", cancelDrag);
    d.handle.removeEventListener("lostpointercapture", cancelDrag);
    d.row.classList.remove("is-dragging");
    d.line.remove();
    return d;
  }

  function endDrag() {
    const d = cleanupDrag();
    if (!d || !d.moved || d.index === null) return;
    // 放開才寫入順序
    if (moveSection(d.id, d.index)) {
      const name = (SECTIONS.find((s) => s.id === d.id) || {}).name || d.id;
      announce(`${name}移到第 ${getLayout().order.indexOf(d.id) + 1} 個`);
    }
    renderSections(d.id);
  }

  function cancelDrag() { cleanupDrag(); }

  // ---------- 對外 ----------
  function open() {
    if (typeof bootstrap === "undefined" || !bootstrap.Offcanvas) return;
    const el = buildDrawer();
    syncControls();
    bootstrap.Offcanvas.getOrCreateInstance(el).show();
  }

  // 每個分頁第一次載入時向伺服器拿一次最新設定（「記住我」還原的是舊資料、或在別台裝置改過）
  async function syncFromServer() {
    const u = readUser();
    if (!isAccount(u)) return;
    try { if (sessionStorage.getItem(SYNC_FLAG) === u.username) return; } catch (e) {}
    try {
      const res = await fetch("/api/user/profile");
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || !data.success || !data.profile) return;
      const cur = readUser();
      if (!isAccount(cur) || cur.username !== u.username) return;
      // 同步期間使用者已經在改設定 → 以本機為準
      if (saveTimer) return;
      const pal = PALETTE_IDS.includes(data.profile.palette) ? data.profile.palette : "classic";
      cur.palette = pal;
      cur.layoutPref = cleanLayout(data.profile.layoutPref);
      sessionStorage.setItem("currentUser", JSON.stringify(cur));
      sessionStorage.setItem(SYNC_FLAG, u.username);
      document.documentElement.setAttribute("data-palette", pal);
      applyLayout(cur.layoutPref);
      syncControls();
    } catch (e) {}
  }

  window.AppearanceSettings = { open, applyLayout, getLayout, cleanLayout, SECTIONS, PALETTE_IDS };
  window.openAppearanceDrawer = open;
  if (window.WLActions) {
    window.WLActions.register({ openAppearanceDrawer: open });
  }

  function init() {
    applyLayout();
    syncFromServer();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
