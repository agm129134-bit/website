// 【總說明】api/push-endpoints.js：推播服務網址（endpoint）白名單。
// endpoint 是瀏覽器交給我們、我們再 POST 過去的網址；如果不限制，有人可以登記任意網址，
// 讓伺服器替他發請求（SSRF）。所以只接受各大瀏覽器的官方推播服務，而且一律 https、預設埠、不帶帳密。
// 送出時仍會再經過 api/safe-fetch.js 的 DNS 檢查。
const EXACT_HOSTS = new Set(['fcm.googleapis.com', 'web.push.apple.com']);
// 子網域：主機名必須以「.後綴」結尾（避免 evilfcm.googleapis.com 這類偽冒）
const HOST_SUFFIXES = ['.push.services.mozilla.com', '.notify.windows.com', '.push.apple.com'];

function isAllowedEndpoint(endpoint) {
    let u;
    try { u = new URL(String(endpoint || '')); } catch (e) { return false; }
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
    const host = u.hostname.toLowerCase();
    if (EXACT_HOSTS.has(host)) return true;
    return HOST_SUFFIXES.some((s) => host.endsWith(s) && host.length > s.length);
}

module.exports = { isAllowedEndpoint };
