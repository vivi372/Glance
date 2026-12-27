import { useEffect, useRef } from 'react';
import { emitTo } from '@tauri-apps/api/event';
import { useFeedbackStore } from '../api/feedbackStore';
import { launcherApi } from '../api/launcherApi';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { browserApi } from '../../features/browser/api/browserApi';
import { useBrowserStore } from '../../features/browser/store/browserStore';
import { useAiOverlayStore } from '../../features/ai_overlay/store/aiOverlayStore';
import { listenEvent } from '../api/tauriClient';
import type { Unit6PublishingBindings } from '../types/publishingBindings';
import { isTauriRuntime } from '../utils/runtime';

interface UseGlobalShellShortcutsOptions {
  bindings?: Unit6PublishingBindings;
  activeTab: any;
  activeTabId: string;
  tabSwitcherOpen: boolean;
  miniPreview: any;
  findBarOpen: boolean;
  inlineApproval: any;
  mentionMenuOpen: boolean;
  aiStage: string;
  readerTabId: string | null;
  capturePane: string | null;
  contextMenu: any;
  dockExpanded: boolean;
  dockMoreOpen: boolean;
  addressInputRef: React.RefObject<HTMLInputElement | null>;
  setMiniPreview: (v: any) => void;
  setFindBarOpen: (updater: any) => void;
  setMentionMenuOpen: (v: boolean) => void;
  setAiStage: (v: string) => void;
  setCmdAiMode: (v: boolean) => void;
  setCmdQuery: (v: string) => void;
  setReaderTabId: (v: string | null) => void;
  setCapturePane: (v: string | null) => void;
  setCaptureRect: (v: any) => void;
  setContextMenu: (v: any) => void;
  setDockExpanded: (v: boolean) => void;
  setDockMoreOpen: (v: boolean) => void;
  setSwitcherViaCtrlTab: (v: boolean) => void;
  setTabSwitcherOpen: (v: boolean) => void;
  revealDockNow: () => void;
  handleAbortAi: (reason?: string) => void;
  handleCloseTab: (tabId: string) => void;
  handleReopenClosedTab: () => void;
  handleNewTab: () => void;
  openInternalTab: (kind: 'settings' | 'downloads') => void;
  handleRefresh: () => void;
  handleToggleSplitMode: () => void;
  onRequestDockFocus?: (kind: 'address' | 'find') => void;
}

/**
 * Glance Shell 전역 키보드 단축키(`Escape`, `Ctrl+K/L/T/W/J/F/R/P/S/Tab` 등)를 처리한다.
 */
export function useGlobalShellShortcuts(opts: UseGlobalShellShortcutsOptions): void {
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const dockFindBarOpenRef = useRef(false);

  useEffect(() => {
    if (!opts.bindings?.isTauri) return;
    let cancelled = false;
    let unlistenFindState: (() => void) | undefined;
    void listenEvent<{ open?: boolean }>('browser:find_bar_state', (payload) => {
      if (!cancelled) {
        dockFindBarOpenRef.current = Boolean(payload?.open);
      }
    }).then((fn) => {
      if (cancelled) fn();
      else unlistenFindState = fn;
    });
    return () => {
      cancelled = true;
      unlistenFindState?.();
    };
  }, [opts.bindings?.isTauri]);

  useEffect(() => {
    if (!opts.bindings?.isTauri) return;
    let cancelled = false;
    let unlistenMouseNav: (() => void) | undefined;
    void listenEvent<{ direction: 'back' | 'forward' }>(
      'browser:mouse_nav',
      (payload) => {
        if (cancelled || !payload?.direction) return;
        const cur = optsRef.current;
        const dir = payload.direction;
        if (cur.readerTabId) {
          if (dir === 'back') {
            void cur.bindings?.onCloseReader?.();
            cur.setReaderTabId(null);
          }
          return;
        }
        if (cur.miniPreview) {
          if (dir === 'back') {
            void browserApi
              .previewBack({ suppressAutoFeedback: true })
              .then((res) => {
                if (!res?.success) {
                  cur.setMiniPreview(null);
                }
              })
              .catch(() => cur.setMiniPreview(null));
          }
          return;
        }
        const isAiOverlayFocused = useAiOverlayStore.getState().isOverlayFocused;
        const blockMouseNav = Boolean(
          cur.tabSwitcherOpen ||
            cur.inlineApproval ||
            (isAiOverlayFocused &&
              (cur.aiStage === 'command' ||
                cur.aiStage === 'interview' ||
                cur.aiStage === 'plan' ||
                cur.aiStage === 'status')) ||
            cur.contextMenu ||
            cur.capturePane,
        );
        if (blockMouseNav) return;
        void cur.bindings?.onHistoryAction?.(cur.activeTabId, dir);
      },
    ).then((fn) => {
      if (cancelled) fn();
      else unlistenMouseNav = fn;
    });
    return () => {
      cancelled = true;
      unlistenMouseNav?.();
    };
  }, [opts.bindings?.isTauri]);

  const {
    bindings,
    activeTab,
    activeTabId,
    tabSwitcherOpen,
    miniPreview,
    findBarOpen,
    inlineApproval,
    mentionMenuOpen,
    aiStage,
    readerTabId,
    capturePane,
    contextMenu,
    dockExpanded,
    dockMoreOpen,
    addressInputRef,
    setMiniPreview,
    setFindBarOpen,
    setMentionMenuOpen,
    setAiStage,
    setCmdAiMode,
    setCmdQuery,
    setReaderTabId,
    setCapturePane,
    setCaptureRect,
    setContextMenu,
    setDockExpanded,
    setDockMoreOpen,
    setSwitcherViaCtrlTab,
    setTabSwitcherOpen,
    revealDockNow,
    handleAbortAi,
    handleCloseTab,
    handleReopenClosedTab,
    handleNewTab,
    openInternalTab,
    handleRefresh,
    handleToggleSplitMode,
    onRequestDockFocus,
  } = opts;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Esc 7단계 단일 우선순위 스택 (최상위 1개만 닫고 즉시 반환)
        // 1. 우클릭 메뉴 · 독 팝오버 · 멘션 메뉴
        if (contextMenu) {
          setContextMenu(null);
          return;
        }
        if (dockMoreOpen) {
          setDockMoreOpen(false);
          return;
        }
        if (dockExpanded) {
          setDockExpanded(false);
          return;
        }
        if (mentionMenuOpen) {
          setMentionMenuOpen(false);
          return;
        }
        // 2. AI 커맨드바(ai_overlay) · 실행/인라인 HITL 중단
        if (inlineApproval || aiStage === 'status') {
          handleAbortAi('AI 작업을 중단했습니다.');
          return;
        }
        if (bindings?.isTauri && bindings?.aiOverlay && useAiOverlayStore.getState().overlayState !== 'Idle') {
          if (isTauriRuntime()) {
            void emitTo('ai_overlay', 'ai:close_overlay', {}).catch(() => {});
          } else {
            bindings.aiOverlay.onSetOverlayState('Idle');
          }
          return;
        }
        if (aiStage === 'command' || aiStage === 'interview' || aiStage === 'plan') {
          setAiStage('closed');
          if (bindings?.isTauri && bindings?.aiOverlay) {
            bindings.aiOverlay.onSetOverlayState('Idle');
          }
          return;
        }
        // 3. 찾기 바
        if (findBarOpen || dockFindBarOpenRef.current) {
          setFindBarOpen(false);
          if (dockFindBarOpenRef.current) {
            dockFindBarOpenRef.current = false;
            void emitTo('dock', 'browser:close_find_bar', {}).catch(() => {});
          }
          return;
        }
        // 4. 비주얼 탭 스위처 (TabSwitcherOverlay가 스택 접기 -> 스위처 닫기 처리)
        if (tabSwitcherOpen) {
          return;
        }
        // 5. 미니 프리뷰 · 영역 캡처 선택기
        if (miniPreview) {
          void bindings?.onClosePreview?.();
          setMiniPreview(null);
          return;
        }
        if (capturePane) {
          setCapturePane(null);
          setCaptureRect(null);
          return;
        }
        // 6. 리더 모드 닫기 (A1: glance://settings·downloads는 Esc로 닫지 않음)
        if (readerTabId) {
          void bindings?.onCloseReader?.();
          setReaderTabId(null);
        }
        return;
      }

      if (e.ctrlKey || e.metaKey) {
        const codeMap: Record<string, string> = {
          KeyK: 'k', KeyL: 'l', KeyT: 't', KeyW: 'w',
          KeyJ: 'j', KeyF: 'f', KeyR: 'r', KeyP: 'p',
          KeyS: 's', KeyD: 'd', Backslash: '\\',
          Equal: '=', Minus: '-', Digit0: '0', Tab: 'tab',
        };
        const rawKey = e.key.toLowerCase();
        const key = codeMap[e.code] ?? rawKey;
        if (key === 'k') {
          e.preventDefault();
          if (bindings?.isTauri && bindings?.aiOverlay) {
            const isIdle = useAiOverlayStore.getState().overlayState === 'Idle';
            if (isIdle) {
              bindings.aiOverlay.onSetOverlayState('Launcher');
            } else if (isTauriRuntime()) {
              void emitTo('ai_overlay', 'ai:close_overlay', {}).catch(() => {});
            } else {
              bindings.aiOverlay.onSetOverlayState('Idle');
            }
            return;
          }
          if (aiStage === 'command') {
            setAiStage('closed');
          } else {
            setAiStage('command');
            setCmdAiMode(false);
            setCmdQuery('');
          }
        } else if (key === 'l') {
          e.preventDefault();
          if (bindings?.isTauri && isTauriRuntime()) {
            if (onRequestDockFocus) {
              onRequestDockFocus('address');
            } else {
              void emitTo('dock', 'browser:dock_focus_address', {}).catch(() => {});
            }
            return;
          }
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
          if (bindings?.isTauri && isTauriRuntime()) {
            if (onRequestDockFocus) {
              onRequestDockFocus('find');
            } else {
              void emitTo('dock', 'browser:dock_focus_find', {}).catch(() => {});
            }
            return;
          }
          setFindBarOpen((prev: boolean) => !prev);
        } else if (key === 'r') {
          e.preventDefault();
          handleRefresh();
        } else if (key === 'p') {
          e.preventDefault();
          void bindings?.onPrintPage?.(activeTabId);
        } else if (key === 's') {
          e.preventDefault();
          void bindings?.onSavePage?.(activeTabId);
        } else if (key === 'd') {
          e.preventDefault();
          const url = activeTab?.url ?? '';
          if (!/^https?:\/\//i.test(url)) return;
          void launcherApi
            .toggleBookmark(url, activeTab?.title || url, { suppressAutoFeedback: true })
            .then((res) => {
              useFeedbackStore.getState().showToast({
                code: 'BOOKMARK_TOAST',
                message: res.isBookmarked
                  ? '북마크에 추가했습니다.'
                  : '북마크에서 해제했습니다.',
              });
            })
            .catch(() => {});
        } else if (e.key === '\\') {
          e.preventDefault();
          handleToggleSplitMode();
        } else if (e.key === '=' || e.key === '+') {
          e.preventDefault();
          const currentZoom = useBrowserStore.getState().zoomByTab[activeTabId] ?? 1.0;
          void bindings?.onSetZoom?.(activeTabId, Math.min(3, currentZoom + 0.1));
        } else if (e.key === '-') {
          e.preventDefault();
          const currentZoom = useBrowserStore.getState().zoomByTab[activeTabId] ?? 1.0;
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
      } else if (
        e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.shiftKey &&
        (e.code === 'KeyX' || e.key.toLowerCase() === 'x')
      ) {
        e.preventDefault();
        void launcherApi
          .startRegionCapture(activeTabId || undefined, { suppressAutoFeedback: true })
          .catch(() => {});
      }
    };
    const handleMouseNav = (dir: 'back' | 'forward') => {
      if (readerTabId) {
        if (dir === 'back') {
          void bindings?.onCloseReader?.();
          setReaderTabId(null);
        }
        return;
      }
      if (miniPreview) {
        if (dir === 'back') {
          if (bindings?.isTauri) {
            void browserApi
              .previewBack({ suppressAutoFeedback: true })
              .then((res) => {
                if (!res?.success) {
                  setMiniPreview(null);
                }
              })
              .catch(() => setMiniPreview(null));
          } else {
            setMiniPreview(null);
          }
        }
        return;
      }
      const blockMouseNav = Boolean(
        tabSwitcherOpen || inlineApproval || aiStage !== 'hidden' || contextMenu || capturePane,
      );
      if (blockMouseNav) return;
      void bindings?.onHistoryAction?.(activeTabId, dir);
    };
    const onMouseUp = (e: MouseEvent) => {
      if (e.button !== 3 && e.button !== 4) return;
      e.preventDefault();
      e.stopPropagation();
      handleMouseNav(e.button === 3 ? 'back' : 'forward');
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mouseup', onMouseUp, true);
    let unlistenShortcut: (() => void) | undefined;
    let cancelled = false;
    if (bindings?.isTauri) {
      void listenEvent<{ key: string; ctrlKey: boolean; shiftKey: boolean; altKey?: boolean }>(
        'browser:shortcut_forwarded',
        (payload) => {
          if (cancelled || !payload?.key) return;
          if (payload.key.toLowerCase() === 'x' && payload.altKey && !payload.ctrlKey) {
            void launcherApi
              .startRegionCapture(activeTabId || undefined, { suppressAutoFeedback: true })
              .catch(() => {});
            return;
          }
          if (isTauriRuntime()) {
            void getCurrentWindow().setFocus().catch(() => {});
          }
          window.focus();
          const normalizedCode =
            payload.key.length === 1 && /[a-z]/i.test(payload.key)
              ? `Key${payload.key.toUpperCase()}`
              : payload.key === 'Tab'
                ? 'Tab'
                : payload.key;
          window.dispatchEvent(
            new KeyboardEvent('keydown', {
              key: payload.key,
              code: normalizedCode,
              ctrlKey: Boolean(payload.ctrlKey),
              shiftKey: Boolean(payload.shiftKey),
              bubbles: true,
            }),
          );
        },
      ).then((fn) => {
        if (cancelled) fn();
        else unlistenShortcut = fn;
      });
    }
    return () => {
      cancelled = true;
      unlistenShortcut?.();
      window.removeEventListener('mouseup', onMouseUp, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  });
}
