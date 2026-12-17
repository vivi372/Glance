// @ts-nocheck
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import type { Unit6PublishingBindings } from '../shared/types/publishingBindings';
import { GlanceLogo } from '../shared/ui/GlanceLogo';
import {
  INITIAL_GROUPS,
  INITIAL_TABS,
  LOCAL_BOOKMARKS,
  LOCAL_HISTORY,
  INITIAL_DOWNLOADS,
  INITIAL_BOOSTS,
  INTERVIEW_QUESTIONS,
  DEFAULT_PLAN_STEPS,
} from '../shared/constants/publishingMockData';
import { TabSwitcherOverlay } from '../features/browser/components/TabSwitcherOverlay';
import { ReaderViewOverlay } from '../features/browser/components/ReaderViewOverlay';
import { MiniPopupPreviewOverlay } from '../features/browser/components/MiniPopupPreviewOverlay';
import { FloatingDock } from '../features/browser/components/FloatingDock';
import { SettingsInternalPage } from '../features/settings/components/SettingsInternalPage';
import { DownloadsInternalPage } from '../features/downloads/components/DownloadsInternalPage';
import { AiFloatingOverlay } from '../features/ai_overlay/components/AiFloatingOverlay';
import { HitlInlineOverlay } from '../features/hitl/components/HitlInlineOverlay';
import {
  ArrowLeft,
  ArrowRight,
  RotateCw,
  X,
  Plus,
  Pin,
  Settings,
  Languages,
  Crop,
  Copy,
  MessageSquare,
  Shield,
  Columns,
  Volume2,
  VolumeX,
  BookOpen,
  ExternalLink,
  Play,
  Pause,
  Printer,
  Maximize2,
  GripVertical,
  ArrowLeftRight,
  Save,
  Image as ImageIcon,
} from 'lucide-react';


// ============================================================================
// 8. 메인 앱 컴포넌트 (Glance v8.5 — Inline-Chip Multiline AI + Plan + 2-Axis Stack)
// ============================================================================

export default function App({ bindings }: { bindings?: Unit6PublishingBindings } = {}) {
  // --- 전역 설정 ---
  const [darkMode, setDarkMode] = useState(false);
  const [isDefaultBrowser, setIsDefaultBrowser] = useState(false);
  const [dockAutoHide, setDockAutoHide] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [primaryProvider, setPrimaryProvider] = useState('K-EXAONE 2.5');
  const [apiConfigured, setApiConfigured] = useState(true);
  const [visionAutoSwitch, setVisionAutoSwitch] = useState(true);
  const [distractionFreeEnabled, setDistractionFreeEnabled] = useState(true);
  const [distractionExceptions, setDistractionExceptions] = useState(['dashboard.acme.io']);
  const [boosts, setBoosts] = useState(INITIAL_BOOSTS);

  // --- 멀티 탭, 그룹, 닫은 탭, 2분할 ---
  const [tabs, setTabs] = useState(INITIAL_TABS);
  const [groups, setGroups] = useState(INITIAL_GROUPS);
  const [closedTabs, setClosedTabs] = useState([]);
  const [leftTabId, setLeftTabId] = useState('tab-article');
  const [splitTabId, setSplitTabId] = useState(null);
  const [focusedPane, setFocusedPane] = useState('left');
  const [splitRatio, setSplitRatio] = useState(50);
  const [isSplitResizing, setIsSplitResizing] = useState(false);
  const [splitBubblePos, setSplitBubblePos] = useState({ left: null, right: null });
  const [draggingBubblePane, setDraggingBubblePane] = useState(null);
  const [isLoadingPage, setIsLoadingPage] = useState(false);

  // --- 오버레이 상태 ---
  const [tabSwitcherOpen, setTabSwitcherOpen] = useState(false);
  const [switcherViaCtrlTab, setSwitcherViaCtrlTab] = useState(false);
  const [readerTabId, setReaderTabId] = useState(null);
  const [miniPreview, setMiniPreview] = useState(null);

  // --- 하단 플로팅 독 & 인라인 자동완성 (1-A) ---
  const [dockExpanded, setDockExpanded] = useState(false);
  const [addressDraft, setAddressDraft] = useState(INITIAL_TABS[1].url);
  const [suggestionIdx, setSuggestionIdx] = useState(-1);
  const [dockMoreOpen, setDockMoreOpen] = useState(false);
  const [domainHovered, setDomainHovered] = useState(false);
  const [dockRevealed, setDockRevealed] = useState(true);
  const dockHideTimerRef = useRef(null);

  // --- 다운로드 & 찾기 & 자동완성 & 썸네일 ---
  const [downloads, setDownloads] = useState(INITIAL_DOWNLOADS);
  const [findBarOpen, setFindBarOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [remoteAutocomplete, setRemoteAutocomplete] = useState(null);
  const [tabThumbnails, setTabThumbnails] = useState({});

  // --- 우클릭 메뉴, 영역 캡처, 텍스트 선택 ---
  const [contextMenu, setContextMenu] = useState(null);
  const [capturePane, setCapturePane] = useState(null);
  const [captureRect, setCaptureRect] = useState(null);
  const captureStartRef = useRef(null);
  const captureRectRef = useRef(null);
  const [selectionPopup, setSelectionPopup] = useState(null);
  const [capturedClip, setCapturedClip] = useState(null);

  // ============================================================================
  // v8.5 핵심: 단일 컨테이너 유체 모핑 투명 플로팅 AI 오버레이
  // stage: 'closed' | 'command' | 'plan' | 'interview' | 'status' | 'result'
  // ============================================================================
  const [aiStage, setAiStage] = useState('closed');
  const [aiPos, setAiPos] = useState(null);
  const [isDraggingAi, setIsDraggingAi] = useState(false);

  // 검색 모드 입력값 vs AI 모드 contentEditable 상태
  const [cmdQuery, setCmdQuery] = useState('');
  const [cmdAiMode, setCmdAiMode] = useState(false);
  const [aiSweepKey, setAiSweepKey] = useState(0);
  const [cmdSelectedIdx, setCmdSelectedIdx] = useState(0);
  const [editorHasContent, setEditorHasContent] = useState(false);

  // @ 멘션 드롭다운 상태
  const [mentionMenuOpen, setMentionMenuOpen] = useState(false);
  const [mentionFilter, setMentionFilter] = useState('');
  const [mentionSelectedIdx, setMentionSelectedIdx] = useState(0);

  // 보안 보호 모드 (1회 허용)
  const [protectedOneTimeAllowed, setProtectedOneTimeAllowed] = useState(false);

  // 플랜 모드 상태 (프리뷰 카드 + 실행 중 상태바 드롭다운 체크리스트)
  const [planPrompt, setPlanPrompt] = useState('');
  const [planSteps, setPlanSteps] = useState(DEFAULT_PLAN_STEPS);
  const [isRunningPlan, setIsRunningPlan] = useState(false);
  const [statusChecklistOpen, setStatusChecklistOpen] = useState(false);

  // 선택적 인라인 인터뷰 (3-B: 모든 문항 선택 후 [실행] 활성화)
  const [interviewPrompt, setInterviewPrompt] = useState('');
  const [interviewAnswers, setInterviewAnswers] = useState({
    format: null,
    depth: null,
    tone: null,
  });

  // 축소형 상태 표시줄 (340ms 수직 롤링 티커, 최소 1.4s 체류)
  const [statusStep, setStatusStep] = useState({ key: 0, text: '화면 구조 확인 중...' });

  // 컴팩트 마크다운 결과 오버레이 (1-A: 포커스 88% vs 비포커스 10% + 본문 클릭 통과)
  const [resultFocused, setResultFocused] = useState(true);
  const [resultContent, setResultContent] = useState(null);

  // 웹뷰 내 AI 가짜 커서 & 커서 기반 인라인 승인 팝오버 (2-B: 밝은 L2 표면)
  const [aiCursor, setAiCursor] = useState(null);
  const [inlineApproval, setInlineApproval] = useState(null);

  // 오류 및 사용자 중단 복구 상태 (ErrorOrAborted: 부분 응답 + 플랜 상태 + stoppedStepId 유지)
  const [errorOrAborted, setErrorOrAborted] = useState(null);
  const lastRunRef = useRef(null);
  const activeStepRef = useRef({ id: null, label: null });
  const partialBlocksRef = useRef([]);

  // 모의 페이지 상태
  const [mockEmail, setMockEmail] = useState('');
  const [mockFrequency, setMockFrequency] = useState('주간 요약');
  const [toast, setToast] = useState(null);

  const mainStageRef = useRef(null);
  const leftPaneRef = useRef(null);
  const rightPaneRef = useRef(null);
  const addressInputRef = useRef(null);
  const cmdInputRef = useRef(null);
  const richEditorRef = useRef(null);
  const aiContainerRef = useRef(null);
  const targetEmailRef = useRef(null);
  const targetSelectRef = useRef(null);
  const timersRef = useRef([]);
  const rafRef = useRef(null);

  const leftTab = tabs.find((t) => t.id === leftTabId) || tabs[0];
  const rightTab = splitTabId ? tabs.find((t) => t.id === splitTabId) || null : null;
  const activeTab = focusedPane === 'right' && rightTab ? rightTab : leftTab;
  const activeTabId = activeTab.id;

  useEffect(() => {
    if (bindings?.viewportRef) {
      bindings.viewportRef.current = mainStageRef.current;
    }
    bindings?.onActiveUrlChange?.(activeTab?.url);
  }, [bindings, activeTab?.url]);

  useEffect(() => {
    if (bindings?.resolvedTheme) {
      setDarkMode(bindings.resolvedTheme === 'dark');
    }
  }, [bindings?.resolvedTheme]);

  useEffect(() => {
    if (!bindings?.syncedSettings) return;
    setDockAutoHide(bindings.syncedSettings.dockAutoHide);
    setPinned(bindings.syncedSettings.alwaysOnTop);
    setDistractionFreeEnabled(bindings.syncedSettings.adblockEnabled);
  }, [bindings?.syncedSettings]);

  useEffect(() => {
    if (!bindings?.isTauri || !bindings?.syncedDownloads) return;
    setDownloads(
      bindings.syncedDownloads.map((d) => ({
        id: d.id,
        filename: d.fileName,
        domain: (() => {
          try {
            return new URL(d.url).hostname.replace(/^www\./, '');
          } catch {
            return 'download';
          }
        })(),
        size: d.totalBytes ? `${(d.totalBytes / (1024 * 1024)).toFixed(1)} MB` : '진행 중',
        time: d.status === 'in_progress' ? '진행 중' : '완료',
        status: d.status === 'in_progress' ? 'downloading' : d.status,
        progress:
          d.totalBytes && d.totalBytes > 0
            ? Math.round((d.receivedBytes / d.totalBytes) * 100)
            : d.status === 'completed'
              ? 100
              : 0,
      }))
    );
  }, [bindings?.isTauri, bindings?.syncedDownloads]);

  useEffect(() => {
    if (!bindings?.isTauri || !bindings?.syncedGroups) return;
    const syncedTabs = bindings.syncedTabs ?? [];
    setGroups((prev) =>
      bindings.syncedGroups.map((g) => {
        const groupTabs = syncedTabs.filter((t) => t.groupId === g.id);
        const existing = prev.find((p) => p.id === g.id);
        const preservedId =
          existing?.lastActiveTabId && groupTabs.some((t) => t.id === existing.lastActiveTabId)
            ? existing.lastActiveTabId
            : null;
        const latestTab = [...groupTabs].sort((a, b) =>
          (b.lastActiveAt || '').localeCompare(a.lastActiveAt || ''),
        )[0];
        return {
          id: g.id,
          name: g.name,
          color: g.color,
          isCollapsed: g.isCollapsed,
          lastActiveTabId: preservedId ?? latestTab?.id ?? null,
        };
      })
    );
  }, [bindings?.isTauri, bindings?.syncedGroups, bindings?.syncedTabs]);

  useEffect(() => {
    if (!bindings?.isTauri || !bindings?.syncedSplitState) return;
    const s = bindings.syncedSplitState;
    if (s.enabled && s.splitTabId) {
      setSplitTabId(s.splitTabId);
      setFocusedPane(s.focusedPane);
      setSplitRatio(Math.round((s.splitRatio || 0.5) * 100));
    } else if (!s.enabled) {
      setSplitTabId(null);
      setFocusedPane('left');
    }
  }, [bindings?.isTauri, bindings?.syncedSplitState]);

  const lastSyncedPlanTaskIdRef = useRef(null);
  const lastSyncedApprovalIdRef = useRef(null);
  const lastSyncedQuoteRef = useRef(null);
  const lastSyncedCropRef = useRef(null);
  const lastSyncedInterviewKeyRef = useRef(null);

  useEffect(() => {
    if (!bindings?.isTauri || !bindings?.aiOverlay) return;
    const ai = bindings.aiOverlay;
    setApiConfigured(ai.isConfigured);
    const stageMap = {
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
    setAiStage(stageMap[ai.overlayState] || 'closed');

    if (ai.overlayState === 'Protected') {
      setCmdAiMode(true);
      setProtectedOneTimeAllowed(false);
    }

    if (ai.overlayState === 'Interviewing') {
      const interviewKey = `${ai.activeTaskId ?? ''}:${ai.interviewQuestions.map((q) => q.id).join(',')}`;
      if (lastSyncedInterviewKeyRef.current !== interviewKey) {
        lastSyncedInterviewKeyRef.current = interviewKey;
        setInterviewAnswers({});
      }
    } else {
      lastSyncedInterviewKeyRef.current = null;
    }

    if (ai.overlayState === 'Idle') {
      setResultContent(null);
      setErrorOrAborted(null);
      setIsRunningPlan(false);
      setPlanSteps([]);
      lastSyncedPlanTaskIdRef.current = null;
    } else if (ai.planSteps.length === 0) {
      setIsRunningPlan(false);
      setPlanSteps([]);
      lastSyncedPlanTaskIdRef.current = null;
    } else {
      const sameTask = Boolean(ai.activeTaskId && lastSyncedPlanTaskIdRef.current === ai.activeTaskId);
      lastSyncedPlanTaskIdRef.current = ai.activeTaskId ?? null;
      setIsRunningPlan(true);
      setPlanSteps((prev) =>
        ai.planSteps.map((s) => {
          const prevStep = sameTask ? prev.find((p) => p.id === s.id) : undefined;
          return {
            id: s.id,
            label: s.title,
            enabled: prevStep ? prevStep.enabled : s.included,
            status:
              ai.planStepStatuses[s.id] === 'completed'
                ? 'done'
                : ai.planStepStatuses[s.id] === 'running'
                  ? 'active'
                  : ai.planStepStatuses[s.id] === 'aborted' || ai.planStepStatuses[s.id] === 'failed'
                    ? 'stopped'
                    : 'pending',
          };
        })
      );
    }

    if (ai.quoteText && ai.quoteText !== lastSyncedQuoteRef.current) {
      lastSyncedQuoteRef.current = ai.quoteText;
      setCmdAiMode(true);
      setTimeout(() => insertInlineChip('quote', `인용: ${ai.quoteText.slice(0, 28)}`), 20);
    } else if (!ai.quoteText) {
      lastSyncedQuoteRef.current = null;
    }

    if (ai.regionCropBase64 && ai.regionCropBase64 !== lastSyncedCropRef.current) {
      lastSyncedCropRef.current = ai.regionCropBase64;
      setCmdAiMode(true);
      setCapturedClip({
        label: '영역 캡처',
        rect: { x: 0, y: 0, w: 0, h: 0 },
        pane: 'left',
      });
      setTimeout(() => insertInlineChip('capture', '영역 캡처'), 20);
    } else if (!ai.regionCropBase64) {
      lastSyncedCropRef.current = null;
    }

    if (ai.toolSteps.length > 0) {
      const latest = ai.toolSteps[ai.toolSteps.length - 1];
      const toolLabelMap: Record<string, string> = {
        read_page: '페이지 읽기',
        read_page_text: '페이지 본문 읽기',
        click_element: '요소 클릭',
        type_text: '텍스트 입력',
        press_key: '키 입력',
        select_option: '옵션 선택',
        scroll: '스크롤 이동',
        scroll_page: '스크롤 이동',
        navigate: '페이지 이동',
        open_new_tab: '새 탭 열기',
        switch_tab: '탭 전환',
        wait_for: '응답 대기',
      };
      const statusLabelMap: Record<string, string> = {
        running: '실행 중',
        succeeded: '완료',
        retrying: '재시도 중',
        failed: '실패',
      };
      const toolText = toolLabelMap[latest.toolName] ?? '작업 처리';
      const stateText = statusLabelMap[latest.status] ?? '진행 중';
      setStatusStep({
        key: latest.step,
        text: `[${latest.step}/${latest.maxSteps}] ${toolText}: ${latest.detail || stateText}`,
      });
    } else if (ai.switchedModel) {
      setStatusStep({
        key: 0,
        text: `화면 분석 모드(${ai.switchedModel.model})로 전환 중...`,
      });
    }

    const visionSwitchedLabel = ai.switchedModel
      ? `${ai.switchedModel.model} (${ai.switchedModel.reason})`
      : false;

    if (ai.streamText) {
      setResultContent({
        title: 'AI 응답',
        visionSwitched: visionSwitchedLabel,
        blocks: ai.streamText.split(/\n\n+/).filter(Boolean),
      });
    } else if (ai.overlayState === 'ErrorOrAborted') {
      setResultContent({
        title: '작업 중단 또는 오류',
        visionSwitched: visionSwitchedLabel,
        blocks: ['실행이 완료되기 전에 중단되었거나 오류가 발생했습니다.'],
      });
    }

    const resolvedStepLabel =
      ai.planSteps.find((s) => s.id === ai.stoppedStepId)?.title ||
      ai.stoppedStepId ||
      '작업 단계';

    if (ai.inlineError) {
      const code = ai.inlineError.code;
      const kind =
        code === 'AI_INLINE_UNAUTHORIZED'
          ? 'auth_401'
          : code === 'AI_INLINE_CONTEXT_EXCEEDED'
            ? 'context_overflow'
            : code === 'AI_INLINE_RATE_LIMITED' || code === 'AI_INLINE_TIMEOUT'
              ? 'transient'
              : 'aborted';
      setErrorOrAborted({
        kind,
        reason: ai.inlineError.message,
        stoppedStepId: ai.stoppedStepId,
        stoppedStepLabel: resolvedStepLabel,
      });
    } else if (ai.overlayState === 'ErrorOrAborted') {
      setErrorOrAborted({
        kind: 'aborted',
        reason: '사용자가 작업을 중단했습니다.',
        stoppedStepId: ai.stoppedStepId,
        stoppedStepLabel: resolvedStepLabel,
      });
    } else {
      setErrorOrAborted(null);
    }
  }, [bindings?.isTauri, bindings?.aiOverlay]);

  useEffect(() => {
    if (!bindings?.isTauri || !bindings?.hitl) return;
    const h = bindings.hitl;
    if (h.cursor) {
      setAiCursor({
        x: h.cursor.x,
        y: h.cursor.y,
        tilt: 0,
        pressing: h.cursor.actionType === 'click',
        rippleKey: 0,
        targetId: h.cursor.tabId,
      });
    } else {
      setAiCursor(null);
    }
    if (h.pendingApproval) {
      if (lastSyncedApprovalIdRef.current !== h.pendingApproval.actionId) {
        lastSyncedApprovalIdRef.current = h.pendingApproval.actionId;
        setInlineApproval({
          x: h.pendingApproval.cursorCoord.x,
          y: h.pendingApproval.cursorCoord.y,
          action: h.pendingApproval.toolName,
          fieldLabel: h.pendingApproval.targetLabel,
          targetTag: h.pendingApproval.targetTag,
          forcedBySecurity: h.pendingApproval.forcedBySecurity,
          summary: h.pendingApproval.securityReason || `${h.pendingApproval.targetLabel} 실행 승인`,
          value: h.pendingApproval.inputValue || '',
          targetId: h.pendingApproval.actionId,
          fromPlan: false,
          rejecting: false,
          rejectReason: '',
        });
      }
    } else {
      lastSyncedApprovalIdRef.current = null;
      setInlineApproval(null);
    }
  }, [bindings?.isTauri, bindings?.hitl]);

  const setOverlayFocusedFn = bindings?.aiOverlay?.onSetOverlayFocused;
  const isTauriEnv = Boolean(bindings?.isTauri);
  useEffect(() => {
    if (!isTauriEnv || !setOverlayFocusedFn) return;
    setOverlayFocusedFn(resultFocused);
  }, [isTauriEnv, setOverlayFocusedFn, resultFocused]);

  useEffect(() => {
    if (!bindings?.isTauri || !bindings?.syncedBoosts) return;
    setBoosts(
      bindings.syncedBoosts.map((b) => ({
        id: b.id,
        name: b.domainPattern,
        domainPattern: b.domainPattern,
        customCss: b.customCss,
        customJs: b.customJs,
        isEnabled: b.isEnabled,
      }))
    );
  }, [bindings?.isTauri, bindings?.syncedBoosts]);

  useEffect(() => {
    if (!bindings?.isTauri) return;
    if (bindings.miniPreview) {
      setMiniPreview({
        title: bindings.miniPreview.url,
        domain: bindings.miniPreview.url,
        url: bindings.miniPreview.url,
      });
    } else {
      setMiniPreview(null);
    }
  }, [bindings?.isTauri, bindings?.miniPreview]);

  useEffect(() => {
    if (!bindings?.isTauri) return;
    if (!bindings.readerContent) {
      setReaderTabId(null);
    } else if (!readerTabId) {
      setReaderTabId(activeTabId);
    }
  }, [bindings?.isTauri, bindings?.readerContent, activeTabId, readerTabId]);

  useEffect(() => {
    if (!bindings?.isTauri || !bindings?.syncedProviders) return;
    const activeProv = bindings.syncedProviders.find((p) => p.isActive) ?? bindings.syncedProviders[0];
    if (activeProv) {
      setPrimaryProvider(activeProv.model);
      setApiConfigured(activeProv.hasApiKey);
    }
  }, [bindings?.isTauri, bindings?.syncedProviders]);

  const isTauriMode = Boolean(bindings?.isTauri);
  const getTabThumbnails = bindings?.onGetTabThumbnails;
  useEffect(() => {
    if (!isTauriMode || !tabSwitcherOpen || !getTabThumbnails) return;
    let cancelled = false;
    void Promise.resolve(getTabThumbnails()).then((thumbs) => {
      if (!cancelled && thumbs) setTabThumbnails(thumbs);
    });
    return () => {
      cancelled = true;
    };
  }, [isTauriMode, tabSwitcherOpen, getTabThumbnails]);

  useEffect(() => {
    if (!bindings?.isTauri || !bindings?.syncedTabs || bindings.syncedTabs.length === 0) return;
    setTabs(
      bindings.syncedTabs.map((t) => ({
        id: t.id,
        title: t.title || '새 탭',
        domain: (() => {
          if (!t.url) return 'newtab';
          if (t.url.startsWith('glance://')) return t.url;
          try {
            return new URL(t.url).hostname.replace(/^www\./, '');
          } catch {
            return t.url;
          }
        })(),
        url: t.url,
        originalUrl: t.url,
        translated: Boolean(bindings.translatedByTab?.[t.id]),
        pinned: t.isPinned,
        audioPlaying: Boolean(bindings.audibleByTab?.[t.id]),
        muted: t.isMuted,
        groupId: t.groupId ?? null,
        isProtected: false,
        type: t.url.startsWith('glance://settings')
          ? 'settings'
          : t.url.startsWith('glance://downloads')
            ? 'downloads'
            : t.url
              ? 'article'
              : 'newtab',
        previewAccent: '#141413',
      }))
    );
    const active = bindings.syncedTabs.find((t) => t.isActive) ?? bindings.syncedTabs[0];
    if (active) setLeftTabId(active.id);
  }, [bindings?.isTauri, bindings?.syncedTabs, bindings?.translatedByTab, bindings?.audibleByTab]);
  const isProtectedActive =
    (Boolean(activeTab?.isProtected) ||
      (Boolean(bindings?.isTauri) && bindings?.aiOverlay?.overlayState === 'Protected')) &&
    !protectedOneTimeAllowed;
  const activeDownload = downloads.find((d) => d.status === 'downloading');

  const showToast = useCallback((message, actionLabel = null, onAction = null) => {
    setToast({ id: Date.now(), message, actionLabel, onAction });
  }, []);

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
    // 그룹의 마지막 활성(대표) 탭 기록 갱신 (Tauri 동기화 전 초기 목업 탭으로 덮어쓰지 않음)
    const isSyncedTabValid =
      !bindings?.isTauri ||
      !bindings?.syncedTabs ||
      bindings.syncedTabs.some((t) => t.id === activeTab.id);
    if (activeTab.groupId && isSyncedTabValid) {
      setGroups((prev) =>
        prev.map((g) => (g.id === activeTab.groupId ? { ...g, lastActiveTabId: activeTab.id } : g))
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

  // 2분할 경계선 리사이즈 (320px 최소 폭 가드 + mouseup 시 백엔드 동기화, splitRatio ref 사용)
  const splitRatioRef = useRef(splitRatio);
  useEffect(() => {
    splitRatioRef.current = splitRatio;
  }, [splitRatio]);

  useEffect(() => {
    if (!isSplitResizing) return;
    let latestRatio = splitRatioRef.current;
    const onMove = (e) => {
      if (!mainStageRef.current) return;
      const rect = mainStageRef.current.getBoundingClientRect();
      if (rect.width <= 0) return;
      const minPct = rect.width >= 640 ? (320 / rect.width) * 100 : 25;
      const maxPct = 100 - minPct;
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      latestRatio = Math.min(maxPct, Math.max(minPct, pct));
      setSplitRatio(latestRatio);
    };
    const onUp = () => {
      setIsSplitResizing(false);
      if (splitTabId) {
        void bindings?.onToggleSplitView?.(true, splitTabId, latestRatio / 100);
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [isSplitResizing, splitTabId, bindings]);

  // ============================================================================
  // 9. 인라인 칩 리치 에디터(contentEditable) 유틸리티
  // ============================================================================

  // 에디터 입력 유무 및 캡처 칩 삭제 여부(웹뷰 하이라이트 연동) 동기화
  const syncEditorState = useCallback(() => {
    const el = richEditorRef.current;
    if (!el) return;
    const hasChips = el.querySelectorAll('[data-inline-chip]').length > 0;
    const hasText = (el.innerText || '').replace(/\u00A0/g, ' ').trim().length > 0;
    setEditorHasContent(hasChips || hasText);

    // Backspace 등으로 캡처 칩이 지워졌을 때도 화면 하이라이트를 함께 제거
    const hasCaptureChip = Boolean(el.querySelector('[data-inline-chip="capture"]'));
    if (!hasCaptureChip) {
      setCapturedClip((prev) => (prev ? null : prev));
    }
  }, []);

  // contentEditable 내부 현재 커서 위치(또는 끝)에 인라인 칩 DOM 삽입 (앞의 '@' 제거 + 1.5px SVG 아이콘)
  const insertInlineChip = useCallback(
    (kind, rawLabel, meta = '') => {
      const el = richEditorRef.current;
      if (!el) return;
      el.focus();

      const cleanLabel = rawLabel.replace(/^@/, '');

      const chip = document.createElement('span');
      chip.setAttribute('contenteditable', 'false');
      chip.setAttribute('data-inline-chip', kind);
      chip.setAttribute('data-chip-label', cleanLabel);
      if (kind === 'tab' && meta) {
        chip.setAttribute('data-tab-id', meta);
      }
      chip.className = `glance-inline-chip glance-chip-${kind}`;

      const iconSvgMap = {
        plan: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/></svg>',
        tab: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/></svg>',
        capture: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/></svg>',
        quote: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
      };
      if (iconSvgMap[kind]) {
        const iconWrap = document.createElement('span');
        iconWrap.className = 'inline-flex items-center shrink-0 opacity-85';
        iconWrap.innerHTML = iconSvgMap[kind];
        chip.appendChild(iconWrap);
      }

      const textSpan = document.createElement('span');
      textSpan.textContent = cleanLabel;
      chip.appendChild(textSpan);

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'glance-chip-remove';
      removeBtn.setAttribute('aria-label', '칩 삭제');
      removeBtn.textContent = '×';
      removeBtn.addEventListener('mousedown', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
      });
      removeBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        chip.remove();
        if (kind === 'capture') setCapturedClip(null);
        syncEditorState();
        el.focus();
      });
      chip.appendChild(removeBtn);

      const space = document.createTextNode('\u00A0');
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) {
        const range = sel.getRangeAt(0);
        // 직전에 입력한 '@...' 트리거 텍스트가 있으면 제거
        if (range.startContainer.nodeType === Node.TEXT_NODE) {
          const txt = range.startContainer.textContent || '';
          const beforeCaret = txt.slice(0, range.startOffset);
          const atIdx = beforeCaret.lastIndexOf('@');
          if (atIdx !== -1 && !beforeCaret.slice(atIdx).includes(' ')) {
            range.setStart(range.startContainer, atIdx);
            range.deleteContents();
          }
        }
        range.insertNode(space);
        range.insertNode(chip);
        range.setStartAfter(space);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
      } else {
        el.appendChild(chip);
        el.appendChild(space);
        const range = document.createRange();
        range.setStartAfter(space);
        range.collapse(true);
        sel?.removeAllRanges();
        sel?.addRange(range);
      }

      setMentionMenuOpen(false);
      setMentionFilter('');
      syncEditorState();
    },
    [syncEditorState]
  );

  // 에디터 전체 내용(텍스트 + 칩 정보) 파싱
  const parseRichEditor = useCallback(() => {
    const el = richEditorRef.current;
    if (!el) return { text: '', hasPlan: false, hasCapture: false, tabs: [], mentionedTabIds: [] };
    const chips = Array.from(el.querySelectorAll('[data-inline-chip]'));
    const hasPlan = chips.some((c) => c.getAttribute('data-inline-chip') === 'plan');
    const hasCapture = chips.some((c) => c.getAttribute('data-inline-chip') === 'capture');
    const tabChips = chips.filter((c) => c.getAttribute('data-inline-chip') === 'tab');
    const tabLabels = tabChips.map((c) => c.getAttribute('data-chip-label'));
    const mentionedTabIds = tabChips
      .map((c) => {
        const explicitId = c.getAttribute('data-tab-id');
        if (explicitId) return explicitId;
        const label = c.getAttribute('data-chip-label');
        return tabs.find((t) => t.domain === label)?.id ?? null;
      })
      .filter((id): id is string => Boolean(id));

    // 칩의 '×' 문자 및 plan 모드 칩을 제외한 순수 프롬프트 조합
    const clone = el.cloneNode(true);
    clone.querySelectorAll('.glance-chip-remove').forEach((b) => b.remove());
    clone.querySelectorAll('[data-inline-chip="plan"]').forEach((c) => c.remove());
    const text = (clone.innerText || '').replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();

    return {
      text: text || (hasPlan ? '페이지 분석 및 이메일 입력' : ''),
      hasPlan: hasPlan || text.includes('@plan'),
      hasCapture,
      tabs: tabLabels,
      mentionedTabIds,
    };
  }, [tabs]);

  const clearRichEditor = useCallback(() => {
    if (richEditorRef.current) {
      richEditorRef.current.innerHTML = '';
    }
    setEditorHasContent(false);
    setMentionMenuOpen(false);
    setMentionFilter('');
  }, []);

  // AI 모드 활성화 + 800ms 광학 엣지 스윕 트리거
  const activateAiMode = useCallback((initialText = '') => {
    setCmdAiMode(true);
    setAiSweepKey((k) => k + 1);
    setTimeout(() => {
      const el = richEditorRef.current;
      if (el) {
        if (initialText) {
          el.textContent = initialText;
          const range = document.createRange();
          range.selectNodeContents(el);
          range.collapse(false);
          const sel = window.getSelection();
          sel?.removeAllRanges();
          sel?.addRange(range);
          setEditorHasContent(true);
        }
        el.focus();
      }
    }, 30);
  }, []);

  useEffect(() => {
    if (aiStage === 'command') {
      setTimeout(() => {
        if (cmdAiMode) richEditorRef.current?.focus();
        else cmdInputRef.current?.focus();
      }, 30);
    }
  }, [aiStage, cmdAiMode]);

  // @ 멘션 드롭다운 항목 (최상단 plan 고정 + 열린 탭 실시간 필터링, 칩 변환 시 '@' 미표시)
  const mentionItems = useMemo(() => {
    const q = mentionFilter.trim().toLowerCase();
    const list = [];
    if (!q || 'plan'.includes(q) || '플랜'.includes(q)) {
      list.push({
        id: 'mention-plan',
        kind: 'plan',
        label: 'plan',
        sub: '실행 전 단계별 계획 검토',
      });
    }
    tabs
      .filter((t) => t.type !== 'settings' && t.type !== 'downloads')
      .filter(
        (t) =>
          !q ||
          (t.domain || '').toLowerCase().includes(q) ||
          t.title.toLowerCase().includes(q)
      )
      .forEach((t) => {
        list.push({
          id: `mention-${t.id}`,
          tabId: t.id,
          kind: 'tab',
          label: t.domain,
          sub: t.title,
        });
      });
    return list;
  }, [mentionFilter, tabs]);

  useEffect(() => {
    setMentionSelectedIdx(0);
  }, [mentionFilter, mentionMenuOpen]);

  // 에디터 입력 핸들러 (@ 멘션 감지 + @plan 스페이스 자동 칩 변환)
  const handleRichEditorInput = () => {
    syncEditorState();
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const node = sel.anchorNode;
    if (!node || node.nodeType !== Node.TEXT_NODE) {
      setMentionMenuOpen(false);
      return;
    }
    const textBefore = (node.textContent || '').slice(0, sel.anchorOffset);

    // '@plan ' 직접 입력 시 '@' 제거 후 인라인 칩 변환
    if (/(^|\s)@plan\s$/.test(textBefore)) {
      const range = sel.getRangeAt(0);
      const start = textBefore.lastIndexOf('@plan');
      range.setStart(node, start);
      range.deleteContents();
      insertInlineChip('plan', 'plan');
      return;
    }

    const match = textBefore.match(/(?:^|\s)@([^\s]*)$/);
    if (match) {
      setMentionMenuOpen(true);
      setMentionFilter(match[1]);
    } else {
      setMentionMenuOpen(false);
      setMentionFilter('');
    }
  };

  // ============================================================================
  // 10. 자동완성 & 커맨드 바 검색 결과
  // ============================================================================

  const autocompleteData = useMemo(() => {
    const raw = addressDraft.trim().toLowerCase();
    if (bindings?.isTauri && raw && remoteAutocomplete) {
      const mapped = (remoteAutocomplete.items || []).map((item, idx) => ({
        id: `remote-ac-${idx}`,
        title: item.title || item.url,
        url: item.url,
        domain: (() => {
          try {
            return new URL(item.url).hostname.replace(/^www\./, '');
          } catch {
            return item.url;
          }
        })(),
        kind:
          item.kind === 'tab'
            ? '열린 탭'
            : item.kind === 'bookmark'
              ? '북마크'
              : item.kind === 'history'
                ? '방문 기록'
                : '검색',
      }));
      const inline = remoteAutocomplete.inlineSuggestion || '';
      const ghostSuffix = inline.toLowerCase().startsWith(raw) ? inline.slice(raw.length) : '';
      return { list: mapped.slice(0, 5), ghostSuffix };
    }
    const candidates = [
      ...tabs
        .filter((t) => t.url.startsWith('http'))
        .map((t) => ({
          id: `at-${t.id}`,
          title: t.title,
          url: t.url,
          domain: t.domain,
          kind: '열린 탭',
          tabId: t.id,
        })),
      ...LOCAL_BOOKMARKS,
      ...LOCAL_HISTORY,
    ];

    const unique = [];
    const seen = new Set();
    candidates.forEach((c) => {
      if (!seen.has(c.url)) {
        seen.add(c.url);
        unique.push(c);
      }
    });

    const filtered = raw
      ? unique.filter(
          (c) =>
            c.domain.toLowerCase().includes(raw) ||
            c.url.toLowerCase().includes(raw) ||
            c.title.toLowerCase().includes(raw)
        )
      : unique;

    const list = filtered.slice(0, 4);
    if (raw) {
      list.push({
        id: 'search-fallback',
        title: `"${addressDraft.trim()}" 검색`,
        url: `https://www.google.com/search?q=${encodeURIComponent(addressDraft.trim())}`,
        domain: '웹 검색',
        kind: '검색',
      });
    }

    let ghostSuffix = '';
    if (raw && !raw.includes(' ')) {
      const match = unique.find(
        (c) =>
          c.domain.toLowerCase().startsWith(raw) ||
          c.url.replace(/^https?:\/\//, '').toLowerCase().startsWith(raw)
      );
      if (match) {
        const cleanTarget = match.url.replace(/^https?:\/\//, '');
        if (cleanTarget.toLowerCase().startsWith(raw)) {
          ghostSuffix = cleanTarget.slice(raw.length);
        }
      }
    }

    return { list: list.slice(0, 5), ghostSuffix };
  }, [addressDraft, tabs, bindings?.isTauri, remoteAutocomplete]);

  useEffect(() => {
    if (!bindings?.isTauri || !dockExpanded || !addressDraft.trim()) {
      setRemoteAutocomplete(null);
      return;
    }
    let cancelled = false;
    void Promise.resolve(bindings?.onGetAutocomplete?.(addressDraft.trim())).then((res) => {
      if (!cancelled && res) {
        setRemoteAutocomplete(res);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [bindings, dockExpanded, addressDraft]);

  useEffect(() => {
    bindings?.onOverlayOpenChange?.(
      tabSwitcherOpen ||
        Boolean(miniPreview) ||
        Boolean(readerTabId) ||
        (dockExpanded && autocompleteData.list.length > 0) ||
        Boolean(dockMoreOpen) ||
        Boolean(contextMenu)
    );
  }, [
    bindings,
    tabSwitcherOpen,
    miniPreview,
    readerTabId,
    dockExpanded,
    autocompleteData.list.length,
    dockMoreOpen,
    contextMenu,
  ]);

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
      .map((t) => ({
        id: `tab-${t.id}`,
        kind: 'tab',
        tabId: t.id,
        label: t.title,
        sub: t.domain || t.url,
        badge: '열린 탭',
      }));

    const actionItems = browserActions
      .filter((a) => !q || a.label.toLowerCase().includes(q) || a.sub.toLowerCase().includes(q))
      .map((a) => ({
        id: `act-${a.id}`,
        kind: 'action',
        actionId: a.id,
        label: a.label,
        sub: a.sub,
        badge: a.badge,
      }));

    const localItems = [...LOCAL_BOOKMARKS, ...LOCAL_HISTORY]
      .filter((b) => q && (b.title.toLowerCase().includes(q) || b.url.toLowerCase().includes(q)))
      .slice(0, 3)
      .map((b) => ({
        id: `loc-${b.id}`,
        kind: 'url',
        url: b.url,
        label: b.title,
        sub: b.domain,
        badge: b.kind,
      }));

    return [...actionItems.slice(0, 5), ...openTabItems.slice(0, 3), ...localItems];
  }, [cmdQuery, cmdAiMode, tabs, activeTab]);

  useEffect(() => {
    setCmdSelectedIdx(0);
  }, [cmdQuery, cmdAiMode]);

  // 전역 단축키
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (tabSwitcherOpen) {
          return;
        } else if (miniPreview) {
          void bindings?.onClosePreview?.();
          setMiniPreview(null);
        } else if (findBarOpen) {
          setFindBarOpen(false);
        } else if (inlineApproval) handleAbortAi('AI 작업을 중단했습니다.');
        else if (mentionMenuOpen) setMentionMenuOpen(false);
        else if (aiStage === 'command' || aiStage === 'interview' || aiStage === 'plan') {
          setAiStage('closed');
          if (bindings?.isTauri && bindings?.aiOverlay) {
            bindings.aiOverlay.onSetOverlayState('Idle');
          }
        } else if (readerTabId) {
          void bindings?.onCloseReader?.();
          setReaderTabId(null);
        } else if (capturePane) {
          setCapturePane(null);
          setCaptureRect(null);
        } else if (contextMenu) setContextMenu(null);
        else if (dockExpanded) setDockExpanded(false);
        else if (dockMoreOpen) setDockMoreOpen(false);
        else if (activeTab.type === 'settings' || activeTab.type === 'downloads') {
          handleCloseTab(activeTabId);
        } else if (aiStage === 'status') {
          handleAbortAi('AI 작업을 중단했습니다.');
        }
        return;
      }

      if (e.ctrlKey || e.metaKey) {
        const key = e.key.toLowerCase();
        if (key === 'k') {
          e.preventDefault();
          if (aiStage === 'command') {
            setAiStage('closed');
            if (bindings?.isTauri && bindings?.aiOverlay) {
              bindings.aiOverlay.onSetOverlayState('Idle');
            }
          } else {
            setAiStage('command');
            setCmdAiMode(false);
            setCmdQuery('');
            if (bindings?.isTauri && bindings?.aiOverlay) {
              bindings.aiOverlay.onSetOverlayState('Launcher');
            }
          }
        } else if (key === 'l') {
          e.preventDefault();
          revealDockNow();
          setDockExpanded(true);
          setTimeout(() => {
            addressInputRef.current?.focus();
            addressInputRef.current?.select();
          }, 25);
        } else if (key === 't' && e.shiftKey) {
          e.preventDefault();
          handleReopenClosedTab();
        } else if (key === 't') {
          e.preventDefault();
          handleNewTab();
        } else if (key === 'w') {
          e.preventDefault();
          if (!activeTab.pinned) handleCloseTab(activeTabId);
        } else if (key === 'j') {
          e.preventDefault();
          openInternalTab('downloads');
        } else if (key === 'f') {
          e.preventDefault();
          setFindBarOpen((prev) => !prev);
        } else if (key === 'r') {
          e.preventDefault();
          handleRefresh();
        } else if (key === 'p') {
          e.preventDefault();
          void bindings?.onPrintPage?.(activeTabId);
        } else if (key === 's') {
          e.preventDefault();
          void bindings?.onSavePage?.(activeTabId);
        } else if (e.key === '\\') {
          e.preventDefault();
          handleToggleSplitMode();
        } else if (e.key === '=' || e.key === '+') {
          e.preventDefault();
          const currentZoom = bindings?.zoomByTab?.[activeTabId] ?? 1.0;
          void bindings?.onSetZoom?.(activeTabId, Math.min(3, currentZoom + 0.1));
        } else if (e.key === '-') {
          e.preventDefault();
          const currentZoom = bindings?.zoomByTab?.[activeTabId] ?? 1.0;
          void bindings?.onSetZoom?.(activeTabId, Math.max(0.25, currentZoom - 0.1));
        } else if (key === '0') {
          e.preventDefault();
          void bindings?.onSetZoom?.(activeTabId, 1.0);
        } else if (key === 'tab' && !tabSwitcherOpen) {
          e.preventDefault();
          revealDockNow();
          setSwitcherViaCtrlTab(true);
          setTabSwitcherOpen(true);
        }
      } else if (e.key === 'F5') {
        e.preventDefault();
        handleRefresh();
      } else if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        void bindings?.onHistoryAction?.(activeTabId, 'back');
      } else if (e.altKey && e.key === 'ArrowRight') {
        e.preventDefault();
        void bindings?.onHistoryAction?.(activeTabId, 'forward');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  // ============================================================================
  // 11. 브라우저 · 탭 · 분할 · 다운로드 핸들러
  // ============================================================================

  const triggerLocalLoadingPulse = () => {
    setIsLoadingPage(true);
    const tid = setTimeout(() => setIsLoadingPage(false), 550);
    timersRef.current.push(tid);
  };

  const handleRefresh = () => {
    void bindings?.onHistoryAction?.(activeTabId, 'reload');
    triggerLocalLoadingPulse();
  };

  const assignActivePaneTab = (tabId, skipIpc = false) => {
    if (!skipIpc) {
      void bindings?.onActivateTab?.(tabId);
    }
    setReaderTabId(null);
    if (splitTabId && focusedPane === 'right') {
      if (tabId === leftTabId) setFocusedPane('left');
      else setSplitTabId(tabId);
    } else {
      if (tabId === splitTabId) setFocusedPane('right');
      else setLeftTabId(tabId);
    }
  };

  const handleToggleSplitMode = (targetTabId = null) => {
    setDockMoreOpen(false);
    setContextMenu(null);
    if (targetTabId) {
      if (targetTabId === leftTabId) return;
      void bindings?.onToggleSplitView?.(true, targetTabId, splitRatio / 100);
      setSplitTabId(targetTabId);
      setFocusedPane('right');
      setTabSwitcherOpen(false);
      return;
    }
    if (splitTabId) {
      void bindings?.onToggleSplitView?.(false);
      setSplitTabId(null);
      setFocusedPane('left');
      return;
    }
    const candidate = tabs.find((t) => t.id !== leftTabId);
    if (candidate) {
      void bindings?.onToggleSplitView?.(true, candidate.id, splitRatio / 100);
      setSplitTabId(candidate.id);
      setFocusedPane('right');
    }
  };

  const handleSwapSplitPanes = () => {
    if (!splitTabId) return;
    const prevLeft = leftTabId;
    setLeftTabId(splitTabId);
    setSplitTabId(prevLeft);
    setFocusedPane((p) => (p === 'left' ? 'right' : 'left'));
  };

  const handleCloseSplitPane = (pane) => {
    if (!splitTabId) return;
    void bindings?.onToggleSplitView?.(false);
    if (pane === 'left') setLeftTabId(splitTabId);
    setSplitTabId(null);
    setFocusedPane('left');
  };

  const handleNewTab = (preset = null) => {
    void bindings?.onCreateTab?.(preset?.url);
    const id = `tab-${Date.now()}`;
    const nextTab = preset
      ? {
          id,
          title: preset.title,
          domain: preset.domain,
          url: preset.url,
          originalUrl: preset.url,
          translated: false,
          pinned: false,
          audioPlaying: false,
          muted: false,
          groupId: null,
          isProtected: false,
          type: 'article',
          previewAccent: '#141413',
        }
      : {
          id,
          title: '새 탭',
          domain: 'newtab',
          url: '',
          originalUrl: '',
          translated: false,
          pinned: false,
          audioPlaying: false,
          muted: false,
          groupId: null,
          isProtected: false,
          type: 'newtab',
          previewAccent: '#71716E',
        };
    setTabs((prev) => [...prev, nextTab]);
    assignActivePaneTab(id, Boolean(bindings?.isTauri));
    setTabSwitcherOpen(false);
    if (!preset) {
      revealDockNow();
      setDockExpanded(true);
      setAddressDraft('');
      setTimeout(() => addressInputRef.current?.focus(), 30);
    }
  };

  const handleCloseTab = (tabId) => {
    const target = tabs.find((t) => t.id === tabId);
    if (!target || target.pinned) return;
    void bindings?.onCloseTab?.(tabId);

    const remaining = tabs.filter((t) => t.id !== tabId);
    setClosedTabs((prev) => [target, ...prev].slice(0, 10));

    if (remaining.length === 0) {
      const fallbackId = `tab-${Date.now()}`;
      setTabs([
        {
          id: fallbackId,
          title: '새 탭',
          domain: 'newtab',
          url: '',
          originalUrl: '',
          translated: false,
          pinned: false,
          audioPlaying: false,
          muted: false,
          groupId: null,
          isProtected: false,
          type: 'newtab',
          previewAccent: '#71716E',
        },
      ]);
      setLeftTabId(fallbackId);
      setSplitTabId(null);
      setFocusedPane('left');
      return;
    }

    setTabs(remaining);
    if (readerTabId === tabId) setReaderTabId(null);
    if (splitTabId === tabId) {
      setSplitTabId(null);
      setFocusedPane('left');
    } else if (leftTabId === tabId) {
      if (splitTabId) {
        setLeftTabId(splitTabId);
        setSplitTabId(null);
        setFocusedPane('left');
      } else {
        setLeftTabId(remaining[remaining.length - 1].id);
      }
    }
  };

  const handleReopenClosedTab = () => {
    void bindings?.onReopenClosedTab?.();
    if (closedTabs.length === 0) {
      showToast('복구할 닫은 탭이 없습니다.');
      return;
    }
    const [restored, ...rest] = closedTabs;
    setClosedTabs(rest);
    setTabs((prev) => [...prev, restored]);
    assignActivePaneTab(restored.id);
    setTabSwitcherOpen(false);
    showToast(`"${restored.title}" 탭을 복구했습니다.`);
  };

  const openInternalTab = (kind) => {
    setDockMoreOpen(false);
    setContextMenu(null);
    const existing = tabs.find((t) => t.type === kind);
    if (existing) {
      assignActivePaneTab(existing.id);
      return;
    }
    const id = `tab-${kind}-${Date.now()}`;
    const meta =
      kind === 'settings'
        ? { title: '설정', domain: 'glance://settings', url: 'glance://settings' }
        : { title: '다운로드', domain: 'glance://downloads', url: 'glance://downloads' };
    setTabs((prev) => [
      ...prev,
      {
        id,
        ...meta,
        originalUrl: meta.url,
        translated: false,
        pinned: false,
        audioPlaying: false,
        muted: false,
        groupId: null,
        isProtected: false,
        type: kind,
        previewAccent: '#141413',
      },
    ]);
    void bindings?.onCreateTab?.(meta.url);
    assignActivePaneTab(id, Boolean(bindings?.isTauri));
  };

  const navigateToUrl = (rawUrl) => {
    const trimmed = (rawUrl || '').trim();
    if (!trimmed) {
      setDockExpanded(false);
      return;
    }
    void bindings?.onNavigate?.(activeTabId, trimmed);
    if (trimmed === 'glance://settings') {
      openInternalTab('settings');
      setDockExpanded(false);
      return;
    }
    if (trimmed === 'glance://downloads') {
      openInternalTab('downloads');
      setDockExpanded(false);
      return;
    }

    const isUrl = /^https?:\/\//i.test(trimmed) || (trimmed.includes('.') && !trimmed.includes(' '));
    const finalUrl = isUrl
      ? /^https?:\/\//i.test(trimmed)
        ? trimmed
        : `https://${trimmed}`
      : `https://www.google.com/search?q=${encodeURIComponent(trimmed)}`;

    let domain = 'google.com';
    try {
      domain = new URL(finalUrl).hostname.replace(/^www\./, '');
    } catch {
      domain = trimmed;
    }

    const isProtected =
      domain.includes('checkout') || domain.includes('stripe') || finalUrl.includes('/pay');

    setTabs((prev) =>
      prev.map((t) =>
        t.id === activeTabId
          ? {
              ...t,
              url: finalUrl,
              originalUrl: finalUrl,
              domain,
              title: isUrl ? `${domain} — 페이지` : `${trimmed} - 검색`,
              type: isProtected ? 'checkout' : 'article',
              isProtected,
              translated: false,
            }
          : t
      )
    );
    setDockExpanded(false);
    triggerLocalLoadingPulse();
  };

  const handleToggleTranslate = (tabId) => {
    void bindings?.onToggleTranslate?.(tabId);
    setContextMenu(null);
    setTabs((prev) =>
      prev.map((t) => (t.id === tabId ? { ...t, translated: !t.translated } : t))
    );
  };

  const triggerSampleDownload = () => {
    const id = `dl-${Date.now()}`;
    const filename = `glance_report_${Math.floor(Math.random() * 90 + 10)}.pdf`;
    setDownloads((prev) => [
      {
        id,
        filename,
        domain: activeTab.domain || 'glance.dev',
        size: '3.8 MB',
        time: '진행 중',
        status: 'downloading',
        progress: 12,
      },
      ...prev,
    ]);

    let p = 12;
    const step = () => {
      p = Math.min(100, p + 22);
      setDownloads((prev) =>
        prev.map((d) => {
          if (d.id !== id || d.status !== 'downloading') return d;
          return p >= 100
            ? { ...d, progress: 100, status: 'completed', time: '방금 전' }
            : { ...d, progress: p };
        })
      );
      if (p < 100) {
        const tid = setTimeout(step, 500);
        timersRef.current.push(tid);
      } else {
        showToast(`${filename} 다운로드 완료`, '열기', () => openInternalTab('downloads'));
      }
    };
    const tid = setTimeout(step, 500);
    timersRef.current.push(tid);
  };

  const handleDragAiStart = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const el = aiContainerRef.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const offsetX = e.clientX - box.left;
    const offsetY = e.clientY - box.top;
    setIsDraggingAi(true);

    const onMove = (mv) => {
      const nextX = Math.min(
        Math.max(12, mv.clientX - offsetX),
        Math.max(12, window.innerWidth - box.width - 12)
      );
      const nextY = Math.min(
        Math.max(12, mv.clientY - offsetY),
        Math.max(12, window.innerHeight - 72)
      );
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

  const handleAbortAi = (reason = '사용자 요청으로 AI 작업을 중단했습니다.') => {
    if (bindings?.isTauri) {
      if (inlineApproval) void bindings?.hitl?.onEmergencyAbort?.();
      else void bindings?.aiOverlay?.onAbortTask?.();
    }
    clearTimers();
    setAiCursor(null);
    setInlineApproval(null);

    // 실행 중이거나 승인 대기 중이었다면 부분 응답·플랜 상태·stoppedStepId를 유지해 복구 UI 표시
    if (aiStage === 'status' || inlineApproval) {
      const stoppedId = activeStepRef.current.id || 'step-2';
      const stoppedLabel = activeStepRef.current.label || statusStep.text;
      if (isRunningPlan) {
        setPlanSteps((prev) =>
          prev.map((s) => (s.id === stoppedId || s.status === 'active' ? { ...s, status: 'stopped' } : s))
        );
      }
      setErrorOrAborted({
        kind: 'aborted',
        reason,
        stoppedStepId: stoppedId,
        stoppedStepLabel: stoppedLabel,
      });
      setResultContent((prev) => ({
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
  };

  // 오류 원인별 ErrorOrAborted 전환 (transient -> 재시도, auth_401 -> 설정 열기, context_overflow -> 새 대화)
  const triggerErrorOrAborted = useCallback(
    (kind, reason, stoppedStepId = null, stoppedStepLabel = null, partial = []) => {
      clearTimers();
      setAiCursor(null);
      setInlineApproval(null);

      const finalStoppedId = stoppedStepId || activeStepRef.current.id || 'step-1';
      const finalStoppedLabel = stoppedStepLabel || activeStepRef.current.label || statusStep.text;

      if (isRunningPlan) {
        setPlanSteps((prev) =>
          prev.map((s) =>
            s.id === finalStoppedId || s.status === 'active' ? { ...s, status: 'stopped' } : s
          )
        );
      }

      setErrorOrAborted({
        kind,
        reason,
        stoppedStepId: finalStoppedId,
        stoppedStepLabel: finalStoppedLabel,
      });

      const preservedBlocks =
        partial.length > 0
          ? partial
          : partialBlocksRef.current.length > 0
          ? [...partialBlocksRef.current]
          : ['응답을 생성하던 중 작업이 멈췄습니다.'];

      setResultContent({
        title:
          kind === 'auth_401'
            ? '인증 확인 필요'
            : kind === 'context_overflow'
            ? '대화 길이 초과'
            : kind === 'aborted'
            ? '작업 중단됨'
            : '일시적 오류 발생',
        visionSwitched: false,
        blocks: preservedBlocks,
      });
      setResultFocused(true);
      setAiStage('result');
    },
    [clearTimers, isRunningPlan, statusStep.text]
  );

  const handleResetAiConversation = () => {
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
  };

  // AI 가짜 커서 베지어 곡선 이동 (750ms 이동 + ±5deg 기울기 + 280ms 락온)
  const animateCursorToTarget = useCallback((targetEl, targetId, onArrive) => {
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

    const frame = (now) => {
      const rawT = Math.min(1, (now - startTime) / duration);
      const t = 1 - Math.pow(1 - rawT, 3);
      const inv = 1 - t;

      const x = inv * inv * startX + 2 * inv * t * ctrlX + t * t * endX;
      const y = inv * inv * startY + 2 * inv * t * ctrlY + t * t * endY;
      const tilt = Math.sin(rawT * Math.PI) * 5;

      setAiCursor({
        x,
        y,
        tilt,
        pressing: false,
        rippleKey: 0,
        targetId: rawT > 0.88 ? targetId : null,
      });

      if (rawT < 1) {
        rafRef.current = requestAnimationFrame(frame);
      } else {
        // 도착 직후 오토포커스 락온(280ms) + 120ms 호흡 후 팝오버 도킹 스냅
        setAiCursor({
          x: endX,
          y: endY,
          tilt: 0,
          pressing: false,
          rippleKey: 0,
          targetId,
        });
        const breath = setTimeout(() => onArrive({ x: endX, y: endY }), 120);
        timersRef.current.push(breath);
      }
    };

    rafRef.current = requestAnimationFrame(frame);
  }, []);

  // 2단계: <select> 드롭다운 선택 도구(select_option) 커서 이동 및 인라인 승인 호출
  const startSelectOptionStep = useCallback(
    (fromPlan = false) => {
      activeStepRef.current = { id: 'step-3', label: '뉴스레터 수신 주기 옵션 선택' };
      if (fromPlan) {
        setPlanSteps((prev) =>
          prev.map((s) =>
            s.id === 'step-2'
              ? { ...s, status: 'done' }
              : s.id === 'step-3'
              ? { ...s, status: 'active' }
              : s
          )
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
    [animateCursorToTarget]
  );

  // 브라우저 조작 플로우 (축소형 상태바 1.4s 체류 -> AI 가짜 커서 750ms -> type_text 승인 -> select_option 승인)
  const startCursorActionFlow = useCallback(
    (fromPlan = false, startAtSelectOnly = false) => {
      clearTimers();
      setErrorOrAborted(null);
      lastRunRef.current = () => startCursorActionFlow(fromPlan, startAtSelectOnly);
      partialBlocksRef.current = ['1단계: 현재 페이지의 뉴스레터 구독 폼 구조를 확인했습니다.'];

      if (activeTab.id !== 'tab-article') {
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
        setPlanSteps((prev) =>
          prev.map((s, idx) =>
            idx === 0 ? { ...s, status: 'active' } : { ...s, status: 'pending' }
          )
        );
      }
      setStatusStep({ key: Date.now(), text: '현재 페이지 구조 및 본문 분석 중...' });

      // 최소 1.4s 체류 후 다음 스텝
      const t1 = setTimeout(() => {
        activeStepRef.current = { id: 'step-2', label: '담당자 이메일 입력' };
        if (fromPlan) {
          setPlanSteps((prev) =>
            prev.map((s, idx) =>
              idx === 0
                ? { ...s, status: 'done' }
                : idx === 1
                ? { ...s, status: 'active' }
                : s
            )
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
    [activeTab.id, animateCursorToTarget, clearTimers, startSelectOptionStep]
  );

  // 인라인 승인 [승인] 클릭 -> 550ms 2겹 코발트 클릭 파동 -> type_text/select_option 반영 -> 다음 단계 또는 결과 모핑
  const handleApproveInlineAction = () => {
    if (!inlineApproval) return;
    if (bindings?.isTauri && bindings?.hitl?.pendingApproval) {
      void bindings.hitl.onApprove(inlineApproval.value);
      setInlineApproval(null);
      return;
    }
    const { action, value: approvedValue, targetId, fromPlan, x, y } = inlineApproval;
    setInlineApproval(null);

    setAiCursor({
      x,
      y,
      tilt: 0,
      pressing: true,
      rippleKey: Date.now(),
      targetId,
    });

    if (action === 'type_text') {
      setStatusStep({ key: Date.now(), text: '담당자 이메일 값을 입력하는 중...' });

      const t1 = setTimeout(() => {
        setMockEmail(approvedValue);
        partialBlocksRef.current = [
          ...partialBlocksRef.current,
          `2단계: 담당자 이메일란에 ${approvedValue} 값을 입력했습니다.`,
        ];
        setAiCursor((prev) => (prev ? { ...prev, pressing: false } : null));
      }, 320);

      // 이어서 <select> 수신 주기 선택(select_option) 단계로 자연스럽게 이동
      const t2 = setTimeout(() => {
        startSelectOptionStep(fromPlan);
      }, 1100);

      timersRef.current.push(t1, t2);
      return;
    }

    if (action === 'select_option') {
      setStatusStep({ key: Date.now(), text: `수신 주기를 "${approvedValue}"(으)로 선택하는 중...` });

      const t1 = setTimeout(() => {
        setMockFrequency(approvedValue);
        partialBlocksRef.current = [
          ...partialBlocksRef.current,
          `3단계: 수신 주기 드롭다운에서 "${approvedValue}" 옵션을 선택했습니다.`,
        ];
        setAiCursor((prev) => (prev ? { ...prev, pressing: false } : null));
        if (fromPlan || isRunningPlan) {
          setPlanSteps((prev) => prev.map((s) => ({ ...s, status: 'done' })));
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

  const handleRejectInlineAction = (reason) => {
    if (bindings?.isTauri && bindings?.hitl?.pendingApproval) {
      void bindings.hitl.onReject(reason);
      setInlineApproval(null);
      return;
    }
    const stoppedId = activeStepRef.current.id || 'step-2';
    const stoppedLabel = activeStepRef.current.label || inlineApproval?.fieldLabel || '요소 제어';
    triggerErrorOrAborted(
      'aborted',
      reason
        ? `사용자가 작업을 거절했습니다: "${reason}"`
        : '사용자 요청으로 해당 단계를 거절하고 중단했습니다.',
      stoppedId,
      stoppedLabel
    );
  };

  // 오류 복구 UI 테스트용 시뮬레이터 (일시 오류 / 401 인증 실패 / 컨텍스트 초과)
  const simulateErrorFlow = useCallback(
    (errorKind) => {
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
          triggerErrorOrAborted(
            'auth_401',
            'API 키 인증에 실패했습니다(401). 설정에서 키를 다시 확인해 주세요.',
            'step-2',
            '모델 응답 생성 및 도구 호출'
          );
        } else if (errorKind === 'context_overflow') {
          triggerErrorOrAborted(
            'context_overflow',
            '대화 컨텍스트 한도를 초과했습니다. 새 대화를 시작해 주세요.',
            'step-2',
            '모델 응답 생성 및 도구 호출'
          );
        } else {
          triggerErrorOrAborted(
            'transient',
            '요청 시간이 초과되어 도구 응답을 받지 못했습니다. 잠시 후 다시 시도할 수 있습니다.',
            'step-2',
            '모델 응답 생성 및 도구 호출'
          );
        }
      }, 1100);
      timersRef.current.push(t);
    },
    [clearTimers, triggerErrorOrAborted]
  );

  // 일반 / 인터뷰 마크다운 결과 실행 플로우 (최소 1.4s 체류)
  const executeResultFlow = useCallback(
    (prompt, interviewOpts = null, hadCaptureChip = false) => {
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
        !blockedContext &&
        visionAutoSwitch &&
        (hadClip || visualKeywords.some((k) => prompt.includes(k)));

      setCapturedClip(null);
      clearRichEditor();
      setIsRunningPlan(false);

      setAiStage('status');
      setStatusStep({
        key: Date.now(),
        text: blockedContext
          ? '일반 대화 응답 생성 중...'
          : shouldSwitchVision
          ? '화면 분석 모드로 전환됨'
          : '페이지 핵심 맥락 정리 중...',
      });

      const t1 = setTimeout(() => {
        const formatLabel = interviewOpts
          ? `${interviewOpts.format} · ${interviewOpts.depth} · ${interviewOpts.tone}`
          : null;

        const blocks = blockedContext
          ? [
              '보안 보호 모드가 활성화되어 페이지 정보는 0바이트로 차단하고 일반 대화로 응답했습니다.',
              '결제 화면의 내용이 꼭 필요하다면 Ctrl+K를 열어 [1회 허용]을 눌러주세요.',
            ]
          : usedOneTimeAllow
          ? [
              '1회 허용된 결제 화면을 확인했습니다. 월간 구독 금액은 $24.00이며, 전송 완료와 함께 보안 보호 모드로 자동 복귀했습니다.',
            ]
          : shouldSwitchVision
          ? [
              '선택하신 화면 영역의 차트를 분석한 결과, 풀 블리드 전환 후 화면 가용 면적이 96%로 크게 향상되었습니다.',
              '기존 2단 크롬(64%) 및 사이드바 고정형(72%) 대비 압도적인 콘텐츠 몰입도를 제공합니다.',
            ]
          : [
              formatLabel ? `[선택 조건: ${formatLabel}]` : '현재 페이지 핵심 요약입니다.',
              '1. 멀티라인 인라인 칩 에디터: @plan, @탭, 캡처 칩을 문장 중간에 직접 배치해 복합 지시를 자연스럽게 작성합니다.',
              '2. 세로 스택 탭 그룹: 접힌 그룹은 세로 카드로 압축되며 Ctrl+Tab 2축 탐색으로 빠르게 오갑니다.',
              '3. 포커스 기반 투명도: 바깥 웹페이지를 클릭하면 결과 창이 10%로 흐려지며 본문이 클릭 통과됩니다.',
            ];

        setResultContent({
          title: prompt,
          visionSwitched: shouldSwitchVision,
          blocks,
        });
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
      visionAutoSwitch,
    ]
  );

  // AI 프롬프트 제출 분기 (플랜 모드 / 커서 제어 / 인라인 인터뷰 / 일반 결과)
  const handleSubmitAiPrompt = (overridePrompt = null, forcePlan = false) => {
    if (!apiConfigured) {
      showToast('API 키를 먼저 설정해 주세요.');
      return;
    }

    const parsed = overridePrompt
      ? {
          text: overridePrompt,
          hasPlan: forcePlan || overridePrompt.includes('@plan'),
          hasCapture: false,
          mentionedTabIds: [],
        }
      : parseRichEditor();

    const promptText = parsed.text.trim();
    if (!promptText) return;

    if (bindings?.isTauri && bindings?.aiOverlay) {
      void bindings.aiOverlay.onSendMessage({
        tabId: activeTabId,
        text: promptText,
        quoteText: bindings.aiOverlay.quoteText ?? undefined,
        regionCropBase64: bindings.aiOverlay.regionCropBase64 ?? undefined,
        mentionedTabIds:
          parsed.mentionedTabIds && parsed.mentionedTabIds.length > 0
            ? parsed.mentionedTabIds
            : undefined,
        planMode: parsed.hasPlan,
      });
      clearRichEditor();
      return;
    }

    // 1) @plan 포함 시 -> 플랜 모드 프리뷰 카드
    if (parsed.hasPlan) {
      setPlanPrompt(promptText.replace(/@plan/g, '').trim() || '페이지 분석 및 이메일 입력');
      setPlanSteps(DEFAULT_PLAN_STEPS.map((s) => ({ ...s, enabled: true, status: 'pending' })));
      setAiStage('plan');
      return;
    }

    // 2) 브라우저 제어 키워드 -> AI 가짜 커서 + 인라인 승인 (이메일 입력 / 수신 주기 선택)
    if (
      promptText.includes('수신 주기') ||
      promptText.includes('옵션') ||
      promptText.includes('드롭다운')
    ) {
      clearRichEditor();
      startCursorActionFlow(false, true);
      return;
    }

    if (
      promptText.includes('이메일') ||
      promptText.includes('입력') ||
      promptText.includes('작성')
    ) {
      clearRichEditor();
      startCursorActionFlow(false, false);
      return;
    }

    // 3) 모호한 정리/요약 명령 -> 선택적 인라인 인터뷰 (3-B)
    if (
      !isProtectedActive &&
      (promptText.includes('정리') || promptText.includes('요약') || promptText.includes('분석'))
    ) {
      setInterviewPrompt(promptText);
      setInterviewAnswers({ format: null, depth: null, tone: null });
      setAiStage('interview');
      return;
    }

    executeResultFlow(promptText, null, parsed.hasCapture);
  };

  // 커맨드 바 검색 항목 실행
  const handleExecuteCommandItem = (item) => {
    if (item.kind === 'tab') {
      assignActivePaneTab(item.tabId);
      setAiStage('closed');
    } else if (item.kind === 'url') {
      navigateToUrl(item.url);
      setAiStage('closed');
    } else if (item.kind === 'action') {
      const id = item.actionId;
      if (id === 'translate') {
        handleToggleTranslate(activeTabId);
        setAiStage('closed');
      } else if (id === 'reader') {
        if (readerTabId) {
          void bindings?.onCloseReader?.();
          setReaderTabId(null);
        } else {
          void bindings?.onOpenReader?.(activeTabId);
          setReaderTabId(activeTabId);
        }
        setAiStage('closed');
      } else if (id === 'split') {
        handleToggleSplitMode();
        setAiStage('closed');
      } else if (id === 'distraction-exception') {
        if (activeTab.domain && !distractionExceptions.includes(activeTab.domain)) {
          setDistractionExceptions((prev) => [...prev, activeTab.domain]);
          showToast(`${activeTab.domain}을(를) 방해 요소 숨기기 예외에 추가했습니다.`);
        }
        setAiStage('closed');
      } else if (id === 'boosts' || id === 'settings') {
        openInternalTab('settings');
        setAiStage('closed');
      } else if (id === 'external') {
        showToast(`외부 기본 브라우저로 ${activeTab.domain}을(를) 열었습니다.`);
        setAiStage('closed');
      }
    }
  };

  // ============================================================================
  // 13. 웹뷰 인터랙션 (우클릭 메뉴, 텍스트 선택, 영역 캡처, 분할 버블)
  // ============================================================================

  const getPaneRef = (pane) => (pane === 'right' ? rightPaneRef : leftPaneRef);

  const handlePaneContextMenu = (e, pane, tab) => {
    if (tab.type === 'settings' || tab.type === 'downloads') return;
    e.preventDefault();
    setFocusedPane(pane);
    const paneEl = getPaneRef(pane).current;
    if (!paneEl) return;
    const isOnImage = Boolean(e.target.closest('[data-saveable-image]'));
    const rect = paneEl.getBoundingClientRect();
    const x = Math.min(e.clientX - rect.left, Math.max(8, rect.width - 230));
    const y = Math.min(e.clientY - rect.top, Math.max(8, rect.height - 390));
    setContextMenu({ pane, x: Math.max(8, x), y: Math.max(8, y), isOnImage });
    setSelectionPopup(null);
  };

  const handlePaneMouseUp = (pane) => {
    if (capturePane) return;
    const sel = window.getSelection();
    const text = sel?.toString().trim();
    const paneEl = getPaneRef(pane).current;
    if (text && text.length > 3 && paneEl && sel.rangeCount > 0) {
      const rangeRect = sel.getRangeAt(0).getBoundingClientRect();
      const paneRect = paneEl.getBoundingClientRect();
      if (
        rangeRect.left >= paneRect.left &&
        rangeRect.right <= paneRect.right + 20 &&
        rangeRect.top >= paneRect.top
      ) {
        setSelectionPopup({
          pane,
          text,
          x: Math.min(
            Math.max(80, rangeRect.left - paneRect.left + rangeRect.width / 2),
            paneRect.width - 80
          ),
          y: Math.max(12, rangeRect.top - paneRect.top - 42),
        });
        return;
      }
    }
    setSelectionPopup(null);
  };

  const handleCaptureMouseDown = (e, pane, tab) => {
    e.preventDefault();
    e.stopPropagation();
    const paneEl = getPaneRef(pane).current;
    if (!paneEl) return;
    const box = paneEl.getBoundingClientRect();
    const startX = Math.min(Math.max(0, e.clientX - box.left), box.width);
    const startY = Math.min(Math.max(0, e.clientY - box.top), box.height);
    captureStartRef.current = { x: startX, y: startY };
    const initial = { x: startX, y: startY, w: 0, h: 0 };
    captureRectRef.current = initial;
    setCaptureRect(initial);

    const onWinMove = (mv) => {
      if (!captureStartRef.current) return;
      const curBox = paneEl.getBoundingClientRect();
      const cx = Math.min(Math.max(0, mv.clientX - curBox.left), curBox.width);
      const cy = Math.min(Math.max(0, mv.clientY - curBox.top), curBox.height);
      const sx = captureStartRef.current.x;
      const sy = captureStartRef.current.y;
      const next = {
        x: Math.min(sx, cx),
        y: Math.min(sy, cy),
        w: Math.abs(cx - sx),
        h: Math.abs(cy - sy),
      };
      captureRectRef.current = next;
      setCaptureRect(next);
    };

    const onWinUp = () => {
      window.removeEventListener('mousemove', onWinMove);
      window.removeEventListener('mouseup', onWinUp);
      const rect = captureRectRef.current;
      captureStartRef.current = null;
      captureRectRef.current = null;
      setCapturePane(null);
      setCaptureRect(null);
      if (rect && rect.w > 8 && rect.h > 8) {
        const label = `영역 캡처 (${Math.round(rect.w)}x${Math.round(rect.h)})`;
        setCapturedClip({ label, domain: tab.domain, pane, tabId: tab.id, rect });
        setAiStage('command');
        activateAiMode('');
        setTimeout(() => insertInlineChip('capture', label), 50);
      }
    };

    window.addEventListener('mousemove', onWinMove);
    window.addEventListener('mouseup', onWinUp);
  };

  const handleBubbleDragStart = (e, pane) => {
    e.preventDefault();
    e.stopPropagation();
    const paneEl = getPaneRef(pane).current;
    if (!paneEl) return;
    const bubbleEl = e.currentTarget.closest('[data-split-bubble]');
    if (!bubbleEl) return;

    const bubbleBox = bubbleEl.getBoundingClientRect();
    const offsetX = e.clientX - bubbleBox.left;
    const offsetY = e.clientY - bubbleBox.top;

    setDraggingBubblePane(pane);

    const onMove = (mv) => {
      const curPaneBox = paneEl.getBoundingClientRect();
      const maxX = Math.max(8, curPaneBox.width - bubbleBox.width - 8);
      const maxY = Math.max(8, curPaneBox.height - bubbleBox.height - 8);
      const nextX = Math.min(Math.max(8, mv.clientX - curPaneBox.left - offsetX), maxX);
      const nextY = Math.min(Math.max(8, mv.clientY - curPaneBox.top - offsetY), maxY);
      setSplitBubblePos((prev) => ({ ...prev, [pane]: { x: nextX, y: nextY } }));
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setDraggingBubblePane(null);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // ============================================================================
  // 14. 디자인 토큰
  // ============================================================================

  const themeVars = darkMode
    ? {
        '--bg-frame': '#0D0D0C',
        '--bg-sidebar': '#151514',
        '--bg-surface': '#1F1F1D',
        '--bg-subtle': '#282826',
        '--bg-dock': '#F4F4F2',
        '--bg-reader-sepia': '#1E1B18',
        '--text-primary': '#F4F4F2',
        '--text-on-dock': '#141413',
        '--text-muted': '#8E8E8A',
        '--ring-subtle': 'rgba(244, 244, 242, 0.09)',
        '--accent-signal': '#3B82F6',
        '--status-danger': '#EF4444',
      }
    : {
        '--bg-frame': '#ECECE9',
        '--bg-sidebar': '#F6F6F4',
        '--bg-surface': '#FFFFFF',
        '--bg-subtle': '#EAEAE6',
        '--bg-dock': '#141413',
        '--bg-reader-sepia': '#F5EFE6',
        '--text-primary': '#141413',
        '--text-on-dock': '#F4F4F2',
        '--text-muted': '#71716E',
        '--ring-subtle': 'rgba(20, 20, 19, 0.08)',
        '--accent-signal': '#2563EB',
        '--status-danger': '#DC2626',
      };

  const dockVisible =
    !tabSwitcherOpen && !miniPreview && (!dockAutoHide || dockRevealed || dockExpanded || dockMoreOpen);

  const activeBoostCss = useMemo(() => {
    return boosts
      .filter((b) => b.isEnabled && activeTab?.domain?.includes(b.domainPattern))
      .map((b) => b.customCss)
      .join('\n');
  }, [boosts, activeTab]);

  const allInterviewAnswered = Boolean(
    interviewAnswers.format && interviewAnswers.depth && interviewAnswers.tone
  );

  // ============================================================================
  // 15. 개별 웹뷰 패널 렌더러
  // ============================================================================

  const renderWebViewPane = (pane, tab, paneStyle = {}) => {
    const isFocused = !splitTabId || focusedPane === pane;
    const bubblePos = splitBubblePos[pane];
    const isDraggingThisBubble = draggingBubblePane === pane;
    const isReaderOpenHere = readerTabId === tab.id;

    return (
      <section
        key={pane}
        ref={getPaneRef(pane)}
        style={paneStyle}
        onMouseDown={() => {
          setFocusedPane(pane);
          if (splitTabId) {
            void bindings?.onToggleSplitView?.(true, splitTabId, splitRatio / 100, pane);
          }
          if (aiStage === 'result') setResultFocused(false);
        }}
        onContextMenu={(e) => handlePaneContextMenu(e, pane, tab)}
        onMouseUp={() => handlePaneMouseUp(pane)}
        className="relative min-w-0 bg-[var(--bg-surface)] overflow-hidden flex flex-col group/pane"
      >
        {/* 2분할 버블 통합형 포커스 */}
        {splitTabId && (
          <div
            data-split-bubble
            style={bubblePos ? { left: bubblePos.x, top: bubblePos.y } : { right: 10, top: 10 }}
            className={`absolute z-30 flex items-center gap-1 px-1.5 h-7 rounded-full shadow-md backdrop-blur-sm transition-all duration-150 ${
              isFocused
                ? 'opacity-100 bg-[var(--bg-dock)] text-[var(--text-on-dock)]'
                : isDraggingThisBubble
                ? 'opacity-100 bg-[var(--bg-surface)]/95 text-[var(--text-primary)] ring-1 ring-inset ring-[var(--accent-signal)]/50'
                : 'opacity-0 group-hover/pane:opacity-100 bg-[var(--bg-surface)]/95 text-[var(--text-primary)] ring-1 ring-inset ring-[var(--ring-subtle)]'
            }`}
          >
            <div
              onMouseDown={(e) => handleBubbleDragStart(e, pane)}
              title="드래그하여 위치 이동"
              className={`flex items-center gap-1 pl-0.5 pr-1 cursor-grab active:cursor-grabbing ${
                isFocused
                  ? 'opacity-85 hover:opacity-100'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <GripVertical className="w-3 h-3 shrink-0" strokeWidth={1.5} />
              <span className="text-[10.5px] font-medium max-w-[105px] truncate">
                {tab.domain || tab.title}
              </span>
            </div>
            <button
              onClick={(e) => {
                e.stopPropagation();
                handleSwapSplitPanes();
              }}
              title="좌우 교체"
              className="w-5 h-5 rounded-full flex items-center justify-center opacity-75 hover:opacity-100 hover:bg-white/15"
            >
              <ArrowLeftRight className="w-3 h-3" strokeWidth={1.5} />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                handleCloseSplitPane(pane);
              }}
              title="분할 닫기"
              className="w-5 h-5 rounded-full flex items-center justify-center opacity-75 hover:opacity-100 hover:bg-white/15"
            >
              <X className="w-3 h-3" strokeWidth={1.5} />
            </button>
          </div>
        )}

        {pane === 'left' && pinned && (
          <div className="absolute top-3 left-3 z-20 px-2.5 py-1 rounded-full bg-[var(--bg-subtle)] ring-1 ring-inset ring-[var(--ring-subtle)] text-[11px] font-medium text-[var(--text-muted)] inline-flex items-center gap-1 pointer-events-none">
            <Pin className="w-3 h-3" strokeWidth={1.5} />
            <span>고정됨</span>
          </div>
        )}

        {/* 텍스트 선택 플로팅 [AI에게 묻기] -> 인라인 인용 칩으로 삽입 */}
        {selectionPopup?.pane === pane && !tab.isProtected && (
          <button
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              const snippet =
                selectionPopup.text.length > 26
                  ? `${selectionPopup.text.slice(0, 26)}...`
                  : selectionPopup.text;
              setSelectionPopup(null);
              setAiStage('command');
              activateAiMode('');
              setTimeout(() => insertInlineChip('quote', `인용: ${snippet}`), 50);
              window.getSelection()?.removeAllRanges();
            }}
            style={{ left: selectionPopup.x, top: selectionPopup.y }}
            className="absolute -translate-x-1/2 z-30 h-8 px-3 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium shadow-lg inline-flex items-center gap-1.5"
          >
            <MessageSquare className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>AI에게 묻기</span>
          </button>
        )}

        {bindings?.errorByTab?.[tab.id] && (
          <div
            data-testid="tab-error-fallback"
            className="mx-4 mt-3 flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200"
          >
            <span>{bindings.errorByTab[tab.id]}</span>
            <button
              type="button"
              onClick={() => handleRefresh()}
              className="shrink-0 rounded-lg bg-red-700 px-3 py-1 font-medium text-white hover:bg-red-600"
            >
              다시 시도
            </button>
          </div>
        )}

        {isReaderOpenHere ? (
          <ReaderViewOverlay
            tab={tab}
            remoteContent={bindings?.readerContent}
            onExit={() => {
              void bindings?.onCloseReader?.();
              setReaderTabId(null);
            }}
          />
        ) : (
          <div className={`flex-1 overflow-y-auto select-text ${tabSwitcherOpen ? 'pointer-events-none' : ''}`}>
            {tab.type === 'settings' && (
              <SettingsInternalPage
                isDefaultBrowser={isDefaultBrowser}
                setIsDefaultBrowser={(val) => {
                  if (val) void bindings?.onOpenDefaultBrowserSettings?.();
                  setIsDefaultBrowser(val);
                }}
                darkMode={darkMode}
                setDarkMode={(val) => {
                  void bindings?.onUpdateSettings?.({ theme: val ? 'dark' : 'light' });
                  setDarkMode(val);
                }}
                dockAutoHide={dockAutoHide}
                setDockAutoHide={(val) => {
                  void bindings?.onUpdateSettings?.({ dockAutoHide: val });
                  setDockAutoHide(val);
                }}
                pinned={pinned}
                setPinned={(val) => {
                  void bindings?.onToggleAlwaysOnTop?.(val);
                  setPinned(val);
                }}
                primaryProvider={primaryProvider}
                setPrimaryProvider={(val) => {
                  void bindings?.onSaveProvider?.({
                    providerType: val.toLowerCase().includes('gemini')
                      ? 'gemini'
                      : val.toLowerCase().includes('ollama')
                        ? 'ollama'
                        : 'openai_compat',
                    model: val,
                    setActive: true,
                  });
                  setPrimaryProvider(val);
                }}
                apiConfigured={apiConfigured}
                setApiConfigured={setApiConfigured}
                visionAutoSwitch={visionAutoSwitch}
                setVisionAutoSwitch={(val) => {
                  void bindings?.onUpdateSettings?.({ autoSwitchVision: val });
                  setVisionAutoSwitch(val);
                }}
                distractionFreeEnabled={distractionFreeEnabled}
                setDistractionFreeEnabled={(val) => {
                  void bindings?.onUpdateSettings?.({ adblockEnabled: val });
                  setDistractionFreeEnabled(val);
                }}
                distractionExceptions={distractionExceptions}
                setDistractionExceptions={(val) => {
                  const nextList = typeof val === 'function' ? val(distractionExceptions) : val;
                  void bindings?.onUpdateSettings?.({ adblockExceptions: nextList });
                  setDistractionExceptions(nextList);
                }}
                boosts={boosts}
                setBoosts={setBoosts}
                onClearBrowsingData={(opts) => {
                  void bindings?.onClearBrowsingData?.({
                    clearCookies: Boolean(opts.cookies),
                    clearCache: Boolean(opts.cache),
                    clearHistory: Boolean(opts.history),
                  });
                  const cleared = [
                    opts.cookies && '쿠키',
                    opts.cache && '캐시',
                    opts.history && '방문 기록',
                  ]
                    .filter(Boolean)
                    .join(', ');
                  showToast(`${cleared} 데이터를 초기화했습니다.`);
                }}
                onTestConnection={() => {
                  const providerType = primaryProvider.toLowerCase().includes('gemini')
                    ? 'gemini'
                    : primaryProvider.toLowerCase().includes('ollama')
                      ? 'ollama'
                      : 'openai_compat';
                  void bindings?.onTestProviderConnection?.({
                    providerType,
                    model: primaryProvider,
                  });
                }}
                onUpsertBoost={(boost) => void bindings?.onUpsertBoost?.(boost)}
                onDeleteBoost={(id) => void bindings?.onDeleteBoost?.(id)}
                syncedProviders={bindings?.syncedProviders}
                blockedDomains={bindings?.syncedBlockedDomains}
                onUpsertBlockedDomain={(domainPattern, isEnabled) =>
                  void bindings?.onUpsertBlockedDomain?.(domainPattern, isEnabled)
                }
                onDeleteBlockedDomain={(id) => void bindings?.onDeleteBlockedDomain?.(id)}
                sitePermissions={bindings?.syncedSitePermissions}
                onUpsertSitePermission={(domain, permissionType, decision) =>
                  void bindings?.onUpsertSitePermission?.(domain, permissionType, decision)
                }
                onClosePage={() => handleCloseTab(tab.id)}
                showToast={showToast}
              />
            )}

            {tab.type === 'downloads' && (
              <DownloadsInternalPage
                downloads={downloads}
                onTriggerSampleDownload={triggerSampleDownload}
                onCancelDownload={(id) => {
                  void bindings?.onCancelDownload?.(id);
                  setDownloads((prev) =>
                    prev.map((d) => (d.id === id ? { ...d, status: 'cancelled' } : d))
                  );
                  showToast('다운로드를 취소했습니다.');
                }}
                onOpenDownload={(dl) => {
                  void bindings?.onOpenDownload?.(dl.id);
                  showToast(`${dl.filename} 파일을 열었습니다.`);
                }}
                onOpenFolder={(dl) => {
                  void bindings?.onOpenDownloadFolder?.(dl.id);
                  showToast(`${dl.filename}이(가) 저장된 폴더를 열었습니다.`);
                }}
                onRemoveDownload={(id) => {
                  void bindings?.onRemoveDownload?.(id);
                  setDownloads((prev) => prev.filter((d) => d.id !== id));
                }}
                onClearAll={() => {
                  void bindings?.onClearDownloadHistory?.();
                  setDownloads((prev) => prev.filter((d) => d.status === 'downloading'));
                  showToast('완료된 다운로드 기록을 비웠습니다.');
                }}
                onClosePage={() => handleCloseTab(tab.id)}
              />
            )}

            {tab.type === 'audio-stream' && (
              <div className="h-full flex items-center justify-center p-8 pb-24">
                <div className="w-full max-w-md p-6 rounded-2xl bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] space-y-6">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-mono text-[var(--text-muted)]">
                      RADIO.GLANCE.FM · LIVE
                    </span>
                    <span className="text-[11px] font-medium text-[var(--text-muted)]">
                      {tab.muted ? '음소거됨' : '재생 중'}
                    </span>
                  </div>
                  <div className="space-y-1">
                    <h1 className="text-[20px] font-semibold tracking-[-0.02em]">Ambient Focus Stream</h1>
                    <p className="text-[12.5px] text-[var(--text-muted)]">
                      집중 작업용 로우파이 & 화이트 노이즈 채널 (고정 탭)
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() =>
                        setTabs((prev) =>
                          prev.map((t) =>
                            t.id === tab.id ? { ...t, audioPlaying: !t.audioPlaying } : t
                          )
                        )
                      }
                      className="h-9 px-4 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium inline-flex items-center gap-1.5"
                    >
                      {tab.audioPlaying ? (
                        <>
                          <Pause className="w-3.5 h-3.5" strokeWidth={1.5} />
                          <span>일시 정지</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5" strokeWidth={1.5} />
                          <span>재생</span>
                        </>
                      )}
                    </button>
                    <button
                      onClick={() => {
                        void bindings?.onToggleMuteTab?.(tab.id);
                        setTabs((prev) =>
                          prev.map((t) => (t.id === tab.id ? { ...t, muted: !t.muted } : t))
                        );
                      }}
                      className="h-9 px-3.5 rounded-full bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] text-[12px] font-medium inline-flex items-center gap-1.5"
                    >
                      {tab.muted ? (
                        <VolumeX className="w-3.5 h-3.5" strokeWidth={1.5} />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                      )}
                      <span>{tab.muted ? '음소거 해제' : '음소거'}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {tab.type === 'article' && (
              <article className="max-w-2xl mx-auto px-8 pt-12 pb-28 space-y-7">
                <header className="space-y-3">
                  <div className="text-[11px] font-medium text-[var(--text-muted)] tracking-[0.02em]">
                    {tab.domain.toUpperCase()} · ARCHITECTURE
                  </div>
                  <h1 className="boost-article-title text-[26px] font-semibold tracking-[-0.03em] leading-[1.24]">
                    {tab.translated ? 'Next-Generation Desktop Browser Architecture' : tab.title}
                  </h1>
                  <p className="boost-article-lead text-[13.5px] leading-[1.68] text-[var(--text-muted)]">
                    Ctrl+K → Tab으로 멀티라인 AI 에디터를 열고 @plan 또는 @탭을 문장 중간에 넣어보세요.
                    하단 탭 카운터(또는 Ctrl+Tab)에서는 3개 탭이 묶인 '리서치' 세로 스택 그룹을 확인할 수 있습니다.
                  </p>
                </header>

                <div
                  data-saveable-image="true"
                  className="p-5 rounded-xl bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] space-y-3"
                >
                  <div className="flex items-center justify-between text-[11.5px] text-[var(--text-muted)]">
                    <span>Figure 1. 풀 블리드 전환 후 화면 가용 면적 비교</span>
                    <span className="font-mono">우클릭: 이미지 저장</span>
                  </div>
                  <div className="h-24 flex items-end gap-3 pt-2">
                    {[
                      ['기존 2단 크롬', 64, false],
                      ['사이드바 고정형', 72, false],
                      ['Glance 풀 블리드', 96, true],
                    ].map(([label, pct, highlight]) => (
                      <div key={label} className="flex-1 flex flex-col items-center gap-1.5">
                        <span className="text-[11px] font-mono text-[var(--text-muted)]">{pct}%</span>
                        <div className="w-full h-14 bg-[var(--bg-subtle)] rounded-md flex items-end overflow-hidden">
                          <div
                            style={{ height: `${pct}%` }}
                            className={`w-full rounded-t-md ${
                              highlight ? 'bg-[var(--accent-signal)]' : 'bg-[var(--text-muted)]/40'
                            }`}
                          />
                        </div>
                        <span className="text-[11px] text-[var(--text-muted)]">{label}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-3 text-[13.5px] leading-[1.75] text-[var(--text-primary)]/90">
                  <p>
                    고정형 사이드바를 제거하고 투명 플로팅 오버레이로 전환하면, 필요한 순간에만{' '}
                    <button
                      onClick={(e) => {
                        if (e.shiftKey) {
                          e.preventDefault();
                          const previewUrl = 'https://docs.tauri.app/v2/webview-composition';
                          void bindings?.onOpenPreview?.(previewUrl);
                          setMiniPreview({
                            title: 'Tauri v2 WebView2 컴포지션 아키텍처 문서',
                            domain: 'docs.tauri.app',
                            url: previewUrl,
                          });
                        } else {
                          showToast('Shift + 클릭으로 미니 팝업 프리뷰를 열어보세요.');
                        }
                      }}
                      className="underline decoration-[var(--accent-signal)] underline-offset-4 font-medium hover:text-[var(--accent-signal)]"
                    >
                      WebView2 컴포지션 문서 (Shift + 클릭: 미니 프리뷰)
                    </button>
                    를 확인하며 작업을 이어갈 수 있습니다.
                  </p>
                </div>

                {/* AI 가짜 커서 + 오토포커스 락온 + 인라인 승인 대상 입력란 & select_option 드롭다운 */}
                <div className="p-5 rounded-xl bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold">아티클 뉴스레터 구독</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => startCursorActionFlow(false, false)}
                        className="h-6 px-2.5 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-dock)] hover:text-[var(--text-on-dock)] text-[11px] font-medium transition-colors"
                      >
                        AI 입력·선택 데모
                      </button>
                      <button
                        onClick={() => startCursorActionFlow(false, true)}
                        className="h-6 px-2.5 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-dock)] hover:text-[var(--text-on-dock)] text-[11px] font-medium transition-colors"
                      >
                        옵션 선택만 데모
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div
                      ref={targetEmailRef}
                      className={`rounded-[10px] transition-all ${
                        aiCursor?.targetId === 'target-email-input'
                          ? 'p-2 -m-2 bg-[var(--bg-surface)] glance-optical-frame glance-lock-on'
                          : ''
                      }`}
                    >
                      <label className="block text-[11.5px] text-[var(--text-muted)] mb-1">
                        담당자 이메일
                      </label>
                      <input
                        type="email"
                        value={mockEmail}
                        onChange={(e) => {
                          setMockEmail(e.target.value);
                          if (aiStage === 'status' || inlineApproval) {
                            handleAbortAi('사용자가 웹페이지에 직접 입력하여 AI 작업을 중단했습니다.');
                          }
                        }}
                        placeholder="name@company.com"
                        className="w-full h-9 px-3 rounded-lg bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] text-[13px] focus:outline-none"
                      />
                    </div>

                    <div
                      ref={targetSelectRef}
                      className={`rounded-[10px] transition-all ${
                        aiCursor?.targetId === 'target-frequency-select'
                          ? 'p-2 -m-2 bg-[var(--bg-surface)] glance-optical-frame glance-lock-on'
                          : ''
                      }`}
                    >
                      <label className="block text-[11.5px] text-[var(--text-muted)] mb-1">
                        수신 주기
                      </label>
                      <select
                        value={mockFrequency}
                        onChange={(e) => {
                          setMockFrequency(e.target.value);
                          if (aiStage === 'status' || inlineApproval) {
                            handleAbortAi('사용자가 웹페이지 옵션을 직접 변경하여 AI 작업을 중단했습니다.');
                          }
                        }}
                        className="w-full h-9 px-3 rounded-lg bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] text-[13px] focus:outline-none"
                      >
                        <option value="주간 요약">주간 요약</option>
                        <option value="일간 다이제스트">일간 다이제스트</option>
                        <option value="주요 속보만">주요 속보만</option>
                      </select>
                    </div>
                  </div>
                </div>
              </article>
            )}

            {tab.type === 'dashboard' && (
              <div className="max-w-2xl mx-auto px-8 pt-12 pb-28 space-y-7">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[11px] font-medium text-[var(--text-muted)]">
                      DASHBOARD.ACME.IO · Q4 ANALYTICS
                    </div>
                    <h1 className="text-[23px] font-semibold tracking-[-0.025em] mt-1">
                      분기별 활성 워크스페이스 지표
                    </h1>
                  </div>
                  <button
                    onClick={triggerSampleDownload}
                    className="h-8 px-3.5 rounded-lg bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] text-[12px] font-medium"
                  >
                    CSV 내보내기
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  {[
                    ['활성 워크스페이스', '350k'],
                    ['유휴 메모리 절감', '-68%'],
                    ['평균 응답 대기', '180ms'],
                  ].map(([k, v]) => (
                    <div
                      key={k}
                      className="boost-metric-card p-4 rounded-xl bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)]"
                    >
                      <div className="text-[11px] text-[var(--text-muted)]">{k}</div>
                      <div className="text-[19px] font-semibold mt-1">{v}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tab.type === 'checkout' && (
              <div className="max-w-md mx-auto px-8 pt-14 pb-28 space-y-6">
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[var(--text-muted)]">
                    <Shield className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>CHECKOUT.STRIPE.COM</span>
                  </div>
                  <h1 className="text-[20px] font-semibold tracking-[-0.02em]">Glance Pro 구독 결제</h1>
                  <p className="text-[12.5px] text-[var(--text-muted)]">
                    결제·인증 화면이 감지되었습니다. Ctrl+K → Tab으로 AI 모드를 열면 하단 고정 바에 보안 보호 모드와
                    [1회 허용] 버튼이 표시됩니다.
                  </p>
                </div>

                <div className="p-5 rounded-xl bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] space-y-4">
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="text-[var(--text-muted)]">월간 구독</span>
                    <span className="font-semibold">$24.00 / 월</span>
                  </div>
                  <div className="space-y-3 pt-2 border-t border-[var(--ring-subtle)]">
                    <div>
                      <label className="block text-[11.5px] text-[var(--text-muted)] mb-1">카드 번호</label>
                      <input
                        type="text"
                        defaultValue="4242 •••• •••• 4242"
                        className="w-full h-9 px-3 rounded-lg bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] font-mono text-[12.5px] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11.5px] text-[var(--text-muted)] mb-1">비밀번호 확인</label>
                      <input
                        type="password"
                        defaultValue="••••••••••••"
                        className="w-full h-9 px-3 rounded-lg bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] text-[12.5px] focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {tab.type === 'newtab' && (
              <div className="h-full flex flex-col items-center justify-center p-8 pb-24">
                <div className="w-full max-w-md space-y-5 text-center flex flex-col items-center">
                  <GlanceLogo className="h-9 w-auto" />
                  <p className="text-[12.5px] text-[var(--text-muted)]">
                    Ctrl+L로 주소를 입력하거나 Ctrl+K로 투명 플로팅 AI를 호출해 보세요.
                  </p>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 광학 영역 캡처 드래그 오버레이 (작업 화면 딤 없음, 균일 1.5px 엣지 글로우) */}
        {capturePane === pane && (
          <div
            onMouseDown={(e) => handleCaptureMouseDown(e, pane, tab)}
            className="absolute inset-0 z-40 bg-transparent cursor-crosshair select-none"
          >
            <div className="absolute top-4 left-1/2 -translate-x-1/2 px-3.5 py-1.5 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium shadow-lg pointer-events-none">
              질문할 영역을 드래그하세요 · Esc 취소
            </div>
            {captureRect && (
              <div
                style={{
                  left: captureRect.x,
                  top: captureRect.y,
                  width: captureRect.w,
                  height: captureRect.h,
                }}
                className="absolute glance-optical-frame bg-[#2563EB]/[0.04] pointer-events-none"
              />
            )}
          </div>
        )}

        {splitTabId && capturePane && capturePane !== pane && (
          <div className="absolute inset-0 z-30 bg-[#141413]/[0.16] pointer-events-none" />
        )}

        {capturedClip &&
          capturedClip.pane === pane &&
          capturedClip.tabId === tab.id &&
          capturedClip.rect &&
          !capturePane && (
            <div
              style={{
                left: capturedClip.rect.x,
                top: capturedClip.rect.y,
                width: capturedClip.rect.w,
                height: capturedClip.rect.h,
              }}
              className="absolute z-30 pointer-events-none glance-optical-frame glance-optical-pulse bg-[#2563EB]/[0.05]"
            />
          )}

        {/* 커스텀 우클릭 컨텍스트 메뉴 */}
        {contextMenu?.pane === pane && (
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ left: contextMenu.x, top: contextMenu.y }}
            className="absolute z-40 w-56 p-1.5 rounded-xl bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] shadow-xl space-y-0.5 text-[12px]"
          >
            <div className="grid grid-cols-4 gap-0.5 pb-1 border-b border-[var(--ring-subtle)]">
              {[
                ['뒤로', ArrowLeft, () => showToast('이전 기록이 없습니다.')],
                ['앞으로', ArrowRight, () => showToast('다음 기록이 없습니다.')],
                ['새로고침', RotateCw, () => handleRefresh()],
                [
                  '링크 복사',
                  Copy,
                  () => {
                    navigator.clipboard?.writeText(tab.url || '').catch(() => {});
                    showToast('링크를 복사했습니다.');
                  },
                ],
              ].map(([label, Icon, fn]) => (
                <button
                  key={label}
                  title={label}
                  onClick={() => {
                    setContextMenu(null);
                    fn();
                  }}
                  className="h-7 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                >
                  <Icon className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
              ))}
            </div>

            <button
              onClick={() => {
                setContextMenu(null);
                handleNewTab({ title: tab.title, domain: tab.domain, url: tab.url });
              }}
              className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
            >
              <Plus className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
              <span>새 탭에서 열기</span>
            </button>
            <button
              onClick={() => {
                setContextMenu(null);
                void bindings?.onOpenPreview?.(tab.url);
                setMiniPreview({ title: tab.title, domain: tab.domain, url: tab.url });
              }}
              className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
            >
              <Maximize2 className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
              <span>미니 프리뷰로 열기</span>
            </button>
            <button
              onClick={() => handleToggleSplitMode()}
              className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
            >
              <Columns className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
              <span>{splitTabId ? '화면 분할 닫기' : '화면 분할'}</span>
            </button>

            <div className="pt-1 border-t border-[var(--ring-subtle)] space-y-0.5">
              <button
                onClick={() => handleToggleTranslate(tab.id)}
                className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
              >
                <Languages className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                <span>{tab.translated ? '원문 보기' : '페이지 번역'}</span>
              </button>
              <button
                onClick={() => {
                  setContextMenu(null);
                  if (readerTabId === tab.id) {
                    void bindings?.onCloseReader?.();
                    setReaderTabId(null);
                  } else {
                    void bindings?.onOpenReader?.(tab.id);
                    setReaderTabId(tab.id);
                  }
                }}
                className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
              >
                <BookOpen className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                <span>{readerTabId === tab.id ? '리더 모드 종료' : '리더 모드'}</span>
              </button>
              <button
                onClick={() => {
                  setContextMenu(null);
                  setAiStage('command');
                  activateAiMode('');
                }}
                className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
              >
                <MessageSquare className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                <span>AI에게 묻기</span>
              </button>
              <button
                onClick={() => {
                  setContextMenu(null);
                  setCapturePane(pane);
                }}
                className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
              >
                <Crop className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                <span>영역 캡처해서 AI에게 묻기</span>
              </button>
            </div>

            <div className="pt-1 border-t border-[var(--ring-subtle)] space-y-0.5">
              {contextMenu.isOnImage && (
                <button
                  onClick={() => {
                    setContextMenu(null);
                    showToast('이미지를 다운로드 폴더에 저장했습니다.');
                  }}
                  className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                  <span>이미지 저장</span>
                </button>
              )}
              <button
                onClick={() => {
                  setContextMenu(null);
                  showToast('페이지를 HTML 파일로 저장했습니다.');
                }}
                className="w-full h-7 px-2.5 rounded-lg flex items-center justify-between hover:bg-[var(--bg-subtle)]"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Save className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                  <span>페이지 저장</span>
                </span>
                <span className="font-mono text-[10px] text-[var(--text-muted)]">Ctrl+S</span>
              </button>
              <button
                onClick={() => {
                  setContextMenu(null);
                  showToast('인쇄 미리보기를 준비했습니다.');
                }}
                className="w-full h-7 px-2.5 rounded-lg flex items-center justify-between hover:bg-[var(--bg-subtle)]"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Printer className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                  <span>인쇄</span>
                </span>
                <span className="font-mono text-[10px] text-[var(--text-muted)]">Ctrl+P</span>
              </button>
              <button
                onClick={() => {
                  setContextMenu(null);
                  showToast(`외부 기본 브라우저로 ${tab.domain}을(를) 열었습니다.`);
                }}
                className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
              >
                <ExternalLink className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                <span>외부 브라우저로 열기</span>
              </button>
              <button
                onClick={() => openInternalTab('settings')}
                className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
              >
                <Settings className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                <span>설정</span>
              </button>
            </div>
          </div>
        )}
      </section>
    );
  };

  // 플로팅 AI 컨테이너 너비 (450ms 단일 컨테이너 유체 모핑)
  const aiContainerWidth =
    aiStage === 'status' ? 290 : aiStage === 'result' ? 430 : cmdAiMode ? 580 : 540;

  const aiPositionStyle = aiPos
    ? { left: aiPos.x, top: aiPos.y, transform: 'none' }
    : { left: '50%', top: aiStage === 'status' ? 18 : 72, transform: 'translateX(-50%)' };

  const isResultReceded = aiStage === 'result' && !resultFocused;

  return (
    <div
      style={{
        ...themeVars,
        fontFamily: '"Pretendard Variable", "Inter", -apple-system, sans-serif',
      }}
      onClick={() => {
        setContextMenu(null);
        setDockMoreOpen(false);
        setMentionMenuOpen(false);
      }}
      className="h-screen w-screen overflow-hidden flex flex-col bg-[var(--bg-frame)] text-[var(--text-primary)] select-none"
    >
      {/* 전역 커스텀 스크롤바(화살표 제거) + 인라인 칩 스타일 + 튜닝된 6종 애니메이션 */}
      <style>{`
        .glance-root * {
          scrollbar-width: thin;
          scrollbar-color: rgba(113, 113, 110, 0.32) transparent;
        }
        .glance-root *::-webkit-scrollbar {
          width: 6px;
          height: 6px;
        }
        .glance-root *::-webkit-scrollbar-button {
          display: none;
          width: 0;
          height: 0;
        }
        .glance-root *::-webkit-scrollbar-track {
          background: transparent;
        }
        .glance-root *::-webkit-scrollbar-thumb {
          background-color: rgba(113, 113, 110, 0.28);
          border-radius: 9999px;
        }
        /* 인라인 칩 (contentEditable 내부) */
        .glance-inline-chip {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          height: 22px;
          padding: 0 7px;
          margin: 1px 2px;
          border-radius: 9999px;
          font-size: 11.5px;
          font-weight: 500;
          line-height: 1;
          vertical-align: middle;
          user-select: none;
          background: var(--bg-subtle);
          color: var(--text-primary);
          box-shadow: inset 0 0 0 1px var(--ring-subtle);
        }
        .glance-chip-plan {
          background: rgba(37, 99, 235, 0.14);
          color: var(--accent-signal);
          box-shadow: inset 0 0 0 1px rgba(37, 99, 235, 0.32);
        }
        .glance-chip-capture {
          background: rgba(37, 99, 235, 0.1);
          color: var(--accent-signal);
          box-shadow: inset 0 0 0 1px rgba(37, 99, 235, 0.28);
        }
        .glance-chip-remove {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 14px;
          height: 14px;
          border-radius: 9999px;
          font-size: 12px;
          opacity: 0.65;
          cursor: pointer;
          transition: opacity 120ms, background 120ms;
        }
        .glance-chip-remove:hover {
          opacity: 1;
          background: rgba(0, 0, 0, 0.08);
        }
        .glance-optical-frame {
          position: relative;
          border-radius: 10px;
          border: 1.5px solid rgba(37, 99, 235, 0.88);
          box-shadow:
            inset 0 0 0 1px rgba(255, 255, 255, 0.45),
            0 0 14px 1px rgba(37, 99, 235, 0.24),
            0 0 26px 4px rgba(37, 99, 235, 0.12);
        }
        @keyframes glanceLockOn {
          0% { transform: scale(1.03); opacity: 0.55; }
          100% { transform: scale(1); opacity: 1; }
        }
        .glance-lock-on {
          animation: glanceLockOn 280ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        @keyframes glanceOpticalPulse {
          0%, 100% { border-color: rgba(37, 99, 235, 0.78); }
          50% { border-color: rgba(37, 99, 235, 0.98); }
        }
        .glance-optical-pulse {
          animation: glanceOpticalPulse 2.4s ease-in-out infinite;
        }
        /* 800ms 광학 엣지 스윕 + 300ms 잔광 페이드 */
        @keyframes glanceSweep {
          0% { transform: rotate(0deg); opacity: 1; }
          73% { transform: rotate(360deg); opacity: 0.95; }
          100% { transform: rotate(360deg); opacity: 0; }
        }
        .glance-perimeter-sweep::before {
          content: "";
          position: absolute;
          inset: -120%;
          background: conic-gradient(from 0deg, transparent 0deg, transparent 265deg, #2563EB 340deg, rgba(255,255,255,0.92) 360deg);
          animation: glanceSweep 1100ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
          pointer-events: none;
        }
        @keyframes glanceShimmer {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(200%); }
        }
        .glance-top-shimmer {
          animation: glanceShimmer 1.8s linear infinite;
        }
        /* 340ms 수직 롤링 티커 */
        @keyframes glanceTickerIn {
          0% { transform: translateY(12px); opacity: 0; }
          100% { transform: translateY(0); opacity: 1; }
        }
        .glance-ticker-in {
          animation: glanceTickerIn 340ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        /* 60ms 간격 칩 캐스케이드 */
        @keyframes glanceChipCascade {
          0% { transform: translateY(8px); opacity: 0; }
          100% { transform: translateY(0); opacity: 1; }
        }
        .glance-chip-cascade {
          opacity: 0;
          animation: glanceChipCascade 280ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        /* 550ms 2겹 코발트 클릭 파동 */
        @keyframes glanceRipple {
          0% { transform: translate(-50%, -50%) scale(0.25); opacity: 0.95; }
          100% { transform: translate(-50%, -50%) scale(2.6); opacity: 0; }
        }
        .glance-ripple-1 {
          animation: glanceRipple 550ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        .glance-ripple-2 {
          animation: glanceRipple 620ms cubic-bezier(0.22, 1, 0.36, 1) 110ms forwards;
        }
        /* 320ms 커서 도킹 스냅 */
        @keyframes glancePopoverSnap {
          0% { transform: scale(0.9); opacity: 0; }
          100% { transform: scale(1); opacity: 1; }
        }
        .glance-popover-snap {
          transform-origin: top left;
          animation: glancePopoverSnap 320ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        /* 280ms 광학 페이드 스트리밍 */
        @keyframes glanceSoftStream {
          0% { filter: blur(2px); opacity: 0; transform: translateY(4px); }
          100% { filter: blur(0px); opacity: 1; transform: translateY(0); }
        }
        .glance-soft-stream {
          opacity: 0;
          animation: glanceSoftStream 280ms ease-out forwards;
        }
        ${activeBoostCss}
      `}</style>

      {/* 풀 블리드 100% 웹 스테이지 */}
      <div ref={mainStageRef} className="glance-root flex-1 flex min-h-0 relative">
        {splitTabId && rightTab ? (
          <>
            {renderWebViewPane('left', leftTab, { width: `${splitRatio}%`, flexShrink: 0 })}
            <div
              onMouseDown={() => setIsSplitResizing(true)}
              title="드래그하여 분할 비율 조절"
              className="w-1.5 bg-[var(--bg-frame)] flex items-center justify-center cursor-col-resize group shrink-0"
            >
              <div
                className={`w-[2px] h-10 rounded-full transition-all ${
                  isSplitResizing
                    ? 'h-20 bg-[var(--accent-signal)]'
                    : 'bg-transparent group-hover:bg-[var(--text-muted)]/50'
                }`}
              />
            </div>
            {renderWebViewPane('right', rightTab, { flex: 1 })}
          </>
        ) : (
          renderWebViewPane('left', leftTab, { flex: 1 })
        )}

        {/* 비주얼 탭 스위처 (세로 스택 + 2축 Ctrl+Tab 방안 A) */}
        {tabSwitcherOpen && (
          <TabSwitcherOverlay
            tabs={tabs}
            groups={groups}
            closedTabs={closedTabs}
            activeTabId={activeTabId}
            splitTabId={splitTabId}
            thumbnails={tabThumbnails}
            openedViaCtrlTab={switcherViaCtrlTab}
            onSelectTab={(id) => {
              assignActivePaneTab(id);
              setTabSwitcherOpen(false);
              setSwitcherViaCtrlTab(false);
            }}
            onOpenInSplit={(id) => handleToggleSplitMode(id)}
            onCloseTab={handleCloseTab}
            onTogglePinTab={(id) => {
              void bindings?.onTogglePinTab?.(id);
              setTabs((prev) =>
                prev.map((t) =>
                  t.id === id ? { ...t, pinned: !t.pinned, groupId: !t.pinned ? null : t.groupId } : t
                )
              );
            }}
            onToggleMuteTab={(id) => {
              void bindings?.onToggleMuteTab?.(id);
              setTabs((prev) => prev.map((t) => (t.id === id ? { ...t, muted: !t.muted } : t)));
            }}
            onAssignTabGroup={(tabId, groupId) => {
              void bindings?.onAssignTabGroup?.(tabId, groupId);
              setTabs((prev) => prev.map((t) => (t.id === tabId ? { ...t, groupId } : t)));
            }}
            onCreateGroup={() => {
              const id = `grp-${Date.now()}`;
              const nextName = `새 그룹 ${groups.length + 1}`;
              void bindings?.onUpsertGroup?.({ name: nextName, color: '#D97706' });
              setGroups((prev) => [
                ...prev,
                {
                  id,
                  name: nextName,
                  color: '#D97706',
                  isCollapsed: false,
                  lastActiveTabId: null,
                },
              ]);
            }}
            onUpdateGroup={(id, name, color) => {
              void bindings?.onUpsertGroup?.({ id, name, color });
              setGroups((prev) => prev.map((g) => (g.id === id ? { ...g, name, color } : g)));
            }}
            onDeleteGroup={(id) => {
              void bindings?.onDeleteGroup?.(id);
              setGroups((prev) => prev.filter((g) => g.id !== id));
              setTabs((prev) => prev.map((t) => (t.groupId === id ? { ...t, groupId: null } : t)));
            }}
            onToggleGroupCollapse={(id) => {
              const target = groups.find((g) => g.id === id);
              if (target) {
                void bindings?.onUpsertGroup?.({
                  id,
                  name: target.name,
                  color: target.color,
                  isCollapsed: !target.isCollapsed,
                });
              }
              setGroups((prev) =>
                prev.map((g) => (g.id === id ? { ...g, isCollapsed: !g.isCollapsed } : g))
              );
            }}
            onReopenClosedTab={handleReopenClosedTab}
            onNewTab={() => handleNewTab()}
            onDismiss={() => {
              setTabSwitcherOpen(false);
              setSwitcherViaCtrlTab(false);
            }}
          />
        )}

        {/* 하단 독 자동 숨김 핫존 */}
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

      {/* 미니 팝업 프리뷰 (4-B) */}
      <MiniPopupPreviewOverlay
        preview={miniPreview}
        onClose={() => {
          void bindings?.onClosePreview?.();
          setMiniPreview(null);
        }}
        onPromoteToTab={(preview) => {
          if (bindings?.isTauri) {
            void bindings?.onPromotePreview?.();
          } else {
            void bindings?.onPromotePreview?.();
            handleNewTab(preview);
          }
          setMiniPreview(null);
          showToast('정식 탭으로 승격했습니다.');
        }}
      />

      {/* 비차단 토스트 */}
      {toast && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 h-9 px-4 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] shadow-xl text-[12px] font-medium flex items-center gap-3">
          <span>{toast.message}</span>
          {toast.actionLabel && (
            <button
              onClick={() => {
                toast.onAction?.();
                setToast(null);
              }}
              className="underline opacity-85 hover:opacity-100"
            >
              {toast.actionLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}