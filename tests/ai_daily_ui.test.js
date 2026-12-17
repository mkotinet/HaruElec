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
assert.strictEqual(app.CURRENT_APP_VERSION, "4.1.1", `Expected CURRENT_APP_VERSION 4.1.1, got ${app.CURRENT_APP_VERSION}`);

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
assert.strictEqual(restoredTarget.aiDailySetDate, today);

// 6. HTML & SW static markup checks
const indexHtml = fs.readFileSync(path.join(__dirname, "../public/index.html"), "utf8");
assert.ok(indexHtml.includes('data-mode="ai_daily"'), "index.html must include ai_daily mode tab");
assert.ok(indexHtml.includes('id="aiDailyFilterBar"'), "index.html must include #aiDailyFilterBar");
assert.ok(indexHtml.includes('id="museHintWrap"'), "index.html must include #museHintWrap");
assert.ok(indexHtml.includes('id="btnToggleMuseHint"'), "index.html must include #btnToggleMuseHint");
assert.ok(indexHtml.includes('id="museHintBody"'), "index.html must include #museHintBody");
assert.ok(indexHtml.includes("?v=4.1.1"), "index.html must reference v4.1.1 assets");

console.log("✅ All HaruElec AI Daily UI & Muse Hint tests passed!");
