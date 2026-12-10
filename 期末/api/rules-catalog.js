/**
 * 【檔案總說明】api/rules-catalog.js —— KazumiRules 規則目錄與一鍵匯入後端模組（階段 1：A4）
 *
 * 這個模組負責什麼：
 *   1) GET /api/rules/catalog       ：從 GitHub（Predidit/KazumiRules，MIT 授權）抓取 index.json，
 *                                     在伺服器記憶體快取 6 小時，整理成 [{ name, version, lastUpdate, supported, note }] 回傳。
 *                                     凡標記 antiCrawlerEnabled: true 的規則會標示 supported: false 並附上中文說明。
 *   2) GET /api/rules/catalog/:name ：驗證規則名稱格式（^[A-Za-z0-9_-]{1,40}$）且「必須存在於 index.json 名單內」，
 *                                     抓取對應的 {name}.json 後交給 api/custom-rules.js 的 normalizeRule(raw, 'anime') 驗證，
 *                                     回傳 { rule, source: { repo, file, version, license: 'MIT' } }；驗證失敗回 422。
 *
 * 重要原則：
 *   - 伺服器「不保存」匯入的規則；前端拿到驗證後的 rule 後，依登入狀態自行存進 /api/user/custom-rules 或 sessionStorage。
 *   - 所有對外抓取一律透過 api/safe-fetch.js 的 safeFetchText，不直接使用原生 fetch / https.get。
 *   - 怎麼被接上：server.js 的 API_ROUTES 加上 [['/api/rules'], handleRulesRoute]。
 */

const { safeFetchText } = require('./safe-fetch');
const { normalizeRule } = require('./custom-rules');

// ==========================================
// 1. 常數與記憶體快取
// ==========================================
const KAZUMI_REPO_URL = 'https://github.com/Predidit/KazumiRules';
const KAZUMI_RAW_BASE = 'https://raw.githubusercontent.com/Predidit/KazumiRules/main';
const KAZUMI_INDEX_URL = `${KAZUMI_RAW_BASE}/index.json`;

const CATALOG_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 目錄快取 6 小時
const RULE_NAME_RE = /^[A-Za-z0-9_-]{1,40}$/;     // 嚴格白名單：防止路徑穿越或任意檔名抓取
const ANTI_CRAWLER_NOTE = '需要通過反爬蟲驗證，本站無法使用';

// 記憶體快取：{ items: Array, byName: Map<string, object>, cachedAt: number }
let catalogCache = null;
// 併發合併：避免多個請求同時穿透快取重複向 GitHub 下載 index.json
let catalogFetchPromise = null;

// ==========================================
// 2. 共用工具函式
// ==========================================

/**
 * sendJson(res, statusCode, payload, extraHeaders)：統一輸出 JSON 與 CORS 標頭。
 */
function sendJson(res, statusCode, payload, extraHeaders = {}) {
    if (res.writableEnded) return;
    res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, X-WL-Token',
        ...extraHeaders
    });
    res.end(JSON.stringify(payload));
}

/**
 * formatLastUpdate(val)：將 KazumiRules index.json 的 lastUpdate（可能是 Unix 毫秒／秒時間戳或字串）統一轉成易讀字串。
 */
function formatLastUpdate(val) {
    if (val === undefined || val === null || val === '') return '';
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
        const ms = val > 1e12 ? val : val * 1000;
        const d = new Date(ms);
        return Number.isFinite(d.getTime()) ? d.toISOString() : '';
    }
    const str = String(val).trim();
    if (/^\d{10,13}$/.test(str)) {
        const num = Number(str);
        const ms = str.length >= 13 ? num : num * 1000;
        const d = new Date(ms);
        return Number.isFinite(d.getTime()) ? d.toISOString() : str;
    }
    return str;
}

/**
 * normalizeCatalogList(rawList)：把 GitHub index.json 的原始陣列轉成規格定義的標準目錄清單。
 */
function normalizeCatalogList(rawList) {
    const items = [];
    const byName = new Map();

    for (const raw of rawList) {
        if (!raw || typeof raw !== 'object') continue;
        const name = String(raw.name || '').trim();
        if (!name || byName.has(name)) continue;

        const version = String(raw.version || '').trim();
        const lastUpdate = formatLastUpdate(raw.lastUpdate);
        const antiCrawler = raw.antiCrawlerEnabled === true || raw.antiCrawlerEnabled === 'true';
        const validName = RULE_NAME_RE.test(name);

        let supported = true;
        let note = '';
        if (antiCrawler) {
            supported = false;
            note = ANTI_CRAWLER_NOTE;
        } else if (!validName) {
            supported = false;
            note = '規則名稱含不支援字元，無法直接匯入';
        }

        const entry = { name, version, lastUpdate, supported, note };
        items.push(entry);
        byName.set(name, { ...entry, antiCrawler });
    }

    return { items, byName, cachedAt: Date.now() };
}

/**
 * getCatalogData()：讀取規則目錄（優先使用 6 小時內的記憶體快取；過期才重新向 GitHub 抓取）。
 * 若 GitHub 暫時連不上但伺服器仍有舊快取，退回舊快取以維持可用性。
 */
async function getCatalogData() {
    const now = Date.now();
    if (catalogCache && (now - catalogCache.cachedAt < CATALOG_CACHE_TTL_MS)) {
        return catalogCache;
    }

    if (!catalogFetchPromise) {
        catalogFetchPromise = (async () => {
            const res = await safeFetchText(KAZUMI_INDEX_URL, {
                timeoutMs: 10000,
                maxBytes: 1024 * 1024,
                headers: { Accept: 'application/json' }
            });
            if (res.status < 200 || res.status >= 300) {
                throw new Error(`無法取得 KazumiRules 目錄（HTTP ${res.status}）`);
            }
            let parsed;
            try {
                parsed = JSON.parse(res.text);
            } catch (_) {
                throw new Error('KazumiRules 目錄 JSON 格式錯誤');
            }
            if (!Array.isArray(parsed)) {
                throw new Error('KazumiRules 目錄格式不符（預期為陣列）');
            }
            catalogCache = normalizeCatalogList(parsed);
            return catalogCache;
        })().finally(() => {
            catalogFetchPromise = null;
        });
    }

    try {
        return await catalogFetchPromise;
    } catch (err) {
        if (catalogCache) return catalogCache;
        throw err;
    }
}

// ==========================================
// 3. HTTP 路由總入口：handleRulesRoute
// ==========================================

/**
 * handleRulesRoute(req, res)：處理 /api/rules/catalog 與 /api/rules/catalog/:name。
 */
async function handleRulesRoute(req, res) {
    // CORS 預檢請求
    if (req.method === 'OPTIONS') {
        res.writeHead(204, {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, X-WL-Token'
        });
        return res.end();
    }

    let parsedUrl;
    try {
        parsedUrl = new URL(req.url, 'http://localhost');
    } catch (_) {
        return sendJson(res, 400, { ok: false, error: '請求網址格式錯誤' });
    }
    const pathname = parsedUrl.pathname;

    if (req.method !== 'GET') {
        return sendJson(res, 405, { ok: false, error: '僅支援 GET 方法' }, { Allow: 'GET, OPTIONS' });
    }

    // --- 端點 1：GET /api/rules/catalog（支援 ?refresh=1 強制重抓以檢查新版本） ---
    if (pathname === '/api/rules/catalog') {
        try {
            const urlObj = new URL(req.url, 'http://localhost');
            if (urlObj.searchParams.get('refresh') === '1') {
                catalogCache = null;
            }
            const catalog = await getCatalogData();
            return sendJson(res, 200, catalog.items);
        } catch (err) {
            return sendJson(res, 502, { ok: false, error: err.message || '無法取得 KazumiRules 規則目錄' });
        }
    }

    // --- 端點 2：GET /api/rules/catalog/:name ---
    if (pathname.startsWith('/api/rules/catalog/')) {
        const rawSegment = pathname.slice('/api/rules/catalog/'.length);
        let name;
        try {
            name = decodeURIComponent(rawSegment);
        } catch (_) {
            return sendJson(res, 400, { ok: false, error: '規則名稱編碼無效' });
        }

        // 第一層白名單檢查：只能是 1～40 碼英數、底線、連字號（杜絕 ../ 等路徑穿越）
        if (!RULE_NAME_RE.test(name)) {
            return sendJson(res, 400, { ok: false, error: '規則名稱格式無效，僅允許英數字、底線與連字號（1～40 字元）' });
        }

        // 第二層名單檢查：該名稱必須確實存在於官方 index.json 裡（防止被用來抓取倉庫中任意檔案）
        let catalog;
        try {
            catalog = await getCatalogData();
        } catch (err) {
            return sendJson(res, 502, { ok: false, error: err.message || '無法取得 KazumiRules 規則目錄' });
        }

        const indexEntry = catalog.byName.get(name);
        if (!indexEntry) {
            return sendJson(res, 404, { ok: false, error: `規則目錄中找不到「${name}」` });
        }
        if (indexEntry.antiCrawler) {
            return sendJson(res, 422, { ok: false, error: ANTI_CRAWLER_NOTE });
        }

        // 下載單一規則 JSON 檔（統一經 safeFetchText）
        const fileName = `${name}.json`;
        const fileUrl = `${KAZUMI_RAW_BASE}/${fileName}`;
        let rawRule;
        try {
            const fileRes = await safeFetchText(fileUrl, {
                timeoutMs: 10000,
                maxBytes: 256 * 1024,
                headers: { Accept: 'application/json' }
            });
            if (fileRes.status < 200 || fileRes.status >= 300) {
                return sendJson(res, 502, { ok: false, error: `無法下載規則檔 ${fileName}（HTTP ${fileRes.status}）` });
            }
            try {
                rawRule = JSON.parse(fileRes.text);
            } catch (_) {
                return sendJson(res, 422, { ok: false, error: '規則檔案不是合法的 JSON 格式' });
            }
        } catch (err) {
            return sendJson(res, 502, { ok: false, error: '下載規則檔案失敗或連線逾時' });
        }

        // 使用既有的 custom-rules.js 驗證並清理規則（驗證失敗回 422 與原因）
        let normalizedRule;
        try {
            normalizedRule = normalizeRule(rawRule, 'anime');
        } catch (err) {
            return sendJson(res, 422, { ok: false, error: `規則驗證失敗：${err.message || '缺少必要欄位'}` });
        }

        const version = indexEntry.version || (typeof rawRule.version === 'string' ? rawRule.version.trim() : '');
        return sendJson(res, 200, {
            rule: normalizedRule,
            source: {
                repo: KAZUMI_REPO_URL,
                file: fileName,
                version,
                license: 'MIT'
            }
        });
    }

    return sendJson(res, 404, { ok: false, error: '找不到該規則目錄 API 端點' });
}

module.exports = {
    handleRulesRoute
};
