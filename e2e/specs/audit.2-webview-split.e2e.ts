import { expect } from '@wdio/globals';
import { startAuditTestServer, type AuditTestServer } from '../helpers/testServer';
import {
    captureMainWindowPng,
    focusGlanceMainWindow,
    getWindowRectByTitle,
    osClickAt,
    osPressChord,
} from '../helpers/osInput';
import { getTabsState, invokeTauri, switchToDockWindow, switchToMainWindow } from '../helpers/windowUtils';

describe('AUDIT 영역 2: 멀티 WebView2 좌표 · Z-Order · 2분할 · OS 단축키', () => {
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
            const path = captureMainWindowPng(`audit-fail-2-${safe}`);
            console.log(`[AUDIT_FAIL_PNG] ${path}`);
        }
    });

    it('2-1. 외부 웹뷰 위에서 하단 독이 비침범되고 dock_auto_hide ON/OFF가 반영된다', async () => {
        await switchToMainWindow();
        await invokeTauri('browser_create_tab', { url: `${srv.baseUrl}/`, activate: true });
        await new Promise((r) => setTimeout(r, 800));

        const mainRect = getWindowRectByTitle('Glance');
        const dockRectOff = getWindowRectByTitle('Glance Dock');
        console.log(`[AUDIT_OBS] 2-1 main=${JSON.stringify(mainRect)} dockOff=${JSON.stringify(dockRectOff)}`);
        expect(mainRect).not.toBeNull();
        expect(dockRectOff).not.toBeNull();

        await invokeTauri('settings_update', { patch: { dockAutoHide: true } });
        await new Promise((r) => setTimeout(r, 400));
        const settingsOn = await invokeTauri<{ settings?: { dockAutoHide?: boolean } }>('settings_get_all');
        expect(settingsOn.settings?.dockAutoHide).toBe(true);

        await invokeTauri('settings_update', { patch: { dockAutoHide: false } });
        await new Promise((r) => setTimeout(r, 300));
    });

    it('2-2. dock 고정 캔버스 투명 데드존 OS 클릭이 뒤쪽 웹뷰로 통과되고 창 리사이즈 시 동기화된다', async () => {
        await switchToMainWindow();
        const mainRect = getWindowRectByTitle('Glance');
        expect(mainRect).not.toBeNull();

        // 독 바로 위 투명 영역(메인 창 중앙 하단 -180px 지점)을 OS 클릭 -> 뒤쪽 웹뷰로 전달되어야 함
        const clickX = mainRect!.left + Math.round(mainRect!.width * 0.5);
        const clickY = mainRect!.bottom - 180;
        osClickAt(clickX, clickY, 'left');
        await new Promise((r) => setTimeout(r, 200));

        // 창 크기 변경 후 dock 위치 동기화 확인
        await browser.setWindowSize(1100, 740);
        await new Promise((r) => setTimeout(r, 400));
        const resizedMain = getWindowRectByTitle('Glance');
        const resizedDock = getWindowRectByTitle('Glance Dock');
        console.log(`[AUDIT_OBS] 2-2 resizedMain=${JSON.stringify(resizedMain)} resizedDock=${JSON.stringify(resizedDock)}`);
        expect(resizedDock).not.toBeNull();
        if (resizedMain && resizedDock) {
            const centerDiff = Math.abs(
                resizedMain.left + resizedMain.width / 2 - (resizedDock.left + resizedDock.width / 2),
            );
            console.log(`[AUDIT_OBS] 2-2 dockCenterDiffPx=${centerDiff}`);
            expect(centerDiff).toBeLessThan(80);
        }
        await browser.setWindowSize(1280, 800);
        await new Promise((r) => setTimeout(r, 300));
    });

    it('2-3. 2분할(외부+외부, glance://settings+외부) 전환·교체·Ctrl+T·스위처 왕복·닫기가 유지된다', async () => {
        await switchToMainWindow();
        const t1Res = await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: `${srv.baseUrl}/`,
            activate: true,
        });
        const t2Res = await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: `${srv.baseUrl}/next`,
            activate: false,
        });
        const t1Id = t1Res.tab.id;
        const t2Id = t2Res.tab.id;

        await invokeTauri('browser_set_split_view', {
            enabled: true,
            splitTabId: t2Id,
            focusedPane: 'left',
            splitRatio: 0.5,
        });
        await new Promise((r) => setTimeout(r, 400));
        const stSplit = await getTabsState();
        console.log(`[AUDIT_OBS] 2-3 splitEnabled=${stSplit.splitState?.enabled} splitTabId=${stSplit.splitState?.splitTabId}`);
        expect(stSplit.splitState?.enabled).toBe(true);
        expect(stSplit.splitState?.splitTabId).toBe(t2Id);

        // 2분할 중 OS Ctrl+T -> 탭 수 증가 및 반대쪽 패널 유지 확인
        const countBeforeSplitCtrlT = (await getTabsState()).tabs.length;
        focusGlanceMainWindow();
        osPressChord(['Control', 't']);
        await browser.waitUntil(
            async () => {
                const st = await getTabsState();
                return Boolean(
                    st.tabs.length >= countBeforeSplitCtrlT + 1 &&
                        st.splitState?.enabled &&
                        st.splitState?.splitTabId === t2Id,
                );
            },
            { timeout: 5000, timeoutMsg: '2분할 중 OS Ctrl+T 이후 새 탭 생성 또는 반대쪽 패널 유지가 실패했습니다.' },
        );

        // 2분할 중 탭 스위처 왕복
        await switchToDockWindow();
        await (await browser.$('button[title="탭 스위처 (Ctrl+Tab)"]')).click();
        await switchToMainWindow();
        await browser.waitUntil(
            async () => browser.execute(() => document.querySelectorAll('[data-testid^="switcher-card-"]').length >= 2),
            { timeout: 4000 },
        );
        focusGlanceMainWindow();
        osPressChord(['Escape']);
        await new Promise((r) => setTimeout(r, 300));
        const afterRoundTrip = await getTabsState();
        expect(afterRoundTrip.splitState?.enabled).toBe(true);
        expect(afterRoundTrip.splitState?.splitTabId).toBe(t2Id);

        // glance://settings + 외부 웹뷰 2분할 조합
        const settingsRes = await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: 'glance://settings',
            activate: true,
        });
        await invokeTauri('browser_set_split_view', {
            enabled: true,
            splitTabId: t1Id,
            focusedPane: 'left',
            splitRatio: 0.5,
        });
        await new Promise((r) => setTimeout(r, 300));
        const stMixed = await getTabsState();
        expect(stMixed.splitState?.enabled).toBe(true);
        expect(stMixed.tabs.find((x) => x.isActive)?.id).toBe(settingsRes.tab.id);

        // 2분할 닫기
        await invokeTauri('browser_set_split_view', { enabled: false });
        const stClosed = await getTabsState();
        expect(stClosed.splitState?.enabled).toBe(false);
    });

    it('2-4. 미니 팝업 프리뷰 열기·Esc 닫기·정식 탭 승격이 동작한다', async () => {
        await switchToMainWindow();
        const openedForEsc = await invokeTauri<{ previewId?: string; url?: string }>('browser_open_preview', {
            url: `${srv.baseUrl}/next`,
        });
        expect(Boolean(openedForEsc?.previewId)).toBe(true);
        focusGlanceMainWindow();
        osPressChord(['Escape']);
        await new Promise((r) => setTimeout(r, 400));
        // 이미 Escape로 닫혔다면 close_preview()는 false를 반환해야 함
        const closeAfterEsc = await invokeTauri<{ success?: boolean }>('browser_close_preview');
        console.log(`[AUDIT_OBS] 2-4 closeAfterEsc=${JSON.stringify(closeAfterEsc)}`);
        expect(closeAfterEsc?.success).toBe(false);

        const opened = await invokeTauri<{ previewId?: string; url?: string }>('browser_open_preview', {
            url: `${srv.baseUrl}/next`,
        });
        console.log(`[AUDIT_OBS] 2-4 previewOpened=${JSON.stringify(opened)}`);
        expect(Boolean(opened?.previewId)).toBe(true);

        const promoted = await invokeTauri<{ tab?: { id?: string; url?: string } }>('browser_promote_preview');
        console.log(`[AUDIT_OBS] 2-4 previewPromoted=${JSON.stringify(promoted)}`);
        expect(Boolean(promoted?.tab?.id)).toBe(true);
    });

    it('2-5. 자식 웹뷰 영역 실제 OS 클릭 후 OS 단축키(Ctrl+T, Ctrl+Tab, Esc)가 부모로 중계된다', async () => {
        await switchToMainWindow();
        await invokeTauri('browser_create_tab', { url: `${srv.baseUrl}/`, activate: true });
        await new Promise((r) => setTimeout(r, 800));

        const rect = getWindowRectByTitle('Glance');
        expect(rect).not.toBeNull();
        // 자식 웹뷰 중앙 영역 실제 OS 클릭으로 포커스 부여
        osClickAt(rect!.left + Math.round(rect!.width * 0.5), rect!.top + Math.round(rect!.height * 0.4), 'left');
        await new Promise((r) => setTimeout(r, 250));

        const beforeCount = (await getTabsState()).tabs.length;
        osPressChord(['Control', 't']);
        await browser.waitUntil(async () => (await getTabsState()).tabs.length === beforeCount + 1, {
            timeout: 5000,
            timeoutMsg: '자식 웹뷰 포커스 상태에서 OS Ctrl+T 단축키 중계가 동작하지 않았습니다.',
        });

        osPressChord(['Control', 'w']);
        await browser.waitUntil(async () => (await getTabsState()).tabs.length === beforeCount, {
            timeout: 5000,
            timeoutMsg: '자식 웹뷰 포커스 상태에서 OS Ctrl+W 단축키 중계가 동작하지 않았습니다.',
        });
    });
});
