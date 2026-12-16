# AGENTS.md — Glance (글랜스) 에이전트 협업 및 코드 컨벤션

> **배치 안내**: 이 문서는 프로젝트 로컬 루트(`AGENTS.md`)에 상시 보관하여 개발·테스터 에이전트가 항상 참조하도록 합니다. 상단 PART 1은 에이전트 실행·협업 및 Git PR 워크플로우를, 하단 PART 2는 프로젝트 전반의 코드 컨벤션·보안·아키텍처 경계를 정의합니다.

---

## PART 1. 에이전트 협업 및 2단계 임시 명세 워크플로우

### 1. 역할 구분 및 브랜치 전략 (`main` / `develop` / `feat`)
- Unit N 구현 시 `develop`에서 `feat/unit-N` 분기, `feat/unit-N` → `develop` PR.
- **개발 에이전트**: 마일스톤 확인, 브랜치 분기, 명세 질의/분할 병합/잠금/삭제, 구현·수정, PR 생성, `HELPER_INDEX.md` 및 `logs/YYYY-MM-DD.md` 기록, `agy` CLI 테스터 호출.
- **테스터 겸 코드리뷰 에이전트 (`agy -p`)**: PR 변경분(`gh pr diff` / `git diff develop...HEAD`) 검증 및 `gh pr comment` 기록. 직접 수정 및 대안 코드 제시 금지.

### 2. 2단계 임시 명세 질의 및 보호 규칙 (SSOT: NotebookLM MCP)
- **대상 노트북**: `gemini-notebook-mcp`의 `Glance (글랜스) - AI 코파일럿 브라우저` (`7420f76a-90ec-45d9-a369-ce74b6edf289`)
- **`.gitignore` 포함**: `CURRENT_UNIT_SPEC.md`, `CURRENT_TEST_SPEC.md`
- **1단계 (개발 명세 확보 및 분할 수신 루프)**:
  - `"UnitN에 대한 개발명세를 알려주세요"`로 질의해 `CURRENT_UNIT_SPEC.md`에 저장한다.
  - 응답에 `[1/M]` 형태의 분할 헤더가 포함된 경우, 마지막 파트(`[M/M]`)를 받을 때까지 `"UnitN 개발명세 [k/M] 이어서 알려주세요"`(`k=2..M`) 고정 문구로 루프 질의하여 `CURRENT_UNIT_SPEC.md`에 순서대로 이어 붙인다(Append).
  - **`attrib +R CURRENT_UNIT_SPEC.md` 읽기 전용 잠금은 모든 파트의 수신·병합이 완료된 직후에만 실행**한다. (단일 응답인 경우 저장 직후 잠금)
- **1.5단계 (구현 계획 승인 및 설계 인터뷰 필수 게이트)**:
  - 명세 잠금 직후 코드 작성에 들어가기 전, 반드시 **구현 계획 아티팩트(`implementation_plan.md`, `RequestFeedback: true`)를 먼저 작성해 사용자에게 제출**한다.
  - 동시에 모호하거나 선택이 필요한 설계 의사결정 항목을 `ask_question`(`/grill-me` 인터뷰)으로 질의해 **사용자의 명시적 진행 승인(`Proceed`)을 받은 후에만** 구현을 시작한다.
- **2단계 (PR 오픈 및 검증)**:
  - 커밋·푸시 → `gh pr create --base develop` → `"UnitN에 대한 테스트 명세를 알려주세요"`로 질의해 `CURRENT_TEST_SPEC.md`에 저장한다.
  - 응답에 `[1/M]` 분할 헤더가 포함된 경우, `"UnitN 테스트 명세 [k/M] 이어서 알려주세요"`로 `[M/M]`까지 순차 병합한 뒤 `attrib +R CURRENT_TEST_SPEC.md`를 실행한다.
  - 잠금 완료 후 `agy --dangerously-skip-permissions -p=...` 호출.
  - **Rust 빌드·테스트 경로 고정**: Windows GNU 툴체인 한글 경로 이슈 방지를 위해 `cargo test`/`cargo check` 실행 시 `CARGO_TARGET_DIR=C:\cargo-target\glance`를 사용한다.
- **PR 본문 고위험 리뷰 포인트 필수 기재**: `gh pr create --base develop` 시 일반 요약 외에 아래 5가지 항목을 별도 섹션으로 반드시 작성합니다. (해당 사항이 없으면 `'해당 없음'` 표기)
  1. DB 스키마·데이터 변경
  2. 보안·권한·민감 정보 마스킹·경로 가드
  3. 비동기 중단·타임아웃·프로세스 회수
  4. 타 Unit 임시 폴백
  5. 수동·E2E 필수 확인 항목
- **테스터 에이전트 PR 검증 및 핑퐁 횟수 제한**: 최대 4회
- **Unit 완료 및 PR 마무리 절차**: `PASS` 확인 후 마일스톤 체크, 임시 명세 파일 잠금 해제(`attrib -R`) 및 삭제, `logs/YYYY-MM-DD.md` 기록, 최종 커밋·푸시를 진행하고, **핑퐁 중 변동된 위험 요소와 테스터 `PASS` 코멘트의 수동 확인 항목을 반영해 `gh pr edit`으로 PR 본문을 최신화**합니다. (PR 머지는 사용자가 수행)

---

## PART 2. 코드 컨벤션 및 개발 규칙

### 1. 작업·보안·문서화 규칙
- 모든 설계·주석·로그·PR 코멘트는 한글로 작성하고 코드 변경 시 주석을 동기화합니다.
- 민감 키(API Key, Token, Cookie 등)는 로그·커밋·문서에 절대 평문 노출하지 않으며 `***` 마스킹 처리합니다.
- 공용 헬퍼/유틸리티 추가·수정 시 `HELPER_INDEX.md`를 갱신하고, 일일 작업 내역은 `logs/YYYY-MM-DD.md`에 기록합니다.

### 2. 아키텍처 경계 및 관심사 분리
- **Backend (Rust Core)**: `controller` (Tauri Commands) → `service` → `repository` / `clients` 계층 엄수. `ai_agent` 서비스만 하위 도메인 `service` 단방향 호출 허용(역참조·순환 참조 금지).
- **Frontend (React + TypeScript)**: `features/` 단위 격리(`browser`, `ai_overlay`, `hitl`, `downloads`, `settings`), Feature 간 직접 import 금지(Tauri 이벤트·Zustand 스토어 간접 연결), 인라인 복잡 로직 금지.

### 3. 로깅 및 종단간 추적성 (`traceId`)
- 모든 IPC 요청·에이전트 태스크·LLM 스트리밍·에러 로그는 `traceId`를 포함해 종단간 추적이 가능하도록 기록합니다.

### 4. 런타임 안정성, 보안 & 리소스 제약
- **4.1 예외·패닉 방지 (스택 고유 안전 규칙)**:
  - Rust 백엔드 프로덕션 코드에서 `unwrap()`, `expect()` 사용을 전면 금지하며, 모든 오류는 `Result<T, AppError>` 기반의 표준 에러 JSON으로 직렬화해 반환합니다.
  - WebView2 제어 및 SQLite(`tauri-plugin-sql`) 접근은 Rust 백엔드(`domains/*/repository`)가 단독 소유하며, 프론트엔드 직접 SQL 실행을 금지합니다.
  - 사용자가 제공하는 React 퍼블리싱 UI 파일의 디자인·스타일은 임의로 수정하지 않고 상태·IPC 바인딩만 연결합니다.
- **4.2 보안 경계 및 외부 통신 제어 (AI 에이전트 루프 포함)**:
  - **파일시스템 경계 (Path Guard)**: 앱 런타임의 파일 쓰기는 ① **OS 기본 다운로드 폴더**(사용자 다운로드 저장 전용)와 ② **앱 전용 내부 데이터 디렉토리(`app_data_dir`)**(SQLite DB, 민감 정보가 마스킹된 런타임 로그, Windows Credential Manager 불가 시 암호화 키 폴백 파일)로 엄격히 제한하며, 그 외 로컬 경로로의 파일 쓰기를 전면 금지합니다. (개발 에이전트가 프로젝트 루트에 기록하는 일일 작업 내역 `logs/YYYY-MM-DD.md`는 개발 단계 산출물로 본 런타임 제약과 구분합니다.)
  - **AI 에이전트 루프 상한**: 최대 10스텝(플랜 모드 `@plan` 실행 시 최대 20스텝), 단일 도구 실행 5초(`wait_for` 최대 20초), 전체 태스크 90초(플랜 모드 180초) 상한을 엄수합니다.
  - **도구 및 HITL 통제**: 금지 도구(임의 파일/시스템 실행 등) 호출 차단, 민감 액션(결제·삭제·제출·로그인 등) 및 프롬프트 인젝션 의심 시 HITL(Human-in-the-Loop) 강제 승인 후 실행합니다.
  - **데이터 마스킹 및 수집 거부**: 민감 정보는 `[MASKED]`로 치환하며, 차단 도메인(금융/인증 등)에서는 컨텍스트 수집을 거부합니다.
- **4.3 리소스 및 UI 응답성 보호**:
  - 유휴 탭은 WebView2 인스턴스를 파기하고 메타데이터만 유지(절전)하며, LLM 스트리밍 토큰은 경량 청크 버퍼링(30~50ms 또는 줄 단위)으로 푸시해 UI 리렌더링 부하를 방지합니다.

### 5. 스택별 네이밍 규칙
- **Rust**: `snake_case`(함수·변수·모듈), `PascalCase`(구조체·열거형·트레이트), `SCREAMING_SNAKE_CASE`(상수)
- **TypeScript / React**: `camelCase`(변수·함수), `PascalCase`(컴포넌트·타입·인터페이스), `use*`(커스텀 훅)
- **Tauri IPC Command**: `<domain>_<action>` (예: `browser_create_tab`, `settings_test_connection`)
