/**
 * 【檔案總說明】api/subscriptions-checker.js —— 階段 2 訂閱更新檢查引擎
 *
 * 負責依訂閱類型檢查遠端來源是否有新內容：
 *   1. website：支援 RSS 2.0 / Atom Feed（含自動從 HTML <link rel="alternate"> 探索 Feed），
 *      若無 Feed 則退回比對 ETag / Last-Modified 或去標籤純文字 SHA-256 雜湊。
 *   2. anime：支援 Bangumi 條目集數（v0/episodes API）與 Kazumi 詳情頁規則選集。
 *   3. manga：複用 api/manga.js 的章節查詢（包子漫畫 / 拷貝漫畫）。
 *   4. novel：複用 api/novel.js 的章節查詢（syosetu / kakuyomu）。
 *
 * 安全規範：
 *   - 所有對外請求一律經由 api/safe-fetch.js（防 SSRF、擋內網、限逾時與大小上限）。
 *   - 同網域請求節流（至少間隔 1,500ms），避免短時間狂爬目標網站。
 *   - 首次檢查僅建立基線（記錄目前最新項目），不把歷史舊資料一次灌進通知。
 */
const crypto = require('crypto');
const { safeFetchText, assertUrlShape, UnsafeUrlError } = require('./safe-fetch');
const { getMangaChapters } = require('./manga');
const { getNovelChapters } = require('./novel');
const { getKazumiEpisodesByDetailUrl } = require('./kazumi');

const CHECK_TIMEOUT_MS = 10000;
const CHECK_MAX_BYTES = 2 * 1024 * 1024;
const DOMAIN_THROTTLE_MS = 1500;
const MAX_NEW_ENTRIES_PER_CHECK = 5;

// 同網域節流紀錄：hostname -> 上次發出請求的時間戳
const domainLastReq = new Map();

async function waitForDomainSlot(urlStr) {
    let host = '';
    try {
        host = new URL(urlStr).hostname.toLowerCase();
    } catch (e) {
        return;
    }
    if (!host) return;
    const now = Date.now();
    const last = domainLastReq.get(host) || 0;
    const waitMs = DOMAIN_THROTTLE_MS - (now - last);
    if (waitMs > 0) {
        await new Promise((r) => setTimeout(r, waitMs));
    }
    domainLastReq.set(host, Date.now());
    // 防止 Map 無限成長
    if (domainLastReq.size > 500) {
        const cutoff = Date.now() - 60000;
        for (const [k, ts] of domainLastReq.entries()) {
            if (ts < cutoff) domainLastReq.delete(k);
        }
    }
}

// 解碼常見 XML / HTML 實體並去除標籤與控制字元
function decodeEntities(str) {
    if (!str) return '';
    return String(str)
        .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
        .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
            const code = parseInt(hex, 16);
            return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
        })
        .replace(/&#(\d+);/g, (_, dec) => {
            const code = parseInt(dec, 10);
            return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
        })
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&#39;/g, "'")
        .replace(/&nbsp;/g, ' ');
}

function cleanText(raw, maxLen = 200) {
    const s = decodeEntities(String(raw || ''))
        .replace(/<[^>]+>/g, ' ')
        .replace(/[\u0000-\u001F\u007F]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return maxLen && s.length > maxLen ? s.slice(0, maxLen) : s;
}

function resolveSafeUrl(href, baseUrl) {
    if (!href) return '';
    try {
        const u = new URL(decodeEntities(href).trim(), baseUrl).toString();
        assertUrlShape(u);
        return u;
    } catch (e) {
        return '';
    }
}

function getTagContent(xmlBlock, tagNames) {
    for (const tag of tagNames) {
        const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
        const m = xmlBlock.match(re);
        if (m && m[1] != null) return m[1];
    }
    return '';
}

/**
 * 純 JS 輕量 RSS 2.0 / Atom Feed 解析器
 * @returns {{ format: 'rss'|'atom', feedTitle: string, entries: Array<{ key: string, title: string, url: string, publishedAt: string }> } | null}
 */
function parseFeed(xml, baseUrl) {
    const text = String(xml || '');
    const isAtom = /<feed[\s>]/i.test(text) && /<entry[\s>]/i.test(text);
    const isRss = (/<rss[\s>]/i.test(text) || /<rdf:RDF[\s>]/i.test(text) || /<channel[\s>]/i.test(text)) && /<item[\s>]/i.test(text);
    if (!isAtom && !isRss) return null;

    const entries = [];
    if (isAtom) {
        // 先取 feed 層級標題（移除 entry 後再抓 <title>）
        const headerXml = text.replace(/<entry[\s>][\s\S]*?<\/entry>/gi, '');
        const feedTitle = cleanText(getTagContent(headerXml, ['title']), 120);
        const re = /<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/gi;
        let m;
        while ((m = re.exec(text)) && entries.length < 30) {
            const block = m[1];
            const title = cleanText(getTagContent(block, ['title']), 180) || '新文章';
            const idRaw = cleanText(getTagContent(block, ['id']), 300);
            // Atom <link rel="alternate" href="..."> 或第一個 <link href="...">
            const altLink = block.match(/<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["'][^>]*\/?>/i)
                || block.match(/<link[^>]*href=["']([^"']+)["'][^>]*rel=["']alternate["'][^>]*\/?>/i)
                || block.match(/<link[^>]*href=["']([^"']+)["'][^>]*\/?>/i);
            const url = resolveSafeUrl(altLink ? altLink[1] : '', baseUrl) || baseUrl;
            const pub = cleanText(getTagContent(block, ['published', 'updated']), 60);
            const key = idRaw || url || title;
            if (key) entries.push({ key, title, url, publishedAt: pub });
        }
        return { format: 'atom', feedTitle, entries };
    }

    // RSS 2.0 / RDF
    const headerXml = text.replace(/<item[\s>][\s\S]*?<\/item>/gi, '');
    const feedTitle = cleanText(getTagContent(headerXml, ['title']), 120);
    const re = /<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi;
    let m;
    while ((m = re.exec(text)) && entries.length < 30) {
        const block = m[1];
        const title = cleanText(getTagContent(block, ['title']), 180) || '新文章';
        const guid = cleanText(getTagContent(block, ['guid']), 300);
        const linkRaw = cleanText(getTagContent(block, ['link']), 500);
        const url = resolveSafeUrl(linkRaw, baseUrl) || baseUrl;
        const pub = cleanText(getTagContent(block, ['pubDate', 'dc:date', 'updated']), 60);
        const key = guid || linkRaw || title;
        if (key) entries.push({ key, title, url, publishedAt: pub });
    }
    return { format: 'rss', feedTitle, entries };
}

/**
 * 從 HTML <head> 探索 RSS / Atom Feed 網址
 */
function discoverFeedUrl(html, pageUrl) {
    const links = String(html || '').match(/<link\b[^>]*>/gi) || [];
    for (const tag of links) {
        if (!/rel=["'][^"']*alternate[^"']*["']/i.test(tag)) continue;
        if (!/type=["']application\/(rss|atom)\+xml["']/i.test(tag)) continue;
        const hrefMatch = tag.match(/href=["']([^"']+)["']/i);
        if (hrefMatch && hrefMatch[1]) {
            const resolved = resolveSafeUrl(hrefMatch[1], pageUrl);
            if (resolved) return resolved;
        }
    }
    return '';
}

function extractHtmlTitle(html) {
    const m = String(html || '').match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    return m ? cleanText(m[1], 120) : '';
}

function computeHtmlContentHash(html) {
    const plain = String(html || '')
        .replace(/<!--[\s\S]*?-->/g, ' ')
        .replace(/<(script|style|noscript|svg)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80000);
    return crypto.createHash('sha256').update(plain).digest('hex');
}

function extractBangumiSubjectId(item) {
    const sid = String(item.sourceId || '').trim();
    if (/^\d{1,10}$/.test(sid)) return sid;
    const m = String(item.url || '').match(/(?:bgm\.tv|bangumi\.tv|chii\.in)\/subject\/(\d{1,10})/i);
    return m ? m[1] : '';
}

function getHostnameLabel(urlStr, fallback) {
    try {
        return new URL(urlStr).hostname.replace(/^www\./i, '');
    } catch (e) {
        return fallback || '網站';
    }
}

/**
 * 檢查一般網站 / RSS / Atom 訂閱
 */
async function checkWebsiteSubscription(item) {
    const targetUrl = item.feedUrl || item.url;
    assertUrlShape(targetUrl);
    await waitForDomainSlot(targetUrl);

    const reqHeaders = {};
    if (!item.feedUrl && item.lastEtag) reqHeaders['If-None-Match'] = item.lastEtag;
    if (!item.feedUrl && item.lastModified) reqHeaders['If-Modified-Since'] = item.lastModified;

    const resp = await safeFetchText(targetUrl, {
        headers: reqHeaders,
        timeoutMs: CHECK_TIMEOUT_MS,
        maxBytes: CHECK_MAX_BYTES
    });

    const sourceName = getHostnameLabel(item.url || targetUrl, '網站');
    const isInitial = !item.lastItemKey && !item.lastContentHash;

    // 304 Not Modified：無更新
    if (resp.status === 304) {
        return {
            ok: true,
            updatedState: { lastError: '' },
            newEntries: []
        };
    }

    if (resp.status < 200 || resp.status >= 400) {
        throw new Error(`網站回應異常 (HTTP ${resp.status})`);
    }

    // 1. 嘗試直接解析成 RSS / Atom
    let feed = parseFeed(resp.text, resp.url || targetUrl);
    let resolvedFeedUrl = item.feedUrl || '';

    // 2. 若原本不是 Feed，嘗試從 HTML 探索 <link rel="alternate">
    if (!feed && !item.feedUrl) {
        const discovered = discoverFeedUrl(resp.text, resp.url || targetUrl);
        if (discovered) {
            await waitForDomainSlot(discovered);
            try {
                const feedResp = await safeFetchText(discovered, {
                    timeoutMs: CHECK_TIMEOUT_MS,
                    maxBytes: CHECK_MAX_BYTES
                });
                if (feedResp.status >= 200 && feedResp.status < 400) {
                    const parsed = parseFeed(feedResp.text, feedResp.url || discovered);
                    if (parsed && parsed.entries.length > 0) {
                        feed = parsed;
                        resolvedFeedUrl = discovered;
                    }
                }
            } catch (e) {
                // Feed 抓取失敗則退回一般網頁雜湊比對
            }
        }
    }

    // 3. Feed 模式
    if (feed && feed.entries.length > 0) {
        const latest = feed.entries[0];
        const updatedState = {
            source: 'rss',
            feedUrl: resolvedFeedUrl || (item.feedUrl || targetUrl),
            lastItemKey: latest.key,
            lastItemTitle: latest.title,
            lastError: ''
        };
        if (feed.feedTitle && !item.title) updatedState.title = feed.feedTitle;

        if (isInitial) {
            return { ok: true, updatedState, newEntries: [] };
        }

        // 收集所有比 lastItemKey 新的項目（最多 MAX_NEW_ENTRIES_PER_CHECK 筆）
        const fresh = [];
        for (const entry of feed.entries) {
            if (entry.key === item.lastItemKey) break;
            fresh.push({
                title: item.title || feed.feedTitle || sourceName,
                subtitle: entry.title,
                url: entry.url || item.url,
                source: 'rss',
                sourceName,
                itemKey: entry.key
            });
            if (fresh.length >= MAX_NEW_ENTRIES_PER_CHECK) break;
        }
        return { ok: true, updatedState, newEntries: fresh };
    }

    // 4. 一般網頁模式（ETag / Last-Modified / 純文字雜湊比對）
    const etag = String(resp.headers['etag'] || '').trim();
    const lastMod = String(resp.headers['last-modified'] || '').trim();
    const contentHash = computeHtmlContentHash(resp.text);
    const pageTitle = extractHtmlTitle(resp.text);

    const updatedState = {
        source: 'web',
        lastEtag: etag,
        lastModified: lastMod,
        lastContentHash: contentHash,
        lastItemKey: contentHash,
        lastItemTitle: pageTitle || item.title || sourceName,
        lastError: ''
    };
    if (pageTitle && !item.title) updatedState.title = pageTitle;

    if (isInitial) {
        return { ok: true, updatedState, newEntries: [] };
    }

    const changed = (item.lastContentHash && item.lastContentHash !== contentHash);
    if (!changed) {
        return { ok: true, updatedState, newEntries: [] };
    }

    return {
        ok: true,
        updatedState,
        newEntries: [{
            title: item.title || pageTitle || sourceName,
            subtitle: '網站內容已更新',
            url: item.url,
            source: 'web',
            sourceName,
            itemKey: `hash:${contentHash.slice(0, 16)}`
        }]
    };
}

/**
 * 檢查動畫訂閱（Bangumi 集數 API 或 Kazumi 詳情頁規則）
 */
async function checkAnimeSubscription(item) {
    const isInitial = !item.lastItemKey;
    const bgmId = extractBangumiSubjectId(item);

    // 1. Bangumi 條目集數檢查
    if (item.source === 'bangumi' || bgmId) {
        if (!bgmId) throw new Error('請提供有效的 Bangumi 條目 ID 或網址');
        const fetchEpisodes = async (offset) => {
            const apiUrl = `https://api.bgm.tv/v0/episodes?subject_id=${bgmId}&type=0&limit=100&offset=${offset}`;
            await waitForDomainSlot(apiUrl);
            const resp = await safeFetchText(apiUrl, {
                headers: {
                    'Accept': 'application/json',
                    'User-Agent': 'WebLibrary/2.0 (SubscriptionChecker)'
                },
                timeoutMs: CHECK_TIMEOUT_MS,
                maxBytes: CHECK_MAX_BYTES
            });
            if (resp.status < 200 || resp.status >= 300) {
                throw new Error(`Bangumi 查詢失敗 (HTTP ${resp.status})`);
            }
            try { return JSON.parse(resp.text); } catch (e) { throw new Error('Bangumi 回應格式異常'); }
        };
        let parsed = await fetchEpisodes(0);
        // 超過 100 集的長篇（例如名偵探柯南）：再抓最後一頁，才拿得到真正的最新集
        const total = Number(parsed && parsed.total) || 0;
        if (total > 100) parsed = await fetchEpisodes(total - 100);
        const list = Array.isArray(parsed && parsed.data) ? parsed.data : [];
        if (!list.length) {
            return { ok: true, updatedState: { source: 'bangumi', sourceId: bgmId, lastError: '' }, newEntries: [] };
        }
        const today = new Date().toISOString().slice(0, 10);
        const aired = list.filter((ep) => ep.airdate && ep.airdate <= today);
        const pool = aired.length ? aired : list;
        const latest = pool[pool.length - 1];
        const epNum = latest.sort != null ? latest.sort : latest.ep;
        const epName = cleanText(latest.name_cn || latest.name || '', 100);
        const key = `bgm:${bgmId}:ep:${epNum}`;
        const subtitle = epName ? `第 ${epNum} 集：${epName}` : `更新至第 ${epNum} 集`;
        const updatedState = {
            source: 'bangumi',
            sourceId: bgmId,
            lastItemKey: key,
            lastItemTitle: subtitle,
            lastError: ''
        };
        if (isInitial || item.lastItemKey === key) {
            return { ok: true, updatedState, newEntries: [] };
        }
        return {
            ok: true,
            updatedState,
            newEntries: [{
                title: item.title || `Bangumi #${bgmId}`,
                subtitle,
                url: item.url || `https://bgm.tv/subject/${bgmId}`,
                source: 'bangumi',
                sourceName: 'Bangumi',
                itemKey: key
            }]
        };
    }

    // 2. Kazumi 詳情頁規則選集檢查
    if (!item.url) throw new Error('缺少動畫詳情頁網址');
    assertUrlShape(item.url);
    await waitForDomainSlot(item.url);
    const episodes = await getKazumiEpisodesByDetailUrl(item.url);
    if (!Array.isArray(episodes) || !episodes.length) {
        return { ok: true, updatedState: { source: 'kazumi', lastError: '' }, newEntries: [] };
    }
    const latest = episodes[episodes.length - 1];
    const epTitle = cleanText(latest.title || latest.name || `第 ${episodes.length} 集`, 100);
    const key = `kazumi:${latest.url || epTitle}:${episodes.length}`;
    const updatedState = {
        source: 'kazumi',
        lastItemKey: key,
        lastItemTitle: epTitle,
        lastError: ''
    };
    if (isInitial || item.lastItemKey === key) {
        return { ok: true, updatedState, newEntries: [] };
    }
    return {
        ok: true,
        updatedState,
        newEntries: [{
            title: item.title || '動畫更新',
            subtitle: `更新至 ${epTitle}`,
            url: item.url,
            source: 'kazumi',
            sourceName: getHostnameLabel(item.url, '動畫來源'),
            itemKey: key
        }]
    };
}

/**
 * 檢查漫畫訂閱（包子漫畫 / 拷貝漫畫）
 */
async function checkMangaSubscription(item) {
    const isInitial = !item.lastItemKey;
    // api/manga.js 的作品 ID 慣例：包子漫畫 = baozi_<代號>、拷貝漫畫 = copy_<path_word>（漫畫書架存的也是這個格式）。
    // 這裡先去掉任何舊前綴，再依來源補上正確前綴，getMangaChapters 才分得出要打哪個來源。
    const rawMangaId = String(item.sourceId || '').trim().replace(/^(baozi_|copy_|baozimh:|copymanga:)/, '');
    if (!rawMangaId) throw new Error('缺少漫畫作品 ID');
    const mangaId = item.source === 'copymanga' ? `copy_${rawMangaId}` : `baozi_${rawMangaId}`;
    await waitForDomainSlot(item.source === 'copymanga' ? 'https://api.2025copy.com' : 'https://www.baozimh.com');
    const chapters = await getMangaChapters(mangaId, item.title || '', '', process.env.COPYMANGA_TOKEN || '');
    if (!Array.isArray(chapters) || !chapters.length) {
        return { ok: true, updatedState: { lastError: '' }, newEntries: [] };
    }
    const latest = chapters[chapters.length - 1];
    const chTitle = cleanText(latest.title || latest.name || `第 ${chapters.length} 話`, 100);
    const chKey = `manga:${mangaId}:${latest.id || latest.chapterId || chTitle}`;
    const srcLabel = item.source === 'copymanga' ? '拷貝漫畫' : '包子漫畫';
    const updatedState = {
        lastItemKey: chKey,
        lastItemTitle: chTitle,
        lastError: ''
    };
    if (isInitial || item.lastItemKey === chKey) {
        return { ok: true, updatedState, newEntries: [] };
    }
    return {
        ok: true,
        updatedState,
        newEntries: [{
            title: item.title || '漫畫更新',
            subtitle: `最新章節：${chTitle}`,
            url: item.url || '',
            source: item.source || (srcLabel === '拷貝漫畫' ? 'copymanga' : 'baozimh'),
            sourceName: srcLabel,
            itemKey: chKey
        }]
    };
}

/**
 * 檢查小說訂閱（syosetu / kakuyomu）
 */
async function checkNovelSubscription(item) {
    const isInitial = !item.lastItemKey;
    const srcKey = item.source === 'kakuyomu' ? 'kakuyomu' : 'syosetu';
    const novelId = String(item.sourceId || '').trim();
    if (!novelId) throw new Error('缺少小說作品 ID');

    await waitForDomainSlot(srcKey === 'kakuyomu' ? 'https://kakuyomu.jp' : 'https://ncode.syosetu.com');
    const chapters = await getNovelChapters(srcKey, novelId);
    if (!Array.isArray(chapters) || !chapters.length) {
        return { ok: true, updatedState: { source: srcKey, lastError: '' }, newEntries: [] };
    }
    const latest = chapters[chapters.length - 1];
    const chTitle = cleanText(latest.title || `第 ${chapters.length} 話`, 100);
    const chKey = `novel:${srcKey}:${novelId}:${latest.id || chapters.length}`;
    const defaultUrl = srcKey === 'kakuyomu'
        ? `https://kakuyomu.jp/works/${novelId}`
        : `https://ncode.syosetu.com/${novelId}/`;
    const updatedState = {
        source: srcKey,
        lastItemKey: chKey,
        lastItemTitle: chTitle,
        lastError: ''
    };
    if (isInitial || item.lastItemKey === chKey) {
        return { ok: true, updatedState, newEntries: [] };
    }
    return {
        ok: true,
        updatedState,
        newEntries: [{
            title: item.title || '小說更新',
            subtitle: `最新章節：${chTitle}`,
            url: item.url || defaultUrl,
            source: srcKey,
            sourceName: srcKey === 'kakuyomu' ? 'カクヨム' : '小説家になろう',
            itemKey: chKey
        }]
    };
}

/**
 * 統一檢查入口：依訂閱項目類型派發
 * @returns {Promise<{ ok: boolean, updatedState: object, newEntries: Array, error?: string, blocked?: boolean }>}
 */
async function checkSubscription(item) {
    try {
        if (item.type === 'anime') return await checkAnimeSubscription(item);
        if (item.type === 'manga') return await checkMangaSubscription(item);
        if (item.type === 'novel') return await checkNovelSubscription(item);
        return await checkWebsiteSubscription(item);
    } catch (err) {
        const blocked = err instanceof UnsafeUrlError || /本機或內網|內網位址/.test(err.message || '');
        const msg = blocked ? '網址被安全檢查攔截（不允許連線本機或內網）' : cleanText(err.message || '檢查失敗', 160);
        return {
            ok: false,
            blocked,
            error: msg,
            updatedState: { lastError: msg },
            newEntries: []
        };
    }
}

module.exports = {
    checkSubscription,
    parseFeed,
    discoverFeedUrl,
    computeHtmlContentHash,
    cleanText
};
