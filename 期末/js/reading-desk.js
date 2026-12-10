// ================================================================
// reading-desk.js — 階段 3B「閱覽檯改版」
// ----------------------------------------------------------------
// 做什麼：
//   1. renderSummary(el, item)：選中書時在閱覽檯顯示「內容摘要」（自動擷取，非 AI 產生），
//      並於區塊底部保留 .desk-ai-slot 交給 window.AiSummary.mount() 掛載 AI 摘要介面。
//   2. renderRecent(el)：沒選書時在閱覽檯顯示「最近閱覽」清單（最多 8 筆，共用 getRecentReading），
//      點書籤項目把該書放上閱覽檯，點漫畫／小說／動畫／影片直接續看。
// 設計重點：
//   - 所有外部文字一律走 textContent，絕不使用 innerHTML，防範 XSS。
//   - renderSummary / renderRecent 皆先同步畫出快取或載入中狀態，避免 renderBookmarks 重畫時閃爍或遺失焦點。
//   - 依 Q15：選中書後停留 500ms 才發 /api/reader/extract；本頁 LRU 快取上限 100 筆；
//     錯誤結果不快取；同一網址請求中不重送；非同步回應前驗證 el 仍在文件且仍為同一本書。
//   - aria-live="polite" 僅掛在狀態文字節點，避免整塊摘要重複報讀。
// 對外介面：
//   window.ReadingDesk = { renderSummary(el, item), renderRecent(el) }
// ================================================================
(function () {
  "use strict";

  const EXTRACT_ENDPOINT = "/api/reader/extract";
  const FETCH_TIMEOUT_MS = 20000;
  const DEBOUNCE_MS = 500;
  const CACHE_MAX_ENTRIES = 100;
  const RECENT_LIMIT = 8;

  // 各種類別在「最近閱覽」清單上的標籤與圖示（與 continue-reading.js 一致）
  const RECENT_KIND = {
    bookmark: { label: "網頁", icon: "bi-globe2" },
    manga: { label: "漫畫", icon: "bi-journal-richtext" },
    novel: { label: "小說", icon: "bi-book-half" },
    anime: { label: "動畫", icon: "bi-play-btn" },
    video: { label: "影片", icon: "bi-camera-video" },
  };

  // 本頁有效的 LRU 快取（網址 → 擷取結果，上限 100 筆；錯誤結果不快取）
  const summaryCache = new Map();

  // 進行中的請求表（網址 → Promise），避免同一網址重複發送請求
  const inFlight = new Map();

  // 停留 500ms 防抖排程狀態（快速切換書本時只抓最後停留的那一本）
  let pendingJob = null; // { timer, bookmarkId, url, el, bodyEl, item, seq }

  // 紀錄「目前打開中這本書」最近一次未快取的錯誤狀態，供 renderBookmarks() 原地重畫時保留重試鈕與焦點；
  // 只要切換到別本書、收起閱覽檯或按下重試就會立即清除（不當成快取）。
  let activeErrorState = null; // { bookmarkId, url, message, canRetry }

  // 單調遞增序號，避免同一個容器反覆重畫時被舊的非同步回呼覆蓋
  let renderSeqCounter = 0;

  /** 建立 DOM 元素的簡便函式（外部文字一律用 textContent） */
  function createEl(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  /** 取得書籤的有效分類（優先共用 app.js 的 getBookmarkCategory） */
  function getCategory(item) {
    if (!item) return "other";
    if (typeof window.getBookmarkCategory === "function") {
      try {
        return window.getBookmarkCategory(item);
      } catch (_) {}
    }
    return String(item.category || "").trim().toLowerCase() || "other";
  }

  /** 檢查是否為可擷取的 http / https 網址 */
  function isHttpUrl(url) {
    return typeof url === "string" && /^https?:\/\//i.test(url.trim());
  }

  /** 檢查是否為可安全顯示的封面來源（http/https 或本站書籤截圖路徑） */
  function safeCoverSrc(cover) {
    if (typeof cover !== "string") return "";
    const trimmed = cover.trim();
    if (!trimmed) return "";
    if (/^https?:\/\//i.test(trimmed)) {
      return trimmed.replace(/^http:\/\//i, "https://");
    }
    if (/^\/api\/bookmarks\/screenshot\/[0-9a-f]{32}\.(?:jpg|png|webp)$/i.test(trimmed)) {
      return trimmed;
    }
    return "";
  }

  /** 查詢 LRU 快取（命中時更新順序到尾端） */
  function getCachedSummary(url) {
    if (!summaryCache.has(url)) return null;
    const entry = summaryCache.get(url);
    summaryCache.delete(url);
    summaryCache.set(url, entry);
    return entry;
  }

  /** 寫入 LRU 快取（超過 100 筆淘汰最久未使用的一筆） */
  function setCachedSummary(url, entry) {
    if (summaryCache.has(url)) summaryCache.delete(url);
    summaryCache.set(url, entry);
    while (summaryCache.size > CACHE_MAX_ENTRIES) {
      const oldestKey = summaryCache.keys().next().value;
      summaryCache.delete(oldestKey);
    }
  }

  /** 取消尚未發出的 500ms 防抖排程 */
  function clearPendingJob() {
    if (pendingJob) {
      clearTimeout(pendingJob.timer);
      pendingJob = null;
    }
  }

  /** 相對時間格式化（與 continue-reading.js 一致） */
  function relTime(ms) {
    if (!Number.isFinite(ms) || ms <= 0) return "";
    const diff = Math.max(0, Date.now() - ms);
    const min = Math.floor(diff / 60000);
    if (min < 1) return "剛剛";
    if (min < 60) return `${min} 分鐘前`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr} 小時前`;
    const day = Math.floor(hr / 24);
    if (day === 1) return "昨天";
    if (day < 7) return `${day} 天前`;
    const d = new Date(ms);
    return `${d.getMonth() + 1}/${d.getDate()}`;
  }

  /** 整理後端回傳的 summary 欄位 */
  function normalizeSummaryData(json) {
    if (!json || !json.ok) {
      const reason = json && typeof json.reason === "string" ? json.reason : "no-article";
      return {
        status: "no-article",
        reason,
        // 對方網站暫時回應 4xx/5xx（http-error）屬於錯誤，不快取；no-article / not-html 可快取
        cacheable: reason !== "http-error",
      };
    }
    const raw = json.summary || {};
    const text = typeof raw.text === "string" ? raw.text.trim() : "";
    const sentences = Array.isArray(raw.sentences)
      ? raw.sentences
          .map((s) => (typeof s === "string" ? s.trim() : ""))
          .filter(Boolean)
          .slice(0, 3)
      : [];

    if (!text && sentences.length === 0) {
      return { status: "no-article", reason: "empty-summary", cacheable: true };
    }
    return {
      status: "ok",
      text,
      sentences,
      method: typeof raw.method === "string" ? raw.method : "",
      cacheable: true,
    };
  }

  /**
   * 實際呼叫 GET /api/reader/extract?url=...
   * 同一網址請求中會共用同一個 Promise，不重複送出。
   */
  function requestExtract(url) {
    if (inFlight.has(url)) return inFlight.get(url);

    const task = (async () => {
      // 階段 6（第 13c 項）：與 site-viewer.js 共用 /api/reader/extract 前端快取，減少限流消耗
      const sharedCache = (window.__wlExtractJsonCache = window.__wlExtractJsonCache || new Map());
      let json = sharedCache.has(url) ? sharedCache.get(url) : null;
      let res = null;
      if (!json) {
        try {
          const opts = {};
          if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
            opts.signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
          }
          res = await fetch(`${EXTRACT_ENDPOINT}?url=${encodeURIComponent(url)}`, opts);
        } catch (_) {
          return {
            status: "error",
            message: "暫時無法擷取摘要",
            canRetry: true,
            cacheable: false,
          };
        }

        if (res.status === 429) {
          return {
            status: "error",
            message: "擷取太頻繁，請一分鐘後再試",
            canRetry: true,
            cacheable: false,
          };
        }
        if (res.status === 403) {
          return {
            status: "error",
            message: "這個網址不允許擷取",
            canRetry: false,
            cacheable: false,
          };
        }

        try {
          json = await res.json();
        } catch (_) {
          json = null;
        }

        if (!res.ok || !json || typeof json !== "object") {
          return {
            status: "error",
            message: "暫時無法擷取摘要",
            canRetry: true,
            cacheable: false,
          };
        }
        if (json.ok) {
          if (sharedCache.size >= CACHE_MAX_ENTRIES) {
            const oldestKey = sharedCache.keys().next().value;
            if (oldestKey !== undefined) sharedCache.delete(oldestKey);
          }
          sharedCache.set(url, json);
        }
      }

      const normalized = normalizeSummaryData(json);
      if (normalized.cacheable) {
        setCachedSummary(url, normalized);
      }
      return normalized;
    })().finally(() => {
      inFlight.delete(url);
    });

    inFlight.set(url, task);
    return task;
  }

  /** 確認非同步結果回來時，el 仍在文件內、仍為同一本書且未被更新的繪製取代 */
  function isStillCurrent(el, bookmarkId, url, seq) {
    if (!el || !el.isConnected) return false;
    if (el.dataset.bookmarkId !== bookmarkId) return false;
    if (el.dataset.summaryUrl !== url) return false;
    if (el._deskRenderSeq !== seq) return false;
    return true;
  }

  /** 在 .desk-summary-body 內更新為「載入中」狀態（不碰 .desk-ai-slot） */
  function paintLoading(bodyEl) {
    const statusEl = ensureStatusEl(bodyEl);
    clearBodyExceptStatus(bodyEl, statusEl);
    statusEl.hidden = false;
    statusEl.className = "desk-summary-status is-loading";
    statusEl.textContent = "正在擷取內容摘要…";

    const skel = createEl("div", "desk-summary-skeleton");
    skel.setAttribute("aria-hidden", "true");
    skel.append(
      createEl("span", "desk-summary-skel-line"),
      createEl("span", "desk-summary-skel-line"),
      createEl("span", "desk-summary-skel-line is-short")
    );
    bodyEl.appendChild(skel);
  }

  /** 在 .desk-summary-body 內更新為純訊息狀態（筆記、無網址、抓不到正文） */
  function paintNotice(bodyEl, message) {
    const statusEl = ensureStatusEl(bodyEl);
    clearBodyExceptStatus(bodyEl, statusEl);
    statusEl.hidden = false;
    statusEl.className = "desk-summary-status is-notice";
    statusEl.textContent = message;
  }

  /** 在 .desk-summary-body 內更新為錯誤狀態，必要時附上重試鈕（固定 id="deskSummaryRetry"） */
  function paintError(bodyEl, message, canRetry, onRetry) {
    const statusEl = ensureStatusEl(bodyEl);
    clearBodyExceptStatus(bodyEl, statusEl);
    statusEl.hidden = false;
    statusEl.className = "desk-summary-status is-error";
    statusEl.textContent = message;

    if (canRetry) {
      const actions = createEl("div", "desk-summary-error-actions");
      const retryBtn = createEl("button", "desk-summary-retry", "重試");
      retryBtn.type = "button";
      retryBtn.id = "deskSummaryRetry";
      retryBtn.addEventListener("click", onRetry);
      actions.appendChild(retryBtn);
      bodyEl.appendChild(actions);
    }
  }

  /** 在 .desk-summary-body 內畫出成功的摘要內容與重點清單（全部用 textContent） */
  function paintSummaryContent(bodyEl, data) {
    const statusEl = ensureStatusEl(bodyEl);
    clearBodyExceptStatus(bodyEl, statusEl);
    // 摘要成功時不經由 live region 唸整段長文，靜默清空狀態節點
    statusEl.hidden = true;
    statusEl.className = "desk-summary-status";
    statusEl.textContent = "";

    const content = createEl("div", "desk-summary-content");
    const hasPoints = Array.isArray(data.sentences) && data.sentences.length > 0;
    // 階段 6（第 13b 項）：extractive 模式段落與重點清單內容重複，有重點時只列重點節省側欄空間
    const skipRedundantParagraph = data.method === "extractive" && hasPoints;
    if (data.text && !skipRedundantParagraph) {
      content.appendChild(createEl("p", "desk-summary-text", data.text));
    }
    if (hasPoints) {
      const ul = createEl("ul", "desk-summary-points");
      ul.setAttribute("aria-label", "摘要重點");
      data.sentences.slice(0, 3).forEach((sentence) => {
        ul.appendChild(createEl("li", null, sentence));
      });
      content.appendChild(ul);
    }
    bodyEl.appendChild(content);
  }

  /** 取得或建立專用的 aria-live="polite" 狀態節點（保留原節點讓讀屏正確播報狀態變化） */
  function ensureStatusEl(bodyEl) {
    let statusEl = bodyEl.querySelector(".desk-summary-status");
    if (!statusEl) {
      statusEl = createEl("p", "desk-summary-status");
      statusEl.setAttribute("aria-live", "polite");
      bodyEl.appendChild(statusEl);
    }
    return statusEl;
  }

  /** 清空 .desk-summary-body 內除狀態節點外的其他子元素 */
  function clearBodyExceptStatus(bodyEl, statusEl) {
    Array.from(bodyEl.children).forEach((child) => {
      if (child !== statusEl) child.remove();
    });
  }

  /** 將擷取結果套用到目前的摘要容器 */
  function applyExtractOutcome(el, bodyEl, item, bookmarkId, url, seq, outcome) {
    if (!isStillCurrent(el, bookmarkId, url, seq)) return;

    if (outcome.status === "ok") {
      if (activeErrorState && activeErrorState.bookmarkId === bookmarkId && activeErrorState.url === url) {
        activeErrorState = null;
      }
      paintSummaryContent(bodyEl, outcome);
      return;
    }

    if (outcome.status === "no-article") {
      if (activeErrorState && activeErrorState.bookmarkId === bookmarkId && activeErrorState.url === url) {
        activeErrorState = null;
      }
      paintNotice(bodyEl, "這頁抓不到可閱讀的正文");
      return;
    }

    // 錯誤結果不進 summaryCache，只記錄在目前這本書的暫時錯誤狀態以便原地重畫保留重試鈕
    activeErrorState = {
      bookmarkId,
      url,
      message: outcome.message || "暫時無法擷取摘要",
      canRetry: Boolean(outcome.canRetry),
    };
    paintError(bodyEl, activeErrorState.message, activeErrorState.canRetry, () => {
      retrySummary(el, bodyEl, item, bookmarkId, url);
    });
  }

  /** 按下「重試」按鈕：立刻重新擷取（不再等 500ms） */
  function retrySummary(el, bodyEl, item, bookmarkId, url) {
    if (!el || !el.isConnected || el.dataset.bookmarkId !== bookmarkId) return;
    clearPendingJob();
    activeErrorState = null;
    const seq = ++renderSeqCounter;
    el._deskRenderSeq = seq;
    paintLoading(bodyEl);
    requestExtract(url).then((outcome) => {
      applyExtractOutcome(el, bodyEl, item, bookmarkId, url, seq, outcome);
    });
  }

  /**
   * 畫出閱覽檯「內容摘要」區塊（同步畫出骨架與 AI 插槽，再視情況非同步補摘要）。
   * @param {HTMLElement} el #deskSummary 容器
   * @param {Object} item 書籤物件
   */
  function renderSummary(el, item) {
    if (!el) return;
    if (!item || typeof item !== "object") {
      clearPendingJob();
      activeErrorState = null;
      el.replaceChildren();
      return;
    }

    const bookmarkId = item.id != null ? String(item.id) : "";
    const url = typeof item.url === "string" ? item.url.trim() : "";
    const seq = ++renderSeqCounter;

    // 換了另一本書或網址變更時，清掉舊書的暫時錯誤狀態與待送排程
    if (
      activeErrorState &&
      (activeErrorState.bookmarkId !== bookmarkId || activeErrorState.url !== url)
    ) {
      activeErrorState = null;
    }
    if (
      pendingJob &&
      (pendingJob.bookmarkId !== bookmarkId || pendingJob.url !== url)
    ) {
      clearPendingJob();
    }

    el.classList.add("desk-summary");
    el.dataset.bookmarkId = bookmarkId;
    el.dataset.summaryUrl = url;
    el._deskRenderSeq = seq;
    if (!el.getAttribute("aria-label")) {
      el.setAttribute("aria-label", "內容摘要");
    }

    // 1. 建立標題列
    const head = createEl("div", "desk-summary-head");
    const title = createEl("h4", "desk-summary-title");
    const titleIcon = createEl("i", "bi bi-text-paragraph");
    titleIcon.setAttribute("aria-hidden", "true");
    title.append(titleIcon, document.createTextNode(" 內容摘要"));
    const badge = createEl("span", "desk-summary-badge", "自動擷取，非 AI 產生");
    head.append(title, badge);

    // 2. 建立摘要內容區與 AI 摘要插槽（分開放置，非同步更新摘要時不會動到 AI 插槽）
    const bodyEl = createEl("div", "desk-summary-body");
    const aiSlot = createEl("div", "desk-ai-slot");

    el.replaceChildren(head, bodyEl, aiSlot);

    // 3. 依書籤分類與網址決定同步顯示與非同步擷取行為
    const category = getCategory(item);
    if (category === "note") {
      clearPendingJob();
      paintNotice(bodyEl, "筆記本身就是內容");
    } else if (!isHttpUrl(url)) {
      clearPendingJob();
      paintNotice(bodyEl, "這本書沒有網址，無法擷取摘要");
    } else {
      const cached = getCachedSummary(url);
      if (cached) {
        clearPendingJob();
        if (cached.status === "ok") {
          paintSummaryContent(bodyEl, cached);
        } else {
          paintNotice(bodyEl, "這頁抓不到可閱讀的正文");
        }
      } else if (
        activeErrorState &&
        activeErrorState.bookmarkId === bookmarkId &&
        activeErrorState.url === url
      ) {
        // 同一本書原地重畫（例如 renderBookmarks keepFocus）：保留錯誤訊息與 #deskSummaryRetry
        clearPendingJob();
        paintError(bodyEl, activeErrorState.message, activeErrorState.canRetry, () => {
          retrySummary(el, bodyEl, item, bookmarkId, url);
        });
      } else if (inFlight.has(url)) {
        // 同一網址請求中：不重送，同步顯示載入中並掛上既有請求的完成回呼
        clearPendingJob();
        paintLoading(bodyEl);
        inFlight.get(url).then((outcome) => {
          applyExtractOutcome(el, bodyEl, item, bookmarkId, url, seq, outcome);
        });
      } else {
        // 尚未快取也未在請求中：同步顯示載入中，停留 500ms 後才發請求（依 Q15）
        paintLoading(bodyEl);
        if (pendingJob && pendingJob.bookmarkId === bookmarkId && pendingJob.url === url) {
          // 同一本書在 500ms 內被原地重畫：沿用原計時器，只把目標容器換成最新節點
          pendingJob.el = el;
          pendingJob.bodyEl = bodyEl;
          pendingJob.item = item;
          pendingJob.seq = seq;
        } else {
          const job = {
            bookmarkId,
            url,
            el,
            bodyEl,
            item,
            seq,
            timer: null,
          };
          job.timer = setTimeout(() => {
            if (pendingJob !== job) return;
            pendingJob = null;
            if (!isStillCurrent(job.el, job.bookmarkId, job.url, job.seq)) return;
            const cachedNow = getCachedSummary(job.url);
            if (cachedNow) {
              applyExtractOutcome(job.el, job.bodyEl, job.item, job.bookmarkId, job.url, job.seq, cachedNow);
              return;
            }
            requestExtract(job.url).then((outcome) => {
              applyExtractOutcome(job.el, job.bodyEl, job.item, job.bookmarkId, job.url, job.seq, outcome);
            });
          }, DEBOUNCE_MS);
          pendingJob = job;
        }
      }
    }

    // 4. 畫完立刻同步掛載 Claude 的 AI 摘要插槽（本模組不寫任何 AI 按鈕邏輯）
    if (window.AiSummary && typeof window.AiSummary.mount === "function") {
      window.AiSummary.mount(aiSlot, item);
    }
  }

  /**
   * 沒選書時在閱覽檯同步畫出「最近閱覽」清單（最多 8 筆，依 Q16）。
   * 沒有任何紀錄時清空 el 並回傳 false，讓 app.js 顯示「閱覽檯空著」。
   * @param {HTMLElement} el #deskRecent 容器
   * @returns {boolean} 有資料回傳 true，無資料回傳 false
   */
  function renderRecent(el) {
    clearPendingJob();
    activeErrorState = null;

    if (!el) return false;

    const rawItems =
      typeof window.getRecentReading === "function"
        ? window.getRecentReading(RECENT_LIMIT)
        : [];
    const items = Array.isArray(rawItems)
      ? rawItems.filter((it) => it && typeof it === "object").slice(0, RECENT_LIMIT)
      : [];

    const deskEl = el.closest ? el.closest(".reading-desk") : document.getElementById("readingDesk");
    if (items.length === 0) {
      el.replaceChildren();
      if (deskEl) deskEl.classList.remove("has-recent");
      return false;
    }
    // 階段 6（第 13a 項）：同步切換 .reading-desk.has-recent，不依賴舊瀏覽器不支援的 :has()
    if (deskEl && !deskEl.classList.contains("has-book")) {
      deskEl.classList.add("has-recent");
    }

    el.classList.add("desk-recent");

    const frag = document.createDocumentFragment();

    const head = createEl("div", "desk-recent-head");
    const heading = createEl("h3", "desk-recent-title");
    const headingIcon = createEl("i", "bi bi-clock-history");
    headingIcon.setAttribute("aria-hidden", "true");
    heading.append(headingIcon, document.createTextNode(" 最近閱覽"));
    const count = createEl("span", "desk-recent-count", `${items.length} 筆`);
    head.append(heading, count);
    frag.appendChild(head);

    const ul = createEl("ul", "desk-recent-list");
    ul.setAttribute("aria-label", "最近閱覽清單");

    items.forEach((it) => {
      if (!it || typeof it !== "object") return;
      const kind = RECENT_KIND[it.kind] || RECENT_KIND.bookmark;
      const timeText = relTime(it.time);
      const titleText = String(it.title || "（未命名）");
      const progressText = it.progress ? String(it.progress) : "";

      const li = createEl("li", "desk-recent-row");
      const btn = createEl("button", "desk-recent-item");
      btn.type = "button";
      btn.dataset.kind = it.kind || "bookmark";

      const actionLabel = it.kind === "bookmark" ? "在閱覽檯查看" : "繼續";
      const ariaParts = [
        `${actionLabel}${kind.label}：${titleText}`,
        progressText,
        timeText,
      ].filter(Boolean);
      btn.setAttribute("aria-label", ariaParts.join("，"));

      // 左側小封面或分類圖示
      const cover = createEl("span", "desk-recent-cover");
      cover.setAttribute("aria-hidden", "true");
      const icon = createEl("i", `bi ${kind.icon}`);
      cover.appendChild(icon);
      const coverUrl = safeCoverSrc(it.cover);
      if (coverUrl) {
        const img = document.createElement("img");
        img.alt = "";
        img.loading = "lazy";
        img.referrerPolicy = "no-referrer";
        img.addEventListener("error", () => img.remove());
        img.src = coverUrl;
        cover.appendChild(img);
      }

      // 右側標題、類別標籤、進度與相對時間
      const body = createEl("span", "desk-recent-body");
      const name = createEl("span", "desk-recent-name", titleText);
      const meta = createEl("span", "desk-recent-meta");
      meta.appendChild(createEl("span", "desk-recent-kind", kind.label));
      if (progressText) {
        meta.appendChild(createEl("span", "desk-recent-progress", progressText));
      }
      if (timeText) {
        meta.appendChild(createEl("span", "desk-recent-time", timeText));
      }
      body.append(name, meta);

      btn.append(cover, body);
      btn.addEventListener("click", () => {
        if (it.kind === "bookmark") {
          if (it.bookmarkId && typeof window.openShelfBook === "function") {
            window.openShelfBook(it.bookmarkId);
          }
          return;
        }
        if (typeof it.open === "function") {
          it.open(btn);
        }
      });

      li.appendChild(btn);
      ul.appendChild(li);
    });

    frag.appendChild(ul);
    frag.appendChild(
      createEl(
        "p",
        "desk-recent-hint",
        "點書籤會放上閱覽檯，點漫畫、小說、動畫或影片會直接續看。"
      )
    );

    el.replaceChildren(frag);
    return true;
  }

  // ==================== 階段 6 第 18 項：閱覽檯空著時「隨機推薦一本」 ====================
  // 原本空著時顯示「最近閱覽」，和主頁「繼續閱讀」重複；改成從館藏抽一本，優先挑很久沒開、從沒點過的書。
  // 抽中的書記在 sessionStorage，書架重畫時不會一直換；按「換一本」或那本書被刪掉才重抽。
  const PICK_KEY = "web_library_desk_pick";
  const PICK_KIND = {
    web: { label: "網頁", icon: "bi-globe2" },
    video: { label: "影片", icon: "bi-camera-video" },
    anime: { label: "動畫", icon: "bi-play-btn" },
    manga: { label: "漫畫／小說", icon: "bi-journal-richtext" },
    novel: { label: "小說", icon: "bi-book-half" },
    resource: { label: "資源", icon: "bi-gem" },
    note: { label: "筆記", icon: "bi-journal-text" },
    other: { label: "其他", icon: "bi-bookmark" },
  };
  const DAY_MS = 24 * 60 * 60 * 1000;

  function getAllBookmarks() {
    try {
      const st = typeof state !== "undefined" ? state : window.state;
      return st && Array.isArray(st.bookmarks) ? st.bookmarks.filter((b) => b && b.id) : [];
    } catch (_) {
      return [];
    }
  }

  function lastTouchMs(b) {
    const t = Date.parse(b.lastVisited || "") || Date.parse(b.createdAt || "") || 0;
    return Number.isFinite(t) ? t : 0;
  }

  // 權重：距離上次閱覽（沒有就用入館日）越久越重，從沒點過再加倍
  function weightOf(b, now) {
    const days = Math.max(0, (now - lastTouchMs(b)) / DAY_MS);
    let w = 1 + Math.min(days, 365);
    if (!b.clicks) w *= 2;
    return w;
  }

  function drawPick(list, excludeId) {
    const pool = list.filter((b) => b.id !== excludeId);
    const src = pool.length ? pool : list;
    if (!src.length) return null;
    const now = Date.now();
    const weights = src.map((b) => weightOf(b, now));
    let r = Math.random() * weights.reduce((a, x) => a + x, 0);
    for (let i = 0; i < src.length; i++) {
      r -= weights[i];
      if (r <= 0) return src[i];
    }
    return src[src.length - 1];
  }

  function formatDate(ms) {
    if (!ms) return "";
    const d = new Date(ms);
    return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
  }

  /**
   * 沒選書時在閱覽檯畫出「隨機推薦一本」。館藏是空的回傳 false（app.js 維持「閱覽檯空著」提示）。
   * @param {HTMLElement} el #deskRecent 容器
   * @param {{ reroll?: boolean }} [opts]
   */
  function renderPick(el, opts = {}) {
    clearPendingJob();
    activeErrorState = null;
    if (!el) return false;
    const list = getAllBookmarks();
    const deskEl = el.closest ? el.closest(".reading-desk") : document.getElementById("readingDesk");
    if (!list.length) {
      el.replaceChildren();
      if (deskEl) deskEl.classList.remove("has-recent");
      return false;
    }

    let savedId = "";
    try { savedId = sessionStorage.getItem(PICK_KEY) || ""; } catch (_) {}
    let pick = !opts.reroll && savedId ? list.find((b) => b.id === savedId) : null;
    if (!pick) {
      pick = drawPick(list, savedId);
      try { sessionStorage.setItem(PICK_KEY, pick.id); } catch (_) {}
    }

    if (deskEl && !deskEl.classList.contains("has-book")) deskEl.classList.add("has-recent");
    el.classList.add("desk-recent", "desk-pick");

    const cat = getCategory(pick);
    const kind = PICK_KIND[cat] || PICK_KIND.other;
    const frag = document.createDocumentFragment();

    const head = createEl("div", "desk-recent-head");
    const heading = createEl("h3", "desk-recent-title");
    const headingIcon = createEl("i", "bi bi-shuffle");
    headingIcon.setAttribute("aria-hidden", "true");
    heading.append(headingIcon, document.createTextNode(" 隨機推薦一本"));
    head.append(heading, createEl("span", "desk-recent-count", `館藏 ${list.length} 本`));
    frag.appendChild(head);

    const titleText = String(pick.title || "（未命名）");
    const card = createEl("button", "desk-pick-card");
    card.type = "button";
    card.setAttribute("aria-label", `抽出這本：${titleText}`);

    const cover = createEl("span", "desk-pick-cover");
    cover.setAttribute("aria-hidden", "true");
    cover.appendChild(createEl("i", `bi ${kind.icon}`));
    const coverUrl = safeCoverSrc(pick.cover);
    // 沒有封面（或封面載入失敗）改用小圖示＋標題並排的精簡版，不留一大塊空框
    if (coverUrl) {
      const img = document.createElement("img");
      img.alt = "";
      img.loading = "lazy";
      img.referrerPolicy = "no-referrer";
      img.addEventListener("error", () => {
        img.remove();
        card.classList.add("no-cover");
      });
      img.src = coverUrl;
      cover.appendChild(img);
    } else {
      card.classList.add("no-cover");
    }

    const body = createEl("span", "desk-pick-body");
    body.appendChild(createEl("span", "desk-pick-name", titleText));
    const meta = createEl("span", "desk-pick-meta");
    meta.appendChild(createEl("span", "desk-recent-kind", kind.label));
    const created = formatDate(Date.parse(pick.createdAt || "") || 0);
    if (created) meta.appendChild(createEl("span", "", `入館 ${created}`));
    body.appendChild(meta);
    const visitedMs = Date.parse(pick.lastVisited || "") || 0;
    const note = !pick.clicks && !visitedMs
      ? "從來沒打開過"
      : visitedMs ? `上次閱覽：${relTime(visitedMs) || formatDate(visitedMs)}` : `點過 ${pick.clicks} 次`;
    body.appendChild(createEl("span", "desk-pick-note", note));

    card.append(cover, body);
    card.addEventListener("click", () => {
      if (typeof window.openShelfBook === "function") window.openShelfBook(pick.id);
    });
    frag.appendChild(card);

    const actions = createEl("div", "desk-pick-actions");
    const openBtn = createEl("button", "btn btn-sm desk-pick-open");
    openBtn.type = "button";
    openBtn.appendChild(createEl("i", "bi bi-book me-1"));
    openBtn.appendChild(document.createTextNode("抽出這本"));
    openBtn.addEventListener("click", () => {
      if (typeof window.openShelfBook === "function") window.openShelfBook(pick.id);
    });
    const rerollBtn = createEl("button", "btn btn-sm desk-pick-reroll");
    rerollBtn.type = "button";
    rerollBtn.appendChild(createEl("i", "bi bi-arrow-repeat me-1"));
    rerollBtn.appendChild(document.createTextNode("換一本"));
    rerollBtn.disabled = list.length < 2;
    rerollBtn.addEventListener("click", () => {
      renderPick(el, { reroll: true });
      const again = el.querySelector(".desk-pick-reroll");
      if (again) again.focus();
    });
    actions.append(openBtn, rerollBtn);
    frag.appendChild(actions);
    frag.appendChild(createEl("p", "desk-recent-hint", "優先挑很久沒開、或從來沒打開過的書。最近開過的書在主頁「繼續閱讀」。"));

    el.replaceChildren(frag);
    return true;
  }

  window.ReadingDesk = {
    renderSummary,
    renderRecent,
    renderPick,
  };
})();
