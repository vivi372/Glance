import { useCallback } from 'react';
import { browserApi, type BrowserUpsertTabGroupRequest } from '../api/browserApi';
import { selectRepresentativeTab } from '../helpers/splitLayout';
import { useBrowserStore } from '../store/browserStore';

/**
 * 2축 탭 스위처의 탭 전환, 생성/닫기/복원, 고정/음소거 및 그룹 관리를 담당한다.
 */
export function useTabSwitcher() {
  const tabs = useBrowserStore((s) => s.tabs);
  const groups = useBrowserStore((s) => s.groups);
  const hydrateTabs = useBrowserStore((s) => s.hydrateTabs);
  const setActiveTabId = useBrowserStore((s) => s.setActiveTabId);

  const refreshTabs = useCallback(async () => {
    const res = await browserApi.getTabs();
    hydrateTabs(res.tabs, res.groups, res.splitState);
    return res;
  }, [hydrateTabs]);

  const activateTab = useCallback(
    async (tabId: string) => {
      setActiveTabId(tabId);
      const res = await browserApi.activateTab(tabId);
      await refreshTabs();
      return res.tab;
    },
    [refreshTabs, setActiveTabId],
  );

  const activateGroupRepresentative = useCallback(
    async (groupId: string) => {
      const groupTabs = tabs.filter((t) => t.groupId === groupId);
      const representative = selectRepresentativeTab(groupTabs);
      if (!representative) {
        return null;
      }
      return activateTab(representative.id);
    },
    [activateTab, tabs],
  );

  const createTab = useCallback(
    async (url?: string, groupId?: string) => {
      const res = await browserApi.createTab({ url, groupId, activate: true });
      await refreshTabs();
      return res.tab;
    },
    [refreshTabs],
  );

  const getTabThumbnails = useCallback(async () => {
    const res = await browserApi.getTabThumbnails();
    return res.thumbnails;
  }, []);

  const closeTab = useCallback(
    async (tabId: string) => {
      const res = await browserApi.closeTab(tabId);
      await refreshTabs();
      return res;
    },
    [refreshTabs],
  );

  const reopenClosedTab = useCallback(async () => {
    const res = await browserApi.reopenClosedTab();
    await refreshTabs();
    return res.tab;
  }, [refreshTabs]);

  const togglePinTab = useCallback(
    async (tabId: string) => {
      const res = await browserApi.togglePinTab(tabId);
      await refreshTabs();
      return res.tab;
    },
    [refreshTabs],
  );

  const toggleMuteTab = useCallback(
    async (tabId: string) => {
      const res = await browserApi.toggleMuteTab(tabId);
      await refreshTabs();
      return res.tab;
    },
    [refreshTabs],
  );

  const upsertGroup = useCallback(
    async (req: BrowserUpsertTabGroupRequest) => {
      const res = await browserApi.upsertTabGroup(req);
      await refreshTabs();
      return res.group;
    },
    [refreshTabs],
  );

  const deleteGroup = useCallback(
    async (groupId: string) => {
      await browserApi.deleteTabGroup(groupId);
      await refreshTabs();
    },
    [refreshTabs],
  );

  const assignTabGroup = useCallback(
    async (tabId: string, groupId: string | null = null) => {
      const res = await browserApi.assignTabGroup(tabId, groupId ?? null);
      await refreshTabs();
      return res.tab;
    },
    [refreshTabs],
  );

  return {
    tabs,
    groups,
    refreshTabs,
    createTab,
    getTabThumbnails,
    activateTab,
    activateGroupRepresentative,
    closeTab,
    reopenClosedTab,
    togglePinTab,
    toggleMuteTab,
    upsertGroup,
    deleteGroup,
    assignTabGroup,
  };
}
