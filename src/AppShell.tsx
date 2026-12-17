import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Unit6PublishingBindings } from './shared/types/publishingBindings';
import { getThemeVars } from './shared/constants/designTokens';
import { ToastBanner, type ToastState } from './shared/components/ToastBanner';
import { useGlobalShellShortcuts } from './shared/hooks/useGlobalShellShortcuts';
import {
  INITIAL_GROUPS,
  INITIAL_TABS,
  LOCAL_BOOKMARKS,
  LOCAL_HISTORY,
  INITIAL_DOWNLOADS,
  INITIAL_BOOSTS,
  INTERVIEW_QUESTIONS,
  DEFAULT_PLAN_STEPS,
} from './shared/constants/publishingMockData';
import { TabSwitcherOverlay } from './features/browser/components/TabSwitcherOverlay';
import { MiniPopupPreviewOverlay } from './features/browser/components/MiniPopupPreviewOverlay';
import { FloatingDock } from './features/browser/components/FloatingDock';
import { WebViewPaneContent } from './features/browser/components/WebViewPaneContent';
import { useBrowserShellSync } from './features/browser/hooks/useBrowserShellSync';
import { useBrowserShellActions } from './features/browser/hooks/useBrowserShellActions';
import { SettingsInternalPage } from './features/settings/components/SettingsInternalPage';
import { DownloadsInternalPage } from './features/downloads/components/DownloadsInternalPage';
import { AiFloatingOverlay } from './features/ai_overlay/components/AiFloatingOverlay';
import { useAiRichEditor } from './features/ai_overlay/hooks/useAiRichEditor';
import { useAiOverlaySync } from './features/ai_overlay/hooks/useAiOverlaySync';
import { useAiOverlayDemo } from './features/ai_overlay/hooks/useAiOverlayDemo';
import { HitlInlineOverlay } from './features/hitl/components/HitlInlineOverlay';
import { useHitlSync } from './features/hitl/hooks/useHitlSync';

/**
 * Glance 최상위 UI 조립 Shell (`browser`, `downloads`, `settings`, `ai_overlay`, `hitl` 통합).
 */
export function AppShell({ bindings }: { bindings?: Unit6PublishingBindings } = {}) {
  const [darkMode, setDarkMode] = useState(false);
  const [isDefaultBrowser, setIsDefaultBrowser] = useState(false);
  const [dockAutoHide, setDockAutoHide] = useState(false);
  const [dockRevealed, setDockRevealed] = useState(true);
  const [pinned, setPinned] = useState(false);
  const [primaryProvider, setPrimaryProvider] = useState('K-EXAONE 2.5');
  const [apiConfigured, setApiConfigured] = useState(true);
  const [visionAutoSwitch, setVisionAutoSwitch] = useState(true);
  const [distractionFreeEnabled, setDistractionFreeEnabled] = useState(true);
  const [distractionExceptions, setDistractionExceptions] = useState<string[]>(['github.com']);
  const [boosts, setBoosts] = useState<any[]>(INITIAL_BOOSTS);

  const [groups, setGroups] = useState<any[]>(INITIAL_GROUPS);
  const [tabs, setTabs] = useState<any[]>(INITIAL_TABS);
  const [closedTabs, setClosedTabs] = useState<any[]>([]);
  const [leftTabId, setLeftTabId] = useState('tab-article');
  const [splitTabId, setSplitTabId] = useState<string | null>(null);
  const [focusedPane, setFocusedPane] = useState<'left' | 'right'>('left');
  const [splitRatio, setSplitRatio] = useState(50);
  const [isSplitResizing, setIsSplitResizing] = useState(false);
  const [splitBubblePos, setSplitBubblePos] = useState<Record<string, { x: number; y: number } | null>>({
    left: null,
    right: null,
  });
  const [draggingBubblePane, setDraggingBubblePane] = useState<string | null>(null);
  const [isLoadingPage, setIsLoadingPage] = useState(false);
  const [readerTabId, setReaderTabId] = useState<string | null>(null);

  const [dockExpanded, setDockExpanded] = useState(false);
  const [dockMoreOpen, setDockMoreOpen] = useState(false);
  const [domainHovered, setDomainHovered] = useState(false);
  const [addressDraft, setAddressDraft] = useState('');
  const [suggestionIdx, setSuggestionIdx] = useState(0);
  const [tabSwitcherOpen, setTabSwitcherOpen] = useState(false);
  const [tabThumbnails, setTabThumbnails] = useState<Record<string, string>>({});
  const [switcherViaCtrlTab, setSwitcherViaCtrlTab] = useState(false);
  const [miniPreview, setMiniPreview] = useState<any>(null);
  const [findBarOpen, setFindBarOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [contextMenu, setContextMenu] = useState<any>(null);
  const [selectionPopup, setSelectionPopup] = useState<any>(null);
  const [downloads, setDownloads] = useState<any[]>(INITIAL_DOWNLOADS);
  const dockHideTimerRef = useRef<any>(null);

  const [aiStage, setAiStage] = useState('closed');
  const [cmdAiMode, setCmdAiMode] = useState(false);
  const [aiSweepKey, setAiSweepKey] = useState(0);
  const [cmdQuery, setCmdQuery] = useState('');
  const [cmdSelectedIdx, setCmdSelectedIdx] = useState(0);
  const [protectedOneTimeAllowed, setProtectedOneTimeAllowed] = useState(false);

  const [aiPos, setAiPos] = useState<{ x: number; y: number } | null>(null);
  const [isDraggingAi, setIsDraggingAi] = useState(false);
  const [capturePane, setCapturePane] = useState<string | null>(null);
  const [captureRect, setCaptureRect] = useState<any>(null);
  const [capturedClip, setCapturedClip] = useState<any>(null);

  const [interviewPrompt, setInterviewPrompt] = useState('');
  const [interviewAnswers, setInterviewAnswers] = useState<Record<string, any>>({});
  const [planPrompt, setPlanPrompt] = useState('');
  const [planSteps, setPlanSteps] = useState<any[]>(DEFAULT_PLAN_STEPS);
  const [isRunningPlan, setIsRunningPlan] = useState(false);
  const [statusChecklistOpen, setStatusChecklistOpen] = useState(false);
  const [statusStep, setStatusStep] = useState({ key: 0, text: '대기 중...' });
  const [resultContent, setResultContent] = useState<any>(null);
  const [resultFocused, setResultFocused] = useState(true);
  const [aiCursor, setAiCursor] = useState<any>(null);
  const [inlineApproval, setInlineApproval] = useState<any>(null);
  const [errorOrAborted, setErrorOrAborted] = useState<any>(null);

  const [mockEmail, setMockEmail] = useState('');
  const [mockFrequency, setMockFrequency] = useState('주간 요약');
  const [toast, setToast] = useState<ToastState | null>(null);

  const mainStageRef = useRef<HTMLDivElement | null>(null);
  const leftPaneRef = useRef<HTMLElement | null>(null);
  const rightPaneRef = useRef<HTMLElement | null>(null);
  const addressInputRef = useRef<HTMLInputElement | null>(null);
  const aiContainerRef = useRef<HTMLDivElement | null>(null);
  const targetEmailRef = useRef<HTMLDivElement | null>(null);
  const targetSelectRef = useRef<HTMLDivElement | null>(null);
  const timersRef = useRef<any[]>([]);
  const rafRef = useRef<number | null>(null);

  const leftTab = tabs.find((t) => t.id === leftTabId) || tabs[0];
  const rightTab = splitTabId ? tabs.find((t) => t.id === splitTabId) || null : null;
  const activeTab = focusedPane === 'right' && rightTab ? rightTab : leftTab;
  const activeTabId = activeTab.id;

  const isProtectedActive =
    (Boolean(activeTab?.isProtected) ||
      (Boolean(bindings?.isTauri) && bindings?.aiOverlay?.overlayState === 'Protected')) &&
    !protectedOneTimeAllowed;
  const activeDownload = downloads.find((d) => d.status === 'downloading');

  const showToast = useCallback(
    (message: string, actionLabel: string | null = null, onAction: (() => void) | null = null) => {
      setToast({ id: Date.now(), message, actionLabel, onAction });
    },
    [],
  );

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((id) => clearTimeout(id));
    timersRef.current = [];
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  useEffect(() => () => clearTimers(), [clearTimers]);

  useEffect(() => {
    if (!activeTab) return;
    setAddressDraft(activeTab.url);
    setSelectionPopup(null);
    setContextMenu(null);
    setProtectedOneTimeAllowed(false);
    const isSyncedTabValid =
      !bindings?.isTauri ||
      !bindings?.syncedTabs ||
      bindings.syncedTabs.some((t) => t.id === activeTab.id);
    if (activeTab.groupId && isSyncedTabValid) {
      setGroups((prev) =>
        prev.map((g) => (g.id === activeTab.groupId ? { ...g, lastActiveTabId: activeTab.id } : g)),
      );
    }
  }, [activeTabId]);

  useEffect(() => {
    if (!dockAutoHide) {
      clearTimeout(dockHideTimerRef.current);
      setDockRevealed(true);
    } else {
      setDockRevealed(false);
    }
  }, [dockAutoHide]);

  const revealDockNow = useCallback(() => {
    clearTimeout(dockHideTimerRef.current);
    setDockRevealed(true);
  }, []);

  const scheduleDockHide = useCallback(() => {
    if (!dockAutoHide || dockExpanded || dockMoreOpen) return;
    clearTimeout(dockHideTimerRef.current);
    dockHideTimerRef.current = setTimeout(() => setDockRevealed(false), 400);
  }, [dockAutoHide, dockExpanded, dockMoreOpen]);

  const handleClearCapturedClip = useCallback(() => {
    setCapturedClip((prev: any) => (prev ? null : prev));
  }, []);

  const {
    cmdInputRef,
    richEditorRef,
    editorHasContent,
    mentionMenuOpen,
    setMentionMenuOpen,
    setMentionFilter,
    mentionSelectedIdx,
    setMentionSelectedIdx,
    mentionItems,
    syncEditorState,
    insertInlineChip,
    parseRichEditor,
    clearRichEditor,
    activateAiMode,
    handleRichEditorInput,
  } = useAiRichEditor({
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
    insertInlineChip,
    setApiConfigured,
    setAiStage,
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

  useHitlSync({
    isTauri: bindings?.isTauri,
    hitl: bindings?.hitl,
    setAiCursor,
    setInlineApproval,
  });

  const { autocompleteData } = useBrowserShellSync({
    bindings,
    mainStageRef,
    activeTab,
    activeTabId,
    tabs,
    dockExpanded,
    addressDraft,
    tabSwitcherOpen,
    miniPreview,
    readerTabId,
    dockMoreOpen,
    contextMenu,
    setDarkMode,
    setDockAutoHide,
    setPinned,
    setDistractionFreeEnabled,
    setDownloads,
    setGroups,
    setTabs,
    setLeftTabId,
    setSplitTabId,
    setFocusedPane,
    setSplitRatio,
    setMiniPreview,
    setReaderTabId,
    setPrimaryProvider,
    setApiConfigured,
    setTabThumbnails,
  });

  const {
    handleRefresh,
    assignActivePaneTab,
    handleToggleSplitMode,
    handleSwapSplitPanes,
    handleCloseSplitPane,
    handleNewTab,
    handleCloseTab,
    handleReopenClosedTab,
    openInternalTab,
    navigateToUrl,
    handleToggleTranslate,
    triggerSampleDownload,
    getPaneRef,
    handlePaneContextMenu,
    handlePaneMouseUp,
    handleCaptureMouseDown,
    handleBubbleDragStart,
  } = useBrowserShellActions({
    bindings,
    tabs,
    closedTabs,
    leftTabId,
    splitTabId,
    focusedPane,
    activeTab,
    activeTabId,
    splitRatio,
    isSplitResizing,
    readerTabId,
    capturePane,
    mainStageRef,
    leftPaneRef,
    rightPaneRef,
    addressInputRef,
    timersRef,
    revealDockNow,
    showToast,
    activateAiMode,
    insertInlineChip,
    setTabs,
    setClosedTabs,
    setLeftTabId,
    setSplitTabId,
    setFocusedPane,
    setSplitRatio,
    setIsSplitResizing,
    setReaderTabId,
    setIsLoadingPage,
    setDockMoreOpen,
    setContextMenu,
    setTabSwitcherOpen,
    setDockExpanded,
    setAddressDraft,
    setDownloads,
    setSelectionPopup,
    setCapturePane,
    setCaptureRect,
    setCapturedClip,
    setAiStage,
    setSplitBubblePos,
    setDraggingBubblePane,
  });

  const {
    lastRunRef,
    handleAbortAi,
    handleResetAiConversation,
    startCursorActionFlow,
    handleApproveInlineAction,
    handleRejectInlineAction,
    executeResultFlow,
    simulateErrorFlow,
    handleSubmitAiPrompt,
  } = useAiOverlayDemo({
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
  });

  const handleDragAiStart = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const el = aiContainerRef.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const offsetX = e.clientX - box.left;
    const offsetY = e.clientY - box.top;
    setIsDraggingAi(true);
    const onMove = (mv: MouseEvent) => {
      const nextX = Math.min(Math.max(12, mv.clientX - offsetX), Math.max(12, window.innerWidth - box.width - 12));
      const nextY = Math.min(Math.max(12, mv.clientY - offsetY), Math.max(12, window.innerHeight - 72));
      setAiPos({ x: nextX, y: nextY });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setIsDraggingAi(false);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const commandSearchItems = useMemo(() => {
    if (cmdAiMode) return [];
    const q = cmdQuery.trim().toLowerCase();
    const browserActions = [
      { id: 'translate', label: activeTab?.translated ? '원문 보기' : '페이지 번역', sub: '브라우저 액션', badge: '실행' },
      { id: 'reader', label: '리더 모드 전환', sub: '브라우저 액션', badge: '실행' },
      { id: 'split', label: '2분할 화면 전환', sub: '브라우저 액션', badge: '실행' },
      { id: 'distraction-exception', label: '방해 요소 숨기기 예외 추가', sub: '브라우저 액션', badge: '실행' },
      { id: 'boosts', label: 'Boosts 실행 및 관리', sub: '브라우저 액션', badge: '실행' },
      { id: 'external', label: '외부 기본 브라우저로 열기', sub: '브라우저 액션', badge: '실행' },
      { id: 'settings', label: '설정 열기', sub: '브라우저 액션', badge: '실행' },
    ];
    const openTabItems = tabs
      .filter((t) => !q || t.title.toLowerCase().includes(q) || (t.domain || '').toLowerCase().includes(q))
      .map((t) => ({ id: `tab-${t.id}`, kind: 'tab', tabId: t.id, label: t.title, sub: t.domain || t.url, badge: '열린 탭' }));
    const actionItems = browserActions
      .filter((a) => !q || a.label.toLowerCase().includes(q) || a.sub.toLowerCase().includes(q))
      .map((a) => ({ id: `act-${a.id}`, kind: 'action', actionId: a.id, label: a.label, sub: a.sub, badge: a.badge }));
    const localItems = [...LOCAL_BOOKMARKS, ...LOCAL_HISTORY]
      .filter((b) => q && (b.title.toLowerCase().includes(q) || b.url.toLowerCase().includes(q)))
      .slice(0, 3)
      .map((b) => ({ id: `loc-${b.id}`, kind: 'url', url: b.url, label: b.title, sub: b.domain, badge: b.kind }));
    return [...actionItems.slice(0, 5), ...openTabItems.slice(0, 3), ...localItems];
  }, [cmdQuery, cmdAiMode, tabs, activeTab]);

  useEffect(() => {
    setCmdSelectedIdx(0);
  }, [cmdQuery, cmdAiMode]);

  const handleExecuteCommandItem = (item: any) => {
    if (item.kind === 'tab') {
      assignActivePaneTab(item.tabId);
      setAiStage('closed');
    } else if (item.kind === 'url') {
      navigateToUrl(item.url);
      setAiStage('closed');
    } else if (item.kind === 'action') {
      const id = item.actionId;
      if (id === 'translate') handleToggleTranslate(activeTabId);
      else if (id === 'reader') {
        if (readerTabId) {
          void bindings?.onCloseReader?.();
          setReaderTabId(null);
        } else {
          void bindings?.onOpenReader?.(activeTabId);
          setReaderTabId(activeTabId);
        }
      } else if (id === 'split') handleToggleSplitMode();
      else if (id === 'distraction-exception') {
        if (activeTab.domain && !distractionExceptions.includes(activeTab.domain)) {
          setDistractionExceptions((prev) => [...prev, activeTab.domain]);
          showToast(`${activeTab.domain}을(를) 방해 요소 숨기기 예외에 추가했습니다.`);
        }
      } else if (id === 'boosts' || id === 'settings') openInternalTab('settings');
      else if (id === 'external') showToast(`외부 기본 브라우저로 ${activeTab.domain}을(를) 열었습니다.`);
      setAiStage('closed');
    }
  };

  useGlobalShellShortcuts({
    bindings,
    activeTab,
    activeTabId,
    tabSwitcherOpen,
    miniPreview,
    findBarOpen,
    inlineApproval,
    mentionMenuOpen,
    aiStage,
    readerTabId,
    capturePane,
    contextMenu,
    dockExpanded,
    dockMoreOpen,
    addressInputRef,
    setMiniPreview,
    setFindBarOpen,
    setMentionMenuOpen,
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
    handleAbortAi,
    handleCloseTab,
    handleReopenClosedTab,
    handleNewTab,
    openInternalTab,
    handleRefresh,
    handleToggleSplitMode,
  });

  const themeVars = getThemeVars(darkMode);
  const dockVisible = !tabSwitcherOpen && !miniPreview && (!dockAutoHide || dockRevealed || dockExpanded || dockMoreOpen);
  const activeBoostCss = useMemo(
    () =>
      boosts
        .filter((b) => b.isEnabled && activeTab?.domain?.includes(b.domainPattern))
        .map((b) => b.customCss)
        .join('\n'),
    [boosts, activeTab],
  );
  const allInterviewAnswered = Boolean(interviewAnswers.format && interviewAnswers.depth && interviewAnswers.tone);
  const aiContainerWidth = aiStage === 'status' ? 290 : aiStage === 'result' ? 430 : cmdAiMode ? 580 : 540;
  const aiPositionStyle = aiPos
    ? { left: aiPos.x, top: aiPos.y, transform: 'none' }
    : { left: '50%', top: aiStage === 'status' ? 18 : 72, transform: 'translateX(-50%)' };
  const isResultReceded = aiStage === 'result' && !resultFocused;

  const handleRootClick = () => {
    setContextMenu(null);
    setDockMoreOpen(false);
    setMentionMenuOpen(false);
  };

  const handleFocusPane = (pane: 'left' | 'right') => {
    setFocusedPane(pane);
    if (aiStage === 'result') setResultFocused(false);
  };

  const handleAskSelectionQuote = (text: string) => {
    const snippet = text.length > 26 ? `${text.slice(0, 26)}...` : text;
    setSelectionPopup(null);
    setAiStage('command');
    activateAiMode('');
    setTimeout(() => insertInlineChip('quote', `인용: ${snippet}`), 50);
    window.getSelection()?.removeAllRanges();
  };

  const handleExitReader = () => {
    void bindings?.onCloseReader?.();
    setReaderTabId(null);
  };

  const handleOpenPreviewFromMenu = (tab: any) => {
    void bindings?.onOpenPreview?.(tab.url);
    setMiniPreview({ title: tab.title, domain: tab.domain, url: tab.url });
  };

  const handleToggleReaderMode = (tabId: string) => {
    if (readerTabId === tabId) {
      void bindings?.onCloseReader?.();
      setReaderTabId(null);
    } else {
      void bindings?.onOpenReader?.(tabId);
      setReaderTabId(tabId);
    }
  };

  const handleAskAiFromMenu = () => {
    setAiStage('command');
    activateAiMode('');
  };

  const handleOpenShiftPreview = (previewUrl: string) => {
    void bindings?.onOpenPreview?.(previewUrl);
    setMiniPreview({ title: 'Tauri v2 WebView2 컴포지션 아키텍처 문서', domain: 'docs.tauri.app', url: previewUrl });
  };

  const handleToggleAudioPlaying = (tabId: string) => {
    setTabs((prev) => prev.map((t) => (t.id === tabId ? { ...t, audioPlaying: !t.audioPlaying } : t)));
  };

  const handleToggleMuteTab = (tabId: string) => {
    void bindings?.onToggleMuteTab?.(tabId);
    setTabs((prev) => prev.map((t) => (t.id === tabId ? { ...t, muted: !t.muted } : t)));
  };

  const handleTestProviderConnection = () => {
    const providerType = primaryProvider.toLowerCase().includes('gemini')
      ? 'gemini'
      : primaryProvider.toLowerCase().includes('ollama')
        ? 'ollama'
        : 'openai_compat';
    void bindings?.onTestProviderConnection?.({ providerType, model: primaryProvider });
  };

  const handleUpdateDistractionExceptions = (val: string[] | ((prev: string[]) => string[])) => {
    const nextList = typeof val === 'function' ? val(distractionExceptions) : val;
    void bindings?.onUpdateSettings?.({ adblockExceptions: nextList });
    setDistractionExceptions(nextList);
  };

  const handleSavePrimaryProvider = (val: string) => {
    const providerType = val.toLowerCase().includes('gemini')
      ? 'gemini'
      : val.toLowerCase().includes('ollama')
        ? 'ollama'
        : 'openai_compat';
    void bindings?.onSaveProvider?.({ providerType, model: val, setActive: true });
    setPrimaryProvider(val);
  };

  const handleClearData = (opts: { cookies?: boolean; cache?: boolean; history?: boolean }) => {
    void bindings?.onClearBrowsingData?.({
      clearCookies: Boolean(opts.cookies),
      clearCache: Boolean(opts.cache),
      clearHistory: Boolean(opts.history),
    });
    const cleared = [opts.cookies && '쿠키', opts.cache && '캐시', opts.history && '방문 기록'].filter(Boolean).join(', ');
    showToast(`${cleared} 데이터를 초기화했습니다.`);
  };

  const renderSettingsSlot = (tabId: string) => (
    <SettingsInternalPage
      isDefaultBrowser={isDefaultBrowser}
      setIsDefaultBrowser={(val: boolean) => {
        if (val) void bindings?.onOpenDefaultBrowserSettings?.();
        setIsDefaultBrowser(val);
      }}
      darkMode={darkMode}
      setDarkMode={(val: boolean) => {
        void bindings?.onUpdateSettings?.({ theme: val ? 'dark' : 'light' });
        setDarkMode(val);
      }}
      dockAutoHide={dockAutoHide}
      setDockAutoHide={(val: boolean) => {
        void bindings?.onUpdateSettings?.({ dockAutoHide: val });
        setDockAutoHide(val);
      }}
      pinned={pinned}
      setPinned={(val: boolean) => {
        void bindings?.onToggleAlwaysOnTop?.(val);
        setPinned(val);
      }}
      primaryProvider={primaryProvider}
      setPrimaryProvider={handleSavePrimaryProvider}
      apiConfigured={apiConfigured}
      setApiConfigured={setApiConfigured}
      visionAutoSwitch={visionAutoSwitch}
      setVisionAutoSwitch={(val: boolean) => {
        void bindings?.onUpdateSettings?.({ autoSwitchVision: val });
        setVisionAutoSwitch(val);
      }}
      distractionFreeEnabled={distractionFreeEnabled}
      setDistractionFreeEnabled={(val: boolean) => {
        void bindings?.onUpdateSettings?.({ adblockEnabled: val });
        setDistractionFreeEnabled(val);
      }}
      distractionExceptions={distractionExceptions}
      setDistractionExceptions={handleUpdateDistractionExceptions}
      boosts={boosts}
      setBoosts={setBoosts}
      onClearBrowsingData={handleClearData}
      onTestConnection={handleTestProviderConnection}
      onUpsertBoost={(boost: any) => void bindings?.onUpsertBoost?.(boost)}
      onDeleteBoost={(id: string) => void bindings?.onDeleteBoost?.(id)}
      syncedProviders={bindings?.syncedProviders}
      blockedDomains={bindings?.syncedBlockedDomains}
      onUpsertBlockedDomain={(domainPattern: string, isEnabled: boolean) =>
        void bindings?.onUpsertBlockedDomain?.(domainPattern, isEnabled)
      }
      onDeleteBlockedDomain={(id: string) => void bindings?.onDeleteBlockedDomain?.(id)}
      sitePermissions={bindings?.syncedSitePermissions}
      onUpsertSitePermission={(domain: string, permissionType: any, decision: any) =>
        void bindings?.onUpsertSitePermission?.(domain, permissionType, decision)
      }
      onClosePage={() => handleCloseTab(tabId)}
      showToast={showToast}
    />
  );

  const renderDownloadsSlot = (tabId: string) => (
    <DownloadsInternalPage
      downloads={downloads}
      onTriggerSampleDownload={triggerSampleDownload}
      onCancelDownload={(id: string) => {
        void bindings?.onCancelDownload?.(id);
        setDownloads((prev) => prev.map((d) => (d.id === id ? { ...d, status: 'cancelled' } : d)));
        showToast('다운로드를 취소했습니다.');
      }}
      onOpenDownload={(dl: any) => {
        void bindings?.onOpenDownload?.(dl.id);
        showToast(`${dl.filename} 파일을 열었습니다.`);
      }}
      onOpenFolder={(dl: any) => {
        void bindings?.onOpenDownloadFolder?.(dl.id);
        showToast(`${dl.filename}이(가) 저장된 폴더를 열었습니다.`);
      }}
      onRemoveDownload={(id: string) => {
        void bindings?.onRemoveDownload?.(id);
        setDownloads((prev) => prev.filter((d) => d.id !== id));
      }}
      onClearAll={() => {
        void bindings?.onClearDownloadHistory?.();
        setDownloads((prev) => prev.filter((d) => d.status === 'downloading'));
        showToast('완료된 다운로드 기록을 비웠습니다.');
      }}
      onClosePage={() => handleCloseTab(tabId)}
    />
  );

  const renderPane = (pane: 'left' | 'right', tab: any, paneStyle: React.CSSProperties) => (
    <WebViewPaneContent
      key={pane}
      pane={pane}
      tab={tab}
      paneStyle={paneStyle}
      paneRef={getPaneRef(pane)}
      bindings={bindings}
      splitTabId={splitTabId}
      focusedPane={focusedPane}
      splitRatio={splitRatio}
      splitBubblePos={splitBubblePos}
      draggingBubblePane={draggingBubblePane}
      pinned={pinned}
      readerTabId={readerTabId}
      tabSwitcherOpen={tabSwitcherOpen}
      selectionPopup={selectionPopup}
      capturePane={capturePane}
      captureRect={captureRect}
      capturedClip={capturedClip}
      contextMenu={contextMenu}
      mockEmail={mockEmail}
      mockFrequency={mockFrequency}
      aiCursor={aiCursor}
      aiStage={aiStage}
      inlineApproval={inlineApproval}
      targetEmailRef={targetEmailRef}
      targetSelectRef={targetSelectRef}
      settingsSlot={renderSettingsSlot(tab.id)}
      downloadsSlot={renderDownloadsSlot(tab.id)}
      onFocusPane={handleFocusPane}
      onPaneContextMenu={handlePaneContextMenu}
      onPaneMouseUp={handlePaneMouseUp}
      onBubbleDragStart={handleBubbleDragStart}
      onSwapSplitPanes={handleSwapSplitPanes}
      onCloseSplitPane={handleCloseSplitPane}
      onAskSelectionQuote={handleAskSelectionQuote}
      onRefresh={handleRefresh}
      onExitReader={handleExitReader}
      onCaptureMouseDown={handleCaptureMouseDown}
      onDismissContextMenu={() => setContextMenu(null)}
      onShowToast={(msg) => showToast(msg)}
      onNewTab={handleNewTab}
      onOpenPreview={handleOpenPreviewFromMenu}
      onToggleSplitMode={() => handleToggleSplitMode()}
      onToggleTranslate={handleToggleTranslate}
      onToggleReaderMode={handleToggleReaderMode}
      onAskAiFromMenu={handleAskAiFromMenu}
      onStartCaptureFromMenu={(p) => setCapturePane(p)}
      onOpenSettings={() => openInternalTab('settings')}
      onToggleAudioPlaying={handleToggleAudioPlaying}
      onToggleMuteTab={handleToggleMuteTab}
      onOpenShiftPreview={handleOpenShiftPreview}
      onStartCursorActionFlow={startCursorActionFlow}
      onChangeMockEmail={setMockEmail}
      onChangeMockFrequency={setMockFrequency}
      onAbortAi={handleAbortAi}
      onTriggerSampleDownload={triggerSampleDownload}
    />
  );

  const handleCloseMiniPreview = () => {
    void bindings?.onClosePreview?.();
    setMiniPreview(null);
  };

  const handlePromoteMiniPreview = (preview: any) => {
    void bindings?.onPromotePreview?.();
    if (!bindings?.isTauri) {
      handleNewTab(preview);
    }
    setMiniPreview(null);
    showToast('정식 탭으로 승격했습니다.');
  };

  return (
    <div
      style={{ ...themeVars, fontFamily: '"Pretendard Variable", "Inter", -apple-system, sans-serif' }}
      onClick={handleRootClick}
      className="h-screen w-screen overflow-hidden flex flex-col bg-[var(--bg-frame)] text-[var(--text-primary)] select-none"
    >
      {activeBoostCss && <style>{activeBoostCss}</style>}

      <div ref={mainStageRef} className="glance-root flex-1 flex min-h-0 relative">
        {splitTabId && rightTab ? (
          <>
            {renderPane('left', leftTab, { width: `${splitRatio}%`, flexShrink: 0 })}
            <div
              onMouseDown={() => setIsSplitResizing(true)}
              title="드래그하여 분할 비율 조절"
              className="w-1.5 bg-[var(--bg-frame)] flex items-center justify-center cursor-col-resize group shrink-0"
            >
              <div
                className={`w-[2px] h-10 rounded-full transition-all ${
                  isSplitResizing ? 'h-20 bg-[var(--accent-signal)]' : 'bg-transparent group-hover:bg-[var(--text-muted)]/50'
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
            splitTabId={splitTabId}
            thumbnails={tabThumbnails}
            openedViaCtrlTab={switcherViaCtrlTab}
            onSelectTab={(id: string) => {
              assignActivePaneTab(id);
              setTabSwitcherOpen(false);
              setSwitcherViaCtrlTab(false);
            }}
            onOpenInSplit={(id: string) => handleToggleSplitMode(id)}
            onCloseTab={handleCloseTab}
            onTogglePinTab={(id: string) => {
              void bindings?.onTogglePinTab?.(id);
              setTabs((prev) =>
                prev.map((t) => (t.id === id ? { ...t, pinned: !t.pinned, groupId: !t.pinned ? null : t.groupId } : t)),
              );
            }}
            onToggleMuteTab={handleToggleMuteTab}
            onAssignTabGroup={(tabId: string, groupId: string | null) => {
              void bindings?.onAssignTabGroup?.(tabId, groupId);
              setTabs((prev) => prev.map((t) => (t.id === tabId ? { ...t, groupId } : t)));
            }}
            onCreateGroup={() => {
              const id = `grp-${Date.now()}`;
              const nextName = `새 그룹 ${groups.length + 1}`;
              void bindings?.onUpsertGroup?.({ name: nextName, color: '#D97706' });
              setGroups((prev) => [...prev, { id, name: nextName, color: '#D97706', isCollapsed: false, lastActiveTabId: null }]);
            }}
            onUpdateGroup={(id: string, name: string, color: string) => {
              void bindings?.onUpsertGroup?.({ id, name, color });
              setGroups((prev) => prev.map((g) => (g.id === id ? { ...g, name, color } : g)));
            }}
            onDeleteGroup={(id: string) => {
              void bindings?.onDeleteGroup?.(id);
              setTabs((prev) => prev.map((t) => (t.groupId === id ? { ...t, groupId: null } : t)));
              setGroups((prev) => prev.filter((g) => g.id !== id));
            }}
            onToggleGroupCollapse={(id: string) => {
              const target = groups.find((g) => g.id === id);
              if (target) {
                void bindings?.onUpsertGroup?.({ id: target.id, name: target.name, color: target.color, isCollapsed: !target.isCollapsed });
              }
              setGroups((prev) => prev.map((g) => (g.id === id ? { ...g, isCollapsed: !g.isCollapsed } : g)));
            }}
            onReopenClosedTab={handleReopenClosedTab}
            onNewTab={() => handleNewTab()}
            onDismiss={() => {
              setTabSwitcherOpen(false);
              setSwitcherViaCtrlTab(false);
            }}
          />
        )}

        {dockAutoHide && !tabSwitcherOpen && (
          <div onMouseEnter={revealDockNow} className="absolute bottom-0 left-0 right-0 h-4 z-30" />
        )}

        <FloatingDock
          activeDownload={activeDownload}
          activeTab={activeTab}
          activeTabId={activeTabId}
          addressDraft={addressDraft}
          addressInputRef={addressInputRef}
          assignActivePaneTab={assignActivePaneTab}
          autocompleteData={autocompleteData}
          bindings={bindings}
          dockExpanded={dockExpanded}
          dockMoreOpen={dockMoreOpen}
          dockVisible={dockVisible}
          domainHovered={domainHovered}
          findBarOpen={findBarOpen}
          findQuery={findQuery}
          handleNewTab={handleNewTab}
          handleRefresh={handleRefresh}
          handleReopenClosedTab={handleReopenClosedTab}
          handleToggleSplitMode={handleToggleSplitMode}
          handleToggleTranslate={handleToggleTranslate}
          isLoadingPage={isLoadingPage}
          navigateToUrl={navigateToUrl}
          openInternalTab={openInternalTab}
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
      </div>

      <AiFloatingOverlay
        activeTabId={activeTabId}
        bindings={bindings}
        allInterviewAnswered={allInterviewAnswered}
        setInterviewAnswers={setInterviewAnswers}
        executeResultFlow={executeResultFlow}
        INTERVIEW_QUESTIONS={INTERVIEW_QUESTIONS}
        activateAiMode={activateAiMode}
        activeTab={activeTab}
        aiContainerRef={aiContainerRef}
        aiContainerWidth={aiContainerWidth}
        aiPos={aiPos}
        aiPositionStyle={aiPositionStyle}
        aiStage={aiStage}
        aiSweepKey={aiSweepKey}
        apiConfigured={apiConfigured}
        clearRichEditor={clearRichEditor}
        cmdAiMode={cmdAiMode}
        cmdInputRef={cmdInputRef}
        cmdQuery={cmdQuery}
        cmdSelectedIdx={cmdSelectedIdx}
        commandSearchItems={commandSearchItems}
        editorHasContent={editorHasContent}
        errorOrAborted={errorOrAborted}
        focusedPane={focusedPane}
        handleAbortAi={handleAbortAi}
        handleDragAiStart={handleDragAiStart}
        handleExecuteCommandItem={handleExecuteCommandItem}
        handleResetAiConversation={handleResetAiConversation}
        handleRichEditorInput={handleRichEditorInput}
        handleSubmitAiPrompt={handleSubmitAiPrompt}
        insertInlineChip={insertInlineChip}
        interviewAnswers={interviewAnswers}
        interviewPrompt={interviewPrompt}
        isDraggingAi={isDraggingAi}
        isProtectedActive={isProtectedActive}
        isResultReceded={isResultReceded}
        isRunningPlan={isRunningPlan}
        lastRunRef={lastRunRef}
        mentionItems={mentionItems}
        mentionMenuOpen={mentionMenuOpen}
        mentionSelectedIdx={mentionSelectedIdx}
        openInternalTab={openInternalTab}
        planPrompt={planPrompt}
        planSteps={planSteps}
        primaryProvider={primaryProvider}
        protectedOneTimeAllowed={protectedOneTimeAllowed}
        resultContent={resultContent}
        richEditorRef={richEditorRef}
        setAiStage={setAiStage}
        setCapturePane={setCapturePane}
        setCmdAiMode={setCmdAiMode}
        setCmdQuery={setCmdQuery}
        setCmdSelectedIdx={setCmdSelectedIdx}
        setErrorOrAborted={setErrorOrAborted}
        setMentionFilter={setMentionFilter}
        setMentionMenuOpen={setMentionMenuOpen}
        setMentionSelectedIdx={setMentionSelectedIdx}
        setPlanSteps={setPlanSteps}
        setProtectedOneTimeAllowed={setProtectedOneTimeAllowed}
        setResultFocused={setResultFocused}
        setStatusChecklistOpen={setStatusChecklistOpen}
        showToast={showToast}
        simulateErrorFlow={simulateErrorFlow}
        splitTabId={splitTabId}
        startCursorActionFlow={startCursorActionFlow}
        statusChecklistOpen={statusChecklistOpen}
        statusStep={statusStep}
        syncEditorState={syncEditorState}
      />
      <HitlInlineOverlay
        aiCursor={aiCursor}
        handleAbortAi={handleAbortAi}
        handleApproveInlineAction={handleApproveInlineAction}
        handleRejectInlineAction={handleRejectInlineAction}
        inlineApproval={inlineApproval}
        setInlineApproval={setInlineApproval}
      />
      <MiniPopupPreviewOverlay
        preview={miniPreview}
        onClose={handleCloseMiniPreview}
        onPromoteToTab={handlePromoteMiniPreview}
      />
      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
export default AppShell;
