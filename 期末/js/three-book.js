/* ==========================================================================
 * js/three-book.js —— 階段 3C：抽書開書（three.js 3D 動畫＋HTML 雙頁／2D 備援）
 * --------------------------------------------------------------------------
 * 行為：
 *   - 書架檢視點書脊（或 Enter／空白鍵）→ 從書脊位置抽出 → 轉成封面朝前 → 翻開（約 900ms）
 *   - 翻開後以真正的 HTML 雙頁疊在畫面上（左頁書目／封面／統計／標籤，右頁備註／摘要／AI／操作）
 *   - 無 WebGL、prefers-reduced-motion 或 three.js 載入失敗時直接顯示同一份 HTML 2D 雙頁
 *   - Esc／×／點書本外面闔上並放回層板，焦點回到原書脊，並徹底 dispose() 釋放 WebGL
 * ========================================================================== */
(function () {
  if (window.ThreeBook) return;

  const OPEN_MS = 900;
  const CLOSE_MS = 300;
  const FALLBACK_COVER = "https://images.unsplash.com/photo-1526374965328-7f61d4dc18c5?auto=format&fit=crop&w=700&q=80";

  let overlayEl = null;
  let stage = null;
  let currentItem = null;
  let currentHelpers = null;
  let originRect = null;
  let originBookId = null;
  let isClosing = false;
  let animState = null;

  function rgbToHex(cssColor, fallback) {
    if (!cssColor) return fallback;
    const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/i.exec(cssColor);
    if (!m) return cssColor.startsWith("#") ? cssColor : fallback;
    const toHex = (n) => Math.max(0, Math.min(255, parseInt(n, 10))).toString(16).padStart(2, "0");
    return `#${toHex(m[1])}${toHex(m[2])}${toHex(m[3])}`;
  }

  function extractSpineColors(originEl) {
    const pal = window.ThreeStage ? window.ThreeStage.getThemePalette() : { accent: "#6b4423" };
    if (!originEl) {
      return { cover: "#5b3e2b", spine: "#4a3020", accent: pal.accent || "#d4a359" };
    }
    const cs = getComputedStyle(originEl);
    const bg = rgbToHex(cs.backgroundColor, "#5b3e2b");
    const fg = rgbToHex(cs.color, "#f7f1e5");
    return {
      cover: bg === "#000000" ? "#5b3e2b" : bg,
      spine: bg === "#000000" ? "#4a3020" : bg,
      fg: fg === "#000000" ? "#f7f1e5" : fg,
      accent: pal.accent || "#d4a359"
    };
  }

  function screenToWorld(camera, clientX, clientY, targetZ) {
    const nx = (clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    const ny = -(clientY / Math.max(1, window.innerHeight)) * 2 + 1;
    const dist = Math.abs(camera.position.z - targetZ);
    const halfH = Math.tan((camera.fov * Math.PI) / 360) * dist;
    const halfW = halfH * camera.aspect;
    return { x: nx * halfW, y: ny * halfH, z: targetZ };
  }

  function buildBookHtml(item, helpers, is3D) {
    const esc = window.ThreeStage ? window.ThreeStage.escapeHtml : (s) => String(s || "");
    const h = helpers || {};
    const catLabel = h.catLabel || "網頁";
    const badgeClass = h.badgeClass || "bg-secondary";
    const catIcon = h.catIcon || "bi-bookmark";
    const callNumber = h.callNumber || "";
    const hostname = h.hostname || "";
    const faviconUrl = hostname
      ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=32`
      : "";
    const coverSrc = item.cover && item.cover.trim() !== "" ? item.cover : FALLBACK_COVER;
    const isNote = !!h.isNote;
    const tagsHtml = (item.tags || []).map((t) => `<span class="tag-badge">#${esc(t)}</span>`).join("");
    const jsArg = (v) => JSON.stringify(String(v == null ? "" : v)).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
    const actionsHtml = typeof h.actionsHtml === "string" ? h.actionsHtml : "";

    return `
      <div class="wl-book3d-topbar">
        <span class="wl-book3d-kicker">
          <i class="bi bi-book-half" aria-hidden="true"></i>
          <span>${callNumber ? `索書號 ${esc(callNumber)}` : "書頁檢視"}</span>
          <span class="wl-book3d-mode-badge">${is3D ? "3D 書頁" : "2D 書頁"}</span>
        </span>
        <button type="button" class="btn-close" id="wlBook3dCloseBtn" aria-label="闔上書本"></button>
      </div>
      <div class="wl-book3d-spread">
        <div class="wl-book3d-page wl-book3d-page-left">
          <button type="button" class="wl-book3d-cover-btn" onclick="openImagePreview(${jsArg(coverSrc)}, ${jsArg(item.title || "")})" aria-label="放大預覽封面">
            <img src="${esc(coverSrc)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.src='${FALLBACK_COVER}'">
          </button>
          <div class="desk-badges">
            <span class="desk-cat ${esc(badgeClass)}"><i class="bi ${esc(catIcon)} me-1" aria-hidden="true"></i>${esc(catLabel)}</span>
            ${item.pinned ? '<span class="desk-pin"><i class="bi bi-pin-angle-fill" aria-hidden="true"></i> 置頂</span>' : ""}
            ${item.readLater ? '<span class="badge text-bg-info"><i class="bi bi-clock-fill me-1" aria-hidden="true"></i>稍後閱讀</span>' : ""}
          </div>
          <h3 class="wl-book3d-title" id="wlBook3dTitle" tabindex="-1">${esc(item.title || "（未命名）")}</h3>
          ${hostname ? `<div class="wl-book3d-site">${faviconUrl ? `<img src="${esc(faviconUrl)}" alt="" onerror="this.style.display='none'">` : ""}<span>${esc(hostname)}</span></div>` : ""}
          <dl class="wl-book3d-stats">
            <div><dt>點擊次數</dt><dd>${Number(item.clicks) || 0}</dd></div>
            <div><dt>入館日期</dt><dd>${esc(h.createdText || "—")}</dd></div>
            <div><dt>上次閱覽</dt><dd>${esc(h.visitedText || "—")}</dd></div>
          </dl>
          ${tagsHtml ? `<div class="desk-tags card-tags">${tagsHtml}</div>` : ""}
        </div>
        <div class="wl-book3d-page wl-book3d-page-right">
          <p class="wl-book3d-desc${isNote ? " note-desc-text" : ""}">${esc(item.desc || (isNote ? "（空白筆記）" : "暫無備註資訊。"))}</p>
          <section class="desk-summary" id="wlBook3dSummary" data-bookmark-id="${esc(item.id)}" aria-label="內容摘要"></section>
          <div class="wl-book3d-actions card-actions-footer">
            ${actionsHtml}
          </div>
        </div>
      </div>
    `;
  }

  function mountSummaryIntoBook(item) {
    if (!overlayEl || !item) return;
    const summaryEl = overlayEl.querySelector("#wlBook3dSummary");
    if (!summaryEl) return;
    if (window.ReadingDesk && typeof window.ReadingDesk.renderSummary === "function") {
      window.ReadingDesk.renderSummary(summaryEl, item);
    } else if (window.AiSummary && typeof window.AiSummary.mount === "function") {
      const slot = document.createElement("div");
      slot.className = "desk-ai-slot";
      summaryEl.appendChild(slot);
      window.AiSummary.mount(slot, item);
    }
  }

  function cleanupImmediate() {
    if (stage) {
      stage.dispose();
      stage = null;
    }
    if (overlayEl && overlayEl.parentNode) {
      overlayEl.parentNode.removeChild(overlayEl);
    }
    overlayEl = null;
    animState = null;
    isClosing = false;
  }

  function restoreFocusToSpine(bookId) {
    if (!bookId) return;
    try {
      const sel = `#bookmarkContainer .shelf-book[data-id="${CSS.escape(bookId)}"]`;
      const el = document.querySelector(sel);
      if (el && typeof el.focus === "function") {
        el.focus({ preventScroll: true });
      }
    } catch (e) {}
  }

  function onKeyDown(e) {
    if (e.key !== "Escape" || !overlayEl) return;
    if (document.querySelector(".modal.show, .offcanvas.show")) return;
    e.preventDefault();
    e.stopPropagation();
    close();
  }

  function build3DBookMesh(THREE, item, helpers, colors) {
    const w = 2.4;
    const h = 3.35;
    const coverThick = 0.07;
    const pagesThick = 0.34;
    const totalThick = pagesThick + coverThick * 2;

    const root = new THREE.Group();

    const coverTex = window.ThreeStage.makeTextTexture(THREE, {
      style: "cover",
      width: 512,
      height: 700,
      bg: colors.cover,
      fg: colors.fg || "#f7f1e5",
      accent: colors.accent,
      title: item.title || "未命名",
      subtitle: (helpers && helpers.hostname) || "",
      badge: (helpers && helpers.catLabel) || ""
    });
    const spineTex = window.ThreeStage.makeTextTexture(THREE, {
      style: "spine",
      width: 512,
      height: 112,
      bg: colors.spine,
      fg: colors.fg || "#f7f1e5",
      accent: colors.accent,
      title: item.title || "未命名"
    });

    const boardMat = new THREE.MeshStandardMaterial({ color: colors.cover, roughness: 0.72, metalness: 0.08 });
    const coverMat = new THREE.MeshStandardMaterial({ map: coverTex, roughness: 0.65, metalness: 0.06 });
    const spineMat = new THREE.MeshStandardMaterial({ map: spineTex, roughness: 0.7, metalness: 0.08 });
    const paperMat = new THREE.MeshStandardMaterial({ color: 0xf5efe2, roughness: 0.92, metalness: 0.0 });

    // 封底
    const backCover = new THREE.Mesh(new THREE.BoxGeometry(w, h, coverThick), boardMat);
    backCover.position.set(0, 0, -totalThick / 2 + coverThick / 2);
    root.add(backCover);

    // 書頁塊
    const pageBlock = new THREE.Mesh(new THREE.BoxGeometry(w - 0.08, h - 0.12, pagesThick), paperMat);
    pageBlock.position.set(0.02, 0, 0);
    root.add(pageBlock);

    // 書脊（左側）
    const spineMesh = new THREE.Mesh(new THREE.BoxGeometry(coverThick, h, totalThick), [
      boardMat,
      spineMat,
      boardMat,
      boardMat,
      boardMat,
      boardMat
    ]);
    spineMesh.position.set(-w / 2 + coverThick / 2, 0, 0);
    root.add(spineMesh);

    // 封面樞紐（繞左緣翻開）
    const frontPivot = new THREE.Group();
    frontPivot.position.set(-w / 2, 0, totalThick / 2 - coverThick / 2);
    const frontCover = new THREE.Mesh(new THREE.BoxGeometry(w, h, coverThick), [
      boardMat,
      boardMat,
      boardMat,
      boardMat,
      coverMat,
      paperMat
    ]);
    frontCover.position.set(w / 2, 0, 0);
    frontPivot.add(frontCover);
    root.add(frontPivot);

    return { root, frontPivot, width: w };
  }

  async function open(item, originEl, helpers) {
    if (!item) return;
    cleanupImmediate();
    currentItem = item;
    currentHelpers = helpers || {};
    originBookId = item.id;
    originRect = originEl && typeof originEl.getBoundingClientRect === "function"
      ? originEl.getBoundingClientRect()
      : null;

    const want3D = !!(window.ThreeStage && window.ThreeStage.canUse3D());
    let use3D = false;

    if (want3D) {
      try {
        await window.ThreeStage.loadThree();
        use3D = true;
      } catch (e) {
        use3D = false;
      }
    }

    // 若使用者在非同步載入期間換書或關閉
    if (!currentItem || currentItem.id !== item.id) return;

    overlayEl = document.createElement("div");
    overlayEl.className = "wl-book3d-overlay";
    overlayEl.innerHTML = `
      <div class="wl-book3d-stage" aria-hidden="true"></div>
      <div class="wl-book3d-dialog" role="dialog" aria-modal="true" aria-labelledby="wlBook3dTitle">
        ${buildBookHtml(item, currentHelpers, use3D)}
      </div>
    `;
    document.body.appendChild(overlayEl);

    const closeBtn = overlayEl.querySelector("#wlBook3dCloseBtn");
    if (closeBtn) closeBtn.addEventListener("click", () => close());
    overlayEl.addEventListener("click", (e) => {
      if (e.target === overlayEl) close();
    });
    document.addEventListener("keydown", onKeyDown, true);

    mountSummaryIntoBook(item);

    requestAnimationFrame(() => {
      if (overlayEl) overlayEl.classList.add("is-visible");
    });

    if (!use3D) {
      overlayEl.classList.add("is-ready");
      const titleEl = overlayEl.querySelector("#wlBook3dTitle");
      if (titleEl) titleEl.focus({ preventScroll: true });
      return;
    }

    const stageHost = overlayEl.querySelector(".wl-book3d-stage");
    const colors = extractSpineColors(originEl);
    const TS = window.ThreeStage;

    let book = null;
    let startPos = { x: -3.2, y: 0, z: -1.5 };

    stage = TS.createStage(stageHost, {
      fov: 38,
      cameraPos: [0, 0.25, 8.6],
      onFrame(_dt, now) {
        if (!animState || !book) return;
        const elapsed = now - animState.startTime;
        const dur = animState.duration;
        const rawT = TS.clamp(elapsed / dur, 0, 1);

        if (animState.mode === "open") {
          // 0~0.28 抽出、0.28~0.62 轉成封面朝前並移至中央、0.62~1.0 翻開封面
          const pullT = TS.easeOutCubic(TS.clamp(rawT / 0.28, 0, 1));
          const turnT = TS.easeInOutCubic(TS.clamp((rawT - 0.24) / 0.38, 0, 1));
          const openT = TS.easeInOutCubic(TS.clamp((rawT - 0.58) / 0.42, 0, 1));

          const midX = startPos.x * (1 - turnT);
          const midY = startPos.y * (1 - turnT);
          const midZ = startPos.z * (1 - pullT) + 0.6 * pullT * (1 - turnT);

          book.root.position.set(midX + book.width * 0.32 * openT, midY, midZ);
          book.root.rotation.y = (-Math.PI / 2) * (1 - turnT);
          book.root.rotation.x = 0.08 * (1 - openT);
          book.frontPivot.rotation.y = -Math.PI * 0.92 * openT;

          if (rawT >= 0.78 && overlayEl && !overlayEl.classList.contains("is-ready")) {
            overlayEl.classList.add("is-ready");
            const titleEl = overlayEl.querySelector("#wlBook3dTitle");
            if (titleEl) titleEl.focus({ preventScroll: true });
          }
          if (rawT >= 1) {
            animState = null;
            stage.stop();
          }
        } else if (animState.mode === "close") {
          const closeT = TS.easeInOutCubic(rawT);
          book.frontPivot.rotation.y = -Math.PI * 0.92 * (1 - closeT);
          book.root.position.set(
            book.width * 0.32 * (1 - closeT) + startPos.x * closeT,
            startPos.y * closeT,
            startPos.z * closeT
          );
          book.root.rotation.y = (-Math.PI / 2) * closeT;
          if (rawT >= 1) {
            const done = animState.onDone;
            animState = null;
            if (typeof done === "function") done();
          }
        }
      }
    });

    book = build3DBookMesh(stage.THREE, item, currentHelpers, colors);
    stage.scene.add(book.root);

    if (originRect) {
      startPos = screenToWorld(
        stage.camera,
        originRect.left + originRect.width / 2,
        originRect.top + originRect.height / 2,
        -1.8
      );
    }

    book.root.position.set(startPos.x, startPos.y, startPos.z);
    book.root.rotation.y = -Math.PI / 2;

    animState = { mode: "open", startTime: performance.now(), duration: OPEN_MS };
    stage.start();
  }

  function close(opts = {}) {
    if (!overlayEl || isClosing) return;
    isClosing = true;
    document.removeEventListener("keydown", onKeyDown, true);

    const bookId = originBookId;
    const finish = () => {
      cleanupImmediate();
      currentItem = null;
      currentHelpers = null;
      originBookId = null;
      if (!opts.skipDeskReset && typeof window.closeReadingDesk === "function") {
        window.closeReadingDesk({ fromThreeBook: true });
      }
      restoreFocusToSpine(bookId);
    };

    overlayEl.classList.remove("is-ready");
    if (stage && window.ThreeStage && !window.ThreeStage.prefersReducedMotion()) {
      animState = {
        mode: "close",
        startTime: performance.now(),
        duration: CLOSE_MS,
        onDone: finish
      };
      stage.start();
    } else {
      overlayEl.classList.remove("is-visible");
      finish();
    }
  }

  /**
   * 書籤資料變動（例如按了置頂、稍後閱讀、AI 摘要）時原地更新開著的書頁 HTML
   */
  function refresh(item, helpers) {
    if (!overlayEl || !currentItem || !item || item.id !== currentItem.id) return;
    currentItem = item;
    if (helpers) currentHelpers = helpers;
    const dialog = overlayEl.querySelector(".wl-book3d-dialog");
    if (!dialog) return;
    const use3D = !!stage;
    dialog.innerHTML = buildBookHtml(item, currentHelpers, use3D);
    const closeBtn = dialog.querySelector("#wlBook3dCloseBtn");
    if (closeBtn) closeBtn.addEventListener("click", () => close());
    mountSummaryIntoBook(item);
  }

  function isOpen() {
    return !!overlayEl;
  }

  window.ThreeBook = { open, close, refresh, isOpen };
})();
