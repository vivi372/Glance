import { useCallback, useRef } from 'react';
import { DEFAULT_PLAN_STEPS } from '../../../shared/constants/publishingMockData';
import type { Unit6PublishingBindings } from '../../../shared/types/publishingBindings';
import type { ParsedRichEditor } from '../helpers/richEditorHelpers';
import { useAiCursorFlow } from './useAiCursorFlow';

interface UseAiOverlayDemoOptions {
  bindings?: Unit6PublishingBindings;
  activeTab: any;
  activeTabId: string;
  apiConfigured: boolean;
  visionAutoSwitch: boolean;
  protectedOneTimeAllowed: boolean;
  capturedClip: any;
  aiStage: string;
  statusStep: { key: number; text: string };
  isRunningPlan: boolean;
  inlineApproval: any;
  timersRef: React.MutableRefObject<any[]>;
  rafRef: React.MutableRefObject<number | null>;
  targetEmailRef: React.RefObject<HTMLDivElement | null>;
  targetSelectRef: React.RefObject<HTMLDivElement | null>;
  clearTimers: () => void;
  assignActivePaneTab: (tabId: string) => void;
  parseRichEditor: () => ParsedRichEditor;
  clearRichEditor: () => void;
  activateAiMode: (initialText?: string) => void;
  showToast: (msg: string, actionLabel?: string | null, onAction?: (() => void) | null) => void;
  setAiStage: (v: string) => void;
  setAiCursor: (updater: any) => void;
  setInlineApproval: (v: any) => void;
  setResultContent: (v: any) => void;
  setErrorOrAborted: (v: any) => void;
  setCapturedClip: (v: any) => void;
  setIsRunningPlan: (v: boolean) => void;
  setStatusChecklistOpen: (v: boolean) => void;
  setPlanPrompt: (v: string) => void;
  setPlanSteps: (updater: any) => void;
  setStatusStep: (v: { key: number; text: string }) => void;
  setResultFocused: (v: boolean) => void;
  setProtectedOneTimeAllowed: (v: boolean) => void;
  setInterviewPrompt: (v: string) => void;
  setInterviewAnswers: (v: Record<string, string>) => void;
  setMockEmail: (v: string) => void;
  setMockFrequency: (v: string) => void;
}

/**
 * `!isTauri` 단독 미리보기용 AI 데모 플로우 및 Tauri 공용 제출/중단/초기화 핸들러를 제공한다.
 */
export function useAiOverlayDemo(opts: UseAiOverlayDemoOptions) {
  const {
    bindings,
    activeTab,
    activeTabId,
    apiConfigured,
    visionAutoSwitch,
    protectedOneTimeAllowed,
    capturedClip,
    aiStage,
    statusStep,
    isRunningPlan,
    inlineApproval,
    timersRef,
    rafRef,
    targetEmailRef,
    targetSelectRef,
    clearTimers,
    assignActivePaneTab,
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
    setPlanPrompt,
    setPlanSteps,
    setStatusStep,
    setResultFocused,
    setProtectedOneTimeAllowed,
    setInterviewPrompt,
    setInterviewAnswers,
    setMockEmail,
    setMockFrequency,
  } = opts;

  const partialBlocksRef = useRef<string[]>([]);
  const activeStepRef = useRef<{ id: string | null; label: string | null }>({ id: null, label: null });
  const lastRunRef = useRef<(() => void) | null>(null);

  const handleAbortAi = useCallback(
    (reason = '사용자 요청으로 AI 작업을 중단했습니다.') => {
      if (bindings?.isTauri) {
        if (inlineApproval) void bindings?.hitl?.onEmergencyAbort?.();
        else void bindings?.aiOverlay?.onAbortTask?.();
      }
      clearTimers();
      setAiCursor(null);
      setInlineApproval(null);

      if (aiStage === 'status' || inlineApproval) {
        const stoppedId = activeStepRef.current.id || 'step-2';
        const stoppedLabel = activeStepRef.current.label || statusStep.text;
        if (isRunningPlan) {
          setPlanSteps((prev: any[]) =>
            prev.map((s) => (s.id === stoppedId || s.status === 'active' ? { ...s, status: 'stopped' } : s)),
          );
        }
        setErrorOrAborted({ kind: 'aborted', reason, stoppedStepId: stoppedId, stoppedStepLabel: stoppedLabel });
        setResultContent((prev: any) => ({
          title: prev?.title || '작업 중단됨',
          visionSwitched: false,
          blocks:
            partialBlocksRef.current.length > 0
              ? [...partialBlocksRef.current]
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

  const triggerErrorOrAborted = useCallback(
    (kind: string, reason: string, stoppedStepId: string | null = null, stoppedStepLabel: string | null = null, partial: string[] = []) => {
      clearTimers();
      setAiCursor(null);
      setInlineApproval(null);

      const finalStoppedId = stoppedStepId || activeStepRef.current.id || 'step-1';
      const finalStoppedLabel = stoppedStepLabel || activeStepRef.current.label || statusStep.text;

      if (isRunningPlan) {
        setPlanSteps((prev: any[]) =>
          prev.map((s) =>
            s.id === finalStoppedId || s.status === 'active' ? { ...s, status: 'stopped' } : s,
          ),
        );
      }

      setErrorOrAborted({ kind, reason, stoppedStepId: finalStoppedId, stoppedStepLabel: finalStoppedLabel });
      const preservedBlocks =
        partial.length > 0
          ? partial
          : partialBlocksRef.current.length > 0
            ? [...partialBlocksRef.current]
            : ['응답을 생성하던 중 작업이 멈췄습니다.'];

      const titleMap: Record<string, string> = {
        auth_401: '인증 확인 필요',
        context_overflow: '대화 길이 초과',
        aborted: '작업 중단됨',
      };
      setResultContent({
        title: titleMap[kind] ?? '일시적 오류 발생',
        visionSwitched: false,
        blocks: preservedBlocks,
      });
      setResultFocused(true);
      setAiStage('result');
    },
    [
      clearTimers,
      isRunningPlan,
      setAiCursor,
      setAiStage,
      setErrorOrAborted,
      setInlineApproval,
      setPlanSteps,
      setResultContent,
      setResultFocused,
      statusStep.text,
    ],
  );

  const { startCursorActionFlow, handleApproveInlineAction, handleRejectInlineAction } = useAiCursorFlow({
    bindings,
    activeTabId,
    isRunningPlan,
    inlineApproval,
    timersRef,
    rafRef,
    targetEmailRef,
    targetSelectRef,
    activeStepRef,
    partialBlocksRef,
    lastRunRef,
    clearTimers,
    assignActivePaneTab,
    triggerErrorOrAborted,
    setAiStage,
    setAiCursor,
    setInlineApproval,
    setResultContent,
    setErrorOrAborted,
    setIsRunningPlan,
    setStatusChecklistOpen,
    setPlanSteps,
    setStatusStep,
    setResultFocused,
    setMockEmail,
    setMockFrequency,
  });

  const handleResetAiConversation = useCallback(() => {
    if (bindings?.isTauri) {
      void bindings?.aiOverlay?.onResetSession?.();
    }
    clearTimers();
    setAiCursor(null);
    setInlineApproval(null);
    setResultContent(null);
    setErrorOrAborted(null);
    setCapturedClip(null);
    setIsRunningPlan(false);
    setStatusChecklistOpen(false);
    partialBlocksRef.current = [];
    activeStepRef.current = { id: null, label: null };
    clearRichEditor();
    setAiStage('command');
    activateAiMode('');
    showToast('새 대화를 시작했습니다.');
  }, [
    activateAiMode,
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

  const executeResultFlow = useCallback(
    (prompt: string, interviewOpts: any = null, hadCaptureChip = false) => {
      clearTimers();
      setErrorOrAborted(null);
      lastRunRef.current = () => executeResultFlow(prompt, interviewOpts, hadCaptureChip);
      activeStepRef.current = { id: 'step-1', label: '페이지 핵심 맥락 정리' };
      partialBlocksRef.current = ['요청하신 페이지의 주요 문단을 읽고 요약을 구성하는 중이었습니다.'];

      const usedOneTimeAllow = Boolean(activeTab.isProtected && protectedOneTimeAllowed);
      const blockedContext = Boolean(activeTab.isProtected && !protectedOneTimeAllowed);
      const hadClip = Boolean(!blockedContext && (capturedClip || hadCaptureChip));
      if (usedOneTimeAllow) setProtectedOneTimeAllowed(false);

      const visualKeywords = ['차트', '그래프', '이미지', '캡처', '화면'];
      const shouldSwitchVision =
        !blockedContext && visionAutoSwitch && (hadClip || visualKeywords.some((k) => prompt.includes(k)));

      setCapturedClip(null);
      clearRichEditor();
      setIsRunningPlan(false);
      setAiStage('status');

      let statusText = '페이지 핵심 맥락 정리 중...';
      if (blockedContext) statusText = '일반 대화 응답 생성 중...';
      else if (shouldSwitchVision) statusText = '화면 분석 모드로 전환됨';
      setStatusStep({ key: Date.now(), text: statusText });

      const t1 = setTimeout(() => {
        const formatLabel = interviewOpts
          ? `${interviewOpts.format} · ${interviewOpts.depth} · ${interviewOpts.tone}`
          : null;
        let blocks: string[];
        if (blockedContext) {
          blocks = [
            '보안 보호 모드가 활성화되어 페이지 정보는 0바이트로 차단하고 일반 대화로 응답했습니다.',
            '결제 화면의 내용이 꼭 필요하다면 Ctrl+K를 열어 [1회 허용]을 눌러주세요.',
          ];
        } else if (usedOneTimeAllow) {
          blocks = ['1회 허용된 결제 화면을 확인했습니다. 월간 구독 금액은 $24.00이며, 전송 완료와 함께 보안 보호 모드로 자동 복귀했습니다.'];
        } else if (shouldSwitchVision) {
          blocks = [
            '선택하신 화면 영역의 차트를 분석한 결과, 풀 블리드 전환 후 화면 가용 면적이 96%로 크게 향상되었습니다.',
            '기존 2단 크롬(64%) 및 사이드바 고정형(72%) 대비 압도적인 콘텐츠 몰입도를 제공합니다.',
          ];
        } else {
          blocks = [
            formatLabel ? `[선택 조건: ${formatLabel}]` : '현재 페이지 핵심 요약입니다.',
            '1. 멀티라인 인라인 칩 에디터: @plan, @탭, 캡처 칩을 문장 중간에 직접 배치해 복합 지시를 자연스럽게 작성합니다.',
            '2. 세로 스택 탭 그룹: 접힌 그룹은 세로 카드로 압축되며 Ctrl+Tab 2축 탐색으로 빠르게 오갑니다.',
            '3. 포커스 기반 투명도: 바깥 웹페이지를 클릭하면 결과 창이 10%로 흐려지며 본문이 클릭 통과됩니다.',
          ];
        }

        setResultContent({ title: prompt, visionSwitched: shouldSwitchVision, blocks });
        setResultFocused(true);
        setAiStage('result');
      }, 1450);

      timersRef.current.push(t1);
    },
    [
      activeTab.isProtected,
      capturedClip,
      clearRichEditor,
      clearTimers,
      protectedOneTimeAllowed,
      setAiStage,
      setCapturedClip,
      setErrorOrAborted,
      setIsRunningPlan,
      setProtectedOneTimeAllowed,
      setResultContent,
      setResultFocused,
      setStatusStep,
      timersRef,
      visionAutoSwitch,
    ],
  );

  const simulateErrorFlow = useCallback(
    (errorKind: string) => {
      clearTimers();
      setErrorOrAborted(null);
      setIsRunningPlan(true);
      setPlanSteps([
        { id: 'step-1', label: '현재 페이지 구조 및 핵심 본문 분석', enabled: true, status: 'done' },
        { id: 'step-2', label: '모델 응답 생성 및 도구 호출', enabled: true, status: 'active' },
        { id: 'step-3', label: '실행 결과 마크다운 요약 생성', enabled: true, status: 'pending' },
      ]);
      activeStepRef.current = { id: 'step-2', label: '모델 응답 생성 및 도구 호출' };
      partialBlocksRef.current = [
        '현재 페이지의 아키텍처 개요와 핵심 수치를 먼저 추출했습니다.',
        '세부 비교 표를 작성하던 중 예기치 않은 상태로 작업이 멈췄습니다.',
      ];
      lastRunRef.current = () => executeResultFlow('페이지 핵심 정리해줘', null, false);
      setAiStage('status');
      setStatusStep({ key: Date.now(), text: '페이지 맥락 분석 및 응답 생성 중...' });

      const t = setTimeout(() => {
        if (errorKind === 'auth_401') {
          triggerErrorOrAborted('auth_401', 'API 키 인증에 실패했습니다(401). 설정에서 키를 다시 확인해 주세요.', 'step-2', '모델 응답 생성 및 도구 호출');
        } else if (errorKind === 'context_overflow') {
          triggerErrorOrAborted('context_overflow', '대화 컨텍스트 한도를 초과했습니다. 새 대화를 시작해 주세요.', 'step-2', '모델 응답 생성 및 도구 호출');
        } else {
          triggerErrorOrAborted('transient', '요청 시간이 초과되어 도구 응답을 받지 못했습니다. 잠시 후 다시 시도할 수 있습니다.', 'step-2', '모델 응답 생성 및 도구 호출');
        }
      }, 1100);
      timersRef.current.push(t);
    },
    [clearTimers, executeResultFlow, setAiStage, setErrorOrAborted, setIsRunningPlan, setPlanSteps, setStatusStep, timersRef, triggerErrorOrAborted],
  );

  const handleSubmitAiPrompt = (overridePrompt: string | null = null, forcePlan = false) => {
    if (!apiConfigured) {
      showToast('API 키를 먼저 설정해 주세요.');
      return;
    }

    const parsed = overridePrompt
      ? { text: overridePrompt, hasPlan: forcePlan || overridePrompt.includes('@plan'), hasCapture: false, mentionedTabIds: [] as string[] }
      : parseRichEditor();

    const promptText = parsed.text.trim();
    if (!promptText) return;

    if (bindings?.isTauri && bindings?.aiOverlay) {
      void bindings.aiOverlay.onSendMessage({
        tabId: activeTabId,
        text: promptText,
        quoteText: bindings.aiOverlay.quoteText ?? undefined,
        regionCropBase64: bindings.aiOverlay.regionCropBase64 ?? undefined,
        mentionedTabIds: parsed.mentionedTabIds.length > 0 ? parsed.mentionedTabIds : undefined,
        planMode: parsed.hasPlan,
      });
      clearRichEditor();
      return;
    }

    if (parsed.hasPlan) {
      setPlanPrompt(promptText.replace(/@plan/g, '').trim() || '페이지 분석 및 이메일 입력');
      setPlanSteps(DEFAULT_PLAN_STEPS.map((s) => ({ ...s, enabled: true, status: 'pending' })));
      setAiStage('plan');
      return;
    }

    if (promptText.includes('수신 주기') || promptText.includes('옵션') || promptText.includes('드롭다운')) {
      clearRichEditor();
      startCursorActionFlow(false, true);
      return;
    }

    if (promptText.includes('이메일') || promptText.includes('입력') || promptText.includes('작성')) {
      clearRichEditor();
      startCursorActionFlow(false, false);
      return;
    }

    if (
      !activeTab.isProtected &&
      !protectedOneTimeAllowed &&
      (promptText.includes('정리') || promptText.includes('요약')) &&
      promptText.length < 24 &&
      !capturedClip &&
      !parsed.hasCapture
    ) {
      setInterviewPrompt(promptText);
      setInterviewAnswers({});
      clearRichEditor();
      setAiStage('interview');
      return;
    }

    executeResultFlow(promptText, null, parsed.hasCapture);
  };

  return {
    lastRunRef,
    handleAbortAi,
    handleResetAiConversation,
    startCursorActionFlow,
    handleApproveInlineAction,
    handleRejectInlineAction,
    executeResultFlow,
    simulateErrorFlow,
    handleSubmitAiPrompt,
  };
}
