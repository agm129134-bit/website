// ==================== 【總說明】server.js 是整個網站的入口 ====================
// 這支檔案負責「啟動 HTTP 伺服器」，整體架構分成三塊：
//  1. 靜態檔案：瀏覽器要的 html / css / js / 圖片，由下面的 createServer 直接從硬碟讀出來回傳
//     （只開放白名單資料夾，data/、api/、server.js 本身不會被下載到）。
//  2. API 路由：網址以 /api/xxx 開頭的請求，不自己處理，而是依 API_ROUTES 表轉給 api/ 資料夾裡
//     對應的模組（kazumi=動漫、manga=條漫、novel=小說、sync=同步/書籤/音樂/Bangumi、
//     reader=站內開啟與閱讀模式、rules=KazumiRules 規則目錄、docker=容器管理）。
//  3. 啟動流程：讀 .env -> 載入各 API 模組 -> 建立 server -> listen 監聽埠號
//     -> 成功就印網址並自動開瀏覽器；若埠號被佔用就自動 +1 換下一個埠。
// 資料儲存在 data/（由 api/db.js 管理），機密設定（密碼、金鑰）放 .env，不寫在程式碼裡。
// ================================================================
/**
 * Web Library - 期末專案專屬本地伺服器
 * 採用 Node.js 原生模組 (http, fs, path, child_process)，零依賴、免裝 npm 套件！
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');

// process.loadEnvFile 是 Node 內建功能，會把 .env 的 KEY=VALUE 塞進 process.env。
// 找不到 .env 會丟錯，所以用 try/catch 吞掉（例如 Docker 是用 environment 傳入的）。
// 注意：必須在 require 各 API 模組「之前」讀，因為模組載入時就可能要用到環境變數。
// 讀取 .env（若存在）。機密一律放 .env / 環境變數，不寫進原始碼
try { process.loadEnvFile(path.join(__dirname, '.env')); } catch { /* 沒有 .env 就用系統環境變數 */ }
const { handleKazumiRoute } = require('./api/kazumi');
const { handleMangaRoute } = require('./api/manga');
const { handleNovelRoute } = require('./api/novel');
const { handleSyncRoute } = require('./api/sync');
const { handleDockerRoute } = require('./api/docker');
const { handleReaderRoute } = require('./api/reader');
const { handleRulesRoute } = require('./api/rules-catalog');
const { handleSubscriptionsRoute, startSubscriptionScheduler } = require('./api/subscriptions');
const { handlePacksRoute, syncSystemPacks } = require('./api/packs');
const { handlePublicShelfRoute } = require('./api/public-shelf');
const { handleAiRoute } = require('./api/ai');
const { handlePushRoute } = require('./api/push');
const { handleAnnouncementsRoute, scheduleAnnouncementPush } = require('./api/announcements');

// PORT 優先吃環境變數（Docker / 雲端平台會設定），沒有就用 8090。
// 期末專案使用 8090 端口（避開 8000、3000 與課堂的 8080，避免端口衝突）
let currentPort = process.env.PORT || 8090;
const ROOT_DIR = __dirname;

// MIME 類型：告訴瀏覽器這個檔案是什麼格式，瀏覽器才知道要當網頁、樣式還是圖片來處理。
// 常用 MIME 類型對照表
const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.webmanifest': 'application/manifest+json; charset=utf-8',
    '.ico': 'image/x-icon',
    '.webp': 'image/webp',
    '.woff2': 'font/woff2',
    '.woff': 'font/woff',
    '.mp4': 'video/mp4'
};

// 階段 6 第 25 項：網站對外的公開網址（PUBLIC_BASE_URL），用來組公開書架、內容包等分享連結。
// 在 8090／8095 用 localhost 開時，location.origin 是 localhost，別人電腦打不開；設了這個就改用它。
// 只接受 http／https、不可帶帳密，去掉結尾斜線；格式不對就當沒設定。
function normalizePublicBaseUrl(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    try {
        const u = new URL(raw);
        if ((u.protocol !== 'http:' && u.protocol !== 'https:') || u.username || u.password) return '';
        return (u.origin + u.pathname).replace(/\/+$/, '');
    } catch (_) {
        return '';
    }
}
const ENV_PUBLIC_BASE_URL = normalizePublicBaseUrl(process.env.PUBLIC_BASE_URL);
if (process.env.PUBLIC_BASE_URL && !ENV_PUBLIC_BASE_URL) console.warn('⚠️  PUBLIC_BASE_URL 格式不正確（需為 http／https 網址），已忽略');
// 2026-12-12：站長也能在網頁上設定（公開書架設定視窗），存在 data/site-settings.json 的 publicBaseUrl，優先於 .env；
// 清空網頁設定就回到 .env 的值。Docker 自架的人不用去改 .env 再重建。
const { readSiteSettings, writeSiteSettings, handleMascotRoute } = require('./api/site-settings');
function currentPublicBaseUrl() {
    const saved = readSiteSettings().publicBaseUrl;
    return (typeof saved === 'string' && normalizePublicBaseUrl(saved)) || ENV_PUBLIC_BASE_URL;
}

// 階段 5：有沒有設定站長帳號（OWNER_USER；判斷共用 api/owner.js，'default' 視同沒設）
const OWNER_CONFIGURED = !!require('./api/owner').getOwnerUser();

// 「回報問題」與「GitHub 倉庫」連結要用的倉庫網址：環境變數 REPO_URL（只收 https://github.com/<擁有者>/<倉庫>），
// 沒設時用 Render 自動提供的 RENDER_GIT_REPO_SLUG（「擁有者/倉庫」）。都沒有就回空字串，前端隱藏這兩個入口。
// 不把網址寫死在程式碼裡（原始碼不放個人資料；別人 fork 後也會指到他自己的倉庫）
function readRepoUrl() {
    const raw = String(process.env.REPO_URL || '').trim() ||
        (process.env.RENDER_GIT_REPO_SLUG ? `https://github.com/${String(process.env.RENDER_GIT_REPO_SLUG).trim()}` : '');
    const m = raw.replace(/\/+$/, '').replace(/\.git$/i, '').match(/^https:\/\/github\.com\/([A-Za-z0-9_.-]{1,100})\/([A-Za-z0-9_.-]{1,100})$/);
    return m ? `https://github.com/${m[1]}/${m[2]}` : '';
}
const REPO_URL = readRepoUrl();
if (process.env.REPO_URL && !REPO_URL) console.warn('⚠️  REPO_URL 格式不正確（需為 https://github.com/擁有者/倉庫），已忽略');

// 階段 6 第 34 項：展示站／暫時性檔案系統提醒（Render 免費方案或 EPHEMERAL_DATA=1）與站務通知文字（SITE_NOTICE，最多 300 字）
const EPHEMERAL_DATA = Boolean(process.env.RENDER) || String(process.env.EPHEMERAL_DATA || '').trim() === '1';
const SITE_NOTICE = String(process.env.SITE_NOTICE || '').trim().slice(0, 300);

// GET /api/site-info：免登入，回傳前端需要的站台資訊（公開網址、有沒有站長、倉庫網址、展示站清空提醒、站務通知；不回站長帳號名稱）
async function handlePublicUrlSetting(req, res) {
    const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache, no-store, must-revalidate' }); res.end(JSON.stringify(obj)); };
    const owner = require('./api/owner').getOwnerUser();
    const user = owner ? String(await require('./api/auth').getSessionUser(req) || '').toLowerCase() : '';
    const isOwner = !!owner && user === owner;
    const info = () => ({ ok: true, isOwner, ownerConfigured: !!owner, url: currentPublicBaseUrl(), envUrl: isOwner ? ENV_PUBLIC_BASE_URL : '', saved: isOwner ? (readSiteSettings().publicBaseUrl || '') : '' });
    if (req.method === 'GET') return send(200, info());
    if (req.method !== 'POST') return send(405, { ok: false, error: '僅支援 GET 與 POST' });
    // 不回 401：前端帶了 token 卻收到 401 會被當成登入失效
    if (!isOwner) return send(403, { ok: false, error: '只有站長可以變更分享用網址' });
    let body;
    try { body = await require('./api/safe-fetch').readJsonBody(req, 2048); } catch (e) { return send(400, { ok: false, error: e.message }); }
    const raw = String((body && body.url) || '').trim();
    const url = normalizePublicBaseUrl(raw);
    if (raw && !url) return send(400, { ok: false, error: '網址格式不正確：要以 http:// 或 https:// 開頭，例如 http://192.168.1.5:8095' });
    try { writeSiteSettings({ publicBaseUrl: url }); } catch (e) { return send(500, { ok: false, error: `儲存失敗：${e.message}` }); }
    return send(200, info());
}

function handleSiteInfoRoute(req, res) {
    if (req.url.split('?')[0] === '/api/site-info/public-url') return handlePublicUrlSetting(req, res).catch((e) => {
        if (!res.headersSent) { res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: e.message })); }
    });
    if (req.method !== 'GET') {
        res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8', 'Allow': 'GET' });
        return res.end(JSON.stringify({ ok: false, error: '僅支援 GET' }));
    }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache, no-store, must-revalidate' });
    return res.end(JSON.stringify({
        ok: true,
        publicBaseUrl: currentPublicBaseUrl(),
        ownerConfigured: OWNER_CONFIGURED,
        repoUrl: REPO_URL,
        ephemeral: EPHEMERAL_DATA,
        siteNotice: SITE_NOTICE
    }));
}

// handleHealthRoute(req, res)：健康檢查端點（給 UptimeRobot 等外部監控用）。
// 只接受 GET 與 HEAD，不需登入、不碰資料庫、不寫任何檔案，固定回傳 200 與 {"ok":true}。
function handleHealthRoute(req, res) {
    const pathname = req.url.split('?')[0];
    if (pathname !== '/api/health') {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ ok: false, error: '找不到該 API 端點' }));
    }
    const payload = '{"ok":true}';
    if (req.method === 'HEAD') {
        res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Length': Buffer.byteLength(payload),
            'Cache-Control': 'no-cache, no-store, must-revalidate'
        });
        return res.end();
    }
    if (req.method === 'GET') {
        res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-cache, no-store, must-revalidate'
        });
        return res.end(payload);
    }
    res.writeHead(405, {
        'Content-Type': 'application/json; charset=utf-8',
        'Allow': 'GET, HEAD'
    });
    return res.end(JSON.stringify({ ok: false, error: '僅支援 GET 與 HEAD 方法' }));
}

// 路由表格式：[ [網址前綴們], 處理函式 ]。
// 請求網址用 startsWith 比對前綴，第一個命中的就把 (req, res) 整個交給該模組處理。
// API 路由前綴對照表 (依序比對，命中即交由對應模組處理)
const API_ROUTES = [
    [['/api/health'], handleHealthRoute], // 健康檢查（給 UptimeRobot 監控用）
    [['/api/site-info'], handleSiteInfoRoute], // 站台公開網址與展示站提醒（階段 6 第 25、34 項）
    [['/api/announcements'], handleAnnouncementsRoute], // 站務公告（公開、免登入；階段 6 第 35 項）
    [['/api/kazumi'], handleKazumiRoute], // 動漫後端模組
    [['/api/manga'], handleMangaRoute],   // Tachimanga 條漫
    [['/api/novel'], handleNovelRoute],   // Legado 沉浸小說
    // 跨裝置同步、Bangumi 雙向同步、音樂庫與 Tampermonkey 收藏
    [['/api/bookmarks', '/api/user', '/api/bookshelf', '/api/bangumi', '/api/music'], handleSyncRoute],
    [['/api/reader'], handleReaderRoute], // 站內開啟檢查與純文字閱讀模式（A1/A2）
    [['/api/rules'], handleRulesRoute],   // KazumiRules 規則目錄與一鍵匯入（A4）
    [['/api/subscriptions', '/api/notifications'], handleSubscriptionsRoute], // 訂閱資料夾與新書到館通知（階段 2）
    [['/api/packs'], handlePacksRoute],   // 內容包、系統預設包與分享匯入匯出（階段 3A）
    [['/api/public-shelf'], handlePublicShelfRoute], // 公開書架唯讀頁資料（免登入、限流；階段 3A）
    [['/api/ai'], handleAiRoute],         // AI 摘要：使用者自帶 key、供應商設定與產生摘要（階段 3B）／館員問答（階段 7B）
    [['/api/mascot'], handleMascotRoute], // 2D 桌寵整站開關（階段 7B）
    [['/api/push'], handlePushRoute],     // Web Push：裝置訂閱、測試推播、推播設定（階段 4）
    [['/api/docker'], handleDockerRoute]  // 容器管理與一鍵部署
];

// 靜態檔案白名單（安全考量）：
//  - 根目錄只允許 .html / .ico / .svg
//  - 子資料夾只允許 css、js、images、tampermonkey
// 其餘（資料庫 data/、後端程式 api/、.env、server.js）一律回 404，避免被人直接下載。
// 參數 rel：相對於專案根目錄、用 / 分隔的路徑。回傳 true 代表可公開。
// 只對外提供前端資源：根目錄的 html/ico/svg 與下列資料夾；data/、api/、server.js 等一律不給
const PUBLIC_DIRS = ['css', 'js', 'images', 'tampermonkey'];
function isPublicFile(rel) {
    const parts = rel.split('/');
    // sw.js（Service Worker，階段 4）必須放根目錄，scope 才能涵蓋整站，所以單獨放行這一個檔案
    if (rel === 'sw.js' || rel === 'manifest.webmanifest') return true; // manifest：讓手機可「加到主畫面」（iOS 要加到主畫面才收得到推播）
    return parts.length === 1 ? /\.(html|ico|svg)$/i.test(rel) : PUBLIC_DIRS.includes(parts[0]);
}

// 把 HTML 特殊字元換成實體碼，避免 404 頁面把使用者輸入的網址原樣印出而造成 XSS 攻擊。
const escapeHtml = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// 每一個 HTTP 請求都會進來這個函式（req=請求、res=回應）。流程：
//  1. 先看是不是 API 路由，是就轉交給對應模組。
//  2. 否則當成靜態檔案：整理路徑 -> 檢查白名單 -> 讀檔回傳，找不到回 404。
// 簡易速率限制：同一個 IP 對登入 / 註冊 / 忘記密碼，10 分鐘內最多 30 次，超過回 429，
// 防止有人用程式無限次猜密碼。資料只放記憶體，重啟伺服器就歸零（這個規模夠用）。
const RATE_LIMIT_PATHS = ['/api/user/login', '/api/user/register', '/api/user/reset-password'];
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 30;
const rateHits = new Map(); // key: ip|path -> 時間戳陣列
function isRateLimited(req) {
    const pathOnly = req.url.split('?')[0];
    if (req.method !== 'POST' || !RATE_LIMIT_PATHS.includes(pathOnly)) return false;
    const key = (req.socket.remoteAddress || '') + '|' + pathOnly;
    const now = Date.now();
    const hits = (rateHits.get(key) || []).filter(t => now - t < RATE_WINDOW_MS);
    hits.push(now);
    rateHits.set(key, hits);
    if (rateHits.size > 5000) rateHits.clear(); // 避免被大量不同 IP 撐爆記憶體
    return hits.length > RATE_MAX;
}

// 內容安全政策（CSP，嚴格版）：
// 所有內嵌事件已改由 js/csp-actions.js 白名單分派，內嵌 <script> 已抽成外部檔，
// 三份 Vue 模板已預先編譯（只載入 runtime，不再需要 new Function），故 script-src 不再需要 'unsafe-inline' 與 'unsafe-eval'；
// 所有 <style> 與靜態 style="" 已移至外部 CSS，動態樣式改走 CSSOM（data-style / CSSStyleSheet），
// 故 style-src 亦不再需要 'unsafe-inline'。
// 圖片／影片／iframe／連線因需支援任意外部網站封面、hls 直連串流與站內嵌入，保留 *。
// 同時禁止 <object>/<embed>、禁止改 <base>、表單只能送回本站、只允許本站用 iframe 嵌入本站。
const CSP_HEADER = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src * data: blob:",
    "media-src * data: blob:",
    "font-src 'self' data:",
    "connect-src * data: blob:",
    "frame-src * data: blob:",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'"
].join('; ');

// 不快取：HTML、manifest、API 與 404 頁每次都向伺服器拿最新的。
const NO_STORE = 'no-cache, no-store, must-revalidate';

const server = http.createServer((req, res) => {
    // 安全標頭：nosniff 禁止瀏覽器猜測檔案類型；SAMEORIGIN 禁止別的網站用 iframe 嵌入本站（防點擊劫持）
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Content-Security-Policy', CSP_HEADER);
    // HSTS：只在 HTTPS 時送（Render 由 Cloudflare 轉進來，看 X-Forwarded-Proto），告訴瀏覽器之後一律走 HTTPS。
    // 走 http 的本機／區網不送，瀏覽器本來也會忽略 http 上的 HSTS。
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    if (req.socket.encrypted || forwardedProto === 'https') {
        res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    }
    // API 回應含個人資料，預設不讓瀏覽器或中間代理快取；個別路由（截圖、漫畫圖片）會用自己的 Cache-Control 覆蓋。
    if (req.url.startsWith('/api/')) res.setHeader('Cache-Control', NO_STORE);

    if (isRateLimited(req)) {
        res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8', 'Retry-After': '600' });
        return res.end(JSON.stringify({ success: false, error: '嘗試次數過多，請 10 分鐘後再試' }));
    }

    for (const [prefixes, handler] of API_ROUTES) {
        if (prefixes.some(p => req.url.startsWith(p))) {
            // 任何路由丟出的同步例外或 Promise rejection 都在這裡接住，回 500，伺服器不會整個掛掉
            return Promise.resolve().then(() => handler(req, res)).catch(err => {
                console.error('[API Error]:', err && err.message);
                if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, error: '伺服器內部錯誤' }));
            });
        }
    }

    // （以下是上方說明的補充）decodeURI 把 %E4%B8%AD 之類還原成中文；網址格式錯誤會丟例外，
    // 這裡攔下並回 400，避免整個伺服器因為一個壞請求就當掉。
    // 取得乾淨路徑並防止目錄穿越漏洞 (格式錯誤的 %xx 會讓 decodeURI 拋錯，必須攔下否則整個伺服器崩潰)
    let reqUrl;
    try {
        reqUrl = decodeURI(req.url.split('?')[0]);
    } catch (e) {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('400 Bad Request');
    }
    // path.normalize 會把 a/../b 化簡；再用正規表示式砍掉開頭的 ../ ，防止「目錄穿越」
    // （例如 /../../etc/passwd 想讀專案外的檔案）。後面還會再用 path.relative 二次確認。
    let safePath = path.normalize(reqUrl).replace(/^(\.\.[\/\\])+/, '');
    
    // 首頁預設導向 login.html（第一頁：必須先登入才能進主頁）
    if (safePath === '/' || safePath === '\\') {
        safePath = '/login.html';
    }

    // 瀏覽器圖示請求智慧對應 (解決 Docker 容器環境下 /favicon.ico 404 造成標籤頁破圖)
    if (safePath === '/favicon.ico' || safePath === '\\favicon.ico') {
        const icoExists = fs.existsSync(path.join(ROOT_DIR, 'favicon.ico'));
        if (!icoExists && fs.existsSync(path.join(ROOT_DIR, 'favicon.svg'))) {
            safePath = '/favicon.svg';
        }
    }

    // 組出硬碟上的真實路徑，並算出相對路徑 relPath 拿去做白名單檢查。
    // relPath 以 .. 開頭代表跑出專案根目錄，直接視為不公開。
    const filePath = path.join(ROOT_DIR, safePath);
    const relPath = path.relative(ROOT_DIR, filePath).split(path.sep).join('/');
    const isPublic = !relPath.startsWith('..') && isPublicFile(relPath);

    // 確認檔案存在且是「檔案」(不是資料夾)。不公開 / 不存在 / 不是檔案 -> 一律回同樣的 404，
    // 不洩漏檔案是否真的存在。
    fs.stat(filePath, (err, stats) => {
        if (!isPublic || err || !stats.isFile()) {
            res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': NO_STORE });
            res.end(`
                <!DOCTYPE html>
                <html lang="zh-Hant">
                <head>
                    <meta charset="UTF-8">
                    <title>404 找不到檔案</title>
                    <link rel="stylesheet" href="/css/error-page.css?v=20261217_player">
                </head>
                <body class="wl-error-page">
                    <h2>404 找不到該頁面或資源</h2>
                    <p class="wl-error-path">請求路徑: <code>${escapeHtml(reqUrl)}</code></p>
                    <a href="/" class="wl-error-home-link">← 回到圖書館首頁</a>
                </body>
                </html>
            `);
            return;
        }

        // 依副檔名查 MIME；查不到就用 application/octet-stream（一般二進位）。
        const ext = path.extname(filePath).toLowerCase();
        const contentType = MIME_TYPES[ext] || 'application/octet-stream';

        // 回 200。不加 CORS 標頭：只有本站頁面會讀這些檔案，篡改猴走 GM_xmlhttpRequest 不受 CORS 限制。
        const headers = {
            'Content-Type': contentType,
        };
        // Service Worker 每次都要向伺服器確認有沒有新版，不能被快取住
        if (relPath === 'sw.js') {
            headers['Cache-Control'] = 'no-cache';
        }
        // HTML 與 manifest 不快取，改版後使用者一開就是新版；JS／CSS／圖片照舊（JS 用 ?v= 換版號）
        if (ext === '.html' || ext === '.webmanifest' || ext === '.json') {
            headers['Cache-Control'] = NO_STORE;
        }
        res.writeHead(200, headers);

        // 用串流 (stream) 邊讀邊送，不會把整個大檔（如 mp4）一次塞進記憶體。
        fs.createReadStream(filePath).pipe(res);
    });
});

// startServer(port)：開始監聽指定埠號。參數 port 為埠號數字。
// 成功後印出網址，並在本機自動開啟預設瀏覽器（Windows 用 start、macOS 用 open、Linux 用 xdg-open）。
// 若有設 PORT（Docker/雲端）或 RENDER 環境變數就不開瀏覽器，因為伺服器上沒有螢幕。
// 啟動伺服器函數
// 最後防線：沒被接住的非同步錯誤只記錄，不讓整個程序退出
process.on('unhandledRejection', (err) => {
    console.error('[unhandledRejection]:', err && err.message ? err.message : err);
});

function startServer(port) {
    server.listen(port, () => {
        const localUrl = `http://localhost:${port}`;
        console.log(`\n======================================================`);
        console.log(` 🚀 【期末專案】Web Library 個人圖書館已成功啟動！`);
        console.log(` 📡 訪問網址: ${localUrl}`);
        console.log(` 🎬 ACG 專區: ${localUrl}/acg.html`);
        console.log(` ⌨️  關閉方式: 在終端機按下 Ctrl + C`);
        console.log(`======================================================\n`);
        if (!OWNER_CONFIGURED) {
            console.log(' 💡 尚未設定站長帳號（不影響使用）。自架想當站長、用本地 AI：');
            console.log('    執行 node scripts/setup-env.js，或在 .env 填 OWNER_USER（Docker 填 DOCKER_OWNER_USER），重啟後註冊同名帳號。\n');
        }

        // 自動開啟預設瀏覽器 (支援 Windows / macOS / Linux)
        const openCommand = process.platform === 'win32' ? `start ${localUrl}` : (process.platform === 'darwin' ? `open ${localUrl}` : `xdg-open ${localUrl}`);
        if (!process.env.PORT && !process.env.RENDER) { exec(openCommand, () => {}); }

        // 啟動訂閱背景排程（僅 ENABLE_SCHEDULER=true 時啟用）
        startSubscriptionScheduler();
        // 階段 6 第 35 項：延遲數秒推播尚未推送過的新站務公告
        scheduleAnnouncementPush();
    });
}

// 錯誤處理：若錯誤是 EADDRINUSE（埠號已被別的程式用掉）就把埠號 +1 再試一次，
// 其他錯誤只印出來，不讓程式崩潰。
// 端口被佔用時自動順延偵測 (防 EADDRINUSE 崩潰)
server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
        console.log(`⚠️ 端口 ${currentPort} 已被其他程式佔用，自動嘗試切換至 ${Number(currentPort) + 1}...`);
        currentPort = Number(currentPort) + 1;
        startServer(currentPort);
    } else {
        console.error('伺服器發生異常:', err);
    }
});

// 啟動時同步系統預設內容包至 data/packs.db（依 api/pack-defaults.js 版本覆寫）
syncSystemPacks().catch((err) => {
    console.error('[Packs Sync Error]:', err && err.message ? err.message : err);
});

// 程式真正的起點：從 currentPort 開始啟動。
// 啟動執行
startServer(currentPort);
