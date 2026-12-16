# 하루전기 (HaruElec) v4.1 × `danmin-ai-hub` 뮤즈·피클·버드 03:00 KST 일일 5제 자동 출제·이식 설계서

- **작성일**: 2026-12-17 (KST)
- **대상 레포지토리 (듀얼 연동)**:
  1. **출제·수확·정규화 오케스트레이터 (Rust)**: `/Users/kotinet/Documents/danmin-ai-hub` (DS1019+ `:8100`, Stack `#118`, `@danmin_ai_hub_bot` + Galaxy Note 9 DroidPod 브릿지)
  2. **문제은행·출제 웹앱 (Node.js + PWA)**: `/Users/kotinet/Documents/HaruElec` (DS1019+ `:8091`, Stack `#13`, `https://elec.danminlove.com`)
- **선행 검토 완료**:
  - [HaruElec/트러블슈팅.md](file:///Users/kotinet/Documents/HaruElec/%ED%8A%B8%EB%9F%AC%EB%B8%94%EC%8A%88%ED%8C%85.md) (사례 1~7 전수 반영)
  - [danmin-ai-hub/트러블슈팅.md](file:///Users/kotinet/Documents/danmin-ai-hub/%ED%8A%B8%EB%9F%AC%EB%B8%94%EC%8A%88%ED%8C%85.md) (사례 1~16 전수 반영)
- **실행 주체**: 본 설계서 및 구현 플랜은 **Neon(네온)** 모델 세션에서 그대로 코드 구현·검증·배포할 수 있도록 모든 인터페이스와 경계 조건을 확정한다.

---

## 1. 목적 및 배경 (Intent & Why)
현재 `danmin-ai-hub`(`@danmin_ai_hub_bot`)는 갤럭시 노트9(DroidPod)에 설치된 **뮤즈(Meta Muse, `com.facebook.aura`) · 피클(Pickle, `com.pickle.client`) · 버드(Naver Bird, `com.naver.nep`)** 3개 AI 비서로부터 실기기 답변을 수확할 수 있다. 사용자는 그중 **문제와 함께 핵심 실마리(힌트)를 곁들여 주는 뮤즈의 전기기사 출제 방식**에 높은 만족도를 확인했다.

이에 따라 **매일 오전 03:00 KST**에 3개 AI 비서(뮤즈·피클·버드)가 역할을 분담(사용자 선택: **안 B — 3비서 분담 출제**)하여 **전기기사 필기 기출문제 스타일 5문제 + 뮤즈 스타일 힌트 + 3단 상세 해설**을 생성하고, 이를 `HaruElec`에 자동 이식하여 수험생이 매일 아침 새로운 AI 출제 5문제를 무료 인라인 힌트와 함께 풀 수 있도록 고도화한다.

---

## 2. 목표, 비목표 및 실패 기준 (Goals, Non-Goals, Anti-Goals)

### Goals
1. **매일 03:00 KST 3비서 분담 출제 자동화 (안 B)**:
   - 전기기사 필기 5과목(1.전기자기학, 2.전력공학, 3.전기기기, 4.회로이론·제어공학, 5.전기설비기술기준[KEC])을 매일 날짜 순환(`day_index % 3`)으로 **뮤즈·피클·버드가 `2과목 + 2과목 + 1과목 = 총 5문제`**씩 분담 출제한다. (3일 주기로 모든 비서가 전 과목을 고루 출제)
   - *확장성(에이전트 설계 반영)*: 환경변수 `HARUELEC_DAILY_QUOTA_MODE=split_5`(기본값, 합산 5문제) 외에 `each_5`(비서별 5문제 = 총 15문제, 2+3 분할 호출)도 설정 한 줄로 전환 가능하게 설계한다.
2. **전 비서 뮤즈 스타일 힌트 표준화 & 하루전기 무료 인라인 힌트 UI**:
   - 뮤즈·피클·버드 모두 **정답 번호를 직접 노출하지 않는 코칭형 힌트(`💡 힌트`)**를 문제와 함께 생성한다.
   - `HaruElec`에서 AI 출제 문항은 유료 아이템(`🔍 공식 계측기`)을 차감하지 않고, 문제 카드 내 **`[💡 뮤즈 스타일 힌트 보기]` 무료 토글 카드**로 즉시 열람할 수 있다.
3. **무결성 2단계 정규화 & 장애 격리**:
   - 노트9 실비서에게는 모바일 채팅 버블에서 깨지지 않는 구조화 텍스트 포맷으로 출제를 요청하고, 허브(`danmin-ai-hub`)가 1차 결정론적 파서 → 2차 LLM 스키마 보정기(`gemini-3.5-flash-lite`) → 서버 품질 게이트(4지선다·정답 1~4·힌트 스포일러 제거·4과목 `sub_subject` 분리·3단 해설)를 거쳐 JSON으로 정규화한다.
   - 특정 비서 앱 타임아웃이나 노트9 일시 오프라인 시에도 누락 과목 보충 폴백 및 백오프 재시도로 **매일 5문제 결번 0건**을 보장한다.
4. **보안 내부 이식 & 텔레그램 결과 리포트**:
   - `danmin-ai-hub` → `HaruElec` 내부 통신은 상수 시간 검증 `X-Internal-Token` 전용 엔드포인트(`POST /api/internal/ai-daily/import`)로 보호한다.
   - 이식 완료 후 `@danmin_ai_hub_bot`으로 출제 요약 카드 및 수동 즉시 실행 명령(`/elec_quiz_now`)을 제공한다(`@danmin_dl_bot` Polling 충돌 원천 배제).

### Non-Goals
- 실기 주관식/단답형 AI 자동 채점 추가는 본 범위에서 제외하고 **전기기사 필기 5과목 4지선다 객관식 기출 유형**에 집중한다.
- AI가 회로도 이미지를 직접 그리는 기능은 제외한다(텍스트 + KaTeX 수식 중심 출제; 기존 v4.0 스냅샷 문항과 공존).

### Anti-Goals (실패 기준)
- 힌트에 `"정답은 3번"`, `"③이 옳다"` 등 정답 직접 스포일러가 그대로 노출되는 현상.
- 모바일 채팅 앱에 Raw JSON 출력을 강요해 LaTeX 수식 백슬래시(`\frac`, `\sqrt`) 이스케이프 오류로 파싱이 실패하는 현상.
- `03:00 KST` 스케줄러가 컨테이너 재시작이나 시계 틱 중복으로 하루에 동일 세트를 2회 이상 중복 생성·알림 발송하는 현상.
- 제4과목 AI 문항의 `sub_subject`가 `"회로이론"` / `"제어공학"`이 아닌 값으로 들어가 단원 필터에서 누락되거나 `tests/questions.test.js` 규약을 깨는 현상.
- `[🤖 AI 신작 5제]` 탭에서 모바일 멀티태스킹 복귀(`⚡ 이어하기`) 시 일반 `오늘의 10문제`로 덮어써지는 현상(`HaruElec` 트러블슈팅 사례 2·4 재발).

---

## 3. 접근 방식 비교 및 채택 (Approaches)

| 비교 축 | 채택안: **`danmin-ai-hub` 내장 03:00 스케줄러 + 2단계 정규화 → `HaruElec` 내부 API 푸시** | 대안 1: **`HaruElec` (`server.js`)가 직접 DroidPod / Telegram 호출** | 대안 2: **외부 `n8n` 크론이 텔레그램 웹훅을 우회 트리거** |
|---|---|---|---|
| **아키텍처 정합성** | `danmin-ai-hub`(Rust)가 이미 보유한 `DroidPodClient`(`phone_lock` `Semaphore(1)`, Doze/오버레이 복구, `ask_multi_interleaved`), `LlmProvider`, `@danmin_ai_hub_bot`을 100% 재사용 | `HaruElec`(Zero-Dependency Node)에 DroidPod OAuth·온폰 ES5.1 스크립트를 중복 구현해야 하며 노트9 동시 제어 충돌 발생 | 텔레그램 봇 간 메시지 트리거가 불가능하고 상태 추적·재시도가 파편화됨 |
| **NAS 부하 (원칙 22·23)** | 추가 컨테이너 0개, 기존 `danmin-ai-hub`(RAM 192MB 상한 내) 60초 시계 틱 1개만 추가 | Node 서버 비대화 및 동시성 잠금 부재 | n8n 워크플로우 폴링 오버헤드 증가 |
| **결론** | **채택** (원칙 22 Rust 오케스트레이터 표준 및 단일 `Semaphore(1)` 단말 직렬화 완벽 준수) | 기각 | 기각 |

---

## 4. 상세 시스템 아키텍처 및 데이터 흐름

```mermaid
sequenceDiagram
    participant Cron as danmin-ai-hub<br/>03:00 KST Scheduler
    participant Note9 as Galaxy Note 9 (DroidPod)<br/>Muse · Pickle · Bird
    participant Norm as Rust Parser &<br/>Gemini Schema Normalizer
    participant Haru as HaruElec (:8091)<br/>/api/internal/ai-daily/import
    participant TG as @danmin_ai_hub_bot<br/>Telegram Report

    Cron->>Cron: Check KST 03:00 & SQLite idempotency (today != last_success)
    Cron->>Note9: ask_multi_interleaved (Muse 2과목, Pickle 2과목, Bird 1과목 순환)
    Note9-->>Cron: 3 raw structured replies (with Muse-style hints & explanations)
    Cron->>Norm: Stage 1 Regex Parse -> Stage 2 LLM Repair (if needed) -> Spoiler/KEC Gate
    alt Any assistant failed or < 5 valid items
        Norm->>Norm: Fill missing subject(s) via surviving assistant / Hub LLM fallback
    end
    Norm->>Haru: POST /api/internal/ai-daily/import (X-Internal-Token, 5 normalized questions)
    Haru-->>Norm: 200 OK { date, added, questionIds[5], totalBank }
    Norm->>Cron: Persist system_state & audit_log (KST)
    Cron->>TG: Send "⚡ 오늘의 AI 3비서 전기기사 5제 이식 완료" summary card
```

### 4.1 3비서 과목 순환 배정 규칙 (`danmin-ai-hub/src/haruelec_quiz.rs`)
- **대상 5과목**:
  - `1`: 전기자기학
  - `2`: 전력공학
  - `3`: 전기기기
  - `4`: 회로이론 및 제어공학 (`day_index % 2 == 0`이면 `sub_subject = "회로이론"`, 홀수면 `"제어공학"`)
  - `5`: 전기설비기술기준 (`KEC 최신 개정 기준 필수 적용`)
- **일별 순환 (`rot = days_since_unix_epoch(kst_date) % 3`)**:
  - `rot == 0`: `Muse` → `[1, 2]`, `Pickle` → `[3, 4]`, `Bird` → `[5]`
  - `rot == 1`: `Pickle` → `[1, 2]`, `Bird` → `[3, 4]`, `Muse` → `[5]`
  - `rot == 2`: `Bird` → `[1, 2]`, `Muse` → `[3, 4]`, `Pickle` → `[5]`
- **`each_5` 모드 (`HARUELEC_DAILY_QUOTA_MODE=each_5` 설정 시)**:
  - 각 비서가 `[1, 2]`(1차 배치) + `[3, 4, 5]`(2차 배치) 총 5문제씩 출제하여 하루 15문제를 이식한다.

### 4.2 실비서 출제 프롬프트 규격 (뮤즈 힌트 스타일 통일)
모든 비서에게 현재 KST 날짜(`now_kst_human()`)와 함께 아래 출력 템플릿을 전달한다(Raw JSON 대신 모바일 채팅 친화적 구분자 포맷 사용, 수식은 `$...$` LaTeX 인라인 표기 권장):

```text
[기준일: YYYY-MM-DD KST] 한국산업인력공단 전기기사 필기 기출문제 스타일로 아래 배정 과목의 4지선다 객관식 문제를 출제해 주세요.
배정 과목: {할당된 과목 및 단원 지침}
필수 규칙:
1. 최신 한국전기설비규정(KEC, 저압 AC 1000V/DC 1500V, TN/TT/IT 접지 등)을 엄격히 준수하고 폐지된 구규정을 정답으로 출제하지 마세요.
2. 각 문항마다 문제를 풀기 전 수험생이 스스로 공식을 떠올릴 수 있도록 '💡 힌트'를 반드시 포함하되, 힌트에 정답 번호를 절대 직접 적지 마세요.
3. 아래 태그 형식을 정확히 지켜 출력해 주세요:

===문항시작===
[과목번호]: {1~5}
[세부과목]: {과목명 또는 회로이론/제어공학}
[단원명]: {예: 제2장 정전계 / KEC 접지설비}
[난이도]: {2~4 중 숫자만}
[문제]: {문제 본문}
[보기1]: {선택지 1}
[보기2]: {선택지 2}
[보기3]: {선택지 3}
[보기4]: {선택지 4}
[힌트]: {정답 번호 스포일러 없는 뮤즈 스타일 핵심 공식·개념 실마리 1~2문장}
[정답]: {1, 2, 3, 4 중 숫자 하나만}
[공식출처]: {Q-Net 전기기사 필기 출제기준 관련 장·절}
[상세풀이]: {공식 유도 및 수치 대입 풀이}
[오답분석]: {①~④ 각 보기가 맞거나 틀린 이유}
===문항끝===
```

### 4.3 2단계 파싱·보정 및 품질 게이트 (`danmin-ai-hub`)
1. **1차 결정론적 파서 (`parse_tagged_quiz_items`)**:
   - `===문항시작===` ~ `===문항끝===` (또는 `[문제]:` 블록 폴백) 단위로 분리해 태그별 값을 추출한다.
   - `[보기1]`~`[보기4]` 앞의 불필요한 `①②③④` 중복 기호를 제거한다(`HaruElec` 프론트엔드가 번호 배지를 자체 렌더링하므로 중복 방지).
2. **2차 LLM 스키마 복구 (`repair_quiz_items_via_llm`)**:
   - 비서가 태그 일부를 변형(예: 볼드체 `**문제:**`, 번호 리스트 등)하여 1차 파서에서 할당 문항 수보다 적게 추출된 경우에만 허브의 `LlmProvider`(`gemini-3.5-flash-lite` 또는 `agent_b`)에 원문을 넘겨 JSON 배열로 구조화 복구한다.
3. **품질·스포일러 게이트 (`sanitize_and_validate_item`)**:
   - `options` 4개 모두 비어 있지 않고 상호 동일 텍스트가 아닐 것.
   - `answer`가 `1..=4` 범위일 것.
   - **힌트 스포일러 제거**: `hint` 내에 `(정답\s*[:은는]?\s*[1-4①②③④]|[1-4①②③④]\s*번이\s*(정답|옳))` 패턴이 감지되면 해당 절을 제거하거나 `[핵심 공식 힌트]` 문장으로 정제한다.
   - `explanation`을 `HaruElec` 표준 3단 포맷(`【공식 출처】 ...\n【상세 풀이】 ...\n【오답 분석】 ...`)으로 조립하여 `tests/questions.test.js` 검증 규격과 100% 일치시킨다.
4. **결번 방지 보충 및 야간 재시도 · 킬스위치 연동**:
   - `/ai lock all` (`KillSwitchMode::All`) 활성 상태일 때는 `03:00 KST` 스케줄러가 외부/단말 호출을 건너뛰고 감사 로그(`blocked_by_kill_switch`)만 남긴다(`Off` 또는 `L2Only`에서는 정상 수행).
   - DroidPod 단말 자체가 `PhoneUnavailable`(화면 잠금/연결 끊김)이면 `15분` 간격 최대 `2회` 재시도(`03:00` → `03:15` → `03:30 KST`).
   - 일부 비서만 실패하거나 재시도 후에도 단말이 오프라인이면 `HARUELEC_LLM_FALLBACK=true`(기본값 `true`)일 때 허브 내장 `LlmProvider`(`agent_a`: `gemini-3-flash-preview`, `thinkingBudget=0`)가 누락된 과목 문항만 즉시 보충 생성(`is_fallback: true` 기록)하여 아침 출제 결번을 0건으로 만든다.
5. **내부 네트워크 주소 & 수동 트리거 명령 (`/elec_quiz`)**:
   - `danmin-ai-hub` 환경변수 `HARUELEC_URL` 기본값은 DS1019+ 내부 LAN 주소 `http://192.168.0.44:8091`, `HARUELEC_QUIZ_HOUR_KST` 기본값은 `3`으로 둔다.
   - `@danmin_ai_hub_bot`에 소유자 전용 `/elec_quiz` (최근 이식 상태 조회) 및 `/elec_quiz now` (03:00 대기 없이 즉시 3비서 5제 출제·이식 실행) 명령을 추가한다.

### 4.4 `HaruElec` 백엔드 확장 스키마 & 엔드포인트 (`HaruElec/server.js`)
1. **환경변수 및 상수**:
   - `HARUELEC_INTERNAL_TOKEN`: `danmin-ai-hub`와 공유하는 32바이트 이상 내부 시크릿(`docker-compose.yml` 환경변수 주입, 하드코딩 금지).
   - `AI_DAILY_SETS_FILE = path.join(DATA_DIR, "ai_daily_sets.json")` (`.gitignore`에 `data/ai_daily_sets.json` 추가).
   - `ALLOWED_ORIGIN_TYPES` 확장: 기존 `curated | public_api | community | cbt_web | cbt_pdf` + **`ai_muse` | `ai_pickle` | `ai_bird`**.
2. **문항 확장 필드 (`questions_custom.json` 내 저장)**:
   - 기존 `HaruElec` v4.0 문항 필드를 100% 유지하면서 아래 메타데이터를 포함:
     ```json
     {
       "id": 341,
       "subject_id": 1,
       "subject": "전기자기학",
       "sub_subject": "전기자기학",
       "chapter_id": 1,
       "chapter_name": "제2장 정전계",
       "exam_track": "written",
       "level": 3,
       "level_name": "실전/응용",
       "year": "2026-12-17 AI 출제",
       "official_source": "Q-Net 전기자기학 출제기준 (뮤즈 출제)",
       "question": "...",
       "options": ["...", "...", "...", "..."],
       "answer": 2,
       "hint": "가우스 법칙에서 구 내부 전계가 0이 되는 조건과 전위 연속성을 떠올려 보세요.",
       "free_hint": true,
       "ai_meta": {
         "assistant": "muse",
         "assistant_label": "뮤즈 (Muse)",
         "generated_date": "2026-12-17",
         "batch_id": "ai_20261217_0300",
         "is_fallback": false
       },
       "explanation": "【공식 출처】 ...\n【상세 풀이】 ...\n【오답 분석】 ...",
       "source_meta": {
         "origin_type": "ai_muse",
         "source_name": "뮤즈 (Meta Muse) 일일 출제",
         "source_url": "",
         "captured_at": "2026-12-17T03:01:12+09:00"
       }
     }
     ```
3. **신규 REST API 2종**:
   - `POST /api/internal/ai-daily/import`:
     - 인증: `X-Internal-Token` 헤더를 `crypto.timingSafeEqual`로 검증(미설정 시 `503`, 불일치 시 `403`).
     - 요청 바디: `{ date: "YYYY-MM-DD", batchId, mode: "split_5" | "each_5", questions: [...] }`.
     - 동작: 각 문항을 `validateImportedQuestion()`으로 검증 후 `CUSTOM_QUESTIONS_FILE`에 upsert(동일 `date` + `dedupe_hash` 재전송 시 중복 ID 생성 없이 멱등 갱신), `AI_DAILY_SETS_FILE`에 `{ date, updatedAtKst, mode, questionIds, assistantsSummary }`를 원자적 저장(최근 90일 로테이션), `loadQuestions()` 갱신 및 감사 로그(`AI_DAILY_IMPORT`) 기록.
   - `GET /api/questions/ai-daily?date=YYYY-MM-DD&assistant=all|muse|pickle|bird`:
     - 요청한 `date`(기본 오늘 KST) 세트가 존재하면 해당 문항들을 반환하고, 아직 `03:00 KST` 이전이거나 첫 이식 전이어서 당일 세트가 없으면 가장 최근 날짜의 AI 세트를 `isLatestFallback: true`, `scheduledHourKst: 3` 플래그와 함께 반환(세트가 전혀 없을 때만 빈 배열과 안내 메시지 반환).

### 4.5 `HaruElec` 프론트엔드 UX 설계 (`public/index.html`, `public/js/app.js`, `public/css/style.css`)
1. **`[🤖 AI 신작 5제]` 모드 탭 & 비서 필터 바 (`#aiDailyFilterBar`)**:
   - 상단 모드 탭의 `[⚡ 오늘의 10문제]` 바로 우측에 `<button class="mode-tab" data-mode="ai_daily"><span class="tab-icon">🤖</span> AI 신작 5제</button>` 추가.
   - `#aiDailyFilterBar`에는 출제 기준일 배지(`📅 2026-12-17 03:00 출제`), 비서별 필터 칩(`전체` / `📘 뮤즈` / `📙 피클` / `🦜 버드`), 그리고 `00:00~02:59 KST` 접속 시 `"⏰ 매일 오전 03:00에 새 AI 문제가 도착합니다 (현재 최근 세트 표시 중)"` 안내 배너를 표시한다.
2. **뮤즈 스타일 무료 인라인 힌트 토글 (`#museHintWrap`)**:
   - 문항의 `q.free_hint === true` 또는 `q.source_meta?.origin_type?.startsWith("ai_")` 또는 `state.mode === "ai_daily"`일 때, 문제 본문(`#questionText`) 바로 아래·보기 목록(`#optionsList`) 위에 **`#museHintWrap`**을 노출한다.
   - 초기 상태는 접힘(`[💡 뮤즈의 힌트 보기 ▾]` / `[💡 피클의 힌트 보기 ▾]` / `[💡 버드의 힌트 보기 ▾]`, 최소 `44px` 터치 높이)이며, 클릭 시 **찬스 아이템(`state.items.hint`) 차감 없이** `#museHintBody`가 펼쳐지고 `textContent` 주입 후 `renderMath()`로 수식을 렌더링한다.
   - 문제 이동(`prev`/`next`) 또는 새 문제 로드 시 `state.openFreeHintQuestionId = null`로 자동 접힘 처리하여 다음 문제 힌트가 미리 열려 있지 않도록 한다.
3. **비서 출처 뱃지 · 유료 힌트 아이템 오차감 방지 · 결과 화면 정합성**:
   - `ORIGIN_LABELS`에 `ai_muse: "📘 뮤즈 출제"`, `ai_pickle: "📙 피클 출제"`, `ai_bird: "🦜 버드 출제"`를 추가해 문제 카드 상단에 비서 컬러 뱃지를 렌더링한다.
   - **유료 아이템 보호 가드**: 무료 힌트 대상 문항(`q.free_hint === true` 또는 `state.mode === "ai_daily"`)에서 사용자가 상단 아이템 바의 `🔍 공식 계측기`(`useItemHint()`)를 실수로 눌러도 `state.items.hint`를 차감하지 않고 `#museHintWrap` 무료 힌트 박스를 즉시 펼쳐 준다.
   - **완료 점수·출석 및 중복 파밍 방지**: `finishQuiz()`에서 `state.mode === "ai_daily"`일 때 결과 타이틀을 `"🤖 오늘의 AI 3비서 5제 완료!"`로 표시하고 당일 출석(`lastAttendance`) 및 학습 이력(`history`)을 기록하되, 포인트 적립은 `state.lastAiDailyRewardDate !== state.aiDailySetDate`일 때만 1일 1회 지급하여 동일 5문제 반복 풀이로 리더보드 점수를 무한 파밍하는 것을 차단한다.
   - `saveActiveQuizSession()` / `restoreActiveQuizSession()`에 `mode: "ai_daily"` 및 `selectedAiAssistant` 상태를 포함하고, `switchMode("ai_daily", { skipLoad, skipModal })` 및 `#restartDailyBtn` 클릭 시 기존 `daily`(10문제)로 이탈하지 않고 `loadAiDailyQuestions()`를 재호출하도록 고정한다(`트러블슈팅.md` 사례 2·4 준수).

---

## 5. 운영·보안·성능 체크리스트 (공통 지침 준수)
- **시크릿 보호 (원칙 1·13, 허브 트러블슈팅 #5)**: `HARUELEC_INTERNAL_TOKEN`은 양쪽 `.env` / Portainer 스택 환경변수로만 주입하며, `danmin-ai-hub`의 `Config::Debug` 수동 마스킹과 `ApprovalService`/`Telegram` 시크릿 마스킹 배열에 반드시 포함한다.
- **KST 시간대 통일 (원칙 4)**: 스케줄러 트리거(`03:00 KST`), 일별 과목 순환 시드, `HaruElec` 날짜 조회 모두 `Asia/Seoul` KST 날짜 문자열(`YYYY-MM-DD`)을 기준으로 동작한다.
- **NAS 부하 최소화 (원칙 23)**: `danmin-ai-hub` 스케줄러는 60초 간격 시계 확인(메모리/DB 조회 1회)만 수행하며, DroidPod 호출은 하루 1회 `03:00 KST` 야간 유휴 시간대에 직렬 실행한다. DS1019+ `docker-compose.yml`에 `cpus:` 지시자를 절대 추가하지 않는다(허브 트러블슈팅 #2).
- **PWA 버전 롤오버 & 문서 3종 (원칙 2·15·16·18)**: `HaruElec` 버전을 `4.1.0`으로 승격(`version.json`, `public/index.html`, `public/js/app.js`, `sw.js`, `public/sw.js`, `package.json`), 양쪽 레포의 `트러블슈팅.md`·`기술레포트.md`·`제작히스토리.md` 및 `HaruElec` `graphify update .`를 갱신한다.
