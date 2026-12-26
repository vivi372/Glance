import { create } from 'zustand';
import type {
  AiInterviewQuestionDto,
  AiInterviewRequestedPayload,
  AiPlanStepDto,
  AiPlanStepUpdatedPayload,
  AiSendMessageRequest,
  AiSkillSaveRequestedPayload,
  AiStatusChangedPayload,
  AiTaskFinishedPayload,
  AiToolStepPayload,
  ChatSessionDto,
  ExecutionMode,
  HitlApprovalRequestedPayload,
  OverlayState,
  SkillDefinition,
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
  executionMode: ExecutionMode;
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
  skills: SkillDefinition[];
  pendingSkillSave: AiSkillSaveRequestedPayload | null;
  pendingOverlayHitl: HitlApprovalRequestedPayload | null;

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
  aiStage: string;
  cmdAiMode: boolean;
  aiSweepKey: number;
  cmdQuery: string;
  cmdSelectedIdx: number;
  protectedOneTimeAllowed: boolean;
  aiPos: { x: number; y: number } | null;
  isDraggingAi: boolean;
  capturePane: string | null;
  captureRect: any;
  capturedClip: any;
  interviewPrompt: string;
  interviewAnswers: Record<string, any>;
  planPrompt: string;
  shellPlanSteps: any[];
  isRunningPlan: boolean;
  statusStep: { key: number; text: string };
  resultContent: any;
  resultFocused: boolean;
  aiCursor: any;
  inlineApproval: any;
  errorOrAborted: any;

  hydrateSession: (
    session: ChatSessionDto,
    isConfigured: boolean,
    isAutonomous: boolean,
    executionMode?: ExecutionMode,
  ) => void;
  setExecutionMode: (mode: ExecutionMode) => void;
  setAiStage: (stage: string) => void;
  setCmdAiMode: (enabled: boolean) => void;
  setAiSweepKey: (updater: number | ((prev: number) => number)) => void;
  setCmdQuery: (query: string) => void;
  setCmdSelectedIdx: (updater: number | ((prev: number) => number)) => void;
  setProtectedOneTimeAllowed: (allowed: boolean) => void;
  setAiPos: (pos: { x: number; y: number } | null) => void;
  setIsDraggingAi: (dragging: boolean) => void;
  setCapturePane: (pane: string | null) => void;
  setCaptureRect: (rect: any) => void;
  setCapturedClip: (updater: any) => void;
  setInterviewPrompt: (prompt: string) => void;
  setInterviewAnswers: (updater: Record<string, any> | ((prev: Record<string, any>) => Record<string, any>)) => void;
  setPlanPrompt: (prompt: string) => void;
  setShellPlanSteps: (updater: any[] | ((prev: any[]) => any[])) => void;
  setIsRunningPlan: (running: boolean) => void;
  setStatusStep: (step: { key: number; text: string }) => void;
  setResultContent: (content: any) => void;
  setResultFocused: (focused: boolean) => void;
  setAiCursor: (cursor: any) => void;
  setInlineApproval: (approval: any) => void;
  setErrorOrAborted: (err: any) => void;
  setAutonomous: (enabled: boolean) => void;
  setOverlayState: (overlayState: OverlayState) => void;
  setQuoteText: (text: string | null) => void;
  setRegionCropBase64: (crop: string | null) => void;
  setMentionedTabIds: (tabIds: string[]) => void;
  setPlanMode: (enabled: boolean) => void;
  setOverlayFocused: (focused: boolean) => void;
  setLastSentRequest: (req: AiSendMessageRequest | null) => void;
  setActiveTaskId: (taskId: string | null) => void;

  setSkills: (skills: SkillDefinition[]) => void;
  applySkillSaveRequested: (payload: AiSkillSaveRequestedPayload) => void;
  clearSkillSave: () => void;
  applyOverlayHitlRequested: (payload: HitlApprovalRequestedPayload) => void;
  clearOverlayHitl: () => void;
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
  executionMode: 'confirm',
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
  skills: [],
  pendingSkillSave: null,
  pendingOverlayHitl: null,

  toolSteps: [],
  streamText: '',
  activeMessageId: null,
  stoppedStepId: null,
  lastOutcome: null,
  inlineError: null,
  lastSentRequest: null,
  overlayOpacity: OVERLAY_ACTIVE_OPACITY,
  isOverlayFocused: true,
  aiStage: 'closed',
  cmdAiMode: false,
  aiSweepKey: 0,
  cmdQuery: '',
  cmdSelectedIdx: 0,
  protectedOneTimeAllowed: false,
  aiPos: null,
  isDraggingAi: false,
  capturePane: null,
  captureRect: null,
  capturedClip: null,
  interviewPrompt: '',
  interviewAnswers: {},
  planPrompt: '',
  shellPlanSteps: [],
  isRunningPlan: false,
  statusStep: { key: 0, text: '대기 중...' },
  resultContent: null,
  resultFocused: true,
  aiCursor: null,
  inlineApproval: null,
  errorOrAborted: null,

  hydrateSession: (session, isConfigured, isAutonomous, executionMode) =>
    set({
      session,
      isConfigured,
      isAutonomous,
      executionMode: executionMode ?? (isAutonomous ? 'autonomous' : 'confirm'),
    }),
  setExecutionMode: (executionMode) =>
    set({ executionMode, isAutonomous: executionMode !== 'confirm' }),
  setAiStage: (aiStage) =>
    set((s) => (s.aiStage === aiStage ? s : { aiStage })),
  setCmdAiMode: (cmdAiMode) =>
    set((s) => (s.cmdAiMode === cmdAiMode ? s : { cmdAiMode })),
  setAiSweepKey: (updater) =>
    set((state) => ({
      aiSweepKey: typeof updater === 'function' ? updater(state.aiSweepKey) : updater,
    })),
  setCmdQuery: (cmdQuery) =>
    set((s) => (s.cmdQuery === cmdQuery ? s : { cmdQuery })),
  setCmdSelectedIdx: (updater) =>
    set((state) => ({
      cmdSelectedIdx: typeof updater === 'function' ? updater(state.cmdSelectedIdx) : updater,
    })),
  setProtectedOneTimeAllowed: (protectedOneTimeAllowed) =>
    set((s) =>
      s.protectedOneTimeAllowed === protectedOneTimeAllowed ? s : { protectedOneTimeAllowed },
    ),
  setAiPos: (aiPos) => set({ aiPos }),
  setIsDraggingAi: (isDraggingAi) =>
    set((s) => (s.isDraggingAi === isDraggingAi ? s : { isDraggingAi })),
  setCapturePane: (capturePane) =>
    set((s) => (s.capturePane === capturePane ? s : { capturePane })),
  setCaptureRect: (captureRect) => set({ captureRect }),
  setCapturedClip: (updater) =>
    set((state) => ({
      capturedClip: typeof updater === 'function' ? updater(state.capturedClip) : updater,
    })),
  setInterviewPrompt: (interviewPrompt) =>
    set((s) => (s.interviewPrompt === interviewPrompt ? s : { interviewPrompt })),
  setInterviewAnswers: (updater) =>
    set((state) => ({
      interviewAnswers:
        typeof updater === 'function' ? updater(state.interviewAnswers) : updater,
    })),
  setPlanPrompt: (planPrompt) =>
    set((s) => (s.planPrompt === planPrompt ? s : { planPrompt })),
  setShellPlanSteps: (updater) =>
    set((state) => {
      const next = typeof updater === 'function' ? updater(state.shellPlanSteps) : updater;
      return next === state.shellPlanSteps ? state : { shellPlanSteps: next };
    }),
  setIsRunningPlan: (isRunningPlan) =>
    set((s) => (s.isRunningPlan === isRunningPlan ? s : { isRunningPlan })),
  setStatusStep: (statusStep) => set({ statusStep }),
  setResultContent: (resultContent) =>
    set((s) => (s.resultContent === resultContent ? s : { resultContent })),
  setResultFocused: (resultFocused) =>
    set((s) => (s.resultFocused === resultFocused ? s : { resultFocused })),
  setAiCursor: (aiCursor) =>
    set((s) => (s.aiCursor === aiCursor ? s : { aiCursor })),
  setInlineApproval: (inlineApproval) =>
    set((s) => (s.inlineApproval === inlineApproval ? s : { inlineApproval })),
  setErrorOrAborted: (errorOrAborted) =>
    set((s) => (s.errorOrAborted === errorOrAborted ? s : { errorOrAborted })),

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

  setSkills: (skills) => set({ skills }),
  applySkillSaveRequested: (payload) =>
    set({
      pendingSkillSave: payload,
      overlayState: 'StatusBar',
      aiStage: 'status',
    }),
  clearSkillSave: () =>
    set((s) => ({
      pendingSkillSave: null,
      aiStage: s.activeTaskId ? 'status' : 'command',
    })),
  applyOverlayHitlRequested: (payload) =>
    set({
      pendingOverlayHitl: payload,
      overlayState: 'StatusBar',
      aiStage: 'status',
    }),
  clearOverlayHitl: () =>
    set({
      pendingOverlayHitl: null,
    }),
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
            : state.overlayState === 'Protected' && !payload.inlineError
              ? 'Protected'
              : 'ErrorOrAborted',
        webviewState: 'Idle',
        // 부분 응답과 플랜 단계 상태는 그대로 보존한다
        streamText: state.streamText,
        planStepStatuses: state.planStepStatuses,
        pendingOverlayHitl: null,
        pendingSkillSave: null,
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
      pendingOverlayHitl: null,
      pendingSkillSave: null,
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
      aiStage: 'closed',
      cmdAiMode: false,
      aiSweepKey: 0,
      cmdQuery: '',
      cmdSelectedIdx: 0,
      protectedOneTimeAllowed: false,
      aiPos: null,
      isDraggingAi: false,
      capturePane: null,
      captureRect: null,
      capturedClip: null,
      interviewPrompt: '',
      interviewAnswers: {},
      planPrompt: '',
      shellPlanSteps: [],
      isRunningPlan: false,
      statusStep: { key: 0, text: '대기 중...' },
      resultContent: null,
      resultFocused: true,
      aiCursor: null,
      inlineApproval: null,
      errorOrAborted: null,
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
      aiStage: 'closed',
      cmdAiMode: false,
      aiSweepKey: 0,
      cmdQuery: '',
      cmdSelectedIdx: 0,
      protectedOneTimeAllowed: false,
      aiPos: null,
      isDraggingAi: false,
      capturePane: null,
      captureRect: null,
      capturedClip: null,
      interviewPrompt: '',
      interviewAnswers: {},
      planPrompt: '',
      shellPlanSteps: [],
      isRunningPlan: false,
      statusStep: { key: 0, text: '대기 중...' },
      resultContent: null,
      resultFocused: true,
      aiCursor: null,
      inlineApproval: null,
      errorOrAborted: null,
    }),
}));
