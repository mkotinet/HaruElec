# 하루전기 (HaruElec) v4.0 국내 전기기사 통합 문제은행 & 스냅샷 이미지 엔진 설계서

- **작성일**: 2026-12-01
- **대상 프로젝트**: `/Users/kotinet/Documents/HaruElec` (`https://elec.danminlove.com`, Synology DS1019+ `192.168.0.44:8091`, Stack ID `13`)
- **적용 지침**: [AGENTS.md](file:///Users/kotinet/Documents/AGENTS.md) 제1조~제21조 및 `brainstorming` / `writing-plans` / `ego-browser` 스킬
- **선행 검토 완료**: [트러블슈팅.md](file:///Users/kotinet/Documents/HaruElec/트러블슈팅.md) (사례 1~6), [graphify-out/GRAPH_REPORT.md](file:///Users/kotinet/Documents/HaruElec/graphify-out/GRAPH_REPORT.md), [comcbt_kt_files](file:///Users/kotinet/Documents/comcbt_kt_files/download_comcbt_kt.py)

---

## 1. 목적 및 배경 (Intent & Why)
현재 운영 중인 `하루전기 (HaruElec v3.3.0)`는 300제의 텍스트 및 KaTeX 수식 중심 문제은행을 제공하고 있으나, 실제 전기기사 필기·실기 시험에는 **회로도·벡터도·시퀀스 도면·배선도·파형 그래프·표** 등 이미지 없이는 출제·해설이 불가능한 문항이 다수 존재한다.
본 프로젝트(v4.0.0)는 기존 `HaruElec`의 회원·인증·오답노트·게이미피케이션·PWA·보안·SSL 인프라를 그대로 계승하면서, **`ego-browser` 기반 웹 스냅샷 수집 + 국내 공공 API + 보유 CBT 기출 PDF 크롭** 파이프라인을 결합하여 **문제·보기·정답·해설 전 영역에 고해상도 스냅샷 이미지를 포함하는 국내 전기기사 통합 문제은행**으로 고도화한다.

---

## 2. 범위 (Goals, Non-Goals, Anti-Goals)

### Goals
1. **국내 특화 통합 문제은행 확장**: 한국산업인력공단(Q-Net) 출제기준 및 KEC(한국전기설비규정)에 부합하는 국내 전기기사 커뮤니티·국내 CBT 웹 문제은행·공공 API·보유 기출 PDF(`/Users/kotinet/Documents/comcbt_kt_files`) 기반 문항 수집 및 통합.
2. **스냅샷 기반 이미지 문항 완결 지원**: 문제(`questionImages`), 선택지(`optionImages` / `optionsSheetImage`), 정답(`answerImage`), 해설(`explanationImages`) 모두에 스냅샷 이미지를 첨부·저장·렌더링.
3. **고정밀 이미지 확대 뷰어 (Lightbox / Zen Mode)**: 모바일 좁은 화면과 PC 와이드 화면 모두에서 회로도·도면·수식 스냅샷을 100vw × 100vh 전체화면 확대(`Alt+F` / `ESC` / 핀치·휠 줌)로 선명하게 판독 가능.
4. **기존 300제 및 모든 v3.3.0 기능 무결성 유지**: 기존 텍스트 문항과 신규 스냅샷 문항이 단일 스키마로 공존하며, 선택지 동적 셔플(`shuffleQuestionOptions`), 오답노트, 북마크, 방패·7종 아이템, 랭킹, 푸시 알림이 동일하게 동작.
5. **DS1019+ 제로 디펜던시 Docker 런타임 유지**: NAS 컨테이너(`node:20-alpine`)에는 무거운 headless 브라우저를 탑재하지 않고, `ego-browser` 수집 파이프라인은 로컬 macOS에서 실행해 정제된 WebP + JSON을 Git 및 관리자 API로 배포.

### Non-Goals (사용자 확정 제외 사항)
- **해외 문제은행 제외**: 미국 FE/PE(NEC), 일본 전검3종(電験三種), IEC 등 국내 출제기준/KEC와 규격이 다른 해외 문제은행은 수집 및 UI 범위에서 제외한다.
- **CAPTCHA / 유료 회원제 우회 금지**: 로그인/2FA/CAPTCHA가 걸린 비공개 사이트를 자동 우회하거나 크롤링하지 않는다(필요 시 `ego-browser` `task.handOff()`로 사용자에게 제어권 인계).
- **독립 앱 신규 분리 제외**: 별도 포트/서브도메인이 아닌 기존 `HaruElec` (`elec.danminlove.com`, 포트 `8091`) 내부 고도화(안 A)로 진행한다.

### Anti-Goals (실패 기준)
- 보기 이미지가 섞여 있는데 기존 텍스트 기준 `shuffleQuestionOptions`가 오작동하여 정답 인덱스가 어긋나는 현상.
- `/app/data` 영구 볼륨과 Git 저장소 간 스냅샷 이미지 경로 불일치로 컨테이너 재시작 후 이미지가 깨지는 현상(404).
- 스냅샷 이미지가 대용량 무압축 PNG로 쌓여 모바일 데이터 낭비 및 Git/Docker 클론 지연 유발.
- 미이스케이프 출처 URL/메타데이터 렌더링으로 Stored XSS 재발(트러블슈팅 사례 5 위반).

---

## 3. 접근 방식 비교 및 채택 (Approaches)

| 항목 | 채택안: **하이브리드 로컬 수집(ego-browser + PDF) & 이중 경로 정적/영속 서빙** | 대안 1: **NAS 컨테이너 내부 Chromium 상시 크롤링** | 대안 2: **외부 이미지 핫링크(Hotlinking)** |
|---|---|---|---|
| **동작 방식** | macOS에서 `ego-browser` + PDF 크롭으로 WebP 스냅샷 생성 → Git(`public/snapshots/`) + 관리자 API(`/app/data/snapshots/`) 이중 적재 | DS1019+ `node:20-alpine`에 Playwright/Chromium 설치 후 서버 내 직접 스크래핑 | 원본 커뮤니티/CBT 이미지 URL을 그대로 `<img src="https://...">` 연결 |
| **장점** | NAS RAM 절약(Zero-Dependency 유지), 오프라인 PWA 캐시 가능, 원본 사이트 폐쇄·차단에도 무중단 | NAS 단독 자동 스케줄링 가능 | 저장소 용량 0 |
| **단점 / 위험** | 새 문제 배치 수집 시 로컬 macOS 스크립트 실행 필요 (단, 관리자 웹 업로드로 보완 가능) | DS1019+ 메모리 점유 급증, `docker-compose.yml` 기동 시간 폭증, `ego-browser` 사용자 세션 활용 불가 | Referer 차단(403), 링크 유실(Link Rot), HTTPS 혼합 콘텐츠 오류 |
| **결론** | **채택** (안정성·보안·모바일 성능·지침 제21조 모두 충족) | 기각 | 기각 |

---

## 4. 아키텍처 및 데이터 모델

### 4.1 문항 JSON 스키마 확장 (v4.0 — 기존 300제 100% 하위 호환)
기존 `data/questions.json` 필드를 모두 유지하고 아래 선택 필드를 추가한다.

```json
{
  "id": 301,
  "subject_id": 4,
  "subject": "회로이론 및 제어공학",
  "sub_subject": "회로이론",
  "chapter_id": 2,
  "chapter_name": "제2장 교류회로 및 페이저",
  "exam_track": "written",
  "level": 3,
  "level_name": "실전/응용",
  "year": "2024년 1회 기출",
  "official_source": "Q-Net 전기기사 필기 출제기준 (교류회로)",
  "question": "다음 그림과 같은 RLC 직렬 공진회로에서...",
  "options": ["10 Ω", "20 Ω", "50 Ω", "100 Ω"],
  "answer": 2,
  "hint": "공진 조건 X_L = X_C 일 때 임피던스는 순저항 R과 같다.",
  "explanation": "【공식 출처】 ...\n【상세 풀이】 ...\n【오답 분석】 ...",
  "has_image": true,
  "dedupe_hash": "sha256-of-normalized-stem",
  "source_meta": {
    "origin_type": "cbt_web | cbt_pdf | community | public_api | curated",
    "source_name": "전자문제집 CBT / 전기기사 커뮤니티",
    "source_url": "https://...",
    "captured_at": "2026-12-01T20:00:00+09:00"
  },
  "media": {
    "questionImages": [
      { "url": "/snapshots/cbt/q301_stem.webp", "alt": "RLC 직렬 회로도", "caption": "문제 회로도", "width": 720, "height": 360 }
    ],
    "optionImages": [null, null, null, null],
    "optionsSheetImage": null,
    "answerImage": {
      "url": "/snapshots/cbt/q301_ans.webp",
      "alt": "정답 벡터도",
      "caption": "정답 도해"
    },
    "explanationImages": [
      { "url": "/snapshots/cbt/q301_exp.webp", "alt": "임피던스 궤적 해설 스냅샷", "caption": "해설 도해" }
    ],
    "shuffleLocked": false
  }
}
```

- **선택지 이미지 규칙**:
  - `optionImages`가 4개 개별 이미지(또는 `null` 혼합)인 경우 `shuffleQuestionOptions()`가 `options`와 `optionImages`를 동일 인덱스 순열로 동시 셔플한다.
  - 보기 ①~④가 한 장의 통합 그림(`optionsSheetImage`)으로만 캡처된 경우에만 `media.shuffleLocked = true`를 허용하여 보기 번호 불일치를 방지한다.

### 4.2 데이터 저장 및 서빙 계층 (`server.js`)
1. **이중 문항 풀 병합 로딩 (`loadQuestions()`)**:
   - 기본 시드: `QUESTIONS_FILE` (`__dirname/data/questions.json`, Git 관리)
   - 운영 추가분: `CUSTOM_QUESTIONS_FILE` (`DATA_DIR/questions_custom.json`, Docker `/app/data` 볼륨 영속)
   - 서버 기동 및 관리자 임포트 시 두 파일을 `id` / `dedupe_hash` 기준으로 병합(커스텀이 동일 ID 덮어쓰기 가능)하여 메모리 `QUESTIONS` 갱신.
2. **스냅샷 정적 서빙 (`GET /snapshots/<relpath>`)**:
   - 탐색 순서: ① `DATA_DIR/snapshots/<relpath>` → ② `PUBLIC_DIR/snapshots/<relpath>`.
   - 보안: `path.resolve` + `path.sep` 경계 검사(Path Traversal 차단), 허용 확장자(`.webp`, `.png`, `.jpg`, `.jpeg`), `MIME_TYPES`에 `".webp": "image/webp"` 추가, `SECURITY_HEADERS` 적용.
   - `server.js`의 `/api/questions/practice`, `/api/questions/search`, `/api/questions/daily`에 선택적 쿼리 `has_image=1`, `origin_type=...` 필터 지원 + `GET /api/questions/sources` 출처별 통계 반환.
3. **관리자 전용 API (`단민러브` RBAC + Audit Log)**:
   - `POST /api/admin/snapshots/upload`: Base64/JSON(최대 6MB 전용 파서) 수신 → 매직바이트(WebP/PNG/JPEG) 검증 → `DATA_DIR/snapshots/<subdir>/<safeName>` 원자적 저장 → URL 반환.
   - `POST /api/admin/questions/import`: 스키마/이미지 경로/중복 검증 후 `DATA_DIR/questions_custom.json` 원자적 저장 및 `QUESTIONS` 즉시 리로드.

### 4.3 `ego-browser` + 공공 API + PDF 스냅샷 수집 파이프라인 (`scripts/collectors/`)
1. **공공 API 동기화 (`scripts/collectors/qnet_public_api.js`)**:
   - 공공데이터포털(`apis.data.go.kr`) 한국산업인력공단 국가기술자격 시험일정/종목 API 연동(`QNET_SERVICE_KEY` 환경변수 사용, 미설정 시 안전 폴백) → `data/qnet_schedule_cache.json` 갱신 및 `getQNetSchedule()` 자동 반영.
2. **웹 커뮤니티·국내 CBT 스냅샷 수집기 (`scripts/collectors/ego_snapshot_collector.mjs`)**:
   - `ego-browser nodejs` SDK(`taskSpace`, `page.snapshot()`, `page.evaluate()`, `page.cdp("Page.captureScreenshot", { clip })`)를 사용하여 국내 전기기사 커뮤니티 해설 게시글 및 웹 CBT 문항의 텍스트/정답/해설을 추출하고, 이미지·회로도·수식 블록이 감지된 DOM 영역은 바운딩 박스(`getBoundingClientRect()`)를 계산해 고해상도 영역 스냅샷을 캡처한 뒤 WebP로 최적화한다.
   - 로그인/CAPTCHA/봇 탐지 감지 시 즉시 `await task.handOff()` 호출 후 사용자 안내(우회 절대 금지).
   - 작업 완료 후 반드시 별도 종료 스크립트로 `await task.finish({ keep: [] })` 수행.
3. **로컬 CBT PDF 크롭 추출기 (`scripts/collectors/pdf_snapshot_extractor.py`)**:
   - `/Users/kotinet/Documents/comcbt_kt_files/`의 PDF 파일에서 문항 블록·도면·해설 그림 영역을 추출하여 WebP 스냅샷과 구조화된 JSON 후보를 생성한다.
4. **병합·검증·배포 게이트 (`scripts/merge_question_bank.js`)**:
   - 후보 JSON을 v4.0 스키마로 정규화하고 `【공식 출처】`·`【상세 풀이】`·`【오답 분석】` 구조 및 참조 이미지 실존 여부를 검증한 뒤 `data/questions.json`에 안전하게 병합한다.

### 4.4 프론트엔드 UI/UX & 모바일/PC 듀얼 최적화 (`public/`)
- **안전 DOM 이미지 렌더러 (`renderMediaGallery`)**: `innerHTML` 대신 `document.createElement("img")`, `caption`, `alt`를 안전한 DOM 노드로 생성하며 `loading="lazy"` 및 오류 폴백(`이미지 로드 실패`) 처리.
- **스냅샷 라이트박스 / Zen 전체화면 뷰어 (`#snapshotLightbox`)**: 이미지 클릭/탭 시 `100vw × 100vh` 전체화면 모달 오픈, 확대/축소(1x~3x), 이전/다음 이미지 전환, 우측 상단 플로팅 닫기 버튼 및 `ESC`/`Alt+F` 단축키 지원(지침 제19조).
- **필터 및 뱃지**: 문제 메타에 `🖼️ 스냅샷`·출처 뱃지(`CBT 기출`, `커뮤니티` 등) 추가, 과목별 집중·검색 탭에 `전체 / 🖼️ 이미지·도면 포함만` 필터 칩 및 모바일 필터 자동 접기 적용.
- **관리자 스냅샷 문항 등록 모달 (`#adminImportModal`)**: `단민러브` 계정 로그인 시에만 노출되며, 모바일/PC에서 스크린샷 파일 선택 → 미리보기 → 문항/정답/해설 입력 후 원클릭 업로드(지침 제17조 `90dvh` + 스티키 푸터 준수).
- **PWA v4.0.0 & 실시간 버전 롤오버**: `version.json`, `public/sw.js` (`CACHE_NAME = 'haruelec-pwa-v4.0.0'`, `/snapshots/` 이미지 Network-First 캐시) 업데이트 및 `modalWhatsNew` 자동 안내.

---

## 5. 운영·보안·배포 요구사항 (지침 준수 체크리스트)
- **제0조/18조**: 작업 전 `트러블슈팅.md` 사례 1~6 숙지(`selectOption` 미정의, `switchMode` skipLoad, Server-First Merge, 4과목 `sub_subject::chapter_id`, `escapeHtml()`, `e.isComposing`), 완료 후 신규 사례/체크리스트 반영.
- **제1조/2조**: GitHub `mkotinet/HaruElec` 양방향 동기화, 시크릿(QNET_SERVICE_KEY 등) 하드코딩 금지, `기술레포트.md`·`제작히스토리.md`·`README.md` 갱신.
- **제3조/20조**: DS1019+ Portainer 스택 재기동 후 `curl -v https://elec.danminlove.com/api/health` 공인 SSL 무결성 검증 및 `danmin-apps` (`apps.seed.json` + 라이브 API `PUT /api/apps/haruelec`) 메타데이터 동기화.
- **제11조**: 코드 수정 완료 후 `graphify update .` 실행.
- **제21조**: 수집 실행 및 라이브 UI E2E 검증 시 `ego-browser` 사용.
