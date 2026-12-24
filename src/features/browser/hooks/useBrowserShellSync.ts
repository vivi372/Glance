import { useEffect, useMemo, useState } from 'react';
import { isTauriRuntime } from '../../../shared/utils/runtime';
import type { Unit6PublishingBindings } from '../../../shared/types/publishingBindings';
import { browserApi } from '../api/browserApi';

interface UseBrowserShellSyncOptions {
  bindings?: Unit6PublishingBindings;
  mainStageRef: React.RefObject<HTMLDivElement | null>;
  activeTab: any;
  activeTabId: string;
  tabs: any[];
  dockExpanded: boolean;
  addressDraft: string;
  tabSwitcherOpen: boolean;
  miniPreview: any;
  readerTabId: string | null;
  dockMoreOpen: boolean;
  contextMenu: any;
  setDarkMode: (v: boolean) => void;
  setDockAutoHide: (v: boolean) => void;
  setPinned: (v: boolean) => void;
  setDistractionFreeEnabled: (v: boolean) => void;
  setDownloads: (updater: any) => void;
  setGroups: (updater: any) => void;
  setTabs: (updater: any) => void;
  setLeftTabId: (id: string) => void;
  setSplitTabId: (id: string | null) => void;
  setFocusedPane: (pane: 'left' | 'right') => void;
  setSplitRatio: (ratio: number) => void;
  setMiniPreview: (v: any) => void;
  setReaderTabId: (id: string | null) => void;
  setPrimaryProvider: (v: string) => void;
  setApiConfigured: (v: boolean) => void;
  setTabThumbnails: (thumbs: Record<string, string>) => void;
  setBoosts: (boosts: any[]) => void;
}

/**
 * Tauri `bindings`의 브라우저·다운로드·설정 상태를 로컬 Shell 상태와 양방향 동기화하고 로컬/원격 자동완성을 계산한다.
 */
export function useBrowserShellSync({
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
  setBoosts,
}: UseBrowserShellSyncOptions) {
  const [remoteAutocomplete, setRemoteAutocomplete] = useState<{
    inlineSuggestion?: string;
    items: Array<{ kind: string; url: string; title?: string }>;
  } | null>(null);

  useEffect(() => {
    if (bindings?.viewportRef && mainStageRef.current) {
      const wasNull = bindings.viewportRef.current === null;
      bindings.viewportRef.current = mainStageRef.current;
      if (wasNull) {
        window.dispatchEvent(new Event('resize'));
        if (bindings.isTauri && isTauriRuntime()) {
          const rect = mainStageRef.current.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            void browserApi
              .setViewportBounds(
                {
                  x: Math.round(rect.left),
                  y: Math.round(rect.top),
                  width: Math.round(rect.width),
                  height: Math.round(rect.height),
                },
                { suppressAutoFeedback: true },
              )
              .catch(() => {});
          }
        }
      }
    }
    bindings?.onActiveUrlChange?.(activeTab?.url);
  }, [bindings, activeTab?.url, mainStageRef]);

  useEffect(() => {
    if (bindings?.resolvedTheme) {
      setDarkMode(bindings.resolvedTheme === 'dark');
    }
  }, [bindings?.resolvedTheme, setDarkMode]);

  useEffect(() => {
    if (!bindings?.syncedSettings) return;
    setDockAutoHide(bindings.syncedSettings.dockAutoHide);
    setPinned(bindings.syncedSettings.alwaysOnTop);
    setDistractionFreeEnabled(bindings.syncedSettings.adblockEnabled);
  }, [bindings?.syncedSettings, setDockAutoHide, setPinned, setDistractionFreeEnabled]);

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
      })),
    );
  }, [bindings?.isTauri, bindings?.syncedBoosts, setBoosts]);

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
      })),
    );
  }, [bindings?.isTauri, bindings?.syncedDownloads, setDownloads]);

  useEffect(() => {
    if (!bindings?.isTauri || !bindings?.syncedGroups) return;
    const syncedTabs = bindings.syncedTabs ?? [];
    setGroups((prev: any[]) =>
      bindings.syncedGroups!.map((g) => {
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
          lastActiveTabId: preservedId ?? g.lastActiveTabId ?? latestTab?.id ?? null,
        };
      }),
    );
  }, [bindings?.isTauri, bindings?.syncedGroups, bindings?.syncedTabs, setGroups]);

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
  }, [bindings?.isTauri, bindings?.syncedSplitState, setFocusedPane, setSplitRatio, setSplitTabId]);

  useEffect(() => {
    if (!bindings?.isTauri) return;
    if (bindings.miniPreview) {
      let domain = bindings.miniPreview.url;
      try {
        domain = new URL(bindings.miniPreview.url).hostname.replace(/^www\./, '');
      } catch {
        domain = bindings.miniPreview.url;
      }
      setMiniPreview({
        title: domain,
        domain,
        url: bindings.miniPreview.url,
        originX: bindings.miniPreview.originX,
        originY: bindings.miniPreview.originY,
      });
    } else {
      setMiniPreview(null);
    }
  }, [bindings?.isTauri, bindings?.miniPreview, setMiniPreview]);

  useEffect(() => {
    if (!bindings?.isTauri) return;
    if (!bindings.readerTabId && !bindings.readerContent) {
      setReaderTabId(null);
    } else if (bindings.readerTabId && bindings.readerTabId === activeTabId) {
      setReaderTabId(bindings.readerTabId);
    } else if (bindings.readerTabId && bindings.readerTabId !== activeTabId) {
      setReaderTabId(null);
    } else if (!readerTabId) {
      setReaderTabId(activeTabId);
    } else if (readerTabId !== activeTabId) {
      setReaderTabId(null);
    }
  }, [bindings?.isTauri, bindings?.readerTabId, bindings?.readerContent, activeTabId, readerTabId, setReaderTabId]);

  useEffect(() => {
    if (!bindings?.isTauri || !bindings?.syncedDefaultProvider) return;
    setPrimaryProvider(bindings.syncedDefaultProvider.model);
    setApiConfigured(bindings.syncedDefaultProvider.hasApiKey);
  }, [bindings?.isTauri, bindings?.syncedDefaultProvider, setApiConfigured, setPrimaryProvider]);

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
  }, [isTauriMode, tabSwitcherOpen, getTabThumbnails, setTabThumbnails]);

  useEffect(() => {
    if (!bindings?.isTauri || !bindings?.syncedTabs || bindings.syncedTabs.length === 0) return;
    setTabs(
      bindings.syncedTabs.map((t) => ({
        id: t.id,
        title: t.title || t.url || '새 탭',
        domain: (() => {
          if (t.url.startsWith('glance://')) return t.url;
          try {
            return new URL(t.url).hostname.replace(/^www\./, '');
          } catch {
            return t.url || 'newtab';
          }
        })(),
        url: t.url,
        originalUrl: t.url,
        translated: Boolean(bindings.translatedByTab?.[t.id]),
        pinned: t.isPinned,
        audioPlaying: Boolean(bindings.audibleByTab?.[t.id]),
        muted: t.isMuted,
        groupId: t.groupId ?? null,
        isProtected: t.url.includes('checkout') || t.url.includes('stripe'),
        type:
          t.url === 'glance://settings'
            ? 'settings'
            : t.url === 'glance://downloads'
              ? 'downloads'
              : t.url === '' || t.url === 'about:blank'
                ? 'newtab'
                : 'article',
        previewAccent: '#141413',
      })),
    );
    const active = bindings.syncedTabs.find((t) => t.isActive) ?? bindings.syncedTabs[0];
    if (active) setLeftTabId(active.id);
  }, [bindings?.isTauri, bindings?.syncedTabs, bindings?.translatedByTab, bindings?.audibleByTab, setLeftTabId, setTabs]);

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
    ];

    const unique: any[] = [];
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
            c.title.toLowerCase().includes(raw),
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
          c.url.replace(/^https?:\/\//, '').toLowerCase().startsWith(raw),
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
      if (!cancelled && res) setRemoteAutocomplete(res);
    });
    return () => {
      cancelled = true;
    };
  }, [bindings, dockExpanded, addressDraft]);

  useEffect(() => {
    // 복수 자동완성 후보 및 Tauri dock 창의 ··· 메뉴는 비차단 계층이므로 hide() 대상에서 제외
    bindings?.onOverlayOpenChange?.(
      Boolean(tabSwitcherOpen) ||
        Boolean(miniPreview) ||
        Boolean(readerTabId) ||
        Boolean(contextMenu) ||
        (!bindings?.isTauri && Boolean(dockMoreOpen)),
    );
  }, [
    bindings,
    tabSwitcherOpen,
    miniPreview,
    readerTabId,
    dockMoreOpen,
    contextMenu,
  ]);

  return { autocompleteData };
}
