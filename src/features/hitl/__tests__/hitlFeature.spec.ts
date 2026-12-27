import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useFeedbackStore } from '../../../shared/api/feedbackStore';
import { hitlApi } from '../api/hitlApi';
import { useHitlStore } from '../store/hitlStore';

describe('hitl feature: API & store', () => {
  beforeEach(() => {
    useHitlStore.getState().reset();
    useFeedbackStore.getState().reset();
  });

  it('hitlApi가 hitl_resolve_action(승인/수정·거절/사유) 및 ai_abort_task를 호출한다', async () => {
    const invoker = vi.fn().mockResolvedValue({ accepted: true });
    await hitlApi.resolveAction(
      {
        taskId: 'task-1',
        actionId: 'act-1',
        decision: 'approve',
        modifiedText: 'edited@glance.dev',
      },
      { invoker },
    );
    expect(invoker).toHaveBeenCalledWith('hitl_resolve_action', {
      taskId: 'task-1',
      actionId: 'act-1',
      decision: 'approve',
      modifiedText: 'edited@glance.dev',
      rejectReason: undefined,
    });

    await hitlApi.resolveAction(
      {
        taskId: 'task-1',
        actionId: 'act-2',
        decision: 'reject',
        rejectReason: '결제 버튼은 직접 누르겠습니다.',
      },
      { invoker },
    );
    expect(invoker).toHaveBeenCalledWith('hitl_resolve_action', {
      taskId: 'task-1',
      actionId: 'act-2',
      decision: 'reject',
      modifiedText: undefined,
      rejectReason: '결제 버튼은 직접 누르겠습니다.',
    });

    const abortInvoker = vi.fn().mockResolvedValue({ aborted: true });
    const abortRes = await hitlApi.abortTask('task-1', { invoker: abortInvoker });
    expect(abortInvoker).toHaveBeenCalledWith('ai_abort_task', { taskId: 'task-1' });
    expect(abortRes.aborted).toBe(true);
  });

  it('hitlStore가 커서 이동, 승인 요청, 사용자 중단 정리를 정확히 반영한다', () => {
    const store = useHitlStore.getState();
    store.applyCursorMoved({
      taskId: 'task-1',
      tabId: 'tab-1',
      x: 120,
      y: 240,
      actionType: 'move',
      targetLabel: '이메일 입력란',
    });
    expect(useHitlStore.getState().cursor?.x).toBe(120);

    store.applyApprovalRequested({
      taskId: 'task-1',
      actionId: 'act-1',
      tabId: 'tab-1',
      toolName: 'type_text',
      targetTag: 'input',
      targetLabel: '담당자 이메일',
      cursorCoord: { x: 150, y: 260 },
      inputValue: 'user@glance.dev',
      forcedBySecurity: true,
      securityReason: '민감 입력 확인',
    });
    expect(useHitlStore.getState().webviewState).toBe('HITL');
    expect(useHitlStore.getState().pendingApproval?.actionId).toBe('act-1');

    store.clearApprovalAndCursor('esc');
    expect(useHitlStore.getState().webviewState).toBe('Idle');
    expect(useHitlStore.getState().cursor).toBeNull();
    expect(useHitlStore.getState().pendingApproval).toBeNull();
    expect(useHitlStore.getState().lastAbortedTrigger).toBe('esc');
  });
});
