/**
 * 【檔案總說明】api/reader.js —— 站內開啟檢查、正文抽取與非 AI 摘要模組（階段 1：A1、A2）
 *
 * 這個模組負責什麼：
 *   1) A1（正文抽取與非 AI 摘要）：匯出 extractArticle(url)，透過 safeFetchText 安全抓取網頁，
 *      以 linkedom + @mozilla/readability 抽取文章正文，轉成「純文字區塊陣列（blocks）」，
 *      並以規則式演算法產出非 AI 摘要（優先使用 meta description，否則用詞頻＋位置加權抽取前 3 句）。
 *      任何情況都不回傳對方網站的原始 HTML，以杜絕 XSS 與整頁代理風險。
 *   2) A2（站內開啟檢查與閱讀模式 API）：匯出 handleReaderRoute(req, res)，提供兩支免登入但有限流的 API：
 *      - GET /api/reader/check?url=...   ：判斷該網址該用影片官方嵌入（video）、iframe 嵌入（embed）、
 *                                          站內閱讀模式（reader）或另開新分頁（external）。
 *      - GET /api/reader/extract?url=... ：直接回傳 A1 的純文字文章結構與非 AI 摘要。
 *
 * 怎麼被接上：
 *   server.js 的 API_ROUTES 加上 [['/api/reader'], handleReaderRoute]。
 *
 * 安全設計重點（方便跟老師說明）：
 *   1) SSRF 防護：所有對外連線一律經 api/safe-fetch.js（assertUrlShape + safeFetchText），
 *      擋掉本機（127.0.0.1、::1）、內網、雲端 metadata（169.254.169.254）與轉址到內網的攻擊；
 *      被擋下時一律回傳 403 與統一訊息，不洩漏內部網路資訊。
 *   2) 速率限制：本 API 開放訪客使用，為防止伺服器被當成免費爬蟲跳板，限制同一 IP 每分鐘最多 20 次請求，
 *      超過回 429 Too Many Requests。
 *   3) 不做整頁代理：只回傳整理後的純文字區塊與中繼資料，不回傳任何 HTML、script、style、圖片或連結標籤。
 *   4) 記憶體快取（LRU）：以「最後實際網址（跟過轉址後）」為鍵快取 30 分鐘、最多 200 筆，
 *      讓 /check 與 /extract 共用同一次抓取結果，既省流量又加快切換閱讀模式的速度。
 */

const { Readability } = require('@mozilla/readability');
const { parseHTML } = require('linkedom');
const { safeFetchText, assertUrlShape, UnsafeUrlError } = require('./safe-fetch');

// ==========================================
// 1. 常數設定（大小限制、快取策略、速率限制）
// ==========================================
const FETCH_TIMEOUT_MS = 8000;            // 對外抓網頁逾時：8 秒
const FETCH_MAX_BYTES = 2 * 1024 * 1024;  // 對外抓網頁大小上限：2 MB
const MIN_ARTICLE_CHARS = 200;            // 正文最低字數門檻（少於 200 字視為無正文）
const MAX_BLOCKS = 400;                   // 最多回傳 400 個純文字區塊
const MAX_TOTAL_CHARS = 100000;           // 全文最多 100,000 字元
const SUMMARY_MAX_CHARS = 300;            // 摘要總長上限：300 字元
const META_DESC_MIN_CHARS = 40;           // meta description 至少 40 字才直接採用

// LRU 記憶體快取設定：30 分鐘、最多 200 筆（以最終網址為鍵）
const CACHE_TTL_MS = 30 * 60 * 1000;
const CACHE_MAX_ENTRIES = 200;
const pageCache = new Map();     // key: finalUrl -> { finalUrl, status, headers, isHtml, pageTitle, article, cachedAt }
const urlAliasMap = new Map();   // key: requestedUrl -> { finalUrl, cachedAt }（讓轉址前的網址也能命中快取）

// 速率限制設定：同一 IP 每分鐘最多 20 次（/check 與 /extract 共用額度）
const READER_RATE_WINDOW_MS = 60 * 1000;
const READER_RATE_MAX = 20;
const readerRateHits = new Map(); // key: ip -> 時間戳陣列

// 安全阻擋時的統一錯誤訊息（刻意不洩漏內網 IP 或 DNS 細節）
const UNSAFE_URL_MESSAGE = '該網址不允許透過伺服器存取';

// 允許抽取正文的 MIME 類型白名單（只處理 HTML / XHTML）
const ALLOWED_HTML_TYPES = new Set(['text/html', 'application/xhtml+xml']);

// 階段 6 第 17 項：維基百科等頁面的參考文獻、導航框、資訊框不算正文，摘要會挑到「（原始內容存檔於…）」或表格列
// 解析前先從 DOM 拿掉這些元素（閱讀模式也一起乾淨）
const NON_CONTENT_SELECTORS = [
    'sup.reference', '.mw-editsection', '.reflist', '.references', 'ol.references', '.mw-references-wrap',
    '.navbox', '.vertical-navbox', '.catlinks', '.infobox', '.metadata', '.ambox', '.hatnote', '.noprint',
    '.mw-cite-backlink', '#toc', '.toc', '.sistersitebox', '.portal-bar'
].join(',');
// 這些標題之後的區塊（參考文獻、外部連結…）一律不算正文
const REF_HEADING_RE = /^(參考(文獻|資料|來源)|参考(文献|资料|来源)|參見|参见|注釋|注释|註釋|腳注|脚注|外部連結|外部链接|延伸閱讀|延伸阅读|相關條目|相关条目|References|External links|See also|Notes|Further reading|Bibliography|Sources|参考文献|関連項目|外部リンク|脚注|出典)\s*$/i;
// 摘要不採用的樣板句（參考文獻、存檔說明）與引用標記
const BOILERPLATE_SENTENCE_RE = /原始內容存檔|原始内容存档|存檔副本|存档副本|Archived from the original|檢索日期|访问日期|檢閱日期|Retrieved \d|ISBN[ \d-]/i;
const CITATION_MARK_RE = /\[(?:\d+|[a-z]|註\s*\d+|注\s*\d+|note\s*\d+|來源請求|来源请求|需要更新|citation needed)\]/gi;

// 抽取純文字時應完全忽略的 HTML 標籤（不輸出腳本、樣式、圖片、嵌入物件與表單）
const SKIP_TAGS = new Set([
    'script', 'style', 'noscript', 'template', 'iframe', 'svg', 'math',
    'img', 'picture', 'source', 'video', 'audio', 'canvas', 'object', 'embed',
    'form', 'button', 'input', 'select', 'textarea', 'option'
]);

// 抽取純文字時會產生獨立段落的區塊標籤
const HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
const CONTAINER_BLOCK_TAGS = new Set([
    'div', 'section', 'article', 'main', 'aside', 'header', 'footer', 'nav',
    'ul', 'ol', 'dl', 'dt', 'dd', 'figure', 'figcaption', 'details', 'summary',
    'table', 'thead', 'tbody', 'tfoot', 'address', 'hgroup'
]);

// 常見虛詞表（給非 AI 抽取式摘要計算詞頻時過濾，避免「的」「the」等高頻虛詞拉高無意義句子的分數）
const CJK_STOP_CHARS = new Set([
    '的', '了', '在', '是', '我', '有', '和', '就', '不', '人', '都', '一', '上', '也',
    '很', '到', '說', '要', '去', '你', '會', '著', '看', '好', '這', '那', '之', '與',
    '及', '為', '以', '於', '而', '但', '或', '從', '對', '把', '被', '讓', '給', '用',
    '可', '他', '她', '它', '們', '其', '所', '中', '來', '下', '個', '時', '後', '前',
    'の', 'に', 'は', 'を', 'た', 'が', 'で', 'て', 'と', 'し', 'れ', 'さ', 'も', 'な', 'や', 'か'
]);
const CJK_STOP_BIGRAMS = new Set([
    '一個', '沒有', '可以', '這個', '那個', '我們', '他們', '她們', '如果', '因為',
    '所以', '但是', '而且', '或者', '以及', '進行', '相關', '自己', '已經', '還是',
    '就是', '不是', '都是', '也是', '可能', '應該', '需要', '透過', '使用', '提供',
    '表示', '指出', '認為', '目前', '現在', '今天', '這裡', '那裡', '什麼', '怎麼',
    'ある', 'いる', 'する', 'こと', 'これ', 'それ', 'ため', 'よう', 'もの', 'など'
]);
const EN_STOP_WORDS = new Set([
    'the', 'and', 'for', 'that', 'with', 'this', 'from', 'are', 'was', 'were',
    'have', 'has', 'had', 'not', 'but', 'you', 'all', 'can', 'her', 'his', 'one',
    'our', 'out', 'they', 'them', 'their', 'what', 'when', 'where', 'which', 'who',
    'will', 'would', 'there', 'been', 'into', 'more', 'some', 'than', 'then', 'only',
    'also', 'about', 'after', 'before', 'over', 'such', 'through', 'just', 'like',
    'very', 'your', 'its', 'it', 'is', 'in', 'to', 'of', 'on', 'at', 'by', 'as',
    'or', 'an', 'be', 'if', 'no', 'so', 'up', 'do', 'my', 'we', 'he', 'me', 'she',
    'could', 'should', 'may', 'might', 'must', 'being', 'between', 'both', 'each',
    'other', 'these', 'those', 'under', 'while', 'how', 'why', 'any', 'most', 'many'
]);

// ==========================================
// 2. 共用工具函式（回應、限流、LRU 快取、文字清理）
// ==========================================

/**
 * sendJson(res, statusCode, payload)：統一輸出同源 JSON 回應（不開放跨網域 CORS，避免被外部網站當成抓網頁代理）。
 */
function sendJson(res, statusCode, payload, extraHeaders = {}) {
    if (res.writableEnded) return;
    res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        ...extraHeaders
    });
    res.end(JSON.stringify(payload));
}

/**
 * isReaderRateLimited(req)：滑動視窗速率限制（同 IP 每分鐘最多 20 次）。
 * 使用記憶體 Map 記錄每個 IP 在過去 60 秒內的請求時間戳；超過 5,000 個不同 IP 時自動清理過期項目避免記憶體膨脹。
 */
function isReaderRateLimited(req) {
    const ip = String((req.socket && req.socket.remoteAddress) || 'unknown');
    const now = Date.now();
    const hits = (readerRateHits.get(ip) || []).filter(t => now - t < READER_RATE_WINDOW_MS);
    hits.push(now);
    readerRateHits.set(ip, hits);

    if (readerRateHits.size > 5000) {
        for (const [k, list] of readerRateHits.entries()) {
            const valid = list.filter(t => now - t < READER_RATE_WINDOW_MS);
            if (valid.length === 0) readerRateHits.delete(k);
            else readerRateHits.set(k, valid);
        }
        if (readerRateHits.size > 5000) readerRateHits.clear();
    }
    return hits.length > READER_RATE_MAX;
}

/**
 * isUnsafeUrlError(err)：判斷錯誤是否由 SSRF / 不安全網址檢查所拋出。
 */
function isUnsafeUrlError(err) {
    if (!err) return false;
    if (err instanceof UnsafeUrlError) return true;
    const msg = String(err.message || '');
    return /本機或內網|內網位址|只允許 http|網址格式無效|網址不可包含帳號密碼|轉址網址格式無效/.test(msg);
}

/**
 * getCachedEntry(url)：查詢 LRU 快取（支援先透過 alias 對應到轉址後的最終網址）。
 * 命中且未過期時，會把該鍵重新插入 Map 尾端以更新 LRU 順序。
 */
function getCachedEntry(url) {
    const now = Date.now();
    let key = url;
    const alias = urlAliasMap.get(url);
    if (alias) {
        if (now - alias.cachedAt < CACHE_TTL_MS) {
            key = alias.finalUrl;
        } else {
            urlAliasMap.delete(url);
        }
    }

    const entry = pageCache.get(key);
    if (!entry) return null;
    if (now - entry.cachedAt >= CACHE_TTL_MS) {
        pageCache.delete(key);
        return null;
    }
    // 更新 LRU：刪除再重新插入，使最新使用到的項目排在最後面
    pageCache.delete(key);
    pageCache.set(key, entry);
    return entry;
}

/**
 * setCachedEntry(requestedUrl, entry)：將抓取與解析結果寫入 LRU 快取（以最後網址 finalUrl 為鍵）。
 * 超過 CACHE_MAX_ENTRIES（200 筆）時，淘汰最久未使用的第一筆。
 */
function setCachedEntry(requestedUrl, entry) {
    const key = entry.finalUrl;
    if (pageCache.has(key)) pageCache.delete(key);
    pageCache.set(key, entry);

    while (pageCache.size > CACHE_MAX_ENTRIES) {
        const oldestKey = pageCache.keys().next().value;
        pageCache.delete(oldestKey);
    }

    if (requestedUrl && requestedUrl !== key) {
        if (urlAliasMap.has(requestedUrl)) urlAliasMap.delete(requestedUrl);
        urlAliasMap.set(requestedUrl, { finalUrl: key, cachedAt: entry.cachedAt });
        while (urlAliasMap.size > CACHE_MAX_ENTRIES * 2) {
            const oldestAlias = urlAliasMap.keys().next().value;
            urlAliasMap.delete(oldestAlias);
        }
    }
}

/**
 * cleanInlineText(raw)：清理一般區塊文字——去掉所有控制字元（含零寬字元外的 C0/C1 控制碼），
 * 並將連續空白（含換行、Tab、不斷行空白 \u00A0）合併成單一空白。
 */
function cleanInlineText(raw) {
    if (!raw) return '';
    return String(raw)
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, '')
        .replace(/[\s\u00A0]+/g, ' ')
        .trim();
}

/**
 * cleanPreText(raw)：清理程式碼區塊（<pre>）文字——移除控制字元、合併連續水平空白，
 * 同時保留基本換行結構讓程式碼在閱讀模式仍可辨讀。
 */
function cleanPreText(raw) {
    if (!raw) return '';
    return String(raw)
        .replace(/\r\n?/g, '\n')
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, '')
        .split('\n')
        .map(line => line.replace(/[ \t\u00A0]+/g, ' ').trim())
        .filter(Boolean)
        .join('\n')
        .trim();
}

/**
 * truncateText(text, maxLen)：將文字安全截斷到 maxLen 字元以內（超過時尾端補省略號）。
 */
function truncateText(text, maxLen) {
    if (!text) return '';
    if (text.length <= maxLen) return text;
    return text.slice(0, Math.max(0, maxLen - 1)).trimEnd() + '…';
}

// ==========================================
// 3. A1：DOM 轉純文字區塊與非 AI 摘要演算法
// ==========================================

/**
 * readPageMetadata(doc)：在 Readability 修改 DOM 之前，先讀取原頁面的中繼資訊
 * （title、og:site_name、meta description、og:description、lang）。
 */
function readPageMetadata(doc) {
    const metaDesc = [];
    let ogDesc = '';
    let ogSiteName = '';
    let ogTitle = '';
    let metaLang = '';

    const metas = doc.getElementsByTagName ? doc.getElementsByTagName('meta') : [];
    for (let i = 0; i < metas.length; i++) {
        const m = metas[i];
        const name = String(m.getAttribute('name') || '').trim().toLowerCase();
        const prop = String(m.getAttribute('property') || '').trim().toLowerCase();
        const httpEquiv = String(m.getAttribute('http-equiv') || '').trim().toLowerCase();
        const content = cleanInlineText(m.getAttribute('content') || '');
        if (!content) continue;

        if (name === 'description') metaDesc.push(content);
        if (prop === 'og:description' || name === 'og:description') {
            if (!ogDesc) ogDesc = content;
        }
        if (prop === 'og:site_name' || name === 'og:site_name') {
            if (!ogSiteName) ogSiteName = content;
        }
        if (prop === 'og:title' || name === 'og:title') {
            if (!ogTitle) ogTitle = content;
        }
        if (httpEquiv === 'content-language' && !metaLang) {
            metaLang = content.split(',')[0].trim();
        }
    }

    const titleEl = doc.getElementsByTagName ? doc.getElementsByTagName('title')[0] : null;
    const pageTitle = cleanInlineText((titleEl && titleEl.textContent) || ogTitle || '');
    const htmlLang = cleanInlineText((doc.documentElement && doc.documentElement.getAttribute('lang')) || metaLang || '');

    // 挑選 meta description 或 og:description：優先用有達到 40 字門檻且較完整的那個
    const descCandidates = [...metaDesc, ogDesc].filter(Boolean);
    const preferredDesc = descCandidates.find(d => d.length >= META_DESC_MIN_CHARS) || descCandidates[0] || '';

    return {
        pageTitle,
        ogSiteName,
        metaDescription: preferredDesc,
        lang: htmlLang
    };
}

/**
 * collectPlainText(node, preserveNewlines)：遞迴收集節點底下的純文字，跳過 script/style/img 等不安全或非正文標籤。
 */
function collectPlainText(node, preserveNewlines = false) {
    if (!node) return '';
    if (node.nodeType === 3) return node.nodeValue || node.textContent || '';
    if (node.nodeType !== 1) return '';
    const tag = String(node.tagName || '').toLowerCase();
    if (SKIP_TAGS.has(tag)) return '';
    if (tag === 'br') return preserveNewlines ? '\n' : ' ';

    let out = '';
    const children = node.childNodes || [];
    for (let i = 0; i < children.length; i++) {
        out += collectPlainText(children[i], preserveNewlines);
    }
    return out;
}

/**
 * isBlockElement(node)：判斷一個 DOM 節點是否屬於會獨立成塊的元素。
 */
function isBlockElement(node) {
    if (!node || node.nodeType !== 1) return false;
    const tag = String(node.tagName || '').toLowerCase();
    return (
        HEADING_TAGS.has(tag) ||
        tag === 'p' ||
        tag === 'li' ||
        tag === 'blockquote' ||
        tag === 'pre' ||
        tag === 'tr' ||
        CONTAINER_BLOCK_TAGS.has(tag)
    );
}

/**
 * domToPlainBlocks(rootEl)：把 Readability 抽出的文章 DOM 轉成純文字區塊陣列：
 *   [{ type: 'h'|'p'|'li'|'quote'|'pre', text: '...' }]
 * 嚴格遵守上限：最多 400 塊、全文最多 100,000 字元，不輸出任何 HTML 標籤、圖片或連結。
 */
function domToPlainBlocks(rootEl) {
    const blocks = [];
    let totalChars = 0;

    function pushBlock(type, rawText) {
        if (blocks.length >= MAX_BLOCKS || totalChars >= MAX_TOTAL_CHARS) return;
        const text = type === 'pre' ? cleanPreText(rawText) : cleanInlineText(rawText);
        if (!text) return;

        // 避免相鄰兩塊出現完全相同的重複文字（部分網頁重複巢狀標籤造成）
        const prev = blocks[blocks.length - 1];
        if (prev && prev.type === type && prev.text === text) return;

        const remaining = MAX_TOTAL_CHARS - totalChars;
        const finalText = text.length > remaining ? text.slice(0, remaining) : text;
        if (!finalText) return;

        blocks.push({ type, text: finalText });
        totalChars += finalText.length;
    }

    function walk(node, defaultType = 'p') {
        if (!node || blocks.length >= MAX_BLOCKS || totalChars >= MAX_TOTAL_CHARS) return;

        if (node.nodeType === 3) {
            pushBlock(defaultType, node.nodeValue || node.textContent || '');
            return;
        }
        if (node.nodeType !== 1) return;

        const tag = String(node.tagName || '').toLowerCase();
        if (SKIP_TAGS.has(tag)) return;

        if (HEADING_TAGS.has(tag)) {
            pushBlock('h', collectPlainText(node, false));
            return;
        }
        if (tag === 'pre') {
            pushBlock('pre', collectPlainText(node, true));
            return;
        }
        if (tag === 'p') {
            pushBlock(defaultType === 'quote' ? 'quote' : 'p', collectPlainText(node, false));
            return;
        }
        if (tag === 'blockquote') {
            // 若引文內含多個區塊子節點（例如多個 <p>），逐段輸出為 quote；否則整塊輸出
            const children = Array.from(node.childNodes || []);
            const hasBlockChild = children.some(isBlockElement);
            if (!hasBlockChild) {
                pushBlock('quote', collectPlainText(node, false));
            } else {
                walkChildren(children, 'quote');
            }
            return;
        }
        if (tag === 'li') {
            // 列表項可能包著巢狀 <ul>/<ol>：先收集本層文字當作 li，再遞迴子列表
            const children = Array.from(node.childNodes || []);
            let inlineBuf = '';
            for (const child of children) {
                if (child.nodeType === 1) {
                    const childTag = String(child.tagName || '').toLowerCase();
                    if (childTag === 'ul' || childTag === 'ol') {
                        if (inlineBuf.trim()) {
                            pushBlock('li', inlineBuf);
                            inlineBuf = '';
                        }
                        walk(child, 'p');
                        continue;
                    }
                }
                inlineBuf += collectPlainText(child, false) + ' ';
            }
            if (inlineBuf.trim()) pushBlock('li', inlineBuf);
            return;
        }
        if (tag === 'tr') {
            // 表格列：各儲存格以「 | 」串成一段純文字，避免欄位黏在一起
            const cells = Array.from(node.childNodes || []).filter(c => {
                if (c.nodeType !== 1) return false;
                const ct = String(c.tagName || '').toLowerCase();
                return ct === 'td' || ct === 'th';
            });
            const rowText = cells.map(c => cleanInlineText(collectPlainText(c, false))).filter(Boolean).join(' | ');
            if (rowText) pushBlock(defaultType, rowText);
            return;
        }

        // 其他容器節點：將連續的行內節點合併成一個區塊，遇到區塊子元素就先沖出再遞迴
        walkChildren(Array.from(node.childNodes || []), defaultType);
    }

    function walkChildren(children, defaultType) {
        let inlineBuf = '';
        const flushInline = () => {
            if (inlineBuf.trim()) {
                pushBlock(defaultType, inlineBuf);
            }
            inlineBuf = '';
        };

        for (const child of children) {
            if (blocks.length >= MAX_BLOCKS || totalChars >= MAX_TOTAL_CHARS) break;
            if (isBlockElement(child)) {
                flushInline();
                walk(child, defaultType);
            } else {
                inlineBuf += collectPlainText(child, false);
            }
        }
        flushInline();
    }

    walk(rootEl, 'p');
    return blocks;
}

/**
 * splitSentences(blocks)：將純文字區塊切分成句子陣列（供抽取式摘要使用）。
 * 斷句規則：遇到中文句末標點（。！？）、英文感嘆號／問號（!?）或「英文句點＋空白/結尾」即斷句。
 */
function splitSentences(blocks) {
    // 優先取正文段落（p / quote / li），跳過程式碼 pre 與標題 h；若正文段落太少才退回全部區塊
    // 表格列（「 | 」串起來的儲存格）不當正文句子（第 17 項）
    const proseBlocks = blocks.filter(b => (b.type === 'p' || b.type === 'quote' || b.type === 'li') && !b.text.includes(' | '));
    const sourceBlocks = proseBlocks.length > 0 ? proseBlocks : blocks;

    const sentences = [];
    for (const blk of sourceBlocks) {
        const text = blk.text;
        if (!text) continue;

        // 在句末標點後插入暫存分隔符號 \u0000（先清理輸入時已保證不含 \u0000）：
        //  1) 中文與通用句末標點（。！？!?），連同緊接的右引號／右括號一起留在該句尾
        //  2) 英文句點「.」必須緊接空白才斷句，避免把 3.14 或 example.com 拆壞
        const marked = text
            .replace(/([。！？!?]+[」』”’"')）】]*)/g, '$1\u0000')
            .replace(/(\.[」』”’"')）】]*)(?=\s)/g, '$1\u0000');

        const parts = marked.split('\u0000');
        for (const rawPart of parts) {
            const cleaned = cleanInlineText(rawPart.replace(CITATION_MARK_RE, ''));
            if (!cleaned || BOILERPLATE_SENTENCE_RE.test(cleaned)) continue;
            sentences.push(cleaned);
            if (sentences.length >= 400) return sentences; // 限制參與評分的句數上限，確保效能穩定
        }
    }
    return sentences;
}

/**
 * tokenizeForSummary(sentence)：為抽取式摘要斷詞。
 *  - 中日韓文字（CJK）：取相鄰兩字（bigram），過濾掉純虛詞組合。
 *  - 英文／數字單字：取長度 ≥ 2 的小寫單字，過濾常見英文虛詞。
 */
function tokenizeForSummary(sentence) {
    const tokens = [];

    // 1. 中日文相鄰兩字（Bigram）
    const cjkRuns = sentence.match(/[\u3400-\u9FFF\u3040-\u30FF\uF900-\uFAFF]+/g) || [];
    for (const run of cjkRuns) {
        if (run.length < 2) continue;
        for (let i = 0; i < run.length - 1; i++) {
            const bg = run.slice(i, i + 2);
            if (CJK_STOP_BIGRAMS.has(bg)) continue;
            if (CJK_STOP_CHARS.has(bg[0]) && CJK_STOP_CHARS.has(bg[1])) continue;
            tokens.push(bg);
        }
    }

    // 2. 英文單字（轉小寫、濾虛詞）
    const enWords = sentence.toLowerCase().match(/[a-z][a-z0-9'-]{1,}/g) || [];
    for (const w of enWords) {
        const clean = w.replace(/^['-]+|['-]+$/g, '');
        if (clean.length < 2 || EN_STOP_WORDS.has(clean)) continue;
        tokens.push(clean);
    }

    return tokens;
}

/**
 * buildExtractiveSentences(blocks)：實作規格 A1 的非 AI 抽取式摘要演算法。
 * 計分公式：每句分數 = 詞頻分數（該句詞彙全域頻率總和 / sqrt(詞數 + 1)） + 位置加分（前 3 句分別依比例加分）。
 * 選出分數最高的 3 句，再依原文先後順序排列，並確保總長 ≤ 300 字。
 */
function buildExtractiveSentences(blocks) {
    const allSentences = splitSentences(blocks);
    // 過濾掉太短的碎句（< 8 字），除非全篇句數不到 3 句
    const candidates = allSentences.length >= 3
        ? allSentences.filter(s => s.length >= 8)
        : allSentences;
    const sentences = candidates.length > 0 ? candidates : allSentences;

    if (sentences.length === 0) return { text: '', sentences: [] };

    // 步驟 1：統計全篇詞頻（TF）
    const freq = new Map();
    const sentTokens = sentences.map(s => {
        const toks = tokenizeForSummary(s);
        for (const t of toks) {
            freq.set(t, (freq.get(t) || 0) + 1);
        }
        return toks;
    });

    // 步驟 2：計算每句的基礎詞頻分數（除以 sqrt(詞數+1) 平衡句長，避免超長句一面倒勝出）
    const tfScores = sentTokens.map(toks => {
        if (toks.length === 0) return 0;
        let sum = 0;
        for (const t of toks) sum += (freq.get(t) || 0);
        return sum / Math.sqrt(toks.length + 1);
    });
    const maxTfScore = tfScores.reduce((m, v) => (v > m ? v : m), 0) || 1;

    // 步驟 3：加上位置加分（前 3 句常為導言／主旨，依序給予 35%、25%、15% 加權）
    const positionWeights = [0.35, 0.25, 0.15];
    const scored = sentences.map((text, index) => {
        const posBonus = index < positionWeights.length ? maxTfScore * positionWeights[index] : 0;
        return { index, text, score: tfScores[index] + posBonus };
    });

    // 步驟 4：取分數最高的前 3 句，並還原成「原文順序」
    const top3 = scored
        .sort((a, b) => b.score - a.score || a.index - b.index)
        .slice(0, 3)
        .sort((a, b) => a.index - b.index);

    // 步驟 5：組裝摘要並控管總長度 ≤ 300 字
    const picked = [];
    let accLen = 0;
    for (const item of top3) {
        const sepLen = picked.length > 0 ? 1 : 0;
        if (accLen + sepLen + item.text.length <= SUMMARY_MAX_CHARS) {
            picked.push(item.text);
            accLen += sepLen + item.text.length;
        } else {
            const remain = SUMMARY_MAX_CHARS - accLen - sepLen;
            if (picked.length === 0 || remain >= 30) {
                picked.push(truncateText(item.text, Math.max(10, remain)));
            }
            break;
        }
    }

    // 中日文句尾已有全形標點時直接相接，英文句之間補一個空白
    let joined = '';
    for (const s of picked) {
        if (!joined) {
            joined = s;
        } else if (/[。！？]$/.test(joined)) {
            joined += s;
        } else {
            joined += ' ' + s;
        }
    }
    joined = truncateText(joined, SUMMARY_MAX_CHARS);

    return { text: joined, sentences: picked };
}

/**
 * buildSummary(metaDescription, blocks)：依規格決定摘要方式：
 *  1) 頁面有 meta[name=description] 或 og:description 且 ≥ 40 字 -> method: 'meta'（截 300 字），
 *     同時附上 extractive 的 sentences 當補充。
 *  2) 否則 -> method: 'extractive'，text 與 sentences 皆來自抽取式摘要。
 */
function buildSummary(metaDescription, blocks) {
    const extractive = buildExtractiveSentences(blocks);
    if (metaDescription && metaDescription.length >= META_DESC_MIN_CHARS) {
        return {
            method: 'meta',
            text: truncateText(metaDescription, SUMMARY_MAX_CHARS),
            sentences: extractive.sentences
        };
    }
    return {
        method: 'extractive',
        text: extractive.text,
        sentences: extractive.sentences
    };
}

/**
 * parseHtmlToArticle(html, finalUrl)：用 linkedom + @mozilla/readability 抽取文章並轉為純文字結構。
 */
function parseHtmlToArticle(html, finalUrl) {
    const safeHtml = typeof html === 'string' && html.trim() ? html : '<!DOCTYPE html><html><body></body></html>';
    let parsedDom = parseHTML(safeHtml);
    let doc = parsedDom && parsedDom.document;

    // 防呆：部分畸形 HTML 片段可能沒有根節點或 firstChild，Readability 建構子會需要它們
    if (!doc || !doc.documentElement || !doc.firstChild) {
        parsedDom = parseHTML(`<!DOCTYPE html><html><body>${safeHtml}</body></html>`);
        doc = parsedDom.document;
    }

    // 先讀取原始頁面的 meta / title / lang（因為 Readability.parse() 會改寫 DOM）
    const meta = readPageMetadata(doc);

    // 第 17 項：拿掉參考文獻、導航框、資訊框等非正文元素
    try {
        doc.querySelectorAll(NON_CONTENT_SELECTORS).forEach((el) => el.remove());
    } catch (_) {}

    // 提供 documentURI 給 Readability（包 try/catch 避免唯讀屬性丟錯）
    try {
        if (!doc.documentURI) {
            Object.defineProperty(doc, 'documentURI', { value: finalUrl, configurable: true });
        }
    } catch (_) {}

    let readable = null;
    try {
        // 使用自訂 serializer 直接回傳 DOM 節點，省去先轉 HTML 再重解析的成本
        const reader = new Readability(doc, { serializer: (el) => el });
        readable = reader.parse();
    } catch (_) {
        readable = null;
    }

    if (!readable || !readable.content) {
        return { pageTitle: meta.pageTitle, article: { ok: false, reason: 'no-article' } };
    }

    let blocks = domToPlainBlocks(readable.content);
    // 第 17 項：「參考文獻／外部連結／References…」這類標題之後都不是正文，整段截掉
    const refIdx = blocks.findIndex((b, i) => i > 0 && b.type === 'h' && REF_HEADING_RE.test(b.text));
    if (refIdx > 0) blocks = blocks.slice(0, refIdx);
    // 計算全文非空白字元數，未達 200 字視為沒有可閱讀正文
    const wordCount = blocks.reduce((sum, b) => sum + b.text.replace(/\s+/g, '').length, 0);
    if (blocks.length === 0 || wordCount < MIN_ARTICLE_CHARS) {
        return { pageTitle: cleanInlineText(readable.title || meta.pageTitle), article: { ok: false, reason: 'no-article' } };
    }

    const title = cleanInlineText(readable.title || meta.pageTitle || '');
    const siteName = cleanInlineText(meta.ogSiteName || readable.siteName || '');
    const byline = cleanInlineText(readable.byline || '');
    const lang = cleanInlineText(readable.lang || meta.lang || '');
    const summary = buildSummary(meta.metaDescription, blocks);
    const fetchedAt = new Date().toISOString();

    return {
        pageTitle: title || meta.pageTitle,
        article: {
            ok: true,
            url: finalUrl,
            title,
            siteName,
            byline,
            lang,
            blocks,
            wordCount,
            summary,
            fetchedAt
        }
    };
}

/**
 * fetchAndAnalyzePage(url)：A1 與 A2 共用的核心抓頁＋快取＋解析流程。
 *  1. 先用 assertUrlShape(url) 擋掉不合法或明顯的內網網址（同步丟 UnsafeUrlError）。
 *  2. 查 LRU 快取，命中直接回傳（30 分鐘內不必重複抓同一頁）。
 *  3. 用 safeFetchText 抓網頁（內含逐跳轉址與 DNS rebinding 防護）。
 *  4. 檢查 Content-Type 是否為 HTML / XHTML，是才跑 Readability 抽正文。
 *  5. 將結果（含最後一跳回應標頭 headers、最終網址 finalUrl、正文結果 article）寫入 LRU 快取。
 */
async function fetchAndAnalyzePage(url) {
    assertUrlShape(url);

    const cached = getCachedEntry(url);
    if (cached) return cached;

    const res = await safeFetchText(url, {
        timeoutMs: FETCH_TIMEOUT_MS,
        maxBytes: FETCH_MAX_BYTES
    });

    const finalUrl = res.url || url;
    const status = res.status || 0;
    const headers = res.headers || {};
    const rawCt = String(headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    const isHtml = ALLOWED_HTML_TYPES.has(rawCt);

    // 若目標網站回傳 4xx / 5xx 錯誤頁面，不快取（避免暫時故障被鎖 30 分鐘），
    // article 明確回報 http-error 與狀態碼，供 /extract 原樣回傳給前端
    if (status >= 400) {
        return {
            finalUrl,
            status,
            headers,
            isHtml,
            pageTitle: '',
            article: { ok: false, reason: 'http-error', status },
            cachedAt: Date.now()
        };
    }

    let pageTitle = '';
    let article;
    if (!isHtml) {
        article = { ok: false, reason: 'not-html' };
    } else {
        const parsed = parseHtmlToArticle(res.text, finalUrl);
        pageTitle = parsed.pageTitle || '';
        article = parsed.article;
        // 第 17 項：維基百科改用官方 REST API 的導言摘要（比抽取式準）
        if (article && article.ok) {
            const wiki = await fetchWikipediaSummary(finalUrl);
            if (wiki) article.summary = { method: 'wikipedia', text: wiki, sentences: article.summary ? article.summary.sentences : [] };
        }
    }

    const entry = {
        finalUrl,
        status,
        headers,
        isHtml,
        pageTitle,
        article,
        cachedAt: Date.now()
    };
    setCachedEntry(url, entry);
    return entry;
}

/**
 * fetchWikipediaSummary(pageUrl)：維基百科條目頁 → REST API /api/rest_v1/page/summary/<標題> 的 extract（導言第一段）。
 * 只處理 <語言>.wikipedia.org/wiki/<標題>（含 m. 行動版）；失敗或不是條目就回空字串，照原本的抽取式摘要。
 * 中文維基依網址的 /zh-tw/、/zh-hk/ 等變體送 Accept-Language，沒有就用台灣正體。
 */
async function fetchWikipediaSummary(pageUrl) {
    let u;
    try { u = new URL(pageUrl); } catch (_) { return ''; }
    const m = u.hostname.match(/^([a-z][a-z-]{1,15})\.(?:m\.)?wikipedia\.org$/i);
    const p = u.pathname.match(/^\/(wiki|zh-[a-z]{2,4})\/([^/]+)$/i);
    if (!m || !p) return '';
    const lang = m[1].toLowerCase();
    let title;
    try { title = decodeURIComponent(p[2]); } catch (_) { return ''; }
    if (!title || /^(Special|Talk|User|File|Category|Template|Help|Wikipedia|Portal|特殊|Special|分類|分类|模板|檔案|文件)[:：]/i.test(title)) return '';
    const variant = p[1].toLowerCase() === 'wiki' ? 'zh-tw' : p[1].toLowerCase();
    const api = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`;
    try {
        const r = await safeFetchText(api, {
            timeoutMs: FETCH_TIMEOUT_MS,
            maxBytes: 256 * 1024,
            headers: { Accept: 'application/json', 'Accept-Language': lang === 'zh' ? variant : lang }
        });
        if (!r || r.status !== 200) return '';
        const data = JSON.parse(r.text || '{}');
        if (data.type && data.type !== 'standard') return ''; // 消歧義頁等
        const text = cleanInlineText(String(data.extract || '').replace(CITATION_MARK_RE, ''));
        return text.length >= 20 ? truncateText(text, SUMMARY_MAX_CHARS) : '';
    } catch (_) {
        return '';
    }
}

/**
 * extractArticle(url)：A1 對外公開函式，供 A2（閱讀模式 API）與其他後端模組呼叫。
 * @param {string} url 目標網頁網址
 * @returns {Promise<object>} 成功回傳 { ok:true, url, title, siteName, byline, lang, blocks, wordCount, summary, fetchedAt }；
 *                            對方回傳 4xx/5xx 回 { ok:false, reason:'http-error', status }；
 *                            非 HTML 回 { ok:false, reason:'not-html' }；無正文回 { ok:false, reason:'no-article' }。
 */
async function extractArticle(url) {
    const entry = await fetchAndAnalyzePage(url);
    return entry.article;
}

// ==========================================
// 4. A2：影片官方嵌入轉換與 iframe 可嵌入性判斷
// ==========================================

/**
 * parseYouTubeSeconds(raw)：解析 YouTube 網址上的 t= 或 start= 參數，轉成正整數秒數。
 * 支援純秒數（如 "90"、"90s"）與時分秒格式（如 "1h2m3s"、"2m30s"）。
 */
function parseYouTubeSeconds(raw) {
    if (!raw) return 0;
    const s = String(raw).trim().toLowerCase();
    if (/^\d+s?$/.test(s)) {
        const n = parseInt(s, 10);
        return Number.isFinite(n) && n > 0 ? n : 0;
    }
    const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(s);
    if (!m || (!m[1] && !m[2] && !m[3])) return 0;
    const total = (parseInt(m[1] || '0', 10) * 3600) +
        (parseInt(m[2] || '0', 10) * 60) +
        parseInt(m[3] || '0', 10);
    return Number.isFinite(total) && total > 0 ? total : 0;
}

/**
 * matchOfficialVideoEmbed(urlObj)：規則 1——僅解析網址、不發起任何網路連線，
 * 判斷是否為 YouTube 或 Bilibili 影片，若是則直接轉成官方嵌入播放器網址。
 */
function matchOfficialVideoEmbed(urlObj) {
    const host = urlObj.hostname.toLowerCase();
    const pathname = urlObj.pathname || '';
    const segments = pathname.split('/').filter(Boolean);

    // 1. YouTube：youtube.com/watch?v=ID、youtu.be/ID、youtube.com/shorts/ID、youtube.com/live/ID
    const isYtMain = host === 'youtube.com' || host === 'www.youtube.com' || host === 'm.youtube.com';
    const isYtShort = host === 'youtu.be' || host === 'www.youtu.be';
    if (isYtMain || isYtShort) {
        let videoId = '';
        if (isYtShort && segments.length >= 1) {
            videoId = segments[0];
        } else if (isYtMain) {
            if (pathname === '/watch') {
                videoId = urlObj.searchParams.get('v') || '';
            } else if ((segments[0] === 'shorts' || segments[0] === 'live') && segments[1]) {
                videoId = segments[1];
            }
        }
        // 嚴格驗證 11 碼影片 ID，防止參數注入
        if (/^[\w-]{11}$/.test(videoId)) {
            const startSec = parseYouTubeSeconds(urlObj.searchParams.get('t') || urlObj.searchParams.get('start'));
            const embedUrl = `https://www.youtube-nocookie.com/embed/${videoId}${startSec > 0 ? `?start=${startSec}` : ''}`;
            return {
                ok: true,
                mode: 'video',
                embedUrl,
                reason: '已轉換為 YouTube 官方無追蹤嵌入播放器',
                title: 'YouTube 影片'
            };
        }
    }

    // 2. Bilibili：bilibili.com/video/BV...（可帶 ?p=N）
    if (host === 'bilibili.com' || host === 'www.bilibili.com' || host === 'm.bilibili.com') {
        const bvMatch = /^\/video\/(BV[0-9A-Za-z]{6,20})(?:\/|$)/.exec(pathname);
        if (bvMatch) {
            const bvid = bvMatch[1];
            const rawPage = parseInt(urlObj.searchParams.get('p') || '1', 10);
            const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
            const embedUrl = `https://player.bilibili.com/player.html?bvid=${encodeURIComponent(bvid)}&page=${page}&autoplay=0`;
            return {
                ok: true,
                mode: 'video',
                embedUrl,
                reason: '已轉換為 Bilibili 官方嵌入播放器',
                title: 'Bilibili 影片'
            };
        }
    }

    return null;
}

/**
 * getRequestOrigin(req)：根據收到的 HTTP 請求標頭（Host 與協定），組出本站的來源字串（例如 https://example.com）。
 * 供 CSP frame-ancestors 比對是否允許本站嵌入對方網頁。
 */
function getRequestOrigin(req) {
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    const proto = (forwardedProto === 'https' || forwardedProto === 'http')
        ? forwardedProto
        : ((req.socket && req.socket.encrypted) ? 'https' : 'http');
    const host = String(req.headers.host || '').trim().toLowerCase();
    // 簡易檢核 host 不含空白或斜線，避免畸形 Host 干擾比對
    if (!host || /[\s/\\]/.test(host)) return { proto, origin: '' };
    return { proto, origin: `${proto}://${host}` };
}

/**
 * cspSourceMatchesOrigin(source, siteOrigin, siteProto)：檢查單一 CSP frame-ancestors 來源規則是否允許本站嵌入。
 * 依規格 A2：允許 `*`、`https:`，或與本站來源相符（含支援子網域萬用字元如 https://*.example.com）。
 */
function cspSourceMatchesOrigin(source, siteOrigin, siteProto) {
    const s = String(source || '').trim().toLowerCase();
    if (!s || s === "'none'" || s === "'self'") return false;
    if (s === '*') return true;
    if (s === 'https:') return true;
    if (s === 'http:' && siteProto === 'http') return true;
    if (!siteOrigin) return false;

    // 去掉尾端斜線後完全比對本站 origin
    const cleanSource = s.replace(/\/+$/, '');
    if (cleanSource === siteOrigin) return true;

    // 支援不帶協定的 host-source（例如 localhost:8090 或 *.example.com）或帶協定的萬用子網域
    try {
        const siteUrl = new URL(siteOrigin);
        if (/^https?:\/\//.test(cleanSource)) {
            // 例如 https://*.example.com
            const m = /^(https?:)\/\/\*\.([^/:]+)(?::(\d+))?$/.exec(cleanSource);
            if (m) {
                const [, sch, domain, port] = m;
                const hostOk = siteUrl.hostname.endsWith('.' + domain);
                const portOk = !port || (siteUrl.port || (siteUrl.protocol === 'https:' ? '443' : '80')) === port;
                return siteUrl.protocol === sch && hostOk && portOk;
            }
            return false;
        }
        // 不帶協定的 host 比對
        if (cleanSource.startsWith('*.')) {
            return siteUrl.hostname.endsWith(cleanSource.slice(1));
        }
        return cleanSource === siteUrl.host;
    } catch (_) {
        return false;
    }
}

/**
 * checkEmbeddable(finalUrl, headers, req)：依規格 A2 規則 2 判斷目標頁是否允許被 iframe 嵌入。
 * 回傳 { embeddable: boolean, reason: string }。
 */
function checkEmbeddable(finalUrl, headers, req) {
    // 1. 混合內容檢查：對方頁面是 http:（本站若部署在 https 會被瀏覽器混合內容機制封鎖）→ 不可嵌入
    let finalProtocol = '';
    try { finalProtocol = new URL(finalUrl).protocol; } catch (_) {}
    if (finalProtocol === 'http:') {
        return { embeddable: false, reason: '對方網頁未加密（HTTP），為避免混合內容封鎖無法嵌入' };
    }

    // 2. X-Frame-Options 檢查（可能為單一字串或字串陣列，也可能以逗號串接多個值）
    const rawXfo = headers['x-frame-options'];
    if (rawXfo) {
        const xfoValues = (Array.isArray(rawXfo) ? rawXfo : [rawXfo])
            .flatMap(v => String(v).split(','))
            .map(v => v.trim().toUpperCase())
            .filter(Boolean);
        for (const val of xfoValues) {
            if (val === 'DENY' || val === 'SAMEORIGIN' || val.startsWith('ALLOW-FROM')) {
                return { embeddable: false, reason: '對方網站不允許被嵌入' };
            }
        }
    }

    // 3. Content-Security-Policy 的 frame-ancestors 檢查
    //    注意：CSP 可能送出多個標頭（陣列），單一標頭內也可能用逗號分隔多條政策，每條政策內用分號分隔指令。
    //    依 CSP 標準，若有多條 frame-ancestors，必須「全部都允許」才算可嵌入。
    const rawCsp = headers['content-security-policy'];
    if (rawCsp) {
        const { proto: siteProto, origin: siteOrigin } = getRequestOrigin(req);
        const policies = (Array.isArray(rawCsp) ? rawCsp : [rawCsp])
            .flatMap(h => String(h).split(','))
            .map(p => p.trim())
            .filter(Boolean);

        for (const policy of policies) {
            const directives = policy.split(';').map(d => d.trim()).filter(Boolean);
            for (const dir of directives) {
                if (/^frame-ancestors(?:\s|$)/i.test(dir)) {
                    const tokens = dir.replace(/^frame-ancestors/i, '').trim().split(/\s+/).filter(Boolean);
                    // 若為空、含 'none'，或所有來源都不符合 * / https: / 本站來源 → 不可嵌入
                    if (tokens.length === 0) {
                        return { embeddable: false, reason: '對方網站不允許被嵌入' };
                    }
                    const lowerTokens = tokens.map(t => t.toLowerCase());
                    if (lowerTokens.includes("'none'")) {
                        return { embeddable: false, reason: '對方網站不允許被嵌入' };
                    }
                    const allowed = lowerTokens.some(tok => cspSourceMatchesOrigin(tok, siteOrigin, siteProto));
                    if (!allowed) {
                        return { embeddable: false, reason: '對方網站不允許被嵌入' };
                    }
                }
            }
        }
    }

    return { embeddable: true, reason: '此網站允許站內嵌入瀏覽' };
}

// ==========================================
// 5. HTTP 路由總入口：handleReaderRoute
// ==========================================

/**
 * handleReaderRoute(req, res)：處理 /api/reader/check 與 /api/reader/extract（僅供本站同源 GET 呼叫）。
 */
async function handleReaderRoute(req, res) {
    let parsedUrl;
    try {
        parsedUrl = new URL(req.url, 'http://localhost');
    } catch (_) {
        return sendJson(res, 400, { ok: false, error: '請求網址格式錯誤' });
    }
    const pathname = parsedUrl.pathname;

    if (pathname !== '/api/reader/check' && pathname !== '/api/reader/extract') {
        return sendJson(res, 404, { ok: false, error: '找不到該閱讀器 API 端點' });
    }

    if (req.method !== 'GET') {
        return sendJson(res, 405, { ok: false, error: '僅支援 GET 方法' }, { Allow: 'GET' });
    }

    // 速率限制：同 IP 每分鐘最多 20 次
    if (isReaderRateLimited(req)) {
        return sendJson(res, 429, { ok: false, error: '請求次數過多，請一分鐘後再試' }, { 'Retry-After': '60' });
    }

    const targetUrl = String(parsedUrl.searchParams.get('url') || '').trim();
    if (!targetUrl) {
        return sendJson(res, 400, { ok: false, error: '缺少必要參數 url' });
    }

    // 先做網址形狀與內網字面檢查（所有不合法／內網位址一律回 403 與統一訊息）
    let urlObj;
    try {
        urlObj = assertUrlShape(targetUrl);
    } catch (err) {
        return sendJson(res, 403, { ok: false, error: UNSAFE_URL_MESSAGE });
    }

    // --- 端點 1：GET /api/reader/check?url=... ---
    if (pathname === '/api/reader/check') {
        // 規則 1：影片網址直接轉官方嵌入（不發起任何對外連線）
        const videoMatch = matchOfficialVideoEmbed(urlObj);
        if (videoMatch) {
            return sendJson(res, 200, videoMatch);
        }

        // 規則 2 & 3：透過共用快取抓取一次目標頁，先看標頭可否嵌入，不行再看 A1 是否有正文
        try {
            const entry = await fetchAndAnalyzePage(targetUrl);

            // 若對方回傳 HTTP 錯誤狀態（如 403、404、500），不嵌入也無法可靠閱讀，請使用者另開分頁
            if (entry.status >= 400) {
                return sendJson(res, 200, {
                    ok: true,
                    mode: 'external',
                    embedUrl: '',
                    reason: `對方網站回應錯誤狀態（HTTP ${entry.status}），請改用新分頁開啟`,
                    title: entry.pageTitle || ''
                });
            }

            // 非 HTML 資源（例如 PDF、圖片、JSON）直接導向新分頁開啟
            if (!entry.isHtml) {
                return sendJson(res, 200, {
                    ok: true,
                    mode: 'external',
                    embedUrl: '',
                    reason: '這頁不是可內嵌的網頁格式，請改用新分頁開啟',
                    title: entry.pageTitle || ''
                });
            }

            const embedCheck = checkEmbeddable(entry.finalUrl, entry.headers, req);
            if (embedCheck.embeddable) {
                return sendJson(res, 200, {
                    ok: true,
                    mode: 'embed',
                    embedUrl: entry.finalUrl,
                    reason: embedCheck.reason,
                    title: entry.pageTitle || ''
                });
            }

            // 不可嵌入時：若 A1 抽得到正文 → reader；否則 → external
            if (entry.article && entry.article.ok) {
                return sendJson(res, 200, {
                    ok: true,
                    mode: 'reader',
                    embedUrl: '',
                    reason: embedCheck.reason,
                    title: entry.article.title || entry.pageTitle || ''
                });
            }

            return sendJson(res, 200, {
                ok: true,
                mode: 'external',
                embedUrl: '',
                reason: `${embedCheck.reason}，且這頁沒有可閱讀的正文`,
                title: entry.pageTitle || ''
            });
        } catch (err) {
            if (isUnsafeUrlError(err)) {
                return sendJson(res, 403, { ok: false, error: UNSAFE_URL_MESSAGE });
            }
            return sendJson(res, 200, {
                ok: true,
                mode: 'external',
                embedUrl: '',
                reason: '暫時無法連線檢查該網站，請改用新分頁開啟',
                title: ''
            });
        }
    }

    // --- 端點 2：GET /api/reader/extract?url=... ---
    try {
        const result = await extractArticle(targetUrl);
        return sendJson(res, 200, result);
    } catch (err) {
        if (isUnsafeUrlError(err)) {
            return sendJson(res, 403, { ok: false, error: UNSAFE_URL_MESSAGE });
        }
        return sendJson(res, 502, { ok: false, error: '無法讀取目標網頁或連線逾時' });
    }
}

module.exports = {
    extractArticle,
    handleReaderRoute
};
