import { useEffect } from 'react';
import { useFeedbackStore } from '../../../shared/api/feedbackStore';
import { listenEvent } from '../../../shared/api/tauriClient';
import type {
  BrowserContextMenuActionPayload,
  BrowserFindResultPayload,
  BrowserNavigationUpdatedPayload,
  BrowserTabStateChangedPayload,
  BrowserWebviewCrashedPayload,
} from '../../../shared/types/ipc';
import { browserApi } from '../api/browserApi';
import { useBrowserStore } from '../store/browserStore';

/**
 * `browser:*` 실시간 Tauri 이벤트를 구독해 Zustand 스토어와 피드백 상태를 갱신한다.
 */
export function useBrowserEvents(): void {
  const applyTabStateChanged = useBrowserStore((s) => s.applyTabStateChanged);
  const applyNavigationUpdated = useBrowserStore((s) => s.applyNavigationUpdated);
  const setFindResult = useBrowserStore((s) => s.setFindResult);
  const setMiniPreview = useBrowserStore((s) => s.setMiniPreview);
  const setReaderView = useBrowserStore((s) => s.setReaderView);
  const showToast = useFeedbackStore((s) => s.showToast);

  useEffect(() => {
    let disposed = false;
    const unlisteners: Array<() => void> = [];

    const register = async () => {
      const u1 = await listenEvent<BrowserTabStateChangedPayload>(
        'browser:tab_state_changed',
        (payload) => applyTabStateChanged(payload),
      );
      const u2 = await listenEvent<BrowserNavigationUpdatedPayload>(
        'browser:navigation_updated',
        (payload) => applyNavigationUpdated(payload),
      );
      const u3 = await listenEvent<BrowserFindResultPayload>(
        'browser:find_result',
        (payload) => setFindResult(payload),
      );
      const u4 = await listenEvent<BrowserWebviewCrashedPayload>(
        'browser:webview_crashed',
        (payload) => {
          showToast({
            code: 'BROWSER_TOAST_WEBVIEW_CRASHED',
            message: `탭 렌더러가 예기치 않게 종료되었습니다 (${payload.reason}).`,
          });
        },
      );
      const u5 = await listenEvent<BrowserContextMenuActionPayload>(
        'browser:context_menu_action',
        (payload) => {
          if (payload.action === 'preview' && payload.linkUrl) {
            void browserApi
              .openPreview(payload.linkUrl)
              .then((res) => setMiniPreview({ previewId: res.previewId, url: res.url }))
              .catch(() => {});
          } else if (payload.action === 'reader_mode') {
            void browserApi
              .getReaderContent(payload.tabId)
              .then((res) => setReaderView(payload.tabId, res.content))
              .catch(() => {});
          }
        },
      );

      if (disposed) {
        u1();
        u2();
        u3();
        u4();
        u5();
        return;
      }
      unlisteners.push(u1, u2, u3, u4, u5);
    };

    void register();

    return () => {
      disposed = true;
      for (const unlisten of unlisteners) {
        unlisten();
      }
    };
  }, [applyNavigationUpdated, applyTabStateChanged, setFindResult, setMiniPreview, setReaderView, showToast]);
}
