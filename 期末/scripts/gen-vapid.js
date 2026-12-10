// scripts/gen-vapid.js：產生一組 VAPID 金鑰，印出可直接貼進 .env 的內容（階段 4 Web Push）。
// 執行：node scripts/gen-vapid.js
// 沒設這些環境變數時，伺服器會自動產生並存在 data/vapid.json；部署到會清空 data/ 的環境（例如 Render）時，
// 建議改用環境變數固定下來，重啟後已登記的裝置才不會失效。
const { generateVapidKeys } = require('../api/web-push-crypto');
const k = generateVapidKeys();
console.log(`VAPID_PUBLIC_KEY=${k.publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${k.privateKey}`);
console.log('VAPID_SUBJECT=mailto:你的聯絡信箱');
