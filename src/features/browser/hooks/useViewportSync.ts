import { useEffect, useRef, type RefObject } from 'react';
import { useFeedbackStore } from '../../../shared/api/feedbackStore';
import { isTauriRuntime } from '../../../shared/utils/runtime';
import { browserApi } from '../api/browserApi';
import { isInternalGlanceUrl } from '../helpers/splitLayout';
import { useBrowserStore } from '../store/browserStore';

export interface WebviewVisibilityInput {
  activeUrl?: string;
  isInternalModalOpen: boolean;
  hasReaderOpen: boolean;
  hasMiniPreviewOpen: boolean;
  hasFeedbackModal: boolean;
  hasTabError: boolean;
  isOverlayOpen: boolean;
}

/**
 * 내부 페이지·모달·리더 모드·미니 프리뷰·로딩 오류·오버레이 중 하나라도 활성이면
 * 자식 WebView2를 숨겨야(`false`) 하므로 모든 가시성 조건을 통합 판별한다.
 */
export function computeShouldShowWebview(input: WebviewVisibilityInput): boolean {
  return (
    !isInternalGlanceUrl(input.activeUrl) &&
    !input.isInternalModalOpen &&
    !input.hasReaderOpen &&
    !input.hasMiniPreviewOpen &&
    !input.hasFeedbackModal &&
    !input.hasTabError &&
    !input.isOverlayOpen
  );
}

export const DOCK_RESERVED_HEIGHT = 64;

export interface UseViewportSyncOptions {
  containerRef: RefObject<HTMLElement | null>;
  activeUrl?: string;
  isOverlayOpen?: boolean;
  dockAutoHide?: boolean;
}

/**
 * Framed Canvas 컨테이너의 DOM 사각형을 `ResizeObserver` + `rAF`로 측정해
 * 백엔드 `browser_set_viewport_bounds`에 동기화하고, 내부 페이지·모달·리더 모드·미니 프리뷰·오류·오버레이 상태에 따라
 * 자식 WebView2 가시성(`browser_set_webview_visibility`)을 제어한다.
 */
export function useViewportSync({
  containerRef,
  activeUrl,
  isOverlayOpen = false,
  dockAutoHide = true,
}: UseViewportSyncOptions): void {
  const isInternalModalOpen = useBrowserStore((s) => s.isInternalModalOpen);
  const hasReaderOpen = useBrowserStore((s) => Boolean(s.readerContent));
  const hasMiniPreviewOpen = useBrowserStore((s) => Boolean(s.miniPreview));
  const hasTabError = useBrowserStore((s) =>
    Boolean(s.activeTabId && s.errorByTab[s.activeTabId]),
  );
  const hasFeedbackModal = useFeedbackStore((s) => Boolean(s.modalError));
  const setViewportBounds = useBrowserStore((s) => s.setViewportBounds);
  const rafIdRef = useRef<number | null>(null);
  const lastVisibleRef = useRef<boolean | null>(null);
  const lastBoundsRef = useRef<{ x: number; y: number; width: number; height: number } | null>(null);

  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') {
      return;
    }

    let observer: ResizeObserver | null = null;
    let attachTimer: number | null = null;
    let disposed = false;

    const syncBounds = () => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      // Framed Canvas 컨테이너 자체가 dockAutoHide 여부에 따라 하단 패딩(pb-[68px]/pb-2)을 가지므로 rect를 그대로 사용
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
        void browserApi.setViewportBounds(bounds, { suppressAutoFeedback: true }).catch(() => {});
      }
    };

    const scheduleSyncBounds = () => {
      if (rafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafIdRef.current);
      }
      if (typeof requestAnimationFrame === 'function') {
        rafIdRef.current = requestAnimationFrame(() => {
          rafIdRef.current = null;
          syncBounds();
        });
      } else {
        syncBounds();
      }
    };

    const tryAttach = () => {
      if (disposed) return;
      const el = containerRef.current;
      if (!el) {
        if (typeof requestAnimationFrame === 'function') {
          attachTimer = requestAnimationFrame(tryAttach);
        }
        return;
      }
      syncBounds();
      observer = new ResizeObserver(scheduleSyncBounds);
      observer.observe(el);
    };

    tryAttach();
    window.addEventListener('resize', scheduleSyncBounds);

    return () => {
      disposed = true;
      lastBoundsRef.current = null;
      window.removeEventListener('resize', scheduleSyncBounds);
      observer?.disconnect();
      if (attachTimer !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(attachTimer);
      }
      if (rafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [containerRef, dockAutoHide, setViewportBounds]);

  useEffect(() => {
    const shouldShowWebview = computeShouldShowWebview({
      activeUrl,
      isInternalModalOpen,
      hasReaderOpen,
      hasMiniPreviewOpen,
      hasFeedbackModal,
      hasTabError,
      isOverlayOpen,
    });

    if (lastVisibleRef.current === shouldShowWebview) {
      return;
    }
    lastVisibleRef.current = shouldShowWebview;

    if (isTauriRuntime()) {
      void browserApi
        .setWebviewVisibility(shouldShowWebview, { suppressAutoFeedback: true })
        .catch(() => {});
    }
  }, [
    activeUrl,
    hasFeedbackModal,
    hasMiniPreviewOpen,
    hasReaderOpen,
    hasTabError,
    isInternalModalOpen,
    isOverlayOpen,
  ]);
}
