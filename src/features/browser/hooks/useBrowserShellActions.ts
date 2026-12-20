import { useCallback } from 'react';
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
  readerTabId: string | null;
  addressInputRef: React.RefObject<HTMLInputElement | null>;
  timersRef: React.MutableRefObject<any[]>;
  revealDockNow: () => void;
  showToast: (msg: string, actionLabel?: string | null, onAction?: (() => void) | null) => void;
  setTabs: (updater: any) => void;
  setClosedTabs: (updater: any) => void;
  setLeftTabId: (id: string) => void;
  setSplitTabId: (id: string | null) => void;
  setFocusedPane: (updater: any) => void;
  setReaderTabId: (id: string | null) => void;
  setIsLoadingPage: (v: boolean) => void;
  setDockMoreOpen: (v: boolean) => void;
  setContextMenu: (v: any) => void;
  setTabSwitcherOpen: (v: boolean) => void;
  setDockExpanded: (v: boolean) => void;
  setAddressDraft: (v: string) => void;
  setDownloads: (updater: any) => void;
}

/**
 * 탭 생성·닫기·복구, 2분할 전환·교체, 네비게이션, 번역 및 다운로드 액션 핸들러를 제공한다.
 */
export function useBrowserShellActions({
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
}: UseBrowserShellActionsOptions) {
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
    const prevRight = splitTabId;
    const nextFocused: 'left' | 'right' = focusedPane === 'left' ? 'right' : 'left';
    setLeftTabId(prevRight);
    setSplitTabId(prevLeft);
    setFocusedPane(nextFocused);
    if (bindings?.isTauri) {
      void (async () => {
        await bindings.onActivateTab?.(prevRight);
        await bindings.onToggleSplitView?.(true, prevLeft, splitRatio / 100, nextFocused);
      })();
    }
  }, [bindings, focusedPane, leftTabId, setFocusedPane, setLeftTabId, setSplitTabId, splitRatio, splitTabId]);

  const handleCloseSplitPane = useCallback(
    (pane: 'left' | 'right') => {
      if (!splitTabId) return;
      const survivingId = pane === 'left' ? splitTabId : leftTabId;
      if (pane === 'left') setLeftTabId(splitTabId);
      setSplitTabId(null);
      setFocusedPane('left');
      if (bindings?.isTauri) {
        void (async () => {
          await bindings.onToggleSplitView?.(false);
          if (pane === 'left' && survivingId) {
            await bindings.onActivateTab?.(survivingId);
          }
        })();
      }
    },
    [bindings, leftTabId, setFocusedPane, setLeftTabId, setSplitTabId, splitTabId],
  );

  const handleNewTab = useCallback(
    (preset: { title: string; domain: string; url: string } | null = null) => {
      if (bindings?.isTauri && bindings?.onCreateTab) {
        void bindings.onCreateTab(preset?.url);
        setTabSwitcherOpen(false);
        setDockExpanded(false);
        return;
      }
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
      if (target?.pinned) return;
      if (!target && !(bindings?.isTauri && tabId)) return;
      void bindings?.onCloseTab?.(tabId);
      if (!target) return;
      const remaining = tabs.filter((t) => t.id !== tabId);
      setClosedTabs((prev: any[]) => [target, ...prev].slice(0, 10));

      if (remaining.length === 0) {
        if (bindings?.isTauri && bindings?.onCreateTab) {
          void bindings.onCreateTab('about:blank');
          setSplitTabId(null);
          setFocusedPane('left');
          return;
        }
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
      const meta =
        kind === 'settings'
          ? { title: '설정', domain: 'glance://settings', url: 'glance://settings' }
          : { title: '다운로드', domain: 'glance://downloads', url: 'glance://downloads' };
      if (bindings?.isTauri && bindings?.onCreateTab) {
        void bindings.onCreateTab(meta.url);
        return;
      }
      const id = `tab-${kind}-${Date.now()}`;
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
      assignActivePaneTab(id, false);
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
  };
}
