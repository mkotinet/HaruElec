#!/usr/bin/env node
/**
 * HaruElec v4.0 - Question Bank Normalizer & Snapshot Integrity Merger
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const SUBJECT_MAP = {
  1: "전기자기학",
  2: "전력공학",
  3: "전기기기",
  4: "회로이론 및 제어공학",
  5: "전기설비기술기준",
  6: "실기 전기설비설계 및 관리"
};

const LEVEL_NAMES = {
  1: "입문/기초",
  2: "개념/필수",
  3: "실전/응용",
  4: "심화/변형",
  5: "고난도/실무"
};

const FORBIDDEN_FOREIGN_STANDARDS = new Set(["NEC", "NFPA70", "FE", "PE", "DENKEN", "JAPAN", "US"]);
const ALLOWED_ORIGINS = new Set(["curated", "public_api", "community", "cbt_web", "cbt_pdf"]);

function computeDedupeHash(questionText) {
  const normalized = String(questionText || "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  return crypto.createHash("sha256").update(normalized).digest("hex");
}

function detectMediaFlag(media) {
  if (!media || typeof media !== "object") return false;
  return Boolean(
    (Array.isArray(media.questionImages) && media.questionImages.length > 0) ||
    (Array.isArray(media.optionImages) && media.optionImages.some(Boolean)) ||
    media.optionsSheetImage ||
    media.answerImage ||
    (Array.isArray(media.explanationImages) && media.explanationImages.length > 0)
  );
}

function collectReferencedSnapshotUrls(media) {
  if (!media || typeof media !== "object") return [];
  const urls = [];
  if (Array.isArray(media.questionImages)) media.questionImages.forEach(x => x && x.url && urls.push(x.url));
  if (Array.isArray(media.optionImages)) media.optionImages.forEach(x => x && x.url && urls.push(x.url));
  if (media.optionsSheetImage && media.optionsSheetImage.url) urls.push(media.optionsSheetImage.url);
  if (media.answerImage && media.answerImage.url) urls.push(media.answerImage.url);
  if (Array.isArray(media.explanationImages)) media.explanationImages.forEach(x => x && x.url && urls.push(x.url));
  return urls;
}

function normalizeExplanation(rawExp, sourceText, options, answerIdx) {
  let exp = String(rawExp || "").trim();
  if (!exp) exp = "핵심 공식과 KEC 규정을 적용하여 풀이합니다.";

  const hasSource = exp.includes("【공식 출처】");
  const hasDetail = exp.includes("【상세 풀이】") || exp.includes("【핵심 풀이】");
  const hasWrong = exp.includes("【오답 분석】") || exp.includes("【보기 분석】");

  const parts = [];
  if (!hasSource) {
    parts.push(`【공식 출처】 ${sourceText || "한국산업인력공단 전기기사 출제기준"}`);
  }
  if (!hasDetail) {
    parts.push(`【상세 풀이】 ${exp}`);
  } else {
    parts.push(exp);
  }
  if (!hasWrong) {
    const ansLabel = Array.isArray(options) && options[answerIdx - 1] ? options[answerIdx - 1] : `${answerIdx}번`;
    parts.push(`【오답 분석】 정답은 ${answerIdx}번(${ansLabel})입니다. 나머지 보기는 조건·단위·규정 수치가 다릅니다.`);
  }
  return parts.join("\n");
}

function normalizeCollectedCandidate(raw) {
  if (!raw || typeof raw !== "object") {
    return { valid: false, reason: "문항 객체가 비어 있습니다." };
  }

  // Domestic-only enforcement (User Decision: exclude foreign-standard question banks)
  if (raw.standard && FORBIDDEN_FOREIGN_STANDARDS.has(String(raw.standard).toUpperCase())) {
    return { valid: false, reason: `국내 전기기사 전용 정책 위반(해외 규격 제외: ${raw.standard})` };
  }
  if (raw.language && String(raw.language).toLowerCase() !== "ko") {
    return { valid: false, reason: `국내 한국어 문항만 허용됩니다(language=${raw.language})` };
  }

  const subjectId = parseInt(raw.subject_id, 10);
  if (!(subjectId >= 1 && subjectId <= 6)) {
    return { valid: false, reason: `유효하지 않은 subject_id: ${raw.subject_id}` };
  }

  const question = String(raw.question || "").replace(/\s+/g, " ").trim();
  if (question.length < 6) {
    return { valid: false, reason: "문제 본문이 너무 짧습니다." };
  }

  if (!Array.isArray(raw.options) || raw.options.length !== 4) {
    return { valid: false, reason: "options는 정확히 4개여야 합니다." };
  }
  const options = raw.options.map(o => String(o || "").trim());
  if (options.some(o => o.length === 0)) {
    return { valid: false, reason: "비어 있는 선택지가 있습니다." };
  }

  const answer = parseInt(raw.answer, 10);
  if (!(answer >= 1 && answer <= 4)) {
    return { valid: false, reason: `유효하지 않은 answer: ${raw.answer}` };
  }

  const level = Math.max(1, Math.min(5, parseInt(raw.level || "3", 10) || 3));
  const examTrack = subjectId === 6 ? "practical" : (raw.exam_track === "practical" ? "practical" : "written");
  const subSubject = String(raw.sub_subject || (subjectId === 4 ? "회로이론" : SUBJECT_MAP[subjectId])).trim();
  const chapterId = Math.max(1, parseInt(raw.chapter_id || "1", 10) || 1);
  const chapterName = String(raw.chapter_name || `제${chapterId}장 핵심 기출`).trim();
  const officialSource = String(raw.official_source || `한국산업인력공단 ${SUBJECT_MAP[subjectId]} 출제기준`).trim();
  const originType = (raw.source_meta && ALLOWED_ORIGINS.has(raw.source_meta.origin_type))
    ? raw.source_meta.origin_type
    : "cbt_web";

  const nowKst = new Date(Date.now() + 9 * 3600 * 1000).toISOString().replace("Z", "+09:00");
  const media = raw.media && typeof raw.media === "object" ? raw.media : undefined;
  const hasImage = detectMediaFlag(media);

  const normalized = {
    ...(Number.isInteger(raw.id) && raw.id > 0 ? { id: raw.id } : {}),
    subject_id: subjectId,
    subject: SUBJECT_MAP[subjectId],
    sub_subject: subSubject,
    chapter_id: chapterId,
    chapter_name: chapterName,
    exam_track: examTrack,
    level,
    level_name: LEVEL_NAMES[level],
    year: String(raw.year || "국내 기출 스냅샷").trim(),
    official_source: officialSource,
    hint: String(raw.hint || `${subSubject} 핵심 공식을 적용하세요.`).trim(),
    question,
    options,
    answer,
    explanation: normalizeExplanation(raw.explanation, officialSource, options, answer),
    has_image: hasImage,
    dedupe_hash: computeDedupeHash(question),
    source_meta: {
      origin_type: originType,
      source_name: String((raw.source_meta && raw.source_meta.source_name) || "국내 전기기사 문제은행").trim(),
      source_url: String((raw.source_meta && raw.source_meta.source_url) || "").trim(),
      captured_at: String((raw.source_meta && raw.source_meta.captured_at) || nowKst)
    },
    ...(media ? { media } : {}),
    ...(raw.kec_revision ? { kec_revision: raw.kec_revision } : {})
  };

  return { valid: true, question: normalized };
}

function mergeCandidatesIntoBank(existingQuestions, candidates, publicDir) {
  const existing = Array.isArray(existingQuestions) ? existingQuestions : [];
  const knownHashes = new Set();
  let maxId = 0;

  for (const q of existing) {
    if (q && Number.isInteger(q.id) && q.id > maxId) maxId = q.id;
    if (q && q.question) knownHashes.add(q.dedupe_hash || computeDedupeHash(q.question));
  }

  const added = [];
  let skippedDuplicates = 0;
  let rejectedInvalid = 0;
  let rejectedMissingMedia = 0;
  const errors = [];

  for (const raw of (candidates || [])) {
    const res = normalizeCollectedCandidate(raw);
    if (!res.valid) {
      rejectedInvalid++;
      errors.push(res.reason);
      continue;
    }

    const q = res.question;
    if (knownHashes.has(q.dedupe_hash)) {
      skippedDuplicates++;
      continue;
    }

    // Verify all referenced local /snapshots/ files exist on disk
    const urls = collectReferencedSnapshotUrls(q.media);
    let missingFile = false;
    for (const u of urls) {
      if (u.startsWith("/snapshots/")) {
        const rel = u.replace(/^\/+/, "");
        const abs = path.resolve(publicDir, rel);
        if (!abs.startsWith(path.resolve(publicDir, "snapshots") + path.sep) || !fs.existsSync(abs)) {
          missingFile = true;
          errors.push(`누락된 스냅샷 파일: ${u}`);
          break;
        }
      }
    }
    if (missingFile) {
      rejectedMissingMedia++;
      continue;
    }

    q.id = ++maxId;
    knownHashes.add(q.dedupe_hash);
    added.push(q);
  }

  return {
    merged: [...existing, ...added],
    added,
    skippedDuplicates,
    rejectedInvalid,
    rejectedMissingMedia,
    errors
  };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const getArg = (flag, fallback) => {
    const idx = args.indexOf(flag);
    return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
  };
  const inputPath = path.resolve(getArg("--input", path.join(__dirname, "..", "data", "staging", "candidates.json")));
  const bankPath = path.resolve(getArg("--bank", path.join(__dirname, "..", "data", "questions.json")));
  const publicDir = path.resolve(__dirname, "..", "public");
  const dryRun = args.includes("--dry-run");

  if (!fs.existsSync(inputPath)) {
    console.error(`❌ Candidate file not found: ${inputPath}`);
    process.exit(1);
  }
  const existing = fs.existsSync(bankPath) ? JSON.parse(fs.readFileSync(bankPath, "utf8")) : [];
  const candidates = JSON.parse(fs.readFileSync(inputPath, "utf8"));
  const result = mergeCandidatesIntoBank(existing, candidates, publicDir);

  console.log(`📊 Merge Summary: added=${result.added.length}, duplicates=${result.skippedDuplicates}, invalid=${result.rejectedInvalid}, missingMedia=${result.rejectedMissingMedia}, total=${result.merged.length}`);
  if (result.errors.length > 0) {
    console.log("⚠️ Warnings (first 5):", result.errors.slice(0, 5));
  }
  if (!dryRun && result.added.length > 0) {
    const tmp = `${bankPath}.tmp.${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(result.merged, null, 2), "utf8");
    fs.renameSync(tmp, bankPath);
    console.log(`✅ Updated ${bankPath} with ${result.added.length} new questions (total: ${result.merged.length})`);
  }
}

module.exports = {
  computeDedupeHash,
  normalizeCollectedCandidate,
  mergeCandidatesIntoBank
};
