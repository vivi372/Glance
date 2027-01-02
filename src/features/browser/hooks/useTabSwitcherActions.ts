import type { Unit6PublishingBindings } from '../../../shared/types/publishingBindings';

interface UseTabSwitcherActionsOptions {
  bindings?: Unit6PublishingBindings;
  groups: any[];
  assignActivePaneTab: (id: string) => void;
  setTabSwitcherOpen: (v: boolean) => void;
  setSwitcherViaCtrlTab: (v: boolean) => void;
  setTabs: (updater: (prev: any[]) => any[]) => void;
  setGroups: (updater: (prev: any[]) => any[]) => void;
}

/**
 * 비주얼 탭 스위처의 탭 고정·음소거·그룹 CRUD·접기/펼치기 콜백을 제공한다.
 */
export function useTabSwitcherActions({
  bindings,
  groups,
  assignActivePaneTab,
  setTabSwitcherOpen,
  setSwitcherViaCtrlTab,
  setTabs,
  setGroups,
}: UseTabSwitcherActionsOptions) {
  const onSelectTab = (id: string) => {
    assignActivePaneTab(id);
    setTabSwitcherOpen(false);
    setSwitcherViaCtrlTab(false);
  };

  const onTogglePinTab = (id: string) => {
    void bindings?.onTogglePinTab?.(id);
    setTabs((prev) =>
      prev.map((t) => (t.id === id ? { ...t, pinned: !t.pinned, groupId: !t.pinned ? null : t.groupId } : t)),
    );
  };

  const onToggleMuteTab = (id: string) => {
    void bindings?.onToggleMuteTab?.(id);
    setTabs((prev) => prev.map((t) => (t.id === id ? { ...t, muted: !t.muted } : t)));
  };

  const onAssignTabGroup = (tabId: string, groupId: string | null) => {
    void bindings?.onAssignTabGroup?.(tabId, groupId);
    setTabs((prev) => prev.map((t) => (t.id === tabId ? { ...t, groupId } : t)));
  };

  const onCreateGroup = () => {
    const id = `grp-${Date.now()}`;
    const nextName = `새 그룹 ${groups.length + 1}`;
    void bindings?.onUpsertGroup?.({ id, name: nextName, color: '#D97706' });
    setGroups((prev) => [...prev, { id, name: nextName, color: '#D97706', isCollapsed: false, lastActiveTabId: null }]);
  };

  const onUpdateGroup = (id: string, name: string, color: string) => {
    void bindings?.onUpsertGroup?.({ id, name, color });
    setGroups((prev) => prev.map((g) => (g.id === id ? { ...g, name, color } : g)));
  };

  const onDeleteGroup = (id: string) => {
    void bindings?.onDeleteGroup?.(id);
    setTabs((prev) => prev.map((t) => (t.groupId === id ? { ...t, groupId: null } : t)));
    setGroups((prev) => prev.filter((g) => g.id !== id));
  };

  const onToggleGroupCollapse = (id: string) => {
    const target = groups.find((g) => g.id === id);
    if (target) {
      void bindings?.onUpsertGroup?.({
        id: target.id,
        name: target.name,
        color: target.color,
        isCollapsed: !target.isCollapsed,
      });
    }
    setGroups((prev) => prev.map((g) => (g.id === id ? { ...g, isCollapsed: !g.isCollapsed } : g)));
  };

  const onDismiss = () => {
    setTabSwitcherOpen(false);
    setSwitcherViaCtrlTab(false);
  };

  return {
    onSelectTab,
    onTogglePinTab,
    onToggleMuteTab,
    onAssignTabGroup,
    onCreateGroup,
    onUpdateGroup,
    onDeleteGroup,
    onToggleGroupCollapse,
    onDismiss,
  };
}
