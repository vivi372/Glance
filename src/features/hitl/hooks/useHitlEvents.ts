import { useEffect } from 'react';
import { listenEvent } from '../../../shared/api/tauriClient';
import type {
  AiCursorMovedPayload,
  AiStatusChangedPayload,
  AiTaskFinishedPayload,
  BrowserWebviewCrashedPayload,
  HitlAbortedByUserPayload,
  HitlApprovalRequestedPayload,
} from '../../../shared/types/ipc';
import { useHitlStore } from '../store/hitlStore';

/**
 * `ai:status_changed`, `ai:cursor_moved`, `hitl:approval_requested`, `hitl:aborted_by_user`, `ai:task_finished`
 * 이벤트를 구독해 AI 가짜 커서와 인라인 HITL 승인 상태를 동기화한다.
 */
export function useHitlEvents(): void {
  const setStatusState = useHitlStore((s) => s.setStatusState);
  const applyCursorMoved = useHitlStore((s) => s.applyCursorMoved);
  const applyApprovalRequested = useHitlStore((s) => s.applyApprovalRequested);
  const clearApprovalAndCursor = useHitlStore((s) => s.clearApprovalAndCursor);

  useEffect(() => {
    let disposed = false;
    const unlisteners: Array<() => void> = [];

    const register = async () => {
      const fns = await Promise.all([
        listenEvent<AiStatusChangedPayload>('ai:status_changed', (p) => {
          if (p.tabId?.startsWith('ai-popup-')) return;
          setStatusState(p.tabId, p.webviewState);
          if (p.webviewState === 'Idle') {
            clearApprovalAndCursor();
          }
        }),
        listenEvent<AiCursorMovedPayload>('ai:cursor_moved', (p) => {
          if (p.tabId?.startsWith('ai-popup-')) return;
          applyCursorMoved(p);
        }),
        listenEvent<HitlApprovalRequestedPayload>('hitl:approval_requested', (p) => {
          if (p.routeToOverlay || p.tabId?.startsWith('ai-popup-')) return;
          applyApprovalRequested(p);
        }),
        listenEvent<HitlAbortedByUserPayload>('hitl:aborted_by_user', (p) =>
          clearApprovalAndCursor(p.trigger),
        ),
        listenEvent<AiTaskFinishedPayload>('ai:task_finished', () => clearApprovalAndCursor()),
        listenEvent<BrowserWebviewCrashedPayload>('browser:webview_crashed', (p) => {
          const state = useHitlStore.getState();
          if (
            state.activeTabId === p.tabId ||
            state.cursor?.tabId === p.tabId ||
            state.pendingApproval?.tabId === p.tabId
          ) {
            clearApprovalAndCursor('webview_crashed');
          }
        }),
      ]);

      if (disposed) {
        for (const fn of fns) fn();
        return;
      }
      unlisteners.push(...fns);
    };

    void register();

    return () => {
      disposed = true;
      for (const fn of unlisteners) {
        fn();
      }
    };
  }, [applyApprovalRequested, applyCursorMoved, clearApprovalAndCursor, setStatusState]);
}
