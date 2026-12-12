/**
 * 【檔案總說明】api/sync.js —— 帳號、雲端同步、音樂庫與 Bangumi 代理模組
 *
 * 這個模組負責什麼：
 *   1) 使用者帳號：註冊、登入、重設密碼、個人資料、刪除帳號（密碼用加鹽雜湊，不存明文）；
 *   2) 跨電腦雲端同步：書籤、立體書架（漫畫/小說）、自訂來源規則、音樂庫、遊戲專區，換電腦登入後資料還在；
 *   3) 快捷記事本截圖上傳 / 讀取（存成檔案）；
 *   4) 線上歌曲搜尋（網易雲，失敗時退回 iTunes）；
 *   5) Bangumi（動漫資料網站）的代理：瀏覽器直接呼叫會被 CORS 擋，所以由伺服器代為轉發。
 *
 * 怎麼被接上：server.js 的路由表中，網址以 /api/bookmarks、/api/user、/api/bookshelf、/api/bangumi、/api/music
 *   開頭的請求，都會交給本檔匯出的 handleSyncRoute。
 *
 * 主要 API 路由：
 *   /api/user/login | register | delete | clear | reset-password | profile | public-shelf（公開書架設定，階段 3A）
 *   /api/user/bookshelf（或 /api/bookshelf）、/api/user/custom-rules、/api/user/games
 *   /api/user/music（或 /api/music）、/api/music/search
 *   /api/bookmarks（或 /api/user/bookmarks）、/api/bookmarks/import、/api/bookmarks/screenshot[/檔名]
 *   /api/bangumi/status | calendar | me | collection | search | episodes
 *
 * 資料從哪來往哪去：前端 JSON -> 本模組 -> db.js 的 NeDB 資料庫（accountsDb 帳號、bookmarksDb 書籤、
 *   bookshelfDb 書架、musicDb 音樂、gamesDb 遊戲），截圖則存在 data/uploads/ 資料夾。NeDB 是純 JavaScript 的嵌入式資料庫，
 *   資料存成檔案，不需要另外安裝資料庫伺服器。
 *
 * 身分驗證：登入 / 註冊成功時發一組登入憑證 (token，見 api/auth.js)，前端與 Tampermonkey 之後都在
 *   X-WL-Token 標頭帶上它。帳號相關路由一律用 token 查出「是誰」，請求裡的 user 參數不再採信；
 *   沒帶有效 token 回 401。訪客 (guest) 沒有 token，資料只留在瀏覽器，不寫伺服器。
 *
 * 同步衝突處理：這裡採「最後寫入者勝」——POST 時直接用客戶端傳來的整批資料覆蓋；
 *   只有少數情況會合併（例如 Tampermonkey 單筆收藏會依網址去重/更新，音樂單首依 id 去重）。
 */
/**
 * Web Library - 跨電腦雲端同步、NeDB 資料庫與 Bangumi 雙向同步核心模組
 * 採用 nedb-promises 嵌入式 NoSQL 資料庫 + Node.js 原生 Crypto 加鹽安全雜湊
 * 支援多帳號伺服器端資料庫持久化、無明文密碼儲存與即時雙向狀態同步
 */
// safeFetchText：所有對外 HTTP/HTTPS 請求統一走 safe-fetch.js（含 SSRF 防護、轉址檢查、逾時與大小上限）。
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { safeFetchText } = require('./safe-fetch');
const { decodeHtmlEntities } = require('./xpath-lite'); // Bangumi 文字的 HTML 實體還原（第 29 項）
// 書籤匯入解析與共用欄位清理工具（階段 1：A3、A6）
const { sanitizeBookmarkItem, mergeSingleBookmarkUpdate, processBookmarkImport } = require('./bookmarks-import');
// 從 db.js 取得五個資料表（accountsDb 等）與密碼雜湊 / 驗證工具。
const {
    accountsDb,
    bookmarksDb,
    bookshelfDb,
    musicDb,
    gamesDb,
    subscriptionsDb,
    notificationsDb,
    hashPassword,
    verifyPassword
} = require('./db');
// 登入憑證 (session token)：伺服器用它認人，不再相信請求裡寫的 user 參數
const { createSession, getSessionUser, revokeRequestSession, revokeUserSessions } = require('./auth');
// 站長帳號判斷（與 api/packs.js、server.js 共用）
const { getOwnerUser } = require('./owner');
// 刪除帳號時一併清掉該帳號的內容包與預設包開關（階段 3A）
const { deleteUserPacks } = require('./packs');
const { deleteUserAi } = require('./ai');
const { SERVER_TOKEN: BGM_SERVER_TOKEN, loadBangumiToken, getBangumiTokenStatus, saveBangumiToken, deleteBangumiToken } = require('./bangumi-token');

// 階段 6 第 23 項：前端帶 BGM_SERVER_TOKEN（"__server__"）代表「用我存在伺服器的 Token」，
// 這裡依登入身分解密換成真正的 Token；其他非空字串照舊當成使用者直接提供的 Token（訪客）。
async function resolveBgmToken(req, raw) {
    const t = String(raw || '').trim();
    if (t && t !== BGM_SERVER_TOKEN) return t;
    if (t !== BGM_SERVER_TOKEN) return '';
    const user = await getSessionUser(req);
    return user ? await loadBangumiToken(user) : '';
}
const { deleteUserPush } = require('./push');

// sendJson：統一的 JSON 回應函式。參數：res 回應物件、statusCode 狀態碼、payload 要回傳的物件。
// 加上 CORS 標頭（允許跨網域呼叫，Tampermonkey 腳本從別的網站呼叫時需要）。writableEnded 檢查避免重複回應。
// 統一設置 CORS 與 JSON 回應
function sendJson(res, statusCode, payload) {
    if (res.writableEnded) return;
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, PATCH, PUT, DELETE');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-WL-Token');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.statusCode = statusCode;
    res.end(JSON.stringify(payload));
}

// parseRequestBody：把 POST 請求的內容讀出來並解析成 JSON 物件。
// 為什麼包成 Promise：Node 的請求內容是「一塊一塊」(data 事件) 傳來的，必須等 end 事件才算收完，
// 包成 Promise 後就可以用 await 寫得像同步。超過 20MB 直接中斷，防止惡意灌爆記憶體；空內容回傳 {}。
// 讀取請求體 Body (Promise 封裝)
function parseRequestBody(req) {
    return new Promise((resolve, reject) => {
        // 階段 6 第 15 項：先收原始位元組、最後一次解碼。以前用 body += chunk 逐塊轉字串，
        // 中文字的 3 個 UTF-8 位元組被切在兩塊之間時會變成「���」，大量書籤同步時隨機壞字。
        const chunks = [];
        let size = 0;
        req.on('data', chunk => {
            size += chunk.length;
            if (size > 20 * 1024 * 1024) { // 限制 20MB
                req.destroy();
                const err = new Error('請求體過大');
                err.statusCode = 413;
                reject(err);
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => {
            const body = Buffer.concat(chunks).toString('utf8');
            if (!body) return resolve({});
            try {
                resolve(JSON.parse(body));
            } catch (e) {
                const err = new Error('JSON 格式錯誤');
                err.statusCode = 400;
                reject(err);
            }
        });
        req.on('error', reject);
    });
}

// ==========================================
// 快捷記事本截圖存檔 (data/uploads/)
// 只接受 JPEG / PNG / WebP (以檔頭魔術數字判斷，不信任宣告的 MIME)，解碼後上限 3MB
// 檔名由伺服器隨機產生，讀取時以白名單正規式比對，杜絕路徑穿越
// ==========================================
// 截圖相關常數：存放資料夾、大小上限 3MB、合法檔名的正規表示式（32 個十六進位字 + 副檔名）、副檔名對應的 MIME 類型。
const SCREENSHOT_DIR = path.join(__dirname, '..', 'data', 'uploads');
const SCREENSHOT_MAX_BYTES = 3 * 1024 * 1024;
const SCREENSHOT_NAME_RE = /^[a-f0-9]{32}\.(jpg|png|webp)$/;
const SCREENSHOT_MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

// detectImageExt：看檔案「開頭幾個位元組」(魔術數字) 判斷真正的圖片格式，回傳 jpg / png / webp，不是圖片回傳 null。
// 為什麼不信任使用者宣告的類型：宣告可以造假，檔案內容才騙不了人。JPEG 開頭 FF D8 FF；PNG 開頭 89 50 4E 47...；WebP 是 RIFF....WEBP。
function detectImageExt(buf) {
    if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
    if (buf.length > 8 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
    if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
    return null;
}

// handleScreenshotUpload：處理 POST /api/bookmarks/screenshot。
// 請求 body：{ image: "data:image/png;base64,...." }。成功回應：{ success:true, path, bytes }；
// 錯誤：超過 3MB 回 413、格式錯誤回 400。
// 流程：邊收邊計算大小(過大立刻停止) -> 解析 JSON -> 用 regex 驗證是 base64 圖片 -> 轉成二進位 Buffer -> 檢查大小與真實格式
//       -> 用隨機檔名存檔(避免被猜到、也避免覆蓋)。
async function handleScreenshotUpload(req, res) {
    // base64 約膨脹 4/3，再留一點 JSON 外殼空間；超過就直接斷線，不讀進記憶體
    const maxBody = Math.ceil(SCREENSHOT_MAX_BYTES * 4 / 3) + 4096;
    let raw = '';
    try {
        raw = await new Promise((resolve, reject) => {
            let size = 0;
            const chunks = [];
            req.on('data', chunk => {
                size += chunk.length;
                if (size > maxBody) {
                    // 停止讀取，先回 413 再斷線 (立即 destroy 會讓客戶端收不到錯誤訊息)
                    // 超過上限時先暫停讀取並移除監聽，稍後回覆 413；若馬上 destroy，客戶端會連錯誤訊息都收不到。
                    req.pause();
                    req.removeAllListeners('data');
                    reject(new Error('too_large'));
                    return;
                }
                chunks.push(chunk);
            });
            req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
            req.on('error', reject);
        });
    } catch (e) {
        res.setHeader('Connection', 'close');
        res.on('finish', () => req.destroy());
        return sendJson(res, 413, { success: false, error: '截圖超過 3MB 上限' });
    }

    let body;
    try { body = JSON.parse(raw || '{}'); } catch (e) {
        return sendJson(res, 400, { success: false, error: 'JSON 格式錯誤' });
    }
    // 嚴格比對 dataURL 格式：只允許 jpeg/png/webp，且內容只能是 base64 合法字元，可擋掉奇怪的輸入。
    const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(body.image || ''));
    if (!m) return sendJson(res, 400, { success: false, error: '只接受 JPEG / PNG / WebP 的 base64 dataURL' });

    const buf = Buffer.from(m[2], 'base64');
    if (buf.length === 0 || buf.length > SCREENSHOT_MAX_BYTES) {
        return sendJson(res, 413, { success: false, error: '截圖超過 3MB 上限' });
    }
    const ext = detectImageExt(buf);
    if (!ext) return sendJson(res, 400, { success: false, error: '檔案內容不是有效的圖片' });

    // 檔名由伺服器產生 16 個隨機位元組轉十六進位 (32 字元)，使用者無法自訂檔名，因此不可能做路徑穿越攻擊。
    const name = crypto.randomBytes(16).toString('hex') + '.' + ext;
    await fs.promises.mkdir(SCREENSHOT_DIR, { recursive: true });
    await fs.promises.writeFile(path.join(SCREENSHOT_DIR, name), buf);
    // 回傳相對路徑：網站與 API 同源，本機 8090 與 Docker 8095 都能直接顯示
    return sendJson(res, 200, { success: true, path: '/api/bookmarks/screenshot/' + name, bytes: buf.length });
}

// serveScreenshot：處理 GET /api/bookmarks/screenshot/檔名，把截圖檔回傳給瀏覽器。
// 先用白名單正規式驗證檔名(只能是 32 字十六進位 + 副檔名)，所以 "../" 之類的路徑穿越字串一律 404。
// 回應帶一年的快取(檔名是隨機且內容不變)與 nosniff(禁止瀏覽器猜類型)，並用 stream 邊讀邊送，不佔記憶體。
function serveScreenshot(name, res) {
    if (!SCREENSHOT_NAME_RE.test(name)) return sendJson(res, 404, { success: false, error: '找不到截圖' });
    const file = path.join(SCREENSHOT_DIR, name);
    fs.stat(file, (err, st) => {
        if (err || !st.isFile()) return sendJson(res, 404, { success: false, error: '找不到截圖' });
        res.writeHead(200, {
            'Content-Type': SCREENSHOT_MIME[name.split('.').pop()],
            'Content-Length': st.size,
            'Cache-Control': 'public, max-age=31536000, immutable',
            'X-Content-Type-Options': 'nosniff',
            'Access-Control-Allow-Origin': '*'
        });
        fs.createReadStream(file).pipe(res);
    });
}

// sanitizeUsername：清理帳號名稱，只留英數、底線、減號、中文，並轉小寫；空的就用 default。
// 用途：帳號名稱會拿來當資料庫查詢條件與路徑的一部分，先過濾可避免特殊字元造成注入或路徑穿越。
// 安全純化使用者名稱，避免路徑穿越並統一小寫
function sanitizeUsername(username) {
    if (!username) return 'default';
    const clean = String(username).replace(/[^a-zA-Z0-9_\-\u4e00-\u9fa5]/g, '').trim().toLowerCase();
    return clean || 'default';
}

// 訪客 / 示範用的特殊名稱：這些身分不寫伺服器，也不能被註冊。
// system 是系統預設內容包的 owner（api/packs.js），保留起來避免一般帳號撞名（階段 3A）
const GUEST_NAMES = new Set(['guest', '訪客', 'default', 'system']);

// requireUser：帳號相關路由的守門員。用 X-WL-Token 標頭查出登入者並確認帳號還存在；
// 失敗就直接回 401 並回傳 null（呼叫端看到 null 就 return）。
// 請求裡的 ?user= 或 body.user 一律忽略，所以不能讀寫別人的帳號。
async function requireUser(req, res) {
    const username = await getSessionUser(req);
    if (username && await accountsDb.findOne({ username })) return username;
    sendJson(res, 401, { success: false, code: 'UNAUTHORIZED', error: '尚未登入或登入已失效，請重新登入' });
    return null;
}

// requireOwner：站長後台路由守門員（參照 api/packs.js）。
// 沒設 OWNER_USER 回 403「尚未設定站長帳號」、沒登入回 401、非站長回 403。
async function requireOwner(req, res) {
    const ownerUser = getOwnerUser();
    if (!ownerUser) {
        sendJson(res, 403, { success: false, error: '尚未設定站長帳號' });
        return null;
    }
    const user = await getSessionUser(req);
    if (!user) {
        sendJson(res, 401, { success: false, code: 'UNAUTHORIZED', error: '請先登入站長帳號' });
        return null;
    }
    if (user !== ownerUser) {
        sendJson(res, 403, { success: false, error: '只有站長可以管理全站預設遊戲卡片' });
        return null;
    }
    return user;
}

// cleanGameCard(raw, options)：清洗單張遊戲專區卡片（白名單欄位與長度上限，自訂卡與站長預設卡共用）。
// title 空或 url 非 http(s):// 的丟掉（回傳 null）；autoGenerateId 為 true 時 id 空會自動產生 game_ + 8 碼隨機 hex。
function cleanGameCard(raw, { isCustom = true, autoGenerateId = false } = {}) {
    if (!raw || typeof raw !== 'object') return null;

    let id = String(raw.id || '').trim();
    const title = String(raw.title || '').trim();
    const url = String(raw.url || '').trim();

    if (!id) {
        if (!autoGenerateId) return null;
        id = 'game_' + crypto.randomBytes(4).toString('hex');
    }
    if (!title) return null;
    if (!url.startsWith('http://') && !url.startsWith('https://')) return null;

    const badge = String(raw.badge || '').trim().slice(0, 100);
    const badgeClass = String(raw.badgeClass || '').trim().slice(0, 200);
    const desc = String(raw.desc || '').trim().slice(0, 500);

    let tags = [];
    if (Array.isArray(raw.tags)) {
        tags = raw.tags
            .map(t => String(t || '').trim().slice(0, 40))
            .filter(Boolean)
            .slice(0, 20);
    }

    const cleanCard = {
        id: id.slice(0, 100),
        title: title.slice(0, 100),
        url: url.slice(0, 2000),
        badge,
        badgeClass,
        tags,
        desc,
        isCustom: !!isCustom
    };
    if (raw.openInNewTab) cleanCard.openInNewTab = true;
    return cleanCard;
}

// loadDefaultGameCards：讀取 gamesDb 內所有全站預設卡片（依 order 排序，移除 _id / type / order）
async function loadDefaultGameCards() {
    const defaultDocs = await gamesDb.find({ type: 'default' });
    defaultDocs.sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
    return defaultDocs.map(doc => {
        const item = { ...doc };
        delete item._id;
        delete item.type;
        delete item.order;
        return item;
    });
}

// replaceDefaultGameCards：清空 gamesDb 既有預設卡並依陣列順序重新寫入
async function replaceDefaultGameCards(defaults) {
    await gamesDb.remove({ type: 'default' }, { multi: true });
    if (defaults.length > 0) {
        const docs = defaults.map((item, index) => ({
            type: 'default',
            order: index,
            ...item
        }));
        await gamesDb.insert(docs);
    }
}

// 外觀與版面偏好常數與驗證工具：
//  - palette：色系 id，只接受四組白名單值，預設 classic（目前極簡風）
//  - layoutPref：{ order: string[], hidden: string[] }，區塊 id 限小寫英數與連字號（1~32 字元），各最多 30 項，序列化上限 4KB
const VALID_PALETTES = new Set(['oak', 'walnut', 'birch', 'classic']);
const DEFAULT_PALETTE = 'classic';
const LAYOUT_SECTION_ID_RE = /^[a-z0-9-]{1,32}$/;
const LAYOUT_MAX_ITEMS = 30;
const LAYOUT_MAX_BYTES = 4 * 1024;

// normalizePalette：讀取帳號時補預設值，確保舊帳號沒有欄位時仍回傳 classic
function normalizePalette(val) {
    return (typeof val === 'string' && VALID_PALETTES.has(val)) ? val : DEFAULT_PALETTE;
}

// normalizeLayoutPref：讀取帳號時補預設值，確保舊帳號沒有欄位時仍回傳乾淨的 { order: [], hidden: [] }
function normalizeLayoutPref(val) {
    if (!val || typeof val !== 'object' || Array.isArray(val)) {
        return { order: [], hidden: [] };
    }
    const cleanList = (arr) => Array.isArray(arr)
        ? arr.filter(id => typeof id === 'string' && LAYOUT_SECTION_ID_RE.test(id)).slice(0, LAYOUT_MAX_ITEMS)
        : [];
    return {
        order: cleanList(val.order),
        hidden: cleanList(val.hidden)
    };
}

// validatePalette：驗證 POST /api/user/profile 傳入的 palette（不合法回 { ok: false, error }）
function validatePalette(raw) {
    if (typeof raw !== 'string' || !VALID_PALETTES.has(raw)) {
        return { ok: false, error: '色系設定無效，僅接受 oak、walnut、birch、classic' };
    }
    return { ok: true, value: raw };
}

// validateLayoutPref：驗證 POST /api/user/profile 傳入的 layoutPref
function validateLayoutPref(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return { ok: false, error: '版面設定格式無效，必須是包含 order 與 hidden 陣列的物件' };
    }
    let serialized;
    try {
        serialized = JSON.stringify(raw);
    } catch (e) {
        return { ok: false, error: '版面設定無法序列化' };
    }
    if (Buffer.byteLength(serialized, 'utf8') > LAYOUT_MAX_BYTES) {
        return { ok: false, error: '版面設定超過 4KB 上限' };
    }
    if (!Array.isArray(raw.order) || !Array.isArray(raw.hidden)) {
        return { ok: false, error: '版面設定的 order 與 hidden 皆必須為陣列' };
    }
    if (raw.order.length > LAYOUT_MAX_ITEMS || raw.hidden.length > LAYOUT_MAX_ITEMS) {
        return { ok: false, error: `版面設定的 order 與 hidden 各自最多 ${LAYOUT_MAX_ITEMS} 項` };
    }
    const checkIds = (arr) => arr.every(id => typeof id === 'string' && LAYOUT_SECTION_ID_RE.test(id));
    if (!checkIds(raw.order) || !checkIds(raw.hidden)) {
        return { ok: false, error: '版面區塊 id 格式無效，僅允許小寫英數字與連字號（1～32 字元）' };
    }
    return {
        ok: true,
        value: {
            order: [...raw.order],
            hidden: [...raw.hidden]
        }
    };
}

// 新手導覽進度（tourSeen）與自習室偏好（studyPref）常數與驗證工具（階段 1：A6）：
//  - tourSeen：已看過的新手導覽版本整數，範圍 0～1000，預設 0
//  - studyPref：番茄鐘與白噪音設定物件，缺欄位補預設，任一欄位超出範圍即回 400
const TOUR_SEEN_MIN = 0;
const TOUR_SEEN_MAX = 1000;
const VALID_STUDY_NOISES = new Set(['off', 'white', 'pink', 'brown']);
const DEFAULT_STUDY_PREF = Object.freeze({
    focusMin: 25,
    shortMin: 5,
    longMin: 15,
    longEvery: 4,
    noise: 'off',
    volume: 40
});
const STUDY_PREF_INT_RANGES = [
    ['focusMin', 5, 90, '專注時長（focusMin）須為 5～90 的整數'],
    ['shortMin', 1, 30, '短休息時長（shortMin）須為 1～30 的整數'],
    ['longMin', 5, 60, '長休息時長（longMin）須為 5～60 的整數'],
    ['longEvery', 2, 8, '長休息間隔輪數（longEvery）須為 2～8 的整數'],
    ['volume', 0, 100, '白噪音音量（volume）須為 0～100 的整數']
];

// normalizeTourSeen：讀取帳號時補預設值，確保舊帳號沒有欄位時回傳 0
function normalizeTourSeen(val) {
    return (typeof val === 'number' && Number.isInteger(val) && val >= TOUR_SEEN_MIN && val <= TOUR_SEEN_MAX)
        ? val
        : 0;
}

// validateTourSeen：驗證 POST /api/user/profile 傳入的 tourSeen
function validateTourSeen(raw) {
    if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < TOUR_SEEN_MIN || raw > TOUR_SEEN_MAX) {
        return { ok: false, error: `新手導覽版本（tourSeen）必須為 ${TOUR_SEEN_MIN}～${TOUR_SEEN_MAX} 的整數` };
    }
    return { ok: true, value: raw };
}

// normalizeStudyPref：讀取帳號時補預設值，確保舊帳號或部分缺欄位的資料皆回傳完整合法物件
function normalizeStudyPref(val) {
    if (!val || typeof val !== 'object' || Array.isArray(val)) {
        return { ...DEFAULT_STUDY_PREF };
    }
    const out = { ...DEFAULT_STUDY_PREF };
    for (const [key, min, max] of STUDY_PREF_INT_RANGES) {
        if (typeof val[key] === 'number' && Number.isInteger(val[key]) && val[key] >= min && val[key] <= max) {
            out[key] = val[key];
        }
    }
    if (typeof val.noise === 'string' && VALID_STUDY_NOISES.has(val.noise)) {
        out.noise = val.noise;
    }
    return out;
}

// validateStudyPref：驗證 POST /api/user/profile 傳入的 studyPref（缺欄位補預設、超出範圍回 400）
function validateStudyPref(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return { ok: false, error: '自習室偏好（studyPref）必須為物件格式' };
    }
    const out = { ...DEFAULT_STUDY_PREF };
    for (const [key, min, max, errMsg] of STUDY_PREF_INT_RANGES) {
        if (raw[key] === undefined) continue;
        if (typeof raw[key] !== 'number' || !Number.isInteger(raw[key]) || raw[key] < min || raw[key] > max) {
            return { ok: false, error: errMsg };
        }
        out[key] = raw[key];
    }
    if (raw.noise !== undefined) {
        if (typeof raw.noise !== 'string' || !VALID_STUDY_NOISES.has(raw.noise)) {
            return { ok: false, error: '白噪音類型（noise）僅接受 off、white、pink、brown' };
        }
        out.noise = raw.noise;
    }
    return { ok: true, value: out };
}

// 主題書架（themeShelves）與公開書架設定（publicShelf）常數與驗證工具（階段 3A）：
//  - themeShelves：[{ id: 'shf_xxx', name 1～30 字, icon（白名單）, order }]，最多 30 個；書籤用 shelves: [id] 指向這裡
//  - publicShelf：{ enabled, code, categories: { web, video, anime, manga, other } }，皆預設 false；note 類永遠不公開。
//    code 只由伺服器產生（第一次開啟或要求重新產生時），個人資料 API 不接受前端指定。
const THEME_SHELF_ID_RE = /^shf_[a-z0-9]{6,20}$/;
const THEME_SHELF_MAX = 30;
const THEME_SHELF_NAME_MAX = 30;
const THEME_SHELF_ICONS = new Set([
    'bi-bookshelf', 'bi-bookmark-star', 'bi-book', 'bi-journal-text', 'bi-stars', 'bi-heart',
    'bi-lightning', 'bi-collection-play', 'bi-tv', 'bi-globe2', 'bi-code-slash', 'bi-music-note-beamed',
    'bi-controller', 'bi-palette', 'bi-mortarboard', 'bi-folder2'
]);
const DEFAULT_THEME_SHELF_ICON = 'bi-bookshelf';
const PUBLIC_SHELF_CATEGORIES = ['web', 'video', 'anime', 'manga', 'other'];
const PUBLIC_SHELF_CODE_RE = /^[A-Za-z0-9_-]{24}$/;

function stripControlChars(str) {
    return String(str).replace(/[\u0000-\u001f\u007f]/g, '');
}

// normalizeThemeShelves：讀取帳號時整理成乾淨陣列（舊帳號沒有此欄回 []），依 order 排序
function normalizeThemeShelves(val) {
    if (!Array.isArray(val)) return [];
    const seen = new Set();
    const out = [];
    for (const s of val) {
        if (!s || typeof s !== 'object' || !THEME_SHELF_ID_RE.test(s.id) || seen.has(s.id)) continue;
        const name = stripControlChars(s.name || '').trim().slice(0, THEME_SHELF_NAME_MAX);
        if (!name) continue;
        seen.add(s.id);
        out.push({
            id: s.id,
            name,
            icon: THEME_SHELF_ICONS.has(s.icon) ? s.icon : DEFAULT_THEME_SHELF_ICON,
            order: Number.isInteger(s.order) ? s.order : out.length
        });
        if (out.length >= THEME_SHELF_MAX) break;
    }
    return out.sort((a, b) => a.order - b.order);
}

// validateThemeShelves：驗證 POST /api/user/profile 傳入的 themeShelves（整份覆蓋；格式不對回 400）
function validateThemeShelves(raw) {
    if (!Array.isArray(raw)) return { ok: false, error: '主題書架（themeShelves）必須為陣列' };
    if (raw.length > THEME_SHELF_MAX) return { ok: false, error: `主題書架最多 ${THEME_SHELF_MAX} 個` };
    const seen = new Set();
    const out = [];
    for (let i = 0; i < raw.length; i++) {
        const s = raw[i];
        if (!s || typeof s !== 'object' || Array.isArray(s)) return { ok: false, error: '主題書架項目格式無效' };
        if (typeof s.id !== 'string' || !THEME_SHELF_ID_RE.test(s.id)) {
            return { ok: false, error: '主題書架 id 格式無效（須為 shf_ 加 6～20 個小寫英數字）' };
        }
        if (seen.has(s.id)) return { ok: false, error: '主題書架 id 重複' };
        seen.add(s.id);
        const name = typeof s.name === 'string' ? stripControlChars(s.name).trim() : '';
        if (!name || name.length > THEME_SHELF_NAME_MAX) {
            return { ok: false, error: `主題書架名稱須為 1～${THEME_SHELF_NAME_MAX} 字` };
        }
        if (s.icon !== undefined && !THEME_SHELF_ICONS.has(s.icon)) return { ok: false, error: '主題書架圖示不在允許清單內' };
        if (s.order !== undefined && (!Number.isInteger(s.order) || s.order < 0 || s.order > 1000)) {
            return { ok: false, error: '主題書架排序（order）須為 0～1000 的整數' };
        }
        out.push({ id: s.id, name, icon: s.icon || DEFAULT_THEME_SHELF_ICON, order: s.order !== undefined ? s.order : i });
    }
    return { ok: true, value: out.sort((a, b) => a.order - b.order) };
}

// normalizePublicShelf：讀取帳號時補預設值（舊帳號沒有此欄 → 全關、沒有代碼）
function normalizePublicShelf(val) {
    const v = val && typeof val === 'object' && !Array.isArray(val) ? val : {};
    const cats = v.categories && typeof v.categories === 'object' ? v.categories : {};
    const categories = {};
    for (const c of PUBLIC_SHELF_CATEGORIES) categories[c] = cats[c] === true;
    const code = typeof v.code === 'string' && PUBLIC_SHELF_CODE_RE.test(v.code) ? v.code : null;
    return { enabled: v.enabled === true && !!code, code, categories };
}

// validatePublicShelfInput：驗證 { enabled?, categories? }（個人資料 API 與 /api/user/public-shelf 共用）
function validatePublicShelfInput(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: '公開書架設定必須為物件' };
    const out = {};
    if (raw.enabled !== undefined) {
        if (typeof raw.enabled !== 'boolean') return { ok: false, error: '公開書架開關（enabled）必須為 true 或 false' };
        out.enabled = raw.enabled;
    }
    if (raw.categories !== undefined) {
        if (!raw.categories || typeof raw.categories !== 'object' || Array.isArray(raw.categories)) {
            return { ok: false, error: '公開書架分類（categories）必須為物件' };
        }
        out.categories = {};
        for (const [k, v] of Object.entries(raw.categories)) {
            if (!PUBLIC_SHELF_CATEGORIES.includes(k)) return { ok: false, error: `不支援的公開分類：${k}（筆記類永遠不公開）` };
            if (typeof v !== 'boolean') return { ok: false, error: '公開書架分類開關必須為 true 或 false' };
            out.categories[k] = v;
        }
    }
    return { ok: true, value: out };
}

// applyPublicShelfChange：把已驗證的變更套到目前設定上；第一次開啟或 regenerate 時產生新代碼（舊碼立即失效）
function applyPublicShelfChange(current, change, regenerate = false) {
    const cur = normalizePublicShelf(current);
    const next = {
        enabled: change.enabled !== undefined ? change.enabled : cur.enabled,
        code: cur.code,
        categories: { ...cur.categories, ...(change.categories || {}) }
    };
    if (regenerate || (next.enabled && !next.code)) next.code = crypto.randomBytes(18).toString('base64url');
    return next;
}

// publicUser：登入 / 註冊回應給前端的帳號資料（不含密碼雜湊）
function publicUser(acc) {
    return {
        username: acc.username,
        name: acc.name || acc.username,
        role: acc.role || '一般會員',
        avatar: acc.avatar || 'default',
        bio: acc.bio || '',
        sortPref: acc.sortPref || 'clicks',
        themePref: acc.themePref || 'dark',
        palette: normalizePalette(acc.palette),
        layoutPref: normalizeLayoutPref(acc.layoutPref),
        tourSeen: normalizeTourSeen(acc.tourSeen),
        studyPref: normalizeStudyPref(acc.studyPref),
        themeShelves: normalizeThemeShelves(acc.themeShelves),
        publicShelf: normalizePublicShelf(acc.publicShelf)
    };
}

// saveMusicTracks：把整份曲目清單存回資料庫並回傳更新時間。
// upsert:true 的意思是「有就更新、沒有就新增」；$set 只改指定欄位。
// 覆寫使用者音樂庫並回傳更新時間
async function saveMusicTracks(user, tracks) {
    const updatedAt = new Date().toISOString();
    await musicDb.update(
        { user },
        { $set: { user, count: tracks.length, tracks, updatedAt } },
        { upsert: true }
    );
    return updatedAt;
}

// forwardToBangumi：透過 safeFetchText 呼叫 Bangumi 官方 API（伺服器對伺服器，不受瀏覽器 CORS 限制，同時具備 SSRF 防護）。
// 參數：apiPath 路徑（必以單一 / 開頭）、method HTTP 方法、token 使用者的 Access Token（放進 Authorization: Bearer 標頭）、bodyData 要送的 JSON。
// 回傳 Promise：{ statusCode, data }；若回應不是 JSON 則回 { statusCode, raw }；網路錯誤或 10 秒逾時會丟錯。
// 對方回的狀態碼原樣交給呼叫者判斷，所以這個函式本身不會因為 404 而丟錯。
// 轉發請求至 Bangumi 官方 API (避開瀏覽器 CORS 限制)
async function forwardToBangumi(apiPath, method, token, bodyData = null) {
    if (typeof apiPath !== 'string' || !apiPath.startsWith('/') || apiPath.startsWith('//')) {
        throw new Error('無效的 Bangumi API 路徑');
    }
    const payloadStr = bodyData ? JSON.stringify(bodyData) : null;
    const headers = {
        'User-Agent': 'WebLibrary-ACG-Client/2.0 (https://github.com/web-library)',
        'Accept': 'application/json',
        'Content-Type': 'application/json'
    };
    if (token && typeof token === 'string' && token.trim()) {
        headers['Authorization'] = `Bearer ${token.trim()}`;
    }

    try {
        const res = await safeFetchText(`https://api.bgm.tv${apiPath}`, {
            method,
            headers,
            body: payloadStr,
            timeoutMs: 10000
        });
        try {
            const json = res.text ? JSON.parse(res.text) : {};
            return { statusCode: res.status, data: json };
        } catch (e) {
            return { statusCode: res.status, raw: res.text };
        }
    } catch (err) {
        if (/逾時/.test(err.message || '')) {
            throw new Error('連線至 Bangumi 官方 API 逾時');
        }
        throw err;
    }
}

// ==========================================
// Bangumi 狀態探測與每週時間表快取（階段 1：A5）
//  - GET /api/bangumi/status   ：探測 https://api.bgm.tv/v0/subjects/12（逾時 5 秒），結果記憶體快取 60 秒
//  - GET /api/bangumi/calendar ：另外抓 /calendar（逾時 25 秒），成功時將時間表快取 6 小時；
//                                Bangumi 掛掉時回傳最後一份成功資料並標 stale:true，從未成功過回 503
// ==========================================
const BGM_CALENDAR_API_URL = 'https://api.bgm.tv/calendar';
// 2026-12-12：/calendar 現在固定要 10～15 秒，用它當連線探測會一直逾時（狀態永遠「異常」、時間表永遠 503）。
// 改成：狀態用很輕的 v0 條目查詢探測（5 秒），時間表另外抓、等久一點（25 秒），兩者分開快取。
const BGM_PROBE_URL = 'https://api.bgm.tv/v0/subjects/12';
const BGM_PROBE_TIMEOUT_MS = 5000;              // 狀態探測逾時 5 秒
const BGM_CALENDAR_TIMEOUT_MS = 25000;          // 時間表逾時 25 秒
const BGM_SLOW_THRESHOLD_MS = 3000;             // 超過 3 秒判定為 slow
const BGM_STATUS_CACHE_TTL_MS = 60 * 1000;      // 狀態快取 60 秒（防濫打 Bangumi）
const BGM_CALENDAR_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 時間表快取 6 小時

let bgmStatusCache = null;    // { result: { ok, state, httpStatus, latencyMs, checkedAt }, expiresAt }
let bgmCalendarCache = null;  // { data: Array, cachedAt: ISOString, cachedTs: number }
let bgmProbeInFlight = null;  // 併發合併 Promise，避免同時多個請求重複打 Bangumi
let bgmCalendarInFlight = null;
const BGM_UA_HEADERS = {
    'User-Agent': 'WebLibrary-ACG-Client/2.0 (https://github.com/web-library)',
    'Accept': 'application/json'
};
const bgmCalendarFresh = () => !!bgmCalendarCache && (Date.now() - bgmCalendarCache.cachedTs < BGM_CALENDAR_CACHE_TTL_MS);

/** refreshBangumiCalendar()：抓 /calendar 更新時間表快取（同時只抓一次）；成功回 true。 */
function refreshBangumiCalendar() {
    if (bgmCalendarInFlight) return bgmCalendarInFlight;
    bgmCalendarInFlight = (async () => {
        try {
            const res = await safeFetchText(BGM_CALENDAR_API_URL, { method: 'GET', headers: BGM_UA_HEADERS, timeoutMs: BGM_CALENDAR_TIMEOUT_MS });
            if (!(res.status >= 200 && res.status < 300)) return false;
            const parsed = JSON.parse(res.text);
            if (!Array.isArray(parsed) || !parsed.length) return false;
            bgmCalendarCache = { data: parsed, cachedAt: new Date().toISOString(), cachedTs: Date.now() };
            return true;
        } catch (_) {
            return false;
        }
    })().finally(() => { bgmCalendarInFlight = null; });
    return bgmCalendarInFlight;
}

/**
 * probeBangumiCalendar()：探測 Bangumi API 狀態（60 秒快取）；連得上且時間表過期時，順便在背景更新時間表。
 */
async function probeBangumiCalendar() {
    if (bgmProbeInFlight) return bgmProbeInFlight;

    bgmProbeInFlight = (async () => {
        const startedAt = Date.now();
        let state = 'down';
        let httpStatus = 0;
        try {
            const res = await safeFetchText(BGM_PROBE_URL, { method: 'GET', headers: BGM_UA_HEADERS, timeoutMs: BGM_PROBE_TIMEOUT_MS });
            httpStatus = res.status || 0;
            if (httpStatus >= 200 && httpStatus < 300) state = (Date.now() - startedAt) > BGM_SLOW_THRESHOLD_MS ? 'slow' : 'up';
        } catch (_) {
            state = 'down';
        }
        const result = { ok: true, state, httpStatus, latencyMs: Date.now() - startedAt, checkedAt: new Date().toISOString() };
        bgmStatusCache = { result, expiresAt: Date.now() + BGM_STATUS_CACHE_TTL_MS };
        if (state !== 'down' && !bgmCalendarFresh()) refreshBangumiCalendar().catch(() => {});
        return result;
    })().finally(() => {
        bgmProbeInFlight = null;
    });

    return bgmProbeInFlight;
}

// tokenToUsernameMap：用 Map 當記憶體快取，記住「某個 token 對應哪個 Bangumi 使用者名稱」。
// 為什麼要快取：很多 Bangumi 介面需要使用者名稱，但前端只傳 token，每次都問官方 /v0/me 太慢，也浪費 API 額度。
// 記憶體快取：Token 對應之 Bangumi 使用者名稱
const tokenToUsernameMap = new Map();
// 記憶體快取：Bangumi「想看」動畫清單（階段 3C 動畫盒），以 `${sessionUser}\n${bgmUsername}` 為鍵，TTL 1 小時
const BGM_WISH_CACHE_TTL_MS = 60 * 60 * 1000;
const bgmWishCache = new Map();

function groupBangumiWishItems(rawItems) {
    const byYear = new Map();
    for (const entry of rawItems) {
        const subj = (entry && entry.subject) || entry || {};
        const id = Number(subj.id || entry.subject_id || 0);
        if (!id) continue;
        const rawDate = String(subj.date || '').trim();
        const yearMatch = /^(\d{4})/.exec(rawDate);
        const yearNum = yearMatch ? parseInt(yearMatch[1], 10) : null;
        const yearKey = yearNum ? String(yearNum) : '年份未定';
        const boxType = yearNum && yearNum >= 2010 ? 'bd' : 'dvd';
        if (!byYear.has(yearKey)) {
            byYear.set(yearKey, { year: yearKey, yearNum: yearNum || 0, boxType, items: [] });
        }
        const images = subj.images || {};
        const rawImage = String(images.common || images.medium || images.large || images.small || '').trim();
        const image = /^https?:\/\//i.test(rawImage) ? rawImage : '';
        byYear.get(yearKey).items.push({
            id,
            // Bangumi 文字帶 HTML 實體（&amp; 等），先還原（第 29 項）
            name: decodeHtmlEntities(subj.name).trim().slice(0, 200),
            nameCn: decodeHtmlEntities(subj.name_cn).trim().slice(0, 200),
            date: rawDate.slice(0, 20),
            image,
            score: typeof subj.score === 'number' ? subj.score : null
        });
    }
    const groups = Array.from(byYear.values()).sort((a, b) => {
        if (a.yearNum === 0 && b.yearNum === 0) return 0;
        if (a.yearNum === 0) return 1;
        if (b.yearNum === 0) return -1;
        return b.yearNum - a.yearNum;
    });
    return groups.map(({ year, boxType, items }) => ({ year, boxType, items }));
}
// resolveUsernameFromToken：用 token 換使用者名稱（先查快取，沒有才問官方）；查不到回傳 null。失敗時靜默吞掉錯誤。
async function resolveUsernameFromToken(token) {
    if (!token) return null;
    if (tokenToUsernameMap.has(token)) return tokenToUsernameMap.get(token);
    try {
        const meRes = await forwardToBangumi('/v0/me', 'GET', token);
        if (meRes.statusCode === 200 && meRes.data && (meRes.data.username || meRes.data.id)) {
            const username = String(meRes.data.username || meRes.data.id);
            tokenToUsernameMap.set(token, username);
            return username;
        }
    } catch(e) {}
    return null;
}

// ===== 以下是路由總入口 =====
// handleSyncRoute：本模組所有請求都先進來這裡，依 pathname（路徑）與 req.method（GET/POST...）一個一個 if 比對，
// 命中就處理並 return；全部沒命中最後回 404。沒有回傳值，結果直接寫入 res。
// 整個函式包在 try/catch 裡，資料庫或網路出錯會統一變成 500 JSON 回應，不會讓伺服器崩潰。
/**
 * 處理跨電腦同步、NeDB 資料庫與 Bangumi 雙向同步路由
 */
async function handleSyncRoute(req, res) {
    // 用固定 base：Host 標頭可被任意偽造，含空白等字元會讓 new URL 丟例外
    const parsedUrl = new URL(req.url, 'http://localhost');
    const pathname = parsedUrl.pathname;
    // 把網址 ?a=1&b=2 轉成物件 { a:"1", b:"2" }，後面用 query.user 這樣取值。
    const query = Object.fromEntries(parsedUrl.searchParams.entries());

    // CORS 預檢請求：瀏覽器跨網域送 POST/PUT 前會先問「可以嗎」，這裡回 204 並列出允許的方法與標頭。
    if (req.method === 'OPTIONS') {
        res.writeHead(204, {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, POST, OPTIONS, PATCH, PUT, DELETE',
            'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-WL-Token'
        });
        return res.end();
    }

    try {
        // （原本的 GET /api/user/list 會列出所有帳號名稱，登入頁早已不用，且會洩漏其他使用者，已移除。）

        // ==========================================
        // 0.1 使用者登入驗證端點 /api/user/login (NeDB + 加鹽雜湊驗證，拒絕明文)
        // ==========================================
        // POST /api/user/login —— 登入驗證。請求 body：{ username, password }。
        // 流程：純化帳號 -> 查資料庫 -> verifyPassword 比對雜湊 -> 成功回傳使用者資料(不含密碼)。
        // 錯誤：缺欄位 400；帳號不存在或密碼錯 401（訊息刻意模糊，不讓人猜出帳號是否存在）。
        if (pathname === '/api/user/login' && req.method === 'POST') {
            const body = await parseRequestBody(req);
            const username = sanitizeUsername(body.username || body.user || '');
            const password = String(body.password || '').trim();

            if (!username || !password) {
                return sendJson(res, 400, { success: false, error: '請輸入帳號與密碼' });
            }

            const acc = await accountsDb.findOne({ username });
            if (!acc) {
                return sendJson(res, 401, { success: false, error: '帳號或密碼不正確' });
            }

            const isValid = verifyPassword(password, acc.password);
            if (!isValid) {
                return sendJson(res, 401, { success: false, error: '帳號或密碼不正確' });
            }

            // 向下相容：如果資料庫裡還是舊版的明文密碼(不是以 scrypt: 開頭)，登入成功當下就自動換成加鹽雜湊，使用者完全不用做任何事。
            // 若舊密碼為早期明文，在此登入成功瞬間自動平滑升級為加鹽雜湊
            if (acc.password && !acc.password.startsWith('scrypt:')) {
                await accountsDb.update({ username }, { $set: { password: hashPassword(password), updatedAt: new Date().toISOString() } });
                console.log(`[NeDB Security] 帳號 ${username} 密碼已自動平滑升級為加鹽雜湊`);
            }

            // 發給前端登入憑證；之後的帳號相關請求都要帶它 (X-WL-Token 標頭)
            const token = await createSession(username);

            return sendJson(res, 200, {
                success: true,
                message: '登入驗證成功',
                token,
                user: publicUser(acc)
            });
        }

        // ==========================================
        // 0.2 使用者註冊端點 /api/user/register (NeDB 加鹽雜湊存儲)
        // ==========================================
        // POST /api/user/register —— 註冊新帳號。請求 body：{ username, password, name?, role? }。
        // 驗證：帳號至少 2 字元、密碼至少 3 字元、帳號不可重複，否則 400。
        // 存入資料庫前密碼一定先 hashPassword（scrypt 加鹽雜湊）；回應也不會把密碼傳回去。
        if (pathname === '/api/user/register' && req.method === 'POST') {
            const body = await parseRequestBody(req);
            const rawUsername = String(body.username || '').trim();
            const username = sanitizeUsername(rawUsername);
            const password = String(body.password || '').trim();

            // 帳號驗證：原始輸入不可為空，且過濾非白名單字元後不可變成 default（除非原本就是 default），長度至少 2 個字元
            if (!rawUsername || (username === 'default' && rawUsername.toLowerCase() !== 'default') || username.length < 2) {
                return sendJson(res, 400, { success: false, error: '帳號只能使用英數字、底線、連字號或中文，至少 2 個字元' });
            }
            // 帳號長度上限 32 個字元
            if (username.length > 32) {
                return sendJson(res, 400, { success: false, error: '帳號長度不得超過 32 個字元' });
            }
            // guest / 訪客 / default 是訪客身分專用名稱，不能註冊成真帳號
            if (GUEST_NAMES.has(username)) {
                return sendJson(res, 400, { success: false, error: '此帳號名稱為系統保留，請選擇其他帳號' });
            }

            const name = String(body.name || username).trim();
            // 暱稱長度上限 50 個字元
            if (name.length > 50) {
                return sendJson(res, 400, { success: false, error: '暱稱長度不得超過 50 個字元' });
            }
            // 角色權限一律固定為「一般會員」，防止前端越權傳入角色
            const role = '一般會員';

            if (!password || password.length < 3) {
                return sendJson(res, 400, { success: false, error: '密碼至少需 3 個字元' });
            }

            const exist = await accountsDb.findOne({ username });
            if (exist) {
                return sendJson(res, 400, { success: false, error: '該帳號名稱已存在，請選擇其他帳號' });
            }

            const newUser = {
                username,
                password: hashPassword(password), // 絕不儲存明文密碼！
                name: name || username,
                role: role,
                avatar: 'default',
                bio: '探索個人化網頁圖書館',
                sortPref: 'newest',
                themePref: 'dark',
                palette: DEFAULT_PALETTE,
                layoutPref: { order: [], hidden: [] },
                tourSeen: 0,
                studyPref: { ...DEFAULT_STUDY_PREF },
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString()
            };

            await accountsDb.insert(newUser);
            // 註冊完直接登入，所以也發登入憑證
            const token = await createSession(username);

            return sendJson(res, 200, {
                success: true,
                message: '註冊成功！密碼已安全加密儲存於 NeDB 資料庫。',
                token,
                user: publicUser(newUser)
            });
        }

        // ==========================================
        // 0.5 刪除使用者帳號及其所有雲端書籤 /api/user/delete (NeDB 同步清理)
        // ==========================================
        // POST /api/user/delete —— 刪除「目前登入的」帳號及該帳號的所有書籤、書架、音樂、遊戲資料。
        // 帳號由登入憑證決定，網址或 body 寫別人的帳號也沒用；沒帶有效憑證回 401。
        // remove 的 multi:true 表示符合條件的紀錄全部刪除，而不是只刪第一筆。
        if (pathname === '/api/user/delete' && req.method === 'POST') {
            const cleanUser = await requireUser(req, res);
            if (!cleanUser) return;

            await accountsDb.remove({ username: cleanUser }, { multi: true });
            await bookmarksDb.remove({ user: cleanUser }, { multi: true });
            await bookshelfDb.remove({ user: cleanUser }, { multi: true });
            await musicDb.remove({ user: cleanUser }, { multi: true }); // 音樂庫也要刪，否則同名新帳號會繼承舊歌單
            await gamesDb.remove({ type: 'user', user: cleanUser }, { multi: true }); // 避免同名新帳號繼承舊卡片
            await subscriptionsDb.remove({ user: cleanUser }, { multi: true }); // 訂閱資料夾一併刪除
            await notificationsDb.remove({ user: cleanUser }, { multi: true }); // 站內通知一併刪除
            await deleteUserPacks(cleanUser); // 自己的內容包與預設包開關一併刪除（階段 3A）
            await deleteUserAi(cleanUser); // AI 金鑰與偏好一併刪除（階段 3B）
            await deleteUserPush(cleanUser); // Web Push 裝置訂閱一併刪除（階段 4）
            await revokeUserSessions(cleanUser); // 所有裝置（含 Tampermonkey）的登入憑證一併作廢

            return sendJson(res, 200, {
                success: true,
                user: cleanUser,
                message: `帳號 [${cleanUser}] 及其在 NeDB 資料庫中的所有資料已安全刪除！`
            });
        }

        // ==========================================
        // 0.6 清空使用者帳號書籤 /api/user/clear (NeDB 書籤重設)
        // ==========================================
        // /api/user/clear —— 只清空該帳號的書籤(保留帳號)。作法是把 bookmarks 設成空陣列，upsert 確保沒有紀錄時也會建立。
        if (pathname === '/api/user/clear' && req.method === 'POST') {
            const cleanUser = await requireUser(req, res);
            if (!cleanUser) return;
            await bookmarksDb.update(
                { user: cleanUser },
                { $set: { user: cleanUser, count: 0, bookmarks: [], updatedAt: new Date().toISOString() } },
                { upsert: true }
            );

            return sendJson(res, 200, {
                success: true,
                user: cleanUser,
                count: 0,
                message: `帳號 [${cleanUser}] 的書籤已自 NeDB 資料庫成功清空！`
            });
        }

        // ==========================================
        // 0.7 忘記密碼與重設密碼 /api/user/reset-password (加鹽雜湊更新)
        // ==========================================
        // POST /api/user/reset-password —— 忘記密碼。body：{ username, newPassword }。
        // 這個網站沒有 Email / 簡訊可以驗證「你真的是本人」，若開放任何人輸入帳號就改密碼，等於誰都能搶走別人的帳號。
        // 所以規則是：
        //  1. 新密碼剛好就是目前的密碼 → 等於證明知道密碼（和登入一樣），回傳 isSamePassword 與登入憑證（登入頁的彩蛋）；
        //  2. 新密碼不同 → 只有伺服器設定 ALLOW_PASSWORD_RESET=true 時才真的改（給信任的私人環境救急），
        //     改完撤銷該帳號所有登入憑證；沒設定就回 403，請使用者登入後到個人設定改密碼或聯絡管理員。
        //  帳號不存在不會再自動建立帳號（要建立請走註冊）。
        if (pathname === '/api/user/reset-password' && req.method === 'POST') {
            const body = await parseRequestBody(req);
            const username = sanitizeUsername(body.username || body.user || '');
            const newPassword = String(body.newPassword || body.password || '').trim();

            if (!username || GUEST_NAMES.has(username)) {
                return sendJson(res, 400, { success: false, error: '請提供欲重設之使用者帳號' });
            }
            if (!newPassword || newPassword.length < 3) {
                return sendJson(res, 400, { success: false, error: '新密碼至少需 3 個字元' });
            }

            const acc = await accountsDb.findOne({ username });
            const resetMsg = '此伺服器未開放自助重設密碼（沒有 Email 驗證，開放會讓任何人改掉別人的密碼）。請登入後到個人設定修改，或聯絡網站管理員。';
            if (!acc) {
                // 未開放重設時，帳號不存在也回同一個 403，避免被拿來探測帳號是否存在
                if (!/^(1|true|yes)$/i.test(String(process.env.ALLOW_PASSWORD_RESET || '').trim())) {
                    return sendJson(res, 403, { success: false, error: resetMsg });
                }
                return sendJson(res, 400, { success: false, error: '帳號不存在，請先註冊' });
            }

            if (verifyPassword(newPassword, acc.password)) {
                const token = await createSession(username);
                return sendJson(res, 200, {
                    success: true,
                    user: publicUser(acc),
                    token,
                    samePassword: true,
                    isSamePassword: true,
                    message: '哈哈！你輸入了跟先前一模一樣的密碼！系統已為您完成密碼確認重設。'
                });
            }

            const allowReset = /^(1|true|yes)$/i.test(String(process.env.ALLOW_PASSWORD_RESET || '').trim());
            if (!allowReset) {
                return sendJson(res, 403, {
                    success: false,
                    error: '此伺服器未開放自助重設密碼（沒有 Email 驗證，開放會讓任何人改掉別人的密碼）。請登入後到個人設定修改，或聯絡網站管理員。'
                });
            }

            await accountsDb.update(
                { username },
                { $set: { password: hashPassword(newPassword), updatedAt: new Date().toISOString() } }
            );
            await revokeUserSessions(username); // 舊憑證全部作廢，避免原本登入的人繼續使用

            return sendJson(res, 200, {
                success: true,
                user: username,
                samePassword: false,
                isSamePassword: false,
                message: '密碼已成功以加鹽雜湊演算法加密並重設！請使用新密碼登入。'
            });
        }

        // POST /api/user/logout —— 登出：撤銷這次請求帶的登入憑證（沒帶也回成功，讓前端照常清本機資料）。
        if (pathname === '/api/user/logout' && req.method === 'POST') {
            await revokeRequestSession(req);
            return sendJson(res, 200, { success: true });
        }

        // ==========================================
        // 0.8 個人資料取得與更新 /api/user/profile (NeDB 操作，安全過濾密碼)
        // ==========================================
        // /api/user/profile —— 個人資料。GET 讀取、POST 更新。回應只挑選要公開的欄位，所以絕對不會把密碼雜湊傳給前端。
        if (pathname === '/api/user/profile') {
            // GET：只能讀「目前登入者」自己的資料（?username= 會被忽略），沒帶有效憑證回 401。
            if (req.method === 'GET') {
                const username = await requireUser(req, res);
                if (!username) return;
                const acc = await accountsDb.findOne({ username });
                return sendJson(res, 200, {
                    success: true,
                    // 共用 publicUser（登入／註冊回應同一份欄位，避免兩處各寫一份又改漏），再加上個人資料頁才用的三個欄位
                    profile: {
                        ...publicUser(acc),
                        defaultSort: acc.defaultSort || null,
                        defaultCategory: acc.defaultCategory || null,
                        spotlightPref: typeof acc.spotlightPref === 'boolean' ? acc.spotlightPref : null
                    }
                });
            }

            // POST：更新目前登入者自己的資料；body 裡的 username 會被忽略。
            if (req.method === 'POST') {
                const username = await requireUser(req, res);
                if (!username) return;
                const body = await parseRequestBody(req);
                const acc = await accountsDb.findOne({ username });

                const updates = { updatedAt: new Date().toISOString() };

                // POST：只有帶 newPassword 才會改密碼，而且必須先通過舊密碼驗證，防止別人趁你沒登出亂改。
                // 若要修改密碼，需比對舊密碼
                if (body.newPassword && String(body.newPassword).trim()) {
                    const newPw = String(body.newPassword).trim();
                    if (newPw.length < 3) {
                        return sendJson(res, 400, { success: false, error: '新密碼至少需 3 個字元' });
                    }
                    const oldPw = String(body.oldPassword || '').trim();
                    if (acc.password && !verifyPassword(oldPw, acc.password)) {
                        return sendJson(res, 400, { success: false, error: '原登入密碼不正確，無法修改密碼！' });
                    }
                    updates.password = hashPassword(newPw); // 加鹽加密儲存
                    // 改密碼後，其他裝置的登入憑證全部作廢（保留這次請求自己的，不會把自己登出）
                    await revokeUserSessions(username, req);
                }

                // 只更新「有帶進來」的欄位（!== undefined 判斷），沒帶的欄位維持原值，所以前端可以只送想改的部分。
                if (body.name !== undefined) {
                    const trimmedName = String(body.name).trim();
                    // 暱稱長度上限 50 個字元
                    if (trimmedName.length > 50) {
                        return sendJson(res, 400, { success: false, error: '暱稱長度不得超過 50 個字元' });
                    }
                    updates.name = trimmedName;
                }
                if (body.bio !== undefined) {
                    const trimmedBio = String(body.bio).trim();
                    // 個人簡介長度上限 500 個字元
                    if (trimmedBio.length > 500) {
                        return sendJson(res, 400, { success: false, error: '個人簡介長度不得超過 500 個字元' });
                    }
                    updates.bio = trimmedBio;
                }
                if (body.avatar !== undefined) {
                    // 頭像只接受預設頭像 id 或 data:image 圖片（上限約 3MB），擋掉塞 HTML / 任意網址的值
                    const av = String(body.avatar).trim();
                    const ok = /^[\w-]{1,40}$/.test(av) ||
                        (/^data:image\/(png|jpe?g|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(av) && av.length < 4 * 1024 * 1024);
                    if (!ok) return sendJson(res, 400, { success: false, error: '頭像格式不正確' });
                    updates.avatar = av;
                }
                if (body.sortPref !== undefined) updates.sortPref = String(body.sortPref).trim();
                if (body.themePref !== undefined) updates.themePref = String(body.themePref).trim();
                // 外觀色系與版面區塊設定：只有有帶進來時才驗證並更新，沒帶則維持原值（相容舊備份還原）
                if (body.palette !== undefined) {
                    const checkedPalette = validatePalette(body.palette);
                    if (!checkedPalette.ok) return sendJson(res, 400, { success: false, error: checkedPalette.error });
                    updates.palette = checkedPalette.value;
                }
                if (body.layoutPref !== undefined) {
                    const checkedLayout = validateLayoutPref(body.layoutPref);
                    if (!checkedLayout.ok) return sendJson(res, 400, { success: false, error: checkedLayout.error });
                    updates.layoutPref = checkedLayout.value;
                }
                // 新手導覽進度與自習室偏好（階段 1：A6）：可單獨更新其中一個；沒帶時維持原值（相容舊備份）
                if (body.tourSeen !== undefined) {
                    const checkedTour = validateTourSeen(body.tourSeen);
                    if (!checkedTour.ok) return sendJson(res, 400, { success: false, error: checkedTour.error });
                    updates.tourSeen = checkedTour.value;
                }
                if (body.studyPref !== undefined) {
                    const checkedStudy = validateStudyPref(body.studyPref);
                    if (!checkedStudy.ok) return sendJson(res, 400, { success: false, error: checkedStudy.error });
                    updates.studyPref = checkedStudy.value;
                }
                // 階段 3A：主題書架（整份覆蓋）與公開書架設定（只收 enabled、categories；代碼由伺服器產生）
                if (body.themeShelves !== undefined) {
                    const checkedShelves = validateThemeShelves(body.themeShelves);
                    if (!checkedShelves.ok) return sendJson(res, 400, { success: false, error: checkedShelves.error });
                    updates.themeShelves = checkedShelves.value;
                }
                if (body.publicShelf !== undefined) {
                    const checkedPublic = validatePublicShelfInput(body.publicShelf);
                    if (!checkedPublic.ok) return sendJson(res, 400, { success: false, error: checkedPublic.error });
                    updates.publicShelf = applyPublicShelfChange(acc.publicShelf, checkedPublic.value);
                }
                // 首頁偏好 (預設排序 / 預設分類 / Spotlight 特效)，跨分頁與重新登入都要保留
                if (body.defaultSort !== undefined) updates.defaultSort = String(body.defaultSort).trim();
                if (body.defaultCategory !== undefined) updates.defaultCategory = String(body.defaultCategory).trim();
                if (body.spotlightPref !== undefined) updates.spotlightPref = !!body.spotlightPref;

                await accountsDb.update({ username }, { $set: updates });
                const updatedAcc = await accountsDb.findOne({ username });

                return sendJson(res, 200, {
                    success: true,
                    message: '個人設定與資料已成功儲存至 NeDB 資料庫！',
                    profile: {
                        username: updatedAcc.username,
                        name: updatedAcc.name,
                        role: updatedAcc.role,
                        avatar: updatedAcc.avatar,
                        bio: updatedAcc.bio,
                        sortPref: updatedAcc.sortPref || 'clicks',
                        themePref: updatedAcc.themePref || 'dark',
                        palette: normalizePalette(updatedAcc.palette),
                        layoutPref: normalizeLayoutPref(updatedAcc.layoutPref),
                        tourSeen: normalizeTourSeen(updatedAcc.tourSeen),
                        studyPref: normalizeStudyPref(updatedAcc.studyPref),
                        themeShelves: normalizeThemeShelves(updatedAcc.themeShelves),
                        publicShelf: normalizePublicShelf(updatedAcc.publicShelf),
                        defaultSort: updatedAcc.defaultSort || null,
                        defaultCategory: updatedAcc.defaultCategory || null,
                        spotlightPref: typeof updatedAcc.spotlightPref === 'boolean' ? updatedAcc.spotlightPref : null
                    }
                });
            }
        }

        // ==========================================
        // 0.8 公開書架設定 /api/user/public-shelf（階段 3A）
        // ==========================================
        // POST { enabled?, categories?, regenerate? }：第一次開啟或 regenerate 時產生 24 字元隨機碼，舊碼立即失效。
        // 讀取公開內容的 GET /api/public-shelf/:code 在 api/public-shelf.js（免登入）。
        if (pathname === '/api/user/public-shelf' && req.method === 'POST') {
            const username = await requireUser(req, res);
            if (!username) return;
            const body = await parseRequestBody(req);
            const checked = validatePublicShelfInput({ enabled: body.enabled, categories: body.categories });
            if (!checked.ok) return sendJson(res, 400, { success: false, error: checked.error });
            if (body.regenerate !== undefined && typeof body.regenerate !== 'boolean') {
                return sendJson(res, 400, { success: false, error: '重新產生（regenerate）必須為 true 或 false' });
            }
            const acc = await accountsDb.findOne({ username });
            const publicShelf = applyPublicShelfChange(acc.publicShelf, checked.value, body.regenerate === true);
            await accountsDb.update({ username }, { $set: { publicShelf, updatedAt: new Date().toISOString() } });
            return sendJson(res, 200, { success: true, publicShelf: normalizePublicShelf(publicShelf) });
        }

        // ==========================================
        // 0.9 跨裝置立體書架同步端點 /api/user/bookshelf 與 /api/bookshelf (NeDB 存取)
        // ==========================================
        // /api/user/bookshelf（或 /api/bookshelf）—— 同步漫畫、小說的立體書架。
        // GET：取回該帳號的書架；POST：存入書架。每個帳號在 bookshelfDb 只有一筆紀錄（用 user 欄位當鍵）。
        if (pathname === '/api/user/bookshelf' || pathname === '/api/bookshelf') {
            // GET: 從 NeDB 拉取該帳號最新漫畫與小說立體書架
            if (req.method === 'GET') {
                const safeUser = await requireUser(req, res);
                if (!safeUser) return;

                const record = await bookshelfDb.findOne({ user: safeUser });
                if (!record) {
                    return sendJson(res, 200, {
                        success: true,
                        user: safeUser,
                        manga: [],
                        novel: [],
                        mangaHistory: [],
                        watchHistory: [],
                        novelHistory: [],
                        isNew: true,
                        message: '帳號尚無 NeDB 立體書架存檔'
                    });
                }

                return sendJson(res, 200, {
                    success: true,
                    user: safeUser,
                    manga: Array.isArray(record.manga) ? record.manga : [],
                    novel: Array.isArray(record.novel) ? record.novel : [],
                    mangaHistory: Array.isArray(record.mangaHistory) ? record.mangaHistory : [],
                    watchHistory: Array.isArray(record.watchHistory) ? record.watchHistory : [],
                    novelHistory: Array.isArray(record.novelHistory) ? record.novelHistory : [],
                    updatedAt: record.updatedAt || null
                });
            }
            // POST: 將客戶端立體書架 (條漫與沉浸小說) 寫入 NeDB
            else if (req.method === 'POST') {
                const safeUser = await requireUser(req, res);
                if (!safeUser) return;
                const body = await parseRequestBody(req);

                // POST 合併策略：body 有帶陣列才覆蓋，沒帶就保留資料庫原本的值。
                // 好處：只更新漫畫的請求不會把小說清空。這也是「最後寫入者勝」的欄位級版本。
                const existing = await bookshelfDb.findOne({ user: safeUser }) || { manga: [], novel: [] };
                let manga = Array.isArray(body.manga) ? body.manga : (existing.manga || []);
                let novel = Array.isArray(body.novel) ? body.novel : (existing.novel || []);
                // 漫畫閱讀歷史 (最多 20 筆)；沒帶這個欄位的請求保留原值
                const mangaHistory = Array.isArray(body.mangaHistory) ? body.mangaHistory.slice(0, 20) : (existing.mangaHistory || []);
                // 動漫觀看紀錄 (最多 30 筆)、小說閱讀紀錄 (最多 20 筆)；同樣沒帶就保留原值
                const watchHistory = Array.isArray(body.watchHistory) ? body.watchHistory.slice(0, 30) : (existing.watchHistory || []);
                const novelHistory = Array.isArray(body.novelHistory) ? body.novelHistory.slice(0, 20) : (existing.novelHistory || []);
                const updatedAt = new Date().toISOString();

                await bookshelfDb.update(
                    { user: safeUser },
                    { $set: { user: safeUser, manga, novel, mangaHistory, watchHistory, novelHistory, updatedAt } },
                    { upsert: true }
                );

                return sendJson(res, 200, {
                    success: true,
                    user: safeUser,
                    mangaCount: manga.length,
                    novelCount: novel.length,
                    savedAt: updatedAt,
                    message: '立體書架收藏已成功同步至 NeDB 資料庫！'
                });
            }
        }

        // ==========================================
        // 0.92 ACG 自訂來源規則 (動畫 Kazumi 規則 / 漫畫 XPath 規則 / 搜尋跳轉) /api/user/custom-rules
        // 存在 bookshelf.db 同一筆使用者紀錄的 customRules 欄位，不影響既有書架資料
        // ==========================================
        // /api/user/custom-rules —— 同步使用者自訂的 ACG 來源規則。GET 讀、POST 存。
        // 安全限制：規則必須是陣列、最多 200 條、單條序列化後不超過 16KB，避免有人塞入超大資料拖垮資料庫。
        if (pathname === '/api/user/custom-rules') {
            if (req.method === 'GET') {
                const safeUser = await requireUser(req, res);
                if (!safeUser) return;
                const record = await bookshelfDb.findOne({ user: safeUser });
                return sendJson(res, 200, {
                    success: true,
                    user: safeUser,
                    rules: record && Array.isArray(record.customRules) ? record.customRules : [],
                    updatedAt: (record && record.customRulesUpdatedAt) || null
                });
            }
            if (req.method === 'POST') {
                const safeUser = await requireUser(req, res);
                if (!safeUser) return;
                const body = await parseRequestBody(req);
                if (!Array.isArray(body.rules)) return sendJson(res, 400, { success: false, error: 'rules 必須是陣列' });
                if (body.rules.length > 200) return sendJson(res, 400, { success: false, error: '自訂規則最多 200 條' });
                const rules = body.rules.filter(r => r && typeof r === 'object' && JSON.stringify(r).length <= 16 * 1024);
                const updatedAt = typeof body.updatedAt === 'string' ? body.updatedAt : new Date().toISOString();
                await bookshelfDb.update(
                    { user: safeUser },
                    { $set: { user: safeUser, customRules: rules, customRulesUpdatedAt: updatedAt } },
                    { upsert: true }
                );
                return sendJson(res, 200, { success: true, user: safeUser, count: rules.length, updatedAt });
            }
        }

        // ==========================================
        // 0.93 ACG 遊戲專區與攻略庫 /api/user/games (NeDB 存取)
        // 預設卡片 (type: 'default') 全站共用，依 order 排序；
        // 自訂卡片與隱藏清單 (type: 'user') 每個帳號獨立儲存，換電腦可同步；
        // 訪客 (guest / 訪客 / 沒帶 user) 不存伺服器，直接回傳預設卡
        // ==========================================
        if (pathname === '/api/user/games') {
            if (req.method === 'GET') {
                // 先查 gamesDb.find({ type: 'default' })，依 order 排序，每筆去掉 _id、type、order 欄位 → defaults
                const defaults = await loadDefaultGameCards();

                // 有帶有效登入憑證才回傳該帳號的自訂卡片；訪客 / 沒登入只拿預設卡（不回 401，預設卡是公開的）
                const safeUser = await getSessionUser(req);
                if (!safeUser) {
                    return sendJson(res, 200, {
                        success: true,
                        defaults,
                        custom: [],
                        hidden: []
                    });
                }

                const record = await gamesDb.findOne({ type: 'user', user: safeUser });
                return sendJson(res, 200, {
                    success: true,
                    user: safeUser,
                    defaults,
                    custom: record && Array.isArray(record.custom) ? record.custom : [],
                    hidden: record && Array.isArray(record.hidden) ? record.hidden : [],
                    updatedAt: (record && record.updatedAt) || null
                });
            }

            if (req.method === 'POST') {
                // 必須登入（訪客沒有登入憑證 → 401，訪客資料本來就不寫伺服器）
                const safeUser = await requireUser(req, res);
                if (!safeUser) return;
                const body = await parseRequestBody(req);

                // custom 必須是陣列且 ≤ 100 筆，hidden 必須是陣列且 ≤ 100 筆，否則 400
                if (!Array.isArray(body.custom) || body.custom.length > 100) {
                    return sendJson(res, 400, { success: false, error: 'custom 必須是陣列且不得超過 100 筆' });
                }
                if (!Array.isArray(body.hidden) || body.hidden.length > 100) {
                    return sendJson(res, 400, { success: false, error: 'hidden 必須是陣列且不得超過 100 筆' });
                }

                // custom 每筆透過共用 cleanGameCard 白名單與長度規則清洗（isCustom: true，id/title 空或非 http(s) 丟掉）
                const custom = [];
                for (const rawItem of body.custom) {
                    const cleanCard = cleanGameCard(rawItem, { isCustom: true, autoGenerateId: false });
                    if (cleanCard) custom.push(cleanCard);
                }

                // hidden 只留字串、每個 ≤ 100 字
                const hidden = body.hidden
                    .map(h => String(h || '').trim().slice(0, 100))
                    .filter(Boolean);

                const updatedAt = new Date().toISOString();

                await gamesDb.update(
                    { type: 'user', user: safeUser },
                    { $set: { type: 'user', user: safeUser, custom, hidden, updatedAt } },
                    { upsert: true }
                );

                return sendJson(res, 200, {
                    success: true,
                    user: safeUser,
                    customCount: custom.length,
                    hiddenCount: hidden.length,
                    updatedAt
                });
            }
        }

        // ==========================================
        // 0.94 ACG 遊戲專區「站長後台」/api/user/games/admin/*（管理全站預設卡片）
        // 路徑採完整比對，避免與 /api/user/games 混淆：
        //   - GET  /api/user/games/admin/status   ：一律回 200 { success: true, isOwner }
        //   - PUT  /api/user/games/admin/defaults ：僅站長，清洗並覆寫全站預設卡片
        //   - POST /api/user/games/admin/reset    ：僅站長，自 api/game-defaults.js 還原預設卡片
        //   - GET  /api/user/games/admin/export   ：僅站長，匯出完整 api/game-defaults.js 原始碼
        // ==========================================
        if (pathname === '/api/user/games/admin/status' && req.method === 'GET') {
            const ownerUser = getOwnerUser();
            const user = ownerUser ? await getSessionUser(req) : null;
            return sendJson(res, 200, { success: true, isOwner: !!user && user === ownerUser });
        }

        if (pathname === '/api/user/games/admin/defaults' && req.method === 'PUT') {
            const owner = await requireOwner(req, res);
            if (!owner) return;

            const body = await parseRequestBody(req);
            if (!Array.isArray(body.defaults) || body.defaults.length > 100) {
                return sendJson(res, 400, { success: false, error: 'defaults 必須是陣列且不得超過 100 筆' });
            }

            const seenIds = new Set();
            const defaults = [];
            for (const rawItem of body.defaults) {
                const hasRawId = !!(rawItem && typeof rawItem === 'object' && String(rawItem.id || '').trim());
                const card = cleanGameCard(rawItem, { isCustom: false, autoGenerateId: true });
                if (!card) continue;
                if (!hasRawId) {
                    while (seenIds.has(card.id)) {
                        card.id = 'game_' + crypto.randomBytes(4).toString('hex');
                    }
                } else if (seenIds.has(card.id)) {
                    continue;
                }
                seenIds.add(card.id);
                defaults.push(card);
            }

            await replaceDefaultGameCards(defaults);
            return sendJson(res, 200, { success: true, defaults });
        }

        if (pathname === '/api/user/games/admin/reset' && req.method === 'POST') {
            const owner = await requireOwner(req, res);
            if (!owner) return;

            const defaultsModulePath = require.resolve('./game-defaults');
            delete require.cache[defaultsModulePath];
            const rawDefaults = require('./game-defaults');
            const list = Array.isArray(rawDefaults) ? rawDefaults : [];

            const seenIds = new Set();
            const defaults = [];
            for (const rawItem of list) {
                const hasRawId = !!(rawItem && typeof rawItem === 'object' && String(rawItem.id || '').trim());
                const card = cleanGameCard(rawItem, { isCustom: false, autoGenerateId: true });
                if (!card) continue;
                if (!hasRawId) {
                    while (seenIds.has(card.id)) {
                        card.id = 'game_' + crypto.randomBytes(4).toString('hex');
                    }
                } else if (seenIds.has(card.id)) {
                    continue;
                }
                seenIds.add(card.id);
                defaults.push(card);
            }

            await replaceDefaultGameCards(defaults);
            return sendJson(res, 200, { success: true, defaults });
        }

        if (pathname === '/api/user/games/admin/export' && req.method === 'GET') {
            const owner = await requireOwner(req, res);
            if (!owner) return;

            const list = await loadDefaultGameCards();
            const header = [
                '/**',
                ' * api/game-defaults.js',
                ' *',
                ` * ACG 專區：遊戲專區與工具攻略庫內建預設卡片清單 (${list.length} 張)`,
                " * 伺服器初次啟動時由 api/db.js autoMigrate() 自動匯入至 data/games.db (type: 'default')。",
                ' * 每張卡片包含：id、title、url、badge、badgeClass、tags、desc、isCustom: false，部分需另開分頁者包含 openInNewTab: true。',
                ' */'
            ].join('\n');
            const content = `${header}\nconst DEFAULT_ACG_GAMES = ${JSON.stringify(list, null, 2)};\n\nmodule.exports = DEFAULT_ACG_GAMES;\n`;
            return sendJson(res, 200, {
                success: true,
                filename: 'game-defaults.js',
                content
            });
        }

        // ==========================================
        // 0.95 個人 Apple Watch 音樂庫管理 /api/user/music (NeDB 存取)
        // ==========================================
        // /api/user/music（或 /api/music）—— 個人音樂庫。GET 取清單、POST 新增或整批覆寫、DELETE 刪單曲或清空。
        if ((pathname === '/api/user/music' || pathname === '/api/music') && ['GET', 'POST', 'DELETE'].includes(req.method)) {
            // 音樂庫一律屬於登入者本人（?user= / body.user 會被忽略）
            const safeUser = await requireUser(req, res);
            if (!safeUser) return;

            // 1. GET: 取得目前使用者收藏的所有音樂曲目清單
            if (req.method === 'GET') {
                const record = await musicDb.findOne({ user: safeUser });
                const tracks = record && Array.isArray(record.tracks) ? record.tracks : [];
                return sendJson(res, 200, {
                    success: true,
                    user: safeUser,
                    count: tracks.length,
                    tracks: tracks,
                    updatedAt: record ? record.updatedAt : null
                });
            }

            // 2. POST: 收藏新曲目或覆寫儲存整個音樂庫
            if (req.method === 'POST') {
                const body = await parseRequestBody(req);
                const targetUser = safeUser;
                const record = await musicDb.findOne({ user: targetUser });
                let tracks = record && Array.isArray(record.tracks) ? [...record.tracks] : [];

                if (Array.isArray(body.tracks)) {
                    tracks = body.tracks;
                } else if (body.track && (body.track.title || body.track.name)) {
                    const t = body.track;
                    const newTrack = {
                        id: t.id || `track_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
                        title: t.title || t.name || '未命名音樂',
                        artist: t.artist || t.singer || 'ACG 經典',
                        cover: t.cover || t.image || 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=300&q=80',
                        src: t.src || t.audioUrl || '',
                        bgmId: t.bgmId || null,
                        duration: t.duration || 0,
                        addedAt: new Date().toISOString()
                    };

                    // 去重：用 bgmId、id、或「歌名+歌手」判斷是不是同一首歌。已存在就合併更新，沒有才放到清單最前面(unshift)。
                    const existingIndex = tracks.findIndex(item =>
                        (newTrack.bgmId && item.bgmId === newTrack.bgmId) ||
                        (newTrack.id && item.id === newTrack.id) ||
                        (item.title === newTrack.title && item.artist === newTrack.artist)
                    );

                    if (existingIndex >= 0) {
                        tracks[existingIndex] = { ...tracks[existingIndex], ...newTrack, updatedAt: new Date().toISOString() };
                    } else {
                        tracks.unshift(newTrack);
                    }
                }

                const updatedAt = await saveMusicTracks(targetUser, tracks);

                return sendJson(res, 200, {
                    success: true,
                    user: targetUser,
                    count: tracks.length,
                    tracks: tracks,
                    savedAt: updatedAt,
                    message: '音樂庫已成功同步至 NeDB 資料庫！'
                });
            }

            // 3. DELETE: 刪除指定的收藏歌曲或清空
            if (req.method === 'DELETE') {
                const targetUser = safeUser;
                const trackId = query.id || query.trackId;
                const record = await musicDb.findOne({ user: targetUser });
                let tracks = record && Array.isArray(record.tracks) ? [...record.tracks] : [];

                // 有帶 id 就只移除那一首；沒帶就清空全部。同時比對 id 與 bgmId，所以兩種編號都能刪。
                if (trackId) {
                    tracks = tracks.filter(t => t.id !== trackId && String(t.bgmId) !== String(trackId));
                } else {
                    tracks = [];
                }

                await saveMusicTracks(targetUser, tracks);

                return sendJson(res, 200, {
                    success: true,
                    user: targetUser,
                    count: tracks.length,
                    tracks: tracks,
                    message: trackId ? '已自 NeDB 音樂庫移除該曲目' : '音樂庫已成功清空'
                });
            }
        }

        // ==========================================
        // 0.96 開源線上歌曲即時搜尋端點 /api/music/search?q=... (完整長度原曲 3-5 分鐘、高清封面與正版串流音訊)
        // ==========================================
        // GET /api/music/search?q=關鍵字 —— 線上搜歌。回應：{ success, keyword, count, tracks:[{ id, title, artist, album, cover, src, duration, isFull }] }。
        // 策略：先查網易雲音樂(可播完整曲)；結果為空或失敗時改用 iTunes(只有 30 秒試聽)當備援。缺關鍵字 400。
        if ((pathname === '/api/music/search' || pathname === '/api/user/music/search') && req.method === 'GET') {
            const keyword = (query.q || query.term || query.keyword || '').trim();
            if (!keyword) {
                return sendJson(res, 400, { success: false, error: '請輸入欲搜尋之歌曲或歌手關鍵字' });
            }

            try {
                // 優先使用網易雲/Meting 開源音訊引擎取得 3~5 分鐘完整歌曲 MP3 原曲
                // 所有對外請求統一走 safeFetchText（含 SSRF 防護、轉址檢查、回應大小上限與逾時控管）
                const neteaseUrl = `https://music.163.com/api/search/get/web?csrf_token=&hlpretag=&hlposttag=&s=${encodeURIComponent(keyword)}&type=1&offset=0&total=true&limit=15`;

                let tracks = [];
                try {
                    const netRes = await safeFetchText(neteaseUrl, {
                        headers: {
                            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                            'Referer': 'https://music.163.com',
                            'Accept': 'application/json, */*;q=0.5'
                        },
                        timeoutMs: 7000
                    });
                    const json = JSON.parse(netRes.text);
                    const rawSongs = (json.result && Array.isArray(json.result.songs)) ? json.result.songs : [];

                    if (rawSongs.length > 0) {
                        // 排序：fee 為 0 或 8 的歌可以免費播完整首，優先排前面；fee=1 是 VIP 限定，只能試聽 30 秒，排後面。
                        // 智能排序：優先將開放完整串流音軌 (fee === 0 或 fee === 8) 排在前面，避免 VIP 限制導致被截斷為 30 秒試聽
                        const songs = [...rawSongs].sort((a, b) => {
                            const aFree = (a.fee === 0 || a.fee === 8) ? 0 : 1;
                            const bFree = (b.fee === 0 || b.fee === 8) ? 0 : 1;
                            return aFree - bFree;
                        });

                        // 搜尋結果沒有好的封面，所以再用一次批次查詢，把多首歌的 id 一次送出(省請求)，建立 id -> 封面網址 的對照表 coverMap。
                        // 批次取得真實專輯高清封面 (透過 /api/song/detail 批次端點)
                        const songIds = songs.map(s => Number(s.id)).filter(Number.isFinite);
                        let coverMap = {};
                        if (songIds.length > 0) {
                            try {
                                const detailUrl = `https://music.163.com/api/song/detail/?ids=%5B${songIds.join(',')}%5D`;
                                const detailRes = await safeFetchText(detailUrl, {
                                    headers: {
                                        'User-Agent': 'Mozilla/5.0',
                                        'Accept': 'application/json, */*;q=0.5'
                                    },
                                    timeoutMs: 4000
                                });
                                const detailJson = JSON.parse(detailRes.text);
                                if (detailJson && Array.isArray(detailJson.songs)) {
                                    detailJson.songs.forEach(item => {
                                        if (item.album && item.album.picUrl) {
                                            coverMap[item.id] = item.album.picUrl.replace(/^http:/, 'https:');
                                        }
                                    });
                                }
                            } catch (e) {}
                        }

                        // 整理成前端統一格式。封面 http 轉 https（避免混合內容被瀏覽器擋）；src 用 meting 代理服務取得真實音檔網址。
                        tracks = songs.map(s => {
                            const songId = s.id;
                            // 優先使用真實專輯封面，次之歌手圖，最後兜底高品質音樂封面
                            const rawCover = coverMap[songId] ||
                                (s.album && s.album.picUrl ? s.album.picUrl.replace(/^http:/, 'https:') : '') ||
                                (s.artists && s.artists[0] && s.artists[0].img1v1Url ? s.artists[0].img1v1Url.replace(/^http:/, 'https:') : '');

                            const finalCover = (rawCover && !rawCover.includes('5639395138885805')) ? rawCover : 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=300&q=80';
                            const artistName = s.artists && s.artists.length > 0 ? s.artists.map(a => a.name).join(' / ') : '未知歌手';
                            const isVipRestricted = (s.fee === 1);
                            const actualDuration = isVipRestricted ? 30 : (s.duration ? Math.round(s.duration / 1000) : 0);

                            return {
                                id: 'net_' + songId,
                                title: s.name,
                                artist: artistName,
                                album: s.album ? s.album.name : '',
                                cover: finalCover,
                                src: `https://api.injahow.cn/meting/?server=netease&type=url&id=${songId}`,
                                duration: actualDuration,
                                isFull: !isVipRestricted
                            };
                        });
                    }
                } catch (netErr) {
                    console.warn('[Netease Search Fallback to iTunes]:', netErr.message);
                }

                // 若網易雲無結果，則使用 iTunes API 作為容錯備援
                if (tracks.length === 0) {
                    try {
                        const itunesUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(keyword)}&media=music&entity=song&limit=15`;
                        const iRes = await safeFetchText(itunesUrl, {
                            headers: {
                                'User-Agent': 'Mozilla/5.0',
                                'Accept': 'application/json, */*;q=0.5'
                            },
                            timeoutMs: 6000
                        });
                        const json = JSON.parse(iRes.text);
                        const results = json.results || [];
                        tracks = results.map(item => ({
                            id: 'itunes_' + item.trackId,
                            title: item.trackName,
                            artist: item.artistName,
                            album: item.collectionName || '',
                            cover: (item.artworkUrl100 || '').replace('100x100bb', '600x600bb'),
                            src: item.previewUrl,
                            duration: 30,
                            isFull: false
                        }));
                    } catch (e) {
                        tracks = [];
                    }
                }

                return sendJson(res, 200, {
                    success: true,
                    keyword,
                    count: tracks.length,
                    tracks
                });
            } catch (err) {
                console.error('[Online Music Search Error]:', err.message);
                return sendJson(res, 500, {
                    success: false,
                    error: '線上歌曲搜尋服務異常: ' + err.message
                });
            }
        }

        // ==========================================
        // 0.9 快捷記事本截圖：上傳存成檔案 (避免把 dataURL 塞進 NeDB)，再以網址讀回
        // ==========================================
        // 截圖：POST 上傳存檔、GET 讀取。圖檔放在資料夾而不是資料庫，因為 dataURL 動輒數百 KB，塞進 NeDB 會讓資料庫變肥變慢。
        // 上傳要登入（避免任何人灌檔案塞爆硬碟）；讀取不用，因為 <img> 無法帶標頭，檔名本身是猜不到的隨機字串
        if (pathname === '/api/bookmarks/screenshot' && req.method === 'POST') {
            if (!await requireUser(req, res)) return;
            return await handleScreenshotUpload(req, res);
        }
        if (pathname.startsWith('/api/bookmarks/screenshot/') && req.method === 'GET') {
            return serveScreenshot(pathname.slice('/api/bookmarks/screenshot/'.length), res);
        }

        // ==========================================
        // 0.98 書籤匯入端點 POST /api/bookmarks/import（階段 1：A3）
        // 支援自動偵測瀏覽器書籤 HTML（Netscape 格式）與本站匯出 JSON；
        // 登入者可執行 mode:'preview' 或 mode:'merge'，訪客僅可使用 mode:'preview'（不寫資料庫，回傳清理後的 items）。
        // ==========================================
        if (pathname === '/api/bookmarks/import' && req.method === 'POST') {
            const body = await parseRequestBody(req);
            const mode = body.mode === undefined ? 'preview' : String(body.mode).trim();
            if (mode !== 'preview' && mode !== 'merge') {
                return sendJson(res, 400, { ok: false, error: '不支援的匯入模式（僅支援 preview、merge）' });
            }

            let safeUser = null;
            let existingBookmarks = [];
            if (mode === 'merge') {
                // 寫入資料庫必須驗證登入憑證
                safeUser = await requireUser(req, res);
                if (!safeUser) return;
                const record = await bookmarksDb.findOne({ user: safeUser });
                existingBookmarks = record && Array.isArray(record.bookmarks) ? record.bookmarks : [];
            } else {
                // preview 模式允許訪客使用；若剛好有登入，仍讀出既有書籤讓預覽去重數字更準確
                const sessionUser = await getSessionUser(req);
                if (sessionUser && await accountsDb.findOne({ username: sessionUser })) {
                    safeUser = sessionUser;
                    const record = await bookmarksDb.findOne({ user: safeUser });
                    existingBookmarks = record && Array.isArray(record.bookmarks) ? record.bookmarks : [];
                }
            }

            const result = processBookmarkImport({
                format: body.format === undefined ? 'auto' : String(body.format).trim(),
                content: body.content,
                mode,
                folderAsTag: body.folderAsTag === undefined ? true : !!body.folderAsTag,
                existingBookmarks
            });

            if (!result.ok) {
                return sendJson(res, result.statusCode || 400, { ok: false, error: result.error });
            }

            if (mode === 'merge') {
                const updatedAt = new Date().toISOString();
                await bookmarksDb.update(
                    { user: safeUser },
                    { $set: { user: safeUser, count: result.mergedBookmarks.length, bookmarks: result.mergedBookmarks, updatedAt } },
                    { upsert: true }
                );
                return sendJson(res, 200, {
                    ok: true,
                    added: result.added,
                    updated: result.updated,
                    skipped: result.skipped,
                    skippedReasons: result.skippedReasons,
                    total: result.total
                });
            }

            // preview 模式：不寫入資料庫，並附上清理後的 items 供訪客寫入 sessionStorage 或前端預覽
            return sendJson(res, 200, {
                ok: true,
                added: result.added,
                updated: result.updated,
                skipped: result.skipped,
                skippedReasons: result.skippedReasons,
                total: result.total,
                items: result.previewItems
            });
        }

        // ==========================================
        // 1. 跨電腦書籤收藏同步端點 /api/user/bookmarks 與 Tampermonkey 收藏端點 /api/bookmarks (NeDB 存取)
        // ==========================================
        // /api/user/bookmarks（或 /api/bookmarks）—— 書籤雲端同步，也是 Tampermonkey 腳本一鍵收藏的入口。
        // GET：取回該帳號書籤；POST 有兩種用法：(1) body.bookmarks 陣列 = 整批覆蓋；(2) 單筆 = 新增/更新一筆。
        if (pathname === '/api/user/bookmarks' || pathname === '/api/bookmarks') {
            // GET: 從 NeDB 拉取該帳號最新收藏
            if (req.method === 'GET') {
                const safeUser = await requireUser(req, res);
                if (!safeUser) return;

                const record = await bookmarksDb.findOne({ user: safeUser });
                if (!record) {
                    return sendJson(res, 200, {
                        success: true,
                        user: safeUser,
                        count: 0,
                        bookmarks: [],
                        isNewUser: true,
                        message: '帳號尚無 NeDB 書籤存檔'
                    });
                }

                const bookmarks = Array.isArray(record.bookmarks) ? record.bookmarks : [];
                return sendJson(res, 200, {
                    success: true,
                    user: safeUser,
                    count: bookmarks.length,
                    bookmarks: bookmarks,
                    updatedAt: record.updatedAt || null
                });
            }
            // POST: 將客戶端收藏寫入 NeDB
            else if (req.method === 'POST') {
                const safeUser = await requireUser(req, res);
                if (!safeUser) return;
                const body = await parseRequestBody(req);

                const existing = await bookmarksDb.findOne({ user: safeUser }) || { bookmarks: [] };
                let bookmarksList = Array.isArray(existing.bookmarks) ? existing.bookmarks : [];

                if (Array.isArray(body.bookmarks)) {
                    // 整批模式：共用 sanitizeBookmarkItem 逐筆整理欄位（含 A6 第 3 點保留合法 ISO 的 lastVisited 與 updatedAt）。
                    // 整批覆蓋更新
                    const baseTs = Date.now();
                    const nowIso = new Date(baseTs).toISOString();
                    bookmarksList = body.bookmarks
                        .filter(b => b && typeof b === 'object')
                        .map((b, idx) => sanitizeBookmarkItem(b, idx, { defaultCategory: 'web', baseTs, nowIso }));
                } else {
                    // 單筆模式：用「網址」判斷是否已收藏過；有就更新(保留原本其他欄位)，沒有就加到最前面。這就是少數的合併情況，避免重複收藏。
                    // Tampermonkey 單筆快速收藏
                    const bm = body.bookmark || body;
                    if (!bm.url && !bm.title) {
                        return sendJson(res, 400, { success: false, error: '請提供有效的書籤資料 (缺少 url 或 title)' });
                    }

                    const newBm = sanitizeBookmarkItem(bm, 0, { defaultCategory: 'web' });

                    const existIdx = bookmarksList.findIndex(b => b.url === newBm.url);
                    if (existIdx >= 0) {
                        // 沒帶的 lastVisited 與階段 3A 新欄位（稍後閱讀、主題書架、公開覆寫）保留原值，不被蓋回預設
                        bookmarksList[existIdx] = mergeSingleBookmarkUpdate(bookmarksList[existIdx], bm, newBm);
                    } else {
                        bookmarksList.unshift(newBm);
                    }
                }

                const updatedAt = new Date().toISOString();
                await bookmarksDb.update(
                    { user: safeUser },
                    { $set: { user: safeUser, count: bookmarksList.length, bookmarks: bookmarksList, updatedAt } },
                    { upsert: true }
                );

                return sendJson(res, 200, {
                    success: true,
                    user: safeUser,
                    count: bookmarksList.length,
                    savedAt: updatedAt,
                    message: '書籤已成功儲存並同步至 NeDB 資料庫！'
                });
            }
        }
        // ==========================================
        // ===== Bangumi 狀態探測、時間表快取與雙向同步代理區 =====
        // /api/bangumi/status 與 /api/bangumi/calendar 不需登入；其餘雙向同步端點只轉發，不儲存使用者的 Access Token。
        // 2. Bangumi 狀態、時間表快取與雙向同步代理端點
        // ==========================================
        // GET /api/bangumi/status（不需登入）—— 探測 Bangumi API 連線狀態（60 秒記憶體快取）
        else if (pathname === '/api/bangumi/status' && req.method === 'GET') {
            if (bgmStatusCache && Date.now() < bgmStatusCache.expiresAt) {
                return sendJson(res, 200, bgmStatusCache.result);
            }
            const result = await probeBangumiCalendar();
            return sendJson(res, 200, result);
        }
        // GET /api/bangumi/calendar（不需登入）—— 取得伺服器快取的 Bangumi 每週放送時間表（6 小時新鮮、斷線回 stale、從未成功回 503）
        else if (pathname === '/api/bangumi/calendar' && req.method === 'GET') {
            if (bgmCalendarCache && (Date.now() - bgmCalendarCache.cachedTs < BGM_CALENDAR_CACHE_TTL_MS)) {
                return sendJson(res, 200, {
                    ok: true,
                    data: bgmCalendarCache.data,
                    cachedAt: bgmCalendarCache.cachedAt,
                    stale: false
                });
            }

            const refreshed = await refreshBangumiCalendar();
            if (refreshed && bgmCalendarCache) {
                return sendJson(res, 200, {
                    ok: true,
                    data: bgmCalendarCache.data,
                    cachedAt: bgmCalendarCache.cachedAt,
                    stale: false
                });
            }
            if (bgmCalendarCache) {
                return sendJson(res, 200, {
                    ok: true,
                    data: bgmCalendarCache.data,
                    cachedAt: bgmCalendarCache.cachedAt,
                    stale: true
                });
            }
            return sendJson(res, 503, {
                ok: false,
                error: 'Bangumi 目前無法連線，且伺服器尚無快取資料'
            });
        }
        // POST /api/bangumi/me —— 驗證 Token 是否有效。body：{ token }。成功回傳 Bangumi 使用者資料；失敗原樣回傳官方狀態碼。
        // A. 驗證使用者 Access Token /api/bangumi/me
        // 階段 6 第 23 項：/api/bangumi/token —— 登入帳號把 Bangumi Token 加密存在伺服器（只回末四碼）
        //   GET：狀態｜PUT { token }：先向 Bangumi /v0/me 驗證再加密儲存｜DELETE：刪除
        else if (pathname === '/api/bangumi/token') {
            const sessionUser = await getSessionUser(req);
            if (!sessionUser) return sendJson(res, 401, { success: false, error: '請先登入帳號，Token 才能存在伺服器' });
            if (req.method === 'GET') {
                return sendJson(res, 200, { success: true, ...(await getBangumiTokenStatus(sessionUser)) });
            }
            if (req.method === 'DELETE') {
                await deleteBangumiToken(sessionUser);
                return sendJson(res, 200, { success: true, hasToken: false });
            }
            if (req.method === 'PUT') {
                const body = await parseRequestBody(req);
                const token = String(body.token || '').trim();
                if (!/^[\x21-\x7e]{8,200}$/.test(token) || token === BGM_SERVER_TOKEN) {
                    return sendJson(res, 400, { success: false, error: 'Token 格式不正確' });
                }
                const status = await getBangumiTokenStatus(sessionUser);
                if (!status.canStore) return sendJson(res, 503, { success: false, error: '站長尚未設定加密主金鑰（AI_KEY_SECRET），Token 只能暫存在這個分頁' });
                const check = await forwardToBangumi('/v0/me', 'GET', token);
                if (check.statusCode !== 200) {
                    return sendJson(res, 400, { success: false, error: 'Bangumi 驗證失敗，Token 無效或已過期' });
                }
                const bgmUser = (check.data && (check.data.username || check.data.id)) || '';
                await saveBangumiToken(sessionUser, token, bgmUser);
                return sendJson(res, 200, { success: true, ...(await getBangumiTokenStatus(sessionUser)), user: check.data });
            }
            return sendJson(res, 405, { success: false, error: '不支援的方法' });
        }
        else if (pathname === '/api/bangumi/me' && req.method === 'POST') {
            const body = await parseRequestBody(req);
            const token = await resolveBgmToken(req, body.token);
            if (!token) return sendJson(res, 400, { success: false, error: '請提供 Bangumi Access Token' });

            const result = await forwardToBangumi('/v0/me', 'GET', token);
            if (result.statusCode === 200) {
                return sendJson(res, 200, { success: true, user: result.data });
            } else {
                return sendJson(res, result.statusCode, { success: false, error: 'Token 驗證失敗', details: result.data });
            }
        }
        // POST /api/bangumi/collection —— 設定某作品的收藏狀態。body：{ token, subjectId, type, rating?, comment?, username? }。
        // type 1想看 2看過 3在看 4擱置 5拋棄。username 沒給就用 token 向官方反查；實在查不到用 "-" 代表「目前登入者」。
        // B. 變更收藏狀態 /api/bangumi/collection (想看/看過/在看/擱置/拋棄)
        else if (pathname === '/api/bangumi/collection' && req.method === 'POST') {
            const body = await parseRequestBody(req);
            const token = await resolveBgmToken(req, body.token);
            const subjectId = String(body.subjectId ?? '').trim();
            const statusType = parseInt(body.type || '3', 10);
            const rating = body.rating ? parseInt(body.rating, 10) : undefined;
            const comment = body.comment || undefined;

            if (!token) return sendJson(res, 400, { success: false, error: '缺少 Bangumi Access Token' });
            if (!/^\d+$/.test(subjectId)) return sendJson(res, 400, { success: false, error: '缺少或無效的 subjectId' });

            const payload = { type: statusType };
            if (rating) payload.rate = rating;
            if (comment) payload.comment = comment;

            let username = (body.username || '').trim();
            if (!username && token) {
                username = await resolveUsernameFromToken(token);
            }
            const userEndpoint = username ? encodeURIComponent(username) : '-';
            const result = await forwardToBangumi(`/v0/users/${userEndpoint}/collections/${subjectId}`, 'POST', token, payload);
            return sendJson(res, result.statusCode, {
                success: result.statusCode >= 200 && result.statusCode < 300,
                status: result.statusCode,
                data: result.data
            });
        }
        // GET /api/bangumi/collection?subjectId= —— 查詢某作品的收藏狀態。官方回 404 代表「還沒收藏」，這不算錯誤，轉成 type:0 讓前端好處理。
        // B-2. 查詢指定作品的收藏狀態 /api/bangumi/collection?subjectId=... (GET)
        else if (pathname === '/api/bangumi/collection' && req.method === 'GET') {
            const token = await resolveBgmToken(req, query.token || (req.headers['authorization'] || '').replace('Bearer ', ''));
            const subjectId = String(query.subjectId || '').trim();
            let username = (query.username || '').trim();

            if (!token && !username) return sendJson(res, 400, { success: false, error: '缺少 Bangumi Access Token 或 username' });
            if (!/^\d+$/.test(subjectId)) return sendJson(res, 400, { success: false, error: '缺少或無效的 subjectId' });

            if (!username && token) {
                username = await resolveUsernameFromToken(token);
            }
            if (!username) {
                return sendJson(res, 400, { success: false, error: '無法識別 Bangumi 使用者名稱' });
            }

            const result = await forwardToBangumi(`/v0/users/${encodeURIComponent(username)}/collections/${subjectId}`, 'GET', token);
            if (result.statusCode === 404) {
                return sendJson(res, 200, {
                    success: true,
                    status: 200,
                    data: { type: 0, status: 'uncollected' }
                });
            }
            return sendJson(res, result.statusCode, {
                success: result.statusCode >= 200 && result.statusCode < 300,
                status: result.statusCode,
                data: result.data || { type: 0 }
            });
        }
        // GET /api/bangumi/search?q=&type= —— 搜尋作品。官方回傳格式可能是 {list:[]} 或直接陣列，這裡兩種都接，再統一包成 data.data。
        // B-3. 關鍵字搜尋作品取得 Bangumi Subject /api/bangumi/search?q=...&type=... (GET)
        else if (pathname === '/api/bangumi/search' && req.method === 'GET') {
            const token = await resolveBgmToken(req, query.token || (req.headers['authorization'] || '').replace('Bearer ', ''));
            const q = query.q || '';
            const type = query.type || '2';
            if (!q) return sendJson(res, 400, { success: false, error: '缺少關鍵字 q' });

            // 2026-12-12：舊版 GET /search/subject/{q} 不再回應（每次等 10 秒逾時，選集視窗每筆結果都查一次，
            // 把瀏覽器同站 6 條連線佔滿，連來源搜尋與規則庫都卡住），改用 v0 搜尋（POST JSON），欄位 id／name／name_cn／type／images 相同
            const typeNum = parseInt(type, 10);
            const result = await forwardToBangumi('/v0/search/subjects?limit=10', 'POST', token || null, {
                keyword: String(q).slice(0, 200),
                filter: Number.isInteger(typeNum) && typeNum > 0 ? { type: [typeNum] } : {}
            });

            let list = [];
            if (result.data && Array.isArray(result.data.data)) {
                list = result.data.data;
            } else if (result.data && Array.isArray(result.data.list)) {
                list = result.data.list;
            } else if (Array.isArray(result.data)) {
                list = result.data;
            }

            return sendJson(res, result.statusCode, {
                success: result.statusCode >= 200 && result.statusCode < 300,
                status: result.statusCode,
                data: { data: list }
            });
        }
        // POST /api/bangumi/episodes —— 更新觀看進度。兩種方式：
        //   帶 episodeId：用 PUT 標記單一集數的狀態；帶 watchedEpisodes：用 PATCH 一次設定已看到第幾集。兩者都沒帶回 400。
        // C. 更新追番 / 閱讀集數進度 /api/bangumi/episodes
        else if (pathname === '/api/bangumi/episodes' && req.method === 'POST') {
            const body = await parseRequestBody(req);
            const token = await resolveBgmToken(req, body.token);
            const subjectId = String(body.subjectId ?? '').trim();
            const episodeId = body.episodeId !== undefined && body.episodeId !== null && String(body.episodeId).trim() !== ''
                ? String(body.episodeId).trim()
                : '';
            const epType = parseInt(body.type || '2', 10);

            if (!token) return sendJson(res, 400, { success: false, error: '缺少 Bangumi Access Token' });
            if (!/^\d+$/.test(subjectId)) return sendJson(res, 400, { success: false, error: '缺少或無效的 subjectId' });
            if (episodeId && !/^\d+$/.test(episodeId)) return sendJson(res, 400, { success: false, error: '無效的 episodeId' });

            let result;
            if (episodeId) {
                result = await forwardToBangumi(`/v0/users/-/collections/${subjectId}/episodes/${episodeId}`, 'PUT', token, { type: epType });
            } else if (body.watchedEpisodes !== undefined) {
                result = await forwardToBangumi(`/v0/users/-/collections/${subjectId}`, 'PATCH', token, {
                    ep_status: parseInt(body.watchedEpisodes, 10)
                });
            } else {
                return sendJson(res, 400, { success: false, error: '請提供 episodeId 或 watchedEpisodes' });
            }

            return sendJson(res, result.statusCode, {
                success: result.statusCode >= 200 && result.statusCode < 300,
                status: result.statusCode,
                data: result.data
            });
        }
        // GET /api/bangumi/wish（登入限定，階段 3C 動畫盒）—— 讀取已連結 Bangumi 帳號的「想看」動畫（subject_type=2, type=1），
        // 依播出年份分組（≥2010 BD 盒、<2010 或無年份 DVD 盒），伺服器端快取 1 小時，?refresh=1 強制重抓。
        else if (pathname === '/api/bangumi/wish' && req.method === 'GET') {
            const sessionUser = await getSessionUser(req);
            if (!sessionUser) {
                return sendJson(res, 401, { ok: false, error: '請先登入帳號後再檢視動畫盒' });
            }
            const authHeader = String(req.headers['authorization'] || '').trim();
            const bgmToken = await resolveBgmToken(req, authHeader.toLowerCase().startsWith('bearer ')
                ? authHeader.slice(7).trim()
                : '');
            if (!bgmToken) {
                return sendJson(res, 200, {
                    ok: true,
                    linked: false,
                    stale: false,
                    fetchedAt: null,
                    groups: []
                });
            }

            const forceRefresh = query.refresh === '1' || query.refresh === 'true';
            const userPrefix = `${sessionUser}\n`;
            const findAnyUserCache = () => {
                for (const [k, v] of bgmWishCache.entries()) {
                    if (k.startsWith(userPrefix)) return v;
                }
                return null;
            };

            let bgmUsername = null;
            try {
                bgmUsername = await resolveUsernameFromToken(bgmToken);
            } catch (e) {}

            if (!bgmUsername) {
                const staleEntry = findAnyUserCache();
                if (staleEntry) {
                    return sendJson(res, 200, {
                        ok: true,
                        linked: true,
                        stale: true,
                        fetchedAt: staleEntry.fetchedAt,
                        groups: staleEntry.groups,
                        error: 'Bangumi 暫時無法連線或 Token 驗證失敗，以下顯示伺服器快取資料'
                    });
                }
                return sendJson(res, 503, {
                    ok: false,
                    error: 'Bangumi 目前無法連線，或 Access Token 已失效，請重新驗證 Bangumi 連結'
                });
            }

            const cacheKey = `${sessionUser}\n${bgmUsername}`;
            const cached = bgmWishCache.get(cacheKey);
            const now = Date.now();
            if (!forceRefresh && cached && (now - cached.cachedAt) < BGM_WISH_CACHE_TTL_MS) {
                return sendJson(res, 200, {
                    ok: true,
                    linked: true,
                    stale: false,
                    fetchedAt: cached.fetchedAt,
                    groups: cached.groups
                });
            }

            try {
                const rawItems = [];
                const pageLimit = 50;
                const maxPages = 4; // 最多撈 200 筆
                for (let page = 0; page < maxPages; page++) {
                    const offset = page * pageLimit;
                    const apiPath = `/v0/users/${encodeURIComponent(bgmUsername)}/collections?subject_type=2&type=1&limit=${pageLimit}&offset=${offset}`;
                    const result = await forwardToBangumi(apiPath, 'GET', bgmToken);
                    if (result.statusCode !== 200 || !result.data) {
                        throw new Error(`Bangumi 回應 ${result.statusCode}`);
                    }
                    const list = Array.isArray(result.data.data) ? result.data.data : [];
                    rawItems.push(...list);
                    const total = Number(result.data.total || 0);
                    if (list.length < pageLimit || (total > 0 && rawItems.length >= total)) break;
                }
                const groups = groupBangumiWishItems(rawItems);
                const fetchedAt = new Date().toISOString();
                bgmWishCache.set(cacheKey, { cachedAt: Date.now(), fetchedAt, groups });
                return sendJson(res, 200, {
                    ok: true,
                    linked: true,
                    stale: false,
                    fetchedAt,
                    groups
                });
            } catch (e) {
                if (cached) {
                    return sendJson(res, 200, {
                        ok: true,
                        linked: true,
                        stale: true,
                        fetchedAt: cached.fetchedAt,
                        groups: cached.groups,
                        error: 'Bangumi 暫時無法連線，以下顯示伺服器快取資料'
                    });
                }
                return sendJson(res, 503, {
                    ok: false,
                    error: 'Bangumi 目前無法連線，所以這裡暫時顯示不了內容'
                });
            }
        }
        else {
            return sendJson(res, 404, { success: false, error: '找不到該同步 API 端點' });
        }
    } catch (err) {
        console.error('[Sync API Error]:', err.message);
        // 用戶端錯誤（壞 JSON、太大）回 4xx 和原訊息；其他一律 500 且不把內部錯誤訊息傳給前端
        if (err.statusCode) return sendJson(res, err.statusCode, { success: false, error: err.message });
        return sendJson(res, 500, { success: false, error: '伺服器內部錯誤' });
    }
}

// 只匯出 handleSyncRoute 這個函式，server.js 用 require 取得後掛到路由表。
module.exports = {
    handleSyncRoute,
    parseRequestBody // 給 scripts/test-body-utf8.js 測試用
};
