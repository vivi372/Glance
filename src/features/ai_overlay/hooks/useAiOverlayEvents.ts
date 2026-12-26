import { useEffect } from 'react';
import { listenEvent } from '../../../shared/api/tauriClient';
import { skillsApi } from '../../../shared/api/skillsApi';
import type {
  AiInterviewRequestedPayload,
  AiPlanProposedPayload,
  AiPlanStepUpdatedPayload,
  AiSkillSaveRequestedPayload,
  AiStatusChangedPayload,
  AiStreamChunkPayload,
  AiTaskFinishedPayload,
  AiToolStepPayload,
  BrowserRegionCapturedPayload,
  BrowserSelectionAskedPayload,
  BrowserWebviewCrashedPayload,
  HitlApprovalRequestedPayload,
} from '../../../shared/types/ipc';
import { useAiOverlayStore } from '../store/aiOverlayStore';

/**
 * `ai_overlay` 관련 실시간 이벤트(`browser:selection_asked`, `browser:region_captured`, `ai:*`)를 구독한다.
 */
export function useAiOverlayEvents(): void {
  const setQuoteText = useAiOverlayStore((s) => s.setQuoteText);
  const setRegionCropBase64 = useAiOverlayStore((s) => s.setRegionCropBase64);
  const setOverlayState = useAiOverlayStore((s) => s.setOverlayState);
  const applyStatusChanged = useAiOverlayStore((s) => s.applyStatusChanged);
  const applyInterviewRequested = useAiOverlayStore((s) => s.applyInterviewRequested);
  const applySkillSaveRequested = useAiOverlayStore((s) => s.applySkillSaveRequested);
  const applyOverlayHitlRequested = useAiOverlayStore((s) => s.applyOverlayHitlRequested);
  const setSkills = useAiOverlayStore((s) => s.setSkills);
  const applyPlanProposed = useAiOverlayStore((s) => s.applyPlanProposed);
  const applyPlanStepUpdated = useAiOverlayStore((s) => s.applyPlanStepUpdated);
  const applyStreamChunk = useAiOverlayStore((s) => s.applyStreamChunk);
  const applyToolStep = useAiOverlayStore((s) => s.applyToolStep);
  const applyTaskFinished = useAiOverlayStore((s) => s.applyTaskFinished);
  const applyWebviewCrashed = useAiOverlayStore((s) => s.applyWebviewCrashed);

  useEffect(() => {
    let disposed = false;
    const unlisteners: Array<() => void> = [];

    const register = async () => {
      void skillsApi
        .listSkills({ suppressAutoFeedback: true })
        .then((list) => {
          if (!disposed) setSkills(list);
        })
        .catch(() => {});

      const fns = await Promise.all([
        listenEvent<BrowserSelectionAskedPayload>('browser:selection_asked', (p) => {
          setQuoteText(p.selectedText);
          setOverlayState('Launcher');
        }),
        listenEvent<BrowserRegionCapturedPayload>('browser:region_captured', (p) => {
          setRegionCropBase64(p.cropImageBase64);
          setOverlayState('Launcher');
        }),
        listenEvent<{ mode?: string }>('ai:overlay_mode_changed', (p) => {
          if (p?.mode === 'hidden') {
            setOverlayState('Idle');
          }
        }),
        listenEvent<AiStatusChangedPayload>('ai:status_changed', (p) => applyStatusChanged(p)),
        listenEvent<AiInterviewRequestedPayload>('ai:interview_requested', (p) =>
          applyInterviewRequested(p),
        ),
        listenEvent<AiSkillSaveRequestedPayload>('ai:skill_save_requested', (p) =>
          applySkillSaveRequested(p),
        ),
        listenEvent<HitlApprovalRequestedPayload>('ai:hitl_approval_requested', (p) => {
          if (p?.routeToOverlay) {
            applyOverlayHitlRequested(p);
          }
        }),
        listenEvent('skills:changed', () => {
          void skillsApi
            .listSkills({ suppressAutoFeedback: true })
            .then((list) => {
              if (!disposed) setSkills(list);
            })
            .catch(() => {});
        }),
        listenEvent<AiPlanProposedPayload>('ai:plan_proposed', (p) =>
          applyPlanProposed(p.taskId, p.steps),
        ),
        listenEvent<AiPlanStepUpdatedPayload>('ai:plan_step_updated', (p) =>
          applyPlanStepUpdated(p),
        ),
        listenEvent<AiStreamChunkPayload>('ai:stream_chunk', (p) =>
          applyStreamChunk(p.taskId, p.messageId, p.delta),
        ),
        listenEvent<AiToolStepPayload>('ai:tool_step', (p) => applyToolStep(p)),
        listenEvent<AiTaskFinishedPayload>('ai:task_finished', (p) => applyTaskFinished(p)),
        listenEvent<BrowserWebviewCrashedPayload>('browser:webview_crashed', (p) =>
          applyWebviewCrashed(p.tabId),
        ),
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
  }, [
    applyInterviewRequested,
    applyPlanProposed,
    applyPlanStepUpdated,
    applyStatusChanged,
    applyStreamChunk,
    applyTaskFinished,
    applyToolStep,
    applyWebviewCrashed,
    setOverlayState,
    setQuoteText,
    setRegionCropBase64,
  ]);
}
