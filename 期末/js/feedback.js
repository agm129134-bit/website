// ================================================================
// feedback.js — 「回報問題」與「GitHub 倉庫」連結（2026-12-11，使用者提出）
// ----------------------------------------------------------------
// 倉庫網址來自 GET /api/site-info 的 repoUrl（經 js/site-info.js 共用）（環境變數 REPO_URL，Render 上自動用 RENDER_GIT_REPO_SLUG），
// 沒設定就什麼都不顯示。回報不存在本站：在視窗填好後開啟 GitHub 的「新增 Issue」頁，內容預先填好，
// 回報的人用自己的 GitHub 帳號送出（Render 重啟也不會遺失）。
// 入口：使用者選單（#feedbackMenuItems）、頁尾（自動加在 body 最後）、Ctrl+K 指令面板（window.WLFeedback）。
// 安全：所有文字用 textContent；環境資訊只帶網站網址的路徑、瀏覽器、畫面大小，不帶帳號、登入憑證或網址參數。
// ================================================================
(function () {
  "use strict";

  const MAX_URL_LEN = 7000; // GitHub 新增 Issue 的網址太長會被拒，超過就截短內文
  // GitHub Issue 標題上限 256 字；前面還會加「[回報] 」，這裡限制 120 字，遠低於上限不會被截掉
  const MAX_TITLE = 120;
  let repoUrl = "";
  let modal = null;

  function el(tag, props, ...kids) {
    const n = document.createElement(tag);
    Object.entries(props || {}).forEach(([k, v]) => {
      if (k === "class") n.className = v;
      else if (k === "text") n.textContent = v;
      else if (k === "style") n.style.cssText = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else if (v !== undefined && v !== null && v !== false) n.setAttribute(k, v === true ? "" : v);
    });
    kids.forEach((c) => c != null && n.append(c));
    return n;
  }

  function pageName() {
    const p = location.pathname.replace(/^\/+/, "") || "index.html";
    return { "index.html": "圖書館主頁", "acg.html": "ACG 專區", "learn.html": "學習站", "shelf.html": "公開書架", "login.html": "登入頁" }[p] || p;
  }

  function envInfo() {
    return [
      `- 頁面：${pageName()}（${location.origin}${location.pathname}）`,
      `- 瀏覽器：${navigator.userAgent}`,
      `- 畫面大小：${window.innerWidth}×${window.innerHeight}`,
      `- 時間：${new Date().toISOString()}`,
    ].join("\n");
  }

  function issueUrl(title, desc, steps, withEnv) {
    const parts = ["## 問題描述", desc || "（未填）"];
    if (steps) parts.push("", "## 重現步驟", steps);
    if (withEnv) parts.push("", "## 環境", envInfo());
    parts.push("", "_由網站內「回報問題」產生_");
    let body = parts.join("\n");
    const base = `${repoUrl}/issues/new?labels=bug&title=${encodeURIComponent("[回報] " + title)}&body=`;
    while (base.length + encodeURIComponent(body).length > MAX_URL_LEN && body.length > 200) {
      body = body.slice(0, Math.floor(body.length * 0.85)) + "\n…（內容太長已截短，請在 GitHub 頁面補上）";
    }
    return base + encodeURIComponent(body);
  }

  function ensureModal() {
    if (modal && modal.isConnected) return modal;
    // 標題改成會自動長高的多行輸入（第 39 項：單行時長標題後半段看不到）；不允許換行，按 Enter 等同送出
    const titleIn = el("textarea", { class: "form-control", id: "wlFbTitle", rows: "1", maxlength: String(MAX_TITLE), placeholder: "例：ACG 區打開後一片空白", required: true, style: "resize:none;overflow:hidden", "aria-describedby": "wlFbTitleCount" });
    const titleCount = el("div", { class: "form-text text-end", id: "wlFbTitleCount", text: `0／${MAX_TITLE} 字` });
    const fitTitle = () => {
      if (/[\r\n]/.test(titleIn.value)) titleIn.value = titleIn.value.replace(/[\r\n]+/g, " "); // 貼上多行時壓成一行
      titleIn.style.height = "auto";
      titleIn.style.height = titleIn.scrollHeight ? titleIn.scrollHeight + 2 + "px" : ""; // 視窗隱藏時 scrollHeight 是 0，就不設高度
      titleCount.textContent = `${titleIn.value.length}／${MAX_TITLE} 字`;
    };
    titleIn.addEventListener("input", fitTitle);
    titleIn.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
    });
    const descIn = el("textarea", { class: "form-control", id: "wlFbDesc", rows: "4", maxlength: "3000", placeholder: "發生了什麼事？原本預期會怎樣？" });
    const stepsIn = el("textarea", { class: "form-control", id: "wlFbSteps", rows: "3", maxlength: "2000", placeholder: "1. 打開…\n2. 點…\n3. 結果…（選填）" });
    const envChk = el("input", { type: "checkbox", class: "form-check-input", id: "wlFbEnv", checked: true });
    const err = el("p", { class: "text-danger small mb-0 d-none", role: "alert", id: "wlFbErr" });
    const submit = el("button", { type: "submit", class: "btn btn-primary" }, el("i", { class: "bi bi-github me-1", "aria-hidden": "true" }), "到 GitHub 送出");

    const form = el("form", { class: "modal-content", novalidate: true },
      el("div", { class: "modal-header" },
        el("h5", { class: "modal-title", id: "wlFbLabel" }, el("i", { class: "bi bi-bug me-2", "aria-hidden": "true" }), "回報問題"),
        el("button", { type: "button", class: "btn-close", "data-bs-dismiss": "modal", "aria-label": "關閉" })),
      el("div", { class: "modal-body" },
        el("p", { class: "small text-muted", text: "填好後會開啟 GitHub 的「新增 Issue」頁，內容已幫你填好，用你的 GitHub 帳號按「Create」送出即可。回報會公開在 GitHub 上，請不要寫密碼、金鑰或個人資料。" }),
        el("div", { class: "mb-3" }, el("label", { class: "form-label", for: "wlFbTitle", text: "標題（必填）" }), titleIn, titleCount),
        el("div", { class: "mb-3" }, el("label", { class: "form-label", for: "wlFbDesc", text: "問題描述" }), descIn),
        el("div", { class: "mb-3" }, el("label", { class: "form-label", for: "wlFbSteps", text: "重現步驟" }), stepsIn),
        el("div", { class: "form-check" }, envChk, el("label", { class: "form-check-label small", for: "wlFbEnv", text: "附上頁面、瀏覽器與畫面大小（不含帳號）" })),
        err),
      el("div", { class: "modal-footer" },
        el("a", { class: "btn btn-link me-auto", id: "wlFbRepoLink", target: "_blank", rel: "noopener" }, el("i", { class: "bi bi-github me-1", "aria-hidden": "true" }), "看 GitHub 倉庫"),
        el("button", { type: "button", class: "btn btn-secondary", "data-bs-dismiss": "modal", text: "取消" }),
        submit));

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const title = titleIn.value.replace(/\s+/g, " ").trim().slice(0, MAX_TITLE);
      if (!title) {
        err.textContent = "請填標題。";
        err.classList.remove("d-none");
        titleIn.focus();
        return;
      }
      err.classList.add("d-none");
      window.open(issueUrl(title, descIn.value.trim(), stepsIn.value.trim(), envChk.checked), "_blank", "noopener");
      bootstrap.Modal.getOrCreateInstance(modal).hide();
      form.reset();
      envChk.checked = true;
      fitTitle();
    });

    modal = el("div", { class: "modal fade", id: "wlFeedbackModal", tabindex: "-1", "aria-labelledby": "wlFbLabel", "aria-hidden": "true" },
      el("div", { class: "modal-dialog modal-dialog-centered" }, form));
    modal.addEventListener("shown.bs.modal", () => { fitTitle(); titleIn.focus(); });
    document.body.append(modal);
    return modal;
  }

  function open() {
    if (!repoUrl) return;
    // 沒有 Bootstrap 的頁面（公開書架 shelf.html）：直接開 GitHub 的新增 Issue 頁
    if (!window.bootstrap) {
      window.open(`${repoUrl}/issues/new?labels=bug&body=${encodeURIComponent("## 環境\n" + envInfo())}`, "_blank", "noopener");
      return;
    }
    const m = ensureModal();
    m.querySelector("#wlFbRepoLink").href = repoUrl;
    bootstrap.Modal.getOrCreateInstance(m).show();
  }

  function openRepo() {
    if (repoUrl) window.open(repoUrl, "_blank", "noopener");
  }

  // 使用者選單裡預留的兩個項目（index.html 的 #feedbackMenuItems），有倉庫網址才顯示
  function showMenuItems() {
    document.querySelectorAll("[data-wl-feedback]").forEach((li) => {
      li.hidden = false;
      const a = li.querySelector("a");
      if (!a) return;
      if (li.dataset.wlFeedback === "repo") a.href = repoUrl;
    });
  }

  function addFooter() {
    if (document.getElementById("wlSiteFooter")) return;
    const footer = el("footer", { class: "wl-site-footer", id: "wlSiteFooter" },
      el("a", { href: repoUrl, target: "_blank", rel: "noopener" }, el("i", { class: "bi bi-github me-1", "aria-hidden": "true" }), "GitHub 倉庫"),
      el("span", { class: "wl-site-footer-sep", "aria-hidden": "true", text: "·" }),
      el("button", { type: "button", class: "btn btn-link p-0", onclick: open }, el("i", { class: "bi bi-bug me-1", "aria-hidden": "true" }), "回報問題"));
    document.body.append(footer);
  }

  function init() {
    window.WLSiteInfo.get() // 共用 js/site-info.js（整頁只打一次 /api/site-info）
      .then((info) => {
        repoUrl = info && typeof info.repoUrl === "string" && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(info.repoUrl) ? info.repoUrl : "";
        if (!repoUrl) return;
        showMenuItems();
        addFooter();
        fillRepoPlaceholders();
      })
      .catch(() => {});
  }

  // 網站換頁（js/app.js 的 seamlessNavigateTo）會換掉 body 內容與導覽列：頁尾被移除、選單項目回到 hidden，要重新套用
  // 「關於本站」第 5 頁（自架步驟）裡的倉庫網址：git clone 的網址與 README 連結
  function fillRepoPlaceholders() {
    document.querySelectorAll("[data-wl-repo-git]").forEach((el) => { el.textContent = repoUrl + ".git"; });
    document.querySelectorAll("[data-wl-repo-link]").forEach((a) => { a.href = repoUrl + "#readme"; });
    document.querySelectorAll("[data-wl-repo-only]").forEach((el) => el.classList.remove("d-none"));
  }

  function refresh() {
    if (!repoUrl) return;
    showMenuItems();
    addFooter();
    fillRepoPlaceholders();
  }

  window.WLFeedback = {
    open,
    openRepo,
    refresh,
    get available() { return !!repoUrl; },
  };
  if (window.WLActions) {
    window.WLActions.register({
      openFeedbackModal: open
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
