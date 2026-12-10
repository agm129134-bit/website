// scripts/test-push.js：階段 4 Web Push 的密碼學與網址白名單測試（不連網）。
// 執行：node scripts/test-push.js
const assert = require('assert');
const crypto = require('crypto');
const {
    b64urlEncode, b64urlDecode, encryptPayload, generateVapidKeys, isValidVapidKeyPair, buildVapidAuthHeader
} = require('../api/web-push-crypto');

let passed = 0;
function test(name, fn) {
    try { fn(); passed++; console.log(`✅ ${name}`); }
    catch (e) { console.error(`❌ ${name}\n   ${e.message}`); process.exitCode = 1; }
}

// RFC 8291 第 5 節（Appendix A）測試向量
const V = {
    plaintext: 'When I grow up, I want to be a watermelon',
    asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
    uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
    uaPrivate: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94',
    auth: 'BTBZMqHH6r4Tts7J_aSIgg',
    salt: 'DGv6ra1nlYgDCS1FRnbzlw',
    expected: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN'
};

// 用瀏覽器端（ua）私鑰把密文解回來，獨立驗證加密流程
function decryptAsBrowser(body, uaPrivateB64, uaPublicB64, authB64) {
    const salt = body.subarray(0, 16);
    const idlen = body[20];
    const asPublic = body.subarray(21, 21 + idlen);
    const ciphertext = body.subarray(21 + idlen);
    const ecdh = crypto.createECDH('prime256v1');
    ecdh.setPrivateKey(b64urlDecode(uaPrivateB64));
    const secret = ecdh.computeSecret(asPublic);
    const h = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
    const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), b64urlDecode(uaPublicB64), asPublic]);
    const ikm = h(h(b64urlDecode(authB64), secret), Buffer.concat([keyInfo, Buffer.from([1])]));
    const prk = h(salt, ikm);
    const cek = h(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16);
    const nonce = h(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12);
    const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
    d.setAuthTag(ciphertext.subarray(ciphertext.length - 16));
    const out = Buffer.concat([d.update(ciphertext.subarray(0, ciphertext.length - 16)), d.final()]);
    assert.strictEqual(out[out.length - 1], 2, '最後一筆 record 分隔符號應為 0x02');
    return out.subarray(0, out.length - 1).toString();
}

test('RFC 8291 測試向量：密文逐位元組相同', () => {
    const body = encryptPayload(V.plaintext, V.uaPublic, V.auth, {
        asPrivateKey: b64urlDecode(V.asPrivate), salt: b64urlDecode(V.salt)
    });
    assert.strictEqual(b64urlEncode(body), V.expected);
});

test('隨機金鑰加密後可由瀏覽器端解回原文', () => {
    const text = JSON.stringify({ title: '新書到館：3 筆更新', body: '中文、日本語テスト' });
    const body = encryptPayload(text, V.uaPublic, V.auth);
    assert.strictEqual(decryptAsBrowser(body, V.uaPrivate, V.uaPublic, V.auth), text);
});

test('p256dh／auth 格式錯誤會拋錯', () => {
    assert.throws(() => encryptPayload('x', 'AAAA', V.auth));
    assert.throws(() => encryptPayload('x', V.uaPublic, 'AAAA'));
});

test('VAPID：產生的金鑰成對，錯配會被識別', () => {
    const a = generateVapidKeys();
    const b = generateVapidKeys();
    assert.ok(isValidVapidKeyPair(a.publicKey, a.privateKey));
    assert.ok(!isValidVapidKeyPair(a.publicKey, b.privateKey));
    assert.ok(!isValidVapidKeyPair('x', 'y'));
});

test('VAPID：JWT 可用公鑰驗簽，aud 為 endpoint origin', () => {
    const k = generateVapidKeys();
    const hdr = buildVapidAuthHeader('https://fcm.googleapis.com/fcm/send/abc', { ...k, subject: 'mailto:admin@example.com' }, 1000);
    const m = /^vapid t=([^,]+), k=(.+)$/.exec(hdr);
    assert.ok(m, '標頭格式');
    assert.strictEqual(m[2], k.publicKey);
    const [h, c, s] = m[1].split('.');
    const claims = JSON.parse(b64urlDecode(c).toString());
    assert.strictEqual(claims.aud, 'https://fcm.googleapis.com');
    assert.strictEqual(claims.exp, 1000 + 12 * 3600);
    const pub = b64urlDecode(k.publicKey);
    const pubKey = crypto.createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: b64urlEncode(pub.subarray(1, 33)), y: b64urlEncode(pub.subarray(33)) } });
    assert.ok(crypto.verify('sha256', Buffer.from(`${h}.${c}`), { key: pubKey, dsaEncoding: 'ieee-p1363' }, b64urlDecode(s)));
});

// 白名單測試（api/push.js 載入時需要 db，所以只在模組存在時測）
let isAllowedEndpoint = null;
try { ({ isAllowedEndpoint } = require('../api/push-endpoints')); } catch (e) { /* 尚未建立 */ }
if (isAllowedEndpoint) {
    test('endpoint 白名單：允許主要推播服務', () => {
        for (const u of [
            'https://fcm.googleapis.com/fcm/send/abc',
            'https://updates.push.services.mozilla.com/wpush/v2/abc',
            'https://wns2-par02p.notify.windows.com/w/?token=abc',
            'https://web.push.apple.com/abc'
        ]) assert.ok(isAllowedEndpoint(u), u);
    });
    test('endpoint 白名單：拒絕內網、http、偽冒網域', () => {
        for (const u of [
            'http://fcm.googleapis.com/fcm/send/abc',
            'https://127.0.0.1/abc',
            'https://localhost/abc',
            'https://fcm.googleapis.com.evil.com/abc',
            'https://evilfcm.googleapis.com/abc',
            'https://notify.windows.com.attacker.net/x',
            'https://user:pw@fcm.googleapis.com/x',
            'https://fcm.googleapis.com:8443/x',
            'not a url'
        ]) assert.ok(!isAllowedEndpoint(u), u);
    });
}

console.log(`\n通過 ${passed} 項`);
