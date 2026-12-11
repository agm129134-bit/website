// ================================================================
// announcements.js — 站務公告（待修清單第 35 項，2026-12-11）
// ----------------------------------------------------------------
// 公告來自 GET /api/announcements（倉庫的 announcements.json＋環境變數 SITE_NOTICE），訪客也看得到。
// 已讀狀態：登入者存伺服器（POST /api/announcements/read，帳號的 announcementsRead），訪客存 localStorage。
// 通知鈴鐺（js/notifications.js）用這裡的資料：未讀數加進徽章、浮層最上方列出最近幾則。
// 點推播開到 /index.html?push=announcement&ann=<id> 時，js/push.js 呼叫 open(id) 顯示內容。
// 安全：公告文字一律 textContent。
// 對外介面：window.WLAnnouncements = { load, items, unreadCount, isRead, markRead, markAllRead, open, onChange, KIND }
// 要在 notifications.js 之前載入。
// ================================================================
(function () {
  "use strict";

  const LS_KEY = "web_library_announcements_read";
  const KIND = {
    feature: { label: "新功能", icon: "bi-stars" },
    fix: { label: "修正", icon: "bi-wrench-adjustable" },
    deploy: { label: "部署", icon: "bi-cloud-arrow-up" },
  };

  let list = [];
  let readSet = new Set();
  let loading = null;
  let loadedFor = null; // 載入時的登入身分；換帳號後重新載入
  const listeners = [];

  function readUser() {
    try { return JSON.parse(sessionStorage.getItem("currentUser") || "null"); } catch (e) { return null; }
  }
  function token() {
    const u = readUser();
    return u && u.token ? u.token : "";
  }
  function readLocal() {
    try {
      const v = JSON.parse(localStorage.getItem(LS_KEY) || "[]");
      return Array.isArray(v) ? v.map(String) : [];
    } catch (e) { return []; }
  }
  function emit() {
    listeners.forEach((fn) => { try { fn(); } catch (e) { } });
  }

  function load(force) {
    const who = token();
    if (loading && !force && loadedFor === who) return loading;
    loadedFor = who;
    loading = fetch("/api/announcements")
      .then((r) => r.json())
      .then((d) => {
        list = d && Array.isArray(d.items) ? d.items : [];
        readSet = new Set(d && Array.isArray(d.read) ? d.read : readLocal());
        emit();
        return list;
      })
      .catch(() => { loading = null; return list; });
    return loading;
  }

  function unreadCount() {
    return list.filter((a) => !readSet.has(a.id)).length;
  }

  function markRead(ids) {
    const fresh = (ids || []).filter((id) => id && !readSet.has(id));
    if (!fresh.length) return;
    fresh.forEach((id) => readSet.add(id));
    emit();
    if (token()) {
      fetch("/api/announcements/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: fresh }),
      }).catch(() => { });
    } else {
      try { localStorage.setItem(LS_KEY, JSON.stringify([...readSet].slice(-200))); } catch (e) { }
    }
  }

  function markAllRead() {
    markRead(list.map((a) => a.id));
  }

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  // 公告內容視窗：給 id 顯示那一則，不給就列出全部
  function ensureModal() {
    let m = document.getElementById("wlAnnouncementsModal");
    if (m && m.isConnected) return m;
    m = el("div", "modal fade");
    m.id = "wlAnnouncementsModal";
    m.tabIndex = -1;
    m.setAttribute("aria-labelledby", "wlAnnTitle");
    m.setAttribute("aria-hidden", "true");
    const dialog = el("div", "modal-dialog modal-dialog-centered modal-dialog-scrollable");
    const content = el("div", "modal-content");
    const header = el("div", "modal-header");
    const h = el("h5", "modal-title");
    h.id = "wlAnnTitle";
    const hi = el("i", "bi bi-megaphone me-2");
    hi.setAttribute("aria-hidden", "true");
    h.append(hi, document.createTextNode("站務公告"));
    const x = el("button", "btn-close");
    x.type = "button";
    x.setAttribute("data-bs-dismiss", "modal");
    x.setAttribute("aria-label", "關閉");
    header.append(h, x);
    const body = el("div", "modal-body");
    body.id = "wlAnnBody";
    content.append(header, body);
    dialog.appendChild(content);
    m.appendChild(dialog);
    document.body.appendChild(m);
    return m;
  }

  function renderEntry(a) {
    const box = el("article", "wl-ann-entry");
    const meta = el("div", "wl-ann-meta");
    const k = KIND[a.kind] || KIND.feature;
    const badge = el("span", `badge rounded-pill wl-ann-kind kind-${a.kind}`);
    const bi = el("i", `bi ${k.icon} me-1`);
    bi.setAttribute("aria-hidden", "true");
    badge.append(bi, document.createTextNode(k.label));
    meta.append(badge);
    if (a.date) meta.append(el("span", "text-muted small", a.date));
    box.append(meta, el("h6", "fw-bold mt-2 mb-1", a.title));
    // 內文換行照原樣顯示（CSS white-space: pre-line）
    box.append(el("p", "wl-ann-body mb-0", a.body || ""));
    return box;
  }

  async function open(id) {
    await load();
    const target = id ? list.find((a) => a.id === id) : null;
    const shown = target ? [target] : list;
    const m = ensureModal();
    const body = m.querySelector("#wlAnnBody");
    body.textContent = "";
    if (!shown.length) body.append(el("p", "text-muted mb-0", "目前沒有站務公告。"));
    shown.forEach((a) => body.append(renderEntry(a)));
    if (target && list.length > 1) {
      const more = el("button", "btn btn-link btn-sm px-0 mt-2", "看全部公告");
      more.type = "button";
      more.addEventListener("click", () => open());
      body.append(more);
    }
    markRead(shown.map((a) => a.id));
    if (window.bootstrap) window.bootstrap.Modal.getOrCreateInstance(m).show();
  }

  function onChange(fn) {
    if (typeof fn === "function" && !listeners.includes(fn)) listeners.push(fn);
  }

  window.WLAnnouncements = {
    load,
    items: () => list.slice(),
    unreadCount,
    isRead: (id) => readSet.has(id),
    markRead,
    markAllRead,
    open,
    onChange,
    KIND,
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => load());
  else load();
})();
