import { useCallback } from 'react';
import type { AiSendMessageRequest, ExecutionMode } from '../../../shared/types/ipc';
import { aiOverlayApi } from '../api/aiOverlayApi';
import { useAiOverlayStore } from '../store/aiOverlayStore';

/**
 * `Ctrl+K` 커맨드 바의 세션 조회/초기화, 자율 실행 토글, 1회 허용, 질의 전송 및 중단을 제어한다.
 */
export function useAiCommandBar() {
  const session = useAiOverlayStore((s) => s.session);
  const isConfigured = useAiOverlayStore((s) => s.isConfigured);
  const isAutonomous = useAiOverlayStore((s) => s.isAutonomous);
  const executionMode = useAiOverlayStore((s) => s.executionMode);
  const activeTaskId = useAiOverlayStore((s) => s.activeTaskId);
  const lastSentRequest = useAiOverlayStore((s) => s.lastSentRequest);
  const hydrateSession = useAiOverlayStore((s) => s.hydrateSession);
  const setAutonomous = useAiOverlayStore((s) => s.setAutonomous);
  const setExecutionModeState = useAiOverlayStore((s) => s.setExecutionMode);
  const setActiveTaskId = useAiOverlayStore((s) => s.setActiveTaskId);
  const setLastSentRequest = useAiOverlayStore((s) => s.setLastSentRequest);
  const setOverlayState = useAiOverlayStore((s) => s.setOverlayState);
  const resetTurnBeforeSend = useAiOverlayStore((s) => s.resetTurnBeforeSend);
  const clearTaskForNewConversation = useAiOverlayStore((s) => s.clearTaskForNewConversation);
  const clearSkillSave = useAiOverlayStore((s) => s.clearSkillSave);

  const refreshSession = useCallback(async () => {
    const res = await aiOverlayApi.getActiveSession();
    hydrateSession(res.session, res.isConfigured, res.isAutonomous, res.executionMode);
    return res;
  }, [hydrateSession]);

  const resetSession = useCallback(async () => {
    const res = await aiOverlayApi.resetSession();
    clearTaskForNewConversation(res.session);
    return res.session;
  }, [clearTaskForNewConversation]);

  const setAutonomousMode = useCallback(
    async (enabled: boolean) => {
      const mode: ExecutionMode = enabled ? 'autonomous' : 'confirm';
      const res = await aiOverlayApi.setAutonomousMode({ enabled, executionMode: mode });
      setAutonomous(res.enabled);
      setExecutionModeState(res.executionMode ?? mode);
      return res.enabled;
    },
    [setAutonomous, setExecutionModeState],
  );

  const setExecutionMode = useCallback(
    async (mode: ExecutionMode) => {
      const res = await aiOverlayApi.setAutonomousMode({
        enabled: mode !== 'confirm',
        executionMode: mode,
      });
      const resolved = res.executionMode ?? mode;
      setExecutionModeState(resolved);
      return resolved;
    },
    [setExecutionModeState],
  );

  const grantSensitiveOverride = useCallback(
    async (tabId: string) => {
      const res = await aiOverlayApi.grantSensitiveOverride({ tabId });
      if (res.granted) {
        setOverlayState('Launcher');
      }
      return res.granted;
    },
    [setOverlayState],
  );

  const sendMessage = useCallback(
    async (params: Omit<AiSendMessageRequest, 'sessionId'>) => {
      let currentSessionId = session?.id;
      if (!currentSessionId) {
        const fetched = await aiOverlayApi.getActiveSession();
        hydrateSession(fetched.session, fetched.isConfigured, fetched.isAutonomous, fetched.executionMode);
        currentSessionId = fetched.session.id;
      }

      const req: AiSendMessageRequest = {
        ...params,
        sessionId: currentSessionId,
      };
      resetTurnBeforeSend();
      setLastSentRequest(req);
      const res = await aiOverlayApi.sendMessage(req);
      setActiveTaskId(res.taskId);
      return res;
    },
    [hydrateSession, resetTurnBeforeSend, session?.id, setActiveTaskId, setLastSentRequest],
  );

  const retryLastMessage = useCallback(async () => {
    if (!lastSentRequest) {
      return null;
    }
    resetTurnBeforeSend();
    const res = await aiOverlayApi.sendMessage(lastSentRequest);
    setActiveTaskId(res.taskId);
    return res;
  }, [lastSentRequest, resetTurnBeforeSend, setActiveTaskId]);

  const abortTask = useCallback(
    async (targetTaskId?: string) => {
      const taskId = targetTaskId ?? activeTaskId;
      if (!taskId) {
        return false;
      }
      const res = await aiOverlayApi.abortTask({ taskId });
      return res.aborted;
    },
    [activeTaskId],
  );

  const resolveSkillSave = useCallback(
    async (approved: boolean) => {
      if (!activeTaskId) return false;
      const res = await aiOverlayApi.resolveSkillSave({ taskId: activeTaskId, approved });
      clearSkillSave();
      return res.accepted;
    },
    [activeTaskId, clearSkillSave],
  );

  return {
    session,
    isConfigured,
    isAutonomous,
    executionMode,
    activeTaskId,
    refreshSession,
    resetSession,
    setAutonomousMode,
    setExecutionMode,
    grantSensitiveOverride,
    sendMessage,
    retryLastMessage,
    abortTask,
    resolveSkillSave,
  };
}
