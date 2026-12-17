const assert = require("assert");
const fs = require("fs");
const path = require("path");

// Minimal localStorage mock for Node testing
const store = {};
global.localStorage = {
  getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; },
  clear: () => { Object.keys(store).forEach(k => delete store[k]); }
};

const app = require("../public/js/app.js");

console.log("🎨 Testing HaruElec AI Daily UI, Zero-Cost Muse Hint & Reward Guard...");

// 1. Version bump check
assert.strictEqual(app.CURRENT_APP_VERSION, "4.3.0", `Expected CURRENT_APP_VERSION 4.3.0, got ${app.CURRENT_APP_VERSION}`);

// 2. isFreeHintQuestion helper
assert.strictEqual(typeof app.isFreeHintQuestion, "function", "isFreeHintQuestion must be exported");
assert.strictEqual(
  app.isFreeHintQuestion({ id: 90001, free_hint: true, hint: "공식 힌트" }, "daily"),
  true,
  "Question with free_hint=true must be free hint"
);
assert.strictEqual(
  app.isFreeHintQuestion({ id: 90002, source_meta: { origin_type: "ai_muse" }, hint: "뮤즈 힌트" }, "practice"),
  true,
  "Question with origin_type=ai_muse must be free hint"
);
assert.strictEqual(
  app.isFreeHintQuestion({ id: 90003, hint: "AI 모드 힌트" }, "ai_daily"),
  true,
  "Any question in ai_daily mode must be free hint"
);
assert.strictEqual(
  app.isFreeHintQuestion({ id: 101, hint: "일반 기출 힌트" }, "daily"),
  false,
  "Regular question in daily mode must NOT be free hint"
);

// 3. Zero-deduction hint logic for AI questions (even when hint item count is 0)
const mockAiState = {
  mode: "ai_daily",
  items: { eraser5050: 2, heart: 2, booster2x: 2, hint: 0, clover: 1, timemachine: 1, magnet: 1 }
};
const aiHintRes = app.useItemHintLogic(
  { id: 90001, free_hint: true, hint: "옴의 법칙 $I = V/R$을 먼저 세워 보세요." },
  mockAiState
);
assert.strictEqual(aiHintRes.success, true, "Free hint should succeed even when items.hint is 0");
assert.strictEqual(aiHintRes.free, true, "Free hint response must flag free=true");
assert.strictEqual(mockAiState.items.hint, 0, "Free hint must not deduct items.hint");

const mockAiStateWithItems = {
  mode: "daily",
  items: { eraser5050: 2, heart: 2, booster2x: 2, hint: 2, clover: 1, timemachine: 1, magnet: 1 }
};
const aiOriginHintRes = app.useItemHintLogic(
  { id: 90002, source_meta: { origin_type: "ai_pickle" }, hint: "단상 전력 공식부터 확인하세요." },
  mockAiStateWithItems
);
assert.strictEqual(aiOriginHintRes.success, true);
assert.strictEqual(aiOriginHintRes.free, true);
assert.strictEqual(mockAiStateWithItems.items.hint, 2, "AI origin question must not deduct items.hint even in daily/practice mode");

// Regular question still deducts 1 hint item
const regularHintRes = app.useItemHintLogic(
  { id: 101, hint: "일반 힌트" },
  mockAiStateWithItems
);
assert.strictEqual(regularHintRes.success, true);
assert.strictEqual(Boolean(regularHintRes.free), false);
assert.strictEqual(mockAiStateWithItems.items.hint, 1, "Regular question must deduct 1 hint item");

// 4. Once-per-date completion reward guard for ai_daily
assert.strictEqual(typeof app.claimAiDailyCompletionReward, "function", "claimAiDailyCompletionReward must be exported");
const rewardState = { totalPoints: 100, aiDailyRewardDates: [] };
const firstClaim = app.claimAiDailyCompletionReward(rewardState, "2026-12-17", 80, 1);
assert.strictEqual(firstClaim.alreadyClaimed, false, "First completion on setDate should award points");
assert.strictEqual(firstClaim.pointsAdded, 80, "First completion should add score points");
assert.strictEqual(rewardState.totalPoints, 180);
assert.ok(rewardState.aiDailyRewardDates.includes("2026-12-17"));

const secondClaim = app.claimAiDailyCompletionReward(rewardState, "2026-12-17", 100, 2);
assert.strictEqual(secondClaim.alreadyClaimed, true, "Second completion on same setDate must not re-award points");
assert.strictEqual(secondClaim.pointsAdded, 0);
assert.strictEqual(rewardState.totalPoints, 180, "Total points must stay unchanged on duplicate completion");

// 5. Session persistence preserves mode: "ai_daily", selectedAiAssistant, aiDailySetDate
global.localStorage.clear();
const today = app.getKSTDateString();
const saved = app.saveActiveQuizSession({
  todayDateStr: today,
  mode: "ai_daily",
  selectedAiAssistant: "muse",
  selectedAiDate: "2026-12-16",
  aiDailySetDate: today,
  currentIndex: 2,
  questions: [{ id: 90001, question: "AI Q1", options: ["1", "2", "3", "4"], answer: 1 }],
  userAnswers: { 90001: 1 }
});
assert.strictEqual(saved, true);
const restoredTarget = { todayDateStr: today };
const restored = app.restoreActiveQuizSession(restoredTarget);
assert.strictEqual(restored, true);
assert.strictEqual(restoredTarget.mode, "ai_daily");
assert.strictEqual(restoredTarget.selectedAiAssistant, "muse");
assert.strictEqual(restoredTarget.selectedAiDate, "2026-12-16");
assert.strictEqual(restoredTarget.aiDailySetDate, today);

// 6. HTML & SW static markup checks
const indexHtml = fs.readFileSync(path.join(__dirname, "../public/index.html"), "utf8");
assert.ok(indexHtml.includes('data-mode="ai_daily"'), "index.html must include ai_daily mode tab");
assert.ok(indexHtml.includes('id="aiDailyFilterBar"'), "index.html must include #aiDailyFilterBar");
assert.ok(indexHtml.includes('id="museHintWrap"'), "index.html must include #museHintWrap");
assert.ok(indexHtml.includes('id="btnToggleMuseHint"'), "index.html must include #btnToggleMuseHint");
assert.ok(indexHtml.includes('id="museHintBody"'), "index.html must include #museHintBody");
assert.ok(indexHtml.includes("?v=4.3.0"), "index.html must reference v4.3.0 assets");
assert.ok(indexHtml.includes('id="aiDailyDateSelect"'), "index.html must include past-date selector #aiDailyDateSelect");
assert.ok(indexHtml.includes('id="aiBankTotalPill"'), "index.html must include accumulated counter #aiBankTotalPill");
assert.ok(indexHtml.includes("AI 신작 10제"), "index.html must label AI 신작 10제 mode");
assert.ok(!indexHtml.includes('data-assistant="bird"'), "index.html must NOT include Bird filter button");

// 7. Rich content block parser (tables, circuit diagrams, safe inline images, XSS blocking)
assert.strictEqual(typeof app.parseRichBlocks, "function", "parseRichBlocks must be exported");
const richSample = [
  "아래 KEC 표를 참고하여 구하시오.",
  "| 구분 | 시험전압 | 최소 절연저항 |",
  "| --- | --- | --- |",
  "| SELV/PELV | $250\\,\\text{V}$ | $0.5\\,\\text{M}\\Omega$ |",
  "| $500\\,\\text{V}$ 이하 | $500\\,\\text{V}$ | $1.0\\,\\text{M}\\Omega$ |",
  "",
  "```circuit",
  "V(+) ---[ R1 ]---+---[ R2 ]--- GND",
  "```",
  "",
  "![등가회로](https://elec.danminlove.com/snapshots/cbt/sample.webp)",
  "![XSS차단](javascript:alert(1))"
].join("\n");

const blocks = app.parseRichBlocks(richSample);
const tableBlock = blocks.find(b => b.type === "table");
assert.ok(tableBlock, "Must parse GFM Markdown table block");
assert.deepStrictEqual(tableBlock.headers, ["구분", "시험전압", "최소 절연저항"]);
assert.strictEqual(tableBlock.rows.length, 2);
assert.strictEqual(tableBlock.rows[1][2], "$1.0\\,\\text{M}\\Omega$");

const diagBlock = blocks.find(b => b.type === "diagram");
assert.ok(diagBlock, "Must parse fenced diagram/code block");
assert.ok(diagBlock.text.includes("[ R1 ]"));

const imgBlocks = blocks.filter(b => b.type === "image");
assert.strictEqual(imgBlocks.length, 1, "Must keep safe https image and drop javascript: XSS image");
assert.strictEqual(imgBlocks[0].alt, "등가회로");
assert.strictEqual(imgBlocks[0].url, "https://elec.danminlove.com/snapshots/cbt/sample.webp");

// 8. <br> / <br/> tags in AI explanations convert cleanly to newlines with zero literal "<br>"
const brBlocks = app.parseRichBlocks("【공식 출처】 전기자기학<br>【상세 풀이】 $H = 10/\\pi$<br/>【오답 분석】 1번 오답");
assert.strictEqual(brBlocks.length, 1);
assert.ok(!brBlocks[0].text.includes("<br"), "Literal <br> tags must be converted to newlines");
assert.ok(brBlocks[0].text.includes("\n【상세 풀이】"), "Line break must be inserted at <br>");

console.log("✅ All HaruElec AI Daily UI & Muse Hint tests passed!");
