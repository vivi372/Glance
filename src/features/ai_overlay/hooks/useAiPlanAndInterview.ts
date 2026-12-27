import { useCallback } from 'react';
import { aiOverlayApi } from '../api/aiOverlayApi';
import { useAiOverlayStore } from '../store/aiOverlayStore';

/**
 * 선택적 인라인 인터뷰 제출 및 계획 프리뷰(`execute` / `revise` / `cancel`) 승인을 제어한다.
 */
export function useAiPlanAndInterview() {
  const activeTaskId = useAiOverlayStore((s) => s.activeTaskId);
  const interviewQuestions = useAiOverlayStore((s) => s.interviewQuestions);
  const planSteps = useAiOverlayStore((s) => s.planSteps);
  const setOverlayState = useAiOverlayStore((s) => s.setOverlayState);

  const submitInterview = useCallback(
    async (answers: Record<string, string>, targetTaskId?: string) => {
      const taskId = targetTaskId ?? activeTaskId;
      if (!taskId) {
        return false;
      }
      const res = await aiOverlayApi.submitInterview({ taskId, answers });
      if (res.accepted) {
        setOverlayState('StatusBar');
      }
      return res.accepted;
    },
    [activeTaskId, setOverlayState],
  );

  const executePlan = useCallback(
    async (selectedStepIds: string[], targetTaskId?: string) => {
      const taskId = targetTaskId ?? activeTaskId;
      if (!taskId) {
        return false;
      }
      const res = await aiOverlayApi.resolvePlan({
        taskId,
        action: 'execute',
        selectedStepIds,
      });
      if (res.accepted) {
        setOverlayState('StatusBar');
      }
      return res.accepted;
    },
    [activeTaskId, setOverlayState],
  );

  const revisePlan = useCallback(
    async (revisionPrompt: string, targetTaskId?: string) => {
      const taskId = targetTaskId ?? activeTaskId;
      if (!taskId || !revisionPrompt.trim()) {
        return false;
      }
      const res = await aiOverlayApi.resolvePlan({
        taskId,
        action: 'revise',
        revisionPrompt: revisionPrompt.trim(),
      });
      return res.accepted;
    },
    [activeTaskId],
  );

  const cancelPlan = useCallback(
    async (targetTaskId?: string) => {
      const taskId = targetTaskId ?? activeTaskId;
      if (!taskId) {
        setOverlayState('Idle');
        return true;
      }
      const res = await aiOverlayApi.resolvePlan({
        taskId,
        action: 'cancel',
      });
      if (res.accepted) {
        setOverlayState('Idle');
      }
      return res.accepted;
    },
    [activeTaskId, setOverlayState],
  );

  return {
    interviewQuestions,
    planSteps,
    submitInterview,
    executePlan,
    revisePlan,
    cancelPlan,
  };
}
