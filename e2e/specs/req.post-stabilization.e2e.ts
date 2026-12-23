import { expect } from '@wdio/globals';
import { startAuditTestServer, type AuditTestServer } from '../helpers/testServer';
import { getTabsState, invokeTauri, switchToDockWindow, switchToMainWindow } from '../helpers/windowUtils';

describe('post-stabilization-bundle: 실제 OS 클릭 및 핵심 동작 검증', () => {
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

    it('REQ-01/08: 28px 헤더가 고정되고 실제 클릭으로 최대화·복원 버튼이 동작한다', async () => {
        await switchToMainWindow();
        const header = await browser.$('[data-testid="adaptive-app-header"]');
        await header.waitForDisplayed({ timeout: 5000 });
        const rect = await browser.execute(() => {
            const el = document.querySelector('[data-testid="adaptive-app-header"]');
            const r = el?.getBoundingClientRect();
            return { h: Math.round(r?.height ?? 0), w: Math.round(r?.width ?? 0) };
        });
        expect(rect.h).toBe(28);
        expect(rect.w).toBeGreaterThan(400);

        const maxBtn = await browser.$('[data-testid="adaptive-header-max-btn"]');
        await maxBtn.click();
        await browser.waitUntil(
            async () => (await maxBtn.getAttribute('aria-label')) === '이전 크기로 복원',
            { timeout: 4000, timeoutMsg: '헤더 최대화 버튼 실제 클릭이 동작하지 않았습니다.' },
        );
        await maxBtn.click();
        await browser.waitUntil(
            async () => (await maxBtn.getAttribute('aria-label')) === '최대화',
            { timeout: 4000, timeoutMsg: '헤더 복원 버튼 실제 클릭이 동작하지 않았습니다.' },
        );
    });

    it('REQ-04/05/06/09: 설정 AI 3종/잠금과 항상 위 코발트 핀이 실제 클릭으로 동작한다', async () => {
        await switchToMainWindow();
        const settingsTab = await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: 'glance://settings',
            activate: true,
        });
        const pinSwitch = await browser.$('button[aria-label="항상 위에 고정"]');
        await pinSwitch.waitForDisplayed({ timeout: 5000 });
        await pinSwitch.click();

        const headerPin = await browser.$('[data-testid="adaptive-header-pin-btn"]');
        await headerPin.waitForDisplayed({ timeout: 4000 });
        await headerPin.click();
        await headerPin.waitForDisplayed({ timeout: 4000, reverse: true });

        const all = await invokeTauri<Record<string, any>>('settings_get_all');
        expect(all.settings?.alwaysOnTop).toBe(false);
        expect(['google', 'anthropic', 'exaone']).toContain(all.defaultProvider?.providerType);
        expect(['google', 'anthropic', 'exaone']).toContain(all.visionProvider?.providerType);
        expect('baseUrl' in (all.defaultProvider ?? {})).toBe(false);

        const aiNav = await browser.$('button*=AI 모델');
        await aiNav.click();
        const slotBtn = await browser.$('[data-testid="ai-slot-toggle-default"]');
        await slotBtn.waitForDisplayed({ timeout: 4000 });
        await slotBtn.click();
        const saveBtn = await browser.$('[data-testid="ai-save-btn-default"]');
        await saveBtn.waitForDisplayed({ timeout: 4000 });
        expect(await saveBtn.isEnabled()).toBe(false);
        expect(await browser.$('[data-testid="ai-model-locked-default"]').isDisplayed()).toBe(true);

        await invokeTauri('browser_close_tab', { tabId: settingsTab.tab.id });
    });

    it('REQ-12: 하단 플로팅 독에 스모크 다크 글래스 클래스가 실제 적용된다', async () => {
        await switchToDockWindow();
        const pill = await browser.$('[data-testid="floating-dock-pill"]');
        await pill.waitForDisplayed({ timeout: 4000 });
        const cls = await pill.getAttribute('class');
        expect(cls).toContain('glance-glass-smoke');
        await switchToMainWindow();
    });

    it('REQ-14: 미니 프리뷰 열기 및 닫기 대칭 동작이 정상 작동한다', async () => {
        await switchToMainWindow();
        const opened = await invokeTauri<{ previewId?: string; url?: string }>('browser_open_preview', {
            url: `${srv.baseUrl}/`,
        });
        expect(Boolean(opened?.previewId)).toBe(true);
        const closed = await invokeTauri<{ success?: boolean }>('browser_close_preview');
        expect(closed?.success).toBe(true);
    });

    it('REQ-19: 비주얼 탭 스위처 카드가 순수 썸네일만 노출하고 부가 텍스트가 없다', async () => {
        await switchToMainWindow();
        const webTab = await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: `${srv.baseUrl}/`,
            activate: true,
        });
        await switchToDockWindow();
        const switcherBtn = await browser.$('button[title*="탭 스위처"]');
        await switcherBtn.waitForDisplayed({ timeout: 4000 });
        await switcherBtn.click();

        await switchToMainWindow();
        const card = await browser.$(`[data-testid="switcher-card-${webTab.tab.id}"]`);
        await card.waitForDisplayed({ timeout: 4000 });
        const cardText = await card.getText();
        expect(cardText.includes('http://')).toBe(false);
        expect(cardText.includes('127.0.0.1')).toBe(false);
        expect(cardText.includes('현재 탭')).toBe(false);
        expect(cardText.includes('번역됨')).toBe(false);

        await browser.keys('Escape');
        await invokeTauri('browser_close_tab', { tabId: webTab.tab.id });
    });

    it('REQ-21: 기존 번역 웹 프록시 진입점(browser_toggle_translate 및 [원문] 버튼)이 제거되었다', async () => {
        await switchToMainWindow();
        let failedAsNotFound = false;
        try {
            await invokeTauri('browser_toggle_translate', { tabId: 'nonexistent' });
        } catch (err) {
            failedAsNotFound = String(err).toLowerCase().includes('not found');
        }
        expect(failedAsNotFound).toBe(true);

        await switchToDockWindow();
        const hasOriginalBtn = await browser.execute(() =>
            Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.trim() === '원문'),
        );
        expect(hasOriginalBtn).toBe(false);
        await switchToMainWindow();

        const st = await getTabsState();
        expect(Array.isArray(st.tabs)).toBe(true);
    });
});
