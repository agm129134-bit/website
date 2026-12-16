// ================================================================
// bookmark-import.js — 階段 1 B7「匯入書籤」：接受瀏覽器匯出的書籤 HTML 與本站 JSON
// ----------------------------------------------------------------
// 流程：選檔 → 送後端 POST /api/bookmarks/import（mode:'preview'，不寫資料庫）→ 顯示預覽
//       （新增幾筆、重複幾筆、略過幾筆與原因、「資料夾轉標籤」開關）→ 使用者按「確認匯入」：
//   - 登入者：先把本機還沒上傳的改動送出，再送 mode:'merge' 讓伺服器合併，最後重新從伺服器拉書籤。
//     （一定要重拉：saveToStorage 會把整份書籤清單上傳覆蓋，若本機還是舊清單，下次存檔就會把剛匯入的蓋掉）
//   - 訪客：把預覽回來的 items 合併進本分頁的書籤（sessionStorage），不寫伺服器。
// 合併規則與後端相同：網址正規化（去結尾 /、# 片段、utm_* 參數）相同就算重複，重複的保留原資料、只併入新標籤。
// 對外介面：window.handleImportBookmarks(event)（取代 app.js 原本只吃 JSON 的版本）
// ================================================================
(function () {
  "use strict";

  const MODAL_ID = "bookmarkImportModal";
  const MAX_BYTES = 5 * 1024 * 1024; // 與後端上限一致

  let pending = null; // { content, fileName, preview }

  function isAccount() {
    try {
      const u = JSON.parse(sessionStorage.getItem("currentUser") || "null");
      return !!(u && u.token);
    } catch (e) { return false; }
  }

  /** 與後端相同的網址正規化，用來判斷重複 */
  function normUrl(raw) {
    try {
      const u = new URL(String(raw).trim());
      u.hash = "";
      [...u.searchParams.keys()].filter((k) => /^utm_/i.test(k)).forEach((k) => u.searchParams.delete(k));
      let s = u.toString();
      if (s.endsWith("/")) s = s.slice(0, -1);
      return s.toLowerCase();
    } catch (e) {
      return String(raw || "").trim().toLowerCase();
    }
  }

  async function callImport(mode, folderAsTag) {
    const res = await fetch("/api/bookmarks/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ format: "auto", content: pending.content, mode, folderAsTag }),
    });
    let json = null;
    try { json = await res.json(); } catch (e) { json = null; }
    if (res.status === 401) throw new Error("登入已失效，請重新登入後再匯入");
    if (res.status === 413) throw new Error("檔案太大（上限 5MB）");
    if (!res.ok || !json || !json.ok) throw new Error((json && json.error) || "匯入失敗，請稍後再試");
    return json;
  }

  // ---------------- 預覽視窗 ----------------
  function ensureModal() {
    let modal = document.getElementById(MODAL_ID);
    if (modal) return modal;
    modal = document.createElement("div");
    modal.className = "modal fade bookmark-import-modal";
    modal.id = MODAL_ID;
    modal.tabIndex = -1;
    modal.setAttribute("aria-labelledby", "bmImportTitle");
    modal.innerHTML = `
      <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable">
        <div class="modal-content">
          <div class="modal-header">
            <h5 class="modal-title" id="bmImportTitle"><i class="bi bi-file-earmark-arrow-up" aria-hidden="true"></i> 匯入書籤</h5>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="關閉"></button>
          </div>
          <div class="modal-body">
            <p class="bmi-file small text-secondary mb-2"></p>
            <div class="form-check form-switch mb-3">
              <input class="form-check-input" type="checkbox" role="switch" id="bmiFolderAsTag" checked>
              <label class="form-check-label" for="bmiFolderAsTag">把瀏覽器的書籤資料夾變成標籤</label>
            </div>
            <div class="bmi-stats" aria-live="polite"></div>
            <details class="bmi-skipped mt-3" hidden>
              <summary>略過的項目與原因</summary>
              <ul class="small mb-0 mt-2"></ul>
            </details>
            <p class="bmi-note small text-secondary mt-3 mb-0"></p>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">取消</button>
            <button type="button" class="btn bmi-confirm" disabled>確認匯入</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(modal);
    modal.querySelector("#bmiFolderAsTag").addEventListener("change", () => refreshPreview());
    modal.querySelector(".bmi-confirm").addEventListener("click", confirmImport);
    modal.addEventListener("hidden.bs.modal", () => { pending = null; });
    return modal;
  }

  function stat(label, n, cls) {
    const box = document.createElement("div");
    box.className = "bmi-stat " + (cls || "");
    const num = document.createElement("strong");
    num.textContent = String(n);
    const lab = document.createElement("span");
    lab.textContent = label;
    box.append(num, lab);
    return box;
  }

  /** 依目前開關重新問一次預覽，並在本機再算一次「跟現有書籤重複」的數量 */
  async function refreshPreview() {
    const modal = document.getElementById(MODAL_ID);
    if (!modal || !pending) return;
    const stats = modal.querySelector(".bmi-stats");
    const confirmBtn = modal.querySelector(".bmi-confirm");
    confirmBtn.disabled = true;
    stats.innerHTML = '<span class="spinner-border spinner-border-sm" aria-hidden="true"></span> 正在分析檔案…';
    const folderAsTag = modal.querySelector("#bmiFolderAsTag").checked;
    let pv;
    try {
      pv = await callImport("preview", folderAsTag);
    } catch (e) {
      stats.textContent = e.message;
      return;
    }
    pending.preview = pv;

    // 預覽是以「空清單」計算的；這裡再對照目前書籤，算出真正會新增幾筆、和現有重複幾筆
    const have = new Set(((typeof state !== "undefined" && state.bookmarks) || []).map((b) => normUrl(b.url)));
    const items = Array.isArray(pv.items) ? pv.items : [];
    const dup = items.filter((it) => have.has(normUrl(it.url))).length;
    const add = items.length - dup;

    stats.replaceChildren(stat("筆新書籤", add, "is-add"), stat("筆已存在（只合併標籤）", dup), stat("筆略過", pv.skipped || 0, "is-skip"));

    const det = modal.querySelector(".bmi-skipped");
    const ul = det.querySelector("ul");
    ul.replaceChildren();
    (pv.skippedReasons || []).forEach((r) => {
      const li = document.createElement("li");
      li.textContent = `${r.reason}：${r.url}`;
      ul.appendChild(li);
    });
    det.hidden = !(pv.skippedReasons || []).length;

    modal.querySelector(".bmi-note").textContent = isAccount()
      ? "會合併到你的帳號（重複的網址保留原本資料，只加入新標籤）。"
      : "訪客模式：只匯入到這個分頁，關掉分頁就不見了。登入後匯入才會保存。";
    confirmBtn.disabled = items.length === 0;
    confirmBtn.textContent = items.length ? `確認匯入` : "沒有可匯入的書籤";
  }

  async function confirmImport() {
    const modal = document.getElementById(MODAL_ID);
    if (!pending || !pending.preview) return;
    const btn = modal.querySelector(".bmi-confirm");
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner-border spinner-border-sm" aria-hidden="true"></span> 匯入中…';
    const folderAsTag = modal.querySelector("#bmiFolderAsTag").checked;
    try {
      let added = 0, updated = 0;
      if (isAccount()) {
        // 1. 本機還有沒上傳的改動 → 先送出，免得被伺服器合併的結果跟本機互相覆蓋
        if (typeof syncToServer === "function") await syncToServer(true);
        // 2. 伺服器合併
        const r = await callImport("merge", folderAsTag);
        added = r.added || 0; updated = r.updated || 0;
        // 3. 重新從伺服器拉整份書籤（以伺服器為準）
        if (typeof syncFromServer === "function") await syncFromServer(state.currentUser, false);
      } else {
        // 訪客：在本機合併
        const byUrl = new Map(state.bookmarks.map((b, i) => [normUrl(b.url), i]));
        const fresh = [];
        (pending.preview.items || []).forEach((it) => {
          const i = byUrl.get(normUrl(it.url));
          if (i === undefined) {
            fresh.push({ ...it, id: it.id || (typeof genId === "function" ? genId("bm") : "bm_" + Date.now() + Math.random().toString(36).slice(2, 6)) });
            added++;
            return;
          }
          const cur = state.bookmarks[i];
          const tags = Array.isArray(cur.tags) ? cur.tags : [];
          const extra = (it.tags || []).filter((t) => !tags.includes(t));
          if (extra.length) { cur.tags = tags.concat(extra); updated++; }
        });
        state.bookmarks = fresh.concat(state.bookmarks);
        if (typeof saveToStorage === "function") saveToStorage();
        if (typeof updateUI === "function") updateUI();
      }
      bootstrap.Modal.getOrCreateInstance(modal).hide();
      if (typeof showToast === "function") {
        showToast(added || updated ? `🎉 匯入完成！新增 ${added} 筆，合併標籤 ${updated} 筆` : "沒有新的書籤需要匯入", "bi-file-earmark-check-fill text-success");
      }
    } catch (e) {
      btn.disabled = false;
      btn.textContent = "確認匯入";
      if (typeof showToast === "function") showToast(e.message, "bi-x-circle text-danger");
    }
  }

  // ---------------- 選檔 ----------------
  window.handleImportBookmarks = function (event) {
    const input = event.target;
    const file = input.files && input.files[0];
    if (!file) return;
    if (file.size > MAX_BYTES) {
      if (typeof showToast === "function") showToast("檔案太大（上限 5MB）", "bi-exclamation-triangle text-warning");
      input.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      pending = { content: String(reader.result || ""), fileName: file.name, preview: null };
      const modal = ensureModal();
      modal.querySelector(".bmi-file").textContent = `檔案：${file.name}（${Math.max(1, Math.round(file.size / 1024))} KB）`;
      // 本站 JSON 沒有資料夾，開關沒有意義
      const isHtml = /<dt>\s*<a|NETSCAPE-Bookmark/i.test(pending.content.slice(0, 20000));
      modal.querySelector("#bmiFolderAsTag").closest(".form-check").hidden = !isHtml;
      bootstrap.Modal.getOrCreateInstance(modal).show();
      refreshPreview();
      input.value = ""; // 同一個檔案可以再選一次
    };
    reader.onerror = () => {
      if (typeof showToast === "function") showToast("讀不到這個檔案", "bi-x-circle text-danger");
      input.value = "";
    };
    reader.readAsText(file, "UTF-8");
  };
  if (window.WLActions) {
    window.WLActions.register({
      handleImportBookmarks: (event) => window.handleImportBookmarks(event)
    });
  }
})();
