// ================================================================
// ephemeral-notice.js — 階段 6 第 34 項：展示站資料清空提醒條
// ----------------------------------------------------------------
// 用於 index.html、acg.html 與 login.html（透過 js/site-info.js 共用 /api/site-info）：
//   - 當後端回傳 ephemeral: true（Render 免費方案或 EPHEMERAL_DATA=1）時顯示於導覽列下方。
//   - 若有 siteNotice（環境變數 SITE_NOTICE），在下方多一行顯示站務通知。
//   - 可關閉，關閉狀態存 localStorage（wl_ephemeral_notice_closed = 關閉當下的 siteNotice 字串）；
//     當 siteNotice 內容改變時會自動再次顯示。
// 安全：所有遠端文字一律以 textContent 填入，不拼 innerHTML。
// 對外介面：window.WLEphemeralNotice = { refresh }
// ================================================================
(function () {
  "use strict";

  const CLOSED_KEY = "wl_ephemeral_notice_closed";
  const BANNER_ID = "wlEphemeralNotice";
  const BASE_TEXT = "這是展示站：重新部署或閒置一段時間後，帳號、書籤與推播訂閱都會清空。重要資料請用『匯出』備份；部署後請重新開啟推播。";

  let cachedInfo = null;

  function isDismissed(siteNotice) {
    try {
      const saved = localStorage.getItem(CLOSED_KEY);
      return saved !== null && saved === siteNotice;
    } catch (e) {
      return false;
    }
  }

  function markDismissed(siteNotice) {
    try {
      localStorage.setItem(CLOSED_KEY, siteNotice);
    } catch (e) {}
  }

  function removeBanner() {
    const existing = document.getElementById(BANNER_ID);
    if (existing) existing.remove();
  }

  function renderBanner() {
    if (!cachedInfo || !cachedInfo.ephemeral) {
      removeBanner();
      return;
    }
    const siteNotice = typeof cachedInfo.siteNotice === "string" ? cachedInfo.siteNotice.trim() : "";
    if (isDismissed(siteNotice)) {
      removeBanner();
      return;
    }
    if (document.getElementById(BANNER_ID)) return;

    const bar = document.createElement("div");
    bar.id = BANNER_ID;
    bar.className = "wl-ephemeral-notice";
    bar.setAttribute("role", "status");
    bar.setAttribute("aria-live", "polite");

    const inner = document.createElement("div");
    inner.className = "wl-ephemeral-notice-inner";

    const icon = document.createElement("i");
    icon.className = "bi bi-info-circle-fill wl-ephemeral-notice-icon";
    icon.setAttribute("aria-hidden", "true");
    inner.appendChild(icon);

    const textWrap = document.createElement("div");
    textWrap.className = "wl-ephemeral-notice-body";

    const mainLine = document.createElement("p");
    mainLine.className = "wl-ephemeral-notice-main";
    mainLine.textContent = BASE_TEXT;
    textWrap.appendChild(mainLine);

    if (siteNotice) {
      const extraLine = document.createElement("p");
      extraLine.className = "wl-ephemeral-notice-extra";
      const tag = document.createElement("span");
      tag.className = "wl-ephemeral-notice-tag";
      tag.textContent = "站務通知";
      extraLine.appendChild(tag);
      const noticeSpan = document.createElement("span");
      noticeSpan.textContent = siteNotice;
      extraLine.appendChild(noticeSpan);
      textWrap.appendChild(extraLine);
    }
    inner.appendChild(textWrap);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "wl-ephemeral-notice-close";
    closeBtn.setAttribute("aria-label", "關閉展示站提醒");
    closeBtn.title = "關閉提醒";
    const closeIcon = document.createElement("i");
    closeIcon.className = "bi bi-x-lg";
    closeIcon.setAttribute("aria-hidden", "true");
    closeBtn.appendChild(closeIcon);
    closeBtn.addEventListener("click", () => {
      markDismissed(siteNotice);
      bar.remove();
      document.body.classList.remove("wl-has-ephemeral-notice");
      if (window.IslandDodge && typeof window.IslandDodge.update === "function") {
        window.IslandDodge.update();
      }
    });
    inner.appendChild(closeBtn);
    bar.appendChild(inner);

    // 放在 sticky 導覽列之後，確保手機寬度下不擋導覽列與漢堡選單；動態島移到導覽列下方時由 CSS（body.island-below-nav）讓位
    const nav = document.querySelector("nav.navbar");
    if (nav && nav.parentNode) {
      nav.insertAdjacentElement("afterend", bar);
    } else if (document.body) {
      // 登入頁沒有導覽列：放在 body 最前面，body 改成直向排列，提示條在登入卡片上方
      bar.classList.add("wl-ephemeral-notice--standalone");
      document.body.classList.add("wl-has-ephemeral-notice");
      document.body.prepend(bar);
    }
  }

  function init() {
    if (!window.WLSiteInfo || typeof window.WLSiteInfo.get !== "function") return;
    window.WLSiteInfo.get()
      .then((info) => {
        cachedInfo = info || {};
        renderBanner();
      })
      .catch(() => {});
  }

  // SPA 換頁（index.html <-> acg.html）會重建主內容，呼叫 refresh 重新掛回提示條
  function refresh() {
    if (cachedInfo) renderBanner();
    else init();
  }

  window.WLEphemeralNotice = { refresh };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
