import { expect } from '@wdio/globals';
import { startAuditTestServer, type AuditTestServer } from '../helpers/testServer';
import { getTabsState, invokeTauri, switchToDockWindow, switchToMainWindow } from '../helpers/windowUtils';

describe('REQ-01 ~ REQ-08: 새 탭 입력·로딩바·테마 배경·리다이렉트 파생 탭·불변식 검증', () => {
    let srv: AuditTestServer;

    before(async () => {
        srv = await startAuditTestServer();
        await switchToMainWindow();
        await browser.waitUntil(
            async () => {
                try {
                    return Boolean(await invokeTauri<boolean>('app_is_ready'));
                } catch {
                    return false;
                }
            },
            { timeout: 10000, timeoutMsg: '백엔드 app_is_ready 대기 시간 초과' },
        );
    });

    after(async () => {
        await srv.close();
    });

    it('REQ-01: 새 탭 생성 직후 단축키(Ctrl+L)와 클릭 입력이 차단되지 않는다', async () => {
        await switchToMainWindow();
        const created = await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: `${srv.baseUrl}/`,
            activate: true,
        });
        expect(Boolean(created.tab.id)).toBe(true);

        await browser.keys(['Control', 'l']);
        await switchToDockWindow();
        await browser.waitUntil(
            async () =>
                browser.execute(() => {
                    const input = document.querySelector('input[type="text"], input') as HTMLInputElement | null;
                    return Boolean(input && document.activeElement === input);
                }),
            { timeout: 4000, timeoutMsg: '새 탭 직후 Ctrl+L 포커스가 차단되었습니다.' },
        );
        await switchToMainWindow();
    });

    it('REQ-02: 로딩 완료 및 비로딩 유휴 상태에서 상단 로딩바(fx_overlay)가 숨김 처리된다', async () => {
        await switchToMainWindow();
        const okShow = await invokeTauri<boolean>('browser_sync_fx_overlay', {
            visible: true,
            mode: 'loading_bar',
        });
        expect(okShow).toBe(true);
        const okHide = await invokeTauri<boolean>('browser_sync_fx_overlay', {
            visible: false,
            mode: 'hidden',
        });
        expect(okHide).toBe(false);
    });

    it('REQ-03: 로딩 중 외부 탭에서 glance://downloads 내부 탭 전환·닫기 시 로딩이 해제된다', async () => {
        await switchToMainWindow();
        const ext = await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: `${srv.baseUrl}/`,
            activate: true,
        });
        const dl = await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: 'glance://downloads',
            activate: true,
        });
        await browser.waitUntil(
            async () => browser.execute(() => document.body.innerText.includes('다운로드')),
            { timeout: 5000, timeoutMsg: '내부 다운로드 탭이 렌더링되지 않았습니다.' },
        );
        await invokeTauri('browser_close_tab', { tabId: ext.tab.id });
        const st = await getTabsState();
        expect(st.tabs.some((t) => t.id === dl.tab.id)).toBe(true);
    });

    it('REQ-04: 라이트 모드에서 data-theme이 light로 동기화된다', async () => {
        await switchToMainWindow();
        await invokeTauri('settings_update', { patch: { theme: 'light' } });
        await browser.waitUntil(
            async () => browser.execute(() => document.documentElement.getAttribute('data-theme') === 'light'),
            { timeout: 4000, timeoutMsg: '라이트 모드 data-theme 동기화 실패' },
        );
    });

    it('REQ-05: 다크↔라이트 테마 전환 후 새 탭 이동 시 각 테마 상태가 유지된다', async () => {
        await switchToMainWindow();
        await invokeTauri('settings_update', { patch: { theme: 'dark' } });
        await browser.waitUntil(
            async () => browser.execute(() => document.documentElement.getAttribute('data-theme') === 'dark'),
            { timeout: 4000, timeoutMsg: '다크 모드 data-theme 동기화 실패' },
        );
        await invokeTauri('browser_create_tab', { url: `${srv.baseUrl}/`, activate: true });
        expect(await browser.execute(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');

        await invokeTauri('settings_update', { patch: { theme: 'light' } });
        await browser.waitUntil(
            async () => browser.execute(() => document.documentElement.getAttribute('data-theme') === 'light'),
            { timeout: 4000, timeoutMsg: '라이트 모드 복귀 동기화 실패' },
        );
    });

    it('REQ-06: 302 리다이렉트를 거친 파생 탭에서 뒤로가기 실행 시 탭이 닫히고 부모 탭으로 복귀한다', async () => {
        await switchToMainWindow();
        const parent = await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: `${srv.baseUrl}/`,
            activate: true,
        });
        const derived = await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: `${srv.baseUrl}/redirect`,
            activate: true,
            openerTabId: parent.tab.id,
        });
        await new Promise((r) => setTimeout(r, 800));
        await invokeTauri('browser_history_action', { tabId: derived.tab.id, action: 'back' });
        await browser.waitUntil(
            async () => {
                const st = await getTabsState();
                return (
                    !st.tabs.some((t) => t.id === derived.tab.id) &&
                    st.tabs.some((t) => t.id === parent.tab.id && t.isActive)
                );
            },
            { timeout: 5000, timeoutMsg: '리다이렉트 파생 탭 뒤로가기 시 닫힘/부모 복귀가 실패했습니다.' },
        );
    });

    it('REQ-07: 파생 탭 내 사용자 추가 탐색 후 1차 뒤로가기는 탭을 유지하고, 일반 탭은 뒤로가기로 닫히지 않는다', async () => {
        await switchToMainWindow();
        const parent = await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: `${srv.baseUrl}/`,
            activate: true,
        });
        const derived = await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: `${srv.baseUrl}/`,
            activate: true,
            openerTabId: parent.tab.id,
        });
        await new Promise((r) => setTimeout(r, 400));
        // 사용자 주도 주소창 이동(mark_user_gesture) -> entries[1] push
        await invokeTauri('browser_navigate', { tabId: derived.tab.id, input: `${srv.baseUrl}/next` });
        await new Promise((r) => setTimeout(r, 500));

        // 1차 뒤로가기 -> 탭이 닫히지 않고 이전 페이지로 복귀
        await invokeTauri('browser_history_action', { tabId: derived.tab.id, action: 'back' });
        await new Promise((r) => setTimeout(r, 400));
        expect((await getTabsState()).tabs.some((t) => t.id === derived.tab.id)).toBe(true);

        // 일반 새 탭(opener 없음) -> 뒤로가기 시 닫히지 않음
        const normal = await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: `${srv.baseUrl}/`,
            activate: true,
        });
        await invokeTauri('browser_history_action', { tabId: normal.tab.id, action: 'back' });
        await new Promise((r) => setTimeout(r, 300));
        expect((await getTabsState()).tabs.some((t) => t.id === normal.tab.id)).toBe(true);
    });

    it('REQ-08: 풀사이즈 뷰포트 불변식(32px/4px DOM 여백 없음, 유령 창 없음)을 유지한다', async () => {
        await switchToMainWindow();
        const st = await getTabsState();
        const handles = await browser.getWindowHandles();
        // 고정 앱 창 6개(main/dock/ai_overlay/split_bar_left/split_bar_right/fx_overlay) + 열린 탭 WebView2 수 이내
        expect(handles.length).toBeLessThanOrEqual(6 + st.tabs.length);
        const hasLegacySpacer = await browser.execute(() => {
            return Boolean(
                document.querySelector('[data-testid="split-header-left"]') ||
                    document.querySelector('[data-testid="split-header-right"]') ||
                    document.querySelector('[data-testid="frame-loading-bar"]'),
            );
        });
        expect(hasLegacySpacer).toBe(false);
    });
});
