import { useEffect } from 'react';
import { listenEvent } from '../../../shared/api/tauriClient';
import { isMainBrowserWindow, isTauriRuntime } from '../../../shared/utils/runtime';
import { aiOverlayApi } from '../api/aiOverlayApi';
import { useAiOverlayEvents } from '../hooks/useAiOverlayEvents';
import { useAiOverlayWindow } from '../hooks/useAiOverlayWindow';
import { useAiOverlayStore } from '../store/aiOverlayStore';

/**
 * `ai_overlay` 피처의 초기 활성 세션 하이드레이션, 실시간 이벤트 구독 및
 * 투명 오버레이 창 모드 동기화를 조율하는 비-UI 컨테이너 훅.
 */
export function useAiOverlayLifecycle(): void {
  const hydrateSession = useAiOverlayStore((s) => s.hydrateSession);
  const setOverlayState = useAiOverlayStore((s) => s.setOverlayState);

  useAiOverlayEvents();
  useAiOverlayWindow();

  useEffect(() => {
    if (!isTauriRuntime()) {
      return;
    }
    let cancelled = false;
    let unlistenMode: (() => void) | undefined;

    if (isMainBrowserWindow()) {
      void listenEvent<{ mode?: string }>('ai:overlay_mode_changed', (payload) => {
        if (cancelled) return;
        if (payload?.mode === 'hidden') {
          setOverlayState('Idle');
        } else if (payload?.mode) {
          setOverlayState('Launcher');
        }
      }).then((fn) => {
        if (cancelled) fn();
        else unlistenMode = fn;
      });
    }

    const bootstrap = async () => {
      try {
        const res = await aiOverlayApi.getActiveSession({ suppressAutoFeedback: true });
        if (!cancelled) {
          hydrateSession(res.session, res.isConfigured, res.isAutonomous);
        }
      } catch {
        // 초기 세션 조회 실패는 Ctrl+K 재진입 시 복구
      }
    };

    void bootstrap();

    return () => {
      cancelled = true;
      unlistenMode?.();
    };
  }, [hydrateSession, setOverlayState]);
}
