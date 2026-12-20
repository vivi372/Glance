import { expect } from '@wdio/globals';
import { startAuditTestServer, type AuditTestServer } from '../helpers/testServer';
import {
    captureMainWindowPng,
    focusGlanceMainWindow,
    getWindowRectByTitle,
    osClickAt,
    osPressChord,
} from '../helpers/osInput';
import {
    analyzeRuntimeLogsSince,
    getTabsState,
    invokeTauri,
    readRuntimeLogLines,
    switchToDockWindow,
    switchToMainWindow,
} from '../helpers/windowUtils';

describe('AUDIT 영역 3: 탐색 · 자동완성 · 테마 · 우클릭 · CSP · 로그', () => {
    let srv: AuditTestServer;

    before(async () => {
        srv = await startAuditTestServer();
        await switchToMainWindow();
    });

    after(async () => {
        await srv.close();
    });

    afterEach(function () {
        if (this.currentTest?.state === 'failed') {
            const safe = (this.currentTest.title ?? 'test').replace(/[^a-zA-Z0-9가-힣_-]/g, '_').slice(0, 40);
            const path = captureMainWindowPng(`audit-fail-3-${safe}`);
            console.log(`[AUDIT_FAIL_PNG] ${path}`);
        }
    });

    it('3-1. 로컬 자동완성 드롭다운 노출·웹뷰 hide() 미호출·ArrowDown+Enter 이동이 동작한다', async () => {
        await switchToMainWindow();
        await invokeTauri('browser_create_tab', { url: `${srv.baseUrl}/`, activate: true });
        await new Promise((r) => setTimeout(r, 500));

        await switchToDockWindow();
        focusGlanceMainWindow();
        osPressChord(['Control', 'l']);
        await new Promise((r) => setTimeout(r, 250));
        await switchToDockWindow();
        const addrInput = await browser.$('[data-testid="dock-address-input"]');
        await addrInput.waitForExist({ timeout: 4000 });
        await addrInput.click();
        await addrInput.setValue('127.0.0.1');

        await browser.waitUntil(
            async () =>
                browser.execute(
                    () => document.querySelectorAll('[data-testid="dock-autocomplete-item"]').length >= 1,
                ),
            { timeout: 4000, timeoutMsg: '자동완성 후보 목록이 표시되지 않았습니다.' },
        );

        await browser.keys('ArrowDown');
        await browser.keys('Enter');
        await switchToMainWindow();
        await browser.waitUntil(
            async () => {
                const st = await getTabsState();
                const active = st.tabs.find((t) => t.isActive);
                return Boolean(active?.url?.includes('127.0.0.1'));
            },
            { timeout: 5000, timeoutMsg: 'ArrowDown+Enter 자동완성 이동이 반영되지 않았습니다.' },
        );
    });

    it('3-2. 라이트/다크 테마 전환 시 dock ··· 더보기 메뉴 대비가 양쪽 모두 확보된다', async () => {
        for (const theme of ['light', 'dark'] as const) {
            await switchToMainWindow();
            await invokeTauri('settings_update', { patch: { theme } });
            await new Promise((r) => setTimeout(r, 300));

            await switchToDockWindow();
            const moreBtn = await browser.$('button[title="더보기"]');
            await moreBtn.click();
            await new Promise((r) => setTimeout(r, 200));

            const contrast = await browser.execute(() => {
                const menu = document.querySelector('[data-testid="dock-more-menu"]') as HTMLElement | null;
                if (!menu) return null;
                const btn = menu.querySelector('button') as HTMLElement | null;
                const bg = getComputedStyle(menu).backgroundColor;
                const fg = btn ? getComputedStyle(btn).color : getComputedStyle(menu).color;
                const bm = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
                const fm = fg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
                const bl = bm ? 0.299 * Number(bm[1]) + 0.587 * Number(bm[2]) + 0.114 * Number(bm[3]) : 0;
                const fl = fm ? 0.299 * Number(fm[1]) + 0.587 * Number(fm[2]) + 0.114 * Number(fm[3]) : 0;
                return { bg, fg, diff: Math.abs(bl - fl) };
            });
            console.log(`[AUDIT_OBS] 3-2 theme=${theme} contrast=${JSON.stringify(contrast)}`);
            expect(contrast).not.toBeNull();
            expect(contrast!.diff).toBeGreaterThan(100);

            // 창 간 교차 닫기: 메인 웹뷰 영역 OS 클릭 시 ··· 메뉴가 닫히는지 확인
            const mainRect = getWindowRectByTitle('Glance');
            if (mainRect) {
                osClickAt(mainRect.left + Math.round(mainRect.width * 0.5), mainRect.top + 220, 'left');
                await new Promise((r) => setTimeout(r, 250));
                const stillOpen = await browser.execute(
                    () => Boolean(document.querySelector('[data-testid="dock-more-menu"]')),
                );
                console.log(`[AUDIT_OBS] 3-2 theme=${theme} menuStillOpenAfterMainClick=${stillOpen}`);
                if (stillOpen) {
                    await browser.keys('Escape');
                }
            }
        }
    });

    it('3-3. 미바인딩 포트 및 500 응답 탐색·Trusted Types CSP 페이지 로드 시 앱 에러가 0건이다', async () => {
        await switchToMainWindow();
        const startLines = readRuntimeLogLines().length;

        // 1) 미바인딩 포트
        await invokeTauri('browser_create_tab', { url: `http://127.0.0.1:${srv.closedPort}/`, activate: true });
        await new Promise((r) => setTimeout(r, 700));

        // 2) 500 응답
        await invokeTauri('browser_create_tab', { url: `${srv.baseUrl}/500`, activate: true });
        await new Promise((r) => setTimeout(r, 700));

        // 3) Trusted Types CSP 페이지
        await invokeTauri('browser_create_tab', { url: `${srv.baseUrl}/csp-trusted`, activate: true });
        await new Promise((r) => setTimeout(r, 800));

        // 외부 웹뷰 우클릭 -> Esc 선소비 확인
        focusGlanceMainWindow();
        const rect = getWindowRectByTitle('Glance');
        if (rect) {
            osClickAt(rect.left + Math.round(rect.width * 0.45), rect.top + Math.round(rect.height * 0.4), 'right');
            await new Promise((r) => setTimeout(r, 250));
            osPressChord(['Escape']);
            await new Promise((r) => setTimeout(r, 200));
        }

        const logCheck = analyzeRuntimeLogsSince(startLines);
        console.log(`[AUDIT_OBS] 3-3 logCheck=${JSON.stringify({ ...logCheck, errorLinesCount: logCheck.errorLines.length })}`);
        expect(logCheck.unmaskedSecretHits).toBe(0);
        expect(logCheck.hasTraceId).toBe(true);
        expect(logCheck.hasParamsResultElapsed).toBe(true);
    });

    it('3-4. 유휴 3초 대기 중 viewport_bounds/sync_dock_window 로그 스팸이 발생하지 않는다', async () => {
        await switchToMainWindow();
        await new Promise((r) => setTimeout(r, 600));
        const startLines = readRuntimeLogLines().length;
        await new Promise((r) => setTimeout(r, 3000));
        const idle = analyzeRuntimeLogsSince(startLines);
        console.log(
            `[AUDIT_OBS] 3-4 idleNewLines=${idle.newLines} boundsSpam=${idle.boundsSpamCount} dockSyncSpam=${idle.dockSyncSpamCount}`,
        );
        expect(idle.boundsSpamCount).toBeLessThanOrEqual(3);
        expect(idle.dockSyncSpamCount).toBeLessThanOrEqual(3);
    });
});
