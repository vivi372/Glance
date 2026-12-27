import { useEffect } from 'react';
import { emitTo, listen } from '@tauri-apps/api/event';
import { useFeedbackStore } from '../../../shared/api/feedbackStore';
import { listenEvent } from '../../../shared/api/tauriClient';
import { isTauriRuntime } from '../../../shared/utils/runtime';
import type {
  BrowserContextMenuActionPayload,
  BrowserFindResultPayload,
  BrowserNavigationUpdatedPayload,
  BrowserStateSnapshotPayload,
  BrowserTabStateChangedPayload,
  BrowserWebviewCrashedPayload,
} from '../../../shared/types/ipc';
import { browserApi } from '../api/browserApi';
import { useBrowserStore, type ThumbnailUpdatedPayload } from '../store/browserStore';

let curtainSeqCounter = 0;

/**
 * `browser:context_menu_action` 액션을 해당 IPC·스토어 동작으로 라우팅한다.
 * Tauri 실창에서 파생 탭(`new_tab`) 생성 시 `fx_overlay` 커튼 슬라이드(200ms 진입 -> 전환 -> 120ms 페이드아웃 / 600ms 타임아웃)를 거친다.
 */
export async function dispatchContextMenuAction(
  payload: BrowserContextMenuActionPayload,
): Promise<void> {
  const store = useBrowserStore.getState();

  switch (payload.action) {
    case 'new_tab': {
      const performCreate = async (curtainSeq?: number) => {
        let revealed = false;
        let unlistenReveal: (() => void) | undefined;
        let revealTimer: ReturnType<typeof setTimeout> | undefined;
        let targetTabId: string | null = null;
        const sendReveal = () => {
          if (revealed) return;
          revealed = true;
          if (revealTimer) clearTimeout(revealTimer);
          unlistenReveal?.();
          // 최신 시퀀스일 때만 reveal 전송 (연타·전환으로 교체된 이전 시퀀스 차단)
          if (curtainSeq && curtainSeq === curtainSeqCounter) {
            void emitTo('fx_overlay', 'browser:fx_state', {
              curtainAction: 'reveal',
              curtainSeq,
            }).catch(() => {});
          }
        };

        if (curtainSeq && isTauriRuntime()) {
          try {
            // createTab 완료 전에 리스너를 먼저 등록해 빠른 탭 준비 이벤트 유실 방지
            unlistenReveal = await listen<{ tabId: string }>(
              'browser:tab_ready_to_reveal',
              (ev) => {
                if (targetTabId && ev.payload?.tabId === targetTabId) {
                  sendReveal();
                }
              },
            );
            revealTimer = setTimeout(sendReveal, 1400);
          } catch {
            // 리스너 등록 실패 시 createTab 이후 안전 해제
          }
        }

        const fallbackTopUrl =
          store.tabs.find((t) => t.id === (payload.tabId || store.activeTabId))?.url || undefined;
        const res = await browserApi.createTab({
          url: payload.linkUrl || fallbackTopUrl,
          activate: true,
          openerTabId: payload.tabId,
          deferReveal: Boolean(curtainSeq),
        });
        targetTabId = res.tab.id;

        if (curtainSeq && isTauriRuntime() && !unlistenReveal) {
          sendReveal();
        }
      };

      if (isTauriRuntime()) {
        const seq = ++curtainSeqCounter;
        const isDarkTheme = document.documentElement.getAttribute('data-theme') === 'dark';
        // 직전 활성 탭 스냅샷 50ms 타임아웃 조회 (초과/실패 시 null -> 세라믹/스모크 셔터 즉시 폴백)
        const sourceTabId = payload.tabId || store.activeTabId;
        let snapshotUrl: string | null = null;
        if (sourceTabId) {
          const cached = store.thumbnailDataByTab[sourceTabId];
          if (cached) {
            snapshotUrl = cached.startsWith('data:') ? cached : `data:image/jpeg;base64,${cached}`;
          } else {
            try {
              const raw = await Promise.race<string | null>([
                browserApi
                  .getTabThumbnails({ suppressAutoFeedback: true })
                  .then((r) => r.thumbnails?.[sourceTabId] ?? null)
                  .catch(() => null),
                new Promise<null>((resolve) => setTimeout(() => resolve(null), 50)),
              ]);
              if (raw) {
                snapshotUrl = raw.startsWith('data:') ? raw : `data:image/jpeg;base64,${raw}`;
              }
            } catch {
              snapshotUrl = null;
            }
          }
        }
        await browserApi
          .syncFxOverlay(true, 'full', { suppressAutoFeedback: true })
          .catch(() => {});
        let settled = false;
        let unlisten: (() => void) | undefined;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const finish = async () => {
          if (settled) return;
          settled = true;
          if (timer) clearTimeout(timer);
          unlisten?.();
          await performCreate(seq);
        };
        try {
          unlisten = await listen<{ seq: number }>('browser:curtain_covered', (ev) => {
            if (ev.payload?.seq === seq) {
              void finish();
            }
          });
          await emitTo('fx_overlay', 'browser:fx_state', {
            darkMode: isDarkTheme,
            curtainAction: 'start',
            curtainSeq: seq,
            curtainSnapshotUrl: snapshotUrl,
          });
          timer = setTimeout(() => {
            void finish();
          }, 300);
          return;
        } catch {
          unlisten?.();
          if (timer) clearTimeout(timer);
        }
      }
      await performCreate();
      return;
    }
    case 'preview': {
      if (!payload.linkUrl) return;
      const res = await browserApi.openPreview(payload.linkUrl);
      store.setMiniPreview({
        previewId: res.previewId,
        url: res.url,
        originX: payload.originX,
        originY: payload.originY,
      });
      return;
    }
    case 'history_back': {
      await browserApi.historyAction(payload.tabId, 'back');
      return;
    }
    case 'history_forward': {
      await browserApi.historyAction(payload.tabId, 'forward');
      return;
    }
    case 'reload': {
      await browserApi.historyAction(payload.tabId, 'reload');
      return;
    }
    case 'split_view': {
      // 화면 분할(2-Pane) 임시 비활성화: 단일 풀사이즈 격리
      if (store.splitState.enabled) {
        const res = await browserApi.setSplitView({ enabled: false });
        store.setSplitState(res.splitState);
      }
      return;
    }
    case 'close_tab': {
      await browserApi.closeTab(payload.tabId);
      return;
    }
    case 'print': {
      await browserApi.printPage(payload.tabId);
      return;
    }
    case 'save_page': {
      await browserApi.savePage(payload.tabId, 'page', payload.linkUrl);
      return;
    }
    case 'save_image': {
      await browserApi.savePage(payload.tabId, 'image', payload.imageUrl);
      return;
    }
    case 'open_external': {
      const targetUrl = payload.linkUrl ?? store.tabs.find((t) => t.id === payload.tabId)?.url;
      if (targetUrl) {
        await browserApi.openExternal(targetUrl);
      }
      return;
    }
    case 'open_settings': {
      // 어느 표면에서든 설정은 현재 탭을 덮어쓰지 않고 항상 새 탭(glance://settings)으로 오픈
      await browserApi.createTab({ url: 'glance://settings', activate: true });
      return;
    }
    case 'translate': {
      const targetTabId = payload.tabId || store.activeTabId;
      if (!targetTabId) return;
      const res = await browserApi.toggleTranslate(targetTabId);
      useBrowserStore.getState().applyNavigationUpdated({
        tabId: targetTabId,
        url: res.resolvedUrl,
        title: '',
        isLoading: false,
        canGoBack: Boolean(store.canGoBackByTab[targetTabId]),
        canGoForward: Boolean(store.canGoForwardByTab[targetTabId]),
        isTranslated: res.isTranslated,
      });
      return;
    }
    case 'copy_link': {
      const urlToCopy = payload.linkUrl ?? store.tabs.find((t) => t.id === payload.tabId)?.url;
      if (urlToCopy && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(urlToCopy);
      }
    }
  }
}

/**
 * `browser:*` 실시간 Tauri 이벤트를 구독해 Zustand 스토어와 피드백 상태를 갱신한다.
 */
export function useBrowserEvents(): void {
  const applyTabStateChanged = useBrowserStore((s) => s.applyTabStateChanged);
  const applyNavigationUpdated = useBrowserStore((s) => s.applyNavigationUpdated);
  const applyThumbnailUpdated = useBrowserStore((s) => s.applyThumbnailUpdated);
  const setFindResult = useBrowserStore((s) => s.setFindResult);
  const showModal = useFeedbackStore((s) => s.showModal);

  useEffect(() => {
    let disposed = false;
    const unlisteners: Array<() => void> = [];

    const register = async () => {
      const u1 = await listenEvent<BrowserTabStateChangedPayload>(
        'browser:tab_state_changed',
        (payload) => {
          applyTabStateChanged(payload);
        },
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
        () => {
          showModal({
            code: 'BROWSER_MODAL_WEBVIEW_CRASH',
            message: '웹 페이지가 예기치 않게 종료되었습니다. 탭을 새로고침하거나 다시 열어 주세요.',
          });
        },
      );
      const u5 = await listenEvent<BrowserContextMenuActionPayload>(
        'browser:context_menu_action',
        (payload) => {
          void dispatchContextMenuAction(payload).catch(() => {});
        },
      );

      const u6 = await listenEvent<ThumbnailUpdatedPayload>(
        'browser:thumbnail_updated',
        (payload) => applyThumbnailUpdated(payload),
      );
      const u7 = await listenEvent<{ tabId: string; themeColor: string }>(
        'browser:theme_color_changed',
        (payload) => {
          if (payload?.tabId) {
            useBrowserStore.getState().setThemeColorForTab(payload.tabId, payload.themeColor ?? '');
          }
        },
      );
      const u8 = await listenEvent<{ previewId?: string | null; url?: string | null }>(
        'browser:preview_changed',
        (payload) => {
          if (payload?.previewId && payload?.url) {
            useBrowserStore.getState().setMiniPreview({
              previewId: payload.previewId,
              url: payload.url,
            });
          } else {
            useBrowserStore.getState().setMiniPreview(null);
          }
        },
      );
      const u9 = await listenEvent<{ readerTabId?: string | null }>(
        'browser:reader_state_changed',
        (payload) => {
          const nextId = payload?.readerTabId ?? null;
          const st = useBrowserStore.getState();
          if (!nextId) {
            if (st.readerTabId !== null) {
              st.setReaderView(null, null);
            }
            return;
          }
          if (st.readerTabId === nextId) return;
          st.setReaderView(nextId, null);
          void browserApi
            .getReaderContent(nextId)
            .then((content) => {
              if (useBrowserStore.getState().readerTabId === nextId) {
                useBrowserStore.getState().setReaderView(nextId, content);
              }
            })
            .catch(() => {
              useBrowserStore.getState().setReaderView(null, null);
            });
        },
      );
      const u10 = await listenEvent('browser:bookmarks_changed', () => {
        void browserApi
          .listBookmarks(50, undefined, { suppressAutoFeedback: true })
          .then((res) => {
            useBrowserStore.getState().setBookmarks(res.items ?? []);
          })
          .catch(() => {});
      });

      const u11 = await listenEvent<BrowserStateSnapshotPayload>(
        'browser:state_snapshot',
        (payload) => {
          useBrowserStore.getState().applyStateSnapshot(payload);
        },
      );

      const u12 = await listenEvent<{
        kind: 'copied' | 'saved';
        width: number;
        height: number;
        filePath?: string;
      }>('browser:region_capture_feedback', (payload) => {
        if (!payload) return;
        const sizeLabel = `${payload.width}×${payload.height}`;
        if (payload.kind === 'copied') {
          useFeedbackStore.getState().showShellToast(`${sizeLabel} 캡처를 복사했습니다`);
        } else if (payload.kind === 'saved') {
          const targetPath = payload.filePath;
          useFeedbackStore.getState().showShellToast(
            `${sizeLabel} 캡처를 저장했습니다`,
            targetPath ? '폴더 열기' : null,
            targetPath
              ? () => {
                  void browserApi
                    .revealCapturedFile(targetPath, { suppressAutoFeedback: true })
                    .catch(() => {});
                }
              : null,
          );
        }
      });

      if (disposed) {
        u1();
        u2();
        u3();
        u4();
        u5();
        u6();
        u7();
        u8();
        u9();
        u10();
        u11();
        u12();
        return;
      }
      unlisteners.push(u1, u2, u3, u4, u5, u6, u7, u8, u9, u10, u11, u12);
    };

    void register();

    return () => {
      disposed = true;
      for (const unlisten of unlisteners) {
        unlisten();
      }
    };
  }, [applyNavigationUpdated, applyTabStateChanged, applyThumbnailUpdated, setFindResult, showModal]);
}
