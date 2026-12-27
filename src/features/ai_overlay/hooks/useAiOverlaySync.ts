import { useEffect, useRef } from 'react';
import { useAiOverlayStore } from '../store/aiOverlayStore';
import type { Unit6PublishingBindings } from '../../../shared/types/publishingBindings';

const AI_TOOL_LABEL_MAP: Record<string, string> = {
  read_page: '페이지 읽기',
  read_page_text: '페이지 본문 읽기',
  click_element: '요소 클릭',
  type_text: '텍스트 입력',
  press_key: '키 입력',
  select_option: '옵션 선택',
  scroll: '스크롤 이동',
  scroll_page: '스크롤 이동',
  navigate: '페이지 이동',
  open_new_tab: '새 탭 열기',
  switch_tab: '탭 전환',
  wait_for: '응답 대기',
};

const AI_STATUS_LABEL_MAP: Record<string, string> = {
  running: '실행 중',
  succeeded: '완료',
  retrying: '재시도 중',
  failed: '실패',
};

interface UseAiOverlaySyncOptions {
  bindings?: Unit6PublishingBindings;
  resultFocused?: boolean;
  insertInlineChip: (kind: string, rawLabel: string, meta?: string) => boolean | void;
  setApiConfigured: (v: boolean) => void;
  setAiStage?: (v: string) => void;
  setCmdAiMode: (v: boolean) => void;
  setProtectedOneTimeAllowed: (v: boolean) => void;
  setInterviewAnswers: (v: Record<string, string>) => void;
  setResultContent: (v: any) => void;
  setErrorOrAborted: (v: any) => void;
  setIsRunningPlan: (v: boolean) => void;
  setPlanSteps: (updater: any) => void;
  setCapturedClip: (v: any) => void;
  setStatusStep: (v: { key: number; text: string }) => void;
}

/**
 * Tauri 환경에서 `bindings.aiOverlay` 스토어 상태를 플로팅 AI 오버레이 UI 상태로 동기화한다.
 */
export function useAiOverlaySync({
  bindings,
  resultFocused,
  insertInlineChip,
  setApiConfigured,
  setAiStage,
  setCmdAiMode,
  setProtectedOneTimeAllowed,
  setInterviewAnswers,
  setResultContent,
  setErrorOrAborted,
  setIsRunningPlan,
  setPlanSteps,
  setCapturedClip,
  setStatusStep,
}: UseAiOverlaySyncOptions): void {
  const lastSyncedPlanTaskIdRef = useRef<string | null>(null);
  const lastSyncedQuoteRef = useRef<string | null>(null);
  const lastSyncedCropRef = useRef<string | null>(null);
  const lastSyncedInterviewKeyRef = useRef<string | null>(null);

  const isConfigured = useAiOverlayStore((s) => s.isConfigured);
  const overlayState = useAiOverlayStore((s) => s.overlayState);
  const activeTaskId = useAiOverlayStore((s) => s.activeTaskId);
  const interviewQuestions = useAiOverlayStore((s) => s.interviewQuestions);
  const planSteps = useAiOverlayStore((s) => s.planSteps);
  const planStepStatuses = useAiOverlayStore((s) => s.planStepStatuses);
  const quoteText = useAiOverlayStore((s) => s.quoteText);
  const regionCropBase64 = useAiOverlayStore((s) => s.regionCropBase64);
  const toolSteps = useAiOverlayStore((s) => s.toolSteps);
  const switchedModel = useAiOverlayStore((s) => s.switchedModel);
  const streamText = useAiOverlayStore((s) => s.streamText);
  const stoppedStepId = useAiOverlayStore((s) => s.stoppedStepId);
  const inlineError = useAiOverlayStore((s) => s.inlineError);

  useEffect(() => {
    if (!bindings?.isTauri) return;
    const ai = {
      isConfigured,
      overlayState,
      activeTaskId,
      interviewQuestions,
      planSteps,
      planStepStatuses,
      quoteText,
      regionCropBase64,
      toolSteps,
      switchedModel,
      streamText,
      stoppedStepId,
      inlineError,
    };
    setApiConfigured(ai.isConfigured);
    const stageMap: Record<string, string> = {
      Idle: 'closed',
      Launcher: 'command',
      Protected: 'command',
      Interviewing: 'interview',
      Planning: 'plan',
      Collecting: 'status',
      StatusBar: 'status',
      StreamingOverlay: 'result',
      ErrorOrAborted: 'result',
    };
    setAiStage?.(stageMap[ai.overlayState] || 'closed');

    if (ai.overlayState === 'Protected') {
      setCmdAiMode(true);
      setProtectedOneTimeAllowed(false);
    }

    if (ai.overlayState === 'Interviewing') {
      const interviewKey = `${ai.activeTaskId ?? ''}:${ai.interviewQuestions.map((q) => q.id).join(',')}`;
      if (lastSyncedInterviewKeyRef.current !== interviewKey) {
        lastSyncedInterviewKeyRef.current = interviewKey;
        setInterviewAnswers({});
      }
    } else {
      lastSyncedInterviewKeyRef.current = null;
    }

    if (ai.overlayState === 'Idle') {
      setResultContent(null);
      setErrorOrAborted(null);
      setIsRunningPlan(false);
      setPlanSteps((prev: any[]) => (prev.length === 0 ? prev : []));
      lastSyncedPlanTaskIdRef.current = null;
    } else if (ai.planSteps.length === 0) {
      setIsRunningPlan(false);
      setPlanSteps((prev: any[]) => (prev.length === 0 ? prev : []));
      lastSyncedPlanTaskIdRef.current = null;
    } else {
      const sameTask = Boolean(ai.activeTaskId && lastSyncedPlanTaskIdRef.current === ai.activeTaskId);
      lastSyncedPlanTaskIdRef.current = ai.activeTaskId ?? null;
      setIsRunningPlan(true);
      setPlanSteps((prev: any[]) =>
        ai.planSteps.map((s) => {
          const prevStep = sameTask ? prev.find((p) => p.id === s.id) : undefined;
          return {
            id: s.id,
            label: s.title,
            enabled: prevStep ? prevStep.enabled : s.included,
            status:
              ai.planStepStatuses[s.id] === 'completed'
                ? 'done'
                : ai.planStepStatuses[s.id] === 'running'
                  ? 'active'
                  : ai.planStepStatuses[s.id] === 'aborted' || ai.planStepStatuses[s.id] === 'failed'
                    ? 'stopped'
                    : 'pending',
          };
        }),
      );
    }

    if (ai.quoteText && ai.quoteText !== lastSyncedQuoteRef.current) {
      lastSyncedQuoteRef.current = ai.quoteText;
      setCmdAiMode(true);
      const snippet = ai.quoteText.slice(0, 28);
      setTimeout(() => insertInlineChip('quote', `인용: ${snippet}`), 20);
    } else if (!ai.quoteText) {
      lastSyncedQuoteRef.current = null;
    }

    if (ai.regionCropBase64 && ai.regionCropBase64 !== lastSyncedCropRef.current) {
      lastSyncedCropRef.current = ai.regionCropBase64;
      setCmdAiMode(true);
      setCapturedClip({ label: '영역 캡처', rect: { x: 0, y: 0, w: 0, h: 0 }, pane: 'left' });
      const tryInsert = (attempt: number) => {
        if (useAiOverlayStore.getState().regionCropBase64 !== ai.regionCropBase64) return;
        const inserted = insertInlineChip('capture', '영역 캡처');
        if (inserted === false && attempt < 4) {
          setTimeout(() => tryInsert(attempt + 1), 60 * (attempt + 1));
        }
      };
      setTimeout(() => tryInsert(0), 20);
    } else if (!ai.regionCropBase64) {
      lastSyncedCropRef.current = null;
    }

    if (ai.toolSteps.length > 0) {
      const latest = ai.toolSteps[ai.toolSteps.length - 1];
      const toolText = AI_TOOL_LABEL_MAP[latest.toolName] ?? '작업 처리';
      const stateText = AI_STATUS_LABEL_MAP[latest.status] ?? '진행 중';
      const includedSteps = ai.planSteps.filter((s) => s.included);
      const runningIdx = includedSteps.findIndex((s) => ai.planStepStatuses[s.id] === 'running');
      const planPrefix =
        includedSteps.length > 0 && runningIdx >= 0
          ? `[${runningIdx + 1}/${includedSteps.length}] `
          : '';
      setStatusStep({
        key: latest.step,
        text: `${planPrefix}${toolText}: ${latest.detail || stateText}`,
      });
    } else if (ai.switchedModel) {
      setStatusStep({
        key: 0,
        text: `화면 분석 모드(${ai.switchedModel.model})로 전환 중...`,
      });
    }

    const visionSwitchedLabel = ai.switchedModel
      ? `${ai.switchedModel.model} (${ai.switchedModel.reason})`
      : false;

    if (ai.streamText) {
      setResultContent({
        title: 'AI 응답',
        visionSwitched: visionSwitchedLabel,
        blocks: ai.streamText.split(/\n\n+/).filter(Boolean),
      });
    } else if (ai.overlayState === 'ErrorOrAborted') {
      setResultContent({
        title: '작업 중단 또는 오류',
        visionSwitched: visionSwitchedLabel,
        blocks: ['실행이 완료되기 전에 중단되었거나 오류가 발생했습니다.'],
      });
    }

    const resolvedStepLabel =
      ai.planSteps.find((s) => s.id === ai.stoppedStepId)?.title || ai.stoppedStepId || '작업 단계';

    if (ai.inlineError) {
      const code = ai.inlineError.code;
      const kind =
        code === 'AI_INLINE_UNAUTHORIZED'
          ? 'auth_401'
          : code === 'AI_INLINE_CONTEXT_EXCEEDED'
            ? 'context_overflow'
            : code === 'AI_INLINE_RATE_LIMITED' || code === 'AI_INLINE_TIMEOUT'
              ? 'transient'
              : 'aborted';
      setErrorOrAborted({
        kind,
        reason: ai.inlineError.message,
        stoppedStepId: ai.stoppedStepId,
        stoppedStepLabel: resolvedStepLabel,
      });
    } else if (ai.overlayState === 'ErrorOrAborted') {
      setErrorOrAborted({
        kind: 'aborted',
        reason: '사용자가 작업을 중단했습니다.',
        stoppedStepId: ai.stoppedStepId,
        stoppedStepLabel: resolvedStepLabel,
      });
    } else {
      setErrorOrAborted(null);
    }
  }, [
    bindings?.isTauri,
    isConfigured,
    overlayState,
    activeTaskId,
    interviewQuestions,
    planSteps,
    planStepStatuses,
    quoteText,
    regionCropBase64,
    toolSteps,
    switchedModel,
    streamText,
    stoppedStepId,
    inlineError,
  ]);

  const setOverlayFocusedRef = useRef(bindings?.aiOverlay?.onSetOverlayFocused);
  setOverlayFocusedRef.current = bindings?.aiOverlay?.onSetOverlayFocused;
  const isTauriEnv = Boolean(bindings?.isTauri);
  useEffect(() => {
    if (!isTauriEnv || !setOverlayFocusedRef.current || resultFocused === undefined) return;
    setOverlayFocusedRef.current(resultFocused);
  }, [isTauriEnv, resultFocused]);
}
