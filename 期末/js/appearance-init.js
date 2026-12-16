// ==================== 外觀與版面渲染前初始化 ====================
// 用途：於 <head> 同步載入，在畫面繪製前就設好色系（data-palette）、深淺色（data-bs-theme / data-theme），
//       並視頁面需求預先套用主頁區塊排序與隱藏規則，避免初次顯示時閃爍或跳位。
// 屬性參數（寫在 <script> 標籤上）：
//   - data-fixed-palette="oak"：固定色系（公開書架頁 shelf.html 使用，不讀使用者色系設定）
//   - data-layout-boot="1"：於渲染前透過可建構樣式表（CSSStyleSheet）預先套用主頁版面順序與隱藏設定，
//     避免使用違反嚴格 CSP 的 document.createElement("style")；後續由 js/appearance.js 接手替換。
(function initAppearance() {
  "use strict";

  var scriptEl = document.currentScript;
  var fixedPalette = scriptEl ? scriptEl.getAttribute("data-fixed-palette") : null;
  var enableLayoutBoot = scriptEl ? scriptEl.getAttribute("data-layout-boot") === "1" : false;

  var d = document.documentElement;
  var ok = { oak: 1, walnut: 1, birch: 1, classic: 1 };
  var p = fixedPalette || null;
  var t = null;
  var u = null;

  try {
    if (!fixedPalette) {
      u = JSON.parse(sessionStorage.getItem("currentUser") || "null");
      if (u && u.token && ok[u.palette] === 1) p = u.palette;
      if (!p && ok[sessionStorage.getItem("web_library_palette")] === 1) {
        p = sessionStorage.getItem("web_library_palette");
      }
    }
    t = sessionStorage.getItem("web_library_theme");
  } catch (e) {}

  t = t === "dark" ? "dark" : "light";
  d.setAttribute("data-palette", p || "oak");
  d.setAttribute("data-bs-theme", t);
  d.setAttribute("data-theme", t);

  // 主頁版面預先套用：改用 adoptedStyleSheets，完全符合嚴格版 CSP（style-src 'self'）
  if (enableLayoutBoot) {
    try {
      var l = u && u.token
        ? u.layoutPref
        : JSON.parse(sessionStorage.getItem("web_library_layout") || "null");
      if (!l || typeof l !== "object") return;
      var re = /^[a-z0-9-]{1,32}$/;
      var css = "";
      (Array.isArray(l.order) ? l.order : []).slice(0, 30).forEach(function (id, i) {
        if (typeof id === "string" && re.test(id)) {
          css += '[data-section-id="' + id + '"]{order:' + i + "}";
        }
      });
      (Array.isArray(l.hidden) ? l.hidden : []).slice(0, 30).forEach(function (id) {
        if (typeof id === "string" && re.test(id)) {
          css += '[data-section-id="' + id + '"]{display:none!important}';
        }
      });
      if (!css || typeof CSSStyleSheet === "undefined" || !("adoptedStyleSheets" in document)) return;
      var sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      document.adoptedStyleSheets = document.adoptedStyleSheets.concat([sheet]);
      // 記錄此樣式表參照，讓 js/appearance.js 載入後可以直接替換，不殘留重複規則
      window.__wlLayoutSheet = sheet;
    } catch (e) {}
  }
})();
