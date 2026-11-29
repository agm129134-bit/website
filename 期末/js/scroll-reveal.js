// ==================== 捲動進場動畫共用模組（GSAP ScrollTrigger，雙向）====================
// 往下捲進入畫面：從下方淡入上滑；往上捲回來：從上方淡入下滑；離開畫面就重設成隱藏，下次進入再播。
// index.html（收藏列表）與 acg.html（功能卡、觀看紀錄、放送表、遊戲專區）共用。
// 只用 JS 把元素設成透明（不寫在 CSS），所以 GSAP 沒載入或使用者開了「減少動態效果」時內容照常顯示。
// 對外介面：window.ScrollReveal = { ready, enabled, batch, group, rescue, inView, prune, verify }
(function () {
  const Y = 24;
  let loading = null;
  const groups = {}; // group 名稱 -> 上一次建立的觸發器陣列，重新渲染時先清掉

  const reducedMotion = () =>
    !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  // 可以做動畫嗎？缺 ScrollTrigger 時從本地補載（無縫換頁進來時新頁面的 <script> 不會執行）
  function ready() {
    if (typeof gsap === "undefined" || reducedMotion()) return Promise.resolve(false);
    if (typeof ScrollTrigger !== "undefined") {
      gsap.registerPlugin(ScrollTrigger);
      return Promise.resolve(true);
    }
    if (!loading) {
      loading = new Promise((resolve) => {
        const s = document.createElement("script");
        s.src = "js/vendor/ScrollTrigger.min.js";
        s.onload = () => {
          const ok = typeof ScrollTrigger !== "undefined";
          if (ok) gsap.registerPlugin(ScrollTrigger);
          resolve(ok);
        };
        s.onerror = () => { loading = null; resolve(false); };
        document.head.appendChild(s);
      });
    }
    return loading;
  }
  // 保險：極少數情況下（捲動中剛好遇到全域 refresh）觸發位置會整批偏掉一個捲動距離，
  // 卡片就會在畫面內被藏起來。每次全域 refresh 後抽查以視窗捲動的觸發器，偏差太大就個別重算
  // （個別重算走的是建立時的路徑，位置一直是對的）。
  const managed = new Set();
  let verifyBound = false;
  function verify() {
    managed.forEach((st) => {
      if (!st.trigger || !st.trigger.isConnected || !st.enabled) { managed.delete(st); return; }
      if (st.scroller !== window) return;
      const expected = st.trigger.getBoundingClientRect().top + window.scrollY - (window.innerHeight - 40);
      if (Math.abs(st.start - expected) > 60) st.refresh();
    });
  }
  function bindVerify() {
    if (verifyBound || typeof ScrollTrigger === "undefined") return;
    verifyBound = true;
    ScrollTrigger.addEventListener("refresh", verify);
  }

  const enabled = () => typeof gsap !== "undefined" && typeof ScrollTrigger !== "undefined" && !reducedMotion();

  function inView(el, scroller) {
    const r = el.getBoundingClientRect();
    const box = scroller ? scroller.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
    return r.bottom > box.top && r.top < box.bottom;
  }

  // dir = 1 從下方進場，-1 從上方進場；結束 clearProps，不和元素原本的 CSS transform 衝突
  function playIn(els, dir) {
    els = els.filter((el) => !el._srSkip || (el._srSkip = false));
    if (!els.length) return;
    gsap.fromTo(els, { opacity: 0, y: Y * dir }, {
      opacity: 1, y: 0, duration: 0.6, ease: "power2.out",
      stagger: Math.min(0.08, 0.4 / els.length), overwrite: true, clearProps: "transform,opacity"
    });
  }
  // 離開畫面時重設；同時取消「略過下一次進場」標記，否則往回捲時那次進場會被吃掉
  function hide(els, dir) {
    els.forEach((el) => { el._srSkip = false; });
    gsap.set(els, { opacity: 0, y: Y * dir, overwrite: true });
  }

  // 一組元素掛上雙向進場；回傳建立的觸發器陣列。
  // scroller 省略 = 整個視窗。hideAll=false：已在畫面內的直接顯示、不重播，只藏畫面外的（重新渲染時用）
  function batch(els, { scroller, hideAll = true } = {}) {
    if (!els.length || !enabled()) return [];
    bindVerify();
    // 先一次讀完位置再一次寫入樣式，避免上百張卡片時反覆強制排版
    const visible = hideAll ? [] : els.map((el) => inView(el, scroller));
    const toHide = [];
    els.forEach((el, i) => {
      el._srBound = true;
      if (hideAll || !visible[i]) toHide.push(el);
      else el._srSkip = true; // 建立觸發器時會立刻觸發 onEnter，略過這一次
    });
    if (toHide.length) hide(toHide, 1);
    return els.map((el) => {
      const st = ScrollTrigger.create({
        trigger: el,
        scroller,
        // 進出場線離畫面上下緣 40px：只露出一小截時才重設，避免明顯「消失」
        start: "top bottom-=40",
        end: "bottom top+=40",
        onToggle: (self) => toggle(el, self)
      });
      managed.add(st);
      return st;
    });
  }

  // 不用 ScrollTrigger.batch：它會把同一段時間的 onEnter / onLeave 分類排隊再分批執行，
  // 大跳躍捲動或 refresh 時同一張卡片可能同時排到「進場」和「離開」，最後執行的那個會蓋掉正確狀態。
  // 這裡依觸發器「當下」是否在範圍內決定：離開立即重設；進場收集到下一個 tick 一起播（做 stagger），播之前再確認一次。
  const pending = new Map(); // el -> { st, dir }
  let flushCall = null;
  function toggle(el, self) {
    const down = self.direction >= 0;
    if (self.isActive) {
      pending.set(el, { st: self, dir: down ? 1 : -1 });
      // 用 setTimeout 而不是 gsap.delayedCall：後者若在 gsap.context 內建立，context.revert() 會把它殺掉，排程就卡死
      if (!flushCall) flushCall = setTimeout(flush, 30);
    } else {
      pending.delete(el);
      hide([el], down ? -1 : 1); // 往下捲離開 → 從上方回來；往上捲離開 → 從下方回來
    }
  }
  function flush() {
    flushCall = null;
    const byDir = { 1: [], "-1": [] };
    pending.forEach(({ st, dir }, el) => { if (st.isActive && el.isConnected) byDir[dir].push(el); });
    pending.clear();
    playIn(byDir[1], 1);
    playIn(byDir["-1"], -1);
  }

  // 同一個區塊重新渲染時用：先清掉這個 group 上一次的觸發器（舊卡片已被移除），再替新卡片建立
  function group(name, els, opts = {}) {
    (groups[name] || []).forEach((st) => { st.kill(); managed.delete(st); });
    prune(); // 順便清掉無縫換頁前別頁留下的觸發器
    groups[name] = batch(els, { hideAll: false, ...opts });
    return groups[name];
  }

  // 清掉觸發元素已不在頁面上的觸發器（無縫換頁後）
  function prune() {
    if (typeof ScrollTrigger === "undefined") return;
    ScrollTrigger.getAll().forEach((st) => { if (st.trigger && !st.trigger.isConnected) st.kill(); });
  }

  // 保險：畫面內若有元素停在透明（例如 Modal 隱藏時量到錯誤位置），直接補播
  function rescue(els, scroller) {
    if (!enabled()) return;
    const stuck = els.filter((el) => inView(el, scroller) && !gsap.isTweening(el) && +getComputedStyle(el).opacity < 1);
    if (stuck.length) playIn(stuck, 1);
  }

  window.ScrollReveal = { ready, enabled, batch, group, rescue, inView, prune, verify };
})();
