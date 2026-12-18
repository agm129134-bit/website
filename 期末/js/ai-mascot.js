// ================================================================
// js/ai-mascot.js — 階段 7C/7D：跨頁 2D 桌寵（8 位 AI 娘）與 AI 館員對話窗
// ----------------------------------------------------------------
// 載入頁面：index.html、acg.html、learn.html（shelf.html 與 login.html 不載入）。
// 安全與效能原則：
//   - 站長關閉（/api/mascot/config）或未登入／無可用 AI 設定時：零 DOM、零圖片請求。
//   - 懶載入：只預載目前出場之 1 位角色 7 張 WebP；7A 素材尚未補齊時平滑降級為角色徽章。
//   - 嚴格 CSP 相容：不寫 innerHTML、不使用 inline style／onclick，所有文字皆走 textContent。
//   - 第一版嚴格唯讀：對話紀錄僅存 sessionStorage，關閉分頁即清空。
// ================================================================
(function () {
  "use strict";

  const Roster = window.WLMascotRoster;
  if (!Roster) return;

  const LS_HIDDEN = "wl_mascot_hidden";
  const LS_MINI = "wl_mascot_mini";
  const LS_PERSONA = "wl_mascot_persona";
  const LS_POS = "wl_mascot_pos";
  const LS_SCALE = "wl_mascot_scale";
  // 桌寵大小（每台裝置各自記住）；1 = 原本的 120px
  const SCALE_STEPS = [
    { value: 0.8, label: "小" },
    { value: 1, label: "標準" },
    { value: 1.35, label: "大" },
    { value: 1.7, label: "特大" },
    { value: 2.2, label: "超大" }
  ];
  // 手機寬度（< 576px）最大只放到 1.7 倍，避免擋住半個畫面；圖檔 256px，2.2 倍（264px）已是原圖大小
  const MOBILE_MAX_SCALE = 1.7;
  const SS_CHAT = "wl_mascot_chat_history";
  const MAX_SESSION_MSGS = 24;
  const DRAG_THRESHOLD_PX = 6;
  // 待機彩蛋動畫排程（桌寵連續 idle 一段時間後機率觸發）
  const EASTER_IDLE_MIN_MS = 45000;
  const EASTER_CHECK_EVERY_MS = 30000;
  const EASTER_CHANCE = 0.35;
  const EASTER_COOLDOWN_MS = 90000;
  const EASTER_LOOPS = 1;

  const MOOD_LABELS = {
    idle: "待機中",
    blink: "待機中",
    listening: "聆聽中",
    thinking: "思考中…",
    speaking: "回答中",
    happy: "開心 ♪",
    troubled: "傷腦筋…",
    easter: "彩蛋互動中"
  };

  const reducedMotionMq = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  function prefersReducedMotion() {
    return !!(reducedMotionMq && reducedMotionMq.matches);
  }

  // ---------- 儲存與驗證小工具（同時支援 index/acg 與獨立頁 learn.html） ----------
  function getAuthToken() {
    try {
      const s = JSON.parse(sessionStorage.getItem("currentUser") || "null");
      if (s && s.token) return s.token;
    } catch (_) {}
    try {
      const r = JSON.parse(localStorage.getItem("rememberedUser") || "null");
      if (r && r.user && r.user.token && (!r.expiresAt || Date.now() < r.expiresAt)) return r.user.token;
    } catch (_) {}
    try {
      const l = JSON.parse(localStorage.getItem("currentUser") || "null");
      if (l && l.token) return l.token;
    } catch (_) {}
    return "";
  }

  async function apiJson(url, method, body) {
    const headers = {};
    const token = getAuthToken();
    if (token) headers["X-WL-Token"] = token;
    const init = { method: method || "GET", headers };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    const res = await fetch(url, init);
    const data = await res.json().catch(() => ({}));
    return { status: res.status, ok: res.ok, data };
  }

  function lsGet(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v === null ? fallback : v;
    } catch (_) {
      return fallback;
    }
  }

  function lsSet(key, val) {
    try {
      localStorage.setItem(key, val);
    } catch (_) {}
  }

  function loadSessionChat() {
    try {
      const raw = JSON.parse(sessionStorage.getItem(SS_CHAT) || "[]");
      return Array.isArray(raw) ? raw.slice(-MAX_SESSION_MSGS) : [];
    } catch (_) {
      return [];
    }
  }

  function saveSessionChat(list) {
    try {
      sessionStorage.setItem(SS_CHAT, JSON.stringify(list.slice(-MAX_SESSION_MSGS)));
    } catch (_) {}
  }

  function el(tag, props, ...kids) {
    const n = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach((k) => {
        if (k === "class") n.className = props[k];
        else if (k === "text") n.textContent = props[k];
        else if (k === "hidden") n.hidden = !!props[k];
        else if (k.startsWith("on") && typeof props[k] === "function") n.addEventListener(k.slice(2), props[k]);
        else if (props[k] !== undefined && props[k] !== null && props[k] !== false) {
          n.setAttribute(k, props[k] === true ? "" : String(props[k]));
        }
      });
    }
    kids.forEach((c) => {
      if (c != null) n.append(c);
    });
    return n;
  }

  function pick(arr) {
    return arr && arr.length ? arr[Math.floor(Math.random() * arr.length)] : "";
  }

  // ---------- 模組狀態 ----------
  let siteConfig = { enabled: false, isOwner: false, envForcedOff: false };
  let aiStatus = null;
  let activeMascotId = null;
  let activeProviderInfo = null; // { provider, label, model }
  let currentState = "idle";
  let isMinimized = lsGet(LS_MINI, "0") === "1";
  let isPersonalHidden = lsGet(LS_HIDDEN, "0") === "1";
  let personaEnabled = lsGet(LS_PERSONA, "1") !== "0";
  let mascotScale = (() => {
    const v = Number(lsGet(LS_SCALE, "1"));
    return SCALE_STEPS.some((s) => s.value === v) ? v : 1;
  })();
  let chatOpen = false;
  let chatBusy = false;
  let chatScope = "shelf"; // "book" | "shelf"
  let currentDeskBook = null; // { id, title } | null
  let chatMessages = loadSessionChat();

  // 圖片可用性快取：mascotId -> { idle: true|false, ... }
  const spriteCache = new Map();
  // 彩蛋動態 WebP 懶載入快取：mascotId -> Blob | false（首次觸發才下載，之後零網路請求）
  const easterBlobCache = new Map();
  const easterBlobPending = new Map();
  let activeEasterObjectUrl = "";

  // 計時器
  let blinkTimer = 0;
  let blinkRestoreTimer = 0;
  let bubbleTimer = 0;
  let speakTimer = 0;
  let revertTimer = 0;
  let hoverActive = false;
  let typingTimer = 0;
  let easterCheckTimer = 0;
  let easterEndTimer = 0;
  let easterCooldownUntil = 0;
  let easterPlaySeq = 0;
  let easterBubbleActive = false;

  // DOM 參照（未掛載時全為 null）
  let rootEl = null;
  let stageEl = null;
  let spriteImg = null;
  let fallbackEl = null;
  let fallbackAvatarEl = null;
  let fallbackNameEl = null;
  let fallbackMoodEl = null;
  let tagEl = null;
  let fxEl = null;
  let bubbleEl = null;
  let miniBtn = null;
  let miniImg = null;
  let miniBadge = null;
  let panelEl = null;
  let panelTitleEl = null;
  let panelSubEl = null;
  let personaBtn = null;
  let scopeBookBtn = null;
  let scopeShelfBtn = null;
  let messagesEl = null;
  let inputEl = null;
  let sendBtn = null;

  // ---------- 偵測閱覽檯目前選中的書籤（僅 index.html 有 #deskSummary） ----------
  function detectDeskBookFromDom() {
    const desk = document.getElementById("readingDesk");
    const summary = document.getElementById("deskSummary");
    if (!desk || !desk.classList.contains("has-book") || !summary) return null;
    const id = String(summary.getAttribute("data-bookmark-id") || "").trim();
    if (!id) return null;
    const titleEl = document.getElementById("readingDeskTitle");
    const title = titleEl ? titleEl.textContent.trim() : "";
    return { id, title };
  }

  function syncDeskBook(detail) {
    currentDeskBook = detail && detail.id ? { id: String(detail.id), title: String(detail.title || "") } : detectDeskBookFromDom();
    if (!currentDeskBook && chatScope === "book") {
      chatScope = "shelf";
    }
    updateScopeBar();
  }

  // ---------- 懶載入：只預載目前出場的 1 位角色 7 張 WebP ----------
  function preloadMascotSprites(mascotId) {
    if (!mascotId || !Roster.getMascot(mascotId)) return;
    if (spriteCache.has(mascotId)) {
      applySprite(currentState);
      return;
    }
    const statusMap = {};
    spriteCache.set(mascotId, statusMap);
    Roster.STATES.forEach((st) => {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => {
        statusMap[st] = true;
        if (activeMascotId === mascotId) {
          applySprite(currentState);
          syncMiniAvatar();
        }
      };
      img.onerror = () => {
        statusMap[st] = false;
        if (activeMascotId === mascotId) {
          applySprite(currentState);
          syncMiniAvatar();
        }
      };
      img.src = Roster.assetUrl(mascotId, st);
    });
  }

  function resolveAvailableSpriteState(mascotId, wanted) {
    const map = spriteCache.get(mascotId);
    if (!map) return "";
    if (map[wanted] === true) return wanted;
    if (map.idle === true) return "idle";
    return "";
  }

  function applySprite(visualState) {
    if (!rootEl || !activeMascotId) return;
    const info = Roster.getMascot(activeMascotId);
    if (!info) return;
    if (visualState === "easter" && activeEasterObjectUrl && spriteImg) {
      const moodLabel = (info.easter && info.easter.label) || MOOD_LABELS.easter;
      if (spriteImg.getAttribute("src") !== activeEasterObjectUrl) {
        spriteImg.setAttribute("src", activeEasterObjectUrl);
      }
      spriteImg.alt = `${info.name}（${moodLabel}）`;
      spriteImg.hidden = false;
      if (fallbackEl) fallbackEl.hidden = true;
      return;
    }
    const available = resolveAvailableSpriteState(activeMascotId, visualState);
    if (available && spriteImg) {
      const nextUrl = Roster.assetUrl(activeMascotId, available);
      if (spriteImg.getAttribute("src") !== nextUrl) spriteImg.setAttribute("src", nextUrl);
      spriteImg.alt = `${info.name}（${MOOD_LABELS[visualState] || "待機中"}）`;
      spriteImg.hidden = false;
      if (fallbackEl) fallbackEl.hidden = true;
    } else {
      if (spriteImg) spriteImg.hidden = true;
      if (fallbackEl) {
        fallbackEl.hidden = false;
        if (fallbackAvatarEl) fallbackAvatarEl.textContent = info.badge;
        if (fallbackNameEl) fallbackNameEl.textContent = info.name;
        if (fallbackMoodEl) fallbackMoodEl.textContent = MOOD_LABELS[visualState] || "待機中";
      }
    }
  }

  function syncMiniAvatar() {
    if (!miniBtn || !activeMascotId) return;
    const info = Roster.getMascot(activeMascotId);
    if (!info) return;
    const hasIdle = resolveAvailableSpriteState(activeMascotId, "idle");
    miniBtn.title = `展開 ${info.name}（點擊恢復、拖曳移動）`;
    miniBtn.setAttribute("aria-label", `展開 ${info.name} AI 館員`);
    if (hasIdle && miniImg) {
      const url = Roster.assetUrl(activeMascotId, "idle");
      if (miniImg.getAttribute("src") !== url) miniImg.setAttribute("src", url);
      miniImg.hidden = false;
      if (miniBadge) miniBadge.hidden = true;
    } else {
      if (miniImg) miniImg.hidden = true;
      if (miniBadge) {
        miniBadge.textContent = info.badge;
        miniBadge.hidden = false;
      }
    }
  }

  // ---------- 狀態機（idle / listening / thinking / speaking / happy / troubled / easter） ----------
  function revokeEasterObjectUrl() {
    if (!activeEasterObjectUrl) return;
    try { URL.revokeObjectURL(activeEasterObjectUrl); } catch (_) {}
    activeEasterObjectUrl = "";
  }

  function cancelEasterCheck() {
    clearTimeout(easterCheckTimer);
    easterCheckTimer = 0;
  }

  function stopEasterTimers() {
    easterPlaySeq += 1;
    clearTimeout(easterEndTimer);
    easterEndTimer = 0;
  }

  function loadEasterBlob(mascotId) {
    if (!mascotId || typeof Roster.easterAssetUrl !== "function") return Promise.resolve(null);
    if (easterBlobCache.has(mascotId)) {
      const cached = easterBlobCache.get(mascotId);
      return Promise.resolve(cached || null);
    }
    if (easterBlobPending.has(mascotId)) return easterBlobPending.get(mascotId);
    const url = Roster.easterAssetUrl(mascotId);
    if (!url) return Promise.resolve(null);
    const p = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error("easter fetch failed");
        return res.blob();
      })
      .then((blob) => {
        if (!blob || !blob.size) throw new Error("empty easter blob");
        easterBlobCache.set(mascotId, blob);
        return blob;
      })
      .catch(() => {
        easterBlobCache.set(mascotId, false);
        return null;
      })
      .finally(() => {
        easterBlobPending.delete(mascotId);
      });
    easterBlobPending.set(mascotId, p);
    return p;
  }

  function canRunIdleEaster() {
    return !!(
      rootEl &&
      activeMascotId &&
      !isMinimized &&
      !chatOpen &&
      !chatBusy &&
      !hoverActive &&
      currentState === "idle" &&
      !document.hidden &&
      !prefersReducedMotion()
    );
  }

  function scheduleEasterCheck(delayMs) {
    cancelEasterCheck();
    if (!canRunIdleEaster()) return;
    const now = Date.now();
    const baseDelay = typeof delayMs === "number" ? delayMs : EASTER_IDLE_MIN_MS;
    const wait = Math.max(baseDelay, easterCooldownUntil - now);
    easterCheckTimer = setTimeout(() => {
      easterCheckTimer = 0;
      if (!canRunIdleEaster()) return;
      if (Date.now() < easterCooldownUntil) {
        scheduleEasterCheck(EASTER_CHECK_EVERY_MS);
        return;
      }
      if (Math.random() < EASTER_CHANCE) {
        playEasterEgg({ force: false });
      } else {
        scheduleEasterCheck(EASTER_CHECK_EVERY_MS);
      }
    }, wait);
  }

  async function playEasterEgg({ force = false } = {}) {
    if (!rootEl || !activeMascotId || isMinimized || chatBusy) return false;
    if (!force && !canRunIdleEaster()) return false;
    const targetId = activeMascotId;
    const info = Roster.getMascot(targetId);
    const easter = info && info.easter;
    if (!easter || !easter.action) return false;

    cancelEasterCheck();
    const seq = ++easterPlaySeq;
    const blob = await loadEasterBlob(targetId);

    // 非同步取得後再次確認序號與狀態，避免蓋掉途中發生的互動或切換角色
    if (seq !== easterPlaySeq) return false;
    if (!blob || !rootEl || isMinimized || chatBusy || activeMascotId !== targetId) {
      if (currentState === "idle") scheduleEasterCheck(EASTER_CHECK_EVERY_MS);
      return false;
    }
    if (!force && !canRunIdleEaster()) {
      if (currentState === "idle") scheduleEasterCheck(EASTER_CHECK_EVERY_MS);
      return false;
    }

    clearTransientTimers();
    let nextUrl = "";
    try {
      nextUrl = URL.createObjectURL(blob);
    } catch (_) {
      if (currentState === "idle") scheduleEasterCheck(EASTER_CHECK_EVERY_MS);
      return false;
    }

    const prevUrl = activeEasterObjectUrl;
    activeEasterObjectUrl = nextUrl;
    currentState = "easter";
    ["idle", "listening", "thinking", "speaking", "happy", "troubled", "easter"].forEach((s) => {
      rootEl.classList.toggle(`state-${s}`, s === "easter");
    });
    applySprite("easter");
    if (prevUrl) {
      try { URL.revokeObjectURL(prevUrl); } catch (_) {}
    }

    const totalMs = Math.max(1200, (Number(easter.durationMs) || 2700) * EASTER_LOOPS);
    const line = pick(easter.lines);
    if (line) {
      showBubble(line, { durationMs: totalMs });
      easterBubbleActive = true;
    } else {
      easterBubbleActive = false;
    }

    easterEndTimer = setTimeout(() => {
      easterEndTimer = 0;
      easterBubbleActive = false;
      easterCooldownUntil = Date.now() + EASTER_COOLDOWN_MS;
      if (currentState === "easter" && !chatBusy) {
        setState(chatOpen || hoverActive ? "listening" : "idle");
      }
    }, totalMs);
    return true;
  }

  function clearTransientTimers() {
    clearInterval(speakTimer);
    speakTimer = 0;
    clearTimeout(revertTimer);
    revertTimer = 0;
    clearTimeout(blinkRestoreTimer);
    blinkRestoreTimer = 0;
    clearTimeout(easterEndTimer);
    easterEndTimer = 0;
  }

  function scheduleBlink() {
    clearTimeout(blinkTimer);
    blinkTimer = 0;
    if (!rootEl || isMinimized || prefersReducedMotion()) return;
    const wait = 3500 + Math.floor(Math.random() * 3000);
    blinkTimer = setTimeout(() => {
      if (rootEl && !isMinimized && currentState === "idle" && !prefersReducedMotion()) {
        applySprite("blink");
        blinkRestoreTimer = setTimeout(() => {
          if (currentState === "idle") applySprite("idle");
        }, 150);
      }
      scheduleBlink();
    }, wait);
  }

  function setState(next, { autoRevertMs = 0 } = {}) {
    if (!rootEl) return;
    const interruptedEaster = currentState === "easter" && next !== "easter";
    stopEasterTimers();
    clearTransientTimers();
    if (interruptedEaster && easterBubbleActive) {
      easterBubbleActive = false;
      hideBubble();
    }
    currentState = next;
    ["idle", "listening", "thinking", "speaking", "happy", "troubled", "easter"].forEach((s) => {
      rootEl.classList.toggle(`state-${s}`, s === next);
    });
    applySprite(next);
    if (next !== "easter") {
      revokeEasterObjectUrl();
    }

    if (next === "happy") {
      spawnSparks();
    }
    if (next === "speaking" && !prefersReducedMotion()) {
      let mouthOpen = true;
      speakTimer = setInterval(() => {
        mouthOpen = !mouthOpen;
        applySprite(mouthOpen ? "speaking" : "idle");
      }, 280);
    }
    if (autoRevertMs > 0) {
      revertTimer = setTimeout(() => {
        if (!chatBusy) setState(chatOpen || hoverActive ? "listening" : "idle");
      }, autoRevertMs);
    }
    if (next === "idle") {
      scheduleEasterCheck();
    } else {
      cancelEasterCheck();
    }
  }

  function spawnSparks() {
    if (!fxEl || prefersReducedMotion()) return;
    fxEl.replaceChildren(
      el("span", { class: "wl-mascot-spark is-s1", text: "✦", "aria-hidden": "true" }),
      el("span", { class: "wl-mascot-spark is-s2", text: "♥", "aria-hidden": "true" }),
      el("span", { class: "wl-mascot-spark is-s3", text: "✧", "aria-hidden": "true" })
    );
    setTimeout(() => {
      if (fxEl) fxEl.replaceChildren();
    }, 950);
  }

  // ---------- 頭頂對話泡泡 ----------
  function showBubble(text, { durationMs = 4200, thinking = false, troubled = false } = {}) {
    if (!bubbleEl || isMinimized) return;
    easterBubbleActive = false;
    clearTimeout(bubbleTimer);
    bubbleTimer = 0;
    bubbleEl.replaceChildren(document.createTextNode(String(text || "")));
    if (thinking) {
      bubbleEl.append(el("span", { class: "wl-mascot-dots", "aria-hidden": "true" }, el("i"), el("i"), el("i")));
    }
    bubbleEl.classList.toggle("is-troubled", !!troubled);
    bubbleEl.classList.add("is-show");
    if (durationMs > 0) {
      bubbleTimer = setTimeout(() => {
        if (bubbleEl) bubbleEl.classList.remove("is-show");
      }, durationMs);
    }
  }

  function hideBubble() {
    clearTimeout(bubbleTimer);
    bubbleTimer = 0;
    if (bubbleEl) bubbleEl.classList.remove("is-show");
  }

  // ---------- 視窗位置、安全區夾回與現有元件避讓 ----------
  function getSafeBounds(width, height) {
    const margin = 12;
    const nav = document.querySelector("nav.navbar, .navbar");
    const island = document.getElementById("dynamicIslandContainer");
    let topSafe = margin;
    if (nav) topSafe = Math.max(topSafe, Math.round(nav.getBoundingClientRect().bottom) + 8);
    if (island) {
      const ir = island.getBoundingClientRect();
      if (ir.height > 0 && ir.bottom < 160) topSafe = Math.max(topSafe, Math.round(ir.bottom) + 8);
    }
    const bottomSafe = window.innerWidth < 576 ? 72 : 20;
    const maxX = Math.max(margin, window.innerWidth - width - margin);
    const maxY = Math.max(topSafe, window.innerHeight - height - bottomSafe);
    return { minX: margin, maxX, minY: topSafe, maxY };
  }

  function defaultPosition(width, height) {
    const b = getSafeBounds(width, height);
    // 預設停靠右下角，自動避開回到頂部按鈕（右下角 44px + 20px）
    const backTop = document.getElementById("backToTopBtn");
    const extraBottom = backTop ? 56 : 0;
    return {
      x: b.maxX,
      y: Math.max(b.minY, b.maxY - extraBottom)
    };
  }

  function loadSavedPosition(width, height) {
    try {
      const raw = JSON.parse(lsGet(LS_POS, "null"));
      if (raw && typeof raw.rx === "number" && typeof raw.ry === "number" && Number.isFinite(raw.rx) && Number.isFinite(raw.ry)) {
        const b = getSafeBounds(width, height);
        const x = Math.round(b.minX + Math.min(1, Math.max(0, raw.rx)) * Math.max(0, b.maxX - b.minX));
        const y = Math.round(b.minY + Math.min(1, Math.max(0, raw.ry)) * Math.max(0, b.maxY - b.minY));
        return { x, y };
      }
    } catch (_) {}
    return defaultPosition(width, height);
  }

  function saveNormalizedPosition(x, y, width, height) {
    const b = getSafeBounds(width, height);
    const rx = b.maxX > b.minX ? (x - b.minX) / (b.maxX - b.minX) : 1;
    const ry = b.maxY > b.minY ? (y - b.minY) / (b.maxY - b.minY) : 1;
    lsSet(LS_POS, JSON.stringify({ rx: Number(rx.toFixed(4)), ry: Number(ry.toFixed(4)) }));
  }

  function currentRootSize() {
    if (isMinimized) return { w: 54, h: 54 };
    const compact = window.innerWidth < 576;
    const base = compact ? { w: 104, h: 112 } : { w: 124, h: 132 };
    const s = compact ? Math.min(mascotScale, MOBILE_MAX_SCALE) : mascotScale;
    return { w: Math.round(base.w * s), h: Math.round(base.h * s) };
  }

  // 右下角「回到頂端」按鈕（捲動後才出現，但位置固定）：桌寵或縮小膠囊和它重疊時往上讓位，上方放不下就往左讓
  function avoidBackToTop(x, y, w, h, b) {
    const btn = document.getElementById("backToTopBtn");
    if (!btn) return { x, y };
    const r = btn.getBoundingClientRect();
    if (!r.width || !r.height) return { x, y };
    const gap = 8;
    const overlaps = x < r.right + gap && x + w > r.left - gap && y < r.bottom + gap && y + h > r.top - gap;
    if (!overlaps) return { x, y };
    const upY = Math.round(r.top - gap - h);
    if (upY >= b.minY) return { x, y: upY };
    return { x: Math.max(b.minX, Math.round(r.left - gap - w)), y };
  }

  // opts.free：拖曳途中不做讓位，放開時再套用，避免拖到角落時跳動
  function applyPosition(x, y, opts) {
    if (!rootEl) return;
    const { w, h } = currentRootSize();
    const b = getSafeBounds(w, h);
    let cx = Math.min(b.maxX, Math.max(b.minX, Math.round(x)));
    let cy = Math.min(b.maxY, Math.max(b.minY, Math.round(y)));
    if (!(opts && opts.free)) ({ x: cx, y: cy } = avoidBackToTop(cx, cy, w, h, b));
    rootEl.style.left = `${cx}px`;
    rootEl.style.top = `${cy}px`;
    rootEl.classList.toggle("is-dock-left", cx < window.innerWidth / 2);
    if (chatOpen) positionChatPanel();
  }

  function clampPositionToViewport() {
    if (!rootEl) return;
    const { w, h } = currentRootSize();
    const pos = loadSavedPosition(w, h);
    applyPosition(pos.x, pos.y);
  }

  function positionChatPanel() {
    if (!panelEl || !rootEl || !chatOpen) return;
    const mr = rootEl.getBoundingClientRect();
    const margin = 10;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pw = Math.min(420, vw - margin * 2);
    const ph = Math.min(560, vh - 96);

    const nav = document.querySelector("nav.navbar, .navbar");
    const topSafe = nav ? Math.max(margin, Math.round(nav.getBoundingClientRect().bottom) + 8) : margin;

    let left;
    let top;
    // 桌機寬度優先貼齊桌寵左側，空間不夠改右側，手機寬度置中貼齊桌寵上方且不重疊桌寵
    if (vw >= 640) {
      panelEl.style.height = "";
      if (mr.left - pw - 12 >= margin) {
        left = mr.left - pw - 12;
      } else if (mr.right + 12 + pw <= vw - margin) {
        left = mr.right + 12;
      } else {
        left = Math.max(margin, vw - pw - margin);
      }
      top = Math.min(vh - ph - margin, Math.max(topSafe, mr.bottom - ph));
    } else {
      const availAbove = Math.floor(mr.top - topSafe - 12);
      const mobileH = availAbove >= 240 ? Math.min(440, availAbove) : Math.min(440, vh - topSafe - margin);
      panelEl.style.height = `${mobileH}px`;
      left = Math.round((vw - pw) / 2);
      top = availAbove >= 240
        ? Math.max(topSafe, Math.round(mr.top - mobileH - 10))
        : topSafe;
    }
    panelEl.style.left = `${Math.round(left)}px`;
    panelEl.style.top = `${Math.round(top)}px`;
  }

  // ---------- Pointer Events 拖曳（支援滑鼠＋觸控，區分點擊 < 6px 與拖曳） ----------
  function bindDrag(handleEl, onClick) {
    let dragging = false;
    let moved = false;
    let pointerId = null;
    let startX = 0;
    let startY = 0;
    let originLeft = 0;
    let originTop = 0;

    handleEl.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      if (e.target && e.target.closest && e.target.closest(".wl-mascot-toolbar")) return;
      dragging = true;
      moved = false;
      pointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      const rect = rootEl.getBoundingClientRect();
      originLeft = rect.left;
      originTop = rect.top;
      if (handleEl.setPointerCapture) {
        try { handleEl.setPointerCapture(pointerId); } catch (_) {}
      }
    });

    handleEl.addEventListener("pointermove", (e) => {
      if (!dragging || e.pointerId !== pointerId) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!moved && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
        moved = true;
        rootEl.classList.add("is-dragging");
        if (!chatBusy && currentState === "easter") setState("listening");
      }
      if (moved) {
        applyPosition(originLeft + dx, originTop + dy, { free: true });
      }
    });

    const finish = (e, cancelled) => {
      if (!dragging || e.pointerId !== pointerId) return;
      dragging = false;
      rootEl.classList.remove("is-dragging");
      if (handleEl.releasePointerCapture) {
        try { handleEl.releasePointerCapture(pointerId); } catch (_) {}
      }
      pointerId = null;
      if (moved) {
        const dropped = rootEl.getBoundingClientRect();
        applyPosition(dropped.left, dropped.top);
        const rect = rootEl.getBoundingClientRect();
        const { w, h } = currentRootSize();
        saveNormalizedPosition(rect.left, rect.top, w, h);
        if (!chatBusy && !chatOpen && !hoverActive && currentState === "listening") setState("idle");
      } else if (!cancelled && typeof onClick === "function") {
        onClick(e);
      }
    };

    handleEl.addEventListener("pointerup", (e) => finish(e, false));
    handleEl.addEventListener("pointercancel", (e) => finish(e, true));
  }

  // ---------- 對話窗控制與安全渲染 ----------
  function updateScopeBar() {
    if (!scopeBookBtn || !scopeShelfBtn) return;
    if (currentDeskBook && currentDeskBook.id) {
      const shortTitle = currentDeskBook.title ? `：${currentDeskBook.title.slice(0, 10)}${currentDeskBook.title.length > 10 ? "…" : ""}` : "";
      scopeBookBtn.textContent = `問這一本${shortTitle}`;
      scopeBookBtn.title = currentDeskBook.title ? `問這一本：${currentDeskBook.title}` : "問這一本";
      scopeBookBtn.hidden = false;
    } else {
      scopeBookBtn.hidden = true;
      if (chatScope === "book") chatScope = "shelf";
    }
    scopeBookBtn.classList.toggle("is-active", chatScope === "book");
    scopeShelfBtn.classList.toggle("is-active", chatScope === "shelf");
    scopeBookBtn.setAttribute("aria-pressed", chatScope === "book" ? "true" : "false");
    scopeShelfBtn.setAttribute("aria-pressed", chatScope === "shelf" ? "true" : "false");
  }

  function updatePersonaBtn() {
    if (!personaBtn) return;
    personaBtn.textContent = personaEnabled ? "角色語氣" : "專業語氣";
    personaBtn.title = personaEnabled ? "目前為角色語氣，點擊切換回專業中立語氣" : "目前為專業中立語氣，點擊切回角色語氣";
    personaBtn.classList.toggle("is-active", personaEnabled);
    personaBtn.setAttribute("aria-pressed", personaEnabled ? "true" : "false");
  }

  function openBookmarkRef(ref) {
    if (!ref || !ref.id) return;
    if (typeof window.openBookmarkFromMascot === "function") {
      window.openBookmarkFromMascot(ref.id);
      return;
    }
    // 在 acg.html 或 learn.html 點擊書籤引用 → 跳回主頁並自動開啟該書籤
    window.location.href = `index.html?openBook=${encodeURIComponent(ref.id)}`;
  }

  // 安全渲染 AI 回覆文字：絕不使用 innerHTML，僅把合法 [#N] 轉換成站內書籤按鈕
  // 回覆中實際引用、且對得上 references 的 [#N] 數量
  function countValidCitations(text, references) {
    const refs = new Set((Array.isArray(references) ? references : []).map((r) => Number(r && r.ref)));
    const cited = new Set();
    String(text || "").replace(/\[#(\d{1,2})\]/g, (_, n) => {
      if (refs.has(Number(n))) cited.add(Number(n));
      return _;
    });
    return cited.size;
  }

  function renderAssistantText(container, text, references, allowRefList = true) {
    const refMap = new Map();
    if (Array.isArray(references)) {
      references.forEach((r) => {
        if (r && r.ref && r.id) refMap.set(Number(r.ref), r);
      });
    }
    const citedSet = new Set();
    const str = String(text || "");
    const re = /\[#(\d{1,2})\]/g;
    let lastIndex = 0;
    let match;
    while ((match = re.exec(str)) !== null) {
      if (match.index > lastIndex) {
        container.append(document.createTextNode(str.slice(lastIndex, match.index)));
      }
      const num = Number(match[1]);
      const ref = refMap.get(num);
      if (ref) {
        citedSet.add(num);
        container.append(
          el("button", {
            type: "button",
            class: "wl-mascot-ref-btn",
            title: `開啟書籤：${ref.title || ref.id}`,
            text: `#${num} ${ref.title ? ref.title.slice(0, 14) + (ref.title.length > 14 ? "…" : "") : "書籤"}`,
            onclick: () => openBookmarkRef(ref)
          })
        );
      } else {
        container.append(document.createTextNode(match[0]));
      }
      lastIndex = re.lastIndex;
    }
    if (lastIndex < str.length) {
      container.append(document.createTextNode(str.slice(lastIndex)));
    }
    // 若後端有檢索到相關書籤但回覆未以 [#N] 標記，於訊息下方補上可點擊參考清單（最多 4 筆）
    if (allowRefList && citedSet.size === 0 && Array.isArray(references) && references.length > 0 && references.length <= 5) {
      const bar = el("div", { class: "wl-mascot-refs-list" });
      references.slice(0, 4).forEach((ref) => {
        bar.append(
          el("button", {
            type: "button",
            class: "wl-mascot-ref-btn",
            title: `開啟書籤：${ref.title || ref.id}`,
            text: ref.title ? ref.title.slice(0, 18) + (ref.title.length > 18 ? "…" : "") : "開啟書籤",
            onclick: () => openBookmarkRef(ref)
          })
        );
      });
      container.append(bar);
    }
  }

  function renderMessages() {
    if (!messagesEl) return;
    messagesEl.replaceChildren();
    if (!chatMessages.length) {
      const info = Roster.getMascot(activeMascotId);
      const tips = currentDeskBook
        ? ["這篇的核心重點是什麼？", "用一句話幫我總結這本", "我書架上還有類似收藏嗎？"]
        : ["我書架上有哪些類型的收藏？", "幫我找最近存的技術文章", "推薦幾篇書架裡的學習資源"];
      const box = el("div", { class: "wl-mascot-empty" },
        el("p", { text: info ? `${info.name} 隨時待命：${info.tagline}` : "AI 館員隨時待命" }),
        el("div", { class: "wl-mascot-suggestions" },
          ...tips.map((q) => el("button", {
            type: "button",
            class: "wl-mascot-chip",
            text: q,
            onclick: () => {
              if (inputEl) inputEl.value = q;
              sendChat();
            }
          }))
        )
      );
      messagesEl.append(box);
      return;
    }

    chatMessages.forEach((m) => {
      const cls = m.role === "user" ? "wl-mascot-msg is-user" : (m.isError ? "wl-mascot-msg is-error" : "wl-mascot-msg is-assistant");
      const node = el("div", { class: cls });
      if (m.role === "assistant" && !m.isError) {
        renderAssistantText(node, m.content, m.references, m.refsMatched !== false);
      } else {
        node.textContent = m.content;
      }
      messagesEl.append(node);
    });
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function openChat() {
    if (!rootEl || !panelEl) return;
    if (isMinimized) setMinimized(false);
    chatOpen = true;
    panelEl.hidden = false;
    rootEl.classList.add("is-chat-open");
    syncDeskBook();
    updateScopeBar();
    updatePersonaBtn();
    renderMessages();
    positionChatPanel();
    if (!chatBusy) setState("listening");
    if (inputEl) inputEl.focus({ preventScroll: true });
  }

  function closeChat() {
    chatOpen = false;
    if (panelEl) panelEl.hidden = true;
    if (rootEl) rootEl.classList.remove("is-chat-open");
    if (!chatBusy) setState("idle");
  }

  function toggleChat() {
    if (chatOpen) closeChat();
    else openChat();
  }

  async function sendChat() {
    if (chatBusy || !inputEl) return;
    const msg = String(inputEl.value || "").trim();
    if (!msg) return;
    if (msg.length > 500) {
      showBubble("問題最多 500 字喔，稍微精簡一下吧！", { troubled: true });
      return;
    }

    const useScope = chatScope === "book" && currentDeskBook && currentDeskBook.id ? "book" : "shelf";
    const historyPayload = chatMessages
      .filter((m) => !m.isError && (m.role === "user" || m.role === "assistant"))
      .slice(-10)
      .map((m) => ({ role: m.role, content: m.content }));

    chatMessages.push({ role: "user", content: msg });
    saveSessionChat(chatMessages);
    inputEl.value = "";
    renderMessages();

    chatBusy = true;
    if (sendBtn) sendBtn.disabled = true;
    const info = Roster.getMascot(activeMascotId);
    setState("thinking");
    showBubble(pick(info && info.thinkingLines) || "思考中…", { durationMs: 0, thinking: true });

    try {
      const payload = {
        scope: useScope,
        message: msg,
        history: historyPayload,
        persona: personaEnabled
      };
      if (useScope === "book") payload.bookmarkId = currentDeskBook.id;

      const r = await apiJson("/api/ai/chat", "POST", payload);
      if (r.ok && r.data && r.data.ok && r.data.reply) {
        // 關鍵字沒命中時後端仍會送常用／近期書籤給 AI，所以引用一律保留，[#N] 才點得開
        const refs = useScope === "shelf" && Array.isArray(r.data.references) ? r.data.references : [];
        const matched = Number(r.data.matchedCount) || 0;
        const cited = countValidCitations(r.data.reply, refs);
        chatMessages.push({
          role: "assistant",
          content: r.data.reply,
          references: refs,
          refsMatched: matched > 0
        });
        saveSessionChat(chatMessages);
        renderMessages();

        // 只有書架是空的，或關鍵字沒命中且 AI 也沒引用任何書籤時，才算「找不到」
        const noShelfHit = useScope === "shelf" && (Number(r.data.totalBookmarks) === 0 || (matched === 0 && cited === 0));
        if (noShelfHit) {
          setState("troubled", { autoRevertMs: 3200 });
          showBubble((info && info.notFoundLine) || "書架裡沒有找到相關收藏喔。", { durationMs: 4200, troubled: true });
        } else {
          setState("speaking");
          if (useScope === "shelf" && matched > 0) {
            showBubble(`找到 ${matched} 篇相關書籤！`, { durationMs: 3800 });
          } else if (useScope === "shelf" && cited > 0) {
            showBubble(`從書架挑了 ${cited} 篇給你參考！`, { durationMs: 3800 });
          } else {
            hideBubble();
          }
          revertTimer = setTimeout(() => {
            setState("happy", { autoRevertMs: 1400 });
          }, prefersReducedMotion() ? 600 : 2800);
        }
      } else {
        const errMsg = (r.data && r.data.error) || "AI 館員暫時無法回應，請稍後再試";
        chatMessages.push({ role: "assistant", content: errMsg, isError: true });
        saveSessionChat(chatMessages);
        renderMessages();
        setState("troubled", { autoRevertMs: 3600 });
        showBubble(errMsg, { durationMs: 4600, troubled: true });
      }
    } catch (_) {
      const errMsg = "連不上伺服器，請稍後再試";
      chatMessages.push({ role: "assistant", content: errMsg, isError: true });
      saveSessionChat(chatMessages);
      renderMessages();
      setState("troubled", { autoRevertMs: 3600 });
      showBubble(errMsg, { durationMs: 4600, troubled: true });
    } finally {
      chatBusy = false;
      if (sendBtn) sendBtn.disabled = false;
    }
  }

  // ---------- 縮小／個人隱藏／摸頭彩蛋 ----------
  function setMinimized(flag) {
    isMinimized = !!flag;
    lsSet(LS_MINI, isMinimized ? "1" : "0");
    if (!rootEl) return;
    if (isMinimized) {
      closeChat();
      hideBubble();
      cancelEasterCheck();
      if (currentState === "easter") setState("idle");
      else {
        stopEasterTimers();
        revokeEasterObjectUrl();
      }
    }
    rootEl.classList.toggle("is-minimized", isMinimized);
    if (stageEl) stageEl.hidden = isMinimized;
    if (miniBtn) miniBtn.hidden = !isMinimized;
    clampPositionToViewport();
    if (!isMinimized) {
      scheduleBlink();
      scheduleEasterCheck();
    }
  }

  function scaleLabel() {
    const step = SCALE_STEPS.find((s) => s.value === mascotScale);
    return step ? step.label : "標準";
  }

  function applyScale() {
    if (rootEl) rootEl.style.setProperty("--wl-mascot-scale", String(mascotScale));
  }

  // 依序切換 小 → 標準 → 大 → 特大 → 超大 → 小
  function cycleScale() {
    const i = SCALE_STEPS.findIndex((s) => s.value === mascotScale);
    mascotScale = SCALE_STEPS[(i + 1) % SCALE_STEPS.length].value;
    lsSet(LS_SCALE, String(mascotScale));
    if (rootEl) {
      applyScale();
      clampPositionToViewport();
      if (!isMinimized) showBubble(`大小：${scaleLabel()}`, { durationMs: 1600 });
    }
    syncPersonalMenuItems();
  }

  function patHead() {
    if (!rootEl || chatBusy) return;
    const info = Roster.getMascot(activeMascotId);
    setState("happy", { autoRevertMs: 1800 });
    showBubble(pick(info && info.patLines) || "謝謝你♪", { durationMs: 3200 });
  }

  let hideTimer = 0;
  function setPersonalHidden(flag) {
    isPersonalHidden = !!flag;
    lsSet(LS_HIDDEN, isPersonalHidden ? "1" : "0");
    clearTimeout(hideTimer);
    hideTimer = 0;
    if (isPersonalHidden) {
      // 只有 index.html 有個人選單；acg／learn 沒有，先用泡泡告訴使用者去哪裡叫回來再退場
      if (rootEl && !isMinimized && !findPersonalMenuAnchor()) {
        closeChat();
        setState("idle");
        showBubble("我先退下囉～想再見到我，到首頁右上角個人選單按「顯示 2D 桌寵」就好。", { durationMs: 0 });
        hideTimer = setTimeout(() => {
          hideTimer = 0;
          if (isPersonalHidden) unmount();
        }, 3200);
      } else {
        unmount();
      }
    } else {
      evaluateAndMount();
    }
    syncPersonalMenuItems();
  }

  // ---------- 建立與銷毀 DOM ----------
  function applyMascotTheme() {
    if (!rootEl || !activeMascotId) return;
    Object.keys(Roster.ROSTER).forEach((id) => {
      rootEl.classList.toggle(`is-${id}`, id === activeMascotId);
    });
    const info = Roster.getMascot(activeMascotId);
    if (info) {
      if (tagEl) tagEl.textContent = info.name;
      if (panelTitleEl) panelTitleEl.textContent = info.name;
      if (panelSubEl) {
        const mLabel = activeProviderInfo ? `${activeProviderInfo.label}${activeProviderInfo.model ? "／" + activeProviderInfo.model : ""}` : info.tagline;
        panelSubEl.textContent = mLabel;
      }
      if (stageEl) stageEl.setAttribute("aria-label", `${info.name} AI 館員（點擊展開對話、拖曳移動）`);
    }
    preloadMascotSprites(activeMascotId);
    applySprite(currentState);
    syncMiniAvatar();
    renderMessages();
  }

  function mount() {
    if (rootEl && rootEl.isConnected) {
      applyMascotTheme();
      return;
    }
    // 建立桌寵容器（在 app.js 的 preservedIds 中，SPA 換頁時保留不重建）
    spriteImg = el("img", { class: "wl-mascot-img", alt: "", draggable: "false", hidden: true });
    fallbackAvatarEl = el("div", { class: "wl-mascot-fallback-avatar", "aria-hidden": "true" });
    fallbackNameEl = el("div", { class: "wl-mascot-fallback-name" });
    fallbackMoodEl = el("div", { class: "wl-mascot-fallback-mood" });
    fallbackEl = el("div", { class: "wl-mascot-fallback" }, fallbackAvatarEl, fallbackNameEl, fallbackMoodEl);
    fxEl = el("div", { class: "wl-mascot-fx", "aria-hidden": "true" });
    tagEl = el("span", { class: "wl-mascot-tag" });
    bubbleEl = el("div", { class: "wl-mascot-bubble", role: "status", "aria-live": "polite" });

    const toolbar = el("div", { class: "wl-mascot-toolbar", role: "toolbar", "aria-label": "桌寵控制" },
      el("button", {
        type: "button",
        class: "wl-mascot-tool-btn",
        title: "摸摸頭",
        "aria-label": "摸摸頭",
        onclick: (e) => { e.stopPropagation(); patHead(); }
      }, el("i", { class: "bi bi-heart", "aria-hidden": "true" })),
      el("button", {
        type: "button",
        class: "wl-mascot-tool-btn",
        title: "縮小為頭像膠囊",
        "aria-label": "縮小桌寵",
        onclick: (e) => { e.stopPropagation(); setMinimized(true); }
      }, el("i", { class: "bi bi-dash-lg", "aria-hidden": "true" })),
      el("button", {
        type: "button",
        class: "wl-mascot-tool-btn",
        title: "調整大小（小／標準／大／特大／超大）",
        "aria-label": "調整桌寵大小",
        onclick: (e) => { e.stopPropagation(); cycleScale(); }
      }, el("i", { class: "bi bi-arrows-angle-expand", "aria-hidden": "true" })),
      el("button", {
        type: "button",
        class: "wl-mascot-tool-btn",
        title: "隱藏桌寵（可於首頁個人選單重新開啟）",
        "aria-label": "隱藏桌寵",
        onclick: (e) => { e.stopPropagation(); setPersonalHidden(true); }
      }, el("i", { class: "bi bi-x-lg", "aria-hidden": "true" }))
    );

    const spriteWrap = el("div", { class: "wl-mascot-sprite-wrap" }, spriteImg, fallbackEl, fxEl);
    stageEl = el("div", {
      class: "wl-mascot-stage",
      role: "button",
      tabindex: "0",
      hidden: isMinimized,
      onmouseenter: () => {
        hoverActive = true;
        if (!chatBusy && (currentState === "idle" || currentState === "easter")) setState("listening");
      },
      onmouseleave: () => {
        hoverActive = false;
        if (!chatBusy && !chatOpen && currentState === "listening") setState("idle");
      },
      onkeydown: (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          toggleChat();
        }
      }
    }, bubbleEl, toolbar, spriteWrap, tagEl);

    miniImg = el("img", { class: "wl-mascot-mini-img", alt: "", draggable: "false", hidden: true });
    miniBadge = el("span", { class: "wl-mascot-mini-badge", "aria-hidden": "true" });
    miniBtn = el("button", {
      type: "button",
      class: "wl-mascot-mini",
      hidden: !isMinimized
    }, miniImg, miniBadge);

    // 精簡對話窗
    panelTitleEl = el("h6", { class: "wl-mascot-panel-title" });
    panelSubEl = el("div", { class: "wl-mascot-panel-sub" });
    personaBtn = el("button", {
      type: "button",
      class: "wl-mascot-icon-btn",
      onclick: () => {
        personaEnabled = !personaEnabled;
        lsSet(LS_PERSONA, personaEnabled ? "1" : "0");
        updatePersonaBtn();
      }
    });
    const clearBtn = el("button", {
      type: "button",
      class: "wl-mascot-icon-btn",
      title: "清空本次分頁對話紀錄",
      "aria-label": "清空對話",
      onclick: () => {
        chatMessages = [];
        saveSessionChat(chatMessages);
        renderMessages();
      }
    }, el("i", { class: "bi bi-trash3", "aria-hidden": "true" }));
    const closeBtn = el("button", {
      type: "button",
      class: "wl-mascot-icon-btn",
      title: "收起對話窗",
      "aria-label": "關閉對話窗",
      onclick: () => closeChat()
    }, el("i", { class: "bi bi-x-lg", "aria-hidden": "true" }));

    scopeBookBtn = el("button", {
      type: "button",
      class: "wl-mascot-scope-btn",
      hidden: true,
      onclick: () => {
        chatScope = "book";
        updateScopeBar();
        renderMessages();
      }
    }, "問這一本");
    scopeShelfBtn = el("button", {
      type: "button",
      class: "wl-mascot-scope-btn is-active",
      onclick: () => {
        chatScope = "shelf";
        updateScopeBar();
        renderMessages();
      }
    }, "問整個書架");

    messagesEl = el("div", { class: "wl-mascot-messages", role: "log", "aria-live": "polite" });
    inputEl = el("textarea", {
      class: "wl-mascot-input",
      rows: "1",
      maxlength: "500",
      placeholder: "向 AI 館員提問（Enter 送出）",
      title: "Enter 送出，Shift+Enter 換行",
      "aria-label": "輸入想問 AI 館員的問題",
      oninput: () => {
        if (!chatBusy) setState("listening");
        clearTimeout(typingTimer);
        typingTimer = setTimeout(() => {
          if (!chatBusy && !chatOpen) setState("idle");
        }, 1800);
      },
      onkeydown: (e) => {
        if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          sendChat();
        }
      }
    });
    sendBtn = el("button", {
      type: "button",
      class: "wl-mascot-send-btn",
      text: "送出",
      onclick: () => sendChat()
    });

    panelEl = el("section", {
      class: "wl-mascot-panel",
      "aria-label": "AI 館員助手對話窗",
      hidden: true
    },
      el("div", { class: "wl-mascot-panel-head" },
        el("div", { class: "wl-mascot-panel-id" },
          el("span", { class: "wl-mascot-head-dot", "aria-hidden": "true" }),
          el("div", null, panelTitleEl, panelSubEl)
        ),
        el("div", { class: "wl-mascot-head-actions" }, personaBtn, clearBtn, closeBtn)
      ),
      el("div", { class: "wl-mascot-scope-bar", role: "group", "aria-label": "提問範圍" }, scopeBookBtn, scopeShelfBtn),
      messagesEl,
      el("form", {
        class: "wl-mascot-form",
        onsubmit: (e) => { e.preventDefault(); sendChat(); }
      }, inputEl, sendBtn),
      el("div", { class: "wl-mascot-foot-note" },
        el("span", { text: "唯讀模式・紀錄僅留本次分頁" }),
        el("span", { text: "AI 回覆僅供參考" })
      )
    );

    rootEl = el("div", {
      id: "aiMascotRoot",
      class: "wl-mascot-root state-idle" + (isMinimized ? " is-minimized" : "")
    }, stageEl, miniBtn, panelEl);

    document.body.append(rootEl);
    applyScale();

    bindDrag(stageEl, () => toggleChat());
    bindDrag(miniBtn, () => setMinimized(false));

    applyMascotTheme();
    syncDeskBook();
    updatePersonaBtn();
    clampPositionToViewport();
    scheduleBlink();
    scheduleEasterCheck();

    if (!isMinimized) {
      const info = Roster.getMascot(activeMascotId);
      if (info) showBubble(pick(info.greetings), { durationMs: 4200 });
    }
  }

  function unmount() {
    cancelEasterCheck();
    stopEasterTimers();
    clearTransientTimers();
    revokeEasterObjectUrl();
    easterBubbleActive = false;
    // 重新掛載時 DOM 寫死 state-idle，內部狀態要一致，否則眨眼與彩蛋排程會卡住
    currentState = "idle";
    clearTimeout(blinkTimer);
    blinkTimer = 0;
    clearTimeout(bubbleTimer);
    bubbleTimer = 0;
    chatOpen = false;
    if (rootEl && rootEl.parentNode) rootEl.parentNode.removeChild(rootEl);
    rootEl = stageEl = spriteImg = fallbackEl = fallbackAvatarEl = fallbackNameEl = fallbackMoodEl = null;
    tagEl = fxEl = bubbleEl = miniBtn = miniImg = miniBadge = panelEl = null;
    panelTitleEl = panelSubEl = personaBtn = scopeBookBtn = scopeShelfBtn = messagesEl = inputEl = sendBtn = null;
  }

  // ---------- 個人選單整合（站長整站開關＋個人顯示／隱藏） ----------
  async function toggleSiteEnabled() {
    if (!siteConfig.isOwner || siteConfig.envForcedOff) return;
    const next = !siteConfig.enabled;
    const r = await apiJson("/api/mascot/config", "POST", { enabled: next });
    if (r.ok && r.data && r.data.ok) {
      siteConfig = {
        enabled: !!r.data.enabled,
        isOwner: !!r.data.isOwner,
        envForcedOff: !!r.data.envForcedOff
      };
      if (typeof window.showToast === "function") {
        window.showToast(siteConfig.enabled ? "已開啟整站 2D 桌寵" : "已關閉整站 2D 桌寵", "bi-emoji-smile text-primary");
      }
      await evaluateAndMount();
      syncPersonalMenuItems();
    } else if (typeof window.showToast === "function") {
      window.showToast((r.data && r.data.error) || "變更失敗", "bi-exclamation-triangle text-warning");
    }
  }

  function findPersonalMenuAnchor() {
    return document.querySelector('.dropdown-menu [data-on-click="openAiSettings"]');
  }

  function syncPersonalMenuItems() {
    const aiBtn = findPersonalMenuAnchor();
    if (!aiBtn || !aiBtn.parentElement || !aiBtn.parentElement.parentElement) return;
    const menu = aiBtn.parentElement.parentElement;
    // 先清掉上次動態注入的項目，避免 SPA 換頁或重整狀態時重複
    menu.querySelectorAll(".wl-mascot-menu-item").forEach((n) => n.remove());

    const anchorLi = aiBtn.parentElement;
    let insertAfter = anchorLi;

    // 1. 個人顯示／隱藏桌寵（僅於整站開啟且具備可用 AI 角色時顯示）
    if (siteConfig.enabled && activeMascotId) {
      const li = el("li", { class: "wl-mascot-menu-item" },
        el("a", {
          class: "dropdown-item d-flex align-items-center gap-2",
          href: "#",
          onclick: (e) => {
            e.preventDefault();
            setPersonalHidden(!isPersonalHidden);
          }
        },
          el("i", { class: isPersonalHidden ? "bi bi-emoji-smile" : "bi bi-eye-slash", "aria-hidden": "true" }),
          isPersonalHidden ? "顯示 2D 桌寵" : "隱藏 2D 桌寵"
        )
      );
      insertAfter.insertAdjacentElement("afterend", li);
      insertAfter = li;
      // 桌寵大小（點一下換下一級；顯示中才出現）
      if (!isPersonalHidden) {
        const sizeLi = el("li", { class: "wl-mascot-menu-item" },
          el("a", {
            class: "dropdown-item d-flex align-items-center gap-2",
            href: "#",
            onclick: (e) => {
              e.preventDefault();
              e.stopPropagation();
              cycleScale();
            }
          },
            el("i", { class: "bi bi-arrows-angle-expand", "aria-hidden": "true" }),
            `桌寵大小：${scaleLabel()}`
          )
        );
        insertAfter.insertAdjacentElement("afterend", sizeLi);
        insertAfter = sizeLi;
      }
    }

    // 2. 站長整站 2D 桌寵開關（Render／Docker 8095／本機 8090 通用）
    if (siteConfig.isOwner) {
      const label = siteConfig.envForcedOff
        ? "整站 2D 桌寵（已由環境變數關閉）"
        : `整站 2D 桌寵：${siteConfig.enabled ? "開啟" : "關閉"}`;
      const btn = el("a", {
        class: "dropdown-item d-flex align-items-center gap-2" + (siteConfig.envForcedOff ? " disabled text-muted" : ""),
        href: "#",
        "aria-disabled": siteConfig.envForcedOff ? "true" : "false",
        onclick: (e) => {
          e.preventDefault();
          if (!siteConfig.envForcedOff) toggleSiteEnabled();
        }
      },
        el("i", { class: siteConfig.enabled ? "bi bi-toggle-on text-success" : "bi bi-toggle-off text-secondary", "aria-hidden": "true" }),
        label
      );
      const li = el("li", { class: "wl-mascot-menu-item" }, btn);
      insertAfter.insertAdjacentElement("afterend", li);
    }
  }

  // ---------- 資格判定與啟動流程 ----------
  async function evaluateAndMount() {
    try {
      const cfgRes = await apiJson("/api/mascot/config", "GET");
      if (cfgRes.ok && cfgRes.data && cfgRes.data.ok) {
        siteConfig = {
          enabled: !!cfgRes.data.enabled,
          isOwner: !!cfgRes.data.isOwner,
          envForcedOff: !!cfgRes.data.envForcedOff
        };
      } else {
        siteConfig = { enabled: false, isOwner: false, envForcedOff: false };
      }
    } catch (_) {
      siteConfig = { enabled: false, isOwner: false, envForcedOff: false };
    }

    // 站長整站關閉 → 零 DOM、零圖片請求（仍更新站長選單開關）
    if (!siteConfig.enabled) {
      activeMascotId = null;
      activeProviderInfo = null;
      unmount();
      syncPersonalMenuItems();
      return;
    }

    // 沒有登入 token 直接結束（不發多餘請求、不掛載 DOM）
    if (!getAuthToken()) {
      activeMascotId = null;
      activeProviderInfo = null;
      unmount();
      syncPersonalMenuItems();
      return;
    }

    try {
      const stRes = await apiJson("/api/ai/status", "GET");
      aiStatus = stRes.ok && stRes.data && stRes.data.ok ? stRes.data : null;
    } catch (_) {
      aiStatus = null;
    }

    if (!aiStatus || aiStatus.loginRequired || !aiStatus.enabled) {
      activeMascotId = null;
      activeProviderInfo = null;
      unmount();
      syncPersonalMenuItems();
      return;
    }

    const pref = aiStatus.prefs || {};
    const providerObj = Array.isArray(aiStatus.providers)
      ? aiStatus.providers.find((p) => p.id === pref.provider)
      : null;
    const isUsable = !!(providerObj && providerObj.hasKey && !providerObj.keyBroken);
    const resolvedId = isUsable
      ? (pref.mascotId || Roster.resolveMascotId(providerObj.id, providerObj.model))
      : null;

    if (!resolvedId || !Roster.getMascot(resolvedId)) {
      activeMascotId = null;
      activeProviderInfo = null;
      unmount();
      syncPersonalMenuItems();
      return;
    }

    const switched = activeMascotId && activeMascotId !== resolvedId;
    activeMascotId = resolvedId;
    activeProviderInfo = {
      provider: providerObj.id,
      label: providerObj.label || providerObj.id,
      model: providerObj.model || ""
    };

    syncPersonalMenuItems();
    if (isPersonalHidden) {
      unmount();
      return;
    }

    mount();
    if (switched) {
      easterCooldownUntil = 0;
      const info = Roster.getMascot(activeMascotId);
      setState("happy", { autoRevertMs: 1600 });
      if (info) showBubble(`已切換為 ${info.name}！`, { durationMs: 3200 });
    }
  }

  // ---------- 跨模組事件連動 ----------
  window.addEventListener("weblibrary:ai-updated", () => {
    evaluateAndMount();
  });

  window.addEventListener("weblibrary:desk-book-changed", (e) => {
    syncDeskBook(e && e.detail);
  });

  window.addEventListener("weblibrary:ai-activity", (e) => {
    if (!rootEl || isMinimized || chatBusy) return;
    const d = (e && e.detail) || {};
    if (d.state === "thinking") {
      setState("thinking");
      showBubble(d.message || "正在為這篇產生 AI 摘要…", { durationMs: 0, thinking: true });
    } else if (d.state === "happy") {
      setState("happy", { autoRevertMs: 2400 });
      showBubble(d.message || "AI 摘要完成囉！", { durationMs: 3800 });
    } else if (d.state === "troubled") {
      setState("troubled", { autoRevertMs: 2800 });
      showBubble(d.message || "AI 摘要失敗了…", { durationMs: 4200, troubled: true });
    }
  });

  window.addEventListener("resize", () => {
    clampPositionToViewport();
    if (chatOpen) positionChatPanel();
  });

  // 用 window 捕獲階段搶在 app.js 的 Esc（收閱覽檯）之前；焦點在對話窗裡時只收對話窗
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !chatOpen) return;
    const focusInChat = panelEl && panelEl.contains(document.activeElement);
    closeChat();
    if (focusInChat) {
      e.stopPropagation();
      if (stageEl && !stageEl.hidden) stageEl.focus({ preventScroll: true });
    }
  }, true);

  document.addEventListener("visibilitychange", () => {
    if (!rootEl) return;
    if (document.hidden) {
      cancelEasterCheck();
      if (currentState === "easter") setState("idle");
    } else if (!isMinimized && currentState === "idle") {
      scheduleEasterCheck();
    }
  });

  if (reducedMotionMq && reducedMotionMq.addEventListener) {
    reducedMotionMq.addEventListener("change", () => {
      if (prefersReducedMotion()) {
        clearTimeout(blinkTimer);
        blinkTimer = 0;
        clearInterval(speakTimer);
        speakTimer = 0;
        cancelEasterCheck();
        if (currentState === "easter") setState("idle");
      } else {
        scheduleBlink();
        scheduleEasterCheck();
      }
    });
  }

  function onPageChanged() {
    syncPersonalMenuItems();
    syncDeskBook();
    clampPositionToViewport();
  }

  window.AiMascot = {
    refresh: evaluateAndMount,
    onPageChanged,
    setVisible: (v) => setPersonalHidden(!v),
    openChat,
    closeChat,
    toggleSiteEnabled,
    triggerEasterEgg: () => playEasterEgg({ force: true })
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => evaluateAndMount());
  } else {
    evaluateAndMount();
  }
})();
