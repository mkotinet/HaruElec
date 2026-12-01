# 하루전기 (HaruElec) v4.0 국내 전기기사 통합 문제은행 & 스냅샷 이미지 엔진 구현 계획서

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 기존 `HaruElec v3.3.0`에 국내 전기기사 커뮤니티·공공 API·보유 CBT PDF 기반의 스냅샷 이미지 문항 수집 파이프라인(`ego-browser` 활용), 안전한 이중 스냅샷 서빙·관리자 업로드 API, 그리고 모바일/PC 전체화면 스냅샷 뷰어를 통합한 `HaruElec v4.0.0`을 구축하고 Synology DS1019+에 배포한다.

**Architecture:** DS1019+ 런타임(`server.js`, `node:20-alpine`)은 외부 npm 패키지 없이(Zero-Dependency) `data/questions.json` + `/app/data/questions_custom.json` 병합 로딩과 `/snapshots/` 이중 경로(영속 볼륨 우선 → `public/snapshots/` 폴백) 정적 서빙·관리자 업로드 API를 담당한다. 수집 파이프라인(`scripts/collectors/`)은 로컬 macOS에서 `ego-browser`(Ego Lite v2.2.1), 공공데이터포털 Q-Net API, `/Users/kotinet/Documents/comcbt_kt_files` PDF 크롭을 통해 WebP 스냅샷과 검증된 문항 JSON을 생성한다.

**Tech Stack:** Node.js 20+ (Zero-Dependency HTTP/FS/Crypto), Vanilla JS/HTML5/CSS3 (KaTeX + PWA + Web Push), `ego-browser` (Ego Lite v2.2.1 Node.js SDK), Python 3 (PDF 크롭·WebP 최적화), Synology DS1019+ Portainer & NPM Reverse Proxy.

**Spec:** [2026-12-01-haruelec-v4-snapshot-bank-design.md](file:///Users/kotinet/Documents/HaruElec/docs/superpowers/specs/2026-12-01-haruelec-v4-snapshot-bank-design.md)

---

## Global Constraints
- **대상 범위 (국내 전용)**: 한국산업인력공단(Q-Net) 출제기준 및 KEC 국내 전기기사 필기·실기만 취급하며, 규격이 다른 해외 문제은행(FE/PE, 전검3종, IEC 등)은 제외한다.
- **런타임 경량화**: `server.js` 및 `package.json` `dependencies`에 외부 npm 패키지를 추가하지 않는다 (`node:20-alpine` 즉시 기동 유지).
- **스냅샷 포맷 및 보안**: 허용 확장자는 `.webp`, `.png`, `.jpg`, `.jpeg`로 제한하고, 업로드 시 매직바이트 검증 및 Path Traversal(`path.sep` 경계) 차단을 강제한다.
- **RBAC & 감사 로그**: 스냅샷 업로드, 문항 임포트, Git 동기화 등 관리 엔드포인트는 `authenticate()` + `auth.username === "단민러브"` 이중 인가 및 `recordAccessLog()` 기록을 필수로 적용한다.
- **동적 선택지 무작위화 무결성**: `shuffleQuestionOptions(q)`는 `options`와 `media.optionImages`를 동일 인덱스 순열로 셔플하며, `media.shuffleLocked === true`(통합 보기 이미지)인 경우에만 셔플을 건너뛴다.
- **공통 지침 준수**: `트러블슈팅.md` 선행 검토 및 갱신, `90dvh` + `safe-area-inset-bottom` 제로-컷 모달, `100vw × 100vh` Zen 라이트박스(`ESC`/`Alt+F`), PWA/SW `v4.0.0`, `graphify update .`, GitHub 푸시, DS1019+ Portainer 재기동·SSL 검증, `danmin-apps` 포털 동기화를 완결한다.
- **브라우저 자동화 규율**: `ego-browser` 스크립트는 로그인/CAPTCHA/2FA 감지 시 우회 없이 `await task.handOff()`를 호출하고, 완료 시 별도 스크립트에서 `await task.finish({ keep: [] })`를 호출한다.

## Review Focus
1. **선택지 이미지와 정답 인덱스 불일치**: `shuffleQuestionOptions(q)`가 텍스트 배열만 셔플하거나 동일 대체 텍스트(`"[그림]"`)에서 `indexOf` 충돌이 발생하면 오답 채점됨 → **Task 3** `tests/snapshot_media_shuffle.test.js`에서 순열 기반 셔플 및 `shuffleLocked` 분기를 검증한다.
2. **스냅샷 경로 탈출 및 위장 악성 파일 업로드**: `/snapshots/../../data/users.json` 요청 또는 `.png` 확장자로 위장된 HTML/SVG 업로드 시 XSS/정보유출 발생 → **Task 1, Task 2** `tests/snapshot_storage.test.js`에서 `403` 차단 및 매직바이트 거부를 검증한다.
3. **기존 `questions.test.js` 300문항 고정 단언 충돌 및 영속 병합 누락**: 신규 문항 병합 시 `questions.length === 300` 단언이 실패하거나 `questions_custom.json`이 재기동 시 덮어써짐 → **Task 1, Task 6** `tests/questions.test.js` 및 `tests/snapshot_storage.test.js`에서 병합·영속성을 검증한다.
4. **외부 수집 메타데이터 XSS**: 커뮤니티 출처 URL(`javascript:alert(1)`)이나 캡션 내 `<script>` 삽입 시 Stored XSS 발생 → **Task 3** `tests/snapshot_ui_security.test.js`에서 `https?://` 스킴 화이트리스트 및 `textContent`/`escapeHtml` 렌더링을 검증한다.
5. **`ego-browser` 수집기 CAPTCHA 우회/세션 미종료**: 봇 차단/로그인 화면에서 무한 대기하거나 `TaskSpace`를 닫지 않아 탭 누적 → **Task 4** `tests/collector_pipeline.test.js`에서 게이트 감지 시 `handOff` 상태 반환 및 정규화·중복제거 계약을 검증한다.

---

## File Structure Map
- **Modify**: `server.js` — `MIME_TYPES` `.webp` 추가, `loadQuestions()` 시드+커스텀 병합, `GET /snapshots/*` 이중 경로 정적 서빙, `/api/questions/*` `has_image`/`origin_type` 필터, `GET /api/questions/sources`, `POST /api/admin/snapshots/upload`, `POST /api/admin/questions/import`.
- **Modify**: `public/js/app.js` — `CURRENT_APP_VERSION = "4.0.0"`, 순열 기반 `shuffleQuestionOptions(q)`, `renderMediaGallery()` 안전 DOM 이미지 렌더러, `#snapshotLightbox` 전체화면 확대 뷰어(`ESC`/`Alt+F`), 이미지 문항 필터 칩, 관리자 스냅샷 등록 모달 핸들러.
- **Modify**: `public/index.html` — 이미지 필터 칩(`전체 / 🖼️ 이미지·도면 포함만`), 문제/보기/정답/해설 스냅샷 컨테이너, `#snapshotLightbox` 오버레이, `#adminImportModal` 관리자 모달, `?v=4.0.0` 번들 버전 갱신.
- **Modify**: `public/css/style.css` — 스냅샷 이미지 카드/그리드, `#snapshotLightbox` (`100vw × 100vh` Zen 모드), `#adminImportModal` (`90dvh`, 스티키 푸터, `44px` 터치 타깃), 반응형 스타일.
- **Modify**: `public/sw.js` & `sw.js` & `version.json` & `manifest.json` — `v4.0.0` 캐시 및 `/snapshots/` 이미지 Network-First 캐싱.
- **Create**: `scripts/collectors/qnet_public_api.js` — 공공데이터포털/Q-Net 시험일정·출제기준 동기화기.
- **Create**: `scripts/collectors/ego_snapshot_collector.mjs` — `ego-browser` (Ego Lite) 기반 국내 커뮤니티·웹 CBT 문항 및 DOM 영역 스냅샷 수집기.
- **Create**: `scripts/collectors/pdf_snapshot_extractor.py` — `/Users/kotinet/Documents/comcbt_kt_files` 기출 PDF 도면/수식 크롭 및 WebP 변환기.
- **Create**: `scripts/merge_question_bank.js` — 수집 후보 JSON 검증·중복제거(SHA-256)·이미지 확인·`data/questions.json` 병합 도구.
- **Create**: `public/snapshots/.gitkeep` 및 초기 큐레이션 WebP 스냅샷 자산.
- **Modify**: `tests/questions.test.js`, `package.json`.
- **Create**: `tests/snapshot_storage.test.js`, `tests/snapshot_media_shuffle.test.js`, `tests/snapshot_ui_security.test.js`, `tests/collector_pipeline.test.js`.
- **Modify (배포·동기화 단계)**: `트러블슈팅.md`, `기술레포트.md`, `제작히스토리.md`, `README.md`, `graphify-out/`, `/Users/kotinet/Documents/danmin-apps/data/apps.seed.json`.

---

### Task 1: 백엔드 스냅샷 서빙 & 이중 문제은행 병합 계층 구축 (`server.js`)

**Files:**
- Modify: `server.js:1-30, 169-178, 728-742, 914-1000, 1690-1750`
- Create: `public/snapshots/.gitkeep`
- Test: `tests/snapshot_storage.test.js`

**Interfaces:**
- Consumes: `QUESTIONS_FILE` (`data/questions.json`), `DATA_DIR` (`/app/data` or `./data`), `atomicWriteJSON()`, `authenticate()`, `SECURITY_HEADERS`
- Produces:
  - `loadQuestions(): Array<Question>` (merges `QUESTIONS_FILE` + `CUSTOM_QUESTIONS_FILE`)
  - `resolveSnapshotPath(relPath: string): string | null` (checks `DATA_DIR/snapshots` then `PUBLIC_DIR/snapshots`)
  - `GET /snapshots/<relpath>` (serves `.webp/.png/.jpg/.jpeg` with `SECURITY_HEADERS` and traversal guard)
  - `GET /api/questions/sources` (`{ success, total, withImages, byOrigin }`)
  - `has_image=1` & `origin_type=<type>` filters on `/api/questions/practice` & `/api/questions/search`

- [ ] **Step 1: Write the failing test (`tests/snapshot_storage.test.js` — Part 1: serving & filtering)**

```js
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const http = require("http");
const { startServer } = require("../server");

async function runTests() {
  const port = 18091;
  const server = startServer(port);
  // 1) Serve WebP from public/snapshots with image/webp MIME
  // 2) Block path traversal /snapshots/../../server.js with 403
  // 3) Block non-image extension /snapshots/test.html with 403
  // 4) GET /api/questions/sources returns { success: true, total, withImages, byOrigin }
  // 5) GET /api/questions/practice?has_image=1 returns only has_image === true items
  server.close();
}
runTests();
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node tests/snapshot_storage.test.js`
Expected: FAIL (`404` for `/api/questions/sources` and `/snapshots/...`)

- [ ] **Step 3: Implement `loadQuestions()`, `resolveSnapshotPath()`, `GET /snapshots/*`, `GET /api/questions/sources`, and `has_image`/`origin_type` filters in `server.js`**

- `MIME_TYPES`에 `".webp": "image/webp"` 추가.
- `CUSTOM_QUESTIONS_FILE = path.join(DATA_DIR, "questions_custom.json")`, `CUSTOM_SNAPSHOTS_DIR = path.join(DATA_DIR, "snapshots")`, `PUBLIC_SNAPSHOTS_DIR = path.join(PUBLIC_DIR, "snapshots")` 정의.
- `loadQuestions()` 함수로 분리하여 `QUESTIONS_FILE` 로드 후 `CUSTOM_QUESTIONS_FILE`이 존재하면 `id` 기준으로 병합/갱신.
- `GET /snapshots/` 라우트에서 `decodeURIComponent` 후 `ALLOWED_IMAGE_EXTS`(`.webp`, `.png`, `.jpg`, `.jpeg`)와 `path.resolve` + `startsWith(base + path.sep)` 이중 검증 수행.

- [ ] **Step 4: Run test to verify it passes**

Run: `node tests/snapshot_storage.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add server.js public/snapshots/.gitkeep tests/snapshot_storage.test.js
git commit -m "feat(server): add dual snapshot serving, custom question merge, and image filters"
```

---

### Task 2: 관리자 전용 스냅샷 업로드 & 문항 임포트 API 구축 (`server.js`)

**Files:**
- Modify: `server.js:743-780, 1349-1370`
- Test: `tests/snapshot_storage.test.js` (extend with admin upload/import & security checks)

**Interfaces:**
- Consumes: `authenticate(req, db)`, `recordAccessLog()`, `loadQuestions()`, `CUSTOM_QUESTIONS_FILE`, `CUSTOM_SNAPSHOTS_DIR`
- Produces:
  - `detectImageFormat(buf: Buffer): "webp" | "png" | "jpeg" | null` (magic bytes check)
  - `POST /api/admin/snapshots/upload` (admin `단민러브` only, max 6MB JSON body, returns `{ success, url, filename, bytes }`)
  - `POST /api/admin/questions/import` (admin `단민러브` only, validates schema + `dedupe_hash`, persists to `CUSTOM_QUESTIONS_FILE`, refreshes `QUESTIONS`, returns `{ success, added, updated, total }`)

- [ ] **Step 1: Add failing tests to `tests/snapshot_storage.test.js` (Part 2: RBAC & magic-byte validation)**

```js
// 1) Unauthenticated or non-admin POST /api/admin/snapshots/upload -> 403
// 2) Admin uploading HTML/SVG bytes pretending to be .webp -> 400 ("유효한 이미지(WebP/PNG/JPEG)가 아닙니다.")
// 3) Admin uploading valid 1x1 WebP/PNG base64 -> 200 { success: true, url: "/snapshots/..." } and GET url returns 200
// 4) Admin POST /api/admin/questions/import with image question -> 200 and GET /api/questions/by-ids returns the imported question
// 5) Duplicate import with same dedupe_hash -> updates or skips cleanly without creating duplicate IDs
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node tests/snapshot_storage.test.js`
Expected: FAIL (`404` on `/api/admin/snapshots/upload`)

- [ ] **Step 3: Implement `detectImageFormat()`, `POST /api/admin/snapshots/upload`, and `POST /api/admin/questions/import` in `server.js`**

- `parseJSONBody(req, 6 * 1024 * 1024)`는 `/api/admin/snapshots/upload` 및 `/api/admin/questions/import`에만 제한 적용하고 나머지 API는 기존 1MB 한도(`MAX_JSON_BODY_BYTES`) 유지.
- `detectImageFormat(buf)`: RIFF+WEBP, PNG(`\x89PNG\r\n\x1a\n`), JPEG(`\xff\xd8\xff`) 매직바이트 검사.
- 임포트 전 문항 검증: `question`, `options(4)`, `answer(1~4)`, `subject_id(1~6)`, `source_meta.origin_type` 검증 및 `source_meta.source_url`은 `^https?://`만 허용.

- [ ] **Step 4: Run test to verify it passes**

Run: `node tests/snapshot_storage.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add server.js tests/snapshot_storage.test.js
git commit -m "feat(api): add admin-only snapshot upload and question import endpoints"
```

---

### Task 3: 프론트엔드 스냅샷 렌더링, 선택지 이미지 동기 셔플 & Zen 라이트박스 (`public/`)

**Files:**
- Modify: `public/js/app.js:64-80, 280-320, 1680-1765, 1950-2065, 2130-2200`
- Modify: `public/index.html:208-267, 346-410, 880-937`
- Modify: `public/css/style.css`
- Test: `tests/snapshot_media_shuffle.test.js`
- Test: `tests/snapshot_ui_security.test.js`

**Interfaces:**
- Consumes: Question `media` (`questionImages`, `optionImages`, `optionsSheetImage`, `answerImage`, `explanationImages`, `shuffleLocked`), `source_meta`, `escapeHtml()`
- Produces:
  - `shuffleQuestionOptions(q)` (index-permutation shuffle preserving `optionImages` alignment, respecting `media.shuffleLocked`)
  - `sanitizeExternalUrl(url: string): string` (allows only `https://`, `http://`, or `/snapshots/`)
  - `renderMediaGallery(containerEl, images, options)` (safe DOM image nodes with click-to-lightbox & lazy loading)
  - `openSnapshotLightbox(images, startIndex)` / `closeSnapshotLightbox()` (`100vw × 100vh` Zen modal, `ESC`, `Alt+F`, zoom toggle)

- [ ] **Step 1: Write failing tests (`tests/snapshot_media_shuffle.test.js` and `tests/snapshot_ui_security.test.js`)**

```js
// tests/snapshot_media_shuffle.test.js
// 1) Question with 4 options + 4 optionImages: after shuffleQuestionOptions(q),
//    the option at q.answer - 1 MUST still pair with the original correct optionImage URL, even if option texts are identical placeholders!
// 2) Question with media.shuffleLocked === true and optionsSheetImage: options and answer remain unchanged.

// tests/snapshot_ui_security.test.js
// 1) sanitizeExternalUrl("javascript:alert(1)") === ""
// 2) sanitizeExternalUrl("/snapshots/cbt/q1.webp") === "/snapshots/cbt/q1.webp"
// 3) Static analysis: app.js never injects media.alt / media.caption / source_meta via unescaped innerHTML
// 4) index.html contains #snapshotLightbox, #btnExitLightbox, #filterHasImageBtn, and ?v=4.0.0
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node tests/snapshot_media_shuffle.test.js && node tests/snapshot_ui_security.test.js`
Expected: FAIL

- [ ] **Step 3: Implement permutation-based `shuffleQuestionOptions`, `sanitizeExternalUrl`, `renderMediaGallery`, `#snapshotLightbox`, image filter toggle, and `#adminImportModal` in `public/js/app.js`, `public/index.html`, and `public/css/style.css`**

- **트러블슈팅 사례 4·5·6 준수**:
  - `switchMode` 호출 시 기존 `{ skipLoad, skipModal }` 패턴 유지.
  - 검색 입력 `e.isComposing || e.keyCode === 229` 가드 유지.
  - `#snapshotLightbox` 및 `#adminImportModal`에 `max-height: 90dvh`, `safe-area-inset-bottom`, 스티키 닫기/저장 버튼, `44px × 44px` 이상 터치 타깃 적용(지침 제17조·제19조).
  - `#snapshotLightbox`는 `body.zen-fullscreen` 및 `100vw × 100vh` 전체화면 확대, 우측 상단 플로팅 닫기(`⤢ 닫기 (ESC)`), 키보드 `ESC`/`←`/`→`/`Alt+F` 지원.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node tests/snapshot_media_shuffle.test.js && node tests/snapshot_ui_security.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add public/js/app.js public/index.html public/css/style.css tests/snapshot_media_shuffle.test.js tests/snapshot_ui_security.test.js
git commit -m "feat(ui): render question/option/answer/explanation snapshots with synchronized shuffle and zen lightbox"
```

---

### Task 4: `ego-browser` 커뮤니티·웹 CBT 스냅샷 수집기 + 공공 API + PDF 크롭 파이프라인 구축 (`scripts/collectors/`)

**Files:**
- Create: `scripts/collectors/qnet_public_api.js`
- Create: `scripts/collectors/ego_snapshot_collector.mjs`
- Create: `scripts/collectors/pdf_snapshot_extractor.py`
- Create: `scripts/merge_question_bank.js`
- Test: `tests/collector_pipeline.test.js`

**Interfaces:**
- Consumes: `ego-browser` CLI (`ego-browser nodejs`), `QNET_SERVICE_KEY` env var (optional), `/Users/kotinet/Documents/comcbt_kt_files` PDF archive
- Produces:
  - `normalizeCollectedCandidate(raw)` (normalizes stem, 4 options, 1-based answer, 3-section explanation `【공식 출처】`/`【상세 풀이】`/`【오답 분석】`, `dedupe_hash`, `source_meta`, `media`)
  - `mergeCandidatesIntoBank(existingQuestions, candidates, snapshotsBaseDir)` (validates image existence, deduplicates, assigns sequential IDs `>= 301`)
  - CLI commands:
    - `node scripts/collectors/qnet_public_api.js`
    - `ego-browser nodejs` (driven by `scripts/collectors/ego_snapshot_collector.mjs` config/target URL)
    - `python3 scripts/collectors/pdf_snapshot_extractor.py --input-dir /Users/kotinet/Documents/comcbt_kt_files --out-dir data/staging`
    - `node scripts/merge_question_bank.js --input data/staging/candidates.json`

- [ ] **Step 1: Write failing test (`tests/collector_pipeline.test.js`)**

```js
// 1) normalizeCollectedCandidate() rejects foreign-standard items if flagged non-Korean or missing required fields
// 2) normalizeCollectedCandidate() generates deterministic sha256 dedupe_hash ignoring whitespace differences
// 3) mergeCandidatesIntoBank() skips duplicates against existing 300 questions and rejects candidates referencing missing snapshot files
// 4) Static verification of ego_snapshot_collector.mjs: uses taskSpace(), checks CAPTCHA/login gate -> calls task.handOff(), and does not use forbidden Playwright methods (locator, getByRole, route, expect)
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node tests/collector_pipeline.test.js`
Expected: FAIL (`Cannot find module '../scripts/merge_question_bank'`)

- [ ] **Step 3: Implement `scripts/collectors/qnet_public_api.js`, `scripts/collectors/ego_snapshot_collector.mjs`, `scripts/collectors/pdf_snapshot_extractor.py`, and `scripts/merge_question_bank.js`**

- `ego_snapshot_collector.mjs`는 지침 제21조(`ego-browser skill` v2.2.1 규격)를 엄격히 준수:
  - `taskSpace("haruelec-collector")` 격리 실행.
  - 로그인/CAPTCHA/보안문자 감지 시 우회하지 않고 즉시 `await task.handOff()` 후 사용자 개입 요청.
  - DOM 내 문제 본문/보기/정답/해설 영역에 `<img>`, `<svg>`, `<canvas>`, `<table>` 또는 수식 이미지가 포함되면 `getBoundingClientRect()` 좌표를 계산해 `page.cdp("Page.captureScreenshot", { format: "webp", clip })`로 정밀 스냅샷을 캡처해 저장.
  - 종료 시 별도 호출에서 `await task.finish({ keep: [] })` 실행.
- `pdf_snapshot_extractor.py`는 `/Users/kotinet/Documents/comcbt_kt_files/`의 PDF(학생용/교사용)에서 회차별 문항·그림·정답을 추출하고 그림 포함 문항을 WebP 스냅샷(`public/snapshots/cbt_pdf/...webp`)으로 크롭 저장.

- [ ] **Step 4: Run test to verify it passes**

Run: `node tests/collector_pipeline.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add scripts/collectors/ scripts/merge_question_bank.js tests/collector_pipeline.test.js
git commit -m "feat(collectors): add ego-browser snapshot collector, Q-Net API sync, PDF extractor, and bank merger"
```

---

### Task 5: 실제 국내 전기기사 이미지·스냅샷 문항 수집 & `data/questions.json` 1차 확장 실행

**Files:**
- Create: `public/snapshots/<batch>/*.webp`
- Modify: `data/questions.json`
- Modify: `tests/questions.test.js`

**Interfaces:**
- Consumes: `scripts/collectors/*`, `scripts/merge_question_bank.js`
- Produces: 스냅샷 이미지가 포함된 신규 국내 전기기사 문제(회로도, 벡터도, 시퀀스, 계통도, 실기 도면 단답 등 최소 30제 이상)가 병합된 `data/questions.json` 및 검증된 `tests/questions.test.js`

- [ ] **Step 1: Update `tests/questions.test.js` to validate v4.0 schema (`>= 300` count, `media` URL file existence, `source_meta` validation)**

Run: `node tests/questions.test.js`
Expected: PASS on baseline 300 questions (with new schema validator ready)

- [ ] **Step 2: Run local PDF snapshot extractor + `ego-browser` collector on target domestic electrical exam sources**

- 1차 배치: 보유 중인 `/Users/kotinet/Documents/comcbt_kt_files` 기출 PDF 및 `ego-browser`를 통한 공개 국내 전기기사 문제은행/커뮤니티 해설에서 회로도·도면·표가 포함된 문항을 수집하고 WebP로 최적화(장당 < 150KB).
- `ego-browser` 실행 시 로그인/CAPTCHA가 뜨는 소스는 즉시 `handOff()`로 사용자 확인을 받거나 공개 소스만 수집.
- 마지막에 `await task.finish({ keep: [] })`로 `TaskSpace` 정리 확인.

- [ ] **Step 3: Merge & validate via `node scripts/merge_question_bank.js` and `node tests/questions.test.js`**

Run: `node scripts/merge_question_bank.js --input data/staging/candidates.json && node tests/questions.test.js`
Expected: PASS (`All 3XX+ questions passed verification!`, every referenced `/snapshots/...` file exists on disk)

- [ ] **Step 4: Commit**

```bash
git add data/questions.json public/snapshots/ tests/questions.test.js
git commit -m "data(questions): add snapshot-backed domestic electrical engineer questions"
```

---

### Task 6: PWA `v4.0.0` 버전 롤오버, 전체 테스트 스위트 통합, DS1019+ 배포 & 문서·포털 동기화

**Files:**
- Modify: `version.json`, `manifest.json`, `public/manifest.json`, `sw.js`, `public/sw.js`, `package.json`
- Modify: `public/index.html` (`?v=4.0.0`, `meta[name="app-version"]`), `public/js/app.js` (`CURRENT_APP_VERSION = "4.0.0"`)
- Modify: `트러블슈팅.md`, `기술레포트.md`, `제작히스토리.md`, `README.md`
- Modify: `/Users/kotinet/Documents/danmin-apps/data/apps.seed.json`

**Interfaces:**
- Consumes: All previous tasks + `AGENTS.md` Rules 1, 2, 3, 11, 15, 16, 18, 20, 21
- Produces: Live deployed `HaruElec v4.0.0` at `https://elec.danminlove.com` + updated `danmin-apps` card + updated AST knowledge graph

- [ ] **Step 1: Bump PWA & version metadata to `4.0.0` (`version.json`, `sw.js`, `public/sw.js`, `public/index.html`, `public/js/app.js`) and add `/snapshots/` caching rule in `sw.js`**

- [ ] **Step 2: Register all new test files in `package.json` `scripts.test` and run full verification**

Run: `cd /Users/kotinet/Documents/HaruElec && npm test`
Expected: 100% PASS (syntax checks + all 22 test suites)

- [ ] **Step 3: Run `modern-web-guidance` check & update `graphify update .`**

Run: `cd /Users/kotinet/Documents/HaruElec && npx -y modern-web-guidance@latest legacy-scan public --json && graphify update .`
Expected: `0` legacy findings, graph updated cleanly.

- [ ] **Step 4: Update `트러블슈팅.md`, `기술레포트.md`, `제작히스토리.md`, `README.md` and push to GitHub `origin main`**

```bash
git pull --rebase origin main
git add -A
git commit -m "feat(v4.0.0): domestic electrical question bank with ego-browser snapshot engine"
git push origin main
```

- [ ] **Step 5: Restart DS1019+ Portainer `haruelec` container, verify SSL & live APIs (`curl -v` without `-k`), run `ego-browser` live QA on `https://elec.danminlove.com`, and sync `danmin-apps` (`apps.seed.json` + live `PUT /api/apps/haruelec` + `GET /api/status?force=1`)**

Run: `curl -v https://elec.danminlove.com/api/health && curl -s https://elec.danminlove.com/api/questions/sources`
Expected: `SSL certificate verify ok` + HTTP 200 + `withImages > 0`

---

## Self-Review Checklist (Writing-Plans Compliance)
- **Spec Coverage**: 설계서의 모든 요구사항(국내 전용, 해외 제외, `ego-browser` + 공공 API + PDF 스냅샷, 문제/보기/정답/해설 4영역 이미지, 순열 셔플 동기화, Zen 라이트박스, `단민러브` RBAC 업로드, PWA v4.0.0, DS1019+ 배포 & 포털 동기화)이 Task 1~6에 1:1 매핑됨.
- **Type & Interface Consistency**: `CUSTOM_QUESTIONS_FILE`, `resolveSnapshotPath`, `shuffleQuestionOptions`, `renderMediaGallery`, `openSnapshotLightbox`, `normalizeCollectedCandidate`, `mergeCandidatesIntoBank` 명칭이 전 태스크에서 일관됨.
- **Review Focus Coverage**: 5대 실패 모드 모두 `tests/snapshot_storage.test.js`, `tests/snapshot_media_shuffle.test.js`, `tests/snapshot_ui_security.test.js`, `tests/collector_pipeline.test.js`, `tests/questions.test.js`에 개별 검증이 핀고정됨.
