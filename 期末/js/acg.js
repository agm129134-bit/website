/**
 * acg.js - ACG 專區獨立模組 (輪播、日曆、GSAP 動態與互動)
 * 供 index.html (SPA 切頁) 與 acg.html (直接載入) 雙向調用，杜絕空白與 F5 依賴
 */

// 整支檔案包在 IIFE（立即執行函式）裡，裡面的變數不會污染全域；需要給 HTML 呼叫的才用 window.xxx = ... 掛出去
(function () {
    // 輪播數量管理 (0 代表全部顯示)
    // ---- 模組內部狀態 ----
    // currentCarouselLimit：輪播最多顯示幾部（5、10 或 0=全部），由上方三顆按鈕切換
    // todayAiringAnimeList：今天播出的動畫清單，輪播從這裡取資料
    let currentCarouselLimit = 0;
    let todayAiringAnimeList = [];

    /**
     * 切換輪播顯示數量，由頁面上「全部 / 10 / 5」按鈕的 onclick 呼叫
     * @param {number} limit 要顯示的數量，0 代表全部
     * 作法：先把三顆按鈕都恢復成未選取樣式，再把目前選到的那顆標成深色，最後重畫輪播
     */
    // 輪播數量切換按鈕控制
    window.setCarouselDisplayLimit = function (limit) {
        currentCarouselLimit = limit;
        document.querySelectorAll('#btnShowAll, #btnShow10, #btnShow5').forEach(b => {
            b.classList.remove('btn-dark', 'active');
            b.classList.add('btn-outline-secondary');
        });
        const activeBtn = limit === 5 ? document.getElementById('btnShow5') : (limit === 10 ? document.getElementById('btnShow10') : document.getElementById('btnShowAll'));
        if (activeBtn) {
            activeBtn.classList.remove('btn-outline-secondary');
            activeBtn.classList.add('btn-dark', 'active');
        }
        renderCarouselItems();
    };

    // ---- Bangumi 放送時間表（動畫每週播出表）----
    // 外部 API 可能連不上，所以依序嘗試多個來源，並「誠實告訴使用者」現在看到的是哪種資料：
    // 記憶體 -> 24 小時快取 -> 官方 API 直連 -> 本站後端 /api/bangumi/calendar（伺服器快取，可能是舊資料）
    // -> 本分頁過期快取 -> 完全失效。不再用第三方 CORS 代理，也不再默默顯示寫死的精選清單（階段 1 決議）。
    // 目前狀態記在 window.bangumiCalendarState = { state: 'ok'｜'cached'｜'down', dataTime: 資料時間毫秒或 null }，
    // 由 renderBangumiBanner() 畫成頁面上的提示橫幅。
    const BGM_CALENDAR_URL = "https://api.bgm.tv/calendar";
    const CAL_CACHE_KEY = "web_library_bgm_calendar_cache";
    const CAL_CACHE_TTL = 24 * 60 * 60 * 1000;

    /**
     * 讀取 sessionStorage 裡的時間表快取
     * @returns {{ts:number, data:Array}|null} 有效快取物件；沒有或格式壞掉就回傳 null
     * try/catch 是因為 JSON 壞掉或瀏覽器禁用儲存時會丟錯，不能讓它影響整個頁面
     */
    function readCalendarCache() {
        try {
            const parsed = JSON.parse(sessionStorage.getItem(CAL_CACHE_KEY));
            return Array.isArray(parsed?.data) && parsed.data.length ? parsed : null;
        } catch (e) { return null; }
    }

    /**
     * 用 fetch 向指定網址抓時間表 JSON（非同步）
     * @param {string} url API 網址
     * @returns {Promise<Array|null>} 成功回傳非空陣列，失敗或逾時回傳 null
     * AbortSignal.timeout(3500)：3.5 秒沒回應就放棄，免得使用者一直等
     */
    // 3.5s 超時，回傳非空陣列或 null
    async function fetchCalendarJson(url) {
        try {
            const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
            const data = res.ok ? await res.json() : null;
            return Array.isArray(data) && data.length ? data : null;
        } catch (e) {
            console.warn("Bangumi 時間表通道失敗:", url, e);
            return null;
        }
    }

    /**
     * 把選定的資料存成全域資料，並記下資料狀態、更新提示橫幅
     * @param {Array|null} data 時間表資料；完全失效時是 null
     * @param {'ok'|'cached'|'down'} state 正常／顯示舊資料／完全失效
     * @param {number|null} dataTime 舊資料的取得時間（毫秒），state 為 cached 時顯示給使用者看
     * @returns {Array|null} 原樣回傳 data，方便呼叫端直接 return
     */
    function useCalendar(data, state, dataTime = null) {
        window.bangumiCalendarData = data;
        window.bangumiCalendarState = { state, dataTime, checkedAt: Date.now() };
        renderBangumiBanner();
        return data;
    }

    /**
     * 向本站後端要伺服器快取的時間表（後端 /api/bangumi/calendar）
     * @returns {Promise<{data:Array, stale:boolean, time:number}|null>} 拿不到就回傳 null
     * 後端在 Bangumi 掛掉時會回最後一份成功的資料並標 stale:true；從來沒成功過回 503。
     */
    async function fetchServerCalendar() {
        try {
            const res = await fetch("/api/bangumi/calendar", { signal: AbortSignal.timeout(6000) });
            const json = res.ok ? await res.json() : null;
            if (!json || !Array.isArray(json.data) || !json.data.length) return null;
            const time = Date.parse(json.cachedAt) || Date.now();
            return { data: json.data, stale: !!json.stale, time };
        } catch (e) {
            return null;
        }
    }

    /**
     * 取得時間表的主要函式：依序嘗試多個來源；全部失敗時回傳 null（不會 throw）
     * @param {boolean} force 是否強制重新連線（忽略記憶體與快取），「重試」會傳 true
     * @returns {Promise<Array|null>} 以星期分組的放送資料；完全失效時為 null
     */
    async function fetchCalendarDataWithFallback(force = false) {
        // 已經載入過而且不是強制重抓，就直接用記憶體裡的資料
        if (!force && window.bangumiCalendarData?.length) return window.bangumiCalendarData;
        // 剛剛（10 秒內）才確認過完全失效：輪播與時間表會各自呼叫一次，不要重複連線
        const st = window.bangumiCalendarState;
        if (!force && st && st.state === "down" && Date.now() - (st.checkedAt || 0) < 10000) return null;

        // 24 小時內的快取還新鮮，直接用，省得每次進頁面都打 API
        const cache = readCalendarCache();
        if (!force && cache && Date.now() - cache.ts < CAL_CACHE_TTL) return useCalendar(cache.data, "ok");

        // 1. 官方 API 直連
        const live = await fetchCalendarJson(BGM_CALENDAR_URL);
        if (live) {
            try { sessionStorage.setItem(CAL_CACHE_KEY, JSON.stringify({ ts: Date.now(), data: live })); } catch (e) { }
            return useCalendar(live, "ok");
        }

        // 2. 本站後端（伺服器在 Bangumi 正常時存的快取）；stale 代表後端也連不上，給的是舊資料
        const server = await fetchServerCalendar();
        if (server && !server.stale) {
            try { sessionStorage.setItem(CAL_CACHE_KEY, JSON.stringify({ ts: server.time, data: server.data })); } catch (e) { }
            return useCalendar(server.data, "ok");
        }

        // 3. 舊資料：後端的 stale 資料與本分頁過期快取，取比較新的那份，並標示資料時間
        const olds = [server && { data: server.data, ts: server.time }, cache].filter(Boolean).sort((x, y) => y.ts - x.ts);
        if (olds.length) return useCalendar(olds[0].data, "cached", olds[0].ts);

        // 4. 完全失效：不放任何假資料，由畫面顯示失效訊息
        return useCalendar(null, "down");
    }

    /**
     * 把時間表狀態畫成提示橫幅。頁面上所有 [data-bgm-banner] 容器都會更新
     * （ACG 頁輪播上方一個、主頁「每日新番時刻表」視窗裡一個）。
     * 正常時清空；舊資料時寫出資料時間；完全失效時寫出決議的那句話。兩種異常都附「重試」。
     */
    function renderBangumiBanner() {
        const info = window.bangumiCalendarState || { state: "ok" };
        document.querySelectorAll("[data-bgm-banner]").forEach((box) => {
            box.replaceChildren();
            box.hidden = info.state === "ok";
            if (info.state === "ok") return;

            const msg = document.createElement("span");
            if (info.state === "cached") {
                const d = new Date(info.dataTime || Date.now());
                const pad = (n) => String(n).padStart(2, "0");
                msg.textContent = `Bangumi 暫時連不上，以下是 ${d.getMonth() + 1} 月 ${d.getDate()} 日 ${pad(d.getHours())}:${pad(d.getMinutes())} 的資料`;
            } else {
                msg.textContent = "Bangumi 目前無法連線，所以這裡暫時顯示不了內容";
            }
            const icon = document.createElement("i");
            icon.className = "bi " + (info.state === "cached" ? "bi-clock-history" : "bi-cloud-slash") + " bgm-banner-icon";
            icon.setAttribute("aria-hidden", "true");

            const retry = document.createElement("button");
            retry.type = "button";
            retry.className = "btn btn-sm bgm-banner-retry";
            retry.innerHTML = '<i class="bi bi-arrow-clockwise" aria-hidden="true"></i> 重試';
            retry.addEventListener("click", () => window.retryBangumiCalendar());

            box.className = "bgm-banner is-" + info.state;
            box.append(icon, msg, retry);
        });
    }
    window.renderBangumiBanner = renderBangumiBanner;

    /**
     * 「重試」：強制重新連線，再把輪播與時間表都重畫
     * 按鈕在抓取期間停用並顯示轉圈，避免連點。
     */
    window.retryBangumiCalendar = async function () {
        document.querySelectorAll(".bgm-banner-retry").forEach((b) => {
            b.disabled = true;
            b.innerHTML = '<span class="spinner-border spinner-border-sm" aria-hidden="true"></span> 重新連線中…';
        });
        await fetchCalendarDataWithFallback(true);
        if (document.getElementById("carouselInner")) await initAcgPageCarousel(false);
        const today = new Date().getDay() || 7;
        if (typeof window.switchCalendarWeekday === "function" && document.getElementById("bangumiAnimeGrid")) {
            window.switchCalendarWeekday(window.currentCalendarDayId || today);
        }
    };

    // 掛到 window，讓其他 script（如 acg.html 內嵌的日曆程式）可以呼叫
    window.fetchCalendarDataWithFallback = fetchCalendarDataWithFallback;

    /**
     * 載入並畫出「今日新番」輪播
     * @param {boolean} force 是否強制重新連線
     * 觸發時機：頁面載入完成（DOMContentLoaded）、或點「點此重試連線」
     */
    // 輪播圖動態載入 (100% 容錯防崩)
    async function initAcgPageCarousel(force = false) {
        const dateTextEl = document.getElementById("carouselDateText");
        try {
            // await：等時間表抓回來再往下做（非同步流程）
            const data = await fetchCalendarDataWithFallback(force);
            const today = new Date().getDay() || 7;
            // 從整週資料中找出「今天」那一天的資料
            const dayData = (data && Array.isArray(data)) ? data.find(d => d.weekday && d.weekday.id === today) : null;
            const weekdayNames = { 1: '星期一', 2: '星期二', 3: '星期三', 4: '星期四', 5: '星期五', 6: '星期六', 7: '星期日' };
            todayAiringAnimeList = dayData && Array.isArray(dayData.items) ? dayData.items : [];

            const totalCount = todayAiringAnimeList.length;
            const state = (window.bangumiCalendarState || {}).state;
            // 更新輪播上方的日期說明文字（異常狀態的說明由提示橫幅負責，這裡只寫簡短狀態）
            if (dateTextEl) {
                dateTextEl.textContent = state === "down"
                    ? `今天是 ${weekdayNames[today]} · 暫時無法取得放送資料`
                    : `今天是 ${weekdayNames[today]} · 本日共播出 ${totalCount} 部新番`;
            }

            // 資料就緒，把動畫卡片畫成輪播投影片（沒有資料時畫空狀態）
            renderCarouselItems();
        // 任何一步出錯都改成空狀態，確保輪播不會壞掉
        } catch (e) {
            console.error("載入輪播失敗", e);
            todayAiringAnimeList = [];
            renderCarouselItems();
        }
    }
    // 掛到 window 讓上面 HTML 字串裡的 onclick 找得到這個函式
    window.initAcgPageCarousel = initAcgPageCarousel;

    /**
     * 依照 todayAiringAnimeList 與 currentCarouselLimit 動態產生輪播的每一張投影片與下方小圓點
     * 沒有參數、沒有回傳值；每次切換數量或重新載入都會整個重畫
     */
    function renderCarouselItems() {
        if (!todayAiringAnimeList || todayAiringAnimeList.length === 0) {
            renderCarouselEmpty();
            return;
        }

        // 限制數量（slice 取前 N 筆）；limit 為 0 時全部顯示
        const displayItems = currentCarouselLimit > 0 ? todayAiringAnimeList.slice(0, currentCarouselLimit) : todayAiringAnimeList;
        const inner = document.getElementById("carouselInner");
        const indicators = document.getElementById("carouselIndicators");
        if (!inner || !indicators) return;

        // 先清空舊內容再重建
        inner.innerHTML = "";
        indicators.innerHTML = "";

        // 防 XSS：動畫名稱、簡介來自外部 API，塞進 innerHTML 前必須把 < > & " 轉成安全字元；優先用全域的 escapeHtml
        const escapeHtml = window.escapeHtml || function (s) {
            return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        };

        // 每部動畫產生一個小圓點 (indicator) 與一張投影片 (carousel-item)
        displayItems.forEach((anime, idx) => {
            // Bangumi 文字帶 HTML 實體（&amp; 等），先還原再跳脫（第 29 項；decodeBgmText 在 js/app.js）
            const dec = window.decodeBgmText || ((s) => s || "");
            const title = dec(anime.name_cn || anime.name);
            const summary = dec(anime.summary);
            // 封面圖依序找 large -> common -> medium，都沒有就用預設圖
            let cover = anime.images?.large || anime.images?.common || anime.images?.medium || "https://images.unsplash.com/photo-1578632767115-351597cf2477?auto=format&fit=crop&w=1000&q=80";
            // 把 http 換成 https，避免 https 頁面載入 http 圖片被瀏覽器擋（混合內容）
            cover = cover.replace(/^http:\/\//i, "https://");
            const score = anime.rating && anime.rating.score ? `⭐ ${anime.rating.score.toFixed(1)} 評分` : "熱播新番";
            // 優先用 API 給的網址，沒有就用動畫 id 自己組出 Bangumi 條目頁
            const bgmUrl = anime.url ? anime.url.replace(/^http:\/\//i, "https://") : `https://bgm.tv/subject/${anime.id}`;

            // Indicator
            const ind = document.createElement("button");
            ind.type = "button";
            ind.setAttribute("data-bs-target", "#acgTodayCarousel");
            ind.setAttribute("data-bs-slide-to", idx.toString());
            ind.setAttribute("aria-label", `Slide ${idx + 1}`);
            if (idx === 0) {
                ind.className = "active";
                ind.setAttribute("aria-current", "true");
            }
            indicators.appendChild(ind);

            // Item
            const item = document.createElement("div");
            item.className = `carousel-item acg-carousel-item ${idx === 0 ? 'active' : ''}`;
            // 投影片內容：背景圖、海報、評分、標題、簡介，以及「播放來源」與「收藏至圖書館」兩顆按鈕（onclick 會呼叫 acg.html 裡定義的函式）
            item.innerHTML = `
                <img src="${cover}" class="acg-carousel-bg" alt="bg">
                <div class="acg-carousel-content gap-4">
                    <img src="${cover}" class="acg-poster-img" alt="${escapeHtml(title)}">
                    <div class="d-flex flex-column align-items-start">
                        <span class="badge bg-warning text-dark mb-2">${score}</span>
                        <h2 class="fw-bold mb-2 text-white">${escapeHtml(title)}</h2>
                        <p class="text-white-50 small mb-4 text-truncate-2 wl-max-w-600">
                            ${escapeHtml(summary || "暫無番劇詳細簡介，今日火熱放送中。")}
                        </p>
                        <div class="d-flex gap-2">
                            <button class="btn btn-danger px-4 rounded-pill shadow-sm" data-title="${escapeHtml(title)}" data-cover="${escapeHtml(cover)}" data-on-click="openKazumiFromElement" data-args='["$el"]'>
                                <i class="bi bi-broadcast"></i> 播放來源與觀看
                            </button>
                            <button class="btn btn-outline-light px-4 rounded-pill shadow-sm" data-title="${escapeHtml(title)}" data-url="${escapeHtml(bgmUrl)}" data-cover="${escapeHtml(cover)}" data-on-click="collectBangumiFromElement" data-args='["$el"]'>
                                <i class="bi bi-bookmark-plus"></i> 收藏至圖書館
                            </button>
                            <button class="btn btn-outline-warning px-3 rounded-pill shadow-sm" data-title="${escapeHtml(title)}" data-desc="${escapeHtml(summary)}" data-on-click="explainAiFromDataset" data-args='["anime","$el"]' title="用 AI 解說這部動畫在講什麼">
                                <i class="bi bi-stars"></i> AI 解說
                            </button>
                        </div>
                    </div>
                </div>
            `;
            inner.appendChild(item);
        });

        // 重新初始化 Bootstrap Carousel，確保非同步載入後自動輪播與滑動控制正常生效
        const carouselEl = document.getElementById("acgTodayCarousel");
        if (carouselEl && window.bootstrap && window.bootstrap.Carousel) {
            const inst = bootstrap.Carousel.getInstance(carouselEl);
            if (inst) inst.dispose();
            const bsCarousel = new bootstrap.Carousel(carouselEl, {
                interval: 4000,
                ride: 'carousel',
                wrap: true,
                touch: true
            });
            bsCarousel.cycle();

            // GSAP 輪播換頁文字滑入動效
            if (!carouselEl.dataset.gsapBound) {
                carouselEl.dataset.gsapBound = "true";
                carouselEl.addEventListener('slid.bs.carousel', () => {
                    const activeContent = carouselEl.querySelector('.carousel-item.active .acg-carousel-content');
                    if (activeContent && typeof gsap !== 'undefined') {
                        gsap.fromTo(activeContent,
                            { opacity: 0, x: 8 },
                            { opacity: 1, x: 0, duration: 0.25, ease: "power2.out", clearProps: "transform,opacity" }
                        );
                    }
                });
            }
        }
    }
    window.renderCarouselItems = renderCarouselItems;

    /**
     * 輪播的空狀態：Bangumi 失效或今天沒有新番時，用一塊說明取代投影片，不留白框也不放假資料
     */
    function renderCarouselEmpty() {
        const inner = document.getElementById("carouselInner");
        const indicators = document.getElementById("carouselIndicators");
        if (!inner) return;
        if (indicators) indicators.replaceChildren();
        const carouselEl = document.getElementById("acgTodayCarousel");
        const inst = carouselEl && window.bootstrap?.Carousel?.getInstance(carouselEl);
        if (inst) inst.dispose();
        const down = (window.bangumiCalendarState || {}).state === "down";
        const item = document.createElement("div");
        item.className = "carousel-item active acg-carousel-empty";
        const icon = document.createElement("i");
        icon.className = "bi " + (down ? "bi-cloud-slash" : "bi-calendar-x");
        icon.setAttribute("aria-hidden", "true");
        const text = document.createElement("p");
        text.textContent = down ? "Bangumi 目前無法連線，所以這裡暫時顯示不了內容" : "今天沒有新番放送";
        item.append(icon, text);
        inner.replaceChildren(item);
    }

    /**
     * 載入下方的「每週放送日曆」
     * @param {boolean} force 是否強制重新連線
     * 先確保資料已抓到，再呼叫 switchCalendarWeekday（定義在 acg.html）切到今天那一天
     */
    // 下方日曆載入 (全面使用多通道 fallback)
    async function loadAcgPageCalendar(force = false) {
        const today = new Date().getDay() || 7;
        try {
            await fetchCalendarDataWithFallback(force);
            // 頁面剛換進來時橫幅容器才出現，補畫一次
            renderBangumiBanner();
            // switchCalendarWeekday 由 acg.html 另一段 script 提供，有可能還沒載入，所以先檢查
            if (typeof window.switchCalendarWeekday === 'function') {
                window.switchCalendarWeekday(today);
            } else {
                // 還沒準備好就等 0.2 秒再試一次
                setTimeout(() => {
                    if (typeof window.switchCalendarWeekday === 'function') {
                        window.switchCalendarWeekday(today);
                    }
                }, 200);
            }
        } catch (e) {
            // 失敗時在日曆區顯示錯誤訊息與重試連結
            console.error("載入時間表失敗", e);
            const grid = document.getElementById("bangumiAnimeGrid");
            if (grid) grid.innerHTML = `<div class="col-12 text-center text-muted py-4">連線 Bangumi 取得放送數據失敗，<a href="#" data-on-click="loadAcgPageCalendar" data-args="[true]" data-prevent>點此重試</a></div>`;
        }
    }
    // 掛到 window 讓錯誤訊息裡的 onclick 能呼叫
    window.loadAcgPageCalendar = loadAcgPageCalendar;

    // ---- GSAP 動畫區（GSAP 是第三方動畫函式庫）----
    // GSAP 動態管理與懸浮微互動
    // 記住開場動畫的時間軸，重複進入頁面時可以先還原
    let acgIntroTl = null;

    // ===== 捲動進場動畫（雙向，共用 js/scroll-reveal.js 的 window.ScrollReveal）=====
    let acgScrollCtx = null;      // 主頁面的 gsap.context，SPA 重新進入時先 revert 再重建

    async function initAcgScrollReveal() {
        if (acgScrollCtx) { acgScrollCtx.revert(); acgScrollCtx = null; }
        const SR = window.ScrollReveal;
        if (!SR || !(await SR.ready())) return;
        SR.prune(); // 從首頁換頁過來時，收藏列表留下的觸發器已沒用

        acgScrollCtx = gsap.context(() => {
            // 四大核心卡片：依序進場
            SR.batch(gsap.utils.toArray("#acgFeaturesSection .acg-feature-card"));
            // 觀看紀錄與放送表：只動 section 本身，裡面晚到的動態卡片不受影響（不會卡在透明）
            const grid = document.getElementById("bangumiAnimeGrid");
            [document.getElementById("acgWatchHistorySection"), grid && grid.closest("section")]
                .filter(Boolean)
                .forEach((sec) => SR.batch([sec]));
        });

        // 觀看紀錄 / 放送表資料晚到會改變頁面高度，重新計算觸發位置
        ["acgWatchHistorySection", "bangumiAnimeGrid"].forEach((id) => {
            const el = document.getElementById(id);
            if (!el || el.dataset.stRefreshBound) return;
            el.dataset.stRefreshBound = "true";
            // refreshSoon：防抖，捲動中先不重算，等捲動停止再 refresh
            new MutationObserver(() => SR.refreshSoon()).observe(el, { childList: true, subtree: true });
        });

        initGameHubScrollReveal();
    }

    // 遊戲攻略網格在 Modal 裡（捲的是 .modal 本身），要等 Modal 顯示後才量得到位置。
    // 搜尋過濾 / 新增刪除後：新卡片補掛觸發器（畫面內的直接顯示、不重播），再 refresh。
    function initGameHubScrollReveal() {
        const modal = document.getElementById("gameHubModal");
        if (!modal || modal.dataset.stBound) return;
        modal.dataset.stBound = "true";
        const SR = window.ScrollReveal;

        // Vue 掛載時會重建 Modal 內容，所以每次都重新查網格元素，不能先存起來
        const gridEl = () => document.getElementById("gameHubGridContainer");
        const cards = () => gsap.utils.toArray(gridEl().children);
        // refresh 結束後 scroll-reveal.js 會依實際位置校正，畫面內的卡片不會卡在透明
        const refresh = () => ScrollTrigger.refresh();
        let started = false;
        // Modal 淡入時 Vue 可能還在重繪卡片，所以第一次先藏整個網格容器，等 shown 再換成逐張卡片進場（避免閃一下）
        modal.addEventListener("show.bs.modal", () => {
            if (!started && acgScrollCtx && gridEl()) acgScrollCtx.add(() => gsap.set(gridEl(), { opacity: 0 }));
        });
        modal.addEventListener("shown.bs.modal", () => {
            if (!acgScrollCtx || !gridEl()) return;
            if (started) { refresh(); return; }
            started = true;
            // 加進主頁面的 context，SPA 換頁 revert 時一起清掉
            acgScrollCtx.add(() => {
                gsap.set(gridEl(), { clearProps: "opacity" });
                SR.batch(cards(), { scroller: modal });
            });
            let t = 0;
            new MutationObserver(() => {
                clearTimeout(t);
                t = setTimeout(() => {
                    if (!acgScrollCtx) return;
                    SR.prune(); // 被 Vue 移除的舊卡片，觸發器一併清掉
                    const fresh = cards().filter((el) => !el._srBound);
                    if (fresh.length) acgScrollCtx.add(() => SR.batch(fresh, { scroller: modal, hideAll: false }));
                    SR.refreshSoon(50);
                }, 50);
            }).observe(gridEl(), { childList: true });
        });
    }

    /**
     * 初始化頁面所有動畫與互動：開場淡入、卡片懸浮、彈窗展開、日曆卡片入場、書架彈窗綁定
     * 沒有參數與回傳值；頁面載入完成時呼叫一次
     * 各處的 dataset.xxxBound 是「已綁定」標記，避免重複進入頁面時事件被綁兩次
     */
    function initAcgGsapAnimations() {
        // 沒載入 GSAP 就直接略過，頁面功能不受影響
        if (typeof gsap === 'undefined') return;

        // 1. 開場時間軸：短距離淡入、不彈跳。SPA 來回切換重複呼叫時先還原上一次，避免元素卡在半透明
        if (acgIntroTl) acgIntroTl.revert();
        const tl = gsap.timeline({ defaults: { ease: "power2.out", duration: 0.3, clearProps: "transform,opacity" } });
        acgIntroTl = tl;

        // 焦點推薦輪播 Banner 區塊淡入
        if (document.querySelector(".acg-carousel-container")) {
            tl.from(".acg-carousel-container, section.mb-4 > .d-flex", {
                y: 8,
                opacity: 0
            });
        }

        // 四大核心卡片、觀看紀錄、時間表改成「捲到才進場」（ScrollTrigger），見 initAcgScrollReveal
        initAcgScrollReveal();

        // 2. 四大核心卡片懸浮微互動 (Hover 浮起、圖標微旋轉、按鈕彈力反饋)
        document.querySelectorAll('.acg-feature-card').forEach(card => {
            if (card.dataset.gsapHoverBound) return;
            card.dataset.gsapHoverBound = "true";

            const btn = card.querySelector('.btn');

            card.addEventListener('mouseenter', () => {
                // 極簡：只輕微上浮，邊框與陰影交給 CSS :hover
                gsap.to(card, { y: -2, duration: 0.2, ease: "power2.out" });
            });

            card.addEventListener('mouseleave', () => {
                gsap.to(card, { y: 0, duration: 0.2, ease: "power2.out", clearProps: "transform" });
            });

            if (btn) {
                btn.addEventListener('mousedown', () => {
                    gsap.to(btn, { scale: 0.98, duration: 0.1, ease: "power2.out" });
                });
                ['mouseup', 'mouseleave'].forEach(evt => btn.addEventListener(evt, () => {
                    gsap.to(btn, { scale: 1, duration: 0.15, ease: "power2.out" });
                }));
            }
        });

        // 3. 所有彈窗 (Modals) 開啟時的 GSAP 彈性展開動效
        document.querySelectorAll('.modal').forEach(modal => {
            if (modal.dataset.gsapModalBound) return;
            modal.dataset.gsapModalBound = "true";
            modal.addEventListener('show.bs.modal', () => {
                const dialog = modal.querySelector('.modal-dialog');
                if (dialog) {
                    gsap.fromTo(dialog,
                        { opacity: 0, y: 8 },
                        { opacity: 1, y: 0, duration: 0.22, ease: "power2.out" }
                    );
                }
            });
        });

        // 4. 監聽日曆放送卡片更新，動態加入 stagger 入場效果
        const gridEl = document.getElementById("bangumiAnimeGrid");
        if (gridEl && !gridEl.dataset.observerBound) {
            gridEl.dataset.observerBound = "true";
            const observer = new MutationObserver(() => {
                const cards = gridEl.querySelectorAll('.col-6');
                if (cards.length > 0 && typeof gsap !== 'undefined') {
                    // fromTo + clearProps：連續重繪時不會把卡片卡在半透明
                    gsap.fromTo(cards, { opacity: 0, y: 8 }, {
                        opacity: 1,
                        y: 0,
                        duration: 0.25,
                        stagger: Math.min(0.02, 0.3 / cards.length),
                        ease: "power2.out",
                        clearProps: "transform,opacity"
                    });
                }
            });
            observer.observe(gridEl, { childList: true });
        }

        // 5. 條漫與小說書架 Modal 渲染綁定
        const mangaModal = document.getElementById("mangaReaderModal");
        if (mangaModal && !mangaModal.dataset.bookshelfBound) {
            mangaModal.dataset.bookshelfBound = "true";
            mangaModal.addEventListener('shown.bs.modal', () => {
                if (typeof window.renderMangaBookshelf === 'function') {
                    window.renderMangaBookshelf();
                }
            });
        }

        const novelModal = document.getElementById("novelReaderModal");
        if (novelModal && !novelModal.dataset.bookshelfBound) {
            novelModal.dataset.bookshelfBound = "true";
            novelModal.addEventListener('shown.bs.modal', () => {
                if (typeof window.renderNovelBookshelf === 'function') {
                    window.renderNovelBookshelf();
                }
            });
        }
    }
    window.initAcgGsapAnimations = initAcgGsapAnimations;

    /**
     * 全域視覺效果：滑鼠聚光燈（Spotlight）與書架垃圾桶的顯示控制
     * 原理：滑鼠靠近卡片時，把滑鼠相對卡片的座標寫進 CSS 變數 --mouse-x / --mouse-y，CSS 再用它畫出光暈
     */
    // 全域 Spotlight 游標跟隨與立體垃圾桶初始化
    function initAcgGlobalEffects() {
        // ticking + requestAnimationFrame：節流，每個畫面影格最多算一次，避免滑鼠移動太頻繁造成卡頓
        let ticking = false;
        document.addEventListener('pointermove', (e) => {
            if (ticking) return;
            ticking = true;
            requestAnimationFrame(() => {
                // 找出所有需要聚光燈效果的卡片
                const cards = document.querySelectorAll('.spotlight-card, .border-glow, .acg-feature-card, .card');
                cards.forEach(card => {
                    const rect = card.getBoundingClientRect();
                    // 滑鼠在卡片範圍外 40px 以內就算靠近
                    if (
                        e.clientX >= rect.left - 40 &&
                        e.clientX <= rect.right + 40 &&
                        e.clientY >= rect.top - 40 &&
                        e.clientY <= rect.bottom + 40
                    ) {
                        card.style.setProperty('--mouse-x', `${e.clientX - rect.left}px`);
                        card.style.setProperty('--mouse-y', `${e.clientY - rect.top}px`);
                    }
                });
                ticking = false;
            });
        });

        // 垃圾桶 Modal 聯動：漫畫/小說書架彈窗關閉時隱藏垃圾桶，開啟時交給 updateBookshelfTrashVisibility 決定要不要顯示
        // 垃圾桶 Modal 聯動
        ['mangaReaderModal', 'novelReaderModal'].forEach(id => {
            const modal = document.getElementById(id);
            if (modal && !modal.dataset.trashBound) {
                modal.dataset.trashBound = "true";
                modal.addEventListener('hidden.bs.modal', () => {
                    // 統一由 app.js 的函式處理：隱藏垃圾桶並清掉 body 的閱讀/書架狀態 class
                    if (typeof window.updateBookshelfTrashVisibility === 'function') {
                        window.updateBookshelfTrashVisibility();
                    } else {
                        const trash = document.getElementById("globalBookshelfTrashBin");
                        if (trash) trash.style.display = "none";
                    }
                });
                modal.addEventListener('shown.bs.modal', () => {
                    if (typeof window.ensureBookshelfTrashObserver === 'function') {
                        window.ensureBookshelfTrashObserver();
                    }
                    if (typeof window.updateBookshelfTrashVisibility === 'function') {
                        window.updateBookshelfTrashVisibility();
                    }
                });
            }
        });
    }

    // 當原生載入 acg.html 時自動啟動
    // DOMContentLoaded：HTML 解析完才執行，確保 getElementById 找得到元素
    // 當原生載入 acg.html 時自動啟動
    document.addEventListener("DOMContentLoaded", () => {
        initAcgGlobalEffects();
        if (document.getElementById("acgTodayCarousel") || window.location.pathname.includes("acg.html")) {
            initAcgPageCarousel();
            loadAcgPageCalendar();
            initAcgGsapAnimations();
            // 從伺服器同步書架資料（函式定義在別的檔案，存在才呼叫）
            if (typeof window.syncBookshelfFromServer === 'function') {
                window.syncBookshelfFromServer();
            }
        }
    });
    // 登記給嚴格版 CSP 事件分派器使用的動作函式
    if (window.WLActions) {
        window.WLActions.register({
            setCarouselDisplayLimit: window.setCarouselDisplayLimit,
            loadAcgPageCalendar
        });
    }
})();
