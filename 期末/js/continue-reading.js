// ================================================================
// continue-reading.js — 階段 1 B3「繼續閱讀」卡片
// ----------------------------------------------------------------
// 做什麼：主頁上列出最近開過的東西（最多 6 筆），點了直接從上次的地方繼續。
// 資料來源（全部是前端本來就有的資料，不另外打 API）：
//   - 書籤：state.bookmarks 每筆的 lastVisited（按「前往」或「站內開啟」時寫入）
//   - 漫畫：getMangaHistory()   → { mangaId, title, cover, chapterTitle, chapterIndex, updatedAt }
//   - 小說：getNovelHistory()   → { novelId, title, cover, source, chapterTitle, chapterIdx, updatedAt }
//   - 動畫／影片：window.getWatchHistoryList() → { id, title, cover, epTitle, platform, updatedAt }
// 對外介面：
//   window.getRecentReading(limit) —— 合併、去重、依時間排序後的清單（階段 3 閱覽檯「最近閱覽」直接共用）
//   window.ContinueReading.renderSoon() —— 資料變了就呼叫，會在下一個畫面更新前重畫一次（連續呼叫只畫一次）
// ================================================================
(function () {
  "use strict";

  const MAX_ITEMS = 6;

  // 各種類別的中文標籤與圖示（沒有封面時用圖示代替）
  const KIND = {
    bookmark: { label: "網頁", icon: "bi-globe2" },
    manga: { label: "漫畫", icon: "bi-journal-richtext" },
    novel: { label: "小說", icon: "bi-book-half" },
    anime: { label: "動畫", icon: "bi-play-btn" },
    video: { label: "影片", icon: "bi-camera-video" },
  };

  /** 安全地呼叫一個可能不存在的取資料函式；出錯或不存在就回傳空陣列 */
  function safeList(fn) {
    try {
      const v = typeof fn === "function" ? fn() : [];
      return Array.isArray(v) ? v : [];
    } catch (e) {
      return [];
    }
  }

  /** 把各種時間格式（ISO 字串或毫秒數字）統一成毫秒；無效回傳 0 */
  function toMs(t) {
    if (typeof t === "number") return t;
    const n = Date.parse(t);
    return Number.isFinite(n) ? n : 0;
  }

  /** 同一作品的比對鍵：去掉空白與大小寫，讓「同名作品」只留最新一筆 */
  function titleKey(t) {
    return String(t || "").replace(/\s+/g, "").toLowerCase();
  }

  /**
   * 取得最近閱覽清單
   * @param {number} limit 最多幾筆（預設 6）
   * @returns {Array<{kind, bookmarkId?, key, title, cover, time, progress, open}>}
   *   kind：bookmark／manga／novel／anime／video；bookmarkId：書籤類項目的書籤 id；
   *   time：毫秒；progress：「第 3 話」之類的進度文字（可空）；open()：點了要做的事（續看）。
   */
  function getRecentReading(limit = MAX_ITEMS) {
    const out = [];

    // 1. 書籤：有 lastVisited 的才算「看過」
    const bookmarks = typeof state !== "undefined" && Array.isArray(state.bookmarks) ? state.bookmarks : [];
    bookmarks.forEach((b) => {
      const time = toMs(b.lastVisited);
      if (!time || !b.url) return;
      out.push({
        kind: "bookmark",
        bookmarkId: b.id,
        key: "u:" + String(b.url).replace(/[#?].*$/, "").replace(/\/$/, ""),
        title: b.title || b.url,
        cover: b.cover || "",
        time,
        progress: "",
        open: (el) => window.openBookmarkInSite && window.openBookmarkInSite(b.id, el),
      });
    });

    // 2. 漫畫：先打開漫畫閱覽器，再用既有的 resumeMangaHistory(索引) 接到那一話
    safeList(typeof getMangaHistory === "function" ? getMangaHistory : null).forEach((h, idx) => {
      if (!h || !h.title) return;
      out.push({
        kind: "manga",
        key: "t:" + titleKey(h.title),
        title: h.title,
        cover: h.cover || "",
        time: toMs(h.updatedAt),
        progress: h.chapterTitle || "",
        open: () => {
          if (typeof window.openTachimangaReader === "function") window.openTachimangaReader();
          setTimeout(() => window.resumeMangaHistory && window.resumeMangaHistory(idx), 350);
        },
      });
    });

    // 3. 小說：同上，用 resumeNovelHistory(索引)
    safeList(typeof getNovelHistory === "function" ? getNovelHistory : null).forEach((h, idx) => {
      if (!h || !h.title) return;
      out.push({
        kind: "novel",
        key: "t:" + titleKey(h.title),
        title: h.title,
        cover: h.cover || "",
        time: toMs(h.updatedAt),
        progress: h.chapterTitle || "",
        open: () => {
          if (typeof window.openLegadoReader === "function") window.openLegadoReader();
          setTimeout(() => window.resumeNovelHistory && window.resumeNovelHistory(idx), 350);
        },
      });
    });

    // 4. 動畫／影片：resumeWatchHistory 自己會開劇院並跳到上次的秒數
    safeList(window.getWatchHistoryList).forEach((h) => {
      if (!h || !h.title) return;
      out.push({
        kind: h.platform === "anime" ? "anime" : "video",
        key: "t:" + titleKey(h.title),
        title: h.title,
        cover: h.cover || "",
        time: toMs(h.updatedAt),
        progress: h.epTitle || "",
        open: () => window.resumeWatchHistory && window.resumeWatchHistory(h.id),
      });
    });

    // 依時間新到舊排序，同一網址／同名作品只留最新一筆
    out.sort((a, b) => b.time - a.time);
    const seen = new Set();
    return out.filter((x) => {
      if (!x.time || seen.has(x.key)) return false;
      seen.add(x.key);
      return true;
    }).slice(0, limit);
  }

  /** 「3 分鐘前」「昨天」這類相對時間 */
  function relTime(ms) {
    const diff = Date.now() - ms;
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

  /** 閱覽檯目前空著（#deskRecent 存在且未選中書）時，同步重畫閱覽檯的「最近閱覽」 */
  function syncDeskRecent() {
    // 階段 6 第 18 項：閱覽檯空著改顯示「隨機推薦一本」，不再顯示最近閱覽，就不用跟著繼續閱讀重畫
    if (window.ReadingDesk && typeof window.ReadingDesk.renderPick === "function") return;
    const deskRecent = document.getElementById("deskRecent");
    if (
      deskRecent &&
      !deskRecent.closest(".reading-desk.has-book") &&
      window.ReadingDesk &&
      typeof window.ReadingDesk.renderRecent === "function"
    ) {
      window.ReadingDesk.renderRecent(deskRecent);
    }
  }

  /** 畫出卡片。全部用 DOM API 建立，標題等外部文字只走 textContent，不會被當成 HTML */
  function render() {
    const section = document.querySelector('[data-section-id="continue"]');
    const list = document.getElementById("continueReadingList");
    if (!section || !list) {
      syncDeskRecent();
      return;
    }

    const items = getRecentReading(MAX_ITEMS);
    // 「沒有紀錄」用 is-empty class 隱藏，不碰 hidden 屬性（hidden 是「外觀與版面」設定在用的，兩者分開才不會互相蓋掉）
    const wasEmpty = section.classList.contains("is-empty");
    section.classList.toggle("is-empty", items.length === 0);
    if (!items.length) {
      list.replaceChildren();
      if (!wasEmpty && window.ScrollReveal) window.ScrollReveal.refreshSoon();
      syncDeskRecent();
      return;
    }

    const frag = document.createDocumentFragment();
    items.forEach((it) => {
      const kind = KIND[it.kind] || KIND.bookmark;
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "continue-card";
      btn.dataset.kind = it.kind;
      btn.setAttribute("aria-label", `繼續${kind.label}：${it.title}${it.progress ? "，" + it.progress : ""}，${relTime(it.time)}`);

      const cover = document.createElement("span");
      cover.className = "continue-cover";
      cover.setAttribute("aria-hidden", "true");
      const icon = document.createElement("i");
      icon.className = "bi " + kind.icon;
      cover.appendChild(icon);
      if (/^https?:\/\//i.test(it.cover)) {
        const img = document.createElement("img");
        img.alt = "";
        img.loading = "lazy";
        img.referrerPolicy = "no-referrer";
        img.addEventListener("error", () => img.remove());
        img.src = it.cover.replace(/^http:\/\//i, "https://");
        cover.appendChild(img);
      }

      const body = document.createElement("span");
      body.className = "continue-body";
      const title = document.createElement("span");
      title.className = "continue-name";
      title.textContent = it.title;
      const meta = document.createElement("span");
      meta.className = "continue-meta";
      const tag = document.createElement("span");
      tag.className = "continue-kind";
      tag.textContent = kind.label;
      meta.appendChild(tag);
      if (it.progress) {
        const p = document.createElement("span");
        p.className = "continue-progress";
        p.textContent = it.progress;
        meta.appendChild(p);
      }
      const time = document.createElement("span");
      time.className = "continue-time";
      time.textContent = relTime(it.time);
      meta.appendChild(time);
      body.append(title, meta);

      btn.append(cover, body);
      btn.addEventListener("click", () => it.open(btn));
      li.appendChild(btn);
      frag.appendChild(li);
    });
    list.replaceChildren(frag);
    // 區塊從無到有，高度變了，讓捲動進場動畫重新量位置
    if (wasEmpty && window.ScrollReveal) window.ScrollReveal.refreshSoon();
    // 閱覽檯空著時同步更新「最近閱覽」，讓新的閱讀紀錄即時反映
    syncDeskRecent();
  }

  // 連續好幾個資料來源同時更新時，只在下一個畫面重畫一次
  let pending = false;
  function renderSoon() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      render();
    });
  }

  window.getRecentReading = getRecentReading;
  window.ContinueReading = { render, renderSoon };

  // 首次載入：等 app.js 把書籤與閱讀紀錄讀進來後再畫（app.js 也會在資料更新時呼叫 renderSoon）
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", renderSoon);
  else renderSoon();
})();
