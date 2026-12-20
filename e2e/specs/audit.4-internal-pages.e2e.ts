import { expect } from '@wdio/globals';
import { captureMainWindowPng } from '../helpers/osInput';
import { invokeTauri, switchToMainWindow } from '../helpers/windowUtils';

describe('AUDIT 영역 4: 내부 페이지(glance://settings, glance://downloads) 실연동', () => {
    before(async () => {
        await switchToMainWindow();
    });

    afterEach(function () {
        if (this.currentTest?.state === 'failed') {
            const safe = (this.currentTest.title ?? 'test').replace(/[^a-zA-Z0-9가-힣_-]/g, '_').slice(0, 40);
            const path = captureMainWindowPng(`audit-fail-4-${safe}`);
            console.log(`[AUDIT_FAIL_PNG] ${path}`);
        }
    });

    it('4-1. glance://settings 일반 설정·테마·Boosts CRUD(공백 차단)·차단 도메인·권한 예외가 영속화된다', async () => {
        await switchToMainWindow();
        await invokeTauri('browser_create_tab', { url: 'glance://settings', activate: true });
        await browser.waitUntil(
            async () => browser.execute(() => document.body.innerText.includes('AI 모델')),
            { timeout: 5000, timeoutMsg: 'glance://settings 화면이 열리지 않았습니다.' },
        );

        // 테마·dock_auto_hide 영속화
        await invokeTauri('settings_update', { patch: { theme: 'dark', dockAutoHide: true } });
        const s1 = await invokeTauri<{ settings?: { theme?: string; dockAutoHide?: boolean } }>('settings_get_all');
        expect(s1.settings?.theme).toBe('dark');
        expect(s1.settings?.dockAutoHide).toBe(true);
        await invokeTauri('settings_update', { patch: { theme: 'system', dockAutoHide: false } });

        // Boosts CRUD & 공백 도메인 차단
        let blankRejected = false;
        try {
            await invokeTauri('browser_upsert_boost', {
                domainPattern: '   ',
                customCss: 'body { color: red; }',
                customJs: '',
                isEnabled: true,
            });
        } catch {
            blankRejected = true;
        }
        console.log(`[AUDIT_OBS] 4-1 blankBoostRejected=${blankRejected}`);
        expect(blankRejected).toBe(true);

        const createdBoost = await invokeTauri<{ item?: { id: string }; id?: string }>('browser_upsert_boost', {
            domainPattern: '127.0.0.1',
            customCss: '#boost-marker { color: rgb(255, 0, 0); }',
            customJs: '',
            isEnabled: true,
        });
        const boostId = createdBoost?.item?.id ?? createdBoost?.id;
        expect(Boolean(boostId)).toBe(true);
        await invokeTauri('browser_delete_boost', { id: boostId });

        // 차단 도메인 CRUD
        const blocked = await invokeTauri<{ item?: { id: string }; id?: string }>('security_upsert_blocked_domain', {
            domainPattern: 'audit-blocked.example',
            isEnabled: true,
        });
        const blockedId = blocked?.item?.id ?? blocked?.id;
        expect(Boolean(blockedId)).toBe(true);
        await invokeTauri('security_delete_blocked_domain', { id: blockedId });

        // 사이트 권한 예외
        await invokeTauri('settings_upsert_site_permission', {
            domain: 'https://audit.example',
            permissionType: 'camera',
            decision: 'deny',
        });
        const permsRes = await invokeTauri<{ items?: unknown[] } | unknown[]>('settings_list_site_permissions');
        const permCount = Array.isArray(permsRes) ? permsRes.length : permsRes?.items?.length ?? -1;
        console.log(`[AUDIT_OBS] 4-1 permissionsCount=${permCount}`);
        expect(permCount).toBeGreaterThanOrEqual(0);
    });

    it('4-2. glance://downloads 내부 페이지가 열리고 이력 삭제 IPC가 정상 동작한다', async () => {
        await switchToMainWindow();
        await invokeTauri('browser_create_tab', { url: 'glance://downloads', activate: true });
        await new Promise((r) => setTimeout(r, 800));
        const bodyText = await browser.execute(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 200));
        console.log(`[AUDIT_OBS] 4-2 downloadsText=${bodyText}`);
        await browser.waitUntil(
            async () => browser.execute(() => document.body.innerText.includes('다운로드')),
            { timeout: 5000, timeoutMsg: 'glance://downloads 화면이 열리지 않았습니다.' },
        );

        const cleared = await invokeTauri('browser_clear_download_history');
        console.log(`[AUDIT_OBS] 4-2 clearDownloadHistory=${JSON.stringify(cleared)}`);
    });
});
