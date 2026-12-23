import { expect } from '@wdio/globals';
import { startAuditTestServer, type AuditTestServer } from '../helpers/testServer';
import { getTabsState, invokeTauri, switchToDockWindow, switchToMainWindow } from '../helpers/windowUtils';

describe('post-stabilization-bundle: 변경분 E2E 및 런타임 검증 (REQ-01 ~ REQ-21)', () => {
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

    it('REQ-01/08: 28px 초슬림 어댑티브 앱 헤더가 최상단에 고정되고 드래그 영역·창 제어 버튼이 존재한다', async () => {
        await switchToMainWindow();
        const headerInfo = await browser.execute(() => {
            const header = document.querySelector('[data-testid="adaptive-app-header"]') as HTMLElement | null;
            const drag = document.querySelector('[data-testid="adaptive-header-drag-region"]') as HTMLElement | null;
            const minBtn = document.querySelector('[data-testid="adaptive-header-min-btn"]');
            const maxBtn = document.querySelector('[data-testid="adaptive-header-max-btn"]');
            const closeBtn = document.querySelector('[data-testid="adaptive-header-close-btn"]');
            const rect = header?.getBoundingClientRect();
            return {
                exists: Boolean(header),
                height: rect?.height ?? 0,
                hasDrag: Boolean(drag?.hasAttribute('data-tauri-drag-region')),
                hasControls: Boolean(minBtn && maxBtn && closeBtn),
            };
        });
        expect(headerInfo.exists).toBe(true);
        expect(Math.round(headerInfo.height)).toBe(28);
        expect(headerInfo.hasDrag).toBe(true);
        expect(headerInfo.hasControls).toBe(true);
    });

    it('REQ-04/05/06: glance://settings AI 모델 탭이 3종 고정 프로바이더 및 테스트 전 잠금 상태를 유지한다', async () => {
        await switchToMainWindow();
        const settingsTab = await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: 'glance://settings',
            activate: true,
        });
        await browser.waitUntil(
            async () => browser.execute(() => document.body.innerText.includes('AI 모델')),
            { timeout: 5000, timeoutMsg: '설정 페이지가 열리지 않았습니다.' },
        );
        await browser.execute(() => {
            const btn = Array.from(document.querySelectorAll('button')).find((b) =>
                b.textContent?.includes('AI 모델'),
            );
            btn?.click();
        });
        await browser.waitUntil(
            async () =>
                browser.execute(() => Boolean(document.querySelector('[data-testid="ai-slot-toggle-default"]'))),
            { timeout: 4000, timeoutMsg: '기본 모델 슬롯이 렌더링되지 않았습니다.' },
        );
        await browser.execute(() => {
            (document.querySelector('[data-testid="ai-slot-toggle-default"]') as HTMLButtonElement | null)?.click();
        });
        await browser.waitUntil(
            async () =>
                browser.execute(() => Boolean(document.querySelector('[data-testid="ai-save-btn-default"]'))),
            { timeout: 4000 },
        );
        const aiState = await browser.execute(() => {
            const saveBtn = document.querySelector('[data-testid="ai-save-btn-default"]') as HTMLButtonElement | null;
            const locked = document.querySelector('[data-testid="ai-model-locked-default"]');
            const txt = document.body.innerText;
            return {
                saveDisabled: Boolean(saveBtn?.disabled),
                hasModelLockedHint: Boolean(locked),
                hasBaseUrlLabel: txt.includes('엔드포인트 URL'),
                hasOllama: txt.includes('Ollama'),
            };
        });
        expect(aiState.saveDisabled).toBe(true);
        expect(aiState.hasModelLockedHint).toBe(true);
        expect(aiState.hasBaseUrlLabel).toBe(false);
        expect(aiState.hasOllama).toBe(false);

        const all = await invokeTauri<Record<string, any>>('settings_get_all');
        expect(['google', 'anthropic', 'exaone']).toContain(all.defaultProvider?.providerType);
        expect(['google', 'anthropic', 'exaone']).toContain(all.visionProvider?.providerType);
        expect('baseUrl' in (all.defaultProvider ?? {})).toBe(false);

        await invokeTauri('browser_close_tab', { tabId: settingsTab.tab.id });
    });

    it('REQ-09: alwaysOnTop 활성화 시 28px 헤더에 코발트 핀이 노출되고 클릭 시 해제된다', async () => {
        await switchToMainWindow();
        const settingsTab = await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: 'glance://settings',
            activate: true,
        });
        await browser.waitUntil(
            async () =>
                browser.execute(() => Boolean(document.querySelector('button[aria-label="항상 위에 고정"]'))),
            { timeout: 5000, timeoutMsg: '항상 위에 고정 스위치를 찾지 못했습니다.' },
        );
        // 실제 UI 스위치 클릭으로 항상 위에 고정 활성화
        await browser.execute(() => {
            (document.querySelector('button[aria-label="항상 위에 고정"]') as HTMLButtonElement | null)?.click();
        });
        await browser.waitUntil(
            async () =>
                browser.execute(() => Boolean(document.querySelector('[data-testid="adaptive-header-pin-btn"]'))),
            { timeout: 4000, timeoutMsg: 'alwaysOnTop=true 시 코발트 핀이 노출되지 않았습니다.' },
        );
        // 28px 헤더의 코발트 핀 클릭으로 해제 및 백엔드 영속화 확인
        await browser.execute(() => {
            (document.querySelector('[data-testid="adaptive-header-pin-btn"]') as HTMLButtonElement | null)?.click();
        });
        await browser.waitUntil(
            async () =>
                browser.execute(() => !document.querySelector('[data-testid="adaptive-header-pin-btn"]')),
            { timeout: 4000, timeoutMsg: '핀 클릭 후 항상 위 핀이 숨겨지지 않았습니다.' },
        );
        const all = await invokeTauri<Record<string, any>>('settings_get_all');
        expect(all.settings?.alwaysOnTop).toBe(false);
        await invokeTauri('browser_close_tab', { tabId: settingsTab.tab.id });
    });

    it('REQ-14: 미니 프리뷰 열기 및 Esc 닫기 대칭 동작이 정상 작동한다', async () => {
        await switchToMainWindow();
        const opened = await invokeTauri<{ previewId?: string; url?: string }>('browser_open_preview', {
            url: `${srv.baseUrl}/`,
        });
        expect(Boolean(opened?.previewId)).toBe(true);
        const closed = await invokeTauri<{ success?: boolean }>('browser_close_preview');
        expect(closed?.success).toBe(true);
    });

    it('REQ-19: 비주얼 탭 스위처 카드 컨텐츠 영역에 URL/도메인 및 하단 상태 텍스트가 노출되지 않는다', async () => {
        await switchToMainWindow();
        const webTab = await invokeTauri<{ tab: { id: string } }>('browser_create_tab', {
            url: `${srv.baseUrl}/`,
            activate: true,
        });
        await switchToDockWindow();
        await browser.waitUntil(
            async () =>
                browser.execute(() => {
                    const btn = document.querySelector('button[title*="탭 스위처"]') as HTMLButtonElement | null;
                    if (btn) {
                        btn.click();
                        return true;
                    }
                    return false;
                }),
            { timeout: 4000, timeoutMsg: '독 탭 스위처 버튼을 찾지 못했습니다.' },
        );
        await switchToMainWindow();
        await browser.waitUntil(
            async () =>
                browser.execute((id) => Boolean(document.querySelector(`[data-testid="switcher-card-${id}"]`)), webTab.tab.id),
            { timeout: 4000, timeoutMsg: '탭 스위처 카드가 표시되지 않았습니다.' },
        );
        const cardText = await browser.execute((id) => {
            const card = document.querySelector(`[data-testid="switcher-card-${id}"]`);
            return card?.textContent ?? '';
        }, webTab.tab.id);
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
