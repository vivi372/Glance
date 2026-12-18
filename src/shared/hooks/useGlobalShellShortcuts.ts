import { useEffect } from 'react';
import { emitTo } from '@tauri-apps/api/event';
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
        if (tabSwitcherOpen) {
          return;
        } else if (miniPreview) {
          void bindings?.onClosePreview?.();
          setMiniPreview(null);
        } else if (findBarOpen) {
          setFindBarOpen(false);
        } else if (inlineApproval) handleAbortAi('AI 작업을 중단했습니다.');
        else if (mentionMenuOpen) setMentionMenuOpen(false);
        else if (bindings?.isTauri && bindings?.aiOverlay && bindings.aiOverlay.overlayState !== 'Idle') {
          bindings.aiOverlay.onSetOverlayState('Idle');
        } else if (aiStage === 'command' || aiStage === 'interview' || aiStage === 'plan') {
          setAiStage('closed');
          if (bindings?.isTauri && bindings?.aiOverlay) {
            bindings.aiOverlay.onSetOverlayState('Idle');
          }
        } else if (readerTabId) {
          void bindings?.onCloseReader?.();
          setReaderTabId(null);
        } else if (capturePane) {
          setCapturePane(null);
          setCaptureRect(null);
        } else if (contextMenu) setContextMenu(null);
        else if (dockExpanded) setDockExpanded(false);
        else if (dockMoreOpen) setDockMoreOpen(false);
        else if (activeTab.type === 'settings' || activeTab.type === 'downloads') {
          handleCloseTab(activeTabId);
        } else if (aiStage === 'status') {
          handleAbortAi('AI 작업을 중단했습니다.');
        }
        return;
      }

      if (e.ctrlKey || e.metaKey) {
        const key = e.key.toLowerCase();
        if (key === 'k') {
          e.preventDefault();
          if (bindings?.isTauri && bindings?.aiOverlay) {
            const nextState =
              bindings.aiOverlay.overlayState === 'Idle' ? 'Launcher' : 'Idle';
            bindings.aiOverlay.onSetOverlayState(nextState);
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
        } else if (e.key === '\\') {
          e.preventDefault();
          handleToggleSplitMode();
        } else if (e.key === '=' || e.key === '+') {
          e.preventDefault();
          const currentZoom = bindings?.zoomByTab?.[activeTabId] ?? 1.0;
          void bindings?.onSetZoom?.(activeTabId, Math.min(3, currentZoom + 0.1));
        } else if (e.key === '-') {
          e.preventDefault();
          const currentZoom = bindings?.zoomByTab?.[activeTabId] ?? 1.0;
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
      }
    };
    window.addEventListener('keydown', onKeyDown);
    let unlistenShortcut: (() => void) | undefined;
    let cancelled = false;
    if (bindings?.isTauri) {
      void listenEvent<{ key: string; ctrlKey: boolean; shiftKey: boolean }>(
        'browser:shortcut_forwarded',
        (payload) => {
          if (cancelled || !payload?.key) return;
          window.focus();
          window.dispatchEvent(
            new KeyboardEvent('keydown', {
              key: payload.key,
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
      window.removeEventListener('keydown', onKeyDown);
    };
  });
}
