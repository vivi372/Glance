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
  dockAutoHide?: boolean;
}

/**
 * `browser` 피처의 초기 세션 복원, 실시간 이벤트 구독, 뷰포트 동기화를 조율하는 비-UI 컨테이너 훅.
 */
export function useBrowserShellLifecycle({
  viewportRef,
  activeUrl,
  isOverlayOpen = false,
  dockAutoHide = true,
}: BrowserShellContainerProps): void {
  const hydrateTabs = useBrowserStore((s) => s.hydrateTabs);
  const setBookmarks = useBrowserStore((s) => s.setBookmarks);
  const setBoosts = useBrowserStore((s) => s.setBoosts);

  useBrowserEvents();
  useViewportSync({ containerRef: viewportRef, activeUrl, isOverlayOpen, dockAutoHide });

  useEffect(() => {
    if (!isTauriRuntime()) {
      return;
    }
    let cancelled = false;

    const bootstrap = async () => {
      const [tabsRes, bookmarksRes, boostsRes] = await Promise.allSettled([
        browserApi.getTabs({ suppressAutoFeedback: true }),
        browserApi.listBookmarks(50, undefined, { suppressAutoFeedback: true }),
        browserApi.listBoosts({ suppressAutoFeedback: true }),
      ]);
      if (cancelled) {
        return;
      }
      if (tabsRes.status === 'fulfilled') {
        if (tabsRes.value.tabs.length > 0) {
          hydrateTabs(tabsRes.value.tabs, tabsRes.value.groups, tabsRes.value.splitState);
          const active = tabsRes.value.tabs.find((t) => t.isActive) ?? tabsRes.value.tabs[0];
          if (active) {
            void browserApi.activateTab(active.id, { suppressAutoFeedback: true }).catch(() => {});
          }
        } else {
          try {
            const created = await browserApi.createTab(
              { url: 'about:blank', activate: true },
              { suppressAutoFeedback: true },
            );
            if (!cancelled) {
              hydrateTabs([created.tab], tabsRes.value.groups, tabsRes.value.splitState);
            }
          } catch {
            hydrateTabs(tabsRes.value.tabs, tabsRes.value.groups, tabsRes.value.splitState);
          }
        }
      }
      if (bookmarksRes.status === 'fulfilled') {
        setBookmarks(bookmarksRes.value.items);
      }
      if (boostsRes.status === 'fulfilled') {
        setBoosts(boostsRes.value.items);
      }
    };

    void bootstrap();

    return () => {
      cancelled = true;
    };
  }, [hydrateTabs, setBookmarks, setBoosts]);
}
