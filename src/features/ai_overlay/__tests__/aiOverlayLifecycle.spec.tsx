// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as tauriClient from '../../../shared/api/tauriClient';
import * as runtimeUtils from '../../../shared/utils/runtime';
import { aiOverlayApi } from '../api/aiOverlayApi';
import { useAiOverlayEvents } from '../hooks/useAiOverlayEvents';
import { useAiOverlayWindow } from '../hooks/useAiOverlayWindow';
import { useAiCommandBar } from '../hooks/useAiCommandBar';
import { useAiPlanAndInterview } from '../hooks/useAiPlanAndInterview';
import { AiFloatingOverlay } from '../components/AiFloatingOverlay';
import { useAiOverlayLifecycle } from '../containers/AiOverlayContainer';
import { useAiOverlayStore } from '../store/aiOverlayStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function AiOverlayHarness() {
  useAiOverlayLifecycle();
  return null;
}

describe('ai_overlay lifecycle integration', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    useAiOverlayStore.getState().reset();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it('실시간 이벤트 구독(selection/region/stream/plan/status), 오버레이 불투명도 동기화 및 언마운트 해제를 검증한다', async () => {
    vi.spyOn(runtimeUtils, 'isTauriRuntime').mockReturnValue(true);
    vi.spyOn(aiOverlayApi, 'getActiveSession').mockResolvedValue({
      session: {
        id: 'sess-1',
        title: '새 대화',
        createdAt: '2026-12-17T00:00:00Z',
        updatedAt: '2026-12-17T00:00:00Z',
      },
      isConfigured: true,
      isAutonomous: false,
    });
    const windowSpy = vi
      .spyOn(aiOverlayApi, 'setOverlayWindow')
      .mockResolvedValue({ success: true });

    const handlers: Record<string, (payload: unknown) => void> = {};
    const unlistenFns = Array.from({ length: 10 }, () => vi.fn<() => void>());
    let idx = 0;

    vi.spyOn(tauriClient, 'listenEvent').mockImplementation(async (name, handler) => {
      handlers[name] = handler as (payload: unknown) => void;
      return unlistenFns[idx++] ?? vi.fn<() => void>();
    });

    await act(async () => {
      root.render(<AiOverlayHarness />);
    });

    // 드래그 인용 이벤트 -> quoteText 저장 및 Launcher 오픈
    await act(async () => {
      handlers['browser:selection_asked']?.({ tabId: 'tab-1', selectedText: '인용 문장' });
    });
    expect(useAiOverlayStore.getState().quoteText).toBe('인용 문장');
    expect(useAiOverlayStore.getState().overlayState).toBe('Launcher');
    expect(windowSpy).toHaveBeenLastCalledWith(
      { mode: 'command_bar', opacity: 0.85 },
      { suppressAutoFeedback: true },
    );

    // 첫 스트리밍 청크 수신 -> StreamingOverlay 전환 및 포커스 해제 시 0.1 투시 전환
    await act(async () => {
      handlers['ai:stream_chunk']?.({
        taskId: 'task-1',
        sessionId: 'sess-1',
        messageId: 'msg-1',
        delta: '안녕하세요',
      });
    });
    expect(useAiOverlayStore.getState().overlayState).toBe('StreamingOverlay');
    expect(windowSpy).toHaveBeenLastCalledWith(
      { mode: 'markdown_overlay', opacity: 0.85 },
      { suppressAutoFeedback: true },
    );

    await act(async () => {
      useAiOverlayStore.getState().setOverlayFocused(false);
    });
    expect(windowSpy).toHaveBeenLastCalledWith(
      { mode: 'markdown_overlay', opacity: 0.85 },
      { suppressAutoFeedback: true },
    );

    // browser:webview_crashed 수신 시 실행 중 플랜 단계를 aborted로 전환하고 부분 응답을 보존하며 타 탭 크래시는 격리한다
    await act(async () => {
      handlers['ai:status_changed']?.({
        taskId: 'task-1',
        sessionId: 'sess-1',
        tabId: 'tab-1',
        overlayState: 'StatusBar',
        webviewState: 'Acting',
      });
      handlers['ai:plan_proposed']?.({
        taskId: 'task-1',
        steps: [
          { id: 'step-1', order: 1, title: '페이지 분석', included: true },
          { id: 'step-2', order: 2, title: '클릭 실행', included: true },
        ],
      });
      handlers['ai:plan_step_updated']?.({
        taskId: 'task-1',
        stepId: 'step-2',
        status: 'running',
      });
      // 다른 탭 크래시는 현재 AI 작업에 영향을 주지 않는다
      handlers['browser:webview_crashed']?.({ tabId: 'tab-other', reason: 'oom' });
    });
    expect(useAiOverlayStore.getState().overlayState).toBe('Planning');

    await act(async () => {
      handlers['browser:webview_crashed']?.({ tabId: 'tab-1', reason: 'oom' });
      // 후속 ai:task_finished(aborted) 도착 시에도 크래시 인라인 오류를 보존한다
      handlers['ai:task_finished']?.({
        taskId: 'task-1',
        sessionId: 'sess-1',
        messageId: 'msg-1',
        outcome: 'aborted',
      });
    });
    expect(useAiOverlayStore.getState().overlayState).toBe('ErrorOrAborted');
    expect(useAiOverlayStore.getState().streamText).toBe('안녕하세요');
    expect(useAiOverlayStore.getState().planStepStatuses['step-2']).toBe('aborted');
    expect(useAiOverlayStore.getState().inlineError?.code).toBe('BROWSER_MODAL_WEBVIEW_CRASH');

    // 완료(completed) 또는 유휴(Idle) 상태에서 크래시 수신 시 기존 응답·오버레이 상태를 오염시키지 않는다
    await act(async () => {
      handlers['ai:status_changed']?.({
        taskId: 'task-done',
        sessionId: 'sess-1',
        tabId: 'tab-1',
        overlayState: 'StreamingOverlay',
        webviewState: 'Idle',
      });
      handlers['ai:stream_chunk']?.({
        taskId: 'task-done',
        sessionId: 'sess-1',
        messageId: 'msg-done',
        delta: '완료된 응답',
      });
      handlers['ai:task_finished']?.({
        taskId: 'task-done',
        sessionId: 'sess-1',
        messageId: 'msg-done',
        outcome: 'completed',
      });
      handlers['browser:webview_crashed']?.({ tabId: 'tab-1', reason: 'oom' });
    });
    expect(useAiOverlayStore.getState().overlayState).toBe('StreamingOverlay');
    expect(useAiOverlayStore.getState().streamText).toBe('완료된 응답');
    expect(useAiOverlayStore.getState().inlineError).toBeNull();

    await act(async () => {
      useAiOverlayStore.getState().setOverlayState('Idle');
      handlers['browser:webview_crashed']?.({ tabId: 'tab-1', reason: 'oom' });
    });
    expect(useAiOverlayStore.getState().overlayState).toBe('Idle');

    // 언마운트 시 10개 리스너 모두 해제 확인
    await act(async () => {
      root.unmount();
    });
    for (const fn of unlistenFns) {
      expect(fn).toHaveBeenCalledTimes(1);
    }
  });

  it('browser:region_captured 수신 시 regionCropBase64를 저장하고 Launcher로 전환한다', async () => {
    vi.spyOn(runtimeUtils, 'isTauriRuntime').mockReturnValue(true);
    const handlers: Record<string, (payload: unknown) => void> = {};
    vi.spyOn(tauriClient, 'listenEvent').mockImplementation(async (eventName, handler) => {
      handlers[eventName] = handler as (payload: unknown) => void;
      return vi.fn<() => void>();
    });
    vi.spyOn(aiOverlayApi, 'setOverlayWindow').mockResolvedValue({ success: true });

    function Harness() {
      useAiOverlayEvents();
      useAiOverlayWindow();
      return null;
    }

    const container = document.createElement('div');
    const root = createRoot(container);
    await act(async () => {
      root.render(<Harness />);
    });

    await act(async () => {
      handlers['browser:region_captured']?.({ tabId: 'tab-1', cropImageBase64: 'data:image/png;base64,abc' });
    });

    expect(useAiOverlayStore.getState().regionCropBase64).toBe('data:image/png;base64,abc');
    expect(useAiOverlayStore.getState().overlayState).toBe('Launcher');

    await act(async () => {
      root.unmount();
    });
  });

  it('useAiCommandBar와 useAiPlanAndInterview 훅이 IPC 호출 및 상태 갱신을 정상 수행한다', async () => {
    useAiOverlayStore.getState().hydrateSession(
      {
        id: 'sess-1',
        title: '새 대화',
        createdAt: '2026-12-17T00:00:00Z',
        updatedAt: '2026-12-17T00:00:00Z',
      },
      true,
      false,
    );
    const sendSpy = vi.spyOn(aiOverlayApi, 'sendMessage').mockResolvedValue({
      taskId: 'task-9',
      userMessageId: 'msg-user-1',
    });
    const resetSpy = vi.spyOn(aiOverlayApi, 'resetSession').mockResolvedValue({
      session: {
        id: 'sess-2',
        title: '새 대화',
        createdAt: '2026-12-17T00:01:00Z',
        updatedAt: '2026-12-17T00:01:00Z',
      },
    });
    const overrideSpy = vi.spyOn(aiOverlayApi, 'grantSensitiveOverride').mockResolvedValue({ granted: true });
    const autoSpy = vi.spyOn(aiOverlayApi, 'setAutonomousMode').mockResolvedValue({ enabled: true });
    const interviewSpy = vi.spyOn(aiOverlayApi, 'submitInterview').mockResolvedValue({ accepted: true });
    const planSpy = vi.spyOn(aiOverlayApi, 'resolvePlan').mockResolvedValue({ accepted: true });
    const abortSpy = vi.spyOn(aiOverlayApi, 'abortTask').mockResolvedValue({ aborted: true });

    let bar!: ReturnType<typeof useAiCommandBar>;
    let planHook!: ReturnType<typeof useAiPlanAndInterview>;
    function HookHarness() {
      bar = useAiCommandBar();
      planHook = useAiPlanAndInterview();
      return null;
    }

    const container = document.createElement('div');
    const root = createRoot(container);
    await act(async () => {
      root.render(<HookHarness />);
    });

    await act(async () => {
      await bar.sendMessage({ tabId: 'tab-1', text: '요약해줘', mentionedTabIds: ['tab-2'] });
    });
    expect(sendSpy).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'sess-1', text: '요약해줘' }));
    expect(useAiOverlayStore.getState().activeTaskId).toBe('task-9');

    await act(async () => {
      await bar.setAutonomousMode(true);
      await bar.grantSensitiveOverride('tab-1');
      await planHook.submitInterview({ q1: 'A' });
      await planHook.executePlan(['step-1']);
      await planHook.revisePlan('2단계 제외');
      await bar.abortTask();
      await bar.resetSession();
    });
    expect(autoSpy).toHaveBeenCalledWith({ enabled: true, executionMode: 'autonomous' });
    expect(overrideSpy).toHaveBeenCalledWith({ tabId: 'tab-1' });
    expect(interviewSpy).toHaveBeenCalledWith({ taskId: 'task-9', answers: { q1: 'A' } });
    expect(planSpy).toHaveBeenCalledWith({
      taskId: 'task-9',
      action: 'execute',
      selectedStepIds: ['step-1'],
    });
    expect(planSpy).toHaveBeenCalledWith({
      taskId: 'task-9',
      action: 'revise',
      revisionPrompt: '2단계 제외',
    });
    expect(abortSpy).toHaveBeenCalledWith({ taskId: 'task-9' });
    expect(resetSpy).toHaveBeenCalledTimes(1);
    expect(useAiOverlayStore.getState().lastSentRequest).toBeNull();

    await act(async () => {
      root.unmount();
    });
  });

  it('AiFloatingOverlay DOM에서 Tauri bindings(결과 블록, 오류 복구, Protected 1회 허용, 자율 실행 토글, 플랜 수정)이 동작한다', async () => {
    const onOpenSettings = vi.fn();
    const onRetryLastMessage = vi.fn();
    const onGrantSensitiveOverride = vi.fn();
    const onSetAutonomousMode = vi.fn();
    const onResolvePlan = vi.fn();
    const onSetOverlayState = vi.fn();

    const baseBindings = {
      isTauri: true,
      aiOverlay: {
        activeTaskId: 'task-1',
        isConfigured: true,
        isAutonomous: false,
        overlayState: 'Protected' as const,
        protectionReason: '금융 사이트',
        switchedModel: { model: 'vision-pro', reason: 'DOM 부족' },
        quoteText: null,
        regionCropBase64: null,
        interviewReason: null,
        interviewQuestions: [],
        planSteps: [{ id: 's1', order: 1, title: '페이지 분석', included: true }],
        planStepStatuses: {},
        toolSteps: [],
        streamText: '첫 번째 문단\n\n두 번째 문단',
        stoppedStepId: null,
        inlineError: null,
        isOverlayFocused: true,
        onSendMessage: vi.fn(),
        onSubmitInterview: vi.fn(),
        onResolvePlan,
        onGrantSensitiveOverride,
        onResetSession: vi.fn(),
        onSetAutonomousMode,
        onAbortTask: vi.fn(),
        onRetryLastMessage,
        onSetOverlayFocused: vi.fn(),
        onSetOverlayState,
        onOpenSettings,
      },
    };

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const commonProps = {
      allInterviewAnswered: false,
      setInterviewAnswers: vi.fn(),
      executeResultFlow: vi.fn(),
      activeTabId: 'tab-1',
      bindings: baseBindings,
      INTERVIEW_QUESTIONS: [],
      activateAiMode: vi.fn(),
      activeTab: { id: 'tab-1', isProtected: false },
      aiContainerRef: { current: null },
      aiContainerWidth: 540,
      aiPos: null,
      aiPositionStyle: {},
      aiSweepKey: 1,
      apiConfigured: true,
      clearRichEditor: vi.fn(),
      cmdAiMode: true,
      cmdInputRef: { current: null },
      cmdQuery: '',
      cmdSelectedIdx: 0,
      commandSearchItems: [],
      editorHasContent: false,
      focusedPane: 'left',
      handleAbortAi: vi.fn(),
      handleDragAiStart: vi.fn(),
      handleExecuteCommandItem: vi.fn(),
      handleResetAiConversation: vi.fn(),
      handleRichEditorInput: vi.fn(),
      handleSubmitAiPrompt: vi.fn(),
      insertInlineChip: vi.fn(),
      interviewAnswers: {},
      interviewPrompt: '',
      isDraggingAi: false,
      isProtectedActive: true,
      isResultReceded: false,
      isRunningPlan: false,
      lastRunRef: { current: null },
      mentionItems: [],
      mentionMenuOpen: false,
      mentionSelectedIdx: 0,
      openInternalTab: vi.fn(),
      planPrompt: '테스트',
      planSteps: [{ id: 's1', label: '페이지 분석', enabled: true, status: 'pending' }],
      primaryProvider: null,
      protectedOneTimeAllowed: false,
      resultContent: {
        title: 'AI 응답',
        visionSwitched: 'vision-pro (DOM 부족)',
        blocks: ['첫 번째 문단', '두 번째 문단'],
      },
      richEditorRef: { current: null },
      setAiStage: vi.fn(),
      setCapturePane: vi.fn(),
      setCmdAiMode: vi.fn(),
      setCmdQuery: vi.fn(),
      setCmdSelectedIdx: vi.fn(),
      setErrorOrAborted: vi.fn(),
      setMentionFilter: vi.fn(),
      setMentionMenuOpen: vi.fn(),
      setMentionSelectedIdx: vi.fn(),
      setPlanSteps: vi.fn(),
      setProtectedOneTimeAllowed: vi.fn(),
      setResultFocused: vi.fn(),
      setStatusChecklistOpen: vi.fn(),
      showToast: vi.fn(),
      simulateErrorFlow: vi.fn(),
      splitTabId: null,
      startCursorActionFlow: vi.fn(),
      statusChecklistOpen: false,
      statusStep: { key: 1, text: '대기 중' },
      syncEditorState: vi.fn(),
    };

    await act(async () => {
      root.render(<AiFloatingOverlay {...commonProps} aiStage="command" errorOrAborted={null} />);
    });
    expect(container.textContent).toContain('보안 보호 모드');
    expect(container.textContent).toContain('확인 후 실행');
    const autoBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('확인 후 실행'),
    );
    const overrideBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('1회 허용'),
    );
    await act(async () => {
      autoBtn?.click();
      overrideBtn?.click();
    });
    expect(onSetAutonomousMode).toHaveBeenCalledWith(true);
    expect(onGrantSensitiveOverride).toHaveBeenCalledWith('tab-1');

    await act(async () => {
      root.render(
        <AiFloatingOverlay
          {...commonProps}
          aiStage="result"
          errorOrAborted={{ kind: 'auth_401', reason: '인증 오류', stoppedStepId: null, stoppedStepLabel: '작업 단계' }}
        />,
      );
    });
    expect(container.textContent).toContain('첫 번째 문단');
    expect(container.textContent).toContain('화면 분석 모드로 전환됨');
    const settingsBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('설정 열기'),
    );
    await act(async () => {
      settingsBtn?.click();
    });
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
    expect(onSetOverlayState).toHaveBeenCalledWith('Idle');

    // 4) Interview 상태: AiInterviewQuestionDto(prompt, { value, label }[]) 및 내부 용어 미노출 검증
    const onSubmitInterview = vi.fn();
    const interviewBindings = {
      ...baseBindings,
      aiOverlay: {
        ...baseBindings.aiOverlay,
        overlayState: 'Interviewing' as const,
        interviewReason: 'clarification' as const,
        interviewQuestions: [
          {
            id: 'q1',
            prompt: '요약 길이를 선택해 주세요',
            options: [
              { value: 'short', label: '핵심 3줄' },
              { value: 'full', label: '전체 정리' },
            ],
          },
        ],
        onSubmitInterview,
      },
    };
    await act(async () => {
      root.render(
        <AiFloatingOverlay
          {...commonProps}
          bindings={interviewBindings}
          aiStage="interview"
          interviewAnswers={{ q1: 'short' }}
          errorOrAborted={null}
        />,
      );
    });
    expect(container.textContent).not.toContain('clarification');
    expect(container.textContent).toContain('세부 조건을 확인해 주세요');
    expect(container.textContent).toContain('요약 길이를 선택해 주세요');
    expect(container.textContent).toContain('핵심 3줄');

    const skipBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('바로 진행'),
    );
    const submitInterviewBtn = Array.from(container.querySelectorAll('button'))
      .reverse()
      .find((b) => b.textContent?.trim() === '실행');
    await act(async () => {
      skipBtn?.click();
      submitInterviewBtn?.click();
    });
    expect(onSubmitInterview).toHaveBeenCalledWith({});
    expect(onSubmitInterview).toHaveBeenCalledWith({ q1: 'short' });

    await act(async () => {
      root.render(<AiFloatingOverlay {...commonProps} aiStage="plan" errorOrAborted={null} />);
    });
    const reviseBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('계획 수정'),
    );
    await act(async () => {
      reviseBtn?.click();
    });
    const cancelPlanBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('계획 취소'),
    );
    await act(async () => {
      cancelPlanBtn?.click();
    });
    expect(onResolvePlan).toHaveBeenCalledWith('cancel');

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('Tab 양방향 전환(자동완성 열림 시 자동완성 우선) 및 ? 입력 시 0건 전환 힌트를 렌더링한다', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const activateAiMode = vi.fn();
    const setCmdAiMode = vi.fn();
    const insertInlineChip = vi.fn();

    const baseProps = {
      activeTabId: 'tab-1',
      activeTab: { id: 'tab-1', isProtected: false },
      aiContainerRef: { current: null },
      aiContainerWidth: 540,
      aiPos: null,
      aiPositionStyle: {},
      aiSweepKey: 1,
      apiConfigured: true,
      clearRichEditor: vi.fn(),
      cmdInputRef: { current: null },
      cmdQuery: '?',
      cmdSelectedIdx: 0,
      commandSearchItems: [],
      editorHasContent: false,
      focusedPane: 'left',
      handleAbortAi: vi.fn(),
      handleDragAiStart: vi.fn(),
      handleExecuteCommandItem: vi.fn(),
      handleResetAiConversation: vi.fn(),
      handleRichEditorInput: vi.fn(),
      handleSubmitAiPrompt: vi.fn(),
      insertInlineChip,
      interviewAnswers: {},
      interviewPrompt: '',
      isDraggingAi: false,
      isProtectedActive: false,
      isResultReceded: false,
      isRunningPlan: false,
      lastRunRef: { current: null },
      mentionItems: [{ id: 'm1', kind: 'tab', label: 'NAVER', tabId: 'tab-1' }],
      mentionMenuOpen: false,
      mentionSelectedIdx: 0,
      openInternalTab: vi.fn(),
      planPrompt: '',
      planSteps: [],
      primaryProvider: null,
      protectedOneTimeAllowed: false,
      resultContent: null,
      richEditorRef: { current: null },
      setAiStage: vi.fn(),
      setCapturePane: vi.fn(),
      setCmdAiMode,
      setCmdQuery: vi.fn(),
      setCmdSelectedIdx: vi.fn(),
      setErrorOrAborted: vi.fn(),
      setMentionFilter: vi.fn(),
      setMentionMenuOpen: vi.fn(),
      setMentionSelectedIdx: vi.fn(),
      setPlanSteps: vi.fn(),
      setProtectedOneTimeAllowed: vi.fn(),
      setResultFocused: vi.fn(),
      setStatusChecklistOpen: vi.fn(),
      showToast: vi.fn(),
      simulateErrorFlow: vi.fn(),
      splitTabId: null,
      startCursorActionFlow: vi.fn(),
      statusChecklistOpen: false,
      statusStep: { key: 1, text: '대기 중' },
      syncEditorState: vi.fn(),
      activateAiMode,
    };

    // 1) 일반 모드에서 검색 결과 0건('?')일 때 전환 힌트 노출 및 Tab -> AI 모드 전환
    await act(async () => {
      root.render(<AiFloatingOverlay {...baseProps} aiStage="command" cmdAiMode={false} />);
    });
    expect(container.textContent).toContain('Tab 또는 ? 로 AI에게 묻기');
    const searchInput = container.querySelector('input[type="text"]') as HTMLInputElement;
    await act(async () => {
      searchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    });
    expect(activateAiMode).toHaveBeenCalledWith('?');

    // 2) AI 모드에서 멘션 자동완성 열림 시 Tab -> 자동완성 선택 우선
    await act(async () => {
      root.render(
        <AiFloatingOverlay {...baseProps} aiStage="command" cmdAiMode={true} mentionMenuOpen={true} />,
      );
    });
    const editor = container.querySelector('[contenteditable="true"]') as HTMLElement;
    await act(async () => {
      editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    });
    expect(insertInlineChip).toHaveBeenCalledWith('tab', 'NAVER', 'tab-1');
    expect(setCmdAiMode).not.toHaveBeenCalledWith(false);

    // 3) AI 모드에서 멘션 자동완성 닫힘 시 Tab -> 일반 모드로 복귀
    await act(async () => {
      root.render(
        <AiFloatingOverlay {...baseProps} aiStage="command" cmdAiMode={true} mentionMenuOpen={false} />,
      );
    });
    const editor2 = container.querySelector('[contenteditable="true"]') as HTMLElement;
    await act(async () => {
      editor2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    });
    expect(setCmdAiMode).toHaveBeenCalledWith(false);

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('main 창에서는 Collecting·StatusBar 상태에서 ai_set_overlay_window를 중복 호출하지 않는다', async () => {
    const prevTauri = (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' } },
      invoke: vi.fn(),
    };
    const setOverlaySpy = vi
      .spyOn(aiOverlayApi, 'setOverlayWindow')
      .mockResolvedValue({ success: true });

    function WindowSyncProbe() {
      useAiOverlayWindow();
      return null;
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      useAiOverlayStore.getState().setOverlayState('Collecting');
      root.render(<WindowSyncProbe />);
    });
    await act(async () => {
      useAiOverlayStore.getState().setOverlayState('StatusBar');
    });
    expect(setOverlaySpy).not.toHaveBeenCalled();

    await act(async () => {
      root.unmount();
    });
    container.remove();
    setOverlaySpy.mockRestore();
    (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = prevTauri;
  });

  it('통합 보고서에서 ### 원문 없이 마크다운을 렌더링하고, 새 대화 시 보고서를 초기화한다', async () => {
    const handleResetAiConversation = vi.fn();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const props: any = {
      activeTabId: 'tab-1',
      aiStage: 'result',
      aiSweepKey: 0,
      aiContainerRef: { current: null },
      aiContainerWidth: 560,
      aiPositionStyle: {},
      activateAiMode: vi.fn(),
      allInterviewAnswered: false,
      apiConfigured: true,
      bindings: { isTauri: false },
      capturedClip: null,
      clearRichEditor: vi.fn(),
      cmdAiMode: true,
      cmdInputRef: { current: null },
      cmdQuery: '',
      cmdSelectedIdx: 0,
      commandSearchItems: [],
      contextSummary: { textLength: 0, elemCount: 0, quoteText: null },
      editorHasContent: false,
      errorOrAborted: null,
      focusedPane: 'left',
      handleAbortAi: vi.fn(),
      handleDragAiStart: vi.fn(),
      handleExecuteCommandItem: vi.fn(),
      handleResetAiConversation,
      handleRichEditorInput: vi.fn(),
      handleSubmitAiPrompt: vi.fn(),
      insertInlineChip: vi.fn(),
      interviewAnswers: {},
      interviewPrompt: null,
      isDraggingAi: false,
      isProtectedActive: false,
      isResultReceded: false,
      isRunningPlan: false,
      lastRunRef: { current: null },
      mentionItems: [],
      mentionMenuOpen: false,
      mentionSelectedIdx: 0,
      openInternalTab: vi.fn(),
      planPrompt: null,
      planSteps: [],
      primaryProvider: 'Google',
      protectedOneTimeAllowed: false,
      resultContent: {
        title: 'AI 응답',
        visionSwitched: false,
        blocks: ['### 핵심 요약\n\n- **첫 번째** 항목\n- `코드` 예시'],
      },
      richEditorRef: { current: null },
      setAiStage: vi.fn(),
      setCapturePane: vi.fn(),
      setCmdAiMode: vi.fn(),
      setCmdQuery: vi.fn(),
      setCmdSelectedIdx: vi.fn(),
      setErrorOrAborted: vi.fn(),
      setMentionFilter: vi.fn(),
      setMentionMenuOpen: vi.fn(),
      setMentionSelectedIdx: vi.fn(),
      setPlanSteps: vi.fn(),
      setProtectedOneTimeAllowed: vi.fn(),
      setResultFocused: vi.fn(),
      setStatusChecklistOpen: vi.fn(),
      showToast: vi.fn(),
      splitTabId: null,
      statusChecklistOpen: false,
      statusStep: { key: 0, text: '' },
      syncEditorState: vi.fn(),
    };

    await act(async () => {
      root.render(<AiFloatingOverlay {...props} />);
    });

    const report = container.querySelector('[data-testid="ai-integrated-report"]');
    expect(report).not.toBeNull();
    expect(report?.querySelector('h3')?.textContent).toBe('핵심 요약');
    expect(report?.querySelector('strong')?.textContent).toBe('첫 번째');
    expect(report?.querySelector('code')?.textContent).toBe('코드');
    expect(report?.textContent).not.toContain('###');
    expect(container.querySelector('[contenteditable="true"]')).not.toBeNull();

    const resetBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('새 대화'),
    );
    expect(resetBtn).not.toBeUndefined();
    await act(async () => {
      resetBtn?.click();
    });
    expect(handleResetAiConversation).toHaveBeenCalledTimes(1);

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('main 창에서는 Launcher·Idle 상태에서도 ai_set_overlay_window를 호출하지 않는다', async () => {
    const prevTauri = (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' } },
      invoke: vi.fn(),
    };
    const setOverlaySpy = vi
      .spyOn(aiOverlayApi, 'setOverlayWindow')
      .mockResolvedValue({ success: true });

    function WindowSyncProbe() {
      useAiOverlayWindow();
      return null;
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      useAiOverlayStore.getState().setOverlayState('Launcher');
      root.render(<WindowSyncProbe />);
    });
    await act(async () => {
      useAiOverlayStore.getState().setOverlayState('Idle');
    });
    expect(setOverlaySpy).not.toHaveBeenCalled();

    await act(async () => {
      root.unmount();
    });
    container.remove();
    setOverlaySpy.mockRestore();
    (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = prevTauri;
  });

  it('AI 보고서 표시 중 isResultReceded가 true이면 반투명(0.38)이 되고 카드 mousedown 시 setResultFocused(true)를 호출한다', async () => {
    const setResultFocused = vi.fn();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const props: any = {
      activeTabId: 'tab-1',
      aiStage: 'result',
      aiSweepKey: 0,
      aiContainerRef: { current: null },
      aiContainerWidth: 560,
      aiPositionStyle: {},
      activateAiMode: vi.fn(),
      allInterviewAnswered: false,
      apiConfigured: true,
      bindings: { isTauri: false },
      capturedClip: null,
      clearRichEditor: vi.fn(),
      cmdAiMode: true,
      cmdInputRef: { current: null },
      cmdQuery: '',
      cmdSelectedIdx: 0,
      commandSearchItems: [],
      contextSummary: { textLength: 0, elemCount: 0, quoteText: null },
      editorHasContent: false,
      errorOrAborted: null,
      focusedPane: 'left',
      handleAbortAi: vi.fn(),
      handleDragAiStart: vi.fn(),
      handleExecuteCommandItem: vi.fn(),
      handleResetAiConversation: vi.fn(),
      handleRichEditorInput: vi.fn(),
      handleSubmitAiPrompt: vi.fn(),
      insertInlineChip: vi.fn(),
      interviewAnswers: {},
      interviewPrompt: '',
      isDraggingAi: false,
      isProtectedActive: false,
      isResultReceded: true,
      isRunningPlan: false,
      lastRunRef: { current: null },
      mentionItems: [],
      mentionMenuOpen: false,
      mentionSelectedIdx: 0,
      openInternalTab: vi.fn(),
      planPrompt: '',
      planSteps: [],
      primaryProvider: '',
      protectedOneTimeAllowed: false,
      resultContent: { title: 'AI 응답', visionSwitched: false, blocks: ['요약 결과'] },
      richEditorRef: { current: null },
      setAiStage: vi.fn(),
      setCapturePane: vi.fn(),
      setCmdAiMode: vi.fn(),
      setCmdQuery: vi.fn(),
      setCmdSelectedIdx: vi.fn(),
      setErrorOrAborted: vi.fn(),
      setMentionFilter: vi.fn(),
      setMentionMenuOpen: vi.fn(),
      setMentionSelectedIdx: vi.fn(),
      setPlanSteps: vi.fn(),
      setProtectedOneTimeAllowed: vi.fn(),
      setResultFocused,
      setStatusChecklistOpen: vi.fn(),
      showToast: vi.fn(),
      splitTabId: null,
      statusChecklistOpen: false,
      statusStep: { key: 0, text: '' },
      syncEditorState: vi.fn(),
    };

    await act(async () => {
      root.render(<AiFloatingOverlay {...props} />);
    });

    const card = container.querySelector('.pointer-events-auto') as HTMLElement | null;
    expect(card).not.toBeNull();
    expect(card?.style.opacity).toBe('0.38');

    await act(async () => {
      card?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });
    expect(setResultFocused).toHaveBeenCalledWith(true);

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});
