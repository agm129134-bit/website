/**
 * 【檔案總說明】api/subscriptions.js —— 階段 2 訂閱資料夾、排程與站內通知（「新書到館」）API
 *
 * 掛載路由：
 *   - /api/subscriptions            GET 取得資料夾與訂閱清單、排程狀態、冷卻時間
 *   - /api/subscriptions/folders    POST 新增／修改／排序資料夾
 *   - /api/subscriptions/folders/:id DELETE 刪除資料夾（底下訂閱移回未分類）
 *   - /api/subscriptions/items      POST 新增／修改訂閱項目（網址必經 SSRF 形狀檢查）
 *   - /api/subscriptions/items/:id  DELETE 刪除單筆訂閱
 *   - /api/subscriptions/check      POST 手動立即檢查更新（單筆冷卻 30 秒／全帳號冷卻 5 分鐘）
 *   - /api/subscriptions/restore    POST 完整帳號備份還原用
 *   - /api/notifications            GET 取得「新書到館」時間軸（每人上限 100 筆，支援類型篩選）
 *   - /api/notifications/unread-count GET 輕量未讀數（通知鈴鐺輪詢用）
 *   - /api/notifications/read       POST 單筆或全部標為已讀（可選類型）
 *   - /api/notifications/:id        DELETE 刪除單筆通知
 *
 * 權限：全部路由僅限已登入帳號（X-WL-Token 驗證），訪客或未登入一律回 401。
 * 排程：由環境變數 ENABLE_SCHEDULER=true 控制（預設關閉），啟用後每 15 分鐘掃描到期項目。
 */
const crypto = require('crypto');
const { URL } = require('url');
const { subscriptionsDb, notificationsDb } = require('./db');
const { getSessionUser } = require('./auth');
const { assertUrlShape, readJsonBody, UnsafeUrlError } = require('./safe-fetch');
const { checkSubscription, cleanText } = require('./subscriptions-checker');
const { sendArrivalPush } = require('./push');

// 資料夾不限數量（2026-12-12 使用者要求）；1000 只是防止異常請求塞爆資料庫的保護上限
const MAX_FOLDERS = 1000;
const MAX_SUBSCRIPTIONS = 100;
const MAX_NOTIFICATIONS = 100;
const MIN_INTERVAL_MIN = 60;
const MAX_INTERVAL_MIN = 10080;
const DEFAULT_INTERVAL_MIN = 360;
const MANUAL_CHECK_ALL_COOLDOWN_MS = 5 * 60 * 1000;
const MANUAL_CHECK_ONE_COOLDOWN_MS = 30 * 1000;
const SCHEDULER_TICK_MS = 15 * 60 * 1000;

const VALID_TYPES = new Set(['website', 'anime', 'manga', 'novel']);
const VALID_SOURCES = new Set(['rss', 'web', 'bangumi', 'kazumi', 'baozimh', 'copymanga', 'syosetu', 'kakuyomu']);
const VALID_ICONS = new Set([
    'bi-folder2', 'bi-bookmark-star', 'bi-rss', 'bi-globe2', 'bi-tv',
    'bi-book', 'bi-journal-text', 'bi-stars', 'bi-heart', 'bi-lightning',
    'bi-collection-play', 'bi-bell'
]);

// 單筆手動檢查冷卻紀錄：`${user}:${itemId}` -> timestamp
const itemCheckCooldown = new Map();

function sendJson(res, statusCode, payload) {
    res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-cache, no-store, must-revalidate'
    });
    res.end(JSON.stringify(payload));
}

function makeId(prefix) {
    return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function isSchedulerEnabled() {
    return String(process.env.ENABLE_SCHEDULER || '').trim().toLowerCase() === 'true';
}

async function requireLogin(req, res) {
    const user = await getSessionUser(req);
    if (!user) {
        sendJson(res, 401, { ok: false, code: 'UNAUTHORIZED', error: '請先登入帳號後再使用訂閱與通知功能' });
        return null;
    }
    return user;
}

async function getSubDoc(user) {
    const doc = await subscriptionsDb.findOne({ user });
    if (doc) {
        return {
            user,
            folders: Array.isArray(doc.folders) ? doc.folders : [],
            items: Array.isArray(doc.items) ? doc.items : [],
            lastManualCheckAt: doc.lastManualCheckAt || null,
            updatedAt: doc.updatedAt || null
        };
    }
    return { user, folders: [], items: [], lastManualCheckAt: null, updatedAt: null };
}

async function saveSubDoc(doc) {
    const now = new Date().toISOString();
    const payload = {
        user: doc.user,
        folders: doc.folders,
        items: doc.items,
        lastManualCheckAt: doc.lastManualCheckAt || null,
        updatedAt: now
    };
    await subscriptionsDb.update({ user: doc.user }, { $set: payload }, { upsert: true });
    return payload;
}

async function getNotifDoc(user) {
    const doc = await notificationsDb.findOne({ user });
    if (doc && Array.isArray(doc.items)) {
        return { user, items: doc.items, updatedAt: doc.updatedAt || null };
    }
    return { user, items: [], updatedAt: null };
}

async function saveNotifDoc(doc) {
    const now = new Date().toISOString();
    // 確保最新在前且不超過 100 筆
    const trimmed = (Array.isArray(doc.items) ? doc.items : []).slice(0, MAX_NOTIFICATIONS);
    const payload = { user: doc.user, items: trimmed, updatedAt: now };
    await notificationsDb.update({ user: doc.user }, { $set: payload }, { upsert: true });
    return payload;
}

function countUnread(items) {
    let n = 0;
    for (const it of items) {
        if (!it.read) n++;
    }
    return n;
}

/**
 * 將新偵測到的更新寫入使用者的站內通知（依 subId + itemKey 去重，總數上限 100 筆）
 */
async function appendNotifications(user, subItem, newEntries, collector = null) {
    if (!Array.isArray(newEntries) || !newEntries.length) return 0;
    const notifDoc = await getNotifDoc(user);
    const existingKeys = new Set(notifDoc.items.map((n) => `${n.subId}::${n.itemKey}`));
    const now = new Date().toISOString();
    const toPrepend = [];

    for (const entry of newEntries) {
        const key = String(entry.itemKey || '').trim();
        if (!key) continue;
        const dedup = `${subItem.id}::${key}`;
        if (existingKeys.has(dedup)) continue;
        existingKeys.add(dedup);
        toPrepend.push({
            id: makeId('ntf'),
            subId: subItem.id,
            folderId: subItem.folderId || '',
            type: subItem.type,
            title: cleanText(entry.title || subItem.title || '新內容', 120),
            subtitle: cleanText(entry.subtitle || '有新更新', 180),
            url: String(entry.url || subItem.url || '').slice(0, 1000),
            source: entry.source || subItem.source || 'web',
            sourceName: cleanText(entry.sourceName || '', 60),
            itemKey: key.slice(0, 300),
            read: false,
            createdAt: now
        });
    }

    if (!toPrepend.length) return 0;
    notifDoc.items = [...toPrepend, ...notifDoc.items].slice(0, MAX_NOTIFICATIONS);
    await saveNotifDoc(notifDoc);
    if (Array.isArray(collector)) collector.push(...toPrepend);
    return toPrepend.length;
}

function normalizeInterval(val) {
    const n = Number(val);
    if (!Number.isFinite(n)) return DEFAULT_INTERVAL_MIN;
    return Math.min(MAX_INTERVAL_MIN, Math.max(MIN_INTERVAL_MIN, Math.round(n)));
}

function defaultSourceForType(type, url) {
    if (type === 'anime') {
        if (/(?:bgm\.tv|bangumi\.tv|chii\.in)\/subject\/\d+/i.test(url || '')) return 'bangumi';
        return 'kazumi';
    }
    if (type === 'manga') return 'baozimh';
    if (type === 'novel') return 'syosetu';
    return 'web';
}

function sanitizeSubInput(body, existing = null, validFolderIds = new Set()) {
    const type = VALID_TYPES.has(body.type) ? body.type : (existing ? existing.type : 'website');
    const title = cleanText(body.title != null ? body.title : (existing ? existing.title : ''), 120);
    const rawUrl = body.url != null ? String(body.url).trim() : (existing ? existing.url : '');
    const rawFeedUrl = body.feedUrl != null ? String(body.feedUrl).trim() : (existing ? existing.feedUrl : '');
    const sourceId = cleanText(body.sourceId != null ? body.sourceId : (existing ? existing.sourceId : ''), 120);
    const ruleName = cleanText(body.ruleName != null ? body.ruleName : (existing ? existing.ruleName : ''), 60);

    // 驗證網址：website 與 kazumi 必須有合法公網網址；若其他類型有填網址也要檢查
    let cleanUrl = '';
    if (rawUrl) {
        cleanUrl = assertUrlShape(rawUrl).toString();
    } else if (type === 'website') {
        throw new Error('網站訂閱必須提供 http 或 https 網址');
    } else if (type === 'anime' && !sourceId) {
        throw new Error('動畫訂閱請提供 Bangumi 條目 ID 或詳情頁網址');
    }

    let cleanFeedUrl = '';
    if (rawFeedUrl) {
        cleanFeedUrl = assertUrlShape(rawFeedUrl).toString();
    }

    if (type === 'manga' && !sourceId) {
        throw new Error('漫畫訂閱必須提供作品 ID');
    }
    if (type === 'novel' && !sourceId) {
        throw new Error('小說訂閱必須提供作品 ID');
    }

    const rawSource = body.source != null ? String(body.source).trim() : (existing ? existing.source : '');
    const source = VALID_SOURCES.has(rawSource) ? rawSource : defaultSourceForType(type, cleanUrl);
    const folderIdRaw = body.folderId != null ? String(body.folderId).trim() : (existing ? existing.folderId : '');
    const folderId = folderIdRaw && validFolderIds.has(folderIdRaw) ? folderIdRaw : '';
    const checkIntervalMin = normalizeInterval(
        body.checkIntervalMin != null ? body.checkIntervalMin : (existing ? existing.checkIntervalMin : DEFAULT_INTERVAL_MIN)
    );
    const enabled = body.enabled != null ? Boolean(body.enabled) : (existing ? Boolean(existing.enabled) : true);

    // 編輯時若換了追蹤目標（類型、網址、來源或作品 ID），舊的基線與 Feed 網址都不再適用：
    // 清掉後下次檢查重新建立基線，避免拿舊作品的最新項目去比、一次跳出好幾筆錯誤通知。
    const targetChanged = Boolean(existing) && (
        existing.type !== type || (existing.url || '') !== cleanUrl || (existing.sourceId || '') !== sourceId
        || (type !== 'website' && (existing.source || '') !== source)
    );
    const keepState = Boolean(existing) && !targetChanged;
    const keptFeedUrl = rawFeedUrl && body.feedUrl == null && targetChanged ? '' : cleanFeedUrl;

    const finalTitle = title || (cleanUrl ? (() => { try { return new URL(cleanUrl).hostname; } catch { return '未命名訂閱'; } })() : (sourceId || '未命名訂閱'));
    const now = new Date().toISOString();

    return {
        id: existing ? existing.id : makeId('sub'),
        folderId,
        type,
        title: finalTitle,
        url: cleanUrl,
        feedUrl: keptFeedUrl,
        source,
        sourceId,
        ruleName,
        checkIntervalMin,
        enabled,
        lastCheckedAt: existing ? existing.lastCheckedAt : null,
        nextCheckAt: keepState ? existing.nextCheckAt : now,
        lastItemKey: keepState ? existing.lastItemKey : '',
        lastItemTitle: keepState ? existing.lastItemTitle : '',
        lastEtag: keepState ? existing.lastEtag : '',
        lastModified: keepState ? existing.lastModified : '',
        lastContentHash: keepState ? existing.lastContentHash : '',
        lastError: keepState ? existing.lastError : '',
        createdAt: existing ? existing.createdAt : now,
        updatedAt: now
    };
}

// 檢查結果會寫回的欄位（其餘欄位以資料庫裡的最新值為準）
const CHECK_STATE_KEYS = [
    'source', 'feedUrl', 'sourceId', 'title', 'lastCheckedAt', 'nextCheckAt', 'lastItemKey', 'lastItemTitle',
    'lastEtag', 'lastModified', 'lastContentHash', 'lastError', 'updatedAt'
];

/**
 * 檢查可能要跑好幾秒甚至幾分鐘：存檔時重新讀取最新文件，只把檢查結果寫回「檢查期間沒被使用者改過」的項目，
 * 避免覆蓋同一時間的新增、編輯、刪除或資料夾變更。
 * @param {Array<{ item: object, prevUpdatedAt: string }>} checked 檢查過的項目與檢查前的 updatedAt
 */
async function saveCheckResults(user, checked) {
    const fresh = await getSubDoc(user);
    for (const { item, prevUpdatedAt } of checked) {
        const target = fresh.items.find((it) => it.id === item.id);
        if (!target || target.updatedAt !== prevUpdatedAt) continue;
        for (const k of CHECK_STATE_KEYS) {
            if (k in item) target[k] = item[k];
        }
    }
    return saveSubDoc(fresh);
}

/**
 * 對單筆訂閱執行檢查並更新其狀態與通知
 */
async function runSingleCheck(user, subDoc, subItem, collector = null) {
    const result = await checkSubscription(subItem);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const nextIso = new Date(nowMs + normalizeInterval(subItem.checkIntervalMin) * 60 * 1000).toISOString();

    Object.assign(subItem, result.updatedState || {}, {
        lastCheckedAt: nowIso,
        nextCheckAt: nextIso,
        updatedAt: nowIso
    });

    let added = 0;
    if (result.ok && Array.isArray(result.newEntries) && result.newEntries.length) {
        added = await appendNotifications(user, subItem, result.newEntries, collector);
    }
    return {
        ok: result.ok,
        blocked: Boolean(result.blocked),
        added,
        error: result.error || ''
    };
}

// ==========================================
// 背景排程器（由 ENABLE_SCHEDULER=true 控制）
// ==========================================
let schedulerTimer = null;
let schedulerRunning = false;

async function runScheduledScan() {
    if (schedulerRunning) return;
    schedulerRunning = true;
    try {
        const docs = await subscriptionsDb.find({});
        const nowMs = Date.now();
        for (const rawDoc of docs) {
            if (!rawDoc || !rawDoc.user || !Array.isArray(rawDoc.items) || !rawDoc.items.length) continue;
            const checked = [];
            const added = []; // 這一輪新增的站內通知，掃完後合併成一則推播（階段 4 Q3、Q4）
            for (const item of rawDoc.items) {
                if (!item.enabled) continue;
                const dueMs = item.nextCheckAt ? Date.parse(item.nextCheckAt) : 0;
                if (Number.isFinite(dueMs) && dueMs > nowMs) continue;
                const prevUpdatedAt = item.updatedAt;
                try {
                    await runSingleCheck(rawDoc.user, rawDoc, item, added);
                } catch (e) {
                    item.lastError = cleanText(e.message || '排程檢查異常', 160);
                    item.lastCheckedAt = new Date().toISOString();
                    item.nextCheckAt = new Date(Date.now() + normalizeInterval(item.checkIntervalMin) * 60 * 1000).toISOString();
                }
                checked.push({ item, prevUpdatedAt });
            }
            if (checked.length) {
                await saveCheckResults(rawDoc.user, checked);
            }
            if (added.length) {
                // 推播失敗不影響站內通知（已經寫入）
                await sendArrivalPush(rawDoc.user, added).catch((e) => console.warn('[推播] 送出新書到館失敗：', e.message));
            }
        }
    } catch (err) {
        console.error('[Subscription Scheduler Error]:', err.message);
    } finally {
        schedulerRunning = false;
    }
}

function startSubscriptionScheduler() {
    if (!isSchedulerEnabled()) {
        console.log('ℹ️  [訂閱排程] ENABLE_SCHEDULER 未開啟（預設關閉），僅使用手動立即檢查。');
        return false;
    }
    if (schedulerTimer) return true;
    schedulerTimer = setInterval(runScheduledScan, SCHEDULER_TICK_MS);
    if (typeof schedulerTimer.unref === 'function') schedulerTimer.unref();
    console.log('⏰ [訂閱排程] 已啟用背景定時檢查（每 15 分鐘掃描一次到期訂閱）。');
    return true;
}

// ==========================================
// HTTP 路由處理主函式
// ==========================================
async function handleSubscriptionsRoute(req, res) {
    const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = parsedUrl.pathname;

    try {
        const user = await requireLogin(req, res);
        if (!user) return;

        // 1. GET /api/subscriptions
        if (pathname === '/api/subscriptions' && req.method === 'GET') {
            const doc = await getSubDoc(user);
            const lastMs = doc.lastManualCheckAt ? Date.parse(doc.lastManualCheckAt) : 0;
            const remainMs = lastMs ? Math.max(0, MANUAL_CHECK_ALL_COOLDOWN_MS - (Date.now() - lastMs)) : 0;
            return sendJson(res, 200, {
                ok: true,
                folders: doc.folders,
                items: doc.items,
                schedulerEnabled: isSchedulerEnabled(),
                lastManualCheckAt: doc.lastManualCheckAt,
                cooldownRemainSec: Math.ceil(remainMs / 1000)
            });
        }

        // 2. POST /api/subscriptions/folders（新增、編輯、排序）
        if (pathname === '/api/subscriptions/folders' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const doc = await getSubDoc(user);

            // 批次重新排序：{ reorder: ['fld_1', 'fld_2'] }
            if (Array.isArray(body.reorder)) {
                const rank = new Map(body.reorder.map((id, idx) => [String(id), idx]));
                doc.folders.sort((a, b) => (rank.has(a.id) ? rank.get(a.id) : 999) - (rank.has(b.id) ? rank.get(b.id) : 999));
                doc.folders.forEach((f, idx) => { f.order = idx; });
                const saved = await saveSubDoc(doc);
                return sendJson(res, 200, { ok: true, folders: saved.folders });
            }

            const name = cleanText(body.name || '', 40);
            if (!name) return sendJson(res, 400, { ok: false, error: '資料夾名稱不可為空（限 1～40 字）' });
            const icon = VALID_ICONS.has(body.icon) ? body.icon : 'bi-folder2';

            if (body.id) {
                const target = doc.folders.find((f) => f.id === body.id);
                if (!target) return sendJson(res, 404, { ok: false, error: '找不到指定的資料夾' });
                target.name = name;
                target.icon = icon;
                const saved = await saveSubDoc(doc);
                return sendJson(res, 200, { ok: true, folder: target, folders: saved.folders });
            }

            if (doc.folders.length >= MAX_FOLDERS) {
                return sendJson(res, 400, { ok: false, error: `資料夾數量已達上限（最多 ${MAX_FOLDERS} 個）` });
            }
            const folder = {
                id: makeId('fld'),
                name,
                icon,
                order: doc.folders.length,
                createdAt: new Date().toISOString()
            };
            doc.folders.push(folder);
            const saved = await saveSubDoc(doc);
            return sendJson(res, 200, { ok: true, folder, folders: saved.folders });
        }

        // 3. DELETE /api/subscriptions/folders/:id
        const delFolderMatch = pathname.match(/^\/api\/subscriptions\/folders\/([A-Za-z0-9_-]{3,40})$/);
        if (delFolderMatch && req.method === 'DELETE') {
            const folderId = delFolderMatch[1];
            const doc = await getSubDoc(user);
            const before = doc.folders.length;
            doc.folders = doc.folders.filter((f) => f.id !== folderId);
            if (doc.folders.length === before) {
                return sendJson(res, 404, { ok: false, error: '找不到指定的資料夾' });
            }
            // 將該資料夾底下的訂閱移回未分類
            doc.items.forEach((it) => { if (it.folderId === folderId) it.folderId = ''; });
            const saved = await saveSubDoc(doc);
            return sendJson(res, 200, { ok: true, folders: saved.folders, items: saved.items });
        }

        // 4. POST /api/subscriptions/items（新增或更新訂閱）
        if (pathname === '/api/subscriptions/items' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const doc = await getSubDoc(user);
            const folderIds = new Set(doc.folders.map((f) => f.id));

            const existing = body.id ? doc.items.find((it) => it.id === body.id) : null;
            if (body.id && !existing) {
                return sendJson(res, 404, { ok: false, error: '找不到指定的訂閱項目' });
            }
            if (!existing && doc.items.length >= MAX_SUBSCRIPTIONS) {
                return sendJson(res, 400, { ok: false, error: `訂閱數量已達上限（最多 ${MAX_SUBSCRIPTIONS} 筆）` });
            }

            let sanitized;
            try {
                sanitized = sanitizeSubInput(body, existing, folderIds);
            } catch (err) {
                const blocked = err instanceof UnsafeUrlError;
                return sendJson(res, blocked ? 403 : 400, { ok: false, error: err.message });
            }

            if (existing) {
                Object.assign(existing, sanitized);
            } else {
                doc.items.unshift(sanitized);
            }

            const saved = await saveSubDoc(doc);
            return sendJson(res, 200, { ok: true, item: sanitized, items: saved.items });
        }

        // 5. DELETE /api/subscriptions/items/:id
        const delItemMatch = pathname.match(/^\/api\/subscriptions\/items\/([A-Za-z0-9_-]{3,40})$/);
        if (delItemMatch && req.method === 'DELETE') {
            const itemId = delItemMatch[1];
            const doc = await getSubDoc(user);
            const before = doc.items.length;
            doc.items = doc.items.filter((it) => it.id !== itemId);
            if (doc.items.length === before) {
                return sendJson(res, 404, { ok: false, error: '找不到指定的訂閱項目' });
            }
            const saved = await saveSubDoc(doc);
            return sendJson(res, 200, { ok: true, items: saved.items });
        }

        // 6. POST /api/subscriptions/check（手動立即檢查更新）
        if (pathname === '/api/subscriptions/check' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const doc = await getSubDoc(user);

            // 單筆檢查
            if (body && body.itemId) {
                const target = doc.items.find((it) => it.id === body.itemId);
                if (!target) return sendJson(res, 404, { ok: false, error: '找不到指定的訂閱項目' });
                const coolKey = `${user}:${target.id}`;
                const lastOne = itemCheckCooldown.get(coolKey) || 0;
                const remainOne = MANUAL_CHECK_ONE_COOLDOWN_MS - (Date.now() - lastOne);
                if (remainOne > 0) {
                    return sendJson(res, 429, {
                        ok: false,
                        error: `此訂閱剛檢查過，請 ${Math.ceil(remainOne / 1000)} 秒後再試`,
                        cooldownRemainSec: Math.ceil(remainOne / 1000)
                    });
                }
                itemCheckCooldown.set(coolKey, Date.now());
                const prevUpdatedAt = target.updatedAt;
                const r = await runSingleCheck(user, doc, target);
                await saveCheckResults(user, [{ item: target, prevUpdatedAt }]);
                const notifDoc = await getNotifDoc(user);
                if (r.blocked) {
                    return sendJson(res, 403, { ok: false, error: r.error, item: target });
                }
                return sendJson(res, 200, {
                    ok: true,
                    checked: 1,
                    newCount: r.added,
                    errors: r.ok ? [] : [{ id: target.id, title: target.title, error: r.error }],
                    item: target,
                    unreadCount: countUnread(notifDoc.items)
                });
            }

            // 全帳號檢查（冷卻 5 分鐘）
            const lastAllMs = doc.lastManualCheckAt ? Date.parse(doc.lastManualCheckAt) : 0;
            const remainAll = lastAllMs ? MANUAL_CHECK_ALL_COOLDOWN_MS - (Date.now() - lastAllMs) : 0;
            if (remainAll > 0) {
                const sec = Math.ceil(remainAll / 1000);
                return sendJson(res, 429, {
                    ok: false,
                    error: `手動檢查冷卻中，請 ${sec} 秒後再試`,
                    cooldownRemainSec: sec
                });
            }

            const targets = doc.items.filter((it) => it.enabled);
            // 先把冷卻時間存起來，避免同時送出兩次「全部檢查」都通過冷卻判斷
            doc.lastManualCheckAt = new Date().toISOString();
            await saveSubDoc(doc);
            let newCount = 0;
            const errors = [];
            const checkedList = [];

            for (const item of targets) {
                const prevUpdatedAt = item.updatedAt;
                const r = await runSingleCheck(user, doc, item);
                checkedList.push({ item, prevUpdatedAt });
                newCount += r.added;
                if (!r.ok) errors.push({ id: item.id, title: item.title, error: r.error });
            }

            const savedAll = await saveCheckResults(user, checkedList);
            const notifDoc = await getNotifDoc(user);
            return sendJson(res, 200, {
                ok: true,
                checked: checkedList.length,
                newCount,
                errors,
                items: savedAll.items,
                unreadCount: countUnread(notifDoc.items),
                cooldownRemainSec: Math.ceil(MANUAL_CHECK_ALL_COOLDOWN_MS / 1000)
            });
        }

        // 7. POST /api/subscriptions/restore（完整帳號備份還原）
        if (pathname === '/api/subscriptions/restore' && req.method === 'POST') {
            const body = await readJsonBody(req, 512 * 1024);
            const rawFolders = Array.isArray(body.folders) ? body.folders.slice(0, MAX_FOLDERS) : [];
            const rawItems = Array.isArray(body.items) ? body.items.slice(0, MAX_SUBSCRIPTIONS) : [];

            const cleanFolders = [];
            const folderIds = new Set();
            rawFolders.forEach((f, idx) => {
                if (!f || typeof f !== 'object') return;
                const name = cleanText(f.name || '', 40);
                if (!name) return;
                const id = (typeof f.id === 'string' && /^[A-Za-z0-9_-]{3,40}$/.test(f.id) && !folderIds.has(f.id))
                    ? f.id : makeId('fld');
                folderIds.add(id);
                cleanFolders.push({
                    id,
                    name,
                    icon: VALID_ICONS.has(f.icon) ? f.icon : 'bi-folder2',
                    order: idx,
                    createdAt: typeof f.createdAt === 'string' ? f.createdAt : new Date().toISOString()
                });
            });

            const cleanItems = [];
            for (const raw of rawItems) {
                if (!raw || typeof raw !== 'object') continue;
                try {
                    const it = sanitizeSubInput(raw, null, folderIds);
                    if (typeof raw.lastItemKey === 'string') it.lastItemKey = raw.lastItemKey.slice(0, 300);
                    if (typeof raw.lastItemTitle === 'string') it.lastItemTitle = cleanText(raw.lastItemTitle, 180);
                    cleanItems.push(it);
                } catch (e) {
                    // 不合法或內網項目略過
                }
            }

            const saved = await saveSubDoc({
                user,
                folders: cleanFolders,
                items: cleanItems,
                lastManualCheckAt: null
            });
            return sendJson(res, 200, { ok: true, folders: saved.folders, items: saved.items });
        }

        // 8. GET /api/notifications/unread-count
        if (pathname === '/api/notifications/unread-count' && req.method === 'GET') {
            const notifDoc = await getNotifDoc(user);
            return sendJson(res, 200, { ok: true, unreadCount: countUnread(notifDoc.items) });
        }

        // 9. GET /api/notifications
        if (pathname === '/api/notifications' && req.method === 'GET') {
            const notifDoc = await getNotifDoc(user);
            const typeFilter = parsedUrl.searchParams.get('type') || 'all';
            const unreadOnly = parsedUrl.searchParams.get('unreadOnly') === '1';
            const limitRaw = Number(parsedUrl.searchParams.get('limit') || MAX_NOTIFICATIONS);
            const limit = Math.min(MAX_NOTIFICATIONS, Math.max(1, Number.isFinite(limitRaw) ? Math.round(limitRaw) : MAX_NOTIFICATIONS));

            let list = notifDoc.items;
            if (VALID_TYPES.has(typeFilter)) {
                list = list.filter((it) => it.type === typeFilter);
            }
            if (unreadOnly) {
                list = list.filter((it) => !it.read);
            }
            return sendJson(res, 200, {
                ok: true,
                items: list.slice(0, limit),
                unreadCount: countUnread(notifDoc.items),
                total: notifDoc.items.length
            });
        }

        // 10. POST /api/notifications/read
        if (pathname === '/api/notifications/read' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const notifDoc = await getNotifDoc(user);
            let changed = false;

            if (body && body.all) {
                const typeFilter = VALID_TYPES.has(body.type) ? body.type : null;
                for (const it of notifDoc.items) {
                    if (!it.read && (!typeFilter || it.type === typeFilter)) {
                        it.read = true;
                        changed = true;
                    }
                }
            } else if (body && body.id) {
                const target = notifDoc.items.find((it) => it.id === body.id);
                if (target && !target.read) {
                    target.read = true;
                    changed = true;
                }
            } else {
                return sendJson(res, 400, { ok: false, error: '請指定通知 id 或傳入 all: true' });
            }

            if (changed) await saveNotifDoc(notifDoc);
            return sendJson(res, 200, { ok: true, unreadCount: countUnread(notifDoc.items) });
        }

        // 11. DELETE /api/notifications/:id
        const delNotifMatch = pathname.match(/^\/api\/notifications\/([A-Za-z0-9_-]{3,40})$/);
        if (delNotifMatch && req.method === 'DELETE') {
            const ntfId = delNotifMatch[1];
            const notifDoc = await getNotifDoc(user);
            notifDoc.items = notifDoc.items.filter((it) => it.id !== ntfId);
            await saveNotifDoc(notifDoc);
            return sendJson(res, 200, { ok: true, unreadCount: countUnread(notifDoc.items) });
        }

        return sendJson(res, 404, { ok: false, error: '找不到該訂閱或通知 API 端點' });
    } catch (err) {
        if (err instanceof UnsafeUrlError) {
            return sendJson(res, 403, { ok: false, error: err.message });
        }
        if (/JSON 格式錯誤|請求內容過大/.test(err.message || '')) {
            return sendJson(res, 400, { ok: false, error: err.message });
        }
        console.error('[Subscriptions API Error]:', err);
        return sendJson(res, 500, { ok: false, error: '訂閱服務內部錯誤' });
    }
}

module.exports = {
    handleSubscriptionsRoute,
    startSubscriptionScheduler,
    appendNotifications
};
