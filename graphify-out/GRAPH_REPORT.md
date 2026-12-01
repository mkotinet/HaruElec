# Graph Report - HaruElec  (2026-12-01)

## Corpus Check
- 56 files · ~164,197 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 9 file(s) not represented in the graph (top: .apk 3, .ipa 3, (none) 2)

## Summary
- 707 nodes · 1191 edges · 42 communities (35 shown, 7 thin omitted)
- Extraction: 95% EXTRACTED · 5% INFERRED · 0% AMBIGUOUS · INFERRED: 55 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `df3f51c7`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- server.js
- app.js
- build_questions.js
- ref_http
- haruelec
- package.json
- app.js
- isStandalonePwa
- merge_question_bank.js
- playTone
- build_250_questions.js
- ref_assert
- createServerHandler
- manifest.json
- public/manifest.json
- frontend_lifecycle.test.js
- questions.test.js
- pdf_snapshot_extractor.py
- ref_path
- security_and_bugfixes.test.js
- openPwaGuideModal
- generate_pwa_icons.sh
- public/sw.js
- sw.js
- atomicWriteJSON
- getDailyQuestions
- startServer
- snapshot_media_shuffle.test.js
- version_check.test.js
- qnet_public_api.js
- snapshot_storage.test.js
- snapshot_ui_security.test.js
- audit_logs.test.js
- persistent_auth.test.js
- server.test.js
- lucky_box.test.js
- collector_pipeline.test.js
- openSnapshotLightbox
- ref_assert
- leaderboard_rounds.test.js
- getQNetSchedule

## God Nodes (most connected - your core abstractions)
1. `initEvents()` - 51 edges
2. `createServerHandler()` - 34 edges
3. `showToast()` - 30 edges
4. `startServer()` - 22 edges
5. `updateItemUI()` - 20 edges
6. `saveLocalState()` - 19 edges
7. `init()` - 18 edges
8. `saveActiveQuizSession()` - 17 edges
9. `renderQuestion()` - 16 edges
10. `escapeHtml()` - 13 edges

## Surprising Connections (you probably didn't know these)
- `runTests()` --calls--> `escapeHtml()`  [EXTRACTED]
  tests/security_and_bugfixes.test.js → public/js/app.js
- `runTests()` --calls--> `selectUnsolvedFirstQuestions()`  [EXTRACTED]
  tests/unsolved_priority.test.js → public/js/app.js
- `runTests()` --calls--> `startServer()`  [EXTRACTED]
  tests/audit_logs.test.js → server.js
- `runTests()` --calls--> `startServer()`  [EXTRACTED]
  tests/leaderboard_rounds.test.js → server.js
- `runTests()` --calls--> `startServer()`  [EXTRACTED]
  tests/level_quiz.test.js → server.js

## Import Cycles
- None detected.

## Communities (42 total, 7 thin omitted)

### Community 0 - "server.js"
Cohesion: 0.06
Nodes (33): ALLOWED_CORS_ORIGINS, ALLOWED_ORIGIN_TYPES, ALLOWED_SNAPSHOT_EXTS, authRateMap, crypto, CUSTOM_QUESTIONS_FILE, CUSTOM_SNAPSHOTS_DIR, DB_FILE (+25 more)

### Community 1 - "app.js"
Cohesion: 0.09
Nodes (71): apply5050ToCurrentOptions(), checkAppVersionUpdate(), checkDateTransition(), checkUnreadMessages(), checkWhatsNewPopup(), clearActiveQuizSession(), escapeHtml(), fetchWrongQuestionDetails() (+63 more)

### Community 2 - "build_questions.js"
Cohesion: 0.18
Nodes (5): allRaw, finalQuestions, fs, outputPath, path

### Community 3 - "ref_http"
Cohesion: 0.20
Nodes (5): assert, http, assert, http, path

### Community 4 - "haruelec"
Cohesion: 0.09
Nodes (22): command, container_name, environment, healthcheck, image, networks, ports, restart (+14 more)

### Community 5 - "package.json"
Cohesion: 0.18
Nodes (10): author, description, keywords, license, main, name, scripts, start (+2 more)

### Community 6 - "app.js"
Cohesion: 0.01
Nodes (9): closeLuckyBox(), closeSnapshotLightbox(), dismissWhatsNewPopup(), loadChapterRegistry(), loadLocalState(), loadQNetSchedule(), loadRecipientOptions(), unlockAudio() (+1 more)

### Community 8 - "merge_question_bank.js"
Cohesion: 0.21
Nodes (13): ALLOWED_ORIGINS, collectReferencedSnapshotUrls(), computeDedupeHash(), crypto, detectMediaFlag(), FORBIDDEN_FOREIGN_STANDARDS, fs, LEVEL_NAMES (+5 more)

### Community 9 - "playTone"
Cohesion: 0.40
Nodes (5): correct(), finish(), messageChime(), playTone(), wrong()

### Community 10 - "build_250_questions.js"
Cohesion: 0.06
Nodes (19): allQuestions, fs, levelNames, outPath, path, sub1, sub2, sub3 (+11 more)

### Community 11 - "ref_assert"
Cohesion: 0.22
Nodes (15): awardShieldForConsecutivePerfect(), processShieldDecision(), useItem2xLogic(), useItem5050Logic(), useItemCloverLogic(), useItemHeartLogic(), useItemHintLogic(), useItemMagnetLogic() (+7 more)

### Community 12 - "createServerHandler"
Cohesion: 0.11
Nodes (20): authenticate(), checkAuthRateLimit(), computeDedupeHash(), createServerHandler(), detectImageFormat(), escapeHtmlServer(), generateToken(), getChapterRegistry() (+12 more)

### Community 13 - "manifest.json"
Cohesion: 0.14
Nodes (13): background_color, categories, description, display, display_override, icons, id, name (+5 more)

### Community 14 - "public/manifest.json"
Cohesion: 0.14
Nodes (13): background_color, categories, description, display, display_override, icons, id, name (+5 more)

### Community 15 - "frontend_lifecycle.test.js"
Cohesion: 0.18
Nodes (10): appJsCode, appJsPath, assert, distribution, fn, fs, kstDate, path (+2 more)

### Community 16 - "questions.test.js"
Cohesion: 0.18
Nodes (10): assert, fs, ids, levelCounts, path, questions, questionsPath, raw (+2 more)

### Community 17 - "pdf_snapshot_extractor.py"
Cohesion: 0.09
Nodes (10): crop_webp(), extract_exam_pair(), find_explanation_bbox_map(), find_question_bbox_map(), has_all_four_choices(), main(), parse_stem_and_options(), parse_teacher_answers() (+2 more)

### Community 18 - "ref_path"
Cohesion: 0.18
Nodes (8): dataDir, fs, path, questions, fs, levelNames, path, upgradedExisting

### Community 19 - "security_and_bugfixes.test.js"
Cohesion: 0.21
Nodes (11): mergeServerUserIntoState(), hashPassword(), hashPasswordLegacy(), verifyPassword(), assert, crypto, fs, http (+3 more)

### Community 24 - "atomicWriteJSON"
Cohesion: 0.25
Nodes (8): atomicWriteJSON(), getKSTTime(), loadLogs(), recordAccessLog(), saveDB(), saveLogs(), saveMessages(), savePushSubscriptions()

### Community 25 - "getDailyQuestions"
Cohesion: 0.67
Nodes (4): getDailyQuestions(), getDaySeed(), getLevelQuestions(), seededShuffle()

### Community 26 - "startServer"
Cohesion: 0.25
Nodes (9): startServer(), assert, http, request(), runTests(), assert, http, request() (+1 more)

### Community 27 - "snapshot_media_shuffle.test.js"
Cohesion: 0.20
Nodes (9): appJsCode, assert, fn, fs, imgQ, lockedQ, path, positions (+1 more)

### Community 28 - "version_check.test.js"
Cohesion: 0.67
Nodes (3): isServerVersionNewer(), assert, runTests()

### Community 29 - "qnet_public_api.js"
Cohesion: 0.29
Nodes (6): CACHE_FILE, fetchJson(), fs, https, path, syncQNetPublicData()

### Community 30 - "snapshot_storage.test.js"
Cohesion: 0.29
Nodes (7): assert, fs, http, path, request(), runTests(), VALID_WEBP

### Community 31 - "snapshot_ui_security.test.js"
Cohesion: 0.20
Nodes (9): altFSection, appJsCode, assert, cssCode, fn, fs, indexHtml, path (+1 more)

### Community 32 - "audit_logs.test.js"
Cohesion: 0.38
Nodes (6): assert, fs, http, path, request(), runTests()

### Community 33 - "persistent_auth.test.js"
Cohesion: 0.33
Nodes (6): assert, fs, http, path, request(), runTests()

### Community 34 - "server.test.js"
Cohesion: 0.38
Nodes (4): assert, http, request(), runTests()

### Community 35 - "lucky_box.test.js"
Cohesion: 0.40
Nodes (4): rollLuckyBoxReward(), assert, mockStorage, runTests()

### Community 36 - "collector_pipeline.test.js"
Cohesion: 0.18
Nodes (10): assert, egoCollectorSrc, existingSnapFile, foreignRes, fs, normA, normB, path (+2 more)

### Community 37 - "openSnapshotLightbox"
Cohesion: 0.50
Nodes (5): normalizeImageList(), openSnapshotLightbox(), renderMediaGallery(), sanitizeExternalUrl(), updateLightboxView()

### Community 38 - "ref_assert"
Cohesion: 0.22
Nodes (8): selectUnsolvedFirstQuestions(), shuffleArray(), assert, http, request(), runTests(), assert, runTests()

### Community 39 - "leaderboard_rounds.test.js"
Cohesion: 0.60
Nodes (4): assert, http, request(), runTests()

## Knowledge Gaps
- **7 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `startServer()` connect `startServer` to `server.js`, `audit_logs.test.js`, `persistent_auth.test.js`, `ref_http`, `server.test.js`, `ref_assert`, `leaderboard_rounds.test.js`, `createServerHandler`, `security_and_bugfixes.test.js`, `snapshot_storage.test.js`?**
  _High betweenness centrality (0.026) - this node is a cross-community bridge._
- **Are the 18 inferred relationships involving `initEvents()` (e.g. with `closeLuckyBox()` and `closeSnapshotLightbox()`) actually correct?**
  _`initEvents()` has 18 INFERRED edges - model-reasoned connections that need verification._
- **Should `server.js` be split into smaller, more focused modules?**
  _Cohesion score 0.05714285714285714 - nodes in this community are weakly interconnected._
- **Why does `escapeHtml()` connect `app.js` to `security_and_bugfixes.test.js`, `app.js`?**
  _High betweenness centrality (0.005) - this node is a cross-community bridge._
- **Should `app.js` be split into smaller, more focused modules?**
  _Cohesion score 0.09389671361502347 - nodes in this community are weakly interconnected._
- **Why does `runTests()` connect `server.test.js` to `startServer`?**
  _High betweenness centrality (0.005) - this node is a cross-community bridge._
- **Should `haruelec` be split into smaller, more focused modules?**
  _Cohesion score 0.08695652173913043 - nodes in this community are weakly interconnected._