const http = require("http");
const fs = require("fs");
const path = require("path");
const assert = require("assert");

process.env.NODE_ENV = "test";
const TEST_TOKEN = process.env.HARUELEC_INTERNAL_TOKEN || "test_internal_secret_token_32bytes_v41";
process.env.HARUELEC_INTERNAL_TOKEN = TEST_TOKEN;

const { startServer } = require("../server");

const TEST_PORT = 18092;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

function request(method, reqPath, body = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(reqPath, BASE_URL);
    const options = {
      method,
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      headers: { ...headers }
    };
    if (body !== null && !options.headers["Content-Type"]) {
      options.headers["Content-Type"] = "application/json";
    }
    const req = http.request(options, (res) => {
      let raw = "";
      res.on("data", chunk => (raw += chunk));
      res.on("end", () => {
        let data = {};
        try { data = raw ? JSON.parse(raw) : {}; } catch (e) {}
        resolve({ status: res.statusCode, headers: res.headers, data, raw });
      });
    });
    req.on("error", reject);
    if (body !== null) req.write(typeof body === "string" ? body : JSON.stringify(body));
    req.end();
  });
}

function makeSampleTrioQuestions(dateStr) {
  return [
    {
      subject_id: 1,
      sub_subject: "전기자기학",
      chapter_name: "제1장 정전계",
      level: 3,
      question: `[AI테스트 ${dateStr}] 진공 중 점전하 2μC에서 0.3m 떨어진 지점의 전계 세기[V/m]는?`,
      options: ["1×10^5", "2×10^5", "3×10^5", "4×10^5"],
      answer: 2,
      hint: "쿨롱의 전계 공식 E = kQ/r^2에서 거리 제곱을 단위[m]로 대입해 보세요.",
      explanation: "【공식 출처】 Q-Net 전기자기학 제1장\n【상세 풀이】 E = 9×10^9 × 2×10^-6 / 0.09 = 2×10^5 V/m\n【오답 분석】 ② 정답",
      ai_meta: { assistant: "muse", assistant_label: "뮤즈 (Muse)", generated_date: dateStr, batch_id: `ai_${dateStr}_0300`, is_fallback: false },
      source_meta: { origin_type: "ai_muse", source_name: "뮤즈 (Meta Muse) 일일 출제" }
    },
    {
      subject_id: 2,
      sub_subject: "전력공학",
      chapter_name: "제2장 선로정수",
      level: 3,
      question: `[AI테스트 ${dateStr}] 3상 3선식 송전선로에서 코로나 임계전압을 높이는 방법으로 옳은 것은?`,
      options: ["전선 반지름을 줄인다", "복도체를 사용한다", "표면 계수를 낮춘다", "기압을 낮춘다"],
      answer: 2,
      hint: "전선 표면의 전위경도를 낮추는 도체 배치 방식을 떠올려 보세요.",
      explanation: "【공식 출처】 Q-Net 전력공학 제2장\n【상세 풀이】 복도체 채용 시 등가반지름이 커져 코로나 임계전압이 상승합니다.\n【오답 분석】 ② 정답",
      ai_meta: { assistant: "muse", assistant_label: "뮤즈 (Muse)", generated_date: dateStr, batch_id: `ai_${dateStr}_0300`, is_fallback: false },
      source_meta: { origin_type: "ai_muse", source_name: "뮤즈 (Meta Muse) 일일 출제" }
    },
    {
      subject_id: 3,
      sub_subject: "전기기기",
      chapter_name: "제3장 유도전동기",
      level: 3,
      question: `[AI테스트 ${dateStr}] 4극 60Hz 3상 유도전동기의 동기속도[rpm]는?`,
      options: ["900", "1200", "1800", "3600"],
      answer: 3,
      hint: "동기속도 Ns = 120f / P 공식을 적용해 보세요.",
      explanation: "【공식 출처】 Q-Net 전기기기 제3장\n【상세 풀이】 Ns = 120 × 60 / 4 = 1800 rpm\n【오답 분석】 ③ 정답",
      ai_meta: { assistant: "pickle", assistant_label: "피클 (Pickle)", generated_date: dateStr, batch_id: `ai_${dateStr}_0300`, is_fallback: false },
      source_meta: { origin_type: "ai_pickle", source_name: "피클 (Pickle) 일일 출제" }
    },
    {
      subject_id: 4,
      sub_subject: "회로이론 및 제어공학", // intentionally invalid for sub4 -> must normalize to "회로이론" or "제어공학"
      chapter_name: "제2장 교류회로",
      level: 3,
      question: `[AI테스트 ${dateStr}] R=6Ω, XL=8Ω 직렬 회로의 임피던스 크기[Ω]는?`,
      options: ["8", "10", "12", "14"],
      answer: 2,
      hint: "직각삼각형 빗변 공식 Z = √(R² + X²)를 이용해 보세요.",
      explanation: "【공식 출처】 Q-Net 회로이론 제2장\n【상세 풀이】 Z = √(6² + 8²) = 10 Ω\n【오답 분석】 ② 정답",
      ai_meta: { assistant: "pickle", assistant_label: "피클 (Pickle)", generated_date: dateStr, batch_id: `ai_${dateStr}_0300`, is_fallback: false },
      source_meta: { origin_type: "ai_pickle", source_name: "피클 (Pickle) 일일 출제" }
    },
    {
      subject_id: 5,
      sub_subject: "전기설비기술기준",
      chapter_name: "KEC 저압전압",
      level: 2,
      question: `[AI테스트 ${dateStr}] KEC에서 규정하는 교류 저압의 전압 범위는?`,
      options: ["600V 이하", "750V 이하", "1,000V 이하", "1,500V 이하"],
      answer: 3,
      hint: "KEC 개정으로 교류 저압 상한이 IEC 국제표준과 동일하게 상향되었습니다.",
      explanation: "【공식 출처】 KEC 제111.1조\n【상세 풀이】 KEC 저압은 교류 1,000V 이하, 직류 1,500V 이하입니다.\n【오답 분석】 ③ 정답",
      ai_meta: { assistant: "bird", assistant_label: "버드 (Bird)", generated_date: dateStr, batch_id: `ai_${dateStr}_0300`, is_fallback: false },
      source_meta: { origin_type: "ai_bird", source_name: "버드 (Naver Bird) 일일 출제" }
    }
  ];
}

async function runTests() {
  console.log("🤖 Testing HaruElec AI Daily Internal Import & Query APIs...");
  const customPath = path.join(__dirname, "..", "data", "questions_custom.json");
  const setsPath = path.join(__dirname, "..", "data", "ai_daily_sets.json");
  const prevCustom = fs.existsSync(customPath) ? fs.readFileSync(customPath, "utf8") : null;
  const prevSets = fs.existsSync(setsPath) ? fs.readFileSync(setsPath, "utf8") : null;

  const server = await startServer(TEST_PORT);
  try {
    const testDate = "2026-12-17";
    const items = makeSampleTrioQuestions(testDate);

    // 1. Reject missing or wrong X-Internal-Token with 403
    const noTok = await request("POST", "/api/internal/ai-daily/import", {
      date: testDate, mode: "split_5", questions: items
    });
    assert.strictEqual(noTok.status, 403, `Expected 403 without token, got ${noTok.status}`);

    const badTok = await request("POST", "/api/internal/ai-daily/import", {
      date: testDate, mode: "split_5", questions: items
    }, { "X-Internal-Token": "wrong_token" });
    assert.strictEqual(badTok.status, 403, `Expected 403 with wrong token, got ${badTok.status}`);

    // 2. Valid internal import of 5 trio questions
    const imp1 = await request("POST", "/api/internal/ai-daily/import", {
      date: testDate,
      batchId: "ai_20261217_0300",
      mode: "split_5",
      questions: items
    }, { "X-Internal-Token": TEST_TOKEN });
    assert.strictEqual(imp1.status, 200, `Expected 200 on valid import, got ${imp1.status}: ${imp1.raw}`);
    assert.strictEqual(imp1.data.success, true);
    assert.strictEqual(imp1.data.date, testDate);
    assert.strictEqual(imp1.data.added, 5);
    assert.strictEqual(imp1.data.questionIds.length, 5);

    // 3. Re-importing same date + same stems must be idempotent (0 new IDs added)
    const imp2 = await request("POST", "/api/internal/ai-daily/import", {
      date: testDate,
      batchId: "ai_20261217_0300",
      mode: "split_5",
      questions: items
    }, { "X-Internal-Token": TEST_TOKEN });
    assert.strictEqual(imp2.status, 200);
    assert.strictEqual(imp2.data.added, 0, "Idempotent re-import must not duplicate question IDs");
    assert.deepStrictEqual(imp2.data.questionIds, imp1.data.questionIds);

    // 4. GET /api/questions/ai-daily?date=2026-12-17 returns all 5 with free_hint=true and valid sub4 sub_subject
    const getAll = await request("GET", `/api/questions/ai-daily?date=${testDate}`);
    assert.strictEqual(getAll.status, 200);
    assert.strictEqual(getAll.data.success, true);
    assert.strictEqual(getAll.data.setDate, testDate);
    assert.strictEqual(getAll.data.isLatestFallback, false);
    assert.strictEqual(getAll.data.scheduledHourKst, 3);
    assert.strictEqual(getAll.data.total, 5);
    assert.ok(Array.isArray(getAll.data.availableDates) && getAll.data.availableDates.length >= 1, "availableDates must list stored AI sets");
    assert.strictEqual(getAll.data.availableDates[0].date, testDate);
    assert.ok(getAll.data.totalAccumulatedAi >= 5, "totalAccumulatedAi must count accumulated AI questions");
    getAll.data.questions.forEach((q) => {
      assert.strictEqual(q.free_hint, true, "All AI daily questions must have free_hint=true");
      if (q.subject_id === 4) {
        assert.ok(q.sub_subject === "회로이론" || q.sub_subject === "제어공학", `Invalid sub4 sub_subject: ${q.sub_subject}`);
      }
    });

    // 5. Filter by assistant=muse -> 2 items
    const getMuse = await request("GET", `/api/questions/ai-daily?date=${testDate}&assistant=muse`);
    assert.strictEqual(getMuse.status, 200);
    assert.strictEqual(getMuse.data.total, 2);
    assert.ok(getMuse.data.questions.every(q => q.ai_meta && q.ai_meta.assistant === "muse"));

    // 6. Future date before 03:00 -> falls back to latest available set with isLatestFallback=true
    const getFallback = await request("GET", "/api/questions/ai-daily?date=2099-01-01");
    assert.strictEqual(getFallback.status, 200);
    assert.strictEqual(getFallback.data.isLatestFallback, true);
    assert.strictEqual(getFallback.data.setDate, testDate);
    assert.strictEqual(getFallback.data.total, 5);

    // 7. Reject prompt template placeholder questions with 400
    const badPlaceholder = await request("POST", "/api/internal/ai-daily/import", {
      setDate: testDate,
      questions: [
        {
          subject_id: 1,
          question: "(문항 본문)",
          options: ["(첫 번째 보기)", "(두 번째 보기)", "(세 번째 보기)", "(네 번째 보기)"],
          answer: 1,
          hint: "(정답 번호를 밝히지 않는 뮤즈 스타일 공식·접근법 힌트)",
          explanation: "【공식 출처】 ... 【상세 풀이】 ... 【오답 분석】 ...",
          source_meta: { origin_type: "ai_muse" }
        }
      ]
    }, { "X-Internal-Token": TEST_TOKEN });
    assert.strictEqual(badPlaceholder.status, 400, `Expected 400 for placeholder item, got ${badPlaceholder.status}`);

    // 8. Re-importing same date prunes old replaced question IDs from custom_questions.json
    const replacedRes = await request("POST", "/api/internal/ai-daily/import", {
      setDate: testDate,
      questions: [
        {
          subject_id: 1,
          question: "교체된 전기자기학 실전 문항: 진공 중 전계 세기 $E$의 단위로 옳은 것은?",
          options: ["$V/m$", "$A/m$", "$Wb$", "$T$"],
          answer: 1,
          hint: "전위 경도 $E = -\\nabla V$에서 단위를 바로 유도해 보세요.",
          explanation: "【공식 출처】 전기자기학 【상세 풀이】 $E = V/d$이므로 단위는 $V/m$입니다. 【오답 분석】 나머지는 자계·자속·자속밀도 단위입니다.",
          source_meta: { origin_type: "ai_muse" }
        }
      ]
    }, { "X-Internal-Token": TEST_TOKEN });
    assert.strictEqual(replacedRes.status, 200);
    assert.strictEqual(replacedRes.data.ok, true);
    assert.strictEqual(replacedRes.data.totalInSet, 1);
    const afterReplace = await request("GET", `/api/questions/ai-daily?date=${testDate}`);
    assert.strictEqual(afterReplace.data.total, 1);
    const customAfter = JSON.parse(fs.readFileSync(customPath, "utf8"));
    for (const oldId of imp1.data.questionIds) {
      assert.ok(!customAfter.some(item => item.id === oldId), `Stale replaced ID ${oldId} must be pruned from custom_questions.json`);
    }

    console.log("✅ All HaruElec AI Daily API tests passed!");
  } finally {
    server.close();
    try {
      if (prevCustom === null) {
        if (fs.existsSync(customPath)) fs.unlinkSync(customPath);
      } else {
        fs.writeFileSync(customPath, prevCustom, "utf8");
      }
      if (prevSets === null) {
        if (fs.existsSync(setsPath)) fs.unlinkSync(setsPath);
      } else {
        fs.writeFileSync(setsPath, prevSets, "utf8");
      }
    } catch (e) {}
  }
}

runTests().catch((err) => {
  console.error("❌ AI Daily API Test failed:", err);
  process.exit(1);
});
