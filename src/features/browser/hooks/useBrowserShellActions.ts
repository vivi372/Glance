import { useCallback, useEffect, useRef } from 'react';
import type { Unit6PublishingBindings } from '../../../shared/types/publishingBindings';

interface UseBrowserShellActionsOptions {
  bindings?: Unit6PublishingBindings;
  tabs: any[];
  closedTabs: any[];
  leftTabId: string;
  splitTabId: string | null;
  focusedPane: 'left' | 'right';
  activeTab: any;
  activeTabId: string;
  splitRatio: number;
  isSplitResizing: boolean;
  readerTabId: string | null;
  capturePane: string | null;
  mainStageRef: React.RefObject<HTMLDivElement | null>;
  leftPaneRef: React.RefObject<HTMLElement | null>;
  rightPaneRef: React.RefObject<HTMLElement | null>;
  addressInputRef: React.RefObject<HTMLInputElement | null>;
  timersRef: React.MutableRefObject<any[]>;
  revealDockNow: () => void;
  showToast: (msg: string, actionLabel?: string | null, onAction?: (() => void) | null) => void;
  activateAiMode: (initialText?: string) => void;
  insertInlineChip: (kind: string, rawLabel: string, meta?: string) => void;
  setTabs: (updater: any) => void;
  setClosedTabs: (updater: any) => void;
  setLeftTabId: (id: string) => void;
  setSplitTabId: (id: string | null) => void;
  setFocusedPane: (updater: any) => void;
  setSplitRatio: (ratio: number) => void;
  setIsSplitResizing: (v: boolean) => void;
  setReaderTabId: (id: string | null) => void;
  setIsLoadingPage: (v: boolean) => void;
  setDockMoreOpen: (v: boolean) => void;
  setContextMenu: (v: any) => void;
  setTabSwitcherOpen: (v: boolean) => void;
  setDockExpanded: (v: boolean) => void;
  setAddressDraft: (v: string) => void;
  setDownloads: (updater: any) => void;
  setSelectionPopup: (v: any) => void;
  setCapturePane: (v: string | null) => void;
  setCaptureRect: (v: any) => void;
  setCapturedClip: (v: any) => void;
  setAiStage: (v: string) => void;
  setSplitBubblePos: (updater: any) => void;
  setDraggingBubblePane: (pane: string | null) => void;
}

/**
 * 탭·2분할·네비게이션·우클릭 메뉴·영역 캡처 등 브라우저 Shell 액션 핸들러를 제공한다.
 */
export function useBrowserShellActions(opts: UseBrowserShellActionsOptions) {
  const {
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
  } = opts;

  const splitRatioRef = useRef(splitRatio);
  const captureStartRef = useRef<{ x: number; y: number } | null>(null);
  const captureRectRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);

  useEffect(() => {
    splitRatioRef.current = splitRatio;
  }, [splitRatio]);

  useEffect(() => {
    if (!isSplitResizing) return;
    let latestRatio = splitRatioRef.current;
    const onMove = (e: MouseEvent) => {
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
  }, [isSplitResizing, splitTabId, bindings, mainStageRef, setIsSplitResizing, setSplitRatio]);

  const triggerLocalLoadingPulse = useCallback(() => {
    setIsLoadingPage(true);
    const tid = setTimeout(() => setIsLoadingPage(false), 550);
    timersRef.current.push(tid);
  }, [setIsLoadingPage, timersRef]);

  const handleRefresh = useCallback(() => {
    void bindings?.onHistoryAction?.(activeTabId, 'reload');
    triggerLocalLoadingPulse();
  }, [activeTabId, bindings, triggerLocalLoadingPulse]);

  const assignActivePaneTab = useCallback(
    (tabId: string, skipIpc = false) => {
      if (!skipIpc) void bindings?.onActivateTab?.(tabId);
      setReaderTabId(null);
      if (splitTabId && focusedPane === 'right') {
        if (tabId === leftTabId) setFocusedPane('left');
        else setSplitTabId(tabId);
      } else {
        if (tabId === splitTabId) setFocusedPane('right');
        else setLeftTabId(tabId);
      }
    },
    [bindings, focusedPane, leftTabId, setFocusedPane, setLeftTabId, setReaderTabId, setSplitTabId, splitTabId],
  );

  const handleToggleSplitMode = useCallback(
    (targetTabId: string | null = null) => {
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
    },
    [bindings, leftTabId, setContextMenu, setDockMoreOpen, setFocusedPane, setSplitTabId, setTabSwitcherOpen, splitRatio, splitTabId, tabs],
  );

  const handleSwapSplitPanes = useCallback(() => {
    if (!splitTabId) return;
    const prevLeft = leftTabId;
    setLeftTabId(splitTabId);
    setSplitTabId(prevLeft);
    setFocusedPane((p: string) => (p === 'left' ? 'right' : 'left'));
  }, [leftTabId, setFocusedPane, setLeftTabId, setSplitTabId, splitTabId]);

  const handleCloseSplitPane = useCallback(
    (pane: 'left' | 'right') => {
      if (!splitTabId) return;
      void bindings?.onToggleSplitView?.(false);
      if (pane === 'left') setLeftTabId(splitTabId);
      setSplitTabId(null);
      setFocusedPane('left');
    },
    [bindings, setFocusedPane, setLeftTabId, setSplitTabId, splitTabId],
  );

  const handleNewTab = useCallback(
    (preset: { title: string; domain: string; url: string } | null = null) => {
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
      setTabs((prev: any[]) => [...prev, nextTab]);
      assignActivePaneTab(id, Boolean(bindings?.isTauri));
      setTabSwitcherOpen(false);
      if (!preset) {
        revealDockNow();
        setDockExpanded(true);
        setAddressDraft('');
        setTimeout(() => addressInputRef.current?.focus(), 30);
      }
    },
    [addressInputRef, assignActivePaneTab, bindings, revealDockNow, setAddressDraft, setDockExpanded, setTabSwitcherOpen, setTabs],
  );

  const handleCloseTab = useCallback(
    (tabId: string) => {
      const target = tabs.find((t) => t.id === tabId);
      if (!target || target.pinned) return;
      void bindings?.onCloseTab?.(tabId);
      const remaining = tabs.filter((t) => t.id !== tabId);
      setClosedTabs((prev: any[]) => [target, ...prev].slice(0, 10));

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
    },
    [bindings, leftTabId, readerTabId, setClosedTabs, setFocusedPane, setLeftTabId, setReaderTabId, setSplitTabId, setTabs, splitTabId, tabs],
  );

  const handleReopenClosedTab = useCallback(() => {
    void bindings?.onReopenClosedTab?.();
    if (closedTabs.length === 0) {
      showToast('복구할 닫은 탭이 없습니다.');
      return;
    }
    const [restored, ...rest] = closedTabs;
    setClosedTabs(rest);
    setTabs((prev: any[]) => [...prev, restored]);
    assignActivePaneTab(restored.id);
    setTabSwitcherOpen(false);
    showToast(`"${restored.title}" 탭을 복구했습니다.`);
  }, [assignActivePaneTab, bindings, closedTabs, setClosedTabs, setTabSwitcherOpen, setTabs, showToast]);

  const openInternalTab = useCallback(
    (kind: 'settings' | 'downloads') => {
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
      setTabs((prev: any[]) => [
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
    },
    [assignActivePaneTab, bindings, setContextMenu, setDockMoreOpen, setTabs, tabs],
  );

  const navigateToUrl = useCallback(
    (rawUrl: string) => {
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

      setTabs((prev: any[]) =>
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
            : t,
        ),
      );
      setDockExpanded(false);
      triggerLocalLoadingPulse();
    },
    [activeTabId, bindings, openInternalTab, setDockExpanded, setTabs, triggerLocalLoadingPulse],
  );

  const handleToggleTranslate = useCallback(
    (tabId: string) => {
      void bindings?.onToggleTranslate?.(tabId);
      setContextMenu(null);
      setTabs((prev: any[]) => prev.map((t) => (t.id === tabId ? { ...t, translated: !t.translated } : t)));
    },
    [bindings, setContextMenu, setTabs],
  );

  const triggerSampleDownload = useCallback(() => {
    const id = `dl-${Date.now()}`;
    const filename = `glance_report_${Math.floor(Math.random() * 90 + 10)}.pdf`;
    setDownloads((prev: any[]) => [
      { id, filename, domain: activeTab.domain || 'glance.dev', size: '3.8 MB', time: '진행 중', status: 'downloading', progress: 12 },
      ...prev,
    ]);
    let p = 12;
    const step = () => {
      p = Math.min(100, p + 22);
      setDownloads((prev: any[]) =>
        prev.map((d) => {
          if (d.id !== id || d.status !== 'downloading') return d;
          return p >= 100 ? { ...d, progress: 100, status: 'completed', time: '방금 전' } : { ...d, progress: p };
        }),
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
  }, [activeTab.domain, openInternalTab, setDownloads, showToast, timersRef]);

  const getPaneRef = useCallback(
    (pane: 'left' | 'right') => (pane === 'right' ? rightPaneRef : leftPaneRef),
    [leftPaneRef, rightPaneRef],
  );

  const handlePaneContextMenu = useCallback(
    (e: React.MouseEvent, pane: 'left' | 'right', tab: any) => {
      if (tab.type === 'settings' || tab.type === 'downloads') return;
      e.preventDefault();
      setFocusedPane(pane);
      const paneEl = getPaneRef(pane).current;
      if (!paneEl) return;
      const isOnImage = Boolean((e.target as HTMLElement).closest('[data-saveable-image]'));
      const rect = paneEl.getBoundingClientRect();
      const x = Math.min(e.clientX - rect.left, Math.max(8, rect.width - 230));
      const y = Math.min(e.clientY - rect.top, Math.max(8, rect.height - 390));
      setContextMenu({ pane, x: Math.max(8, x), y: Math.max(8, y), isOnImage });
      setSelectionPopup(null);
    },
    [getPaneRef, setContextMenu, setFocusedPane, setSelectionPopup],
  );

  const handlePaneMouseUp = useCallback(
    (pane: 'left' | 'right') => {
      if (capturePane) return;
      const sel = window.getSelection();
      const text = sel?.toString().trim();
      const paneEl = getPaneRef(pane).current;
      if (text && text.length > 3 && paneEl && sel && sel.rangeCount > 0) {
        const rangeRect = sel.getRangeAt(0).getBoundingClientRect();
        const paneRect = paneEl.getBoundingClientRect();
        if (rangeRect.left >= paneRect.left && rangeRect.right <= paneRect.right + 20 && rangeRect.top >= paneRect.top) {
          setSelectionPopup({
            pane,
            text,
            x: Math.min(Math.max(80, rangeRect.left - paneRect.left + rangeRect.width / 2), paneRect.width - 80),
            y: Math.max(12, rangeRect.top - paneRect.top - 42),
          });
          return;
        }
      }
      setSelectionPopup(null);
    },
    [capturePane, getPaneRef, setSelectionPopup],
  );

  const handleCaptureMouseDown = useCallback(
    (e: React.MouseEvent, pane: 'left' | 'right', tab: any) => {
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

      const onWinMove = (mv: MouseEvent) => {
        if (!captureStartRef.current) return;
        const curBox = paneEl.getBoundingClientRect();
        const cx = Math.min(Math.max(0, mv.clientX - curBox.left), curBox.width);
        const cy = Math.min(Math.max(0, mv.clientY - curBox.top), curBox.height);
        const sx = captureStartRef.current.x;
        const sy = captureStartRef.current.y;
        const next = { x: Math.min(sx, cx), y: Math.min(sy, cy), w: Math.abs(cx - sx), h: Math.abs(cy - sy) };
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
    },
    [activateAiMode, getPaneRef, insertInlineChip, setAiStage, setCapturePane, setCaptureRect, setCapturedClip],
  );

  const handleBubbleDragStart = useCallback(
    (e: React.MouseEvent, pane: 'left' | 'right') => {
      e.preventDefault();
      e.stopPropagation();
      const paneEl = getPaneRef(pane).current;
      if (!paneEl) return;
      const bubbleEl = (e.currentTarget as HTMLElement).closest('[data-split-bubble]');
      if (!bubbleEl) return;
      const bubbleBox = bubbleEl.getBoundingClientRect();
      const offsetX = e.clientX - bubbleBox.left;
      const offsetY = e.clientY - bubbleBox.top;
      setDraggingBubblePane(pane);

      const onMove = (mv: MouseEvent) => {
        const curPaneBox = paneEl.getBoundingClientRect();
        const maxX = Math.max(8, curPaneBox.width - bubbleBox.width - 8);
        const maxY = Math.max(8, curPaneBox.height - bubbleBox.height - 8);
        const nextX = Math.min(Math.max(8, mv.clientX - curPaneBox.left - offsetX), maxX);
        const nextY = Math.min(Math.max(8, mv.clientY - curPaneBox.top - offsetY), maxY);
        setSplitBubblePos((prev: any) => ({ ...prev, [pane]: { x: nextX, y: nextY } }));
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        setDraggingBubblePane(null);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [getPaneRef, setDraggingBubblePane, setSplitBubblePos],
  );

  return {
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
  };
}
