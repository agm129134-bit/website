// ==================== 階段 2：通知鈴鐺、新書到館時間軸與訂閱資料夾管理 ====================
// 主頁（index.html）與 ACG 頁（acg.html）共用：
//   1. 導覽列通知鈴鐺（#notifBellBtn）＋未讀數徽章（#notifUnreadBadge）＋快速通知浮層
//   2. 首頁「新書到館」時間軸（#arrivalsSection，data-section-id="arrivals"）
//   3. 訂閱資料夾與訂閱項目管理視窗（#subscriptionsModal，動態建立 Bootstrap Modal）
// 安全：所有遠端與使用者資料一律用 textContent 填入，不拼未跳脫的 innerHTML；
//       訪客不呼叫需登入的伺服器 API，但會讀取公開的 GET /api/announcements 站務公告。
// 對外介面：window.NotificationsCenter = { init, refresh, openModal, closePopover, openAnnouncements, getUnreadCount }
//           window.openSubscriptionsModal()
(function () {
  "use strict";

  const POLL_INTERVAL_MS = 5 * 60 * 1000;
  const VISIBILITY_MIN_GAP_MS = 60 * 1000;
  const COLLAPSED_LIMIT = 8;
  const ANNOUNCEMENT_READ_KEY = "wl_announcements_read_v1";
  const ANNOUNCEMENT_READ_MAX = 200;
  // 使用者在「新書到館」按 × 刪掉的站務公告 id（存在這台瀏覽器；伺服器上的公告本身不會被刪）
  const ANNOUNCEMENT_HIDDEN_KEY = "wl_announcements_hidden_v1";

  const TYPE_META = {
    all: { label: "全部", icon: "bi-grid", badge: "全部" },
    announcement: { label: "站務", icon: "bi-megaphone", badge: "站務" },
    website: { label: "網站", icon: "bi-globe2", badge: "網站" },
    anime: { label: "動畫", icon: "bi-tv", badge: "動畫" },
    manga: { label: "漫畫", icon: "bi-book", badge: "漫畫" },
    novel: { label: "小說", icon: "bi-journal-text", badge: "小說" },
  };

  const ANNOUNCEMENT_KIND_LABEL = {
    feature: "新功能",
    fix: "修正",
    deploy: "部署",
  };

  const SOURCE_ICON = {
    rss: "bi-rss-fill",
    web: "bi-globe2",
    bangumi: "bi-tv-fill",
    kazumi: "bi-play-circle-fill",
    baozimh: "bi-book-half",
    copymanga: "bi-book-fill",
    syosetu: "bi-journal-richtext",
    kakuyomu: "bi-journal-bookmark-fill",
  };

  const FOLDER_ICONS = [
    { id: "bi-folder2", label: "資料夾" },
    { id: "bi-rss", label: "RSS" },
    { id: "bi-tv", label: "動畫" },
    { id: "bi-book", label: "漫畫" },
    { id: "bi-journal-text", label: "小說" },
    { id: "bi-globe2", label: "網站" },
    { id: "bi-stars", label: "精選" },
    { id: "bi-heart", label: "最愛" },
  ];

  const state = {
    serverUnreadCount: 0,
    serverNotifications: [],
    announcements: [],
    totalNotifications: 0,
    activeType: "all",
    popoverFilter: "all", // "all" | "announcement"
    expandedAnnouncementIds: new Set(),
    expanded: false,
    folders: [],
    items: [],
    selectedFolderId: "all",
    schedulerEnabled: false,
    cooldownRemainSec: 0,
    editingSubId: null,
    checking: false,
    loadedSubs: false,
    lastPollAt: 0,
    pollTimer: 0,
    popoverOpen: false,
  };

  // ---------- 站務公告本機已讀狀態（登入者與訪客一律存 localStorage，上限 200 筆） ----------
  function readAnnouncementReadIds() {
    try {
      const parsed = JSON.parse(localStorage.getItem(ANNOUNCEMENT_READ_KEY) || "[]");
      return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string" && x) : [];
    } catch (e) {
      return [];
    }
  }

  function readAnnouncementHiddenIds() {
    try {
      const parsed = JSON.parse(localStorage.getItem(ANNOUNCEMENT_HIDDEN_KEY) || "[]");
      return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string" && x) : [];
    } catch (e) {
      return [];
    }
  }

  // 刪掉一則公告：記進隱藏清單（最多 200 筆，留最新的），從畫面移除；刪掉的也算已讀，不再計入未讀數
  function deleteAnnouncement(id) {
    if (!id) return;
    try {
      const ids = readAnnouncementHiddenIds().filter((x) => x !== id);
      ids.push(id);
      localStorage.setItem(ANNOUNCEMENT_HIDDEN_KEY, JSON.stringify(ids.slice(-ANNOUNCEMENT_READ_MAX)));
    } catch (e) {}
    state.announcements = (state.announcements || []).filter((a) => a.id !== id);
    state.expandedAnnouncementIds.delete(id);
    updateBadgeUI();
    renderArrivalsSection();
    if (state.popoverOpen) renderPopoverBody();
  }

  function writeAnnouncementReadIds(ids) {
    try {
      const unique = [];
      const seen = new Set();
      for (let i = ids.length - 1; i >= 0; i--) {
        const id = String(ids[i] || "");
        if (!id || seen.has(id)) continue;
        seen.add(id);
        unique.unshift(id);
        if (unique.length >= ANNOUNCEMENT_READ_MAX) break;
      }
      localStorage.setItem(ANNOUNCEMENT_READ_KEY, JSON.stringify(unique));
    } catch (e) {}
  }

  function getAnnouncementUnreadCount() {
    return (state.announcements || []).filter((a) => !a.read).length;
  }

  function getTotalUnreadCount() {
    return (isLoggedIn() ? state.serverUnreadCount : 0) + getAnnouncementUnreadCount();
  }

  function getMergedNotifications() {
    const anns = state.announcements || [];
    const subs = isLoggedIn() ? (state.serverNotifications || []) : [];
    const all = anns.concat(subs);
    all.sort((a, b) => {
      if (Boolean(a.isSiteNotice) !== Boolean(b.isSiteNotice)) return a.isSiteNotice ? -1 : 1;
      const ta = Date.parse(a.createdAt || "") || 0;
      const tb = Date.parse(b.createdAt || "") || 0;
      return tb - ta;
    });
    return all;
  }

  function formatItemTime(item) {
    if (item && item.isAnnouncement && item.date) return item.date;
    return formatRelativeTime(item && item.createdAt);
  }

  // ---------- 輔助函式 ----------
  function readUser() {
    try {
      return JSON.parse(sessionStorage.getItem("currentUser") || "null");
    } catch (e) {
      return null;
    }
  }

  function isLoggedIn() {
    const u = readUser();
    return !!(u && u.token);
  }

  function authHeaders(extra) {
    const u = readUser();
    const h = Object.assign({}, extra || {});
    if (u && u.token) h["X-WL-Token"] = u.token;
    return h;
  }

  async function apiFetch(url, opts) {
    const o = Object.assign({ method: "GET" }, opts || {});
    o.headers = authHeaders(o.headers);
    const res = await fetch(url, o);
    const data = await res.json().catch(() => ({ ok: false, error: "伺服器回應格式異常" }));
    return { res, data };
  }

  function toast(msg, iconClass) {
    if (typeof window.showIslandToast === "function") {
      window.showIslandToast(msg, iconClass || "bi-bell text-info");
    } else if (typeof window.showToast === "function") {
      window.showToast(msg, iconClass || "bi-bell text-info");
    }
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function formatRelativeTime(iso) {
    if (!iso) return "";
    const ts = Date.parse(iso);
    if (!Number.isFinite(ts)) return "";
    const diff = Math.max(0, Date.now() - ts);
    const min = Math.floor(diff / 60000);
    if (min < 1) return "剛剛";
    if (min < 60) return `${min} 分鐘前`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr} 小時前`;
    const day = Math.floor(hr / 24);
    if (day === 1) return "昨天";
    if (day < 7) return `${day} 天前`;
    const d = new Date(ts);
    return `${d.getMonth() + 1}/${d.getDate()}`;
  }

  function getSourceIconClass(item) {
    if (item && item.source && SOURCE_ICON[item.source]) return SOURCE_ICON[item.source];
    if (item && item.type && TYPE_META[item.type]) return TYPE_META[item.type].icon;
    return "bi-bell";
  }

  function openNotificationTarget(item) {
    if (!item) return;
    const url = String(item.url || "").trim();
    if (item.type === "website" && url && window.SiteViewer && typeof window.SiteViewer.open === "function") {
      window.SiteViewer.open({ title: item.subtitle || item.title, url }, null);
      return;
    }
    if (url && /^https?:\/\//i.test(url)) {
      window.open(url, "_blank", "noopener,noreferrer");
      return;
    }
    if (item.type === "anime" || item.type === "manga" || item.type === "novel") {
      if (window.location.pathname.indexOf("acg.html") === -1) {
        if (typeof window.seamlessNavigateTo === "function") window.seamlessNavigateTo("acg.html");
        else window.location.href = "acg.html";
      }
    }
  }

  // ---------- 徽章與輪詢 ----------
  function updateBadgeUI() {
    const badges = document.querySelectorAll("#notifUnreadBadge, [data-notif-badge]");
    const count = getTotalUnreadCount();
    badges.forEach((b) => {
      if (count > 0) {
        b.textContent = count > 99 ? "99+" : String(count);
        b.hidden = false;
      } else {
        b.textContent = "";
        b.hidden = true;
      }
    });
    const bell = document.getElementById("notifBellBtn");
    if (bell) {
      bell.setAttribute("aria-label", count > 0 ? `站內通知（${count} 則未讀）` : "站內通知");
    }
  }

  async function loadAnnouncements() {
    try {
      const res = await fetch("/api/announcements");
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || !data.ok || !Array.isArray(data.items)) return;
      const readSet = new Set(readAnnouncementReadIds());
      const hiddenSet = new Set(readAnnouncementHiddenIds());
      state.announcements = data.items
        .filter((a) => a && typeof a.id === "string" && a.id && !hiddenSet.has(a.id))
        .map((a) => {
          const kindLabel = ANNOUNCEMENT_KIND_LABEL[a.type] || "";
          const dateStr = String(a.date || "").trim();
          const isSiteNotice = String(a.id).startsWith("site-notice-");
          return {
            id: a.id,
            type: "announcement",
            announcementType: a.type || "feature",
            sourceName: kindLabel ? `站務・${kindLabel}` : "站務",
            title: String(a.title || ""),
            subtitle: String(a.body || ""),
            date: dateStr,
            createdAt: dateStr ? `${dateStr}T12:00:00` : "",
            isSiteNotice,
            isAnnouncement: true,
            read: readSet.has(a.id),
          };
        });
      updateBadgeUI();
      renderArrivalsSection();
      if (state.popoverOpen) renderPopoverBody();
    } catch (e) {
      // 忽略暫時性網路錯誤
    }
  }

  function markAnnouncementRead(id) {
    if (!id) return;
    const item = state.announcements.find((a) => a.id === id);
    if (!item || item.read) return;
    item.read = true;
    const ids = readAnnouncementReadIds();
    ids.push(id);
    writeAnnouncementReadIds(ids);
    updateBadgeUI();
    renderArrivalsSection();
    if (state.popoverOpen) renderPopoverBody();
  }

  function markAllAnnouncementsRead(silent) {
    const unread = state.announcements.filter((a) => !a.read);
    if (!unread.length) return false;
    const ids = readAnnouncementReadIds();
    unread.forEach((a) => {
      a.read = true;
      ids.push(a.id);
    });
    writeAnnouncementReadIds(ids);
    updateBadgeUI();
    renderArrivalsSection();
    if (state.popoverOpen) renderPopoverBody();
    if (!silent) toast("已將站務公告標記為已讀", "bi-check2-all text-success");
    return true;
  }

  async function pollUnreadCount() {
    if (!isLoggedIn()) {
      state.serverUnreadCount = 0;
      updateBadgeUI();
      return;
    }
    state.lastPollAt = Date.now();
    try {
      const { res, data } = await apiFetch("/api/notifications/unread-count");
      if (res.ok && data && data.ok) {
        state.serverUnreadCount = Number(data.unreadCount) || 0;
        updateBadgeUI();
      }
    } catch (e) {
      // 靜默失敗，下次輪詢再補
    }
  }

  async function loadNotifications() {
    if (!isLoggedIn()) {
      state.serverNotifications = [];
      state.serverUnreadCount = 0;
      state.totalNotifications = 0;
      updateBadgeUI();
      renderArrivalsSection();
      return;
    }
    try {
      const { res, data } = await apiFetch("/api/notifications?limit=100");
      if (res.ok && data && data.ok) {
        state.serverNotifications = Array.isArray(data.items) ? data.items : [];
        state.serverUnreadCount = Number(data.unreadCount) || 0;
        state.totalNotifications = Number(data.total) || state.serverNotifications.length;
        updateBadgeUI();
        renderArrivalsSection();
        if (state.popoverOpen) renderPopoverBody();
      }
    } catch (e) {
      // 忽略暫時性網路錯誤
    }
  }

  async function loadSubscriptions() {
    if (!isLoggedIn()) {
      state.folders = [];
      state.items = [];
      state.loadedSubs = true;
      return;
    }
    try {
      const { res, data } = await apiFetch("/api/subscriptions");
      if (res.ok && data && data.ok) {
        state.folders = Array.isArray(data.folders) ? data.folders : [];
        state.items = Array.isArray(data.items) ? data.items : [];
        state.schedulerEnabled = Boolean(data.schedulerEnabled);
        state.cooldownRemainSec = Number(data.cooldownRemainSec) || 0;
        state.loadedSubs = true;
        renderArrivalsSection();
        renderModalContent();
      }
    } catch (e) {
      // 忽略
    }
  }

  async function markRead(id) {
    if (!id) return;
    if (state.announcements.some((a) => a.id === id)) {
      markAnnouncementRead(id);
      return;
    }
    if (!isLoggedIn()) return;
    const local = state.serverNotifications.find((n) => n.id === id);
    if (local && !local.read) {
      local.read = true;
      state.serverUnreadCount = Math.max(0, state.serverUnreadCount - 1);
      updateBadgeUI();
      renderArrivalsSection();
      if (state.popoverOpen) renderPopoverBody();
    }
    try {
      const { res, data } = await apiFetch("/api/notifications/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (res.ok && data && data.ok) {
        state.serverUnreadCount = Number(data.unreadCount) || 0;
        updateBadgeUI();
      }
    } catch (e) {}
  }

  async function markAllRead(typeFilter) {
    if (typeFilter === "announcement") {
      markAllAnnouncementsRead(false);
      return;
    }
    const markedAnn = typeFilter === "all" ? markAllAnnouncementsRead(true) : false;
    if (!isLoggedIn()) {
      if (markedAnn) toast("已標記為已讀", "bi-check2-all text-success");
      return;
    }
    const payload = { all: true };
    if (typeFilter && typeFilter !== "all") payload.type = typeFilter;
    try {
      const { res, data } = await apiFetch("/api/notifications/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok && data && data.ok) {
        state.serverNotifications.forEach((n) => {
          if (!payload.type || n.type === payload.type) n.read = true;
        });
        state.serverUnreadCount = Number(data.unreadCount) || 0;
        updateBadgeUI();
        renderArrivalsSection();
        if (state.popoverOpen) renderPopoverBody();
        toast("已標記為已讀", "bi-check2-all text-success");
      }
    } catch (e) {
      toast("標記已讀失敗，請稍後再試", "bi-exclamation-triangle text-warning");
    }
  }

  async function deleteNotification(id) {
    if (!isLoggedIn() || !id) return;
    try {
      const { res, data } = await apiFetch(`/api/notifications/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (res.ok && data && data.ok) {
        state.serverNotifications = state.serverNotifications.filter((n) => n.id !== id);
        state.serverUnreadCount = Number(data.unreadCount) || 0;
        updateBadgeUI();
        renderArrivalsSection();
        if (state.popoverOpen) renderPopoverBody();
      }
    } catch (e) {}
  }

  async function triggerCheckNow(itemId) {
    if (!isLoggedIn()) {
      toast("請先登入帳號後再檢查訂閱更新", "bi-person-lock text-warning");
      return;
    }
    if (state.checking) return;
    state.checking = true;
    renderArrivalsSection();
    renderModalContent();
    if (state.popoverOpen) renderPopoverBody();
    try {
      const { res, data } = await apiFetch("/api/subscriptions/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(itemId ? { itemId } : {}),
      });
      if (res.status === 429) {
        toast((data && data.error) || "檢查冷卻中，請稍後再試", "bi-hourglass-split text-warning");
      } else if (!res.ok || !data || !data.ok) {
        toast((data && data.error) || "檢查更新失敗", "bi-exclamation-triangle text-danger");
      } else {
        const msg = data.newCount > 0
          ? `檢查完成（${data.checked} 項），發現 ${data.newCount} 筆新書到館！`
          : `檢查完成（${data.checked} 項），目前尚無新更新`;
        toast(msg, data.newCount > 0 ? "bi-stars text-warning" : "bi-check-circle text-success");
        await Promise.all([loadNotifications(), loadSubscriptions()]);
      }
    } catch (e) {
      toast("檢查更新時發生網路錯誤", "bi-wifi-off text-danger");
    } finally {
      state.checking = false;
      renderArrivalsSection();
      renderModalContent();
      if (state.popoverOpen) renderPopoverBody();
    }
  }

  // ---------- 通知鈴鐺快速浮層 ----------
  function ensurePopover() {
    let pop = document.getElementById("notifBellPopover");
    if (pop) return pop;
    pop = el("div", "notif-popover shadow-lg");
    pop.id = "notifBellPopover";
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", "站內通知");
    pop.hidden = true;
    // 浮層內點擊（含切頁籤、展開公告觸發重繪後舊按鈕脫離 DOM）不冒泡到 document，避免誤觸外部點擊關閉
    pop.addEventListener("click", (e) => e.stopPropagation());
    document.body.appendChild(pop);
    return pop;
  }

  function positionPopover(pop, btn) {
    if (!pop) return;
    const popW = Math.min(360, window.innerWidth - 16);
    pop.style.width = `${popW}px`;
    const rect = btn ? btn.getBoundingClientRect() : null;
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      // 手機版導覽列折疊時（如點推播 ?push=announcements 自動開啟）：改置中顯示於導覽列下方
      const nav = document.querySelector("nav.navbar");
      const navBottom = nav ? nav.getBoundingClientRect().bottom : 56;
      pop.style.left = `${Math.max(8, Math.round((window.innerWidth - popW) / 2))}px`;
      pop.style.top = `${Math.min(window.innerHeight - 120, Math.round(navBottom + 8))}px`;
      return;
    }
    const left = Math.max(8, Math.min(window.innerWidth - popW - 8, rect.right - popW));
    const top = Math.min(window.innerHeight - 120, rect.bottom + 8);
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  }

  function closePopover(restoreFocus) {
    const pop = document.getElementById("notifBellPopover");
    if (pop) pop.hidden = true;
    state.popoverOpen = false;
    const bell = document.getElementById("notifBellBtn");
    if (bell) {
      bell.setAttribute("aria-expanded", "false");
      if (restoreFocus) bell.focus();
    }
  }

  function renderPopoverBody() {
    const pop = ensurePopover();
    pop.textContent = "";

    const totalUnread = getTotalUnreadCount();
    const annUnread = getAnnouncementUnreadCount();
    const activeUnread = state.popoverFilter === "announcement" ? annUnread : totalUnread;

    const header = el("div", "notif-popover-header");
    const titleWrap = el("div", "d-flex align-items-center gap-2");
    const icon = el("i", "bi bi-bell-fill");
    icon.setAttribute("aria-hidden", "true");
    titleWrap.appendChild(icon);
    titleWrap.appendChild(el("span", "fw-semibold", "站內通知"));
    if (totalUnread > 0) {
      titleWrap.appendChild(el("span", "badge rounded-pill notif-count-pill", `${totalUnread} 未讀`));
    }
    header.appendChild(titleWrap);

    const actions = el("div", "d-flex align-items-center gap-1");
    if (isLoggedIn()) {
      const checkBtn = el("button", "btn btn-sm notif-ghost-btn");
      checkBtn.type = "button";
      checkBtn.title = "立即檢查更新";
      checkBtn.disabled = state.checking;
      checkBtn.appendChild(el("i", state.checking ? "bi bi-arrow-repeat notif-spin" : "bi bi-arrow-clockwise"));
      checkBtn.addEventListener("click", () => triggerCheckNow());
      actions.appendChild(checkBtn);
    }

    const readAllBtn = el("button", "btn btn-sm notif-ghost-btn", "全部已讀");
    readAllBtn.type = "button";
    readAllBtn.disabled = activeUnread === 0;
    readAllBtn.addEventListener("click", () => markAllRead(state.popoverFilter));
    actions.appendChild(readAllBtn);
    header.appendChild(actions);
    pop.appendChild(header);

    // 浮層分類頁籤：全部／站務（訪客與登入者皆可切換看站務公告）
    const tabs = el("div", "notif-popover-tabs");
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", "通知分類");
    [
      { key: "all", label: "全部", icon: "bi-grid", unread: totalUnread },
      { key: "announcement", label: TYPE_META.announcement.label, icon: TYPE_META.announcement.icon, unread: annUnread },
    ].forEach((tab) => {
      const btn = el("button", `notif-pop-tab${state.popoverFilter === tab.key ? " is-active" : ""}`);
      btn.type = "button";
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", state.popoverFilter === tab.key ? "true" : "false");
      btn.appendChild(el("i", `bi ${tab.icon}`));
      btn.appendChild(document.createTextNode(tab.label));
      if (tab.unread > 0) {
        btn.appendChild(el("span", "notif-pop-tab-badge", tab.unread > 99 ? "99+" : String(tab.unread)));
      }
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        state.popoverFilter = tab.key;
        renderPopoverBody();
      });
      tabs.appendChild(btn);
    });
    pop.appendChild(tabs);

    const displayItems = state.popoverFilter === "announcement"
      ? (state.announcements || [])
      : getMergedNotifications();

    const body = el("div", "notif-popover-body");
    let showedGuestEmptyCard = false;
    if (!displayItems.length) {
      if (!isLoggedIn() && state.popoverFilter === "all") {
        showedGuestEmptyCard = true;
        const box = el("div", "notif-empty-state");
        box.appendChild(el("i", "bi bi-person-lock fs-3 d-block mb-2"));
        box.appendChild(el("div", "fw-semibold mb-1", "登入帳號即可使用訂閱與通知"));
        box.appendChild(el("p", "small text-muted mb-3", "建立訂閱資料夾追蹤網站、動畫、漫畫與小說更新，新書到館即時提醒。"));
        const loginLink = el("a", "btn btn-sm btn-primary", "前往登入");
        loginLink.href = "login.html";
        box.appendChild(loginLink);
        body.appendChild(box);
      } else {
        const box = el("div", "notif-empty-state");
        box.appendChild(el("i", state.popoverFilter === "announcement" ? "bi bi-megaphone fs-3 d-block mb-2" : "bi bi-inbox fs-3 d-block mb-2"));
        box.appendChild(el("div", "small", state.popoverFilter === "announcement" ? "目前沒有站務公告" : "目前沒有新書到館通知"));
        body.appendChild(box);
      }
    } else {
      const list = el("div", "notif-popover-list");
      displayItems.slice(0, 15).forEach((item) => {
        const isExpanded = item.isAnnouncement && state.expandedAnnouncementIds.has(item.id);
        const row = el("button", `notif-pop-item${item.read ? "" : " is-unread"}${isExpanded ? " is-expanded" : ""}`);
        row.type = "button";
        const icWrap = el("span", `notif-source-icon type-${item.type}`);
        icWrap.appendChild(el("i", `bi ${getSourceIconClass(item)}`));
        row.appendChild(icWrap);

        const content = el("span", "notif-pop-content");
        const topLine = el("span", "notif-pop-title", item.title);
        const subLine = el("span", "notif-pop-sub", item.subtitle);
        const metaLine = el("span", "notif-pop-meta", [item.sourceName || TYPE_META[item.type]?.badge, formatItemTime(item)].filter(Boolean).join(" · "));
        content.appendChild(topLine);
        content.appendChild(subLine);
        content.appendChild(metaLine);
        row.appendChild(content);

        if (!item.read) row.appendChild(el("span", "notif-unread-dot"));

        row.addEventListener("click", (e) => {
          if (item.isAnnouncement) {
            e.stopPropagation();
            if (state.expandedAnnouncementIds.has(item.id)) state.expandedAnnouncementIds.delete(item.id);
            else state.expandedAnnouncementIds.add(item.id);
            markAnnouncementRead(item.id);
            if (state.popoverOpen) renderPopoverBody();
            return;
          }
          markRead(item.id);
          closePopover(false);
          openNotificationTarget(item);
        });
        list.appendChild(row);
      });
      body.appendChild(list);
    }
    pop.appendChild(body);

    if (isLoggedIn()) {
      const footer = el("div", "notif-popover-footer");
      const manageBtn = el("button", "btn btn-sm notif-ghost-btn");
      manageBtn.type = "button";
      manageBtn.appendChild(el("i", "bi bi-folder2-open me-1"));
      manageBtn.appendChild(document.createTextNode("管理訂閱資料夾"));
      manageBtn.addEventListener("click", () => {
        closePopover(false);
        openModal();
      });

      const timelineBtn = el("button", "btn btn-sm notif-ghost-btn");
      timelineBtn.type = "button";
      timelineBtn.appendChild(el("i", "bi bi-clock-history me-1"));
      timelineBtn.appendChild(document.createTextNode("新書到館時間軸"));
      timelineBtn.addEventListener("click", () => {
        closePopover(false);
        scrollToArrivals();
      });

      footer.appendChild(manageBtn);
      footer.appendChild(timelineBtn);
      pop.appendChild(footer);
      // 階段 4：尚未開啟推播時，在頁尾上方加一行「在這台裝置開啟推播」（js/push.js）
      if (window.WebPush && typeof window.WebPush.mountPopoverPrompt === "function") {
        window.WebPush.mountPopoverPrompt(pop);
      }
    } else if (!showedGuestEmptyCard) {
      const footer = el("div", "notif-popover-footer notif-guest-footer");
      footer.appendChild(el("span", "small text-muted", "登入可使用訂閱追更與推播"));
      const loginLink = el("a", "btn btn-sm btn-primary", "前往登入");
      loginLink.href = "login.html";
      footer.appendChild(loginLink);
      pop.appendChild(footer);
    }
  }

  function scrollToArrivals() {
    const sec = document.getElementById("arrivalsSection");
    if (sec) {
      sec.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    // 在 ACG 頁點時間軸 → 回主頁並標記捲動
    try { sessionStorage.setItem("web_library_scroll_arrivals", "1"); } catch (e) {}
    if (typeof window.seamlessNavigateTo === "function") window.seamlessNavigateTo("index.html");
    else window.location.href = "index.html";
  }

  async function togglePopover() {
    const bell = document.getElementById("notifBellBtn");
    if (!bell) return;
    if (state.popoverOpen) {
      closePopover(false);
      return;
    }
    const pop = ensurePopover();
    state.popoverOpen = true;
    bell.setAttribute("aria-expanded", "true");
    renderPopoverBody();
    pop.hidden = false;
    positionPopover(pop, bell);
    const tasks = [loadAnnouncements()];
    if (isLoggedIn()) tasks.push(loadNotifications());
    await Promise.all(tasks);
    if (state.popoverOpen) positionPopover(pop, bell);
  }

  // 階段 6 第 35 項：點站務公告推播或網址帶 ?push=announcements 時，直接開啟通知浮層並切到「站務」
  async function openAnnouncements() {
    const bell = document.getElementById("notifBellBtn");
    await loadAnnouncements();
    if (isLoggedIn()) loadNotifications().catch(() => {});
    state.popoverFilter = "announcement";
    const pop = ensurePopover();
    state.popoverOpen = true;
    if (bell) bell.setAttribute("aria-expanded", "true");
    renderPopoverBody();
    pop.hidden = false;
    positionPopover(pop, bell);
  }

  // ---------- 首頁「新書到館」時間軸 ----------
  function renderArrivalsSection() {
    const sec = document.getElementById("arrivalsSection");
    if (!sec) return;

    // 訪客不顯示首頁空殼（由導覽列鈴鐺提示）
    if (!isLoggedIn()) {
      sec.classList.add("is-empty");
      sec.textContent = "";
      if (window.ScrollReveal && typeof window.ScrollReveal.refreshSoon === "function") {
        window.ScrollReveal.refreshSoon();
      }
      return;
    }

    sec.classList.remove("is-empty");
    sec.textContent = "";

    const merged = getMergedNotifications();
    const totalUnread = getTotalUnreadCount();

    // 標頭列
    const head = el("div", "arrivals-head");
    const titleBox = el("div", "arrivals-title-group");
    const h2 = el("h2", "arrivals-title");
    h2.id = "arrivalsSectionTitle";
    const ic = el("i", "bi bi-stars me-1");
    ic.setAttribute("aria-hidden", "true");
    h2.appendChild(ic);
    h2.appendChild(document.createTextNode("新書到館"));
    titleBox.appendChild(h2);
    if (totalUnread > 0) {
      titleBox.appendChild(el("span", "badge rounded-pill notif-count-pill", `${totalUnread} 則未讀`));
    }
    head.appendChild(titleBox);

    const toolbar = el("div", "arrivals-actions");
    const readAllBtn = el("button", "btn btn-sm arrivals-btn");
    readAllBtn.type = "button";
    readAllBtn.disabled = totalUnread === 0;
    readAllBtn.appendChild(el("i", "bi bi-check2-all me-1"));
    readAllBtn.appendChild(document.createTextNode("全部標為已讀"));
    readAllBtn.addEventListener("click", () => markAllRead(state.activeType));
    toolbar.appendChild(readAllBtn);

    const checkBtn = el("button", "btn btn-sm arrivals-btn");
    checkBtn.type = "button";
    checkBtn.disabled = state.checking;
    checkBtn.appendChild(el("i", state.checking ? "bi bi-arrow-repeat notif-spin me-1" : "bi bi-arrow-clockwise me-1"));
    checkBtn.appendChild(document.createTextNode(state.checking ? "檢查中…" : "立即檢查"));
    checkBtn.addEventListener("click", () => triggerCheckNow());
    toolbar.appendChild(checkBtn);

    const manageBtn = el("button", "btn btn-sm arrivals-btn arrivals-btn-accent");
    manageBtn.type = "button";
    manageBtn.appendChild(el("i", "bi bi-folder2-open me-1"));
    manageBtn.appendChild(document.createTextNode("訂閱資料夾"));
    manageBtn.addEventListener("click", () => openModal());
    toolbar.appendChild(manageBtn);

    head.appendChild(toolbar);
    sec.appendChild(head);

    // 類型篩選列
    const filterBar = el("div", "arrivals-filters");
    filterBar.setAttribute("role", "tablist");
    filterBar.setAttribute("aria-label", "依類型篩選新書到館");
    ["all", "announcement", "website", "anime", "manga", "novel"].forEach((typeKey) => {
      const meta = TYPE_META[typeKey];
      const count = typeKey === "all"
        ? merged.length
        : merged.filter((n) => n.type === typeKey).length;
      const btn = el("button", `arrivals-filter-pill${state.activeType === typeKey ? " is-active" : ""}`);
      btn.type = "button";
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", state.activeType === typeKey ? "true" : "false");
      btn.appendChild(el("i", `bi ${meta.icon} me-1`));
      btn.appendChild(document.createTextNode(meta.label));
      if (count > 0) btn.appendChild(el("span", "arrivals-filter-count", String(count)));
      btn.addEventListener("click", () => {
        state.activeType = typeKey;
        state.expanded = false;
        renderArrivalsSection();
      });
      filterBar.appendChild(btn);
    });
    sec.appendChild(filterBar);

    // 篩選後清單
    const filtered = state.activeType === "all"
      ? merged
      : merged.filter((n) => n.type === state.activeType);

    if (!filtered.length) {
      const empty = el("div", "arrivals-empty");
      if (state.activeType !== "announcement" && state.loadedSubs && state.items.length === 0) {
        empty.appendChild(el("span", "", "尚未建立任何訂閱，加入網站 RSS、動畫、漫畫或小說來源即可自動追蹤更新。"));
        const cta = el("button", "btn btn-sm arrivals-btn-accent ms-2", "立即建立訂閱");
        cta.type = "button";
        cta.addEventListener("click", () => openModal());
        empty.appendChild(cta);
      } else {
        empty.appendChild(el("span", "", state.activeType === "all"
          ? "目前沒有新書到館通知，可點右上「立即檢查」手動刷新。"
          : `「${TYPE_META[state.activeType].label}」分類目前沒有新通知。`));
      }
      sec.appendChild(empty);
    } else {
      const visible = state.expanded ? filtered : filtered.slice(0, COLLAPSED_LIMIT);
      const list = el("div", "arrivals-timeline");
      visible.forEach((item) => {
        const isExpanded = item.isAnnouncement && state.expandedAnnouncementIds.has(item.id);
        const card = el("div", `arrivals-card${item.read ? "" : " is-unread"}${isExpanded ? " is-expanded" : ""}`);

        const mainBtn = el("button", "arrivals-card-main");
        mainBtn.type = "button";

        const iconBox = el("span", `notif-source-icon type-${item.type}`);
        iconBox.appendChild(el("i", `bi ${getSourceIconClass(item)}`));
        mainBtn.appendChild(iconBox);

        const body = el("span", "arrivals-card-body");
        const top = el("span", "arrivals-card-top");
        top.appendChild(el("span", "arrivals-card-title", item.title));
        top.appendChild(el("span", `arrivals-type-tag type-${item.type}`, item.sourceName || TYPE_META[item.type]?.badge || "通知"));
        body.appendChild(top);
        body.appendChild(el("span", "arrivals-card-sub", item.subtitle));
        mainBtn.appendChild(body);

        const right = el("span", "arrivals-card-meta");
        right.appendChild(el("span", "arrivals-card-time", formatItemTime(item)));
        if (!item.read) right.appendChild(el("span", "notif-unread-dot"));
        mainBtn.appendChild(right);

        mainBtn.addEventListener("click", () => {
          if (item.isAnnouncement) {
            if (state.expandedAnnouncementIds.has(item.id)) state.expandedAnnouncementIds.delete(item.id);
            else state.expandedAnnouncementIds.add(item.id);
            markAnnouncementRead(item.id);
            renderArrivalsSection();
            return;
          }
          markRead(item.id);
          openNotificationTarget(item);
        });
        card.appendChild(mainBtn);

        // 一般通知刪伺服器上的紀錄；站務公告只在這台瀏覽器隱藏（deleteAnnouncement）
        const delBtn = el("button", "arrivals-card-del");
        delBtn.type = "button";
        delBtn.title = "刪除這則通知";
        delBtn.setAttribute("aria-label", `刪除通知：${item.title}`);
        delBtn.appendChild(el("i", "bi bi-x-lg"));
        delBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          if (item.isAnnouncement) deleteAnnouncement(item.id);
          else deleteNotification(item.id);
        });
        card.appendChild(delBtn);

        list.appendChild(card);
      });
      sec.appendChild(list);

      if (filtered.length > COLLAPSED_LIMIT) {
        const moreWrap = el("div", "arrivals-more-wrap");
        const moreBtn = el("button", "btn btn-sm arrivals-btn");
        moreBtn.type = "button";
        moreBtn.textContent = state.expanded
          ? "收合清單"
          : `展開其餘 ${filtered.length - COLLAPSED_LIMIT} 則通知`;
        moreBtn.addEventListener("click", () => {
          state.expanded = !state.expanded;
          renderArrivalsSection();
        });
        moreWrap.appendChild(moreBtn);
        sec.appendChild(moreWrap);
      }
    }

    if (window.ScrollReveal && typeof window.ScrollReveal.refreshSoon === "function") {
      window.ScrollReveal.refreshSoon();
    }
  }

  // ---------- 訂閱資料夾管理 Modal ----------
  function ensureModal() {
    let modalEl = document.getElementById("subscriptionsModal");
    if (modalEl) return modalEl;

    modalEl = el("div", "modal fade");
    modalEl.id = "subscriptionsModal";
    modalEl.tabIndex = -1;
    modalEl.setAttribute("aria-labelledby", "subscriptionsModalLabel");
    modalEl.setAttribute("aria-hidden", "true");

    const dialog = el("div", "modal-dialog modal-xl modal-dialog-scrollable");
    const content = el("div", "modal-content subscriptions-modal-content");

    const header = el("div", "modal-header");
    const titleWrap = el("div", "d-flex align-items-center gap-2 flex-wrap");
    const h5 = el("h5", "modal-title fw-bold mb-0");
    h5.id = "subscriptionsModalLabel";
    h5.appendChild(el("i", "bi bi-folder2-open me-2"));
    h5.appendChild(document.createTextNode("訂閱資料夾與追更管理"));
    titleWrap.appendChild(h5);
    const schedBadge = el("span", "badge rounded-pill subscriptions-sched-badge");
    schedBadge.id = "subSchedulerBadge";
    titleWrap.appendChild(schedBadge);
    header.appendChild(titleWrap);

    const closeBtn = el("button", "btn-close");
    closeBtn.type = "button";
    closeBtn.setAttribute("data-bs-dismiss", "modal");
    closeBtn.setAttribute("aria-label", "關閉");
    header.appendChild(closeBtn);
    content.appendChild(header);

    const body = el("div", "modal-body");
    body.id = "subscriptionsModalBody";
    content.appendChild(body);

    const footer = el("div", "modal-footer justify-content-between");
    const leftInfo = el("small", "text-muted", "上限：資料夾不限、100 筆訂閱、100 則站內通知");
    const rightBtns = el("div", "d-flex gap-2");
    const checkAllBtn = el("button", "btn btn-sm btn-outline-primary");
    checkAllBtn.id = "subModalCheckAllBtn";
    checkAllBtn.type = "button";
    checkAllBtn.appendChild(el("i", "bi bi-arrow-clockwise me-1"));
    checkAllBtn.appendChild(document.createTextNode("立即檢查全部"));
    checkAllBtn.addEventListener("click", () => triggerCheckNow());
    const doneBtn = el("button", "btn btn-sm btn-secondary", "關閉");
    doneBtn.type = "button";
    doneBtn.setAttribute("data-bs-dismiss", "modal");
    rightBtns.appendChild(checkAllBtn);
    rightBtns.appendChild(doneBtn);
    footer.appendChild(leftInfo);
    footer.appendChild(rightBtns);
    content.appendChild(footer);

    dialog.appendChild(content);
    modalEl.appendChild(dialog);
    document.body.appendChild(modalEl);
    return modalEl;
  }

  function renderModalContent() {
    const body = document.getElementById("subscriptionsModalBody");
    if (!body) return;
    body.textContent = "";

    const badge = document.getElementById("subSchedulerBadge");
    if (badge) {
      badge.textContent = state.schedulerEnabled
        ? "背景排程：已啟用（每 15 分鐘掃描）"
        : "背景排程：未開啟（可手動檢查）";
    }
    const checkAllBtn = document.getElementById("subModalCheckAllBtn");
    if (checkAllBtn) checkAllBtn.disabled = state.checking || !isLoggedIn();

    if (!isLoggedIn()) {
      const box = el("div", "notif-empty-state py-5");
      box.appendChild(el("i", "bi bi-person-lock fs-1 d-block mb-2"));
      box.appendChild(el("div", "fw-semibold mb-1", "請先登入帳號"));
      box.appendChild(el("p", "small text-muted mb-3", "訂閱資料夾與新書到館通知只提供給已登入帳號使用，並會跨裝置同步。"));
      const a = el("a", "btn btn-primary btn-sm", "前往登入");
      a.href = "login.html";
      box.appendChild(a);
      body.appendChild(box);
      return;
    }

    const layout = el("div", "subscriptions-grid");

    // 左欄：資料夾清單
    const sidebar = el("div", "subscriptions-sidebar");
    const sbHead = el("div", "d-flex align-items-center justify-content-between mb-2");
    sbHead.appendChild(el("span", "fw-semibold small", `資料夾（${state.folders.length}）`));
    const addFldBtn = el("button", "btn btn-sm arrivals-btn");
    addFldBtn.type = "button";
    addFldBtn.appendChild(el("i", "bi bi-folder-plus me-1"));
    addFldBtn.appendChild(document.createTextNode("新增"));
    addFldBtn.addEventListener("click", () => promptCreateFolder());
    sbHead.appendChild(addFldBtn);
    sidebar.appendChild(sbHead);

    const fldList = el("div", "subscriptions-folder-list");
    const makeFolderRow = (id, name, iconClass, count, editable) => {
      const row = el("div", `subscriptions-folder-row${state.selectedFolderId === id ? " is-active" : ""}`);
      const btn = el("button", "subscriptions-folder-btn");
      btn.type = "button";
      btn.appendChild(el("i", `bi ${iconClass} me-2`));
      btn.appendChild(el("span", "text-truncate", name));
      btn.appendChild(el("span", "subscriptions-folder-count", String(count)));
      btn.addEventListener("click", () => {
        state.selectedFolderId = id;
        renderModalContent();
      });
      row.appendChild(btn);

      if (editable) {
        const tools = el("div", "subscriptions-folder-tools");
        const ren = el("button", "btn btn-sm notif-ghost-btn");
        ren.type = "button";
        ren.title = "重新命名";
        ren.appendChild(el("i", "bi bi-pencil"));
        ren.addEventListener("click", (e) => {
          e.stopPropagation();
          promptRenameFolder(id, name, iconClass);
        });
        const del = el("button", "btn btn-sm notif-ghost-btn text-danger");
        del.type = "button";
        del.title = "刪除資料夾";
        del.appendChild(el("i", "bi bi-trash"));
        del.addEventListener("click", (e) => {
          e.stopPropagation();
          confirmDeleteFolder(id, name);
        });
        tools.appendChild(ren);
        tools.appendChild(del);
        row.appendChild(tools);
      }
      return row;
    };

    fldList.appendChild(makeFolderRow("all", "全部訂閱", "bi-collection", state.items.length, false));
    const uncatCount = state.items.filter((it) => !it.folderId).length;
    fldList.appendChild(makeFolderRow("", "未分類", "bi-inbox", uncatCount, false));
    state.folders.forEach((f) => {
      const cnt = state.items.filter((it) => it.folderId === f.id).length;
      fldList.appendChild(makeFolderRow(f.id, f.name, f.icon || "bi-folder2", cnt, true));
    });
    sidebar.appendChild(fldList);
    layout.appendChild(sidebar);

    // 右欄：新增／編輯表單 + 訂閱項目清單
    const main = el("div", "subscriptions-main");
    main.appendChild(buildSubForm());

    const visibleItems = state.selectedFolderId === "all"
      ? state.items
      : state.items.filter((it) => (it.folderId || "") === state.selectedFolderId);

    const listHead = el("div", "d-flex align-items-center justify-content-between mt-3 mb-2");
    listHead.appendChild(el("span", "fw-semibold small", `訂閱項目（${visibleItems.length} 筆／總計 ${state.items.length}/100）`));
    main.appendChild(listHead);

    if (!visibleItems.length) {
      main.appendChild(el("div", "arrivals-empty", "此資料夾目前沒有訂閱項目，請使用上方表單新增。"));
    } else {
      const itemsWrap = el("div", "subscriptions-items-list");
      visibleItems.forEach((item) => {
        const card = el("div", `subscription-item-card${item.enabled ? "" : " is-paused"}`);
        const left = el("div", "subscription-item-info");

        const titleRow = el("div", "d-flex align-items-center gap-2 flex-wrap");
        const icBox = el("span", `notif-source-icon type-${item.type}`);
        icBox.appendChild(el("i", `bi ${getSourceIconClass(item)}`));
        titleRow.appendChild(icBox);
        titleRow.appendChild(el("span", "fw-semibold", item.title));
        titleRow.appendChild(el("span", `arrivals-type-tag type-${item.type}`, TYPE_META[item.type]?.badge || item.type));
        if (!item.enabled) titleRow.appendChild(el("span", "badge bg-secondary", "已暫停"));
        left.appendChild(titleRow);

        const subInfo = [];
        if (item.url) subInfo.push(item.url);
        else if (item.sourceId) subInfo.push(`${item.source}: ${item.sourceId}`);
        subInfo.push(`每 ${Math.round((item.checkIntervalMin || 360) / 60)} 小時`);
        subInfo.push(item.lastCheckedAt ? `上次檢查：${formatRelativeTime(item.lastCheckedAt)}` : "尚未檢查");
        left.appendChild(el("div", "subscription-item-meta text-truncate", subInfo.join(" · ")));

        if (item.lastItemTitle) {
          left.appendChild(el("div", "subscription-item-latest text-truncate", `最新基線：${item.lastItemTitle}`));
        }
        if (item.lastError) {
          const errRow = el("div", "subscription-item-error");
          errRow.appendChild(el("i", "bi bi-exclamation-triangle-fill me-1"));
          errRow.appendChild(document.createTextNode(item.lastError));
          left.appendChild(errRow);
        }
        card.appendChild(left);

        const controls = el("div", "subscription-item-controls");
        const toggleBtn = el("button", "btn btn-sm arrivals-btn");
        toggleBtn.type = "button";
        toggleBtn.title = item.enabled ? "暫停檢查" : "啟用檢查";
        toggleBtn.appendChild(el("i", item.enabled ? "bi bi-pause-circle" : "bi bi-play-circle"));
        toggleBtn.addEventListener("click", () => toggleSubEnabled(item));
        controls.appendChild(toggleBtn);

        const checkOneBtn = el("button", "btn btn-sm arrivals-btn");
        checkOneBtn.type = "button";
        checkOneBtn.title = "立即檢查此訂閱";
        checkOneBtn.disabled = state.checking;
        checkOneBtn.appendChild(el("i", "bi bi-arrow-clockwise"));
        checkOneBtn.addEventListener("click", () => triggerCheckNow(item.id));
        controls.appendChild(checkOneBtn);

        const editBtn = el("button", "btn btn-sm arrivals-btn");
        editBtn.type = "button";
        editBtn.title = "編輯";
        editBtn.appendChild(el("i", "bi bi-pencil"));
        editBtn.addEventListener("click", () => {
          state.editingSubId = item.id;
          renderModalContent();
        });
        controls.appendChild(editBtn);

        const delBtn = el("button", "btn btn-sm arrivals-btn text-danger");
        delBtn.type = "button";
        delBtn.title = "刪除訂閱";
        delBtn.appendChild(el("i", "bi bi-trash"));
        delBtn.addEventListener("click", () => deleteSubItem(item.id, item.title));
        controls.appendChild(delBtn);

        card.appendChild(controls);
        itemsWrap.appendChild(card);
      });
      main.appendChild(itemsWrap);
    }

    layout.appendChild(main);
    body.appendChild(layout);
    // 階段 4：推播通知設定區塊（本裝置開關、測試推播、隱藏內容、已登記裝置；js/push.js）
    if (window.WebPush && typeof window.WebPush.mountSettings === "function") {
      window.WebPush.mountSettings(body);
    }
    mountUpstreamSetting(body);
  }

  // ---------- 站長設定：接收官方公告（GET／POST /api/announcements/upstream，只有站長看得到） ----------
  // 自架站預設每小時讀官方公告；站長不想收可以直接在這裡關，不用去改 .env。視窗重畫時區塊搬回去、不重抓。
  let upstreamSection = null;
  let upstreamLoadedAt = 0;
  async function mountUpstreamSetting(container) {
    if (!container || !isLoggedIn()) return;
    if (upstreamSection) container.appendChild(upstreamSection);
    if (Date.now() - upstreamLoadedAt < 15000) return;
    upstreamLoadedAt = Date.now();
    let data = null;
    try {
      const res = await fetch("/api/announcements/upstream", { headers: authHeaders() });
      data = await res.json();
    } catch (e) {
      return;
    }
    if (!data || !data.ok || !data.isOwner) {
      if (upstreamSection) upstreamSection.remove();
      upstreamSection = null;
      return;
    }
    if (!upstreamSection) {
      upstreamSection = el("section", "push-settings mt-3");
      upstreamSection.setAttribute("aria-labelledby", "upstreamNoticeTitle");
    }
    renderUpstreamSetting(upstreamSection, data);
    if (!upstreamSection.isConnected) container.appendChild(upstreamSection);
  }

  function renderUpstreamSetting(section, data) {
    section.textContent = "";
    const head = el("div", "push-settings-head");
    const h = el("h6", "fw-semibold mb-0");
    h.id = "upstreamNoticeTitle";
    h.appendChild(el("i", "bi bi-megaphone me-2"));
    h.appendChild(document.createTextNode("站長設定：官方公告"));
    head.appendChild(h);
    head.appendChild(el("span", "badge rounded-pill text-bg-secondary", "只有站長看得到"));
    section.appendChild(head);
    section.appendChild(el("p", "small text-muted mb-2",
      "開啟時，本站每小時讀一次官方公告（新功能、修正、需要更新等），顯示在通知鈴鐺「站務」，新的一則會推播給本站有開推播的人。"));
    const sw = el("div", "form-check form-switch push-hide-switch");
    const input = el("input", "form-check-input");
    input.type = "checkbox";
    input.id = "upstreamNoticeSwitch";
    input.setAttribute("role", "switch");
    input.checked = !!data.enabled;
    input.disabled = !!data.envForcedOff;
    const label = el("label", "form-check-label small", "本站接收官方公告（影響全站所有人）");
    label.htmlFor = input.id;
    sw.appendChild(input);
    sw.appendChild(label);
    section.appendChild(sw);
    if (data.envForcedOff) {
      section.appendChild(el("p", "small text-warning mb-0 mt-1", "已在 .env 用 UPSTREAM_ANNOUNCEMENTS_URL=off 關閉；要在這裡控制，請移除那一行並重啟伺服器。"));
      return;
    }
    input.addEventListener("change", async () => {
      input.disabled = true;
      const want = input.checked;
      let ok = false;
      let msg = "";
      try {
        const res = await fetch("/api/announcements/upstream", {
          method: "POST",
          headers: authHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ enabled: want }),
        });
        const d = await res.json().catch(() => ({}));
        ok = res.ok && d.ok;
        msg = d.error || "";
      } catch (e) {
        msg = e.message;
      }
      input.disabled = false;
      if (!ok) {
        input.checked = !want;
        toast(`儲存失敗：${msg || "請稍後再試"}`, "bi-exclamation-triangle text-warning");
        return;
      }
      toast(want ? "已開啟官方公告（舊公告不會補推播）" : "已關閉官方公告", "bi-check-circle-fill text-success");
      loadAnnouncements().catch(() => {}); // 公告清單跟著變：重新讀一次
    });
  }

  function buildSubForm() {
    const editing = state.editingSubId ? state.items.find((it) => it.id === state.editingSubId) : null;
    const form = el("form", "subscriptions-form");

    const formTitle = el("div", "d-flex align-items-center justify-content-between mb-2");
    formTitle.appendChild(el("span", "fw-semibold small", editing ? `編輯訂閱：${editing.title}` : "新增訂閱來源"));
    if (editing) {
      const cancelBtn = el("button", "btn btn-sm notif-ghost-btn", "取消編輯");
      cancelBtn.type = "button";
      cancelBtn.addEventListener("click", () => {
        state.editingSubId = null;
        renderModalContent();
      });
      formTitle.appendChild(cancelBtn);
    }
    form.appendChild(formTitle);

    const row1 = el("div", "row g-2");

    // 類型
    const colType = el("div", "col-6 col-md-3");
    const typeSelect = el("select", "form-select form-select-sm");
    typeSelect.name = "type";
    [
      ["website", "一般網站 / RSS"],
      ["anime", "動畫（Bangumi / 規則）"],
      ["manga", "漫畫（包子 / 拷貝）"],
      ["novel", "小說（なろう / カクヨム）"],
    ].forEach(([val, lbl]) => {
      const opt = el("option", "", lbl);
      opt.value = val;
      if ((editing ? editing.type : "website") === val) opt.selected = true;
      typeSelect.appendChild(opt);
    });
    colType.appendChild(typeSelect);
    row1.appendChild(colType);

    // 標題
    const colTitle = el("div", "col-6 col-md-5");
    const titleInput = el("input", "form-control form-control-sm");
    titleInput.type = "text";
    titleInput.name = "title";
    titleInput.maxLength = 120;
    titleInput.placeholder = "名稱（留空會自動帶入）";
    titleInput.value = editing ? editing.title : "";
    colTitle.appendChild(titleInput);
    row1.appendChild(colTitle);

    // 資料夾
    const colFolder = el("div", "col-6 col-md-2");
    const folderSelect = el("select", "form-select form-select-sm");
    folderSelect.name = "folderId";
    const noneOpt = el("option", "", "未分類");
    noneOpt.value = "";
    folderSelect.appendChild(noneOpt);
    const defaultFolder = editing ? editing.folderId : (state.selectedFolderId === "all" ? "" : state.selectedFolderId);
    state.folders.forEach((f) => {
      const opt = el("option", "", f.name);
      opt.value = f.id;
      if (defaultFolder === f.id) opt.selected = true;
      folderSelect.appendChild(opt);
    });
    colFolder.appendChild(folderSelect);
    row1.appendChild(colFolder);

    // 檢查週期
    const colInterval = el("div", "col-6 col-md-2");
    const intervalSelect = el("select", "form-select form-select-sm");
    intervalSelect.name = "checkIntervalMin";
    [
      [60, "每 1 小時"],
      [360, "每 6 小時"],
      [720, "每 12 小時"],
      [1440, "每 24 小時"],
    ].forEach(([mins, lbl]) => {
      const opt = el("option", "", lbl);
      opt.value = String(mins);
      if ((editing ? editing.checkIntervalMin : 360) === mins) opt.selected = true;
      intervalSelect.appendChild(opt);
    });
    colInterval.appendChild(intervalSelect);
    row1.appendChild(colInterval);
    form.appendChild(row1);

    // 第二列：動態欄位（網址 / 來源 / ID）
    const row2 = el("div", "row g-2 mt-1");
    const colUrl = el("div", "col-12 col-md-6");
    const urlInput = el("input", "form-control form-control-sm");
    urlInput.type = "url";
    urlInput.name = "url";
    urlInput.value = editing ? editing.url : "";
    colUrl.appendChild(urlInput);
    row2.appendChild(colUrl);

    const colSource = el("div", "col-5 col-md-2");
    const sourceSelect = el("select", "form-select form-select-sm");
    sourceSelect.name = "source";
    colSource.appendChild(sourceSelect);
    row2.appendChild(colSource);

    const colSourceId = el("div", "col-7 col-md-2");
    const sourceIdInput = el("input", "form-control form-control-sm");
    sourceIdInput.type = "text";
    sourceIdInput.name = "sourceId";
    sourceIdInput.value = editing ? editing.sourceId : "";
    colSourceId.appendChild(sourceIdInput);
    row2.appendChild(colSourceId);

    const colSubmit = el("div", "col-12 col-md-2 d-grid");
    const submitBtn = el("button", "btn btn-sm btn-primary", editing ? "儲存修改" : "加入訂閱");
    submitBtn.type = "submit";
    colSubmit.appendChild(submitBtn);
    row2.appendChild(colSubmit);
    form.appendChild(row2);

    // 書架快速帶入列（所有類型都可從現有館藏書籤或漫畫／小說書架一鍵帶入）
    const quickPickRow = el("div", "mt-2 d-flex align-items-center gap-2 flex-wrap");
    form.appendChild(quickPickRow);

    function syncTypeFields() {
      const t = typeSelect.value;
      sourceSelect.textContent = "";
      quickPickRow.textContent = "";

      if (t === "website") {
        urlInput.placeholder = "https://example.com 或 RSS / Atom 網址";
        urlInput.required = true;
        colSource.hidden = true;
        colSourceId.hidden = true;
        colUrl.className = "col-12 col-md-10";
        populateBookmarkQuickPick("website", quickPickRow, titleInput, urlInput, sourceSelect, sourceIdInput);
      } else if (t === "anime") {
        urlInput.placeholder = "Bangumi 網址（https://bgm.tv/subject/12345）或動畫詳情頁網址";
        urlInput.required = false;
        colSource.hidden = false;
        colSourceId.hidden = false;
        colUrl.className = "col-12 col-md-6";
        [["bangumi", "Bangumi"], ["kazumi", "Kazumi 規則"]].forEach(([v, l]) => {
          const o = el("option", "", l);
          o.value = v;
          if (editing && editing.source === v) o.selected = true;
          sourceSelect.appendChild(o);
        });
        sourceIdInput.placeholder = "Bangumi ID（選填）";
        populateBookmarkQuickPick("anime", quickPickRow, titleInput, urlInput, sourceSelect, sourceIdInput);
      } else if (t === "manga") {
        urlInput.placeholder = "作品網址（選填）";
        urlInput.required = false;
        colSource.hidden = false;
        colSourceId.hidden = false;
        colUrl.className = "col-12 col-md-6";
        [["baozimh", "包子漫畫"], ["copymanga", "拷貝漫畫"]].forEach(([v, l]) => {
          const o = el("option", "", l);
          o.value = v;
          if (editing && editing.source === v) o.selected = true;
          sourceSelect.appendChild(o);
        });
        sourceIdInput.placeholder = "漫畫作品 ID";
        populateBookshelfQuickPick("manga", quickPickRow, titleInput, sourceSelect, sourceIdInput);
        populateBookmarkQuickPick("manga", quickPickRow, titleInput, urlInput, sourceSelect, sourceIdInput);
      } else if (t === "novel") {
        urlInput.placeholder = "作品網址（選填）";
        urlInput.required = false;
        colSource.hidden = false;
        colSourceId.hidden = false;
        colUrl.className = "col-12 col-md-6";
        [["syosetu", "小説家になろう"], ["kakuyomu", "カクヨム"]].forEach(([v, l]) => {
          const o = el("option", "", l);
          o.value = v;
          if (editing && editing.source === v) o.selected = true;
          sourceSelect.appendChild(o);
        });
        sourceIdInput.placeholder = "小說作品 ID（如 n1234ab）";
        populateBookshelfQuickPick("novel", quickPickRow, titleInput, sourceSelect, sourceIdInput);
        populateBookmarkQuickPick("novel", quickPickRow, titleInput, urlInput, sourceSelect, sourceIdInput);
      }
    }

    typeSelect.addEventListener("change", syncTypeFields);
    syncTypeFields();

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      submitBtn.disabled = true;
      try {
        const payload = {
          id: editing ? editing.id : undefined,
          type: typeSelect.value,
          title: titleInput.value.trim(),
          url: urlInput.value.trim(),
          folderId: folderSelect.value,
          checkIntervalMin: Number(intervalSelect.value) || 360,
          source: colSource.hidden ? undefined : sourceSelect.value,
          sourceId: colSourceId.hidden ? "" : sourceIdInput.value.trim(),
        };
        const { res, data } = await apiFetch("/api/subscriptions/items", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (!res.ok || !data || !data.ok) {
          toast((data && data.error) || "儲存訂閱失敗", "bi-exclamation-triangle text-danger");
          return;
        }
        state.items = Array.isArray(data.items) ? data.items : state.items;
        state.editingSubId = null;
        toast(editing ? "已更新訂閱設定" : "已加入訂閱資料夾", "bi-check-circle text-success");
        renderModalContent();
        renderArrivalsSection();
      } catch (err) {
        toast("儲存訂閱時發生網路錯誤", "bi-wifi-off text-danger");
      } finally {
        submitBtn.disabled = false;
      }
    });

    return form;
  }

  function inferSubFromBookmark(bm) {
    const url = String((bm && bm.url) || "").trim();
    const title = String((bm && bm.title) || "").trim();
    const cat = String((bm && bm.category) || "").toLowerCase();
    const tags = Array.isArray(bm && bm.tags) ? bm.tags : [];

    const bgmMatch = url.match(/(?:bgm\.tv|bangumi\.tv|chii\.in)\/subject\/(\d{1,10})/i);
    if (bgmMatch) {
      return { type: "anime", source: "bangumi", sourceId: bgmMatch[1], url, title };
    }
    const syoMatch = url.match(/ncode\.syosetu\.com\/([a-z0-9]+)/i);
    if (syoMatch) {
      return { type: "novel", source: "syosetu", sourceId: syoMatch[1].toLowerCase(), url, title };
    }
    const kakuMatch = url.match(/kakuyomu\.jp\/works\/(\d{6,20})/i);
    if (kakuMatch) {
      return { type: "novel", source: "kakuyomu", sourceId: kakuMatch[1], url, title };
    }
    const baoziMatch = url.match(/(?:baozimh|webmota)\.[^/]+\/comic\/([^/?#]+)/i);
    if (baoziMatch) {
      return { type: "manga", source: "baozimh", sourceId: baoziMatch[1], url, title };
    }
    const isAnime = cat === "anime" || tags.some((t) => /動畫|番劇|Bangumi/.test(t));
    if (isAnime && url) {
      return { type: "anime", source: "kazumi", sourceId: "", url, title };
    }
    return { type: "website", source: "web", sourceId: "", url, title };
  }

  function getLibraryBookmarks() {
    if (typeof window.state !== "undefined" && Array.isArray(window.state.bookmarks)) {
      return window.state.bookmarks;
    }
    try {
      const raw = JSON.parse(sessionStorage.getItem("web_library_bookmarks") || "[]");
      return Array.isArray(raw) ? raw : [];
    } catch (e) {
      return [];
    }
  }

  function populateBookmarkQuickPick(targetType, container, titleInput, urlInput, sourceSelect, sourceIdInput) {
    const all = getLibraryBookmarks().filter((bm) => bm && bm.url && /^https?:\/\//i.test(bm.url));
    if (!all.length) return;
    const filtered = all.filter((bm) => {
      const inferred = inferSubFromBookmark(bm);
      if (targetType === "website") return inferred.type === "website" || true;
      return inferred.type === targetType;
    });
    const list = filtered.length ? filtered : all;

    container.appendChild(el("span", "small text-muted", "從現有館藏帶入："));
    const sel = el("select", "form-select form-select-sm w-auto");
    sel.style.maxWidth = "260px";
    const def = el("option", "", `選擇書架項目（${list.length}）…`);
    def.value = "";
    sel.appendChild(def);
    list.slice(0, 120).forEach((bm, idx) => {
      const o = el("option", "", bm.title || bm.url);
      o.value = String(idx);
      sel.appendChild(o);
    });
    sel.addEventListener("change", () => {
      const idx = Number(sel.value);
      if (!Number.isFinite(idx) || !list[idx]) return;
      const inferred = inferSubFromBookmark(list[idx]);
      titleInput.value = inferred.title || "";
      urlInput.value = inferred.url || "";
      if (inferred.source && Array.from(sourceSelect.options).some((o) => o.value === inferred.source)) {
        sourceSelect.value = inferred.source;
      }
      if (inferred.sourceId) sourceIdInput.value = inferred.sourceId;
    });
    container.appendChild(sel);
  }

  async function subscribeBookmarkToArrivals(bookmarkId, triggerBtn) {
    if (!isLoggedIn()) {
      toast("請先登入帳號後再加入「新書到館」追蹤", "bi-person-lock text-warning");
      return;
    }
    const all = getLibraryBookmarks();
    const bm = all.find((x) => String(x.id) === String(bookmarkId));
    if (!bm) {
      toast("找不到該書籤資料", "bi-exclamation-triangle text-warning");
      return;
    }
    const inferred = inferSubFromBookmark(bm);
    if (!inferred.url && !inferred.sourceId) {
      toast("此項目沒有可追蹤的網址或來源 ID", "bi-exclamation-triangle text-warning");
      return;
    }
    if (!state.loadedSubs) await loadSubscriptions();
    const exists = state.items.some((it) => {
      if (inferred.sourceId && it.sourceId && it.type === inferred.type && it.source === inferred.source && it.sourceId === inferred.sourceId) return true;
      if (inferred.url && it.url && it.url.replace(/\/+$/, "") === inferred.url.replace(/\/+$/, "")) return true;
      return false;
    });
    if (exists) {
      toast(`「${inferred.title || bm.url}」已經在訂閱清單中`, "bi-bell-fill text-info");
      if (triggerBtn) {
        triggerBtn.textContent = "";
        triggerBtn.appendChild(el("i", "bi bi-bell-fill"));
        triggerBtn.appendChild(document.createTextNode(" 已追更"));
      }
      return;
    }
    if (triggerBtn) triggerBtn.disabled = true;
    try {
      const { res, data } = await apiFetch("/api/subscriptions/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: inferred.type,
          title: inferred.title,
          url: inferred.url,
          source: inferred.source,
          sourceId: inferred.sourceId,
          checkIntervalMin: 360,
        }),
      });
      if (!res.ok || !data || !data.ok) {
        toast((data && data.error) || "加入訂閱失敗", "bi-exclamation-triangle text-danger");
        return;
      }
      state.items = Array.isArray(data.items) ? data.items : state.items;
      renderArrivalsSection();
      renderModalContent();
      toast(`已加入「新書到館」追蹤：${inferred.title || inferred.url}`, "bi-bell-fill text-success");
      if (triggerBtn) {
        triggerBtn.textContent = "";
        triggerBtn.appendChild(el("i", "bi bi-bell-fill"));
        triggerBtn.appendChild(document.createTextNode(" 已追更"));
      }
    } catch (err) {
      toast("加入訂閱時發生網路錯誤", "bi-wifi-off text-danger");
    } finally {
      if (triggerBtn) triggerBtn.disabled = false;
    }
  }

  function populateBookshelfQuickPick(kind, container, titleInput, sourceSelect, sourceIdInput) {
    // 書架資料由 app.js 放在記憶體，透過 getMangaBookshelf／getNovelBookshelf 取得
    let list = [];
    try {
      const getter = kind === "manga" ? window.getMangaBookshelf : window.getNovelBookshelf;
      const raw = typeof getter === "function" ? getter() : [];
      if (Array.isArray(raw)) list = raw;
    } catch (e) {}
    const online = list.filter((b) => b && b.id && b.source !== "local" && !String(b.id).startsWith("crule:"));
    if (!online.length) return;

    container.appendChild(el("span", "small text-muted", "從書架快速帶入："));
    const sel = el("select", "form-select form-select-sm w-auto");
    const def = el("option", "", "選擇書架作品…");
    def.value = "";
    sel.appendChild(def);
    online.slice(0, 50).forEach((b, idx) => {
      const o = el("option", "", b.title || b.name || b.id);
      o.value = String(idx);
      sel.appendChild(o);
    });
    sel.addEventListener("change", () => {
      const idx = Number(sel.value);
      if (!Number.isFinite(idx) || !online[idx]) return;
      const b = online[idx];
      titleInput.value = b.title || b.name || "";
      const idStr = String(b.id || "");
      if (kind === "manga") {
        // 書架 ID：拷貝漫畫 = copy_xxx、包子漫畫 = baozi_xxx（見 api/manga.js）；自訂規則（crule:）不支援追更
        const isCopy = idStr.startsWith("copy_") || b.source === "CopyManga" || b.source === "copymanga";
        sourceSelect.value = isCopy ? "copymanga" : "baozimh";
        sourceIdInput.value = idStr.replace(/^(baozi_|copy_|baozimh:|copymanga:)/, "");
      } else {
        sourceSelect.value = b.source === "kakuyomu" ? "kakuyomu" : "syosetu";
        sourceIdInput.value = idStr;
      }
    });
    container.appendChild(sel);
  }

  async function promptCreateFolder() {
    const name = window.prompt("請輸入新資料夾名稱（1～40 字）：", "");
    if (!name || !name.trim()) return;
    const { res, data } = await apiFetch("/api/subscriptions/folders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim(), icon: FOLDER_ICONS[0].id }),
    });
    if (!res.ok || !data || !data.ok) {
      toast((data && data.error) || "建立資料夾失敗", "bi-exclamation-triangle text-danger");
      return;
    }
    state.folders = data.folders || state.folders;
    toast("已建立訂閱資料夾", "bi-folder-plus text-success");
    renderModalContent();
  }

  async function promptRenameFolder(id, currentName, iconClass) {
    const name = window.prompt("重新命名資料夾：", currentName);
    if (!name || !name.trim() || name.trim() === currentName) return;
    const { res, data } = await apiFetch("/api/subscriptions/folders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, name: name.trim(), icon: iconClass }),
    });
    if (!res.ok || !data || !data.ok) {
      toast((data && data.error) || "重新命名失敗", "bi-exclamation-triangle text-danger");
      return;
    }
    state.folders = data.folders || state.folders;
    renderModalContent();
  }

  async function confirmDeleteFolder(id, name) {
    if (!window.confirm(`確定刪除資料夾「${name}」嗎？\n裡面的訂閱項目會自動移回「未分類」。`)) return;
    const { res, data } = await apiFetch(`/api/subscriptions/folders/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (!res.ok || !data || !data.ok) {
      toast((data && data.error) || "刪除資料夾失敗", "bi-exclamation-triangle text-danger");
      return;
    }
    state.folders = data.folders || [];
    state.items = data.items || state.items;
    if (state.selectedFolderId === id) state.selectedFolderId = "all";
    toast("已刪除資料夾", "bi-trash text-secondary");
    renderModalContent();
  }

  async function toggleSubEnabled(item) {
    const { res, data } = await apiFetch("/api/subscriptions/items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: item.id, enabled: !item.enabled }),
    });
    if (res.ok && data && data.ok) {
      state.items = data.items || state.items;
      renderModalContent();
    }
  }

  async function deleteSubItem(id, title) {
    if (!window.confirm(`確定移除訂閱「${title}」嗎？`)) return;
    const { res, data } = await apiFetch(`/api/subscriptions/items/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok && data && data.ok) {
      state.items = data.items || [];
      if (state.editingSubId === id) state.editingSubId = null;
      toast("已移除訂閱", "bi-trash text-secondary");
      renderModalContent();
      renderArrivalsSection();
    }
  }

  async function openModal() {
    const modalEl = ensureModal();
    renderModalContent();
    if (window.bootstrap && window.bootstrap.Modal) {
      window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
    }
    if (isLoggedIn()) {
      await loadSubscriptions();
    }
  }

  // ---------- 事件綁定與生命週期 ----------
  let globalListenersBound = false;
  function bindGlobalListeners() {
    if (globalListenersBound) return;
    globalListenersBound = true;

    // 委派點擊通知鈴鐺（SPA 換頁後新 DOM 依然有效）
    document.addEventListener("click", (e) => {
      const bell = e.target && e.target.closest ? e.target.closest("#notifBellBtn") : null;
      if (bell) {
        e.preventDefault();
        e.stopPropagation();
        togglePopover();
        return;
      }
      if (state.popoverOpen) {
        const pop = document.getElementById("notifBellPopover");
        if (pop && !pop.contains(e.target)) {
          closePopover(false);
        }
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && state.popoverOpen) {
        e.preventDefault();
        closePopover(true);
      }
    });

    window.addEventListener("resize", () => {
      if (state.popoverOpen) {
        positionPopover(document.getElementById("notifBellPopover"), document.getElementById("notifBellBtn"));
      }
    });

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && isLoggedIn()) {
        if (Date.now() - state.lastPollAt >= VISIBILITY_MIN_GAP_MS) {
          pollUnreadCount();
        }
      }
    });

    if (!state.pollTimer) {
      state.pollTimer = setInterval(() => {
        if (document.visibilityState === "visible" && isLoggedIn()) {
          pollUnreadCount();
        }
      }, POLL_INTERVAL_MS);
    }
  }

  async function init() {
    bindGlobalListeners();
    closePopover(false);
    updateBadgeUI();

    const hasArrivals = !!document.getElementById("arrivalsSection");
    if (!isLoggedIn()) {
      await loadAnnouncements();
      renderArrivalsSection();
      return;
    }

    if (hasArrivals) {
      await Promise.all([loadAnnouncements(), loadNotifications(), loadSubscriptions()]);
      try {
        if (sessionStorage.getItem("web_library_scroll_arrivals") === "1") {
          sessionStorage.removeItem("web_library_scroll_arrivals");
          const sec = document.getElementById("arrivalsSection");
          if (sec) setTimeout(() => sec.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
        }
      } catch (e) {}
    } else {
      await Promise.all([loadAnnouncements(), pollUnreadCount()]);
    }
  }

  window.NotificationsCenter = {
    init,
    refresh: () => Promise.all([loadAnnouncements(), loadNotifications(), loadSubscriptions()]),
    openModal,
    closePopover,
    openAnnouncements,
    scrollToArrivals,
    subscribeBookmark: subscribeBookmarkToArrivals,
    getUnreadCount: () => getTotalUnreadCount(),
  };
  window.openSubscriptionsModal = openModal;
  window.subscribeBookmarkToArrivals = subscribeBookmarkToArrivals;
  if (window.WLActions) {
    window.WLActions.register({
      openSubscriptionsModal: openModal,
      subscribeBookmarkToArrivals
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
