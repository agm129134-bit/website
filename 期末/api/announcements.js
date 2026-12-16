// 【總說明】api/announcements.js：階段 6 第 35 項站務公告（公開 API + 啟動推播）。
//  1. 啟動時讀取一次專案根目錄的 announcements.json 並快取（檔案不存在或格式壞掉回空陣列並印 console.warn）。
//  2. GET /api/announcements（公開、免登入）：依日期新到舊，最多回 50 筆；若設了環境變數 SITE_NOTICE，
//     在最前面插入一筆 { id: "site-notice-<短雜湊>", type: "deploy", title: "站務通知", body, date: 今天 }。
//  3. 伺服器啟動後延遲數秒檢查未推播過的公告 id，透過 api/push.js 的 sendAnnouncementPush 推播給未關閉
//     「站務公告」開關的已登記裝置，並把已推過的 id 記在 data/announcements-pushed.json。
//     第一次啟動（檔案不存在）只把現有 id 全部記為已推、不發送，避免新部署收到一堆舊公告。
//  4. 上游公告：別人自架的站也收得到原作者的公告。每小時讀一次上游 announcements.json（預設是官方部署倉庫，
//     環境變數 UPSTREAM_ANNOUNCEMENTS_URL 可改成別的 https 網址，填 off 關閉），與本機檔案依 id 合併（本機優先），
//     讀到新的一則就照第 3 點推播。上游內容只當純文字顯示，讀取失敗就沿用上次的結果。
//  5. 站長在網頁上也能開關上游公告（GET／POST /api/announcements/upstream，只限 OWNER_USER），
//     設定存在 data/site-settings.json；.env 填 off 時一律關閉，網頁上只顯示「已由 .env 關閉」。
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { sendAnnouncementPush } = require('./push');
const { safeFetchText, readJsonBody } = require('./safe-fetch');
const { getSessionUser } = require('./auth');
const { getOwnerUser } = require('./owner');

const ANNOUNCEMENTS_FILE = path.join(__dirname, '..', 'announcements.json');
const PUSHED_FILE = path.join(__dirname, '..', 'data', 'announcements-pushed.json');
const VALID_TYPES = new Set(['feature', 'fix', 'deploy']);
const MAX_ITEMS = 50;
const PUSH_DELAY_MS = 4000;
// 上游公告：官方部署倉庫的 announcements.json；自架者可用 UPSTREAM_ANNOUNCEMENTS_URL 改網址或填 off 關閉
const DEFAULT_UPSTREAM_URL = 'https://raw.githubusercontent.com/agm129134-bit/web-library/main/announcements.json';
const UPSTREAM_INTERVAL_MS = 60 * 60 * 1000;
const UPSTREAM_MAX_BYTES = 256 * 1024;

function readUpstreamUrl() {
    const raw = String(process.env.UPSTREAM_ANNOUNCEMENTS_URL ?? '').trim();
    if (/^(off|0|false|no|none)$/i.test(raw)) return '';
    const url = raw || DEFAULT_UPSTREAM_URL;
    try { return new URL(url).protocol === 'https:' ? url : ''; } catch (_) { return ''; }
}
const UPSTREAM_URL = readUpstreamUrl();
if (process.env.UPSTREAM_ANNOUNCEMENTS_URL && !UPSTREAM_URL && !/^(off|0|false|no|none)$/i.test(process.env.UPSTREAM_ANNOUNCEMENTS_URL.trim())) {
    console.warn('⚠️  [站務公告] UPSTREAM_ANNOUNCEMENTS_URL 必須是 https 網址，已停用上游公告。');
}
let upstreamItems = [];

// 站長在網頁上的開關（data/site-settings.json 的 upstreamAnnouncements；沒有檔案＝開啟）
const SETTINGS_FILE = path.join(__dirname, '..', 'data', 'site-settings.json');
function readSiteSettings() {
    try { const o = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); return o && typeof o === 'object' ? o : {}; } catch (_) { return {}; }
}
function writeSiteSettings(patch) {
    const next = { ...readSiteSettings(), ...patch, updatedAt: new Date().toISOString() };
    fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
    const tmp = SETTINGS_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
    fs.renameSync(tmp, SETTINGS_FILE);
}
const ENV_FORCED_OFF = !UPSTREAM_URL;
function upstreamEnabled() {
    return !!UPSTREAM_URL && readSiteSettings().upstreamAnnouncements !== false;
}

function todayDateStr() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

function readSiteNotice() {
    return String(process.env.SITE_NOTICE || '').trim().slice(0, 300);
}

function buildSiteNoticeEntry() {
    const notice = readSiteNotice();
    if (!notice) return null;
    const hash = crypto.createHash('sha256').update(notice).digest('hex').slice(0, 10);
    return {
        id: `site-notice-${hash}`,
        date: todayDateStr(),
        type: 'deploy',
        title: '站務通知',
        body: notice
    };
}

// 啟動時讀一次 announcements.json 並快取
function loadFileAnnouncements() {
    try {
        if (!fs.existsSync(ANNOUNCEMENTS_FILE)) {
            console.warn('⚠️  [站務公告] 找不到 announcements.json，回傳空清單。');
            return [];
        }
        const raw = fs.readFileSync(ANNOUNCEMENTS_FILE, 'utf8');
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) {
            console.warn('⚠️  [站務公告] announcements.json 格式錯誤（必須是陣列），回傳空清單。');
            return [];
        }
        return normalizeList(parsed);
    } catch (e) {
        console.warn('⚠️  [站務公告] 讀取 announcements.json 失敗，回傳空清單：', e.message);
        return [];
    }
}

// 清洗公告陣列：只留 id／title／合法 type，各欄截長度，依日期新到舊（本機檔案與上游共用）
function normalizeList(parsed) {
    const normalized = [];
    for (const item of parsed) {
        if (!item || typeof item !== 'object') continue;
        const id = String(item.id || '').trim().slice(0, 80);
        const title = String(item.title || '').trim().slice(0, 120);
        const type = String(item.type || '').trim();
        if (!id || !title || !VALID_TYPES.has(type)) continue;
        normalized.push({
            id,
            date: String(item.date || '').trim().slice(0, 20),
            type,
            title,
            body: String(item.body || '').trim().slice(0, 1000)
        });
    }
    // 依日期新到舊排序（同日期維持原檔案順序）
    normalized.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    return normalized.slice(0, MAX_ITEMS);
}

// 讀上游公告；失敗就保留上次的結果（不會因為 GitHub 一時連不上就把公告清掉）
async function refreshUpstream() {
    if (!upstreamEnabled()) return false;
    try {
        const res = await safeFetchText(UPSTREAM_URL, { timeoutMs: 8000, maxBytes: UPSTREAM_MAX_BYTES, maxRedirects: 2, headers: { Accept: 'application/json' } });
        if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
        const parsed = JSON.parse(res.text);
        if (!Array.isArray(parsed)) throw new Error('格式錯誤（必須是陣列）');
        upstreamItems = normalizeList(parsed);
        return true;
    } catch (e) {
        console.warn('⚠️  [站務公告] 讀取上游公告失敗，沿用上次結果：', e.message);
        return false;
    }
}

const cachedFileAnnouncements = loadFileAnnouncements();

function getAnnouncements() {
    const noticeEntry = buildSiteNoticeEntry();
    // 本機檔案與上游依 id 合併（同 id 以本機為準），再依日期新到舊
    const seen = new Set(cachedFileAnnouncements.map((a) => a.id));
    const extra = upstreamEnabled() ? upstreamItems.filter((a) => !seen.has(a.id)) : [];
    const merged = cachedFileAnnouncements.concat(extra)
        .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    const list = noticeEntry ? [noticeEntry, ...merged] : merged;
    return list.slice(0, MAX_ITEMS);
}

// ==========================================
// HTTP 路由：GET /api/announcements（公開、免登入）
// ==========================================
function sendJson(res, status, obj) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache, no-store, must-revalidate' });
    res.end(JSON.stringify(obj));
}

// 把目前所有公告記成「已推」但不送出（站長重新開啟上游時用，避免一開就收到一堆舊公告）
function markAllPushedSilently() {
    try {
        let ids = [];
        try { const p = JSON.parse(fs.readFileSync(PUSHED_FILE, 'utf8')); if (Array.isArray(p)) ids = p; } catch (_) {}
        savePushedIds(ids.concat(getAnnouncements().map((x) => x.id)));
    } catch (e) {
        console.warn('⚠️  [站務公告] 寫入 data/announcements-pushed.json 失敗：', e.message);
    }
}

// GET／POST /api/announcements/upstream：站長開關上游公告。
// 不回 401（前端帶了 token 卻收到 401 會被當成登入失效踢回登入頁）：沒登入或非站長 GET 回 isOwner:false、POST 回 403。
async function handleUpstreamSettings(req, res) {
    const owner = getOwnerUser();
    const user = owner ? String(await getSessionUser(req) || '').toLowerCase() : '';
    const isOwner = !!owner && user === owner;
    const info = () => ({ ok: true, isOwner, enabled: upstreamEnabled(), envForcedOff: ENV_FORCED_OFF, url: isOwner ? UPSTREAM_URL : '' });
    if (req.method === 'GET') return sendJson(res, 200, info());
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: '僅支援 GET 與 POST' });
    if (!isOwner) return sendJson(res, 403, { ok: false, error: '只有站長可以變更這個設定' });
    if (ENV_FORCED_OFF) return sendJson(res, 409, { ok: false, error: '已在 .env 用 UPSTREAM_ANNOUNCEMENTS_URL=off 關閉，請先移除那一行並重啟' });
    let body;
    try { body = await readJsonBody(req, 1024); } catch (e) { return sendJson(res, 400, { ok: false, error: e.message }); }
    const enabled = body && body.enabled === true;
    try { writeSiteSettings({ upstreamAnnouncements: enabled }); } catch (e) { return sendJson(res, 500, { ok: false, error: `儲存失敗：${e.message}` }); }
    if (enabled) {
        await refreshUpstream();
        markAllPushedSilently();
    }
    return sendJson(res, 200, info());
}

async function handleAnnouncementsRoute(req, res) {
    const pathname = req.url.split('?')[0];
    if (pathname === '/api/announcements/upstream') return handleUpstreamSettings(req, res);
    if (pathname !== '/api/announcements') {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ ok: false, error: '找不到該 API 端點' }));
    }
    if (req.method !== 'GET') {
        res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8', 'Allow': 'GET' });
        return res.end(JSON.stringify({ ok: false, error: '僅支援 GET' }));
    }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache, no-store, must-revalidate' });
    return res.end(JSON.stringify({ ok: true, items: getAnnouncements() }));
}

// ==========================================
// 啟動後推播未推送過的新公告
// ==========================================
function savePushedIds(ids) {
    const dir = path.dirname(PUSHED_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const unique = Array.from(new Set(ids.map((x) => String(x || '').trim()).filter(Boolean)));
    fs.writeFileSync(PUSHED_FILE, JSON.stringify(unique, null, 2), 'utf8');
}

async function pushPendingAnnouncements() {
    const items = getAnnouncements();
    if (!fs.existsSync(PUSHED_FILE)) {
        // 第一次啟動（記錄檔不存在）：只把現有公告 id 全部記為已推、不送出，避免新部署收到一堆舊公告
        try {
            savePushedIds(items.map((x) => x.id));
            console.log(`📢 [站務公告] 首次初始化推播紀錄，已記錄 ${items.length} 筆既有公告（不重送舊公告）。`);
        } catch (e) {
            console.warn('⚠️  [站務公告] 無法建立 data/announcements-pushed.json：', e.message);
        }
        return;
    }

    let pushedIds;
    try {
        const parsed = JSON.parse(fs.readFileSync(PUSHED_FILE, 'utf8'));
        if (!Array.isArray(parsed)) throw new Error('紀錄檔內容不是陣列');
        pushedIds = parsed.map((x) => String(x || '').trim()).filter(Boolean);
    } catch (e) {
        console.warn('⚠️  [站務公告] 讀取 data/announcements-pushed.json 失敗，跳過本次推播：', e.message);
        return;
    }

    const pushedSet = new Set(pushedIds);
    // 由舊到新依序推播，讓最新的一則排在最後顯示
    const pending = items.filter((item) => !pushedSet.has(item.id)).reverse();
    if (!pending.length) return;

    for (const item of pending) {
        try {
            const summary = await sendAnnouncementPush(item);
            if (summary.users > 0) {
                console.log(`📢 [站務公告] 已推播「${item.title}」：送達 ${summary.sent} 台裝置，失敗 ${summary.failed} 台（移除 ${summary.removed} 台失效裝置）。`);
            }
        } catch (e) {
            console.warn(`⚠️  [站務公告] 推播「${item.title}」失敗：`, e.message);
        }
        pushedIds.push(item.id);
        pushedSet.add(item.id);
        try {
            savePushedIds(pushedIds);
        } catch (e) {
            console.warn('⚠️  [站務公告] 寫入 data/announcements-pushed.json 失敗：', e.message);
        }
    }
}

let scheduled = false;
function scheduleAnnouncementPush() {
    if (scheduled) return;
    scheduled = true;
    const run = () => pushPendingAnnouncements().catch((err) => {
        console.warn('⚠️  [站務公告] 背景推播流程異常：', err && err.message ? err.message : err);
    });
    // 先讀一次上游再推播：首次啟動時上游的舊公告也會一起記成「已推」，不會一裝好就收到一堆舊推播
    setTimeout(() => { refreshUpstream().finally(run); }, PUSH_DELAY_MS);
    if (UPSTREAM_URL) {
        // 每小時讀一次（站長在網頁關掉時 refreshUpstream 直接跳過）
        const timer = setInterval(() => { refreshUpstream().then((ok) => { if (ok) run(); }); }, UPSTREAM_INTERVAL_MS);
        if (timer.unref) timer.unref();
    }
}

module.exports = {
    handleAnnouncementsRoute,
    scheduleAnnouncementPush,
    getAnnouncements,
    pushPendingAnnouncements,
    refreshUpstream,
    readSiteSettings,
    writeSiteSettings
};
