import { useCallback } from 'react';
import { useFeedbackStore } from '../../../shared/api/feedbackStore';
import type { FocusedPane, HistoryActionType } from '../../../shared/types/ipc';
import { browserApi } from '../api/browserApi';
import { canEnableSplitView, clampSplitRatio } from '../helpers/splitLayout';
import { useBrowserStore } from '../store/browserStore';

/**
 * 하단 독의 URL/검색 탐색, 자동완성, 번역, 북마크, 줌, 2분할 및 항상 위 고정을 제어한다.
 */
export function useDockNavigation() {
  const activeTabId = useBrowserStore((s) => s.activeTabId);
  const splitState = useBrowserStore((s) => s.splitState);
  const viewportBounds = useBrowserStore((s) => s.viewportBounds);
  const setAutocompleteItems = useBrowserStore((s) => s.setAutocompleteItems);
  const setSplitState = useBrowserStore((s) => s.setSplitState);
  const setAlwaysOnTop = useBrowserStore((s) => s.setAlwaysOnTop);
  const setZoomForTab = useBrowserStore((s) => s.setZoomForTab);
  const setBookmarks = useBrowserStore((s) => s.setBookmarks);
  const showToast = useFeedbackStore((s) => s.showToast);

  const navigate = useCallback(
    async (input: string, targetTabId?: string) => {
      const tabId = targetTabId ?? activeTabId;
      if (!tabId || !input.trim()) {
        return null;
      }
      const res = await browserApi.navigate(tabId, input.trim());
      useBrowserStore.getState().applyNavigationUpdated({
        tabId,
        url: res.resolvedUrl,
        title: res.resolvedUrl,
        isLoading: false,
        canGoBack: true,
        canGoForward: false,
      });
      return res;
    },
    [activeTabId],
  );

  const fetchAutocomplete = useCallback(
    async (query: string) => {
      if (!query.trim()) {
        setAutocompleteItems([]);
        return [];
      }
      const res = await browserApi.getAutocomplete(query.trim(), 8);
      setAutocompleteItems(res.items);
      return res.items;
    },
    [setAutocompleteItems],
  );

  const runHistoryAction = useCallback(
    async (action: HistoryActionType, targetTabId?: string) => {
      const tabId = targetTabId ?? activeTabId;
      if (!tabId) {
        return;
      }
      await browserApi.historyAction(tabId, action);
    },
    [activeTabId],
  );

  const toggleTranslate = useCallback(
    async (targetTabId?: string) => {
      const tabId = targetTabId ?? activeTabId;
      if (!tabId) {
        return null;
      }
      const res = await browserApi.toggleTranslate(tabId);
      useBrowserStore.getState().applyNavigationUpdated({
        tabId,
        url: res.resolvedUrl,
        title: '',
        isLoading: false,
        canGoBack: true,
        canGoForward: false,
        isTranslated: res.isTranslated,
      });
      return res;
    },
    [activeTabId],
  );

  const toggleBookmark = useCallback(
    async (url: string, title: string) => {
      const res = await browserApi.toggleBookmark(url, title);
      const list = await browserApi.listBookmarks();
      setBookmarks(list.items);
      return res;
    },
    [setBookmarks],
  );

  const setZoom = useCallback(
    async (zoomFactor: number, targetTabId?: string) => {
      const tabId = targetTabId ?? activeTabId;
      if (!tabId) {
        return null;
      }
      const clamped = Math.min(3, Math.max(0.25, Number(zoomFactor.toFixed(2))));
      const res = await browserApi.setZoom(tabId, clamped);
      setZoomForTab(tabId, res.zoomFactor);
      return res;
    },
    [activeTabId, setZoomForTab],
  );

  const toggleSplitView = useCallback(
    async (enabled: boolean, splitTabId?: string, focusedPane?: FocusedPane, ratio?: number) => {
      const containerWidth =
        viewportBounds?.width ?? (typeof window !== 'undefined' ? window.innerWidth : 1280);
      if (enabled && !canEnableSplitView(containerWidth)) {
        showToast({
          code: 'BROWSER_TOAST_SPLIT_WIDTH_TOO_NARROW',
          message: '창 너비가 640px 이상일 때만 2분할 모드를 사용할 수 있습니다.',
        });
        return null;
      }
      const nextRatio = clampSplitRatio(ratio ?? splitState.splitRatio, containerWidth);
      const res = await browserApi.setSplitView({
        enabled,
        splitTabId,
        focusedPane: focusedPane ?? splitState.focusedPane,
        splitRatio: nextRatio,
      });
      setSplitState(res.splitState);
      return res.splitState;
    },
    [setSplitState, showToast, splitState.focusedPane, splitState.splitRatio, viewportBounds?.width],
  );

  const toggleAlwaysOnTop = useCallback(
    async (pinned: boolean) => {
      const res = await browserApi.toggleAlwaysOnTop(pinned);
      setAlwaysOnTop(res.pinned);
      return res.pinned;
    },
    [setAlwaysOnTop],
  );

  return {
    navigate,
    fetchAutocomplete,
    runHistoryAction,
    toggleTranslate,
    toggleBookmark,
    setZoom,
    toggleSplitView,
    toggleAlwaysOnTop,
  };
}
