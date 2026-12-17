// 【總說明】api/site-settings.js：站長整站設定持久化（data/site-settings.json）與 2D 桌寵整站開關 API。
//  1. 抽離自 api/announcements.js，供 announcements.js（上游公告）、server.js（公開網址）與本模組（2D 桌寵）共用。
//  2. 寫入採「先寫暫存檔再 rename」的原子寫入，避免寫到一半中斷把設定檔弄壞。
//  3. GET／POST /api/mascot/config（階段 7B）：
//     - GET 一律回 200 { ok: true, enabled, isOwner, envForcedOff }（未登入或非站長不回 401，避免前端誤踢回登入頁）。
//     - POST 僅限 OWNER_USER（非站長或未設定站長回 403）；若環境變數 MASCOT_ENABLED 設為 off/0/false/no 則回 409。
'use strict';

const fs = require('fs');
const path = require('path');
const { getSessionUser } = require('./auth');
const { getOwnerUser } = require('./owner');
const { readJsonBody } = require('./safe-fetch');

const DEFAULT_SETTINGS_FILE = path.join(__dirname, '..', 'data', 'site-settings.json');
const CACHE_CONTROL_NO_STORE = 'no-cache, no-store, must-revalidate';
const ENV_OFF_RE = /^(off|0|false|no|none)$/i;

let settingsFile = DEFAULT_SETTINGS_FILE;
function __setSettingsFileForTests(filePath) {
    settingsFile = filePath ? String(filePath) : DEFAULT_SETTINGS_FILE;
}

function readSiteSettings() {
    try {
        const parsed = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (_) {
        return {};
    }
}

function writeSiteSettings(patch) {
    const next = { ...readSiteSettings(), ...patch, updatedAt: new Date().toISOString() };
    fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
    const tmp = `${settingsFile}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
    fs.renameSync(tmp, settingsFile);
    return next;
}

function isMascotEnvForcedOff() {
    return ENV_OFF_RE.test(String(process.env.MASCOT_ENABLED ?? '').trim());
}

function isMascotEnabled() {
    if (isMascotEnvForcedOff()) return false;
    return readSiteSettings().mascotEnabled !== false;
}

function sendJson(res, status, obj, extra = {}) {
    if (res.writableEnded) return;
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': CACHE_CONTROL_NO_STORE,
        ...extra
    });
    res.end(JSON.stringify(obj));
}

// GET／POST /api/mascot/config：站長整站 2D 桌寵開關
async function handleMascotRoute(req, res) {
    const pathname = String(req.url || '').split('?')[0];
    if (pathname !== '/api/mascot/config') {
        return sendJson(res, 404, { ok: false, error: '找不到該 API 端點' });
    }
    const owner = getOwnerUser();
    const user = owner ? String(await getSessionUser(req) || '').toLowerCase() : '';
    const isOwner = !!owner && user === owner;
    const info = () => ({
        ok: true,
        enabled: isMascotEnabled(),
        isOwner,
        envForcedOff: isMascotEnvForcedOff()
    });

    if (req.method === 'GET') return sendJson(res, 200, info());
    if (req.method !== 'POST') {
        return sendJson(res, 405, { ok: false, error: '僅支援 GET 與 POST' }, { Allow: 'GET, POST' });
    }
    // 不回 401：前端帶了 token 卻收到 401 會被當成登入失效導回登入頁
    if (!isOwner) return sendJson(res, 403, { ok: false, error: '只有站長可以變更這個設定' });
    if (isMascotEnvForcedOff()) {
        return sendJson(res, 409, { ok: false, error: '已由環境變數 MASCOT_ENABLED 強制關閉，請先修改設定並重啟' });
    }

    let body;
    try {
        body = await readJsonBody(req, 1024);
    } catch (e) {
        return sendJson(res, 400, { ok: false, error: e.message });
    }
    if (!body || typeof body.enabled !== 'boolean') {
        return sendJson(res, 400, { ok: false, error: '缺少 enabled 布林值' });
    }
    try {
        writeSiteSettings({ mascotEnabled: body.enabled });
    } catch (e) {
        return sendJson(res, 500, { ok: false, error: `儲存失敗：${e.message}` });
    }
    return sendJson(res, 200, info());
}

module.exports = {
    readSiteSettings,
    writeSiteSettings,
    isMascotEnvForcedOff,
    isMascotEnabled,
    handleMascotRoute,
    __setSettingsFileForTests
};
