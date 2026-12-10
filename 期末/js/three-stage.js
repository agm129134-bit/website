/* ==========================================================================
 * js/three-stage.js —— 階段 3C 共用 three.js 核心模組
 * --------------------------------------------------------------------------
 * 職責：
 *   1. 第一次用到才動態 import() 本地 js/vendor/three.module.min.js（不用 CDN）
 *   2. 偵測 WebGL 與 prefers-reduced-motion，不可用或載入失敗時自動降級 2D
 *   3. 管理 WebGLRenderer、ResizeObserver、分頁隱藏暫停（visibilitychange）
 *   4. 面板關閉時呼叫 dispose() 徹底釋放幾何體、材質、貼圖與 WebGL context
 *   5. 提供 Canvas 2D 中日文字貼圖工具（書脊、書皮、BD／DVD 盒封面）
 * ========================================================================== */
(function () {
  if (window.ThreeStage) return;

  const THREE_URL = "/js/vendor/three.module.min.js";
  const CJK_FONT = '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", "Hiragino Sans", system-ui, sans-serif';

  let threePromise = null;
  let threeModule = null;
  let loadFailed = false;
  let webglSupport = null;

  function hasWebGL() {
    if (webglSupport !== null) return webglSupport;
    try {
      const c = document.createElement("canvas");
      const gl = c.getContext("webgl2") || c.getContext("webgl") || c.getContext("experimental-webgl");
      webglSupport = !!gl;
      if (gl && typeof gl.getExtension === "function") {
        const ext = gl.getExtension("WEBGL_lose_context");
        if (ext) ext.loseContext();
      }
    } catch (e) {
      webglSupport = false;
    }
    return webglSupport;
  }

  function prefersReducedMotion() {
    try {
      return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    } catch (e) {
      return false;
    }
  }

  function canUse3D() {
    return hasWebGL() && !prefersReducedMotion() && !loadFailed;
  }

  async function loadThree() {
    if (threeModule) return threeModule;
    if (loadFailed) throw new Error("three.js 先前載入失敗");
    if (!hasWebGL()) {
      loadFailed = true;
      throw new Error("此瀏覽器不支援 WebGL");
    }
    if (!threePromise) {
      threePromise = import(THREE_URL)
        .then((mod) => {
          threeModule = mod;
          return mod;
        })
        .catch((err) => {
          loadFailed = true;
          threePromise = null;
          console.warn("[ThreeStage] 無法載入本地 three.js，改用 2D 模式：", err);
          throw err;
        });
    }
    return threePromise;
  }

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function easeOutCubic(t) {
    const x = clamp(t, 0, 1);
    return 1 - Math.pow(1 - x, 3);
  }

  function easeInOutCubic(t) {
    const x = clamp(t, 0, 1);
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  }

  function disposeObject3D(obj) {
    if (!obj) return;
    if (obj.geometry && typeof obj.geometry.dispose === "function") {
      obj.geometry.dispose();
    }
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
    for (const m of mats) {
      if (!m) continue;
      for (const k of ["map", "bumpMap", "roughnessMap", "metalnessMap", "emissiveMap", "alphaMap"]) {
        if (m[k] && typeof m[k].dispose === "function") m[k].dispose();
      }
      if (typeof m.dispose === "function") m.dispose();
    }
  }

  function createStage(container, opts = {}) {
    if (!threeModule) throw new Error("請先呼叫 ThreeStage.loadThree()");
    const THREE = threeModule;
    const width = Math.max(1, container.clientWidth || window.innerWidth || 640);
    const height = Math.max(1, container.clientHeight || window.innerHeight || 480);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(opts.fov || 40, width / height, opts.near || 0.1, opts.far || 120);
    const cp = opts.cameraPos || [0, 0, 10];
    camera.position.set(cp[0], cp[1], cp[2]);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: "default"
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    if ("outputColorSpace" in renderer && THREE.SRGBColorSpace) {
      renderer.outputColorSpace = THREE.SRGBColorSpace;
    }
    renderer.domElement.className = "wl-three-canvas";
    renderer.domElement.setAttribute("aria-hidden", "true");
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    // 預設柔和三點燈光（木質書房感）
    if (opts.defaultLights !== false) {
      const hemi = new THREE.HemisphereLight(0xfff8ee, 0x3b322c, 0.95);
      scene.add(hemi);
      const key = new THREE.DirectionalLight(0xfff6e8, 1.15);
      key.position.set(5, 9, 8);
      scene.add(key);
      const rim = new THREE.DirectionalLight(0xcfe4ff, 0.45);
      rim.position.set(-7, 4, -5);
      scene.add(rim);
    }

    let rafId = 0;
    let running = false;
    let disposed = false;
    let lastTime = performance.now();

    function handleResize() {
      if (disposed) return;
      const w = Math.max(1, container.clientWidth || 1);
      const h = Math.max(1, container.clientHeight || 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      if (typeof opts.onResize === "function") opts.onResize(w, h);
      renderer.render(scene, camera);
    }

    let ro = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => handleResize());
      ro.observe(container);
    }
    window.addEventListener("resize", handleResize);

    function tick(now) {
      if (!running || disposed) return;
      if (document.hidden) {
        rafId = 0;
        return;
      }
      const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;
      if (typeof opts.onFrame === "function") opts.onFrame(dt, now);
      renderer.render(scene, camera);
      rafId = requestAnimationFrame(tick);
    }

    function start() {
      if (disposed || running) return;
      running = true;
      lastTime = performance.now();
      if (!document.hidden) rafId = requestAnimationFrame(tick);
    }

    function stop() {
      running = false;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }

    function onVisibility() {
      if (disposed) return;
      if (document.hidden) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (running && !rafId) {
        lastTime = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    }
    document.addEventListener("visibilitychange", onVisibility);

    function renderOnce() {
      if (!disposed) renderer.render(scene, camera);
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("resize", handleResize);
      if (ro) {
        ro.disconnect();
        ro = null;
      }
      scene.traverse(disposeObject3D);
      try {
        renderer.dispose();
        if (typeof renderer.forceContextLoss === "function") {
          renderer.forceContextLoss();
        }
      } catch (e) {}
      if (renderer.domElement && renderer.domElement.parentNode) {
        renderer.domElement.parentNode.removeChild(renderer.domElement);
      }
    }

    return {
      THREE,
      scene,
      camera,
      renderer,
      canvas: renderer.domElement,
      start,
      stop,
      renderOnce,
      resize: handleResize,
      dispose
    };
  }

  function wrapLines(ctx, text, maxWidth, maxLines) {
    const clean = String(text || "").replace(/\s+/g, " ").trim();
    if (!clean) return [""];
    const lines = [];
    let current = "";
    for (const ch of clean) {
      const test = current + ch;
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = ch;
        if (lines.length >= maxLines - 1) break;
      } else {
        current = test;
      }
    }
    if (current) {
      const remaining = clean.slice(lines.join("").length);
      let last = remaining;
      if (ctx.measureText(last).width > maxWidth) {
        while (last.length > 1 && ctx.measureText(last + "…").width > maxWidth) {
          last = last.slice(0, -1);
        }
        last += "…";
      }
      lines.push(last);
    }
    return lines.slice(0, maxLines);
  }

  /**
   * 產生支援中日文的 CanvasTexture
   * opts.style: "cover" | "spine" | "bd" | "dvd"
   */
  function makeTextTexture(THREE, opts = {}) {
    const w = opts.width || 512;
    const h = opts.height || 512;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");

    const bg = opts.bg || "#4b382a";
    const fg = opts.fg || "#f7f1e5";
    const accent = opts.accent || "#d4a359";

    // 底色與細微紙質／光澤漸層
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, bg);
    grad.addColorStop(1, opts.bg2 || bg);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = "rgba(255,255,255,0.06)";
    ctx.fillRect(0, 0, w, h * 0.35);

    if (opts.style === "spine") {
      // 書脊橫向條紋＋文字（水平排，適用積讀書塔或直書脊）
      ctx.fillStyle = accent;
      ctx.fillRect(0, 0, 14, h);
      ctx.fillRect(w - 14, 0, 14, h);
      ctx.fillStyle = fg;
      ctx.font = `700 ${Math.round(h * 0.44)}px ${CJK_FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const lines = wrapLines(ctx, opts.title || "未命名", w - 48, 1);
      ctx.fillText(lines[0], w / 2, h / 2);
    } else if (opts.style === "bd" || opts.style === "dvd") {
      const isBd = opts.style === "bd";
      const barH = Math.round(h * 0.14);
      // 頂部 BD 藍光條或 DVD 深灰條
      ctx.fillStyle = isBd ? "#0f6cbd" : "#22262e";
      ctx.fillRect(0, 0, w, barH);
      ctx.fillStyle = "#ffffff";
      ctx.font = `800 ${Math.round(barH * 0.48)}px ${CJK_FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(isBd ? "Blu-ray Disc" : "DVD VIDEO", w / 2, barH / 2);

      // 外框光澤
      ctx.strokeStyle = isBd ? "rgba(110,190,255,0.45)" : "rgba(255,255,255,0.22)";
      ctx.lineWidth = 6;
      ctx.strokeRect(10, barH + 10, w - 20, h - barH - 20);

      // 年份大字
      ctx.fillStyle = fg;
      const yearStr = String(opts.title || "");
      const yearSize = yearStr.length > 4 ? Math.round(w * 0.16) : Math.round(w * 0.25);
      ctx.font = `900 ${yearSize}px ${CJK_FONT}`;
      ctx.fillText(yearStr, w / 2, h * 0.48);

      // 作品數徽章
      if (opts.subtitle) {
        const badgeW = Math.round(w * 0.56);
        const badgeH = Math.round(h * 0.11);
        const bx = (w - badgeW) / 2;
        const by = h * 0.68;
        ctx.fillStyle = isBd ? "rgba(15,108,189,0.88)" : "rgba(212,163,89,0.9)";
        ctx.fillRect(bx, by, badgeW, badgeH);
        ctx.fillStyle = isBd ? "#ffffff" : "#1c1917";
        ctx.font = `700 ${Math.round(badgeH * 0.52)}px ${CJK_FONT}`;
        ctx.fillText(opts.subtitle, w / 2, by + badgeH / 2);
      }

      if (opts.badge) {
        ctx.fillStyle = "rgba(255,255,255,0.72)";
        ctx.font = `600 ${Math.round(h * 0.04)}px ${CJK_FONT}`;
        const preview = wrapLines(ctx, opts.badge, w - 48, 2);
        preview.forEach((ln, idx) => {
          ctx.fillText(ln, w / 2, h * 0.86 + idx * Math.round(h * 0.052));
        });
      }
    } else {
      // 一般書皮封面
      ctx.strokeStyle = accent;
      ctx.lineWidth = 8;
      ctx.strokeRect(24, 24, w - 48, h - 48);
      ctx.strokeStyle = "rgba(255,255,255,0.22)";
      ctx.lineWidth = 2;
      ctx.strokeRect(38, 38, w - 76, h - 76);

      if (opts.badge) {
        ctx.fillStyle = accent;
        ctx.font = `700 ${Math.round(w * 0.055)}px ${CJK_FONT}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(opts.badge).slice(0, 20), w / 2, h * 0.18);
      }

      ctx.fillStyle = fg;
      const fontSize = Math.round(w * 0.088);
      ctx.font = `700 ${fontSize}px ${CJK_FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const lines = wrapLines(ctx, opts.title || "未命名書籤", w - 110, 4);
      const lineH = fontSize * 1.32;
      const startY = h * 0.5 - ((lines.length - 1) * lineH) / 2;
      lines.forEach((ln, idx) => {
        ctx.fillText(ln, w / 2, startY + idx * lineH);
      });

      if (opts.subtitle) {
        ctx.fillStyle = "rgba(255,255,255,0.75)";
        ctx.font = `500 ${Math.round(w * 0.048)}px ${CJK_FONT}`;
        const sub = wrapLines(ctx, opts.subtitle, w - 110, 1)[0];
        ctx.fillText(sub, w / 2, h * 0.84);
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /**
   * 讀取目前主題色系變數，提供 3D 場景與貼圖協調配色
   */
  function getThemePalette() {
    const cs = getComputedStyle(document.documentElement);
    const get = (v, fb) => (cs.getPropertyValue(v) || "").trim() || fb;
    return {
      bg: get("--bg-surface", "#f8f5ef"),
      card: get("--bg-card", "#ffffff"),
      text: get("--text-primary", "#2c241d"),
      muted: get("--text-muted", "#6c6258"),
      accent: get("--accent", "#8b5a2b"),
      border: get("--border", "#d8cfc2")
    };
  }

  window.ThreeStage = {
    loadThree,
    hasWebGL,
    prefersReducedMotion,
    canUse3D,
    createStage,
    makeTextTexture,
    getThemePalette,
    escapeHtml,
    clamp,
    easeOutCubic,
    easeInOutCubic
  };
})();
