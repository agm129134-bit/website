/* ==========================================================================
 * js/three-tower.js —— 階段 3C：積讀書塔（three.js 3D 書塔＋2D 清單備援）
 * --------------------------------------------------------------------------
 * 資料來源：書籤中 readLater === true 的項目（上限 30 本疊入 3D 書塔）
 * 互動：
 *   - 主頁版面區塊 data-section-id="read-later-tower" 提供入口與快速預覽
 *   - 全螢幕 3D 書塔：指標拖曳水平旋轉、滾輪縮放、方向鍵（↑／↓）挑書
 *   - 點書本或按 Enter：該書橫向抽出，側欄顯示書名＋「開啟」「站內開啟」「讀完了」
 *   - 按「讀完了」立即移出稍後閱讀並重排書塔；右上角隨時可切換 2D 完整清單
 * ========================================================================== */
(function () {
  if (window.ThreeTower) return;

  const MAX_TOWER_BOOKS = 30;
  // 沿用木質書架書脊配色（紅棕、深藍、墨綠、赭黃、紫褐、灰藍、暖咖）
  const SPINE_PALETTE = [
    "#7c3a2d", "#2c4a63", "#2f5a46", "#8c5b28",
    "#593b5e", "#3d4f5c", "#6c4832", "#475939",
    "#7a4242", "#2e5259"
  ];

  let latestBookmarks = [];
  let overlayEl = null;
  let stage = null;
  let viewMode = "3d"; // "3d" | "2d"
  let selectedId = null;
  let towerBooks = []; // 3D 場景內每本書的狀態 { item, mesh, basePos, baseRotY, targetPull, currentPull, yTarget }
  let camState = { yaw: 0.45, targetYaw: 0.45, dist: 9.5, targetDist: 9.5, lookY: 2.2, targetLookY: 2.2 };

  function esc(str) {
    return window.ThreeStage ? window.ThreeStage.escapeHtml(str) : String(str || "");
  }

  function hashStr(s) {
    let h = 2166136261;
    const str = String(s || "");
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function getReadLaterList(source) {
    const list = Array.isArray(source) ? source : latestBookmarks;
    return list
      .filter((b) => b && b.readLater)
      .slice()
      .sort((a, b) => {
        const ta = a.readLaterAt ? Date.parse(a.readLaterAt) : 0;
        const tb = b.readLaterAt ? Date.parse(b.readLaterAt) : 0;
        return ta - tb; // 舊在下、新在上
      });
  }

  function bookColorFor(item) {
    return SPINE_PALETTE[hashStr(item.id || item.title) % SPINE_PALETTE.length];
  }

  function safeHost(url) {
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch (e) {
      return "";
    }
  }

  function renderSection(bookmarks) {
    if (Array.isArray(bookmarks)) latestBookmarks = bookmarks;
    const sec = document.getElementById("readLaterTowerSection");
    if (!sec) return;
    const items = getReadLaterList();
    const count = items.length;
    const preview = items.slice(-6).reverse();

    const chipsHtml = preview.map((it) =>
      `<button type="button" class="read-later-tower-chip" data-tower-pick="${esc(it.id)}" title="${esc(it.title || "未命名")}">
        <i class="bi bi-book me-1" aria-hidden="true"></i>${esc(it.title || "（未命名）")}
      </button>`
    ).join("");

    sec.innerHTML = `
      <div class="read-later-tower-head">
        <div class="read-later-tower-info">
          <div class="read-later-tower-icon" aria-hidden="true"><i class="bi bi-stack"></i></div>
          <div>
            <h2 class="read-later-tower-title" id="readLaterTowerTitle">
              積讀書塔
              <span class="badge rounded-pill text-bg-secondary ms-1">${count} 本</span>
            </h2>
            <p class="read-later-tower-sub">
              ${count > 0
                ? (count > MAX_TOWER_BOOKS
                    ? `共 ${count} 本稍後閱讀，3D 書塔會疊起最新 ${MAX_TOWER_BOOKS} 本（其餘 ${count - MAX_TOWER_BOOKS} 本可切 2D 清單檢視）。`
                    : `把標記「稍後閱讀」的書疊成一座 3D 書塔，點書本即可抽出閱讀或標記讀完。`)
                : "目前沒有標記「稍後閱讀」的書籤；在任一書籤點時鐘圖示即可開始堆疊書塔。"}
            </p>
          </div>
        </div>
        <div class="read-later-tower-actions">
          <button type="button" class="btn btn-sm btn-primary" id="btnOpenTower3D" ${count === 0 ? "disabled" : ""}>
            <i class="bi bi-box me-1" aria-hidden="true"></i>開啟積讀書塔
          </button>
          <button type="button" class="btn btn-sm btn-outline-secondary" id="btnOpenTower2D" ${count === 0 ? "disabled" : ""}>
            <i class="bi bi-list-ul me-1" aria-hidden="true"></i>2D 清單
          </button>
        </div>
      </div>
      ${chipsHtml ? `<div class="read-later-tower-chips">${chipsHtml}</div>` : ""}
    `;

    const btn3d = sec.querySelector("#btnOpenTower3D");
    const btn2d = sec.querySelector("#btnOpenTower2D");
    if (btn3d) btn3d.addEventListener("click", () => open({ mode: "3d" }));
    if (btn2d) btn2d.addEventListener("click", () => open({ mode: "2d" }));
    sec.querySelectorAll("[data-tower-pick]").forEach((btn) => {
      btn.addEventListener("click", () => open({ mode: "3d", selectId: btn.dataset.towerPick }));
    });
  }

  function openBookmarkExternal(item) {
    if (!item || !item.url) return;
    if (typeof window.handleBookmarkClick === "function") {
      window.handleBookmarkClick(item.id);
    } else if (/^https?:\/\//i.test(item.url)) {
      window.open(item.url, "_blank", "noopener,noreferrer");
    }
  }

  function openBookmarkInSite(item) {
    if (!item || !item.url) return;
    if (window.SiteViewer && typeof window.SiteViewer.open === "function") {
      window.SiteViewer.open({ title: item.title || item.url, url: item.url, bookmarkId: item.id });
    } else {
      openBookmarkExternal(item);
    }
  }

  function markBookDone(id) {
    if (!id) return;
    if (typeof window.toggleReadLaterBookmark === "function") {
      window.toggleReadLaterBookmark(id);
    }
  }

  function renderDetailPanel() {
    if (!overlayEl) return;
    const panel = overlayEl.querySelector("#wlTowerDetail");
    if (!panel) return;
    const all = getReadLaterList();
    const item = all.find((b) => b.id === selectedId) || null;
    if (!item) {
      panel.hidden = true;
      panel.innerHTML = "";
      return;
    }
    const host = safeHost(item.url);
    const canUrl = /^https?:\/\//i.test(item.url || "");
    const addedStr = item.readLaterAt ? new Date(item.readLaterAt).toLocaleDateString("zh-TW") : "—";

    panel.hidden = false;
    panel.innerHTML = `
      <div class="d-flex justify-content-between align-items-start gap-2">
        <span class="badge text-bg-info"><i class="bi bi-clock-fill me-1" aria-hidden="true"></i>稍後閱讀</span>
        <button type="button" class="btn-close btn-sm" id="wlTowerDetailClose" aria-label="取消選取"></button>
      </div>
      <h3 class="h6 fw-bold mb-0">${esc(item.title || "（未命名）")}</h3>
      ${host ? `<div class="small text-muted">${esc(host)}</div>` : ""}
      <div class="small text-muted">加入日期：${esc(addedStr)}</div>
      ${item.desc ? `<p class="small mb-0" style="white-space:pre-wrap;word-break:break-word;">${esc(item.desc.slice(0, 260))}</p>` : ""}
      <div class="d-grid gap-2 mt-2">
        ${canUrl ? `<button type="button" class="btn btn-sm btn-primary" id="wlTowerActOpen"><i class="bi bi-box-arrow-up-right me-1" aria-hidden="true"></i>開啟連結</button>` : ""}
        ${canUrl && window.SiteViewer ? `<button type="button" class="btn btn-sm btn-outline-primary" id="wlTowerActSite"><i class="bi bi-window me-1" aria-hidden="true"></i>站內開啟</button>` : ""}
        <button type="button" class="btn btn-sm btn-success" id="wlTowerActDone"><i class="bi bi-check2-circle me-1" aria-hidden="true"></i>讀完了（移出稍後閱讀）</button>
      </div>
    `;
    const btnClose = panel.querySelector("#wlTowerDetailClose");
    if (btnClose) btnClose.addEventListener("click", () => selectBook(null));
    const btnOpen = panel.querySelector("#wlTowerActOpen");
    if (btnOpen) btnOpen.addEventListener("click", () => openBookmarkExternal(item));
    const btnSite = panel.querySelector("#wlTowerActSite");
    if (btnSite) btnSite.addEventListener("click", () => openBookmarkInSite(item));
    const btnDone = panel.querySelector("#wlTowerActDone");
    if (btnDone) btnDone.addEventListener("click", () => markBookDone(item.id));
  }

  function updateHud() {
    if (!overlayEl) return;
    const hud = overlayEl.querySelector("#wlTowerHud");
    if (!hud) return;
    const all = getReadLaterList();
    const cur = all.find((b) => b.id === selectedId);
    const extra = all.length > MAX_TOWER_BOOKS ? ` · 還有 ${all.length - MAX_TOWER_BOOKS} 本未堆入塔中（請切 2D 清單）` : "";
    hud.textContent = cur
      ? `已選中：${cur.title || "（未命名）"}（拖曳旋轉・滾輪縮放・↑↓ 換書・Esc 關閉）${extra}`
      : `拖曳旋轉書塔・滾輪縮放・點擊書本或用 ↑↓ 鍵挑書${extra}`;
  }

  function selectBook(id) {
    selectedId = id || null;
    towerBooks.forEach((entry) => {
      const hit = entry.item.id === selectedId;
      entry.targetPull = hit ? 0.95 : 0;
      if (hit) camState.targetLookY = entry.yTarget;
    });
    renderDetailPanel();
    updateHud();
  }

  function dispose3D() {
    if (stage) {
      stage.dispose();
      stage = null;
    }
    towerBooks = [];
  }

  function render2DList() {
    if (!overlayEl) return;
    const listHost = overlayEl.querySelector("#wlTowerList2D");
    if (!listHost) return;
    const items = getReadLaterList().reverse(); // 最新在最前
    if (items.length === 0) {
      listHost.innerHTML = `<div class="text-center py-5 text-muted">所有稍後閱讀的書都讀完囉！</div>`;
      return;
    }
    listHost.innerHTML = `<div class="wl-tower-list2d-grid">${items.map((it) => {
      const host = safeHost(it.url);
      const canUrl = /^https?:\/\//i.test(it.url || "");
      return `
        <article class="wl-tower-card2d" data-id="${esc(it.id)}">
          <h3 class="wl-tower-card2d-title">${esc(it.title || "（未命名）")}</h3>
          <div class="wl-tower-card2d-meta">${esc(host || "無網址")}</div>
          <div class="d-flex flex-wrap gap-2 mt-auto pt-1">
            ${canUrl ? `<button type="button" class="btn btn-sm btn-primary" data-act="open" data-id="${esc(it.id)}">開啟</button>` : ""}
            ${canUrl && window.SiteViewer ? `<button type="button" class="btn btn-sm btn-outline-primary" data-act="site" data-id="${esc(it.id)}">站內開啟</button>` : ""}
            <button type="button" class="btn btn-sm btn-outline-success" data-act="done" data-id="${esc(it.id)}">讀完了</button>
          </div>
        </article>`;
    }).join("")}</div>`;

    listHost.querySelectorAll("button[data-act]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = items.find((b) => b.id === btn.dataset.id);
        if (!item) return;
        if (btn.dataset.act === "open") openBookmarkExternal(item);
        else if (btn.dataset.act === "site") openBookmarkInSite(item);
        else if (btn.dataset.act === "done") markBookDone(item.id);
      });
    });
  }

  async function mount3DTower() {
    if (!overlayEl) return;
    dispose3D();
    const stageHost = overlayEl.querySelector("#wlTowerStage");
    if (!stageHost) return;

    const all = getReadLaterList();
    if (all.length === 0) {
      switchMode("2d");
      return;
    }
    const stacked = all.slice(-MAX_TOWER_BOOKS); // 最新 30 本

    if (!window.ThreeStage || !window.ThreeStage.canUse3D()) {
      switchMode("2d");
      return;
    }

    try {
      await window.ThreeStage.loadThree();
    } catch (e) {
      switchMode("2d");
      return;
    }

    if (!overlayEl || viewMode !== "3d") return;
    const TS = window.ThreeStage;
    const pal = TS.getThemePalette();

    stage = TS.createStage(stageHost, {
      fov: 40,
      cameraPos: [0, 3.2, 10],
      onFrame(dt) {
        const lerp = Math.min(1, dt * 8);
        camState.yaw += (camState.targetYaw - camState.yaw) * lerp;
        camState.dist += (camState.targetDist - camState.dist) * lerp;
        camState.lookY += (camState.targetLookY - camState.lookY) * lerp;

        const cx = Math.sin(camState.yaw) * camState.dist;
        const cz = Math.cos(camState.yaw) * camState.dist;
        stage.camera.position.set(cx, camState.lookY + 2.1, cz);
        stage.camera.lookAt(0, camState.lookY, 0);

        for (const entry of towerBooks) {
          entry.currentPull += (entry.targetPull - entry.currentPull) * Math.min(1, dt * 10);
          entry.mesh.position.y += (entry.yTarget - entry.mesh.position.y) * Math.min(1, dt * 10);
          const dirX = Math.sin(entry.baseRotY);
          const dirZ = Math.cos(entry.baseRotY);
          entry.mesh.position.x = entry.basePos.x + dirX * entry.currentPull;
          entry.mesh.position.z = entry.basePos.z + dirZ * entry.currentPull;
        }
      }
    });

    const THREE = stage.THREE;
    // 底座木桌圓盤
    const baseMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(2.6, 2.8, 0.24, 36),
      new THREE.MeshStandardMaterial({ color: pal.accent || "#6e4d32", roughness: 0.78, metalness: 0.06 })
    );
    baseMesh.position.y = -0.12;
    stage.scene.add(baseMesh);

    let yCursor = 0;
    towerBooks = [];
    stacked.forEach((item, idx) => {
      const hVal = hashStr(item.id || String(idx));
      const bw = 2.35 + ((hVal % 7) * 0.08);
      const bd = 1.65 + (((hVal >> 4) % 5) * 0.07);
      const bh = 0.26 + (((hVal >> 8) % 4) * 0.045);
      const jitterDeg = (((hVal >> 12) % 25) - 12); // -12° ~ +12°
      const rotY = (jitterDeg * Math.PI) / 180;
      const color = bookColorFor(item);

      const spineTex = TS.makeTextTexture(THREE, {
        style: "spine",
        width: 512,
        height: 96,
        bg: color,
        fg: "#f8f3ea",
        accent: pal.accent || "#d4a359",
        title: item.title || "未命名"
      });
      const coverTex = TS.makeTextTexture(THREE, {
        style: "cover",
        width: 384,
        height: 256,
        bg: color,
        fg: "#f8f3ea",
        accent: pal.accent || "#d4a359",
        title: item.title || "未命名"
      });

      const matBoard = new THREE.MeshStandardMaterial({ color, roughness: 0.72 });
      const matPaper = new THREE.MeshStandardMaterial({ color: 0xf4ede0, roughness: 0.92 });
      const matSpine = new THREE.MeshStandardMaterial({ map: spineTex, roughness: 0.65 });
      const matTop = new THREE.MeshStandardMaterial({ map: coverTex, roughness: 0.65 });

      // BoxGeometry 6 面順序：+x, -x, +y(頂), -y(底), +z(前書脊), -z(後書頁)
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(bw, bh, bd),
        [matPaper, matPaper, matTop, matBoard, matSpine, matPaper]
      );
      const yCenter = yCursor + bh / 2;
      yCursor += bh + 0.015;
      const ox = ((((hVal >> 16) % 11) - 5) * 0.02);
      const oz = ((((hVal >> 20) % 11) - 5) * 0.02);
      mesh.position.set(ox, yCenter + 0.4, oz);
      mesh.rotation.y = rotY;
      mesh.userData.bookmarkId = item.id;
      stage.scene.add(mesh);

      towerBooks.push({
        item,
        mesh,
        basePos: { x: ox, z: oz },
        baseRotY: rotY,
        yTarget: yCenter,
        currentPull: 0,
        targetPull: item.id === selectedId ? 0.95 : 0
      });
    });

    camState.targetLookY = Math.min(yCursor * 0.52, 4.5);
    camState.lookY = camState.targetLookY;
    camState.targetDist = TS.clamp(5.2 + yCursor * 0.82, 6.2, 15.5);
    camState.dist = camState.targetDist;

    // 指標拖曳旋轉＋點擊選書
    const canvas = stage.canvas;
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let dragging = false;
    let moved = false;
    let lastX = 0;

    canvas.addEventListener("pointerdown", (e) => {
      dragging = true;
      moved = false;
      lastX = e.clientX;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      if (Math.abs(dx) > 3) moved = true;
      lastX = e.clientX;
      camState.targetYaw -= dx * 0.0085;
    });
    canvas.addEventListener("pointerup", (e) => {
      if (!dragging) return;
      dragging = false;
      if (!moved) {
        const rect = canvas.getBoundingClientRect();
        pointer.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
        pointer.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
        raycaster.setFromCamera(pointer, stage.camera);
        const hits = raycaster.intersectObjects(towerBooks.map((b) => b.mesh), false);
        if (hits.length > 0 && hits[0].object.userData.bookmarkId) {
          selectBook(hits[0].object.userData.bookmarkId);
        }
      }
    });
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      camState.targetDist = TS.clamp(camState.targetDist + (e.deltaY > 0 ? 0.8 : -0.8), 4.2, 18);
    }, { passive: false });

    stage.start();
    if (selectedId) selectBook(selectedId);
    else updateHud();
  }

  function switchMode(mode) {
    viewMode = mode === "2d" ? "2d" : "3d";
    if (!overlayEl) return;
    const stageWrap = overlayEl.querySelector("#wlTowerStage");
    const hud = overlayEl.querySelector("#wlTowerHud");
    const detail = overlayEl.querySelector("#wlTowerDetail");
    const list2d = overlayEl.querySelector("#wlTowerList2D");
    const toggleBtn = overlayEl.querySelector("#wlTowerToggleMode");
    const resetBtn = overlayEl.querySelector("#wlTowerResetCam");

    if (viewMode === "2d") {
      dispose3D();
      if (stageWrap) stageWrap.hidden = true;
      if (hud) hud.hidden = true;
      if (detail) detail.hidden = true;
      if (list2d) list2d.hidden = false;
      if (resetBtn) resetBtn.hidden = true;
      if (toggleBtn) {
        const can3d = !!(window.ThreeStage && window.ThreeStage.canUse3D());
        toggleBtn.disabled = !can3d;
        toggleBtn.innerHTML = `<i class="bi bi-box me-1" aria-hidden="true"></i>${can3d ? "切換 3D 書塔" : "目前僅支援 2D"}`;
      }
      render2DList();
    } else {
      if (stageWrap) stageWrap.hidden = false;
      if (hud) hud.hidden = false;
      if (list2d) list2d.hidden = true;
      if (resetBtn) resetBtn.hidden = false;
      if (toggleBtn) {
        toggleBtn.disabled = false;
        toggleBtn.innerHTML = '<i class="bi bi-list-ul me-1" aria-hidden="true"></i>切換 2D 清單';
      }
      renderDetailPanel();
      mount3DTower();
    }
  }

  function onKeyDown(e) {
    if (!overlayEl) return;
    if (document.querySelector(".modal.show, .offcanvas.show")) return;
    if (e.key === "Escape") {
      e.preventDefault();
      close();
      return;
    }
    if (viewMode !== "3d" || towerBooks.length === 0) return;
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const idx = towerBooks.findIndex((b) => b.item.id === selectedId);
      const next = e.key === "ArrowUp"
        ? (idx < 0 ? towerBooks.length - 1 : Math.min(towerBooks.length - 1, idx + 1))
        : (idx < 0 ? 0 : Math.max(0, idx - 1));
      selectBook(towerBooks[next].item.id);
    } else if (e.key === "ArrowLeft") {
      camState.targetYaw -= 0.35;
    } else if (e.key === "ArrowRight") {
      camState.targetYaw += 0.35;
    }
  }

  function open(opts = {}) {
    close();
    const all = getReadLaterList();
    selectedId = opts.selectId || (all.length ? all[all.length - 1].id : null);
    const want2d = opts.mode === "2d" || !(window.ThreeStage && window.ThreeStage.canUse3D());

    overlayEl = document.createElement("div");
    overlayEl.className = "wl-tower-overlay";
    overlayEl.setAttribute("role", "dialog");
    overlayEl.setAttribute("aria-modal", "true");
    overlayEl.setAttribute("aria-label", "積讀書塔");
    overlayEl.innerHTML = `
      <header class="wl-tower-header">
        <h2>
          <i class="bi bi-stack" aria-hidden="true"></i>
          <span>積讀書塔</span>
          <span class="badge text-bg-secondary" id="wlTowerCountBadge">${all.length} 本</span>
        </h2>
        <div class="wl-tower-controls">
          <button type="button" class="btn btn-sm btn-outline-secondary" id="wlTowerResetCam">
            <i class="bi bi-arrow-counterclockwise me-1" aria-hidden="true"></i>重設視角
          </button>
          <button type="button" class="btn btn-sm btn-outline-primary" id="wlTowerToggleMode"></button>
          <button type="button" class="btn btn-sm btn-outline-danger" id="wlTowerCloseBtn">
            <i class="bi bi-x-lg me-1" aria-hidden="true"></i>關閉
          </button>
        </div>
      </header>
      <div class="wl-tower-body">
        <div class="wl-tower-stage" id="wlTowerStage"></div>
        <div class="wl-tower-hud" id="wlTowerHud" aria-live="polite"></div>
        <aside class="wl-tower-detail" id="wlTowerDetail" hidden aria-label="選中書本資訊"></aside>
        <div class="wl-tower-list2d" id="wlTowerList2D" hidden></div>
      </div>
    `;
    document.body.appendChild(overlayEl);

    overlayEl.querySelector("#wlTowerCloseBtn").addEventListener("click", close);
    overlayEl.querySelector("#wlTowerToggleMode").addEventListener("click", () => {
      switchMode(viewMode === "3d" ? "2d" : "3d");
    });
    overlayEl.querySelector("#wlTowerResetCam").addEventListener("click", () => {
      camState.targetYaw = 0.45;
      camState.targetDist = Math.max(6.2, Math.min(15.5, 5.2 + towerBooks.length * 0.28));
    });

    document.addEventListener("keydown", onKeyDown);
    switchMode(want2d ? "2d" : "3d");
    overlayEl.querySelector("#wlTowerCloseBtn").focus({ preventScroll: true });
  }

  function close() {
    document.removeEventListener("keydown", onKeyDown);
    dispose3D();
    if (overlayEl && overlayEl.parentNode) {
      overlayEl.parentNode.removeChild(overlayEl);
    }
    overlayEl = null;
  }

  function refresh(bookmarks) {
    renderSection(bookmarks);
    if (!overlayEl) return;
    const all = getReadLaterList();
    const badge = overlayEl.querySelector("#wlTowerCountBadge");
    if (badge) badge.textContent = `${all.length} 本`;
    if (selectedId && !all.some((b) => b.id === selectedId)) {
      selectedId = all.length ? all[all.length - 1].id : null;
    }
    if (viewMode === "2d") render2DList();
    else mount3DTower();
  }

  window.ThreeTower = { renderSection, open, close, refresh };
})();
