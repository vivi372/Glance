import { useEffect } from 'react';
import { listenEvent } from '../../../shared/api/tauriClient';
import type { DownloadsUpdatedPayload } from '../../../shared/types/ipc';
import { isTauriRuntime } from '../../../shared/utils/runtime';
import { downloadsApi } from '../api/downloadsApi';
import { useDownloadsStore } from '../store/downloadsStore';

/**
 * `downloads:updated` 실시간 이벤트 구독 및 초기 다운로드 목록을 로드하는 비-UI 컨테이너 훅.
 */
export function useDownloadsLifecycle(): void {
  const setDownloads = useDownloadsStore((s) => s.setDownloads);
  const upsertDownload = useDownloadsStore((s) => s.upsertDownload);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;

    const setup = async () => {
      const fn = await listenEvent<DownloadsUpdatedPayload>('downloads:updated', (payload) => {
        upsertDownload(payload.download);
      });
      if (disposed) {
        fn();
        return;
      }
      unlisten = fn;

      if (isTauriRuntime()) {
        try {
          const res = await downloadsApi.listDownloads(30, undefined, {
            suppressAutoFeedback: true,
          });
          if (!disposed) {
            setDownloads(res.items, res.hasMore, res.nextCursor);
          }
        } catch {
          // 초기 로드 실패는 사용자 페이지 재진입 시 재시도
        }
      }
    };

    void setup();

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [setDownloads, upsertDownload]);
}
