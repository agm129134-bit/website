// 【總說明】sw.js：網頁圖書館的 Service Worker（階段 4 Web Push）。
// 只做推播：收到推播時顯示系統通知、點通知時開啟或聚焦本站。不做離線快取、不攔截任何網路請求（規格 Q8）。
// 必須放在網站根目錄，scope 才能涵蓋整站；server.js 對它回 Cache-Control: no-cache，改版後瀏覽器會自動更新。
"use strict";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// 只接受本站相對路徑，避免推播內容把使用者帶去外部網站
function safeLocalUrl(raw) {
  try {
    const u = new URL(String(raw || "/index.html"), self.location.origin);
    return u.origin === self.location.origin ? u.href : self.location.origin + "/index.html";
  } catch (e) {
    return self.location.origin + "/index.html";
  }
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { body: event.data ? event.data.text() : "" };
  }
  const title = String(data.title || "新書到館").slice(0, 120);
  event.waitUntil(
    self.registration.showNotification(title, {
      body: String(data.body || "").slice(0, 200),
      tag: String(data.tag || "wl-arrivals"),
      renotify: true,
      icon: "/favicon.svg",
      badge: "/favicon.svg",
      lang: "zh-TW",
      data: { url: safeLocalUrl(data.url) },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || self.location.origin + "/index.html";
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      // 已經開著本站主頁就聚焦它並請它處理（不重新載入）；否則開新視窗
      for (const c of wins) {
        const path = new URL(c.url).pathname;
        if (path.endsWith("/index.html")) { // 根目錄 / 是登入頁，不算主頁
          await c.focus();
          c.postMessage({ type: "wl-push-open", url: target });
          return;
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});
