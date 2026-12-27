import { useEffect, useRef, type RefObject } from 'react';
import { isTauriRuntime } from '../../../shared/utils/runtime';
import { browserApi } from '../api/browserApi';
import { isInternalGlanceUrl } from '../helpers/splitLayout';
import { useBrowserStore } from '../store/browserStore';

export interface WebviewVisibilityInput {
  activeUrl?: string;
  splitTabUrl?: string;
  isInternalModalOpen: boolean;
  hasReaderOpen: boolean;
  hasMiniPreviewOpen: boolean;
  hasFeedbackModal: boolean;
  hasTabError: boolean;
  isOverlayOpen: boolean;
}

/**
 * 가시성 판별 단위 테스트 호환용 순수 판별 헬퍼 (실제 WebView2 가시성 제어는 Rust `BrowserService`가 단독 소유).
 */
export function computeShouldShowWebview(input: WebviewVisibilityInput): boolean {
  const hasVisibleWebPane =
    !isInternalGlanceUrl(input.activeUrl) ||
    (Boolean(input.splitTabUrl) && !isInternalGlanceUrl(input.splitTabUrl));
  return (
    hasVisibleWebPane &&
    !input.isInternalModalOpen &&
    !input.hasReaderOpen &&
    !input.hasMiniPreviewOpen &&
    !input.hasFeedbackModal &&
    !input.hasTabError &&
    !input.isOverlayOpen
  );
}

export interface UseViewportSyncOptions {
  containerRef: RefObject<HTMLElement | null>;
  activeUrl?: string;
  isOverlayOpen?: boolean;
  dockAutoHide?: boolean;
}

/**
 * Framed Canvas 컨테이너의 DOM 사각형을 `ResizeObserver` + `rAF`로 측정해
 * 백엔드 `browser_set_viewport_bounds`에 동기화한다.
 * 자식 WebView2 `show/hide` 제어는 Rust `BrowserService`가 단일 상태로 전담한다.
 */
export function useViewportSync({
  containerRef,
  dockAutoHide = true,
}: UseViewportSyncOptions): void {
  const setViewportBounds = useBrowserStore((s) => s.setViewportBounds);
  const rafIdRef = useRef<number | null>(null);
  const lastBoundsRef = useRef<{ x: number; y: number; width: number; height: number } | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) {
      return;
    }

    const syncBounds = () => {
      const rect = el.getBoundingClientRect();
      const bounds = {
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        width: Math.max(0, Math.round(rect.width)),
        height: Math.max(0, Math.round(rect.height)),
      };
      const prev = lastBoundsRef.current;
      if (
        prev &&
        prev.x === bounds.x &&
        prev.y === bounds.y &&
        prev.width === bounds.width &&
        prev.height === bounds.height
      ) {
        return;
      }
      lastBoundsRef.current = bounds;
      setViewportBounds(bounds);

      if (isTauriRuntime() && bounds.width > 0 && bounds.height > 0) {
        void browserApi
          .setViewportBounds(bounds, { suppressAutoFeedback: true })
          .catch(() => {});
      }
    };

    const scheduleSync = () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
      }
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null;
        syncBounds();
      });
    };

    syncBounds();

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(scheduleSync);
      observer.observe(el);
    }

    window.addEventListener('resize', scheduleSync);
    return () => {
      window.removeEventListener('resize', scheduleSync);
      observer?.disconnect();
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [containerRef, dockAutoHide, setViewportBounds]);
}
