/**
 * 【檔案總說明】api/public-shelf.js —— 公開書架唯讀 API（階段 3A）
 *
 * 路由：GET /api/public-shelf/:code（免登入）
 *   - :code 是帳號的 publicShelf.code（24 字元 base64url 隨機碼，由 POST /api/user/public-shelf 產生）；
 *     格式不對、找不到、或 publicShelf.enabled 不是 true 一律回 404（不透露原因，避免被拿來猜碼）。
 *   - 公開哪些書籤：(categories[分類] 為真 且 publicOverride !== 'hide') 或 publicOverride === 'show'；
 *     note（筆記）類不論覆寫與否永遠不公開。
 *   - 只回 title、url、cover、category、tags，以及暱稱與更新時間；不回帳號名稱
 *     （暱稱和帳號名稱相同時一律顯示「匿名書架」）；最多 500 筆。
 *   - 同 IP 每分鐘最多 30 次，超過回 429（作法比照 api/reader.js 的滑動視窗）。
 *   - 回應加 X-Robots-Tag: noindex，搜尋引擎不收錄。
 *
 * 怎麼被接上：server.js 的 API_ROUTES 加 [['/api/public-shelf'], handlePublicShelfRoute]。
 */
const { accountsDb, bookmarksDb } = require('./db');

const CODE_RE = /^[A-Za-z0-9_-]{24}$/;
const PUBLIC_CATEGORIES = new Set(['web', 'video', 'anime', 'manga', 'other']);
const MAX_ITEMS = 500;
const ANONYMOUS_NAME = '匿名書架';

const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX = 30;
const rateHits = new Map(); // ip -> 時間戳陣列

function sendJson(res, statusCode, payload, extraHeaders = {}) {
    if (res.writableEnded) return;
    res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'X-Robots-Tag': 'noindex, nofollow',
        ...extraHeaders
    });
    res.end(JSON.stringify(payload));
}

// isRateLimited：滑動視窗，同 IP 每分鐘最多 30 次；Map 太大時清掉過期紀錄，避免記憶體無限成長
function isRateLimited(req) {
    const ip = String((req.socket && req.socket.remoteAddress) || 'unknown');
    const now = Date.now();
    const hits = (rateHits.get(ip) || []).filter(t => now - t < RATE_WINDOW_MS);
    hits.push(now);
    rateHits.set(ip, hits);
    if (rateHits.size > 5000) {
        for (const [k, list] of rateHits.entries()) {
            const valid = list.filter(t => now - t < RATE_WINDOW_MS);
            if (valid.length === 0) rateHits.delete(k);
            else rateHits.set(k, valid);
        }
        if (rateHits.size > 5000) rateHits.clear();
    }
    return hits.length > RATE_MAX;
}

// isPublicBookmark：依分類總開關與單項覆寫判斷這筆書籤是否公開
function isPublicBookmark(b, categories) {
    if (!b || typeof b !== 'object') return false;
    const cat = typeof b.category === 'string' ? b.category : '';
    if (cat === 'note') return false;
    if (b.publicOverride === 'show') return true;
    if (b.publicOverride === 'hide') return false;
    return PUBLIC_CATEGORIES.has(cat) && categories[cat] === true;
}

// safeHttpUrl：只回 http/https 網址，其他（javascript: 等）清成空字串
function safeHttpUrl(val) {
    const s = String(val || '').trim();
    return /^https?:\/\//i.test(s) ? s.slice(0, 4000) : '';
}

// displayName：暱稱；沒填或和帳號名稱相同時不顯示，避免洩漏帳號
function displayName(acc) {
    const name = String(acc.name || '').trim();
    if (!name || name.toLowerCase() === String(acc.username || '').toLowerCase()) return ANONYMOUS_NAME;
    return name.slice(0, 50);
}

async function handlePublicShelfRoute(req, res) {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    const m = /^\/api\/public-shelf\/([^/]+)$/.exec(pathname);
    if (!m || req.method !== 'GET') {
        return sendJson(res, 404, { ok: false, error: '找不到這個公開書架' });
    }
    if (isRateLimited(req)) {
        return sendJson(res, 429, { ok: false, error: '請求次數過多，請一分鐘後再試' }, { 'Retry-After': '60' });
    }
    const code = m[1];
    if (!CODE_RE.test(code)) {
        return sendJson(res, 404, { ok: false, error: '找不到這個公開書架' });
    }

    const acc = await accountsDb.findOne({ 'publicShelf.code': code });
    const shelf = acc && acc.publicShelf;
    if (!shelf || shelf.enabled !== true || shelf.code !== code) {
        return sendJson(res, 404, { ok: false, error: '找不到這個公開書架' });
    }

    const categories = shelf.categories && typeof shelf.categories === 'object' ? shelf.categories : {};
    const record = await bookmarksDb.findOne({ user: acc.username });
    const all = record && Array.isArray(record.bookmarks) ? record.bookmarks : [];
    const items = [];
    for (const b of all) {
        if (!isPublicBookmark(b, categories)) continue;
        const url = safeHttpUrl(b.url);
        if (!url) continue;
        const cover = String(b.cover || '');
        items.push({
            title: String(b.title || '未命名網頁').slice(0, 500),
            url,
            // 封面可能是外部圖片網址，或本站上傳的截圖（/api/bookmarks/screenshot/<檔名>，本來就免登入可讀）
            cover: /^\/api\/bookmarks\/screenshot\/[a-f0-9]{32}\.(jpg|png|webp)$/.test(cover) ? cover : safeHttpUrl(cover),
            category: b.category,
            tags: Array.isArray(b.tags) ? b.tags.filter(t => typeof t === 'string').slice(0, 50) : []
        });
        if (items.length >= MAX_ITEMS) break;
    }

    return sendJson(res, 200, {
        ok: true,
        name: displayName(acc),
        updatedAt: (record && record.updatedAt) || null,
        count: items.length,
        items
    });
}

module.exports = { handlePublicShelfRoute, isPublicBookmark };
