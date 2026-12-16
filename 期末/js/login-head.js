// ==================== 登入頁 head 優先自動登入檢查 ====================
// 用途：在 login.html 尚未繪製前先檢查 sessionStorage 與 30 天「記住我」憑證，
//       已登入者直接導向 index.html，避免登入畫面先閃現一下。
(function headFastAutoLogin() {
  "use strict";

  try {
    // 有效登入 = 訪客，或帶有伺服器發的登入憑證 (token)；舊版沒有 token 的登入資料直接清掉、重新登入
    var isValidLogin = function (u) {
      return !!(u && u.username && (u.token || u.username === "guest" || u.username === "訪客"));
    };

    var current = sessionStorage.getItem("currentUser");
    if (current && !isValidLogin(JSON.parse(current))) {
      sessionStorage.removeItem("currentUser");
      current = null;
    }

    if (!current) {
      var remembered = JSON.parse(localStorage.getItem("rememberedUser") || "null");
      if (remembered && !isValidLogin(remembered.user)) {
        localStorage.removeItem("rememberedUser");
      }
      if (
        remembered &&
        isValidLogin(remembered.user) &&
        (!remembered.expiresAt || Date.now() < remembered.expiresAt)
      ) {
        sessionStorage.setItem("currentUser", JSON.stringify(remembered.user));
        current = JSON.stringify(remembered.user);
      } else if (remembered && remembered.expiresAt && Date.now() >= remembered.expiresAt) {
        localStorage.removeItem("rememberedUser");
      }
    }

    if (current) {
      var userObj = JSON.parse(current);
      if (userObj && userObj.username) {
        window.location.replace("index.html");
      }
    }
  } catch (e) {}
})();
