import { useCallback, useRef } from 'react';
import { launcherApi } from '../../../shared/api/launcherApi';
import { isTauriRuntime } from '../../../shared/utils/runtime';
import type { Unit6PublishingBindings } from '../../../shared/types/publishingBindings';

interface UseAiOverlayActionsOptions {
  bindings?: Unit6PublishingBindings;
  activeTabId: string;
  apiConfigured: boolean;
  aiStage: string;
  inlineApproval: any;
  isRunningPlan: boolean;
  statusStep: { key: number; text: string };
  clearTimers: () => void;
  parseRichEditor: () => {
    text: string;
    hasPlan: boolean;
    hasPopup?: boolean;
    hasCapture: boolean;
    mentionedTabIds: string[];
    skillSlug?: string;
  };
  clearRichEditor: () => void;
  activateAiMode: (initialText?: string) => void;
  showToast: (msg: string) => void;
  setAiStage: (v: string) => void;
  setAiCursor: (v: any) => void;
  setInlineApproval: (v: any) => void;
  setResultContent: (v: any) => void;
  setErrorOrAborted: (v: any) => void;
  setCapturedClip: (v: any) => void;
  setIsRunningPlan: (v: boolean) => void;
  setStatusChecklistOpen: (v: boolean) => void;
  setPlanSteps: (updater: any) => void;
  setResultFocused: (v: boolean) => void;
}

/**
 * `ai_overlay` 및 인라인 `hitl` 승인의 실제 Tauri IPC 제출·중단·세션 초기화 핸들러를 제공한다.
 */
export function useAiOverlayActions({
  bindings,
  activeTabId,
  apiConfigured,
  aiStage,
  inlineApproval,
  isRunningPlan,
  statusStep,
  clearTimers,
  parseRichEditor,
  clearRichEditor,
  activateAiMode,
  showToast,
  setAiStage,
  setAiCursor,
  setInlineApproval,
  setResultContent,
  setErrorOrAborted,
  setCapturedClip,
  setIsRunningPlan,
  setStatusChecklistOpen,
  setPlanSteps,
  setResultFocused,
}: UseAiOverlayActionsOptions) {
  const lastRunRef = useRef<(() => void) | null>(null);

  const handleAbortAi = useCallback(
    (reason = '사용자 요청으로 AI 작업을 중단했습니다.') => {
      if (inlineApproval) {
        void bindings?.hitl?.onEmergencyAbort?.();
      } else {
        void bindings?.aiOverlay?.onAbortTask?.();
      }
      clearTimers();
      setAiCursor(null);
      setInlineApproval(null);

      if (aiStage === 'status' || inlineApproval) {
        if (isRunningPlan) {
          setPlanSteps((prev: any[]) =>
            prev.map((s) => (s.status === 'active' ? { ...s, status: 'stopped' } : s)),
          );
        }
        setErrorOrAborted({
          kind: 'aborted',
          reason,
          stoppedStepId: null,
          stoppedStepLabel: statusStep.text,
        });
        setResultContent((prev: any) => ({
          title: prev?.title || '작업 중단됨',
          visionSwitched: false,
          blocks:
            prev?.blocks?.length > 0
              ? prev.blocks
              : ['진행 중이던 작업이 중단되었습니다. 이미 완료된 변경 사항은 그대로 유지됩니다.'],
        }));
        setResultFocused(true);
        setAiStage('result');
        return;
      }

      setIsRunningPlan(false);
      setStatusChecklistOpen(false);
      setErrorOrAborted(null);
      setAiStage('closed');
      showToast(reason);
    },
    [
      aiStage,
      bindings,
      clearTimers,
      inlineApproval,
      isRunningPlan,
      setAiCursor,
      setAiStage,
      setErrorOrAborted,
      setInlineApproval,
      setIsRunningPlan,
      setPlanSteps,
      setResultContent,
      setResultFocused,
      setStatusChecklistOpen,
      showToast,
      statusStep.text,
    ],
  );

  const handleResetAiConversation = useCallback(() => {
    void bindings?.aiOverlay?.onResetSession?.();
    if (isTauriRuntime()) {
      void launcherApi
        .clearCapturedRegionHighlight(activeTabId || undefined, { suppressAutoFeedback: true })
        .catch(() => {});
    }
    clearTimers();
    setAiCursor(null);
    setInlineApproval(null);
    setResultContent(null);
    setErrorOrAborted(null);
    setCapturedClip(null);
    setIsRunningPlan(false);
    setStatusChecklistOpen(false);
    clearRichEditor();
    setAiStage('command');
    activateAiMode('');
    showToast('새 대화를 시작했습니다.');
  }, [
    activateAiMode,
    activeTabId,
    bindings,
    clearRichEditor,
    clearTimers,
    setAiCursor,
    setAiStage,
    setCapturedClip,
    setErrorOrAborted,
    setInlineApproval,
    setIsRunningPlan,
    setResultContent,
    setStatusChecklistOpen,
    showToast,
  ]);

  const handleApproveInlineAction = useCallback(() => {
    if (!inlineApproval || !bindings?.hitl?.pendingApproval) return;
    void bindings.hitl.onApprove(inlineApproval.value);
    setInlineApproval(null);
  }, [bindings, inlineApproval, setInlineApproval]);

  const handleRejectInlineAction = useCallback(
    (reason: string) => {
      if (!bindings?.hitl?.pendingApproval) return;
      void bindings.hitl.onReject(reason);
      setInlineApproval(null);
    },
    [bindings, setInlineApproval],
  );

  const handleSubmitAiPrompt = useCallback(
    (overridePrompt: string | null = null, forcePlan = false) => {
      if (!apiConfigured) {
        showToast('API 키를 먼저 설정해 주세요.');
        return;
      }

      const parsed = overridePrompt
        ? {
            text: overridePrompt,
            hasPlan: forcePlan || overridePrompt.includes('@plan'),
            hasPopup: overridePrompt.includes('@popup'),
            hasCapture: false,
            mentionedTabIds: [] as string[],
            skillSlug: undefined as string | undefined,
          }
        : parseRichEditor();

      const promptText = parsed.text.trim();
      if ((!promptText && !parsed.skillSlug) || !bindings?.aiOverlay) return;

      setResultContent(null);
      setErrorOrAborted(null);

      lastRunRef.current = () => {
        void bindings.aiOverlay?.onSendMessage({
          tabId: activeTabId,
          text: promptText,
          quoteText: bindings.aiOverlay.quoteText ?? undefined,
          regionCropBase64: bindings.aiOverlay.regionCropBase64 ?? undefined,
          mentionedTabIds: parsed.mentionedTabIds.length > 0 ? parsed.mentionedTabIds : undefined,
          planMode: parsed.hasPlan,
          skillSlug: parsed.skillSlug,
          usePopup: parsed.hasPopup || undefined,
        });
      };

      void bindings.aiOverlay.onSendMessage({
        tabId: activeTabId,
        text: promptText,
        quoteText: bindings.aiOverlay.quoteText ?? undefined,
        regionCropBase64: bindings.aiOverlay.regionCropBase64 ?? undefined,
        mentionedTabIds: parsed.mentionedTabIds.length > 0 ? parsed.mentionedTabIds : undefined,
        planMode: parsed.hasPlan,
        skillSlug: parsed.skillSlug,
        usePopup: parsed.hasPopup || undefined,
      });
      clearRichEditor();
    },
    [activeTabId, apiConfigured, bindings, clearRichEditor, parseRichEditor, showToast],
  );

  return {
    lastRunRef,
    handleAbortAi,
    handleResetAiConversation,
    handleApproveInlineAction,
    handleRejectInlineAction,
    handleSubmitAiPrompt,
  };
}
