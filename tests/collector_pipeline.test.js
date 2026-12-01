const assert = require("assert");
const fs = require("fs");
const path = require("path");

console.log("🤖 Testing Collector Pipeline, Normalization, Deduplication & Ego-Browser Guard...");

const {
  normalizeCollectedCandidate,
  mergeCandidatesIntoBank
} = require("../scripts/merge_question_bank");

// 1. Reject foreign-standard items (non-Korean codes like NEC / FE / Denken)
const foreignRes = normalizeCollectedCandidate({
  subject_id: 5,
  standard: "NEC",
  language: "en",
  question: "According to NEC Article 250, what is the grounding electrode conductor size?",
  options: ["6 AWG", "4 AWG", "2 AWG", "1/0 AWG"],
  answer: 1,
  explanation: "NEC Table 250.66"
});
assert.strictEqual(foreignRes.valid, false, "Foreign standard item must be rejected");
assert.ok(foreignRes.reason.includes("국내"), `Expected domestic-only rejection reason, got: ${foreignRes.reason}`);

// 2. Deterministic sha256 dedupe_hash ignoring whitespace differences & auto 3-section explanation formatting
const normA = normalizeCollectedCandidate({
  subject_id: 4,
  question: "  RLC 직렬  회로에서   공진 주파수는? ",
  options: ["1/(2π√LC)", "2π√LC", "R/(2πL)", "1/(RC)"],
  answer: 1,
  explanation: "공진 시 유도성 리액턴스와 용량성 리액턴스가 같습니다.",
  source_meta: {
    origin_type: "cbt_web",
    source_name: "전자문제집 CBT",
    source_url: "https://www.comcbt.com/xe/kt"
  },
  media: {
    questionImages: [{ url: "/snapshots/cbt_web/q_test.webp", alt: "RLC 회로도" }]
  }
});
const normB = normalizeCollectedCandidate({
  subject_id: 4,
  question: "RLC 직렬 회로에서 공진 주파수는?",
  options: ["1/(2π√LC)", "2π√LC", "R/(2πL)", "1/(RC)"],
  answer: 1,
  explanation: "공진 시 유도성 리액턴스와 용량성 리액턴스가 같습니다.",
  source_meta: {
    origin_type: "cbt_web",
    source_name: "전자문제집 CBT"
  }
});
assert.strictEqual(normA.valid, true, `Expected valid candidate, got: ${normA.reason}`);
assert.strictEqual(normA.question.dedupe_hash, normB.question.dedupe_hash, "dedupe_hash must ignore whitespace differences");
assert.strictEqual(normA.question.has_image, true, "has_image must be true when questionImages present");
assert.ok(normA.question.explanation.includes("【공식 출처】"), "Explanation must be normalized with 【공식 출처】");
assert.ok(normA.question.explanation.includes("【상세 풀이】"), "Explanation must be normalized with 【상세 풀이】");
assert.ok(normA.question.explanation.includes("【오답 분석】"), "Explanation must be normalized with 【오답 분석】");

// 3. mergeCandidatesIntoBank deduplicates against existing questions and rejects missing snapshot files
const tmpPubDir = path.join(__dirname, "..", "public", "snapshots", "_test_collector");
fs.mkdirSync(tmpPubDir, { recursive: true });
const existingSnapFile = path.join(tmpPubDir, "q_valid.webp");
fs.writeFileSync(existingSnapFile, Buffer.from("RIFF\x1a\x00\x00\x00WEBPVP8L", "latin1"));

try {
  const existingBank = [
    {
      id: 300,
      subject_id: 1,
      question: "기존 문제 300번 본문입니다.",
      options: ["A", "B", "C", "D"],
      answer: 1,
      explanation: "【공식 출처】 Q-Net\n【상세 풀이】 풀이\n【오답 분석】 분석"
    }
  ];

  const mergeRes = mergeCandidatesIntoBank(
    existingBank,
    [
      // Duplicate of existing 300
      {
        subject_id: 1,
        question: "기존   문제 300번   본문입니다.",
        options: ["A", "B", "C", "D"],
        answer: 1,
        explanation: "풀이"
      },
      // Missing snapshot image -> rejected
      {
        subject_id: 4,
        question: "스냅샷 파일이 누락된 문항입니다.",
        options: ["1", "2", "3", "4"],
        answer: 2,
        explanation: "풀이",
        media: { questionImages: [{ url: "/snapshots/_test_collector/missing.webp", alt: "없음" }] }
      },
      // Valid image question -> added as id 301
      {
        subject_id: 4,
        question: "유효한 스냅샷 회로도 문항입니다.",
        options: ["10Ω", "20Ω", "30Ω", "40Ω"],
        answer: 2,
        explanation: "직렬 회로 합성 임피던스 풀이",
        source_meta: { origin_type: "cbt_pdf", source_name: "전기기사 기출 PDF" },
        media: { questionImages: [{ url: "/snapshots/_test_collector/q_valid.webp", alt: "회로도" }] }
      }
    ],
    path.join(__dirname, "..", "public")
  );

  assert.strictEqual(mergeRes.added.length, 1, "Only 1 valid non-duplicate candidate should be added");
  assert.strictEqual(mergeRes.added[0].id, 301, "New question ID must start at maxId + 1 (301)");
  assert.strictEqual(mergeRes.skippedDuplicates, 1);
  assert.strictEqual(mergeRes.rejectedMissingMedia, 1);
} finally {
  fs.rmSync(tmpPubDir, { recursive: true, force: true });
}

// 4. Static verification of ego_snapshot_collector.mjs compliance with Rule 21
const egoCollectorSrc = fs.readFileSync(
  path.join(__dirname, "..", "scripts", "collectors", "ego_snapshot_collector.mjs"),
  "utf8"
);
assert.ok(egoCollectorSrc.includes("taskSpace("), "ego_snapshot_collector.mjs must use taskSpace()");
assert.ok(egoCollectorSrc.includes("handOff("), "ego_snapshot_collector.mjs must call handOff() on CAPTCHA/login gate");
assert.ok(egoCollectorSrc.includes("Page.captureScreenshot"), "ego_snapshot_collector.mjs must capture clipped DOM snapshots via CDP");
assert.ok(
  !/\.(locator|getByRole|route|expect)\s*\(/.test(egoCollectorSrc),
  "ego_snapshot_collector.mjs must NOT call unsupported Playwright methods"
);

// 5. Verify pdf_snapshot_extractor.py Subject 4 split (Q61-70 제어공학, Q71-80 회로이론) & round mapping
const pdfExtSrc = fs.readFileSync(
  path.join(__dirname, "..", "scripts", "collectors", "pdf_snapshot_extractor.py"),
  "utf8"
);
assert.ok(pdfExtSrc.includes("qnum <= 70") && pdfExtSrc.includes('"제어공학"'), "Q61-70 must map to 제어공학");
assert.ok(pdfExtSrc.includes('int(mo) <= 3'), "2022-04-24 must map to 2회 (months <= 3 -> 1회)");
assert.ok(pdfExtSrc.includes("get_image_info"), "PDF cropper must expand bbox for inline equation/diagram images");

console.log("✅ Collector Pipeline & Ego-Browser Guard tests passed!");
