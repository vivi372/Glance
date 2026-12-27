import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { emit, emitTo } from '@tauri-apps/api/event';
import { getCurrentWindow, LogicalSize } from '@tauri-apps/api/window';
import { useShallow } from 'zustand/react/shallow';
import { listenEvent } from '../../../shared/api/tauriClient';
import { launcherApi } from '../../../shared/api/launcherApi';
import { getThemeVars } from '../../../shared/constants/designTokens';
import { logFrontend } from '../../../shared/utils/frontendLogger';
import type { OverlayState } from '../../../shared/types/ipc';
import type { Unit6PublishingBindings } from '../../../shared/types/publishingBindings';
import { aiOverlayApi } from '../api/aiOverlayApi';
import { AiFloatingOverlay } from '../components/AiFloatingOverlay';
import { useAiCommandBar } from '../hooks/useAiCommandBar';
import { useAiLauncher } from '../hooks/useAiLauncher';
import {
  cancelAttachedRegionCapture,
  type LauncherSearchItem,
} from '../helpers/launcherHelpers';
import { useAiOverlayActions } from '../hooks/useAiOverlayActions';
import { useAiOverlaySync } from '../hooks/useAiOverlaySync';
import { useAiPlanAndInterview } from '../hooks/useAiPlanAndInterview';
import { useAiRichEditor } from '../hooks/useAiRichEditor';
import { useAiOverlayStore } from '../store/aiOverlayStore';
import { useAiOverlayLifecycle } from './AiOverlayContainer';

/**
 * 별도 투명 플로팅 `ai_overlay` 창 전용 루트 컴포넌트.
 * 메인 창(`main`)과 독립적으로 실행되며 `ai:overlay_mode_changed` 및 AI 이벤트를 수신해
 * `AiFloatingOverlay`만 투명 배경 위에 렌더링한다.
 */
export function AiOverlayWindowApp() {
  useAiOverlayLifecycle();

  const aiOverlayState = useAiOverlayStore(
    useShallow((s) => ({
      activeTaskId: s.activeTaskId,
      isConfigured: s.isConfigured,
      isAutonomous: s.isAutonomous,
      executionMode: s.executionMode,
      overlayState: s.overlayState,
      protectionReason: s.protectionReason,
      switchedModel: s.switchedModel,
      quoteText: s.quoteText,
      regionCropBase64: s.regionCropBase64,
      interviewReason: s.interviewReason,
      interviewQuestions: s.interviewQuestions,
      planSteps: s.planSteps,
      planStepStatuses: s.planStepStatuses,
      toolSteps: s.toolSteps,
      streamText: s.streamText,
      stoppedStepId: s.stoppedStepId,
      inlineError: s.inlineError,
      isOverlayFocused: s.isOverlayFocused,
      skills: s.skills,
      pendingSkillSave: s.pendingSkillSave,
      pendingOverlayHitl: s.pendingOverlayHitl,
      setOverlayState: s.setOverlayState,
      setOverlayFocused: s.setOverlayFocused,
      hydrateSession: s.hydrateSession,
      setRegionCropBase64: s.setRegionCropBase64,
    })),
  );
  const lastAppliedSizeRef = useRef<{ w: number; h: number } | null>(null);
  const prevWindowStageRef = useRef<string>('closed');
  const shrinkDeferUntilRef = useRef<number>(0);
  const aiCommandBar = useAiCommandBar();
  const aiPlanAndInterview = useAiPlanAndInterview();

  const [tabs, setTabs] = useState<any[]>([]);
  const [readerTabId, setReaderTabId] = useState<string | null>(null);
  const [cmdAiMode, setCmdAiMode] = useState<boolean>(false);
  const [aiSweepKey, setAiSweepKey] = useState<number>(0);
  const [cmdQuery, setCmdQuery] = useState<string>('');
  const [cmdSelectedIdx, setCmdSelectedIdx] = useState<number>(0);
  const [protectedOneTimeAllowed, setProtectedOneTimeAllowed] = useState<boolean>(false);
  const [, setCapturedClip] = useState<any>(null);
  const [interviewPrompt] = useState<string>('');
  const [interviewAnswers, setInterviewAnswers] = useState<Record<string, any>>({});
  const [planPrompt] = useState<string>('');
  const [planSteps, setPlanSteps] = useState<any[]>([]);
  const [isRunningPlan, setIsRunningPlan] = useState<boolean>(false);
  const [statusChecklistOpen, setStatusChecklistOpen] = useState<boolean>(false);
  const [statusStep, setStatusStep] = useState<{ key: number; text: string }>({
    key: 0,
    text: '대기 중...',
  });
  const [resultContent, setResultContent] = useState<any>(null);
  const [errorOrAborted, setErrorOrAborted] = useState<any>(null);
  const [darkMode, setDarkMode] = useState<boolean>(false);

  const stageMap: Record<string, string> = {
    Idle: 'closed',
    Launcher: 'command',
    Protected: 'command',
    Interviewing: 'interview',
    Planning: 'plan',
    Collecting: 'status',
    StatusBar: 'status',
    StreamingOverlay: 'result',
    ErrorOrAborted: 'result',
  };
  const hasApprovalCard = Boolean(
    aiOverlayState.pendingSkillSave || aiOverlayState.pendingOverlayHitl,
  );
  const aiStage = hasApprovalCard
    ? 'status'
    : (stageMap[aiOverlayState.overlayState] ?? 'closed');
  const hasAiReportOrProgress =
    aiStage === 'result' ||
    aiStage === 'status' ||
    aiStage === 'plan' ||
    aiStage === 'interview' ||
    hasApprovalCard ||
    (cmdAiMode && Boolean(resultContent || errorOrAborted));
  const resultFocused = aiStage !== 'closed' ? aiOverlayState.isOverlayFocused : true;

  const setAiStage = useCallback(
    (stage: string) => {
      const reverseMap: Record<string, OverlayState> = {
        closed: 'Idle',
        command: 'Launcher',
        interview: 'Interviewing',
        plan: 'Planning',
        status: 'StatusBar',
        result: 'StreamingOverlay',
      };
      aiOverlayState.setOverlayState(reverseMap[stage] ?? 'Idle');
    },
    [aiOverlayState.setOverlayState],
  );

  const setResultFocused = useCallback(
    (focused: boolean) => {
      aiOverlayState.setOverlayFocused(focused);
      void emitTo('main', 'ai:overlay_focus_sync', { focused }).catch(() => {});
    },
    [aiOverlayState.setOverlayFocused],
  );
  const [pageProtection, setPageProtection] = useState<{
    isSensitive: boolean;
    isBlockedDomain: boolean;
    reason: string | null;
    hasTemporaryOverride: boolean;
  }>({
    isSensitive: false,
    isBlockedDomain: false,
    reason: null,
    hasTemporaryOverride: false,
  });

  const aiContainerRef = useRef<HTMLDivElement | null>(null);
  const timersRef = useRef<any[]>([]);
  const aiStageRef = useRef<string>(aiStage);
  aiStageRef.current = aiStage;
  const overlayStateRef = useRef<OverlayState>(aiOverlayState.overlayState);
  overlayStateRef.current = aiOverlayState.overlayState;
  const hasAiReportOrProgressRef = useRef<boolean>(hasAiReportOrProgress);
  hasAiReportOrProgressRef.current = hasAiReportOrProgress;
  const resultFocusedRef = useRef<boolean>(resultFocused);
  resultFocusedRef.current = resultFocused;
  const startingRegionCaptureRef = useRef<boolean>(false);
  const activeTabIdRef = useRef<string>('');
  const richEditorElRef = useRef<HTMLDivElement | null>(null);
  const syncEditorStateRef = useRef<(() => void) | undefined>(undefined);
  const closeMentionMenuRef = useRef<(() => void) | undefined>(undefined);

  const cancelCaptureOnClose = useCallback(() => {
    cancelAttachedRegionCapture({
      tabId: activeTabIdRef.current || undefined,
      richEditorEl: richEditorElRef.current,
      setCapturedClip,
      syncEditorState: () => syncEditorStateRef.current?.(),
    });
  }, []);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((id) => clearTimeout(id));
    timersRef.current = [];
  }, []);

  const refreshPageProtection = useCallback(async (tabId: string, url: string) => {
    if (!tabId || !url || url === 'about:blank' || url.startsWith('glance://')) {
      setPageProtection({
        isSensitive: false,
        isBlockedDomain: false,
        reason: null,
        hasTemporaryOverride: false,
      });
      setProtectedOneTimeAllowed(false);
      return;
    }
    try {
      const status = await launcherApi.checkPageProtection(tabId, url, {
        suppressAutoFeedback: true,
      });
      setPageProtection({
        isSensitive: status.isSensitive,
        isBlockedDomain: status.isBlockedDomain,
        reason: status.reason ?? null,
        hasTemporaryOverride: status.hasTemporaryOverride,
      });
      setProtectedOneTimeAllowed(status.hasTemporaryOverride);
    } catch {
      // 보안 상태 조회 실패 시 기존 상태 유지
    }
  }, []);

  const refreshActiveTabs = useCallback(async () => {
    try {
      const res = await launcherApi.getTabs({ suppressAutoFeedback: true });
      const mapped = (res.tabs ?? []).map((t) => ({
        id: t.id,
        title: t.title || t.url || '새 탭',
        domain: t.url || 'newtab',
        url: t.url,
        isActive: t.isActive,
      }));
      setTabs(mapped);
      if (res.readerTabId !== undefined) {
        setReaderTabId(res.readerTabId ?? null);
      }
      const current = mapped.find((t) => t.isActive) ?? mapped[0];
      if (current) {
        void refreshPageProtection(current.id, current.url);
      }
    } catch {
      // 오버레이 창 초기화 중 일시적 조회 실패는 무시
    }
  }, [refreshPageProtection]);

  useEffect(() => {
    void refreshActiveTabs();
    void launcherApi
      .getSettings({ suppressAutoFeedback: true })
      .then((res) => {
        const theme = (res as { resolvedTheme?: string } | undefined)?.resolvedTheme;
        if (!cancelled && theme) {
          setDarkMode(theme === 'dark');
        }
      })
      .catch(() => {});
    let unlistenMode: (() => void) | undefined;
    let unlistenOpenAi: (() => void) | undefined;
    let unlistenTheme: (() => void) | undefined;
    let unlistenTab: (() => void) | undefined;
    let unlistenReader: (() => void) | undefined;
    let unlistenSelectionAsked: (() => void) | undefined;
    let unlistenRegionCaptured: (() => void) | undefined;
    let unlistenShortcutForwarded: (() => void) | undefined;
    let unlistenCloseOverlay: (() => void) | undefined;
    let cancelled = false;

    void listenEvent<{ mode?: string }>('ai:overlay_mode_changed', (payload) => {
      if (cancelled) return;
      logFrontend('INFO', 'lifecycle::ai_overlay', `event=ai:overlay_mode_changed mode=${payload?.mode ?? ''}`);
      void refreshActiveTabs();
      if (payload?.mode === 'command_bar') {
        if (
          aiStageRef.current === 'status' ||
          aiStageRef.current === 'plan' ||
          aiStageRef.current === 'interview' ||
          aiStageRef.current === 'result' ||
          (aiStageRef.current === 'command' && !resultFocusedRef.current) ||
          overlayStateRef.current === 'Protected' ||
          overlayStateRef.current === 'ErrorOrAborted' ||
          overlayStateRef.current === 'StreamingOverlay'
        ) {
          aiOverlayState.setOverlayFocused(true);
          return;
        }
        void refreshActiveTabs();
        void aiOverlayApi
          .getActiveSession({ suppressAutoFeedback: true })
          .then((res) => {
            if (!cancelled && res) {
              aiOverlayState.hydrateSession(res.session, res.isConfigured, res.isAutonomous);
            }
          })
          .catch(() => {});
        aiOverlayState.setOverlayFocused(true);
        aiOverlayState.setOverlayState('Launcher');
        const storeState = useAiOverlayStore.getState();
        if (!storeState.regionCropBase64 && !storeState.quoteText) {
          setCmdAiMode(false);
          setAiSweepKey((k) => k + 1);
        }
        setCmdQuery('');
      } else if (payload?.mode === 'hidden') {
        closeMentionMenuRef.current?.();
        if (!startingRegionCaptureRef.current) {
          cancelCaptureOnClose();
        }
        startingRegionCaptureRef.current = false;
        aiOverlayState.setOverlayFocused(true);
        aiOverlayState.setOverlayState('Idle');
      }
    }).then((fn) => {
      if (cancelled) fn();
      else unlistenMode = fn;
    });

    void listenEvent('ai:open_ai_mode', () => {
      if (!cancelled) {
        setCmdAiMode(true);
      }
    }).then((fn) => {
      if (cancelled) fn();
      else unlistenOpenAi = fn;
    });

    void listenEvent<{ resolvedTheme?: string }>('settings:resolved_theme_changed', (payload) => {
      if (!cancelled && payload?.resolvedTheme) {
        setDarkMode(payload.resolvedTheme === 'dark');
      }
    }).then((fn) => {
      if (cancelled) fn();
      else unlistenTheme = fn;
    });

    void listenEvent('browser:tab_state_changed', () => {
      if (!cancelled) void refreshActiveTabs();
    }).then((fn) => {
      if (cancelled) fn();
      else unlistenTab = fn;
    });

    void listenEvent<{ readerTabId?: string | null }>('browser:reader_state_changed', (payload) => {
      if (!cancelled) {
        setReaderTabId(payload?.readerTabId ?? null);
      }
    }).then((fn) => {
      if (cancelled) fn();
      else unlistenReader = fn;
    });

    void listenEvent('browser:selection_asked', () => {
      if (!cancelled) {
        setCmdAiMode(true);
        aiOverlayState.setOverlayFocused(true);
        void aiOverlayApi
          .setOverlayWindow({ mode: 'command_bar', opacity: 0.85 }, { suppressAutoFeedback: true })
          .catch(() => {});
      }
    }).then((fn) => {
      if (cancelled) fn();
      else unlistenSelectionAsked = fn;
    });

    void listenEvent('browser:region_captured', () => {
      if (!cancelled) {
        startingRegionCaptureRef.current = false;
        setCmdAiMode(true);
        void aiOverlayApi
          .setOverlayWindow({ mode: 'command_bar', opacity: 0.85 }, { suppressAutoFeedback: true })
          .catch(() => {});
      }
    }).then((fn) => {
      if (cancelled) fn();
      else unlistenRegionCaptured = fn;
    });

    const closeOverlayFromExternal = () => {
      if (cancelled || aiStageRef.current === 'closed' || aiStageRef.current === 'status') return;
      closeMentionMenuRef.current?.();
      cancelCaptureOnClose();
      aiOverlayState.setOverlayFocused(true);
      aiOverlayState.setOverlayState('Idle');
      void aiOverlayApi
        .setOverlayWindow({ mode: 'hidden', opacity: 0 }, { suppressAutoFeedback: true })
        .catch(() => {});
    };

    void listenEvent<{ key?: string; ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean }>(
      'browser:shortcut_forwarded',
      (payload) => {
        if (
          payload?.key === 'Escape' &&
          !payload?.ctrlKey &&
          !payload?.shiftKey &&
          !payload?.altKey
        ) {
          closeOverlayFromExternal();
        }
      },
    ).then((fn) => {
      if (cancelled) fn();
      else unlistenShortcutForwarded = fn;
    });

    void listenEvent('ai:close_overlay', () => {
      closeOverlayFromExternal();
    }).then((fn) => {
      if (cancelled) fn();
      else unlistenCloseOverlay = fn;
    });

    return () => {
      cancelled = true;
      unlistenMode?.();
      unlistenOpenAi?.();
      unlistenTheme?.();
      unlistenTab?.();
      unlistenReader?.();
      unlistenSelectionAsked?.();
      unlistenRegionCaptured?.();
      unlistenShortcutForwarded?.();
      unlistenCloseOverlay?.();
    };
  }, [refreshActiveTabs]);

  useEffect(() => {
    document.title = 'Glance Overlay';
    const onKeyDown = (e: KeyboardEvent) => {
      const isCtrlK =
        (e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'k' || e.code === 'KeyK');
      if (isCtrlK && !resultFocusedRef.current) {
        e.preventDefault();
        e.stopPropagation();
        aiOverlayState.setOverlayFocused(true);
        window.focus();
        return;
      }
      if (e.key === 'Escape' || isCtrlK) {
        e.preventDefault();
        e.stopPropagation();
        closeMentionMenuRef.current?.();
        cancelCaptureOnClose();
        aiOverlayState.setOverlayFocused(true);
        aiOverlayState.setOverlayState('Idle');
        void aiOverlayApi
          .setOverlayWindow({ mode: 'hidden', opacity: 0 }, { suppressAutoFeedback: true })
          .catch(() => {});
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [aiOverlayState]);

  useEffect(() => {
    if (aiStage === 'closed') return;
    const applyFocus = () => {
      window.focus();
      const inputEl = aiContainerRef.current?.querySelector(
        'input, [contenteditable="true"]',
      ) as HTMLElement | null;
      inputEl?.focus();
    };
    const raf = requestAnimationFrame(applyFocus);
    const t1 = window.setTimeout(applyFocus, 40);
    const t2 = window.setTimeout(applyFocus, 110);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [aiStage, cmdAiMode]);

  const handleDragAiStart = useCallback((e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, textarea, select, [contenteditable="true"]')) {
      return;
    }
    void getCurrentWindow().startDragging().catch(() => {});
  }, []);

  useEffect(() => {
    const onWindowBlur = () => {
      closeMentionMenuRef.current?.();
    };
    window.addEventListener('blur', onWindowBlur);
    return () => window.removeEventListener('blur', onWindowBlur);
  }, []);

  useEffect(() => {
    if (aiStage === 'closed') return;
    let cancelled = false;
    let unlistenDismiss: (() => void) | undefined;
    void listenEvent<{ source?: string }>('ui:dismiss_ephemeral', (payload) => {
      if (cancelled || payload?.source === 'ai_overlay') return;
      closeMentionMenuRef.current?.();
      if (aiStageRef.current !== 'closed') {
        aiOverlayState.setOverlayFocused(false);
      }
    }).then((fn) => {
      if (cancelled) fn();
      else unlistenDismiss = fn;
    });
    return () => {
      cancelled = true;
      unlistenDismiss?.();
    };
  }, [aiStage, aiOverlayState]);

  const activeTab = useMemo(() => {
    const base = tabs.find((t) => t.isActive) ?? tabs[0] ?? { id: '', title: '새 탭', url: 'about:blank', domain: '' };
    return {
      ...base,
      isProtected: pageProtection.isSensitive || pageProtection.isBlockedDomain,
      isBlockedDomain: pageProtection.isBlockedDomain,
    };
  }, [tabs, pageProtection.isSensitive, pageProtection.isBlockedDomain]);
  const activeTabId = activeTab.id;
  activeTabIdRef.current = activeTabId;

  useEffect(() => {
    void refreshPageProtection(activeTab.id, activeTab.url);
  }, [activeTab.id, activeTab.url, refreshPageProtection]);

  const launcher = useAiLauncher({
    aiStage,
    cmdAiMode,
    cmdQuery,
    tabs,
    activeTab,
    activeTabId,
    readerTabId,
    setAiStage,
    setReaderTabId,
    refreshActiveTabs,
  });

  const handleStartRegionCapture = useCallback(() => {
    startingRegionCaptureRef.current = true;
    window.setTimeout(() => {
      startingRegionCaptureRef.current = false;
    }, 600);
    aiOverlayState.setOverlayFocused(true);
    aiOverlayState.setOverlayState('Idle');
    void aiOverlayApi
      .setOverlayWindow({ mode: 'hidden', opacity: 0 }, { suppressAutoFeedback: true })
      .catch(() => {});
    void launcherApi
      .startRegionCapture(activeTabId || undefined, { suppressAutoFeedback: true })
      .catch(() => {});
  }, [activeTabId, aiOverlayState]);

  const bindings: Unit6PublishingBindings = useMemo(
    () => ({
      isTauri: true,
      aiOverlay: {
        activeTaskId: aiOverlayState.activeTaskId,
        isConfigured: aiOverlayState.isConfigured,
        isAutonomous: aiOverlayState.isAutonomous,
        executionMode: aiOverlayState.executionMode,
        overlayState: aiOverlayState.overlayState,
        protectionReason: pageProtection.reason || aiOverlayState.protectionReason,
        switchedModel: aiOverlayState.switchedModel,
        quoteText: aiOverlayState.quoteText,
        regionCropBase64: aiOverlayState.regionCropBase64,
        interviewReason: aiOverlayState.interviewReason,
        interviewQuestions: aiOverlayState.interviewQuestions,
        planSteps: aiOverlayState.planSteps,
        planStepStatuses: aiOverlayState.planStepStatuses,
        toolSteps: aiOverlayState.toolSteps,
        streamText: aiOverlayState.streamText,
        stoppedStepId: aiOverlayState.stoppedStepId,
        inlineError: aiOverlayState.inlineError,
        isOverlayFocused: aiOverlayState.isOverlayFocused,
        skills: aiOverlayState.skills,
        pendingSkillSave: aiOverlayState.pendingSkillSave,
        pendingOverlayHitl: aiOverlayState.pendingOverlayHitl,
        onSendMessage: (args) => void aiCommandBar.sendMessage(args),
        onResolveSkillSave: (approved: boolean) => void aiCommandBar.resolveSkillSave(approved),
        onResolveOverlayHitl: (
          decision: 'approve' | 'reject',
          autoApproveReversible?: boolean,
          rejectReason?: string,
        ) => {
          const hitl = useAiOverlayStore.getState().pendingOverlayHitl;
          if (!hitl) return;
          void aiOverlayApi
            .resolveHitl(
              {
                taskId: hitl.taskId,
                actionId: hitl.actionId,
                decision,
                autoApproveReversible,
                rejectReason,
              },
              { suppressAutoFeedback: true },
            )
            .finally(() => {
              useAiOverlayStore.getState().clearOverlayHitl();
            });
        },
        onSubmitInterview: (answers) => void aiPlanAndInterview.submitInterview(answers),
        onResolvePlan: (action, selectedStepIds, revisionPrompt) => {
          if (action === 'execute') {
            void aiPlanAndInterview.executePlan(selectedStepIds ?? []);
          } else if (action === 'revise') {
            void aiPlanAndInterview.revisePlan(revisionPrompt ?? '');
          } else {
            void aiPlanAndInterview.cancelPlan();
          }
        },
        onAbortTask: () => void aiCommandBar.abortTask(),
        onResetSession: () => void aiCommandBar.resetSession(),
        onGrantSensitiveOverride: (tabId) => {
          void aiCommandBar.grantSensitiveOverride(tabId).then(() => {
            void refreshPageProtection(tabId, activeTab.url);
          });
        },
        onSetAutonomousMode: (enabled) => void aiCommandBar.setAutonomousMode(enabled),
        onSetExecutionMode: (mode: Parameters<typeof aiCommandBar.setExecutionMode>[0]) =>
          void aiCommandBar.setExecutionMode(mode),
        onRetryLastMessage: () => void aiCommandBar.retryLastMessage(),
        onOpenSettings: () => void launcher.openInternalTab('settings'),
        onSetOverlayState: (state) => {
          if (state === 'Idle') {
            cancelCaptureOnClose();
          }
          aiOverlayState.setOverlayState(state);
          if (state === 'Idle') {
            void aiOverlayApi
              .setOverlayWindow({ mode: 'hidden', opacity: 0 }, { suppressAutoFeedback: true })
              .catch(() => {});
          }
        },
        onSetOverlayFocused: (focused) => aiOverlayState.setOverlayFocused(focused),
      },
    }),
    [
      aiOverlayState,
      aiCommandBar,
      aiPlanAndInterview,
      launcher.openInternalTab,
      pageProtection.reason,
      refreshPageProtection,
      activeTab.url,
    ],
  );

  const richEditor = useAiRichEditor({
    aiStage,
    cmdAiMode,
    tabs,
    skills: aiOverlayState.skills,
    setCmdAiMode,
    setAiSweepKey,
    onClearCapturedClip: () => {
      setCapturedClip(null);
      if (useAiOverlayStore.getState().regionCropBase64) {
        aiOverlayState.setRegionCropBase64(null);
        void launcherApi
          .clearCapturedRegionHighlight(activeTabId || undefined, { suppressAutoFeedback: true })
          .catch(() => {});
      }
    },
  });
  richEditorElRef.current = richEditor.richEditorRef.current;
  syncEditorStateRef.current = richEditor.syncEditorState;
  closeMentionMenuRef.current = richEditor.closeMentionMenu;

  useAiOverlaySync({
    bindings,
    insertInlineChip: richEditor.insertInlineChip,
    setApiConfigured: () => {},
    setCmdAiMode,
    setProtectedOneTimeAllowed,
    setInterviewAnswers,
    setResultContent,
    setErrorOrAborted,
    setIsRunningPlan,
    setPlanSteps,
    setCapturedClip,
    setStatusStep,
  });

  const aiActions = useAiOverlayActions({
    bindings,
    activeTabId,
    apiConfigured: aiOverlayState.isConfigured,
    aiStage,
    inlineApproval: null,
    isRunningPlan,
    statusStep,
    clearTimers,
    parseRichEditor: richEditor.parseRichEditor,
    clearRichEditor: richEditor.clearRichEditor,
    activateAiMode: richEditor.activateAiMode,
    showToast: () => {},
    setAiStage,
    setAiCursor: () => {},
    setInlineApproval: () => {},
    setResultContent,
    setErrorOrAborted,
    setCapturedClip,
    setIsRunningPlan,
    setStatusChecklistOpen,
    setPlanSteps,
    setResultFocused,
  });

  useEffect(() => {
    const prevStage = prevWindowStageRef.current;
    prevWindowStageRef.current = aiStage;
    const wasExpanded =
      prevStage === 'command' ||
      prevStage === 'result' ||
      prevStage === 'plan' ||
      prevStage === 'interview';
    if (wasExpanded && aiStage === 'status') {
      // 커맨드바 -> status_bar 수축 애니메이션(440ms) 동안 OS 창이 먼저 줄어들어 잘리지 않도록 축소 방향만 490ms 유예한다.
      shrinkDeferUntilRef.current = performance.now() + 490;
    } else if (aiStage !== 'status') {
      shrinkDeferUntilRef.current = 0;
    }

    const el = aiContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined' || aiStage === 'closed') {
      // 창이 숨겨질 때 직전 크기 캐시를 초기화해 재오픈 시 크기 동기화가 누락되지 않도록 보장한다.
      lastAppliedSizeRef.current = null;
      return;
    }
    let disposed = false;
    let sizeSeq = 0;
    let pendingRafId: number | null = null;
    const applyMeasuredSize = () => {
      if (disposed) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const targetW = Math.ceil(rect.width + 112);
      const maxScreenH = Math.max(window.screen?.availHeight ?? 900, 720);
      const targetH = Math.min(Math.ceil(rect.height + 112), maxScreenH);
      const prev = lastAppliedSizeRef.current;
      if (prev && prev.w === targetW && prev.h === targetH) return;
      const isShrinkingOnly = Boolean(
        prev &&
          (targetW < prev.w || targetH < prev.h) &&
          targetW <= prev.w &&
          targetH <= prev.h,
      );
      if (isShrinkingOnly && performance.now() < shrinkDeferUntilRef.current) {
        return;
      }
      lastAppliedSizeRef.current = { w: targetW, h: targetH };
      const seq = ++sizeSeq;
      void getCurrentWindow()
        .setSize(new LogicalSize(targetW, targetH))
        .then(() => {
          if (!disposed && seq === sizeSeq) {
            const latestRect = el.getBoundingClientRect();
            const latestW = Math.ceil(latestRect.width + 112);
            const latestH = Math.min(Math.ceil(latestRect.height + 112), maxScreenH);
            if (latestH > targetH || latestW !== targetW) {
              lastAppliedSizeRef.current = { w: latestW, h: latestH };
              void getCurrentWindow()
                .setSize(new LogicalSize(latestW, latestH))
                .catch(() => {});
            }
          }
        })
        .catch(() => {});
    };
    const scheduleSyncSize = () => {
      if (disposed || pendingRafId !== null) return;
      pendingRafId = requestAnimationFrame(() => {
        pendingRafId = null;
        applyMeasuredSize();
      });
    };
    applyMeasuredSize();
    const t1 = window.setTimeout(scheduleSyncSize, 80);
    const t2 = window.setTimeout(scheduleSyncSize, 220);
    const t3 = window.setTimeout(scheduleSyncSize, 495);
    const observer = new ResizeObserver(scheduleSyncSize);
    observer.observe(el);
    return () => {
      disposed = true;
      if (pendingRafId !== null) {
        cancelAnimationFrame(pendingRafId);
        pendingRafId = null;
      }
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      observer.disconnect();
    };
  }, [
    aiStage,
    aiOverlayState.overlayState,
    aiOverlayState.pendingOverlayHitl,
    aiOverlayState.pendingSkillSave,
    cmdAiMode,
    resultContent,
    errorOrAborted,
    protectedOneTimeAllowed,
  ]);

  const themeVars = getThemeVars(darkMode);
  const allInterviewAnswered = Boolean(
    interviewAnswers.format && interviewAnswers.depth && interviewAnswers.tone,
  );

  return (
    <div
      data-theme={darkMode ? 'dark' : 'light'}
      style={{ ...themeVars, background: 'transparent' }}
      onPointerDown={() => {
        void emit('ui:dismiss_ephemeral', { source: 'ai_overlay' }).catch(() => {});
      }}
      className={`h-screen w-screen overflow-hidden bg-transparent text-[var(--text-primary)] select-none ${
        darkMode ? 'dark' : ''
      }`}
    >
      <AiFloatingOverlay
        activeTabId={activeTabId}
        bindings={bindings}
        allInterviewAnswered={allInterviewAnswered}
        setInterviewAnswers={setInterviewAnswers}
        activateAiMode={richEditor.activateAiMode}
        activeTab={activeTab}
        aiContainerRef={aiContainerRef}
        aiContainerWidth={560}
        aiPos={null}
        aiPositionStyle={{ top: 56, left: '50%' }}
        aiStage={aiStage}
        aiSweepKey={aiSweepKey}
        apiConfigured={aiOverlayState.isConfigured}
        clearRichEditor={richEditor.clearRichEditor}
        cmdAiMode={cmdAiMode}
        cmdInputRef={richEditor.cmdInputRef}
        cmdQuery={cmdQuery}
        cmdSelectedIdx={cmdSelectedIdx}
        commandSearchItems={launcher.commandSearchItems}
        editorHasContent={richEditor.editorHasContent}
        errorOrAborted={errorOrAborted}
        focusedPane="left"
        handleAbortAi={aiActions.handleAbortAi}
        handleDragAiStart={handleDragAiStart}
        handleExecuteCommandItem={(item: LauncherSearchItem) => void launcher.executeCommandItem(item)}
        handleResetAiConversation={aiActions.handleResetAiConversation}
        handleRichEditorInput={richEditor.handleRichEditorInput}
        handleSubmitAiPrompt={aiActions.handleSubmitAiPrompt}
        insertInlineChip={richEditor.insertInlineChip}
        interviewAnswers={interviewAnswers}
        interviewPrompt={interviewPrompt}
        isDraggingAi={false}
        isProtectedActive={
          pageProtection.isBlockedDomain ||
          ((pageProtection.isSensitive || aiOverlayState.overlayState === 'Protected') &&
            !protectedOneTimeAllowed)
        }
        isResultReceded={!resultFocused}
        isRunningPlan={isRunningPlan}
        lastRunRef={aiActions.lastRunRef}
        mentionItems={richEditor.mentionItems}
        mentionMenuOpen={richEditor.mentionMenuOpen}
        mentionSelectedIdx={richEditor.mentionSelectedIdx}
        openInternalTab={(kind: 'settings' | 'downloads') => void launcher.openInternalTab(kind)}
        planPrompt={planPrompt}
        planSteps={planSteps}
        primaryProvider=""
        protectedOneTimeAllowed={protectedOneTimeAllowed}
        resultContent={resultContent}
        richEditorRef={richEditor.richEditorRef}
        setAiStage={setAiStage}
        setCapturePane={handleStartRegionCapture}
        setCmdAiMode={setCmdAiMode}
        setCmdQuery={setCmdQuery}
        setCmdSelectedIdx={setCmdSelectedIdx}
        setErrorOrAborted={setErrorOrAborted}
        setMentionFilter={richEditor.setMentionFilter}
        setMentionMenuOpen={richEditor.setMentionMenuOpen}
        setMentionSelectedIdx={richEditor.setMentionSelectedIdx}
        setPlanSteps={setPlanSteps}
        setProtectedOneTimeAllowed={setProtectedOneTimeAllowed}
        setResultFocused={setResultFocused}
        setStatusChecklistOpen={setStatusChecklistOpen}
        showToast={() => {}}
        splitTabId={null}
        statusChecklistOpen={statusChecklistOpen}
        statusStep={statusStep}
        syncEditorState={richEditor.syncEditorState}
      />
    </div>
  );
}
