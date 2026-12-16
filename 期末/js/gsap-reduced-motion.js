// ==================== 尊重系統「減少動態效果」設定 ====================
// 用途：當作業系統開啟 prefers-reduced-motion: reduce 時，將 GSAP 全域時間軸加速 20 倍，
//       讓進場與切換動畫幾乎瞬間完成，減少對動態敏感使用者的不適。
if (typeof gsap !== "undefined") {
  gsap.matchMedia().add("(prefers-reduced-motion: reduce)", function () {
    gsap.globalTimeline.timeScale(20);
    return function () {
      gsap.globalTimeline.timeScale(1);
    };
  });
}
