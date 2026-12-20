import { expect } from '@wdio/globals';
import {
    captureMainWindowPng,
    focusGlanceMainWindow,
    getWindowRectByTitle,
    osClickAt,
    osPressChord,
} from '../helpers/osInput';
import { switchToAiOverlayWindow, switchToMainWindow } from '../helpers/windowUtils';

describe('AUDIT 영역 5: ai_overlay (Ctrl+K) 비-API 키 범위 현 상태 관측', () => {
    afterEach(function () {
        if (this.currentTest?.state === 'failed') {
            const safe = (this.currentTest.title ?? 'test').replace(/[^a-zA-Z0-9가-힣_-]/g, '_').slice(0, 40);
            const path = captureMainWindowPng(`audit-fail-5-${safe}`);
            console.log(`[AUDIT_FAIL_PNG] ${path}`);
        }
    });

    it('5-1. OS Ctrl+K 호출 시 별도 ai_overlay 창 오픈, Unconfigured 안내 및 메인 클릭 후 유지 여부 관측', async () => {
        await switchToMainWindow();
        const handlesBefore = await browser.getWindowHandles();
        console.log(`[AUDIT_OBS] 5-1 handlesBefore=${handlesBefore.length}`);

        focusGlanceMainWindow();
        osPressChord(['Control', 'k']);
        await new Promise((r) => setTimeout(r, 500));

        const switched = await switchToAiOverlayWindow();
        console.log(`[AUDIT_OBS] 5-1 overlayWindowFound=${switched}`);
        expect(switched).toBe(true);

        const overlayText = await browser.execute(() => document.body.innerText);
        console.log(`[AUDIT_OBS] 5-1 overlayText=${overlayText.replace(/\s+/g, ' ').slice(0, 180)}`);

        // 참고 관측: 메인 창 클릭 시 ai_overlay 가시성/포커스 변화
        const mainRect = getWindowRectByTitle('Glance');
        if (mainRect) {
            osClickAt(mainRect.left + 80, mainRect.top + 80, 'left');
            await new Promise((r) => setTimeout(r, 300));
            const overlayRectAfterClick = getWindowRectByTitle('Glance Overlay');
            console.log(`[AUDIT_OBS] 5-1 overlayRectAfterMainClick=${JSON.stringify(overlayRectAfterClick)}`);
        }

        // 참고 관측: OS Esc 닫기
        await switchToAiOverlayWindow();
        osPressChord(['Escape']);
        await new Promise((r) => setTimeout(r, 300));
        await switchToMainWindow();
    });
});
