/**
 * 【檔案總說明】api/packs.js —— 階段 3A 內容包、系統預設包與分享匯入匯出後端模組
 *
 * 掛載路由（server.js 的 API_ROUTES 加上 [['/api/packs'], handlePacksRoute]）：
 *   - GET    /api/packs                     訪客可：取得系統預設包（含啟用狀態）與自己的內容包
 *   - POST   /api/packs                     登入：新增（無 id）或修改自己的內容包（不可改系統包）
 *   - GET    /api/packs/shared/:code        免登入：以 24 字元分享碼讀取公開包（不含 owner、同 IP 限流）
 *   - POST   /api/packs/import              登入：以分享碼（code）或 JSON 匯入成自己的新 private 包
 *   - POST   /api/packs/system-prefs        登入：設定已開啟的系統預設包清單
 *   - GET    /api/packs/admin/system        僅 OWNER_USER：讀取資料庫內的系統預設包
 *   - POST   /api/packs/admin/system        僅 OWNER_USER：修改或建立資料庫內的系統預設包（version +1）
 *   - GET    /api/packs/admin/export-defaults 僅 OWNER_USER：匯出可直接覆蓋 api/pack-defaults.js 的檔案文字
 *   - POST   /api/packs/:id/share           登入：開關公開分享或重新產生分享碼
 *   - GET    /api/packs/:id/export          登入：匯出自己的包或已開啟的系統預設包（JSON）
 *   - DELETE /api/packs/:id                 登入：刪除自己的內容包
 *
 * 另匯出：
 *   - syncSystemPacks()      ：伺服器啟動時同步 api/pack-defaults.js 至 packsDb
 *   - deleteUserPacks(user)  ：刪除帳號時清除該帳號所有 pack 與 prefs 文件
 *
 * 安全與資料庫設計要點：
 *   1) 身分一律以 getSessionUser(req)（X-WL-Token）判定，不信任請求 body / query 中的使用者名稱。
 *   2) 所有網址與封面網址皆經 api/safe-fetch.js 的 assertUrlShape 檢查，擋掉非 http/https、帳密與內網位址（回 403）。
 *   3) NeDB 的 sparse unique 索引會對 null 建鍵、只略過 undefined，故非公開包於資料庫省略 shareCode 欄位，
 *      關閉公開時以 $unset 移除，對外回傳時再統一正規化為 shareCode: null。
 */
const crypto = require('crypto');
const { packsDb } = require('./db');
const { getSessionUser } = require('./auth');
const { assertUrlShape, UnsafeUrlError } = require('./safe-fetch');

// ==========================================
// 1. 常數設定（上限、格式、限流）
// ==========================================
const MAX_PACKS_PER_USER = 50;            // 每個帳號最多 50 個自己的內容包
const MAX_ITEMS_PER_PACK = 200;           // 每個內容包最多 200 筆項目
const MAX_NAME_LEN = 60;                  // 內容包名稱上限：60 字
const MAX_DESC_LEN = 300;                 // 內容包說明上限：300 字
const MAX_ITEM_TITLE_LEN = 200;           // 項目標題上限：200 字
const MAX_SOURCE_LEN = 80;                // source / sourceId 上限：80 字
const MAX_URL_LEN = 2048;                 // 單一網址長度上限
const MAX_BODY_BYTES = 512 * 1024;        // POST 請求主體上限：512 KB
const SMALL_BODY_BYTES = 64 * 1024;       // 輕量設定請求上限：64 KB

const EXPORT_FORMAT = 'web-library-pack';
const EXPORT_VERSION = 1;

const VALID_ITEM_KINDS = new Set(['link', 'anime', 'manga', 'novel']);
const SHARE_CODE_RE = /^[A-Za-z0-9_-]{24}$/;
const PACK_ID_RE = /^[A-Za-z0-9_-]{3,40}$/;
const SYS_PACK_ID_RE = /^sys_[a-z0-9_-]{2,36}$/;
const ITEM_ID_RE = /^pi_[A-Za-z0-9_-]{3,36}$/;
const RESERVED_SEGMENTS = new Set(['shared', 'import', 'system-prefs', 'admin']);

// 公開分享讀取限流：同 IP 每分鐘最多 30 次（滑動視窗，比照 api/reader.js）
const SHARE_RATE_WINDOW_MS = 60 * 1000;
const SHARE_RATE_MAX = 30;
const shareRateHits = new Map(); // key: ip -> 時間戳陣列

// 記錄初次系統預設包同步 Promise，避免伺服器剛啟動時首個請求讀到未同步狀態
let initialSyncPromise = null;

// ==========================================
// 2. 共用錯誤類別與工具函式
// ==========================================

/**
 * ValidationError：欄位格式或業務規則驗證失敗（統一回傳 400）。
 */
class ValidationError extends Error {
    constructor(message, statusCode = 400) {
        super(message);
        this.statusCode = statusCode;
    }
}

/**
 * sendJson(res, statusCode, payload, extraHeaders)：統一輸出同源 JSON 回應。
 */
function sendJson(res, statusCode, payload, extraHeaders = {}) {
    if (res.writableEnded) return;
    res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        ...extraHeaders
    });
    res.end(JSON.stringify(payload));
}

/**
 * readJsonBody(req, limit)：安全讀取並解析 JSON 請求主體，超過上限時回傳 413 而不直接斷線導致客戶端收不到錯誤。
 */
function readJsonBody(req, limit = MAX_BODY_BYTES) {
    return new Promise((resolve, reject) => {
        let size = 0;
        let settled = false;
        const chunks = [];

        req.on('data', (chunk) => {
            if (settled) return;
            size += chunk.length;
            if (size > limit) {
                settled = true;
                req.pause();
                req.removeAllListeners('data');
                const kb = Math.round(limit / 1024);
                const err = new ValidationError(`請求內容超過 ${kb}KB 上限`, 413);
                err.tooLarge = true;
                reject(err);
                return;
            }
            chunks.push(chunk);
        });

        req.on('end', () => {
            if (settled) return;
            settled = true;
            if (!chunks.length) return resolve({});
            let parsed;
            try {
                parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            } catch (_) {
                return reject(new ValidationError('JSON 格式錯誤', 400));
            }
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                return reject(new ValidationError('請求內容必須為 JSON 物件', 400));
            }
            resolve(parsed);
        });

        req.on('error', (err) => {
            if (settled) return;
            settled = true;
            reject(err);
        });
    });
}

/**
 * isShareRateLimited(req)：滑動視窗速率限制（同 IP 每分鐘最多 30 次），防止暴力探測或爬蟲濫用公開分享端點。
 */
function isShareRateLimited(req) {
    const ip = String((req.socket && req.socket.remoteAddress) || 'unknown');
    const now = Date.now();
    const hits = (shareRateHits.get(ip) || []).filter((t) => now - t < SHARE_RATE_WINDOW_MS);
    hits.push(now);
    shareRateHits.set(ip, hits);

    if (shareRateHits.size > 5000) {
        for (const [k, list] of shareRateHits.entries()) {
            const valid = list.filter((t) => now - t < SHARE_RATE_WINDOW_MS);
            if (valid.length === 0) shareRateHits.delete(k);
            else shareRateHits.set(k, valid);
        }
        if (shareRateHits.size > 5000) shareRateHits.clear();
    }
    return hits.length > SHARE_RATE_MAX;
}

/**
 * getOwnerUser()：讀取並正規化環境變數 OWNER_USER（清洗規則比照 api/docker.js 與 api/sync.js）。
 */
function getOwnerUser() {
    return String(process.env.OWNER_USER || '')
        .replace(/[^a-zA-Z0-9_\-\u4e00-\u9fa5]/g, '')
        .trim()
        .toLowerCase();
}

/**
 * requireLogin(req, res)：驗證登入憑證，未登入時直接回應 401 並回傳 null。
 */
async function requireLogin(req, res) {
    const user = await getSessionUser(req);
    if (!user) {
        sendJson(res, 401, { ok: false, error: '請先登入帳號後再操作內容包' });
        return null;
    }
    return user;
}

/**
 * requireOwner(req, res)：驗證是否為站台擁有者（OWNER_USER）。
 * 依規格：OWNER_USER 未設定時一律回 403；未登入回 401；非擁有者回 403。
 */
async function requireOwner(req, res) {
    const ownerUser = getOwnerUser();
    if (!ownerUser || ownerUser === 'default') {
        sendJson(res, 403, { ok: false, error: '尚未設定站台擁有者（OWNER_USER），預設包後台已停用' });
        return null;
    }
    const user = await getSessionUser(req);
    if (!user) {
        sendJson(res, 401, { ok: false, error: '請先以站台擁有者帳號登入' });
        return null;
    }
    if (user !== ownerUser) {
        sendJson(res, 403, { ok: false, error: '只有站台擁有者可以管理預設內容包' });
        return null;
    }
    return user;
}

function makeId(prefix) {
    return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function generateShareCode() {
    return crypto.randomBytes(18).toString('base64url');
}

/**
 * stripControlChars(raw)：移除所有 C0/C1 控制字元並修剪前後空白（換行與 Tab 先轉為單一空白避免黏字）。
 */
function stripControlChars(raw) {
    if (raw == null) return '';
    return String(raw)
        .replace(/[\r\n\t]+/g, ' ')
        .replace(/[\u0000-\u001F\u007F-\u009F]/g, '')
        .trim();
}

/**
 * sanitizePackItem(rawItem, usedIds)：驗證並清理單一內容包項目（POST /api/packs、匯入與系統包共用）。
 *  - kind：link | anime | manga | novel（預設 link）
 *  - title：1–200 字，去掉控制字元
 *  - url：經 assertUrlShape（link 必填，其餘可空）；內網／不安全網址丟 UnsafeUrlError（403）
 *  - cover：空字串或經 assertUrlShape 檢查之 http/https 網址
 *  - source / sourceId：各 ≤ 80 字，去掉控制字元
 */
function sanitizePackItem(rawItem, usedIds = new Set()) {
    if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
        throw new ValidationError('內容包項目格式無效');
    }

    const rawKind = rawItem.kind === undefined || rawItem.kind === '' ? 'link' : String(rawItem.kind).trim();
    if (!VALID_ITEM_KINDS.has(rawKind)) {
        throw new ValidationError('項目類型僅支援 link、anime、manga、novel');
    }

    const title = stripControlChars(rawItem.title);
    if (!title) {
        throw new ValidationError('項目標題不可為空（限 1～200 字）');
    }
    if (title.length > MAX_ITEM_TITLE_LEN) {
        throw new ValidationError(`項目標題不可超過 ${MAX_ITEM_TITLE_LEN} 字`);
    }

    const rawUrl = rawItem.url == null ? '' : String(rawItem.url).trim();
    let cleanUrl = '';
    if (rawUrl) {
        if (rawUrl.length > MAX_URL_LEN) {
            throw new ValidationError(`項目網址不可超過 ${MAX_URL_LEN} 字元`);
        }
        // 不合法或內網位址會拋出 UnsafeUrlError，由路由統一回 403
        cleanUrl = assertUrlShape(rawUrl).toString();
    } else if (rawKind === 'link') {
        throw new ValidationError('連結類型（link）項目必須提供有效的 http 或 https 網址');
    }

    const rawCover = rawItem.cover == null ? '' : String(rawItem.cover).trim();
    let cleanCover = '';
    if (rawCover) {
        if (rawCover.length > MAX_URL_LEN) {
            throw new ValidationError(`封面網址不可超過 ${MAX_URL_LEN} 字元`);
        }
        cleanCover = assertUrlShape(rawCover).toString();
    }

    const source = stripControlChars(rawItem.source);
    if (source.length > MAX_SOURCE_LEN) {
        throw new ValidationError(`項目來源（source）不可超過 ${MAX_SOURCE_LEN} 字`);
    }

    const sourceId = stripControlChars(rawItem.sourceId);
    if (sourceId.length > MAX_SOURCE_LEN) {
        throw new ValidationError(`項目來源編號（sourceId）不可超過 ${MAX_SOURCE_LEN} 字`);
    }

    let id = typeof rawItem.id === 'string' ? rawItem.id.trim() : '';
    if (!ITEM_ID_RE.test(id) || usedIds.has(id)) {
        id = makeId('pi');
        while (usedIds.has(id)) {
            id = makeId('pi');
        }
    }
    usedIds.add(id);

    return {
        id,
        kind: rawKind,
        title,
        url: cleanUrl,
        source,
        sourceId,
        cover: cleanCover
    };
}

/**
 * sanitizeItemsStrict(rawItems)：嚴格模式清理項目陣列（任何一筆不合法或超過 200 筆即丟錯）。
 */
function sanitizeItemsStrict(rawItems) {
    if (!Array.isArray(rawItems)) {
        throw new ValidationError('項目清單（items）必須為陣列');
    }
    if (rawItems.length > MAX_ITEMS_PER_PACK) {
        throw new ValidationError(`每個內容包最多 ${MAX_ITEMS_PER_PACK} 筆項目`);
    }
    const usedIds = new Set();
    return rawItems.map((item) => sanitizePackItem(item, usedIds));
}

/**
 * sanitizeItemsForImport(rawItems)：匯入模式逐筆清理，不合法或超過 200 筆的項目略過並統計筆數。
 */
function sanitizeItemsForImport(rawItems) {
    if (!Array.isArray(rawItems)) {
        throw new ValidationError('匯入檔的項目清單（pack.items）必須為陣列');
    }
    const items = [];
    const usedIds = new Set();
    let skipped = 0;

    for (const rawItem of rawItems) {
        if (items.length >= MAX_ITEMS_PER_PACK) {
            skipped += 1;
            continue;
        }
        try {
            items.push(sanitizePackItem(rawItem, usedIds));
        } catch (_) {
            skipped += 1;
        }
    }
    return { items, skipped };
}

/**
 * sanitizePackMeta(body, existing)：驗證內容包的 name 與 description。
 */
function sanitizePackMeta(body, existing = null) {
    const hasName = body.name !== undefined;
    const name = hasName ? stripControlChars(body.name) : (existing ? existing.name : '');
    if (!name) {
        throw new ValidationError('內容包名稱不可為空（限 1～60 字）');
    }
    if (name.length > MAX_NAME_LEN) {
        throw new ValidationError(`內容包名稱不可超過 ${MAX_NAME_LEN} 字`);
    }

    const hasDesc = body.description !== undefined;
    const description = hasDesc
        ? stripControlChars(body.description)
        : (existing ? (existing.description || '') : '');
    if (description.length > MAX_DESC_LEN) {
        throw new ValidationError(`內容包說明不可超過 ${MAX_DESC_LEN} 字`);
    }

    return { name, description };
}

/**
 * formatPack(doc, extra)：將資料庫文件整理成對外回應格式（隱藏內部 _id / type，統一補齊 shareCode 與 origin）。
 */
function formatPack(doc, extra = {}) {
    return {
        id: doc.id,
        owner: doc.owner,
        name: doc.name,
        description: doc.description || '',
        visibility: doc.visibility || 'private',
        system: Boolean(doc.system),
        items: Array.isArray(doc.items) ? doc.items : [],
        shareCode: doc.shareCode || null,
        origin: doc.origin || null,
        version: Number.isInteger(doc.version) ? doc.version : 1,
        createdAt: doc.createdAt || null,
        updatedAt: doc.updatedAt || null,
        ...extra
    };
}

/**
 * isUniqueConstraintError(err)：判斷是否為 NeDB 唯一索引衝突錯誤。
 */
function isUniqueConstraintError(err) {
    return Boolean(err && (err.errorType === 'uniqueViolated' || /unique/i.test(String(err.message || ''))));
}

// ==========================================
// 3. 系統預設包啟動同步與帳號刪除清理
// ==========================================

/**
 * syncSystemPacks()：伺服器啟動時呼叫。
 * 讀取 api/pack-defaults.js，若資料庫沒有該 id 或資料庫的 version 小於設定檔，則以設定檔覆寫。
 */
async function syncSystemPacks() {
    const task = (async () => {
        const defaultsPath = require.resolve('./pack-defaults');
        delete require.cache[defaultsPath];
        const defaultPacks = require('./pack-defaults');

        if (!Array.isArray(defaultPacks)) {
            console.warn('[Packs] api/pack-defaults.js 匯出格式非陣列，略過同步');
            return { synced: 0, total: 0 };
        }

        let synced = 0;
        for (const def of defaultPacks) {
            if (!def || typeof def !== 'object') continue;
            const id = typeof def.id === 'string' ? def.id.trim() : '';
            if (!SYS_PACK_ID_RE.test(id)) {
                console.warn(`[Packs] 略過無效的預設包 id：${id}`);
                continue;
            }

            const version = Number.isInteger(def.version) && def.version >= 1 ? def.version : 1;
            let name;
            let description;
            let items;
            try {
                const meta = sanitizePackMeta({ name: def.name, description: def.description || '' });
                name = meta.name;
                description = meta.description;
                items = sanitizeItemsStrict(def.items || []);
            } catch (err) {
                console.error(`[Packs] 預設包 ${id} 格式驗證失敗，已略過：${err.message}`);
                continue;
            }

            const existing = await packsDb.findOne({ type: 'pack', id });
            const existingVersion = existing && Number.isInteger(existing.version) ? existing.version : 0;

            if (!existing || existingVersion < version) {
                const now = new Date().toISOString();
                const doc = {
                    type: 'pack',
                    id,
                    owner: 'system',
                    name,
                    description,
                    visibility: 'public',
                    system: true,
                    items,
                    origin: null,
                    version,
                    createdAt: (existing && existing.createdAt) || now,
                    updatedAt: now
                };

                if (existing) {
                    await packsDb.update(
                        { type: 'pack', id },
                        { $set: doc, $unset: { shareCode: true } }
                    );
                } else {
                    await packsDb.insert(doc);
                }
                synced += 1;
                console.log(`[NeDB] 已同步系統預設包 ${id}（v${version}，共 ${items.length} 筆項目）`);
            }
        }

        return { synced, total: defaultPacks.length };
    })();

    initialSyncPromise = task;
    try {
        return await task;
    } finally {
        if (initialSyncPromise === task) {
            initialSyncPromise = null;
        }
    }
}

/**
 * deleteUserPacks(user)：刪除帳號時由 api/sync.js 呼叫，清除該帳號在 packsDb 的所有 pack 與 prefs 文件。
 * 保護機制：條件加上 system ≠ true，絕不刪除系統預設包；
 * 不直接擋 'system' 這個帳號名稱，因為一般使用者可以註冊名為 system 的帳號，擋掉會讓它的包在刪帳號後殘留。
 */
async function deleteUserPacks(user) {
    const cleanUser = String(user || '').trim().toLowerCase();
    if (!cleanUser) return 0;
    return packsDb.remove({ owner: cleanUser, system: { $ne: true } }, { multi: true });
}

// ==========================================
// 4. HTTP 路由總入口：handlePacksRoute
// ==========================================

async function handlePacksRoute(req, res) {
    // 若啟動時的系統包同步仍在進行，先等它完成再回應請求
    if (initialSyncPromise) {
        try {
            await initialSyncPromise;
        } catch (_) {
            // 同步錯誤已記錄於伺服器 log，不阻斷 API 回應
        }
    }

    let parsedUrl;
    try {
        parsedUrl = new URL(req.url, 'http://localhost');
    } catch (_) {
        return sendJson(res, 400, { ok: false, error: '請求網址格式錯誤' });
    }
    const pathname = parsedUrl.pathname;

    try {
        // ------------------------------------------
        // 1. GET /api/packs（訪客可：回傳系統預設包與自己的包）
        // ------------------------------------------
        if (pathname === '/api/packs' && req.method === 'GET') {
            const user = await getSessionUser(req);
            const systemDocs = await packsDb.find({ type: 'pack', system: true });
            systemDocs.sort((a, b) => String(a.id || '').localeCompare(String(b.id || '')));

            if (!user) {
                return sendJson(res, 200, {
                    ok: true,
                    system: systemDocs.map((doc) => formatPack(doc, { enabled: false })),
                    mine: []
                });
            }

            const prefsDoc = await packsDb.findOne({ type: 'prefs', owner: user });
            const enabledSet = new Set(
                Array.isArray(prefsDoc && prefsDoc.enabledSystem) ? prefsDoc.enabledSystem : []
            );
            const mineDocs = await packsDb.find({ type: 'pack', owner: user, system: { $ne: true } });
            mineDocs.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));

            return sendJson(res, 200, {
                ok: true,
                system: systemDocs.map((doc) => formatPack(doc, { enabled: enabledSet.has(doc.id) })),
                mine: mineDocs.map((doc) => formatPack(doc))
            });
        }

        // ------------------------------------------
        // 2. POST /api/packs（登入：新增或修改自己的包，不可改 system 包）
        // ------------------------------------------
        if (pathname === '/api/packs' && req.method === 'POST') {
            const user = await requireLogin(req, res);
            if (!user) return;

            const body = await readJsonBody(req, MAX_BODY_BYTES);
            const rawId = body.id != null ? String(body.id).trim() : '';

            // 有帶 id：修改自己的包
            if (rawId) {
                if (!PACK_ID_RE.test(rawId)) {
                    return sendJson(res, 404, { ok: false, error: '找不到指定的內容包' });
                }
                const existing = await packsDb.findOne({ type: 'pack', id: rawId });
                if (!existing) {
                    return sendJson(res, 404, { ok: false, error: '找不到指定的內容包' });
                }
                if (existing.system) {
                    return sendJson(res, 403, { ok: false, error: '系統預設包不可直接修改' });
                }
                if (existing.owner !== user) {
                    return sendJson(res, 404, { ok: false, error: '找不到指定的內容包' });
                }

                const { name, description } = sanitizePackMeta(body, existing);
                const items = body.items !== undefined
                    ? sanitizeItemsStrict(body.items)
                    : (Array.isArray(existing.items) ? existing.items : []);
                const version = (Number.isInteger(existing.version) ? existing.version : 1) + 1;
                const updatedAt = new Date().toISOString();

                await packsDb.update(
                    { type: 'pack', id: existing.id, owner: user },
                    { $set: { name, description, items, version, updatedAt } }
                );

                return sendJson(res, 200, {
                    ok: true,
                    pack: formatPack({ ...existing, name, description, items, version, updatedAt })
                });
            }

            // 無 id：新增自己的包
            const myCount = await packsDb.count({ type: 'pack', owner: user, system: { $ne: true } });
            if (myCount >= MAX_PACKS_PER_USER) {
                return sendJson(res, 400, { ok: false, error: `內容包數量已達上限（最多 ${MAX_PACKS_PER_USER} 個）` });
            }

            const { name, description } = sanitizePackMeta(body);
            const items = body.items !== undefined ? sanitizeItemsStrict(body.items) : [];
            const now = new Date().toISOString();
            const newDoc = {
                type: 'pack',
                id: makeId('pk'),
                owner: user,
                name,
                description,
                visibility: 'private',
                system: false,
                items,
                origin: null,
                version: 1,
                createdAt: now,
                updatedAt: now
            };

            await packsDb.insert(newDoc);
            return sendJson(res, 200, { ok: true, pack: formatPack(newDoc) });
        }

        // ------------------------------------------
        // 以下固定前綴路由皆在 /api/packs/:id 之前判斷
        // ------------------------------------------

        // 3. GET /api/packs/shared/:code（免登入、同 IP 每分鐘 30 次、不回 owner）
        const sharedMatch = pathname.match(/^\/api\/packs\/shared\/([^/]+)$/);
        if (sharedMatch && req.method === 'GET') {
            if (isShareRateLimited(req)) {
                return sendJson(res, 429, { ok: false, error: '請求次數過多，請一分鐘後再試' }, { 'Retry-After': '60' });
            }

            const code = sharedMatch[1];
            if (!SHARE_CODE_RE.test(code)) {
                return sendJson(res, 400, { ok: false, error: '分享碼格式無效' });
            }

            const doc = await packsDb.findOne({ type: 'pack', shareCode: code, visibility: 'public' });
            if (!doc) {
                return sendJson(res, 404, { ok: false, error: '找不到該分享內容包，或分享連結已失效' });
            }

            return sendJson(res, 200, {
                ok: true,
                pack: {
                    name: doc.name,
                    description: doc.description || '',
                    items: Array.isArray(doc.items) ? doc.items : [],
                    version: Number.isInteger(doc.version) ? doc.version : 1,
                    updatedAt: doc.updatedAt || null
                }
            });
        }

        // 4. POST /api/packs/import（登入：透過分享碼或匯入檔複製為自己的新 private 包）
        if (pathname === '/api/packs/import' && req.method === 'POST') {
            const user = await requireLogin(req, res);
            if (!user) return;

            const body = await readJsonBody(req, MAX_BODY_BYTES);
            const myCount = await packsDb.count({ type: 'pack', owner: user, system: { $ne: true } });
            if (myCount >= MAX_PACKS_PER_USER) {
                return sendJson(res, 400, { ok: false, error: `內容包數量已達上限（最多 ${MAX_PACKS_PER_USER} 個）` });
            }

            const now = new Date().toISOString();

            // 模式 A：透過公開分享碼複製
            if (body.code !== undefined && body.code !== null && String(body.code).trim() !== '') {
                const code = String(body.code).trim();
                if (!SHARE_CODE_RE.test(code)) {
                    return sendJson(res, 400, { ok: false, error: '分享碼格式無效' });
                }

                const src = await packsDb.findOne({ type: 'pack', shareCode: code, visibility: 'public' });
                if (!src) {
                    return sendJson(res, 404, { ok: false, error: '找不到該分享內容包，或分享連結已失效' });
                }

                const { items, skipped } = sanitizeItemsForImport(Array.isArray(src.items) ? src.items : []);
                const cleanName = stripControlChars(src.name).slice(0, MAX_NAME_LEN) || '匯入的內容包';
                const cleanDesc = stripControlChars(src.description || '').slice(0, MAX_DESC_LEN);

                const newDoc = {
                    type: 'pack',
                    id: makeId('pk'),
                    owner: user,
                    name: cleanName,
                    description: cleanDesc,
                    visibility: 'private',
                    system: false,
                    items,
                    origin: { name: cleanName, importedAt: now },
                    version: 1,
                    createdAt: now,
                    updatedAt: now
                };

                await packsDb.insert(newDoc);
                return sendJson(res, 200, { ok: true, pack: formatPack(newDoc), skipped });
            }

            // 模式 B：透過匯入 JSON 檔建立
            if (body.json !== undefined && body.json !== null) {
                let payload = body.json;
                if (typeof payload === 'string') {
                    try {
                        payload = JSON.parse(payload);
                    } catch (_) {
                        return sendJson(res, 400, { ok: false, error: '匯入檔不是有效的 JSON 格式' });
                    }
                }
                if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
                    return sendJson(res, 400, { ok: false, error: '匯入內容必須為 JSON 物件' });
                }
                if (payload.format !== EXPORT_FORMAT) {
                    return sendJson(res, 400, { ok: false, error: `不支援的匯入格式（format 須為 ${EXPORT_FORMAT}）` });
                }
                if (payload.version !== EXPORT_VERSION) {
                    return sendJson(res, 400, { ok: false, error: `不支援的匯入檔版本（僅支援 version: ${EXPORT_VERSION}）` });
                }
                if (!payload.pack || typeof payload.pack !== 'object' || Array.isArray(payload.pack)) {
                    return sendJson(res, 400, { ok: false, error: '匯入檔缺少 pack 內容物件' });
                }
                if (!Array.isArray(payload.pack.items)) {
                    return sendJson(res, 400, { ok: false, error: '匯入檔缺少有效的項目清單（pack.items 須為陣列）' });
                }

                const cleanName = stripControlChars(payload.pack.name).slice(0, MAX_NAME_LEN);
                if (!cleanName) {
                    return sendJson(res, 400, { ok: false, error: '匯入檔的內容包名稱不可為空' });
                }
                const cleanDesc = stripControlChars(payload.pack.description || '').slice(0, MAX_DESC_LEN);
                const { items, skipped } = sanitizeItemsForImport(payload.pack.items);

                const newDoc = {
                    type: 'pack',
                    id: makeId('pk'),
                    owner: user,
                    name: cleanName,
                    description: cleanDesc,
                    visibility: 'private',
                    system: false,
                    items,
                    origin: { name: cleanName, importedAt: now },
                    version: 1,
                    createdAt: now,
                    updatedAt: now
                };

                await packsDb.insert(newDoc);
                return sendJson(res, 200, { ok: true, pack: formatPack(newDoc), skipped });
            }

            return sendJson(res, 400, { ok: false, error: '請提供分享碼（code）或匯入內容（json）' });
        }

        // 5. POST /api/packs/system-prefs（登入：設定已開啟的系統預設包清單）
        if (pathname === '/api/packs/system-prefs' && req.method === 'POST') {
            const user = await requireLogin(req, res);
            if (!user) return;

            const body = await readJsonBody(req, SMALL_BODY_BYTES);
            if (!Array.isArray(body.enabled)) {
                return sendJson(res, 400, { ok: false, error: 'enabled 必須為系統預設包 id 陣列' });
            }

            const sysDocs = await packsDb.find({ type: 'pack', system: true });
            const validSysIds = new Set(sysDocs.map((d) => d.id));
            const enabledSystem = [];
            const seen = new Set();

            for (const rawId of body.enabled) {
                const id = typeof rawId === 'string' ? rawId.trim() : '';
                if (id && validSysIds.has(id) && !seen.has(id)) {
                    seen.add(id);
                    enabledSystem.push(id);
                }
            }

            const updatedAt = new Date().toISOString();
            await packsDb.update(
                { type: 'prefs', owner: user },
                { $set: { type: 'prefs', owner: user, enabledSystem, updatedAt } },
                { upsert: true }
            );

            return sendJson(res, 200, { ok: true, enabled: enabledSystem, updatedAt });
        }

        // 階段 6 第 16 項：GET /api/packs/admin/status —— 一律回 200 { ok, isOwner }，
        // 給學習站判斷要不要顯示預設包後台（以前直接打 admin/system 試探，非站長會在 console 留一筆紅色 403）
        if (pathname === '/api/packs/admin/status' && req.method === 'GET') {
            const ownerUser = getOwnerUser();
            const user = ownerUser && ownerUser !== 'default' ? await getSessionUser(req) : null;
            return sendJson(res, 200, { ok: true, isOwner: !!user && user === ownerUser });
        }

        // 6. GET /api/packs/admin/system（僅 OWNER_USER：讀取資料庫內的系統預設包）
        if (pathname === '/api/packs/admin/system' && req.method === 'GET') {
            const owner = await requireOwner(req, res);
            if (!owner) return;

            const sysDocs = await packsDb.find({ type: 'pack', system: true });
            sysDocs.sort((a, b) => String(a.id || '').localeCompare(String(b.id || '')));
            return sendJson(res, 200, {
                ok: true,
                packs: sysDocs.map((doc) => formatPack(doc))
            });
        }

        // 7. POST /api/packs/admin/system（僅 OWNER_USER：新增或修改資料庫內的系統預設包，修改時 version +1）
        if (pathname === '/api/packs/admin/system' && req.method === 'POST') {
            const owner = await requireOwner(req, res);
            if (!owner) return;

            const body = await readJsonBody(req, MAX_BODY_BYTES);
            const id = typeof body.id === 'string' ? body.id.trim() : '';
            if (!SYS_PACK_ID_RE.test(id)) {
                return sendJson(res, 400, { ok: false, error: '系統預設包 id 格式無效（須以 sys_ 開頭，後接 2～36 個小寫英數字、底線或連字號）' });
            }

            const existing = await packsDb.findOne({ type: 'pack', id });
            if (existing && !existing.system) {
                return sendJson(res, 400, { ok: false, error: '該 id 已被一般內容包使用' });
            }

            const { name, description } = sanitizePackMeta(body, existing);
            const items = body.items !== undefined
                ? sanitizeItemsStrict(body.items)
                : (existing && Array.isArray(existing.items) ? existing.items : []);
            const now = new Date().toISOString();
            const version = existing
                ? ((Number.isInteger(existing.version) ? existing.version : 1) + 1)
                : 1;

            const doc = {
                type: 'pack',
                id,
                owner: 'system',
                name,
                description,
                visibility: 'public',
                system: true,
                items,
                origin: null,
                version,
                createdAt: (existing && existing.createdAt) || now,
                updatedAt: now
            };

            if (existing) {
                await packsDb.update(
                    { type: 'pack', id },
                    { $set: doc, $unset: { shareCode: true } }
                );
            } else {
                await packsDb.insert(doc);
            }

            return sendJson(res, 200, { ok: true, pack: formatPack(doc) });
        }

        // 8. GET /api/packs/admin/export-defaults（僅 OWNER_USER：匯出可直接覆蓋 api/pack-defaults.js 的檔案文字）
        if (pathname === '/api/packs/admin/export-defaults' && req.method === 'GET') {
            const owner = await requireOwner(req, res);
            if (!owner) return;

            const sysDocs = await packsDb.find({ type: 'pack', system: true });
            sysDocs.sort((a, b) => String(a.id || '').localeCompare(String(b.id || '')));

            // 輸出前逐一驗證每個系統包的格式與所有項目網址
            const exportList = [];
            for (const doc of sysDocs) {
                const id = typeof doc.id === 'string' ? doc.id.trim() : '';
                if (!SYS_PACK_ID_RE.test(id)) {
                    return sendJson(res, 400, { ok: false, error: `系統預設包 id 格式無效：${id}` });
                }
                const version = Number.isInteger(doc.version) && doc.version >= 1 ? doc.version : 1;
                const { name, description } = sanitizePackMeta({ name: doc.name, description: doc.description || '' });
                const items = sanitizeItemsStrict(Array.isArray(doc.items) ? doc.items : []);
                exportList.push({ id, version, name, description, items });
            }

            const fileText = [
                '/**',
                ' * api/pack-defaults.js',
                ' *',
                ' * 系統內建預設內容包清單（由預設包後台匯出）',
                ' * 伺服器啟動時由 api/packs.js 的 syncSystemPacks() 自動同步至 data/packs.db；',
                ' * 當資料庫尚無該 id 或資料庫中的 version 小於此設定檔時，將以設定檔覆寫。',
                ' */',
                `const DEFAULT_PACKS = ${JSON.stringify(exportList, null, 2)};`,
                '',
                'module.exports = DEFAULT_PACKS;',
                ''
            ].join('\n');

            res.writeHead(200, {
                'Content-Type': 'text/plain; charset=utf-8',
                'Cache-Control': 'no-store'
            });
            return res.end(fileText);
        }

        // ------------------------------------------
        // 以下為含動態 :id 參數之路由
        // ------------------------------------------

        // 9. POST /api/packs/:id/share（登入：開關公開分享或重新產生分享碼）
        const shareMatch = pathname.match(/^\/api\/packs\/([A-Za-z0-9_-]{3,40})\/share$/);
        if (shareMatch && req.method === 'POST') {
            const packId = shareMatch[1];
            if (RESERVED_SEGMENTS.has(packId)) {
                return sendJson(res, 404, { ok: false, error: '找不到該內容包 API 端點' });
            }

            const user = await requireLogin(req, res);
            if (!user) return;

            const body = await readJsonBody(req, SMALL_BODY_BYTES);
            const pack = await packsDb.findOne({ type: 'pack', id: packId });
            if (!pack) {
                return sendJson(res, 404, { ok: false, error: '找不到指定的內容包' });
            }
            if (pack.system) {
                return sendJson(res, 403, { ok: false, error: '系統預設包不支援個人分享碼設定' });
            }
            if (pack.owner !== user) {
                return sendJson(res, 404, { ok: false, error: '找不到指定的內容包' });
            }

            const regenerate = body.regenerate === true;
            let wantPublic;
            if (typeof body.public === 'boolean') {
                wantPublic = body.public;
            } else if (regenerate && pack.visibility === 'public') {
                wantPublic = true;
            } else {
                return sendJson(res, 400, { ok: false, error: '請提供布林值參數 public（true 或 false）' });
            }

            const now = new Date().toISOString();

            if (!wantPublic) {
                // 改回 private：以 $unset 移除 shareCode，舊連結立即失效且不佔用 sparse unique 索引
                await packsDb.update(
                    { type: 'pack', id: pack.id, owner: user },
                    { $set: { visibility: 'private', updatedAt: now }, $unset: { shareCode: true } }
                );
                return sendJson(res, 200, { ok: true, visibility: 'private', shareCode: null });
            }

            // 開啟公開（或要求重新產生分享碼）
            let shareCode = pack.shareCode && !regenerate ? pack.shareCode : '';
            if (shareCode) {
                await packsDb.update(
                    { type: 'pack', id: pack.id, owner: user },
                    { $set: { visibility: 'public', shareCode, updatedAt: now } }
                );
                return sendJson(res, 200, { ok: true, visibility: 'public', shareCode });
            }

            // 產生 24 字元不可猜隨機碼，遇極低機率碰撞則自動重試
            for (let attempt = 0; attempt < 3; attempt++) {
                const candidate = generateShareCode();
                try {
                    await packsDb.update(
                        { type: 'pack', id: pack.id, owner: user },
                        { $set: { visibility: 'public', shareCode: candidate, updatedAt: now } }
                    );
                    shareCode = candidate;
                    break;
                } catch (err) {
                    if (!isUniqueConstraintError(err) || attempt === 2) throw err;
                }
            }

            return sendJson(res, 200, { ok: true, visibility: 'public', shareCode });
        }

        // 10. GET /api/packs/:id/export（登入：匯出自己的包或已開啟的系統預設包）
        const exportMatch = pathname.match(/^\/api\/packs\/([A-Za-z0-9_-]{3,40})\/export$/);
        if (exportMatch && req.method === 'GET') {
            const packId = exportMatch[1];
            if (RESERVED_SEGMENTS.has(packId)) {
                return sendJson(res, 404, { ok: false, error: '找不到該內容包 API 端點' });
            }

            const user = await requireLogin(req, res);
            if (!user) return;

            const pack = await packsDb.findOne({ type: 'pack', id: packId });
            if (!pack) {
                return sendJson(res, 404, { ok: false, error: '找不到指定的內容包' });
            }

            if (pack.system) {
                const prefsDoc = await packsDb.findOne({ type: 'prefs', owner: user });
                const enabled = Array.isArray(prefsDoc && prefsDoc.enabledSystem)
                    && prefsDoc.enabledSystem.includes(pack.id);
                if (!enabled) {
                    return sendJson(res, 403, { ok: false, error: '請先啟用此系統預設包後再匯出' });
                }
            } else if (pack.owner !== user) {
                return sendJson(res, 404, { ok: false, error: '找不到指定的內容包' });
            }

            return sendJson(res, 200, {
                format: EXPORT_FORMAT,
                version: EXPORT_VERSION,
                pack: {
                    name: pack.name,
                    description: pack.description || '',
                    items: Array.isArray(pack.items) ? pack.items : []
                }
            });
        }

        // 11. DELETE /api/packs/:id（登入：刪除自己的內容包）
        const deleteMatch = pathname.match(/^\/api\/packs\/([A-Za-z0-9_-]{3,40})$/);
        if (deleteMatch && req.method === 'DELETE') {
            const packId = deleteMatch[1];
            if (RESERVED_SEGMENTS.has(packId)) {
                return sendJson(res, 404, { ok: false, error: '找不到該內容包 API 端點' });
            }

            const user = await requireLogin(req, res);
            if (!user) return;

            const pack = await packsDb.findOne({ type: 'pack', id: packId });
            if (!pack) {
                return sendJson(res, 404, { ok: false, error: '找不到指定的內容包' });
            }
            if (pack.system) {
                return sendJson(res, 403, { ok: false, error: '系統預設包不可刪除' });
            }
            if (pack.owner !== user) {
                return sendJson(res, 404, { ok: false, error: '找不到指定的內容包' });
            }

            await packsDb.remove({ type: 'pack', id: pack.id, owner: user }, {});
            return sendJson(res, 200, { ok: true, id: pack.id });
        }

        return sendJson(res, 404, { ok: false, error: '找不到該內容包 API 端點' });
    } catch (err) {
        if (err instanceof UnsafeUrlError) {
            return sendJson(res, 403, { ok: false, error: err.message });
        }
        if (err instanceof ValidationError) {
            if (err.tooLarge) {
                res.setHeader('Connection', 'close');
                res.on('finish', () => req.destroy());
            }
            return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
        }
        console.error('[Packs API Error]:', err);
        return sendJson(res, 500, { ok: false, error: '內容包服務內部錯誤' });
    }
}

module.exports = {
    handlePacksRoute,
    syncSystemPacks,
    deleteUserPacks
};
