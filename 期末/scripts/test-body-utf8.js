// scripts/test-body-utf8.js：階段 6 第 15 項的回歸測試。
// 模擬請求內容被切成好幾塊、而且切點落在中文字的 UTF-8 位元組中間，檢查讀出來的 JSON 沒有替代字元（U+FFFD）。
"use strict";
const { Readable } = require("stream");
const assert = require("assert");

function fakeReq(buf, cut) {
  // 每 cut 個位元組切一塊，故意切在多位元組字元中間
  const parts = [];
  for (let i = 0; i < buf.length; i += cut) parts.push(buf.subarray(i, i + cut));
  const r = Readable.from(parts, { objectMode: false });
  r.headers = {};
  return r;
}

const payload = { title: "第4話 藤丸立香想不明白", desc: "拒答率暴跌 這個陷阱".repeat(50) };
const buf = Buffer.from(JSON.stringify(payload), "utf8");

(async () => {
  let n = 0;
  const { parseRequestBody } = require("../api/sync.js");
  for (const cut of [1, 2, 4, 7, 1000]) {
    const got = await parseRequestBody(fakeReq(buf, cut));
    assert.deepStrictEqual(got, payload, `api/sync.js parseRequestBody 每 ${cut} bytes 一塊時讀壞了`);
    n++;
  }
  console.log(`  ok  api/sync.js parseRequestBody：切成 1／2／4／7／1000 bytes 都沒有替代字元`);
  console.log(`\n${n} 項通過`);
})().catch((e) => { console.error("失敗：", e.message); process.exit(1); });
