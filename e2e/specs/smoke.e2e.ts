/**
 * Glance Tauri E2E 스모크 테스트 템플릿 (Unit 1 이후 실제 바이너리 빌드 시 활성화)
 *
 * 실행 방법:
 *   npm run test:e2e
 *   (또는 npx wdio run wdio.conf.ts)
 *
 * 전제 조건:
 *   1. `src-tauri/target/debug/glance.exe` (또는 TAURI_APP_BINARY)가 빌드되어 있어야 합니다.
 *   2. `tauri.conf.json`의 `app.withGlobalTauri`가 true여야 `browser.tauri.execute()`가 동작합니다.
 */
describe('Glance Desktop E2E Smoke', () => {
    it('앱 메인 창이 정상적으로 렌더링되고 타이틀을 반환한다', async () => {
        const title = await browser.getTitle();
        expect(typeof title).toBe('string');
    });

    it('browser.tauri.execute()를 통해 Rust IPC 호출이 가능하다', async () => {
        // TODO(Unit 1): 실제 등록된 Tauri 커맨드(예: settings_get 등)로 교체해 검증
        const hasTauriGlobal = await browser.execute(() => {
            return typeof (window as unknown as { __TAURI__?: unknown }).__TAURI__ !== 'undefined';
        });
        expect(hasTauriGlobal).toBe(true);
    });
});
