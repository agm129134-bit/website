/* ==========================================================================
 * js/three-anime-box.js —— 階段 3C：動畫 BD／DVD 盒（three.js 3D＋2D 備援）
 * --------------------------------------------------------------------------
 * 功能：
 *   - ACG 頁頂部分頁切換：「每週放送表（預設）」與「動畫盒（想看）」
 *   - 呼叫 GET /api/bangumi/wish（登入限定，帶 Bangumi token；伺服器快取 1 小時）
 *   - 播出年份 ≥2010 用 BD 盒、<2010 或無年份（「年份未定」）用 DVD 盒，每年一盒
 *   - 盒子由新到舊水平排成一列（滑鼠拖曳／底部滑桿／←→ 鍵捲動），點盒子或 Enter 掀蓋 110°
 *   - 側邊滑出該年 HTML 作品清單，點作品直接觸發既有 ACG 搜尋（openKazumiFromElement）
 *   - 支援 2D 清單切換與自動降級；切換分頁或 SPA 換頁時立即 dispose() 釋放 WebGL
 * ========================================================================== */
(function () {
  if (window.ThreeAnimeBox) return;

  const BOX_SPACING = 2.35;
  let activeTab = "calendar"; // "calendar" | "animebox"
  let viewMode = "3d"; // "3d" | "2d"
  let stage = null;
  let groups = [];
  let selectedIdx = -1;
  let scrollIndex = 0;
  let targetScrollIndex = 0;
  let boxEntries = []; // { group, root, lidPivot, lidAngle, targetLidAngle, xPos }
  let lastMeta = { loaded: false, linked: false, stale: false, fetchedAt: null, error: null, authRequired: false };
  let keyBound = false;

  function esc(str) {
    return window.ThreeStage ? window.ThreeStage.escapeHtml(str) : String(str || "");
  }

  function formatTime(iso) {
    if (!iso) return "";
    try {
      const d = new Date(iso);
      const pad = (n) => String(n).padStart(2, "0");
      return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    } catch (e) {
      return "";
    }
  }

  function dispose3D() {
    if (stage) {
      stage.dispose();
      stage = null;
    }
    boxEntries = [];
  }

  function openBangumiModal() {
    const modalEl = document.getElementById("bangumiSyncModal");
    if (modalEl && window.bootstrap && window.bootstrap.Modal) {
      window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
    }
  }

  async function fetchWishData(forceRefresh = false) {
    const bgmToken = typeof window.getBangumiToken === "function" ? window.getBangumiToken() : "";
    const headers = {};
    if (bgmToken) headers["Authorization"] = `Bearer ${bgmToken}`;
    const url = forceRefresh ? "/api/bangumi/wish?refresh=1" : "/api/bangumi/wish";

    renderLoading();
    try {
      const res = await fetch(url, { headers });
      if (res.status === 401) {
        groups = [];
        lastMeta = { loaded: true, linked: false, stale: false, fetchedAt: null, error: null, authRequired: true };
        renderPanel();
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        groups = [];
        lastMeta = {
          loaded: true,
          linked: true,
          stale: false,
          fetchedAt: null,
          error: data.error || "Bangumi 目前無法連線，所以這裡暫時顯示不了內容",
          authRequired: false
        };
        renderPanel();
        return;
      }
      groups = Array.isArray(data.groups) ? data.groups : [];
      lastMeta = {
        loaded: true,
        linked: !!data.linked,
        stale: !!data.stale,
        fetchedAt: data.fetchedAt || null,
        error: data.error || null,
        authRequired: false
      };
      selectedIdx = groups.length > 0 ? 0 : -1;
      scrollIndex = 0;
      targetScrollIndex = 0;
      renderPanel();
    } catch (e) {
      groups = [];
      lastMeta = {
        loaded: true,
        linked: true,
        stale: false,
        fetchedAt: null,
        error: "Bangumi 目前無法連線，所以這裡暫時顯示不了內容",
        authRequired: false
      };
      renderPanel();
    }
  }

  function renderLoading() {
    const body = document.getElementById("wlAnimeBoxBody");
    if (!body) return;
    dispose3D();
    body.innerHTML = `
      <div class="wl-animebox-empty">
        <div class="spinner-border text-primary mb-2" role="status"></div>
        <div>正在讀取 Bangumi「想看」動畫清單…</div>
      </div>`;
  }

  function renderDrawer() {
    const drawer = document.getElementById("wlAnimeBoxDrawer");
    const ws = document.getElementById("wlAnimeBoxWorkspace");
    if (!drawer) return;
    if (selectedIdx < 0 || !groups[selectedIdx]) {
      drawer.hidden = true;
      drawer.innerHTML = "";
      if (ws) ws.classList.add("no-drawer");
      return;
    }
    const g = groups[selectedIdx];
    const isBd = g.boxType === "bd";
    drawer.hidden = false;
    if (ws) ws.classList.remove("no-drawer");

    const itemsHtml = g.items.map((it) => {
      const displayTitle = it.nameCn || it.name || `作品 #${it.id}`;
      const subParts = [];
      if (it.name && it.name !== displayTitle) subParts.push(it.name);
      if (it.date) subParts.push(it.date);
      if (it.score != null) subParts.push(`★ ${it.score}`);
      return `
        <button type="button" class="wl-animebox-item" data-title="${esc(displayTitle)}" data-cover="${esc(it.image || "")}">
          ${it.image ? `<img src="${esc(it.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<div style="width:44px;height:60px;border-radius:6px;display:flex;align-items:center;justify-content:center;background:var(--bg-surface);border:1px solid var(--border);"><i class="bi bi-film"></i></div>`}
          <div style="min-width:0;flex:1;">
            <div class="wl-animebox-item-title">${esc(displayTitle)}</div>
            ${subParts.length ? `<div class="wl-animebox-item-sub">${esc(subParts.join(" · "))}</div>` : ""}
          </div>
          <i class="bi bi-play-circle text-primary" aria-hidden="true"></i>
        </button>`;
    }).join("");

    drawer.innerHTML = `
      <div class="d-flex justify-content-between align-items-center mb-2">
        <div class="d-flex align-items-center gap-2">
          <span class="${isBd ? "wl-animebox-badge-bd" : "wl-animebox-badge-dvd"}">${isBd ? "Blu-ray" : "DVD"}</span>
          <strong>${esc(g.year)}（${g.items.length} 部）</strong>
        </div>
        <button type="button" class="btn-close btn-sm" id="wlAnimeBoxDrawerClose" aria-label="闔上盒子"></button>
      </div>
      <p class="small text-muted mb-2">點擊任一作品即可開啟 ACG 劇院搜尋播放來源。</p>
      <div>${itemsHtml}</div>
    `;

    const closeBtn = drawer.querySelector("#wlAnimeBoxDrawerClose");
    if (closeBtn) closeBtn.addEventListener("click", () => selectBox(-1));
    drawer.querySelectorAll(".wl-animebox-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (typeof window.openKazumiFromElement === "function") {
          window.openKazumiFromElement(btn);
        }
      });
    });
  }

  function selectBox(idx) {
    selectedIdx = idx >= 0 && idx < groups.length ? idx : -1;
    if (selectedIdx >= 0) {
      targetScrollIndex = selectedIdx;
      const range = document.getElementById("wlAnimeBoxRange");
      if (range) range.value = String(selectedIdx);
    }
    boxEntries.forEach((entry, i) => {
      entry.targetLidAngle = i === selectedIdx ? -Math.PI * 0.61 : 0; // 掀開 110°
    });
    if (viewMode === "2d") {
      document.querySelectorAll(".wl-animebox-yearcard").forEach((card, i) => {
        card.classList.toggle("is-selected", i === selectedIdx);
      });
    }
    renderDrawer();
  }

  async function mount3DBoxes() {
    dispose3D();
    const stageHost = document.getElementById("wlAnimeBoxStage");
    if (!stageHost || groups.length === 0) return;

    if (!window.ThreeStage || !window.ThreeStage.canUse3D()) {
      viewMode = "2d";
      renderPanel();
      return;
    }

    try {
      await window.ThreeStage.loadThree();
    } catch (e) {
      viewMode = "2d";
      renderPanel();
      return;
    }

    if (activeTab !== "animebox" || viewMode !== "3d") return;
    const TS = window.ThreeStage;

    stage = TS.createStage(stageHost, {
      fov: 38,
      cameraPos: [0, 0.7, 7.6],
      onFrame(dt) {
        const lerp = Math.min(1, dt * 8);
        scrollIndex += (targetScrollIndex - scrollIndex) * lerp;
        const camX = scrollIndex * BOX_SPACING;
        stage.camera.position.x = camX;
        stage.camera.lookAt(camX, 0.05, 0);

        for (const entry of boxEntries) {
          entry.lidAngle += (entry.targetLidAngle - entry.lidAngle) * Math.min(1, dt * 9);
          entry.lidPivot.rotation.y = entry.lidAngle;
        }
      }
    });

    const THREE = stage.THREE;
    // 展示層板
    const shelfW = Math.max(12, groups.length * BOX_SPACING + 8);
    const shelf = new THREE.Mesh(
      new THREE.BoxGeometry(shelfW, 0.16, 2.2),
      new THREE.MeshStandardMaterial({ color: 0x5c4330, roughness: 0.8 })
    );
    shelf.position.set(((groups.length - 1) * BOX_SPACING) / 2, -1.2, 0);
    stage.scene.add(shelf);

    boxEntries = groups.map((g, idx) => {
      const isBd = g.boxType === "bd";
      const w = 1.48;
      const h = isBd ? 1.88 : 2.16;
      const d = isBd ? 0.22 : 0.28;
      const xPos = idx * BOX_SPACING;

      const root = new THREE.Group();
      root.position.set(xPos, -1.12 + h / 2, 0);

      const caseColor = isBd ? 0x0f5ea8 : 0x2a2f38;
      const caseMat = new THREE.MeshStandardMaterial({
        color: caseColor,
        roughness: isBd ? 0.35 : 0.65,
        metalness: isBd ? 0.12 : 0.05
      });
      const innerMat = new THREE.MeshStandardMaterial({ color: isBd ? 0x16395c : 0x1c1f24, roughness: 0.7 });

      // 盒身（背板＋光碟座）
      const bodyMesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d * 0.78), caseMat);
      bodyMesh.position.z = -d * 0.11;
      bodyMesh.userData.groupIndex = idx;
      root.add(bodyMesh);

      // 內嵌光碟裝飾
      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.48, 0.48, 0.02, 28),
        new THREE.MeshStandardMaterial({ color: isBd ? 0xa5d8ff : 0xe5e7eb, roughness: 0.2, metalness: 0.7 })
      );
      disc.rotation.x = Math.PI / 2;
      disc.position.set(0.05, 0, d * 0.29);
      disc.userData.groupIndex = idx;
      root.add(disc);

      // 封面樞紐（繞左側掀開 110°）
      const previewNames = g.items.slice(0, 2).map((it) => it.nameCn || it.name).join(" / ");
      const coverTex = TS.makeTextTexture(THREE, {
        style: isBd ? "bd" : "dvd",
        width: 384,
        height: isBd ? 480 : 540,
        bg: isBd ? "#102845" : "#24272e",
        bg2: isBd ? "#183e68" : "#15171c",
        fg: "#f8fafc",
        title: g.year,
        subtitle: `共 ${g.items.length} 部`,
        badge: previewNames
      });
      const lidFrontMat = new THREE.MeshStandardMaterial({ map: coverTex, roughness: 0.42, metalness: 0.08 });

      const lidPivot = new THREE.Group();
      lidPivot.position.set(-w / 2, 0, d * 0.32);
      const lidMesh = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, 0.045),
        [caseMat, caseMat, caseMat, caseMat, lidFrontMat, innerMat]
      );
      lidMesh.position.set(w / 2, 0, 0);
      lidMesh.userData.groupIndex = idx;
      lidPivot.add(lidMesh);
      root.add(lidPivot);

      stage.scene.add(root);
      return {
        group: g,
        root,
        lidPivot,
        lidAngle: 0,
        targetLidAngle: idx === selectedIdx ? -Math.PI * 0.61 : 0,
        xPos
      };
    });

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
      targetScrollIndex = TS.clamp(targetScrollIndex - dx * 0.008, 0, Math.max(0, groups.length - 1));
      const range = document.getElementById("wlAnimeBoxRange");
      if (range) range.value = String(Math.round(targetScrollIndex));
    });
    canvas.addEventListener("pointerup", (e) => {
      if (!dragging) return;
      dragging = false;
      if (!moved) {
        const rect = canvas.getBoundingClientRect();
        pointer.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
        pointer.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
        raycaster.setFromCamera(pointer, stage.camera);
        const meshes = [];
        boxEntries.forEach((b) => b.root.traverse((o) => { if (o.isMesh) meshes.push(o); }));
        const hits = raycaster.intersectObjects(meshes, false);
        if (hits.length > 0 && typeof hits[0].object.userData.groupIndex === "number") {
          const hitIdx = hits[0].object.userData.groupIndex;
          selectBox(hitIdx === selectedIdx ? -1 : hitIdx);
        }
      }
    });
    canvas.addEventListener("wheel", (e) => {
      if (groups.length <= 1) return;
      e.preventDefault();
      targetScrollIndex = TS.clamp(targetScrollIndex + (e.deltaY > 0 ? 0.6 : -0.6), 0, groups.length - 1);
      const range = document.getElementById("wlAnimeBoxRange");
      if (range) range.value = String(Math.round(targetScrollIndex));
    }, { passive: false });

    stage.start();
  }

  function renderPanel() {
    const body = document.getElementById("wlAnimeBoxBody");
    const toggleBtn = document.getElementById("btnAnimeBoxModeToggle");
    const statusBar = document.getElementById("wlAnimeBoxStatus");
    if (!body) return;
    dispose3D();

    if (statusBar) {
      if (lastMeta.stale && lastMeta.fetchedAt) {
        statusBar.hidden = false;
        statusBar.textContent = `Bangumi 暫時無法連線，以下顯示 ${formatTime(lastMeta.fetchedAt)} 的快取資料。`;
      } else {
        statusBar.hidden = true;
        statusBar.textContent = "";
      }
    }

    if (toggleBtn) {
      const can3d = !!(window.ThreeStage && window.ThreeStage.canUse3D());
      toggleBtn.disabled = !can3d || groups.length === 0;
      toggleBtn.innerHTML = viewMode === "3d"
        ? '<i class="bi bi-grid me-1" aria-hidden="true"></i>切換 2D 清單'
        : `<i class="bi bi-box me-1" aria-hidden="true"></i>${can3d ? "切換 3D 動畫盒" : "目前僅支援 2D"}`;
    }

    if (lastMeta.authRequired) {
      body.innerHTML = `
        <div class="wl-animebox-empty">
          <i class="bi bi-person-lock fs-2 d-block mb-2" aria-hidden="true"></i>
          <p class="mb-0">登入帳號並連結 Bangumi 後，即可將「想看」動畫依年份收進 BD／DVD 盒。</p>
        </div>`;
      return;
    }

    if (!lastMeta.linked) {
      body.innerHTML = `
        <div class="wl-animebox-empty">
          <i class="bi bi-link-45deg fs-2 d-block mb-2" aria-hidden="true"></i>
          <p class="mb-3">先到 ACG 專區連結 Bangumi（輸入 Access Token 驗證），即可自動依年份整理「想看」動畫盒。</p>
          <button type="button" class="btn btn-sm btn-primary" id="btnAnimeBoxLinkBgm">
            <i class="bi bi-arrow-repeat me-1" aria-hidden="true"></i>開啟 Bangumi 同步設定
          </button>
        </div>`;
      const btn = body.querySelector("#btnAnimeBoxLinkBgm");
      if (btn) btn.addEventListener("click", openBangumiModal);
      return;
    }

    if (lastMeta.error && groups.length === 0) {
      body.innerHTML = `
        <div class="wl-animebox-empty">
          <i class="bi bi-cloud-slash fs-2 d-block mb-2 text-warning" aria-hidden="true"></i>
          <p class="mb-3">${esc(lastMeta.error)}</p>
          <button type="button" class="btn btn-sm btn-outline-primary" id="btnAnimeBoxRetry">
            <i class="bi bi-arrow-clockwise me-1" aria-hidden="true"></i>重試
          </button>
        </div>`;
      const retry = body.querySelector("#btnAnimeBoxRetry");
      if (retry) retry.addEventListener("click", () => fetchWishData(true));
      return;
    }

    if (groups.length === 0) {
      body.innerHTML = `
        <div class="wl-animebox-empty">
          <i class="bi bi-disc fs-2 d-block mb-2" aria-hidden="true"></i>
          <p class="mb-0">你的 Bangumi「想看」清單目前是空的。</p>
        </div>`;
      return;
    }

    const can3d = !!(window.ThreeStage && window.ThreeStage.canUse3D());
    if (viewMode === "3d" && !can3d) viewMode = "2d";

    if (viewMode === "3d") {
      body.innerHTML = `
        <div class="wl-animebox-workspace" id="wlAnimeBoxWorkspace">
          <div class="wl-animebox-stage-wrap">
            <div class="wl-animebox-stage" id="wlAnimeBoxStage" tabindex="0" aria-label="3D 動畫盒展示區，可用左右方向鍵切換年份、Enter 開盒"></div>
            <div class="wl-animebox-scrubber">
              <span class="text-muted">新</span>
              <input type="range" id="wlAnimeBoxRange" min="0" max="${Math.max(0, groups.length - 1)}" step="1" value="${Math.max(0, Math.round(targetScrollIndex))}" aria-label="切換動畫盒年份">
              <span class="text-muted">舊</span>
            </div>
          </div>
          <aside class="wl-animebox-drawer" id="wlAnimeBoxDrawer" aria-label="該年動畫清單"></aside>
        </div>`;
      const range = body.querySelector("#wlAnimeBoxRange");
      if (range) {
        range.addEventListener("input", () => {
          targetScrollIndex = Number(range.value) || 0;
        });
      }
      renderDrawer();
      mount3DBoxes();
    } else {
      body.innerHTML = `
        <div class="wl-animebox-workspace" id="wlAnimeBoxWorkspace">
          <div class="wl-animebox-grid2d">
            ${groups.map((g, i) => `
              <button type="button" class="wl-animebox-yearcard${i === selectedIdx ? " is-selected" : ""}" data-group-idx="${i}">
                <div class="d-flex justify-content-between align-items-center mb-1">
                  <strong class="fs-5">${esc(g.year)}</strong>
                  <span class="${g.boxType === "bd" ? "wl-animebox-badge-bd" : "wl-animebox-badge-dvd"}">${g.boxType === "bd" ? "Blu-ray" : "DVD"}</span>
                </div>
                <div class="small text-muted">共 ${g.items.length} 部想看作品</div>
              </button>
            `).join("")}
          </div>
          <aside class="wl-animebox-drawer" id="wlAnimeBoxDrawer" aria-label="該年動畫清單"></aside>
        </div>`;
      body.querySelectorAll(".wl-animebox-yearcard").forEach((card) => {
        card.addEventListener("click", () => selectBox(Number(card.dataset.groupIdx)));
      });
      renderDrawer();
    }
  }

  function onKeyDown(e) {
    if (activeTab !== "animebox" || groups.length === 0) return;
    if (document.querySelector(".modal.show, .offcanvas.show")) return;
    const tag = (document.activeElement && document.activeElement.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      targetScrollIndex = Math.max(0, Math.round(targetScrollIndex) - 1);
      const r = document.getElementById("wlAnimeBoxRange");
      if (r) r.value = String(targetScrollIndex);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      targetScrollIndex = Math.min(groups.length - 1, Math.round(targetScrollIndex) + 1);
      const r = document.getElementById("wlAnimeBoxRange");
      if (r) r.value = String(targetScrollIndex);
    } else if (e.key === "Enter" && document.activeElement && document.activeElement.id === "wlAnimeBoxStage") {
      e.preventDefault();
      selectBox(Math.round(targetScrollIndex));
    }
  }

  function switchTab(tab) {
    activeTab = tab === "animebox" ? "animebox" : "calendar";
    const btnCal = document.getElementById("btnAcgTabCalendar");
    const btnBox = document.getElementById("btnAcgTabAnimeBox");
    const calWrap = document.getElementById("acgCalendarWrap");
    const boxSec = document.getElementById("acgAnimeBoxSection");

    if (btnCal) {
      btnCal.classList.toggle("is-active", activeTab === "calendar");
      btnCal.setAttribute("aria-selected", activeTab === "calendar" ? "true" : "false");
    }
    if (btnBox) {
      btnBox.classList.toggle("is-active", activeTab === "animebox");
      btnBox.setAttribute("aria-selected", activeTab === "animebox" ? "true" : "false");
    }
    if (calWrap) calWrap.hidden = activeTab !== "calendar";
    if (boxSec) boxSec.hidden = activeTab !== "animebox";

    if (activeTab === "calendar") {
      dispose3D();
    } else {
      if (!lastMeta.loaded) fetchWishData(false);
      else renderPanel();
    }
  }

  function init() {
    const btnCal = document.getElementById("btnAcgTabCalendar");
    const btnBox = document.getElementById("btnAcgTabAnimeBox");
    if (!btnCal || !btnBox) return;

    if (!btnCal.dataset.wlBound) {
      btnCal.dataset.wlBound = "1";
      btnCal.addEventListener("click", () => switchTab("calendar"));
    }
    if (!btnBox.dataset.wlBound) {
      btnBox.dataset.wlBound = "1";
      btnBox.addEventListener("click", () => switchTab("animebox"));
    }

    const refreshBtn = document.getElementById("btnAnimeBoxRefresh");
    if (refreshBtn && !refreshBtn.dataset.wlBound) {
      refreshBtn.dataset.wlBound = "1";
      refreshBtn.addEventListener("click", () => fetchWishData(true));
    }
    const modeBtn = document.getElementById("btnAnimeBoxModeToggle");
    if (modeBtn && !modeBtn.dataset.wlBound) {
      modeBtn.dataset.wlBound = "1";
      modeBtn.addEventListener("click", () => {
        viewMode = viewMode === "3d" ? "2d" : "3d";
        renderPanel();
      });
    }

    if (!keyBound) {
      keyBound = true;
      document.addEventListener("keydown", onKeyDown);
    }
    // 回到預設分頁
    activeTab = "calendar";
  }

  function dispose() {
    dispose3D();
    activeTab = "calendar";
  }

  document.addEventListener("DOMContentLoaded", init);
  window.ThreeAnimeBox = { init, dispose, switchTab, refresh: () => fetchWishData(true) };
})();
