import { useState } from 'react';
import {
  X,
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
  executeResultFlow,
  activeTabId,
  bindings,
  INTERVIEW_QUESTIONS,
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
  isResultReceded,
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
  simulateErrorFlow,
  splitTabId,
  startCursorActionFlow,
  statusChecklistOpen,
  statusStep,
  syncEditorState,
}: any) {
  const [planReviseOpen, setPlanReviseOpen] = useState(false);
  const [planRevisePrompt, setPlanRevisePrompt] = useState('');

  const isTauriAi = Boolean(bindings?.isTauri && bindings?.aiOverlay);
  const activeInterviewQuestions =
    isTauriAi && bindings.aiOverlay.interviewQuestions?.length > 0
      ? bindings.aiOverlay.interviewQuestions
      : INTERVIEW_QUESTIONS;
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

  const handleCloseResultClick = () => {
    setErrorOrAborted(null);
    setAiStage('closed');
    if (isTauriAi) {
      bindings.aiOverlay.onSetOverlayState('Idle');
    }
  };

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
    setMentionMenuOpen((v: any) => !v);
    setMentionFilter('');
    richEditorRef.current?.focus();
  };

  const handleGrantProtectedOverrideClick = () => {
    if (isTauriAi) {
      void bindings.aiOverlay.onGrantSensitiveOverride(activeTabId);
    }
    setProtectedOneTimeAllowed(true);
  };

  const handleToggleAutonomousClick = () => {
    if (isTauriAi) {
      void bindings.aiOverlay.onSetAutonomousMode(!bindings.aiOverlay.isAutonomous);
    }
  };

  const handleQuickPlanDemoClick = () => {
    clearRichEditor();
    insertInlineChip('plan', 'plan');
    if (richEditorRef.current) {
      richEditorRef.current.appendChild(
        document.createTextNode('이메일 입력 및 수신 주기 선택해줘'),
      );
    }
    syncEditorState();
  };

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
      return;
    }
    startCursorActionFlow(true);
  };

  const handleSkipInterviewClick = () => {
    if (isTauriAi) {
      void bindings.aiOverlay.onSubmitInterview({});
      return;
    }
    executeResultFlow(interviewPrompt, null);
  };

  const handleSubmitInterviewClick = () => {
    if (isTauriAi) {
      void bindings.aiOverlay.onSubmitInterview(interviewAnswers);
      return;
    }
    executeResultFlow(interviewPrompt, interviewAnswers);
  };

  return (
    <>
      {aiStage !== 'closed' && (
        <div
          ref={aiContainerRef}
          onClick={(e) => e.stopPropagation()}
          style={{
            ...aiPositionStyle,
            width: aiContainerWidth,
            maxWidth: 'calc(100vw - 24px)',
            opacity: isResultReceded ? 0.1 : 1,
            transform: isResultReceded
              ? `${aiPos ? '' : 'translateX(-50%) '}scale(0.985)`
              : aiPos
              ? 'scale(1)'
              : 'translateX(-50%) scale(1)',
            transition: isDraggingAi
              ? 'none'
              : 'width 450ms cubic-bezier(0.22, 1, 0.36, 1), opacity 360ms ease-out, transform 360ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
          className={`fixed z-40 ${isResultReceded ? 'pointer-events-none' : 'pointer-events-auto'}`}
        >
          {/* (c) 축소형 상태 표시줄 (+ 플랜 실행 중 실시간 체크리스트 드롭다운) */}
          {aiStage === 'status' && (
            <div className="relative rounded-2xl bg-[var(--bg-dock)] text-[var(--text-on-dock)] shadow-2xl overflow-hidden">
              <div className="absolute top-0 inset-x-0 h-[1.5px] overflow-hidden bg-white/10">
                <div className="w-1/2 h-full bg-gradient-to-r from-transparent via-[#3B82F6] to-transparent glance-top-shimmer" />
              </div>

              <div
                onMouseDown={handleDragAiStart}
                className="h-9 px-3 flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing"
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
                    className="h-6 px-2 rounded-full bg-white/15 hover:bg-white/25 text-[11px] font-medium"
                  >
                    중단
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
            </div>
          )}

          {/* (d) 컴팩트 마크다운 결과 오버레이 (+ ErrorOrAborted 부분 응답·플랜 상태·복구 액션) */}
          {aiStage === 'result' && resultContent && (
            <div className="rounded-xl bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] shadow-2xl overflow-hidden backdrop-blur-md">
              <div
                onMouseEnter={() => setResultFocused(true)}
                onMouseDown={handleDragAiStart}
                className="pointer-events-auto h-9 px-3 bg-[var(--bg-sidebar)] border-b border-[var(--ring-subtle)] flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <GripVertical className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" strokeWidth={1.5} />
                  {errorOrAborted && (
                    <AlertCircle
                      className="w-3.5 h-3.5 text-[var(--status-danger)] shrink-0"
                      strokeWidth={1.75}
                    />
                  )}
                  <span className="text-[11.5px] font-semibold truncate">{resultContent.title}</span>
                </div>
                <div
                  onMouseDown={(e) => e.stopPropagation()}
                  className="flex items-center gap-1 shrink-0"
                >
                  <button
                    onClick={() => {
                      navigator.clipboard?.writeText(resultContent.blocks.join('\n\n')).catch(() => {});
                      showToast('결과를 복사했습니다.');
                    }}
                    title="복사"
                    className="w-6 h-6 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  >
                    <Copy className="w-3 h-3" strokeWidth={1.5} />
                  </button>
                  <button
                    onClick={handleResetAiConversation}
                    title="새 대화"
                    className="h-6 px-2 rounded-md text-[11px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  >
                    새 대화
                  </button>
                  <button
                    onClick={handleCloseResultClick}
                    title="닫기"
                    className="w-6 h-6 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  >
                    <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </button>
                </div>
              </div>

              <div
                onMouseDown={() => setResultFocused(true)}
                className={`p-4 max-h-[340px] overflow-y-auto space-y-3 select-text ${
                  isResultReceded ? 'pointer-events-none' : 'pointer-events-auto'
                }`}
              >
                {resultContent.visionSwitched && (
                  <div className="text-[11px] font-medium text-[var(--text-muted)]">
                    화면 분석 모드로 전환됨
                  </div>
                )}

                {/* 이미 출력된 부분 응답 유지 */}
                <div className="space-y-2">
                  {resultContent.blocks.map((line: any, idx: any) => (
                    <p
                      key={idx}
                      style={{ animationDelay: `${idx * 90}ms` }}
                      className="text-[13px] leading-[1.65] text-[var(--text-primary)]/90 glance-soft-stream"
                    >
                      {line}
                    </p>
                  ))}
                </div>

                {/* 플랜 실행 중 중단/오류 시 단계별 진행 상태 유지 */}
                {errorOrAborted && isRunningPlan && (
                  <div className="p-2.5 rounded-lg bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] space-y-1.5 text-[11.5px]">
                    <div className="text-[10.5px] font-semibold text-[var(--text-muted)]">
                      플랜 진행 상태
                    </div>
                    {planSteps
                      .filter((s: any) => s.enabled)
                      .map((step: any, idx: any) => (
                        <div key={step.id} className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-4 h-4 rounded-full flex items-center justify-center text-[9.5px] font-semibold shrink-0 ${
                                step.status === 'done'
                                  ? 'bg-[var(--accent-signal)] text-white'
                                  : step.status === 'stopped'
                                  ? 'bg-[var(--status-danger)] text-white'
                                  : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                              }`}
                            >
                              {step.status === 'done' ? (
                                <Check className="w-2.5 h-2.5" strokeWidth={2} />
                              ) : step.status === 'stopped' ? (
                                <X className="w-2.5 h-2.5" strokeWidth={2} />
                              ) : (
                                idx + 1
                              )}
                            </span>
                            <span
                              className={`truncate ${
                                step.status === 'done'
                                  ? 'line-through text-[var(--text-muted)]'
                                  : step.status === 'stopped'
                                  ? 'font-medium text-[var(--status-danger)]'
                                  : 'text-[var(--text-muted)]'
                              }`}
                            >
                              {step.label}
                            </span>
                          </div>
                          {step.status === 'stopped' && (
                            <span className="font-mono text-[10px] text-[var(--status-danger)] shrink-0">
                              {step.id}
                            </span>
                          )}
                        </div>
                      ))}
                  </div>
                )}

                {/* ErrorOrAborted 복구 배너 (stoppedStepId + 평문 사유 + 원인별 액션 버튼) */}
                {errorOrAborted && (
                  <div className="p-3 rounded-lg bg-[var(--status-danger)]/[0.07] ring-1 ring-inset ring-[var(--status-danger)]/25 space-y-2.5">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-semibold text-[var(--status-danger)]">
                          멈춘 단계: {errorOrAborted.stoppedStepLabel}
                        </span>
                        {errorOrAborted.stoppedStepId && (
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-surface)] text-[var(--text-muted)]">
                            {errorOrAborted.stoppedStepId}
                          </span>
                        )}
                      </div>
                      <p className="text-[12px] leading-relaxed text-[var(--text-primary)]/90">
                        {errorOrAborted.reason}
                      </p>
                    </div>

                    <div className="flex items-center justify-end gap-1.5">
                      {(errorOrAborted.kind === 'transient' || errorOrAborted.kind === 'aborted') && (
                        <button
                          onClick={handleRetryClick}
                          className="h-7 px-3 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[11.5px] font-medium inline-flex items-center gap-1"
                        >
                          <RefreshCw className="w-3 h-3" strokeWidth={1.75} />
                          <span>재시도</span>
                        </button>
                      )}

                      {errorOrAborted.kind === 'auth_401' && (
                        <button
                          onClick={handleOpenSettingsClick}
                          className="h-7 px-3 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[11.5px] font-medium inline-flex items-center gap-1"
                        >
                          <Settings className="w-3 h-3" strokeWidth={1.75} />
                          <span>설정 열기</span>
                        </button>
                      )}

                      {errorOrAborted.kind === 'context_overflow' && (
                        <button
                          onClick={handleResetAiConversation}
                          className="h-7 px-3 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[11.5px] font-medium inline-flex items-center gap-1"
                        >
                          <span>새 대화</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="pt-2 border-t border-[var(--ring-subtle)] flex items-center justify-between text-[10.5px] text-[var(--text-muted)]">
                  <span>바깥 클릭 시 10% 투명 · 뒤쪽 화면 직접 조작</span>
                  <span className="font-mono">후속 질문: Ctrl+K</span>
                </div>
              </div>
            </div>
          )}

          {/* (a) 플로팅 커맨드 바 / 멀티라인 AI 에디터 / (b) 플랜 프리뷰 / 인라인 인터뷰 */}
          {(aiStage === 'command' || aiStage === 'plan' || aiStage === 'interview') && (
            <div
              key={cmdAiMode ? `ai-box-${aiSweepKey}` : 'search-box'}
              className={`relative p-[1.5px] rounded-xl overflow-visible shadow-2xl ${
                cmdAiMode ? 'bg-[var(--accent-signal)]/35' : 'bg-[var(--ring-subtle)]'
              }`}
            >
              {/* 800ms 광학 엣지 스윕 전용 클립 레이어 */}
              {cmdAiMode && (
                <div className="absolute inset-0 rounded-xl overflow-hidden pointer-events-none glance-perimeter-sweep" />
              )}

              <div className="relative rounded-[10.5px] bg-[var(--bg-surface)] overflow-visible">
                {/* API 키 미설정 안내 배너 */}
                {cmdAiMode && !apiConfigured && (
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

                {/* 검색 모드 (1줄) vs AI 모드 (제미나이형 멀티라인 인라인 칩 에디터) */}
                {!cmdAiMode ? (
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
                      <button
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={() => {
                          setCmdAiMode(false);
                          setAiStage('command');
                        }}
                        className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      >
                        검색으로 전환
                      </button>
                    </div>

                    {/* 1줄 시작 자동 확장 멀티라인 인라인 칩 에디터 (min 28px ~ max 180px) */}
                    <div className="relative px-3.5 py-2.5">
                      {!editorHasContent && (
                        <div className="absolute left-3.5 top-2.5 right-3.5 pointer-events-none text-[13.5px] leading-[1.6] text-[var(--text-muted)] truncate">
                          {isProtectedActive
                            ? '일반 대화를 입력하세요 (페이지 정보 0바이트 차단)...'
                            : '@를 입력해 plan 또는 탭을 멘션하세요... (Ctrl+Enter 줄바꿈)'}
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

                      {/* @ 멘션 제미나이형 드롭다운 */}
                      {mentionMenuOpen && mentionItems.length > 0 && (
                        <div
                          onMouseDown={(e) => e.preventDefault()}
                          className="absolute left-3.5 top-full mt-1 z-50 w-72 p-1.5 rounded-xl bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] shadow-2xl space-y-0.5"
                        >
                          {mentionItems.map((m: any, idx: any) => (
                            <button
                              key={m.id}
                              onMouseEnter={() => setMentionSelectedIdx(idx)}
                              onClick={() => insertInlineChip(m.kind, m.label, m.tabId || '')}
                              className={`w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-left transition-colors ${
                                idx === mentionSelectedIdx
                                  ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                                  : 'hover:bg-[var(--bg-subtle)]/60'
                              }`}
                            >
                              <div className="min-w-0 flex items-center gap-2">
                                {m.kind === 'plan' ? (
                                  <ListChecks
                                    className="w-3.5 h-3.5 text-[var(--accent-signal)] shrink-0"
                                    strokeWidth={1.75}
                                  />
                                ) : (
                                  <Globe
                                    className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0"
                                    strokeWidth={1.5}
                                  />
                                )}
                                <div className="min-w-0">
                                  <div
                                    className={`text-[12px] font-medium truncate ${
                                      m.kind === 'plan' ? 'text-[var(--accent-signal)]' : ''
                                    }`}
                                  >
                                    {m.label}
                                  </div>
                                  <div className="text-[10.5px] text-[var(--text-muted)] truncate">
                                    {m.sub}
                                  </div>
                                </div>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* 빈 에디터 시 빠른 데모 칩 */}
                    {aiStage === 'command' && !editorHasContent && (
                      <div className="px-3.5 pb-2.5 flex flex-wrap gap-1.5">
                        <button
                          onClick={handleQuickPlanDemoClick}
                          className="h-6 px-2.5 rounded-full bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] hover:bg-[var(--bg-subtle)] text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                        >
                          플랜 모드: 이메일 입력 및 옵션 선택
                        </button>
                        <button
                          onClick={() => handleSubmitAiPrompt('페이지 핵심 정리해줘')}
                          className="h-6 px-2.5 rounded-full bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] hover:bg-[var(--bg-subtle)] text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                        >
                          인라인 인터뷰: 페이지 핵심 정리
                        </button>
                        <button
                          onClick={() => handleSubmitAiPrompt('수신 주기 옵션 선택해줘')}
                          className="h-6 px-2.5 rounded-full bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] hover:bg-[var(--bg-subtle)] text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                        >
                          커서 선택 승인 데모
                        </button>
                        <button
                          onClick={() => simulateErrorFlow('transient')}
                          className="h-6 px-2.5 rounded-full bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] hover:bg-[var(--bg-subtle)] text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                        >
                          일시 오류 복구
                        </button>
                        <button
                          onClick={() => simulateErrorFlow('auth_401')}
                          className="h-6 px-2.5 rounded-full bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] hover:bg-[var(--bg-subtle)] text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                        >
                          인증 오류 복구
                        </button>
                        <button
                          onClick={() => simulateErrorFlow('context_overflow')}
                          className="h-6 px-2.5 rounded-full bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] hover:bg-[var(--bg-subtle)] text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                        >
                          대화 초과 복구
                        </button>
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
                            title="실행 모드 전환"
                            className="h-7 px-2.5 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--ring-subtle)] text-[11px] font-medium text-[var(--text-primary)]"
                          >
                            {bindings.aiOverlay.isAutonomous ? '자율 실행' : '확인 후 실행'}
                          </button>
                        )}
                        {showProtectedBadge && (
                          <div
                            title={bindings?.aiOverlay?.protectionReason || '보안 보호 모드'}
                            className="inline-flex items-center gap-1.5 pl-2 pr-1 h-7 rounded-full bg-[var(--bg-subtle)] text-[11px]"
                          >
                            <Shield className="w-3 h-3 text-[var(--text-muted)]" strokeWidth={1.5} />
                            <span className="font-medium">
                              {protectedOneTimeAllowed ? '1회 허용됨' : '보안 보호 모드'}
                            </span>
                            {!protectedOneTimeAllowed && (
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
                          disabled={!editorHasContent || !apiConfigured}
                          className="h-7 px-3 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[11.5px] font-medium inline-flex items-center gap-1 disabled:opacity-30"
                        >
                          <span>실행</span>
                          <CornerDownLeft className="w-3 h-3 opacity-75" strokeWidth={1.75} />
                        </button>
                      </div>
                    </div>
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
                {aiStage === 'command' && !cmdAiMode && (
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
            </div>
          )}
        </div>
      )}
    </>
  );
}
