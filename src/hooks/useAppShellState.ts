import { useCallback, useEffect, useRef, useState } from 'react';
import {
  INITIAL_GROUPS,
  INITIAL_TABS,
  INITIAL_DOWNLOADS,
  INITIAL_BOOSTS,
  DEFAULT_PLAN_STEPS,
} from '../shared/constants/publishingMockData';
import type { ToastState } from '../shared/components/ToastBanner';
import type { Unit6PublishingBindings } from '../shared/types/publishingBindings';

/**
 * `AppShell` 최상위 UI 상태·참조·토스트·타이머·독 숨김 제어를 관리한다.
 */
export function useAppShellState(bindings?: Unit6PublishingBindings) {
  const [darkMode, setDarkMode] = useState(false);
  const [isDefaultBrowser, setIsDefaultBrowser] = useState(false);
  const [dockAutoHide, setDockAutoHide] = useState(false);
  const [dockRevealed, setDockRevealed] = useState(true);
  const [pinned, setPinned] = useState(false);
  const [primaryProvider, setPrimaryProvider] = useState('K-EXAONE 2.5');
  const [apiConfigured, setApiConfigured] = useState(true);
  const [visionAutoSwitch, setVisionAutoSwitch] = useState(true);
  const [distractionFreeEnabled, setDistractionFreeEnabled] = useState(true);
  const [distractionExceptions, setDistractionExceptions] = useState<string[]>(['dashboard.acme.io']);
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
  const [suggestionIdx, setSuggestionIdx] = useState(-1);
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

  return {
    darkMode, setDarkMode,
    isDefaultBrowser, setIsDefaultBrowser,
    dockAutoHide, setDockAutoHide,
    dockRevealed,
    pinned, setPinned,
    primaryProvider, setPrimaryProvider,
    apiConfigured, setApiConfigured,
    visionAutoSwitch, setVisionAutoSwitch,
    distractionFreeEnabled, setDistractionFreeEnabled,
    distractionExceptions, setDistractionExceptions,
    boosts, setBoosts,
    groups, setGroups,
    tabs, setTabs,
    closedTabs, setClosedTabs,
    leftTabId, setLeftTabId,
    splitTabId, setSplitTabId,
    focusedPane, setFocusedPane,
    splitRatio, setSplitRatio,
    isSplitResizing, setIsSplitResizing,
    splitBubblePos, setSplitBubblePos,
    draggingBubblePane, setDraggingBubblePane,
    isLoadingPage, setIsLoadingPage,
    readerTabId, setReaderTabId,
    dockExpanded, setDockExpanded,
    dockMoreOpen, setDockMoreOpen,
    domainHovered, setDomainHovered,
    addressDraft, setAddressDraft,
    suggestionIdx, setSuggestionIdx,
    tabSwitcherOpen, setTabSwitcherOpen,
    tabThumbnails, setTabThumbnails,
    switcherViaCtrlTab, setSwitcherViaCtrlTab,
    miniPreview, setMiniPreview,
    findBarOpen, setFindBarOpen,
    findQuery, setFindQuery,
    contextMenu, setContextMenu,
    selectionPopup, setSelectionPopup,
    downloads, setDownloads,
    aiStage, setAiStage,
    cmdAiMode, setCmdAiMode,
    aiSweepKey, setAiSweepKey,
    cmdQuery, setCmdQuery,
    cmdSelectedIdx, setCmdSelectedIdx,
    protectedOneTimeAllowed, setProtectedOneTimeAllowed,
    aiPos, setAiPos,
    isDraggingAi, setIsDraggingAi,
    capturePane, setCapturePane,
    captureRect, setCaptureRect,
    capturedClip, setCapturedClip,
    interviewPrompt, setInterviewPrompt,
    interviewAnswers, setInterviewAnswers,
    planPrompt, setPlanPrompt,
    planSteps, setPlanSteps,
    isRunningPlan, setIsRunningPlan,
    statusChecklistOpen, setStatusChecklistOpen,
    statusStep, setStatusStep,
    resultContent, setResultContent,
    resultFocused, setResultFocused,
    aiCursor, setAiCursor,
    inlineApproval, setInlineApproval,
    errorOrAborted, setErrorOrAborted,
    mockEmail, setMockEmail,
    mockFrequency, setMockFrequency,
    toast, setToast,
    mainStageRef, leftPaneRef, rightPaneRef, addressInputRef,
    aiContainerRef, targetEmailRef, targetSelectRef, timersRef, rafRef,
    leftTab, rightTab, activeTab, activeTabId,
    isProtectedActive, activeDownload,
    showToast, clearTimers, revealDockNow, scheduleDockHide,
  };
}
