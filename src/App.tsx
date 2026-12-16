import { useEffect } from 'react';
import { useFeedbackStore } from '@shared/api/feedbackStore';
import { listenEvent } from '@shared/api/tauriClient';
import type { AppErrorDto } from '@shared/types/ipc';
import { FeedbackHost } from '@shared/ui/FeedbackHost';

/**
 * Phase 1 백엔드 코어 검증용 최소 루트 컴포넌트입니다.
 * 실제 브라우저 Shell UI는 Phase 2 퍼블리싱 투입 시 연결됩니다.
 */
export function App() {
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;

    void listenEvent<AppErrorDto>('settings:keychain_unavailable', (payload) => {
      if (!cancelled) {
        useFeedbackStore.getState().showModal(payload);
      }
    }).then((fn) => {
      if (cancelled) {
        fn();
      } else {
        unlisten = fn;
      }
    });

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  return (
    <main data-testid="glance-shell-root">
      <FeedbackHost />
    </main>
  );
}
