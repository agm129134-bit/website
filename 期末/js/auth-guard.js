// ==================== 身分認證守衛（主頁與 ACG 頁共用） ====================
// 用途：在 <head> 同步執行，未登入者強制導向 login.html，避免未授權畫面閃現。
// 流程：先查本次分頁的 sessionStorage.currentUser；沒有時再查 localStorage.rememberedUser（30 天免登入），
//       若仍無有效身分則以 location.replace 導向登入頁。同時處理 Chrome prerender 切換分頁時的狀態補回。
(function authGuard() {
  "use strict";

  // 有效登入 = 訪客，或帶有伺服器核發的登入憑證 (token)；舊版無 token 的狀態一律清除重登
  var isValidLogin = function (u) {
    return !!(u && u.username && (u.token || u.username === "guest" || u.username === "訪客"));
  };

  var user = sessionStorage.getItem("currentUser");
  try {
    if (user && !isValidLogin(JSON.parse(user))) {
      sessionStorage.removeItem("currentUser");
      user = null;
    }
  } catch (e) {
    user = null;
  }

  if (!user) {
    try {
      // 「記住我」資料存在且尚未過期，就還原成本次登入狀態
      var remembered = JSON.parse(localStorage.getItem("rememberedUser") || "null");
      if (
        remembered &&
        isValidLogin(remembered.user) &&
        (!remembered.expiresAt || Date.now() < remembered.expiresAt)
      ) {
        sessionStorage.setItem("currentUser", JSON.stringify(remembered.user));
        user = JSON.stringify(remembered.user);
      }
    } catch (e) {}
  }

  // 仍無登入者：使用 replace 導向登入頁（不留瀏覽歷史）
  if (!user) {
    window.location.replace("login.html");
  }

  // Chrome 預先載入（prerender）切換為正式分頁時補回 sessionStorage 的登入者資料
  if (user && document.prerendering) {
    var keep = user;
    document.addEventListener(
      "prerenderingchange",
      function () {
        try {
          if (!sessionStorage.getItem("currentUser")) {
            sessionStorage.setItem("currentUser", keep);
          }
        } catch (e) {}
      },
      { once: true }
    );
  }
})();
