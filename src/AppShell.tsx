import { useCallback, useEffect, useRef, useState } from 'react';
import { emit, emitTo, listen } from '@tauri-apps/api/event';
import { useFeedbackStore } from './shared/api/feedbackStore';
import { isTauriRuntime } from './shared/utils/runtime';
import type { Unit6PublishingBindings } from './shared/types/publishingBindings';
import { ToastBanner } from './shared/components/ToastBanner';
import { useGlobalShellShortcuts } from './shared/hooks/useGlobalShellShortcuts';
import { TabSwitcherOverlay } from './features/browser/components/TabSwitcherOverlay';
import { MiniPopupPreviewOverlay } from './features/browser/components/MiniPopupPreviewOverlay';
import { browserApi } from './features/browser/api/browserApi';
import { FloatingDock } from './features/browser/components/FloatingDock';
import { AdaptiveAppHeader } from './features/browser/components/AdaptiveAppHeader';
import { useBrowserShellSync } from './features/browser/hooks/useBrowserShellSync';
import { useBrowserShellActions } from './features/browser/hooks/useBrowserShellActions';
import { useBrowserPaneInteractions } from './features/browser/hooks/useBrowserPaneInteractions';
import { useTabSwitcherActions } from './features/browser/hooks/useTabSwitcherActions';
import { useBrowserStore } from './features/browser/store/browserStore';
import { AiFloatingOverlay } from './features/ai_overlay/components/AiFloatingOverlay';
import { useAiRichEditor } from './features/ai_overlay/hooks/useAiRichEditor';
import { useAiOverlaySync } from './features/ai_overlay/hooks/useAiOverlaySync';
import { useAiOverlayActions } from './features/ai_overlay/hooks/useAiOverlayActions';
import { HitlInlineOverlay } from './features/hitl/components/HitlInlineOverlay';
import { useHitlSync } from './features/hitl/hooks/useHitlSync';
import { useAppShellState } from './hooks/useAppShellState';
import { useAppShellSlots } from './hooks/useAppShellSlots';
import { useShellCommandSearch } from './hooks/useShellCommandSearch';

/**
 * Glance 최상위 UI 조립 Shell (`browser`, `downloads`, `settings`, `ai_overlay`, `hitl` 통합).
 */
export function AppShell({ bindings }: { bindings?: Unit6PublishingBindings } = {}) {
  const st = useAppShellState(bindings);
  const [splitPickerTargetPane, setSplitPickerTargetPane] = useState<'left' | 'right' | null>(null);

  const handleClearCapturedClip = () => st.setCapturedClip((prev: any) => (prev ? null : prev));

  const richEditor = useAiRichEditor({
    aiStage: st.aiStage,
    cmdAiMode: st.cmdAiMode,
    tabs: st.tabs,
    setCmdAiMode: st.setCmdAiMode,
    setAiSweepKey: st.setAiSweepKey,
    onClearCapturedClip: handleClearCapturedClip,
  });

  useAiOverlaySync({
    bindings,
    resultFocused: st.resultFocused,
    insertInlineChip: richEditor.insertInlineChip,
    setApiConfigured: st.setApiConfigured,
    setAiStage: st.setAiStage,
    setCmdAiMode: st.setCmdAiMode,
    setProtectedOneTimeAllowed: st.setProtectedOneTimeAllowed,
    setInterviewAnswers: st.setInterviewAnswers,
    setResultContent: st.setResultContent,
    setErrorOrAborted: st.setErrorOrAborted,
    setIsRunningPlan: st.setIsRunningPlan,
    setPlanSteps: st.setPlanSteps,
    setCapturedClip: st.setCapturedClip,
    setStatusStep: st.setStatusStep,
  });

  useHitlSync({
    isTauri: bindings?.isTauri,
    hitl: bindings?.hitl,
    setAiCursor: st.setAiCursor,
    setInlineApproval: st.setInlineApproval,
  });

  const { autocompleteData } = useBrowserShellSync({
    bindings,
    mainStageRef: st.mainStageRef,
    activeTab: st.activeTab,
    activeTabId: st.activeTabId,
    tabs: st.tabs,
    dockExpanded: st.dockExpanded,
    addressDraft: st.addressDraft,
    tabSwitcherOpen: st.tabSwitcherOpen,
    miniPreview: st.miniPreview,
    readerTabId: st.readerTabId,
    dockMoreOpen: st.dockMoreOpen,
    contextMenu: st.contextMenu,
    setDarkMode: st.setDarkMode,
    setDockAutoHide: st.setDockAutoHide,
    setPinned: st.setPinned,
    setDistractionFreeEnabled: st.setDistractionFreeEnabled,
    setDownloads: st.setDownloads,
    setGroups: st.setGroups,
    setTabs: st.setTabs,
    setLeftTabId: st.setLeftTabId,
    setSplitTabId: st.setSplitTabId,
    setFocusedPane: st.setFocusedPane,
    setSplitRatio: st.setSplitRatio,
    setMiniPreview: st.setMiniPreview,
    setReaderTabId: st.setReaderTabId,
    setPrimaryProvider: st.setPrimaryProvider,
    setApiConfigured: st.setApiConfigured,
    setTabThumbnails: st.setTabThumbnails,
    setBoosts: st.setBoosts,
  });

  const browserActions = useBrowserShellActions({
    bindings,
    tabs: st.tabs,
    closedTabs: st.closedTabs,
    leftTabId: st.leftTabId,
    splitTabId: st.splitTabId,
    focusedPane: st.focusedPane,
    activeTab: st.activeTab,
    activeTabId: st.activeTabId,
    splitRatio: st.splitRatio,
    readerTabId: st.readerTabId,
    addressInputRef: st.addressInputRef,
    timersRef: st.timersRef,
    revealDockNow: st.revealDockNow,
    showToast: st.showToast,
    setTabs: st.setTabs,
    setClosedTabs: st.setClosedTabs,
    setLeftTabId: st.setLeftTabId,
    setSplitTabId: st.setSplitTabId,
    setFocusedPane: st.setFocusedPane,
    setReaderTabId: st.setReaderTabId,
    setIsLoadingPage: st.setIsLoadingPage,
    setDockMoreOpen: st.setDockMoreOpen,
    setContextMenu: st.setContextMenu,
    setTabSwitcherOpen: st.setTabSwitcherOpen,
    setDockExpanded: st.setDockExpanded,
    setAddressDraft: st.setAddressDraft,
    setDownloads: st.setDownloads,
  });

  const paneInteractions = useBrowserPaneInteractions({
    bindings,
    splitTabId: st.splitTabId,
    splitRatio: st.splitRatio,
    isSplitResizing: st.isSplitResizing,
    capturePane: st.capturePane,
    mainStageRef: st.mainStageRef,
    leftPaneRef: st.leftPaneRef,
    rightPaneRef: st.rightPaneRef,
    activateAiMode: richEditor.activateAiMode,
    insertInlineChip: richEditor.insertInlineChip,
    setFocusedPane: st.setFocusedPane,
    setSplitRatio: st.setSplitRatio,
    setIsSplitResizing: st.setIsSplitResizing,
    setContextMenu: st.setContextMenu,
    setSelectionPopup: st.setSelectionPopup,
    setCapturePane: st.setCapturePane,
    setCaptureRect: st.setCaptureRect,
    setCapturedClip: st.setCapturedClip,
    setAiStage: st.setAiStage,
    setSplitBubblePos: st.setSplitBubblePos,
    setDraggingBubblePane: st.setDraggingBubblePane,
  });

  const aiDemo = useAiOverlayActions({
    bindings,
    activeTabId: st.activeTabId,
    apiConfigured: st.apiConfigured,
    aiStage: st.aiStage,
    inlineApproval: st.inlineApproval,
    isRunningPlan: st.isRunningPlan,
    statusStep: st.statusStep,
    clearTimers: st.clearTimers,
    parseRichEditor: richEditor.parseRichEditor,
    clearRichEditor: richEditor.clearRichEditor,
    activateAiMode: richEditor.activateAiMode,
    showToast: st.showToast,
    setAiStage: st.setAiStage,
    setAiCursor: st.setAiCursor,
    setInlineApproval: st.setInlineApproval,
    setResultContent: st.setResultContent,
    setErrorOrAborted: st.setErrorOrAborted,
    setCapturedClip: st.setCapturedClip,
    setIsRunningPlan: st.setIsRunningPlan,
    setStatusChecklistOpen: st.setStatusChecklistOpen,
    setPlanSteps: st.setPlanSteps,
    setResultFocused: st.setResultFocused,
  });

  const { commandSearchItems, handleExecuteCommandItem, handleDragAiStart } = useShellCommandSearch({
    bindings,
    cmdAiMode: st.cmdAiMode,
    cmdQuery: st.cmdQuery,
    tabs: st.tabs,
    activeTab: st.activeTab,
    activeTabId: st.activeTabId,
    readerTabId: st.readerTabId,
    distractionExceptions: st.distractionExceptions,
    aiContainerRef: st.aiContainerRef,
    setCmdSelectedIdx: st.setCmdSelectedIdx,
    setAiStage: st.setAiStage,
    setReaderTabId: st.setReaderTabId,
    setDistractionExceptions: st.setDistractionExceptions,
    setIsDraggingAi: st.setIsDraggingAi,
    setAiPos: st.setAiPos,
    assignActivePaneTab: browserActions.assignActivePaneTab,
    navigateToUrl: browserActions.navigateToUrl,
    handleToggleTranslate: browserActions.handleToggleTranslate,
    handleToggleSplitMode: () => browserActions.handleToggleSplitMode(),
    openInternalTab: browserActions.openInternalTab,
    showToast: st.showToast,
  });

  const switcherActions = useTabSwitcherActions({
    bindings,
    groups: st.groups,
    assignActivePaneTab: browserActions.assignActivePaneTab,
    setTabSwitcherOpen: st.setTabSwitcherOpen,
    setSwitcherViaCtrlTab: st.setSwitcherViaCtrlTab,
    setTabs: st.setTabs,
    setGroups: st.setGroups,
  });

  useGlobalShellShortcuts({
    bindings,
    activeTab: st.activeTab,
    activeTabId: st.activeTabId,
    tabSwitcherOpen: st.tabSwitcherOpen,
    miniPreview: st.miniPreview,
    findBarOpen: st.findBarOpen,
    inlineApproval: st.inlineApproval,
    mentionMenuOpen: richEditor.mentionMenuOpen,
    aiStage: st.aiStage,
    readerTabId: st.readerTabId,
    capturePane: st.capturePane,
    contextMenu: st.contextMenu,
    dockExpanded: st.dockExpanded,
    dockMoreOpen: st.dockMoreOpen,
    addressInputRef: st.addressInputRef,
    setMiniPreview: st.setMiniPreview,
    setFindBarOpen: st.setFindBarOpen,
    setMentionMenuOpen: richEditor.setMentionMenuOpen,
    setAiStage: st.setAiStage,
    setCmdAiMode: st.setCmdAiMode,
    setCmdQuery: st.setCmdQuery,
    setReaderTabId: st.setReaderTabId,
    setCapturePane: st.setCapturePane,
    setCaptureRect: st.setCaptureRect,
    setContextMenu: st.setContextMenu,
    setDockExpanded: st.setDockExpanded,
    setDockMoreOpen: st.setDockMoreOpen,
    setSwitcherViaCtrlTab: st.setSwitcherViaCtrlTab,
    setTabSwitcherOpen: st.setTabSwitcherOpen,
    revealDockNow: st.revealDockNow,
    handleAbortAi: aiDemo.handleAbortAi,
    handleCloseTab: browserActions.handleCloseTab,
    handleReopenClosedTab: browserActions.handleReopenClosedTab,
    handleNewTab: browserActions.handleNewTab,
    openInternalTab: browserActions.openInternalTab,
    handleRefresh: browserActions.handleRefresh,
    handleToggleSplitMode: browserActions.handleToggleSplitMode,
    onRequestDockFocus: (kind: 'address' | 'find') => {
      if (dockReadyRef.current) {
        void emit(
          kind === 'address' ? 'browser:dock_focus_address' : 'browser:dock_focus_find',
          {},
        ).catch(() => {});
      } else {
        pendingDockFocusRef.current = kind;
      }
    },
  });

  const handleOpenSplitPicker = useCallback(
    (pane: 'left' | 'right') => {
      setSplitPickerTargetPane(pane);
      st.setSwitcherViaCtrlTab(false);
      st.setTabSwitcherOpen(true);
    },
    [st],
  );

  const handleSelectSwitcherTab = useCallback(
    (id: string) => {
      if (splitPickerTargetPane === 'left') {
        st.setLeftTabId(id);
        const keepRight = st.splitTabId;
        setSplitPickerTargetPane(null);
        st.setTabSwitcherOpen(false);
        if (keepRight) {
          void (async () => {
            await bindings?.onActivateTab?.(id);
            await bindings?.onToggleSplitView?.(true, keepRight, st.splitRatio / 100, 'left');
          })();
        }
        return;
      }
      if (splitPickerTargetPane === 'right') {
        st.setSplitTabId(id);
        void bindings?.onToggleSplitView?.(true, id, st.splitRatio / 100, 'right');
        setSplitPickerTargetPane(null);
        st.setTabSwitcherOpen(false);
        return;
      }
      switcherActions.onSelectTab(id);
    },
    [bindings, splitPickerTargetPane, st, switcherActions],
  );

  const handleSwitcherNewTab = useCallback(() => {
    setSplitPickerTargetPane(null);
    browserActions.handleNewTab();
  }, [browserActions]);

  const handleDismissSwitcher = useCallback(() => {
    setSplitPickerTargetPane(null);
    switcherActions.onDismiss();
  }, [switcherActions]);

  const {
    renderPane,
    themeVars,
    dockVisible,
    activeBoostCss,
    allInterviewAnswered,
    aiContainerWidth,
    aiPositionStyle,
    isResultReceded,
    handleRootClick,
    handleCloseMiniPreview,
    handlePromoteMiniPreview,
  } = useAppShellSlots(
    st,
    bindings,
    browserActions,
    paneInteractions,
    richEditor,
    handleOpenSplitPicker,
  );

  const isTauriEnv = Boolean(bindings?.isTauri) && isTauriRuntime();
  const prevDockAutoHideRef = useRef<boolean | null>(null);
  useEffect(() => {
    if (prevDockAutoHideRef.current === null) {
      prevDockAutoHideRef.current = st.dockAutoHide;
      return;
    }
    if (prevDockAutoHideRef.current !== st.dockAutoHide) {
      prevDockAutoHideRef.current = st.dockAutoHide;
      st.showToast(
        st.dockAutoHide ? '하단 독 자동 숨김을 켰습니다.' : '하단 독 자동 숨김을 껐습니다.',
      );
    }
  }, [st.dockAutoHide, st.showToast]);
  const thumbnailStatusByTab = useBrowserStore((s) => s.thumbnailStatusByTab);
  const thumbnailDataByTab = useBrowserStore((s) => s.thumbnailDataByTab);

  useEffect(() => {
    if ((!st.miniPreview && !st.readerTabId) || !bindings?.onGetTabThumbnails) return;
    if (st.tabThumbnails?.[st.activeTabId] || thumbnailDataByTab?.[st.activeTabId]) return;
    let cancelled = false;
    void Promise.resolve(bindings.onGetTabThumbnails())
      .then((map) => {
        if (!cancelled && map && Object.keys(map).length > 0) {
          st.setTabThumbnails((prev: Record<string, string>) => ({ ...prev, ...map }));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [st.miniPreview, st.readerTabId, st.activeTabId, bindings, st.tabThumbnails, thumbnailDataByTab, st.setTabThumbnails]);
  const feedbackToasts = useFeedbackStore((s) => s.toasts);
  const dismissFeedbackToast = useFeedbackStore((s) => s.dismissToast);
  const mergedDockToasts = [
    ...(st.toast
      ? [
          {
            id: `shell-${st.toast.id}`,
            message: st.toast.message,
            source: 'shell' as const,
            actionLabel: st.toast.actionLabel,
          },
        ]
      : []),
    ...feedbackToasts.map((t) => ({
      id: t.id,
      message: t.message,
      source: 'feedback' as const,
    })),
  ].slice(-2);

  const activeDockSummary = {
    id: st.activeTab?.id ?? '',
    title: st.activeTab?.title ?? '새 탭',
    url: st.activeTab?.url ?? 'about:blank',
    domain: st.activeTab?.domain ?? '',
    type: st.activeTab?.type ?? 'newtab',
    translated: Boolean(st.activeTab?.translated || bindings?.translatedByTab?.[st.activeTabId]),
    canGoBack: Boolean(st.activeTab?.canGoBack),
    canGoForward: Boolean(st.activeTab?.canGoForward),
  };

  useEffect(() => {
    if (!isTauriEnv) return;
    void emitTo('dock', 'browser:dock_state', {
      tabCount: st.tabs.length,
      activeTabId: st.activeTabId,
      activeTab: activeDockSummary,
      splitTabId: st.splitTabId,
      pinned: st.pinned,
      darkMode: st.darkMode,
      dockAutoHide: st.dockAutoHide,
      dockVisible,
      activeDownload: st.activeDownload ?? null,
      dockDownloadProgress: bindings?.dockDownloadProgress ?? null,
      hasUnreadCompletedDownload: Boolean(bindings?.hasUnreadCompletedDownload),
      isLoadingPage: st.isLoadingPage,
      translatedByTab: bindings?.translatedByTab,
      findResult: bindings?.findResult,
      overlayState: bindings?.aiOverlay?.overlayState ?? 'Idle',
      toasts: mergedDockToasts,
    }).catch(() => {});
  }, [
    isTauriEnv,
    st.tabs.length,
    st.activeTabId,
    st.activeTab?.title,
    st.activeTab?.url,
    st.activeTab?.domain,
    st.activeTab?.type,
    st.activeTab?.translated,
    st.activeTab?.canGoBack,
    st.activeTab?.canGoForward,
    st.splitTabId,
    st.pinned,
    st.darkMode,
    st.dockAutoHide,
    dockVisible,
    st.activeDownload,
    st.isLoadingPage,
    st.toast,
    feedbackToasts,
    bindings?.translatedByTab,
    bindings?.findResult,
    bindings?.aiOverlay?.overlayState,
    bindings?.dockDownloadProgress,
    bindings?.hasUnreadCompletedDownload,
  ]);

  const dockReadyRef = useRef(false);
  const pendingDockFocusRef = useRef<'address' | 'find' | null>(null);
  const dockSyncRef = useRef({
    browserActions,
    bindings,
    dockVisible,
    st,
    activeDockSummary,
    toasts: mergedDockToasts,
  });
  dockSyncRef.current = {
    browserActions,
    bindings,
    dockVisible,
    st,
    activeDockSummary,
    toasts: mergedDockToasts,
  };

  useEffect(() => {
    if (!isTauriEnv) return;
    let cancelled = false;
    let unlistenCmd: (() => void) | undefined;
    let unlistenReady: (() => void) | undefined;
    let unlistenDismiss: (() => void) | undefined;
    let unlistenPopupBlocked: (() => void) | undefined;
    let blockedCount = 0;
    let blockedResetTimer: ReturnType<typeof setTimeout> | undefined;

    const setup = async () => {
      unlistenCmd = await listen<{ type: string; payload?: any }>(
        'browser:dock_command',
        (event) => {
          if (cancelled || !event.payload) return;
          const { browserActions: ba, bindings: bd, st: state } = dockSyncRef.current;
          const { type, payload } = event.payload;
          if (type === 'navigate') ba.navigateToUrl(String(payload ?? ''));
          else if (type === 'loadingPulse') state.setIsLoadingPage(true);
          else if (type === 'stopLoading') state.setIsLoadingPage(false);
          else if (type === 'activateTab') ba.assignActivePaneTab(String(payload ?? ''));
          else if (type === 'newTab') ba.handleNewTab();
          else if (type === 'refresh') ba.handleRefresh();
          else if (type === 'reopenClosedTab') ba.handleReopenClosedTab();
          else if (type === 'toggleSplit') ba.handleToggleSplitMode();
          else if (type === 'toggleReader') {
            if (state.readerTabId === state.activeTabId) {
              void bd?.onCloseReader?.();
              state.setReaderTabId(null);
            } else {
              void bd?.onOpenReader?.(state.activeTabId);
              state.setReaderTabId(state.activeTabId);
            }
          }
          else if (type === 'toggleTranslate') ba.handleToggleTranslate(state.activeTabId);
          else if (type === 'openInternalTab') ba.openInternalTab(payload);
          else if (type === 'openSwitcher') {
            state.setContextMenu(null);
            state.setDockMoreOpen(false);
            state.setDockExpanded(false);
            state.setSwitcherViaCtrlTab(false);
            state.setTabSwitcherOpen(true);
          } else if (type === 'revealDock') state.revealDockNow();
          else if (type === 'scheduleDockHide') state.scheduleDockHide();
          else if (type === 'setPinned') {
            void bd?.onToggleAlwaysOnTop?.(Boolean(payload));
            state.setPinned(Boolean(payload));
          } else if (type === 'toast') state.showToast(String(payload ?? ''));
          else if (type === 'toastAction' && payload) {
            if (payload.source === 'shell') {
              state.toast?.onAction?.();
              state.setToast(null);
            }
          } else if (type === 'dismissToast' && payload) {
            if (payload.source === 'feedback') {
              dismissFeedbackToast(String(payload.id ?? ''));
            } else {
              state.setToast(null);
            }
          } else if (type === 'clearUnreadDownload') {
            bd?.onClearUnreadDownload?.();
          }
        },
      );
      unlistenReady = await listen('browser:dock_ready', () => {
        if (cancelled) return;
        dockReadyRef.current = true;
        if (pendingDockFocusRef.current) {
          const pending = pendingDockFocusRef.current;
          pendingDockFocusRef.current = null;
          void emitTo(
            'dock',
            pending === 'address' ? 'browser:dock_focus_address' : 'browser:dock_focus_find',
            {},
          ).catch(() => {});
        }
        const { bindings: bd, dockVisible: dv, st: state, activeDockSummary: summary, toasts } =
          dockSyncRef.current;
        void emitTo('dock', 'browser:dock_state', {
          tabCount: state.tabs.length,
          activeTabId: state.activeTabId,
          activeTab: summary,
          splitTabId: state.splitTabId,
          pinned: state.pinned,
          darkMode: state.darkMode,
          dockAutoHide: state.dockAutoHide,
          dockVisible: dv,
          activeDownload: state.activeDownload ?? null,
          dockDownloadProgress: bd?.dockDownloadProgress ?? null,
          hasUnreadCompletedDownload: Boolean(bd?.hasUnreadCompletedDownload),
          isLoadingPage: state.isLoadingPage,
          translatedByTab: bd?.translatedByTab,
          findResult: bd?.findResult,
          overlayState: bd?.aiOverlay?.overlayState ?? 'Idle',
          toasts,
        }).catch(() => {});
      });
      unlistenDismiss = await listen<{ source?: string }>('ui:dismiss_ephemeral', (event) => {
        if (cancelled || event.payload?.source === 'main') return;
        const { st: state } = dockSyncRef.current;
        state.setContextMenu(null);
        state.setDockMoreOpen(false);
        state.setDockExpanded(false);
      });
      unlistenPopupBlocked = await listen<{ tabId?: string; url?: string }>(
        'browser:popup_blocked',
        (event) => {
          if (cancelled || !event.payload?.url) return;
          const { st: state } = dockSyncRef.current;
          const targetUrl = event.payload.url;
          const openerId = event.payload.tabId || state.activeTabId;
          blockedCount += 1;
          if (blockedResetTimer) clearTimeout(blockedResetTimer);
          blockedResetTimer = setTimeout(() => {
            blockedCount = 0;
          }, 8000);
          const msg =
            blockedCount > 1
              ? `팝업이 ${blockedCount}건 차단되었습니다`
              : '팝업이 차단되었습니다';
          state.showToast(msg, '열기', () => {
            blockedCount = 0;
            void browserApi
              .createTab({ url: targetUrl, activate: true, openerTabId: openerId })
              .catch(() => {});
          });
        },
      );
      void emitTo('dock', 'browser:dock_ping', {}).catch(() => {});
    };

    void setup();
    return () => {
      cancelled = true;
      unlistenCmd?.();
      unlistenReady?.();
      unlistenDismiss?.();
      unlistenPopupBlocked?.();
      if (blockedResetTimer) clearTimeout(blockedResetTimer);
    };
  }, [isTauriEnv, dismissFeedbackToast]);

  // 백엔드 테마 해석 결과(settings:resolved_theme_changed) 수신 시 즉시 data-theme·darkMode 동기화
  useEffect(() => {
    if (!isTauriEnv) return;
    let cancelled = false;
    let unlistenTheme: (() => void) | undefined;
    void (async () => {
      unlistenTheme = await listen<{ resolvedTheme: 'light' | 'dark' }>(
        'settings:resolved_theme_changed',
        (event) => {
          if (cancelled || !event.payload?.resolvedTheme) return;
          const isDark = event.payload.resolvedTheme === 'dark';
          st.setDarkMode(isDark);
          document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
        },
      );
    })();
    return () => {
      cancelled = true;
      unlistenTheme?.();
    };
  }, [isTauriEnv, st.setDarkMode]);

  // 다크모드 data-theme 속성 동기화 (fx_overlay는 로딩바 없이 커튼·드래그 전용으로만 동작)
  useEffect(() => {
    if (!isTauriEnv) return;
    document.documentElement.setAttribute('data-theme', st.darkMode ? 'dark' : 'light');
  }, [isTauriEnv, st.darkMode]);

  // 2분할 플로팅 바 창 상태 동기화 및 명령 수신
  const emitSplitBarStates = useCallback(() => {
    if (!isTauriEnv || !st.splitTabId) return;
    const formatTitle = (tab: any) => {
      if (!tab) return '새 탭';
      if (tab.url === 'glance://settings') return '글랜스 설정';
      if (tab.url === 'glance://downloads') return '다운로드';
      if (tab.url === 'about:blank') return '새 탭';
      if (tab.title && tab.title !== tab.url) return tab.title;
      return tab.domain || tab.title || '새 탭';
    };
    void emitTo('split_bar_left', 'browser:split_bar_state', {
      pane: 'left',
      title: formatTitle(st.leftTab),
      focused: st.focusedPane === 'left',
      darkMode: st.darkMode,
    }).catch(() => {});
    void emitTo('split_bar_right', 'browser:split_bar_state', {
      pane: 'right',
      title: formatTitle(st.rightTab),
      focused: st.focusedPane === 'right',
      darkMode: st.darkMode,
    }).catch(() => {});
  }, [isTauriEnv, st.splitTabId, st.leftTab, st.rightTab, st.focusedPane, st.darkMode]);

  const splitBarCallbacksRef = useRef({
    emitSplitBarStates,
    handleOpenSplitPicker,
  });
  splitBarCallbacksRef.current = {
    emitSplitBarStates,
    handleOpenSplitPicker,
  };

  useEffect(() => {
    emitSplitBarStates();
  }, [emitSplitBarStates]);

  useEffect(() => {
    if (!isTauriEnv) return;
    let cancelled = false;
    let unlistenBarCmd: (() => void) | undefined;
    let unlistenBarReady: (() => void) | undefined;
    void (async () => {
      unlistenBarCmd = await listen<{
        pane: 'left' | 'right';
        command: 'focus' | 'openPicker' | 'swap' | 'close';
      }>('browser:split_bar_command', (event) => {
        if (cancelled || !event.payload) return;
        const { pane, command } = event.payload;
        const { browserActions: ba, bindings: bd, st: state } = dockSyncRef.current;
        if (command === 'focus') {
          state.setFocusedPane(pane);
          if (state.splitTabId) {
            void bd?.onToggleSplitView?.(true, state.splitTabId, state.splitRatio / 100, pane);
          }
        } else if (command === 'openPicker') {
          splitBarCallbacksRef.current.handleOpenSplitPicker(pane);
        } else if (command === 'swap') {
          ba.handleSwapSplitPanes();
        } else if (command === 'close') {
          ba.handleCloseSplitPane(pane);
        }
      });
      unlistenBarReady = await listen('browser:split_bar_ready', () => {
        if (!cancelled) splitBarCallbacksRef.current.emitSplitBarStates();
      });
    })();
    return () => {
      cancelled = true;
      unlistenBarCmd?.();
      unlistenBarReady?.();
    };
  }, [isTauriEnv]);

  const handleShellRootClick = useCallback(() => {
    handleRootClick();
    if (isTauriEnv) {
      void emitTo('dock', 'browser:dock_collapse', {}).catch(() => {});
    }
  }, [handleRootClick, isTauriEnv]);

  const handleShellPointerDown = useCallback(() => {
    if (isTauriEnv) {
      void emit('ui:dismiss_ephemeral', { source: 'main' }).catch(() => {});
    }
  }, [isTauriEnv]);

  const activeTabThemeColor = useBrowserStore((s) =>
    st.activeTabId ? s.themeColorByTab[st.activeTabId] : undefined,
  );
  const activeUrl = st.activeTab?.url ?? '';
  const isActiveInternalPage =
    activeUrl.startsWith('glance://') || activeUrl === 'about:blank';

  return (
    <div
      style={{ ...themeVars, fontFamily: '"Pretendard Variable", "Inter", -apple-system, sans-serif' }}
      onClick={handleShellRootClick}
      onPointerDown={handleShellPointerDown}
      className="h-screen w-screen pt-[28px] overflow-hidden flex flex-col bg-[var(--bg-frame)] text-[var(--text-primary)] select-none"
    >
      <AdaptiveAppHeader
        themeColor={activeTabThemeColor}
        darkMode={st.darkMode}
        isInternalPage={isActiveInternalPage}
        alwaysOnTop={st.pinned}
        onUnpinAlwaysOnTop={() => {
          void bindings?.onToggleAlwaysOnTop?.(false);
          void bindings?.onUpdateSettings?.({ alwaysOnTop: false });
          st.setPinned(false);
        }}
      />
      {activeBoostCss && <style>{activeBoostCss}</style>}

      {/* 비-Tauri 미리보기 환경 전용 상단 4px 오버레이 로딩바 (Tauri 실창에서는 fx_overlay 창이 Z축 위에서 렌더링) */}
      {!isTauriEnv &&
        (st.isLoadingPage ||
          Boolean(bindings?.loadingByTab?.[st.activeTabId]) ||
          Boolean(st.splitTabId && bindings?.loadingByTab?.[st.splitTabId])) && (
          <div
            data-testid="frame-loading-bar"
            className="pointer-events-none fixed top-0 left-0 right-0 z-50 h-[4px] bg-[#2563EB] animate-pulse"
          />
        )}

      <div ref={st.mainStageRef} className="glance-root flex-1 flex min-h-0 relative">
        {st.splitTabId && st.rightTab ? (
          <>
            {renderPane('left', st.leftTab, { width: `calc(${st.splitRatio}% - 3px)`, flexShrink: 0 })}
            <div
              data-testid="split-divider"
              onMouseDown={() => st.setIsSplitResizing(true)}
              title="드래그하여 분할 비율 조절"
              className="w-[6px] bg-[var(--ring-subtle)] flex items-center justify-center cursor-col-resize group shrink-0"
            >
              <div
                className={`w-[2px] rounded-full transition-all ${
                  st.isSplitResizing
                    ? 'h-20 bg-[#2563EB]'
                    : 'h-12 bg-[var(--text-muted)]/60 group-hover:bg-[var(--text-primary)]/80'
                }`}
              />
            </div>
            {renderPane('right', st.rightTab, { flex: 1 })}
          </>
        ) : (
          renderPane('left', st.leftTab, { flex: 1 })
        )}

        {st.tabSwitcherOpen && (
          <TabSwitcherOverlay
            tabs={st.tabs}
            groups={st.groups}
            closedTabs={st.closedTabs}
            activeTabId={st.activeTabId}
            leftTabId={st.leftTabId}
            splitTabId={st.splitTabId}
            thumbnails={{ ...st.tabThumbnails, ...thumbnailDataByTab }}
            thumbnailStatusByTab={thumbnailStatusByTab}
            loadingByTab={bindings?.loadingByTab}
            splitPickerTargetPane={splitPickerTargetPane}
            openedViaCtrlTab={st.switcherViaCtrlTab}
            onSelectTab={handleSelectSwitcherTab}
            onOpenInSplit={(id: string) => browserActions.handleToggleSplitMode(id)}
            onCloseTab={browserActions.handleCloseTab}
            onTogglePinTab={switcherActions.onTogglePinTab}
            onToggleMuteTab={switcherActions.onToggleMuteTab}
            onAssignTabGroup={switcherActions.onAssignTabGroup}
            onCreateGroup={switcherActions.onCreateGroup}
            onUpdateGroup={switcherActions.onUpdateGroup}
            onDeleteGroup={switcherActions.onDeleteGroup}
            onToggleGroupCollapse={switcherActions.onToggleGroupCollapse}
            onReopenClosedTab={browserActions.handleReopenClosedTab}
            onNewTab={handleSwitcherNewTab}
            onDismiss={handleDismissSwitcher}
          />
        )}

        {st.dockAutoHide && !st.tabSwitcherOpen && (
          <div
            data-testid="dock-reveal-hotspot"
            onMouseEnter={st.revealDockNow}
            onMouseMove={st.revealDockNow}
            className="fixed bottom-0 left-0 right-0 h-5 z-50"
          />
        )}

        {!isTauriEnv && (
          <FloatingDock
            activeDownload={st.activeDownload}
            activeTab={st.activeTab}
            activeTabId={st.activeTabId}
            addressDraft={st.addressDraft}
            addressInputRef={st.addressInputRef}
            assignActivePaneTab={browserActions.assignActivePaneTab}
            autocompleteData={autocompleteData}
            bindings={bindings}
            dockExpanded={st.dockExpanded}
            dockMoreOpen={st.dockMoreOpen}
            dockVisible={dockVisible}
            domainHovered={st.domainHovered}
            findBarOpen={st.findBarOpen}
            findQuery={st.findQuery}
            handleNewTab={browserActions.handleNewTab}
            handleRefresh={browserActions.handleRefresh}
            handleReopenClosedTab={browserActions.handleReopenClosedTab}
            handleToggleSplitMode={browserActions.handleToggleSplitMode}
            handleToggleTranslate={browserActions.handleToggleTranslate}
            isLoadingPage={st.isLoadingPage}
            navigateToUrl={browserActions.navigateToUrl}
            openInternalTab={browserActions.openInternalTab}
            pinned={st.pinned}
            revealDockNow={st.revealDockNow}
            scheduleDockHide={st.scheduleDockHide}
            setAddressDraft={st.setAddressDraft}
            setAiStage={st.setAiStage}
            setCmdAiMode={st.setCmdAiMode}
            setDockExpanded={st.setDockExpanded}
            setDockMoreOpen={st.setDockMoreOpen}
            setDomainHovered={st.setDomainHovered}
            setFindBarOpen={st.setFindBarOpen}
            setFindQuery={st.setFindQuery}
            setIsLoadingPage={st.setIsLoadingPage}
            setPinned={st.setPinned}
            setSuggestionIdx={st.setSuggestionIdx}
            setSwitcherViaCtrlTab={st.setSwitcherViaCtrlTab}
            setTabSwitcherOpen={st.setTabSwitcherOpen}
            showToast={st.showToast}
            splitTabId={st.splitTabId}
            suggestionIdx={st.suggestionIdx}
            tabs={st.tabs}
          />
        )}
      </div>

      {!bindings?.isTauri && (
        <AiFloatingOverlay
          activeTabId={st.activeTabId}
          bindings={bindings}
          allInterviewAnswered={allInterviewAnswered}
          setInterviewAnswers={st.setInterviewAnswers}
          activateAiMode={richEditor.activateAiMode}
          activeTab={st.activeTab}
          aiContainerRef={st.aiContainerRef}
          aiContainerWidth={aiContainerWidth}
          aiPos={st.aiPos}
          aiPositionStyle={aiPositionStyle}
          aiStage={st.aiStage}
          aiSweepKey={st.aiSweepKey}
          apiConfigured={st.apiConfigured}
          clearRichEditor={richEditor.clearRichEditor}
          cmdAiMode={st.cmdAiMode}
          cmdInputRef={richEditor.cmdInputRef}
          cmdQuery={st.cmdQuery}
          cmdSelectedIdx={st.cmdSelectedIdx}
          commandSearchItems={commandSearchItems}
          editorHasContent={richEditor.editorHasContent}
          errorOrAborted={st.errorOrAborted}
          focusedPane={st.focusedPane}
          handleAbortAi={aiDemo.handleAbortAi}
          handleDragAiStart={handleDragAiStart}
          handleExecuteCommandItem={handleExecuteCommandItem}
          handleResetAiConversation={aiDemo.handleResetAiConversation}
          handleRichEditorInput={richEditor.handleRichEditorInput}
          handleSubmitAiPrompt={aiDemo.handleSubmitAiPrompt}
          insertInlineChip={richEditor.insertInlineChip}
          interviewAnswers={st.interviewAnswers}
          interviewPrompt={st.interviewPrompt}
          isDraggingAi={st.isDraggingAi}
          isProtectedActive={st.isProtectedActive}
          isResultReceded={isResultReceded}
          isRunningPlan={st.isRunningPlan}
          lastRunRef={aiDemo.lastRunRef}
          mentionItems={richEditor.mentionItems}
          mentionMenuOpen={richEditor.mentionMenuOpen}
          mentionSelectedIdx={richEditor.mentionSelectedIdx}
          openInternalTab={browserActions.openInternalTab}
          planPrompt={st.planPrompt}
          planSteps={st.planSteps}
          primaryProvider={st.primaryProvider}
          protectedOneTimeAllowed={st.protectedOneTimeAllowed}
          resultContent={st.resultContent}
          richEditorRef={richEditor.richEditorRef}
          setAiStage={st.setAiStage}
          setCapturePane={st.setCapturePane}
          setCmdAiMode={st.setCmdAiMode}
          setCmdQuery={st.setCmdQuery}
          setCmdSelectedIdx={st.setCmdSelectedIdx}
          setErrorOrAborted={st.setErrorOrAborted}
          setMentionFilter={richEditor.setMentionFilter}
          setMentionMenuOpen={richEditor.setMentionMenuOpen}
          setMentionSelectedIdx={richEditor.setMentionSelectedIdx}
          setPlanSteps={st.setPlanSteps}
          setProtectedOneTimeAllowed={st.setProtectedOneTimeAllowed}
          setResultFocused={st.setResultFocused}
          setStatusChecklistOpen={st.setStatusChecklistOpen}
          showToast={st.showToast}
          splitTabId={st.splitTabId}
          statusChecklistOpen={st.statusChecklistOpen}
          statusStep={st.statusStep}
          syncEditorState={richEditor.syncEditorState}
        />
      )}
      <HitlInlineOverlay
        aiCursor={st.aiCursor}
        handleAbortAi={aiDemo.handleAbortAi}
        handleApproveInlineAction={aiDemo.handleApproveInlineAction}
        handleRejectInlineAction={aiDemo.handleRejectInlineAction}
        inlineApproval={st.inlineApproval}
        setInlineApproval={st.setInlineApproval}
      />
      <MiniPopupPreviewOverlay
        preview={st.miniPreview}
        backdropSnapshotUrl={
          st.tabThumbnails?.[st.activeTabId] ||
          thumbnailDataByTab?.[st.activeTabId]
        }
        onBeforePromote={() => (isTauriEnv ? browserApi.hidePreview({ suppressAutoFeedback: true }) : undefined)}
        onClose={handleCloseMiniPreview}
        onPromoteToTab={handlePromoteMiniPreview}
      />
      {!isTauriEnv && (
        <ToastBanner toast={st.toast} onDismiss={() => st.setToast(null)} />
      )}
    </div>
  );
}
export default AppShell;
