// js/island-dodge.js：音樂動態島「避開導覽列按鈕」（主頁與 ACG 頁共用）
// 動態島預設置頂置中、浮在導覽列上；導覽列按鈕一多（學習站、自習室…），在某些寬度會被它蓋住
// （點不到「新增收藏」、新手導覽也看不到那顆按鈕）。以前用寫死的寬度區間處理，按鈕一改就失準，
// 這裡改成實際量測：動態島和導覽列上任何看得見的按鈕重疊，就把它移到導覽列下方。
// 手機版（<992px，導覽列收合）維持原本位置。
(function () {
  "use strict";
  const TOP_DEFAULT = 10;
  const GAP = 8;
  let raf = 0;

  function overlaps(a, b) {
    return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  }

  function update() {
    raf = 0;
    const box = document.getElementById("dynamicIslandContainer");
    const nav = document.querySelector("nav.navbar, .navbar");
    if (!box || !nav) return;
    if (window.innerWidth < 992) {
      box.style.top = "";
      document.body.classList.remove("island-below-nav");
      return;
    }
    // 先放回預設位置量測，再決定要不要移下去
    box.style.top = TOP_DEFAULT + "px";
    const islandRect = (box.querySelector(".dynamic-island") || box).getBoundingClientRect();
    if (!islandRect.width) return;
    const hit = [...nav.querySelectorAll("a, button, input, .badge, .navbar-brand")].some((el) => {
      if (box.contains(el) || !el.offsetParent) return false;
      return overlaps(islandRect, el.getBoundingClientRect());
    });
    if (hit) box.style.top = Math.round(nav.getBoundingClientRect().bottom + GAP) + "px";
    // 讓導覽列下方的元素（展示站提示條 .wl-ephemeral-notice）知道要讓出動態島的位置
    document.body.classList.toggle("island-below-nav", hit);
  }

  function schedule() {
    if (!raf) raf = requestAnimationFrame(update);
  }

  function init() {
    schedule();
    window.addEventListener("resize", schedule);
    // 動態島展開／收合、切歌會改變寬度；SPA 換頁會換掉導覽列
    const box = document.getElementById("dynamicIslandContainer");
    if (box && window.ResizeObserver) new ResizeObserver(schedule).observe(box);
    if (window.MutationObserver) {
      new MutationObserver(schedule).observe(document.body, { childList: true });
    }
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedule);
  }

  window.IslandDodge = { update: schedule };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
