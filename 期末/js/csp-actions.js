// ==================== 嚴格版 CSP 共用事件分派器與樣式套用器 ====================
// 用途：取代 HTML 與 JS 模板字串裡所有的內嵌事件屬性與動態行內樣式，讓 CSP 可以移除 'unsafe-inline'。
// 運作方式：
//   1. 白名單機制：只允許呼叫透過 window.WLActions.register({...}) 明確登記的函式，
//      絕不使用 window[name] 或路徑存取，避免攻擊者透過注入 data-on-* 呼叫任意全域函式。
//   2. 直接綁定：利用 MutationObserver（於 <head> 最前面同步載入）即時攔截新加入的元素並直接
//      addEventListener，維持與原本內嵌事件完全一致的冒泡順序與 stopPropagation 行為。
//   3. 圖片備援與動態樣式：同步處理 data-fallback-src、data-fallback-hide 與 data-style（透過 CSSOM 套用，不受 CSP 限制）。
(function () {
  "use strict";

  // 支援的事件清單（對應 data-on-<事件>）
  var EVENTS = ["click", "change", "input", "keydown", "focus", "submit"];

  // 動作白名單註冊表（不繼承 Object.prototype，避免命中 toString / constructor 等原型屬性）
  var registry = Object.create(null);

  // 記錄已綁定過監聽器與初始 data-style 的元素，避免重複綁定或覆寫 JS 後續改動的 style
  var boundElements = new WeakSet();

  // 符合下列任一屬性的元素都需要處理
  var SELECTOR = [
    "[data-on-click]",
    "[data-on-change]",
    "[data-on-input]",
    "[data-on-keydown]",
    "[data-on-focus]",
    "[data-on-submit]",
    "[data-on-click-stop]",
    "[data-fallback-src]",
    "[data-fallback-hide]",
    "[data-style]"
  ].join(",");

  // HTML 屬性值跳脫，供 WLActions.attrs 產生安全的屬性字串
  function escapeAttr(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  // 解析 data-args JSON 陣列，並將特殊佔位字串轉成對應的執行期數值。
  // 若包含 "$file" 但目前沒有選取任何檔案，回傳 null 代表略過此次呼叫（比照原本 if(this.files[0])）。
  function resolveArgs(el, event, rawArgs) {
    if (!rawArgs) return [];
    var parsed;
    try {
      parsed = JSON.parse(rawArgs);
    } catch (err) {
      console.warn("[csp-actions] data-args 不是合法的 JSON：", rawArgs, err);
      return null;
    }
    if (!Array.isArray(parsed)) {
      console.warn("[csp-actions] data-args 必須是 JSON 陣列：", rawArgs);
      return null;
    }
    var out = [];
    for (var i = 0; i < parsed.length; i++) {
      var item = parsed[i];
      if (item === "$el") {
        out.push(el);
      } else if (item === "$event") {
        out.push(event);
      } else if (item === "$value") {
        out.push(el.value);
      } else if (item === "$checked") {
        out.push(Boolean(el.checked));
      } else if (item === "$file") {
        var file = el.files && el.files[0];
        if (!file) return null;
        out.push(file);
      } else {
        out.push(item);
      }
    }
    return out;
  }

  // 套用圖片載入失敗時的備援行為（換備用網址或隱藏），並防止備用圖也失敗時造成無限迴圈
  function applyImageFallback(el) {
    var fallbackSrc = el.getAttribute("data-fallback-src");
    if (fallbackSrc) {
      var resolvedFallback = fallbackSrc;
      try {
        resolvedFallback = new URL(fallbackSrc, document.baseURI).href;
      } catch (e) {}
      if (el.getAttribute("src") !== fallbackSrc && el.src !== resolvedFallback) {
        el.src = fallbackSrc;
        return;
      }
    }
    if (el.hasAttribute("data-fallback-hide")) {
      el.style.display = "none";
    }
  }

  // 把 data-style 的宣告逐一套到元素上，但跳過元素上已經有值的屬性（那是 JS 在綁定前就設好的）
  var scratch = document.createElement("div");
  function applyInitialStyle(el, cssText) {
    if (!el.style.cssText) {
      el.style.cssText = cssText;
      return;
    }
    scratch.style.cssText = cssText;
    for (var i = 0; i < scratch.style.length; i++) {
      var prop = scratch.style[i];
      if (!el.style.getPropertyValue(prop)) {
        el.style.setProperty(prop, scratch.style.getPropertyValue(prop), scratch.style.getPropertyPriority(prop));
      }
    }
  }

  // 為單一元素綁定所有 data-on-*、data-on-click-stop、圖片備援與初始 data-style
  function bindElement(el) {
    if (!el || el.nodeType !== 1 || boundElements.has(el)) return;
    boundElements.add(el);

    // 1. 套用初始動態行內樣式（CSSOM 不受 CSP style-src 'self' 限制）
    //    MutationObserver 是稍後（微任務）才執行的：若 JS 在元素插入後已經先用 el.style.xxx 改過某個屬性
    //    （例如剛 innerHTML 完就把 display 改成 block），那個屬性要以 JS 的值為準，只補上還沒設過的，
    //    行為才會和原本寫在 style="" 屬性裡一樣。
    if (el.hasAttribute("data-style")) {
      applyInitialStyle(el, el.getAttribute("data-style") || "");
    }

    // 2. 僅停止點擊冒泡（不呼叫任何函式）
    if (el.hasAttribute("data-on-click-stop")) {
      el.addEventListener("click", function (event) {
        event.stopPropagation();
      });
    }

    // 3. 依序綁定支援的各類事件
    for (var i = 0; i < EVENTS.length; i++) {
      (function (eventName) {
        var attrName = "data-on-" + eventName;
        if (!el.hasAttribute(attrName)) return;

        el.addEventListener(eventName, function (event) {
          var actionName = el.getAttribute(attrName);
          if (!actionName) return;

          // 有指定 data-key 時，按鍵不符直接略過
          var requiredKey = el.getAttribute("data-key");
          if (requiredKey && event.key !== requiredKey) return;

          // 支援各事件獨立參數（data-args-<事件>）或共用 data-args
          var rawArgs = el.getAttribute("data-args-" + eventName);
          if (rawArgs === null) rawArgs = el.getAttribute("data-args");

          var args = resolveArgs(el, event, rawArgs);
          if (args === null) return;

          if (el.hasAttribute("data-stop")) {
            event.stopPropagation();
          }
          if (el.hasAttribute("data-prevent")) {
            event.preventDefault();
          }

          var fn = registry[actionName];
          if (typeof fn !== "function") {
            console.warn("[csp-actions] 未登記的動作：" + actionName);
            return;
          }

          var result = fn.apply(el, args);
          if (result === false) {
            event.preventDefault();
          }
        });
      })(EVENTS[i]);
    }

    // 4. 圖片載入失敗備援
    if (el.hasAttribute("data-fallback-src") || el.hasAttribute("data-fallback-hide")) {
      el.addEventListener("error", function () {
        applyImageFallback(el);
      });
      // 若綁定當下圖片已經載入失敗，立即套用備援
      if (el.tagName === "IMG" && el.complete && el.naturalWidth === 0 && el.getAttribute("src")) {
        applyImageFallback(el);
      }
    }
  }

  // 掃描一個節點及其所有子孫元素
  function scanTree(root) {
    if (!root) return;
    if (root.nodeType === 1) {
      if (root.matches && root.matches(SELECTOR)) {
        bindElement(root);
      }
    }
    if (root.querySelectorAll) {
      var list = root.querySelectorAll(SELECTOR);
      for (var i = 0; i < list.length; i++) {
        bindElement(list[i]);
      }
    }
  }

  // 登記白名單動作函式（可多次呼叫並累加；名稱重複時以後者覆蓋並發出警告）
  function register(map) {
    if (!map || typeof map !== "object") return;
    var keys = Object.keys(map);
    for (var i = 0; i < keys.length; i++) {
      var name = keys[i];
      var fn = map[name];
      if (typeof fn !== "function") {
        console.warn("[csp-actions] 略過非函式項目：" + name);
        continue;
      }
      if (name in registry && registry[name] !== fn) {
        console.warn("[csp-actions] 重複登記的動作（將以後者覆蓋）：" + name);
      }
      registry[name] = fn;
    }
  }

  // 給 JS 模板字串使用：產生已做完 HTML 屬性跳脫的 data-on-* 與 data-args 屬性字串
  // 範例：WLActions.attrs('click', 'deleteBookmark', [item.id])
  function attrs(eventName, actionName, args, opts) {
    if (EVENTS.indexOf(eventName) === -1) {
      console.warn("[csp-actions] 不支援的事件類型：" + eventName);
      return "";
    }
    var parts = ['data-on-' + eventName + '="' + escapeAttr(actionName) + '"'];
    if (Array.isArray(args) && args.length > 0) {
      parts.push('data-args="' + escapeAttr(JSON.stringify(args)) + '"');
    }
    if (opts && typeof opts === "object") {
      if (opts.stop) parts.push("data-stop");
      if (opts.prevent) parts.push("data-prevent");
      if (opts.key) parts.push('data-key="' + escapeAttr(opts.key) + '"');
    }
    return parts.join(" ");
  }

  // 對外介面
  window.WLActions = {
    register: register,
    attrs: attrs,
    bind: scanTree,
    has: function (name) {
      return typeof registry[name] === "function";
    }
  };

  // 立即啟動 MutationObserver：監看新加入節點與 data-style 屬性變更
  if (typeof MutationObserver !== "undefined" && document.documentElement) {
    var observer = new MutationObserver(function (mutations) {
      for (var i = 0; i < mutations.length; i++) {
        var m = mutations[i];
        if (m.type === "childList") {
          for (var j = 0; j < m.addedNodes.length; j++) {
            var node = m.addedNodes[j];
            if (node.nodeType === 1) {
              scanTree(node);
            }
          }
        } else if (m.type === "attributes" && m.attributeName === "data-style") {
          var target = m.target;
          if (target && target.nodeType === 1) {
            target.style.cssText = target.getAttribute("data-style") || "";
          }
        }
      }
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-style"]
    });
  }

  // 初始掃描一次，並於 DOMContentLoaded 時再整頁掃一次作為保險
  scanTree(document.documentElement);
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      scanTree(document.documentElement);
    });
  }
})();
