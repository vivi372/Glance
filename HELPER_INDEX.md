# HELPER_INDEX.md — Glance 공용 헬퍼 및 유틸리티 인덱스

> 공용 헬퍼·유틸리티 추가 또는 수정 시 이 문서를 함께 갱신합니다.

## Backend (`src-tauri/src/`)

| 모듈 | 주요 심볼 | 역할 |
| :--- | :--- | :--- |
| `shared::error` | `AppError`, `AppResult<T>` | UX 태그(`_MODAL_`, `_TOAST_`, `AI_INLINE_`) 기반 표준 IPC 에러 직렬화 및 민감 정보 마스킹 |
| `shared::logger` | `init_logger`, `mask_sensitive`, `log_info`, `log_warn`, `log_error`, `log_ipc_ok`, `log_ipc_err` | `traceId`·매개변수·리턴값·`elapsedMs` 포함 구조화 런타임 로깅 및 민감 정보 마스킹 |
| `shared::db` | `init_sqlite_pool`, `init_in_memory_pool`, `ensure_tabs_nav_history_columns` | SQLite 풀 초기화, 11개 테이블 마이그레이션, `tabs` 내비게이션/파생 컬럼 무중단 확장, `app_settings` 기본 시드 삽입 |
| `shared::image_codec` | `resize_to_vision_jpeg`, `crop_region_jpeg` | 비전 리사이즈(긴 변 1280px, JPEG 80%) 및 영역 캡처 크롭 공용 코덱 |
| `clients::filesystem` | `PathGuard` | `app_data_dir` 및 OS 다운로드 폴더 외 파일 쓰기 차단 |
| `clients::keyring` | `KeyringClient`, `HybridKeyringClient`, `InMemoryKeyringClient` | Windows Credential Manager 우선 저장 및 DPAPI/AES-256-GCM 로컬 암호화 파일 폴백 |
| `clients::os` | `OsClient`, `WindowsOsClient`, `MockOsClient` | Windows OS 테마 감지(`AppsUseLightTheme`) 및 기본 브라우저 설정 열기 |
| `clients::llm` | `LlmClient`, `HttpLlmClient`, `MockLlmClient`, `parse_sse_line` | `openai_compat` / `ollama` / `gemini` 연결 테스트(5초) 및 HTTP/SSE 스트리밍(30초) 어댑터 |
| `clients::webview` | `WebviewController`, `TauriWebviewController`, `MockWebviewController`, `WebviewRuntimeHooks` | `add_child` 자식 WebView2, 컨텍스트 수집/0.05s 마스킹, Shadow DOM AI 가짜 커서·인라인 HITL 팝오버·도구 실행 및 투명 오버레이 창 제어 |
| `domains::browser::adblock` | `should_block_request`, `AdblockConfigStore` | `WebResourceRequested` 정적 내장 광고·트래커 필터링 및 런타임 동적 예외 매칭 |
| `clients::download` | `DownloadClient`, `SystemDownloadClient`, `MockDownloadClient`, `sanitize_file_name` | OS 다운로드 폴더 경로 가드 기반 파일 저장·스트리밍 다운로드·OS 파일/폴더/외부 브라우저 실행 |
| `domains::context::service` | `ContextReaderService`, `ContextService`, `resize_to_vision_jpeg`, `crop_region_jpeg` | 리더 모드(12,000자), DOM(150개)·DOM Diff 수집, 비전 리사이즈(1280px JPEG 80%)·크롭·인메모리 썸네일 캐시 |
| `domains::browser::service` | `resolve_navigation_input` | `glance://*`, `http(s)`, 기본 검색엔진 URL 판별 및 비허용 스킴 차단 |
| `domains::ai_agent::service::coordinate_mapper` | `CoordinateMapper` | 비전 캡처 이미지 픽셀 좌표를 DPI·뷰포트 CSS 논리 좌표(`pane_offset` 예약)로 단일 정규화 변환 |
| `domains::ai_agent::service::budget_tracker` | `TaskBudgetTracker` | 실행(120초)·대기(90초)·HITL 일시정지(미차감)·전체 상한(420초) 3중 타이머 예산 독립 추적 |
| `scripts/context_collect.js` | `traverseAccessibleRoots`, `resolveAiElement`, `deepElementFromPoint`, `collectQaDiagnostics` | 동일 출처 `iframe`·Open Shadow DOM 재귀 순회, 보안 마스킹/민감 감지 공유, SPA 재탐색·좌표 관통 및 QA 콘솔/오버플로우 수집 |

## Frontend (`src/shared/`)

| 모듈 | 주요 심볼 | 역할 |
| :--- | :--- | :--- |
| `shared/api/tauriClient` | `invokeCommand`, `listenEvent`, `IpcAppError` | Tauri IPC 호출 래퍼 및 에러 UX 태그(`MODAL`/`TOAST`/`INLINE`) 자동 분기 |
| `shared/api/feedbackStore` | `useFeedbackStore` | 공용 `MODAL`/`TOAST` 알림 상태 관리(Zustand) |
| `shared/utils/errorClassifier` | `classifyErrorUx`, `normalizeAppError` | 표준 에러 코드 파싱 및 정규화 |
| `shared/hooks/useSystemTheme` | `useSystemTheme` | `settings:system_theme_changed` 실시간 이벤트 구독 |
| `shared/ui/FeedbackHost` | `FeedbackHost` | 공용 `MODAL`/`TOAST` 렌더링 및 WebView2 가시성 콜백 연동 |
| `shared/utils/runtime` | `isTauriRuntime`, `createTraceId` | Tauri 런타임 환경 판별 및 종단간 추적용 `traceId` 생성 |
| `features/browser/helpers/splitLayout` | `canEnableSplitView`, `clampSplitRatio`, `selectRepresentativeTab`, `resolveInternalPage`, `isInternalGlanceUrl` | 320px 2분할 폭 가드, 그룹 대표 탭 선택 및 `glance://` 내부 페이지 판별 |
| `features/downloads/store/downloadsStore` | `computeDockDownloadProgress` | 진행 중 다운로드 항목 기반 하단 독 진행률 링(0~1) 계산 |
| `features/ai_overlay/hooks/useAiOverlayWindow` | `resolveOverlayWindowParams` | `OverlayState` 및 포커스 상태 기반 `ai_set_overlay_window` 창 모드/불투명도 매핑 |
| `shared/utils/runtime.ts` | `getTauriWindowLabel`, `isMainBrowserWindow` | 현재 Tauri 창 라벨(`main`\|`ai_overlay`\|`dock`) 판별 및 보조 창 격리 |
| `shared/utils/frontendLogger.ts` | `logFrontend`, `maskSensitiveText`, `installGlobalErrorHandlers` | 민감 정보 마스킹 후 백엔드 `app_log_frontend`로 프론트 로그·전역 미처리 예외 브리지 |
| `shared/ui/AppErrorBoundary.tsx` | `AppErrorBoundary` | 최상위 React 렌더링 오류 포착 및 백엔드 로깅·복구 화면 제공 |
| `shared/image_codec.rs` | `resize_to_thumbnail_jpeg` | 탭 썸네일 캡처 이미지 480px JPEG Base64 변환 |
| `shared/logger.rs` | `flush_logger` | 백그라운드 비동기 로그 버퍼 즉시 flush (`RunEvent::Exit` 및 단위 테스트용) |
| `clients/webview/tauri_impl.rs` | `TauriWebviewController::apply_resolved_theme` | `resolvedTheme`(`light`/`dark`)을 창 이벤트(`settings:resolved_theme_changed`) 및 열린 모든 자식 WebView2 Shadow DOM에 즉시 재전파 |
| `features/browser/components/TabSwitcherOverlay.tsx` | `getNativePageCardMeta` | 네이티브 페이지(`glance://settings`, `glance://downloads`, `about:blank`)의 스위처 표시 제목·전용 아이콘 메타 반환 |
| `clients/llm/mod.rs` | `build_openai_compat_payload` | OpenAI 호환 채팅 요청 JSON 조립 및 `k-exaone`/`api.exaone.ai` 전용 파라미터(`temperature`, `top_p`, `reasoning_effort`) 조건부 주입 |
| `features/settings/components/SettingsAiSection.tsx` | `inferProviderOption` | 저장된 프로바이더 설정(`providerType`, `model`, `baseUrl`)에서 4종 BYOK 드롭다운 옵션(`k-exaone`/`openai_compat`/`ollama`/`gemini`) 추론 |
| `shared/api/launcherApi.ts` | `launcherApi` | `ai_overlay` 런처가 타 feature를 직접 import하지 않고 공용 브라우저/설정 IPC를 호출하기 위한 어댑터 |
| `features/ai_overlay/helpers/launcherHelpers.ts` | `buildLauncherSearchItems`, `extractHostname`, `isInternalBrowserUrl` | `Ctrl+K` 일반 모드(런처) 열린 탭·방문기록·북마크 검색 필터링 및 브라우저 액션 6종 가시성·라벨 계산 |
| `src-tauri/src/domains/skills/service.rs` | `SkillService` (`list_skills`, `upsert_skill`, `delete_skill`, `get_by_slug`, `build_lightweight_toc`) | `app_data_dir/skills.json` 기반 스킬 SSOT CRUD, `@slug` 정규화·예약어·중복·`blocked_domains` 검증 및 경량 목차 생성 |
| `shared/api/skillsApi.ts` | `skillsApi` (`listSkills`, `upsertSkill`, `deleteSkill`) | `ai_overlay`·`settings`가 feature 격리를 유지하며 스킬 CRUD IPC를 호출하기 위한 공용 어댑터 |
| `domains::ai_agent::service::translator` | `resolve_lightweight_translate_model`, `ensure_tab_web_and_safe` | 프로바이더별 경량 모델 매핑(`gemini-3.1-flash-lite` / `claude-haiku-5-5` / `k-exaone`) 및 페이지 번역·리더 AI 보정 공용 웹/보안 검증 |
| `shared/ui/MarkdownReport.tsx` | `MarkdownReport` | `overlay`·`reader` 공용 안전 마크다운 렌더러(`h1..h4`, `ul/ol`, `blockquote`, `pre/code`, `table`, 인라인 링크·강조) |
| `features/browser/helpers/readerStreamParser.ts` | `parseReaderRefineStream` | 리더모드 스트리밍 섹션(`<<<TITLE>>>`·`<<<SUMMARY>>>`·`<<<BODY>>>`) 실시간 분리 파서 |
