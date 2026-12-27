import { useCallback, useEffect, useMemo, useState } from 'react';
import { emitTo } from '@tauri-apps/api/event';
import { launcherApi } from '../../../shared/api/launcherApi';
import { listenEvent } from '../../../shared/api/tauriClient';
import type { BookmarkDto, HistoryDto } from '../../../shared/types/ipc';
import { aiOverlayApi } from '../api/aiOverlayApi';
import {
  buildLauncherSearchItems,
  extractHostname,
  isInternalBrowserUrl,
  type LauncherSearchItem,
  type LauncherTabLike,
} from '../helpers/launcherHelpers';
import { useAiOverlayStore } from '../store/aiOverlayStore';

interface UseAiLauncherOptions {
  aiStage: string;
  cmdAiMode: boolean;
  cmdQuery: string;
  tabs: LauncherTabLike[];
  activeTab: LauncherTabLike | undefined;
  activeTabId: string;
  readerTabId: string | null;
  setAiStage: (stage: string) => void;
  setReaderTabId: (id: string | null) => void;
  refreshActiveTabs: () => Promise<void>;
}

/**
 * `Ctrl+K` 일반 모드(런처)에서 열린 탭·방문기록·북마크 검색과 브라우저 액션 6종 실행을 제어한다.
 */
export function useAiLauncher({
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
}: UseAiLauncherOptions) {
  const [historyItems, setHistoryItems] = useState<HistoryDto[]>([]);
  const [bookmarkItems, setBookmarkItems] = useState<BookmarkDto[]>([]);
  const [adblockExceptions, setAdblockExceptions] = useState<string[]>([]);
  const setOverlayState = useAiOverlayStore((s) => s.setOverlayState);

  const loadLauncherData = useCallback(async () => {
    const [histRes, bmRes, settingsRes] = await Promise.allSettled([
      launcherApi.listHistory(30, undefined, undefined, { suppressAutoFeedback: true }),
      launcherApi.listBookmarks(30, undefined, { suppressAutoFeedback: true }),
      launcherApi.getSettings({ suppressAutoFeedback: true }),
    ]);

    if (histRes.status === 'fulfilled') {
      setHistoryItems(histRes.value.items ?? []);
    }
    if (bmRes.status === 'fulfilled') {
      setBookmarkItems(bmRes.value.items ?? []);
    }
    if (settingsRes.status === 'fulfilled') {
      setAdblockExceptions(settingsRes.value.settings?.adblockExceptions ?? []);
    }
  }, []);

  useEffect(() => {
    if (aiStage === 'command' && !cmdAiMode) {
      void refreshActiveTabs();
      void loadLauncherData();
    }
  }, [aiStage, cmdAiMode, loadLauncherData, refreshActiveTabs]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listenEvent('browser:bookmarks_changed', () => {
      if (disposed) return;
      void launcherApi
        .listBookmarks(30, undefined, { suppressAutoFeedback: true })
        .then((res) => {
          if (!disposed) setBookmarkItems(res.items ?? []);
        })
        .catch(() => {});
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const closeOverlay = useCallback(() => {
    setAiStage('closed');
    setOverlayState('Idle');
    void aiOverlayApi
      .setOverlayWindow({ mode: 'hidden', opacity: 0 }, { suppressAutoFeedback: true })
      .catch(() => {});
  }, [setAiStage, setOverlayState]);

  const openInternalTab = useCallback(
    async (kind: 'settings' | 'downloads', section?: 'boosts') => {
      const targetUrl =
        kind === 'settings'
          ? section
            ? `glance://settings?section=${section}`
            : 'glance://settings'
          : 'glance://downloads';
      const existing = tabs.find((t) =>
        kind === 'settings' ? t.url.startsWith('glance://settings') : t.url.startsWith('glance://downloads'),
      );
      if (existing) {
        await launcherApi.navigate(existing.id, targetUrl, { suppressAutoFeedback: true });
        await launcherApi.activateTab(existing.id, { suppressAutoFeedback: true });
      } else {
        await launcherApi.createTab(
          { url: targetUrl, activate: true },
          { suppressAutoFeedback: true },
        );
      }
      closeOverlay();
    },
    [closeOverlay, tabs],
  );

  const navigateOrOpenUrl = useCallback(
    async (url: string) => {
      if (activeTab?.url === 'about:blank' && activeTabId) {
        await launcherApi.navigate(activeTabId, url, { suppressAutoFeedback: true });
      } else {
        await launcherApi.createTab({ url, activate: true }, { suppressAutoFeedback: true });
      }
    },
    [activeTab?.url, activeTabId],
  );

  const commandSearchItems = useMemo(
    () =>
      cmdAiMode
        ? []
        : buildLauncherSearchItems({
            query: cmdQuery,
            tabs,
            activeTab,
            readerTabId,
            adblockExceptions,
            historyItems,
            bookmarkItems,
          }),
    [
      adblockExceptions,
      activeTab,
      bookmarkItems,
      cmdAiMode,
      cmdQuery,
      historyItems,
      readerTabId,
      tabs,
    ],
  );

  const executeCommandItem = useCallback(
    async (item: LauncherSearchItem) => {
      try {
        if (item.kind === 'tab' && item.tabId) {
          await launcherApi.activateTab(item.tabId, { suppressAutoFeedback: true });
          closeOverlay();
          return;
        }
        if ((item.kind === 'history' || item.kind === 'bookmark') && item.url) {
          await navigateOrOpenUrl(item.url);
          closeOverlay();
          return;
        }
        if (item.kind === 'action' && item.actionId) {
          switch (item.actionId) {
            case 'reader': {
              if (!activeTabId) break;
              const isReaderActive = readerTabId === activeTabId;
              const nextReaderId = isReaderActive ? null : activeTabId;
              await launcherApi.setReaderOpen(nextReaderId, { suppressAutoFeedback: true });
              setReaderTabId(nextReaderId);
              break;
            }
            case 'bookmark': {
              if (!activeTab?.url || isInternalBrowserUrl(activeTab.url)) break;
              const res = await launcherApi.toggleBookmark(
                activeTab.url,
                activeTab.title || activeTab.url,
                { suppressAutoFeedback: true },
              );
              const listRes = await launcherApi
                .listBookmarks(30, undefined, { suppressAutoFeedback: true })
                .catch(() => null);
              if (listRes) setBookmarkItems(listRes.items ?? []);
              void emitTo('main', 'browser:dock_command', {
                type: 'toast',
                payload: res.isBookmarked
                  ? '북마크에 추가했습니다.'
                  : '북마크에서 해제했습니다.',
              }).catch(() => {});
              break;
            }
            case 'region_capture': {
              await launcherApi.startRegionCapture(activeTabId || undefined, {
                suppressAutoFeedback: true,
              });
              break;
            }
            case 'print': {
              if (!activeTabId) break;
              await launcherApi.printPage(activeTabId, { suppressAutoFeedback: true });
              break;
            }
            case 'save_page': {
              if (!activeTabId) break;
              await launcherApi.savePage(activeTabId, { suppressAutoFeedback: true });
              break;
            }
            case 'open_external': {
              if (!activeTab?.url) break;
              await launcherApi.openExternal(activeTab.url, { suppressAutoFeedback: true });
              break;
            }
            case 'adblock_exception': {
              const domain = extractHostname(activeTab?.url);
              if (!domain) break;
              const exists = adblockExceptions.includes(domain);
              const nextExceptions = exists
                ? adblockExceptions.filter((d) => d !== domain)
                : [...adblockExceptions, domain];
              const res = await launcherApi.updateSettings(
                { adblockExceptions: nextExceptions },
                { suppressAutoFeedback: true },
              );
              setAdblockExceptions(res.settings?.adblockExceptions ?? nextExceptions);
              break;
            }
            case 'boosts': {
              await openInternalTab('settings', 'boosts');
              return;
            }
          }
          closeOverlay();
        }
      } catch {
        closeOverlay();
      }
    },
    [
      activeTab?.url,
      activeTabId,
      adblockExceptions,
      closeOverlay,
      navigateOrOpenUrl,
      openInternalTab,
      readerTabId,
      setReaderTabId,
    ],
  );

  return {
    commandSearchItems,
    executeCommandItem,
    openInternalTab,
  };
}
