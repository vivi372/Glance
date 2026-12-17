import { useEffect } from 'react';

export interface BrowserShortcutHandlers {
  onNewTab?: () => void;
  onCloseTab?: () => void;
  onReopenClosedTab?: () => void;
  onCycleTabs?: (reverse: boolean) => void;
  onReload?: () => void;
  onHistoryBack?: () => void;
  onHistoryForward?: () => void;
  onFocusAddressBar?: () => void;
  onOpenDownloads?: () => void;
  onToggleFind?: () => void;
  onPrint?: () => void;
  onSavePage?: () => void;
  onToggleSplitView?: () => void;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onZoomReset?: () => void;
  onEscape?: () => void;
}

/**
 * 브라우저 전역 단축키(`Ctrl+T`, `Ctrl+W`, `Ctrl+Shift+T`, `Ctrl+Tab`, `Ctrl+L`, `Ctrl+J`, `Ctrl+F`, `Ctrl+P`, `Ctrl+S`, `Ctrl+\`, `Alt+Left/Right`, `Esc` 등)를 바인딩한다.
 */
export function useBrowserShortcuts(handlers: BrowserShortcutHandlers, enabled = true): void {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();

      if (event.key === 'Escape') {
        handlers.onEscape?.();
        return;
      }
      if (mod && event.key === 'Tab') {
        event.preventDefault();
        handlers.onCycleTabs?.(event.shiftKey);
        return;
      }
      if (mod && event.shiftKey && key === 't') {
        event.preventDefault();
        handlers.onReopenClosedTab?.();
        return;
      }
      if (mod && key === 't') {
        event.preventDefault();
        handlers.onNewTab?.();
        return;
      }
      if (mod && key === 'w') {
        event.preventDefault();
        handlers.onCloseTab?.();
        return;
      }
      if (mod && key === 'l') {
        event.preventDefault();
        handlers.onFocusAddressBar?.();
        return;
      }
      if (mod && key === 'j') {
        event.preventDefault();
        handlers.onOpenDownloads?.();
        return;
      }
      if (mod && key === 'f') {
        event.preventDefault();
        handlers.onToggleFind?.();
        return;
      }
      if (mod && key === 'p') {
        event.preventDefault();
        handlers.onPrint?.();
        return;
      }
      if (mod && key === 's') {
        event.preventDefault();
        handlers.onSavePage?.();
        return;
      }
      if (mod && event.key === '\\') {
        event.preventDefault();
        handlers.onToggleSplitView?.();
        return;
      }
      if (mod && (event.key === '=' || event.key === '+')) {
        event.preventDefault();
        handlers.onZoomIn?.();
        return;
      }
      if (mod && event.key === '-') {
        event.preventDefault();
        handlers.onZoomOut?.();
        return;
      }
      if (mod && key === '0') {
        event.preventDefault();
        handlers.onZoomReset?.();
        return;
      }
      if (event.key === 'F5' || (mod && key === 'r')) {
        event.preventDefault();
        handlers.onReload?.();
        return;
      }
      if (event.altKey && event.key === 'ArrowLeft') {
        event.preventDefault();
        handlers.onHistoryBack?.();
        return;
      }
      if (event.altKey && event.key === 'ArrowRight') {
        event.preventDefault();
        handlers.onHistoryForward?.();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled, handlers]);
}
