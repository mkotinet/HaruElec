/**
 * 하루전기 (Haru Elec) - Backend Server
 * Node.js Static Server & REST APIs (Zero-Dependency)
 */

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const zlib = require("zlib");
const { execSync, execFile } = require("child_process");

const PORT = parseInt(process.env.PORT || "80", 10);
const PERSISTENT_DIR = "/app/data";
const DATA_DIR = (fs.existsSync(PERSISTENT_DIR) && process.env.NODE_ENV !== "test") ? PERSISTENT_DIR : path.join(__dirname, "data");
const PUBLIC_DIR = path.resolve(__dirname, "public");
const DB_FILE = path.join(DATA_DIR, "users.json");
const LOGS_FILE = path.join(DATA_DIR, "access_logs.json");
const MESSAGES_FILE = path.join(DATA_DIR, "messages.json");
const PUSH_SUBS_FILE = path.join(DATA_DIR, "push_subscriptions.json");
const VAPID_FILE = path.join(DATA_DIR, "vapid_keys.json");
const RELEASES_DIR = path.resolve(__dirname, "releases");
const QUESTIONS_FILE = path.join(__dirname, "data", "questions.json");
const CUSTOM_QUESTIONS_FILE = path.join(DATA_DIR, "questions_custom.json");
const AI_DAILY_SETS_FILE = path.join(DATA_DIR, "ai_daily_sets.json");
const CUSTOM_SNAPSHOTS_DIR = path.resolve(DATA_DIR, "snapshots");
const PUBLIC_SNAPSHOTS_DIR = path.resolve(PUBLIC_DIR, "snapshots");
const ALLOWED_SNAPSHOT_EXTS = new Set([".webp", ".png", ".jpg", ".jpeg"]);
const VERSION_FILE = path.join(__dirname, "version.json");

// Security headers applied to all HTTP responses
const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "SAMEORIGIN",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "geolocation=(), microphone=(), camera=()",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains"
};

const ALLOWED_CORS_ORIGINS = new Set([
  "https://elec.danminlove.com",
  "http://localhost",
  "http://127.0.0.1"
]);

function getCorsOrigin(req) {
  const origin = req && req.headers && req.headers.origin;
  if (!origin) return null;
  if (ALLOWED_CORS_ORIGINS.has(origin)) return origin;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return null;
}

// Cache Git commit hash once at server startup (avoid event-loop-blocking execSync per request)
let SERVER_GIT_COMMIT = "";
try {
  SERVER_GIT_COMMIT = execSync("git rev-parse --short HEAD", { cwd: __dirname, timeout: 1000 }).toString().trim();
} catch (e) {}

// Version metadata cache (re-reads only when version.json mtime changes)
let versionCache = { mtimeMs: 0, data: { version: "3.3.0", build: "20261123_0620" } };
function getVersionInfo() {
  try {
    if (fs.existsSync(VERSION_FILE)) {
      const stat = fs.statSync(VERSION_FILE);
      if (stat.mtimeMs !== versionCache.mtimeMs) {
        const parsed = JSON.parse(fs.readFileSync(VERSION_FILE, "utf8"));
        versionCache = { mtimeMs: stat.mtimeMs, data: parsed };
      }
    }
  } catch (e) {}
  return { ...versionCache.data, ...(SERVER_GIT_COMMIT ? { commit: SERVER_GIT_COMMIT } : {}) };
}

// Atomic JSON write helper (temp file + rename to prevent partial writes / corruption)
function atomicWriteJSON(filePath, data) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tmpPath, filePath);
}

// Simple in-memory IP Rate Limiter for auth endpoints (window: 15 min)
const authRateMap = new Map();
const AUTH_RATE_WINDOW_MS = 15 * 60 * 1000;
const AUTH_RATE_MAX_ATTEMPTS = 20;

function checkAuthRateLimit(ip) {
  const now = Date.now();
  const key = ip || "unknown";
  let record = authRateMap.get(key);
  if (!record || now - record.start > AUTH_RATE_WINDOW_MS) {
    record = { count: 1, start: now };
    authRateMap.set(key, record);
    return true;
  }
  record.count++;
  if (authRateMap.size > 5000) {
    for (const [k, v] of authRateMap.entries()) {
      if (now - v.start > AUTH_RATE_WINDOW_MS) authRateMap.delete(k);
    }
  }
  return record.count <= AUTH_RATE_MAX_ATTEMPTS;
}

function escapeHtmlServer(str) {
  return String(str == null ? "" : str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Ensure data directory exists and bootstrap if in persistent container mode
if (DATA_DIR === PERSISTENT_DIR) {
  if (!fs.existsSync(PERSISTENT_DIR)) {
    fs.mkdirSync(PERSISTENT_DIR, { recursive: true });
  }
  const fallbackDir = path.join(__dirname, "data");
  const srcUsers = path.join(fallbackDir, "users.json");
  const targetUsers = path.join(DATA_DIR, "users.json");
  if (!fs.existsSync(targetUsers) && fs.existsSync(srcUsers)) {
    try {
      fs.copyFileSync(srcUsers, targetUsers);
      console.log("[Persistence] Bootstrapped users.json into /app/data");
    } catch (e) {
      console.error("Failed to bootstrap users.json:", e);
    }
  }
  const srcLogs = path.join(fallbackDir, "access_logs.json");
  const targetLogs = path.join(DATA_DIR, "access_logs.json");
  if (!fs.existsSync(targetLogs) && fs.existsSync(srcLogs)) {
    try {
      fs.copyFileSync(srcLogs, targetLogs);
      console.log("[Persistence] Bootstrapped access_logs.json into /app/data");
    } catch (e) {
      console.error("Failed to bootstrap access_logs.json:", e);
    }
  }
  const srcMessages = path.join(fallbackDir, "messages.json");
  const targetMessages = path.join(DATA_DIR, "messages.json");
  if (!fs.existsSync(targetMessages) && fs.existsSync(srcMessages)) {
    try {
      fs.copyFileSync(srcMessages, targetMessages);
      console.log("[Persistence] Bootstrapped messages.json into /app/data");
    } catch (e) {}
  }
  const srcPushSubs = path.join(fallbackDir, "push_subscriptions.json");
  const targetPushSubs = path.join(DATA_DIR, "push_subscriptions.json");
  if (!fs.existsSync(targetPushSubs) && fs.existsSync(srcPushSubs)) {
    try {
      fs.copyFileSync(srcPushSubs, targetPushSubs);
      console.log("[Persistence] Bootstrapped push_subscriptions.json into /app/data");
    } catch (e) {}
  }
  const srcVapid = path.join(fallbackDir, "vapid_keys.json");
  const targetVapid = path.join(DATA_DIR, "vapid_keys.json");
  if (!fs.existsSync(targetVapid) && fs.existsSync(srcVapid)) {
    try {
      fs.copyFileSync(srcVapid, targetVapid);
      console.log("[Persistence] Bootstrapped vapid_keys.json into /app/data");
    } catch (e) {}
  }
} else {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

// Load questions bank (base seed + persistent custom imports)
let QUESTIONS = [];
let SEED_QUESTION_IDS = new Set();

function hasQuestionMedia(q) {
  if (!q || typeof q !== "object") return false;
  if (q.has_image === true) return true;
  const m = q.media;
  if (!m || typeof m !== "object") return false;
  return Boolean(
    (Array.isArray(m.questionImages) && m.questionImages.length > 0) ||
    (Array.isArray(m.optionImages) && m.optionImages.some(Boolean)) ||
    m.optionsSheetImage ||
    m.answerImage ||
    (Array.isArray(m.explanationImages) && m.explanationImages.length > 0)
  );
}

function loadQuestions() {
  const mergedMap = new Map();
  const seedIds = new Set();
  const loadList = (filePath, isSeed = false) => {
    try {
      if (fs.existsSync(filePath)) {
        const list = JSON.parse(fs.readFileSync(filePath, "utf8"));
        if (Array.isArray(list)) {
          for (const item of list) {
            if (item && Number.isInteger(item.id)) {
              if (isSeed) seedIds.add(item.id);
              const normalized = { ...item, has_image: hasQuestionMedia(item) };
              mergedMap.set(item.id, normalized);
            }
          }
        }
      }
    } catch (e) {
      console.error(`Failed to load questions from ${filePath}:`, e);
    }
  };
  loadList(QUESTIONS_FILE, true);
  SEED_QUESTION_IDS = seedIds;
  loadList(CUSTOM_QUESTIONS_FILE, false);
  QUESTIONS = Array.from(mergedMap.values()).sort((a, b) => a.id - b.id);
  return QUESTIONS;
}

function resolveSnapshotPath(relPath) {
  if (!relPath || typeof relPath !== "string") return null;
  let decoded;
  try {
    decoded = decodeURIComponent(relPath);
  } catch (e) {
    return null;
  }
  const cleanRel = decoded.replace(/^\/+/, "");
  if (!cleanRel || cleanRel.includes("\0") || cleanRel.split(/[\\/]/).includes("..")) {
    return null;
  }
  const ext = path.extname(cleanRel).toLowerCase();
  if (!ALLOWED_SNAPSHOT_EXTS.has(ext)) {
    return null;
  }
  for (const baseDir of [CUSTOM_SNAPSHOTS_DIR, PUBLIC_SNAPSHOTS_DIR]) {
    const candidate = path.resolve(baseDir, cleanRel);
    if (!candidate.startsWith(baseDir + path.sep)) continue;
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch (e) {}
  }
  return null;
}

const MAX_ADMIN_UPLOAD_BYTES = 6 * 1024 * 1024;
const ALLOWED_ORIGIN_TYPES = new Set([
  "curated",
  "public_api",
  "community",
  "cbt_web",
  "cbt_pdf",
  "ai_muse",
  "ai_pickle",
  "ai_bird"
]);
const AI_ASSISTANT_META = {
  muse: { origin: "ai_muse", label: "뮤즈 (Muse)", sourceName: "뮤즈 (Meta Muse) 일일 출제" },
  pickle: { origin: "ai_pickle", label: "피클 (Pickle)", sourceName: "피클 (Pickle) 일일 출제" },
  bird: { origin: "ai_bird", label: "버드 (Bird)", sourceName: "버드 (Naver Bird) 일일 출제" }
};

function verifyInternalToken(req) {
  const expected = String(process.env.HARUELEC_INTERNAL_TOKEN || "").trim();
  if (!expected) {
    return { ok: false, status: 503, error: "HARUELEC_INTERNAL_TOKEN이 설정되지 않았습니다." };
  }
  const provided = String(req.headers["x-internal-token"] || "").trim();
  if (!provided) {
    return { ok: false, status: 403, error: "내부 인증 토큰(X-Internal-Token)이 필요합니다." };
  }
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, status: 403, error: "유효하지 않은 내부 인증 토큰입니다." };
  }
  return { ok: true, status: 200 };
}

function loadAiDailySets() {
  try {
    if (fs.existsSync(AI_DAILY_SETS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(AI_DAILY_SETS_FILE, "utf8"));
      if (parsed && typeof parsed === "object" && parsed.sets && typeof parsed.sets === "object") {
        return parsed;
      }
    }
  } catch (e) {
    console.error("Failed to load ai_daily_sets.json:", e);
  }
  return { sets: {} };
}

function saveAiDailySets(store) {
  try {
    const setsObj = (store && store.sets && typeof store.sets === "object") ? store.sets : {};
    const sortedDates = Object.keys(setsObj).sort();
    // Retain at most 90 recent days
    if (sortedDates.length > 90) {
      const toDrop = sortedDates.slice(0, sortedDates.length - 90);
      toDrop.forEach(d => delete setsObj[d]);
    }
    atomicWriteJSON(AI_DAILY_SETS_FILE, { sets: setsObj });
  } catch (e) {
    console.error("Failed to save ai_daily_sets.json:", e);
  }
}
const SUBJECT_NAMES_MAP = {
  1: "전기자기학",
  2: "전력공학",
  3: "전기기기",
  4: "회로이론 및 제어공학",
  5: "전기설비기술기준",
  6: "실기 전기설비설계 및 관리"
};

function detectImageFormat(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  // RIFF....WEBP
  if (
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "webp";
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) {
    return "png";
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "jpeg";
  }
  return null;
}

function computeDedupeHash(questionText) {
  const normalized = String(questionText || "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  return crypto.createHash("sha256").update(normalized).digest("hex");
}

function isSafeMediaUrl(url) {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  if (trimmed.startsWith("/snapshots/") && !trimmed.includes("..")) return true;
  return /^https?:\/\/[^\s]+$/i.test(trimmed);
}

const TEMPLATE_PLACEHOLDER_PATTERNS = [
  "(문항 본문)",
  "(첫 번째 보기)",
  "(두 번째 보기)",
  "(세 번째 보기)",
  "(네 번째 보기)",
  "(배정된 숫자",
  "(정답 번호를 밝히지",
  "【공식 출처】 ...",
  "... 【상세 풀이】",
  "... 【오답 분석】"
];

function containsTemplatePlaceholder(text) {
  if (typeof text !== "string") return false;
  return TEMPLATE_PLACEHOLDER_PATTERNS.some((marker) => text.includes(marker));
}

function validateImportedQuestion(q) {
  if (!q || typeof q !== "object") return "문항 객체 형식이 올바르지 않습니다.";
  const sid = parseInt(q.subject_id, 10);
  if (!(sid >= 1 && sid <= 6)) return "subject_id는 1~6 사이여야 합니다.";
  const qText = typeof q.question === "string" ? q.question.trim() : "";
  if (qText.length < 8) return "question 본문이 너무 짧습니다.";
  if (containsTemplatePlaceholder(qText) || qText.endsWith("…")) {
    return "question에 템플릿 안내문 또는 잘림(…)이 포함되어 있습니다.";
  }
  if (!Array.isArray(q.options) || q.options.length !== 4 || q.options.some(o => typeof o !== "string" || !o.trim())) {
    return "options는 비어 있지 않은 4개 보기 배열이어야 합니다.";
  }
  const normalizedOpts = new Set();
  for (const opt of q.options) {
    const trimmed = opt.trim();
    if (containsTemplatePlaceholder(trimmed) || trimmed.endsWith("…")) {
      return "options에 템플릿 안내문 또는 잘림(…)이 포함되어 있습니다.";
    }
    normalizedOpts.add(trimmed.toLowerCase());
  }
  if (normalizedOpts.size < 4) {
    return "options의 4개 보기는 서로 중복될 수 없습니다.";
  }
  if (typeof q.hint === "string" && (containsTemplatePlaceholder(q.hint) || q.hint.trim().endsWith("…"))) {
    return "hint에 템플릿 안내문 또는 잘림(…)이 포함되어 있습니다.";
  }
  if (typeof q.explanation === "string" && containsTemplatePlaceholder(q.explanation)) {
    return "explanation에 템플릿 안내문이 포함되어 있습니다.";
  }
  const ans = parseInt(q.answer, 10);
  if (!(ans >= 1 && ans <= 4)) return "answer는 1~4 사이여야 합니다.";
  if (q.source_meta && typeof q.source_meta === "object") {
    if (q.source_meta.origin_type && !ALLOWED_ORIGIN_TYPES.has(q.source_meta.origin_type)) {
      return `허용되지 않는 origin_type: ${q.source_meta.origin_type}`;
    }
    if (q.source_meta.source_url && !/^https?:\/\/[^\s]+$/i.test(String(q.source_meta.source_url).trim())) {
      return "source_url은 http:// 또는 https:// 형식이어야 합니다.";
    }
  }
  if (q.media && typeof q.media === "object") {
    const urls = [];
    if (Array.isArray(q.media.questionImages)) q.media.questionImages.forEach(img => img && urls.push(img.url));
    if (Array.isArray(q.media.optionImages)) q.media.optionImages.forEach(img => img && urls.push(img.url));
    if (q.media.optionsSheetImage && q.media.optionsSheetImage.url) urls.push(q.media.optionsSheetImage.url);
    if (q.media.answerImage && q.media.answerImage.url) urls.push(q.media.answerImage.url);
    if (Array.isArray(q.media.explanationImages)) q.media.explanationImages.forEach(img => img && urls.push(img.url));
    for (const u of urls) {
      if (!isSafeMediaUrl(u)) return `허용되지 않는 미디어 URL: ${u}`;
    }
  }
  return null;
}

loadQuestions();

// In-memory / JSON Database helper with mtime caching & atomic writes
let dbCache = { mtimeMs: -1, data: null };

function loadDB() {
  try {
    if (fs.existsSync(DB_FILE)) {
      const stat = fs.statSync(DB_FILE);
      if (dbCache.data && stat.mtimeMs === dbCache.mtimeMs) {
        return dbCache.data;
      }
      const parsed = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
      dbCache = { mtimeMs: stat.mtimeMs, data: parsed };
      return parsed;
    }
  } catch (e) {
    console.error("DB Load Error:", e);
  }
  const empty = { users: {}, tokens: {} };
  dbCache = { mtimeMs: 0, data: empty };
  return empty;
}

function saveDB(db) {
  try {
    atomicWriteJSON(DB_FILE, db);
    const stat = fs.statSync(DB_FILE);
    dbCache = { mtimeMs: stat.mtimeMs, data: db };
  } catch (e) {
    console.error("DB Save Error:", e);
  }
}

// Access Logs helper (Max 1,000 entries rotation)
function loadLogs() {
  try {
    if (fs.existsSync(LOGS_FILE)) {
      return JSON.parse(fs.readFileSync(LOGS_FILE, "utf8"));
    }
  } catch (e) {
    console.error("Logs Load Error:", e);
  }
  return [];
}

function saveLogs(logs) {
  try {
    const trimmed = logs.slice(-1000);
    atomicWriteJSON(LOGS_FILE, trimmed);
  } catch (e) {
    console.error("Logs Save Error:", e);
  }
}

// User-to-User Messages helper (Max 1,000 entries rotation)
function loadMessages() {
  try {
    if (fs.existsSync(MESSAGES_FILE)) {
      return JSON.parse(fs.readFileSync(MESSAGES_FILE, "utf8"));
    }
  } catch (e) {
    console.error("Messages Load Error:", e);
  }
  return [];
}

function saveMessages(messages) {
  try {
    const trimmed = Array.isArray(messages) ? messages.slice(-1000) : [];
    atomicWriteJSON(MESSAGES_FILE, trimmed);
  } catch (e) {
    console.error("Messages Save Error:", e);
  }
}

// Push Subscriptions helper
function getPushSubscriptions() {
  try {
    if (fs.existsSync(PUSH_SUBS_FILE)) {
      return JSON.parse(fs.readFileSync(PUSH_SUBS_FILE, "utf8"));
    }
  } catch (e) {}
  return [];
}

function savePushSubscriptions(subs) {
  try {
    atomicWriteJSON(PUSH_SUBS_FILE, subs);
  } catch (e) {
    console.error("Push Subs Save Error:", e);
  }
}

function getKSTTime() {
  const now = new Date();
  const utc = now.getTime() + (now.getTimezoneOffset() * 60000);
  const kst = new Date(utc + (9 * 60 * 60000));
  return kst.toISOString().replace(/T/, " ").replace(/\..+/, "");
}

function getKSTDateString(dateObj = new Date()) {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });
    return formatter.format(dateObj);
  } catch (e) {
    const now = dateObj || new Date();
    const utc = now.getTime() + (now.getTimezoneOffset() * 60000);
    const kst = new Date(utc + (9 * 60 * 60000));
    return kst.toISOString().split("T")[0];
  }
}

function getClientIp(req) {
  const forwarded = req.headers["x-forwarded-for"];
  if (forwarded) {
    return forwarded.split(",")[0].trim();
  }
  return req.socket ? (req.socket.remoteAddress || "").replace(/^.*:/, "") : "-";
}

function recordAccessLog(username, action, ip, userAgent, details = {}) {
  const logs = loadLogs();
  const entry = {
    id: "log_" + Date.now() + "_" + Math.random().toString(36).substring(2, 7),
    timestamp: new Date().toISOString(),
    kstTime: getKSTTime(),
    username: username || "게스트",
    action: action, // REGISTER, LOGIN_SUCCESS, LOGIN_FAIL, ROUND_CLEAR, DATA_SYNC
    ip: ip || "-",
    userAgent: (userAgent || "-").substring(0, 200),
    details: details
  };
  logs.push(entry);
  saveLogs(logs);
  return entry;
}

function hashPasswordLegacy(password) {
  return crypto.createHash("sha256").update(String(password) + "haru_elec_salt_2026").digest("hex");
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== "string") return { valid: false, needsUpgrade: false };
  if (storedHash.startsWith("scrypt:")) {
    const parts = storedHash.split(":");
    if (parts.length !== 3) return { valid: false, needsUpgrade: false };
    const [, salt, expectedHex] = parts;
    const derived = crypto.scryptSync(String(password), salt, 64);
    const expected = Buffer.from(expectedHex, "hex");
    if (derived.length !== expected.length) return { valid: false, needsUpgrade: false };
    return { valid: crypto.timingSafeEqual(derived, expected), needsUpgrade: false };
  }
  // Legacy SHA-256 verification with constant-time compare + transparent upgrade flag
  const legacyHex = hashPasswordLegacy(password);
  const a = Buffer.from(legacyHex, "hex");
  const b = Buffer.from(storedHash, "hex");
  if (a.length !== b.length) return { valid: false, needsUpgrade: false };
  const valid = crypto.timingSafeEqual(a, b);
  return { valid, needsUpgrade: valid };
}

function generateToken() {
  return crypto.randomBytes(24).toString("hex");
}

// Simple deterministic PRNG based on date string (MurmurHash/LCG inspired)
function getDaySeed(dateStr) {
  let h = 2166136261;
  for (let i = 0; i < dateStr.length; i++) {
    h ^= dateStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0);
}

function seededShuffle(array, seed) {
  const result = [...array];
  let s = seed;
  for (let i = result.length - 1; i > 0; i--) {
    s = (s * 9301 + 49297) % 233280;
    const rnd = s / 233280;
    const j = Math.floor(rnd * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

// Select 10 questions for daily quiz (2 per subject for written, or 10 from practical)
function getDailyQuestions(dateStr, round = 1, track = "written") {
  const roundNum = Math.max(1, parseInt(round, 10) || 1);
  const baseSeed = getDaySeed(dateStr);
  const roundOffset = (roundNum - 1) * 31;
  const seed = (baseSeed + roundOffset) >>> 0;

  if (track === "practical") {
    // 6. 실기 전기설비설계 및 관리 문제풀 (50문항)
    const practicalPool = QUESTIONS.filter(q => q.subject_id === 6 || q.exam_track === "practical");
    const pool = practicalPool.length > 0 ? practicalPool : QUESTIONS;
    const shuffled = seededShuffle(pool, seed + 6000);
    const count = 5; // 실기는 문제당 집중도가 높으므로 5문항 세트 (또는 10문항)
    const offset = ((roundNum - 1) * count) % Math.max(1, pool.length - count);
    let chosen = shuffled.slice(offset, offset + count);
    if (chosen.length < count) {
      chosen = shuffled.slice(0, count);
    }
    return chosen;
  }

  // 기본: 필기 5과목 (과목당 2문제 = 10문제)
  const bySubject = { 1: [], 2: [], 3: [], 4: [], 5: [] };
  QUESTIONS.forEach(q => {
    if (bySubject[q.subject_id]) {
      bySubject[q.subject_id].push(q);
    }
  });

  const selected = [];
  for (let sId = 1; sId <= 5; sId++) {
    const list = bySubject[sId] || [];
    const shuffled = seededShuffle(list, seed + sId * 1000);
    const offset = ((roundNum - 1) * 2) % Math.max(1, list.length - 2);
    let chosen = shuffled.slice(offset, offset + 2);
    if (chosen.length < 2) {
      chosen = shuffled.slice(0, 2);
    }
    selected.push(...chosen);
  }

  // Shuffle selected 10 questions deterministically
  return seededShuffle(selected, seed + 9999);
}

// Select 5 questions for level-graduated quiz (1:입문/기초, 2:개념/필수, 3:기출/응용, 4:심화/계산, 5:고난도/실무)
const LEVEL_NAMES = {
  1: "입문/기초",
  2: "개념/필수",
  3: "기출/응용",
  4: "심화/계산",
  5: "고난도/실무"
};

function getLevelQuestions(level = 1, round = 1, track = "written", dateStr = getKSTDateString()) {
  const lvl = Math.max(1, Math.min(5, parseInt(level, 10) || 1));
  const roundNum = Math.max(1, parseInt(round, 10) || 1);
  const baseSeed = getDaySeed(dateStr);
  const seed = (baseSeed + (roundNum - 1) * 37 + lvl * 101) >>> 0;

  let pool = QUESTIONS.filter(q => q.level === lvl);
  if (track === "practical") {
    const practicalPool = pool.filter(q => q.exam_track === "practical");
    if (practicalPool.length >= 5) pool = practicalPool;
  } else {
    const writtenPool = pool.filter(q => q.exam_track === "written");
    if (writtenPool.length >= 5) pool = writtenPool;
  }
  if (pool.length < 5) pool = QUESTIONS;

  const shuffled = seededShuffle(pool, seed);
  const offset = ((roundNum - 1) * 5) % Math.max(1, pool.length - 4);
  let chosen = shuffled.slice(offset, offset + 5);
  if (chosen.length < 5) {
    chosen = shuffled.slice(0, 5);
  }
  return chosen;
}

// Q-Net 국가기술자격 2026/2027 정기 전기기사 시험일정 및 D-Day 실시간 계산 엔진
// Q-Net Public Exam Schedule & D-Day Engine (2026 ~ 2027 Official Q-Net Certification Schedule)
function getQNetSchedule(currentKST = getKSTDateString()) {
  const schedules = [
    {
      session: "2026년 정기 기사 제1회",
      year: 2026,
      round: 1,
      written: {
        docApp: "2026-01-12 ~ 2026-01-15",
        examStart: "2026-02-07",
        examEnd: "2026-03-03",
        passDate: "2026-03-11"
      },
      practical: {
        docApp: "2026-03-24 ~ 2026-03-27",
        examStart: "2026-04-18",
        examEnd: "2026-05-06",
        passDate: "2026-06-12"
      }
    },
    {
      session: "2026년 정기 기사 제2회",
      year: 2026,
      round: 2,
      written: {
        docApp: "2026-04-14 ~ 2026-04-17",
        examStart: "2026-05-09",
        examEnd: "2026-05-30",
        passDate: "2026-06-10"
      },
      practical: {
        docApp: "2026-06-23 ~ 2026-06-26",
        examStart: "2026-07-18",
        examEnd: "2026-08-05",
        passDate: "2026-09-04"
      }
    },
    {
      session: "2026년 정기 기사 제3회",
      year: 2026,
      round: 3,
      written: {
        docApp: "2026-07-28 ~ 2026-07-31",
        examStart: "2026-08-22",
        examEnd: "2026-09-12",
        passDate: "2026-09-23"
      },
      practical: {
        docApp: "2026-10-06 ~ 2026-10-09",
        examStart: "2026-10-31",
        examEnd: "2026-11-18",
        passDate: "2026-12-18"
      }
    },
    {
      session: "2027년 정기 기사 제1회",
      year: 2027,
      round: 1,
      written: {
        docApp: "2027-01-11 ~ 2027-01-14",
        examStart: "2027-02-06",
        examEnd: "2027-03-02",
        passDate: "2027-03-10"
      },
      practical: {
        docApp: "2027-03-23 ~ 2027-03-26",
        examStart: "2027-04-17",
        examEnd: "2027-05-05",
        passDate: "2027-06-11"
      }
    },
    {
      session: "2027년 정기 기사 제2회",
      year: 2027,
      round: 2,
      written: {
        docApp: "2027-04-13 ~ 2027-04-16",
        examStart: "2027-05-08",
        examEnd: "2027-05-29",
        passDate: "2027-06-09"
      },
      practical: {
        docApp: "2027-06-22 ~ 2027-06-25",
        examStart: "2027-07-17",
        examEnd: "2027-08-04",
        passDate: "2027-09-03"
      }
    },
    {
      session: "2027년 정기 기사 제3회",
      year: 2027,
      round: 3,
      written: {
        docApp: "2027-07-27 ~ 2027-07-30",
        examStart: "2027-08-21",
        examEnd: "2027-09-11",
        passDate: "2027-09-22"
      },
      practical: {
        docApp: "2027-10-05 ~ 2027-10-08",
        examStart: "2027-10-30",
        examEnd: "2027-11-17",
        passDate: "2027-12-17"
      }
    }
  ];

  // Precise UTC Day Difference Helper (Zero Jitter, Zero Timezone Drift)
  function calcPreciseDDay(targetDateStr, curDateStr) {
    const [ty, tm, td] = targetDateStr.split("-").map(Number);
    const [cy, cm, cd] = curDateStr.split("-").map(Number);
    const targetUtc = Date.UTC(ty, tm - 1, td);
    const curUtc = Date.UTC(cy, cm - 1, cd);
    return Math.round((targetUtc - curUtc) / 86400000);
  }

  // Evaluate D-Day and active status for each exam
  const evaluatedSchedules = schedules.map(s => {
    const wDiffStart = calcPreciseDDay(s.written.examStart, currentKST);
    const wDiffEnd = calcPreciseDDay(s.written.examEnd, currentKST);
    let wStatus = "upcoming";
    let wDDayText = `D-${wDiffStart}`;
    if (wDiffStart === 0) {
      wStatus = "today";
      wDDayText = "D-Day (오늘)";
    } else if (wDiffStart < 0 && wDiffEnd >= 0) {
      wStatus = "in_progress";
      wDDayText = `시험 진행 중 (종료 D-${wDiffEnd})`;
    } else if (wDiffEnd < 0) {
      wStatus = "closed";
      wDDayText = "시험 종료";
    }

    const pDiffStart = calcPreciseDDay(s.practical.examStart, currentKST);
    const pDiffEnd = calcPreciseDDay(s.practical.examEnd, currentKST);
    let pStatus = "upcoming";
    let pDDayText = `D-${pDiffStart}`;
    if (pDiffStart === 0) {
      pStatus = "today";
      pDDayText = "D-Day (오늘)";
    } else if (pDiffStart < 0 && pDiffEnd >= 0) {
      pStatus = "in_progress";
      pDDayText = `시험 진행 중 (종료 D-${pDiffEnd})`;
    } else if (pDiffEnd < 0) {
      pStatus = "closed";
      pDDayText = "시험 종료";
    }

    return {
      ...s,
      written: {
        ...s.written,
        dDay: wDiffStart,
        dDayText: wDDayText,
        status: wStatus
      },
      practical: {
        ...s.practical,
        dDay: pDiffStart,
        dDayText: pDDayText,
        status: pStatus
      }
    };
  });

  // Find next closest written and practical exam
  let nextWritten = null;
  let nextPractical = null;

  for (const s of evaluatedSchedules) {
    if ((s.written.status === "upcoming" || s.written.status === "in_progress" || s.written.status === "today") && !nextWritten) {
      nextWritten = {
        session: s.session,
        type: "필기시험",
        examStart: s.written.examStart,
        examEnd: s.written.examEnd,
        docApp: s.written.docApp,
        passDate: s.written.passDate,
        dDay: s.written.dDay,
        dDayText: s.written.dDayText,
        status: s.written.status
      };
    }
    if ((s.practical.status === "upcoming" || s.practical.status === "in_progress" || s.practical.status === "today") && !nextPractical) {
      nextPractical = {
        session: s.session,
        type: "실기시험",
        examStart: s.practical.examStart,
        examEnd: s.practical.examEnd,
        docApp: s.practical.docApp,
        passDate: s.practical.passDate,
        dDay: s.practical.dDay,
        dDayText: s.practical.dDayText,
        status: s.practical.status
      };
    }
  }

  // Fallback defaults if year finishes
  if (!nextWritten) {
    nextWritten = {
      session: "2027년 정기 기사 제1회",
      type: "필기시험",
      examStart: "2027-02-06",
      examEnd: "2027-03-02",
      docApp: "2027-01-11 ~ 2027-01-14",
      passDate: "2027-03-10",
      dDay: calcPreciseDDay("2027-02-06", currentKST),
      dDayText: `D-${calcPreciseDDay("2027-02-06", currentKST)}`,
      status: "upcoming"
    };
  }
  if (!nextPractical) {
    nextPractical = {
      session: "2027년 정기 기사 제1회",
      type: "실기시험",
      examStart: "2027-04-17",
      examEnd: "2027-05-05",
      docApp: "2027-03-23 ~ 2027-03-26",
      passDate: "2027-06-11",
      dDay: calcPreciseDDay("2027-04-17", currentKST),
      dDayText: `D-${calcPreciseDDay("2027-04-17", currentKST)}`,
      status: "upcoming"
    };
  }

  let qnetSyncCache = null;
  for (const cacheCandidate of [
    path.join(DATA_DIR, "qnet_schedule_cache.json"),
    path.join(__dirname, "data", "qnet_schedule_cache.json")
  ]) {
    try {
      if (fs.existsSync(cacheCandidate)) {
        qnetSyncCache = JSON.parse(fs.readFileSync(cacheCandidate, "utf8"));
        break;
      }
    } catch (e) {}
  }

  return {
    kstDate: currentKST,
    nextWritten,
    nextPractical,
    schedules: evaluatedSchedules,
    official_source: "한국산업인력공단 Q-Net 국가기술자격 시험일정 (종목코드: 1150 전기기사)",
    qnet_url: "https://www.q-net.or.kr/crf005.do?id=crf00505&gSite=Q&gId=&jmCd=1150",
    kec_url: "https://www.kea.kr",
    ...(qnetSyncCache ? { apiSyncInfo: { updatedAt: qnetSyncCache.updatedAt, liveSynced: Boolean(qnetSyncCache.liveSynced) } } : {})
  };
}

// Chapter Hierarchy Registry Helper
function getChapterRegistry() {
  const map = {};
  for (const q of QUESTIONS) {
    const subId = q.subject_id;
    if (!map[subId]) {
      map[subId] = {
        subject_id: subId,
        subject: q.subject,
        exam_track: q.exam_track || (subId === 6 ? "practical" : "written"),
        sub_subjects: {}
      };
    }
    const subKey = q.sub_subject || q.subject;
    if (!map[subId].sub_subjects[subKey]) {
      map[subId].sub_subjects[subKey] = {
        name: subKey,
        chapters: {}
      };
    }
    const chId = q.chapter_id || 1;
    const chName = q.chapter_name || `제${chId}장`;
    if (!map[subId].sub_subjects[subKey].chapters[chId]) {
      map[subId].sub_subjects[subKey].chapters[chId] = {
        chapter_id: chId,
        chapter_name: chName,
        count: 0
      };
    }
    map[subId].sub_subjects[subKey].chapters[chId].count++;
  }
  return map;
}

// MIME types
const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".md": "text/markdown; charset=utf-8",
  ".apk": "application/vnd.android.package-archive",
  ".ipa": "application/octet-stream"
};

const MAX_JSON_BODY_BYTES = 1024 * 1024; // 1 MB limit to prevent OOM DoS

function parseJSONBody(req, maxBytes = MAX_JSON_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    let totalBytes = 0;
    const chunks = [];
    let aborted = false;

    req.on("data", chunk => {
      if (aborted) return;
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        aborted = true;
        const mbLabel = Math.max(1, Math.round(maxBytes / (1024 * 1024)));
        const err = new Error(`요청 본문이 허용 용량(${mbLabel}MB)을 초과했습니다.`);
        err.statusCode = 413;
        req.destroy();
        reject(err);
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (aborted) return;
      try {
        const body = Buffer.concat(chunks).toString("utf8");
        resolve(body ? JSON.parse(body) : {});
      } catch (err) {
        const parseErr = new Error("Invalid JSON");
        parseErr.statusCode = 400;
        reject(parseErr);
      }
    });
    req.on("error", err => {
      if (!aborted) reject(err);
    });
  });
}

function sendJSON(res, status, obj, req = null) {
  const origin = getCorsOrigin(req || res.req);
  const headers = {
    ...SECURITY_HEADERS,
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS, HEAD",
    "Vary": "Origin"
  };
  if (origin) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  res.writeHead(status, headers);
  if (res.req && res.req.method === "HEAD") {
    res.end();
  } else {
    res.end(JSON.stringify(obj));
  }
}

function authenticate(req, db) {
  const authHeader = req.headers["authorization"] || "";
  if (!authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.substring(7).trim();
  if (!token) return null;
  const username = db.tokens[token];
  if (!username || !db.users[username]) return null;
  return { username, user: db.users[username], token };
}

// Server Request Handler
function createServerHandler() {
  return async function handler(req, res) {
    const parsedUrl = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    const pathname = parsedUrl.pathname;
    const clientIp = getClientIp(req);
    const userAgent = req.headers["user-agent"] || "-";

    // CORS preflight
    if (req.method === "OPTIONS") {
      const origin = getCorsOrigin(req);
      const preflightHeaders = {
        ...SECURITY_HEADERS,
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS, HEAD",
        "Vary": "Origin"
      };
      if (origin) {
        preflightHeaders["Access-Control-Allow-Origin"] = origin;
      }
      res.writeHead(204, preflightHeaders);
      res.end();
      return;
    }

    // ------------------------------------------
    // API Routes
    // ------------------------------------------
    if (pathname.startsWith("/api/")) {
      // 1. Health
      if (pathname === "/api/health" && (req.method === "GET" || req.method === "HEAD")) {
        const ver = getVersionInfo();
        return sendJSON(res, 200, {
          status: "ok",
          service: "HaruElec",
          version: ver.version || "3.3.0",
          questionsLoaded: QUESTIONS.length,
          timestamp: new Date().toISOString()
        });
      }

      // 2. Daily Questions (Supports track=written (default) and track=practical)
      if (pathname === "/api/questions/daily" && req.method === "GET") {
        const todayStr = parsedUrl.searchParams.get("date") || getKSTDateString();
        const roundNum = Math.max(1, parseInt(parsedUrl.searchParams.get("round") || "1", 10));
        const track = (parsedUrl.searchParams.get("track") || "written").toLowerCase();
        const daily = getDailyQuestions(todayStr, roundNum, track);
        return sendJSON(res, 200, {
          date: todayStr,
          round: roundNum,
          track: track,
          total: daily.length,
          questions: daily
        });
      }

      // 2-0. AI Trio Daily Questions (Muse / Pickle / Bird 03:00 KST Sets)
      if (pathname === "/api/questions/ai-daily" && (req.method === "GET" || req.method === "HEAD")) {
        const requestedDate = (parsedUrl.searchParams.get("date") || getKSTDateString()).trim();
        const assistantFilter = (parsedUrl.searchParams.get("assistant") || "all").trim().toLowerCase();
        const store = loadAiDailySets();
        const sortedAsc = Object.keys(store.sets || {}).sort();
        const availableDatesMeta = [...sortedAsc].reverse().map((dKey) => {
          const s = store.sets[dKey] || {};
          const sum = s.assistantsSummary || {};
          const muse = Number(sum.muse) || 0;
          const pickle = Number(sum.pickle) || 0;
          return {
            date: dKey,
            total: Array.isArray(s.questionIds) ? s.questionIds.length : (muse + pickle),
            muse,
            pickle
          };
        });
        const totalAccumulatedAi = availableDatesMeta.reduce((acc, item) => acc + (item.total || 0), 0);

        let setDate = null;
        let isLatestFallback = false;
        if (store.sets && store.sets[requestedDate]) {
          setDate = requestedDate;
        } else if (sortedAsc.length > 0) {
          setDate = sortedAsc[sortedAsc.length - 1];
          isLatestFallback = true;
        }

        if (!setDate) {
          return sendJSON(res, 200, {
            success: true,
            requestedDate,
            setDate: null,
            isLatestFallback: false,
            scheduledHourKst: 3,
            assistantsSummary: { muse: 0, pickle: 0, bird: 0 },
            availableDates: [],
            totalAccumulatedAi: 0,
            total: 0,
            questions: []
          });
        }

        const entry = store.sets[setDate];
        const byId = new Map(QUESTIONS.map(q => [q.id, q]));
        let list = (Array.isArray(entry.questionIds) ? entry.questionIds : [])
          .map(id => byId.get(id))
          .filter(Boolean);

        if (assistantFilter && assistantFilter !== "all" && AI_ASSISTANT_META[assistantFilter]) {
          list = list.filter(q => {
            const aKey = (q.ai_meta && q.ai_meta.assistant) || (q.source_meta && q.source_meta.origin_type === AI_ASSISTANT_META[assistantFilter].origin ? assistantFilter : "");
            return aKey === assistantFilter;
          });
        }

        return sendJSON(res, 200, {
          success: true,
          requestedDate,
          setDate,
          batchId: entry.batchId || null,
          mode: entry.mode || "split_5",
          updatedAtKst: entry.updatedAtKst || null,
          isLatestFallback,
          scheduledHourKst: 3,
          assistantsSummary: entry.assistantsSummary || { muse: 0, pickle: 0, bird: 0 },
          availableDates: availableDatesMeta,
          totalAccumulatedAi,
          total: list.length,
          questions: list
        });
      }

      // 2-0b. Internal AI Daily Import (Called by danmin-ai-hub 03:00 KST scheduler via X-Internal-Token)
      if (pathname === "/api/internal/ai-daily/import" && req.method === "POST") {
        const authCheck = verifyInternalToken(req);
        if (!authCheck.ok) {
          return sendJSON(res, authCheck.status, { success: false, error: authCheck.error });
        }
        try {
          const body = await parseJSONBody(req, MAX_ADMIN_UPLOAD_BYTES);
          const incoming = Array.isArray(body.questions) ? body.questions : [];
          if (incoming.length === 0 || incoming.length > 50) {
            return sendJSON(res, 400, { success: false, error: "questions 배열은 1~50문항이어야 합니다." });
          }

          const rawDate = String(body.date || body.setDate || getKSTDateString()).trim();
          const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : getKSTDateString();
          const mode = body.mode === "each_5" ? "each_5" : "split_5";
          const batchId = String(body.batchId || `ai_${dateStr.replace(/-/g, "")}_0300`).slice(0, 64);

          const setsStore = loadAiDailySets();
          const prevDateIds = Array.isArray(setsStore.sets[dateStr]?.questionIds)
            ? setsStore.sets[dateStr].questionIds
            : [];
          const referencedByOtherDates = new Set();
          for (const [k, v] of Object.entries(setsStore.sets || {})) {
            if (k !== dateStr && v && Array.isArray(v.questionIds)) {
              for (const id of v.questionIds) referencedByOtherDates.add(id);
            }
          }

          let existingCustom = [];
          try {
            if (fs.existsSync(CUSTOM_QUESTIONS_FILE)) {
              const parsed = JSON.parse(fs.readFileSync(CUSTOM_QUESTIONS_FILE, "utf8"));
              if (Array.isArray(parsed)) existingCustom = parsed;
            }
          } catch (e) {}

          const customById = new Map(existingCustom.filter(x => x && Number.isInteger(x.id)).map(x => [x.id, x]));
          const knownHashes = new Map();
          let maxId = 300;
          for (const q of QUESTIONS) {
            if (q.id > maxId) maxId = q.id;
            const h = q.dedupe_hash || computeDedupeHash(q.question);
            knownHashes.set(h, q.id);
          }

          let added = 0;
          let updated = 0;
          const questionIds = [];
          const assistantsSummary = { muse: 0, pickle: 0, bird: 0 };
          const nowIso = new Date(Date.now() + 9 * 3600 * 1000).toISOString().replace("Z", "+09:00");

          for (const rawItem of incoming) {
            const errMsg = validateImportedQuestion(rawItem);
            if (errMsg) {
              return sendJSON(res, 400, { success: false, error: errMsg });
            }

            const sid = parseInt(rawItem.subject_id, 10);
            const hash = rawItem.dedupe_hash || computeDedupeHash(rawItem.question);
            const rawAssistant = String(
              (rawItem.ai_meta && rawItem.ai_meta.assistant) ||
              (rawItem.source_meta && rawItem.source_meta.origin_type && rawItem.source_meta.origin_type.replace(/^ai_/, "")) ||
              "muse"
            ).toLowerCase();
            const assistantKey = AI_ASSISTANT_META[rawAssistant] ? rawAssistant : "muse";
            const aMeta = AI_ASSISTANT_META[assistantKey];
            assistantsSummary[assistantKey] = (assistantsSummary[assistantKey] || 0) + 1;

            const existingIdForHash = knownHashes.get(hash);
            let finalId;
            if (existingIdForHash && !SEED_QUESTION_IDS.has(existingIdForHash)) {
              finalId = existingIdForHash;
              updated++;
            } else if (existingIdForHash && SEED_QUESTION_IDS.has(existingIdForHash)) {
              // Avoid overwriting static seed questions; allocate new custom ID
              finalId = ++maxId;
              added++;
            } else {
              finalId = ++maxId;
              added++;
            }
            if (finalId > maxId) maxId = finalId;

            const normalizedSubSubject = sid === 4
              ? (["회로이론", "제어공학"].includes(rawItem.sub_subject) ? rawItem.sub_subject : "회로이론")
              : (rawItem.sub_subject || SUBJECT_NAMES_MAP[sid]);
            const normalizedExplanation = (typeof rawItem.explanation === "string" && rawItem.explanation.trim())
              ? rawItem.explanation.trim()
              : `【공식 출처】 Q-Net ${SUBJECT_NAMES_MAP[sid]} 출제기준\n【상세 풀이】 정답은 ${parseInt(rawItem.answer, 10)}번입니다.\n【오답 분석】 나머지 보기는 공식 또는 조건이 다릅니다.`;

            const normalized = {
              ...rawItem,
              id: finalId,
              subject_id: sid,
              subject: SUBJECT_NAMES_MAP[sid],
              sub_subject: normalizedSubSubject,
              chapter_id: Number.isInteger(rawItem.chapter_id) && rawItem.chapter_id > 0 ? rawItem.chapter_id : 1,
              chapter_name: rawItem.chapter_name || "제1장 AI 일일 기출",
              exam_track: sid === 6 ? "practical" : "written",
              level: Number.isInteger(rawItem.level) && rawItem.level >= 1 && rawItem.level <= 5 ? rawItem.level : 3,
              level_name: rawItem.level_name || LEVEL_NAMES[rawItem.level] || "실전/응용",
              answer: parseInt(rawItem.answer, 10),
              explanation: normalizedExplanation,
              hint: (typeof rawItem.hint === "string" && rawItem.hint.trim())
                ? rawItem.hint.trim()
                : "핵심 공식과 KEC 규정의 조건을 먼저 떠올려 보세요.",
              free_hint: true,
              official_source: rawItem.official_source || `Q-Net ${SUBJECT_NAMES_MAP[sid]} 출제기준 (${aMeta.label} 출제)`,
              year: rawItem.year || `${dateStr} AI 출제`,
              dedupe_hash: hash,
              ai_meta: {
                assistant: assistantKey,
                assistant_label: (rawItem.ai_meta && rawItem.ai_meta.assistant_label) || aMeta.label,
                generated_date: dateStr,
                batch_id: batchId,
                is_fallback: Boolean(rawItem.ai_meta && rawItem.ai_meta.is_fallback)
              },
              source_meta: {
                origin_type: aMeta.origin,
                source_name: (rawItem.source_meta && rawItem.source_meta.source_name) || aMeta.sourceName,
                source_url: (rawItem.source_meta && rawItem.source_meta.source_url) || "",
                captured_at: (rawItem.source_meta && rawItem.source_meta.captured_at) || nowIso
              },
              has_image: hasQuestionMedia(rawItem)
            };

            customById.set(finalId, normalized);
            knownHashes.set(hash, finalId);
            questionIds.push(finalId);
          }

          // Prune stale IDs that belonged solely to the previous version of this same date set
          const newIdSet = new Set(questionIds);
          for (const oldId of prevDateIds) {
            if (!newIdSet.has(oldId) && !referencedByOtherDates.has(oldId) && !SEED_QUESTION_IDS.has(oldId)) {
              customById.delete(oldId);
            }
          }

          atomicWriteJSON(CUSTOM_QUESTIONS_FILE, Array.from(customById.values()));
          loadQuestions();

          setsStore.sets[dateStr] = {
            date: dateStr,
            batchId,
            mode,
            updatedAtKst: getKSTTime(),
            questionIds,
            assistantsSummary
          };
          saveAiDailySets(setsStore);

          recordAccessLog("danmin-ai-hub", "AI_DAILY_IMPORT", clientIp, userAgent, {
            date: dateStr,
            mode,
            added,
            updated,
            count: questionIds.length,
            assistantsSummary
          });

          return sendJSON(res, 200, {
            ok: true,
            success: true,
            date: dateStr,
            setDate: dateStr,
            batchId,
            mode,
            added,
            inserted: added,
            updated,
            totalInSet: questionIds.length,
            questionIds,
            assistantsSummary,
            totalBank: QUESTIONS.length
          });
        } catch (e) {
          return sendJSON(res, e.statusCode || 400, { success: false, error: e.message });
        }
      }

      // 2-1. Level-Graduated Questions (1~5 Level Daily Challenge)
      if (pathname === "/api/questions/level" && req.method === "GET") {
        const todayStr = parsedUrl.searchParams.get("date") || getKSTDateString();
        const level = Math.max(1, Math.min(5, parseInt(parsedUrl.searchParams.get("level") || "1", 10)));
        const roundNum = Math.max(1, parseInt(parsedUrl.searchParams.get("round") || "1", 10));
        const track = (parsedUrl.searchParams.get("track") || "written").toLowerCase();
        const questions = getLevelQuestions(level, roundNum, track, todayStr);
        return sendJSON(res, 200, {
          success: true,
          date: todayStr,
          level: level,
          level_name: LEVEL_NAMES[level] || "개념/필수",
          round: roundNum,
          track: track,
          total: questions.length,
          questions: questions
        });
      }

      // 2-2. Practical Track Questions (실기 전기설비설계 및 관리)
      if (pathname === "/api/questions/practical" && req.method === "GET") {
        const count = parseInt(parsedUrl.searchParams.get("count") || "10", 10);
        const practicalPool = QUESTIONS.filter(q => q.subject_id === 6 || q.exam_track === "practical");
        const shuffled = [...practicalPool].sort(() => Math.random() - 0.5);
        return sendJSON(res, 200, {
          track: "practical",
          total: practicalPool.length,
          questions: shuffled.slice(0, count)
        });
      }

      // 2-3. Q-Net Public Exam Schedule & D-Day API
      if (pathname === "/api/qnet-schedule" && (req.method === "GET" || req.method === "HEAD")) {
        const scheduleData = getQNetSchedule();
        return sendJSON(res, 200, scheduleData);
      }

      // 2-4. Chapter Registry & Hierarchy API (v3.2.0 New)
      if (pathname === "/api/questions/chapters" && (req.method === "GET" || req.method === "HEAD")) {
        const registry = getChapterRegistry();
        return sendJSON(res, 200, {
          success: true,
          total_questions: QUESTIONS.length,
          chapters: registry
        });
      }

      // 2-5. Question Bank Sources & Snapshot Summary API (v4.0.0)
      if (pathname === "/api/questions/sources" && (req.method === "GET" || req.method === "HEAD")) {
        const byOrigin = {};
        let withImages = 0;
        for (const q of QUESTIONS) {
          if (hasQuestionMedia(q)) withImages++;
          const origin = (q.source_meta && q.source_meta.origin_type) ? q.source_meta.origin_type : "curated";
          byOrigin[origin] = (byOrigin[origin] || 0) + 1;
        }
        return sendJSON(res, 200, {
          success: true,
          total: QUESTIONS.length,
          withImages,
          byOrigin
        });
      }

      // 3. Practice Questions (Supports subject, sub_subject, chapter, has_image, origin_type, and count filters)
      if (pathname === "/api/questions/practice" && req.method === "GET") {
        const subjectId = parseInt(parsedUrl.searchParams.get("subject") || "0", 10);
        const subSubject = (parsedUrl.searchParams.get("sub_subject") || "").trim();
        const chapterParam = (parsedUrl.searchParams.get("chapter") || "").trim();
        const count = parseInt(parsedUrl.searchParams.get("count") || "10", 10);
        const examTrack = (parsedUrl.searchParams.get("track") || "").trim();
        const hasImageParam = (parsedUrl.searchParams.get("has_image") || "").trim();
        const originType = (parsedUrl.searchParams.get("origin_type") || "").trim();

        let pool = QUESTIONS;

        if (hasImageParam === "1" || hasImageParam === "true") {
          pool = pool.filter(q => hasQuestionMedia(q));
        }
        if (originType) {
          pool = pool.filter(q => ((q.source_meta && q.source_meta.origin_type) || "curated") === originType);
        }

        // 1) Subject filter (1~6)
        if (subjectId >= 1 && subjectId <= 6) {
          pool = pool.filter(q => q.subject_id === subjectId);
        }

        // 2) Track filter
        if (examTrack === "written" || examTrack === "practical") {
          pool = pool.filter(q => q.exam_track === examTrack);
        }

        // 3) Sub-subject filter (e.g., "제어공학", "회로이론")
        if (subSubject) {
          pool = pool.filter(q => (q.sub_subject || q.subject) === subSubject);
        }

        // 4) Chapter filter (by chapter_id or chapter_name)
        if (chapterParam) {
          const chNum = parseInt(chapterParam, 10);
          if (!isNaN(chNum)) {
            pool = pool.filter(q => q.chapter_id === chNum);
          } else {
            pool = pool.filter(q => (q.chapter_name || "").includes(chapterParam));
          }
        }

        // Fisher-Yates shuffle
        const shuffled = [...pool];
        for (let i = shuffled.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
        }

        return sendJSON(res, 200, {
          subject_id: subjectId,
          sub_subject: subSubject || null,
          chapter: chapterParam || null,
          total_available: pool.length,
          questions: shuffled.slice(0, count)
        });
      }

      // 3-1. KEC Revision Focus Questions
      if (pathname === "/api/questions/kec" && req.method === "GET") {
        const kecQuestions = QUESTIONS.filter(q => q.kec_revision && q.kec_revision.is_revised);
        return sendJSON(res, 200, {
          total: kecQuestions.length,
          questions: kecQuestions
        });
      }

      // 3-2. Question Search (Keyword Search across question, explanation, source, KEC topics, plus has_image/origin_type)
      if (pathname === "/api/questions/search" && req.method === "GET") {
        const qParam = (parsedUrl.searchParams.get("q") || "").trim().toLowerCase();
        const hasImageParam = (parsedUrl.searchParams.get("has_image") || "").trim();
        const originType = (parsedUrl.searchParams.get("origin_type") || "").trim();
        if (!qParam && hasImageParam !== "1" && hasImageParam !== "true" && !originType) {
          return sendJSON(res, 200, { query: "", total: 0, questions: [] });
        }
        const matched = QUESTIONS.filter(q => {
          if ((hasImageParam === "1" || hasImageParam === "true") && !hasQuestionMedia(q)) return false;
          if (originType && ((q.source_meta && q.source_meta.origin_type) || "curated") !== originType) return false;
          if (!qParam) return true;
          const inQuestion = (q.question || "").toLowerCase().includes(qParam);
          const inExp = (q.explanation || "").toLowerCase().includes(qParam);
          const inSource = (q.official_source || "").toLowerCase().includes(qParam);
          const inSubject = (q.subject || "").toLowerCase().includes(qParam);
          let inKec = false;
          if (q.kec_revision) {
            inKec = (q.kec_revision.topic || "").toLowerCase().includes(qParam) ||
                    (q.kec_revision.before || "").toLowerCase().includes(qParam) ||
                    (q.kec_revision.after || "").toLowerCase().includes(qParam);
          }
          return inQuestion || inExp || inSource || inSubject || inKec;
        });
        return sendJSON(res, 200, {
          query: qParam,
          total: matched.length,
          questions: matched
        });
      }

      // 3-3. Questions by IDs (Lightweight Wrong Notes / Bookmarks Fetch)
      if (pathname === "/api/questions/by-ids" && req.method === "POST") {
        try {
          const body = await parseJSONBody(req);
          const idList = Array.isArray(body.ids) ? body.ids.map(n => parseInt(n, 10)).filter(n => !isNaN(n)) : [];
          const idSet = new Set(idList);
          const matched = QUESTIONS.filter(q => idSet.has(q.id));
          return sendJSON(res, 200, {
            success: true,
            total: matched.length,
            questions: matched
          });
        } catch (e) {
          return sendJSON(res, e.statusCode || 400, { error: e.message });
        }
      }

      // 4. Auth: Register
      if (pathname === "/api/auth/register" && req.method === "POST") {
        if (!checkAuthRateLimit(clientIp)) {
          return sendJSON(res, 429, { error: "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요." });
        }
        try {
          const body = await parseJSONBody(req);
          const { username, password, nickname } = body;
          if (!username || !password) {
            return sendJSON(res, 400, { error: "아이디와 비밀번호를 입력해주세요." });
          }
          const trimmedUser = String(username).trim();
          const trimmedNick = String(nickname || trimmedUser).trim().slice(0, 30);
          if (trimmedUser.length < 2 || trimmedUser.length > 30) {
            return sendJSON(res, 400, { error: "아이디는 2~30자로 입력해주세요." });
          }
          const db = loadDB();
          if (db.users[trimmedUser]) {
            return sendJSON(res, 409, { error: "이미 존재하는 아이디입니다." });
          }

          const passwordHash = hashPassword(password);
          const token = generateToken();
          const newUser = {
            username: trimmedUser,
            nickname: trimmedNick || trimmedUser,
            passwordHash,
            createdAt: new Date().toISOString(),
            streak: 0,
            totalPoints: 0,
            todayScore: 0,
            maxRoundToday: 1,
            maxRoundWritten: 1,
            maxRoundPractical: 1,
            shieldCount: 0,
            items: { eraser5050: 2, heart: 2, booster2x: 2, hint: 2, clover: 1, timemachine: 1, magnet: 1 },
            solvedQuestionIds: [],
            subjectStats: {},
            lastAttendance: "",
            history: [],
            wrongQuestions: [],
            bookmarks: []
          };

          db.users[trimmedUser] = newUser;
          db.tokens[token] = trimmedUser;
          saveDB(db);

          recordAccessLog(trimmedUser, "REGISTER", clientIp, userAgent, { nickname: newUser.nickname });

          const { passwordHash: _, ...safeUser } = newUser;
          return sendJSON(res, 200, { message: "회원가입 완료", token, user: safeUser });
        } catch (e) {
          return sendJSON(res, e.statusCode || 400, { error: e.message });
        }
      }

      // 5. Auth: Login
      if (pathname === "/api/auth/login" && req.method === "POST") {
        if (!checkAuthRateLimit(clientIp)) {
          return sendJSON(res, 429, { error: "로그인 시도가 너무 많습니다. 15분 후 다시 시도해 주세요." });
        }
        try {
          const body = await parseJSONBody(req);
          const { username, password } = body;
          const trimmedUser = String(username || "").trim();
          const db = loadDB();
          const user = db.users[trimmedUser];
          const verification = user ? verifyPassword(password || "", user.passwordHash) : { valid: false, needsUpgrade: false };
          if (!user || !verification.valid) {
            recordAccessLog(trimmedUser, "LOGIN_FAIL", clientIp, userAgent, { reason: "인증 실패" });
            return sendJSON(res, 401, { error: "아이디 또는 비밀번호가 일치하지 않습니다." });
          }

          // Transparently upgrade legacy SHA-256 hash to scrypt on valid login
          if (verification.needsUpgrade) {
            user.passwordHash = hashPassword(password);
          }

          const token = generateToken();
          db.tokens[token] = trimmedUser;
          saveDB(db);

          recordAccessLog(trimmedUser, "LOGIN_SUCCESS", clientIp, userAgent, { nickname: user.nickname });

          const { passwordHash: _, ...safeUser } = user;
          return sendJSON(res, 200, { message: "로그인 성공", token, user: safeUser });
        } catch (e) {
          return sendJSON(res, e.statusCode || 400, { error: e.message });
        }
      }

      // 6. Auth: Me
      if (pathname === "/api/auth/me" && req.method === "GET") {
        const db = loadDB();
        const auth = authenticate(req, db);
        if (!auth) {
          return sendJSON(res, 401, { error: "인증이 유효하지 않습니다." });
        }
        const { passwordHash: _, ...safeUser } = auth.user;
        return sendJSON(res, 200, { user: safeUser });
      }

      // 6-1. Registered Recipients List (for Send Message Modal)
      if (pathname === "/api/users/recipients" && req.method === "GET") {
        const db = loadDB();
        const auth = authenticate(req, db);
        if (!auth) {
          return sendJSON(res, 401, { success: false, error: "로그인이 필요합니다." });
        }
        const recipients = Object.values(db.users)
          .filter(u => u.username !== auth.username)
          .slice(-100)
          .reverse()
          .map(u => ({
            username: u.username,
            nickname: u.nickname || u.username
          }));
        return sendJSON(res, 200, { success: true, recipients });
      }

      // 7. User Progress Sync
      if (pathname === "/api/user/sync" && req.method === "POST") {
        const db = loadDB();
        const auth = authenticate(req, db);
        if (!auth) {
          return sendJSON(res, 401, { error: "인증이 필요합니다." });
        }

        try {
          const body = await parseJSONBody(req);
          const user = auth.user;

          if (Array.isArray(body.history)) {
            user.history = body.history;
          }
          if (Array.isArray(body.wrongQuestions)) {
            user.wrongQuestions = body.wrongQuestions;
          }
          if (Array.isArray(body.bookmarks)) {
            user.bookmarks = body.bookmarks;
          }
          if (typeof body.streak === "number") {
            user.streak = Math.max(user.streak || 0, body.streak);
          }
          if (typeof body.totalPoints === "number") {
            user.totalPoints = Math.max(user.totalPoints || 0, body.totalPoints);
          }
          if (typeof body.todayScore === "number") {
            user.todayScore = body.todayScore;
          }
          if (typeof body.maxRoundToday === "number") {
            user.maxRoundToday = Math.max(user.maxRoundToday || 1, body.maxRoundToday);
          }
          if (typeof body.maxRoundWritten === "number") {
            user.maxRoundWritten = Math.max(user.maxRoundWritten || 1, body.maxRoundWritten);
          }
          if (typeof body.maxRoundPractical === "number") {
            user.maxRoundPractical = Math.max(user.maxRoundPractical || 1, body.maxRoundPractical);
          }
          if (body.lastAttendance) {
            user.lastAttendance = body.lastAttendance;
          }
          if (Array.isArray(body.solvedQuestionIds)) {
            const set = new Set(user.solvedQuestionIds || []);
            body.solvedQuestionIds.forEach(id => set.add(id));
            user.solvedQuestionIds = Array.from(set);
          }
          if (body.subjectStats && typeof body.subjectStats === "object") {
            user.subjectStats = user.subjectStats || {};
            for (const [subId, st] of Object.entries(body.subjectStats)) {
              if (st && typeof st.total === "number" && typeof st.correct === "number") {
                const prev = user.subjectStats[subId] || { correct: 0, total: 0 };
                user.subjectStats[subId] = {
                  correct: Math.max(prev.correct || 0, st.correct),
                  total: Math.max(prev.total || 0, st.total)
                };
              }
            }
          }
          if (typeof body.shieldCount === "number") {
            user.shieldCount = Math.max(0, Math.min(2, body.shieldCount));
          }
          if (body.items && typeof body.items === "object") {
            user.items = {
              eraser5050: typeof body.items.eraser5050 === "number" ? body.items.eraser5050 : (user.items?.eraser5050 ?? 2),
              heart: typeof body.items.heart === "number" ? body.items.heart : (user.items?.heart ?? 2),
              booster2x: typeof body.items.booster2x === "number" ? body.items.booster2x : (user.items?.booster2x ?? 2),
              hint: typeof body.items.hint === "number" ? body.items.hint : (user.items?.hint ?? 2),
              clover: typeof body.items.clover === "number" ? body.items.clover : (user.items?.clover ?? 1),
              timemachine: typeof body.items.timemachine === "number" ? body.items.timemachine : (user.items?.timemachine ?? 1),
              magnet: typeof body.items.magnet === "number" ? body.items.magnet : (user.items?.magnet ?? 1)
            };
          }

          saveDB(db);

          const action = body.action || "DATA_SYNC";
          recordAccessLog(auth.username, action, clientIp, userAgent, body.details || {});

          const safeUser = {
            username: user.username,
            nickname: user.nickname,
            streak: user.streak,
            totalPoints: user.totalPoints || 0,
            todayScore: user.todayScore || 0,
            maxRoundToday: user.maxRoundToday || 1,
            maxRoundWritten: user.maxRoundWritten || user.maxRoundToday || 1,
            maxRoundPractical: user.maxRoundPractical || 1,
            lastAttendance: user.lastAttendance,
            wrongQuestions: user.wrongQuestions,
            bookmarks: user.bookmarks,
            solvedQuestionIds: user.solvedQuestionIds || [],
            subjectStats: user.subjectStats || {},
            shieldCount: user.shieldCount || 0,
            items: user.items || { eraser5050: 2, heart: 2, booster2x: 2, hint: 2, clover: 1, timemachine: 1, magnet: 1 }
          };

          return sendJSON(res, 200, {
            success: true,
            message: "동기화 완료",
            user: safeUser,
            streak: user.streak,
            totalPoints: user.totalPoints || 0,
            maxRoundToday: user.maxRoundToday || 1,
            maxRoundWritten: safeUser.maxRoundWritten,
            maxRoundPractical: safeUser.maxRoundPractical,
            lastAttendance: user.lastAttendance,
            wrongQuestions: user.wrongQuestions,
            bookmarks: user.bookmarks
          });
        } catch (e) {
          return sendJSON(res, e.statusCode || 400, { error: e.message });
        }
      }

      // 8. User Stats
      if (pathname === "/api/user/stats" && req.method === "GET") {
        const db = loadDB();
        const auth = authenticate(req, db);
        if (!auth) {
          return sendJSON(res, 401, { error: "인증이 필요합니다." });
        }
        const user = auth.user;
        const history = user.history || [];
        const totalSolved = history.reduce((sum, h) => sum + (h.total || 0), 0);
        const totalCorrect = history.reduce((sum, h) => sum + (h.score ? Math.round((h.score / 100) * (h.total || 10)) : 0), 0);

        return sendJSON(res, 200, {
          username: user.username,
          nickname: user.nickname,
          streak: user.streak || 0,
          totalPoints: user.totalPoints || 0,
          maxRoundToday: user.maxRoundToday || 1,
          maxRoundWritten: user.maxRoundWritten || user.maxRoundToday || 1,
          maxRoundPractical: user.maxRoundPractical || 1,
          lastAttendance: user.lastAttendance || "",
          totalDays: history.length,
          totalSolved,
          totalCorrect,
          overallAccuracy: totalSolved > 0 ? Math.round((totalCorrect / totalSolved) * 100) : 0,
          wrongCount: (user.wrongQuestions || []).length,
          bookmarkCount: (user.bookmarks || []).length,
          subjectStats: user.subjectStats || {}
        });
      }

      // 8-1. User Logs (Recent 30 logs for current user)
      if (pathname === "/api/user/logs" && req.method === "GET") {
        const db = loadDB();
        const auth = authenticate(req, db);
        if (!auth) {
          return sendJSON(res, 401, { success: false, error: "로그인이 필요합니다." });
        }
        const logs = loadLogs();
        const userLogs = logs.filter(l => l.username === auth.username).slice(-30).reverse();
        return sendJSON(res, 200, { success: true, logs: userLogs });
      }

      // 8-2. Admin Audit Logs (Recent 1,000 logs, restricted strictly to '단민러브')
      if (pathname === "/api/admin/logs" && req.method === "GET") {
        const db = loadDB();
        const auth = authenticate(req, db);
        if (!auth || auth.username !== "단민러브") {
          return sendJSON(res, 403, { success: false, error: "관리자('단민러브') 권한이 필요합니다." });
        }
        const logs = loadLogs();
        return sendJSON(res, 200, { success: true, logs: logs.slice(-1000).reverse() });
      }

      // 8-3. Leaderboard (Real users only, segregated by track: written vs practical)
      if (pathname === "/api/leaderboard" && (req.method === "GET" || req.method === "HEAD")) {
        const db = loadDB();
        const track = (parsedUrl.searchParams.get("track") || "written").toLowerCase();

        const list = Object.values(db.users).map(u => ({
          username: u.username,
          nickname: u.nickname || u.username,
          streak: u.streak || 0,
          totalPoints: u.totalPoints || 0,
          todayScore: u.todayScore || 0,
          maxRoundToday: u.maxRoundToday || 1,
          maxRoundWritten: u.maxRoundWritten || u.maxRoundToday || 1,
          maxRoundPractical: u.maxRoundPractical || 1,
          totalSolved: (u.history || []).reduce((sum, h) => sum + (h.total || 0), 0)
        }));

        if (track === "practical") {
          list.sort((a, b) => {
            if ((b.maxRoundPractical || 1) !== (a.maxRoundPractical || 1)) {
              return (b.maxRoundPractical || 1) - (a.maxRoundPractical || 1);
            }
            if ((b.totalPoints || 0) !== (a.totalPoints || 0)) {
              return (b.totalPoints || 0) - (a.totalPoints || 0);
            }
            return (b.streak || 0) - (a.streak || 0);
          });
        } else {
          list.sort((a, b) => {
            if ((b.totalPoints || 0) !== (a.totalPoints || 0)) {
              return (b.totalPoints || 0) - (a.totalPoints || 0);
            }
            if ((b.streak || 0) !== (a.streak || 0)) {
              return (b.streak || 0) - (a.streak || 0);
            }
            return (b.maxRoundWritten || b.maxRoundToday || 1) - (a.maxRoundWritten || a.maxRoundToday || 1);
          });
        }

        return sendJSON(res, 200, { success: true, track: track, leaderboard: list });
      }

      // 9. Git Sync (Admin-only, non-blocking async execFile with --rebase)
      if (pathname === "/api/sync/github" && req.method === "POST") {
        const db = loadDB();
        const auth = authenticate(req, db);
        if (!auth || auth.username !== "단민러브") {
          return sendJSON(res, 403, { success: false, error: "관리자('단민러브') 권한이 필요합니다." });
        }
        execFile("git", ["pull", "--rebase", "origin", "main"], { cwd: __dirname, timeout: 15000 }, (err, stdout, stderr) => {
          if (err) {
            console.error("[Git Sync Error]", err.message);
            return sendJSON(res, 500, { success: false, error: "Git 동기화에 실패했습니다." });
          }
          recordAccessLog(auth.username, "GIT_SYNC", clientIp, userAgent, {});
          return sendJSON(res, 200, { success: true, message: "Git pull completed", output: (stdout || stderr || "").trim() });
        });
        return;
      }

      // 9-1. Admin Snapshot Upload (단민러브 RBAC + Magic-byte validation)
      if (pathname === "/api/admin/snapshots/upload" && req.method === "POST") {
        const db = loadDB();
        const auth = authenticate(req, db);
        if (!auth || auth.username !== "단민러브") {
          return sendJSON(res, 403, { success: false, error: "관리자('단민러브') 권한이 필요합니다." });
        }
        try {
          const body = await parseJSONBody(req, MAX_ADMIN_UPLOAD_BYTES);
          const rawB64 = String(body.dataBase64 || "").replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, "").trim();
          if (!rawB64) {
            return sendJSON(res, 400, { success: false, error: "이미지 데이터(dataBase64)가 필요합니다." });
          }
          const buf = Buffer.from(rawB64, "base64");
          const detected = detectImageFormat(buf);
          if (!detected) {
            return sendJSON(res, 400, { success: false, error: "유효한 이미지(WebP/PNG/JPEG)가 아닙니다." });
          }
          const rawSubdir = String(body.subdir || "custom").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) || "custom";
          const rawBase = path.basename(String(body.filename || `snap_${Date.now()}.${detected}`));
          const strippedStem = rawBase.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 64);
          const needsUniqueSuffix = !strippedStem || /^[_.-]+$/.test(strippedStem);
          const cleanStem = needsUniqueSuffix
            ? `snap_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`
            : strippedStem;
          const finalExt = detected === "jpeg" ? ".jpg" : `.${detected}`;
          let finalFile = `${cleanStem}${finalExt}`;
          const targetDir = path.resolve(CUSTOM_SNAPSHOTS_DIR, rawSubdir);
          if (!targetDir.startsWith(CUSTOM_SNAPSHOTS_DIR + path.sep)) {
            return sendJSON(res, 403, { success: false, error: "허용되지 않는 저장 경로입니다." });
          }
          if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });
          let targetPath = path.resolve(targetDir, finalFile);
          if (fs.existsSync(targetPath) && !body.overwrite) {
            finalFile = `${cleanStem}_${Date.now()}_${crypto.randomBytes(2).toString("hex")}${finalExt}`;
            targetPath = path.resolve(targetDir, finalFile);
          }
          if (!targetPath.startsWith(targetDir + path.sep)) {
            return sendJSON(res, 403, { success: false, error: "허용되지 않는 파일명입니다." });
          }
          const tmpPath = `${targetPath}.tmp.${process.pid}`;
          fs.writeFileSync(tmpPath, buf);
          fs.renameSync(tmpPath, targetPath);

          const urlPath = `/snapshots/${rawSubdir}/${finalFile}`;
          recordAccessLog(auth.username, "SNAPSHOT_UPLOAD", clientIp, userAgent, { url: urlPath, bytes: buf.length });
          return sendJSON(res, 200, {
            success: true,
            url: urlPath,
            filename: finalFile,
            format: detected,
            bytes: buf.length
          });
        } catch (e) {
          return sendJSON(res, e.statusCode || 400, { success: false, error: e.message });
        }
      }

      // 9-2. Admin Question Bank Import (단민러브 RBAC + Schema & Dedupe Gate)
      if (pathname === "/api/admin/questions/import" && req.method === "POST") {
        const db = loadDB();
        const auth = authenticate(req, db);
        if (!auth || auth.username !== "단민러브") {
          return sendJSON(res, 403, { success: false, error: "관리자('단민러브') 권한이 필요합니다." });
        }
        try {
          const body = await parseJSONBody(req, MAX_ADMIN_UPLOAD_BYTES);
          const incoming = Array.isArray(body.questions) ? body.questions : [];
          if (incoming.length === 0 || incoming.length > 500) {
            return sendJSON(res, 400, { success: false, error: "questions 배열은 1~500문항이어야 합니다." });
          }

          let existingCustom = [];
          try {
            if (fs.existsSync(CUSTOM_QUESTIONS_FILE)) {
              const parsed = JSON.parse(fs.readFileSync(CUSTOM_QUESTIONS_FILE, "utf8"));
              if (Array.isArray(parsed)) existingCustom = parsed;
            }
          } catch (e) {}

          const customById = new Map(existingCustom.filter(x => x && Number.isInteger(x.id)).map(x => [x.id, x]));
          const knownHashes = new Map();
          let maxId = 300;
          for (const q of QUESTIONS) {
            if (q.id > maxId) maxId = q.id;
            const h = q.dedupe_hash || computeDedupeHash(q.question);
            knownHashes.set(h, q.id);
          }

          let added = 0;
          let updated = 0;
          let skipped = 0;
          const nowIso = new Date(Date.now() + 9 * 3600 * 1000).toISOString().replace("Z", "+09:00");

          for (const rawItem of incoming) {
            const errMsg = validateImportedQuestion(rawItem);
            if (errMsg) {
              return sendJSON(res, 400, { success: false, error: errMsg });
            }
            const sid = parseInt(rawItem.subject_id, 10);
            const hash = rawItem.dedupe_hash || computeDedupeHash(rawItem.question);
            const rawReqId = Number.isInteger(rawItem.id) && rawItem.id > 0 ? rawItem.id : null;
            const requestedId = (rawReqId && !SEED_QUESTION_IDS.has(rawReqId)) ? rawReqId : null;

            const existingIdForHash = knownHashes.get(hash);
            if (existingIdForHash && (!requestedId || existingIdForHash !== requestedId)) {
              skipped++;
              continue;
            }

            const finalId = requestedId || ++maxId;
            if (finalId > maxId) maxId = finalId;

            const normalizedSubSubject = sid === 4
              ? (["회로이론", "제어공학"].includes(rawItem.sub_subject) ? rawItem.sub_subject : "회로이론")
              : (rawItem.sub_subject || SUBJECT_NAMES_MAP[sid]);
            const normalizedExplanation = (typeof rawItem.explanation === "string" && rawItem.explanation.trim())
              ? rawItem.explanation.trim()
              : `【공식 출처】 ${rawItem.official_source || "국내 전기기사 기출"}\n【상세 풀이】 정답은 ${parseInt(rawItem.answer, 10)}번입니다. 첨부된 스냅샷을 참고하세요.\n【오답 분석】 나머지 보기는 조건·단위가 다릅니다.`;

            const normalized = {
              ...rawItem,
              id: finalId,
              subject_id: sid,
              subject: rawItem.subject || SUBJECT_NAMES_MAP[sid],
              sub_subject: normalizedSubSubject,
              chapter_id: Number.isInteger(rawItem.chapter_id) && rawItem.chapter_id > 0 ? rawItem.chapter_id : 1,
              chapter_name: rawItem.chapter_name || "제1장 핵심 기출",
              exam_track: sid === 6 ? "practical" : (rawItem.exam_track === "practical" ? "practical" : "written"),
              level: Number.isInteger(rawItem.level) && rawItem.level >= 1 && rawItem.level <= 5 ? rawItem.level : 3,
              level_name: rawItem.level_name || LEVEL_NAMES[rawItem.level] || "실전/응용",
              answer: parseInt(rawItem.answer, 10),
              explanation: normalizedExplanation,
              hint: rawItem.hint || "핵심 공식 및 전기설비기준을 확인하세요.",
              official_source: rawItem.official_source || "국내 전기기사 기출·커뮤니티",
              year: rawItem.year || "기출 스냅샷",
              dedupe_hash: hash,
              source_meta: {
                origin_type: (rawItem.source_meta && rawItem.source_meta.origin_type) || "community",
                source_name: (rawItem.source_meta && rawItem.source_meta.source_name) || "국내 전기기사 문제은행",
                source_url: (rawItem.source_meta && rawItem.source_meta.source_url) || "",
                captured_at: (rawItem.source_meta && rawItem.source_meta.captured_at) || nowIso
              },
              has_image: hasQuestionMedia(rawItem)
            };

            if (customById.has(finalId)) {
              updated++;
            } else {
              added++;
            }
            customById.set(finalId, normalized);
            knownHashes.set(hash, finalId);
          }

          atomicWriteJSON(CUSTOM_QUESTIONS_FILE, Array.from(customById.values()));
          loadQuestions();
          recordAccessLog(auth.username, "QUESTION_IMPORT", clientIp, userAgent, { added, updated, skipped, total: QUESTIONS.length });

          return sendJSON(res, 200, {
            success: true,
            added,
            updated,
            skipped,
            total: QUESTIONS.length
          });
        } catch (e) {
          return sendJSON(res, e.statusCode || 400, { success: false, error: e.message });
        }
      }

      // 10. App Version & Mobile Auto-Update Check (Zero-blocking cached)
      if (pathname === "/api/version" && (req.method === "GET" || req.method === "HEAD")) {
        const verData = getVersionInfo();
        res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0");
        res.setHeader("Pragma", "no-cache");
        res.setHeader("Expires", "0");
        return sendJSON(res, 200, {
          success: true,
          ...verData,
          serverTime: new Date().toISOString()
        });
      }

      // 11. 메시지 전송 (POST /api/messages/send)
      if (pathname === "/api/messages/send" && req.method === "POST") {
        try {
          const authHeader = req.headers["authorization"] || "";
          const body = await parseJSONBody(req);
          const token = authHeader.startsWith("Bearer ") ? authHeader.substring(7).trim() : (body.token || "");
          const db = loadDB();
          const username = db.tokens[token];

          if (!username || !db.users[username]) {
            return sendJSON(res, 401, { success: false, message: "로그인이 필요합니다." });
          }

          const sender = db.users[username];
          const rawContent = String(body.content || "").trim();

          if (!rawContent) {
            return sendJSON(res, 400, { success: false, message: "메시지 내용을 입력해 주세요." });
          }
          if (rawContent.length > 200) {
            return sendJSON(res, 400, { success: false, message: "메시지는 최대 200자까지 작성할 수 있습니다." });
          }

          let rawRecipients = [];
          if (Array.isArray(body.recipients) && body.recipients.length > 0) {
            rawRecipients = body.recipients;
          } else {
            const singleTarget = String(body.toUsername || body.toName || "").trim();
            if (singleTarget) {
              rawRecipients = [{ toName: singleTarget, toUsername: singleTarget }];
            }
          }

          if (rawRecipients.length === 0) {
            return sendJSON(res, 400, { success: false, message: "받는 사람을 1명 이상 지정해 주세요." });
          }

          const resolvedRecipients = [];
          const seenUsernames = new Set();

          for (const item of rawRecipients) {
            const toTarget = String(typeof item === "string" ? item : (item.toUsername || item.toName || item.name || item.username || "")).trim();
            if (!toTarget) continue;

            // Broadcast to all registered members (excluding sender, most recent 50)
            if (toTarget === "전체 수험생" || toTarget === "__ALL__") {
              const allTargets = Object.values(db.users)
                .filter(u => u.username !== username)
                .slice(-50);
              for (const u of allTargets) {
                if (!seenUsernames.has(u.username)) {
                  seenUsernames.add(u.username);
                  resolvedRecipients.push(u);
                }
              }
              continue;
            }

            let recipient = db.users[toTarget];
            if (!recipient) {
              recipient = Object.values(db.users).find(u =>
                (u.nickname && u.nickname.trim() === toTarget) ||
                (u.username && u.username.trim() === toTarget)
              );
            }

            if (recipient) {
              const uKey = recipient.username;
              if (!seenUsernames.has(uKey)) {
                seenUsernames.add(uKey);
                resolvedRecipients.push(recipient);
              }
            }
          }

          if (resolvedRecipients.length === 0) {
            return sendJSON(res, 404, { success: false, message: "선택한 받는 사람을 찾을 수 없습니다." });
          }

          const safeContent = escapeHtmlServer(rawContent);
          const messages = loadMessages();
          const createdEntries = [];
          const nowIso = new Date().toISOString();
          const nowKst = getKSTTime();

          for (const recipient of resolvedRecipients) {
            const msgEntry = {
              id: "msg_" + Date.now() + "_" + Math.random().toString(36).substring(2, 7),
              fromUsername: username,
              fromName: sender.nickname || username,
              toUsername: recipient.username,
              toName: recipient.nickname || recipient.username,
              content: safeContent,
              emojiTag: String(body.emojiTag || "⚡").slice(0, 8),
              timestamp: nowIso,
              kstTime: nowKst,
              read: false
            };
            messages.push(msgEntry);
            createdEntries.push(msgEntry);
          }

          saveMessages(messages);

          recordAccessLog(username, "SEND_MESSAGE", clientIp, userAgent, {
            recipientCount: resolvedRecipients.length,
            recipients: resolvedRecipients.map(r => r.username)
          });

          return sendJSON(res, 201, {
            success: true,
            count: createdEntries.length,
            message: createdEntries[0],
            messages: createdEntries
          });
        } catch (e) {
          return sendJSON(res, e.statusCode || 500, { success: false, message: e.message });
        }
      }

      // 12. 미확인 실시간 메시지 확인 (GET /api/messages/check — Authorization header only)
      if (pathname === "/api/messages/check" && req.method === "GET") {
        const db = loadDB();
        const auth = authenticate(req, db);
        if (!auth) {
          const hasAuthHeader = Boolean(req.headers["authorization"]);
          if (hasAuthHeader) {
            return sendJSON(res, 401, { success: false, unreadCount: 0, messages: [], error: "인증이 만료되었습니다." });
          }
          return sendJSON(res, 200, { success: true, unreadCount: 0, messages: [] });
        }

        const messages = loadMessages();
        const unread = messages.filter(m => m.toUsername === auth.username && !m.read);
        return sendJSON(res, 200, {
          success: true,
          unreadCount: unread.length,
          messages: unread
        });
      }

      // 13. 전체 메시지 보관함 (GET /api/messages/inbox — Authorization header only)
      if (pathname === "/api/messages/inbox" && req.method === "GET") {
        const db = loadDB();
        const auth = authenticate(req, db);
        if (!auth) {
          return sendJSON(res, 401, { success: false, message: "로그인이 필요합니다." });
        }

        const messages = loadMessages();
        const myMessages = messages
          .filter(m => m.toUsername === auth.username || m.fromUsername === auth.username)
          .slice(-50)
          .reverse();

        return sendJSON(res, 200, {
          success: true,
          messages: myMessages
        });
      }

      // 14. 메시지 읽음 처리 (POST /api/messages/read)
      if (pathname === "/api/messages/read" && req.method === "POST") {
        try {
          const authHeader = req.headers["authorization"] || "";
          const body = await parseJSONBody(req);
          const token = authHeader.startsWith("Bearer ") ? authHeader.substring(7).trim() : (body.token || "");
          const db = loadDB();
          const username = db.tokens[token];

          if (!username || !db.users[username]) {
            return sendJSON(res, 401, { success: false, message: "로그인이 필요합니다." });
          }

          const messageId = body.messageId;
          const markAll = body.all === true;
          const messages = loadMessages();
          let updatedCount = 0;

          messages.forEach(m => {
            if (m.toUsername === username && !m.read) {
              if (markAll || m.id === messageId) {
                m.read = true;
                updatedCount++;
              }
            }
          });

          if (updatedCount > 0) {
            saveMessages(messages);
          }

          return sendJSON(res, 200, { success: true, updatedCount });
        } catch (e) {
          return sendJSON(res, e.statusCode || 500, { success: false, message: e.message });
        }
      }

      // 15. Web Push: VAPID 공개키 조회 (GET /api/push/vapid-public-key)
      if (pathname === "/api/push/vapid-public-key" && req.method === "GET") {
        let vapidData = null;
        try {
          if (fs.existsSync(VAPID_FILE)) {
            vapidData = JSON.parse(fs.readFileSync(VAPID_FILE, "utf8"));
          }
        } catch (e) {}
        if (!vapidData || !vapidData.publicKey) {
          // Auto-generate P-256 ECDSA VAPID keypair and persist safely
          try {
            const ecdh = crypto.createECDH("prime256v1");
            ecdh.generateKeys();
            vapidData = {
              publicKey: ecdh.getPublicKey().toString("base64url"),
              privateKey: ecdh.getPrivateKey().toString("base64url")
            };
            atomicWriteJSON(VAPID_FILE, vapidData);
          } catch (e) {
            return sendJSON(res, 500, { success: false, error: "VAPID 키 생성에 실패했습니다." });
          }
        }
        return sendJSON(res, 200, { success: true, publicKey: vapidData.publicKey });
      }

      // 16. Web Push: 기기 푸시 구독 등록 (POST /api/push/subscribe)
      if (pathname === "/api/push/subscribe" && req.method === "POST") {
        try {
          const authHeader = req.headers["authorization"] || "";
          const body = await parseJSONBody(req);
          const token = authHeader.startsWith("Bearer ") ? authHeader.substring(7).trim() : (body.token || "");
          const db = loadDB();
          const username = db.tokens[token];

          if (!username || !db.users[username]) {
            return sendJSON(res, 401, { success: false, message: "로그인이 필요합니다." });
          }

          const subscription = body.subscription;
          if (!subscription || !subscription.endpoint) {
            return sendJSON(res, 400, { success: false, message: "유효한 푸시 구독 정보가 필요합니다." });
          }

          const subs = getPushSubscriptions();
          const filtered = subs.filter(s => s.endpoint !== subscription.endpoint);
          filtered.push({
            username,
            endpoint: subscription.endpoint,
            keys: subscription.keys || {},
            updatedAt: new Date().toISOString()
          });
          savePushSubscriptions(filtered);

          return sendJSON(res, 200, { success: true, message: "푸시 알림 구독이 등록되었습니다." });
        } catch (e) {
          return sendJSON(res, e.statusCode || 500, { success: false, message: e.message });
        }
      }

      // 17. Web Push: 테스트 발송 (POST /api/push/test — Auth required)
      if (pathname === "/api/push/test" && req.method === "POST") {
        const db = loadDB();
        const auth = authenticate(req, db);
        if (!auth) {
          return sendJSON(res, 401, { success: false, message: "로그인이 필요합니다." });
        }
        const subs = getPushSubscriptions().filter(s => s.username === auth.username);
        return sendJSON(res, 200, {
          success: true,
          subscribedDevices: subs.length,
          message: subs.length > 0
            ? `등록된 기기(${subs.length}대)로 테스트 알림 준비가 완료되었습니다.`
            : "등록된 푸시 구독 기기가 없습니다. 브라우저 알림을 먼저 켜주세요."
        });
      }

      return sendJSON(res, 404, { error: "API 엔드포인트를 찾을 수 없습니다." });
    }

    // ------------------------------------------
    // Root PWA & Mobile Binary Serving
    // ------------------------------------------
    if (pathname === "/manifest.json" || pathname === "/manifest.webmanifest") {
      const manifestPath = fs.existsSync(path.join(PUBLIC_DIR, "manifest.json"))
        ? path.join(PUBLIC_DIR, "manifest.json")
        : path.join(__dirname, "manifest.json");
      if (fs.existsSync(manifestPath)) {
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          "Content-Type": "application/manifest+json; charset=utf-8",
          "Cache-Control": "no-cache, no-store, must-revalidate"
        });
        fs.createReadStream(manifestPath).pipe(res);
        return;
      }
    }

    if (pathname === "/sw.js") {
      const swPath = fs.existsSync(path.join(PUBLIC_DIR, "sw.js"))
        ? path.join(PUBLIC_DIR, "sw.js")
        : path.join(__dirname, "sw.js");
      if (fs.existsSync(swPath)) {
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          "Content-Type": "application/javascript; charset=utf-8",
          "Cache-Control": "no-cache, no-store, must-revalidate",
          "Service-Worker-Allowed": "/"
        });
        fs.createReadStream(swPath).pipe(res);
        return;
      }
    }

    // Snapshot Image Serving (Dual path: DATA_DIR/snapshots -> PUBLIC_DIR/snapshots)
    if (pathname.startsWith("/snapshots/")) {
      const relPath = pathname.substring("/snapshots/".length);
      let decodedRel = "";
      try {
        decodedRel = decodeURIComponent(relPath).replace(/^\/+/, "");
      } catch (e) {
        res.writeHead(403, SECURITY_HEADERS);
        res.end("Forbidden");
        return;
      }
      const ext = path.extname(decodedRel).toLowerCase();
      if (!decodedRel || decodedRel.includes("\0") || decodedRel.split(/[\\/]/).includes("..") || !ALLOWED_SNAPSHOT_EXTS.has(ext)) {
        res.writeHead(403, SECURITY_HEADERS);
        res.end("Forbidden");
        return;
      }
      const resolvedSnapshot = resolveSnapshotPath(relPath);
      if (!resolvedSnapshot) {
        res.writeHead(404, { ...SECURITY_HEADERS, "Content-Type": "text/plain; charset=utf-8" });
        res.end("Snapshot Not Found");
        return;
      }
      const snapStat = fs.statSync(resolvedSnapshot);
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
        "Content-Length": snapStat.size,
        "Cache-Control": "public, max-age=604800"
      });
      if (req.method === "HEAD") {
        res.end();
        return;
      }
      fs.createReadStream(resolvedSnapshot).pipe(res);
      return;
    }

    // Block direct access to sensitive internal paths & dotfiles (403 Forbidden)
    if (
      pathname.startsWith("/data/") ||
      pathname.startsWith("/scripts/") ||
      pathname.startsWith("/tests/") ||
      pathname.includes("/.") ||
      pathname === "/server.js" ||
      pathname === "/package.json" ||
      pathname === "/docker-compose.yml"
    ) {
      res.writeHead(403, SECURITY_HEADERS);
      res.end("Forbidden");
      return;
    }

    // Direct Binary Releases Serving (/releases/HaruElec-v3.3.0-release.apk, etc.)
    if (pathname.startsWith("/releases/")) {
      const fileName = path.basename(pathname);
      const ext = path.extname(fileName).toLowerCase();
      if (!/^[A-Za-z0-9._-]+$/.test(fileName) || (ext !== ".apk" && ext !== ".ipa")) {
        res.writeHead(403, SECURITY_HEADERS);
        res.end("Forbidden");
        return;
      }
      const binaryPath = path.resolve(RELEASES_DIR, fileName);
      if (!binaryPath.startsWith(RELEASES_DIR + path.sep)) {
        res.writeHead(403, SECURITY_HEADERS);
        res.end("Forbidden");
        return;
      }
      if (fs.existsSync(binaryPath) && fs.statSync(binaryPath).isFile()) {
        const contentType = MIME_TYPES[ext] || "application/octet-stream";
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          "Content-Type": contentType,
          "Content-Disposition": `attachment; filename="${fileName}"`,
          "Content-Length": fs.statSync(binaryPath).size,
          "Cache-Control": "public, max-age=86400"
        });
        fs.createReadStream(binaryPath).pipe(res);
        return;
      }
    }

    // ------------------------------------------
    // Static File Serving (Strict PUBLIC_DIR boundary)
    // ------------------------------------------
    let sanitizedPath = pathname === "/" ? "index.html" : pathname;
    if (sanitizedPath.startsWith("/public/")) {
      sanitizedPath = sanitizedPath.substring(7);
    }
    const filePath = path.resolve(PUBLIC_DIR, sanitizedPath.replace(/^\/+/, ""));

    // Strict path traversal protection with path.sep boundary
    if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
      res.writeHead(403, SECURITY_HEADERS);
      res.end("Forbidden");
      return;
    }

    fs.stat(filePath, (err, stats) => {
      if (err || !stats.isFile()) {
        // Fallback to index.html for SPA if not found
        const fallbackPath = path.join(PUBLIC_DIR, "index.html");
        if (fs.existsSync(fallbackPath)) {
          res.writeHead(200, {
            ...SECURITY_HEADERS,
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-cache, must-revalidate"
          });
          fs.createReadStream(fallbackPath).pipe(res);
          return;
        }
        res.writeHead(404, { ...SECURITY_HEADERS, "Content-Type": "text/plain; charset=utf-8" });
        res.end("404 Not Found");
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || "application/octet-stream";
      const acceptEncoding = req.headers["accept-encoding"] || "";
      const shouldGzip = /\bgzip\b/.test(acceptEncoding) && (ext === ".js" || ext === ".css" || ext === ".html" || ext === ".json");
      const isVersioned = (ext === ".js" || ext === ".css") && (req.url && req.url.includes("?v="));
      const isVersionJson = path.basename(filePath) === "version.json";

      const headers = {
        ...SECURITY_HEADERS,
        "Content-Type": contentType,
        "Cache-Control": isVersionJson
          ? "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0"
          : (isVersioned
            ? "public, max-age=31536000, immutable"
            : ((ext === ".html" || ext === ".js" || ext === ".css") ? "no-cache, must-revalidate" : "public, max-age=3600"))
      };

      if (shouldGzip) {
        headers["Content-Encoding"] = "gzip";
        res.writeHead(200, headers);
        fs.createReadStream(filePath).pipe(zlib.createGzip()).pipe(res);
      } else {
        res.writeHead(200, headers);
        fs.createReadStream(filePath).pipe(res);
      }
    });
  };
}

function startServer(port = PORT) {
  return new Promise((resolve) => {
    const handler = createServerHandler();
    const server = http.createServer(handler);
    server.listen(port, () => {
      console.log(`⚡ HaruElec server is listening on port ${port}`);
      resolve(server);
    });
  });
}

// Direct run
if (require.main === module) {
  startServer(PORT);
}

module.exports = { startServer, createServerHandler, hashPassword, verifyPassword, escapeHtmlServer };
