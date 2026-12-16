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
assert.ok(indexHtml.includes('id="searchFilterHasImageBtn"'), "index.html must contain #searchFilterHasImageBtn");
assert.ok(indexHtml.includes('id="adminImportModal"'), "index.html must contain #adminImportModal");
assert.ok(indexHtml.includes('id="importSubSubjectSelect"'), "index.html must contain #importSubSubjectSelect");
const pkgVersion = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "version.json"), "utf8")).version;
assert.ok(indexHtml.includes(`style.css?v=${pkgVersion}`), `index.html must load style.css?v=${pkgVersion}`);
assert.ok(indexHtml.includes(`app.js?v=${pkgVersion}`), `index.html must load app.js?v=${pkgVersion}`);

// 3. No unsafe innerHTML interpolation with media or source_meta fields
assert.ok(!/innerHTML\s*=.*\b(q\.media|img\.alt|img\.caption|source_meta)\b/.test(appJsCode), "Must not interpolate media/source_meta into innerHTML");

// 4. Alt+F lightbox shortcut must NOT leak answerImage or explanationImages before answering
const altFSection = appJsCode.slice(appJsCode.indexOf('e.altKey'), appJsCode.indexOf('e.altKey') + 650);
assert.ok(altFSection.includes("state.userAnswers[q.id] !== undefined"), "Alt+F shortcut must guard answerImage/explanationImages behind answered check");

// 5. performSearch must support has_image=1 filter
assert.ok(appJsCode.includes("searchFilterHasImage"), "app.js must track searchFilterHasImage");

// 6. Lightbox zoom CSS must not clip top/left overflow via transform: scale(1.85)
const cssCode = fs.readFileSync(path.join(__dirname, "..", "public", "css", "style.css"), "utf8");
assert.ok(!cssCode.includes("transform: scale(1.85)"), "Lightbox zoom must use scrollable sizing instead of transform: scale(1.85)");

console.log("✅ Snapshot UI Security, Lightbox & Filter tests passed!");
