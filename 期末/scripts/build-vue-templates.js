// ==================== Vue 3 模板預先編譯腳本 ====================
// 用途：把 vue-templates/*.html 的三份 Vue 模板預先編譯成 render 函式，輸出到 js/vue-templates.js，
//       讓瀏覽器只需載入不含編譯器的 vue.runtime.global.prod.js，藉此移除 CSP 的 'unsafe-eval'。
// 執行方式：npm run build:vue（或 node scripts/build-vue-templates.js）
"use strict";

const fs = require("fs");
const path = require("path");
const { compile } = require("@vue/compiler-dom");

const ROOT_DIR = path.resolve(__dirname, "..");
const TEMPLATES_DIR = path.join(ROOT_DIR, "vue-templates");
const OUTPUT_PATH = path.join(ROOT_DIR, "js", "vue-templates.js");

// 三份 Vue 元件對應的模板檔案與掛在 window.WL_VUE_RENDER 下的鍵名
const TARGETS = [
  { key: "learn", file: "learn.html" },
  { key: "watchHistory", file: "watch-history.html" },
  { key: "gameHub", file: "game-hub.html" },
];

const chunks = [
  "// 自動產生，請勿手改，改 vue-templates/*.html 後執行 node scripts/build-vue-templates.js",
  "window.WL_VUE_RENDER = window.WL_VUE_RENDER || {};",
  "",
];

for (const target of TARGETS) {
  const filePath = path.join(TEMPLATES_DIR, target.file);
  try {
    const source = fs.readFileSync(filePath, "utf8");
    const result = compile(source, {
      mode: "function",
      prefixIdentifiers: true,
      hoistStatic: true,
      comments: false,
      onError(err) {
        throw err;
      },
    });
    chunks.push(
      `window.WL_VUE_RENDER.${target.key} = (function (Vue) {\n${result.code}\n})(window.Vue);`,
      ""
    );
  } catch (err) {
    console.error(`[build-vue-templates] 編譯失敗（vue-templates/${target.file}）：`, err && err.message ? err.message : err);
    process.exit(1);
  }
}

fs.writeFileSync(OUTPUT_PATH, chunks.join("\n"), "utf8");
console.log(`[build-vue-templates] 已輸出 ${path.relative(ROOT_DIR, OUTPUT_PATH)}（共 ${TARGETS.length} 份模板）`);
