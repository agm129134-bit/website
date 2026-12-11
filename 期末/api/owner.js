// api/owner.js：站長帳號（環境變數 OWNER_USER）的共用判斷。
// 以前 ai.js、docker.js、packs.js、server.js 各自寫一份清洗規則，2026-12-11 統一到這裡。
// 清洗規則：只留英數、底線、連字號與中文（同 sync.js 註冊帳號的規則），轉小寫；'default' 視同沒設。
'use strict';

function cleanUsername(v) {
    return String(v || '').replace(/[^a-zA-Z0-9_\-一-龥]/g, '').trim().toLowerCase();
}

// 目前的站長帳號；沒設或是 'default' 回空字串
function getOwnerUser() {
    const u = cleanUsername(process.env.OWNER_USER);
    return u === 'default' ? '' : u;
}

module.exports = { cleanUsername, getOwnerUser };
