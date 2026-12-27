import { useEffect, useRef, useState } from 'react';
import { MarkdownReport } from './MarkdownReport';
import {
  Settings,
  Crop,
  Copy,
  AtSign,
  Check,
  Shield,
  Sparkles,
  Search,
  ChevronDown,
  ChevronUp,
  GripVertical,
  AlertCircle,
  ListChecks,
  RefreshCw,
  Globe,
  CornerDownLeft,
  Command,
  Bookmark,
} from 'lucide-react';

export function AiFloatingOverlay({
  allInterviewAnswered,
  setInterviewAnswers,
  activeTabId,
  bindings,
  activateAiMode,
  activeTab,
  aiContainerRef,
  aiContainerWidth,
  aiPos,
  aiPositionStyle,
  aiStage,
  aiSweepKey,
  apiConfigured,
  clearRichEditor,
  cmdAiMode,
  cmdInputRef,
  cmdQuery,
  cmdSelectedIdx,
  commandSearchItems,
  editorHasContent,
  errorOrAborted,
  focusedPane,
  handleAbortAi,
  handleDragAiStart,
  handleExecuteCommandItem,
  handleResetAiConversation,
  handleRichEditorInput,
  handleSubmitAiPrompt,
  insertInlineChip,
  interviewAnswers,
  interviewPrompt,
  isDraggingAi,
  isProtectedActive,
  isResultReceded = false,
  isRunningPlan,
  lastRunRef,
  mentionItems,
  mentionMenuOpen,
  mentionSelectedIdx,
  openInternalTab,
  planPrompt,
  planSteps,
  primaryProvider,
  protectedOneTimeAllowed,
  resultContent,
  richEditorRef,
  setAiStage,
  setCapturePane,
  setCmdAiMode,
  setCmdQuery,
  setCmdSelectedIdx,
  setErrorOrAborted,
  setMentionFilter,
  setMentionMenuOpen,
  setMentionSelectedIdx,
  setPlanSteps,
  setProtectedOneTimeAllowed,
  setResultFocused,
  setStatusChecklistOpen,
  showToast,
  splitTabId,
  statusChecklistOpen,
  statusStep,
  syncEditorState,
}: any) {
  const [planReviseOpen, setPlanReviseOpen] = useState(false);
  const [planRevisePrompt, setPlanRevisePrompt] = useState('');
  const [mentionOpenedByButton, setMentionOpenedByButton] = useState(false);
  const [islandClosing, setIslandClosing] = useState(false);
  const [islandAutoApprove, setIslandAutoApprove] = useState(false);
  const [statusMorphHeight, setStatusMorphHeight] = useState<number | null>(null);
  const [statusMorphActive, setStatusMorphActive] = useState(false);
  const prevStageForMorphRef = useRef<string>(aiStage);
  const lastExpandedHeightRef = useRef<number>(180);
  const reportScrollRef = useRef<HTMLDivElement | null>(null);
  const isAiBarActive = cmdAiMode || aiStage === 'result';
  const isNormalCommand = aiStage === 'command' && !isAiBarActive;

  useEffect(() => {
    const prev = prevStageForMorphRef.current;
    prevStageForMorphRef.current = aiStage;
    const wasExpanded =
      prev === 'command' || prev === 'result' || prev === 'plan' || prev === 'interview';
    if (aiStage !== 'status' && aiStage !== 'closed' && aiContainerRef?.current) {
      const h = Math.round(aiContainerRef.current.getBoundingClientRect().height);
      if (h > 48) {
        lastExpandedHeightRef.current = h;
      }
    }
    if (wasExpanded && aiStage === 'status') {
      const startH = Math.max(48, Math.min(lastExpandedHeightRef.current, 240));
      setStatusMorphActive(true);
      setStatusMorphHeight(startH);
      let raf1 = 0;
      let raf2 = 0;
      raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          setStatusMorphHeight(36);
        });
      });
      const settleTimer = window.setTimeout(() => {
        setStatusMorphHeight(null);
        setStatusMorphActive(false);
      }, 460);
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
        window.clearTimeout(settleTimer);
      };
    }
    if (aiStage !== 'status') {
      setStatusMorphHeight(null);
      setStatusMorphActive(false);
    }
    return undefined;
  }, [aiStage, aiContainerRef]);

  useEffect(() => {
    if (!mentionMenuOpen) {
      setMentionOpenedByButton(false);
    }
  }, [mentionMenuOpen]);

  useEffect(() => {
    if (reportScrollRef.current && aiStage === 'result') {
      reportScrollRef.current.scrollTop = reportScrollRef.current.scrollHeight;
    }
  }, [aiStage, resultContent]);

  const isTauriAi = Boolean(bindings?.isTauri && bindings?.aiOverlay);
  const pendingSkillSave = isTauriAi ? bindings.aiOverlay.pendingSkillSave : null;
  const onResolveSkillSave = isTauriAi ? bindings.aiOverlay.onResolveSkillSave : undefined;
  const pendingOverlayHitl = isTauriAi ? bindings.aiOverlay.pendingOverlayHitl : null;
  const onResolveOverlayHitl = isTauriAi ? bindings.aiOverlay.onResolveOverlayHitl : undefined;
  const islandActive = Boolean(pendingOverlayHitl || pendingSkillSave);

  useEffect(() => {
    setIslandClosing(false);
    setIslandAutoApprove(false);
  }, [pendingOverlayHitl?.actionId, pendingSkillSave?.slug]);

  const finishIslandWithMotion = (cb: () => void) => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      cb();
      return;
    }
    setIslandClosing(true);
    window.setTimeout(() => {
      setIslandClosing(false);
      cb();
    }, 190);
  };

  const getIslandRiskInfo = () => {
    if (pendingSkillSave) {
      return {
        pulseClass: 'glance-risk-pulse-blue',
        badgeClass: 'bg-[#3B82F6]/20 text-[#93C5FD]',
        badgeText: pendingSkillSave.alreadyExists ? '기존 스킬 덮어쓰기' : '새 스킬 저장',
      };
    }
    if (pendingOverlayHitl?.forcedBySecurity || pendingOverlayHitl?.riskTier === 'tier3') {
      return {
        pulseClass: 'glance-risk-pulse-red',
        badgeClass: 'bg-red-500/20 text-red-300',
        badgeText: pendingOverlayHitl.forcedBySecurity ? '보안 확인 필수' : '고위험 작업',
      };
    }
    return {
      pulseClass: 'glance-risk-pulse-amber',
      badgeClass: 'bg-amber-500/20 text-amber-300',
      badgeText: '조작 승인 필요',
    };
  };
  const islandRisk = getIslandRiskInfo();
  const activeInterviewQuestions =
    isTauriAi && bindings.aiOverlay.interviewQuestions?.length > 0
      ? bindings.aiOverlay.interviewQuestions
      : [];
  const isInterviewReady = isTauriAi
    ? activeInterviewQuestions.every((q: any) => Boolean(interviewAnswers[q.id]))
    : allInterviewAnswered;
  const showProtectedBadge =
    Boolean(activeTab?.isProtected) ||
    (isTauriAi && bindings.aiOverlay.overlayState === 'Protected');

  const interviewHeaderText = isTauriAi && bindings.aiOverlay.interviewReason
    ? bindings.aiOverlay.interviewReason === 'unexpected_blocker'
      ? '추가 확인이 필요합니다 — 모든 항목을 선택하면 실행할 수 있습니다'
      : '세부 조건을 확인해 주세요 — 모든 항목을 선택하면 실행할 수 있습니다'
    : `"${interviewPrompt}" — 모든 항목을 선택하면 실행할 수 있습니다`;

  const handleRetryClick = () => {
    setErrorOrAborted(null);
    if (isTauriAi) {
      void bindings.aiOverlay.onRetryLastMessage();
    } else if (lastRunRef.current) {
      lastRunRef.current();
    } else {
      setAiStage('command');
    }
  };

  const handleOpenSettingsClick = () => {
    setErrorOrAborted(null);
    setAiStage('closed');
    if (isTauriAi) {
      bindings.aiOverlay.onSetOverlayState('Idle');
      bindings.aiOverlay.onOpenSettings();
    } else {
      openInternalTab('settings');
    }
  };

  const handleBannerOpenSettingsClick = () => {
    setAiStage('closed');
    if (isTauriAi) {
      bindings.aiOverlay.onSetOverlayState('Idle');
      bindings.aiOverlay.onOpenSettings();
    } else {
      openInternalTab('settings');
    }
  };

  const handleToggleMentionMenuClick = (e: any) => {
    e.stopPropagation();
    setMentionMenuOpen((v: any) => {
      const next = !v;
      setMentionOpenedByButton(next);
      return next;
    });
    setMentionFilter('');
    richEditorRef.current?.focus();
  };

  const handleGrantProtectedOverrideClick = () => {
    if (isTauriAi) {
      void bindings.aiOverlay.onGrantSensitiveOverride(activeTabId);
    }
    setProtectedOneTimeAllowed(true);
  };

  const [afkConfirmOpen, setAfkConfirmOpen] = useState(false);
  const executionMode = bindings?.aiOverlay?.executionMode ?? (bindings?.aiOverlay?.isAutonomous ? 'autonomous' : 'confirm');

  const handleToggleAutonomousClick = () => {
    if (!isTauriAi) return;
    if (executionMode === 'confirm') {
      setAfkConfirmOpen(false);
      if (bindings.aiOverlay.onSetExecutionMode) {
        void bindings.aiOverlay.onSetExecutionMode('autonomous');
      } else {
        void bindings.aiOverlay.onSetAutonomousMode(true);
      }
      return;
    }
    if (executionMode === 'autonomous') {
      setAfkConfirmOpen(true);
      return;
    }
    // 완전 자동에서 재클릭 시 확인 배너 없이 바로 확인 후 실행으로 순환
    setAfkConfirmOpen(false);
    if (bindings.aiOverlay.onSetExecutionMode) {
      void bindings.aiOverlay.onSetExecutionMode('confirm');
    } else {
      void bindings.aiOverlay.onSetAutonomousMode(false);
    }
  };

  const handleConfirmFullAuto = () => {
    setAfkConfirmOpen(false);
    if (bindings?.aiOverlay?.onSetExecutionMode) {
      void bindings.aiOverlay.onSetExecutionMode('full_auto_afk');
    }
  };

  const executionModeLabel =
    executionMode === 'full_auto_afk'
      ? '완전 자동'
      : executionMode === 'autonomous'
        ? '단순 자동'
        : '확인 후 실행';

  const handleRevisePlanClick = () => {
    if (isTauriAi) {
      setPlanReviseOpen((v) => !v);
      return;
    }
    setAiStage('command');
    setTimeout(() => richEditorRef.current?.focus(), 30);
  };

  const handleSubmitPlanRevision = () => {
    const trimmed = planRevisePrompt.trim();
    if (!trimmed || !isTauriAi) return;
    void bindings.aiOverlay.onResolvePlan('revise', undefined, trimmed);
    setPlanReviseOpen(false);
    setPlanRevisePrompt('');
  };

  const handleCancelPlanClick = () => {
    setPlanReviseOpen(false);
    setPlanRevisePrompt('');
    if (isTauriAi) {
      void bindings.aiOverlay.onResolvePlan('cancel');
    }
  };

  const handleExecutePlanClick = () => {
    clearRichEditor();
    if (isTauriAi) {
      const selectedStepIds = planSteps
        .filter((s: any) => s.enabled)
        .map((s: any) => s.id);
      void bindings.aiOverlay.onResolvePlan('execute', selectedStepIds);
    }
  };

  const handleSkipInterviewClick = () => {
    if (isTauriAi) {
      void bindings.aiOverlay.onSubmitInterview({});
    }
  };

  const handleSubmitInterviewClick = () => {
    if (isTauriAi) {
      void bindings.aiOverlay.onSubmitInterview(interviewAnswers);
    }
  };

  return (
    <>
      {aiStage !== 'closed' && (
        <div
          ref={aiContainerRef}
          onMouseDown={() => {
            if (isResultReceded) {
              setResultFocused(true);
            }
          }}
          onClick={(e) => e.stopPropagation()}
          style={{
            ...aiPositionStyle,
            width: aiContainerWidth,
            maxWidth: 'calc(100vw - 24px)',
            opacity: isResultReceded ? 0.38 : 1,
            transform: aiPos ? 'scale(1)' : 'translateX(-50%) scale(1)',
            transition: isDraggingAi
              ? 'none'
              : aiStage === 'status'
                ? 'width 440ms cubic-bezier(0.22, 1, 0.36, 1), opacity 360ms ease-out, transform 360ms cubic-bezier(0.22, 1, 0.36, 1)'
                : 'width 450ms cubic-bezier(0.22, 1, 0.36, 1), opacity 360ms ease-out, transform 360ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
          className="fixed z-40 pointer-events-auto"
        >
          {/* (c) 축소형 상태 표시줄 (+ 플랜 체크리스트 + Dynamic Island 통합 승인 카드) */}
          {aiStage === 'status' && (
            <div
              data-testid="ai-status-island"
              style={
                statusMorphHeight !== null
                  ? {
                      height: `${statusMorphHeight}px`,
                      transition: 'height 440ms cubic-bezier(0.22, 1, 0.36, 1)',
                    }
                  : undefined
              }
              className={`relative rounded-2xl bg-[#121216]/85 backdrop-blur-xl border border-white/14 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_16px_40px_rgba(0,0,0,0.42)] text-[#F4F4F5] overflow-hidden ${
                islandActive ? islandRisk.pulseClass : ''
              }`}
            >
              <div className="absolute top-0 inset-x-0 h-[1.5px] overflow-hidden bg-white/10">
                <div className="w-1/2 h-full bg-gradient-to-r from-transparent via-[#3B82F6] to-transparent glance-top-shimmer" />
              </div>

              <div
                onMouseDown={handleDragAiStart}
                className={`h-9 px-3 flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing ${
                  statusMorphActive ? 'glance-status-morph-content' : ''
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-2 h-2 rounded-full bg-[#3B82F6] animate-pulse shrink-0" />
                  <div className="overflow-hidden h-5 flex items-center min-w-0">
                    <span
                      key={statusStep.key}
                      className="text-[12px] font-medium truncate glance-ticker-in"
                    >
                      {statusStep.text}
                    </span>
                  </div>
                </div>

                <div
                  onMouseDown={(e) => e.stopPropagation()}
                  className="flex items-center gap-1 shrink-0"
                >
                  {executionMode === 'full_auto_afk' && (
                    <span className="h-5 px-2 rounded-full bg-amber-500/20 text-amber-300 text-[10.5px] font-semibold inline-flex items-center">
                      완전 자동 실행 중
                    </span>
                  )}
                  {isRunningPlan && (
                    <button
                      onClick={() => setStatusChecklistOpen((v: any) => !v)}
                      title="실행 계획 체크리스트"
                      className="h-6 px-1.5 rounded-full bg-white/10 hover:bg-white/20 text-[10.5px] inline-flex items-center gap-0.5"
                    >
                      <ListChecks className="w-3 h-3" strokeWidth={1.5} />
                      {statusChecklistOpen ? (
                        <ChevronUp className="w-3 h-3" strokeWidth={1.5} />
                      ) : (
                        <ChevronDown className="w-3 h-3" strokeWidth={1.5} />
                      )}
                    </button>
                  )}
                  <button
                    onClick={() => handleAbortAi('상태 표시줄에서 AI 작업을 중단했습니다.')}
                    className="h-6 px-2 rounded-md border-0 bg-transparent hover:bg-red-500/16 text-white/50 hover:text-red-300 text-[11px] font-medium inline-flex items-center gap-1.5 leading-none transition-colors cursor-pointer"
                  >
                    <span className="w-[7px] h-[7px] rounded-[1.5px] bg-current shrink-0" />
                    <span>중단</span>
                  </button>
                </div>
              </div>

              {isRunningPlan && statusChecklistOpen && (
                <div className="px-3 pb-2.5 pt-1 border-t border-white/10 space-y-1.5 text-[11px]">
                  {planSteps
                    .filter((s: any) => s.enabled)
                    .map((step: any, idx: any) => (
                      <div key={step.id} className="flex items-center gap-2">
                        <span
                          className={`w-3.5 h-3.5 rounded-full flex items-center justify-center text-[9px] font-semibold shrink-0 ${
                            step.status === 'done'
                              ? 'bg-[#3B82F6] text-white'
                              : step.status === 'active'
                              ? 'bg-white text-[#141413]'
                              : 'bg-white/15 text-white/60'
                          }`}
                        >
                          {step.status === 'done' ? <Check className="w-2.5 h-2.5" strokeWidth={2} /> : idx + 1}
                        </span>
                        <span
                          className={`truncate ${
                            step.status === 'done'
                              ? 'line-through opacity-55'
                              : step.status === 'active'
                              ? 'font-semibold opacity-100'
                              : 'opacity-70'
                          }`}
                        >
                          {step.label}
                        </span>
                      </div>
                    ))}
                </div>
              )}
              {/* Dynamic Island 통합 승인 카드 (3-B 팝업 HITL & 스킬 저장 공통) */}
              {islandActive && (
                <div
                  className="glance-island-expand"
                  data-open={islandActive && !islandClosing ? 'true' : 'false'}
                  data-closing={islandClosing ? 'true' : 'false'}
                >
                  <div className="glance-island-expand-inner">
                    {pendingOverlayHitl && (
                      <div
                        data-testid="ai-overlay-hitl-card"
                        className="px-3.5 py-3 border-t border-white/[0.07] space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2 glance-island-stagger-1">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${islandRisk.badgeClass}`}
                          >
                            {islandRisk.badgeText}
                          </span>
                          <span className="text-[11px] font-mono opacity-75">
                            {pendingOverlayHitl.toolName}
                          </span>
                        </div>

                        <div className="p-2.5 rounded-lg bg-white/[0.06] space-y-1 text-[11.5px] glance-island-stagger-2">
                          <div className="font-medium truncate">
                            {pendingOverlayHitl.targetLabel || pendingOverlayHitl.targetTag}
                          </div>
                          {pendingOverlayHitl.inputValue && (
                            <div className="text-[11px] opacity-80 truncate">
                              입력값: {pendingOverlayHitl.inputValue}
                            </div>
                          )}
                          {pendingOverlayHitl.securityReason && (
                            <div className="text-[10.5px] text-amber-200/90">
                              {pendingOverlayHitl.securityReason}
                            </div>
                          )}
                        </div>

                        <div className="pt-2 border-t border-white/[0.07] space-y-2.5 glance-island-stagger-3">
                          {executionMode === 'confirm' &&
                            !pendingOverlayHitl.forcedBySecurity &&
                            pendingOverlayHitl.riskTier === 'tier2' && (
                              <button
                                type="button"
                                role="switch"
                                aria-checked={islandAutoApprove}
                                onClick={() => setIslandAutoApprove((v) => !v)}
                                className="w-full inline-flex items-center justify-between gap-2 text-[11px] text-[#D4D4D8] hover:text-white cursor-pointer select-none"
                              >
                                <span>이번 작업 자동 승인</span>
                                <span
                                  className={`relative inline-flex h-[18px] w-[32px] shrink-0 items-center rounded-full transition-colors duration-200 ${
                                    islandAutoApprove ? 'bg-white' : 'bg-white/20'
                                  }`}
                                >
                                  <span
                                    className={`inline-block h-[14px] w-[14px] rounded-full transition-transform duration-200 ${
                                      islandAutoApprove
                                        ? 'translate-x-[16px] bg-[#141413]'
                                        : 'translate-x-[2px] bg-white/85'
                                    }`}
                                  />
                                </span>
                              </button>
                            )}
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              data-testid="ai-overlay-hitl-reject"
                              onClick={() =>
                                finishIslandWithMotion(() =>
                                  onResolveOverlayHitl?.('reject', false, '사용자가 승인 거절'),
                                )
                              }
                              className="flex-1 h-[34px] rounded-[9px] border-0 bg-white/[0.09] hover:bg-white/[0.15] text-white/90 text-[12px] font-medium cursor-pointer transition-colors"
                            >
                              거절
                            </button>
                            <button
                              type="button"
                              data-testid="ai-overlay-hitl-approve"
                              onClick={() =>
                                finishIslandWithMotion(() =>
                                  onResolveOverlayHitl?.('approve', islandAutoApprove),
                                )
                              }
                              className={`flex-[1.2] h-[34px] rounded-[9px] border-0 text-[12px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                                pendingOverlayHitl.forcedBySecurity ||
                                pendingOverlayHitl.riskTier === 'tier3'
                                  ? 'bg-[#EF4444] hover:bg-[#DC2626] text-white'
                                  : 'bg-[#f4f4f5] hover:bg-white text-[#141413]'
                              }`}
                            >
                              <Check className="w-3 h-3" strokeWidth={2} />
                              <span>승인</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {!pendingOverlayHitl && pendingSkillSave && (
                      <div
                        data-testid="ai-skill-save-card"
                        className="px-3.5 py-3 border-t border-white/12 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2 glance-island-stagger-1">
                          <div className="inline-flex items-center gap-1.5 text-[12px] font-semibold">
                            <Sparkles className="w-3.5 h-3.5 text-[#60A5FA]" strokeWidth={1.75} />
                            <span>{islandRisk.badgeText}</span>
                          </div>
                          <span className="text-[11px] font-mono text-[#93C5FD]">
                            @{pendingSkillSave.slug}
                          </span>
                        </div>

                        <div className="p-2.5 rounded-xl bg-white/8 border border-white/10 space-y-1.5 max-h-[200px] overflow-y-auto select-text glance-island-stagger-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[12px] font-semibold">{pendingSkillSave.name}</span>
                            {pendingSkillSave.usePlanMode && (
                              <span className="px-1.5 py-0.5 rounded bg-[#3B82F6]/20 text-[10px] font-medium text-[#93C5FD]">
                                @plan 기본
                              </span>
                            )}
                          </div>
                          {pendingSkillSave.description && (
                            <div className="text-[11px] opacity-80">{pendingSkillSave.description}</div>
                          )}
                          <pre className="pt-1 border-t border-white/10 text-[11px] leading-relaxed whitespace-pre-wrap break-words font-sans opacity-90">
                            {pendingSkillSave.prompt}
                          </pre>
                        </div>

                        <div className="flex items-center justify-end gap-2 glance-island-stagger-3">
                          <button
                            type="button"
                            onClick={() => finishIslandWithMotion(() => onResolveSkillSave?.(false))}
                            className="h-7 px-3 rounded-full bg-white/10 hover:bg-white/20 text-[11.5px] font-medium cursor-pointer"
                          >
                            취소
                          </button>
                          <button
                            type="button"
                            onClick={() => finishIslandWithMotion(() => onResolveSkillSave?.(true))}
                            className="h-7 px-3.5 rounded-full bg-[#3B82F6] hover:bg-[#2563EB] text-white text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Check className="w-3 h-3" strokeWidth={2} />
                            <span>{pendingSkillSave.alreadyExists ? '덮어쓰기 저장' : '저장'}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* (a) 플로팅 커맨드 바 / 통합 보고서 / 멀티라인 AI 에디터 / (b) 플랜 프리뷰 / 인라인 인터뷰 */}
          {(aiStage === 'command' ||
            aiStage === 'result' ||
            aiStage === 'plan' ||
            aiStage === 'interview') && (
            <div
              key={isAiBarActive ? `ai-box-${aiSweepKey}` : 'search-box'}
              data-testid="ai-command-surface"
              style={
                isAiBarActive
                  ? {
                      border: '1.5px solid #2563EB',
                      boxShadow:
                        '0 20px 48px rgba(15, 23, 42, 0.28), 0 0 26px rgba(37, 99, 235, 0.34), 0 0 8px rgba(37, 99, 235, 0.22)',
                    }
                  : undefined
              }
              className={`relative p-[1.5px] rounded-xl overflow-visible glance-glass-frost ${
                isNormalCommand ? 'glance-cmd-glass-drop' : ''
              }`}
            >
              {/* 일반 모드 1회 은빛 유리 광택 스윕 전용 클립 레이어 */}
              {isNormalCommand && (
                <div className="absolute inset-0 rounded-xl overflow-hidden pointer-events-none glance-cmd-silver-sweep" />
              )}
              {/* 800ms 광학 엣지 스윕 전용 클립 레이어 */}
              {isAiBarActive && (
                <div className="absolute inset-0 rounded-xl overflow-hidden pointer-events-none glance-perimeter-sweep" />
              )}

              <div className="relative rounded-[10.5px] bg-transparent overflow-visible">
                {/* API 키 미설정 안내 배너 */}
                {isAiBarActive && !apiConfigured && (
                  <div className="px-3.5 py-2 rounded-t-[10.5px] bg-[var(--status-danger)]/10 border-b border-[var(--ring-subtle)] flex items-center justify-between gap-2 text-[12px]">
                    <span className="text-[var(--status-danger)] font-medium">
                      API 키가 설정되지 않았습니다.
                    </span>
                    <button
                      onClick={handleBannerOpenSettingsClick}
                      className="h-6 px-2.5 rounded-md bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[11px] font-medium"
                    >
                      설정 열기
                    </button>
                  </div>
                )}

                {/* 검색 모드 (1줄) vs AI 모드 (상단 헤더 ↔ 통합 보고서 ↔ 하단 입력창/툴바) */}
                {!isAiBarActive ? (
                  <div className="h-12 px-3 flex items-center gap-2">
                    <div
                      onMouseDown={handleDragAiStart}
                      title="드래그하여 이동"
                      className="p-1 -ml-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-grab active:cursor-grabbing shrink-0"
                    >
                      <GripVertical className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </div>
                    <Search className="w-4 h-4 text-[var(--text-muted)] shrink-0" strokeWidth={1.5} />
                    <input
                      ref={cmdInputRef}
                      type="text"
                      value={cmdQuery}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v.startsWith('? ')) {
                          activateAiMode(v.slice(2));
                        } else {
                          setCmdQuery(v);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Tab') {
                          e.preventDefault();
                          activateAiMode(cmdQuery);
                          return;
                        }
                        if (e.key === 'ArrowDown') {
                          e.preventDefault();
                          setCmdSelectedIdx((i: any) =>
                            Math.min(Math.max(0, commandSearchItems.length - 1), i + 1)
                          );
                        } else if (e.key === 'ArrowUp') {
                          e.preventDefault();
                          setCmdSelectedIdx((i: any) => Math.max(0, i - 1));
                        } else if (e.key === 'Enter' && commandSearchItems[cmdSelectedIdx]) {
                          e.preventDefault();
                          handleExecuteCommandItem(commandSearchItems[cmdSelectedIdx]);
                        }
                      }}
                      placeholder="탭, 북마크, 명령 검색... (Tab 또는 ? 로 AI 모드)"
                      className="flex-1 bg-transparent text-[13.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none select-text"
                    />
                    <button
                      onClick={() => activateAiMode(cmdQuery)}
                      className="h-6 px-2 rounded-md bg-[var(--bg-subtle)] text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] shrink-0"
                    >
                      Tab · AI
                    </button>
                  </div>
                ) : (
                  /* AI 모드: 상단 드래그 헤더 + 자동 확장 멀티라인 인라인 칩 에디터 + 고정 하단 액션 바 */
                  <div className="flex flex-col">
                    {/* 컴팩트 상단 드래그 바 */}
                    <div
                      onMouseDown={handleDragAiStart}
                      className="h-8 px-3 rounded-t-[10.5px] bg-[var(--bg-sidebar)]/70 border-b border-[var(--ring-subtle)] flex items-center justify-between cursor-grab active:cursor-grabbing"
                    >
                      <div className="flex items-center gap-1.5">
                        <GripVertical className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--accent-signal)] text-white text-[10px] font-semibold">
                          <Sparkles className="w-2.5 h-2.5" strokeWidth={1.5} />
                          <span>AI</span>
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)]">{primaryProvider}</span>
                      </div>
                      <div
                        onMouseDown={(e) => e.stopPropagation()}
                        className="flex items-center gap-2"
                      >
                        {resultContent && (
                          <button
                            onClick={() => {
                              navigator.clipboard?.writeText(resultContent.blocks.join('\n\n')).catch(() => {});
                              showToast('결과를 복사했습니다.');
                            }}
                            title="결과 복사"
                            className="w-6 h-6 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                          >
                            <Copy className="w-3 h-3" strokeWidth={1.5} />
                          </button>
                        )}
                        <button
                          onClick={() => {
                            setCmdAiMode(false);
                            setAiStage('command');
                          }}
                          className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        >
                          검색으로 전환
                        </button>
                      </div>
                    </div>

                    {/* 통합 보고서 영역 (가장 최근 1건 응답 마크다운 렌더링 + 내부 스크롤) */}
                    {resultContent && (
                      <div
                        ref={reportScrollRef}
                        data-testid="ai-integrated-report"
                        className="px-3.5 py-2.5 max-h-[400px] overflow-y-auto border-b border-[var(--ring-subtle)] space-y-2 select-text"
                      >
                        {resultContent.visionSwitched && (
                          <div className="text-[11px] font-medium text-[var(--text-muted)]">
                            화면 분석 모드로 전환됨
                          </div>
                        )}
                        <MarkdownReport content={resultContent.blocks.join('\n\n')} />
                        {errorOrAborted && (
                          <div className="p-2.5 rounded-lg bg-[var(--status-danger)]/[0.07] ring-1 ring-inset ring-[var(--status-danger)]/25 space-y-2">
                            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--status-danger)]">
                              <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                              <span>{errorOrAborted.reason}</span>
                            </div>
                            <div className="flex items-center justify-end gap-1.5">
                              {(errorOrAborted.kind === 'transient' || errorOrAborted.kind === 'aborted') && (
                                <button
                                  onClick={handleRetryClick}
                                  className="h-6 px-2.5 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[11px] font-medium inline-flex items-center gap-1"
                                >
                                  <RefreshCw className="w-3 h-3" strokeWidth={1.75} />
                                  <span>재시도</span>
                                </button>
                              )}
                              {errorOrAborted.kind === 'auth_401' && (
                                <button
                                  onClick={handleOpenSettingsClick}
                                  className="h-6 px-2.5 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[11px] font-medium inline-flex items-center gap-1"
                                >
                                  <Settings className="w-3 h-3" strokeWidth={1.75} />
                                  <span>설정 열기</span>
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* 1줄 시작 자동 확장 멀티라인 인라인 칩 에디터 (min 28px ~ max 180px) */}
                    <div className="relative px-3.5 py-2.5">
                      {!editorHasContent && (
                        <div className="absolute left-3.5 top-2.5 right-3.5 pointer-events-none text-[13.5px] leading-[1.6] text-[var(--text-muted)] truncate">
                          {isProtectedActive
                            ? '일반 대화를 입력하세요 (페이지 정보 0바이트 차단)...'
                            : '@를 입력해 plan, 스킬 또는 탭을 멘션하세요... (Ctrl+Enter 줄바꿈)'}
                        </div>
                      )}

                      <div
                        ref={richEditorRef}
                        contentEditable
                        suppressContentEditableWarning
                        onInput={handleRichEditorInput}
                        onKeyDown={(e) => {
                          // 멘션 드롭다운 키보드 탐색
                          if (mentionMenuOpen && mentionItems.length > 0) {
                            if (e.key === 'ArrowDown') {
                              e.preventDefault();
                              setMentionSelectedIdx((i: any) => Math.min(mentionItems.length - 1, i + 1));
                              return;
                            }
                            if (e.key === 'ArrowUp') {
                              e.preventDefault();
                              setMentionSelectedIdx((i: any) => Math.max(0, i - 1));
                              return;
                            }
                            if (e.key === 'Enter' || e.key === 'Tab') {
                              e.preventDefault();
                              const picked = mentionItems[mentionSelectedIdx];
                              if (picked) insertInlineChip(picked.kind, picked.label, picked.tabId || '');
                              return;
                            }
                          }

                          // 멘션 메뉴가 닫혀 있을 때 Tab 키 입력 시 일반 모드로 복귀
                          if (e.key === 'Tab') {
                            e.preventDefault();
                            setCmdAiMode(false);
                            setTimeout(() => cmdInputRef.current?.focus(), 20);
                            return;
                          }

                          // Ctrl+Enter 줄바꿈 (\n)
                          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                            e.preventDefault();
                            document.execCommand('insertLineBreak');
                            syncEditorState();
                            return;
                          }

                          // Enter 제출
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            handleSubmitAiPrompt();
                          }
                        }}
                        className="min-h-[28px] max-h-[180px] overflow-y-auto text-[13.5px] leading-[1.6] text-[var(--text-primary)] focus:outline-none select-text whitespace-pre-wrap break-words"
                      />
                    </div>

                    {/* @ 멘션 제미나이형 3그룹 드롭다운 (창 잘림 방지를 위해 내부 normal flow 렌더링) */}
                    {mentionMenuOpen &&
                      mentionItems.length > 0 &&
                      (mentionOpenedByButton ||
                        !richEditorRef?.current ||
                        /(?:^|\s)@[^\s]*$/.test(
                          (richEditorRef.current.innerText || '').replace(/\u00A0/g, ' '),
                        )) && (
                        <div
                          onMouseDown={(e) => e.preventDefault()}
                          data-testid="ai-mention-dropdown"
                          className="border-t border-[var(--ring-subtle)] max-h-[240px] overflow-y-auto p-1.5 space-y-0.5 bg-[var(--bg-surface)]/80"
                        >
                          {mentionItems.map((m: any, idx: any) => {
                            const showGroupHeader =
                              idx === 0 || mentionItems[idx - 1]?.group !== m.group;
                            const isPlan = m.kind === 'plan';
                            const isSkill = m.kind === 'skill';
                            const itemTitle = isSkill ? `@${m.label}` : m.label;
                            return (
                              <div key={m.id}>
                                {showGroupHeader && m.group && (
                                  <div className="px-2.5 pt-1.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                                    {m.group}
                                  </div>
                                )}
                                <button
                                  onMouseEnter={() => setMentionSelectedIdx(idx)}
                                  onClick={() =>
                                    insertInlineChip(
                                      m.kind,
                                      m.label,
                                      m.description || m.tabId || '',
                                    )
                                  }
                                  className={`w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-left transition-colors ${
                                    idx === mentionSelectedIdx
                                      ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                                      : 'hover:bg-[var(--bg-subtle)]/60'
                                  }`}
                                >
                                  <div className="min-w-0 flex items-center gap-2">
                                    {isPlan && (
                                      <ListChecks
                                        className="w-3.5 h-3.5 text-[var(--accent-signal)] shrink-0"
                                        strokeWidth={1.75}
                                      />
                                    )}
                                    {isSkill && (
                                      <Sparkles
                                        className="w-3.5 h-3.5 text-[var(--accent-signal)] shrink-0"
                                        strokeWidth={1.75}
                                      />
                                    )}
                                    {!isPlan && !isSkill && (
                                      <Globe
                                        className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0"
                                        strokeWidth={1.5}
                                      />
                                    )}
                                    <div className="min-w-0">
                                      <div
                                        className={`text-[12px] font-medium truncate ${
                                          isPlan || isSkill ? 'text-[var(--accent-signal)]' : ''
                                        }`}
                                      >
                                        {itemTitle}
                                      </div>
                                      <div className="text-[10.5px] text-[var(--text-muted)] truncate">
                                        {m.sub}
                                      </div>
                                    </div>
                                  </div>
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}

                    {/* 고정 하단 액션 바 (칩 개수와 무관하게 1px도 밀리지 않음) */}
                    <div className="px-3 py-2 border-t border-[var(--ring-subtle)] bg-[var(--bg-sidebar)]/50 rounded-b-[10.5px] flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          disabled={isProtectedActive}
                          onClick={() => {
                            setAiStage('closed');
                            setCapturePane(splitTabId ? focusedPane : 'left');
                          }}
                          className="h-7 px-2 rounded-lg text-[11.5px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 disabled:opacity-35"
                        >
                          <Crop className="w-3.5 h-3.5" strokeWidth={1.5} />
                          <span>영역 캡처</span>
                        </button>
                        <button
                          onClick={handleToggleMentionMenuClick}
                          className="h-7 px-2 rounded-lg text-[11.5px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] inline-flex items-center gap-1"
                        >
                          <AtSign className="w-3.5 h-3.5" strokeWidth={1.5} />
                          <span>멘션</span>
                        </button>
                        <button
                          onClick={handleResetAiConversation}
                          className="h-7 px-2 rounded-lg text-[11.5px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                        >
                          새 대화
                        </button>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {isTauriAi && (
                          <button
                            onClick={handleToggleAutonomousClick}
                            title="실행 모드 전환 (확인 후 실행 → 단순 자동 → 완전 자동)"
                            className="h-7 px-2.5 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--ring-subtle)] text-[11px] font-medium text-[var(--text-primary)]"
                          >
                            {executionModeLabel}
                          </button>
                        )}
                        {showProtectedBadge && (
                          <div
                            title={bindings?.aiOverlay?.protectionReason || '보안 보호 모드'}
                            className="inline-flex items-center gap-1.5 pl-2 pr-1 h-7 rounded-full bg-[var(--bg-subtle)] text-[11px]"
                          >
                            <Shield className="w-3 h-3 text-[var(--text-muted)]" strokeWidth={1.5} />
                            <span className="font-medium">
                              {activeTab?.isBlockedDomain
                                ? '차단된 도메인'
                                : protectedOneTimeAllowed
                                  ? '1회 허용됨'
                                  : '보안 보호 모드'}
                            </span>
                            {!protectedOneTimeAllowed && !activeTab?.isBlockedDomain && (
                              <button
                                onClick={handleGrantProtectedOverrideClick}
                                className="h-5 px-2 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[10.5px] font-medium"
                              >
                                1회 허용
                              </button>
                            )}
                          </div>
                        )}

                        <button
                          onClick={() => handleSubmitAiPrompt()}
                          disabled={!editorHasContent || !apiConfigured || Boolean(activeTab?.isBlockedDomain)}
                          className="h-7 px-3 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[11.5px] font-medium inline-flex items-center gap-1 disabled:opacity-30"
                        >
                          <span>실행</span>
                          <CornerDownLeft className="w-3 h-3 opacity-75" strokeWidth={1.75} />
                        </button>
                      </div>
                    </div>

                    {afkConfirmOpen && (
                      <div className="mt-2 px-2.5 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-[var(--text-primary)]">
                          결제·삭제 등 고위험 동작도 승인 없이 자동 실행됩니다. 완전 자동 모드를 켤까요?
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            onClick={handleConfirmFullAuto}
                            className="h-6 px-2 rounded-md bg-amber-500 text-white font-medium"
                          >
                            활성화
                          </button>
                          <button
                            onClick={() => setAfkConfirmOpen(false)}
                            className="h-6 px-2 rounded-md bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                          >
                            취소
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* (b-1) 플랜 모드 프리뷰 카드 */}
                {aiStage === 'plan' && (
                  <div className="px-4 py-3.5 border-t border-[var(--ring-subtle)] bg-[var(--bg-sidebar)]/60 rounded-b-[10.5px] space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="inline-flex items-center gap-1.5 text-[12px] font-semibold">
                        <ListChecks className="w-3.5 h-3.5 text-[var(--accent-signal)]" strokeWidth={1.75} />
                        <span>실행 계획 검토 — {planPrompt}</span>
                      </div>
                      <span className="text-[11px] text-[var(--text-muted)]">
                        {planSteps.filter((s: any) => s.enabled).length}단계 선택됨
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      {planSteps.map((step: any, idx: any) => (
                        <label
                          key={step.id}
                          style={{ animationDelay: `${idx * 60}ms` }}
                          className="flex items-center gap-2.5 p-2 rounded-lg bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] cursor-pointer text-[12px] glance-chip-cascade"
                        >
                          <input
                            type="checkbox"
                            checked={step.enabled}
                            onChange={(e) =>
                              setPlanSteps((prev: any) =>
                                prev.map((s: any) =>
                                  s.id === step.id ? { ...s, enabled: e.target.checked } : s
                                )
                              )
                            }
                            className="w-3.5 h-3.5 accent-[var(--accent-signal)]"
                          />
                          <span className="font-mono text-[11px] text-[var(--text-muted)]">
                            {idx + 1}.
                          </span>
                          <span className={step.enabled ? '' : 'line-through text-[var(--text-muted)]'}>
                            {step.label}
                          </span>
                        </label>
                      ))}
                    </div>

                    {isTauriAi && planReviseOpen && (
                      <div className="flex items-center gap-2 pt-1">
                        <input
                          type="text"
                          value={planRevisePrompt}
                          onChange={(e) => setPlanRevisePrompt(e.target.value)}
                          placeholder="수정할 계획 내용을 입력하세요..."
                          className="flex-1 h-7 px-2.5 rounded-lg bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] text-[12px] focus:outline-none"
                        />
                        <button
                          onClick={handleSubmitPlanRevision}
                          disabled={!planRevisePrompt.trim()}
                          className="h-7 px-3 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[11px] font-medium disabled:opacity-35"
                        >
                          수정 요청
                        </button>
                        <button
                          onClick={handleCancelPlanClick}
                          className="h-7 px-2.5 rounded-full text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                        >
                          계획 취소
                        </button>
                      </div>
                    )}

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        onClick={handleRevisePlanClick}
                        className="h-7 px-3 rounded-full text-[11.5px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                      >
                        계획 수정
                      </button>
                      <button
                        disabled={!planSteps.some((s: any) => s.enabled)}
                        onClick={handleExecutePlanClick}
                        className="h-7 px-3.5 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[11.5px] font-medium inline-flex items-center gap-1 disabled:opacity-35"
                      >
                        <span>이대로 실행</span>
                        <CornerDownLeft className="w-3 h-3 opacity-75" strokeWidth={1.75} />
                      </button>
                    </div>
                  </div>
                )}

                {/* (b-2) 선택적 인라인 인터뷰 (3-B: 60ms 캐스케이드 + 전체 선택 후 [실행] 활성화) */}
                {aiStage === 'interview' && (
                  <div className="px-4 py-3.5 border-t border-[var(--ring-subtle)] bg-[var(--bg-sidebar)]/60 rounded-b-[10.5px] space-y-3.5">
                    <div className="text-[12px] font-semibold text-[var(--text-primary)]">
                      {interviewHeaderText}
                    </div>

                    {activeInterviewQuestions.map((q: any, qIdx: any) => (
                      <div key={q.id} className="space-y-1.5">
                        <div className="text-[11.5px] text-[var(--text-muted)]">{q.prompt ?? q.question}</div>
                        <div className="flex flex-wrap gap-1.5">
                          {q.options.map((opt: any, oIdx: any) => {
                            const optValue = typeof opt === 'string' ? opt : opt.value;
                            const optLabel = typeof opt === 'string' ? opt : opt.label;
                            const selected = interviewAnswers[q.id] === optValue;
                            return (
                              <button
                                key={optValue}
                                style={{ animationDelay: `${(qIdx * 3 + oIdx) * 60}ms` }}
                                onClick={() =>
                                  setInterviewAnswers((prev: any) => ({ ...prev, [q.id]: optValue }))
                                }
                                className={`h-7 px-3 rounded-full text-[11.5px] font-medium transition-colors glance-chip-cascade ${
                                  selected
                                    ? 'bg-[var(--bg-dock)] text-[var(--text-on-dock)]'
                                    : 'bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                                }`}
                              >
                                {optLabel}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}

                    <div className="pt-1 flex items-center justify-end gap-2">
                      <button
                        onClick={handleSkipInterviewClick}
                        className="h-7 px-3 rounded-full text-[11.5px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                      >
                        바로 진행
                      </button>
                      <button
                        disabled={!isInterviewReady}
                        onClick={handleSubmitInterviewClick}
                        className="h-7 px-3.5 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[11.5px] font-medium inline-flex items-center gap-1 disabled:opacity-30"
                      >
                        <span>실행</span>
                        <CornerDownLeft className="w-3 h-3 opacity-75" strokeWidth={1.75} />
                      </button>
                    </div>
                  </div>
                )}

                {/* (a) 검색 결과 리스트 (검색 모드일 때만) */}
                {aiStage === 'command' && !isAiBarActive && (
                  <div className="border-t border-[var(--ring-subtle)] max-h-[300px] overflow-y-auto p-1.5 space-y-0.5 rounded-b-[10.5px]">
                    {commandSearchItems.length === 0 ? (
                      <div className="py-6 px-3 text-center space-y-1">
                        <div className="text-[12.5px] text-[var(--text-muted)]">일치하는 항목이 없습니다.</div>
                        <button
                          onClick={() => activateAiMode(cmdQuery)}
                          className="text-[12px] font-medium text-[var(--accent-signal)] hover:underline"
                        >
                          Tab 또는 ? 로 AI에게 묻기
                        </button>
                      </div>
                    ) : (
                      commandSearchItems.map((item: any, idx: any) => (
                        <button
                          key={item.id}
                          onMouseEnter={() => setCmdSelectedIdx(idx)}
                          onClick={() => handleExecuteCommandItem(item)}
                          className={`w-full px-3 h-9 rounded-lg flex items-center justify-between gap-3 text-left transition-colors ${
                            idx === cmdSelectedIdx
                              ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                              : 'text-[var(--text-primary)]/85 hover:bg-[var(--bg-subtle)]/60'
                          }`}
                        >
                          <div className="min-w-0 flex items-center gap-2.5">
                            {item.kind === 'tab' ? (
                              <Globe className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" strokeWidth={1.5} />
                            ) : item.kind === 'action' ? (
                              <Command className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" strokeWidth={1.5} />
                            ) : (
                              <Bookmark className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" strokeWidth={1.5} />
                            )}
                            <span className="text-[12.5px] font-medium truncate">{item.label}</span>
                          </div>
                          <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-[var(--bg-sidebar)] text-[var(--text-muted)] shrink-0">
                            {item.badge}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
              {/* Dynamic Island 통합 승인 카드 (3-B 팝업 HITL & 스킬 저장 공통) */}
              {islandActive && (
                <div
                  className="glance-island-expand"
                  data-open={islandActive && !islandClosing ? 'true' : 'false'}
                  data-closing={islandClosing ? 'true' : 'false'}
                >
                  <div className="glance-island-expand-inner">
                    {pendingOverlayHitl && (
                      <div
                        data-testid="ai-overlay-hitl-card"
                        className="px-3.5 py-3 border-t border-white/[0.07] space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2 glance-island-stagger-1">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${islandRisk.badgeClass}`}
                          >
                            {islandRisk.badgeText}
                          </span>
                          <span className="text-[11px] font-mono opacity-75">
                            {pendingOverlayHitl.toolName}
                          </span>
                        </div>

                        <div className="p-2.5 rounded-lg bg-white/[0.06] space-y-1 text-[11.5px] glance-island-stagger-2">
                          <div className="font-medium truncate">
                            {pendingOverlayHitl.targetLabel || pendingOverlayHitl.targetTag}
                          </div>
                          {pendingOverlayHitl.inputValue && (
                            <div className="text-[11px] opacity-80 truncate">
                              입력값: {pendingOverlayHitl.inputValue}
                            </div>
                          )}
                          {pendingOverlayHitl.securityReason && (
                            <div className="text-[10.5px] text-amber-200/90">
                              {pendingOverlayHitl.securityReason}
                            </div>
                          )}
                        </div>

                        <div className="pt-2 border-t border-white/[0.07] space-y-2.5 glance-island-stagger-3">
                          {executionMode === 'confirm' &&
                            !pendingOverlayHitl.forcedBySecurity &&
                            pendingOverlayHitl.riskTier === 'tier2' && (
                              <button
                                type="button"
                                role="switch"
                                aria-checked={islandAutoApprove}
                                onClick={() => setIslandAutoApprove((v) => !v)}
                                className="w-full inline-flex items-center justify-between gap-2 text-[11px] text-[#D4D4D8] hover:text-white cursor-pointer select-none"
                              >
                                <span>이번 작업 자동 승인</span>
                                <span
                                  className={`relative inline-flex h-[18px] w-[32px] shrink-0 items-center rounded-full transition-colors duration-200 ${
                                    islandAutoApprove ? 'bg-white' : 'bg-white/20'
                                  }`}
                                >
                                  <span
                                    className={`inline-block h-[14px] w-[14px] rounded-full transition-transform duration-200 ${
                                      islandAutoApprove
                                        ? 'translate-x-[16px] bg-[#141413]'
                                        : 'translate-x-[2px] bg-white/85'
                                    }`}
                                  />
                                </span>
                              </button>
                            )}
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              data-testid="ai-overlay-hitl-reject"
                              onClick={() =>
                                finishIslandWithMotion(() =>
                                  onResolveOverlayHitl?.('reject', false, '사용자가 승인 거절'),
                                )
                              }
                              className="flex-1 h-[34px] rounded-[9px] border-0 bg-white/[0.09] hover:bg-white/[0.15] text-white/90 text-[12px] font-medium cursor-pointer transition-colors"
                            >
                              거절
                            </button>
                            <button
                              type="button"
                              data-testid="ai-overlay-hitl-approve"
                              onClick={() =>
                                finishIslandWithMotion(() =>
                                  onResolveOverlayHitl?.('approve', islandAutoApprove),
                                )
                              }
                              className={`flex-[1.2] h-[34px] rounded-[9px] border-0 text-[12px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                                pendingOverlayHitl.forcedBySecurity ||
                                pendingOverlayHitl.riskTier === 'tier3'
                                  ? 'bg-[#EF4444] hover:bg-[#DC2626] text-white'
                                  : 'bg-[#f4f4f5] hover:bg-white text-[#141413]'
                              }`}
                            >
                              <Check className="w-3 h-3" strokeWidth={2} />
                              <span>승인</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {!pendingOverlayHitl && pendingSkillSave && (
                      <div
                        data-testid="ai-skill-save-card"
                        className="px-3.5 py-3 border-t border-white/12 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2 glance-island-stagger-1">
                          <div className="inline-flex items-center gap-1.5 text-[12px] font-semibold">
                            <Sparkles className="w-3.5 h-3.5 text-[#60A5FA]" strokeWidth={1.75} />
                            <span>{islandRisk.badgeText}</span>
                          </div>
                          <span className="text-[11px] font-mono text-[#93C5FD]">
                            @{pendingSkillSave.slug}
                          </span>
                        </div>

                        <div className="p-2.5 rounded-xl bg-white/8 border border-white/10 space-y-1.5 max-h-[200px] overflow-y-auto select-text glance-island-stagger-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[12px] font-semibold">{pendingSkillSave.name}</span>
                            {pendingSkillSave.usePlanMode && (
                              <span className="px-1.5 py-0.5 rounded bg-[#3B82F6]/20 text-[10px] font-medium text-[#93C5FD]">
                                @plan 기본
                              </span>
                            )}
                          </div>
                          {pendingSkillSave.description && (
                            <div className="text-[11px] opacity-80">{pendingSkillSave.description}</div>
                          )}
                          <pre className="pt-1 border-t border-white/10 text-[11px] leading-relaxed whitespace-pre-wrap break-words font-sans opacity-90">
                            {pendingSkillSave.prompt}
                          </pre>
                        </div>

                        <div className="flex items-center justify-end gap-2 glance-island-stagger-3">
                          <button
                            type="button"
                            onClick={() => finishIslandWithMotion(() => onResolveSkillSave?.(false))}
                            className="h-7 px-3 rounded-full bg-white/10 hover:bg-white/20 text-[11.5px] font-medium cursor-pointer"
                          >
                            취소
                          </button>
                          <button
                            type="button"
                            onClick={() => finishIslandWithMotion(() => onResolveSkillSave?.(true))}
                            className="h-7 px-3.5 rounded-full bg-[#3B82F6] hover:bg-[#2563EB] text-white text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Check className="w-3 h-3" strokeWidth={2} />
                            <span>{pendingSkillSave.alreadyExists ? '덮어쓰기 저장' : '저장'}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}
