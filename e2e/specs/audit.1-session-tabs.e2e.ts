import { expect } from '@wdio/globals';
import { startAuditTestServer, type AuditTestServer } from '../helpers/testServer';
import {
    captureMainWindowPng,
    focusGlanceMainWindow,
    getWindowRectByTitle,
    osPressChord,
} from '../helpers/osInput';
import { getTabsState, invokeTauri, switchToDockWindow, switchToMainWindow } from '../helpers/windowUtils';

describe('AUDIT 영역 1: 부팅 · 세션 복원 · 탭 · 비주얼 탭 스위처', () => {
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
            const path = captureMainWindowPng(`audit-fail-1-${safe}`);
            console.log(`[AUDIT_FAIL_PNG] ${path}`);
        }
    });

    it('1-1. 빈 DB 초기 부팅 시 창 핸들 유령 창 없이 빈 새 탭 1개가 풀사이즈로 뜬다', async () => {
        const handles = await browser.getWindowHandles();
        console.log(`[AUDIT_OBS] 1-1 handles=${handles.length}`);
        expect(handles.length).toBeLessThanOrEqual(3);

        await switchToMainWindow();
        await browser.waitUntil(async () => (await getTabsState()).tabs.length >= 1, {
            timeout: 8000,
            timeoutMsg: '빈 DB 초기 부팅 후 기본 새 탭이 생성되지 않았습니다.',
        });
        const state = await getTabsState();
        console.log(`[AUDIT_OBS] 1-1 tabs=${state.tabs.length} url=${state.tabs[0]?.url}`);
        expect(state.tabs.length).toBe(1);
        expect(state.tabs[0]?.url).toBe('about:blank');

        const rect = getWindowRectByTitle('Glance');
        console.log(`[AUDIT_OBS] 1-1 mainRect=${JSON.stringify(rect)}`);
        expect(rect).not.toBeNull();
        expect(rect!.width).toBeGreaterThanOrEqual(800);
    });

    it('1-2. OS Ctrl+T / Ctrl+W / Ctrl+Shift+T 및 탭 고정(Pin)·음소거(Mute)가 동작한다', async () => {
        await switchToMainWindow();
        const focused = focusGlanceMainWindow();
        expect(focused).toBe(true);

        const before = (await getTabsState()).tabs.length;
        osPressChord(['Control', 't']);
        await browser.waitUntil(async () => (await getTabsState()).tabs.length === before + 1, {
            timeout: 5000,
            timeoutMsg: 'OS Ctrl+T로 새 탭이 생성되지 않았습니다.',
        });

        const active = (await getTabsState()).tabs.find((t) => t.isActive);
        expect(active).toBeDefined();

        // Pin / Mute IPC 상태 토글 확인
        await invokeTauri('browser_toggle_pin_tab', { tabId: active!.id });
        await invokeTauri('browser_toggle_mute_tab', { tabId: active!.id });
        const afterMeta = (await getTabsState()).tabs.find((t) => t.id === active!.id);
        expect(afterMeta?.isPinned).toBe(true);
        expect(afterMeta?.isMuted).toBe(true);
        await invokeTauri('browser_toggle_pin_tab', { tabId: active!.id });
        await invokeTauri('browser_toggle_mute_tab', { tabId: active!.id });

        // Ctrl+W 닫기
        focusGlanceMainWindow();
        osPressChord(['Control', 'w']);
        await browser.waitUntil(async () => (await getTabsState()).tabs.length === before, {
            timeout: 5000,
            timeoutMsg: 'OS Ctrl+W로 탭이 닫히지 않았습니다.',
        });

        // Ctrl+Shift+T 복구
        focusGlanceMainWindow();
        osPressChord(['Control', 'Shift', 't']);
        await browser.waitUntil(async () => (await getTabsState()).tabs.length === before + 1, {
            timeout: 5000,
            timeoutMsg: 'OS Ctrl+Shift+T로 닫은 탭이 복구되지 않았습니다.',
        });
    });

    it('1-3. 네이티브 페이지 카드(글랜스 설정·다운로드·새 탭)가 스위처에 전용 제목과 아이콘 카드로 표시된다', async () => {
        await switchToMainWindow();
        await invokeTauri('browser_create_tab', { url: 'glance://settings', activate: false });
        await invokeTauri('browser_create_tab', { url: 'glance://downloads', activate: false });

        await switchToDockWindow();
        const switcherBtn = await browser.$('button[title="탭 스위처 (Ctrl+Tab)"]');
        await switcherBtn.click();
        await switchToMainWindow();

        await browser.waitUntil(
            async () =>
                browser.execute(() => document.querySelectorAll('[data-testid^="switcher-card-"]').length >= 3),
            { timeout: 5000, timeoutMsg: '비주얼 탭 스위처 카드가 열리지 않았습니다.' },
        );

        const bodyText = await browser.execute(() => document.body.innerText);
        console.log(`[AUDIT_OBS] 1-3 switcherText=${bodyText.replace(/\s+/g, ' ').slice(0, 200)}`);
        expect(bodyText).toContain('글랜스 설정');
        expect(bodyText).toContain('다운로드');
        expect(bodyText).toContain('새 탭');

        focusGlanceMainWindow();
        osPressChord(['Escape']);
        await browser.waitUntil(
            async () => browser.execute(() => document.querySelectorAll('[data-testid^="switcher-card-"]').length === 0),
            { timeout: 4000 },
        );
    });

    it('1-4. 접힌 그룹(isCollapsed/lastActiveTabId)·Pin·Mute·활성 웹 탭 포함 재시작 세션이 복원된다', async () => {
        await switchToMainWindow();
        const homeRes = await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: `${srv.baseUrl}/`,
            activate: true,
        });
        const nextRes = await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: `${srv.baseUrl}/next`,
            activate: false,
        });
        const homeTabId = homeRes.tab.id;
        const nextTabId = nextRes.tab.id;
        const groupRes = await invokeTauri<{ group: { id: string } }>('browser_upsert_tab_group', {
            name: 'AuditGroup',
            color: '#2563EB',
            isCollapsed: true,
        });
        await invokeTauri('browser_assign_tab_group', { tabId: nextTabId, groupId: groupRes.group.id });
        await invokeTauri('browser_toggle_pin_tab', { tabId: homeTabId });
        await invokeTauri('browser_toggle_mute_tab', { tabId: homeTabId });

        await browser.waitUntil(
            async () => {
                const st = await getTabsState();
                const t = st.tabs.find((x) => x.id === homeTabId);
                return Boolean(t && t.title && t.title !== t.url);
            },
            { timeout: 6000, timeoutMsg: '활성 외부 탭 문서 제목이 반영되지 않았습니다.' },
        );

        await browser.reloadSession();
        await switchToMainWindow();

        await browser.waitUntil(async () => (await getTabsState()).tabs.length >= 2, {
            timeout: 10000,
        });
        const restored = await getTabsState();
        const rHome = restored.tabs.find((t) => t.url === `${srv.baseUrl}/`);
        const rNext = restored.tabs.find((t) => t.url === `${srv.baseUrl}/next`);
        const rGroup = restored.groups.find((g) => g.name === 'AuditGroup');
        console.log(
            `[AUDIT_OBS] 1-4 restored active=${rHome?.isActive} homeTitle=${rHome?.title} homePin=${rHome?.isPinned} nextSleeping=${rNext?.isSleeping} groupCollapsed=${rGroup?.isCollapsed} groupLastActive=${rGroup?.lastActiveTabId}`,
        );
        expect(rHome?.isActive).toBe(true);
        expect(rHome?.isPinned).toBe(true);
        expect(rHome?.isMuted).toBe(true);
        expect(rNext?.isSleeping).toBe(true);
        expect(rGroup?.isCollapsed).toBe(true);
        expect(Boolean(rGroup?.lastActiveTabId)).toBe(true);
    });

    it('1-5. glance://settings가 활성 탭인 상태로 재시작 시 내부 페이지가 즉시 표시된다', async () => {
        await switchToMainWindow();
        const st0 = await getTabsState();
        const settingsTab = st0.tabs.find((t) => t.url === 'glance://settings');
        if (settingsTab) {
            await invokeTauri('browser_activate_tab', { tabId: settingsTab.id });
        } else {
            await invokeTauri('browser_create_tab', { url: 'glance://settings', activate: true });
        }

        await browser.reloadSession();
        await switchToMainWindow();
        await browser.waitUntil(
            async () =>
                browser.execute(
                    () => document.body.innerText.includes('AI 모델') || document.body.innerText.includes('일반'),
                ),
            { timeout: 10000, timeoutMsg: '재시작 후 glance://settings 내부 페이지가 즉시 렌더링되지 않았습니다.' },
        );
    });
});
