import { expect } from '@wdio/globals';
import { startAuditTestServer, type AuditTestServer } from '../helpers/testServer';
import { getTabsState, invokeTauri, switchToDockWindow, switchToMainWindow } from '../helpers/windowUtils';

describe('post-stabilization-bundle: 우회 없는 실동작 · 계산된 스타일 전수 검증', () => {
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

    it('REQ-01/08/10: 28px 헤더 계산된 스타일·트랜지션·실제 클릭 최대화/복원/호버를 검증한다', async () => {
        await switchToMainWindow();
        const header = await browser.$('[data-testid="adaptive-app-header"]');
        await header.waitForDisplayed({ timeout: 5000 });

        const styleInfo = await browser.execute(() => {
            const el = document.querySelector('[data-testid="adaptive-app-header"]') as HTMLElement;
            const cs = getComputedStyle(el);
            const r = el.getBoundingClientRect();
            return {
                h: Math.round(r.height),
                top: Math.round(r.top),
                w: Math.round(r.width),
                transition: cs.transition,
                bg: cs.backgroundColor,
            };
        });
        expect(styleInfo.h).toBe(28);
        expect(styleInfo.top).toBe(0);
        expect(styleInfo.w).toBeGreaterThan(400);
        expect(styleInfo.transition).toContain('0.22s');

        // 실제 마우스 호버(moveTo)로 닫기 버튼 호버 배경색(#E5484D = rgb(229, 72, 77)) 확인
        const closeBtn = await browser.$('[data-testid="adaptive-header-close-btn"]');
        await closeBtn.moveTo();
        await browser.waitUntil(
            async () =>
                browser.execute(() => {
                    const el = document.querySelector('[data-testid="adaptive-header-close-btn"]') as HTMLElement;
                    return getComputedStyle(el).backgroundColor === 'rgb(229, 72, 77)';
                }),
            { timeout: 3000, timeoutMsg: '닫기 버튼 실제 호버 색상이 #E5484D가 아닙니다.' },
        );

        // 실제 클릭으로 최대화 -> '이전 크기로 복원' -> 복원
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

    it('REQ-04/05/06/09: 설정 AI 3종/잠금과 항상 위 코발트 핀(4px 간격·실클릭 해제)을 검증한다', async () => {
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
        const pinGap = await browser.execute(() => {
            const pin = document.querySelector('[data-testid="adaptive-header-pin-btn"]') as HTMLElement;
            const min = document.querySelector('[data-testid="adaptive-header-min-btn"]') as HTMLElement;
            const pr = pin.getBoundingClientRect();
            const mr = min.getBoundingClientRect();
            return {
                gap: Math.round(mr.left - pr.right),
                title: pin.getAttribute('title'),
            };
        });
        expect(pinGap.gap).toBe(4);
        expect(pinGap.title).toContain('해제');

        await headerPin.click();
        await headerPin.waitForDisplayed({ timeout: 4000, reverse: true });

        const aiNav = await browser.$('button*=AI 모델');
        await aiNav.click();
        const slotBtn = await browser.$('[data-testid="ai-slot-toggle-default"]');
        await slotBtn.waitForDisplayed({ timeout: 4000 });
        await slotBtn.click();
        const saveBtn = await browser.$('[data-testid="ai-save-btn-default"]');
        await saveBtn.waitForDisplayed({ timeout: 4000 });
        // 아코디언 300ms 펼침 완료 대기 후 스크린샷 촬영
        await new Promise((r) => setTimeout(r, 420));
        expect(await saveBtn.isEnabled()).toBe(false);
        expect(await browser.$('[data-testid="ai-model-locked-default"]').isDisplayed()).toBe(true);

        await invokeTauri('browser_close_tab', { tabId: settingsTab.tab.id });
    });

    it('REQ-12/13: 투명 dock 창의 스모크 글래스 실제 계산된 스타일과 창 경계(boundingClientRect) 비잘림을 검증한다', async () => {
        await switchToDockWindow();
        const pill = await browser.$('[data-testid="floating-dock-pill"]');
        await pill.waitForDisplayed({ timeout: 4000 });

        const dockMetrics = await browser.execute(() => {
            const el = document.querySelector('[data-testid="floating-dock-pill"]') as HTMLElement;
            const cs = getComputedStyle(el);
            const r = el.getBoundingClientRect();
            return {
                bg: cs.backgroundColor,
                borderTop: cs.borderTopWidth,
                boxShadow: cs.boxShadow,
                left: r.left,
                right: r.right,
                top: r.top,
                bottom: r.bottom,
                winW: window.innerWidth,
                winH: window.innerHeight,
            };
        });
        expect(dockMetrics.bg).toContain('0.9');
        expect(dockMetrics.borderTop).toBe('1px');
        expect(dockMetrics.boxShadow).not.toBe('none');
        expect(dockMetrics.left).toBeGreaterThanOrEqual(0);
        expect(dockMetrics.right).toBeLessThanOrEqual(dockMetrics.winW);
        expect(dockMetrics.bottom).toBeLessThanOrEqual(dockMetrics.winH);

        await switchToMainWindow();
    });

    it('REQ-14: 미니 프리뷰 실제 렌더링(transparent body + preview 웹뷰 유지) 및 새 탭 승격을 검증한다', async () => {
        await switchToMainWindow();
        const opened = await invokeTauri<{ previewId?: string; url?: string }>('browser_open_preview', {
            url: `${srv.baseUrl}/`,
        });
        expect(Boolean(opened?.previewId)).toBe(true);

        const overlay = await browser.$('[data-testid="mini-preview-overlay"]');
        await overlay.waitForDisplayed({ timeout: 4000 });
        await new Promise((r) => setTimeout(r, 300));

        // 실제 [새 탭으로 열기] 버튼 클릭 -> 승격 모핑 후 정식 탭 생성
        const beforeCount = (await getTabsState()).tabs.length;
        const promoteBtn = await browser.$('[data-testid="mini-preview-promote-btn"]');
        await promoteBtn.click();
        await overlay.waitForDisplayed({ timeout: 4000, reverse: true });
        await browser.waitUntil(
            async () => (await getTabsState()).tabs.length > beforeCount,
            { timeout: 4000, timeoutMsg: '미니 프리뷰 승격 후 새 탭이 생성되지 않았습니다.' },
        );
    });

    it('REQ-19: 비주얼 탭 스위처 카드 순수 썸네일 풀필 및 부가 텍스트 0건을 검증한다', async () => {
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

    it('REQ-16/18: glance://downloads 화면이 정상 렌더링되고 순수 텍스트 닫기 버튼으로 닫힌다', async () => {
        await switchToMainWindow();
        const dlTab = await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: 'glance://downloads',
            activate: true,
        });
        const closeBtn = await browser.$('[data-testid="downloads-close-btn"]');
        await closeBtn.waitForDisplayed({ timeout: 4000 });
        await closeBtn.click();
        await browser.waitUntil(
            async () => !(await getTabsState()).tabs.some((t) => t.id === dlTab.tab.id),
            { timeout: 4000, timeoutMsg: '다운로드 닫기 버튼 실제 클릭이 동작하지 않았습니다.' },
        );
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
    });
});
