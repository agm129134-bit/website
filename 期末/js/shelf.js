/* ==========================================================================
 * js/shelf.js —— 階段 3D：公開書架唯讀頁（shelf.html?c=<24 字元代碼>）
 * --------------------------------------------------------------------------
 * 免登入呼叫 GET /api/public-shelf/:code，僅顯示公開書籤（不含筆記），
 * 所有外部文字一律以 textContent 或 escapeHtml 輸出。
 * ========================================================================== */
(function () {
  const CAT_LABELS = {
    all: "全部",
    web: "網頁",
    video: "影片",
    anime: "動漫",
    manga: "漫畫",
    other: "其他"
  };

  let allItems = [];
  let shelfMeta = { name: "匿名書架", updatedAt: null, count: 0 };
  let activeCat = "all";
  let searchQuery = "";

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeHost(url) {
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch (e) {
      return "";
    }
  }

  function formatDate(iso) {
    if (!iso) return "—";
    try {
      const d = new Date(iso);
      return d.toLocaleString("zh-TW", { hour12: false });
    } catch (e) {
      return "—";
    }
  }

  function renderError(title, msg) {
    const root = document.getElementById("publicShelfRoot");
    if (!root) return;
    root.innerHTML = `
      <div class="wl-public-shelf-hero text-center py-5">
        <i class="bi bi-lock fs-1 text-muted d-block mb-2" aria-hidden="true"></i>
        <h1 class="h4 fw-bold mb-2">${esc(title)}</h1>
        <p class="text-muted mb-0">${esc(msg)}</p>
      </div>`;
  }

  function renderCards() {
    const grid = document.getElementById("publicShelfGrid");
    const countEl = document.getElementById("publicShelfFilteredCount");
    if (!grid) return;

    const q = searchQuery.toLowerCase();
    const filtered = allItems.filter((it) => {
      if (activeCat !== "all" && it.category !== activeCat) return false;
      if (!q) return true;
      const tagsStr = Array.isArray(it.tags) ? it.tags.join(" ") : "";
      return (it.title || "").toLowerCase().includes(q)
        || (it.url || "").toLowerCase().includes(q)
        || tagsStr.toLowerCase().includes(q);
    });

    if (countEl) countEl.textContent = `顯示 ${filtered.length} / ${allItems.length} 筆`;

    if (filtered.length === 0) {
      // 第 38 項：整個書架是空的（擁有者沒勾任何公開分類）和「篩選後沒結果」分開說明
      grid.innerHTML = allItems.length === 0
        ? `<div class="text-center py-5 text-muted" style="grid-column:1/-1;">這個書架目前沒有公開的書籤。<br><span class="small">書架擁有者可能還沒在「公開書架設定」勾選要公開的分類。</span></div>`
        : `<div class="text-center py-5 text-muted" style="grid-column:1/-1;">沒有符合條件的公開項目。</div>`;
      return;
    }

    grid.innerHTML = filtered.map((it) => {
      const host = safeHost(it.url);
      const catLabel = CAT_LABELS[it.category] || "網頁";
      const tagsHtml = (it.tags || []).slice(0, 6).map((t) => `<span class="badge wl-p3d-count-badge">#${esc(t)}</span>`).join(" ");
      return `
        <a class="wl-public-card" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">
          ${it.cover ? `<img class="wl-public-card-cover" src="${esc(it.cover)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.display='none'">` : ""}
          <div class="wl-public-card-body">
            <div class="d-flex justify-content-between align-items-center gap-2">
              <span class="badge text-bg-secondary">${esc(catLabel)}</span>
              <span class="small text-muted text-truncate">${esc(host)}</span>
            </div>
            <h2 class="h6 fw-bold mb-0 mt-1" style="word-break:break-word;">${esc(it.title || "未命名網頁")}</h2>
            ${tagsHtml ? `<div class="d-flex flex-wrap gap-1 mt-auto pt-2">${tagsHtml}</div>` : ""}
          </div>
        </a>`;
    }).join("");
  }

  function renderPage() {
    const root = document.getElementById("publicShelfRoot");
    if (!root) return;
    document.title = `${shelfMeta.name} — Web Library 公開書架`;

    const presentCats = ["all", ...["web", "video", "anime", "manga", "other"].filter((c) => allItems.some((i) => i.category === c))];
    const pillsHtml = presentCats.map((c) =>
      `<button type="button" class="btn btn-sm ${c === activeCat ? "btn-primary" : "btn-outline-secondary"} rounded-pill" data-cat="${esc(c)}">${esc(CAT_LABELS[c] || c)}</button>`
    ).join("");

    root.innerHTML = `
      <header class="wl-public-shelf-hero">
        <div class="d-flex flex-wrap justify-content-between align-items-end gap-2">
          <div>
            <span class="badge text-bg-info mb-2"><i class="bi bi-globe2 me-1" aria-hidden="true"></i>唯讀公開書架</span>
            <h1 class="h4 fw-bold mb-1">${esc(shelfMeta.name)}</h1>
            <div class="small text-muted">共 ${allItems.length} 筆公開收藏 · 更新時間：${esc(formatDate(shelfMeta.updatedAt))}</div>
          </div>
          <div style="min-width:240px;flex:0 1 320px;">
            <input type="search" class="form-control form-control-sm" id="publicShelfSearch" placeholder="搜尋標題、網址或標籤…" />
          </div>
        </div>
        <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mt-3">
          <div class="d-flex flex-wrap gap-2" id="publicShelfCats">${pillsHtml}</div>
          <span class="small text-muted" id="publicShelfFilteredCount"></span>
        </div>
      </header>
      <section class="wl-public-shelf-grid" id="publicShelfGrid" aria-label="公開收藏清單"></section>
    `;

    const searchInput = root.querySelector("#publicShelfSearch");
    if (searchInput) {
      searchInput.addEventListener("input", () => {
        searchQuery = searchInput.value.trim();
        renderCards();
      });
    }
    root.querySelectorAll("#publicShelfCats button[data-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeCat = btn.dataset.cat;
        root.querySelectorAll("#publicShelfCats button[data-cat]").forEach((b) => {
          b.classList.toggle("btn-primary", b.dataset.cat === activeCat);
          b.classList.toggle("btn-outline-secondary", b.dataset.cat !== activeCat);
        });
        renderCards();
      });
    });

    renderCards();
  }

  async function init() {
    const themeBtn = document.getElementById("btnShelfThemeToggle");
    const themeIcon = document.getElementById("shelfThemeIcon");
    const syncIcon = () => {
      const dark = document.documentElement.getAttribute("data-theme") === "dark";
      if (themeIcon) themeIcon.className = dark ? "bi bi-sun-fill" : "bi bi-moon-stars-fill";
    };
    syncIcon();
    if (themeBtn) {
      themeBtn.addEventListener("click", () => {
        const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
        document.documentElement.setAttribute("data-theme", next);
        document.documentElement.setAttribute("data-bs-theme", next);
        try { sessionStorage.setItem("web_library_theme", next); } catch (e) {}
        syncIcon();
      });
    }

    const params = new URLSearchParams(window.location.search);
    const code = (params.get("c") || "").trim();
    if (!/^[A-Za-z0-9_-]{24}$/.test(code)) {
      renderError("找不到這個公開書架", "分享連結缺少有效代碼或格式不正確。");
      return;
    }

    try {
      const res = await fetch(`/api/public-shelf/${encodeURIComponent(code)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        // 第 38 項：404 時講清楚可能原因，而不是只說不存在
        renderError(
          res.status === 429 ? "請求過於頻繁" : "這個書架不在本站",
          res.status === 429
            ? (data && data.error) || "請一分鐘後再試。"
            : `本站（${location.host}）找不到這個公開書架。可能是：連結是在另一台伺服器產生的（公開書架只能在書籤所在的那台打開）、展示站資料已在重新部署時清空，或擁有者已關閉公開或重新產生了代碼。請向書架擁有者確認最新的公開連結。`
        );
        return;
      }
      shelfMeta = {
        name: data.name || "匿名書架",
        updatedAt: data.updatedAt || null,
        count: Number(data.count || 0)
      };
      allItems = Array.isArray(data.items) ? data.items : [];
      renderPage();
    } catch (e) {
      renderError("暫時無法連線", "讀取公開書架失敗，請稍後再試。");
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
