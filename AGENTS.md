# AGENTS.md — Glance (글랜스) 에이전트 협업 및 코드 컨벤션 (v6)

> **배치 안내**: 이 문서는 프로젝트 로컬 루트(`AGENTS.md`)에 상시 보관하여 개발·테스터 에이전트가 항상 참조하도록 합니다. 상단 PART 1은 에이전트 실행·협업 및 Git PR 워크플로우를, 하단 PART 2는 프로젝트 전반의 코드 컨벤션·보안·아키텍처 경계를 정의합니다.

---

## PART 1. 에이전트 협업 및 2단계 임시 명세 워크플로우

### 1. 역할 구분 및 브랜치 전략 (`main` / `develop` / `feat` / `fix`)
- 작업 단위 식별자 `<TASK_ID>`(브랜치 슬러그, 예: `split-overlay-refactor`, `fix-tab-history`)를 기준으로 `develop`에서 `feat/<TASK_ID>` 또는 `fix/<TASK_ID>` 브랜치를 분기하여 개발하고, `feat/<TASK_ID> → develop` 또는 `fix/<TASK_ID> → develop` PR을 통해 검증·머지한다. (`develop → main` 병합은 배포·릴리스 시점에 사용자가 직접 수행한다.)
- **개발 에이전트**: 마일스톤·작업 범위 확인, 작업 브랜치 분기, 노트북 명세 질의 및 임시 명세 저장/분할 병합/잠금/삭제, 코드 구현·수정(유일한 수정 주체), `verify-gate` 실행 및 `verify-report.json` 검증, 커밋·푸시 및 PR 생성·갱신(`gh pr create` / `gh pr edit`), `HELPER_INDEX.md` 및 `logs/YYYY-MM-DD.md` 기록, `agy` CLI 테스터 호출을 담당한다.
- **테스터 겸 코드리뷰 에이전트 (`agy --dangerously-skip-permissions --model "Gemini Hydrogen (Medium)" -p`)**: 노트북 임시 명세(`CURRENT_UNIT_SPEC.md`, `CURRENT_TEST_SPEC.md`)가 있는 경우 해당 명세를, 노트북 명세를 생략한 경량 PR 리뷰인 경우 PR 본문(완료 기준·고위험 리뷰 포인트·`eval:report` 수치)·`eval/scenarios.json` 및 아래 `PART 2 코드 컨벤션`을 기준으로 PR 변경분(`gh pr diff` / `git diff develop...HEAD`)과 구현 결과를 직접 검증하고, `gh pr comment --body-file`로 판정 결과를 기록한다. *(전역 CLI `settings.json` 사전 허용 대신 headless 실행 시에만 `--dangerously-skip-permissions`를 명시하고, 테스터 모델은 `"Gemini Hydrogen (Medium)"`으로 고정한다.)*
- **직접 수정 및 대안 코드 제시 금지**: 테스터 에이전트는 어떠한 코드도 직접 수정할 수 없으며, `FAIL` 리포트 시 구체적인 대안 코드를 작성하지 않고 문제 위치·현상·원인·수정 방향만 전달한다.
- **검증 제외 항목**: `HELPER_INDEX.md`와 `logs/YYYY-MM-DD.md`는 개발 에이전트의 작업 기록 규칙이므로 테스터 검증 대상에서 제외한다.

### 2. 2단계 임시 명세 질의 및 보호 규칙 (SSOT: NotebookLM MCP)
- **대상 노트북**: `gemini-notebook-mcp`의 `Glance (글랜스) - AI 코파일럿 브라우저` (`7420f76a-90ec-45d9-a369-ce74b6edf289`)
- **`.gitignore` 포함**: `CURRENT_UNIT_SPEC.md`와 `CURRENT_TEST_SPEC.md`는 모두 임시 작업 파일이므로 루트 `.gitignore`에 반드시 포함하여 실수로 Git 스테이징·커밋되지 않도록 보호한다.

#### 1단계 — 개발 명세 확보 및 분할 수신 루프 (`CURRENT_UNIT_SPEC.md`)
- 개발 에이전트는 `develop`에서 `feat/<TASK_ID>` 또는 `fix/<TASK_ID>` 브랜치를 분기한 뒤, 노트북에 **반드시 `"[AGENT_REQ: DEV_SPEC] 작업 범위/현상: (사용자가 요청한 문제 현상 및 수정 목표 원문)"`** 형식으로만 질의한다(임의의 설계 추측·불필요한 부가 설명 금지).
- 응답을 `CURRENT_UNIT_SPEC.md`에 저장한다. 응답에 `[1/M]` 형태의 분할 헤더가 포함된 경우, 마지막 파트(`[M/M]`)를 받을 때까지 **`"[AGENT_REQ: DEV_SPEC_CONT] <TASK_ID> [k/M]"`**(`k=2..M`) 고정 태그 문구로 루프 질의하여 `CURRENT_UNIT_SPEC.md`에 순서대로 이어 붙인다(Append).
- **`attrib +R CURRENT_UNIT_SPEC.md` 읽기 전용 잠금은 모든 파트의 수신·병합이 완료된 직후에만 실행**한다. (단일 응답인 경우 저장 직후 잠금)

#### 1.5단계 — 구현 전 플랜 수립 및 인터뷰 이중 잠금 게이트 (필수 · 턴 종료 강제)
- `CURRENT_UNIT_SPEC.md` 저장·잠금 직후 **같은 턴에서 절대 코드·파일 수정 도구를 호출하거나 구현에 들어가지 않는다.**
- 내부 사고(`thought`)나 체크리스트(`update_steps`) 갱신만으로는 플랜 제시로 인정되지 않는다. 반드시 **피드백 요청 아티팩트(`RequestFeedback: true`)와 대화 응답 본문 요약**으로 구현 계획을 사용자에게 직접 보여준다.
- **이중 잠금(설계 선택 ≠ 구현 승인)**: `ask_question` 도구로 받은 답변은 **설계 방향 선택**일 뿐 구현 승인으로 간주하지 않는다. 답변을 반영한 최종 플랜과 진행 타이밍을 사용자가 **명시적으로 확정("구현 시작", "진행", "OK" 등)**한 **다음 턴**부터만 코드를 수정한다.
- 모호한 지점·설계 선택·엣지케이스 질문(특이사항이 없더라도 최종 플랜 승인 요청)을 제시한 뒤에는 **즉시 턴을 종료**한다.
- **엣지케이스 및 실환경 리스크 자가 도출 의무**: 구현 계획 작성 시 정상 경로(Happy Path)만 나열하지 않고, 아래 4가지를 반드시 포함해 검토한 뒤 모호한 지점은 질문 단계에서 사용자에게 확인한다.
  - **대칭 생명주기**: 생성·열기·시작에 대응하는 닫기·취소·중단·정리·재시작 복원이 모두 정의되었는가?
  - **포커스·경합·경계 조건**: 포커스 이탈/전환 중 입력·단축키, 연타·중복 호출, 빈 상태·실패 상태가 어떻게 처리되는가?
  - **실환경 전이 리스크**: Mock이 아닌 실제 런타임(실 IPC, 실 DB 영속화, OS 창/뷰 생명주기, 비동기 타이밍)에서 달라질 지점은 없는가?
  - **기존 상태 치환**: 기존 로컬 상태·임시 폴백·더미 데이터와 충돌하거나 이중 동작할 여지는 없는가?

#### 2단계 — 데이터 기반 검증 게이트(`verify-gate`), PR 오픈 및 테스터 검증 명세 (`CURRENT_TEST_SPEC.md`)
- **REQ 1:1 매핑 및 `verify-report.json` 필수 게이트**:
  - 명세의 모든 `REQ-xx` 항목은 E2E 테스트 `it("REQ-01: ...")`와 **1:1로 매핑**해 작성한다.
  - 개발 에이전트의 자연어 "완료/통과" 보고는 판정 근거로 인정하지 않는다. 반드시 검증 스크립트(`verify-gate`)가 직접 생성한 **`verify-report.json`과 프로세스 종료 코드(`exit 0/1`)**로만 통과 여부를 판정한다.
  - **명령 종료 코드가 `0`이 아니거나 출력이 비어 있으면 무조건 `FAIL`로 간주**한다(예: 로그 파일 미발견·빈 결과·경로 오류를 "에러 없음"으로 처리 금지).
  - **`verify-report.json` 상태가 `PASS`이고 `commitHead` 필드가 현재 `git rev-parse HEAD`와 일치할 때만** 푸시 및 `gh pr create --base develop`을 허용한다.
- **PR 오픈 전 1회 자가 체크리스트 점검 (필수)**: `verify-gate` 통과 및 PR 오픈 직전에 아래 항목을 1회 자가 점검한다.
  - **보안·경계**: `CURRENT_UNIT_SPEC.md`의 보안 게이트 순서, 민감 정보 `***` / `[MASKED]` 치환, 경로 검증 가드(`Path Guard`) 누락 여부
  - **아키텍처 경계**: 단방향 계층 위반(`clients → domains` 역참조, 타 도메인 테이블 직접 SQL 접근, 프론트 `features/` 간 직접 `import`), 핵심 모듈 서브모듈 분할 및 테스트 파일 분리 준수 여부
  - **안정성·추적성**: Rust 프로덕션 코드 `unwrap()`/`expect()` 미사용, `traceId` 전파 및 필수 로그(`layer`, `windowLabel` 포함) 누락 여부, `[TEMP_DBG]` 임시 디버그 로그 잔존 여부
  - **대칭 동작·이중 상태 금지**: 모든 기능의 반대 동작(닫기·취소·복구·재시작 영속화)과 포커스 전환 시 동작을 확인했으며, 기존 로컬 상태·임시 폴백·더미 코드가 남아 있지 않은지 점검한다.
  - **검증 범위 및 실환경 동선 E2E**: 경계값·실패·비동기 중단(`Cancellation`)·타임아웃 단위 테스트 및 정적 검사(빌드·린트·타입체크) 통과뿐 아니라, 실제 빌드된 앱을 구동해 실사용 연속 동선(진입 → 조작 → 포커스 전환 → 종료/복원)과 런타임 로그(에러 0건, `traceId`·`layer`·`windowLabel`·매개변수·리턴 요약·`elapsedMs` 기록, 민감 정보 마스킹)를 확인한다.
  - **실제 공개 URL 지정 및 로컬 목업 대체 금지 (AI 평가 하네스 예외)**: 외부 웹 연동/파싱·일반 브라우저 호환성 검증은 기존대로 실제 공개 URL(네이버 등)을 실창에 로드한 통합 로그를 제출하며 로컬 목업(`127.0.0.1`)으로 대체하지 않는다. 단, **AI 브라우저 고도화(Phase 0~4) TDD 및 회귀 평가**에 한해 `eval/` 로컬 평가 하네스(`npm run eval:serve` → `http://127.0.0.1:4173`, `eval/scenarios.json`, `npm run eval:report`)를 공식 검증 수단으로 사용한다.
    - **Phase별 필수 통과 픽스처**: Phase 1(`iframe_form.html`, `rich_editor.html`, 125%/150% DPI), Phase 2(`new_tab_flow.html`, `spa_delayed_modal.html`), Phase 3(`spa_delayed_modal.html` + `sensitive_checkout.html` `/checkout`), Phase 4(스킬 저장·불러오기·원클릭 실행 E2E). 변경 후 `npm run eval:report`로 `traceId` 기준 상태·스텝·소요시간·HITL·좌표 출처를 확인한다.
  - **인증 필수 영역 예외 및 OS 전역 훅 금지**: 정부24 간편인증·PG 결제처럼 로그인이 필수인 영역에 한해서만 로컬 재현을 허용하되, **OS 전역 훅(`WH_MOUSE_LL` 등 시스템 전체 입력을 가로채는 훅) 사용은 전면 금지**한다.
  - **실패 항목 임의 누락 금지**: 중간 테스트에서 실패하거나 미확인된 시나리오를 최종 검증 목록에서 임의로 제외하고 통과로 보고하는 행위를 금지한다.
- 위 게이트와 자가 점검을 모두 통과하면 개발 에이전트는 **테스터 호출 직전**에 구현 내용을 한글 커밋 메시지로 커밋·푸시(`verify-report.json`의 `commitHead`와 현재 `HEAD` 일치 확인)하고, `gh pr create --base develop`으로 PR 본문을 작성해 PR을 오픈한다.
- **PR 본문 고위험 리뷰 포인트 필수 기재**: `gh pr create --base develop` 시 일반 요약 외에 아래 5가지 항목을 별도 섹션으로 반드시 작성한다. (해당 사항이 없으면 `'해당 없음'` 표기)
  1. DB 스키마·데이터 변경
  2. 보안·권한·민감 정보 마스킹·경로 가드
  3. 비동기 중단·타임아웃·프로세스 회수
  4. 타 Unit/작업 임시 폴백
  5. 수동·E2E 필수 확인 항목
- 이어서 노트북 2단계 명세 워크플로우를 사용하는 경우 **`"[AGENT_REQ: TEST_SPEC] 작업 범위/현상: (사용자가 요청한 문제 현상 및 수정 목표 원문)"`** 형식으로 질의해 `CURRENT_TEST_SPEC.md`에 저장(`attrib +R CURRENT_TEST_SPEC.md`)하고, 경량 PR 리뷰인 경우 PR 본문에 완료 기준·`eval:report` 요약을 첨부한 뒤 `agy --dangerously-skip-permissions --model "Gemini Hydrogen (Medium)" -p`를 호출한다.

#### 임시 명세(`CURRENT_UNIT_SPEC.md`, `CURRENT_TEST_SPEC.md`) 표기 해석 규칙
- 본문이나 코드 블록에 `$$...$$`가 포함된 경우, MCP 문서 전달 과정에서 대괄호(`[...]`)가 변환된 표기이므로 문맥에 맞게 원래 형태로 해석한다.
- 문장·항목 끝의 숫자(`$$1$$`, `$$4, 5$$` 등)는 출처 각주 번호이므로 무시한다.
- 코드 어트리뷰트·배열이나 에러 코드 규격(`$$도메인$$_$$UX태그$$_$$상세원인$$`)의 `$$...$$`는 대괄호(`[...]`)로 복원해 적용한다.

### 3. 테스터 에이전트 PR 검증 및 핑퐁 횟수 제한 (최대 4회)
- 테스터 에이전트는 루트의 `CURRENT_UNIT_SPEC.md`·`CURRENT_TEST_SPEC.md`(존재 시) 또는 PR 본문·`eval/scenarios.json`과 `PART 2 코드 컨벤션`을 기준으로 **`gh pr diff` (또는 `git diff develop...HEAD`)**를 우선 확인한 뒤 파일 열람, 테스트 실행, 정적 검사를 수행해 `PASS` 또는 `FAIL`을 판정한다.
- **반례 중심 검수 및 증거 기반 PASS**: 테스터는 diff와 기존 테스트 통과 여부만 확인하지 않고, 해당 기능의 **대칭 동작(닫기·취소·재시작)·포커스 전환·실패/경계 경로·계약(IPC/이벤트/스키마) 일치·이중 상태 잔존 여부**를 독립적으로 점검한다. 특히 프론트엔드 PR에서 **스토어(`features/*/store/`) 외 별도 `useState`에 도메인 상태를 복제하거나 두 상태를 맞추는 `useEffect` 동기화 코드가 추가된 경우 무조건 `FAIL` 처리**한다. `PASS` 판정 시에는 요약 문장만 기재하지 않고 실제 검증에서 관측된 **테스트 실행 결과, 상태 확인 수치, 런타임 로그 증거**를 코멘트에 인용한다.
- **PR 코멘트 작성 (`gh pr comment --body-file`)**:
  - 셸 큰따옴표(`--body "..."`) 내 백틱·개행 이스케이프 깨짐을 방지하기 위해 반드시 임시 마크다운 파일을 작성해 `gh pr comment <PR번호> --body-file <파일>`로 작성한다.
  - `FAIL` 시: `[FAIL - N/4회차]` 헤더와 함께 결함 목록(위치·현상·원인·수정 방향, 대안 코드 제외)을 작성한다.
  - `PASS` 시: `[PASS - N/4회차]` 헤더와 함께 검증 완료 범위·수동 확인 필요 항목을 작성한다.
  - *(예외: 이번 Unit 범위 밖의 잔여 결함이나 후속 과제는 필요 시 `gh issue create`로 별도 이슈화할 수 있다.)*
- **수정 커밋·푸시 및 재검증 (`--conversation` / `-r`)**:
  - `FAIL` 피드백 시 해당 작업 브랜치(`feat/<TASK_ID>` 또는 `fix/<TASK_ID>`)에서 수정 후 `verify-gate` 재통과·커밋·푸시하고 `--conversation` (`-r`) 옵션으로 기존 테스터 세션을 재호출한다.
  - 수정 → 재검증 핑퐁 횟수는 **최대 4회**로 제한한다. **4회 이내에 PASS를 받지 못한 경우**, 추가 수정·커밋·재검증을 임의로 계속하지 않고 **즉시 루프를 중단**한 뒤 누적된 `FAIL` 리포트와 미해결 원인을 사용자에게 보고한다.

### 4. 작업 완료 및 PR 마무리 절차
1. 로컬 구현 마일스톤에서 완료한 `<TASK_ID>` 항목을 체크(`- [x]`)한다.
2. 루트의 `CURRENT_UNIT_SPEC.md`와 `CURRENT_TEST_SPEC.md` 모두 읽기 전용 속성을 해제(`attrib -R`)한 뒤 **반드시 삭제**한다.
3. `logs/YYYY-MM-DD.md`에 변경 내역, 실행 커맨드 이력, `git diff --stat` 결과를 기록한다.
4. 위 마무리 변경 사항을 **한글 커밋 메시지**로 같은 작업 브랜치(`feat/<TASK_ID>` 또는 `fix/<TASK_ID>`)에 커밋·푸시한다.
5. **PR 본문 최신화 (`gh pr edit`)**: 핑퐁 과정에서 변경·추가된 고위험 리뷰 포인트와 테스터가 `PASS` 코멘트로 전달한 수동/E2E 확인 필요 항목을 반영해 `gh pr edit`으로 PR 본문을 최신화한다. *(PR 머지는 사용자가 직접 수행)*

---

## PART 2. 코드 컨벤션 및 개발 규칙

### 1. 작업·보안·문서화 규칙
- 모든 설계·코드 주석·Git 커밋 메시지·PR 코멘트는 반드시 **한글**로 작성하며, 함수 동작·파라미터·반환값·예외 조건 변경 시 주석(Docstring, JSDoc, 인라인 주석 등)을 반드시 동기화한다.
- 민감 키(API Key, Token, Cookie 등)는 **백엔드(코어)에서만** 참조하며, 로그·커밋·문서·DB 이력에는 절대 평문 노출하지 않고 `***` 또는 `[MASKED]`로 치환한다. *(설정 조회 등 사용자 확인 화면 응답에 한해 정책에 따라 원문/마스킹 여부를 명시적으로 구분한다.)*
- 보조 함수 추가·수정 전 `HELPER_INDEX.md`를 먼저 확인해 중복 구현을 방지하고, 추가 시 `[파일 경로 / 함수명 / 용도 및 사용 시점]`을 기록한다.
- 작업 단위가 종료될 때마다 `logs/YYYY-MM-DD.md`에 변경 내역, 실행 커맨드 이력, `git diff --stat` 결과를 기록한다.

### 2. 아키텍처 경계 및 파일 분할 원칙
- **Backend (Rust Core)**:
  - `controller` (Tauri Commands) → `service` → `repository` / `clients` 단방향 계층만 허용한다. `ai_agent` 서비스만 하위 도메인 `service` 단방향 호출을 허용한다(역참조·순환 참조 금지).
  - `controller`는 역직렬화와 `service` 호출만, `repository`는 전달받은 커넥션/트랜잭션으로 쿼리만 수행(비즈니스 분기·트랜잭션 제어 금지), `clients`는 도메인 규칙 없는 순수 외부 통신·저수준 I/O만 담당한다.
- **Frontend (React + TypeScript)**:
  - **Feature 격리**: `src/features/` 단위(`browser`, `ai_overlay`, `hitl`, `downloads`, `settings`)로 격리하며, Feature 간 직접 `import`를 금지한다(Tauri 이벤트·Zustand 스토어·`shared/`로 간접 연결).
  - **퍼블리싱 UI 비침습 원칙 (외형 보존 · 내부 상태 교체)**:
    - **보존 대상(비침습)**: JSX 시각 구조, Tailwind 클래스, CSS 애니메이션(`glanceShell.css`), 디자인 토큰.
    - **교체 대상(침습 허용)**: `AppShell` 및 하위 UI 컴포넌트 내부의 상태 관리(`useAppShellState`), props 드릴링, `useBrowserShellSync` 동기화 레이어. UI 외형만 동일하다면 내부 상태 바인딩은 Zustand 스토어(`features/*/store/`) 기준으로 전면 교체·삭제한다.
  - **백엔드(Rust) ↔ 프론트(React) 책임 경계 원칙**:
    1. **단일 진실 원천(SSOT) & 네이티브 제어권**: 탭·분할·리더(`reader_tab_id`)·프리뷰 상태와 모든 WebView2 생성·파기·`show/hide`·좌표 적용은 **Rust Core만 단독 소유**한다. 프론트가 명령형 가시성 제어를 호출하는 것을 금지한다.
    2. **프론트 투영(Projection) 원칙**: React는 Rust 이벤트를 Zustand 스토어에 투영해 렌더링하고, 의도(Intent)와 DOM 사실(뷰포트 사각형, DOM 전용 모달 열림 여부)만 Rust에 보고한다. Rust 소유 상태를 별도 `useState`에 복제하거나 `useEffect` 동기화 브리지로 맞추는 것을 금지한다.
    3. **창 간 중계 허브 금지**: `AppShell(main)`이 Rust 소유 상태를 받아 `dock` 등 다른 창으로 `emitTo` 재전달하지 않는다. Rust가 상태 변경 시 관련 창들에 직접 브로드캐스트한다.
    4. **퍼블리싱 UI 비침습 경계**: 상단 `퍼블리싱 UI 비침습 원칙`과 동일하게 외형(JSX 구조·Tailwind·CSS·토큰)만 보존하고 내부 상태 바인딩은 단일 스토어로 대체한다.
    5. **순수 UI 상태 유지**: 토스트 애니메이션·호버·로컬 팝오버 열림/닫힘 같은 일회성 UI 상태는 Rust로 올리지 않고 프론트에 둔다.
  - **Feature 내부 분할 원칙**: Feature 내부는 `api/`, `store/`, `hooks/`, `containers/`, `types/`, `helpers/` 역할별로 책임을 분리하고, 특히 기능이 밀집된 도메인(`browser`, `ai_overlay`, `settings`)은 단일 파일에 여러 독립 기능이나 화면 모드가 몰리지 않도록 **세부 기능·화면 단위로 훅(`use*`)과 컨테이너(`*Container`) 파일을 분리**한다.
  - **에러 분기**: 백엔드 에러(`{ code, message }`)의 `MODAL`/`TOAST` 자동 분기는 `shared/api/` 공통 호출 래퍼에서 일괄 처리한다.
  - **인라인 복잡 로직 금지**: JSX 등 뷰 내부에 3줄 이상의 인라인 콜백이나 중첩 삼항 연산자 작성을 금지한다.
  - **Helper / Util 분리 기준**: 중복 함수뿐 아니라 단일 파일 내 함수 수가 과도해지면 도메인 `helpers/` 또는 전역 `shared/utils/`로 분리한다.
- **핵심 모듈 서브모듈 분할 및 테스트 파일 분리 (전 스택 공통)**:
  - **핵심 모듈 서브모듈 분할**: `service` 등 단일 모듈 파일이 비대해지거나(500줄 이상 또는 하위 책임 3개 이상 누적) 여러 Unit에 걸쳐 확장될 경우, 외부 시그니처와 단방향 계층 경계를 유지한 채 책임별 서브모듈(예: `service/mod.rs` + 하위 파일)로 분할한다.
  - **테스트 코드 파일 분리**: Rust, TypeScript 등 스택과 무관하게 프로덕션 코드 파일 내부에 단위 테스트를 누적하지 않고, 반드시 별도 테스트 파일이나 테스트 서브모듈(`tests.rs`, `*.spec.ts` 등)로 분리한다.

### 3. 로깅, 종단간 추적성(`traceId`) 및 로그 기반 디버깅 원칙
- **단일 타임라인 및 `traceId` 전파**: Frontend(`shared/api/` 호출 시 `traceId` 생성·주입)부터 Backend `controller → service → repository / clients` 및 비동기 루프·실시간 이벤트 발행까지 동일한 `traceId`를 전파하며, 프론트엔드 로그·예외도 백엔드 `shared/logger` 브리지를 통해 `app_data_dir` 런타임 로그 파일에 통합 기록한다.
- **구조화 필드(`layer`, `windowLabel`) 필수**: 모든 런타임 로그 JSON 최상위 필드에 계층 구분용 `"layer": "frontend" | "backend"`를 명시하고, 프론트엔드 브리지 로그는 호출 창 식별자 `"windowLabel"`(`"main"` | `"dock"` | `"ai_overlay"` 등)을 반드시 포함해 창 간 경합 시 창별 필터링이 가능하도록 한다.
- **입출력 요약 및 민감 정보 마스킹**: 로그에는 매개변수(`params`)·리턴 요약(`result`)·실행 시간(`elapsedMs`)을 포함하되, API 키·`type="password"` 입력값 등 민감 정보는 `***` 또는 `[MASKED]`로 치환하고 대용량 본문·스트리밍 청크는 길이/요약 형태로 축약한다.
- **프론트엔드 상시 관측 지점 (얇은 브리지)**:
  - Feature 내부 세부 동작 전체에 무분별하게 로그를 심지 않고, ① `src/shared/api/` 공용 IPC 래퍼, ② 앱 최상단 전역 예외(`ErrorBoundary`·미처리 예외), ③ 멀티 윈도우/웹뷰 생명주기 경계(창 포커스 전환, `hide()`/`show()` 트리거, `bounds`/`ResizeObserver` 갱신, 주요 Tauri 이벤트 수신)에만 얇은 상시 관측 포인트를 유지한다. *(마우스 이동·매 프레임 렌더링 등 고빈도 이벤트는 제외)*
- **로그 선관측 기반 자가 디버깅 워크플로우 (`[TEMP_DBG]`)**:
  - 화면·동기화·포커스 결함 디버깅 시 PNG 스크린샷만 보고 추측성 수정·재빌드를 반복하지 않는다.
  - 원인 계층이 불명확할 때는 의심 지점(상태 전이, 단축키/포커스 수신, 좌표 계산)에 `[TEMP_DBG]` 접두사를 붙인 임시 로그를 먼저 추가하고, 실창 E2E(`tauri-driver + WebdriverIO`) 통합 로그로 원인을 확정한 뒤 수정한다.
  - 수정·검증이 완료되면 `[TEMP_DBG]` 임시 로그는 PR 반영 전 전부 제거(상시 브리지·마스킹 규칙은 유지)하며, PNG 확인(`read_file`)은 최초 증상 확인 및 모든 수정·정리 완료 후 최종 1회 검수로만 제한한다.

### 4. 런타임 안정성, 보안 & 리소스 제약
- **4.1 예외·패닉 방지 (스택 고유 안전 규칙)**:
  - Rust 백엔드 프로덕션 코드에서 `unwrap()`, `expect()` 사용을 전면 금지하며, 모든 오류는 `Result<T, AppError>` 기반의 표준 에러 JSON(`[도메인]_[UX태그]_[상세원인]`)으로 직렬화해 반환한다.
  - WebView2 제어 및 SQLite(`tauri-plugin-sql`) 접근은 Rust 백엔드(`domains/*/repository`)가 단독 소유하며, 프론트엔드 직접 SQL 실행을 금지한다.
- **4.2 보안 경계 및 외부 통신 제어 (`Path Guard` & AI 에이전트 루프)**:
  - **Path Guard**: 앱 런타임의 파일 쓰기는 ① **OS 기본 다운로드 폴더**(다운로드 저장 전용)와 ② **앱 전용 내부 데이터 디렉토리(`app_data_dir`)**(SQLite DB, 마스킹된 런타임 로그, Credential Manager 불가 시 암호화 키 폴백 파일)로 제한하며, 그 외 로컬 경로 쓰기를 전면 금지한다. *(프로젝트 루트 `logs/YYYY-MM-DD.md`는 개발 단계 산출물로 구분한다.)*
  - **AI 에이전트 루프 상한**: 일반 최대 10스텝 / 전체 90초, 플랜 모드(`@plan`) 최대 20스텝 / 전체 180초, 단일 도구 5초(`wait_for` 최대 20초) 상한을 엄수한다.
  - **도구·HITL·마스킹 통제**: 금지 도구 호출 차단, 민감 액션(결제·삭제·제출·로그인 등)·프롬프트 인젝션 의심 시 HITL 강제 승인, 민감 정보 `[MASKED]` 치환 및 차단 도메인 수집 거부를 적용한다.
- **4.3 리소스 및 UI 응답성 보호**:
  - 유휴 탭은 WebView2 인스턴스를 파기하고 메타데이터만 유지(절전)하며, LLM 스트리밍 토큰은 경량 청크 버퍼링(30~50ms 또는 줄 단위)으로 푸시한다.
  - 디스크/CPU 집중 작업은 비동기 이벤트 루프를 블로킹하지 않도록 워커 태스크로 격리한다.
- **4.4 기능 완결성 공통 원칙 (전 도메인 공통)**:
  - 모든 인터랙션과 리소스(창, 뷰, 세션, 비동기 작업, 구독)는 생성·열기뿐 아니라 **닫기·취소·해제·재시작 복원**까지 한 쌍으로 구현한다.
  - 상위 컨텍스트(창 이동·크기 변경·포커스 전환·종료) 변화 시 하위 요소가 고립되거나 표류하지 않도록 생명주기를 동기화한다.

### 5. 스택별 네이밍 규칙

| 대상 | 권장 네이밍 | 예시 |
| :--- | :--- | :--- |
| 백엔드 모듈 / 파일 / DB 컬럼 | `snake_case` | `ai_agent`, `created_at` |
| 백엔드 타입 / 구조체 / 트레이트 | `PascalCase` | `AppError`, `ToolLoopExecutor` |
| Tauri IPC 커맨드 | `<domain>_<action>` (`snake_case`) | `browser_create_tab`, `settings_test_connection` |
| 통신 직렬화 필드 (JSON Payload) | `camelCase` | `tabId`, `createdAt` |
| 실시간 이벤트명 | `도메인:snake_case` | `ai:stream_chunk`, `hitl:approval_requested` |
| 프론트엔드 컴포넌트 / 타입 | `PascalCase` | `CommandBarContainer`, `TabDto` |
| 프론트엔드 훅 / 유틸 / 변수 | `camelCase` (`use*` 접두사) | `useTabSwitcher`, `formatDate` |
| 에러 코드 | `UPPER_SNAKE_CASE` | `AI_INLINE_TIMEOUT` |
