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

  const customQuestionsPath = path.join(__dirname, "..", "data", "questions_custom.json");
  const customSnapshotsDir = path.join(__dirname, "..", "data", "snapshots", "_test_upload");
  const prevCustomQuestions = fs.existsSync(customQuestionsPath) ? fs.readFileSync(customQuestionsPath, "utf8") : null;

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

    // --- Part 2: Admin Snapshot Upload & Question Import ---
    // 6. Unauthenticated and non-admin upload -> 403
    const unauthUp = await request("POST", "/api/admin/snapshots/upload", {
      filename: "_test_upload/fail.webp",
      dataBase64: VALID_WEBP.toString("base64")
    });
    assert.strictEqual(unauthUp.status, 403, `Expected 403 for unauth upload, got ${unauthUp.status}`);

    const normalUser = `snap_user_${Date.now()}`;
    const regUser = await request("POST", "/api/auth/register", {
      username: normalUser,
      password: "user_pass_123!",
      nickname: "일반수험생"
    });
    assert.strictEqual(regUser.status, 200);
    const nonAdminUp = await request("POST", "/api/admin/snapshots/upload", {
      filename: "_test_upload/fail2.webp",
      dataBase64: VALID_WEBP.toString("base64")
    }, { Authorization: `Bearer ${regUser.data.token}` });
    assert.strictEqual(nonAdminUp.status, 403, `Expected 403 for non-admin upload, got ${nonAdminUp.status}`);

    // Obtain admin ('단민러브') token
    let adminToken;
    const adminReg = await request("POST", "/api/auth/register", {
      username: "단민러브",
      password: "admin_password123!",
      nickname: "단민러브 관리자"
    });
    if (adminReg.status === 200) {
      adminToken = adminReg.data.token;
    } else {
      const adminLogin = await request("POST", "/api/auth/login", {
        username: "단민러브",
        password: "admin_password123!"
      });
      adminToken = adminLogin.data.token;
    }
    assert.ok(adminToken, "Admin token required for Task 2 tests");

    // 7. Reject spoofed HTML/SVG bytes claiming .webp
    const fakeBytes = Buffer.from("<svg onload=alert(1)></svg>", "utf8").toString("base64");
    const spoofRes = await request("POST", "/api/admin/snapshots/upload", {
      subdir: "_test_upload",
      filename: "spoof.webp",
      dataBase64: fakeBytes
    }, { Authorization: `Bearer ${adminToken}` });
    assert.strictEqual(spoofRes.status, 400, `Expected 400 for spoofed image bytes, got ${spoofRes.status}`);

    // 8. Valid WebP upload & GET retrieval from DATA_DIR/snapshots
    const validUp = await request("POST", "/api/admin/snapshots/upload", {
      subdir: "_test_upload",
      filename: "circuit_test.webp",
      dataBase64: VALID_WEBP.toString("base64")
    }, { Authorization: `Bearer ${adminToken}` });
    assert.strictEqual(validUp.status, 200, `Expected 200 for valid admin WebP upload, got ${validUp.status}`);
    assert.strictEqual(validUp.data.success, true);
    assert.strictEqual(validUp.data.url, "/snapshots/_test_upload/circuit_test.webp");

    const fetchUploaded = await request("GET", validUp.data.url);
    assert.strictEqual(fetchUploaded.status, 200);
    assert.strictEqual(fetchUploaded.headers["content-type"], "image/webp");
    assert.ok(Buffer.compare(fetchUploaded.buf, VALID_WEBP) === 0);

    // 9. Admin question import & deduplication
    const sampleQuestion = {
      id: 99001,
      subject_id: 4,
      subject: "회로이론 및 제어공학",
      sub_subject: "회로이론",
      chapter_id: 2,
      chapter_name: "제2장 교류회로 및 페이저",
      exam_track: "written",
      level: 3,
      level_name: "실전/응용",
      year: "2024년 1회 기출",
      official_source: "한국산업인력공단 회로이론 출제기준",
      question: "다음 그림과 같은 RLC 직렬 공진회로 스냅샷 테스트 문항의 공진 임피던스[Ω]는?",
      options: ["10 Ω", "20 Ω", "30 Ω", "40 Ω"],
      answer: 1,
      hint: "공진 시 리액턴스 상쇄",
      explanation: "【공식 출처】 회로이론\n【상세 풀이】 공진 시 $Z = R = 10\\Omega$ 입니다.\n【오답 분석】 ① [정답] 10 Ω",
      source_meta: {
        origin_type: "cbt_web",
        source_name: "전자문제집 CBT",
        source_url: "https://www.comcbt.com/xe/kt"
      },
      media: {
        questionImages: [{ url: validUp.data.url, alt: "RLC 회로도" }],
        optionImages: [null, null, null, null],
        explanationImages: [{ url: validUp.data.url, alt: "임피던스 도해" }]
      }
    };

    const impRes1 = await request("POST", "/api/admin/questions/import", {
      questions: [sampleQuestion]
    }, { Authorization: `Bearer ${adminToken}` });
    assert.strictEqual(impRes1.status, 200, `Expected 200 for import, got ${impRes1.status}: ${impRes1.raw}`);
    assert.strictEqual(impRes1.data.success, true);
    assert.strictEqual(impRes1.data.added, 1);

    const byIdsRes = await request("POST", "/api/questions/by-ids", { ids: [99001] });
    assert.strictEqual(byIdsRes.status, 200);
    assert.strictEqual(byIdsRes.data.questions.length, 1);
    assert.strictEqual(byIdsRes.data.questions[0].has_image, true);

    // Duplicate import with same dedupe_hash (different ID) must not duplicate
    const dupQuestion = { ...sampleQuestion, id: 99002 };
    const impRes2 = await request("POST", "/api/admin/questions/import", {
      questions: [dupQuestion]
    }, { Authorization: `Bearer ${adminToken}` });
    assert.strictEqual(impRes2.status, 200);
    assert.strictEqual(impRes2.data.added, 0, "Duplicate dedupe_hash must not add a second question");

    // 10. Collision-safe filenames on Korean/duplicate admin uploads
    const koUp1 = await request("POST", "/api/admin/snapshots/upload", {
      subdir: "_test_upload",
      filename: "회로도.webp",
      dataBase64: VALID_WEBP.toString("base64")
    }, { Authorization: `Bearer ${adminToken}` });
    const koUp2 = await request("POST", "/api/admin/snapshots/upload", {
      subdir: "_test_upload",
      filename: "벡터도.webp",
      dataBase64: VALID_WEBP.toString("base64")
    }, { Authorization: `Bearer ${adminToken}` });
    assert.strictEqual(koUp1.status, 200);
    assert.strictEqual(koUp2.status, 200);
    assert.notStrictEqual(koUp1.data.url, koUp2.data.url, "Korean/colliding admin filenames must not overwrite each other");

    // 11. Subject 4 sub_subject normalization, explanation fallback & seed ID protection
    const sub4Import = await request("POST", "/api/admin/questions/import", {
      questions: [{
        id: 1, // Seed ID collision attempt must not overwrite seed Q1
        subject_id: 4,
        question: `관리자 테스트 4과목 스냅샷 문항 ${Date.now()}`,
        options: ["1A", "2A", "3A", "4A"],
        answer: 2
      }]
    }, { Authorization: `Bearer ${adminToken}` });
    assert.strictEqual(sub4Import.status, 200, `Expected 200, got ${sub4Import.status}: ${sub4Import.raw}`);
    const q1Check = await request("POST", "/api/questions/by-ids", { ids: [1] });
    assert.ok(q1Check.data.questions[0].question.includes("쿨롱") || q1Check.data.questions[0].question.includes("점전하"), "Seed Q1 must not be overwritten");

    console.log("✅ Snapshot Storage, Admin Upload & Question Import tests passed!");
  } finally {
    server.close();
    try {
      fs.rmSync(pubTestDir, { recursive: true, force: true });
      fs.rmSync(customSnapshotsDir, { recursive: true, force: true });
      if (prevCustomQuestions === null) {
        if (fs.existsSync(customQuestionsPath)) fs.unlinkSync(customQuestionsPath);
      } else {
        fs.writeFileSync(customQuestionsPath, prevCustomQuestions, "utf8");
      }
    } catch (e) {}
  }
}

runTests().catch((err) => {
  console.error("❌ Test failed:", err);
  process.exit(1);
});
