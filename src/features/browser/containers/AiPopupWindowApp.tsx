import { useEffect, useState } from 'react';
import { Maximize2, Sparkles, X } from 'lucide-react';
import { listenEvent } from '@shared/api/tauriClient';
import type { AiPopupChangedPayload, AiStatusChangedPayload } from '@shared/types/ipc';
import { browserApi } from '../api/browserApi';
import { getThemeVars } from '../../../shared/constants/designTokens';

function formatDomain(url: string): string {
  if (!url || url === 'about:blank') return '대기 중';
  try {
    return new URL(url).hostname || url;
  } catch {
    return url;
  }
}

/**
 * 독립 플로팅 AI PiP 창(`ai_popup`, 460×600px) 셸 컨테이너.
 * 상단 `36px` 드래그 헤더와 좌·우·하단 `3px` 글로우 프레임 여백을 제공하며,
 * 내부 `(3, 36, 454, 561)` 영역에 네이티브 `ai-popup-*` 자식 WebView2가 배치됩니다.
 */
export function AiPopupWindowApp() {
  const [darkMode, setDarkMode] = useState(false);
  const [popupWebviewId, setPopupWebviewId] = useState<string | null>(null);
  const [url, setUrl] = useState<string>('about:blank');
  const [title, setTitle] = useState<string>('AI 팝업');
  const [isOperating, setIsOperating] = useState<boolean>(false);

  useEffect(() => {
    document.title = 'Glance AI Popup';
    let disposed = false;

    void browserApi
      .getAiPopupState({ suppressAutoFeedback: true })
      .then((sess) => {
        if (disposed || !sess) return;
        setPopupWebviewId(sess.popupWebviewId);
        setUrl(sess.url);
        setTitle(sess.title);
      })
      .catch(() => {});

    let unlistenPopup: (() => void) | undefined;
    let unlistenStatus: (() => void) | undefined;
    let unlistenTheme: (() => void) | undefined;

    void listenEvent<AiPopupChangedPayload>('browser:ai_popup_changed', (p) => {
      if (disposed) return;
      if (!p.open) {
        setPopupWebviewId(null);
        setIsOperating(false);
        return;
      }
      if (p.popupWebviewId) setPopupWebviewId(p.popupWebviewId);
      if (p.url) setUrl(p.url);
      if (p.title) setTitle(p.title);
    }).then((fn) => {
      if (disposed) fn();
      else unlistenPopup = fn;
    });

    void listenEvent<AiStatusChangedPayload>('ai:status_changed', (p) => {
      if (disposed) return;
      if (!p.tabId?.startsWith('ai-popup-')) return;
      const active = p.overlayState === 'Collecting' || p.overlayState === 'StatusBar';
      setIsOperating(active);
    }).then((fn) => {
      if (disposed) fn();
      else unlistenStatus = fn;
    });

    void listenEvent<{ resolvedTheme?: string }>('settings:resolved_theme_changed', (p) => {
      if (!disposed && p?.resolvedTheme) {
        setDarkMode(p.resolvedTheme === 'dark');
      }
    }).then((fn) => {
      if (disposed) fn();
      else unlistenTheme = fn;
    });

    return () => {
      disposed = true;
      unlistenPopup?.();
      unlistenStatus?.();
      unlistenTheme?.();
    };
  }, []);

  const themeVars = getThemeVars(darkMode);
  const displayDomain = formatDomain(url);
  const displayTitle = title && title !== url ? title : displayDomain;

  return (
    <div
      data-theme={darkMode ? 'dark' : 'light'}
      data-testid="ai-popup-window"
      data-operating={isOperating ? 'true' : 'false'}
      data-webview-id={popupWebviewId ?? ''}
      style={themeVars}
      className={`w-[460px] h-[600px] flex flex-col bg-[var(--bg-frame)] text-[var(--text-primary)] select-none overflow-hidden rounded-[14px] ${
        isOperating
          ? 'glance-ai-popup-glow'
          : 'ring-1 ring-inset ring-[var(--ring-subtle)]'
      } ${darkMode ? 'dark' : ''}`}
    >
      <header
        data-tauri-drag-region
        className="h-[36px] px-3 flex items-center justify-between gap-2 shrink-0 bg-[var(--bg-sidebar)] border-b border-[var(--ring-subtle)] cursor-grab active:cursor-grabbing"
      >
        <div
          data-tauri-drag-region
          className="flex items-center gap-2 min-w-0 flex-1 pointer-events-none"
        >
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              isOperating ? 'bg-[#38BDF8] animate-pulse' : 'bg-[#64748B]'
            }`}
          />
          <Sparkles className="w-3.5 h-3.5 text-[#3B82F6] shrink-0" strokeWidth={1.75} />
          <span className="text-[12px] font-semibold truncate">{displayTitle}</span>
          {displayDomain !== displayTitle && (
            <span className="text-[10.5px] font-mono text-[var(--text-muted)] truncate">
              {displayDomain}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            data-testid="ai-popup-promote-btn"
            onClick={() => void browserApi.promoteAiPopup()}
            className="h-6 px-2 rounded-md bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[11px] font-medium inline-flex items-center gap-1 hover:opacity-90 active:scale-[0.96] transition-transform cursor-pointer"
          >
            <Maximize2 className="w-3 h-3" strokeWidth={1.6} />
            <span>새 탭으로 열기</span>
          </button>
          <button
            type="button"
            data-testid="ai-popup-close-btn"
            title="닫기"
            onClick={() => void browserApi.closeAiPopup()}
            className="w-6 h-6 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" strokeWidth={1.6} />
          </button>
        </div>
      </header>

      {/* 좌·우·하단 3px 글로우 테두리 여백 안쪽(454×561)에 자식 WebView2 배치 */}
      <div className="flex-1 px-[3px] pb-[3px] pointer-events-none">
        <div className="w-full h-full rounded-b-[11px] bg-transparent" />
      </div>
    </div>
  );
}
