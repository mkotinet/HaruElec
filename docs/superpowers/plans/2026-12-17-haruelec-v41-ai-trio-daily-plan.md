# HaruElec v4.1 × `danmin-ai-hub` 03:00 KST 3비서(뮤즈·피클·버드) 전기기사 5제 자동 출제·이식 구현 계획서

> **For agentic workers (Neon Execution Ready):** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 매일 오전 `03:00 KST`에 `danmin-ai-hub`가 갤럭시 노트9(DroidPod)의 뮤즈·피클·버드 3비서로부터 전기기사 필기 5과목 기출 스타일 5문제(분담 출제, 안 B)와 뮤즈 스타일 힌트·3단 해설을 수확·정규화하여 `HaruElec`에 자동 이식하고, `HaruElec`에서 무료 인라인 힌트 토글이 포함된 `[🤖 AI 신작 5제]` 모드로 출제한다.

**Architecture:** DS1019+의 `danmin-ai-hub`(Rust `:8100`)에 일별 과목 순환(`2+2+1=5문제`), `DroidPodClient::ask_multi_interleaved` 실비서 호출, 2단계 파서(태그 정규식 + LLM 스키마 복구 + 힌트 스포일러 제거), 03:00 KST 멱등 스케줄러 및 `/elec_quiz` 수동 트리거를 구축한다. `HaruElec`(Zero-Dependency Node.js `:8091`)에는 상수 시간 `X-Internal-Token` 인증 기반 `POST /api/internal/ai-daily/import`와 `GET /api/questions/ai-daily`, 그리고 아이템 차감 없는 뮤즈 스타일 인라인 힌트 토글 UI(`#museHintWrap`)를 탑재한다.

**Tech Stack:** Rust (`tokio`, `axum`, `rusqlite`, `reqwest`, `chrono-tz`, DroidPod MCP), Node.js 20+ (Zero-Dependency `http`/`fs`/`crypto`), Vanilla JS / HTML5 / CSS3 (KaTeX + PWA v4.1.0), Synology DS1019+ Portainer.

**Spec:** [2026-12-17-haruelec-v41-ai-trio-daily-design.md](file:///Users/kotinet/Documents/HaruElec/docs/superpowers/specs/2026-12-17-haruelec-v41-ai-trio-daily-design.md)

---

## Global Constraints
- **양대 레포 절대 경로**:
  - `HaruElec`: `/Users/kotinet/Documents/HaruElec` (DS1019+ 포트 `8091:80`, Stack `#13`)
  - `danmin-ai-hub`: `/Users/kotinet/Documents/danmin-ai-hub` (DS1019+ 포트 `8100:8100`, Stack `#118`)
- **Zero-Dependency & 시크릿 보호**: `HaruElec`에 외부 npm 패키지를 추가하지 않는다. `HARUELEC_INTERNAL_TOKEN`은 환경변수로만 주입하고 `danmin-ai-hub`의 `Config::Debug` 및 `redact_secrets` 목록에 필수로 마스킹한다(소스/로그 평문 노출 금지).
- **KST 시간대 일원화**: `03:00 KST` 트리거, 과목 순환 시드, 일일 세트 키(`YYYY-MM-DD`), 감사 로그는 모두 `Asia/Seoul` KST 기준으로 처리한다(UTC `toISOString().split('T')[0]` 금지).
- **뮤즈 스타일 무료 힌트 & 스포일러 차단**: 3비서 모두 문제마다 힌트를 생성하되 정답 번호 직접 언급(`정답은 N번`, `③이 정답` 등)은 서버 게이트에서 자동 정제하며, `HaruElec`에서 AI 문항은 유료 `🔍 공식 계측기` 아이템을 절대 차감하지 않는다.
- **DS1019+ 인프라 제약 준수**: `docker-compose.yml`에 `cpus:` 지시자를 넣지 않으며(`mem_limit` + `cpu_shares`만 유지), DS1019+ Rust 원격 이미지 빌드는 NPM 타임아웃 회피를 위해 Portainer 직통 엔드포인트(`:9000`)를 사용한다.
- **봇 충돌 방지**: 이식 완료 알림 및 `/elec_quiz` 수동 명령은 `@danmin_ai_hub_bot`으로만 처리하며 `@danmin_dl_bot` Polling과 간섭하지 않는다.

## Review Focus
1. **힌트 내 정답 스포일러 노출**: AI 비서가 `[힌트]: 정답은 3번 공식을 쓰면 됩니다`처럼 정답 번호를 적어 보낼 경우 학습 효과가 파괴됨 → **Task 3** `haruelec_quiz::tests::strips_answer_spoiler_from_hint`에서 스포일러 정제를 검증한다.
2. **모바일 채팅 마크다운·수식 변형으로 인한 파싱 누락**: 비서가 `[문제]:` 대신 `**1. [문제]**` 또는 LaTeX `\frac{1}{2}` 백슬래시를 포함해 답변할 때 Raw JSON 파서가 깨짐 → **Task 3** `haruelec_quiz::tests::parses_tagged_and_markdown_variants_preserving_latex` 및 LLM 복구 폴백 테스트로 고정한다.
3. **03:00 KST 중복 실행 및 야간 단말 오프라인 결번**: 03시 정각 60초 동안 틱이 2번 돌거나 컨테이너 재시작 시 중복 이식되거나, 노트9 잠금/방전 시 5문제가 비어버림 → **Task 4** `haruelec_quiz::tests::scheduler_is_idempotent_per_kst_day_and_falls_back_when_phone_unavailable`로 검증한다.
4. **AI 모드에서 유료 힌트 아이템 차감 및 동일 세트 점수 무한 파밍**: `ai_daily` 문항에서 상단 `🔍 공식 계측기` 클릭 시 아이템이 줄어들거나, 같은 5문제를 반복 완료해 리더보드 점수를 무한 획득함 → **Task 2** `tests/ai_daily_ui.test.js`에서 아이템 미차감 및 1일 1회 보상 가드를 검증한다.
5. **제4과목 `sub_subject` 누락 및 이어하기(`#btnResumeQuiz`) 모드 이탈**: 4과목 AI 문항이 `"회로이론"`/`"제어공학"` 외 값으로 저장되거나 멀티태스킹 복귀 시 일반 10문제 모드로 덮어써짐 → **Task 1** `tests/ai_daily_api.test.js` 및 **Task 2** `tests/ai_daily_ui.test.js`에서 검증한다.

---

## File Structure Map

### Repo A: `/Users/kotinet/Documents/HaruElec`
- **Modify**: `.gitignore` — `data/ai_daily_sets.json` 추가.
- **Modify**: `server.js` — `HARUELEC_INTERNAL_TOKEN`, `AI_DAILY_SETS_FILE`, `ALLOWED_ORIGIN_TYPES` (`ai_muse`, `ai_pickle`, `ai_bird`), `verifyInternalToken(req)`, `POST /api/internal/ai-daily/import`, `GET /api/questions/ai-daily`.
- **Modify**: `public/index.html` — `[🤖 AI 신작 5제]` 모드 탭(`data-mode="ai_daily"`), `#aiDailyFilterBar`(날짜·비서 필터 칩·03:00 안내), 문제 카드 내 `#museHintWrap`(`#btnToggleMuseHint`, `#museHintBody`), `?v=4.1.0` 갱신.
- **Modify**: `public/js/app.js` — `CURRENT_APP_VERSION = "4.1.0"`, `ORIGIN_LABELS` 3비서 확장, `loadAiDailyQuestions()`, 무료 인라인 힌트 토글(`toggleMuseFreeHint`), `useItemHint()` 무료 문항 차감 방지 가드, `finishQuiz()` `ai_daily` 1일 1회 포인트 지급·출석 처리, 세션 복원(`saveActiveQuizSession`/`restoreActiveQuizSession`/`switchMode`).
- **Modify**: `public/css/style.css` — `.ai-daily-filter-bar`, `.muse-hint-wrap`, `.muse-hint-toggle-btn`(44px 터치 타깃), 비서별 컬러 배지(`.origin-ai-muse`, `.origin-ai-pickle`, `.origin-ai-bird`).
- **Modify**: `docker-compose.yml`, `version.json`, `sw.js`, `public/sw.js`, `package.json`, `트러블슈팅.md`, `기술레포트.md`, `제작히스토리.md`, `README.md`.
- **Create**: `tests/ai_daily_api.test.js`, `tests/ai_daily_ui.test.js`.

### Repo B: `/Users/kotinet/Documents/danmin-ai-hub`
- **Create**: `src/haruelec_quiz.rs` — 3비서 과목 순환 배정기(`assign_daily_subjects`), 뮤즈 스타일 출제 프롬프트 빌더, 1차 태그 파서 + 2차 LLM JSON 복구기 + 스포일러/KEC 품질 게이트, `HaruElec` 내부 API 클라이언트, 03:00 KST 백그라운드 스케줄러 루프 및 단위 테스트.
- **Modify**: `src/config.rs` — `haruelec_url` (`http://192.168.0.44:8091`), `haruelec_internal_token` (`Debug` 마스킹 필수), `haruelec_quiz_enabled` (`bool`, 기본 `true`), `haruelec_quiz_hour_kst` (`u8`, 기본 `3`), `haruelec_daily_quota_mode` (`split_5` | `each_5`), `haruelec_llm_fallback` (`bool`, 기본 `true`).
- **Modify**: `src/lib.rs` & `src/state.rs` & `src/main.rs` — `pub mod haruelec_quiz;` 등록, `AppState` 또는 스케줄러 태스크 스폰(60초 주기 KST 03:00 체크).
- **Modify**: `src/telegram.rs` & `src/guide.rs` & `web/guide.html` — 소유자 전용 `/elec_quiz` (상태 조회) 및 `/elec_quiz now` (즉시 출제·이식 실행 + 결과 카드) 명령 추가, 시크릿 마스킹 목록에 `haruelec_internal_token` 추가.
- **Modify**: `.env.example`, `docker-compose.yml`, `트러블슈팅.md`, `기술레포트.md`, `제작히스토리.md`.

---

### Task 1: `HaruElec` 백엔드 AI 일일 5제 내부 이식 및 조회 API 구축 (`HaruElec/server.js`)

**Files:**
- Modify: `/Users/kotinet/Documents/HaruElec/.gitignore`
- Modify: `/Users/kotinet/Documents/HaruElec/server.js`
- Modify: `/Users/kotinet/Documents/HaruElec/docker-compose.yml`
- Create: `/Users/kotinet/Documents/HaruElec/tests/ai_daily_api.test.js`

**Interfaces:**
- Consumes: `process.env.HARUELEC_INTERNAL_TOKEN`, `CUSTOM_QUESTIONS_FILE`, `loadQuestions()`, `atomicWriteJSON()`, `recordAccessLog()`
- Produces:
  - `verifyInternalToken(req): { ok: boolean, status: 200 | 403 | 503 }` (`crypto.timingSafeEqual` 비교)
  - `POST /api/internal/ai-daily/import` (`X-Internal-Token` 필수) → `{ success: true, date, mode, added, updated, questionIds: number[], totalBank: number }`
  - `GET /api/questions/ai-daily?date=YYYY-MM-DD&assistant=all|muse|pickle|bird` → `{ success: true, requestedDate, setDate, isLatestFallback: boolean, scheduledHourKst: 3, assistantsSummary, total: number, questions: Question[] }`

- [ ] **Step 1: Write the failing test (`/Users/kotinet/Documents/HaruElec/tests/ai_daily_api.test.js`)**

```js
// Verify:
// 1) POST /api/internal/ai-daily/import without X-Internal-Token -> 403 (or 503 when token unset)
// 2) POST /api/internal/ai-daily/import with valid X-Internal-Token & 5 trio questions (ai_muse x2, ai_pickle x2, ai_bird x1, including subject_id=4) -> 200, sets free_hint=true, normalizes Subject 4 sub_subject to "회로이론" or "제어공학"
// 3) Re-importing same date + same question stems is idempotent (updates in-place without duplicating IDs)
// 4) GET /api/questions/ai-daily?date=2026-12-17 returns the 5 questions; ?assistant=muse filters to 2 Muse questions
// 5) GET /api/questions/ai-daily?date=2099-01-01 falls back to latest available set with isLatestFallback === true
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/kotinet/Documents/HaruElec && HARUELEC_INTERNAL_TOKEN=test_internal_secret_token_32bytes node tests/ai_daily_api.test.js`
Expected: FAIL (`404` on `/api/internal/ai-daily/import`)

- [ ] **Step 3: Implement `verifyInternalToken`, `POST /api/internal/ai-daily/import`, and `GET /api/questions/ai-daily` in `HaruElec/server.js`**

- `ALLOWED_ORIGIN_TYPES`에 `"ai_muse"`, `"ai_pickle"`, `"ai_bird"` 추가.
- `AI_DAILY_SETS_FILE = path.join(DATA_DIR, "ai_daily_sets.json")`에 날짜별 세트 메타데이터(`{ sets: { "YYYY-MM-DD": { date, batchId, mode, updatedAtKst, questionIds, assistantsSummary } } }`, 최근 90일 유지) 원자적 저장.
- `docker-compose.yml`에 `- HARUELEC_INTERNAL_TOKEN=${HARUELEC_INTERNAL_TOKEN:-}` 환경변수 전달 추가 및 `.gitignore`에 `data/ai_daily_sets.json` 추가.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/kotinet/Documents/HaruElec && HARUELEC_INTERNAL_TOKEN=test_internal_secret_token_32bytes node tests/ai_daily_api.test.js && npm test`
Expected: PASS

- [ ] **Step 5: Commit (`HaruElec`)**

```bash
cd /Users/kotinet/Documents/HaruElec
git add .gitignore docker-compose.yml server.js tests/ai_daily_api.test.js
git commit -m "feat(api): add internal AI daily import and trio quiz query endpoints"
```

---

### Task 2: `HaruElec` 프론트엔드 `[🤖 AI 신작 5제]` 탭 & 뮤즈 스타일 무료 인라인 힌트 UI 구현 (`HaruElec/public/`)

**Files:**
- Modify: `/Users/kotinet/Documents/HaruElec/public/index.html`
- Modify: `/Users/kotinet/Documents/HaruElec/public/js/app.js`
- Modify: `/Users/kotinet/Documents/HaruElec/public/css/style.css`
- Modify: `/Users/kotinet/Documents/HaruElec/version.json`, `sw.js`, `public/sw.js`, `package.json`
- Create: `/Users/kotinet/Documents/HaruElec/tests/ai_daily_ui.test.js`

**Interfaces:**
- Consumes: `GET /api/questions/ai-daily`, `q.hint`, `q.free_hint`, `q.ai_meta`, `q.source_meta.origin_type`
- Produces:
  - `isFreeHintQuestion(q, currentMode): boolean` (`Boolean(q && (q.free_hint === true || currentMode === "ai_daily" || (q.source_meta && /^ai_/.test(q.source_meta.origin_type))))`)
  - `loadAiDailyQuestions(assistantFilter = state.selectedAiAssistant)`
  - `toggleMuseFreeHint()` (renders `#museHintWrap` / `#museHintBody` via `textContent` + `renderMath`, zero deduction on `state.items.hint`)
  - `claimAiDailyCompletionReward(targetState, setDate, score, multiplier): { rewarded: boolean, earnedPoints: number }` (1일 1세트당 1회만 포인트 적립)

- [ ] **Step 1: Write the failing test (`/Users/kotinet/Documents/HaruElec/tests/ai_daily_ui.test.js`)**

```js
// Verify:
// 1) isFreeHintQuestion() returns true for ai_muse / ai_pickle / ai_bird / free_hint:true and false for legacy curated questions in daily mode
// 2) Calling useItemHintLogic or free hint toggle on an AI question does NOT decrement state.items.hint
// 3) claimAiDailyCompletionReward() awards points on first completion of setDate "2026-12-17", and returns { rewarded: false, earnedPoints: 0 } on repeat completion of the same setDate
// 4) saveActiveQuizSession() & restoreActiveQuizSession() preserve mode="ai_daily", selectedAiAssistant="muse", and aiDailySetDate
// 5) index.html contains data-mode="ai_daily", #aiDailyFilterBar, #museHintWrap, #btnToggleMuseHint, and v=4.1.0 assets
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/kotinet/Documents/HaruElec && node tests/ai_daily_ui.test.js`
Expected: FAIL (`isFreeHintQuestion is not a function`)

- [ ] **Step 3: Implement `[🤖 AI 신작 5제]` UI, `#museHintWrap` free toggle, `useItemHint` protection, and `v4.1.0` bump**

- `ORIGIN_LABELS`에 `ai_muse: "📘 뮤즈 출제"`, `ai_pickle: "📙 피클 출제"`, `ai_bird: "🦜 버드 출제"` 추가.
- `renderQuestion()`에서 `isFreeHintQuestion(q, state.mode)`가 참이면 `#museHintWrap`을 표시하고 비서명에 맞춰 버튼 라벨(`💡 뮤즈의 힌트 보기` / `💡 피클의 힌트 보기` / `💡 버드의 힌트 보기`)을 설정하며, 문제 전환 시 접힘 상태로 초기화.
- `useItemHint()` 초입에 `if (isFreeHintQuestion(q, state.mode))` 가드를 두어 아이템을 차감하지 않고 `toggleMuseFreeHint(true)`를 호출.
- `switchMode("ai_daily")`, `#restartDailyBtn`(`state.mode === "ai_daily"` 분기), `finishQuiz()`(`state.mode === "ai_daily"` 타이틀 및 `claimAiDailyCompletionReward` 적용) 연결.
- `version.json`, `package.json`(`scripts.test`에 신규 테스트 2종 등록), `public/index.html`, `sw.js`, `public/sw.js` 버전을 `4.1.0`으로 일괄 갱신.

- [ ] **Step 4: Run full `HaruElec` test suite & legacy scan**

Run: `cd /Users/kotinet/Documents/HaruElec && npm test && npx -y modern-web-guidance@latest legacy-scan public --json`
Expected: All 24 test suites PASS, `totalFindings: 0`

- [ ] **Step 5: Commit (`HaruElec`)**

```bash
cd /Users/kotinet/Documents/HaruElec
git add public/ version.json sw.js package.json tests/ai_daily_ui.test.js
git commit -m "feat(ui): add AI Trio 5-quiz mode and zero-cost Muse-style inline hint toggle (v4.1.0)"
```

---

### Task 3: `danmin-ai-hub` 3비서 과목 순환기 · 뮤즈형 프롬프트 · 2단계 파서 & 스포일러 게이트 구축 (`danmin-ai-hub/src/haruelec_quiz.rs`)

**Files:**
- Create: `/Users/kotinet/Documents/danmin-ai-hub/src/haruelec_quiz.rs`
- Modify: `/Users/kotinet/Documents/danmin-ai-hub/src/config.rs`
- Modify: `/Users/kotinet/Documents/danmin-ai-hub/src/lib.rs`
- Modify: `/Users/kotinet/Documents/danmin-ai-hub/.env.example`, `docker-compose.yml`

**Interfaces:**
- Consumes: `RealAssistantKind` (`Muse`, `Pickle`, `Bird`), `LlmProvider`, `Config`
- Produces:
  - `QuotaMode` (`Split5` default | `Each5`)
  - `assign_daily_subjects(kst_date: NaiveDate, mode: QuotaMode) -> Vec<(RealAssistantKind, Vec<u8>)>`
  - `build_assistant_quiz_prompt(kst_date_str: &str, kind: RealAssistantKind, subjects: &[u8], sub4_focus: &str) -> String`
  - `parse_and_validate_quiz_reply(raw: &str, kind: RealAssistantKind, expected_subjects: &[u8], kst_date_str: &str) -> Vec<HaruElecImportQuestion>`
  - `sanitize_hint_spoilers(hint: &str, answer: u8) -> String`
  - `repair_missing_via_llm(llm: &dyn LlmProvider, raw: &str, missing_subjects: &[u8], kind: RealAssistantKind, kst_date_str: &str) -> Result<Vec<HaruElecImportQuestion>, String>`

- [ ] **Step 1: Write failing unit tests in `src/haruelec_quiz.rs` and `src/config.rs`**

```rust
// Verify in haruelec_quiz::tests:
// 1) assign_daily_subjects rotates (2, 2, 1) across 3 consecutive dates so Muse, Pickle, Bird each cover all 5 subjects over 3 days
// 2) parses_tagged_and_markdown_variants_preserving_latex: parses ===문항시작=== blocks AND **문제**: markdown variants while keeping $\frac{V}{R}$ intact and stripping leading ①②③④ from options
// 3) strips_answer_spoiler_from_hint: removes "정답은 3번", "③번이 옳다" from hint and falls back to non-spoiler formula guidance if empty
// 4) subject_4_enforces_valid_sub_subject: maps Subject 4 sub_subject strictly to "회로이론" or "제어공학"
// 5) config::tests: HARUELEC_INTERNAL_TOKEN is masked as "[REDACTED]" in Config::Debug
```

- [ ] **Step 2: Run `cargo test` to verify RED**

Run: `cd /Users/kotinet/Documents/danmin-ai-hub && cargo test haruelec_quiz`
Expected: FAIL (unimplemented functions / assertions)

- [ ] **Step 3: Implement `Config` fields (with manual `Debug` redaction) and `src/haruelec_quiz.rs` parser/prompt/validator**

- `Config` 추가 환경변수:
  - `HARUELEC_URL` (기본 `http://192.168.0.44:8091`)
  - `HARUELEC_INTERNAL_TOKEN` (기본 `""`, `fmt::Debug`에서 `redact_field` 필수 적용)
  - `HARUELEC_QUIZ_ENABLED` (기본 `true`)
  - `HARUELEC_QUIZ_HOUR_KST` (기본 `3`, `0..=23`)
  - `HARUELEC_DAILY_QUOTA_MODE` (기본 `split_5`, 허용 `split_5` | `each_5`)
  - `HARUELEC_LLM_FALLBACK` (기본 `true`)
- `.env.example` 및 `docker-compose.yml`에 동일 환경변수 템플릿 반영(`cpus:` 미사용 유지).

- [ ] **Step 4: Run `cargo test` & `cargo clippy` to verify GREEN**

Run: `cd /Users/kotinet/Documents/danmin-ai-hub && cargo test haruelec_quiz && cargo test config::tests && cargo clippy --all-targets -- -D warnings`
Expected: PASS, 0 warnings

- [ ] **Step 5: Commit (`danmin-ai-hub`)**

```bash
cd /Users/kotinet/Documents/danmin-ai-hub
git add src/config.rs src/lib.rs src/haruelec_quiz.rs .env.example docker-compose.yml
git commit -m "feat(haruelec): add 3-assistant subject rotator, Muse-style prompt, and spoiler-safe parser"
```

---

### Task 4: `danmin-ai-hub` 03:00 KST 자동 스케줄러 · DroidPod 교차 수확 · `HaruElec` 푸시 & `/elec_quiz` 텔레그램 명령 연결

**Files:**
- Modify: `/Users/kotinet/Documents/danmin-ai-hub/src/haruelec_quiz.rs`
- Modify: `/Users/kotinet/Documents/danmin-ai-hub/src/main.rs`
- Modify: `/Users/kotinet/Documents/danmin-ai-hub/src/telegram.rs`
- Modify: `/Users/kotinet/Documents/danmin-ai-hub/src/guide.rs`, `web/guide.html`

**Interfaces:**
- Consumes: `AppState` (`droidpod`, `debate`/LLM, `db`, `config`), `TelegramBotClient`
- Produces:
  - `run_daily_haruelec_generation(state: &Arc<AppState>, bot: &Arc<TelegramBotClient>, force: bool) -> Result<HaruElecSyncReport, String>`
  - `should_trigger_scheduled_run(now_unix: i64, target_hour_kst: u8, state_record: Option<&DailyQuizRunState>) -> bool`
  - `spawn_haruelec_quiz_scheduler(state: Arc<AppState>, bot: Arc<TelegramBotClient>)` (60s interval in `main.rs`)
  - Telegram commands in `@danmin_ai_hub_bot`: `/elec_quiz` (최근 실행 상태 + `[⚡ 지금 3비서 5제 출제·이식]` 인라인 버튼) & `/elec_quiz now` (강제 즉시 실행)

- [ ] **Step 1: Write failing tests for scheduler idempotency, retry backoff, HTTP import client, and `/elec_quiz` command**

```rust
// Verify:
// 1) should_trigger_scheduled_run fires once at 03:00 KST, does NOT re-fire on 03:01 if succeeded today, retries after 15m (up to 2 retries) on transient failure
// 2) Skips execution when KillSwitchMode::All is active
// 3) Pushes X-Internal-Token header to mock HaruElec /api/internal/ai-daily/import and records KST system_state ("haruelec_daily_quiz_v1") + audit log with secret redaction
// 4) Non-owner Telegram user sending /elec_quiz is rejected; owner receives status / triggers run
```

- [ ] **Step 2: Run `cargo test` to verify RED**

Run: `cd /Users/kotinet/Documents/danmin-ai-hub && cargo test haruelec`
Expected: FAIL

- [ ] **Step 3: Implement `run_daily_haruelec_generation`, 03:00 KST background task, and `/elec_quiz` Telegram handler**

- `DroidPodClient::ask_multi_interleaved`를 호출해 뮤즈·피클·버드에 배정 과목 프롬프트를 병렬 발사·수확한다(`timeout_secs: Some(180)`).
- 수확된 응답을 Task 3 파서로 변환하고, 누락된 과목이 있으면 1) 응답 원문 LLM 복구(`repair_missing_via_llm`), 2) 여전히 부족하고 `config.haruelec_llm_fallback == true`이면 허브 내장 LLM(`debate`의 LLM provider)으로 누락 과목만 생성해 5문제를 채운다(`err.without_url()` + `redact_secrets` 준수).
- `HaruElec` `POST {haruelec_url}/api/internal/ai-daily/import` 호출 성공 시 `@danmin_ai_hub_bot`으로 과목·출제 비서·문항 ID 요약 카드를 발송한다.

- [ ] **Step 4: Run full Rust test suite & clippy**

Run: `cd /Users/kotinet/Documents/danmin-ai-hub && cargo test && cargo clippy --all-targets -- -D warnings`
Expected: 100% PASS, 0 warnings

- [ ] **Step 5: Commit (`danmin-ai-hub`)**

```bash
cd /Users/kotinet/Documents/danmin-ai-hub
git add src/ web/guide.html
git commit -m "feat(scheduler): wire 03:00 KST DroidPod trio quiz harvest, HaruElec push, and /elec_quiz command"
```

---

### Task 5: 문서 3종·지식 그래프 갱신, GitHub 동기화 및 DS1019+ 양방향 실서버 배포·E2E 검증

**Files:**
- Modify: `/Users/kotinet/Documents/HaruElec/트러블슈팅.md`, `기술레포트.md`, `제작히스토리.md`, `README.md`, `graphify-out/`
- Modify: `/Users/kotinet/Documents/danmin-ai-hub/트러블슈팅.md`, `기술레포트.md`, `제작히스토리.md`, `README.md`

**Interfaces:**
- Consumes: Task 1~4 완료 커밋, 공유 `HARUELEC_INTERNAL_TOKEN` (32바이트 난수 생성 후 양쪽 Portainer Stack `#13`, `#118` 환경변수에 동일 주입)
- Produces: DS1019+ 라이브 연동 완료된 `HaruElec v4.1.0` + `danmin-ai-hub` 03:00 KST 자동 출제 파이프라인

- [ ] **Step 1: Update documentation & run `graphify update .` in `HaruElec`**

Run: `cd /Users/kotinet/Documents/HaruElec && graphify update . && npm test`
Expected: Graph updated, all 24 test suites PASS.

- [ ] **Step 2: Commit & push both repositories (`git pull --rebase` first)**

```bash
cd /Users/kotinet/Documents/HaruElec && git pull --rebase origin main && git push origin main
cd /Users/kotinet/Documents/danmin-ai-hub && git pull --rebase origin main && git push origin main
```

- [ ] **Step 3: Deploy both stacks on Synology DS1019+ with shared `HARUELEC_INTERNAL_TOKEN`**

1. `openssl rand -hex 32`로 시크릿을 생성하여 DS1019+ Portainer(Endpoint `3`)의 `haruelec`(Stack `#13`)과 `danmin-ai-hub`(Stack `#118`) 환경변수 `HARUELEC_INTERNAL_TOKEN`에 동일 주입(소스 코드 커밋 절대 금지).
2. `danmin-ai-hub` 이미지는 NPM 3분 타임아웃 회피를 위해 Portainer 직통(`:9000`)으로 빌드 후 재기동하고, `haruelec` 컨테이너를 재기동한다.

- [ ] **Step 4: Live E2E Verification (`curl -v`, `/elec_quiz now`, `ego-browser`)**

1. `curl -v https://elec.danminlove.com/api/health` → `SSL certificate verify ok` & `"version":"4.1.0"`.
2. `@danmin_ai_hub_bot`에서 `/elec_quiz now` 실행(또는 내부 테스트 트리거) → 노트9 뮤즈·피클·버드 3비서 출제 → `HaruElec` 5문제 이식 완료 알림 확인.
3. `curl -s https://elec.danminlove.com/api/questions/ai-daily` → `total: 5`, 각 문항 `free_hint: true` 및 `ai_muse` / `ai_pickle` / `ai_bird` 출처 확인.
4. `ego-browser`로 `https://elec.danminlove.com` 접속 → `[🤖 AI 신작 5제]` 탭 클릭 → `[💡 뮤즈의 힌트 보기]` 클릭 시 찬스 아이템 차감 없이 힌트 표시·수식 렌더링 확인 후 `task.finish({ keep: [] })` 종료.
