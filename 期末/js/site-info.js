// ================================================================
// site-info.js — 共用的站台資訊（GET /api/site-info）
// ----------------------------------------------------------------
// 以前 app.js（站長提示）、shelves.js、learn.js（分享連結）、feedback.js（回報問題）各自 fetch 一次，
// 主頁一開就打三次同一支 API；2026-12-11 合併成這一份，整頁只打一次、結果大家共用。
//   window.WLSiteInfo.get()             → Promise<{ ok, publicBaseUrl, ownerConfigured, repoUrl, ephemeral, siteNotice }>（失敗回 {}）
//   window.WLSiteInfo.isLocalHostname(h) → 是不是本機／區網網址（分享連結別人打不開）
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

  window.WLSiteInfo = { get, isLocalHostname };
})();
