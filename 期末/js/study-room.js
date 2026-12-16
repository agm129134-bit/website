// ================================================================
// study-room.js — 階段 1 B5「自習室模式」：番茄鐘＋白噪音
// ----------------------------------------------------------------
// 番茄鐘：專注 → 短休息 → 專注 … 每 N 輪換一次長休息。時長來自設定 studyPref：
//   登入者存在帳號（POST /api/user/profile { studyPref }，改設定 600ms 防抖後才送）；訪客存 sessionStorage。
// 計時方式：記「結束時間戳 endAt」，每次畫面更新用 endAt - 現在 算剩餘時間。
//   所以分頁切到背景（瀏覽器會放慢計時器）、SPA 換頁都不會跑掉；倒數狀態也存 sessionStorage，重新整理後可接著倒數。
// 白噪音：用 Web Audio 即時產生白／粉紅／棕噪音（不放任何音檔），淡入淡出；
//   與音樂庫互斥——開白噪音會暫停音樂，音樂開始播放時白噪音自動停。
// 動態島：自習室縮小後，動態島旁邊出現「🍅 18:42」計時膠囊，點了回到自習室。
// 對外介面：window.StudyRoom = { open(), close() }
// ================================================================
(function () {
  "use strict";

  const MODAL_ID = "studyRoomModal";
  const PREF_KEY = "web_library_study_pref";   // 訪客的設定
  const STATE_KEY = "web_library_study_state"; // 正在倒數的狀態（本分頁）
  const DEFAULT_PREF = { focusMin: 25, shortMin: 5, longMin: 15, longEvery: 4, noise: "off", volume: 40 };
  // 每個欄位的合法範圍（與後端 A6 的驗證一致）
  const LIMITS = { focusMin: [5, 90], shortMin: [1, 30], longMin: [5, 60], longEvery: [2, 8], volume: [0, 100] };
  const NOISES = ["off", "white", "pink", "brown"];
  const NOISE_LABEL = { off: "關閉", white: "白噪音", pink: "粉紅噪音", brown: "棕噪音" };
  const PHASE_LABEL = { focus: "專注", short: "短休息", long: "長休息" };

  // ---------------- 設定 ----------------
  function readUser() {
    try { return JSON.parse(sessionStorage.getItem("currentUser") || "null"); } catch (e) { return null; }
  }
  /** 清理設定：缺的補預設、超出範圍夾回範圍內、雜訊種類不認得就關閉 */
  function cleanPref(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    const out = { ...DEFAULT_PREF };
    Object.keys(LIMITS).forEach((k) => {
      const n = Math.round(Number(src[k]));
      if (Number.isFinite(n)) out[k] = Math.min(LIMITS[k][1], Math.max(LIMITS[k][0], n));
    });
    if (NOISES.includes(src.noise)) out.noise = src.noise;
    return out;
  }
  function getPref() {
    const u = readUser();
    if (u && u.token) return cleanPref(u.studyPref);
    try { return cleanPref(JSON.parse(sessionStorage.getItem(PREF_KEY) || "null")); } catch (e) { return cleanPref(null); }
  }
  let saveTimer = 0;
  function setPref(pref) {
    const clean = cleanPref(pref);
    const u = readUser();
    try {
      if (u && u.token) {
        u.studyPref = clean;
        sessionStorage.setItem("currentUser", JSON.stringify(u));
      } else {
        sessionStorage.setItem(PREF_KEY, JSON.stringify(clean));
      }
    } catch (e) { }
    // 登入者：防抖 600ms 再存到伺服器（拖滑桿時不會每一格都送）
    if (u && u.token) {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        fetch("/api/user/profile", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ studyPref: clean }),
        }).catch(() => { });
      }, 600);
    }
    return clean;
  }

  // ---------------- 計時狀態 ----------------
  // { phase, round(第幾輪專注), running, endAt(毫秒，running 時有), remainMs(暫停時剩多少) }
  let timer = loadState();
  function freshState() {
    // started：這個階段是否按過開始（還沒開始時改設定，剩餘時間會跟著新時長）
    return { phase: "focus", round: 1, running: false, started: false, endAt: 0, remainMs: getPref().focusMin * 60000 };
  }
  function loadState() {
    try {
      const s = JSON.parse(sessionStorage.getItem(STATE_KEY) || "null");
      if (s && PHASE_LABEL[s.phase]) return s;
    } catch (e) { }
    return null;
  }
  function saveState() {
    try {
      if (timer) sessionStorage.setItem(STATE_KEY, JSON.stringify(timer));
      else sessionStorage.removeItem(STATE_KEY);
    } catch (e) { }
  }
  function phaseMs(phase) {
    const p = getPref();
    return (phase === "focus" ? p.focusMin : phase === "short" ? p.shortMin : p.longMin) * 60000;
  }
  function remaining() {
    if (!timer) return 0;
    return timer.running ? Math.max(0, timer.endAt - Date.now()) : timer.remainMs;
  }
  function fmt(ms) {
    const s = Math.ceil(ms / 1000);
    return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  }

  function start() {
    if (!timer) timer = freshState();
    if (timer.running) return;
    timer.running = true;
    timer.started = true;
    timer.endAt = Date.now() + timer.remainMs;
    saveState();
    ensureTicking();
    if (getPref().noise !== "off") Noise.play(getPref().noise, getPref().volume);
    render();
  }
  function pause() {
    if (!timer || !timer.running) return;
    timer.remainMs = remaining();
    timer.running = false;
    saveState();
    Noise.stop();
    render();
  }
  function reset() {
    timer = freshState();
    saveState();
    Noise.stop();
    render();
  }
  /** 進入下一個階段：專注結束 → 休息（每 longEvery 輪換長休息）；休息結束 → 下一輪專注 */
  function advance(auto) {
    if (!timer) timer = freshState();
    const p = getPref();
    let next;
    if (timer.phase === "focus") {
      next = timer.round % p.longEvery === 0 ? "long" : "short";
    } else {
      next = "focus";
      timer.round += 1;
    }
    timer.phase = next;
    timer.started = !!timer.running;
    timer.remainMs = phaseMs(next);
    if (timer.running) timer.endAt = Date.now() + timer.remainMs;
    saveState();
    if (auto) {
      chime();
      const msg = next === "focus" ? `休息結束，開始第 ${timer.round} 輪專注` : `專注完成！${PHASE_LABEL[next]} ${Math.round(timer.remainMs / 60000)} 分鐘`;
      if (typeof showToast === "function") showToast(`🍅 ${msg}`, "bi-hourglass-split text-warning");
    }
    render();
  }

  // 每 250ms 檢查一次：時間到就換階段，並更新畫面上的數字
  let tickId = 0;
  function ensureTicking() {
    if (tickId) return;
    tickId = setInterval(() => {
      if (!timer || !timer.running) { clearInterval(tickId); tickId = 0; renderTime(); return; }
      if (remaining() <= 0) advance(true);
      renderTime();
    }, 250);
  }

  // ---------------- 提示音（Web Audio，兩聲短音） ----------------
  let ctx = null;
  function audioCtx() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }
  function chime() {
    const ac = audioCtx();
    if (!ac) return;
    [0, 0.25].forEach((delay, i) => {
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = "sine";
      osc.frequency.value = i ? 1046.5 : 784; // G5 → C6
      const t = ac.currentTime + delay;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
      osc.connect(g).connect(ac.destination);
      osc.start(t);
      osc.stop(t + 0.65);
    });
  }

  // ---------------- 白噪音（Web Audio 即時產生） ----------------
  const Noise = (function () {
    let src = null;
    let gain = null;
    let kind = "off";

    /**
     * 產生 4 秒的噪音波形，之後循環播放
     *  白噪音：每個取樣都是獨立亂數（各頻率能量一樣，聽起來像「沙沙」聲）
     *  粉紅噪音：Paul Kellet 濾波法，低頻比較多（像下雨）
     *  棕噪音：亂數累加（隨機漫步），低頻更多（像遠方的海浪、低沉的風）
     */
    function makeBuffer(ac, type) {
      const len = ac.sampleRate * 4;
      const buf = ac.createBuffer(1, len, ac.sampleRate);
      const d = buf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        if (type === "white") d[i] = w * 0.5;
        else if (type === "pink") {
          b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
          b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856;
          b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
          d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
          b6 = w * 0.115926;
        } else {
          last = (last + 0.02 * w) / 1.02;
          d[i] = last * 3.5;
        }
      }
      // 頭尾 50ms 淡入淡出，循環接縫才不會「啪」一聲
      const fade = Math.floor(ac.sampleRate * 0.05);
      for (let i = 0; i < fade; i++) { d[i] *= i / fade; d[len - 1 - i] *= i / fade; }
      return buf;
    }

    function play(type, volume) {
      if (!NOISES.includes(type) || type === "off") { stop(); return; }
      const ac = audioCtx();
      if (!ac) return;
      if (src && kind === type) { setVolume(volume); return; }
      stop(true);
      pauseMusic(); // 與音樂庫互斥
      kind = type;
      src = ac.createBufferSource();
      src.buffer = makeBuffer(ac, type);
      src.loop = true;
      gain = ac.createGain();
      gain.gain.setValueAtTime(0.0001, ac.currentTime);
      gain.gain.linearRampToValueAtTime(Math.max(0.0001, volume / 100), ac.currentTime + 1.2); // 1.2 秒淡入
      src.connect(gain).connect(ac.destination);
      src.start();
      render();
    }
    function setVolume(volume) {
      if (!gain || !ctx) return;
      gain.gain.setTargetAtTime(Math.max(0.0001, volume / 100), ctx.currentTime, 0.1);
    }
    function stop(immediate) {
      if (!src) { kind = "off"; return; }
      const s = src, g = gain;
      src = null; gain = null; kind = "off";
      try {
        if (immediate || !ctx) { s.stop(); return; }
        g.gain.cancelScheduledValues(ctx.currentTime);
        g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.25); // 約 1 秒淡出
        s.stop(ctx.currentTime + 1.2);
      } catch (e) { }
      render();
    }
    return { play, stop, setVolume, playing: () => !!src, kind: () => kind };
  })();

  /** 暫停音樂庫（沿用 app.js 的動態島狀態，暫停鍵圖示會變回「播放」） */
  function pauseMusic() {
    try {
      if (typeof islandMusicState !== "undefined" && islandMusicState.isPlaying) {
        if (typeof islandAudio !== "undefined" && islandAudio) islandAudio.pause();
        islandMusicState.isPlaying = false;
        if (typeof window.updateIslandUI === "function") window.updateIslandUI();
      }
    } catch (e) { }
  }
  // 音樂開始播放 → 白噪音停。
  // 音樂庫的 islandAudio 是 new Audio() 建立、沒有放進頁面的元素，它的事件不會傳到 document，
  // 所以直接掛在 islandAudio 本身（app.js 只建立一次、不會被換掉）。
  if (typeof islandAudio !== "undefined" && islandAudio && !islandAudio._studyRoomBound) {
    islandAudio._studyRoomBound = true;
    islandAudio.addEventListener("play", () => {
      if (!Noise.playing()) return;
      Noise.stop();
      if (typeof showToast === "function") showToast("音樂開始播放，白噪音已暫停", "bi-music-note-beamed text-info");
    });
  }

  // ---------------- 畫面：自習室全螢幕視窗 ----------------
  function ensureModal() {
    let modal = document.getElementById(MODAL_ID);
    if (modal) return modal;
    modal = document.createElement("div");
    modal.className = "modal fade study-room-modal";
    modal.id = MODAL_ID;
    modal.tabIndex = -1;
    modal.setAttribute("aria-labelledby", "studyRoomTitle");
    const p = getPref();
    const num = (k, label, unit) => `
      <label class="study-field"><span>${label}</span>
        <input type="number" inputmode="numeric" data-pref="${k}" min="${LIMITS[k][0]}" max="${LIMITS[k][1]}" value="${p[k]}"> <span class="study-unit">${unit}</span>
      </label>`;
    modal.innerHTML = `
      <div class="modal-dialog modal-fullscreen">
        <div class="modal-content">
          <div class="study-top">
            <h2 class="study-heading" id="studyRoomTitle"><i class="bi bi-hourglass-split" aria-hidden="true"></i> 自習室</h2>
            <button type="button" class="btn btn-sm study-minimize" data-study="minimize"><i class="bi bi-arrows-angle-contract" aria-hidden="true"></i> 縮小到動態島</button>
            <button type="button" class="btn-close study-close" data-bs-dismiss="modal" aria-label="關閉自習室"></button>
          </div>
          <div class="study-main">
            <div class="study-lamp" aria-hidden="true"></div>
            <p class="study-phase" data-study-phase></p>
            <div class="study-time" data-study-time role="timer" aria-live="off"></div>
            <p class="study-round" data-study-round></p>
            <div class="study-controls">
              <button type="button" class="btn study-primary" data-study="toggle"></button>
              <button type="button" class="btn study-ghost" data-study="skip"><i class="bi bi-skip-forward" aria-hidden="true"></i> 跳過</button>
              <button type="button" class="btn study-ghost" data-study="reset"><i class="bi bi-arrow-counterclockwise" aria-hidden="true"></i> 重設</button>
            </div>
            <p class="visually-hidden" aria-live="polite" data-study-announce></p>
          </div>
          <details class="study-settings">
            <summary><i class="bi bi-sliders" aria-hidden="true"></i> 設定</summary>
            <div class="study-settings-grid">
              ${num("focusMin", "專注", "分鐘")}
              ${num("shortMin", "短休息", "分鐘")}
              ${num("longMin", "長休息", "分鐘")}
              ${num("longEvery", "長休息間隔", "輪")}
              <label class="study-field"><span>白噪音</span>
                <select data-pref="noise">${NOISES.map((n) => `<option value="${n}">${NOISE_LABEL[n]}</option>`).join("")}</select>
              </label>
              <label class="study-field study-field-wide"><span>音量</span>
                <input type="range" min="0" max="100" step="1" data-pref="volume" value="${p.volume}" aria-label="白噪音音量">
              </label>
            </div>
            <p class="study-note">白噪音由瀏覽器即時產生，不會下載音檔；播放時會暫停音樂庫。</p>
          </details>
        </div>
      </div>`;
    document.body.appendChild(modal);
    modal.querySelector('select[data-pref="noise"]').value = p.noise;

    modal.addEventListener("click", (e) => {
      const b = e.target.closest("[data-study]");
      if (!b) return;
      const act = b.dataset.study;
      if (act === "toggle") (timer && timer.running ? pause : start)();
      else if (act === "skip") { advance(false); announce(`已跳到${PHASE_LABEL[timer.phase]}`); }
      else if (act === "reset") { reset(); announce("已重設番茄鐘"); }
      else if (act === "minimize") minimize();
    });
    // 設定變更：數字欄在離開欄位（change）時套用；音量拖動時即時生效
    modal.addEventListener("change", onPrefInput);
    modal.addEventListener("input", (e) => { if (e.target.matches('[data-pref="volume"]')) onPrefInput(e); });
    // 開啟動畫結束後才算「開著」，這時把動態島旁的計時膠囊收起來（自習室裡已經有大字倒數）
    modal.addEventListener("shown.bs.modal", renderPill);
    modal.addEventListener("hidden.bs.modal", () => {
      // 關閉＝縮小：還在倒數就交給動態島膠囊顯示；沒在倒數就把白噪音也停掉
      if (!(timer && timer.running)) Noise.stop();
      renderPill();
    });
    return modal;
  }

  function onPrefInput(e) {
    const el = e.target.closest("[data-pref]");
    if (!el) return;
    const p = getPref();
    const k = el.dataset.pref;
    p[k] = k === "noise" ? el.value : Number(el.value);
    const clean = setPref(p);
    if (k !== "noise") el.value = clean[k]; // 夾回合法範圍後顯示真正的值
    // 時長改了且目前沒在倒數：剩餘時間跟著新設定
    if (timer && !timer.running && ["focusMin", "shortMin", "longMin"].includes(k) && !timer.started) {
      timer.remainMs = phaseMs(timer.phase);
    }
    if (k === "noise") {
      if (clean.noise === "off") Noise.stop();
      else if (timer && timer.running) Noise.play(clean.noise, clean.volume);
    }
    if (k === "volume") Noise.setVolume(clean.volume);
    saveState();
    render();
  }

  function announce(text) {
    const n = document.querySelector(`#${MODAL_ID} [data-study-announce]`);
    if (n) n.textContent = text;
  }

  function renderTime() {
    const ms = remaining();
    document.querySelectorAll("[data-study-time]").forEach((n) => { n.textContent = fmt(ms); });
    const pill = document.getElementById("studyIslandPill");
    if (pill) pill.querySelector(".study-pill-time").textContent = fmt(ms);
    // 分頁標題也顯示倒數，切到別的分頁時看得到
    if (timer && timer.running) {
      if (!document.title.startsWith("🍅")) document.documentElement.dataset.studyBaseTitle = document.title;
      document.title = `🍅 ${fmt(ms)} · ${document.documentElement.dataset.studyBaseTitle || ""}`;
    } else if (document.title.startsWith("🍅") && document.documentElement.dataset.studyBaseTitle) {
      document.title = document.documentElement.dataset.studyBaseTitle;
    }
  }

  function render() {
    const modal = document.getElementById(MODAL_ID);
    const t = timer || freshState();
    if (modal) {
      modal.dataset.phase = t.phase;
      modal.querySelector("[data-study-phase]").textContent = PHASE_LABEL[t.phase];
      modal.querySelector("[data-study-round]").textContent = `第 ${t.round} 輪 · 每 ${getPref().longEvery} 輪一次長休息`;
      const toggle = modal.querySelector('[data-study="toggle"]');
      toggle.innerHTML = t.running
        ? '<i class="bi bi-pause-fill" aria-hidden="true"></i> 暫停'
        : `<i class="bi bi-play-fill" aria-hidden="true"></i> ${t.started ? "繼續" : "開始"}`;
    }
    renderTime();
    renderPill();
  }

  // ---------------- 動態島旁的計時膠囊 ----------------
  function renderPill() {
    const container = document.getElementById("dynamicIslandContainer");
    const modal = document.getElementById(MODAL_ID);
    const roomOpen = modal && modal.classList.contains("show");
    const show = !!(timer && timer.running) && !roomOpen;
    let pill = document.getElementById("studyIslandPill");
    if (!show) { if (pill) pill.remove(); return; }
    if (!container) return;
    if (!pill) {
      pill = document.createElement("button");
      pill.type = "button";
      pill.id = "studyIslandPill";
      pill.className = "study-island-pill";
      pill.innerHTML = '<span aria-hidden="true">🍅</span><span class="study-pill-time"></span>';
      pill.addEventListener("click", open);
      container.appendChild(pill);
    }
    pill.dataset.phase = timer.phase;
    pill.setAttribute("aria-label", `自習室：${PHASE_LABEL[timer.phase]}剩 ${fmt(remaining())}，點一下回到自習室`);
    pill.querySelector(".study-pill-time").textContent = fmt(remaining());
  }

  function open() {
    const modal = ensureModal();
    if (!timer) { timer = freshState(); saveState(); }
    render();
    bootstrap.Modal.getOrCreateInstance(modal).show();
    renderPill();
  }
  function minimize() {
    const modal = document.getElementById(MODAL_ID);
    if (modal) bootstrap.Modal.getOrCreateInstance(modal).hide();
  }

  window.StudyRoom = { open, close: minimize, _noise: Noise };
  if (window.WLActions) {
    window.WLActions.register({
      openStudyRoom: open
    });
  }

  // 重新整理後：倒數中的狀態接著跑（時間是用 endAt 算的，所以不會少算）
  if (timer && timer.running) {
    if (remaining() <= 0) {
      // 關掉分頁期間時間已經到了：停在下一階段開頭，等使用者按開始（不自動補播提示音）
      timer.running = false;
      advance(false);
    } else {
      ensureTicking();
    }
  }
  const boot = () => render();
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
