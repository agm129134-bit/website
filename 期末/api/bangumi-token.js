// 【總說明】api/bangumi-token.js：Bangumi 個人授權令牌（Access Token）存在伺服器（階段 6 第 23 項）。
// 以前 Token 只放在瀏覽器 sessionStorage，換分頁、重新登入就不見。現在登入帳號的 Token：
//  - 以 AES-256-GCM 加密（主金鑰 AI_KEY_SECRET，和 AI 摘要 key 同一把；AAD 綁帳號＋"bangumi"），存在 ai.db 該帳號紀錄的 bangumi 欄位
//    → ai.db 本來就不進完整備份、不在 publicUser()，刪帳號時整筆刪除。
//  - API 只回「已設定」、末四碼、Bangumi 使用者名稱，不回明文。
//  - Bangumi 代理路由收到 SERVER_TOKEN 這個代號時，才在伺服器端解密換成真正的 Token。
// 沒設 AI_KEY_SECRET 時無法加密，回 503，前端退回只存 sessionStorage（訪客也一樣）。
const { aiDb } = require('./db');
const { encryptKey, decryptKey, readSecret } = require('./ai');

const SERVER_TOKEN = '__server__';
const AAD_TAG = 'bangumi';

async function loadBangumiToken(user) {
    if (!user) return '';
    const secret = readSecret();
    if (!secret) return '';
    const doc = await aiDb.findOne({ user });
    if (!doc || !doc.bangumi || !doc.bangumi.data) return '';
    return decryptKey(secret, user, AAD_TAG, doc.bangumi) || '';
}

async function getBangumiTokenStatus(user) {
    const doc = user ? await aiDb.findOne({ user }) : null;
    const b = doc && doc.bangumi;
    return {
        canStore: Boolean(readSecret()),
        hasToken: Boolean(b && b.data),
        last4: (b && b.last4) || '',
        bgmUser: (b && b.bgmUser) || '',
        updatedAt: (b && b.updatedAt) || null
    };
}

async function saveBangumiToken(user, token, bgmUser) {
    const secret = readSecret();
    if (!secret) return false;
    const enc = encryptKey(secret, user, AAD_TAG, token);
    await aiDb.update({ user }, {
        $set: {
            user,
            bangumi: { ...enc, last4: token.slice(-4), bgmUser: String(bgmUser || '').slice(0, 60), updatedAt: new Date().toISOString() }
        }
    }, { upsert: true });
    return true;
}

async function deleteBangumiToken(user) {
    await aiDb.update({ user }, { $unset: { bangumi: true } }, {});
}

module.exports = { SERVER_TOKEN, loadBangumiToken, getBangumiTokenStatus, saveBangumiToken, deleteBangumiToken };
