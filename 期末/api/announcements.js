/**
 * 【檔案總說明】api/announcements.js —— 站務公告（待修清單第 34、35 項，2026-12-11）
 *
 * 公告來源：專案根目錄的 announcements.json（跟著程式碼一起部署，Render 重新部署後新公告自動出現）。
 *   每筆 { id, date: "YYYY-MM-DD", kind: "feature"｜"fix"｜"deploy", title, body }。
 *   另外，環境變數 SITE_NOTICE 有設時，會多一則「部署」公告（id 由內容雜湊而來，內容改了就是新的一則）。
 *
 * 路由（前綴 /api/announcements）：
 *   GET  /api/announcements       免登入。回 { ok, items, read }；有登入時 read 是已讀 id 陣列，訪客是 null（訪客已讀存瀏覽器 localStorage）。
 *   POST /api/announcements/read  需登入。body { ids: [...] } 或 { all: true }；已讀 id 存在帳號的 announcementsRead（最多 200 筆）。
 *
 * 推播：伺服器啟動時 pushPendingAnnouncements() 找出還沒推播過、且在最近 14 天內的公告，
 *   合併成一則推給有登記裝置、且推播設定「站務公告」沒關掉的帳號；已推播的 id 記在 data/announcements-pushed.json，避免重啟重複推。
 *   太舊的公告不推（新架好的伺服器不會一次推出整份歷史）。Render 資料清空後推播訂閱也會不見，這是預期行為。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { accountsDb, pushDb } = require('./db');
const { getSessionUser } = require('./auth');
const { readJsonBody } = require('./safe-fetch');

const FILE = path.join(__dirname, '..', 'announcements.json');
const PUSHED_FILE = path.join(__dirname, '..', 'data', 'announcements-pushed.json');
const KINDS = new Set(['feature', 'fix', 'deploy']);
const KIND_LABEL = { feature: '新功能', fix: '修正', deploy: '部署' };
const MAX_READ = 200;
const PUSH_WINDOW_DAYS = 14;

function sendJson(res, statusCode, payload) {
    res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(payload));
}

function siteNotice() {
    return String(process.env.SITE_NOTICE || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 300);
}

// 讀 announcements.json（每次讀檔：檔案很小，改了不用重啟）；格式不對的那筆略過
function loadAnnouncements() {
    let raw = [];
    try {
        raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    } catch (e) {
        if (e.code !== 'ENOENT') console.warn('⚠️  [站務公告] announcements.json 讀取失敗：', e.message);
    }
    const items = (Array.isArray(raw) ? raw : [])
        .filter((a) => a && typeof a === 'object' && /^[A-Za-z0-9_.-]{3,80}$/.test(String(a.id || '')) && a.title)
        .map((a) => ({
            id: String(a.id),
            date: /^\d{4}-\d{2}-\d{2}$/.test(String(a.date || '')) ? String(a.date) : '',
            kind: KINDS.has(a.kind) ? a.kind : 'feature',
            title: String(a.title).slice(0, 120),
            body: String(a.body || '').slice(0, 2000)
        }));
    const notice = siteNotice();
    if (notice) {
        const hash = crypto.createHash('sha256').update(notice).digest('hex').slice(0, 12);
        items.push({ id: `site-notice-${hash}`, date: new Date().toISOString().slice(0, 10), kind: 'deploy', title: '站務公告', body: notice, fromEnv: true });
    }
    // 新的在前；SITE_NOTICE 永遠排第一
    return items.sort((a, b) => (b.fromEnv ? 1 : 0) - (a.fromEnv ? 1 : 0) || String(b.date).localeCompare(String(a.date)));
}

async function handleAnnouncementsRoute(req, res) {
    const pathname = req.url.split('?')[0];
    try {
        if (pathname === '/api/announcements' && req.method === 'GET') {
            const items = loadAnnouncements().map(({ fromEnv, ...rest }) => rest);
            const user = await getSessionUser(req);
            let read = null;
            if (user) {
                const acc = await accountsDb.findOne({ username: user });
                read = acc && Array.isArray(acc.announcementsRead) ? acc.announcementsRead : [];
            }
            return sendJson(res, 200, { ok: true, items, read });
        }
        if (pathname === '/api/announcements/read' && req.method === 'POST') {
            const user = await getSessionUser(req);
            if (!user) return sendJson(res, 401, { ok: false, code: 'UNAUTHORIZED', error: '請先登入' });
            const body = await readJsonBody(req, 8 * 1024);
            const valid = new Set(loadAnnouncements().map((a) => a.id));
            const ids = body && body.all ? [...valid] : (Array.isArray(body && body.ids) ? body.ids.map(String).filter((id) => valid.has(id)) : []);
            const acc = await accountsDb.findOne({ username: user });
            const prev = acc && Array.isArray(acc.announcementsRead) ? acc.announcementsRead : [];
            // 只留還存在的公告 id，避免無限長
            const merged = [...new Set([...ids, ...prev])].filter((id) => valid.has(id)).slice(0, MAX_READ);
            await accountsDb.update({ username: user }, { $set: { announcementsRead: merged } });
            return sendJson(res, 200, { ok: true, read: merged });
        }
        return sendJson(res, 404, { ok: false, error: '找不到該 API 端點' });
    } catch (err) {
        if (/JSON|過大/.test(err.message || '')) return sendJson(res, 400, { ok: false, error: err.message });
        console.error('[Announcements API Error]:', err);
        return sendJson(res, 500, { ok: false, error: '站務公告服務內部錯誤' });
    }
}

function readPushed() {
    try {
        const v = JSON.parse(fs.readFileSync(PUSHED_FILE, 'utf8'));
        return Array.isArray(v) ? v.map(String) : [];
    } catch (e) {
        return [];
    }
}

/**
 * 伺服器啟動時呼叫：把還沒推播過的近期公告推出去（合併成一則），並記下已推播的 id。
 * sendPushToUser 由 api/push.js 傳入（避免兩支檔案互相 require）。
 */
async function pushPendingAnnouncements(sendPushToUser) {
    const pushed = new Set(readPushed());
    const all = loadAnnouncements();
    const cutoff = new Date(Date.now() - PUSH_WINDOW_DAYS * 86400000).toISOString().slice(0, 10);
    const pending = all.filter((a) => !pushed.has(a.id) && (!a.date || a.date >= cutoff));
    // 太舊的也記成已推，之後就不用再比
    all.forEach((a) => pushed.add(a.id));
    if (pending.length) {
        const title = pending.length === 1 ? `站務公告（${KIND_LABEL[pending[0].kind]}）` : `站務公告：${pending.length} 則`;
        const body = pending.length === 1 ? pending[0].title : pending.slice(0, 3).map((a) => a.title).join('、') + (pending.length > 3 ? ' 等' : '');
        const payload = {
            title: title.slice(0, 120),
            body: body.slice(0, 200),
            tag: 'wl-announcement',
            url: `/index.html?push=announcement${pending.length === 1 ? `&ann=${encodeURIComponent(pending[0].id)}` : ''}`
        };
        let users = [];
        try {
            users = (await pushDb.find({})).filter((d) => Array.isArray(d.devices) && d.devices.length);
        } catch (e) { users = []; }
        let sent = 0;
        for (const doc of users) {
            if (doc.announcements === false) continue; // 推播設定關掉「站務公告」
            const r = await sendPushToUser(doc.user, payload).catch(() => null);
            if (r && r.sent) sent++;
        }
        console.log(`📣 [站務公告] ${pending.length} 則新公告，已推播給 ${sent} 個帳號。`);
    }
    try {
        fs.mkdirSync(path.dirname(PUSHED_FILE), { recursive: true });
        fs.writeFileSync(PUSHED_FILE, JSON.stringify([...pushed].slice(-500)));
    } catch (e) {
        console.warn('⚠️  [站務公告] 無法寫入已推播紀錄：', e.message);
    }
}

module.exports = { handleAnnouncementsRoute, loadAnnouncements, pushPendingAnnouncements, siteNotice };
