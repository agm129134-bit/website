// 【總說明】api/push.js：階段 4 Web Push 後端（路由前綴 /api/push）。
// 流程：瀏覽器在使用者按下「開啟推播」後向推播服務訂閱 → 把訂閱（endpoint＋金鑰）交給本站存起來；
// 背景排程（api/subscriptions.js）找到新書到館時呼叫 sendArrivalPush → 加密後 POST 到每台裝置的 endpoint。
// 規格：docs/phase4-spec.md。
//  - 只限登入帳號；每人最多 10 台裝置；endpoint 必須在白名單內（api/push-endpoints.js）。
//  - VAPID 金鑰：環境變數 VAPID_PUBLIC_KEY／VAPID_PRIVATE_KEY 優先；沒設就第一次啟動時產生並存 data/vapid.json。
//  - 推播服務回 404／410（裝置已取消訂閱）就刪除該裝置；連續失敗 5 次也刪除。
//  - 推播訂閱綁定裝置，不放進完整帳號備份；刪帳號時一併刪除（deleteUserPush）。
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pushDb } = require('./db');
const { getSessionUser } = require('./auth');
const { safeFetchText, readJsonBody } = require('./safe-fetch');
const { isAllowedEndpoint } = require('./push-endpoints');
const {
    encryptPayload, generateVapidKeys, isValidVapidKeyPair, buildVapidAuthHeader, b64urlDecode
} = require('./web-push-crypto');

const MAX_DEVICES = 10;
const MAX_FAILS = 5;
const TEST_COOLDOWN_MS = 30 * 1000;
const PUSH_TTL_SEC = 24 * 3600;
const VAPID_FILE = path.join(__dirname, '..', 'data', 'vapid.json');
const DEFAULT_SUBJECT = 'mailto:webmaster@example.com';

const testCooldown = new Map(); // user -> timestamp

function sendJson(res, statusCode, payload) {
    res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache, no-store, must-revalidate' });
    res.end(JSON.stringify(payload));
}

// ==========================================
// VAPID 金鑰
// ==========================================
let vapid = null; // { publicKey, privateKey, subject }，null 代表推播停用

function loadVapid() {
    const subject = String(process.env.VAPID_SUBJECT || '').trim() || DEFAULT_SUBJECT;
    const envPub = String(process.env.VAPID_PUBLIC_KEY || '').trim();
    const envPriv = String(process.env.VAPID_PRIVATE_KEY || '').trim();
    if (envPub || envPriv) {
        if (isValidVapidKeyPair(envPub, envPriv)) {
            vapid = { publicKey: envPub, privateKey: envPriv, subject };
            console.log('🔔 [推播] 使用環境變數的 VAPID 金鑰。');
        } else {
            vapid = null;
            console.warn('⚠️  [推播] VAPID_PUBLIC_KEY／VAPID_PRIVATE_KEY 格式錯誤或不成對，推播已停用。');
        }
        return vapid;
    }
    try {
        if (fs.existsSync(VAPID_FILE)) {
            const saved = JSON.parse(fs.readFileSync(VAPID_FILE, 'utf8'));
            if (isValidVapidKeyPair(saved.publicKey, saved.privateKey)) {
                vapid = { publicKey: saved.publicKey, privateKey: saved.privateKey, subject };
                return vapid;
            }
            console.warn('⚠️  [推播] data/vapid.json 內容無效，重新產生（已登記的裝置需重新開啟推播）。');
        }
        const keys = generateVapidKeys();
        fs.writeFileSync(VAPID_FILE, JSON.stringify({ ...keys, createdAt: new Date().toISOString() }, null, 2), { mode: 0o600 });
        vapid = { ...keys, subject };
        console.log('🔔 [推播] 已產生新的 VAPID 金鑰並存到 data/vapid.json。');
    } catch (e) {
        vapid = null;
        console.warn('⚠️  [推播] 無法讀寫 data/vapid.json，推播已停用：', e.message);
    }
    return vapid;
}

// ==========================================
// 資料存取
// ==========================================
async function getPushDoc(user) {
    const doc = await pushDb.findOne({ user });
    return {
        user,
        hideContent: Boolean(doc && doc.hideContent),
        announcements: doc && typeof doc.announcements === 'boolean' ? doc.announcements : true,
        devices: doc && Array.isArray(doc.devices) ? doc.devices : []
    };
}

async function savePushDoc(doc) {
    const payload = {
        user: doc.user,
        hideContent: Boolean(doc.hideContent),
        announcements: typeof doc.announcements === 'boolean' ? doc.announcements : true,
        devices: doc.devices.slice(0, MAX_DEVICES),
        updatedAt: new Date().toISOString()
    };
    await pushDb.update({ user: doc.user }, { $set: payload }, { upsert: true });
    return payload;
}

async function deleteUserPush(user) {
    await pushDb.remove({ user }, { multi: true });
}

function publicDevice(d) {
    return { id: d.id, label: d.label, createdAt: d.createdAt, lastSuccessAt: d.lastSuccessAt || null };
}

// 驗證瀏覽器送來的 PushSubscription.toJSON()
function parseSubscription(body) {
    const endpoint = String((body && body.endpoint) || '').trim();
    if (!endpoint || endpoint.length > 1000 || !isAllowedEndpoint(endpoint)) return { error: '不支援的推播服務網址' };
    const keys = (body && body.keys) || {};
    const p256dh = String(keys.p256dh || '');
    const auth = String(keys.auth || '');
    if (!/^[A-Za-z0-9_-]{80,100}$/.test(p256dh) || !/^[A-Za-z0-9_-]{20,30}$/.test(auth)) return { error: '推播金鑰格式錯誤' };
    const pub = b64urlDecode(p256dh);
    if (pub.length !== 65 || pub[0] !== 0x04 || b64urlDecode(auth).length !== 16) return { error: '推播金鑰格式錯誤' };
    const label = String((body && body.label) || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 60) || '未命名裝置';
    return { endpoint, keys: { p256dh, auth }, label };
}

// ==========================================
// 送出推播
// ==========================================
/**
 * 對單台裝置送出；回傳 { ok, gone, status, error }。gone=true 代表該訂閱已失效要刪除。
 */
async function sendToDevice(device, payloadObj) {
    if (!vapid) return { ok: false, error: '推播未啟用' };
    if (!isAllowedEndpoint(device.endpoint)) return { ok: false, gone: true, error: '網址不在白名單' };
    try {
        const body = encryptPayload(JSON.stringify(payloadObj), device.keys.p256dh, device.keys.auth);
        const res = await safeFetchText(device.endpoint, {
            method: 'POST',
            body,
            maxRedirects: 0,
            timeoutMs: 10000,
            maxBytes: 64 * 1024,
            headers: {
                'Content-Type': 'application/octet-stream',
                'Content-Encoding': 'aes128gcm',
                'TTL': String(PUSH_TTL_SEC),
                'Urgency': 'normal',
                'Authorization': buildVapidAuthHeader(device.endpoint, vapid),
                'Accept': '*/*',
                'Accept-Encoding': 'identity'
            }
        });
        if (res.status >= 200 && res.status < 300) return { ok: true, status: res.status };
        return { ok: false, gone: res.status === 404 || res.status === 410, status: res.status, error: `推播服務回應 ${res.status}` };
    } catch (e) {
        return { ok: false, error: e.message || '送出失敗' };
    }
}

/**
 * 對某使用者的所有（或指定）裝置送出同一則推播，並依結果更新裝置狀態。
 * @returns {Promise<{sent:number, failed:number, removed:number, total:number}>}
 */
async function sendPushToUser(user, payloadObj, onlyDeviceId = null) {
    const summary = { sent: 0, failed: 0, removed: 0, total: 0 };
    if (!vapid) return summary;
    const doc = await getPushDoc(user);
    const targets = doc.devices.filter((d) => !onlyDeviceId || d.id === onlyDeviceId);
    if (!targets.length) return summary;
    summary.total = targets.length;

    const results = await Promise.all(targets.map((d) => sendToDevice(d, payloadObj)));
    const now = new Date().toISOString();
    // 重新讀一次再寫回，避免送出期間使用者新增／移除裝置被覆蓋
    const fresh = await getPushDoc(user);
    const goneIds = new Set();
    targets.forEach((d, i) => {
        const r = results[i];
        const target = fresh.devices.find((x) => x.id === d.id);
        if (r.ok) {
            summary.sent++;
            if (target) { target.lastSuccessAt = now; target.failCount = 0; }
            return;
        }
        summary.failed++;
        if (!target) return;
        target.failCount = (target.failCount || 0) + 1;
        if (r.gone || target.failCount >= MAX_FAILS) goneIds.add(d.id);
        else console.warn(`[推播] ${user} 的裝置 ${d.id} 送出失敗：${r.error}`);
    });
    summary.removed = goneIds.size;
    fresh.devices = fresh.devices.filter((d) => !goneIds.has(d.id));
    await savePushDoc(fresh);
    return summary;
}

/**
 * 背景排程找到新書到館時呼叫（docs/phase4-spec.md Q3～Q6）：同一輪合併成一則。
 * @param {string} user
 * @param {Array<{id:string,title:string,subtitle:string}>} entries 這一輪新增的站內通知
 */
async function sendArrivalPush(user, entries) {
    if (!vapid || !Array.isArray(entries) || !entries.length) return null;
    const doc = await getPushDoc(user);
    if (!doc.devices.length) return null;
    const n = entries.length;
    let title;
    let body;
    if (doc.hideContent) {
        title = '新書到館';
        body = `有 ${n} 筆新的更新`;
    } else if (n === 1) {
        title = entries[0].title || '新書到館';
        body = entries[0].subtitle || '有新的更新';
    } else {
        title = `新書到館：${n} 筆更新`;
        body = entries.slice(0, 2).map((e) => e.title).filter(Boolean).join('、') + (n > 2 ? ' 等' : '');
    }
    const ntf = n === 1 ? `&ntf=${encodeURIComponent(entries[0].id)}` : '';
    return sendPushToUser(user, {
        title: title.slice(0, 120),
        body: body.slice(0, 200),
        tag: 'wl-arrivals',
        url: `/index.html?push=arrivals${ntf}`
    });
}

/**
 * 伺服器啟動偵測到未推播過的站務公告時呼叫（階段 6 第 35 項）：
 * 推給所有已登記裝置且「站務公告」開關為開啟（預設 true）的使用者；404／410 失效裝置由 sendPushToUser 共用清理。
 * @param {{id:string,title:string,body:string}} announcement
 * @returns {Promise<{users:number, sent:number, failed:number, removed:number}>}
 */
async function sendAnnouncementPush(announcement) {
    const totals = { users: 0, sent: 0, failed: 0, removed: 0 };
    if (!vapid || !announcement || !announcement.title) return totals;
    const docs = await pushDb.find({});
    const title = `站務公告：${String(announcement.title).trim()}`.slice(0, 120);
    const body = String(announcement.body || '').trim().slice(0, 80);
    const tag = `wl-announcement-${String(announcement.id || 'latest').slice(0, 48)}`;
    const payload = {
        title,
        body,
        tag,
        url: '/index.html?push=announcements'
    };
    for (const raw of docs) {
        if (!raw || !raw.user) continue;
        if (raw.announcements === false) continue;
        if (!Array.isArray(raw.devices) || !raw.devices.length) continue;
        totals.users++;
        const r = await sendPushToUser(raw.user, payload);
        totals.sent += r.sent;
        totals.failed += r.failed;
        totals.removed += r.removed;
    }
    return totals;
}

// ==========================================
// HTTP 路由
// ==========================================
async function handlePushRoute(req, res) {
    const pathname = req.url.split('?')[0];
    try {
        if (pathname === '/api/push/config' && req.method === 'GET') {
            return sendJson(res, 200, { ok: true, enabled: Boolean(vapid), publicKey: vapid ? vapid.publicKey : '' });
        }

        const user = await getSessionUser(req);
        if (!user) return sendJson(res, 401, { ok: false, code: 'UNAUTHORIZED', error: '請先登入帳號後再使用推播通知' });
        if (!vapid) return sendJson(res, 503, { ok: false, code: 'PUSH_DISABLED', error: '此站台未開啟推播' });

        if (pathname === '/api/push/devices' && req.method === 'GET') {
            const doc = await getPushDoc(user);
            // 前端用 X-Push-Endpoint 標頭帶自己目前的 endpoint 來判斷哪一筆是這台；不回傳任何 endpoint 或金鑰
            const mine = String(req.headers['x-push-endpoint'] || '').slice(0, 1000);
            return sendJson(res, 200, {
                ok: true,
                hideContent: doc.hideContent,
                announcements: doc.announcements,
                devices: doc.devices.map((d) => ({ ...publicDevice(d), current: Boolean(mine) && d.endpoint === mine }))
            });
        }

        if (pathname === '/api/push/subscribe' && req.method === 'POST') {
            const parsed = parseSubscription(await readJsonBody(req, 8 * 1024));
            if (parsed.error) return sendJson(res, 400, { ok: false, error: parsed.error });
            const doc = await getPushDoc(user);
            const now = new Date().toISOString();
            let device = doc.devices.find((d) => d.endpoint === parsed.endpoint);
            if (device) {
                Object.assign(device, { keys: parsed.keys, label: parsed.label, failCount: 0 });
            } else {
                // 同一個 endpoint 可能先前登記在別的帳號（同一台電腦換帳號登入）：從別人那邊移除，避免收到別人的推播
                const others = await pushDb.find({ 'devices.endpoint': parsed.endpoint, user: { $ne: user } });
                for (const o of others) {
                    await pushDb.update({ user: o.user }, { $set: { devices: o.devices.filter((d) => d.endpoint !== parsed.endpoint) } });
                }
                device = { id: `pd_${crypto.randomBytes(6).toString('hex')}`, endpoint: parsed.endpoint, keys: parsed.keys, label: parsed.label, createdAt: now, lastSuccessAt: null, failCount: 0 };
                doc.devices.push(device);
                // 超過上限：移除最久沒成功送達的
                while (doc.devices.length > MAX_DEVICES) {
                    doc.devices.sort((a, b) => String(a.lastSuccessAt || a.createdAt).localeCompare(String(b.lastSuccessAt || b.createdAt)));
                    doc.devices.shift();
                }
            }
            await savePushDoc(doc);
            return sendJson(res, 200, { ok: true, device: publicDevice(device) });
        }

        if (pathname === '/api/push/unsubscribe' && req.method === 'POST') {
            const body = await readJsonBody(req, 8 * 1024);
            const doc = await getPushDoc(user);
            const before = doc.devices.length;
            if (body && body.id) doc.devices = doc.devices.filter((d) => d.id !== String(body.id));
            else if (body && body.endpoint) doc.devices = doc.devices.filter((d) => d.endpoint !== String(body.endpoint));
            else return sendJson(res, 400, { ok: false, error: '請指定裝置 id 或 endpoint' });
            if (doc.devices.length !== before) await savePushDoc(doc);
            return sendJson(res, 200, { ok: true, removed: before - doc.devices.length });
        }

        if (pathname === '/api/push/test' && req.method === 'POST') {
            const body = await readJsonBody(req, 8 * 1024);
            const last = testCooldown.get(user) || 0;
            const remain = TEST_COOLDOWN_MS - (Date.now() - last);
            if (remain > 0) return sendJson(res, 429, { ok: false, error: `請 ${Math.ceil(remain / 1000)} 秒後再試` });
            testCooldown.set(user, Date.now());
            if (testCooldown.size > 5000) testCooldown.clear();
            const summary = await sendPushToUser(user, {
                title: '測試推播',
                body: '收到這則通知，代表這台裝置的推播已經設定好了。',
                tag: 'wl-test',
                url: '/index.html?push=arrivals'
            }, body && body.id ? String(body.id) : null);
            if (!summary.total) return sendJson(res, 404, { ok: false, error: '找不到已登記的裝置' });
            return sendJson(res, 200, { ok: true, ...summary });
        }

        if (pathname === '/api/push/settings' && req.method === 'PUT') {
            const body = await readJsonBody(req, 8 * 1024);
            const doc = await getPushDoc(user);
            if (body && typeof body.hideContent === 'boolean') doc.hideContent = body.hideContent;
            if (body && typeof body.announcements === 'boolean') doc.announcements = body.announcements;
            await savePushDoc(doc);
            return sendJson(res, 200, { ok: true, hideContent: doc.hideContent, announcements: doc.announcements });
        }

        return sendJson(res, 404, { ok: false, error: '找不到該 API 端點' });
    } catch (err) {
        if (/JSON|過大/.test(err.message || '')) return sendJson(res, 400, { ok: false, error: err.message });
        console.error('[Push API Error]:', err);
        return sendJson(res, 500, { ok: false, error: '推播服務內部錯誤' });
    }
}

loadVapid();

module.exports = { handlePushRoute, sendArrivalPush, sendAnnouncementPush, sendPushToUser, deleteUserPush, loadVapid };
