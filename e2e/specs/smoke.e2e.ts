import { expect } from '@wdio/globals';
import { startAuditTestServer, type AuditTestServer } from '../helpers/testServer';
import {
    getTabsState,
    invokeTauri,
    switchToDockWindow,
    switchToMainWindow,
    switchToSplitBarRightWindow,
} from '../helpers/windowUtils';

describe('Glance Desktop E2E Smoke (DB 격리 + 실제 OS 입력)', () => {
    let srv: AuditTestServer;

    before(async () => {
        srv = await startAuditTestServer();
        await switchToMainWindow();
    });

    after(async () => {
        await srv.close();
    });

    it('1. 빈 DB 초기 부팅 시 유령 창 없이 빈 새 탭 1개로 진입한다', async () => {
        const handles = await browser.getWindowHandles();
        expect(handles.length).toBeLessThanOrEqual(6);

        await switchToMainWindow();
        await browser.waitUntil(async () => (await getTabsState()).tabs.length >= 1, {
            timeout: 8000,
            timeoutMsg: '빈 DB 초기 부팅 후 기본 새 탭이 생성되지 않았습니다.',
        });
        const state = await getTabsState();
        expect(state.tabs.length).toBe(1);
        expect(state.tabs[0]?.url).toBe('about:blank');
    });

    it('2. glance://downloads 탭 생성·활성화 시 본문이 빈 화면 없이 즉시 렌더링된다 (4-2)', async () => {
        await switchToMainWindow();
        await invokeTauri('browser_create_tab', { url: 'glance://downloads', activate: true });
        await browser.waitUntil(
            async () => browser.execute(() => document.body.innerText.includes('다운로드')),
            { timeout: 6000, timeoutMsg: 'glance://downloads 내부 페이지가 즉시 렌더링되지 않았습니다.' },
        );
    });

    it('3. 접힌 탭 그룹 재시작 복원 시 isCollapsed와 lastActiveTabId가 모두 유지된다 (1-4)', async () => {
        await switchToMainWindow();
        const homeRes = await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: `${srv.baseUrl}/`,
            activate: true,
        });
        const nextRes = await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: `${srv.baseUrl}/next`,
            activate: false,
        });
        const groupRes = await invokeTauri<{ group: { id: string } }>('browser_upsert_tab_group', {
            name: 'SmokeGroup',
            color: '#2563EB',
            isCollapsed: true,
        });
        await invokeTauri('browser_assign_tab_group', { tabId: nextRes.tab.id, groupId: groupRes.group.id });
        await browser.waitUntil(
            async () => {
                const st = await getTabsState();
                const t = st.tabs.find((x) => x.id === homeRes.tab.id);
                return Boolean(t && t.title && t.title !== t.url);
            },
            { timeout: 6000, timeoutMsg: '외부 탭 문서 제목(Glance Audit Home)이 반영되지 않았습니다.' },
        );

        await browser.reloadSession();
        await switchToMainWindow();
        await browser.waitUntil(async () => (await getTabsState()).tabs.length >= 2, {
            timeout: 10000,
        });
        const restored = await getTabsState();
        const grp = restored.groups.find((g) => g.name === 'SmokeGroup');
        expect(grp?.isCollapsed).toBe(true);
        expect(grp?.lastActiveTabId).toBe(nextRes.tab.id);
    });

    it('4. dock 탭 스위처 버튼 클릭 시 스위처가 열리고 네이티브 카드·탭 제목이 표시된다 (1-3, 9)', async () => {
        await switchToMainWindow();
        await invokeTauri('browser_create_tab', { url: 'glance://settings', activate: false });

        await switchToDockWindow();
        const switcherBtn = await browser.$('button[title="탭 스위처 (Ctrl+Tab)"]');
        await switcherBtn.waitForExist({ timeout: 5000 });
        await switcherBtn.click();

        await switchToMainWindow();
        await browser.waitUntil(
            async () =>
                browser.execute(() => document.querySelectorAll('[data-testid^="switcher-card-"]').length >= 2),
            { timeout: 5000, timeoutMsg: 'dock 탭 스위처 버튼 클릭으로 스위처가 열리지 않았습니다.' },
        );
        const text = await browser.execute(() => document.body.innerText);
        expect(text).toContain('글랜스 설정');
        expect(text).toContain('다운로드');

        await browser.keys('Escape');
        await browser.waitUntil(
            async () => browser.execute(() => document.querySelectorAll('[data-testid^="switcher-card-"]').length === 0),
            { timeout: 4000, timeoutMsg: 'Escape로 탭 스위처가 닫히지 않았습니다.' },
        );
    });

    it('5. 미니 팝업 프리뷰 오픈 후 Escape 입력 시 프리뷰 세션이 완전히 닫힌다 (2-4)', async () => {
        await switchToMainWindow();
        const opened = await invokeTauri<{ previewId?: string }>('browser_open_preview', {
            url: `${srv.baseUrl}/next`,
        });
        expect(Boolean(opened?.previewId)).toBe(true);

        await browser.keys('Escape');
        await new Promise((r) => setTimeout(r, 400));

        const closeRes = await invokeTauri<{ success?: boolean }>('browser_close_preview');
        expect(closeRes?.success).toBe(false);
    });

    it('6. 2분할 경계선 표시 및 혼합 조합 교체(Swap)·X 닫기가 정상 동작한다 (6, 7, 8)', async () => {
        await switchToMainWindow();
        const extTab = await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: `${srv.baseUrl}/`,
            activate: true,
        });
        await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: 'glance://settings',
            activate: false,
        });
        // 실제 dock ··· 메뉴의 '화면 분할' 버튼으로 2분할 진입 (UI-스토어-IPC 실동선 검증)
        await switchToDockWindow();
        const moreBtn = await browser.$('button[title="더보기"]');
        if (!(await browser.execute(() => Boolean(document.querySelector('[data-testid="dock-more-menu"]'))))) {
            await moreBtn.click();
        }
        await browser.waitUntil(
            async () => browser.execute(() => Boolean(document.querySelector('[data-testid="dock-more-menu"]'))),
            { timeout: 3000, timeoutMsg: '다크 모드 dock 더보기 메뉴가 열리지 않았습니다.' },
        );
        await browser.waitUntil(
            async () =>
                browser.execute(() => {
                    const btns = Array.from(document.querySelectorAll('[data-testid="dock-more-menu"] button'));
                    const splitBtn = btns.find((b) => b.textContent?.includes('화면 분할'));
                    if (splitBtn) {
                        (splitBtn as HTMLButtonElement).click();
                        return true;
                    }
                    return false;
                }),
            { timeout: 4000, timeoutMsg: 'dock 더보기 메뉴에서 화면 분할 버튼을 찾지 못했습니다.' },
        );
        await switchToMainWindow();

        await browser.waitUntil(
            async () =>
                browser.execute(
                    () =>
                        Boolean(document.querySelector('[data-testid="split-divider"]')) &&
                        !document.querySelector('[data-testid="split-header-left"]') &&
                        !document.querySelector('[data-testid="split-header-right"]'),
                ),
            {
                timeout: 5000,
                timeoutMsg: '2분할 경계선(divider)이 없거나 32px DOM 헤더가 남아 있습니다.',
            },
        );

        const initialSplit = await getTabsState();
        const initialLeftId = initialSplit.tabs.find((t) => t.isActive)?.id;
        const initialRightId = initialSplit.splitState?.splitTabId;
        expect(initialSplit.splitState?.enabled).toBe(true);
        expect(Boolean(extTab.tab.id)).toBe(true);

        // 백엔드 오버레이 split_bar_right 창에서 [탭 변경] 클릭 -> 분할 선택 모드 오픈 & 중복 제외 확인
        const foundRightBar = await switchToSplitBarRightWindow();
        expect(foundRightBar).toBe(true);
        await browser.waitUntil(
            async () =>
                browser.execute(() => Boolean(document.querySelector('[data-testid="split-change-tab-right"]'))),
            { timeout: 4000, timeoutMsg: 'split_bar_right 창의 [탭 변경] 버튼이 렌더링되지 않았습니다.' },
        );
        await browser.execute(() => {
            const btn = document.querySelector('[data-testid="split-change-tab-right"]') as HTMLButtonElement | null;
            btn?.click();
        });
        await switchToMainWindow();
        await browser.waitUntil(
            async () =>
                browser.execute(() => Boolean(document.querySelector('[data-testid="switcher-split-picker-banner"]'))),
            { timeout: 4000, timeoutMsg: '분할 선택 모드 배너가 표시되지 않았습니다.' },
        );
        const pickerIds = await browser.execute(() =>
            Array.from(document.querySelectorAll('[data-testid^="switcher-card-"]')).map((el) =>
                el.getAttribute('data-testid')?.replace('switcher-card-', '') ?? '',
            ),
        );
        expect(pickerIds.includes(initialLeftId ?? '__none__')).toBe(false);
        expect(pickerIds.includes(initialRightId ?? '__none__')).toBe(false);
        await browser.keys('Escape');
        await browser.waitUntil(
            async () =>
                browser.execute(() => !document.querySelector('[data-testid="switcher-split-picker-banner"]')),
            { timeout: 4000 },
        );

        // split_bar_right 좌우 교체(Swap) 버튼 클릭 후 백엔드 active/split 탭이 서로 교체되었는지 확인
        await switchToSplitBarRightWindow();
        await browser.execute(() => {
            const btn = document.querySelector('[data-testid="split-swap-right"]') as HTMLButtonElement | null;
            btn?.click();
        });
        await switchToMainWindow();
        await browser.waitUntil(
            async () => {
                const st = await getTabsState();
                return Boolean(st.splitState?.enabled && st.splitState?.splitTabId === initialLeftId);
            },
            { timeout: 5000, timeoutMsg: '2분할 교체(Swap) 후 백엔드 탭 배치가 갱신되지 않았습니다.' },
        );

        // split_bar_right 분할 닫기(X) 버튼 클릭 후 단일 모드로 복귀 확인
        await switchToSplitBarRightWindow();
        await browser.execute(() => {
            const btn = document.querySelector('[data-testid="split-close-right"]') as HTMLButtonElement | null;
            btn?.click();
        });
        await switchToMainWindow();
        await browser.waitUntil(
            async () => !(await getTabsState()).splitState?.enabled,
            { timeout: 5000, timeoutMsg: '2분할 X 닫기 후 분할 모드가 해제되지 않았습니다.' },
        );
    });

    it('7. 다크 모드 dock ··· 더보기 대비 및 독 주소창 자동완성 ArrowDown+Enter 이동이 동작한다', async () => {
        await switchToMainWindow();
        await invokeTauri('settings_update', { patch: { theme: 'dark' } });
        await new Promise((r) => setTimeout(r, 250));

        await switchToDockWindow();
        const moreBtn = await browser.$('button[title="더보기"]');
        if (!(await browser.execute(() => Boolean(document.querySelector('[data-testid="dock-more-menu"]'))))) {
            await moreBtn.click();
        }
        await browser.waitUntil(
            async () => browser.execute(() => Boolean(document.querySelector('[data-testid="dock-more-menu"]'))),
            { timeout: 3000, timeoutMsg: '다크 모드 dock 더보기 메뉴가 열리지 않았습니다.' },
        );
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
        expect(contrast).not.toBeNull();
        expect(contrast!.diff).toBeGreaterThan(100);
        await browser.keys('Escape');

        // 실제 도메인 버튼 클릭으로 주소 입력창 확장 (window.dispatchEvent 미사용)
        await browser.execute(() => {
            const btns = Array.from(document.querySelectorAll('button'));
            const domainBtn = btns.find((b) => b.className.includes('max-w-[175px]'));
            domainBtn?.click();
        });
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
                const active = (await getTabsState()).tabs.find((t) => t.isActive);
                return Boolean(active?.url?.includes('127.0.0.1'));
            },
            { timeout: 5000, timeoutMsg: '자동완성 ArrowDown+Enter 이동이 반영되지 않았습니다.' },
        );
    });

    it('8. 외부 페이지 우클릭 close_tab 액션이 실제 탭 닫기(browser_close_tab)로 이어진다', async () => {
        await switchToMainWindow();
        const created = await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: `${srv.baseUrl}/next`,
            activate: true,
        });
        const targetId = created.tab.id;

        await invokeTauri('browser_dispatch_context_menu_action', {
            tabId: targetId,
            action: 'close_tab',
            linkUrl: null,
            imageUrl: null,
        });

        await browser.waitUntil(
            async () => !(await getTabsState()).tabs.some((t) => t.id === targetId),
            { timeout: 5000, timeoutMsg: '우클릭 close_tab 액션으로 탭이 닫히지 않았습니다.' },
        );
    });
});
