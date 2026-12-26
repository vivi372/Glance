import { invokeCommand, type InvokeOptions } from '../../../shared/api/tauriClient';
import type {
  AiAbortTaskRequest,
  AiAbortTaskResponse,
  AiAcceptedResponse,
  AiGetActiveSessionResponse,
  AiGrantSensitiveOverrideRequest,
  AiGrantSensitiveOverrideResponse,
  AiResetSessionResponse,
  AiResolvePlanRequest,
  AiSendMessageRequest,
  AiSendMessageResponse,
  AiSetAutonomousModeRequest,
  AiSetAutonomousModeResponse,
  AiSetOverlayWindowRequest,
  AiSubmitInterviewRequest,
  BrowserSuccessResponse,
} from '../../../shared/types/ipc';

/**
 * `ai_overlay` 도메인 Tauri IPC 호출 래퍼.
 * 모든 호출은 `invokeCommand`를 통해 `traceId` 로깅 및 `MODAL`/`TOAST` 자동 분기를 거친다.
 */
export const aiOverlayApi = {
  getActiveSession(options?: InvokeOptions<AiGetActiveSessionResponse>) {
    return invokeCommand<AiGetActiveSessionResponse>('ai_get_active_session', undefined, options);
  },

  resetSession(options?: InvokeOptions<AiResetSessionResponse>) {
    return invokeCommand<AiResetSessionResponse>('ai_reset_session', undefined, options);
  },

  sendMessage(req: AiSendMessageRequest, options?: InvokeOptions<AiSendMessageResponse>) {
    return invokeCommand<AiSendMessageResponse>(
      'ai_send_message',
      {
        sessionId: req.sessionId,
        tabId: req.tabId,
        text: req.text,
        quoteText: req.quoteText,
        regionCropBase64: req.regionCropBase64,
        mentionedTabIds: req.mentionedTabIds,
        useVision: req.useVision,
        skipInterview: req.skipInterview,
        planMode: req.planMode,
        skillSlug: req.skillSlug,
        usePopup: req.usePopup,
      },
      options,
    );
  },

  submitInterview(req: AiSubmitInterviewRequest, options?: InvokeOptions<AiAcceptedResponse>) {
    return invokeCommand<AiAcceptedResponse>(
      'ai_submit_interview',
      {
        taskId: req.taskId,
        answers: req.answers,
      },
      options,
    );
  },

  resolvePlan(req: AiResolvePlanRequest, options?: InvokeOptions<AiAcceptedResponse>) {
    return invokeCommand<AiAcceptedResponse>(
      'ai_resolve_plan',
      {
        taskId: req.taskId,
        action: req.action,
        selectedStepIds: req.selectedStepIds,
        revisionPrompt: req.revisionPrompt,
      },
      options,
    );
  },

  resolveSkillSave(
    req: { taskId: string; approved: boolean },
    options?: InvokeOptions<AiAcceptedResponse>,
  ) {
    return invokeCommand<AiAcceptedResponse>(
      'ai_resolve_skill_save',
      { taskId: req.taskId, approved: req.approved },
      options,
    );
  },

  resolveHitl(
    req: {
      taskId: string;
      actionId: string;
      decision: 'approve' | 'reject';
      modifiedText?: string;
      rejectReason?: string;
      autoApproveReversible?: boolean;
    },
    options?: InvokeOptions<AiAcceptedResponse>,
  ) {
    return invokeCommand<AiAcceptedResponse>(
      'hitl_resolve_action',
      {
        taskId: req.taskId,
        actionId: req.actionId,
        decision: req.decision,
        modifiedText: req.modifiedText,
        rejectReason: req.rejectReason,
        autoApproveReversible: req.autoApproveReversible,
      },
      options,
    );
  },

  grantSensitiveOverride(
    req: AiGrantSensitiveOverrideRequest,
    options?: InvokeOptions<AiGrantSensitiveOverrideResponse>,
  ) {
    return invokeCommand<AiGrantSensitiveOverrideResponse>(
      'ai_grant_sensitive_override',
      { tabId: req.tabId },
      options,
    );
  },

  abortTask(req: AiAbortTaskRequest, options?: InvokeOptions<AiAbortTaskResponse>) {
    return invokeCommand<AiAbortTaskResponse>('ai_abort_task', { taskId: req.taskId }, options);
  },

  setAutonomousMode(
    req: AiSetAutonomousModeRequest,
    options?: InvokeOptions<AiSetAutonomousModeResponse>,
  ) {
    return invokeCommand<AiSetAutonomousModeResponse>(
      'ai_set_autonomous_mode',
      { enabled: req.enabled, executionMode: req.executionMode },
      options,
    );
  },

  setOverlayWindow(
    req: AiSetOverlayWindowRequest,
    options?: InvokeOptions<BrowserSuccessResponse>,
  ) {
    return invokeCommand<BrowserSuccessResponse>(
      'ai_set_overlay_window',
      {
        mode: req.mode,
        opacity: req.opacity,
      },
      options,
    );
  },
};
