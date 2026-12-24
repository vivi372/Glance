import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { emit, emitTo, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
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
import { useBrowserShellActions } from './features/browser/hooks/useBrowserShellActions';
import { useBrowserPaneInteractions } from './features/browser/hooks/useBrowserPaneInteractions';
import { useTabSwitcherActions } from './features/browser/hooks/useTabSwitcherActions';
import { useBrowserStore } from './features/browser/store/browserStore';
import {
  buildLocalAutocomplete,
  toShellDownload,
  toShellGroup,
  toShellTab,
} from './features/browser/helpers/shellSelectors';
import { AiFloatingOverlay } from './features/ai_overlay/components/AiFloatingOverlay';
import { useAiRichEditor } from './features/ai_overlay/hooks/useAiRichEditor';
import { useAiOverlaySync } from './features/ai_overlay/hooks/useAiOverlaySync';
import { useAiOverlayActions } from './features/ai_overlay/hooks/useAiOverlayActions';
import { useAiOverlayStore } from './features/ai_overlay/store/aiOverlayStore';
import { HitlInlineOverlay } from './features/hitl/components/HitlInlineOverlay';
import { useHitlSync } from './features/hitl/hooks/useHitlSync';
import { useSettingsStore } from './features/settings/store/settingsStore';
import { computeDockDownloadProgress, useDownloadsStore } from './features/downloads/store/downloadsStore';
import { useAppShellSlots } from './hooks/useAppShellSlots';
import { useShellCommandSearch } from './hooks/useShellCommandSearch';

/**
 * Glance 최상위 UI 조립 Shell (`browser`, `downloads`, `settings`, `ai_overlay`, `hitl` 통합).
 * 모든 도메인 상태는 각 Feature Zustand 스토어에서 단일 구독한다.
 */
export function AppShell({ bindings }: { bindings?: Unit6PublishingBindings } = {}) {
  // 순수 DOM 참조 및 일회성 팝오버·분할 UI 토글
  const mainStageRef = useRef<HTMLDivElement | null>(null);
  const leftPaneRef = useRef<HTMLElement | null>(null);
  const rightPaneRef = useRef<HTMLElement | null>(null);
  const addressInputRef = useRef<HTMLInputElement | null>(null);
  const aiContainerRef = useRef<HTMLDivElement | null>(null);
  const timersRef = useRef<any[]>([]);
  const rafRef = useRef<number | null>(null);
  const dockHideTimerRef = useRef<any>(null);

  const [splitPickerTargetPane, setSplitPickerTargetPane] = useState<'left' | 'right' | null>(null);
  const [dockMoreOpen, setDockMoreOpen] = useState(false);
  const [domainHovered, setDomainHovered] = useState(false);
  const [statusChecklistOpen, setStatusChecklistOpen] = useState(false);
  const [splitBubblePos, setSplitBubblePos] = useState<
    Record<string, { x: number; y: number } | null>
  >({ left: null, right: null });
  const [draggingBubblePane, setDraggingBubblePane] = useState<string | null>(null);

  // Browser Store 단일 구독
  const storeTabs = useBrowserStore((s) => s.tabs);
  const storeGroups = useBrowserStore((s) => s.groups);
  const storeActiveTabId = useBrowserStore((s) => s.activeTabId);
  const splitState = useBrowserStore((s) => s.splitState);
  const canGoBackByTab = useBrowserStore((s) => s.canGoBackByTab);
  const canGoForwardByTab = useBrowserStore((s) => s.canGoForwardByTab);
  const translatedByTab = useBrowserStore((s) => s.translatedByTab);
  const loadingByTab = useBrowserStore((s) => s.loadingByTab);
  const findResult = useBrowserStore((s) => s.findResult);
  const thumbnailStatusByTab = useBrowserStore((s) => s.thumbnailStatusByTab);
  const thumbnailDataByTab = useBrowserStore((s) => s.thumbnailDataByTab);
  const applyThumbnailUpdated = useBrowserStore((s) => s.applyThumbnailUpdated);
  const closedTabs = useBrowserStore((s) => s.closedTabs);
  const isSplitResizing = useBrowserStore((s) => s.isSplitResizing);
  const readerTabId = useBrowserStore((s) => s.readerTabId);
  const miniPreview = useBrowserStore((s) => s.miniPreview);
  const tabSwitcherOpen = useBrowserStore((s) => s.tabSwitcherOpen);
  const switcherViaCtrlTab = useBrowserStore((s) => s.switcherViaCtrlTab);
  const contextMenu = useBrowserStore((s) => s.contextMenu);
  const dockExpanded = useBrowserStore((s) => s.dockExpanded);
  const addressDraft = useBrowserStore((s) => s.addressDraft);
  const suggestionIdx = useBrowserStore((s) => s.suggestionIdx);
  const findBarOpen = useBrowserStore((s) => s.findBarOpen);
  const findQuery = useBrowserStore((s) => s.findQuery);
  const isLoadingPage = useBrowserStore((s) => s.isLoadingPage);

  const setTabs = useBrowserStore((s) => s.setTabs);
  const setGroups = useBrowserStore((s) => s.setGroups);
  const setClosedTabs = useBrowserStore((s) => s.setClosedTabs);
  const setSplitState = useBrowserStore((s) => s.setSplitState);
  const setIsSplitResizing = useBrowserStore((s) => s.setIsSplitResizing);
  const setReaderView = useBrowserStore((s) => s.setReaderView);
  const setMiniPreview = useBrowserStore((s) => s.setMiniPreview);
  const setTabSwitcherOpen = useBrowserStore((s) => s.setTabSwitcherOpen);
  const setSwitcherViaCtrlTab = useBrowserStore((s) => s.setSwitcherViaCtrlTab);
  const setContextMenu = useBrowserStore((s) => s.setContextMenu);
  const setSelectionPopup = useBrowserStore((s) => s.setSelectionPopup);
  const setDockExpanded = useBrowserStore((s) => s.setDockExpanded);
  const setDockRevealed = useBrowserStore((s) => s.setDockRevealed);
  const setAddressDraft = useBrowserStore((s) => s.setAddressDraft);
  const setSuggestionIdx = useBrowserStore((s) => s.setSuggestionIdx);
  const setFindBarOpen = useBrowserStore((s) => s.setFindBarOpen);
  const setFindQuery = useBrowserStore((s) => s.setFindQuery);
  const setIsLoadingPage = useBrowserStore((s) => s.setIsLoadingPage);
  const setAlwaysOnTop = useBrowserStore((s) => s.setAlwaysOnTop);
  const setInternalModalOpen = useBrowserStore((s) => s.setInternalModalOpen);

  // Settings / Downloads / Feedback Store 단일 구독
  const settings = useSettingsStore((s) => s.settings);
  const resolvedTheme = useSettingsStore((s) => s.resolvedTheme);
  const defaultProvider = useSettingsStore((s) => s.defaultProvider);
  const applySettingsUpdate = useSettingsStore((s) => s.applySettingsUpdate);
  const setResolvedTheme = useSettingsStore((s) => s.setResolvedTheme);

  const downloadItems = useDownloadsStore((s) => s.items);
  const dockDownloadProgress = useMemo(() => computeDockDownloadProgress(downloadItems), [downloadItems]);
  const hasUnreadCompletedDownload = useDownloadsStore((s) => s.hasUnreadCompleted);
  const clearUnreadCompleted = useDownloadsStore((s) => s.clearUnreadCompleted);

  const shellToast = useFeedbackStore((s) => s.shellToast);
  const showToast = useFeedbackStore((s) => s.showShellToast);
  const dismissShellToast = useFeedbackStore((s) => s.dismissShellToast);
  const feedbackToasts = useFeedbackStore((s) => s.toasts);
  const dismissFeedbackToast = useFeedbackStore((s) => s.dismissToast);

  // AI Overlay Store 단일 구독
  const overlayState = useAiOverlayStore((s) => s.overlayState);
  const aiStage = useAiOverlayStore((s) => s.aiStage);
  const cmdAiMode = useAiOverlayStore((s) => s.cmdAiMode);
  const aiSweepKey = useAiOverlayStore((s) => s.aiSweepKey);
  const cmdQuery = useAiOverlayStore((s) => s.cmdQuery);
  const cmdSelectedIdx = useAiOverlayStore((s) => s.cmdSelectedIdx);
  const protectedOneTimeAllowed = useAiOverlayStore((s) => s.protectedOneTimeAllowed);
  const aiPos = useAiOverlayStore((s) => s.aiPos);
  const isDraggingAi = useAiOverlayStore((s) => s.isDraggingAi);
  const capturePane = useAiOverlayStore((s) => s.capturePane);
  const interviewPrompt = useAiOverlayStore((s) => s.interviewPrompt);
  const interviewAnswers = useAiOverlayStore((s) => s.interviewAnswers);
  const planPrompt = useAiOverlayStore((s) => s.planPrompt);
  const shellPlanSteps = useAiOverlayStore((s) => s.shellPlanSteps);
  const isRunningPlan = useAiOverlayStore((s) => s.isRunningPlan);
  const statusStep = useAiOverlayStore((s) => s.statusStep);
  const resultContent = useAiOverlayStore((s) => s.resultContent);
  const resultFocused = useAiOverlayStore((s) => s.resultFocused);
  const aiCursor = useAiOverlayStore((s) => s.aiCursor);
  const inlineApproval = useAiOverlayStore((s) => s.inlineApproval);
  const errorOrAborted = useAiOverlayStore((s) => s.errorOrAborted);

  const setAiStage = useAiOverlayStore((s) => s.setAiStage);
  const setCmdAiMode = useAiOverlayStore((s) => s.setCmdAiMode);
  const setAiSweepKey = useAiOverlayStore((s) => s.setAiSweepKey);
  const setCmdQuery = useAiOverlayStore((s) => s.setCmdQuery);
  const setCmdSelectedIdx = useAiOverlayStore((s) => s.setCmdSelectedIdx);
  const setProtectedOneTimeAllowed = useAiOverlayStore((s) => s.setProtectedOneTimeAllowed);
  const setAiPos = useAiOverlayStore((s) => s.setAiPos);
  const setIsDraggingAi = useAiOverlayStore((s) => s.setIsDraggingAi);
  const setCapturePane = useAiOverlayStore((s) => s.setCapturePane);
  const setCaptureRect = useAiOverlayStore((s) => s.setCaptureRect);
  const setCapturedClip = useAiOverlayStore((s) => s.setCapturedClip);
  const setInterviewAnswers = useAiOverlayStore((s) => s.setInterviewAnswers);
  const setShellPlanSteps = useAiOverlayStore((s) => s.setShellPlanSteps);
  const setIsRunningPlan = useAiOverlayStore((s) => s.setIsRunningPlan);
  const setStatusStep = useAiOverlayStore((s) => s.setStatusStep);
  const setResultContent = useAiOverlayStore((s) => s.setResultContent);
  const setResultFocused = useAiOverlayStore((s) => s.setResultFocused);
  const setAiCursor = useAiOverlayStore((s) => s.setAiCursor);
  const setInlineApproval = useAiOverlayStore((s) => s.setInlineApproval);
  const setErrorOrAborted = useAiOverlayStore((s) => s.setErrorOrAborted);

  // 스토어 파생 뷰 모델
  const tabs = useMemo(
    () =>
      storeTabs.map((t) =>
        toShellTab(t, canGoBackByTab, canGoForwardByTab, translatedByTab),
      ),
    [storeTabs, canGoBackByTab, canGoForwardByTab, translatedByTab],
  );
  const groups = useMemo(
    () => storeGroups.map((g) => toShellGroup(g, storeTabs)),
    [storeGroups, storeTabs],
  );
  const downloads = useMemo(() => downloadItems.map(toShellDownload), [downloadItems]);
  const activeDownload = useMemo(
    () => downloads.find((d) => d.status === 'downloading'),
    [downloads],
  );

  const leftTabId = storeActiveTabId || tabs[0]?.id || '';
  const splitTabId = splitState.enabled ? splitState.splitTabId ?? null : null;
  const focusedPane: 'left' | 'right' = splitState.focusedPane === 'right' ? 'right' : 'left';
  const splitRatio = Math.round((splitState.splitRatio || 0.5) * 100);

  const leftTab = tabs.find((t) => t.id === leftTabId) || tabs[0] || {
    id: '',
    title: '새 탭',
    url: 'about:blank',
    domain: '',
    type: 'newtab',
  };
  const rightTab = splitTabId ? tabs.find((t) => t.id === splitTabId) || null : null;
  const activeTab = focusedPane === 'right' && rightTab ? rightTab : leftTab;
  const activeTabId = activeTab?.id ?? '';

  const darkMode = resolvedTheme === 'dark';
  const dockAutoHide = settings.dockAutoHide;
  const pinned = settings.alwaysOnTop;
  const primaryProvider = defaultProvider.model;
  const apiConfigured = defaultProvider.hasApiKey;
  const distractionExceptions = settings.adblockExceptions;

  const isProtectedActive =
    (Boolean((activeTab as any)?.isProtected) ||
      (Boolean(bindings?.isTauri) && overlayState === 'Protected')) &&
    !protectedOneTimeAllowed;

  const setLeftTabId = useCallback((id: string) => {
    useBrowserStore.getState().setActiveTabId(id);
  }, []);

  const setSplitTabId = useCallback(
    (id: string | null) => {
      const cur = useBrowserStore.getState().splitState;
      setSplitState({ ...cur, enabled: Boolean(id), splitTabId: id ?? undefined });
    },
    [setSplitState],
  );

  const setFocusedPane = useCallback(
    (pane: 'left' | 'right') => {
      const cur = useBrowserStore.getState().splitState;
      setSplitState({ ...cur, focusedPane: pane });
    },
    [setSplitState],
  );

  const setSplitRatio = useCallback(
    (ratioPct: number) => {
      const cur = useBrowserStore.getState().splitState;
      setSplitState({ ...cur, splitRatio: ratioPct / 100 });
    },
    [setSplitState],
  );

  const setReaderTabId = useCallback(
    (id: string | null) => {
      if (id === null) {
        setReaderView(null, null);
      } else {
        useBrowserStore.getState().setReaderPending(id);
      }
    },
    [setReaderView],
  );

  const setPinned = useCallback(
    (val: boolean) => {
      setAlwaysOnTop(val);
      const cur = useSettingsStore.getState();
      applySettingsUpdate({ ...cur.settings, alwaysOnTop: val }, cur.resolvedTheme);
    },
    [applySettingsUpdate, setAlwaysOnTop],
  );

  const setApiConfigured = useCallback((val: boolean) => {
    useSettingsStore.setState((s) => ({
      defaultProvider: { ...s.defaultProvider, hasApiKey: val },
    }));
  }, []);

  const setDistractionExceptions = useCallback(
    (val: string[] | ((prev: string[]) => string[])) => {
      const cur = useSettingsStore.getState();
      const nextList = typeof val === 'function' ? val(cur.settings.adblockExceptions) : val;
      applySettingsUpdate({ ...cur.settings, adblockExceptions: nextList }, cur.resolvedTheme);
    },
    [applySettingsUpdate],
  );

  const setDownloads = useCallback((updater: any) => {
    if (typeof updater === 'function') {
      useDownloadsStore.setState((s) => ({ items: updater(s.items) }));
    } else {
      useDownloadsStore.setState({ items: updater });
    }
  }, []);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((id) => clearTimeout(id));
    timersRef.current = [];
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  useEffect(() => () => clearTimers(), [clearTimers]);

  // 활성 탭 전환 시 주소창 초안·일시 팝업 정리
  useEffect(() => {
    if (!activeTab) return;
    setAddressDraft(activeTab.url);
    setSelectionPopup(null);
    setContextMenu(null);
    setProtectedOneTimeAllowed(false);
  }, [activeTabId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!dockAutoHide) {
      clearTimeout(dockHideTimerRef.current);
      setDockRevealed(true);
    } else {
      setDockRevealed(false);
    }
  }, [dockAutoHide, setDockRevealed]);

  const revealDockNow = useCallback(() => {
    clearTimeout(dockHideTimerRef.current);
    setDockRevealed(true);
  }, [setDockRevealed]);

  const scheduleDockHide = useCallback(() => {
    if (!dockAutoHide || dockExpanded || dockMoreOpen) return;
    clearTimeout(dockHideTimerRef.current);
    dockHideTimerRef.current = setTimeout(() => setDockRevealed(false), 400);
  }, [dockAutoHide, dockExpanded, dockMoreOpen, setDockRevealed]);

  // 내부 모달(스위처/컨텍스트 메뉴) 열림 상태를 스토어 및 Rust 단일 가시성 제어기에 반영
  useEffect(() => {
    const modalOpen =
      Boolean(tabSwitcherOpen) ||
      Boolean(contextMenu) ||
      (!bindings?.isTauri && Boolean(dockMoreOpen));
    setInternalModalOpen(modalOpen);
    if (bindings?.isTauri && isTauriRuntime()) {
      void browserApi.setModalOverlay(modalOpen, { suppressAutoFeedback: true }).catch(() => {});
      if (tabSwitcherOpen) {
        void getCurrentWindow().setFocus().catch(() => {});
        window.focus();
      }
    }
  }, [bindings?.isTauri, contextMenu, dockMoreOpen, setInternalModalOpen, tabSwitcherOpen]);

  const handleClearCapturedClip = () => setCapturedClip((prev: any) => (prev ? null : prev));

  const richEditor = useAiRichEditor({
    aiStage,
    cmdAiMode,
    tabs,
    setCmdAiMode,
    setAiSweepKey,
    onClearCapturedClip: handleClearCapturedClip,
  });

  useAiOverlaySync({
    bindings,
    resultFocused,
    insertInlineChip: richEditor.insertInlineChip,
    setApiConfigured,
    setAiStage,
    setCmdAiMode,
    setProtectedOneTimeAllowed,
    setInterviewAnswers,
    setResultContent,
    setErrorOrAborted,
    setIsRunningPlan,
    setPlanSteps: setShellPlanSteps,
    setCapturedClip,
    setStatusStep,
  });

  useHitlSync({
    isTauri: bindings?.isTauri,
    hitl: bindings?.hitl,
    setAiCursor,
    setInlineApproval,
  });

  const autocompleteData = useMemo(
    () => buildLocalAutocomplete(addressDraft, tabs),
    [addressDraft, tabs],
  );

  const browserActions = useBrowserShellActions({
    bindings,
    tabs,
    closedTabs,
    leftTabId,
    splitTabId,
    focusedPane,
    activeTab,
    activeTabId,
    splitRatio,
    readerTabId,
    addressInputRef,
    timersRef,
    revealDockNow,
    showToast,
    setTabs,
    setClosedTabs,
    setLeftTabId,
    setSplitTabId,
    setFocusedPane,
    setReaderTabId,
    setIsLoadingPage,
    setDockMoreOpen,
    setContextMenu,
    setTabSwitcherOpen,
    setDockExpanded,
    setAddressDraft,
    setDownloads,
  });

  const paneInteractions = useBrowserPaneInteractions({
    bindings,
    splitTabId,
    splitRatio,
    isSplitResizing,
    capturePane,
    mainStageRef,
    leftPaneRef,
    rightPaneRef,
    activateAiMode: richEditor.activateAiMode,
    insertInlineChip: richEditor.insertInlineChip,
    setFocusedPane,
    setSplitRatio,
    setIsSplitResizing,
    setContextMenu,
    setSelectionPopup,
    setCapturePane,
    setCaptureRect,
    setCapturedClip,
    setAiStage,
    setSplitBubblePos,
    setDraggingBubblePane,
  });

  const aiDemo = useAiOverlayActions({
    bindings,
    activeTabId,
    apiConfigured,
    aiStage,
    inlineApproval,
    isRunningPlan,
    statusStep,
    clearTimers,
    parseRichEditor: richEditor.parseRichEditor,
    clearRichEditor: richEditor.clearRichEditor,
    activateAiMode: richEditor.activateAiMode,
    showToast,
    setAiStage,
    setAiCursor,
    setInlineApproval,
    setResultContent,
    setErrorOrAborted,
    setCapturedClip,
    setIsRunningPlan,
    setStatusChecklistOpen,
    setPlanSteps: setShellPlanSteps,
    setResultFocused,
  });

  const { commandSearchItems, handleExecuteCommandItem, handleDragAiStart } = useShellCommandSearch({
    bindings,
    cmdAiMode,
    cmdQuery,
    tabs,
    activeTab,
    activeTabId,
    readerTabId,
    distractionExceptions,
    aiContainerRef,
    setCmdSelectedIdx,
    setAiStage,
    setReaderTabId,
    setDistractionExceptions,
    setIsDraggingAi,
    setAiPos,
    assignActivePaneTab: browserActions.assignActivePaneTab,
    navigateToUrl: browserActions.navigateToUrl,
    handleToggleTranslate: browserActions.handleToggleTranslate,
    handleToggleSplitMode: () => browserActions.handleToggleSplitMode(),
    openInternalTab: browserActions.openInternalTab,
    showToast,
  });

  const switcherActions = useTabSwitcherActions({
    bindings,
    groups,
    assignActivePaneTab: browserActions.assignActivePaneTab,
    setTabSwitcherOpen,
    setSwitcherViaCtrlTab,
    setTabs,
    setGroups,
  });

  useGlobalShellShortcuts({
    bindings,
    activeTab,
    activeTabId,
    tabSwitcherOpen,
    miniPreview,
    findBarOpen,
    inlineApproval,
    mentionMenuOpen: richEditor.mentionMenuOpen,
    aiStage,
    readerTabId,
    capturePane,
    contextMenu,
    dockExpanded,
    dockMoreOpen,
    addressInputRef,
    setMiniPreview,
    setFindBarOpen,
    setMentionMenuOpen: richEditor.setMentionMenuOpen,
    setAiStage,
    setCmdAiMode,
    setCmdQuery,
    setReaderTabId,
    setCapturePane,
    setCaptureRect,
    setContextMenu,
    setDockExpanded,
    setDockMoreOpen,
    setSwitcherViaCtrlTab,
    setTabSwitcherOpen,
    revealDockNow,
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
      setSwitcherViaCtrlTab(false);
      setTabSwitcherOpen(true);
    },
    [setSwitcherViaCtrlTab, setTabSwitcherOpen],
  );

  const handleSelectSwitcherTab = useCallback(
    (id: string) => {
      if (splitPickerTargetPane === 'left') {
        setLeftTabId(id);
        const keepRight = splitTabId;
        setSplitPickerTargetPane(null);
        setTabSwitcherOpen(false);
        if (keepRight) {
          void (async () => {
            await bindings?.onActivateTab?.(id);
            await bindings?.onToggleSplitView?.(true, keepRight, splitRatio / 100, 'left');
          })();
        }
        return;
      }
      if (splitPickerTargetPane === 'right') {
        setSplitTabId(id);
        void bindings?.onToggleSplitView?.(true, id, splitRatio / 100, 'right');
        setSplitPickerTargetPane(null);
        setTabSwitcherOpen(false);
        return;
      }
      switcherActions.onSelectTab(id);
    },
    [
      bindings,
      setLeftTabId,
      setSplitTabId,
      setTabSwitcherOpen,
      splitPickerTargetPane,
      splitRatio,
      splitTabId,
      switcherActions,
    ],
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
  } = useAppShellSlots({
    bindings,
    browserActions,
    paneInteractions,
    richEditor,
    activeTab,
    leftTabId,
    splitTabId,
    focusedPane,
    splitRatio,
    splitBubblePos,
    draggingBubblePane,
    dockMoreOpen,
    setDockMoreOpen,
    onOpenSplitPicker: handleOpenSplitPicker,
  });

  const isTauriEnv = Boolean(bindings?.isTauri) && isTauriRuntime();
  const prevDockAutoHideRef = useRef<boolean | null>(null);
  useEffect(() => {
    if (prevDockAutoHideRef.current === null) {
      prevDockAutoHideRef.current = dockAutoHide;
      return;
    }
    if (prevDockAutoHideRef.current !== dockAutoHide) {
      prevDockAutoHideRef.current = dockAutoHide;
      showToast(dockAutoHide ? '하단 독 자동 숨김을 켰습니다.' : '하단 독 자동 숨김을 껐습니다.');
    }
  }, [dockAutoHide, showToast]);

  useEffect(() => {
    if ((!miniPreview && !readerTabId && !tabSwitcherOpen) || !bindings?.onGetTabThumbnails) return;
    if (!tabSwitcherOpen && useBrowserStore.getState().thumbnailDataByTab?.[activeTabId]) return;
    let cancelled = false;
    void Promise.resolve(bindings.onGetTabThumbnails())
      .then((map) => {
        if (!cancelled && map) {
          for (const [id, dataUrl] of Object.entries(map)) {
            if (dataUrl) applyThumbnailUpdated({ tabId: id, status: 'ready', dataUrl });
          }
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [miniPreview, readerTabId, tabSwitcherOpen, activeTabId, bindings, applyThumbnailUpdated]);

  const mergedDockToasts = [
    ...(shellToast
      ? [
          {
            id: `shell-${shellToast.id}`,
            message: shellToast.message,
            source: 'shell' as const,
            actionLabel: shellToast.actionLabel,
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
    id: activeTab?.id ?? '',
    title: activeTab?.title ?? '새 탭',
    url: activeTab?.url ?? 'about:blank',
    domain: activeTab?.domain ?? '',
    type: activeTab?.type ?? 'newtab',
    translated: Boolean(activeTab?.translated || translatedByTab?.[activeTabId]),
    canGoBack: Boolean(activeTab?.canGoBack),
    canGoForward: Boolean(activeTab?.canGoForward),
  };

  useEffect(() => {
    if (!isTauriEnv) return;
    void emitTo('dock', 'browser:dock_state', {
      tabCount: tabs.length,
      activeTabId,
      activeTab: activeDockSummary,
      splitTabId,
      pinned,
      darkMode,
      dockAutoHide,
      dockVisible,
      activeDownload: activeDownload ?? null,
      dockDownloadProgress: dockDownloadProgress ?? null,
      hasUnreadCompletedDownload: Boolean(hasUnreadCompletedDownload),
      isLoadingPage,
      translatedByTab,
      findResult,
      overlayState,
      toasts: mergedDockToasts,
    }).catch(() => {});
  }, [
    isTauriEnv,
    tabs.length,
    activeTabId,
    activeTab?.title,
    activeTab?.url,
    activeTab?.domain,
    activeTab?.type,
    activeTab?.translated,
    activeTab?.canGoBack,
    activeTab?.canGoForward,
    splitTabId,
    pinned,
    darkMode,
    dockAutoHide,
    dockVisible,
    activeDownload,
    isLoadingPage,
    shellToast,
    feedbackToasts,
    translatedByTab,
    findResult,
    overlayState,
    dockDownloadProgress,
    hasUnreadCompletedDownload,
  ]);

  const dockReadyRef = useRef(false);
  const pendingDockFocusRef = useRef<'address' | 'find' | null>(null);
  const dockSyncRef = useRef({
    browserActions,
    bindings,
    dockVisible,
    activeTabId,
    tabsLen: tabs.length,
    splitTabId,
    splitRatio,
    pinned,
    darkMode,
    dockAutoHide,
    activeDownload,
    isLoadingPage,
    readerTabId,
    shellToast,
    translatedByTab,
    findResult,
    dockDownloadProgress,
    hasUnreadCompletedDownload,
    activeDockSummary,
    toasts: mergedDockToasts,
  });
  dockSyncRef.current = {
    browserActions,
    bindings,
    dockVisible,
    activeTabId,
    tabsLen: tabs.length,
    splitTabId,
    splitRatio,
    pinned,
    darkMode,
    dockAutoHide,
    activeDownload,
    isLoadingPage,
    readerTabId,
    shellToast,
    translatedByTab,
    findResult,
    dockDownloadProgress,
    hasUnreadCompletedDownload,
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
          const cur = dockSyncRef.current;
          const { browserActions: ba, bindings: bd } = cur;
          const { type, payload } = event.payload;
          if (type === 'navigate') ba.navigateToUrl(String(payload ?? ''));
          else if (type === 'loadingPulse') setIsLoadingPage(true);
          else if (type === 'stopLoading') setIsLoadingPage(false);
          else if (type === 'activateTab') ba.assignActivePaneTab(String(payload ?? ''));
          else if (type === 'newTab') ba.handleNewTab();
          else if (type === 'refresh') ba.handleRefresh();
          else if (type === 'reopenClosedTab') ba.handleReopenClosedTab();
          else if (type === 'toggleSplit') ba.handleToggleSplitMode();
          else if (type === 'toggleReader') {
            if (cur.readerTabId === cur.activeTabId) {
              void bd?.onCloseReader?.();
              setReaderTabId(null);
            } else {
              void bd?.onOpenReader?.(cur.activeTabId);
              setReaderTabId(cur.activeTabId);
            }
          } else if (type === 'toggleTranslate') ba.handleToggleTranslate(cur.activeTabId);
          else if (type === 'openInternalTab') ba.openInternalTab(payload);
          else if (type === 'openSwitcher') {
            setContextMenu(null);
            setDockMoreOpen(false);
            setDockExpanded(false);
            setSwitcherViaCtrlTab(false);
            setTabSwitcherOpen(true);
          } else if (type === 'revealDock') revealDockNow();
          else if (type === 'scheduleDockHide') scheduleDockHide();
          else if (type === 'setPinned') {
            void bd?.onToggleAlwaysOnTop?.(Boolean(payload));
            void bd?.onUpdateSettings?.({ alwaysOnTop: Boolean(payload) });
            setPinned(Boolean(payload));
          } else if (type === 'toast') showToast(String(payload ?? ''));
          else if (type === 'toastAction' && payload) {
            if (payload.source === 'shell') {
              cur.shellToast?.onAction?.();
              dismissShellToast();
            }
          } else if (type === 'dismissToast' && payload) {
            if (payload.source === 'feedback') {
              dismissFeedbackToast(String(payload.id ?? ''));
            } else {
              dismissShellToast();
            }
          } else if (type === 'clearUnreadDownload') {
            clearUnreadCompleted();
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
        const cur = dockSyncRef.current;
        void emitTo('dock', 'browser:dock_state', {
          tabCount: cur.tabsLen,
          activeTabId: cur.activeTabId,
          activeTab: cur.activeDockSummary,
          splitTabId: cur.splitTabId,
          pinned: cur.pinned,
          darkMode: cur.darkMode,
          dockAutoHide: cur.dockAutoHide,
          dockVisible: cur.dockVisible,
          activeDownload: cur.activeDownload ?? null,
          dockDownloadProgress: cur.dockDownloadProgress ?? null,
          hasUnreadCompletedDownload: Boolean(cur.hasUnreadCompletedDownload),
          isLoadingPage: cur.isLoadingPage,
          translatedByTab: cur.translatedByTab,
          findResult: cur.findResult,
          overlayState: useAiOverlayStore.getState().overlayState,
          toasts: cur.toasts,
        }).catch(() => {});
      });
      unlistenDismiss = await listen<{ source?: string }>('ui:dismiss_ephemeral', (event) => {
        if (cancelled || event.payload?.source === 'main') return;
        setContextMenu(null);
        setDockMoreOpen(false);
        setDockExpanded(false);
      });
      unlistenPopupBlocked = await listen<{ tabId?: string; url?: string }>(
        'browser:popup_blocked',
        (event) => {
          if (cancelled || !event.payload?.url) return;
          const targetUrl = event.payload.url;
          const openerId = event.payload.tabId || dockSyncRef.current.activeTabId;
          blockedCount += 1;
          if (blockedResetTimer) clearTimeout(blockedResetTimer);
          blockedResetTimer = setTimeout(() => {
            blockedCount = 0;
          }, 8000);
          const msg =
            blockedCount > 1 ? `팝업이 ${blockedCount}건 차단되었습니다` : '팝업이 차단되었습니다';
          showToast(msg, '열기', () => {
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
  }, [
    isTauriEnv,
    clearUnreadCompleted,
    dismissFeedbackToast,
    dismissShellToast,
    revealDockNow,
    scheduleDockHide,
    setContextMenu,
    setDockExpanded,
    setIsLoadingPage,
    setPinned,
    setReaderTabId,
    setSwitcherViaCtrlTab,
    setTabSwitcherOpen,
    showToast,
  ]);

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
          setResolvedTheme(event.payload.resolvedTheme);
          document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
        },
      );
    })();
    return () => {
      cancelled = true;
      unlistenTheme?.();
    };
  }, [isTauriEnv, setResolvedTheme]);

  useEffect(() => {
    if (!isTauriEnv) return;
    document.documentElement.setAttribute('data-theme', darkMode ? 'dark' : 'light');
  }, [isTauriEnv, darkMode]);

  const emitSplitBarStates = useCallback(() => {
    if (!isTauriEnv || !splitTabId) return;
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
      title: formatTitle(leftTab),
      focused: focusedPane === 'left',
      darkMode,
    }).catch(() => {});
    void emitTo('split_bar_right', 'browser:split_bar_state', {
      pane: 'right',
      title: formatTitle(rightTab),
      focused: focusedPane === 'right',
      darkMode,
    }).catch(() => {});
  }, [isTauriEnv, splitTabId, leftTab, rightTab, focusedPane, darkMode]);

  const splitBarCallbacksRef = useRef({ emitSplitBarStates, handleOpenSplitPicker });
  splitBarCallbacksRef.current = { emitSplitBarStates, handleOpenSplitPicker };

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
        const cur = dockSyncRef.current;
        if (command === 'focus') {
          setFocusedPane(pane);
          if (cur.splitTabId) {
            void cur.bindings?.onToggleSplitView?.(
              true,
              cur.splitTabId,
              cur.splitRatio / 100,
              pane,
            );
          }
        } else if (command === 'openPicker') {
          splitBarCallbacksRef.current.handleOpenSplitPicker(pane);
        } else if (command === 'swap') {
          cur.browserActions.handleSwapSplitPanes();
        } else if (command === 'close') {
          cur.browserActions.handleCloseSplitPane(pane);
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
  }, [isTauriEnv, setFocusedPane]);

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
    activeTabId ? s.themeColorByTab[activeTabId] : undefined,
  );
  const activeUrl = activeTab?.url ?? '';
  const isActiveInternalPage = activeUrl.startsWith('glance://') || activeUrl === 'about:blank';

  return (
    <div
      style={{ ...themeVars, fontFamily: '"Pretendard Variable", "Inter", -apple-system, sans-serif' }}
      onClick={handleShellRootClick}
      onPointerDown={handleShellPointerDown}
      className="h-screen w-screen pt-[28px] overflow-hidden flex flex-col bg-[var(--bg-frame)] text-[var(--text-primary)] select-none"
    >
      <AdaptiveAppHeader
        themeColor={activeTabThemeColor}
        darkMode={darkMode}
        isInternalPage={isActiveInternalPage}
        alwaysOnTop={pinned}
        onUnpinAlwaysOnTop={() => {
          void bindings?.onToggleAlwaysOnTop?.(false);
          void bindings?.onUpdateSettings?.({ alwaysOnTop: false });
          setPinned(false);
        }}
      />
      {activeBoostCss && <style>{activeBoostCss}</style>}

      {!isTauriEnv &&
        (isLoadingPage ||
          Boolean(loadingByTab?.[activeTabId]) ||
          Boolean(splitTabId && loadingByTab?.[splitTabId])) && (
          <div
            data-testid="frame-loading-bar"
            className="pointer-events-none fixed top-0 left-0 right-0 z-50 h-[4px] bg-[#2563EB] animate-pulse"
          />
        )}

      <div
        ref={(el) => {
          mainStageRef.current = el;
          if (bindings?.viewportRef) bindings.viewportRef.current = el;
        }}
        className="glance-root flex-1 flex min-h-0 relative"
      >
        {splitTabId && rightTab ? (
          <>
            {renderPane('left', leftTab, { width: `calc(${splitRatio}% - 3px)`, flexShrink: 0 })}
            <div
              data-testid="split-divider"
              onMouseDown={() => setIsSplitResizing(true)}
              title="드래그하여 분할 비율 조절"
              className="w-[6px] bg-[var(--ring-subtle)] flex items-center justify-center cursor-col-resize group shrink-0"
            >
              <div
                className={`w-[2px] rounded-full transition-all ${
                  isSplitResizing
                    ? 'h-20 bg-[#2563EB]'
                    : 'h-12 bg-[var(--text-muted)]/60 group-hover:bg-[var(--text-primary)]/80'
                }`}
              />
            </div>
            {renderPane('right', rightTab, { flex: 1 })}
          </>
        ) : (
          renderPane('left', leftTab, { flex: 1 })
        )}

        {tabSwitcherOpen && (
          <TabSwitcherOverlay
            tabs={tabs}
            groups={groups}
            closedTabs={closedTabs}
            activeTabId={activeTabId}
            leftTabId={leftTabId}
            splitTabId={splitTabId}
            thumbnails={thumbnailDataByTab}
            thumbnailStatusByTab={thumbnailStatusByTab}
            loadingByTab={loadingByTab}
            splitPickerTargetPane={splitPickerTargetPane}
            openedViaCtrlTab={switcherViaCtrlTab}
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

        {dockAutoHide && !tabSwitcherOpen && (
          <div
            data-testid="dock-reveal-hotspot"
            onMouseEnter={revealDockNow}
            onMouseMove={revealDockNow}
            className="fixed bottom-0 left-0 right-0 h-5 z-50"
          />
        )}

        {!isTauriEnv && (
          <FloatingDock
            activeDownload={activeDownload}
            activeTab={activeTab}
            activeTabId={activeTabId}
            addressDraft={addressDraft}
            addressInputRef={addressInputRef}
            assignActivePaneTab={browserActions.assignActivePaneTab}
            autocompleteData={autocompleteData}
            bindings={{
              ...bindings,
              dockDownloadProgress,
              hasUnreadCompletedDownload,
              onClearUnreadDownload: clearUnreadCompleted,
              findResult,
              translatedByTab,
            }}
            dockExpanded={dockExpanded}
            dockMoreOpen={dockMoreOpen}
            dockVisible={dockVisible}
            domainHovered={domainHovered}
            findBarOpen={findBarOpen}
            findQuery={findQuery}
            handleNewTab={browserActions.handleNewTab}
            handleRefresh={browserActions.handleRefresh}
            handleReopenClosedTab={browserActions.handleReopenClosedTab}
            handleToggleSplitMode={browserActions.handleToggleSplitMode}
            handleToggleTranslate={browserActions.handleToggleTranslate}
            isLoadingPage={isLoadingPage}
            navigateToUrl={browserActions.navigateToUrl}
            openInternalTab={browserActions.openInternalTab}
            pinned={pinned}
            revealDockNow={revealDockNow}
            scheduleDockHide={scheduleDockHide}
            setAddressDraft={setAddressDraft}
            setAiStage={setAiStage}
            setCmdAiMode={setCmdAiMode}
            setDockExpanded={setDockExpanded}
            setDockMoreOpen={setDockMoreOpen}
            setDomainHovered={setDomainHovered}
            setFindBarOpen={setFindBarOpen}
            setFindQuery={setFindQuery}
            setIsLoadingPage={setIsLoadingPage}
            setPinned={setPinned}
            setSuggestionIdx={setSuggestionIdx}
            setSwitcherViaCtrlTab={setSwitcherViaCtrlTab}
            setTabSwitcherOpen={setTabSwitcherOpen}
            showToast={showToast}
            splitTabId={splitTabId}
            suggestionIdx={suggestionIdx}
            tabs={tabs}
          />
        )}
      </div>

      {!bindings?.isTauri && (
        <AiFloatingOverlay
          activeTabId={activeTabId}
          bindings={bindings}
          allInterviewAnswered={allInterviewAnswered}
          setInterviewAnswers={setInterviewAnswers}
          activateAiMode={richEditor.activateAiMode}
          activeTab={activeTab}
          aiContainerRef={aiContainerRef}
          aiContainerWidth={aiContainerWidth}
          aiPos={aiPos}
          aiPositionStyle={aiPositionStyle}
          aiStage={aiStage}
          aiSweepKey={aiSweepKey}
          apiConfigured={apiConfigured}
          clearRichEditor={richEditor.clearRichEditor}
          cmdAiMode={cmdAiMode}
          cmdInputRef={richEditor.cmdInputRef}
          cmdQuery={cmdQuery}
          cmdSelectedIdx={cmdSelectedIdx}
          commandSearchItems={commandSearchItems}
          editorHasContent={richEditor.editorHasContent}
          errorOrAborted={errorOrAborted}
          focusedPane={focusedPane}
          handleAbortAi={aiDemo.handleAbortAi}
          handleDragAiStart={handleDragAiStart}
          handleExecuteCommandItem={handleExecuteCommandItem}
          handleResetAiConversation={aiDemo.handleResetAiConversation}
          handleRichEditorInput={richEditor.handleRichEditorInput}
          handleSubmitAiPrompt={aiDemo.handleSubmitAiPrompt}
          insertInlineChip={richEditor.insertInlineChip}
          interviewAnswers={interviewAnswers}
          interviewPrompt={interviewPrompt}
          isDraggingAi={isDraggingAi}
          isProtectedActive={isProtectedActive}
          isResultReceded={isResultReceded}
          isRunningPlan={isRunningPlan}
          lastRunRef={aiDemo.lastRunRef}
          mentionItems={richEditor.mentionItems}
          mentionMenuOpen={richEditor.mentionMenuOpen}
          mentionSelectedIdx={richEditor.mentionSelectedIdx}
          openInternalTab={browserActions.openInternalTab}
          planPrompt={planPrompt}
          planSteps={shellPlanSteps}
          primaryProvider={primaryProvider}
          protectedOneTimeAllowed={protectedOneTimeAllowed}
          resultContent={resultContent}
          richEditorRef={richEditor.richEditorRef}
          setAiStage={setAiStage}
          setCapturePane={setCapturePane}
          setCmdAiMode={setCmdAiMode}
          setCmdQuery={setCmdQuery}
          setCmdSelectedIdx={setCmdSelectedIdx}
          setErrorOrAborted={setErrorOrAborted}
          setMentionFilter={richEditor.setMentionFilter}
          setMentionMenuOpen={richEditor.setMentionMenuOpen}
          setMentionSelectedIdx={richEditor.setMentionSelectedIdx}
          setPlanSteps={setShellPlanSteps}
          setProtectedOneTimeAllowed={setProtectedOneTimeAllowed}
          setResultFocused={setResultFocused}
          setStatusChecklistOpen={setStatusChecklistOpen}
          showToast={showToast}
          splitTabId={splitTabId}
          statusChecklistOpen={statusChecklistOpen}
          statusStep={statusStep}
          syncEditorState={richEditor.syncEditorState}
        />
      )}
      <HitlInlineOverlay
        aiCursor={aiCursor}
        handleAbortAi={aiDemo.handleAbortAi}
        handleApproveInlineAction={aiDemo.handleApproveInlineAction}
        handleRejectInlineAction={aiDemo.handleRejectInlineAction}
        inlineApproval={inlineApproval}
        setInlineApproval={setInlineApproval}
      />
      <MiniPopupPreviewOverlay
        preview={miniPreview}
        backdropSnapshotUrl={thumbnailDataByTab?.[activeTabId]}
        onBeforePromote={() =>
          isTauriEnv ? browserApi.hidePreview({ suppressAutoFeedback: true }) : undefined
        }
        onClose={handleCloseMiniPreview}
        onPromoteToTab={handlePromoteMiniPreview}
      />
      {!isTauriEnv && <ToastBanner toast={shellToast} onDismiss={dismissShellToast} />}
    </div>
  );
}
export default AppShell;
