import { create } from 'zustand';
import type {
  AiInterviewQuestionDto,
  AiInterviewRequestedPayload,
  AiPlanStepDto,
  AiPlanStepUpdatedPayload,
  AiSendMessageRequest,
  AiStatusChangedPayload,
  AiTaskFinishedPayload,
  AiToolStepPayload,
  ChatSessionDto,
  OverlayState,
  WebviewActingState,
} from '../../../shared/types/ipc';

/** 마크다운 결과 오버레이 활성 불투명도 (스펙 70~90% 범위) */
export const OVERLAY_ACTIVE_OPACITY = 0.85;
/** 마크다운 결과 오버레이 비활성(바깥 클릭) 불투명도 */
export const OVERLAY_INACTIVE_OPACITY = 0.1;

export type PlanStepStatus = AiPlanStepUpdatedPayload['status'];

export interface AiOverlayState {
  session: ChatSessionDto | null;
  isConfigured: boolean;
  isAutonomous: boolean;
  activeTaskId: string | null;
  activeTabId: string | null;
  overlayState: OverlayState;
  webviewState: WebviewActingState;
  protectionReason: string | null;
  switchedModel: AiStatusChangedPayload['switchedModel'] | null;

  /** 첨부 맥락 (인용·영역 캡처·멘션) */
  quoteText: string | null;
  regionCropBase64: string | null;
  mentionedTabIds: string[];
  planMode: boolean;

  /** 인터뷰 & 플랜 */
  interviewReason: AiInterviewRequestedPayload['reason'] | null;
  interviewQuestions: AiInterviewQuestionDto[];
  planSteps: AiPlanStepDto[];
  planStepStatuses: Record<string, PlanStepStatus>;

  /** 상태 표시줄 & 스트리밍 결과 */
  toolSteps: AiToolStepPayload[];
  streamText: string;
  activeMessageId: string | null;
  stoppedStepId: string | null;
  lastOutcome: AiTaskFinishedPayload['outcome'] | null;
  inlineError: AiTaskFinishedPayload['inlineError'] | null;
  lastSentRequest: AiSendMessageRequest | null;
  overlayOpacity: number;
  isOverlayFocused: boolean;

  hydrateSession: (session: ChatSessionDto, isConfigured: boolean, isAutonomous: boolean) => void;
  setAutonomous: (enabled: boolean) => void;
  setOverlayState: (overlayState: OverlayState) => void;
  setQuoteText: (text: string | null) => void;
  setRegionCropBase64: (crop: string | null) => void;
  setMentionedTabIds: (tabIds: string[]) => void;
  setPlanMode: (enabled: boolean) => void;
  setOverlayFocused: (focused: boolean) => void;
  setLastSentRequest: (req: AiSendMessageRequest | null) => void;
  setActiveTaskId: (taskId: string | null) => void;

  applyStatusChanged: (payload: AiStatusChangedPayload) => void;
  applyInterviewRequested: (payload: AiInterviewRequestedPayload) => void;
  applyPlanProposed: (taskId: string, steps: AiPlanStepDto[]) => void;
  applyPlanStepUpdated: (payload: AiPlanStepUpdatedPayload) => void;
  applyStreamChunk: (taskId: string, messageId: string, delta: string) => void;
  applyToolStep: (payload: AiToolStepPayload) => void;
  applyTaskFinished: (payload: AiTaskFinishedPayload) => void;
  applyWebviewCrashed: (tabId: string) => void;
  resetTurnBeforeSend: () => void;
  clearTaskForNewConversation: (nextSession: ChatSessionDto) => void;
  reset: () => void;
}

export const useAiOverlayStore = create<AiOverlayState>((set) => ({
  session: null,
  isConfigured: true,
  isAutonomous: false,
  activeTaskId: null,
  activeTabId: null,
  overlayState: 'Idle',
  webviewState: 'Idle',
  protectionReason: null,
  switchedModel: null,

  quoteText: null,
  regionCropBase64: null,
  mentionedTabIds: [],
  planMode: false,

  interviewReason: null,
  interviewQuestions: [],
  planSteps: [],
  planStepStatuses: {},

  toolSteps: [],
  streamText: '',
  activeMessageId: null,
  stoppedStepId: null,
  lastOutcome: null,
  inlineError: null,
  lastSentRequest: null,
  overlayOpacity: OVERLAY_ACTIVE_OPACITY,
  isOverlayFocused: true,

  hydrateSession: (session, isConfigured, isAutonomous) =>
    set({ session, isConfigured, isAutonomous }),

  setAutonomous: (isAutonomous) => set({ isAutonomous }),
  setOverlayState: (overlayState) => set({ overlayState }),
  setQuoteText: (quoteText) => set({ quoteText }),
  setRegionCropBase64: (regionCropBase64) => set({ regionCropBase64 }),
  setMentionedTabIds: (mentionedTabIds) => set({ mentionedTabIds }),
  setPlanMode: (planMode) => set({ planMode }),
  setOverlayFocused: (isOverlayFocused) =>
    set((state) => {
      if (state.isOverlayFocused === isOverlayFocused) {
        return state;
      }
      return {
        isOverlayFocused,
        overlayOpacity: isOverlayFocused ? OVERLAY_ACTIVE_OPACITY : OVERLAY_INACTIVE_OPACITY,
      };
    }),
  setLastSentRequest: (lastSentRequest) => set({ lastSentRequest }),
  setActiveTaskId: (activeTaskId) => set({ activeTaskId }),

  applyStatusChanged: (payload) =>
    set({
      activeTaskId: payload.taskId,
      activeTabId: payload.tabId,
      overlayState: payload.overlayState,
      webviewState: payload.webviewState,
      protectionReason: payload.protectionReason ?? null,
      switchedModel: payload.switchedModel ?? null,
    }),

  applyInterviewRequested: (payload) =>
    set({
      activeTaskId: payload.taskId,
      overlayState: 'Interviewing',
      interviewReason: payload.reason ?? 'clarification',
      interviewQuestions: payload.questions,
    }),

  applyPlanProposed: (taskId, steps) =>
    set(() => {
      const statuses: Record<string, PlanStepStatus> = {};
      for (const s of steps) {
        statuses[s.id] = 'pending';
      }
      return {
        activeTaskId: taskId,
        overlayState: 'Planning',
        planSteps: steps,
        planStepStatuses: statuses,
      };
    }),

  applyPlanStepUpdated: (payload) =>
    set((state) => ({
      planStepStatuses: {
        ...state.planStepStatuses,
        [payload.stepId]: payload.status,
      },
    })),

  applyStreamChunk: (taskId, messageId, delta) =>
    set((state) => {
      const isNewStream =
        state.activeTaskId !== taskId || state.activeMessageId !== messageId;
      return {
        activeTaskId: taskId,
        activeMessageId: messageId,
        overlayState: 'StreamingOverlay',
        streamText: isNewStream ? delta : state.streamText + delta,
      };
    }),

  applyToolStep: (payload) =>
    set((state) => {
      const existingIdx = state.toolSteps.findIndex((s) => s.step === payload.step);
      const next = [...state.toolSteps];
      if (existingIdx >= 0) {
        next[existingIdx] = payload;
      } else {
        next.push(payload);
      }
      return { toolSteps: next };
    }),

  applyTaskFinished: (payload) =>
    set((state) => {
      const keepCrashError =
        state.activeTaskId === payload.taskId &&
        state.inlineError?.code === 'BROWSER_MODAL_WEBVIEW_CRASH' &&
        payload.outcome === 'aborted' &&
        !payload.inlineError;
      return {
        activeTaskId: payload.taskId,
        activeTabId: null,
        activeMessageId: payload.messageId,
        lastOutcome: payload.outcome,
        stoppedStepId: payload.stoppedStepId ?? state.stoppedStepId ?? null,
        inlineError: keepCrashError ? state.inlineError : (payload.inlineError ?? null),
        overlayState:
          payload.outcome === 'completed'
            ? 'StreamingOverlay'
            : 'ErrorOrAborted',
        webviewState: 'Idle',
        // 부분 응답과 플랜 단계 상태는 그대로 보존한다
        streamText: state.streamText,
        planStepStatuses: state.planStepStatuses,
      };
    }),

  applyWebviewCrashed: (tabId) =>
    set((state) => {
      const isRunningState =
        state.overlayState === 'StatusBar' ||
        state.overlayState === 'Collecting' ||
        state.overlayState === 'Planning' ||
        state.overlayState === 'Interviewing' ||
        state.overlayState === 'StreamingOverlay';
      if (state.activeTabId !== tabId || !isRunningState || state.lastOutcome !== null) {
        return state;
      }
      const nextStatuses = { ...state.planStepStatuses };
      let stoppedStepId = state.stoppedStepId;
      for (const step of state.planSteps) {
        if (nextStatuses[step.id] === 'running') {
          nextStatuses[step.id] = 'aborted';
          if (!stoppedStepId) {
            stoppedStepId = step.id;
          }
        }
      }
      return {
        activeTabId: null,
        overlayState: 'ErrorOrAborted',
        webviewState: 'Idle',
        lastOutcome: 'aborted',
        stoppedStepId,
        inlineError: {
          code: 'BROWSER_MODAL_WEBVIEW_CRASH',
          message: '웹 페이지가 예기치 않게 종료되어 AI 작업을 중단했습니다.',
          actionType: 'retry',
        },
        streamText: state.streamText,
        planStepStatuses: nextStatuses,
        overlayOpacity: OVERLAY_ACTIVE_OPACITY,
      };
    }),

  resetTurnBeforeSend: () =>
    set({
      switchedModel: null,
      quoteText: null,
      regionCropBase64: null,
      interviewReason: null,
      interviewQuestions: [],
      planSteps: [],
      planStepStatuses: {},
      toolSteps: [],
      streamText: '',
      activeMessageId: null,
      stoppedStepId: null,
      lastOutcome: null,
      inlineError: null,
    }),

  clearTaskForNewConversation: (nextSession) =>
    set({
      session: nextSession,
      activeTaskId: null,
      activeTabId: null,
      overlayState: 'Launcher',
      webviewState: 'Idle',
      protectionReason: null,
      switchedModel: null,
      quoteText: null,
      regionCropBase64: null,
      mentionedTabIds: [],
      planMode: false,
      interviewReason: null,
      interviewQuestions: [],
      planSteps: [],
      planStepStatuses: {},
      toolSteps: [],
      streamText: '',
      activeMessageId: null,
      stoppedStepId: null,
      lastOutcome: null,
      inlineError: null,
      lastSentRequest: null,
      overlayOpacity: OVERLAY_ACTIVE_OPACITY,
      isOverlayFocused: true,
    }),

  reset: () =>
    set({
      session: null,
      isConfigured: true,
      isAutonomous: false,
      activeTaskId: null,
      activeTabId: null,
      overlayState: 'Idle',
      webviewState: 'Idle',
      protectionReason: null,
      switchedModel: null,
      quoteText: null,
      regionCropBase64: null,
      mentionedTabIds: [],
      planMode: false,
      interviewReason: null,
      interviewQuestions: [],
      planSteps: [],
      planStepStatuses: {},
      toolSteps: [],
      streamText: '',
      activeMessageId: null,
      stoppedStepId: null,
      lastOutcome: null,
      inlineError: null,
      lastSentRequest: null,
      overlayOpacity: OVERLAY_ACTIVE_OPACITY,
      isOverlayFocused: true,
    }),
}));
