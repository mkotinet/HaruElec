const assert = require("assert");
const fs = require("fs");
const path = require("path");

console.log("🔀 Testing Snapshot Option Image Synced Shuffle...");

const appJsCode = fs.readFileSync(path.join(__dirname, "..", "public", "js", "app.js"), "utf8");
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

const { shuffleQuestionOptions } = sandbox.module.exports;
assert(typeof shuffleQuestionOptions === "function", "shuffleQuestionOptions must be exported");

// 1. Even with identical placeholder text, permutation-based shuffle MUST keep optionImages aligned with answer
const imgQ = {
  id: 401,
  question: "다음 파형 중 전파정류 파형은?",
  options: ["그림 보기", "그림 보기", "그림 보기", "그림 보기"],
  answer: 3,
  media: {
    optionImages: [
      { url: "/snapshots/cbt/opt1.webp", alt: "보기1" },
      { url: "/snapshots/cbt/opt2.webp", alt: "보기2" },
      { url: "/snapshots/cbt/opt3_correct.webp", alt: "보기3" },
      { url: "/snapshots/cbt/opt4.webp", alt: "보기4" }
    ],
    shuffleLocked: false
  }
};

const positions = new Set();
for (let i = 0; i < 60; i++) {
  const shuffled = shuffleQuestionOptions(imgQ);
  const ansIdx = shuffled.answer - 1;
  assert.ok(ansIdx >= 0 && ansIdx <= 3, "Answer must remain 1..4");
  assert.strictEqual(
    shuffled.media.optionImages[ansIdx].url,
    "/snapshots/cbt/opt3_correct.webp",
    "Correct optionImage must stay aligned with shuffled answer index"
  );
  positions.add(shuffled.answer);
}
assert.ok(positions.size >= 3, `Expected answer position to shuffle across trials, got ${Array.from(positions)}`);

// 2. When media.shuffleLocked is true (combined optionsSheetImage), order and answer must NOT change
const lockedQ = {
  id: 402,
  question: "다음 통합 도면 보기 중 옳은 것은?",
  options: ["①", "②", "③", "④"],
  answer: 2,
  media: {
    optionsSheetImage: { url: "/snapshots/cbt/sheet.webp", alt: "통합 보기" },
    shuffleLocked: true
  }
};

for (let i = 0; i < 20; i++) {
  const res = shuffleQuestionOptions(lockedQ);
  assert.strictEqual(res.answer, 2, "Locked question answer must not change");
  assert.deepStrictEqual(res.options, ["①", "②", "③", "④"], "Locked question options must stay in original order");
}

console.log("✅ Snapshot Option Image Synced Shuffle tests passed!");
