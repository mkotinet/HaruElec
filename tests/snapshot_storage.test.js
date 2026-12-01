const http = require("http");
const fs = require("fs");
const path = require("path");
const assert = require("assert");

const { startServer } = require("../server");

const TEST_PORT = 18091;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

// Minimal valid 1x1 lossless WebP bytes (26 bytes)
const VALID_WEBP = Buffer.from(
  "524946461a000000574542505650384c0d0000002f00000010071011118888fe0700",
  "hex"
);

function request(method, reqPath, body = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(reqPath, BASE_URL);
    const options = {
      method,
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      headers: {
        ...headers
      }
    };
    if (body !== null && !options.headers["Content-Type"]) {
      options.headers["Content-Type"] = "application/json";
    }
    const req = http.request(options, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const buf = Buffer.concat(chunks);
        const text = buf.toString("utf8");
        let data = null;
        try {
          data = text ? JSON.parse(text) : {};
        } catch (e) {}
        resolve({ status: res.statusCode, headers: res.headers, data, raw: text, buf });
      });
    });
    req.on("error", reject);
    if (body !== null) {
      req.write(typeof body === "string" ? body : JSON.stringify(body));
    }
    req.end();
  });
}

async function runTests() {
  console.log("🖼️ Testing Snapshot Storage, Dual Serving & Question Filters...");
  const pubTestDir = path.join(__dirname, "..", "public", "snapshots", "_test_tmp");
  const pubTestFile = path.join(pubTestDir, "sample.webp");
  fs.mkdirSync(pubTestDir, { recursive: true });
  fs.writeFileSync(pubTestFile, VALID_WEBP);

  const server = await startServer(TEST_PORT);
  try {
    // 1. Serve WebP from public/snapshots with image/webp MIME and security headers
    const imgRes = await request("GET", "/snapshots/_test_tmp/sample.webp");
    assert.strictEqual(imgRes.status, 200, `Expected 200 for valid WebP snapshot, got ${imgRes.status}`);
    assert.strictEqual(imgRes.headers["content-type"], "image/webp");
    assert.strictEqual(imgRes.headers["x-content-type-options"], "nosniff");
    assert.ok(Buffer.compare(imgRes.buf, VALID_WEBP) === 0, "Returned WebP bytes must match");

    // 2. Block path traversal (both normalized and encoded)
    const travRes = await request("GET", "/snapshots/../../server.js");
    assert.strictEqual(travRes.status, 403, `Expected 403 for path traversal, got ${travRes.status}`);
    const encTravRes = await request("GET", "/snapshots/%2e%2e/%2e%2e/server.js");
    assert.strictEqual(encTravRes.status, 403, `Expected 403 for encoded path traversal, got ${encTravRes.status}`);

    // 3. Block non-image extension
    const htmlRes = await request("GET", "/snapshots/_test_tmp/evil.html");
    assert.strictEqual(htmlRes.status, 403, `Expected 403 for non-image extension, got ${htmlRes.status}`);

    // 4. GET /api/questions/sources
    const srcRes = await request("GET", "/api/questions/sources");
    assert.strictEqual(srcRes.status, 200, `Expected 200 for /api/questions/sources, got ${srcRes.status}`);
    assert.strictEqual(srcRes.data.success, true);
    assert.ok(typeof srcRes.data.total === "number" && srcRes.data.total >= 300);
    assert.ok(typeof srcRes.data.withImages === "number");
    assert.ok(srcRes.data.byOrigin && typeof srcRes.data.byOrigin === "object");

    // 5. GET /api/questions/practice?has_image=1 returns only image questions
    const pracRes = await request("GET", "/api/questions/practice?has_image=1&count=20");
    assert.strictEqual(pracRes.status, 200);
    assert.ok(Array.isArray(pracRes.data.questions));
    pracRes.data.questions.forEach((q) => {
      assert.strictEqual(q.has_image, true, "has_image=1 filter must only return has_image === true items");
    });

    console.log("✅ Snapshot Storage & Dual Serving Part 1 passed!");
  } finally {
    server.close();
    try {
      fs.rmSync(pubTestDir, { recursive: true, force: true });
    } catch (e) {}
  }
}

runTests().catch((err) => {
  console.error("❌ Test failed:", err);
  process.exit(1);
});
