// ==================== 捲動進場動畫共用模組（GSAP ScrollTrigger，雙向）====================
// 往下捲進入畫面：從下方淡入上滑；往上捲回來：從上方淡入下滑；離開畫面就重設成隱藏，下次進入再播。
// index.html（收藏列表）與 acg.html（功能卡、觀看紀錄、放送表、遊戲專區）共用。
// 只用 JS 把元素設成透明（不寫在 CSS），所以 GSAP 沒載入或使用者開了「減少動態效果」時內容照常顯示。
// 對外介面：window.ScrollReveal = { ready, enabled, batch, group, prune, refreshSoon, inView }
(function () {
  const Y = 24;
  const EDGE = 40; // 進出場線離捲動區上下緣的距離（px），和觸發器的 start / end 一致
  let loading = null;
  const groups = {}; // group 名稱 -> 上一次建立的觸發器陣列，重新渲染時先清掉
  const managed = new Set(); // 這個模組建立的所有觸發器

  const reducedMotion = () =>
    !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const enabled = () => typeof gsap !== "undefined" && typeof ScrollTrigger !== "undefined" && !reducedMotion();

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

  // 捲動區（視窗或 Modal）目前可見的上下範圍
  function box(scroller) {
    return scroller && scroller !== window ? scroller.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
  }
  // 元素有沒有露出在畫面裡（edge = 往內縮幾 px 才算）
  function inView(el, scroller, edge = 0) {
    const r = el.getBoundingClientRect();
    const b = box(scroller);
    return r.bottom > b.top + edge && r.top < b.bottom - edge;
  }
  const opacityOf = (el) => +gsap.getProperty(el, "opacity");

  // dir = 1 從下方進場，-1 從上方進場；結束 clearProps，不和元素原本的 CSS transform 衝突。
  // 已經完全可見、或正在淡入的元素直接略過，不會被 fromTo 從 0 重播（這就是「閃一下」的來源）
  function playIn(els, dir) {
    els = els.filter((el) => !gsap.isTweening(el) && opacityOf(el) < 0.99);
    if (!els.length) return;
    gsap.fromTo(els, { opacity: 0, y: Y * dir }, {
      opacity: 1, y: 0, duration: 0.6, ease: "power2.out",
      stagger: Math.min(0.08, 0.4 / els.length), overwrite: true, clearProps: "transform,opacity"
    });
  }
  const hide = (els, dir) => gsap.set(els, { opacity: 0, y: Y * dir, overwrite: true });

  // 一組元素掛上雙向進場；回傳建立的觸發器陣列。
  // scroller 省略 = 整個視窗。hideAll=false：已在畫面內的直接顯示、不重播，只藏畫面外的（重新渲染時用）
  function batch(els, { scroller, hideAll = true } = {}) {
    if (!els.length || !enabled()) return [];
    bindRefresh();
    // 先一次讀完位置再一次寫入樣式，避免上百張卡片時反覆強制排版
    const toHide = hideAll ? els : els.filter((el) => !inView(el, scroller));
    if (toHide.length) hide(toHide, 1);
    return els.map((el) => {
      el._srBound = true;
      const st = ScrollTrigger.create({
        trigger: el,
        scroller,
        // 進出場線離畫面上下緣 EDGE px：只露出一小截時才重設，避免明顯「消失」
        start: `top bottom-=${EDGE}`,
        end: `bottom top+=${EDGE}`,
        onToggle: (self) => toggle(el, self)
      });
      managed.add(st);
      return st;
    });
  }

  // 不用 ScrollTrigger.batch：它會把同一段時間的 onEnter / onLeave 分類排隊再分批執行，
  // 大跳躍捲動或 refresh 時同一張卡片可能同時排到「進場」和「離開」，最後執行的那個會蓋掉正確狀態。
  // 這裡每張卡片自己一個觸發器，用 onToggle：進場收集到下一個 tick 一起播（做 stagger）；離開時才重設。
  const pending = new Map(); // el -> { st, dir }
  let flushTimer = 0;
  function toggle(el, self) {
    const down = self.direction >= 0;
    if (self.isActive) {
      pending.set(el, { st: self, dir: down ? 1 : -1 });
      // 用 setTimeout 而不是 gsap.delayedCall：後者若在 gsap.context 內建立，context.revert() 會把它殺掉，排程就卡死
      if (!flushTimer) flushTimer = setTimeout(flush, 30);
      return;
    }
    pending.delete(el);
    // 不要完全相信「離開」：refresh 期間 ScrollTrigger 會暫時捲回頂端重新量位置，途中會發出暫時性的離開，
    // 這時位置也量不準，一律不藏，等 refresh 結束由 reconcile() 依實際位置校正。
    // 平常則用實際位置再確認一次，還在畫面內就不藏。
    if (ScrollTrigger.isRefreshing || inView(el, self.scroller, EDGE)) return;
    hide([el], down ? -1 : 1); // 往下捲離開 → 從上方回來；往上捲離開 → 從下方回來
  }
  function flush() {
    flushTimer = 0;
    const byDir = { 1: [], "-1": [] };
    pending.forEach(({ st, dir }, el) => { if (st.isActive && el.isConnected) byDir[dir].push(el); });
    pending.clear();
    playIn(byDir[1], 1);
    playIn(byDir["-1"], -1);
  }

  // 每次 refresh 結束後依「實際位置」校正一次：畫面內卻是透明的就補播，畫面外卻還看得到的就藏起來。
  // 同時抽查視窗捲動的觸發器位置，偏差太大就個別重算（曾實測過整批偏掉一個捲動距離）。
  let refreshBound = false;
  function bindRefresh() {
    if (refreshBound || typeof ScrollTrigger === "undefined") return;
    refreshBound = true;
    ScrollTrigger.addEventListener("refresh", reconcile);
  }
  function reconcile() {
    const enter = [];
    managed.forEach((st) => {
      const el = st.trigger;
      if (!el || !el.isConnected || !st.enabled) { managed.delete(st); return; }
      if (st.scroller === window) {
        const expected = el.getBoundingClientRect().top + window.scrollY - (window.innerHeight - EDGE);
        if (Math.abs(st.start - expected) > 60) st.refresh();
      }
      if (gsap.isTweening(el)) return;
      const r = el.getBoundingClientRect();
      const b = box(st.scroller);
      if (r.bottom > b.top + EDGE && r.top < b.bottom - EDGE) {
        if (opacityOf(el) < 0.99) enter.push(el);
      } else if (opacityOf(el) > 0.01 && (r.bottom <= b.top || r.top >= b.bottom)) {
        hide([el], r.bottom <= b.top ? -1 : 1); // 完全在畫面外才藏，邊緣那一小截不動
      }
    });
    playIn(enter, 1);
  }

  // 內容晚到（圖片載入、資料更新）時用它代替直接呼叫 ScrollTrigger.refresh()：
  // 防抖合併多次請求，捲動中先不做，等捲動停止（scrollEnd）再 refresh，避免捲到一半重量位置
  let refreshTimer = 0;
  let waitingScrollEnd = false;
  function refreshSoon(delay = 300) {
    if (!enabled()) return;
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      if (!ScrollTrigger.isScrolling()) { ScrollTrigger.refresh(); return; }
      if (waitingScrollEnd) return;
      waitingScrollEnd = true;
      const onEnd = () => {
        ScrollTrigger.removeEventListener("scrollEnd", onEnd);
        waitingScrollEnd = false;
        refreshSoon(delay);
      };
      ScrollTrigger.addEventListener("scrollEnd", onEnd);
    }, delay);
  }

  // 同一個區塊重新渲染時用：先清掉這個 group 上一次的觸發器（舊卡片已被移除），再替新卡片建立
  function group(name, els, opts = {}) {
    (groups[name] || []).forEach((st) => { st.kill(); managed.delete(st); });
    prune(); // 順便清掉無縫換頁前別頁留下的觸發器
    groups[name] = batch(els, { hideAll: false, ...opts });
    return groups[name];
  }

  // 清掉觸發元素已不在頁面上的觸發器（無縫換頁、Vue 重繪後）
  function prune() {
    if (typeof ScrollTrigger === "undefined") return;
    ScrollTrigger.getAll().forEach((st) => {
      if (st.trigger && !st.trigger.isConnected) { st.kill(); managed.delete(st); }
    });
  }

  window.ScrollReveal = { ready, enabled, batch, group, prune, refreshSoon, inView };
})();
