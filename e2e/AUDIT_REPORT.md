# Glance 실창 E2E 전수 조사 보고서 (`test/e2e-full-audit`)

## 1. 조사 개요 및 실행 환경
- **조사 일시**: 2026-12-20
- **기준 브랜치 / 커밋**: `develop` (`cd14119`, PR #15 머지본) → `test/e2e-full-audit`
- **실제 실행 바이너리 경로**: `C:\Users\ym970\AppData\Local\Temp\cargo-target\debug\glance.exe` (`npx tauri build --debug --no-bundle`, `dev` profile `6.43s` 빌드)
- **실행 설정**: [wdio.audit.conf.ts](file:///c:/Dev/글렌스/Glance/wdio.audit.conf.ts) (`wdio.conf.ts`는 `audit.*.e2e.ts`를 제외해 기존 `smoke.e2e.ts` 전용으로 유지)
- **앱 코드 무수정 여부**: `src/`, `src-tauri/`, `e2e/specs/smoke.e2e.ts` **무수정 (0건 변경)**
- **DB 격리·복원 방식**:
  - `onPrepare`에서 `%APPDATA%\com.glance.browser\glance.db`(및 WAL/SHM)를 `.audit-db-backup`에 백업 후 테스트용 빈 DB로 초기화
  - `onComplete`에서 원본 복원 및 `.audit-db-backup` 삭제 확인 (`Test-Path .audit-db-backup` = `False`, `Test-Path glance.db` = `True`)
- **입력 방식 원칙**: 새 `audit` 스펙(`e2e/specs/audit.*.e2e.ts`)은 `window.dispatchEvent` 위조·`skip` 없이 `e2e/helpers/osInput.ts`의 Win32 API(`FindWindow`, `SetForegroundWindow`, `GetWindowRect`, `keybd_event`, `mouse_event`, `CopyFromScreen`)만 사용

---

## 2. 영역별 전수 판정표

요약 (2/4회차 `2-4` `Esc` 닫기 단언 보강 후 재실행 기준): **총 17개 자동 케이스 — `PASS` 11건 / `FAIL` 6건** (`wdio` 실행 시간 `1m 25s`, 5개 스펙 파일 분할, 타임아웃 0건)
> *(실행 간 변동 및 환경 참고: `1-1`은 실행 시점에 따라 `handles=2`~`3`, `2-5`는 1/4회차 테스터 실행에서 `PASS` 관측, `3-1`은 3/4회차 테스터 실행에서 `dock-address-input` 4초 대기 초과로 간헐 실패 1회 관측됨. **`1-2`는 사용자 확인 결과 테스트 중 마우스 이동으로 인한 포커스 이탈 영향이 있었으므로 추후 OS 입력 무간섭 환경에서 재확인 필요.** `2-4`는 OS `Escape` 미닫힘이 매 회차 일관되게 재현되는 확정 결함임.)*

### 영역 1. 부팅 · 세션 복원 · 탭 · 비주얼 탭 스위처 (`audit.1-session-tabs.e2e.ts`)
| ID | 항목 | 판정 | 실창 관측 수치 / 실패 원인 |
| :--- | :--- | :---: | :--- |
| 1-1 | 빈 DB 초기 부팅(유령 창 없음, 빈 새 탭 1개 풀사이즈) | **PASS** | `handles=3` (`main`, `dock`, `ai_overlay`, 테스터 실행 시 `2`), `tabs=1`, `url=about:blank`, `mainRect={"left":338,"top":338,"right":1634,"bottom":1177,"width":1296,"height":839}` |
| 1-2 | OS `Ctrl+T` / `Ctrl+W` / `Ctrl+Shift+T` 및 Pin·Mute | **FAIL** | `SetForegroundWindow` 후 `keybd_event` `Ctrl+T` 입력 시 새 탭이 생성되지 않음 (`Error: OS Ctrl+T로 새 탭이 생성되지 않았습니다.`). 캡처: `logs/audit-fail-1-1-2__...png` (정리됨) |
| 1-3 | 네이티브 페이지 카드(`글랜스 설정`·`다운로드`·`새 탭` + 아이콘) | **FAIL** | `dock` 창의 `button[title="탭 스위처 (Ctrl+Tab)"]` 클릭 후 `[data-testid^="switcher-card-"]` 미노출 타임아웃 (`5000ms`). 캡처: `logs/audit-fail-1-1-3__...png` (정리됨) |
| 1-4 | 접힌 그룹(`isCollapsed`/`lastActiveTabId`)·Pin·Mute·활성 웹 탭 재시작 복원 | **FAIL** | `active=true`, `homeTitle=Glance Audit Home`, `homePin=true`, `nextSleeping=true`, `groupCollapsed=true` 모두 복원되었으나 **`groupLastActive=undefined`**로 대표 탭 ID 누락. 캡처: `logs/audit-fail-1-1-4__...png` (정리됨) |
| 1-5 | `glance://settings` 활성 상태 재시작 복원 | **PASS** | 재시작 직후 내부 설정 페이지 즉시 렌더링 확인 |

### 영역 2. 멀티 WebView2 좌표 · Z-Order · 2분할 · OS 단축키 (`audit.2-webview-split.e2e.ts`)
| ID | 항목 | 판정 | 실창 관측 수치 / 실패 원인 |
| :--- | :--- | :---: | :--- |
| 2-1 | 외부 웹뷰 위 하단 독 비침범 및 `dock_auto_hide` ON/OFF | **PASS** | `main={"left":234,"top":234,"right":1530,"bottom":1073,"width":1296,"height":839}`, `dockOff={"left":602,"top":597,"right":1162,"bottom":1057,"width":560,"height":460}`, `settings.dockAutoHide` ON/OFF 반영 확인 |
| 2-2 | `dock` 고정 캔버스 투명 데드존 OS 클릭 통과 & 창 리사이즈 동기화 | **PASS** | 독 바로 위 투명 여백 OS 클릭 성공, 리사이즈 후 `dockCenterDiffPx=0` |
| 2-3 | 2분할(외부+외부, `glance://settings`+외부) 전환·`Ctrl+T`·스위처 왕복·닫기 | **PASS** | `splitEnabled=true`, `splitTabId=e550fda6-2006-4df3-820c-914722e943a3`, **OS `Ctrl+T` 탭 수 증가 및 반대쪽 패널 유지 단언 통과**, 스위처 왕복 및 `glance://settings`+외부 조합, 닫기(`enabled=false`) 확인 |
| 2-4 | 미니 팝업 프리뷰 열기·`Esc` 닫기·정식 탭 승격 | **FAIL** | OS `Escape` 입력 후에도 프리뷰 세션이 닫히지 않음 (`[AUDIT_OBS] 2-4 closeAfterEsc={"success":true}`, 예상값 `false`). 캡처: `logs/audit-fail-2-2-4__...png` (정리됨) |
| 2-5 | 자식 웹뷰 OS 클릭 후 OS 단축키 중계(`Ctrl+T`, `Ctrl+W`) | **FAIL (변동)** | 재실행에서 OS `Ctrl+T`는 통과했으나 후속 OS `Ctrl+W` 중계 미동작 (`Error: 자식 웹뷰 포커스 상태에서 OS Ctrl+W 단축키 중계가 동작하지 않았습니다.`). *테스터 1/4회차 실행에서는 `PASS`로 관측된 포커스/타이밍 변동 항목.* 캡처: `logs/audit-fail-2-2-5__...png` (정리됨) |

### 영역 3. 탐색 · 자동완성 · 테마 · 우클릭 · CSP · 로그 (`audit.3-nav-theme-context.e2e.ts`)
| ID | 항목 | 판정 | 실창 관측 수치 / 실패 원인 |
| :--- | :--- | :---: | :--- |
| 3-1 | 로컬 자동완성 드롭다운 노출·웹뷰 `hide()` 미호출·`ArrowDown`+`Enter` 이동 | **PASS** | `dock-autocomplete-item` 노출 및 순차 `ArrowDown` → `Enter`로 `127.0.0.1` 이동 성공 |
| 3-2 | 라이트/다크 테마 `dock` `···` 메뉴 대비 & 창 간 교차 닫기 | **PASS** | `light`: `bg=rgb(255, 255, 255)`, `fg=rgb(20, 20, 19)`, `diff=235.114`, `menuStillOpenAfterMainClick=false` / `dark`: `bg=rgb(31, 31, 29)`, `fg=rgb(244, 244, 242)`, `diff=213.0`, `menuStillOpenAfterMainClick=false` |
| 3-3 | 미바인딩 포트·500 응답·Trusted Types CSP·우클릭 `Esc` 선소비·로그 무결성 | **PASS** | `newLines=9`, `errorLinesCount=0`, `unmaskedSecretHits=0`, `hasTraceId=true`, `hasParamsResultElapsed=true` |
| 3-4 | 유휴 3초 대기 중 `viewport_bounds`/`sync_dock_window` 로그 무스팸 | **PASS** | `idleNewLines=0`, `boundsSpam=0`, `dockSyncSpam=0` |

### 영역 4. 내부 페이지(`glance://settings`, `glance://downloads`) 실연동 (`audit.4-internal-pages.e2e.ts`)
| ID | 항목 | 판정 | 실창 관측 수치 / 실패 원인 |
| :--- | :--- | :---: | :--- |
| 4-1 | `glance://settings` 일반 설정·테마·Boosts CRUD(공백 차단)·차단 도메인·권한 예외 | **PASS** | `theme=dark`/`dockAutoHide=true` 영속화, `blankBoostRejected=true`, Boost CRUD, 차단 도메인 CRUD, `permissionsCount=1` |
| 4-2 | `glance://downloads` 내부 페이지 렌더링 및 이력 삭제 IPC | **FAIL** | `browser_create_tab('glance://downloads', activate: true)` 직후 `800ms`~`5000ms` 대기에도 **`downloadsText=` 빈 문자열** (`Error: glance://downloads 화면이 열리지 않았습니다.`). 캡처: `logs/audit-fail-4-4-2__...png` (정리됨) |

### 영역 5. `ai_overlay` (`Ctrl+K`) 비-API 키 범위 현 상태 관측 (`audit.5-ai-overlay-observe.e2e.ts`)
| ID | 항목 | 판정 | 실창 관측 수치 / 실패 원인 |
| :--- | :--- | :---: | :--- |
| 5-1 | OS `Ctrl+K` 호출 시 `ai_overlay` 창 오픈, `Unconfigured` 안내 및 메인 클릭 후 유지 여부 관측 | **PASS (관측 완료)** | `handlesBefore=3`, `overlayWindowFound=true`(시작 시 생성된 핸들 존재), 그러나 OS `keybd_event` `Ctrl+K` 직후 **`overlayText=` 빈 문자열**, 메인 클릭 후 **`overlayRectAfterMainClick=null`** (숨김 상태 유지 관측). |

### 수동분리 항목 (`수동분리`)
- 실제 BYOK API 키 필요 항목: LLM 스트리밍, 비전 전환, 10종 도구 루프, 가짜 커서·인라인 HITL, 4중 보안 방어선
- OS/외부 환경 의존 항목: Windows Credential Manager 실저장, OS 테마 실시간 변경 이벤트, 강제 크래시 복구, OAuth 팝업, OS 인쇄/파일 열기, 2분할 경계선 실마우스 드래그 `320px` 가드, 빠른 탭 연타(`visibility_seq`) 체감, Google 번역/외부 브라우저 실제 실행 결과, `ai_overlay` 메인 창 이동 동반 이동·드래그·내부 `Ctrl+K` 닫기

---

## 3. 발견된 핵심 결함 및 후속 수정 우선순위
1. **[높음] `glance://downloads` 렌더링 미표시 (`4-2`)**: `browser_create_tab('glance://downloads', activate: true)` 직후 메인 창 본문이 빈 화면(`downloadsText=`)으로 남음.
2. **[높음] OS 키 입력(`keybd_event`) 기반 전역 단축키(`Ctrl+T`, `Ctrl+K`, `Ctrl+W`) 미반응 (`1-2`, `2-5`, `5-1`)**: `main` 창 및 자식 웹뷰 OS 클릭 포커스 후 `keybd_event`로 전송한 단축키가 반응하지 않거나 불안정함. 실제 `SendInput` 스캔코드 포함 테스트 및 백엔드 글로벌/웹뷰 키 중계(`AddScriptToExecuteOnDocumentCreated`) 점검 필요.
3. **[높음] 미니 팝업 프리뷰 OS `Escape` 닫기 미동작 (`2-4`)**: `browser_open_preview` 직후 OS `Escape`를 입력해도 프리뷰 세션이 닫히지 않음 (`closeAfterEsc={"success":true}`).
4. **[중간] 접힌 탭 그룹 재시작 시 `lastActiveTabId` 누락 (`1-4`)**: `browser_get_tabs` 복원 응답에서 `isCollapsed=true`는 유지되지만 `lastActiveTabId=undefined`.
5. **[중간] `dock` 탭 스위처 버튼 클릭 미오픈 (`1-3`)**: `audit.1`에서 `dock` 창 `button[title="탭 스위처 (Ctrl+Tab)"]` 클릭 후 5초 내 스위처 카드 미노출 (직전 `1-2` 실패 상태 영향 또는 포커스/이벤트 경합 여부 확인 필요).

---

## 4. `wdio` 출력 요약 및 런타임 로그 발췌

### `wdio` 최종 결과 (`npx wdio run wdio.audit.conf.ts`, `2-4` `Esc` 단언 보강 후 재실행)
```text
[0-0] audit.1-session-tabs.e2e.ts   -> 2 passing (17.7s), 3 failing
[0-1] audit.2-webview-split.e2e.ts  -> 3 passing (25.9s), 2 failing
[0-2] audit.3-nav-theme-context.e2e.ts -> 4 passing (18.6s)
[0-3] audit.4-internal-pages.e2e.ts -> 1 passing (7.1s), 1 failing
[0-4] audit.5-ai-overlay-observe.e2e.ts -> 1 passing (6.7s)

Spec Files: 2 passed, 3 failed, 5 total (100% completed) in 00:01:25
```

### 런타임 로그 발췌 (`%APPDATA%\com.glance.browser\logs\glance-runtime.log` 종료 직전 flush 확인)
```json
{"timestamp":"2026-12-20T10:21:01.241819700+00:00","layer":"backend","level":"INFO","traceId":"ec13378e-b655-418d-a656-fa17df1861bd","target":"browser::controller","message":"browser_get_tabs 성공 params={} result=tabCount=18,groupCount=1 elapsedMs=1"}
{"timestamp":"2026-12-20T10:21:01.243544100+00:00","layer":"frontend","windowLabel":"dock","level":"INFO","traceId":"ipc-86e3f698-51c2-496a-9565-f5d38ac9cb54","target":"frontend::ipc_client","message":"ok cmd=browser_sync_dock_window elapsedMs=18"}
{"timestamp":"2026-12-20T10:21:01.244697700+00:00","layer":"frontend","windowLabel":"main","level":"INFO","traceId":"ipc-d5bad732-c4f0-4a5e-9fb3-d350d3ff4323","target":"frontend::ipc_client","message":"ok cmd=settings_list_site_permissions elapsedMs=19"}
{"timestamp":"2026-12-20T10:21:01.245617700+00:00","layer":"backend","level":"INFO","traceId":"a555b559-fd4e-4fa0-b37a-caaaf82687e7","target":"browser::controller","message":"browser_list_downloads 성공 params=cursor=None,limit=30 result=count=0,hasMore=false elapsedMs=19"}
{"timestamp":"2026-12-20T10:21:01.283432400+00:00","layer":"backend","level":"INFO","traceId":"7d20988a-dd3d-4b00-8516-292702e471d0","target":"browser::controller","message":"browser_sync_dock_window 성공 params=width=350,height=56,visible=true result=success=true elapsedMs=0"}
```
- **로그 무결성 확인**: `ERROR` **0건**, 평문 시크릿(`sk-*`/`AIza*`) **0건**, `traceId`·`layer`·`windowLabel`·`params`·`result`·`elapsedMs` 정상 기록, 유휴 3초 스팸 **0건**, 종료 시 백그라운드 로그 스레드 flush 확인 완료.
