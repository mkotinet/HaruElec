const assert = require("assert");
const fs = require("fs");
const path = require("path");

console.log("🛡️ Testing Snapshot UI Security, Lightbox & Filter Elements...");

const appJsCode = fs.readFileSync(path.join(__dirname, "..", "public", "js", "app.js"), "utf8");
const indexHtml = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");

const sandbox = {
  window: {},
  document: {
    addEventListener: () => {},
    getElementById: () => null,
    querySelectorAll: () => []
  },
  localStorage: { getItem: () => null, setItem: () => {} },
  module: { exports: {} }
};
const fn = new Function("window", "document", "localStorage", "module", appJsCode);
fn(sandbox.window, sandbox.document, sandbox.localStorage, sandbox.module);

const { sanitizeExternalUrl } = sandbox.module.exports;
assert.strictEqual(typeof sanitizeExternalUrl, "function", "sanitizeExternalUrl must be exported");

// 1. URL sanitization against XSS protocols
assert.strictEqual(sanitizeExternalUrl("javascript:alert(1)"), "");
assert.strictEqual(sanitizeExternalUrl("data:text/html,<script>alert(1)</script>"), "");
assert.strictEqual(sanitizeExternalUrl("/snapshots/../data/users.json"), "");
assert.strictEqual(sanitizeExternalUrl("/snapshots/cbt/q301.webp"), "/snapshots/cbt/q301.webp");
assert.strictEqual(sanitizeExternalUrl("https://www.comcbt.com/xe/kt"), "https://www.comcbt.com/xe/kt");

// 2. HTML UI elements for snapshots, lightbox, filter & version
assert.ok(indexHtml.includes('id="snapshotLightbox"'), "index.html must contain #snapshotLightbox");
assert.ok(indexHtml.includes('id="btnExitLightbox"'), "index.html must contain #btnExitLightbox");
assert.ok(indexHtml.includes('id="filterHasImageBtn"'), "index.html must contain #filterHasImageBtn");
assert.ok(indexHtml.includes('id="adminImportModal"'), "index.html must contain #adminImportModal");
assert.ok(indexHtml.includes('style.css?v=4.0.0'), "index.html must load style.css?v=4.0.0");
assert.ok(indexHtml.includes('app.js?v=4.0.0'), "index.html must load app.js?v=4.0.0");

// 3. No unsafe innerHTML interpolation with media or source_meta fields
assert.ok(!/innerHTML\s*=.*\b(q\.media|img\.alt|img\.caption|source_meta)\b/.test(appJsCode), "Must not interpolate media/source_meta into innerHTML");

console.log("✅ Snapshot UI Security, Lightbox & Filter tests passed!");
