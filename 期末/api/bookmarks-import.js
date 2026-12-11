/**
 * 【檔案總說明】api/bookmarks-import.js —— 書籤匯入解析、去重合併與共用書籤清理模組（階段 1：A3、A6）
 *
 * 這個模組負責什麼：
 *   1) 提供給 api/sync.js 的 POST /api/bookmarks/import 端點使用：
 *      - 自動偵測或指定格式（Netscape 書籤 HTML：Chrome / Edge / Firefox / Safari 匯出檔；或本站匯出的 JSON）。
 *      - 解析資料夾階層 <H3> + <DL> 並於 folderAsTag 為真時轉成書籤標籤（略過常見瀏覽器根資料夾名稱）。
 *      - 每筆書籤網址皆檢查基本格式（new URL 可解析、協定限 http/https、不含帳號密碼）；因匯入不對外連線，允許 localhost 與內網開發站。
 *      - 以正規化網址（去尾端斜線、# 片段與 utm_* 追蹤參數）比對重複：重複者保留原資料僅合併新標籤，新書籤放最前面。
 *      - 強制執行單次上限 3,000 筆、帳號總數上限 10,000 筆，以及 content 上限 5MB。
 *   2) 提供共用函式 sanitizeIsoTimestamp 與 sanitizeBookmarkItem，讓 POST /api/user/bookmarks
 *      與 POST /api/bookmarks/import 採用完全一致的欄位清理邏輯（並保留 lastVisited 與 updatedAt）。
 */

// ==========================================
// 1. 常數設定
// ==========================================
const MAX_IMPORT_CONTENT_BYTES = 5 * 1024 * 1024; // content 上限 5MB
const MAX_IMPORT_ITEMS = 3000;                    // 單次最多匯入 3,000 筆
const MAX_TOTAL_BOOKMARKS = 10000;                // 帳號書籤總數上限 10,000 筆
const MAX_SKIPPED_REASONS = 50;                   // 回傳的略過原因最多 50 筆
const MAX_TAGS_PER_BOOKMARK = 50;                 // 單筆書籤最多 50 個標籤
const MAX_SHELVES_PER_BOOKMARK = 10;              // 單筆書籤最多屬於 10 個主題書架（階段 3A）
const SHELF_ID_RE = /^shf_[a-z0-9]{6,20}$/;       // 主題書架 id 格式（與 api/sync.js 的 themeShelves 一致）
const VALID_PUBLIC_OVERRIDES = new Set(['show', 'hide']); // 公開書架單項覆寫；其他值一律存成 null
const VALID_AI_PROVIDERS = new Set(['gemini', 'openai', 'claude', 'opencode-go', 'ollama']); // AI 摘要供應商（階段 3B）

// 前端實際使用的 6 個書籤分類 id 白名單（與 js/app.js 一致）
const VALID_CATEGORIES = new Set(['anime', 'manga', 'video', 'web', 'other', 'note']);

// 匯入資料若帶舊版或規格相容別名，對應至前端實際分類 id
const CATEGORY_ALIAS_MAP = {
    webpage: 'web',
    resource: 'other'
};

// 瀏覽器匯出書籤時常見的根資料夾名稱（小寫比對），folderAsTag 啟用時略過，避免所有書籤都被貼上無意義標籤
const IGNORED_ROOT_FOLDERS = new Set([
    '書籤列', '書籤欄', '书签栏', '我的最愛列', '收藏夹栏',
    'bookmarks bar', 'bookmarks toolbar', 'favorites bar',
    'bookmarks menu', '書籤選單', '书签菜单',
    '其他書籤', '其他书签', 'other bookmarks', '其他我的最愛',
    '行動版書籤', '移动设备书签', 'mobile bookmarks',
    '未分類書籤', 'unsorted bookmarks',
    'bookmarks', '書籤', '书签', '我的最愛', 'favorites'
]);

// ISO 8601 日期時間格式檢查（例如 2026-12-10T08:30:00.000Z 或 2026-12-10T16:30:00+08:00）
const ISO_DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(?:Z|([+-]\d{2}):(\d{2}))$/;

// ==========================================
// 2. 共用欄位清理工具（A3 與 A6 共用）
// ==========================================

/**
 * sanitizeIsoTimestamp(val)：驗證是否為合法的 ISO 8601 時間字串。
 * 若格式不符或日期不存在（例如 2026-02-30）回傳 null，確保寫入資料庫的 lastVisited / updatedAt 皆為安全有效值。
 */
function sanitizeIsoTimestamp(val) {
    if (typeof val !== 'string') return null;
    const s = val.trim();
    const m = ISO_DATETIME_RE.exec(s);
    if (!m) return null;

    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    const hour = Number(m[4]);
    const minute = Number(m[5]);
    const second = Number(m[6]);
    if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
        return null;
    }

    // 確認該月份真的有這一天（避免 2 月 30 日被 Date 自動進位成 3 月 2 日）
    const checkDate = new Date(Date.UTC(year, month - 1, day));
    if (
        checkDate.getUTCFullYear() !== year ||
        checkDate.getUTCMonth() !== month - 1 ||
        checkDate.getUTCDate() !== day
    ) {
        return null;
    }

    const parsedMs = Date.parse(s);
    if (!Number.isFinite(parsedMs)) return null;
    return s;
}

/**
 * cleanTags(rawTags)：將標籤整理成去重、去前後空白的字串陣列，最多 50 個。
 */
function cleanTags(rawTags) {
    const arr = Array.isArray(rawTags) ? rawTags : (rawTags ? [rawTags] : []);
    const seen = new Set();
    const out = [];
    for (const item of arr) {
        const t = String(item || '').trim();
        if (!t || seen.has(t)) continue;
        seen.add(t);
        out.push(t);
        if (out.length >= MAX_TAGS_PER_BOOKMARK) break;
    }
    return out;
}

/**
 * cleanShelfIds(raw)：主題書架 id 清單，只收 shf_ 開頭＋6～20 個小寫英數的字串，去重、最多 10 個。
 */
function cleanShelfIds(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (const v of raw) {
        if (typeof v !== 'string' || !SHELF_ID_RE.test(v) || out.includes(v)) continue;
        out.push(v);
        if (out.length >= MAX_SHELVES_PER_BOOKMARK) break;
    }
    return out;
}

/**
 * cleanAiSummary(raw)：階段 3B 的 AI 摘要 { text, points[], provider, model, createdAt }。
 * text 1～600 字、points 最多 5 筆各 ≤160 字、provider 須是已知供應商、model ≤100 字、createdAt 須是合法 ISO；不合格一律存 null。
 */
function cleanAiSummary(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const strip = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max);
    const text = strip(raw.text, 600);
    const provider = typeof raw.provider === 'string' ? raw.provider : '';
    const createdAt = sanitizeIsoTimestamp(raw.createdAt);
    if (!text || !VALID_AI_PROVIDERS.has(provider) || !createdAt) return null;
    const points = (Array.isArray(raw.points) ? raw.points : []).map(p => strip(p, 160)).filter(Boolean).slice(0, 5);
    const out = { text, points, provider, model: strip(raw.model, 100), createdAt };
    if (raw.mode === 'explain') out.mode = 'explain'; // 動畫／漫畫／影片的「AI 解說」
    return out;
}

/**
 * assertImportUrl(urlStr)：驗證匯入書籤網址的基本格式。
 * 僅檢查「new URL 解析得了、協定是 http/https、不含帳號密碼」；
 * 因匯入流程不會對外發起網路連線，刻意放行 localhost 與內網位址（使用者可能收藏本機開發站或內網服務）。
 */
function assertImportUrl(urlStr) {
    let u;
    try {
        u = new URL(urlStr);
    } catch (_) {
        throw new Error('網址格式無效');
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
        throw new Error('只允許 http / https 網址');
    }
    if (u.username || u.password) {
        throw new Error('網址不可包含帳號密碼');
    }
    return u;
}

/**
 * inferCategoryFromUrl(urlStr)：當匯入書籤未指定分類或分類未知時，依網域做簡單推斷。
 *  - youtube / bilibili → video
 *  - bgm.tv / bangumi   → anime
 *  - 其他               → web
 */
function inferCategoryFromUrl(urlStr) {
    try {
        const host = new URL(urlStr).hostname.toLowerCase();
        if (
            host === 'youtube.com' || host.endsWith('.youtube.com') ||
            host === 'youtu.be' || host.endsWith('.youtu.be') ||
            host === 'bilibili.com' || host.endsWith('.bilibili.com') ||
            host === 'b23.tv' || host.endsWith('.b23.tv')
        ) {
            return 'video';
        }
        if (
            host === 'bgm.tv' || host.endsWith('.bgm.tv') ||
            host === 'bangumi.tv' || host.endsWith('.bangumi.tv') ||
            host === 'chii.in' || host.endsWith('.chii.in')
        ) {
            return 'anime';
        }
    } catch (_) {}
    return 'web';
}

/**
 * normalizeImportCategory(rawCategory, urlStr)：將匯入資料自帶的分類正規化為前端實際使用的 6 個分類之一。
 *  - 已在 ["anime", "manga", "video", "web", "other", "note"] 內 → 原樣採用（小寫）
 *  - 'webpage' → 'web'、'resource' → 'other'
 *  - 缺漏或其他未知分類 → 呼叫 inferCategoryFromUrl(urlStr) 依網址推斷
 */
function normalizeImportCategory(rawCategory, urlStr) {
    if (typeof rawCategory === 'string') {
        const key = rawCategory.trim().toLowerCase();
        if (VALID_CATEGORIES.has(key)) return key;
        if (Object.prototype.hasOwnProperty.call(CATEGORY_ALIAS_MAP, key)) {
            return CATEGORY_ALIAS_MAP[key];
        }
    }
    return inferCategoryFromUrl(urlStr);
}

/**
 * sanitizeBookmarkItem(raw, idx, options)：將單筆書籤清理成統一的 NeDB 儲存格式。
 * 與 POST /api/user/bookmarks 整批模式共用，確保匯入與一般同步的欄位規則完全一致。
 * A6 第 3 點修正：保留合法的 lastVisited 與 updatedAt（不合法或缺值設為 null）。
 */
function sanitizeBookmarkItem(raw, idx = 0, options = {}) {
    const b = raw && typeof raw === 'object' ? raw : {};
    const nowIso = options.nowIso || new Date().toISOString();
    const baseTs = options.baseTs || Date.now();
    const url = String(b.url || '').trim().slice(0, 4000);
    const rawCat = typeof b.category === 'string' ? b.category.trim() : '';
    const category = (rawCat || options.defaultCategory || 'web').slice(0, 40);

    return {
        id: String(b.id || '').replace(/[^\w-]/g, '') || ('bm_' + (baseTs + idx)),
        title: String(b.title || '未命名網頁').trim().slice(0, 500) || '未命名網頁',
        url,
        category,
        tags: cleanTags(b.tags),
        cover: String(b.cover || b.coverUrl || ''),
        desc: String(b.desc || b.description || ''),
        pinned: !!b.pinned,
        clicks: Math.max(0, parseInt(b.clicks, 10) || 0),
        createdAt: sanitizeIsoTimestamp(b.createdAt) || (typeof b.createdAt === 'string' && b.createdAt.trim() ? b.createdAt.trim() : nowIso),
        lastVisited: sanitizeIsoTimestamp(b.lastVisited),
        updatedAt: sanitizeIsoTimestamp(b.updatedAt),
        // 階段 3A：稍後閱讀、主題書架、公開書架單項覆寫
        readLater: b.readLater === true,
        readLaterAt: b.readLater === true ? (sanitizeIsoTimestamp(b.readLaterAt) || nowIso) : null,
        shelves: cleanShelfIds(b.shelves),
        publicOverride: VALID_PUBLIC_OVERRIDES.has(b.publicOverride) ? b.publicOverride : null,
        // 階段 3B：AI 摘要（由 /api/ai/summarize 寫入，整批同步時要原樣保留）
        aiSummary: cleanAiSummary(b.aiSummary)
    };
}

// 階段 3A 新增的書籤欄位：單筆模式（篡改猴快速收藏）更新同網址時，請求沒帶的欄位要保留原值。
// readLaterAt 跟著 readLater 走（兩者視為一組），所以只列 readLater。
const PHASE3_BOOKMARK_FIELDS = ['readLater', 'shelves', 'publicOverride', 'aiSummary'];

/**
 * mergeSingleBookmarkUpdate(prev, raw, cleaned)：單筆模式更新已存在的網址時合併新舊資料。
 *  - cleaned 是 sanitizeBookmarkItem(raw) 的結果，沒帶的欄位已被填成預設值，
 *    所以 PHASE3_BOOKMARK_FIELDS 只有 raw 真的有帶（!== undefined）才覆蓋，否則保留 prev 的值；
 *  - lastVisited 沒帶時保留原本的上次閱覽紀錄（沿用原本行為）。
 */
function mergeSingleBookmarkUpdate(prev, raw, cleaned) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const old = prev && typeof prev === 'object' ? prev : {};
    const merged = { ...old, ...cleaned };
    for (const key of PHASE3_BOOKMARK_FIELDS) {
        if (src[key] !== undefined) continue;
        if (key === 'readLater') {
            merged.readLater = old.readLater === true;
            merged.readLaterAt = merged.readLater ? (old.readLaterAt || null) : null;
        } else if (old[key] !== undefined) {
            merged[key] = old[key];
        }
    }
    merged.lastVisited = cleaned.lastVisited || old.lastVisited || null;
    // 同一本書再收藏一次不是新書：沿用原本的 id、入館時間與點擊次數（id 換掉會讓閱覽檯、AI 摘要、繼續閱讀找不到這本書）；
    // 釘選沒帶就保留原值。
    if (old.id) merged.id = old.id;
    if (old.createdAt) merged.createdAt = old.createdAt;
    merged.clicks = Math.max(Number(old.clicks) || 0, cleaned.clicks || 0);
    if (src.pinned === undefined && old.pinned !== undefined) merged.pinned = !!old.pinned;
    return merged;
}

// ==========================================
// 3. 網址正規化與去重工具
// ==========================================

/**
 * normalizeBookmarkUrl(urlStr)：產生用於「判斷書籤是否重複」的正規化網址鍵值。
 * 依規格 A3 第 6 點：
 *  1) 去掉 # 片段（hash）
 *  2) 去掉所有 utm_* 行銷追蹤參數（不分大小寫）
 *  3) 去掉路徑結尾的 /（讓 https://example.com/ 與 https://example.com 視為同一個網址）
 */
function normalizeBookmarkUrl(urlStr) {
    const trimmed = String(urlStr || '').trim();
    if (!trimmed) return '';
    try {
        const u = new URL(trimmed);
        u.hash = '';

        // 收集所有 utm_* 參數鍵再刪除（避免邊迭代邊刪除遺漏）
        const keysToDelete = [];
        for (const key of u.searchParams.keys()) {
            if (/^utm_/i.test(key)) keysToDelete.push(key);
        }
        for (const key of keysToDelete) {
            u.searchParams.delete(key);
        }

        const cleanPath = u.pathname.replace(/\/+$/, '');
        const searchStr = u.searchParams.toString();
        return `${u.protocol}//${u.host}${cleanPath}${searchStr ? `?${searchStr}` : ''}`;
    } catch (_) {
        return trimmed.replace(/#.*$/, '').replace(/\/+$/, '');
    }
}

// ==========================================
// 4. Netscape 書籤 HTML 解析器（Chrome / Edge / Firefox / Safari）
// ==========================================

/**
 * decodeHtmlEntities(str)：將 HTML 實體碼還原成原本字元（&amp; 放最後避免雙重解碼）。
 */
function decodeHtmlEntities(str) {
    if (!str) return '';
    return String(str)
        .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
            const cp = parseInt(hex, 16);
            return Number.isFinite(cp) && cp >= 0 && cp <= 0x10FFFF ? String.fromCodePoint(cp) : '';
        })
        .replace(/&#(\d+);/g, (_, dec) => {
            const cp = parseInt(dec, 10);
            return Number.isFinite(cp) && cp >= 0 && cp <= 0x10FFFF ? String.fromCodePoint(cp) : '';
        })
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#0*39;|&apos;/gi, "'")
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&');
}

/**
 * parseTagAttributes(attrStr)：解析 HTML 標籤內的屬性（支援雙引號、單引號與無引號），鍵名一律轉小寫。
 */
function parseTagAttributes(attrStr) {
    const attrs = {};
    if (!attrStr) return attrs;
    const re = /([a-zA-Z0-9_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
    let m;
    while ((m = re.exec(attrStr)) !== null) {
        const key = m[1].toLowerCase();
        const val = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : m[4]);
        attrs[key] = decodeHtmlEntities(val || '');
    }
    return attrs;
}

/**
 * unixSecondsToIso(rawVal)：將 Netscape 書籤的 ADD_DATE（Unix 秒數）轉成 ISO 時間字串。
 */
function unixSecondsToIso(rawVal) {
    if (rawVal === undefined || rawVal === null || rawVal === '') return null;
    const n = Number(String(rawVal).trim());
    if (!Number.isFinite(n) || n <= 0) return null;
    // 標準 Netscape 格式為 Unix 秒；若數值大於 1e12 視為毫秒相容處理
    const ms = n > 1e12 ? n : n * 1000;
    const d = new Date(ms);
    return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}

/**
 * parseNetscapeBookmarks(html, folderAsTag)：以堆疊方式掃描 Netscape 書籤 HTML，
 * 追蹤每個 <H3> 資料夾與對應的 <DL>...</DL> 範圍，解析出所有 <A HREF ADD_DATE> 書籤項目。
 *
 * 為什麼用掃描器而不用一般 HTML DOM 解析：
 *   瀏覽器匯出的 Netscape 格式刻意不閉合 <DT>、<DD>、<p>，部分嚴格 DOM 解析器容易把資料夾階層判錯；
 *   直接依標籤出現順序維護 folderStack，可以穩定支援 Chrome / Edge / Firefox / Safari 的匯出檔。
 */
function parseNetscapeBookmarks(html, folderAsTag = true) {
    const items = [];
    const folderStack = [];
    let pendingFolder = null;
    let lastItem = null;

    // 依序比對 <H3>...</H3>、<DL>、</DL>、<A ...>...</A>、<DD>...
    const tokenRe = /<h3\b[^>]*>([\s\S]*?)<\/h3>|<dl\b[^>]*>|<\/dl>|<a\b([^>]*)>([\s\S]*?)<\/a>|<dd\b[^>]*>([^<]*)/gi;
    let m;
    while ((m = tokenRe.exec(html)) !== null) {
        const full = m[0];
        const lowerStart = full.slice(0, 4).toLowerCase();

        if (lowerStart.startsWith('<h3')) {
            // 記錄下一個 <DL> 所代表的資料夾名稱（去掉內部多餘標籤與空白）
            const folderName = decodeHtmlEntities(m[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
            pendingFolder = folderName || null;
            lastItem = null;
        } else if (lowerStart.startsWith('<dl')) {
            // 進入資料夾清單：推入待處理的資料夾名稱（無名稱也推入空字串，讓 </DL> 彈出時成對）
            folderStack.push(pendingFolder || '');
            pendingFolder = null;
            lastItem = null;
        } else if (lowerStart === '</dl') {
            if (folderStack.length > 0) folderStack.pop();
            pendingFolder = null;
            lastItem = null;
        } else if (lowerStart.startsWith('<a')) {
            const attrs = parseTagAttributes(m[2]);
            const href = String(attrs.href || '').trim();
            const rawTitle = decodeHtmlEntities(m[3].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
            const createdAt = unixSecondsToIso(attrs.add_date);

            // 組合標籤：資料夾階層（若啟用 folderAsTag 且非根資料夾）＋ Firefox 匯出的 TAGS 屬性
            const tags = [];
            if (folderAsTag) {
                for (const folder of folderStack) {
                    if (!folder) continue;
                    if (IGNORED_ROOT_FOLDERS.has(folder.toLowerCase())) continue;
                    tags.push(folder);
                }
            }
            if (attrs.tags) {
                attrs.tags.split(/[,，]+/).forEach(t => {
                    const clean = t.trim();
                    if (clean) tags.push(clean);
                });
            }

            const item = {
                title: rawTitle || href || '未命名網頁',
                url: href,
                tags,
                desc: '',
                createdAt
            };
            items.push(item);
            lastItem = item;
        } else if (lowerStart.startsWith('<dd')) {
            // Firefox 匯出常在 <A> 下方緊接 <DD> 作為備註
            if (lastItem && m[4]) {
                const desc = decodeHtmlEntities(m[4]).replace(/\s+/g, ' ').trim();
                if (desc && !lastItem.desc) lastItem.desc = desc.slice(0, 1000);
            }
        }
    }

    return items;
}

// ==========================================
// 5. 匯入主流程（格式偵測 → 清理驗證 → 去重合併）
// ==========================================

/**
 * detectImportFormat(content, requestedFormat)：決定解析格式。
 * format === 'auto' 時，只要開頭含 <!DOCTYPE NETSCAPE-Bookmark-file-1> 或內容含 <DT><A 就視為瀏覽器書籤 HTML，否則當 JSON。
 */
function detectImportFormat(content, requestedFormat) {
    if (requestedFormat === 'netscape-html' || requestedFormat === 'json') {
        return requestedFormat;
    }
    const sample = String(content || '').slice(0, 8192);
    if (/<!DOCTYPE\s+NETSCAPE-Bookmark-file-1/i.test(sample) || /<dt\b[^>]*>\s*<a\b/i.test(content)) {
        return 'netscape-html';
    }
    return 'json';
}

/**
 * processBookmarkImport(params)：執行完整匯入運算（不直接碰資料庫，方便 preview 與 merge 共用）。
 * @param {object} params
 * @param {string} params.format         'auto' | 'netscape-html' | 'json'
 * @param {string} params.content        匯入檔案原始文字（上限 5MB）
 * @param {string} params.mode           'preview' | 'merge'
 * @param {boolean} params.folderAsTag   HTML 資料夾是否轉為標籤（預設 true）
 * @param {Array} params.existingBookmarks 使用者既有書籤陣列（訪客預覽時為空陣列）
 */
function processBookmarkImport({ format = 'auto', content, mode = 'preview', folderAsTag = true, existingBookmarks = [] }) {
    if (typeof content !== 'string' || !content.trim()) {
        return { ok: false, statusCode: 400, error: '請提供匯入檔案內容（content）' };
    }
    if (Buffer.byteLength(content, 'utf8') > MAX_IMPORT_CONTENT_BYTES) {
        return { ok: false, statusCode: 413, error: '匯入內容超過 5MB 上限' };
    }
    if (!['auto', 'netscape-html', 'json'].includes(format)) {
        return { ok: false, statusCode: 400, error: '不支援的匯入格式（僅支援 auto、netscape-html、json）' };
    }
    if (!['preview', 'merge'].includes(mode)) {
        return { ok: false, statusCode: 400, error: '不支援的匯入模式（僅支援 preview、merge）' };
    }

    const detectedFormat = detectImportFormat(content, format);
    let rawItems = [];

    if (detectedFormat === 'netscape-html') {
        rawItems = parseNetscapeBookmarks(content, !!folderAsTag);
    } else {
        let parsed;
        try {
            parsed = JSON.parse(content);
        } catch (_) {
            return { ok: false, statusCode: 400, error: 'JSON 格式錯誤，無法解析匯入內容' };
        }
        if (Array.isArray(parsed)) {
            rawItems = parsed;
        } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.bookmarks)) {
            rawItems = parsed.bookmarks;
        } else {
            return { ok: false, statusCode: 400, error: 'JSON 結構不符，應為書籤陣列或包含 bookmarks 陣列的物件' };
        }
    }

    // 複製既有書籤，避免直接修改原陣列物件
    const mergedExisting = (Array.isArray(existingBookmarks) ? existingBookmarks : []).map(b => ({
        ...b,
        tags: Array.isArray(b.tags) ? [...b.tags] : []
    }));

    // 建立「正規化網址 -> 既有書籤索引」對照表，用於 O(1) 去重
    const existingByNormUrl = new Map();
    for (let i = 0; i < mergedExisting.length; i++) {
        const norm = normalizeBookmarkUrl(mergedExisting[i].url);
        if (norm && !existingByNormUrl.has(norm)) {
            existingByNormUrl.set(norm, i);
        }
    }

    const skippedReasons = [];
    const recordSkip = (url, reason) => {
        if (skippedReasons.length < MAX_SKIPPED_REASONS) {
            skippedReasons.push({ url: String(url || '').slice(0, 300), reason });
        }
    };

    let added = 0;
    let updated = 0;
    let skipped = 0;
    const newItems = [];
    const pendingByNormUrl = new Map(); // 防止同一份匯入檔裡自己重複出現同一個網址
    const updatedExistingIndices = new Set(); // 避免同一筆既有書籤被算成更新多次
    const baseTs = Date.now();
    const nowIso = new Date(baseTs).toISOString();

    // 超過單次 3,000 筆的部分一律略過並回報
    const processCount = Math.min(rawItems.length, MAX_IMPORT_ITEMS);
    if (rawItems.length > MAX_IMPORT_ITEMS) {
        const excess = rawItems.length - MAX_IMPORT_ITEMS;
        for (let i = MAX_IMPORT_ITEMS; i < rawItems.length; i++) {
            const rawUrl = rawItems[i] && typeof rawItems[i] === 'object' ? rawItems[i].url : '';
            recordSkip(rawUrl, `超過單次匯入上限（最多 ${MAX_IMPORT_ITEMS} 筆）`);
        }
        skipped += excess;
    }

    for (let i = 0; i < processCount; i++) {
        const raw = rawItems[i];
        if (!raw || typeof raw !== 'object') {
            skipped++;
            recordSkip('', '項目格式無效');
            continue;
        }

        const rawUrl = String(raw.url || '').trim();
        if (!rawUrl) {
            skipped++;
            recordSkip('', '缺少網址');
            continue;
        }

        // 匯入不會對外連線，只驗基本網址格式（new URL 可解析、協定限 http/https、不含帳號密碼），不擋 localhost 或內網位址
        try {
            assertImportUrl(rawUrl);
        } catch (err) {
            skipped++;
            recordSkip(rawUrl, err.message || '網址格式無效');
            continue;
        }

        const resolvedCategory = normalizeImportCategory(raw.category, rawUrl);
        const cleaned = sanitizeBookmarkItem(
            { ...raw, category: resolvedCategory },
            i,
            { defaultCategory: resolvedCategory, baseTs, nowIso }
        );
        const normUrl = normalizeBookmarkUrl(cleaned.url);

        // 情況 A：該網址已存在於帳號既有書籤 → 保留原資料，只把新標籤併進去
        if (existingByNormUrl.has(normUrl)) {
            const existIdx = existingByNormUrl.get(normUrl);
            const target = mergedExisting[existIdx];
            const existingTagSet = new Set(target.tags || []);
            let addedAnyTag = false;

            for (const tag of cleaned.tags) {
                if (!existingTagSet.has(tag) && target.tags.length < MAX_TAGS_PER_BOOKMARK) {
                    target.tags.push(tag);
                    existingTagSet.add(tag);
                    addedAnyTag = true;
                }
            }

            if (addedAnyTag) {
                if (!updatedExistingIndices.has(existIdx)) {
                    updatedExistingIndices.add(existIdx);
                    updated++;
                } else {
                    skipped++;
                    recordSkip(cleaned.url, '匯入檔案內重複網址（已合併標籤）');
                }
            } else {
                skipped++;
                recordSkip(cleaned.url, '重複網址（無新標籤可合併）');
            }
            continue;
        }

        // 情況 B：同一份匯入檔內已出現過相同網址 → 只把標籤合併到該待新增項目
        if (pendingByNormUrl.has(normUrl)) {
            const pendingItem = pendingByNormUrl.get(normUrl);
            const tagSet = new Set(pendingItem.tags);
            for (const tag of cleaned.tags) {
                if (!tagSet.has(tag) && pendingItem.tags.length < MAX_TAGS_PER_BOOKMARK) {
                    pendingItem.tags.push(tag);
                    tagSet.add(tag);
                }
            }
            skipped++;
            recordSkip(cleaned.url, '匯入檔案內重複網址（已合併標籤）');
            continue;
        }

        // 情況 C：全新書籤，先檢查匯入後帳號總數是否超過 10,000 上限
        if (mergedExisting.length + newItems.length >= MAX_TOTAL_BOOKMARKS) {
            skipped++;
            recordSkip(cleaned.url, `超過帳號書籤總數上限（最多 ${MAX_TOTAL_BOOKMARKS} 筆）`);
            continue;
        }

        newItems.push(cleaned);
        pendingByNormUrl.set(normUrl, cleaned);
        added++;
    }

    // 合併順序：新書籤放最前面，既有書籤維持原本順序接在後面
    const mergedBookmarks = [...newItems, ...mergedExisting];

    return {
        ok: true,
        statusCode: 200,
        detectedFormat,
        added,
        updated,
        skipped,
        skippedReasons,
        total: mergedBookmarks.length,
        mergedBookmarks,
        // preview 模式回傳清理後的新書籤清單（訪客可直接寫入 sessionStorage）
        previewItems: newItems
    };
}

module.exports = {
    MAX_IMPORT_CONTENT_BYTES,
    MAX_IMPORT_ITEMS,
    MAX_TOTAL_BOOKMARKS,
    VALID_CATEGORIES,
    assertImportUrl,
    sanitizeIsoTimestamp,
    sanitizeBookmarkItem,
    mergeSingleBookmarkUpdate,
    normalizeBookmarkUrl,
    inferCategoryFromUrl,
    normalizeImportCategory,
    parseNetscapeBookmarks,
    processBookmarkImport
};
