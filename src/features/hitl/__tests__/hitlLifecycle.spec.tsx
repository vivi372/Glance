// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as tauriClient from '../../../shared/api/tauriClient';
import { useHitlLifecycle } from '../containers/HitlContainer';
import { useHitlStore } from '../store/hitlStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function HitlHarness() {
  useHitlLifecycle();
  return null;
}

describe('hitl lifecycle integration', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    useHitlStore.getState().reset();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it('hitl:approval_requested 및 hitl:aborted_by_user 이벤트 처리와 언마운트 리스너 해제를 검증한다', async () => {
    const handlers: Record<string, (payload: unknown) => void> = {};
    const unlistenFns = Array.from({ length: 5 }, () => vi.fn<() => void>());
    let idx = 0;

    vi.spyOn(tauriClient, 'listenEvent').mockImplementation(async (name, handler) => {
      handlers[name] = handler as (payload: unknown) => void;
      return unlistenFns[idx++] ?? vi.fn<() => void>();
    });

    await act(async () => {
      root.render(<HitlHarness />);
    });

    await act(async () => {
      handlers['hitl:approval_requested']?.({
        taskId: 'task-1',
        actionId: 'act-1',
        tabId: 'tab-1',
        toolName: 'click_element',
        targetTag: 'button',
        targetLabel: '구독하기',
        cursorCoord: { x: 300, y: 400 },
        forcedBySecurity: false,
      });
    });
    expect(useHitlStore.getState().webviewState).toBe('HITL');
    expect(useHitlStore.getState().pendingApproval?.targetLabel).toBe('구독하기');

    await act(async () => {
      handlers['hitl:aborted_by_user']?.({
        taskId: 'task-1',
        tabId: 'tab-1',
        trigger: 'webview_input',
      });
    });
    expect(useHitlStore.getState().webviewState).toBe('Idle');
    expect(useHitlStore.getState().pendingApproval).toBeNull();
    expect(useHitlStore.getState().lastAbortedTrigger).toBe('webview_input');

    await act(async () => {
      root.unmount();
    });
    for (const fn of unlistenFns) {
      expect(fn).toHaveBeenCalledTimes(1);
    }
  });
});
