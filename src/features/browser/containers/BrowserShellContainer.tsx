import { useEffect, type RefObject } from 'react';
import { isTauriRuntime } from '../../../shared/utils/runtime';
import { browserApi } from '../api/browserApi';
import { useBrowserEvents } from '../hooks/useBrowserEvents';
import { useViewportSync } from '../hooks/useViewportSync';
import { useBrowserStore } from '../store/browserStore';

export interface BrowserShellContainerProps {
  viewportRef: RefObject<HTMLElement | null>;
  activeUrl?: string;
  isOverlayOpen?: boolean;
}

/**
 * `browser` 피처의 초기 세션 복원, 실시간 이벤트 구독, 뷰포트 동기화를 조율하는 비-UI 컨테이너 훅/컴포넌트.
 */
export function useBrowserShellLifecycle({
  viewportRef,
  activeUrl,
  isOverlayOpen = false,
}: BrowserShellContainerProps): void {
  const hydrateTabs = useBrowserStore((s) => s.hydrateTabs);
  const setBookmarks = useBrowserStore((s) => s.setBookmarks);
  const setBoosts = useBrowserStore((s) => s.setBoosts);

  useBrowserEvents();
  useViewportSync({ containerRef: viewportRef, activeUrl, isOverlayOpen });

  useEffect(() => {
    if (!isTauriRuntime()) {
      return;
    }
    let cancelled = false;

    const bootstrap = async () => {
      try {
        const [tabsRes, bookmarksRes, boostsRes] = await Promise.all([
          browserApi.getTabs({ suppressAutoFeedback: true }),
          browserApi.listBookmarks({ suppressAutoFeedback: true }),
          browserApi.listBoosts({ suppressAutoFeedback: true }),
        ]);
        if (cancelled) {
          return;
        }
        hydrateTabs(tabsRes.tabs, tabsRes.groups, tabsRes.splitState);
        setBookmarks(bookmarksRes.items);
        setBoosts(boostsRes.items);
      } catch {
        // 초기 부트스트랩 실패는 개별 IPC 재시도로 복구 가능하므로 무시
      }
    };

    void bootstrap();

    return () => {
      cancelled = true;
    };
  }, [hydrateTabs, setBookmarks, setBoosts]);
}
