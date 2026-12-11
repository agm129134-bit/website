// ================================================================
// site-info.js — 共用的站台資訊（GET /api/site-info）
// ----------------------------------------------------------------
// 以前 app.js（站長提示）、shelves.js、learn.js（分享連結）、feedback.js（回報問題）各自 fetch 一次，
// 主頁一開就打三次同一支 API；2026-12-11 合併成這一份，整頁只打一次、結果大家共用。
//   window.WLSiteInfo.get()             → Promise<{ ok, publicBaseUrl, ownerConfigured, repoUrl, ephemeral, siteNotice }>（失敗回 {}）
//   window.WLSiteInfo.isLocalHostname(h) → 是不是本機／區網網址（分享連結別人打不開）
//   window.WLSiteInfo.refreshBanner()   → 重新放上「展示站資料會清空／SITE_NOTICE」提示條（第 34 項）
// 要在用到它的 js 之前載入（index／acg／learn／shelf 都有）。
// ================================================================
(function () {
  "use strict";
  let promise = null;

  function get() {
    if (!promise) promise = fetch("/api/site-info").then((r) => r.json()).catch(() => ({}));
    return promise;
  }

  // localhost、127.x、10.x、192.168.x、172.16～31.x、*.local、*.localhost、::1、0.0.0.0
  function isLocalHostname(h) {
    h = String(h || "").toLowerCase().replace(/^\[|\]$/g, "");
    return h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h === "::1" || h === "0.0.0.0" ||
      /^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h);
  }

  // ---------------- 第 34 項：展示站「資料會清空」提示條 ----------------
  // /api/site-info 回 ephemeral（Render 或 EPHEMERAL_DATA=1）或 siteNotice（環境變數 SITE_NOTICE）時，在頁面最上方顯示可關閉的提示條。
  // 關閉後記在 localStorage（記的是內容簽章：SITE_NOTICE 改了會再顯示一次）。公開書架頁（shelf.html）是給別人看的，不顯示。
  const NOTICE_KEY = "web_library_site_notice_dismissed";
  const EPHEMERAL_TEXT = "這是展示站：重新部署或閒置重啟後，帳號、書籤與推播設定都會清空。重要資料請用「匯出」功能備份，推播需要重新開啟。";

  function noticeSignature(info) {
    return `${info.ephemeral ? 1 : 0}|${info.siteNotice || ""}`;
  }

  function renderBanner() {
    return get().then((info) => {
      if (!info || (!info.ephemeral && !info.siteNotice)) return;
      if (/\/shelf\.html$/.test(location.pathname)) return;
      const sig = noticeSignature(info);
      try { if (localStorage.getItem(NOTICE_KEY) === sig) return; } catch (e) { }
      if (document.getElementById("wlSiteNoticeBar")) return;
      const bar = document.createElement("div");
      bar.id = "wlSiteNoticeBar";
      bar.className = "wl-site-notice";
      bar.setAttribute("role", "status");
      const icon = document.createElement("i");
      icon.className = "bi bi-info-circle-fill";
      icon.setAttribute("aria-hidden", "true");
      const text = document.createElement("span");
      text.className = "wl-site-notice-text";
      // SITE_NOTICE 是站長自訂文字：一律 textContent
      text.textContent = [info.siteNotice, info.ephemeral ? EPHEMERAL_TEXT : ""].filter(Boolean).join("　");
      const close = document.createElement("button");
      close.type = "button";
      close.className = "btn-close btn-close-sm";
      close.setAttribute("aria-label", "關閉提示");
      close.addEventListener("click", () => {
        try { localStorage.setItem(NOTICE_KEY, sig); } catch (e) { }
        bar.remove();
      });
      bar.append(icon, text, close);
      // 登入頁的 body 是置中的 flex 版面，提示條放進去會變成左邊一小塊：改成固定在畫面最上方
      if (getComputedStyle(document.body).display.indexOf("flex") !== -1) bar.classList.add("is-fixed");
      // 有導覽列（主頁、ACG）就放在導覽列下面，免得被固定在最上方的動態島蓋住；沒有就放 body 最前面
      const nav = document.querySelector("body > nav.sticky-top, body > nav.navbar");
      if (nav && !bar.classList.contains("is-fixed")) nav.after(bar);
      else document.body.prepend(bar);
      // 主頁／ACG 的動態島固定在導覽列正下方，會蓋住提示條的字：量一下，把文字往下推到動態島下面
      const island = document.querySelector(".dynamic-island-container");
      if (island && !bar.classList.contains("is-fixed")) {
        const ir = island.getBoundingClientRect();
        const br = bar.getBoundingClientRect();
        if (ir.height && ir.bottom > br.top && ir.top < br.bottom) bar.style.paddingTop = `${Math.ceil(ir.bottom - br.top + 6)}px`;
      }
    }).catch(() => { });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", renderBanner);
  else renderBanner();

  // refreshBanner：網站內換頁（seamlessNavigateTo 換掉 body）後由 app.js 呼叫，重新放上提示條
  window.WLSiteInfo = { get, isLocalHostname, refreshBanner: renderBanner };
})();
