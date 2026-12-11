// scripts/test-shared-utils.js：2026-12-11 合併重複程式碼後的回歸測試。
//  - api/xpath-lite.js 的 decodeHtmlEntities（kazumi／manga／novel／subscriptions-checker 共用）
//  - api/owner.js 的站長帳號判斷（ai／docker／packs／server 共用）
"use strict";
const assert = require("assert");
let n = 0;
const ok = (name) => { n++; console.log("  ok  " + name); };

const { decodeHtmlEntities } = require("../api/xpath-lite");
assert.strictEqual(decodeHtmlEntities(null), "");
assert.strictEqual(decodeHtmlEntities(undefined), "");
assert.strictEqual(decodeHtmlEntities("a &amp; b &lt;c&gt; &quot;d&quot; &#39;e&#39; &apos;f&apos;"), `a & b <c> "d" 'e' 'f'`);
assert.strictEqual(decodeHtmlEntities("&amp;lt;"), "&lt;", "&amp;lt; 只能還原一次");
assert.strictEqual(decodeHtmlEntities("&#8220;引號&#8221; &#x4E2D;"), "“引號” 中");
assert.strictEqual(decodeHtmlEntities("&nbsp;x&hellip;"), " x…");
assert.strictEqual(decodeHtmlEntities("&#0; &#99999999;"), "&#0; &#99999999;", "超出範圍的數字實體保留原樣");
assert.strictEqual(decodeHtmlEntities("&unknown; 5 & 6"), "&unknown; 5 & 6");
ok("decodeHtmlEntities：名稱／數字實體、不重複還原、null 安全、超出範圍保留");

const checker = require("../api/subscriptions-checker");
if (typeof checker.__decodeEntitiesForTests === "function") {
  assert.strictEqual(checker.__decodeEntitiesForTests("<![CDATA[A &amp;lt; B]]>"), "A &lt; B");
  ok("subscriptions-checker：先拆 CDATA 再還原");
}

const owner = require("../api/owner");
const withOwner = (v, fn) => { const old = process.env.OWNER_USER; if (v === undefined) delete process.env.OWNER_USER; else process.env.OWNER_USER = v; try { fn(); } finally { if (old === undefined) delete process.env.OWNER_USER; else process.env.OWNER_USER = old; } };
withOwner(undefined, () => assert.strictEqual(owner.getOwnerUser(), ""));
withOwner("default", () => assert.strictEqual(owner.getOwnerUser(), ""));
withOwner(" Jyun!@# ", () => assert.strictEqual(owner.getOwnerUser(), "jyun"));
withOwner("站長A", () => assert.strictEqual(owner.getOwnerUser(), "站長a"));
assert.strictEqual(owner.cleanUsername("a b<c>_-d"), "abc_-d");
ok("owner：沒設／default 視同沒有站長、清洗規則一致");

console.log(`\n${n} 項通過`);
