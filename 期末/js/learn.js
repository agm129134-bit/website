/* ==========================================================================
 * js/learn.js —— 階段 3D：Vue 3 學習站（內容包瀏覽器＋OWNER_USER 預設包後台）
 * --------------------------------------------------------------------------
 * 所有讀寫一律透過 /api/packs/* 後端 API，權限由後端判定。
 * ========================================================================== */
(function () {
  if (typeof Vue === "undefined") return;
  const { createApp } = Vue;

  // 階段 6 第 25 項：分享連結用站台設定的公開網址（PUBLIC_BASE_URL）；沒設定就用目前網址，
  // 若目前是本機／區網網址（localhost、127.x、10.x、192.168.x、172.16～31.x、*.local），提醒別人打不開
  let siteInfoPromise = null;
  function getSiteInfo() {
    if (!siteInfoPromise) siteInfoPromise = fetch("/api/site-info").then((r) => r.json()).catch(() => ({}));
    return siteInfoPromise;
  }
  function isLocalHostname(h) {
    h = String(h || "").toLowerCase().replace(/^\[|\]$/g, "");
    return h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h === "::1" || h === "0.0.0.0" ||
      /^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h);
  }

  function getStoredUser() {
    try {
      const u = JSON.parse(sessionStorage.getItem("currentUser") || "null");
      if (u && u.token) return u;
    } catch (e) {}
    try {
      const r = JSON.parse(localStorage.getItem("rememberedUser") || "null");
      if (r && r.user && r.user.token && (!r.expiresAt || Date.now() < r.expiresAt)) return r.user;
    } catch (e) {}
    return null;
  }

  function authHeaders(extra = {}) {
    const u = getStoredUser();
    const h = { ...extra };
    if (u && u.token) h["X-WL-Token"] = u.token;
    return h;
  }

  async function apiJson(url, opts = {}) {
    const headers = authHeaders(opts.headers || {});
    if (opts.body && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }
    const res = await fetch(url, { ...opts, headers });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, ok: res.ok, data };
  }

  createApp({
    data() {
      const u = getStoredUser();
      return {
        isLoggedIn: !!(u && u.token),
        shareBase: "",
        shareLocalOnly: false,
        currentUsername: (u && (u.name || u.username)) || "",
        isDark: document.documentElement.getAttribute("data-theme") === "dark",
        loading: true,
        busy: false,
        notice: null,
        systemPacks: [],
        myPacks: [],
        activeMode: "pack", // "pack" | "admin"
        activePackId: null,
        sharedPreview: null,
        sharedCode: "",
        itemSearch: "",

        // 編輯器 Modal
        editorForm: { id: null, name: "", description: "", items: [] },

        // 從書籤勾選 Modal
        pickerTargetPack: null,
        pickerNewName: "",
        pickerSearch: "",
        pickerLoading: false,
        pickerBookmarks: [],
        pickerSelectedIds: [],

        // 匯入 Modal
        importCode: "",

        // 分享 Modal
        shareTarget: null,

        // 站長預設包後台（僅 OWNER_USER）
        isAdmin: false,
        adminPacks: [],
        adminEditing: null,
        adminExportText: ""
      };
    },
    computed: {
      activePack() {
        const all = [...this.systemPacks, ...this.myPacks];
        return all.find((p) => p.id === this.activePackId) || all[0] || null;
      },
      displayPack() {
        if (this.sharedPreview) return this.sharedPreview;
        return this.activePack;
      },
      filteredItems() {
        const pack = this.displayPack;
        if (!pack || !Array.isArray(pack.items)) return [];
        const q = this.itemSearch.toLowerCase();
        if (!q) return pack.items;
        return pack.items.filter((it) =>
          (it.title || "").toLowerCase().includes(q) || (it.url || "").toLowerCase().includes(q)
        );
      },
      filteredPickerBookmarks() {
        const q = this.pickerSearch.toLowerCase();
        return this.pickerBookmarks.filter((b) => {
          if (!b || !/^https?:\/\//i.test(b.url || "")) return false;
          if (!q) return true;
          return (b.title || "").toLowerCase().includes(q) || (b.url || "").toLowerCase().includes(q);
        });
      }
    },
    async mounted() {
      getSiteInfo().then((site) => {
        this.shareBase = (site && site.publicBaseUrl) || "";
        this.shareLocalOnly = !this.shareBase && isLocalHostname(location.hostname);
      });
      await this.loadPacks();
      if (this.isLoggedIn) {
        this.checkAdminAccess();
      }
      const params = new URLSearchParams(window.location.search);
      const share = (params.get("share") || "").trim();
      if (share) {
        await this.loadSharedPack(share);
      }
    },
    methods: {
      showNotice(text, type = "success") {
        this.notice = { text, type };
      },
      toggleTheme() {
        this.isDark = !this.isDark;
        const t = this.isDark ? "dark" : "light";
        document.documentElement.setAttribute("data-bs-theme", t);
        document.documentElement.setAttribute("data-theme", t);
        try { sessionStorage.setItem("web_library_theme", t); } catch (e) {}
      },
      kindLabel(k) {
        return { link: "網頁", anime: "動畫", manga: "漫畫", novel: "小說" }[k] || "項目";
      },
      async loadPacks() {
        this.loading = true;
        try {
          const { ok, data } = await apiJson("/api/packs");
          if (ok && data.ok) {
            this.systemPacks = Array.isArray(data.system) ? data.system : [];
            this.myPacks = Array.isArray(data.mine) ? data.mine : [];
            if (!this.activePackId) {
              const first = this.myPacks[0] || this.systemPacks[0];
              if (first) this.activePackId = first.id;
            }
          }
        } catch (e) {
          this.showNotice("讀取內容包失敗，請稍後再試", "error");
        } finally {
          this.loading = false;
        }
      },
      async checkAdminAccess() {
        try {
          // 第 16 項：先問 admin/status（一律 200），是站長才讀預設包，避免非站長在 console 留 403
          const st = await apiJson("/api/packs/admin/status");
          if (!(st.ok && st.data && st.data.isOwner)) return;
          const { status, ok, data } = await apiJson("/api/packs/admin/system");
          if (status === 200 && ok && data.ok) {
            this.isAdmin = true;
            this.adminPacks = Array.isArray(data.packs) ? data.packs : [];
          }
        } catch (e) {}
      },
      selectPack(pack) {
        this.sharedPreview = null;
        this.activeMode = "pack";
        this.activePackId = pack.id;
        this.itemSearch = "";
      },
      async toggleSystemPack(pack, enabled) {
        pack.enabled = !!enabled;
        const enabledIds = this.systemPacks.filter((p) => p.enabled).map((p) => p.id);
        const { ok, data } = await apiJson("/api/packs/system-prefs", {
          method: "POST",
          body: JSON.stringify({ enabled: enabledIds })
        });
        if (!ok || !data.ok) {
          pack.enabled = !enabled;
          this.showNotice((data && data.error) || "更新預設包開關失敗", "error");
        } else {
          this.showNotice(enabled ? `已啟用預設包「${pack.name}」` : `已關閉預設包「${pack.name}」`);
        }
      },
      openItem(it, preferInSite) {
        if (!it || !it.url) return;
        if (preferInSite && window.SiteViewer && typeof window.SiteViewer.open === "function") {
          window.SiteViewer.open({ title: it.title || it.url, url: it.url });
        } else {
          window.open(it.url, "_blank", "noopener,noreferrer");
        }
      },
      openEditorModal(pack) {
        if (pack) {
          this.editorForm = {
            id: pack.id,
            name: pack.name || "",
            description: pack.description || "",
            items: (pack.items || []).map((it) => ({
              kind: it.kind || "link",
              title: it.title || "",
              url: it.url || ""
            }))
          };
        } else {
          this.editorForm = { id: null, name: "", description: "", items: [{ kind: "link", title: "", url: "" }] };
        }
        window.bootstrap.Modal.getOrCreateInstance(document.getElementById("packEditorModal")).show();
      },
      async saveEditorPack() {
        if (!this.editorForm.name) {
          this.showNotice("請輸入內容包名稱", "error");
          return;
        }
        const cleanItems = this.editorForm.items.filter((it) => it.title && it.url);
        this.busy = true;
        try {
          const payload = {
            id: this.editorForm.id || undefined,
            name: this.editorForm.name,
            description: this.editorForm.description,
            items: cleanItems
          };
          const { ok, data } = await apiJson("/api/packs", {
            method: "POST",
            body: JSON.stringify(payload)
          });
          if (!ok || !data.ok) {
            this.showNotice((data && data.error) || "儲存失敗", "error");
            return;
          }
          window.bootstrap.Modal.getOrCreateInstance(document.getElementById("packEditorModal")).hide();
          await this.loadPacks();
          if (data.pack && data.pack.id) this.activePackId = data.pack.id;
          this.activeMode = "pack";
          this.showNotice("內容包已儲存");
        } finally {
          this.busy = false;
        }
      },
      async openBookmarkPickerModal(targetPack) {
        this.pickerTargetPack = targetPack || null;
        this.pickerNewName = "";
        this.pickerSearch = "";
        this.pickerSelectedIds = [];
        this.pickerLoading = true;
        window.bootstrap.Modal.getOrCreateInstance(document.getElementById("bookmarkPickerModal")).show();
        try {
          const { ok, data } = await apiJson("/api/bookmarks");
          this.pickerBookmarks = ok && Array.isArray(data.bookmarks) ? data.bookmarks : [];
        } finally {
          this.pickerLoading = false;
        }
      },
      async confirmBookmarkPicker() {
        const picked = this.pickerBookmarks.filter((b) => this.pickerSelectedIds.includes(b.id));
        if (picked.length === 0) return;
        const newItems = picked.map((b) => ({
          kind: "link",
          title: b.title || b.url,
          url: b.url,
          cover: b.cover || ""
        }));

        this.busy = true;
        try {
          let payload;
          if (this.pickerTargetPack) {
            payload = {
              id: this.pickerTargetPack.id,
              name: this.pickerTargetPack.name,
              description: this.pickerTargetPack.description || "",
              items: [...(this.pickerTargetPack.items || []), ...newItems].slice(0, 200)
            };
          } else {
            const name = this.pickerNewName || `書籤精選包（${new Date().toLocaleDateString("zh-TW")}）`;
            payload = { name, description: "從個人書籤建立的內容包", items: newItems.slice(0, 200) };
          }
          const { ok, data } = await apiJson("/api/packs", {
            method: "POST",
            body: JSON.stringify(payload)
          });
          if (!ok || !data.ok) {
            this.showNotice((data && data.error) || "加入失敗", "error");
            return;
          }
          window.bootstrap.Modal.getOrCreateInstance(document.getElementById("bookmarkPickerModal")).hide();
          await this.loadPacks();
          if (data.pack && data.pack.id) this.activePackId = data.pack.id;
          this.showNotice(`已將 ${newItems.length} 筆書籤存入內容包`);
        } finally {
          this.busy = false;
        }
      },
      openImportModal() {
        this.importCode = "";
        window.bootstrap.Modal.getOrCreateInstance(document.getElementById("packImportModal")).show();
      },
      async importByCode() {
        if (!this.importCode) return;
        this.busy = true;
        try {
          const { ok, data } = await apiJson("/api/packs/import", {
            method: "POST",
            body: JSON.stringify({ code: this.importCode })
          });
          if (!ok || !data.ok) {
            this.showNotice((data && data.error) || "匯入失敗", "error");
            return;
          }
          window.bootstrap.Modal.getOrCreateInstance(document.getElementById("packImportModal")).hide();
          await this.loadPacks();
          if (data.pack && data.pack.id) this.activePackId = data.pack.id;
          this.showNotice(`已匯入「${data.pack.name}」至我的內容包`);
        } finally {
          this.busy = false;
        }
      },
      async importByFile(ev) {
        const file = ev.target.files && ev.target.files[0];
        if (!file) return;
        this.busy = true;
        try {
          const text = await file.text();
          const parsed = JSON.parse(text);
          const { ok, data } = await apiJson("/api/packs/import", {
            method: "POST",
            body: JSON.stringify({ json: parsed })
          });
          if (!ok || !data.ok) {
            this.showNotice((data && data.error) || "JSON 匯入失敗", "error");
            return;
          }
          window.bootstrap.Modal.getOrCreateInstance(document.getElementById("packImportModal")).hide();
          await this.loadPacks();
          if (data.pack && data.pack.id) this.activePackId = data.pack.id;
          const skipMsg = data.skipped ? `（略過 ${data.skipped} 筆不合法項目）` : "";
          this.showNotice(`已匯入「${data.pack.name}」${skipMsg}`);
        } catch (e) {
          this.showNotice("檔案格式不是有效的 JSON", "error");
        } finally {
          ev.target.value = "";
          this.busy = false;
        }
      },
      openShareModal(pack) {
        this.shareTarget = pack;
        window.bootstrap.Modal.getOrCreateInstance(document.getElementById("packShareModal")).show();
      },
      shareLinkFor(code) {
        return `${this.shareBase || location.origin}/learn.html?share=${encodeURIComponent(code)}`;
      },
      async togglePackShare(isPublic) {
        if (!this.shareTarget) return;
        this.busy = true;
        try {
          const { ok, data } = await apiJson(`/api/packs/${encodeURIComponent(this.shareTarget.id)}/share`, {
            method: "POST",
            body: JSON.stringify({ public: !!isPublic })
          });
          if (!ok || !data.ok) {
            this.showNotice((data && data.error) || "更新分享設定失敗", "error");
            return;
          }
          this.shareTarget.visibility = data.visibility;
          this.shareTarget.shareCode = data.shareCode;
          this.showNotice(isPublic ? "已開啟公開分享" : "已關閉公開分享（舊連結已失效）");
        } finally {
          this.busy = false;
        }
      },
      async regeneratePackShare() {
        if (!this.shareTarget || !confirm("確定要重新產生分享碼？舊的分享連結將立刻失效。")) return;
        this.busy = true;
        try {
          const { ok, data } = await apiJson(`/api/packs/${encodeURIComponent(this.shareTarget.id)}/share`, {
            method: "POST",
            body: JSON.stringify({ public: true, regenerate: true })
          });
          if (ok && data.ok) {
            this.shareTarget.shareCode = data.shareCode;
            this.showNotice("已產生新的分享碼");
          }
        } finally {
          this.busy = false;
        }
      },
      async exportPackJson(pack) {
        const { ok, data } = await apiJson(`/api/packs/${encodeURIComponent(pack.id)}/export`);
        if (!ok || !data || !data.pack) {
          this.showNotice((data && data.error) || "匯出失敗", "error");
          return;
        }
        this.downloadText(`${pack.name || "pack"}.json`, JSON.stringify(data, null, 2));
      },
      async deleteMyPack(pack) {
        if (!confirm(`確定要刪除內容包「${pack.name}」？此操作無法復原。`)) return;
        this.busy = true;
        try {
          const { ok, data } = await apiJson(`/api/packs/${encodeURIComponent(pack.id)}`, { method: "DELETE" });
          if (!ok || !data.ok) {
            this.showNotice((data && data.error) || "刪除失敗", "error");
            return;
          }
          this.activePackId = null;
          await this.loadPacks();
          this.showNotice("已刪除內容包");
        } finally {
          this.busy = false;
        }
      },
      async loadSharedPack(code) {
        const { ok, data } = await apiJson(`/api/packs/shared/${encodeURIComponent(code)}`);
        if (ok && data.ok && data.pack) {
          this.sharedPreview = data.pack;
          this.sharedCode = code;
          this.activeMode = "pack";
        } else {
          this.showNotice((data && data.error) || "找不到這個分享內容包或分享已關閉", "error");
        }
      },
      async importSharedPreview() {
        if (!this.sharedCode) return;
        this.importCode = this.sharedCode;
        await this.importByCode();
        this.closeSharedPreview();
      },
      closeSharedPreview() {
        this.sharedPreview = null;
        this.sharedCode = "";
        history.replaceState(null, "", "learn.html");
      },
      openAdminView() {
        this.sharedPreview = null;
        this.activeMode = "admin";
        if (!this.adminEditing && this.adminPacks.length > 0) {
          this.startAdminPackEdit(this.adminPacks[0]);
        }
      },
      startAdminPackEdit(sp) {
        if (sp) {
          this.adminEditing = {
            _existing: true,
            id: sp.id,
            name: sp.name || "",
            description: sp.description || "",
            items: (sp.items || []).map((it) => ({ kind: it.kind || "link", title: it.title || "", url: it.url || "" }))
          };
        } else {
          this.adminEditing = {
            _existing: false,
            id: "sys_custom_" + Math.random().toString(36).slice(2, 6),
            name: "",
            description: "",
            items: [{ kind: "link", title: "", url: "" }]
          };
        }
      },
      async saveAdminPack() {
        if (!this.adminEditing || !this.adminEditing.id || !this.adminEditing.name) {
          this.showNotice("請填寫預設包 ID 與名稱", "error");
          return;
        }
        this.busy = true;
        try {
          const payload = {
            id: this.adminEditing.id,
            name: this.adminEditing.name,
            description: this.adminEditing.description,
            items: this.adminEditing.items.filter((it) => it.title && it.url)
          };
          const { ok, data } = await apiJson("/api/packs/admin/system", {
            method: "POST",
            body: JSON.stringify(payload)
          });
          if (!ok || !data.ok) {
            this.showNotice((data && data.error) || "儲存預設包失敗", "error");
            return;
          }
          await this.checkAdminAccess();
          await this.loadPacks();
          this.showNotice("系統預設包已更新（版本 +1）");
        } finally {
          this.busy = false;
        }
      },
      async exportAdminDefaults() {
        this.busy = true;
        try {
          const res = await fetch("/api/packs/admin/export-defaults", { headers: authHeaders() });
          const text = await res.text();
          if (!res.ok) {
            this.showNotice("匯出預設檔失敗", "error");
            return;
          }
          this.adminExportText = text;
        } finally {
          this.busy = false;
        }
      },
      async copyText(text, okMsg) {
        try {
          await navigator.clipboard.writeText(text);
          this.showNotice(okMsg || "已複製");
        } catch (e) {
          this.showNotice("無法自動複製，請手動選取複製", "error");
        }
      },
      downloadText(filename, content) {
        const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    }
  }).mount("#learnApp");
})();
