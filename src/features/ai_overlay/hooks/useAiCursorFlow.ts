import { useCallback } from 'react';
import type { Unit6PublishingBindings } from '../../../shared/types/publishingBindings';

interface UseAiCursorFlowOptions {
  bindings?: Unit6PublishingBindings;
  activeTabId: string;
  isRunningPlan: boolean;
  inlineApproval: any;
  timersRef: React.MutableRefObject<any[]>;
  rafRef: React.MutableRefObject<number | null>;
  targetEmailRef: React.RefObject<HTMLDivElement | null>;
  targetSelectRef: React.RefObject<HTMLDivElement | null>;
  activeStepRef: React.MutableRefObject<{ id: string | null; label: string | null }>;
  partialBlocksRef: React.MutableRefObject<string[]>;
  lastRunRef: React.MutableRefObject<(() => void) | null>;
  clearTimers: () => void;
  assignActivePaneTab: (tabId: string) => void;
  triggerErrorOrAborted: (
    kind: string,
    reason: string,
    stoppedStepId?: string | null,
    stoppedStepLabel?: string | null,
  ) => void;
  setAiStage: (v: string) => void;
  setAiCursor: (updater: any) => void;
  setInlineApproval: (v: any) => void;
  setResultContent: (v: any) => void;
  setErrorOrAborted: (v: any) => void;
  setIsRunningPlan: (v: boolean) => void;
  setStatusChecklistOpen: (v: boolean) => void;
  setPlanSteps: (updater: any) => void;
  setStatusStep: (v: { key: number; text: string }) => void;
  setResultFocused: (v: boolean) => void;
  setMockEmail: (v: string) => void;
  setMockFrequency: (v: string) => void;
}

/**
 * `!isTauri` 단독 미리보기용 AI 가짜 커서 이동 및 인라인 HITL 승인/거절 플로우를 제공한다.
 */
export function useAiCursorFlow({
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
}: UseAiCursorFlowOptions) {
  const animateCursorToTarget = useCallback(
    (targetEl: HTMLElement | null, targetId: string, onArrive: (pos: { x: number; y: number }) => void) => {
      const rect = targetEl
        ? targetEl.getBoundingClientRect()
        : { left: window.innerWidth * 0.45, top: window.innerHeight * 0.55, width: 220, height: 36 };
      const endX = rect.left + Math.min(rect.width * 0.65, 160);
      const endY = rect.top + rect.height * 0.5;
      const startX = Math.max(80, endX - 260);
      const startY = Math.max(80, endY - 140);
      const ctrlX = (startX + endX) / 2 + 65;
      const ctrlY = Math.min(startY, endY) - 70;
      const duration = 750;
      const startTime = performance.now();

      const frame = (now: number) => {
        const rawT = Math.min(1, (now - startTime) / duration);
        const t = 1 - Math.pow(1 - rawT, 3);
        const inv = 1 - t;
        const x = inv * inv * startX + 2 * inv * t * ctrlX + t * t * endX;
        const y = inv * inv * startY + 2 * inv * t * ctrlY + t * t * endY;
        const tilt = Math.sin(rawT * Math.PI) * 5;
        setAiCursor({ x, y, tilt, pressing: false, rippleKey: 0, targetId: rawT > 0.88 ? targetId : null });

        if (rawT < 1) {
          rafRef.current = requestAnimationFrame(frame);
        } else {
          setAiCursor({ x: endX, y: endY, tilt: 0, pressing: false, rippleKey: 0, targetId });
          const breath = setTimeout(() => onArrive({ x: endX, y: endY }), 120);
          timersRef.current.push(breath);
        }
      };

      rafRef.current = requestAnimationFrame(frame);
    },
    [rafRef, setAiCursor, timersRef],
  );

  const startSelectOptionStep = useCallback(
    (fromPlan = false) => {
      activeStepRef.current = { id: 'step-3', label: '뉴스레터 수신 주기 옵션 선택' };
      if (fromPlan) {
        setPlanSteps((prev: any[]) =>
          prev.map((s) =>
            s.id === 'step-2' ? { ...s, status: 'done' } : s.id === 'step-3' ? { ...s, status: 'active' } : s,
          ),
        );
      }
      setStatusStep({ key: Date.now() + 10, text: '수신 주기 드롭다운으로 이동 중...' });

      animateCursorToTarget(targetSelectRef.current, 'target-frequency-select', ({ x, y }) => {
        setStatusStep({ key: Date.now() + 11, text: '옵션 선택 승인 대기 중...' });
        setInlineApproval({
          targetId: 'target-frequency-select',
          action: 'select_option',
          summary: 'AI가 이 요소의 옵션을 선택하려고 합니다',
          fieldLabel: '수신 주기',
          value: '일간 다이제스트',
          options: ['주간 요약', '일간 다이제스트', '주요 속보만'],
          fromPlan,
          x,
          y,
          rejecting: false,
          rejectReason: '',
        });
      });
    },
    [activeStepRef, animateCursorToTarget, setInlineApproval, setPlanSteps, setStatusStep, targetSelectRef],
  );

  const startCursorActionFlow = useCallback(
    (fromPlan = false, startAtSelectOnly = false) => {
      clearTimers();
      setErrorOrAborted(null);
      lastRunRef.current = () => startCursorActionFlow(fromPlan, startAtSelectOnly);
      partialBlocksRef.current = ['1단계: 현재 페이지의 뉴스레터 구독 폼 구조를 확인했습니다.'];

      if (activeTabId !== 'tab-article') {
        assignActivePaneTab('tab-article');
      }
      setIsRunningPlan(fromPlan);
      setAiStage('status');

      if (startAtSelectOnly) {
        setStatusStep({ key: Date.now(), text: '수신 주기 선택 요소를 찾는 중...' });
        const tSel = setTimeout(() => startSelectOptionStep(fromPlan), 1000);
        timersRef.current.push(tSel);
        return;
      }

      activeStepRef.current = { id: 'step-1', label: '현재 페이지 구조 및 핵심 본문 분석' };
      if (fromPlan) {
        setPlanSteps((prev: any[]) =>
          prev.map((s, idx) => (idx === 0 ? { ...s, status: 'active' } : { ...s, status: 'pending' })),
        );
      }
      setStatusStep({ key: Date.now(), text: '현재 페이지 구조 및 본문 분석 중...' });

      const t1 = setTimeout(() => {
        activeStepRef.current = { id: 'step-2', label: '담당자 이메일 입력' };
        if (fromPlan) {
          setPlanSteps((prev: any[]) =>
            prev.map((s, idx) =>
              idx === 0 ? { ...s, status: 'done' } : idx === 1 ? { ...s, status: 'active' } : s,
            ),
          );
        }
        setStatusStep({ key: Date.now() + 1, text: '담당자 이메일 입력란으로 이동 중...' });
        animateCursorToTarget(targetEmailRef.current, 'target-email-input', ({ x, y }) => {
          setStatusStep({ key: Date.now() + 2, text: '이메일 입력 승인 대기 중...' });
          setInlineApproval({
            targetId: 'target-email-input',
            action: 'type_text',
            summary: 'AI가 이 요소에 입력하려고 합니다',
            fieldLabel: '담당자 이메일',
            value: 'minsu.kim@glance.app',
            fromPlan,
            x,
            y,
            rejecting: false,
            rejectReason: '',
          });
        });
      }, 1400);

      timersRef.current.push(t1);
    },
    [
      activeStepRef,
      activeTabId,
      animateCursorToTarget,
      assignActivePaneTab,
      clearTimers,
      lastRunRef,
      partialBlocksRef,
      setAiStage,
      setErrorOrAborted,
      setInlineApproval,
      setIsRunningPlan,
      setPlanSteps,
      setStatusStep,
      startSelectOptionStep,
      targetEmailRef,
      timersRef,
    ],
  );

  const handleApproveInlineAction = () => {
    if (!inlineApproval) return;
    if (bindings?.isTauri && bindings?.hitl?.pendingApproval) {
      void bindings.hitl.onApprove(inlineApproval.value);
      setInlineApproval(null);
      return;
    }
    const { action, value: approvedValue, targetId, fromPlan, x, y } = inlineApproval;
    setInlineApproval(null);
    setAiCursor({ x, y, tilt: 0, pressing: true, rippleKey: Date.now(), targetId });

    if (action === 'type_text') {
      setStatusStep({ key: Date.now(), text: '담당자 이메일 값을 입력하는 중...' });
      const t1 = setTimeout(() => {
        setMockEmail(approvedValue);
        partialBlocksRef.current = [...partialBlocksRef.current, `2단계: 담당자 이메일란에 ${approvedValue} 값을 입력했습니다.`];
        setAiCursor((prev: any) => (prev ? { ...prev, pressing: false } : null));
      }, 320);
      const t2 = setTimeout(() => startSelectOptionStep(fromPlan), 1100);
      timersRef.current.push(t1, t2);
      return;
    }

    if (action === 'select_option') {
      setStatusStep({ key: Date.now(), text: `수신 주기를 "${approvedValue}"(으)로 선택하는 중...` });
      const t1 = setTimeout(() => {
        setMockFrequency(approvedValue);
        partialBlocksRef.current = [...partialBlocksRef.current, `3단계: 수신 주기 드롭다운에서 "${approvedValue}" 옵션을 선택했습니다.`];
        setAiCursor((prev: any) => (prev ? { ...prev, pressing: false } : null));
        if (fromPlan || isRunningPlan) {
          setPlanSteps((prev: any[]) => prev.map((s) => ({ ...s, status: 'done' })));
        }
      }, 320);
      const t2 = setTimeout(() => {
        setAiCursor(null);
        setIsRunningPlan(false);
        setStatusChecklistOpen(false);
        setErrorOrAborted(null);
        setResultContent({
          title: '뉴스레터 구독 설정 완료',
          visionSwitched: false,
          blocks: [
            ...partialBlocksRef.current,
            '바깥 웹페이지를 클릭하면 이 결과 창이 10% 투명도로 물러나며, 본문이 클릭 통과되어 뒤쪽 화면을 그대로 조작할 수 있습니다.',
          ],
        });
        setResultFocused(true);
        setAiStage('result');
      }, 1300);
      timersRef.current.push(t1, t2);
    }
  };

  const handleRejectInlineAction = (reason: string) => {
    if (bindings?.isTauri && bindings?.hitl?.pendingApproval) {
      void bindings.hitl.onReject(reason);
      setInlineApproval(null);
      return;
    }
    const stoppedId = activeStepRef.current.id || 'step-2';
    const stoppedLabel = activeStepRef.current.label || inlineApproval?.fieldLabel || '요소 제어';
    triggerErrorOrAborted(
      'aborted',
      reason ? `사용자가 작업을 거절했습니다: "${reason}"` : '사용자 요청으로 해당 단계를 거절하고 중단했습니다.',
      stoppedId,
      stoppedLabel,
    );
  };

  return {
    startCursorActionFlow,
    handleApproveInlineAction,
    handleRejectInlineAction,
  };
}
