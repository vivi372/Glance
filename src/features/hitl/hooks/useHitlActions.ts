import { useCallback } from 'react';
import { hitlApi } from '../api/hitlApi';
import { useHitlStore } from '../store/hitlStore';

/**
 * 커서 기반 인라인 HITL 승인·거절 및 긴급 중단을 처리한다.
 */
export function useHitlActions() {
  const pendingApproval = useHitlStore((s) => s.pendingApproval);
  const cursor = useHitlStore((s) => s.cursor);
  const webviewState = useHitlStore((s) => s.webviewState);
  const clearApprovalAndCursor = useHitlStore((s) => s.clearApprovalAndCursor);

  const approveAction = useCallback(
    async (modifiedText?: string) => {
      if (!pendingApproval) {
        return false;
      }
      const res = await hitlApi.resolveAction({
        taskId: pendingApproval.taskId,
        actionId: pendingApproval.actionId,
        decision: 'approve',
        modifiedText,
      });
      if (res.accepted) {
        useHitlStore.getState().setWebviewState('Acting');
        useHitlStore.setState({ pendingApproval: null });
      }
      return res.accepted;
    },
    [pendingApproval],
  );

  const rejectAction = useCallback(
    async (rejectReason?: string) => {
      if (!pendingApproval) {
        return false;
      }
      const res = await hitlApi.resolveAction({
        taskId: pendingApproval.taskId,
        actionId: pendingApproval.actionId,
        decision: 'reject',
        rejectReason,
      });
      if (res.accepted) {
        useHitlStore.setState({ pendingApproval: null });
      }
      return res.accepted;
    },
    [pendingApproval],
  );

  const emergencyAbort = useCallback(
    async (targetTaskId?: string) => {
      const taskId = targetTaskId ?? pendingApproval?.taskId;
      clearApprovalAndCursor('abort_button');
      if (!taskId) {
        return false;
      }
      const res = await hitlApi.abortTask(taskId);
      return res.aborted;
    },
    [clearApprovalAndCursor, pendingApproval?.taskId],
  );

  return {
    webviewState,
    cursor,
    pendingApproval,
    approveAction,
    rejectAction,
    emergencyAbort,
  };
}
