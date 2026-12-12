// ==================== 階段 4：Web Push 通知權限介面 ====================
// 主頁（index.html）與 ACG 頁（acg.html）共用。規格：docs/phase4-spec.md。
//   1. 通知鈴鐺浮層底部：「在這台裝置開啟推播」提示（已開啟或不支援時不顯示）
//   2. 訂閱資料夾視窗：「推播通知」區塊——本裝置開關、傳送測試推播、鎖定畫面隱藏內容、已登記裝置清單
//   3. 點推播開到主頁時（?push=arrivals&ntf=…）：把該通知標為已讀並捲到「新書到館」
// 規則：一定要使用者按按鈕才跳瀏覽器權限詢問；只限登入帳號；推播訂閱存伺服器，不用 localStorage。
// 由 js/notifications.js 在畫浮層／視窗時呼叫 window.WebPush.mountPopoverPrompt／mountSettings。
(function () {
  "use strict";

  const SW_URL = "/sw.js";
  let configPromise = null;
  let busy = false;

  // ---------- 輔助 ----------
  function readUser() {
    try {
      return JSON.parse(sessionStorage.getItem("currentUser") || "null");
    } catch (e) {
      return null;
    }
  }
  // 這台瀏覽器的推播訂閱屬於哪個帳號（只存帳號名稱，用來分辨「伺服器資料被清空」與「換了帳號」）
  const OWNER_KEY = "web_library_push_owner";
  function setPushOwner(name) {
    try { if (name) localStorage.setItem(OWNER_KEY, name); else localStorage.removeItem(OWNER_KEY); } catch (e) { }
  }
  function getPushOwner() {
    try { return localStorage.getItem(OWNER_KEY) || ""; } catch (e) { return ""; }
  }
  function sameKey(sub, publicKey) {
    const key = sub && sub.options && sub.options.applicationServerKey;
    return !!key && btoa(String.fromCharCode(...new Uint8Array(key))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") === publicKey;
  }

  function isLoggedIn() {
    const u = readUser();
    return !!(u && u.token);
  }
  async function api(url, opts) {
    const o = Object.assign({ method: "GET" }, opts || {});
    const u = readUser();
    o.headers = Object.assign({}, o.headers || {});
    if (u && u.token) o.headers["X-WL-Token"] = u.token;
    if (o.body && typeof o.body !== "string") {
      o.headers["Content-Type"] = "application/json";
      o.body = JSON.stringify(o.body);
    }
    const res = await fetch(url, o);
    const data = await res.json().catch(() => ({ ok: false, error: "伺服器回應格式異常" }));
    return { res, data };
  }
  function el(tag, className, text) {
    const n = document.createElement(tag);
    if (className) n.className = className;
    if (text != null) n.textContent = text;
    return n;
  }
  function icon(cls) {
    const i = el("i", `bi ${cls}`);
    i.setAttribute("aria-hidden", "true");
    return i;
  }
  function toast(msg, iconClass) {
    if (typeof window.showIslandToast === "function") window.showIslandToast(msg, iconClass || "bi-bell text-info");
    else if (typeof window.showToast === "function") window.showToast(msg, iconClass || "bi-bell text-info");
  }
  function b64urlToUint8(b64) {
    const s = String(b64).replace(/-/g, "+").replace(/_/g, "/");
    const raw = atob(s + "=".repeat((4 - (s.length % 4)) % 4));
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  function deviceLabel() {
    const ua = navigator.userAgent || "";
    const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox"
      : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "瀏覽器";
    const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS"
      : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "其他系統";
    return `${browser} / ${os}`;
  }
  function formatDate(iso) {
    const t = Date.parse(iso || "");
    if (!Number.isFinite(t)) return "—";
    const d = new Date(t);
    return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
  }

  // ---------- 支援度與狀態 ----------
  // iPhone／iPad（iPadOS 會假裝成 Mac，用觸控點判斷）；只有「加到主畫面」後從圖示開啟才有 Web Push
  function isIOS() {
    const ua = navigator.userAgent || "";
    return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  }
  function isStandalone() {
    return window.navigator.standalone === true || (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches);
  }

  function isSupported() {
    return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  }
  function getConfig() {
    if (!configPromise) {
      configPromise = fetch("/api/push/config")
        .then((r) => r.json())
        .catch(() => ({ enabled: false }));
    }
    return configPromise;
  }
  async function getBrowserSubscription() {
    if (!isSupported()) return null;
    const reg = await navigator.serviceWorker.getRegistration("/");
    if (!reg || !reg.pushManager) return null;
    return reg.pushManager.getSubscription();
  }

  /**
   * 目前這台裝置的推播狀態：
   * unsupported｜insecure｜ios-install（iPhone／iPad 尚未加到主畫面）｜guest｜disabled（站台未開啟）｜denied（權限被封鎖）｜off｜on
   */
  async function getStatus() {
    if (!window.isSecureContext) return "insecure";
    if (!isSupported()) return isIOS() && !isStandalone() ? "ios-install" : "unsupported";
    if (!isLoggedIn()) return "guest";
    const cfg = await getConfig();
    if (!cfg || !cfg.enabled) return "disabled";
    if (Notification.permission === "denied") return "denied";
    const sub = await getBrowserSubscription();
    return sub && Notification.permission === "granted" ? "on" : "off";
  }

  const STATUS_TEXT = {
    insecure: "推播只能在 HTTPS 或 localhost 網址使用；用區網 IP（http://192.168…）開啟時不支援。手機與平板請用 HTTPS 網址開啟本站。",
    "ios-install": "iPhone／iPad 要先把本站加到主畫面：在 Safari 點「分享」→「加入主畫面」，再從主畫面的圖示開啟本站並登入，就能在這裡開啟推播（需 iOS／iPadOS 16.4 以上）。",
    unsupported: "這個瀏覽器不支援 Web Push；iPhone／iPad 請更新到 iOS 16.4 以上。",
    guest: "登入帳號後才能開啟推播。",
    disabled: "此站台未開啟推播。",
    denied: "通知權限已被封鎖：請點網址列左邊的圖示，把「通知」改回「允許」後重新整理頁面。無痕視窗會自動拒絕通知，不能開啟推播，請改用一般視窗。",
    off: "這台裝置尚未開啟推播。開啟後，背景檢查到新書到館時會跳出系統通知。",
    on: "這台裝置已開啟推播。",
  };

  // ---------- 開啟／關閉 ----------
  async function enable() {
    if (busy) return false;
    busy = true;
    try {
      const cfg = await getConfig();
      if (!cfg || !cfg.enabled || !cfg.publicKey) throw new Error("此站台未開啟推播");
      // 這裡是使用者按下按鈕後才執行，瀏覽器才會跳出權限詢問
      const perm = await Notification.requestPermission();
      if (perm !== "granted") throw new Error(perm === "denied" ? "通知權限被拒絕（無痕視窗會自動拒絕，請改用一般視窗）" : "尚未允許通知權限");
      const reg = await navigator.serviceWorker.register(SW_URL, { scope: "/" });
      await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      // 站台換過 VAPID 金鑰時，舊訂閱要先取消才能重新訂閱
      if (sub) {
        if (!sameKey(sub, cfg.publicKey)) {
          await sub.unsubscribe().catch(() => {});
          sub = null;
        }
      }
      if (!sub) {
        sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToUint8(cfg.publicKey) });
      }
      const { res, data } = await api("/api/push/subscribe", {
        method: "POST",
        body: Object.assign(sub.toJSON(), { label: deviceLabel() }),
      });
      if (!res.ok || !data.ok) {
        await sub.unsubscribe().catch(() => {});
        throw new Error(data.error || "登記裝置失敗");
      }
      setPushOwner((readUser() || {}).username);
      toast("已在這台裝置開啟推播", "bi-bell-fill text-success");
      return true;
    } catch (e) {
      toast(`開啟推播失敗：${e.message}`, "bi-exclamation-triangle text-warning");
      return false;
    } finally {
      busy = false;
    }
  }

  async function disable() {
    if (busy) return false;
    busy = true;
    try {
      const sub = await getBrowserSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe().catch(() => {});
        if (isLoggedIn()) await api("/api/push/unsubscribe", { method: "POST", body: { endpoint } }).catch(() => {});
      }
      setPushOwner("");
      toast("已關閉這台裝置的推播", "bi-bell-slash text-secondary");
      return true;
    } finally {
      busy = false;
    }
  }

  // ---------- 鈴鐺浮層提示 ----------
  async function mountPopoverPrompt(pop) {
    if (!pop || !isLoggedIn()) return;
    const status = await getStatus();
    if ((status !== "off" && status !== "ios-install") || !pop.isConnected) return;
    // 浮層重畫時舊的提示會被清掉；避免非同步期間重複插入
    if (pop.querySelector(".push-popover-prompt")) return;
    const row = el("div", "push-popover-prompt");
    if (status === "ios-install") {
      row.appendChild(icon("bi-phone"));
      row.appendChild(el("span", "push-popover-text", "想收推播？在 Safari 點「分享」→「加入主畫面」，再從主畫面圖示開啟本站。"));
      const footer = pop.querySelector(".notif-popover-footer");
      if (footer) pop.insertBefore(row, footer);
      else pop.appendChild(row);
      return;
    }
    row.appendChild(icon("bi-bell"));
    row.appendChild(el("span", "push-popover-text", "背景檢查到新書時跳出系統通知"));
    const btn = el("button", "btn btn-sm arrivals-btn", "在這台裝置開啟推播");
    btn.type = "button";
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      const ok = await enable();
      if (ok) row.remove();
      else btn.disabled = false;
    });
    row.appendChild(btn);
    const footer = pop.querySelector(".notif-popover-footer");
    if (footer) pop.insertBefore(row, footer);
    else pop.appendChild(row);
  }

  // ---------- 訂閱資料夾視窗：推播通知區塊 ----------
  // 訂閱視窗每次資料更新都會整個重畫，所以區塊只建一次、重畫時搬回去；超過 15 秒才重新向伺服器讀取
  let settingsSection = null;
  let settingsRenderedAt = 0;
  async function mountSettings(container) {
    if (!container || !isLoggedIn()) return;
    if (!settingsSection) {
      settingsSection = el("section", "push-settings");
      settingsSection.setAttribute("aria-labelledby", "pushSettingsTitle");
    }
    container.appendChild(settingsSection);
    if (Date.now() - settingsRenderedAt < 15000) return;
    settingsRenderedAt = Date.now();
    await renderSettings(settingsSection);
  }

  async function renderSettings(section) {
    const status = await getStatus();
    section.textContent = "";
    const head = el("div", "push-settings-head");
    const h = el("h6", "fw-semibold mb-0");
    h.id = "pushSettingsTitle";
    h.appendChild(icon("bi-broadcast me-2"));
    h.appendChild(document.createTextNode("推播通知"));
    head.appendChild(h);
    const pill = el("span", `badge rounded-pill push-status-pill is-${status}`, status === "on" ? "本裝置：已開啟" : "本裝置：未開啟");
    head.appendChild(pill);
    section.appendChild(head);

    const desc = el("p", "small text-muted mb-2", STATUS_TEXT[status] || "");
    desc.setAttribute("role", "status");
    section.appendChild(desc);
    if (status === "on" || status === "off") {
      const note = el("p", "small text-muted mb-2", "推播只在「背景排程」找到新書到館時送出；按「立即檢查」時你就在頁面上，結果只會進鈴鐺。");
      section.appendChild(note);
    }

    if (status === "insecure" || status === "unsupported" || status === "ios-install" || status === "guest" || status === "disabled") return;

    const actions = el("div", "push-settings-actions");
    if (status === "off") {
      const onBtn = el("button", "btn btn-sm btn-primary");
      onBtn.type = "button";
      onBtn.appendChild(icon("bi-bell me-1"));
      onBtn.appendChild(document.createTextNode("在這台裝置開啟推播"));
      onBtn.addEventListener("click", async () => {
        onBtn.disabled = true;
        await enable();
        renderSettings(section);
      });
      actions.appendChild(onBtn);
    } else if (status === "on") {
      const offBtn = el("button", "btn btn-sm btn-outline-secondary");
      offBtn.type = "button";
      offBtn.appendChild(icon("bi-bell-slash me-1"));
      offBtn.appendChild(document.createTextNode("關閉這台裝置的推播"));
      offBtn.addEventListener("click", async () => {
        offBtn.disabled = true;
        await disable();
        renderSettings(section);
      });
      actions.appendChild(offBtn);
    }
    section.appendChild(actions);

    // 伺服器端設定與裝置清單（權限被封鎖時仍可管理其他裝置）
    const sub = await getBrowserSubscription().catch(() => null);
    const { res, data } = await api("/api/push/devices", { headers: sub ? { "X-Push-Endpoint": sub.endpoint } : {} });
    if (!res.ok || !data.ok) {
      section.appendChild(el("p", "small text-danger mb-0", data.error || "讀取推播設定失敗"));
      return;
    }
    const devices = data.devices || [];

    if (devices.length) {
      const testBtn = el("button", "btn btn-sm btn-outline-primary");
      testBtn.type = "button";
      testBtn.appendChild(icon("bi-send me-1"));
      testBtn.appendChild(document.createTextNode("傳送測試推播"));
      testBtn.addEventListener("click", async () => {
        testBtn.disabled = true;
        const r = await api("/api/push/test", { method: "POST", body: {} });
        if (r.res.ok && r.data.ok) {
          let msg = r.data.failed ? `已送出 ${r.data.sent} 台，${r.data.failed} 台失敗${r.data.removed ? `（已移除 ${r.data.removed} 台失效裝置）` : ""}` : `已送出到 ${r.data.sent} 台裝置`;
          // 測試推播是送給這個帳號所有已登記的裝置；這台沒開推播時通知會跳在別台（或同一台的一般視窗）
          if (status !== "on" && r.data.sent) msg += "（這台沒開推播，通知會出現在其他已登記的裝置）";
          toast(msg, "bi-send-check text-success");
          if (r.data.removed) renderSettings(section);
        } else {
          toast(r.data.error || "測試推播失敗", r.res.status === 429 ? "bi-hourglass-split text-warning" : "bi-exclamation-triangle text-warning");
        }
        setTimeout(() => { testBtn.disabled = false; }, 3000);
      });
      actions.appendChild(testBtn);
    }

    // 鎖定畫面隱藏內容
    const sw = el("div", "form-check form-switch push-hide-switch");
    const input = el("input", "form-check-input");
    input.type = "checkbox";
    input.id = "pushHideContentSwitch";
    input.setAttribute("role", "switch");
    input.checked = !!data.hideContent;
    const label = el("label", "form-check-label small", "鎖定畫面隱藏內容（只顯示「有 N 筆新的更新」，不顯示作品名稱）");
    label.htmlFor = input.id;
    input.addEventListener("change", async () => {
      input.disabled = true;
      const r = await api("/api/push/settings", { method: "PUT", body: { hideContent: input.checked } });
      if (!r.res.ok || !r.data.ok) {
        input.checked = !input.checked;
        toast(r.data.error || "儲存失敗", "bi-exclamation-triangle text-warning");
      }
      input.disabled = false;
    });
    sw.appendChild(input);
    sw.appendChild(label);
    section.appendChild(sw);

    // 階段 6 第 35 項：站務公告推播開關（預設開啟）
    const annSw = el("div", "form-check form-switch push-hide-switch");
    const annInput = el("input", "form-check-input");
    annInput.type = "checkbox";
    annInput.id = "pushAnnouncementsSwitch";
    annInput.setAttribute("role", "switch");
    annInput.checked = data.announcements !== false;
    const annLabel = el("label", "form-check-label small", "站務公告推播（只影響你自己的裝置：有新功能、修正或站務通知時跳出系統通知；關掉後鈴鐺裡仍看得到）");
    annLabel.htmlFor = annInput.id;
    annInput.addEventListener("change", async () => {
      annInput.disabled = true;
      const r = await api("/api/push/settings", { method: "PUT", body: { announcements: annInput.checked } });
      if (!r.res.ok || !r.data.ok) {
        annInput.checked = !annInput.checked;
        toast(r.data.error || "儲存失敗", "bi-exclamation-triangle text-warning");
      }
      annInput.disabled = false;
    });
    annSw.appendChild(annInput);
    annSw.appendChild(annLabel);
    section.appendChild(annSw);

    // 已登記裝置
    const listHead = el("div", "small fw-semibold mt-2 mb-1", `已登記的裝置（${devices.length}/10）`);
    section.appendChild(listHead);
    if (!devices.length) {
      section.appendChild(el("p", "small text-muted mb-0", "還沒有任何裝置開啟推播。"));
      return;
    }
    const ul = el("ul", "push-device-list list-unstyled mb-0");
    devices.forEach((d) => {
      const li = el("li", "push-device-item");
      const info = el("span", "push-device-info");
      info.appendChild(icon(d.current ? "bi-laptop text-success" : "bi-phone"));
      const name = el("span", "push-device-name", d.label);
      info.appendChild(name);
      if (d.current) info.appendChild(el("span", "badge rounded-pill push-current-badge", "這台"));
      info.appendChild(el("span", "push-device-meta", `登記 ${formatDate(d.createdAt)}・上次送達 ${d.lastSuccessAt ? formatDate(d.lastSuccessAt) : "—"}`));
      li.appendChild(info);
      const rm = el("button", "btn btn-sm notif-ghost-btn");
      rm.type = "button";
      rm.setAttribute("aria-label", `移除裝置 ${d.label}`);
      rm.appendChild(icon("bi-x-lg"));
      rm.addEventListener("click", async () => {
        rm.disabled = true;
        if (d.current) {
          await disable();
        } else {
          await api("/api/push/unsubscribe", { method: "POST", body: { id: d.id } });
          toast("已移除裝置", "bi-trash text-secondary");
        }
        renderSettings(section);
      });
      li.appendChild(rm);
      ul.appendChild(li);
    });
    section.appendChild(ul);
  }

  // ---------- 點推播後：處理新書到館（arrivals）與站務公告（announcements） ----------
  async function handlePushOpen(urlStr) {
    let u;
    try { u = new URL(urlStr, location.origin); } catch (e) { return; }
    const pushType = u.searchParams.get("push");
    if (pushType === "announcements") {
      const nc = window.NotificationsCenter;
      if (nc && typeof nc.openAnnouncements === "function") {
        await nc.openAnnouncements();
      }
      return;
    }
    if (pushType !== "arrivals") return;
    const ntf = u.searchParams.get("ntf");
    if (ntf && /^[A-Za-z0-9_-]{3,40}$/.test(ntf) && isLoggedIn()) {
      await api("/api/notifications/read", { method: "POST", body: { id: ntf } }).catch(() => {});
    }
    const nc = window.NotificationsCenter;
    if (nc && typeof nc.refresh === "function") await nc.refresh().catch(() => {});
    if (nc && typeof nc.scrollToArrivals === "function") nc.scrollToArrivals();
  }

  function consumeLaunchParams() {
    const params = new URLSearchParams(location.search);
    const pushType = params.get("push");
    if (pushType !== "arrivals" && pushType !== "announcements") return;
    const href = location.href;
    params.delete("push");
    params.delete("ntf");
    const rest = params.toString();
    history.replaceState(history.state, "", location.pathname + (rest ? `?${rest}` : "") + location.hash);
    // 等 notifications.js 畫完時間軸／載入公告後再執行
    setTimeout(() => handlePushOpen(href), 400);
  }

  // ---------- 帳號切換與登出：瀏覽器的推播訂閱必須屬於目前登入的帳號 ----------
  // 只有「確定換了帳號」才取消訂閱；沒讀到登入資料時不動（正常登出由 wrapLogout 取消），
  // 伺服器沒有這台（例如 Render 重新部署清空資料、或資料庫還原）但仍是同一個帳號時，自動重新登記，不用使用者重開推播。
  async function reconcileOwnership() {
    const sub = await getBrowserSubscription().catch(() => null);
    if (!isLoggedIn()) return;
    const cfg = await getConfig();
    if (!cfg || !cfg.enabled) return;
    const user = (readUser() || {}).username || "";
    if (!sub) {
      // 瀏覽器自己把推播訂閱弄丟了（Chrome 更新、推播服務換 token 等），但通知權限還在、
      // 這台裝置之前是這個帳號開的、使用者也沒按過「關閉」：靜默重新訂閱。權限已允許時不需要使用者手勢。
      if (getPushOwner() !== user || Notification.permission !== "granted" || !cfg.publicKey) return;
      const reg = await navigator.serviceWorker.register(SW_URL, { scope: "/" });
      await navigator.serviceWorker.ready;
      const fresh = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToUint8(cfg.publicKey) });
      const r = await api("/api/push/subscribe", {
        method: "POST",
        body: Object.assign(fresh.toJSON(), { label: deviceLabel() }),
      }).catch(() => ({ res: {}, data: {} }));
      if (!r.res.ok || !r.data.ok) await fresh.unsubscribe().catch(() => {});
      return;
    }
    const { res, data } = await api("/api/push/devices", { headers: { "X-Push-Endpoint": sub.endpoint } }).catch(() => ({ res: {}, data: {} }));
    if (!res.ok || !data.ok) return; // 查詢失敗（離線、伺服器重啟中）就什麼都不做
    if ((data.devices || []).some((d) => d.current)) {
      setPushOwner(user);
      return;
    }
    const owner = getPushOwner();
    if (owner && owner !== user) {
      await sub.unsubscribe().catch(() => {}); // 換帳號登入：舊帳號的訂閱不能沿用
      setPushOwner("");
      return;
    }
    if (Notification.permission !== "granted" || !sameKey(sub, cfg.publicKey)) return;
    const again = await api("/api/push/subscribe", {
      method: "POST",
      body: Object.assign(sub.toJSON(), { label: deviceLabel() }),
    }).catch(() => ({ res: {}, data: {} }));
    if (again.res.ok && again.data.ok) setPushOwner(user);
  }

  function wrapLogout() {
    const orig = window.logoutUser;
    if (typeof orig !== "function" || orig.__pushWrapped) return;
    const wrapped = function () {
      const user = readUser();
      const subPromise = getBrowserSubscription().catch(() => null);
      const result = orig.apply(this, arguments);
      // 使用者在確認視窗按了「確定」才會清掉 currentUser
      if (user && user.token && !sessionStorage.getItem("currentUser")) {
        subPromise.then((sub) => {
          if (!sub) return;
          // 先在伺服器移除（用登出前的 token），再取消瀏覽器端訂閱；伺服器那邊失敗也沒關係，
          // 瀏覽器端取消後推播服務會回 410，下次送出時伺服器會自動刪掉。
          fetch("/api/push/unsubscribe", {
            method: "POST",
            keepalive: true,
            headers: { "Content-Type": "application/json", "X-WL-Token": user.token },
            body: JSON.stringify({ endpoint: sub.endpoint }),
          }).catch(() => {});
          sub.unsubscribe().catch(() => {});
          setPushOwner("");
        });
      }
      return result;
    };
    wrapped.__pushWrapped = true;
    window.logoutUser = wrapped;
  }

  function init() {
    wrapLogout();
    if (isSupported()) {
      navigator.serviceWorker.addEventListener("message", (e) => {
        if (e.data && e.data.type === "wl-push-open") handlePushOpen(e.data.url);
      });
      reconcileOwnership().catch(() => {});
    }
    consumeLaunchParams();
  }

  window.WebPush = { getStatus, enable, disable, mountPopoverPrompt, mountSettings };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
