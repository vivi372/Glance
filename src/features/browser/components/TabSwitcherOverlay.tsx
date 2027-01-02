import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { listen } from '@tauri-apps/api/event';
import {
  X,
  Plus,
  Pin,
  Check,
  Columns,
  Volume2,
  VolumeX,
  Layers,
  Undo2,
  Edit3,
  Settings,
  Download,
} from 'lucide-react';
import { GROUP_COLORS } from '../../../shared/constants/designTokens';

function getNativePageCardMeta(tab: any): { label: string; kind: 'settings' | 'downloads' | 'newtab' } | null {
  const url = String(tab?.url || '');
  if (url.startsWith('glance://settings') || tab?.type === 'settings') {
    return { label: '글랜스 설정', kind: 'settings' };
  }
  if (url.startsWith('glance://downloads') || tab?.type === 'downloads') {
    return { label: '다운로드', kind: 'downloads' };
  }
  if (url === 'about:blank' || tab?.type === 'newtab') {
    return { label: '새 탭', kind: 'newtab' };
  }
  return null;
}

export 
const TabSwitcherOverlay = ({
  tabs,
  groups,
  closedTabs,
  activeTabId,
  leftTabId,
  splitTabId,
  thumbnails = {},
  thumbnailStatusByTab = {},
  loadingByTab = {},
  splitPickerTargetPane = null,
  openedViaCtrlTab,
  onSelectTab,
  onOpenInSplit,
  onCloseTab,
  onTogglePinTab,
  onToggleMuteTab,
  onAssignTabGroup,
  onCreateGroup,
  onUpdateGroup,
  onDeleteGroup,
  onToggleGroupCollapse,
  onReopenClosedTab,
  onNewTab,
  onDismiss,
}: any) => {
  // 캐러셀 슬롯 구성: 선두 고정 탭 -> 접힌 그룹은 세로 스택 1슬롯, 펼친 그룹은 개별 카드 -> 미분류 탭 (분할 선택 모드에서는 이미 열린 양쪽 탭 제외)
  const visibleTabs = useMemo(() => {
    if (!splitPickerTargetPane) return tabs;
    return tabs.filter(
      (t: any) => t.id !== activeTabId && t.id !== leftTabId && t.id !== splitTabId,
    );
  }, [tabs, splitPickerTargetPane, activeTabId, leftTabId, splitTabId]);

  const deckItems = useMemo(() => {
    const pinnedItems = visibleTabs
      .filter((t: any) => t.pinned)
      .map((t: any) => ({ kind: 'tab', id: t.id, tab: t, group: null }));

    const unpinned = visibleTabs.filter((t: any) => !t.pinned);
    const groupedItems: any[] = [];
    const consumedIds = new Set();

    groups.forEach((grp: any) => {
      const members = unpinned.filter((t: any) => t.groupId === grp.id);
      if (members.length === 0) return;
      members.forEach((m: any) => consumedIds.add(m.id));
      if (grp.isCollapsed) {
        const rep =
          members.find((m: any) => m.id === grp.lastActiveTabId) ||
          members.find((m: any) => m.id === activeTabId) ||
          members[0];
        groupedItems.push({
          kind: 'stack',
          id: `stack-${grp.id}`,
          group: grp,
          members,
          representative: rep,
        });
      } else {
        members.forEach((m: any) => groupedItems.push({ kind: 'tab', id: m.id, tab: m, group: grp }));
      }
    });

    const ungroupedItems = unpinned
      .filter((t: any) => !consumedIds.has(t.id))
      .map((t: any) => ({ kind: 'tab', id: t.id, tab: t, group: null }));

    return [...pinnedItems, ...groupedItems, ...ungroupedItems];
  }, [visibleTabs, groups, activeTabId]);

  const initialIndex = useMemo(() => {
    const idx = deckItems.findIndex((item) =>
      item.kind === 'tab'
        ? item.tab.id === activeTabId
        : item.members.some((m: any) => m.id === activeTabId)
    );
    return Math.max(0, idx);
  }, [deckItems, activeTabId]);

  const [focusedIndex, setFocusedIndex] = useState(initialIndex);
  // 중앙 세로 스택이 제자리에서 펼쳐진 상태 (groupId) + 내부 세로 포커스 인덱스
  const [expandedStackId, setExpandedStackId] = useState<any>(null);
  const [verticalIdx, setVerticalIdx] = useState(0);

  const [dragOffsetX, setDragOffsetX] = useState(0);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [groupMenuTabId, setGroupMenuTabId] = useState<any>(null);
  const [editingGroupId, setEditingGroupId] = useState<any>(null);
  const [editGroupName, setEditGroupName] = useState('');
  const [editGroupColor, setEditGroupColor] = useState('#2563EB');
  const [closingTabIds, setClosingTabIds] = useState<Record<string, boolean>>({});

  const pointerStartRef = useRef<any>(null);
  const backdropDownRef = useRef<any>(null);
  const wheelLockRef = useRef(false);
  const dragRafRef = useRef<number | null>(null);
  const pendingDragOffsetRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    return () => {
      if (dragRafRef.current !== null) {
        cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
      pendingDragOffsetRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (focusedIndex >= deckItems.length) {
      setFocusedIndex(Math.max(0, deckItems.length - 1));
    }
  }, [deckItems.length, focusedIndex]);

  // 가로 이동 시 열려 있던 세로 스택 닫기
  const moveHorizontal = useCallback(
    (delta: any) => {
      setExpandedStackId(null);
      setVerticalIdx(0);
      setFocusedIndex((prev) => {
        const next = prev + delta;
        if (next < 0) return deckItems.length - 1;
        if (next >= deckItems.length) return 0;
        return next;
      });
    },
    [deckItems.length]
  );

  // 최신 선택 상태를 항상 참조하도록 ref로 유지 (비동기 리스너 재등록·구 클로저 잔존 방지)
  const commitCurrentSelectionRef = useRef<() => void>(() => {});
  commitCurrentSelectionRef.current = () => {
    const cur = deckItems[focusedIndex];
    if (!cur) return;
    if (cur.kind === 'stack') {
      if (expandedStackId === cur.group.id) {
        const picked = cur.members[verticalIdx] || cur.representative;
        onSelectTab(picked.id);
      } else {
        // 방안 A: 접힌 그룹 위에서 Ctrl을 떼면 대표 탭(마지막 활성 탭)으로 즉시 진입
        onSelectTab(cur.representative.id);
      }
    } else {
      onSelectTab(cur.tab.id);
    }
  };

  // Ctrl+Tab 진입 시 main 창 포커스 확보 및 자식 WebView2에서 전달되는 shortcut_keyup 리스너 1회 등록
  useEffect(() => {
    if (!openedViaCtrlTab) return;
    window.focus();

    let cancelled = false;
    let unlistenKeyUp: (() => void) | undefined;
    const isTauriEnv =
      typeof window !== 'undefined' &&
      Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);

    if (isTauriEnv && typeof listen === 'function') {
      void listen<{ key?: string }>('browser:shortcut_keyup', (event) => {
        if (cancelled) return;
        const k = event.payload?.key;
        if (k === 'Control' || k === 'Meta') {
          commitCurrentSelectionRef.current();
        }
      })
        .then((fn) => {
          if (cancelled) {
            fn();
            return;
          }
          unlistenKeyUp = fn;
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
      unlistenKeyUp?.();
    };
  }, [openedViaCtrlTab]);

  // 2축 키보드 탐색 (방안 A): Ctrl+Tab 가로 순환, ↓/↑ 세로 스택 제자리 펼침 및 이동, Ctrl 릴리즈 시 대표 탭/선택 탭 즉시 진입
  useEffect(() => {
    const handleKeyDown = (e: any) => {
      if (editingGroupId) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (expandedStackId) {
          setExpandedStackId(null);
        } else {
          onDismiss();
        }
        return;
      }

      const cur = deckItems[focusedIndex];

      // Ctrl+Tab 연타 가로 순환
      if ((e.ctrlKey || e.metaKey) && e.key === 'Tab') {
        e.preventDefault();
        moveHorizontal(e.shiftKey ? -1 : 1);
        return;
      }

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        moveHorizontal(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        moveHorizontal(-1);
      } else if (e.key === 'ArrowDown') {
        if (cur?.kind === 'stack') {
          e.preventDefault();
          if (expandedStackId !== cur.group.id) {
            setExpandedStackId(cur.group.id);
            setVerticalIdx(0);
          } else {
            setVerticalIdx((v) => Math.min(cur.members.length - 1, v + 1));
          }
        }
      } else if (e.key === 'ArrowUp') {
        if (cur?.kind === 'stack' && expandedStackId === cur.group.id) {
          e.preventDefault();
          if (verticalIdx === 0) {
            setExpandedStackId(null);
          } else {
            setVerticalIdx((v) => Math.max(0, v - 1));
          }
        }
      } else if (e.key === 'Enter' && cur) {
        e.preventDefault();
        commitCurrentSelectionRef.current();
      }
    };

    const handleKeyUp = (e: any) => {
      if (!openedViaCtrlTab) return;
      if (e.key === 'Control' || e.key === 'Meta') {
        commitCurrentSelectionRef.current();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [
    focusedIndex,
    deckItems,
    expandedStackId,
    verticalIdx,
    editingGroupId,
    openedViaCtrlTab,
    moveHorizontal,
    onDismiss,
  ]);

  // 마우스 휠: 세로 스택이 펼쳐져 있으면 세로 이동, 아니면 가로 캐러셀 이동
  const handleWheel = (e: any) => {
    if (wheelLockRef.current) return;
    const cur = deckItems[focusedIndex];
    const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (Math.abs(delta) < 12) return;

    wheelLockRef.current = true;
    if (cur?.kind === 'stack' && expandedStackId === cur.group.id) {
      setVerticalIdx((prev) =>
        delta > 0 ? Math.min(cur.members.length - 1, prev + 1) : Math.max(0, prev - 1)
      );
    } else {
      moveHorizontal(delta > 0 ? -1 : 1);
    }
    setTimeout(() => {
      wheelLockRef.current = false;
    }, 130);
  };

  const handleBackdropMouseDown = (e: any) => {
    if (e.target === e.currentTarget) {
      backdropDownRef.current = { x: e.clientX, y: e.clientY };
    } else {
      backdropDownRef.current = null;
    }
  };

  const handleBackdropMouseUp = (e: any) => {
    if (pointerStartRef.current) {
      finalizeDeckDrag();
      return;
    }
    if (e.target === e.currentTarget && backdropDownRef.current) {
      const dist = Math.hypot(
        e.clientX - backdropDownRef.current.x,
        e.clientY - backdropDownRef.current.y
      );
      if (dist < 5) {
        if (expandedStackId) setExpandedStackId(null);
        else onDismiss();
      }
    }
    backdropDownRef.current = null;
  };

  const handleCardMouseDown = (e: any, item: any, index: any) => {
    if (e.button === 1 && item.kind === 'tab' && !item.tab.pinned) {
      e.preventDefault();
      onCloseTab(item.tab.id);
      return;
    }
    if (e.button !== 0) return;
    e.stopPropagation();
    setGroupMenuTabId(null);
    pointerStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      dx: 0,
      dy: 0,
      item,
      index,
      moved: false,
      axisLock: null as 'x' | 'y' | null,
    };
  };

  const scheduleDragOffsetUpdate = (nextX: number, nextY: number) => {
    pendingDragOffsetRef.current = { x: nextX, y: nextY };
    if (dragRafRef.current !== null) return;
    dragRafRef.current = requestAnimationFrame(() => {
      dragRafRef.current = null;
      const pending = pendingDragOffsetRef.current;
      pendingDragOffsetRef.current = null;
      if (!pending) return;
      setDragOffsetX(pending.x);
      setDragOffsetY(pending.y);
    });
  };

  const cancelPendingDragFrame = () => {
    if (dragRafRef.current !== null) {
      cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }
    pendingDragOffsetRef.current = null;
  };

  const handleMouseMove = (e: any) => {
    const start = pointerStartRef.current;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!start.axisLock && (Math.abs(dx) > 6 || Math.abs(dy) > 6)) {
      start.axisLock = Math.abs(dy) >= Math.abs(dx) ? 'y' : 'x';
      start.moved = true;
    }
    if (start.axisLock === 'y') {
      start.dx = 0;
      start.dy = dy;
      const clampedY = dy < -6 && start.item.kind === 'tab' && !start.item.tab.pinned ? dy : 0;
      scheduleDragOffsetUpdate(0, clampedY);
    } else if (start.axisLock === 'x') {
      start.dx = dx;
      start.dy = 0;
      scheduleDragOffsetUpdate(dx, 0);
    }
  };

  const finalizeDeckDrag = () => {
    const start = pointerStartRef.current;
    cancelPendingDragFrame();
    if (!start) return;

    if (
      start.axisLock === 'y' &&
      start.dy <= -80 &&
      start.item.kind === 'tab' &&
      !start.item.tab.pinned
    ) {
      onCloseTab(start.item.tab.id);
      pointerStartRef.current = null;
      setDragOffsetX(0);
      setDragOffsetY(0);
      return;
    }

    if (start.moved) {
      if (start.axisLock === 'x') {
        if (start.dx < -60) moveHorizontal(1);
        else if (start.dx > 60) moveHorizontal(-1);
      }
    } else {
      if (start.item.kind === 'stack') {
        if (start.index === focusedIndex) {
          // 중앙에 위치한 세로 스택 클릭 -> 제자리에서 세로 캐러셀 펼침
          if (expandedStackId === start.item.group.id) {
            setExpandedStackId(null);
          } else {
            setExpandedStackId(start.item.group.id);
            setVerticalIdx(0);
          }
        } else {
          setExpandedStackId(null);
          setVerticalIdx(0);
          setFocusedIndex(start.index);
        }
      } else {
        // 일반/고정 탭 카드는 중앙 여부와 무관하게 1회 클릭으로 즉시 전환 및 스위처 닫힘 완결
        onSelectTab(start.item.tab.id);
      }
    }
    pointerStartRef.current = null;
    setDragOffsetX(0);
    setDragOffsetY(0);
  };

  const CARD_STEP = 314;
  const activeThumb = thumbnails[activeTabId];
  const activeThumbSrc = activeThumb
    ? activeThumb.startsWith('data:')
      ? activeThumb
      : `data:image/jpeg;base64,${activeThumb}`
    : null;

  const renderCardPreview = (tab: any, thumbSrc: string | null) => {
    const nativeMeta = getNativePageCardMeta(tab);
    if (nativeMeta) {
      const NativeIcon =
        nativeMeta.kind === 'settings'
          ? Settings
          : nativeMeta.kind === 'downloads'
            ? Download
            : Plus;
      return (
        <div className="flex-1 min-h-0 h-full">
          <div className="h-full w-full rounded-lg bg-[var(--bg-subtle)] ring-1 ring-inset ring-[var(--ring-subtle)] flex flex-col items-center justify-center gap-1.5 text-[var(--text-muted)]">
            <NativeIcon className="w-8 h-8 opacity-80" strokeWidth={1.5} />
            <span className="text-[11px] font-medium text-[var(--text-primary)]">
              {nativeMeta.label}
            </span>
          </div>
        </div>
      );
    }
    if (thumbSrc) {
      return (
        <div className="flex-1 min-h-0 h-full">
          <img
            src={thumbSrc}
            alt={tab.title}
            draggable={false}
            onDragStart={(e) => e.preventDefault()}
            className="h-full w-full select-none rounded-lg object-cover ring-1 ring-inset ring-[var(--ring-subtle)]"
          />
        </div>
      );
    }
    const thumbStatus = thumbnailStatusByTab?.[tab.id];
    const isSleeping = Boolean(tab.isSleeping ?? tab.is_sleeping);
    if (!isSleeping && thumbStatus !== 'failed' && (loadingByTab?.[tab.id] || thumbStatus === 'capturing')) {
      return (
        <div className="flex-1 min-h-0 h-full">
          <div
            data-testid="switcher-card-loading"
            className="h-full w-full rounded-lg bg-[var(--bg-subtle)] ring-1 ring-inset ring-[var(--ring-subtle)] flex flex-col items-center justify-center gap-2 animate-pulse"
          >
            <span className="w-5 h-5 rounded-full border-2 border-[var(--text-muted)]/30 border-t-[var(--accent-signal)] animate-spin" />
            <span className="text-[10.5px] text-[var(--text-muted)]">미리보기 불러오는 중</span>
          </div>
        </div>
      );
    }
    return (
      <div className="flex-1 min-h-0 h-full rounded-lg bg-[var(--bg-subtle)] p-3 flex flex-col justify-center gap-2">
        <div className="h-3 w-3/4 rounded bg-[var(--text-primary)]/15" />
        <div className="h-2 w-full rounded bg-[var(--text-primary)]/8" />
        <div className="h-2 w-5/6 rounded bg-[var(--text-primary)]/8" />
      </div>
    );
  };

  return (
    <div
      onWheel={handleWheel}
      onMouseDown={handleBackdropMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleBackdropMouseUp}
      className="absolute inset-0 z-40 bg-[var(--bg-frame)]/80 backdrop-blur-md flex flex-col items-center justify-center overflow-hidden select-none"
    >
      {activeThumbSrc && (
        <img
          src={activeThumbSrc}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover scale-105 opacity-30 blur-xl pointer-events-none"
        />
      )}
      {/* 상단 탭 그룹 관리 바 / 분할 선택 모드 안내 */}
      {splitPickerTargetPane && (
        <div
          data-testid="switcher-split-picker-banner"
          className="absolute top-16 left-1/2 -translate-x-1/2 z-50 px-3 py-1 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[11.5px] font-medium shadow-md"
        >
          {splitPickerTargetPane === 'left' ? '왼쪽 패널에 표시할 탭 선택' : '오른쪽 패널에 표시할 탭 선택'}
        </div>
      )}
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className="absolute top-5 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-[var(--bg-surface)]/95 ring-1 ring-inset ring-[var(--ring-subtle)] shadow-md max-w-[92vw] overflow-x-auto"
      >
        <span className="text-[11px] font-medium text-[var(--text-muted)] px-1.5 shrink-0">그룹</span>
        {groups.map((grp: any) => {
          const count = tabs.filter((t: any) => !t.pinned && t.groupId === grp.id).length;
          return (
            <div
              key={grp.id}
              className="inline-flex items-center gap-1 pl-2 pr-1 h-6 rounded-full bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] text-[11.5px] shrink-0"
            >
              <button
                onClick={() => {
                  setExpandedStackId(null);
                  onToggleGroupCollapse(grp.id);
                }}
                title={grp.isCollapsed ? '캐러셀에 개별 카드로 펼치기' : '세로 스택으로 접기'}
                className="inline-flex items-center gap-1.5"
              >
                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: grp.color }} />
                <span className="font-medium text-[var(--text-primary)]">{grp.name}</span>
                <span className="text-[10.5px] text-[var(--text-muted)]">
                  {count} {grp.isCollapsed ? '· 스택' : ''}
                </span>
              </button>
              <button
                onClick={() => {
                  setEditingGroupId(grp.id);
                  setEditGroupName(grp.name);
                  setEditGroupColor(grp.color);
                }}
                title="그룹 편집"
                className="p-0.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <Edit3 className="w-2.5 h-2.5" strokeWidth={1.5} />
              </button>
            </div>
          );
        })}

        <button
          onClick={onCreateGroup}
          className="h-6 px-2 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-dock)] hover:text-[var(--text-on-dock)] text-[11px] font-medium inline-flex items-center gap-1 transition-colors shrink-0"
        >
          <Plus className="w-3 h-3" strokeWidth={1.5} />
          <span>새 그룹</span>
        </button>
      </div>

      {/* 그룹 편집 팝오버 */}
      {editingGroupId && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          className="absolute top-16 left-1/2 -translate-x-1/2 z-50 w-64 p-3 rounded-xl bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] shadow-xl space-y-2.5"
        >
          <div className="flex items-center justify-between text-[12px] font-semibold">
            <span>그룹 편집</span>
            <button onClick={() => setEditingGroupId(null)}>
              <X className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
            </button>
          </div>
          <input
            type="text"
            value={editGroupName}
            onChange={(e) => setEditGroupName(e.target.value)}
            className="w-full h-8 px-2.5 rounded-lg bg-[var(--bg-subtle)] text-[12px] focus:outline-none select-text"
          />
          <div className="flex items-center gap-2">
            {GROUP_COLORS.map((c) => (
              <button
                key={c.value}
                onClick={() => setEditGroupColor(c.value)}
                style={{ backgroundColor: c.value }}
                className={`w-5 h-5 rounded-full transition-transform ${
                  editGroupColor === c.value ? 'ring-2 ring-offset-2 ring-[var(--text-primary)] scale-110' : ''
                }`}
              />
            ))}
          </div>
          <div className="flex items-center justify-between pt-1">
            <button
              onClick={() => {
                onDeleteGroup(editingGroupId);
                setEditingGroupId(null);
              }}
              className="text-[11.5px] text-[var(--status-danger)] hover:underline"
            >
              그룹 삭제
            </button>
            <button
              onClick={() => {
                onUpdateGroup(editingGroupId, editGroupName.trim() || '그룹', editGroupColor);
                setEditingGroupId(null);
              }}
              className="h-7 px-3 rounded-lg bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[11.5px] font-medium"
            >
              저장
            </button>
          </div>
        </div>
      )}

      {/* 가로 카드 캐러셀 + 세로 스택 탭 그룹 */}
      <div className="relative w-full h-[360px] flex items-center justify-center pointer-events-none">
        {splitPickerTargetPane && deckItems.length === 0 && (
          <div
            data-testid="switcher-split-empty-card"
            onMouseDown={(e) => e.stopPropagation()}
            className="pointer-events-auto w-[284px] h-[236px] rounded-xl bg-[var(--bg-surface)] ring-2 ring-[var(--text-primary)] shadow-2xl flex flex-col items-center justify-center gap-3 p-5 text-center"
          >
            <Plus className="w-8 h-8 text-[var(--text-muted)]" strokeWidth={1.5} />
            <p className="text-[12.5px] text-[var(--text-muted)]">분할할 다른 탭이 없습니다.</p>
            <button
              type="button"
              onClick={onNewTab}
              className="h-8 px-4 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium"
            >
              새 탭으로 분할
            </button>
          </div>
        )}
        {deckItems.map((item, idx) => {
          const offsetFromCenter = idx - focusedIndex;
          const isCenter = offsetFromCenter === 0;
          const translateX = offsetFromCenter * CARD_STEP + dragOffsetX;
          const scale = isCenter ? 1 : 0.87;
          const opacity =
            Math.abs(offsetFromCenter) > 2
              ? 0
              : expandedStackId && !isCenter
              ? 0.35
              : isCenter
              ? 1
              : 0.72;

          // 세로 스택 탭 그룹 슬롯
          if (item.kind === 'stack') {
            const isStackExpanded = isCenter && expandedStackId === item.group.id;
            const repRawThumb = thumbnails[item.representative.id];
            const repThumbSrc = repRawThumb
              ? repRawThumb.startsWith('data:')
                ? repRawThumb
                : `data:image/jpeg;base64,${repRawThumb}`
              : null;

            return (
              <div
                key={item.id}
                onMouseDown={(e) => {
                  if (!isStackExpanded) handleCardMouseDown(e, item, idx);
                }}
                style={{
                  transform: `translate3d(${translateX}px, 0, 0) scale(${scale})`,
                  opacity,
                  zIndex: isCenter ? 30 : 10 - Math.abs(offsetFromCenter),
                  transition: pointerStartRef.current
                    ? 'none'
                    : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease-out',
                }}
                className="pointer-events-auto absolute w-[284px] h-[236px]"
              >
                {!isStackExpanded ? (
                  // 접힌 세로 스택 (일반 탭 카드와 동일한 디자인 + 대표 탭 미리보기)
                  <div className="relative w-full h-full cursor-pointer">
                    {item.members.length > 2 && (
                      <div className="absolute inset-x-4 -top-4 h-full rounded-xl bg-[var(--bg-surface)]/65 ring-1 ring-inset ring-[var(--ring-subtle)] shadow-sm" />
                    )}
                    {item.members.length > 1 && (
                      <div className="absolute inset-x-2 -top-2 h-full rounded-xl bg-[var(--bg-surface)]/85 ring-1 ring-inset ring-[var(--ring-subtle)] shadow-md" />
                    )}
                    <div
                      className={`relative w-full h-full rounded-xl bg-[var(--bg-surface)] flex flex-col ${
                        isCenter
                          ? 'ring-2 ring-[var(--text-primary)] shadow-2xl'
                          : 'ring-1 ring-[var(--ring-subtle)] shadow-lg'
                      }`}
                    >
                      <div className="h-9 px-3 border-b border-[var(--ring-subtle)] flex items-center justify-between gap-2 shrink-0">
                        <div className="inline-flex items-center gap-1.5 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: item.group.color }}
                          />
                          <span className="text-[12px] font-semibold shrink-0 text-[var(--text-primary)]">
                            {item.group.name}
                          </span>
                          <span className="text-[11px] text-[var(--text-muted)] truncate">
                            · {getNativePageCardMeta(item.representative)?.label ?? item.representative.title}
                          </span>
                        </div>
                        <span className="px-2 py-0.5 rounded-full bg-[var(--bg-subtle)] text-[10.5px] font-medium text-[var(--text-muted)] shrink-0">
                          {item.members.length}개 탭
                        </span>
                      </div>

                      <div className="relative flex-1 p-2 rounded-b-xl overflow-hidden flex flex-col bg-[var(--bg-surface)]">
                        <div className="flex-1 min-h-0 flex flex-col">
                          {renderCardPreview(item.representative, repThumbSrc)}
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  // 제자리에서 펼쳐진 세로 캐러셀 스택
                  <div
                    onMouseDown={(e) => e.stopPropagation()}
                    className="relative w-full h-full flex items-center justify-center"
                  >
                    <div className="absolute -top-12 left-0 right-0 flex items-center justify-between px-1">
                      <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold">
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: item.group.color }}
                        />
                        <span>{item.group.name}</span>
                        <span className="text-[11px] text-[var(--text-muted)] font-normal">
                          ({verticalIdx + 1}/{item.members.length})
                        </span>
                      </span>
                      <button
                        onClick={() => setExpandedStackId(null)}
                        className="h-6 px-2 rounded-full bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] text-[10.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      >
                        접기
                      </button>
                    </div>

                    {item.members.map((member: any, mIdx: any) => {
                      const vOffset = mIdx - verticalIdx;
                      const isVFocused = vOffset === 0;
                      const memberRawThumb = thumbnails[member.id];
                      const memberThumbSrc = memberRawThumb
                        ? memberRawThumb.startsWith('data:')
                          ? memberRawThumb
                          : `data:image/jpeg;base64,${memberRawThumb}`
                        : null;
                      return (
                        <div
                          key={member.id}
                          onClick={() => {
                            if (isVFocused) onSelectTab(member.id);
                            else setVerticalIdx(mIdx);
                          }}
                          style={{
                            transform: `translate3d(0, ${vOffset * 92}px, 0) scale(${
                              isVFocused ? 1 : 0.93
                            })`,
                            opacity: Math.abs(vOffset) > 1 ? 0.25 : isVFocused ? 1 : 0.78,
                            zIndex: isVFocused ? 40 : 30 - Math.abs(vOffset),
                            transition:
                              'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease-out',
                            transitionDelay: `${mIdx * 35}ms`,
                          }}
                          className={`absolute w-[284px] h-[168px] rounded-xl bg-[var(--bg-surface)] overflow-hidden flex flex-col cursor-pointer ${
                            isVFocused
                              ? 'ring-2 ring-[var(--accent-signal)] shadow-2xl'
                              : 'ring-1 ring-[var(--ring-subtle)] shadow-md'
                          }`}
                        >
                          <div className="h-8 px-3 bg-[var(--bg-sidebar)] border-b border-[var(--ring-subtle)] flex items-center justify-between gap-2 shrink-0">
                            <span className="text-[11.5px] font-medium truncate">
                              {getNativePageCardMeta(member)?.label ?? member.title}
                            </span>
                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onCloseTab(member.id);
                                }}
                                title="닫기"
                                className="p-1 rounded text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                              >
                                <X className="w-3 h-3" strokeWidth={1.5} />
                              </button>
                            </div>
                          </div>
                          <div className="relative flex-1 p-1.5 rounded-b-xl overflow-hidden flex flex-col bg-[var(--bg-surface)]">
                            <div className="flex-1 min-h-0 flex flex-col">
                              {renderCardPreview(member, memberThumbSrc)}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          }

          // 일반 / 고정 탭 카드
          const { tab, group } = item;
          const isVerticalSwiping =
            pointerStartRef.current?.item?.kind === 'tab' &&
            pointerStartRef.current?.item?.tab?.id === tab.id &&
            dragOffsetY < 0;
          const cardTranslateY = isVerticalSwiping ? dragOffsetY : 0;
          const cardOpacity = isVerticalSwiping
            ? Math.max(0.2, 1 + dragOffsetY / 160)
            : opacity;
          const rawThumb = thumbnails[tab.id];
          const thumbSrc = rawThumb
            ? rawThumb.startsWith('data:')
              ? rawThumb
              : `data:image/jpeg;base64,${rawThumb}`
            : null;
          return (
            <div
              key={tab.id}
              data-testid={`switcher-card-${tab.id}`}
              onMouseDown={(e) => handleCardMouseDown(e, item, idx)}
              style={{
                transform: `translate3d(${translateX}px, ${cardTranslateY}px, 0) scale(${scale})`,
                opacity: cardOpacity,
                zIndex: isCenter ? 20 : 10 - Math.abs(offsetFromCenter),
                transition: pointerStartRef.current
                  ? 'none'
                  : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease-out',
              }}
              className={`pointer-events-auto absolute w-[284px] h-[236px] rounded-xl bg-[var(--bg-surface)] overflow-visible flex flex-col cursor-grab active:cursor-grabbing ${
                isCenter
                  ? 'ring-2 ring-[var(--text-primary)] shadow-2xl'
                  : 'ring-1 ring-[var(--ring-subtle)] shadow-lg'
              } ${closingTabIds[tab.id] ? 'glance-switcher-closing pointer-events-none' : ''}`}
            >
              <div className="h-9 px-2.5 rounded-t-xl flex items-center justify-between gap-1 bg-[var(--bg-sidebar)] shrink-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: group ? group.color : tab.previewAccent }}
                  />
                  <span className="text-[12px] font-medium truncate text-[var(--text-primary)]">
                    {getNativePageCardMeta(tab)?.label ?? tab.title}
                  </span>
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleMuteTab(tab.id);
                    }}
                    title={tab.muted ? '음소거 해제' : '음소거'}
                    className={`p-1 rounded-md transition-all active:scale-[0.9] ${
                      tab.muted
                        ? 'text-[var(--status-danger)] bg-[var(--bg-subtle)]'
                        : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {tab.muted ? (
                      <VolumeX className="w-3.5 h-3.5" strokeWidth={1.5} />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                    )}
                  </button>

                  {!tab.pinned && (
                    <div className="relative">
                      <button
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          setGroupMenuTabId((prev: any) => (prev === tab.id ? null : tab.id));
                        }}
                        title="그룹 지정"
                        className="p-1 rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                      >
                        <Layers className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                      {groupMenuTabId === tab.id && (
                        <div
                          onMouseDown={(e) => e.stopPropagation()}
                          className="absolute right-0 top-7 z-50 w-36 p-1 rounded-lg bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] shadow-xl space-y-0.5 text-[11.5px]"
                        >
                          {groups.map((g: any) => (
                            <button
                              key={g.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                onAssignTabGroup(tab.id, g.id);
                                setGroupMenuTabId(null);
                              }}
                              className="w-full h-7 px-2 rounded-md flex items-center justify-between hover:bg-[var(--bg-subtle)]"
                            >
                              <span className="inline-flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: g.color }} />
                                <span>{g.name}</span>
                              </span>
                              {tab.groupId === g.id && <Check className="w-3 h-3" strokeWidth={1.5} />}
                            </button>
                          ))}
                          {tab.groupId && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                onAssignTabGroup(tab.id, null);
                                setGroupMenuTabId(null);
                              }}
                              className="w-full h-7 px-2 rounded-md text-left text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                            >
                              그룹 해제
                            </button>
                          )}
                          <div className="pt-0.5 border-t border-[var(--ring-subtle)]">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                onTogglePinTab(tab.id);
                                setGroupMenuTabId(null);
                              }}
                              className="w-full h-7 px-2 rounded-md text-left hover:bg-[var(--bg-subtle)]"
                            >
                              탭 고정
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* 화면 분할(2-Pane) 임시 비활성화 */}
                  {false && tab.id !== activeTabId && (
                    <button
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenInSplit(tab.id);
                      }}
                      title="분할로 열기"
                      className="p-1 rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                    >
                      <Columns className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                  )}

                  <button
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onTogglePinTab(tab.id);
                    }}
                    title={tab.pinned ? '고정 해제' : '탭 고정'}
                    className={`p-1 rounded-md transition-all active:scale-[0.9] ${
                      tab.pinned
                        ? 'text-[var(--accent-signal)] bg-[var(--bg-subtle)]'
                        : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Pin className="w-3.5 h-3.5" strokeWidth={tab.pinned ? 1.75 : 1.5} />
                  </button>

                  {!tab.pinned && (
                    <button
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (closingTabIds[tab.id]) return;
                        setClosingTabIds((prev) => ({ ...prev, [tab.id]: true }));
                        window.setTimeout(() => {
                          setClosingTabIds((prev) => {
                            const next = { ...prev };
                            delete next[tab.id];
                            return next;
                          });
                          onCloseTab(tab.id);
                        }, 180);
                      }}
                      title="탭 닫기"
                      className="p-1 rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] transition-all active:scale-[0.9]"
                    >
                      <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                  )}
                </div>
              </div>

              <div className="relative flex-1 p-2 rounded-b-xl overflow-hidden flex flex-col bg-[var(--bg-surface)]">
                {group && (
                  <span
                    className="absolute top-3 right-3 z-10 px-1.5 py-0.5 rounded text-[9.5px] font-medium"
                    style={{ backgroundColor: `${group.color}18`, color: group.color }}
                  >
                    {group.name}
                  </span>
                )}
                <div className="flex-1 min-h-0 flex flex-col">
                  {renderCardPreview(tab, thumbSrc)}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* 하단 새 탭 & 닫은 탭 복구 + 2축 조작 힌트 */}
      <div onMouseDown={(e) => e.stopPropagation()} className="mt-4 flex flex-col items-center gap-2.5">
        <div className="flex items-center gap-2">
          <button
            onClick={onNewTab}
            className="h-9 px-4 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium inline-flex items-center gap-1.5 shadow-md active:scale-[0.98] transition-transform"
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>새 탭</span>
            <span className="ml-1 font-mono text-[10.5px] opacity-60">Ctrl+T</span>
          </button>

          {closedTabs.length > 0 && (
            <button
              onClick={onReopenClosedTab}
              className="h-9 px-3.5 rounded-full bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] text-[12px] font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 shadow-sm hover:bg-[var(--bg-subtle)] transition-colors"
            >
              <Undo2 className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
              <span>닫은 탭 복구</span>
            </button>
          )}
        </div>
        <div className="text-[11px] text-[var(--text-muted)] font-mono">
          ← → 가로 이동 · 스택 위 ↓ ↑ 세로 펼침 · Esc 닫기
        </div>
      </div>
    </div>
  );
};

