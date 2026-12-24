import { useCallback, useMemo } from 'react';
import { downloadsApi } from '../api/downloadsApi';
import { computeDockDownloadProgress, useDownloadsStore } from '../store/downloadsStore';

/**
 * `glance://downloads` 페이지 및 하단 독 다운로드 진행률 링 상태·액션을 제공한다.
 */
export function useDownloads() {
  const items = useDownloadsStore((s) => s.items);
  const hasMore = useDownloadsStore((s) => s.hasMore);
  const hasUnreadCompleted = useDownloadsStore((s) => s.hasUnreadCompleted);
  const setDownloads = useDownloadsStore((s) => s.setDownloads);
  const clearUnreadCompleted = useDownloadsStore((s) => s.clearUnreadCompleted);
  const clearCompletedState = useDownloadsStore((s) => s.clearCompleted);

  const dockProgress = useMemo(() => computeDockDownloadProgress(items), [items]);
  const activeCount = useMemo(
    () => items.filter((item) => item.status === 'in_progress').length,
    [items],
  );

  const refreshDownloads = useCallback(
    async (limit = 30, cursor?: string) => {
      const res = await downloadsApi.listDownloads(limit, cursor);
      setDownloads(res.items, res.hasMore, res.nextCursor);
      return res;
    },
    [setDownloads],
  );

  const cancelDownload = useCallback(
    async (downloadId: string) => {
      await downloadsApi.cancelDownload(downloadId);
      await refreshDownloads();
    },
    [refreshDownloads],
  );

  const openFile = useCallback(async (downloadId: string) => {
    await downloadsApi.openDownloadFile(downloadId);
  }, []);

  const openFolder = useCallback(async (downloadId: string) => {
    await downloadsApi.openDownloadFolder(downloadId);
  }, []);

  const clearHistory = useCallback(
    async (downloadId?: string) => {
      await downloadsApi.clearDownloadHistory(downloadId);
      if (downloadId) {
        await refreshDownloads();
      } else {
        clearCompletedState();
      }
    },
    [clearCompletedState, refreshDownloads],
  );

  return {
    items,
    hasMore,
    hasUnreadCompleted,
    dockProgress,
    activeCount,
    refreshDownloads,
    cancelDownload,
    openFile,
    openFolder,
    clearUnreadCompleted,
    clearHistory,
  };
}
