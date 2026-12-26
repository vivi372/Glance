// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseRichEditorElement } from '../helpers/richEditorHelpers';
import { useAiOverlayStore } from '../store/aiOverlayStore';
import { AiPopupWindowApp } from '../../browser/containers/AiPopupWindowApp';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@shared/api/tauriClient', () => ({
  invokeCommand: vi.fn().mockResolvedValue(null),
  listenEvent: vi.fn().mockResolvedValue(() => {}),
}));

describe('Phase 3/3 @popup AI PiP 기능 단위 테스트', () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  afterEach(() => {
    if (root) {
      act(() => root?.unmount());
      root = null;
    }
    container?.remove();
    container = null;
  });

  it('[@popup] 칩을 파싱하면 hasPopup=true가 되고 본문 텍스트에서는 제거된다', () => {
    const el = document.createElement('div');
    const chip = document.createElement('span');
    chip.setAttribute('data-inline-chip', 'popup');
    chip.setAttribute('data-chip-label', 'popup');
    chip.textContent = 'popup';
    el.appendChild(chip);
    el.appendChild(document.createTextNode(' 네이버 환율 조회해줘'));

    const parsed = parseRichEditorElement(el, []);
    expect(parsed.hasPopup).toBe(true);
    expect(parsed.text).toBe('네이버 환율 조회해줘');
  });

  it('routeToOverlay HITL 수신 시 aiOverlayStore가 StatusBar 상태와 pendingOverlayHitl을 설정한다', () => {
    useAiOverlayStore.getState().reset();
    useAiOverlayStore.getState().applyOverlayHitlRequested({
      taskId: 'task-1',
      actionId: 'act-1',
      tabId: 'ai-popup-123',
      toolName: 'click_element',
      targetTag: 'button',
      targetLabel: '결제하기',
      cursorCoord: { x: 100, y: 120 },
      forcedBySecurity: true,
      securityReason: '민감 액션',
      riskTier: 'tier3',
      routeToOverlay: true,
    });

    const state = useAiOverlayStore.getState();
    expect(state.overlayState).toBe('StatusBar');
    expect(state.pendingOverlayHitl?.actionId).toBe('act-1');
    expect(state.pendingOverlayHitl?.routeToOverlay).toBe(true);
  });

  it('AiPopupWindowApp이 전체 프레임(w-screen h-screen)과 승격/닫기 버튼을 렌더링한다', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root?.render(<AiPopupWindowApp />);
    });

    const win = container.querySelector('[data-testid="ai-popup-window"]');
    expect(win).toBeTruthy();
    expect(win?.className).toContain('w-screen');
    expect(win?.className).toContain('h-screen');
    expect(container.querySelector('[data-testid="ai-popup-promote-btn"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="ai-popup-close-btn"]')).toBeTruthy();
  });
});
