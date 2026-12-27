import { useEffect, useRef, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { invokeCommand } from '../../../shared/api/tauriClient';
import { isTauriRuntime } from '../../../shared/utils/runtime';
import { resolveAdaptiveHeaderColors } from '../../../shared/utils/colorContrast';

export interface AdaptiveAppHeaderProps {
  /** 현재 활성 탭의 `<meta name="theme-color">` 값 (내부 페이지에서는 무시) */
  themeColor?: string | null;
  /** 현재 다크 모드 여부 */
  darkMode: boolean;
  /** `glance://*` 내부 페이지 활성 여부 */
  isInternalPage: boolean;
  /** 항상 위에 고정 상태 (`true`일 때만 코발트 핀 노출) */
  alwaysOnTop: boolean;
  /** 코발트 핀 클릭 시 항상 위에 고정 해제 콜백 */
  onUnpinAlwaysOnTop: () => void;
}

/**
 * 메인 창(`decorations: false`) 최상단 `28px` 고정 초슬림 어댑티브 앱 헤더.
 * - 로고·제목·URL 없이 좌/중앙 전체를 창 이동 드래그 영역으로 할당한다.
 * - 우측 상단 끝까지 여백 없이 밀착된 창 제어 버튼(40×28px)과 조건부 코발트 핀(32×28px)을 제공한다.
 */
export function AdaptiveAppHeader({
  themeColor,
  darkMode,
  isInternalPage,
  alwaysOnTop,
  onUnpinAlwaysOnTop,
}: AdaptiveAppHeaderProps) {
  const [windowFocused, setWindowFocused] = useState(true);
  const [isMaximized, setIsMaximized] = useState(false);
  const closingRef = useRef(false);

  const handleInstantButtonPointer = (
    e: React.PointerEvent<HTMLButtonElement>,
    action: () => void,
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const btn = e.currentTarget;
    delete btn.dataset.pointerTriggered;
    try {
      btn.setPointerCapture(e.pointerId);
    } catch {
      // 일부 환경 미지원 시 무시
    }
    const onUp = (up: PointerEvent) => {
      btn.removeEventListener('pointerup', onUp);
      btn.removeEventListener('pointercancel', onCancel);
      const rect = btn.getBoundingClientRect();
      const inside =
        up.clientX >= rect.left &&
        up.clientX <= rect.right &&
        up.clientY >= rect.top &&
        up.clientY <= rect.bottom;
      if (inside) {
        btn.dataset.pointerTriggered = '1';
        action();
        window.setTimeout(() => {
          delete btn.dataset.pointerTriggered;
        }, 250);
      }
    };
    const onCancel = () => {
      btn.removeEventListener('pointerup', onUp);
      btn.removeEventListener('pointercancel', onCancel);
      delete btn.dataset.pointerTriggered;
    };
    btn.addEventListener('pointerup', onUp);
    btn.addEventListener('pointercancel', onCancel);
  };

  useEffect(() => {
    const onFocus = () => setWindowFocused(true);
    const onBlur = () => setWindowFocused(false);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);

    let unlistenResize: (() => void) | undefined;
    if (isTauriRuntime()) {
      const win = getCurrentWindow();
      void win.isMaximized().then(setIsMaximized).catch(() => {});
      void win
        .onResized(() => {
          void win.isMaximized().then(setIsMaximized).catch(() => {});
        })
        .then((fn) => {
          unlistenResize = fn;
        })
        .catch(() => {});
    }

    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
      unlistenResize?.();
    };
  }, []);

  const { backgroundColor, foregroundColor, pinColor } = resolveAdaptiveHeaderColors({
    themeColor,
    darkMode,
    isInternalPage,
  });

  const handleToggleMaximize = () => {
    if (!isTauriRuntime()) return;
    void getCurrentWindow().toggleMaximize().catch(() => {});
  };

  const handleMinimize = () => {
    if (!isTauriRuntime()) return;
    void getCurrentWindow().minimize().catch(() => {});
  };

  const handleClose = () => {
    if (!isTauriRuntime() || closingRef.current) return;
    closingRef.current = true;
    void invokeCommand('app_request_exit', undefined, { suppressAutoFeedback: true }).catch(() => {
      void getCurrentWindow().close().catch(() => {
        closingRef.current = false;
      });
    });
  };

  const controlOpacity = windowFocused ? 1 : 0.36;
  const headerHoverBg =
    foregroundColor === '#F6F6F4'
      ? 'rgba(255, 255, 255, 0.14)'
      : 'rgba(0, 0, 0, 0.08)';

  return (
    <header
      data-testid="adaptive-app-header"
      style={{
        height: 28,
        backgroundColor,
        color: foregroundColor,
        '--hdr-hover': headerHoverBg,
        transition: 'background-color 220ms cubic-bezier(0.22, 1, 0.36, 1), color 220ms cubic-bezier(0.22, 1, 0.36, 1)',
      } as React.CSSProperties}
      className="fixed top-0 left-0 right-0 z-50 flex items-center justify-between select-none shrink-0"
    >
      {/* 좌·중앙 전체 창 이동 드래그 영역 (4px 드래그 임계값 + 더블클릭 최대화/복원 토글) */}
      <div
        data-tauri-drag-region
        data-testid="adaptive-header-drag-region"
        onMouseDown={(e) => {
          // Tauri document 레벨 data-tauri-drag-region mousedown 가로채기 방지 (더블클릭 유지)
          e.stopPropagation();
        }}
        onPointerDown={(e) => {
          if (e.button !== 0 || e.detail >= 2 || !isTauriRuntime()) return;
          const startX = e.clientX;
          const startY = e.clientY;
          let started = false;
          const onMove = (mv: PointerEvent) => {
            if (started) return;
            if (Math.hypot(mv.clientX - startX, mv.clientY - startY) >= 4) {
              started = true;
              cleanup();
              void getCurrentWindow().startDragging().catch(() => {});
            }
          };
          const cleanup = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', cleanup);
            window.removeEventListener('pointercancel', cleanup);
          };
          window.addEventListener('pointermove', onMove);
          window.addEventListener('pointerup', cleanup, { once: true });
          window.addEventListener('pointercancel', cleanup, { once: true });
        }}
        onDoubleClick={handleToggleMaximize}
        className="flex-1 h-full"
      />

      {/* 우측 비드래그 창 제어 클러스터 (Fitts's Law: 우측 상단 끝까지 여백 없이 밀착) */}
      <div
        className="flex items-center h-full shrink-0 hover:!opacity-100"
        style={{ opacity: controlOpacity, transition: 'opacity 150ms ease-out' }}
      >
        {alwaysOnTop && (
          <button
            type="button"
            data-testid="adaptive-header-pin-btn"
            aria-label="항상 위에 고정 해제"
            title="항상 위에 고정 해제"
            onPointerDown={(e) => handleInstantButtonPointer(e, onUnpinAlwaysOnTop)}
            onClick={(e) => {
              if (e.currentTarget.dataset.pointerTriggered === '1') return;
              onUnpinAlwaysOnTop();
            }}
            style={{ width: 32, height: 28, color: pinColor, marginRight: 4 }}
            className="adaptive-hdr-btn flex items-center justify-center active:scale-[0.92] transition-all duration-150 cursor-pointer"
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 17v5" />
              <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
            </svg>
          </button>
        )}

        <button
          type="button"
          data-testid="adaptive-header-min-btn"
          aria-label="최소화"
          title="최소화"
          onPointerDown={(e) => handleInstantButtonPointer(e, handleMinimize)}
          onClick={(e) => {
            if (e.currentTarget.dataset.pointerTriggered === '1') return;
            handleMinimize();
          }}
          style={{ width: 40, height: 28 }}
          className="adaptive-hdr-btn flex items-center justify-center active:scale-[0.92] transition-all duration-150 cursor-pointer"
        >
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5">
            <line x1="1" y1="5" x2="9" y2="5" />
          </svg>
        </button>

        <button
          type="button"
          data-testid="adaptive-header-max-btn"
          aria-label={isMaximized ? '이전 크기로 복원' : '최대화'}
          title={isMaximized ? '이전 크기로 복원' : '최대화'}
          onPointerDown={(e) => handleInstantButtonPointer(e, handleToggleMaximize)}
          onClick={(e) => {
            if (e.currentTarget.dataset.pointerTriggered === '1') return;
            handleToggleMaximize();
          }}
          style={{ width: 40, height: 28 }}
          className="adaptive-hdr-btn flex items-center justify-center active:scale-[0.92] transition-all duration-150 cursor-pointer"
        >
          {isMaximized ? (
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5">
              <rect x="2.5" y="1" width="6.5" height="6.5" />
              <path d="M1 3.5V9H6.5" />
            </svg>
          ) : (
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5">
              <rect x="1.25" y="1.25" width="7.5" height="7.5" />
            </svg>
          )}
        </button>

        <button
          type="button"
          data-testid="adaptive-header-close-btn"
          aria-label="닫기"
          title="닫기"
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => handleInstantButtonPointer(e, handleClose)}
          onClick={(e) => {
            if (e.currentTarget.dataset.pointerTriggered === '1') return;
            handleClose();
          }}
          style={{ width: 40, height: 28 }}
          className="adaptive-hdr-close-btn flex items-center justify-center active:scale-[0.92] transition-all duration-150 cursor-pointer"
        >
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
            <line x1="1.5" y1="1.5" x2="8.5" y2="8.5" />
            <line x1="8.5" y1="1.5" x2="1.5" y2="8.5" />
          </svg>
        </button>
      </div>
    </header>
  );
}
