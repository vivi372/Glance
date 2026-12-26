// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as tauriClient from '../../../shared/api/tauriClient';
import { useHitlActions } from '../hooks/useHitlActions';
import { HitlInlineOverlay } from '../components/HitlInlineOverlay';
import { hitlApi } from '../api/hitlApi';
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
    const unlistenFns = Array.from({ length: 6 }, () => vi.fn<() => void>());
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

    // browser:webview_crashed 수신 시 크래시 탭의 커서와 승인 카드를 즉시 제거한다
    await act(async () => {
      handlers['hitl:approval_requested']?.({
        taskId: 'task-2',
        actionId: 'act-2',
        tabId: 'tab-crashed',
        toolName: 'click_element',
        targetTag: 'button',
        targetLabel: '결제',
        cursorCoord: { x: 100, y: 120 },
        forcedBySecurity: true,
      });
      handlers['browser:webview_crashed']?.({ tabId: 'tab-crashed', reason: 'crash' });
    });
    expect(useHitlStore.getState().webviewState).toBe('Idle');
    expect(useHitlStore.getState().pendingApproval).toBeNull();
    expect(useHitlStore.getState().cursor).toBeNull();
    expect(useHitlStore.getState().lastAbortedTrigger).toBe('webview_crashed');

    // Acting(광학 글로우) 상태에서 해당 탭 크래시 시 webviewState가 Idle로 정리되고 타 탭 크래시는 격리된다
    await act(async () => {
      handlers['ai:status_changed']?.({
        taskId: 'task-3',
        sessionId: 'sess-1',
        tabId: 'tab-acting',
        overlayState: 'StatusBar',
        webviewState: 'Acting',
      });
      handlers['browser:webview_crashed']?.({ tabId: 'tab-other', reason: 'crash' });
    });
    expect(useHitlStore.getState().webviewState).toBe('Acting');

    await act(async () => {
      handlers['browser:webview_crashed']?.({ tabId: 'tab-acting', reason: 'crash' });
    });
    expect(useHitlStore.getState().webviewState).toBe('Idle');
    expect(useHitlStore.getState().activeTabId).toBeNull();

    // ai-popup-* 및 routeToOverlay=true 이벤트는 main hitlStore로 유입되지 않아야 한다
    await act(async () => {
      handlers['ai:status_changed']?.({
        taskId: 'task-popup',
        sessionId: 'sess-1',
        tabId: 'ai-popup-123',
        overlayState: 'StatusBar',
        webviewState: 'Acting',
      });
      handlers['ai:cursor_moved']?.({
        taskId: 'task-popup',
        tabId: 'ai-popup-123',
        x: 50,
        y: 60,
        actionType: 'move',
      });
      handlers['hitl:approval_requested']?.({
        taskId: 'task-popup',
        actionId: 'act-popup',
        tabId: 'ai-popup-123',
        toolName: 'click_element',
        targetTag: 'button',
        targetLabel: '결제',
        cursorCoord: { x: 50, y: 60 },
        forcedBySecurity: true,
        routeToOverlay: true,
      });
    });
    expect(useHitlStore.getState().webviewState).toBe('Idle');
    expect(useHitlStore.getState().cursor).toBeNull();
    expect(useHitlStore.getState().pendingApproval).toBeNull();

    await act(async () => {
      root.unmount();
    });
    for (const fn of unlistenFns) {
      expect(fn).toHaveBeenCalledTimes(1);
    }
  });

  it('useHitlActions와 HitlInlineOverlay가 targetTag, forcedBySecurity, 승인/거절/긴급 중단을 정상 처리한다', async () => {
    useHitlStore.getState().applyApprovalRequested({
      taskId: 'task-1',
      actionId: 'act-9',
      tabId: 'tab-1',
      toolName: 'type_text',
      targetTag: 'input',
      targetLabel: '카드 번호',
      inputValue: '1234',
      cursorCoord: { x: 100, y: 120 },
      forcedBySecurity: true,
      securityReason: '민감 입력 확인',
    });

    const respondSpy = vi.spyOn(hitlApi, 'resolveAction').mockResolvedValue({ accepted: true });
    const abortSpy = vi.spyOn(hitlApi, 'abortTask').mockResolvedValue({ aborted: true });

    let actions!: ReturnType<typeof useHitlActions>;
    function ActionsHarness() {
      actions = useHitlActions();
      return null;
    }

    const hookBox = document.createElement('div');
    const hookRoot = createRoot(hookBox);
    await act(async () => {
      hookRoot.render(<ActionsHarness />);
    });

    await act(async () => {
      await actions.approveAction('5678');
    });
    expect(respondSpy).toHaveBeenCalledWith({
      taskId: 'task-1',
      actionId: 'act-9',
      decision: 'approve',
      modifiedText: '5678',
    });
    expect(useHitlStore.getState().pendingApproval).toBeNull();

    await act(async () => {
      await actions.emergencyAbort('task-1');
    });
    expect(abortSpy).toHaveBeenCalledWith('task-1');

    await act(async () => {
      hookRoot.unmount();
    });

    const handleApproveInlineAction = vi.fn();
    const handleRejectInlineAction = vi.fn();
    const handleAbortAi = vi.fn();
    const overlayBox = document.createElement('div');
    document.body.appendChild(overlayBox);
    const overlayRoot = createRoot(overlayBox);

    await act(async () => {
      overlayRoot.render(
        <HitlInlineOverlay
          aiCursor={{ x: 100, y: 120, tilt: 0, pressing: false, rippleKey: 0 }}
          inlineApproval={{
            x: 100,
            y: 120,
            action: 'type_text',
            fieldLabel: '카드 번호',
            targetTag: 'input',
            forcedBySecurity: true,
            summary: '민감 입력 확인',
            value: '1234',
            rejecting: false,
            rejectReason: '',
          }}
          setInlineApproval={vi.fn()}
          handleApproveInlineAction={handleApproveInlineAction}
          handleRejectInlineAction={handleRejectInlineAction}
          handleAbortAi={handleAbortAi}
        />,
      );
    });

    expect(overlayBox.textContent).toContain('카드 번호 (input)');
    expect(overlayBox.textContent).toContain('보안 정책 강제 승인');
    const approveBtn = Array.from(overlayBox.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('승인'),
    );
    const abortBtn = Array.from(overlayBox.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('긴급 중단'),
    );
    await act(async () => {
      approveBtn?.click();
      abortBtn?.click();
    });
    expect(handleApproveInlineAction).toHaveBeenCalledTimes(1);
    expect(handleAbortAi).toHaveBeenCalledTimes(1);

    await act(async () => {
      overlayRoot.unmount();
    });
    overlayBox.remove();
  });
});
