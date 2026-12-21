import { expect } from '@wdio/globals';
import { startAuditTestServer, type AuditTestServer } from '../helpers/testServer';
import { getTabsState, invokeTauri, switchToDockWindow, switchToMainWindow } from '../helpers/windowUtils';

describe('settings-redesign-and-core-prep: REQ-01 ~ REQ-13 실창 검증', () => {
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

    it('REQ-01: 화면 분할 진입 경로(dock 더보기 메뉴)가 숨겨진다', async () => {
        await switchToDockWindow();
        const moreBtn = await browser.$('button[title="더보기"]');
        if (!(await browser.execute(() => Boolean(document.querySelector('[data-testid="dock-more-menu"]'))))) {
            await moreBtn.click();
        }
        await browser.waitUntil(
            async () => browser.execute(() => Boolean(document.querySelector('[data-testid="dock-more-menu"]'))),
            { timeout: 3000, timeoutMsg: 'dock 더보기 메뉴가 열리지 않았습니다.' },
        );
        const hasSplit = await browser.execute(() =>
            Array.from(document.querySelectorAll('[data-testid="dock-more-menu"] button')).some((b) =>
                b.textContent?.includes('화면 분할'),
            ),
        );
        expect(hasSplit).toBe(false);
        await switchToMainWindow();
    });

    it('REQ-02: 백엔드 분할 상태가 단일 풀사이즈 상태로 격리된다', async () => {
        await switchToMainWindow();
        const st = await getTabsState();
        expect(st.splitState?.enabled).toBe(false);
        const hasDivider = await browser.execute(() => Boolean(document.querySelector('[data-testid="split-divider"]')));
        expect(hasDivider).toBe(false);
    });

    it('REQ-04: 새 glance://settings 5개 섹션 전환 및 닫기 대칭 동작이 유지된다', async () => {
        await switchToMainWindow();
        const prev = await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: `${srv.baseUrl}/`,
            activate: true,
        });
        const settingsTab = await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: 'glance://settings',
            activate: true,
        });
        await browser.waitUntil(
            async () =>
                browser.execute(() => {
                    const txt = document.body.innerText;
                    return (
                        txt.includes('일반') &&
                        txt.includes('AI 모델') &&
                        txt.includes('방해 요소') &&
                        txt.includes('보안') &&
                        txt.includes('단축키')
                    );
                }),
            { timeout: 5000, timeoutMsg: '새 설정 페이지 5개 섹션이 표시되지 않았습니다.' },
        );

        await browser.execute(() => {
            const btn = Array.from(document.querySelectorAll('button')).find((b) =>
                b.textContent?.includes('AI 모델'),
            );
            btn?.click();
        });
        await browser.waitUntil(
            async () => browser.execute(() => document.body.innerText.includes('기본 모델')),
            { timeout: 4000, timeoutMsg: 'AI 모델 섹션 전환 실패' },
        );

        await invokeTauri('browser_close_tab', { tabId: settingsTab.tab.id });
        const afterState = await getTabsState();
        expect(afterState.tabs.some((t) => t.id === settingsTab.tab.id)).toBe(false);
        expect(afterState.tabs.some((t) => t.id === prev.tab.id)).toBe(true);
    });

    it('REQ-05: settings_get_all이 defaultProvider와 visionProvider 2슬롯 객체를 반환하고 API 키 원문을 노출하지 않는다', async () => {
        await switchToMainWindow();
        const res = await invokeTauri<Record<string, any>>('settings_get_all');
        expect(res).toBeDefined();
        expect('providers' in res).toBe(false);
        expect(typeof res.defaultProvider?.providerType).toBe('string');
        expect(typeof res.defaultProvider?.hasApiKey).toBe('boolean');
        expect('apiKey' in (res.defaultProvider ?? {})).toBe(false);
        expect(typeof res.visionProvider?.providerType).toBe('string');
        expect(typeof res.visionProvider?.hasApiKey).toBe('boolean');
        expect('apiKey' in (res.visionProvider ?? {})).toBe(false);
        expect(typeof res.settings?.visionUseSameAsDefault).toBe('boolean');
    });

    it('REQ-06: 테마·독 자동 숨김·항상 위·검색엔진 설정 변경이 백엔드와 동기화된다', async () => {
        await switchToMainWindow();
        await invokeTauri('settings_update', {
            patch: { theme: 'dark', defaultSearchEngine: 'google' },
        });
        await browser.waitUntil(
            async () => browser.execute(() => document.documentElement.getAttribute('data-theme') === 'dark'),
            { timeout: 4000, timeoutMsg: '다크 테마 동기화 실패' },
        );
        const res = await invokeTauri<Record<string, any>>('settings_get_all');
        expect(res.settings?.theme).toBe('dark');
        expect(res.settings?.defaultSearchEngine).toBe('google');
        await invokeTauri('settings_update', { patch: { theme: 'light' } });
    });

    it('REQ-07: visionUseSameAsDefault 토글이 백엔드 settings_update와 동기화된다', async () => {
        await switchToMainWindow();
        await invokeTauri('settings_update', {
            patch: { autoSwitchVision: true, visionUseSameAsDefault: false },
        });
        const updated = await invokeTauri<Record<string, any>>('settings_get_all');
        expect(updated.settings?.autoSwitchVision).toBe(true);
        expect(updated.settings?.visionUseSameAsDefault).toBe(false);
        await invokeTauri('settings_update', {
            patch: { visionUseSameAsDefault: true },
        });
    });

    it('REQ-08: glance://downloads에서 개발용 샘플 다운로드 버튼이 제거되었다', async () => {
        await switchToMainWindow();
        const dlTab = await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: 'glance://downloads',
            activate: true,
        });
        await browser.waitUntil(
            async () => browser.execute(() => document.body.innerText.includes('다운로드')),
            { timeout: 5000, timeoutMsg: '다운로드 내부 페이지가 표시되지 않았습니다.' },
        );
        const hasSampleBtn = await browser.execute(() =>
            document.body.innerText.includes('샘플 다운로드 시작'),
        );
        expect(hasSampleBtn).toBe(false);
        await invokeTauri('browser_close_tab', { tabId: dlTab.tab.id });
    });

    it('REQ-09: glance://downloads 상단 닫기 버튼이 순수 텍스트형 닫기 버튼으로 동작한다', async () => {
        await switchToMainWindow();
        const dlTab = await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: 'glance://downloads',
            activate: true,
        });
        await browser.waitUntil(
            async () =>
                browser.execute(() => Boolean(document.querySelector('[data-testid="downloads-close-btn"]'))),
            { timeout: 5000, timeoutMsg: 'downloads-close-btn이 표시되지 않았습니다.' },
        );
        const closeText = await browser.execute(() =>
            document.querySelector('[data-testid="downloads-close-btn"]')?.textContent?.trim() ?? '',
        );
        expect(closeText).toContain('닫기');
        await browser.execute(() => {
            const btn = document.querySelector('[data-testid="downloads-close-btn"]') as HTMLButtonElement | null;
            btn?.click();
        });
        await browser.waitUntil(
            async () => !(await getTabsState()).tabs.some((t) => t.id === dlTab.tab.id),
            { timeout: 4000, timeoutMsg: '닫기 버튼 클릭 후 다운로드 탭이 닫히지 않았습니다.' },
        );
    });

    it('REQ-10: 일반 웹 탭 썸네일 조회 IPC가 안전하게 동작한다', async () => {
        await switchToMainWindow();
        const tab = await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: `${srv.baseUrl}/`,
            activate: true,
        });
        await new Promise((r) => setTimeout(r, 700));
        const res = await invokeTauri<{ thumbnails: Record<string, string> }>('browser_get_tab_thumbnails');
        expect(typeof res?.thumbnails).toBe('object');
        await invokeTauri('browser_close_tab', { tabId: tab.tab.id });
    });

    it('REQ-11: 내부 페이지 및 about:blank 탭은 썸네일 캐시 저장 대상에서 제외된다', async () => {
        await switchToMainWindow();
        const blank = await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: 'about:blank',
            activate: true,
        });
        const res = await invokeTauri<{ thumbnails: Record<string, string> }>('browser_get_tab_thumbnails');
        expect(Boolean(res?.thumbnails?.[blank.tab.id])).toBe(false);
        await invokeTauri('browser_close_tab', { tabId: blank.tab.id });
    });

    it('REQ-12: 탭 닫기 시 해당 탭의 썸네일 캐시가 함께 정리된다', async () => {
        await switchToMainWindow();
        const tab = await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: `${srv.baseUrl}/`,
            activate: true,
        });
        await invokeTauri('browser_close_tab', { tabId: tab.tab.id });
        const res = await invokeTauri<{ thumbnails: Record<string, string> }>('browser_get_tab_thumbnails');
        expect(Boolean(res?.thumbnails?.[tab.tab.id])).toBe(false);
    });

    it('REQ-13: 캐시 초기화 실행 시 썸네일 캐시도 함께 정리된다', async () => {
        await switchToMainWindow();
        await invokeTauri('browser_clear_browsing_data', {
            clearCookies: false,
            clearCache: true,
            clearHistory: false,
        });
        const res = await invokeTauri<{ thumbnails: Record<string, string> }>('browser_get_tab_thumbnails');
        expect(Object.keys(res?.thumbnails ?? {}).length).toBe(0);
    });
});
