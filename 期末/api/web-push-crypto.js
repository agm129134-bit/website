// 【總說明】api/web-push-crypto.js：Web Push 需要的兩種密碼學運算，只用 Node 內建 crypto（不加套件，階段 4 Q1）。
//  1. encryptPayload：RFC 8291（aes128gcm）——把推播內容加密成只有那台瀏覽器解得開的格式。
//     推播服務（Google FCM、Mozilla、Microsoft、Apple）只負責轉送，看不到內容。
//  2. buildVapidAuthHeader：RFC 8292（VAPID）——用本站的私鑰簽一個 ES256 JWT，向推播服務證明「這則推播是本站送的」。
// 測試：scripts/test-push.js 用 RFC 8291 附錄的測試向量逐位元組比對。
const crypto = require('crypto');

// base64url 編碼／解碼（推播相關的金鑰都用這種格式傳遞）
function b64urlEncode(buf) {
    return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlDecode(str) {
    const s = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
    return Buffer.from(s + '='.repeat((4 - (s.length % 4)) % 4), 'base64');
}

function hmac(key, data) {
    return crypto.createHmac('sha256', key).update(data).digest();
}

/**
 * RFC 8291 加密。
 * @param {Buffer|string} plaintext 要送的內容
 * @param {string} p256dh 瀏覽器提供的公鑰（base64url，65 bytes 未壓縮點）
 * @param {string} auth 瀏覽器提供的驗證密鑰（base64url，16 bytes）
 * @param {object} [testOpts] 只給測試用：{ asPrivateKey: Buffer, salt: Buffer }，固定隨機值以比對測試向量
 * @returns {Buffer} 直接當 POST body 送出
 */
function encryptPayload(plaintext, p256dh, auth, testOpts = {}) {
    const uaPublic = b64urlDecode(p256dh);
    const authSecret = b64urlDecode(auth);
    if (uaPublic.length !== 65 || uaPublic[0] !== 0x04) throw new Error('p256dh 格式錯誤');
    if (authSecret.length !== 16) throw new Error('auth 格式錯誤');

    // 每次推播都產生一組新的臨時金鑰（application server key pair）
    const ecdh = crypto.createECDH('prime256v1');
    if (testOpts.asPrivateKey) ecdh.setPrivateKey(testOpts.asPrivateKey);
    else ecdh.generateKeys();
    const asPublic = ecdh.getPublicKey();
    const ecdhSecret = ecdh.computeSecret(uaPublic);

    // 第一段 HKDF：結合 auth secret，得到 IKM
    const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]);
    const prkKey = hmac(authSecret, ecdhSecret);
    const ikm = hmac(prkKey, Buffer.concat([keyInfo, Buffer.from([1])]));

    // 第二段 HKDF：用隨機 salt 推出內容加密金鑰（CEK）與 nonce
    const salt = testOpts.salt || crypto.randomBytes(16);
    const prk = hmac(salt, ikm);
    const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16);
    const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12);

    // 只有一筆 record：內容後面接 0x02（最後一筆的分隔符號），不另外補零
    const padded = Buffer.concat([Buffer.from(plaintext), Buffer.from([2])]);
    const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
    const encrypted = Buffer.concat([cipher.update(padded), cipher.final(), cipher.getAuthTag()]);

    // 標頭：salt(16) + record size(4, 大端) + keyid 長度(1) + keyid(臨時公鑰 65)
    const header = Buffer.alloc(16 + 4 + 1);
    salt.copy(header, 0);
    header.writeUInt32BE(4096, 16);
    header.writeUInt8(asPublic.length, 20);
    return Buffer.concat([header, asPublic, encrypted]);
}

/**
 * 產生一組 VAPID 金鑰（base64url）。
 */
function generateVapidKeys() {
    const ecdh = crypto.createECDH('prime256v1');
    ecdh.generateKeys();
    return { publicKey: b64urlEncode(ecdh.getPublicKey()), privateKey: b64urlEncode(ecdh.getPrivateKey()) };
}

/**
 * 檢查一組 VAPID 金鑰是否成對且格式正確；正確回傳 true。
 */
function isValidVapidKeyPair(publicKey, privateKey) {
    try {
        const d = b64urlDecode(privateKey);
        if (d.length !== 32) return false;
        const ecdh = crypto.createECDH('prime256v1');
        ecdh.setPrivateKey(d);
        return b64urlEncode(ecdh.getPublicKey()) === String(publicKey);
    } catch (e) {
        return false;
    }
}

function vapidPrivateKeyObject(publicKey, privateKey) {
    const pub = b64urlDecode(publicKey);
    return crypto.createPrivateKey({
        format: 'jwk',
        key: {
            kty: 'EC', crv: 'P-256',
            d: privateKey,
            x: b64urlEncode(pub.subarray(1, 33)),
            y: b64urlEncode(pub.subarray(33, 65))
        }
    });
}

/**
 * RFC 8292：產生 Authorization 標頭 `vapid t=<JWT>, k=<公鑰>`。
 * @param {string} endpoint 推播服務網址（aud 取它的 origin）
 * @param {{publicKey:string, privateKey:string, subject:string}} vapid
 * @param {number} [nowSec] 測試用
 */
function buildVapidAuthHeader(endpoint, vapid, nowSec = Math.floor(Date.now() / 1000)) {
    const aud = new URL(endpoint).origin;
    const header = b64urlEncode(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
    // exp 最長 24 小時；取 12 小時
    const claims = b64urlEncode(JSON.stringify({ aud, exp: nowSec + 12 * 3600, sub: vapid.subject }));
    const unsigned = `${header}.${claims}`;
    const sig = crypto.sign('sha256', Buffer.from(unsigned), {
        key: vapidPrivateKeyObject(vapid.publicKey, vapid.privateKey),
        dsaEncoding: 'ieee-p1363' // JWT 要的是 r||s 64 bytes，不是 DER
    });
    return `vapid t=${unsigned}.${b64urlEncode(sig)}, k=${vapid.publicKey}`;
}

module.exports = {
    b64urlEncode,
    b64urlDecode,
    encryptPayload,
    generateVapidKeys,
    isValidVapidKeyPair,
    buildVapidAuthHeader
};
