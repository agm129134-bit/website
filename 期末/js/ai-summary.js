// ================================================================
// ai-summary.js — 階段 3B「AI 摘要」按鈕與設定視窗（規格：docs/phase3-spec.md 第 5.3-E 節）
// ----------------------------------------------------------------
// 對外介面：
//   window.AiSummary.mount(slotEl, item) —— 閱覽檯在選中書時呼叫，slotEl 是 <div class="desk-ai-slot">。
//                                             必須同步畫出內容（從快取畫），狀態沒載入就先放一顆停用的按鈕，載入完再重畫。
//   window.openAiSettings()              —— 開「AI 摘要設定」視窗（個人選單與閱覽檯的「設定 AI 金鑰」共用）。
// 後端 API（都在 /api/ai，登入者的 token 由 js/app.js 的 AUTH_PREFIXES 自動帶上）：
//   GET status／POST key／DELETE key/:provider／POST prefs／POST test／POST summarize
// 安全：所有文字都用 textContent；金鑰輸入框 type=password，送出後清空，畫面上只顯示末四碼。
// 閱覽檯每次重畫都會呼叫 mount()，所以這裡只讀快取、不會每次都打 API；按鈕固定 id（deskAiBtn／deskAiRegen／deskAiSetup）讓焦點還原。
// ================================================================
(function () {
  "use strict";

  let status = null; // 最近一次 GET /api/ai/status 的結果
  let statusPromise = null;
  const busy = new Set(); // 正在產生的書籤 id
  const lastError = new Map(); // 書籤 id → 上次失敗訊息

  // ---------- 小工具 ----------
  function el(tag, props, ...kids) {
    const n = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach((k) => {
        if (k === "class") n.className = props[k];
        else if (k === "text") n.textContent = props[k];
        else if (k.startsWith("on")) n.addEventListener(k.slice(2), props[k]);
        else if (props[k] !== undefined && props[k] !== null && props[k] !== false) n.setAttribute(k, props[k] === true ? "" : props[k]);
      });
    }
    kids.forEach((c) => c != null && n.append(c));
    return n;
  }

  function emitEvent(name, detail) {
    try {
      window.dispatchEvent(new CustomEvent(name, { detail }));
    } catch (_) {}
  }

  function fmtTime(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return "";
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  async function api(path, method, body) {
    const init = { method: method || "GET", headers: {} };
    if (body !== undefined) {
      init.headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    const res = await fetch(path, init);
    let data = null;
    try { data = await res.json(); } catch (_) { /* 非 JSON */ }
    return { status: res.status, data: data || {} };
  }

  function loadStatus(force) {
    if (statusPromise && !force) return statusPromise;
    statusPromise = api("/api/ai/status")
      .then((r) => {
        status = r.data && r.data.ok ? r.data : null;
        return status;
      })
      .catch(() => null)
      .finally(() => { statusPromise = null; });
    return statusPromise;
  }

  // app.js 的 state 是頂層 const（不是 window.state），所以要用 typeof 判斷
  function getBookmarks() {
    return typeof state !== "undefined" && state && Array.isArray(state.bookmarks) ? state.bookmarks : [];
  }

  function providerLabel(id) {
    const p = status && status.providers.find((x) => x.id === id);
    return p ? p.label : id;
  }

  // 目前預設供應商（要有可用的 key 才算）
  function usableDefault() {
    if (!status || status.loginRequired || !status.enabled) return null;
    const id = status.prefs && status.prefs.provider;
    const p = status.providers.find((x) => x.id === id);
    return p && p.hasKey && !p.keyBroken ? p : null;
  }

  // 動畫／漫畫／影片的書籤改成「AI 解說」（後端 api/ai.js 的 explainKindOf 用同一套分類判斷，改提示詞）
  function isExplainItem(item) {
    const cat = typeof window.getBookmarkCategory === "function" ? window.getBookmarkCategory(item) : item && item.category;
    return cat === "anime" || cat === "manga" || cat === "video";
  }
  const aiLabel = (item) => (isExplainItem(item) ? "AI 解說" : "AI 摘要");

  // ---------- 閱覽檯插槽 ----------
  function mount(slot, item) {
    if (!slot || !item) return;
    slot.dataset.bookmarkId = item.id;
    render(slot, item);
    if (!status && !statusPromise) {
      loadStatus().then(() => {
        if (slot.isConnected) render(slot, item);
      });
    } else if (!status && statusPromise) {
      statusPromise.then(() => {
        if (slot.isConnected) render(slot, item);
      });
    }
  }

  function rerenderSlotsFor(id) {
    document.querySelectorAll(".desk-ai-slot").forEach((slot) => {
      if (slot.dataset.bookmarkId !== id) return;
      const item = getBookmarks().find((b) => b.id === id);
      if (item) render(slot, item);
    });
  }

  // 重畫時記住焦點在哪顆按鈕，畫完放回去
  function render(slot, item) {
    const active = document.activeElement;
    const focusId = active && slot.contains(active) ? active.id : "";
    slot.replaceChildren(buildContent(item));
    if (focusId) {
      const again = slot.querySelector("#" + CSS.escape(focusId));
      if (again && !again.disabled) again.focus({ preventScroll: true });
    }
  }

  function note(text, cls) {
    return el("p", { class: "desk-ai-note" + (cls ? " " + cls : ""), text });
  }

  function buildContent(item) {
    const wrap = el("div", { class: "desk-ai" });
    const generating = busy.has(item.id);
    const err = lastError.get(item.id);
    const def = usableDefault();

    if (item.aiSummary) wrap.append(buildSummaryCard(item.aiSummary));

    if (generating) {
      wrap.append(
        el("button", { type: "button", class: "btn btn-sm btn-outline-secondary desk-ai-btn", id: "deskAiBtn", disabled: true },
          el("span", { class: "spinner-border spinner-border-sm me-1", "aria-hidden": "true" }), "產生中…"),
        el("p", { class: "desk-ai-note", role: "status", "aria-live": "polite", text: `${aiLabel(item)}產生中，可能需要 10～60 秒，請不要離開這本書。` }),
      );
      return wrap;
    }

    if (err) wrap.append(el("p", { class: "desk-ai-note desk-ai-error", role: "alert", text: err }));

    if (!status) {
      if (!item.aiSummary) {
        wrap.append(el("button", { type: "button", class: "btn btn-sm btn-outline-secondary desk-ai-btn", id: "deskAiBtn", disabled: true }, el("i", { class: "bi bi-stars me-1", "aria-hidden": "true" }), aiLabel(item)));
      }
      return wrap;
    }
    if (status.loginRequired) {
      if (!item.aiSummary) wrap.append(note("AI 摘要：登入後可設定自己的 key。"));
      return wrap;
    }
    if (!status.enabled) {
      if (!item.aiSummary) wrap.append(note(status.reason === "no-secret" ? "站長尚未開啟 AI 摘要。" : "這個站台沒有開放任何 AI 供應商。"));
      return wrap;
    }
    if (!def) {
      wrap.append(
        el("button", { type: "button", class: "btn btn-sm btn-outline-secondary desk-ai-btn", id: "deskAiSetup", onclick: () => window.openAiSettings() },
          el("i", { class: "bi bi-key me-1", "aria-hidden": "true" }), "設定 AI 金鑰"),
        note("設定自己的 API key 後，就能用 AI 產生摘要。"),
      );
      return wrap;
    }

    const model = def.model || "";
    const row = el("div", { class: "desk-ai-actions" });
    if (item.aiSummary) {
      row.append(el("button", { type: "button", class: "btn btn-sm btn-outline-secondary desk-ai-btn", id: "deskAiRegen", onclick: () => generate(item, true) },
        el("i", { class: "bi bi-arrow-repeat me-1", "aria-hidden": "true" }), "重新產生"));
    } else {
      row.append(el("button", { type: "button", class: "btn btn-sm btn-primary desk-ai-btn", id: "deskAiBtn", onclick: () => generate(item, false) },
        el("i", { class: "bi bi-stars me-1", "aria-hidden": "true" }), aiLabel(item)));
    }
    row.append(el("span", { class: "desk-ai-model", text: `${def.label}${model ? "／" + model : ""}` }));
    row.append(el("button", { type: "button", class: "btn btn-link btn-sm desk-ai-gear", id: "deskAiSetup", "aria-label": "AI 摘要設定", onclick: () => window.openAiSettings() },
      el("i", { class: "bi bi-gear", "aria-hidden": "true" })));
    wrap.append(row);
    return wrap;
  }

  function buildSummaryCard(s) {
    const label = s.mode === "explain" ? "AI 解說" : "AI 摘要";
    const card = el("section", { class: "desk-ai-card", "aria-label": label });
    card.append(el("h4", { class: "desk-ai-title" }, el("i", { class: "bi bi-stars me-1", "aria-hidden": "true" }), label));
    card.append(el("p", { class: "desk-ai-text", text: s.text }));
    if (Array.isArray(s.points) && s.points.length) {
      const ul = el("ul", { class: "desk-ai-points" });
      s.points.forEach((p) => ul.append(el("li", { text: p })));
      card.append(ul);
    }
    const when = fmtTime(s.createdAt);
    card.append(el("p", { class: "desk-ai-meta", text: `由 ${providerLabel(s.provider)}／${s.model || "?"} 於 ${when} 產生・AI 產生的內容可能有誤` }));
    return card;
  }

  // ---------- 產生摘要 ----------
  async function generate(item, isRegen) {
    if (busy.has(item.id)) return;
    if (isRegen && !window.confirm("重新產生會覆蓋目前的 AI 摘要，確定嗎？")) return;
    // 產生期間按鈕會被換成停用的轉圈按鈕，焦點會掉到 body；記下來，結束後放回新按鈕
    const active = document.activeElement;
    const hadFocus = !!(active && active.closest && active.closest(".desk-ai-slot"));
    busy.add(item.id);
    lastError.delete(item.id);
    rerenderSlotsFor(item.id);
    emitEvent("weblibrary:ai-activity", { state: "thinking", message: `正在產生「${(item.title || "這本書").slice(0, 14)}」的${aiLabel(item)}…` });
    try {
      const post = () => api("/api/ai/summarize", "POST", { bookmarkId: item.id });
      let r = await post();
      if (r.status === 404 && typeof syncToServer === "function") {
        // 書籤還沒上傳到伺服器：先同步一次再試（app.js 的頂層函式，不是 window 屬性也呼叫得到）
        await syncToServer(true);
        r = await post();
      }
      if (r.data && r.data.ok && r.data.aiSummary) {
        const bm = getBookmarks().find((b) => b.id === item.id);
        if (bm) bm.aiSummary = r.data.aiSummary;
        item.aiSummary = r.data.aiSummary;
        if (typeof saveToStorage === "function") saveToStorage();
        emitEvent("weblibrary:ai-activity", { state: "happy", message: `${aiLabel(item)}完成囉！` });
      } else {
        const errText = (r.data && r.data.error) || "AI 摘要失敗，請稍後再試";
        lastError.set(item.id, errText);
        emitEvent("weblibrary:ai-activity", { state: "troubled", message: errText });
      }
    } catch (e) {
      lastError.set(item.id, "連不上伺服器，請稍後再試");
      emitEvent("weblibrary:ai-activity", { state: "troubled", message: "連不上伺服器，請稍後再試" });
    } finally {
      busy.delete(item.id);
      rerenderSlotsFor(item.id);
      if (hadFocus) {
        document.querySelectorAll(".desk-ai-slot").forEach((slot) => {
          if (slot.dataset.bookmarkId !== item.id) return;
          const btn = slot.querySelector("#deskAiRegen") || slot.querySelector("#deskAiBtn");
          if (btn && !btn.disabled) btn.focus({ preventScroll: true });
        });
      }
    }
  }

  // ---------- 設定視窗 ----------
  let modalEl = null;
  let modalInst = null;

  function ensureModal() {
    if (modalEl && modalEl.isConnected) return;
    // SPA 換頁會把 body 裡的節點換掉，舊視窗已脫離文件，重建一個
    modalEl = null;
    modalInst = null;
    modalEl = el("div", { class: "modal fade", id: "aiSettingsModal", tabindex: "-1", "aria-labelledby": "aiSettingsTitle", "aria-hidden": "true" },
      el("div", { class: "modal-dialog modal-lg modal-dialog-scrollable" },
        el("div", { class: "modal-content" },
          el("div", { class: "modal-header" },
            el("h5", { class: "modal-title", id: "aiSettingsTitle" }, el("i", { class: "bi bi-stars me-2", "aria-hidden": "true" }), "AI 摘要設定"),
            el("button", { type: "button", class: "btn-close", "data-bs-dismiss": "modal", "aria-label": "關閉" })),
          el("div", { class: "modal-body", id: "aiSettingsBody" }),
          el("div", { class: "modal-footer" },
            el("button", { type: "button", class: "btn btn-secondary", "data-bs-dismiss": "modal" }, "關閉")))));
    document.body.append(modalEl);
    modalEl.addEventListener("hidden.bs.modal", () => {
      // 設定改過，閱覽檯的 AI 區塊跟著更新
      document.querySelectorAll(".desk-ai-slot").forEach((slot) => rerenderSlotsFor(slot.dataset.bookmarkId));
    });
  }

  window.openAiSettings = async function () {
    ensureModal();
    const body = modalEl.querySelector("#aiSettingsBody");
    body.replaceChildren(el("p", { class: "text-muted", text: "讀取中…" }));
    modalInst = modalInst || bootstrap.Modal.getOrCreateInstance(modalEl);
    modalInst.show();
    await loadStatus(true);
    renderSettings();
  };

  function renderSettings() {
    const body = modalEl.querySelector("#aiSettingsBody");
    if (!status) {
      body.replaceChildren(el("p", { class: "text-danger", text: "無法讀取 AI 設定，請稍後再試。" }));
      return;
    }
    if (status.loginRequired) {
      body.replaceChildren(el("p", { text: "登入後可設定自己的 AI 金鑰，並在閱覽檯用 AI 產生摘要。" }));
      return;
    }
    if (!status.enabled) {
      body.replaceChildren(el("p", { text: status.reason === "no-secret" ? "站長尚未開啟 AI 摘要。" : "這個站台沒有開放任何 AI 供應商。" }));
      return;
    }

    const frag = document.createDocumentFragment();
    frag.append(el("p", { class: "small text-muted", text: "金鑰由你自己提供，加密後存在伺服器，費用由你的 key 負擔；備份檔與公開頁面都不會包含金鑰。摘要在閱覽檯手動產生，不會自動執行。" }));

    // 預設供應商
    const defSel = el("select", { class: "form-select form-select-sm", id: "aiDefaultProvider", "aria-label": "預設供應商" });
    const ready = status.providers.filter((p) => p.hasKey && !p.keyBroken);
    if (!ready.length) defSel.append(el("option", { value: "", text: "（先在下方設定任一家金鑰）" }));
    ready.forEach((p) => defSel.append(el("option", { value: p.id, text: p.label, selected: status.prefs && status.prefs.provider === p.id })));
    defSel.disabled = !ready.length;
    defSel.addEventListener("change", async () => {
      if (!defSel.value) return;
      await api("/api/ai/prefs", "POST", { provider: defSel.value });
      await loadStatus(true);
      renderSettings();
      emitEvent("weblibrary:ai-updated");
    });
    frag.append(el("div", { class: "mb-3" }, el("label", { class: "form-label fw-semibold", for: "aiDefaultProvider", text: "預設供應商（閱覽檯的 AI 按鈕使用）" }), defSel));

    status.providers.forEach((p) => frag.append(buildProviderCard(p)));
    body.replaceChildren(frag);
  }

  function buildProviderCard(p) {
    const card = el("section", { class: "ai-provider-card", "aria-label": p.label });
    const msg = el("p", { class: "ai-provider-msg small mb-0", role: "status", "aria-live": "polite" });
    const setMsg = (text, bad) => {
      msg.textContent = text;
      msg.className = "ai-provider-msg small mb-0 " + (bad ? "text-danger" : "text-success");
    };

    let keyState;
    if (!p.needsKey) keyState = "不需要金鑰（站長在伺服器設定的本機模型）";
    else if (p.keyBroken) keyState = "金鑰已失效，請重新輸入";
    else if (p.hasKey) keyState = `已設定（…${p.last4}）`;
    else keyState = "尚未設定";
    card.append(el("h6", { class: "ai-provider-name" }, p.label, el("span", { class: "ai-provider-state" + (p.keyBroken ? " is-bad" : p.hasKey ? " is-ok" : ""), text: keyState })));

    if (p.needsKey) {
      const input = el("input", { type: "password", class: "form-control form-control-sm", autocomplete: "off", spellcheck: "false", "aria-label": `${p.label} API key`, placeholder: p.hasKey ? "輸入新的金鑰以更換" : "貼上 API key" });
      const save = el("button", { type: "button", class: "btn btn-sm btn-primary", text: "儲存金鑰" });
      save.addEventListener("click", async () => {
        const key = input.value.trim();
        if (!key) { setMsg("請先貼上金鑰", true); return; }
        save.disabled = true;
        const r = await api("/api/ai/key", "POST", { provider: p.id, key });
        save.disabled = false;
        if (r.data && r.data.ok) {
          input.value = "";
          await loadStatus(true);
          renderSettings();
          emitEvent("weblibrary:ai-updated");
        } else setMsg((r.data && r.data.error) || "儲存失敗", true);
      });
      card.append(el("div", { class: "input-group input-group-sm mb-2" }, input, save));
    }

    // 模型：下拉＋自訂
    const modelRow = el("div", { class: "d-flex flex-wrap gap-2 align-items-center mb-2" });
    const sel = el("select", { class: "form-select form-select-sm ai-model-select", "aria-label": `${p.label} 模型` });
    const known = p.models.slice();
    known.forEach((m) => sel.append(el("option", { value: m, text: m + ((p.unverifiedModels || []).includes(m) ? "（未確認）" : "") })));
    sel.append(el("option", { value: "__custom", text: "自訂模型名稱…" }));
    const custom = el("input", { type: "text", class: "form-control form-control-sm ai-model-custom", placeholder: "模型名稱", "aria-label": `${p.label} 自訂模型名稱`, maxlength: "100" });
    const cur = p.model || known[0] || "";
    if (known.includes(cur)) sel.value = cur;
    else { sel.value = "__custom"; custom.value = cur; }
    const syncCustom = () => { custom.hidden = sel.value !== "__custom"; };
    syncCustom();
    const chosenModel = () => (sel.value === "__custom" ? custom.value.trim() : sel.value);
    const saveModel = async () => {
      const m = chosenModel();
      if (!m) return;
      const r = await api("/api/ai/prefs", "POST", { provider: p.id, model: m, makeDefault: false });
      if (r.data && r.data.ok) {
        await loadStatus(true);
        emitEvent("weblibrary:ai-updated");
      } else setMsg((r.data && r.data.error) || "模型儲存失敗", true);
    };
    sel.addEventListener("change", () => { syncCustom(); if (sel.value !== "__custom") saveModel(); else custom.focus(); });
    custom.addEventListener("change", saveModel);
    modelRow.append(sel, custom);
    card.append(modelRow);
    if (p.id === "ollama" && !known.length) {
      card.append(el("p", { class: "small text-muted mb-2", text: "目前本機 Ollama 尚未安裝對應角色之模型（支援 Qwen / DeepSeek / GLM / Hunyuan / MiniMax 等）。" }));
    }

    const btns = el("div", { class: "d-flex flex-wrap gap-2 align-items-center" });
    const test = el("button", { type: "button", class: "btn btn-sm btn-outline-secondary", text: "測試連線" });
    test.disabled = p.needsKey && !p.hasKey;
    test.addEventListener("click", async () => {
      const m = chosenModel();
      if (!m) { setMsg("請先選擇模型", true); return; }
      test.disabled = true;
      setMsg("測試中…", false);
      const r = await api("/api/ai/test", "POST", { provider: p.id, model: m });
      test.disabled = false;
      if (r.data && r.data.ok) setMsg("連線成功", false);
      else setMsg((r.data && r.data.error) || "測試失敗", true);
    });
    btns.append(test);
    if (p.needsKey && p.hasKey) {
      const del = el("button", { type: "button", class: "btn btn-sm btn-outline-danger", text: "刪除金鑰" });
      del.addEventListener("click", async () => {
        if (!window.confirm(`確定刪除 ${p.label} 的金鑰？`)) return;
        await api("/api/ai/key/" + encodeURIComponent(p.id), "DELETE");
        await loadStatus(true);
        renderSettings();
        emitEvent("weblibrary:ai-updated");
      });
      btns.append(del);
    }
    card.append(btns, msg);
    return card;
  }

  // ---------- ACG 區的「AI 解說」（不是書籤：POST /api/ai/explain，結果不存伺服器，這頁記在記憶體） ----------
  const explainCache = new Map(); // "kind|title" → aiSummary
  let explainModal = null;

  function ensureExplainModal() {
    if (explainModal && explainModal.isConnected) return explainModal;
    explainModal = el("div", { class: "modal fade", id: "aiExplainModal", tabindex: "-1", "aria-labelledby": "aiExplainTitle", "aria-hidden": "true" },
      el("div", { class: "modal-dialog modal-dialog-centered modal-dialog-scrollable" },
        el("div", { class: "modal-content" },
          el("div", { class: "modal-header" },
            el("h5", { class: "modal-title text-truncate", id: "aiExplainTitle" }, "AI 解說"),
            el("button", { type: "button", class: "btn-close", "data-bs-dismiss": "modal", "aria-label": "關閉" })),
          el("div", { class: "modal-body", id: "aiExplainBody" }))));
    document.body.append(explainModal);
    // 從播放來源視窗（z-index 1065）裡開時，遮罩也要蓋過它，不然解說會跑到後面
    explainModal.addEventListener("show.bs.modal", () => {
      setTimeout(() => {
        const bds = document.querySelectorAll(".modal-backdrop");
        if (bds.length) bds[bds.length - 1].style.zIndex = "1072";
      }, 0);
    });
    return explainModal;
  }

  async function explain(info) {
    const kind = info && info.kind;
    const title = String((info && info.title) || "").trim();
    if (!title || !["anime", "manga", "video"].includes(kind)) return;
    const modal = ensureExplainModal();
    const body = modal.querySelector("#aiExplainBody");
    modal.querySelector("#aiExplainTitle").textContent = `AI 解說：${title}`;
    bootstrap.Modal.getOrCreateInstance(modal).show();

    const key = `${kind}|${title}`;
    const showCard = (s, withRegen) => {
      const nodes = [buildSummaryCard(s)];
      if (withRegen) {
        nodes.push(el("button", { type: "button", class: "btn btn-sm btn-outline-secondary mt-2", onclick: () => { explainCache.delete(key); explain(info); } },
          el("i", { class: "bi bi-arrow-repeat me-1", "aria-hidden": "true" }), "重新產生"));
      }
      body.replaceChildren(...nodes);
    };
    if (explainCache.has(key)) return showCard(explainCache.get(key), true);

    body.replaceChildren(el("p", { class: "text-muted", text: "讀取 AI 設定中…" }));
    await loadStatus(true);
    if (!status) return body.replaceChildren(note("無法讀取 AI 設定，請稍後再試。", "desk-ai-error"));
    if (status.loginRequired) return body.replaceChildren(note("登入後可設定自己的 AI 金鑰，用 AI 解說作品。"));
    if (!status.enabled) return body.replaceChildren(note(status.reason === "no-secret" ? "站長尚未開啟 AI 摘要。" : "這個站台沒有開放任何 AI 供應商。"));
    const def = usableDefault();
    if (!def) {
      return body.replaceChildren(
        note("設定自己的 API key 後，就能用 AI 解說作品。"),
        el("button", { type: "button", class: "btn btn-sm btn-primary", onclick: () => { bootstrap.Modal.getOrCreateInstance(modal).hide(); window.openAiSettings(); } },
          el("i", { class: "bi bi-key me-1", "aria-hidden": "true" }), "設定 AI 金鑰"));
    }
    body.replaceChildren(
      el("p", { class: "desk-ai-note", role: "status", "aria-live": "polite" },
        el("span", { class: "spinner-border spinner-border-sm me-2", "aria-hidden": "true" }),
        `${def.label}${def.model ? "／" + def.model : ""} 正在解說，可能需要 10～60 秒…`));
    emitEvent("weblibrary:ai-activity", { state: "thinking", message: `正在解說「${title.slice(0, 14)}」…` });
    try {
      const r = await api("/api/ai/explain", "POST", { kind, title, desc: String(info.desc || "").slice(0, 3000) });
      if (r.data && r.data.ok && r.data.aiSummary) {
        explainCache.set(key, r.data.aiSummary);
        if (modal.querySelector("#aiExplainTitle").textContent === `AI 解說：${title}`) showCard(r.data.aiSummary, true);
        emitEvent("weblibrary:ai-activity", { state: "happy", message: "AI 解說完成囉！" });
      } else {
        const errText = (r.data && r.data.error) || "AI 解說失敗，請稍後再試";
        body.replaceChildren(note(errText, "desk-ai-error"));
        emitEvent("weblibrary:ai-activity", { state: "troubled", message: errText });
      }
    } catch (_) {
      body.replaceChildren(note("連不上伺服器，請稍後再試", "desk-ai-error"));
      emitEvent("weblibrary:ai-activity", { state: "troubled", message: "連不上伺服器，請稍後再試" });
    }
  }

  window.AiSummary = { mount, explain };
  if (window.WLActions) {
    window.WLActions.register({
      openAiSettings: () => window.openAiSettings && window.openAiSettings(),
      explainAiSummary: (kind, title, desc) => explain({ kind, title, desc }),
      explainAiFromDataset: (kind, el) => {
        if (!el || !el.dataset) return;
        explain({ kind, title: el.dataset.title || "", desc: el.dataset.desc || "" });
      }
    });
  }
  // 提早載入一次狀態，讓閱覽檯第一次選書時就能直接畫出正確的按鈕
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => loadStatus());
  else loadStatus();
})();
