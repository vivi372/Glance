import { useEffect, useRef } from 'react';
import type { OverlayState, OverlayWindowMode } from '../../../shared/types/ipc';
import { isTauriRuntime } from '../../../shared/utils/runtime';
import { aiOverlayApi } from '../api/aiOverlayApi';
import {
  OVERLAY_ACTIVE_OPACITY,
  OVERLAY_INACTIVE_OPACITY,
  useAiOverlayStore,
} from '../store/aiOverlayStore';

/**
 * `OverlayState`와 포커스 상태를 `ai_set_overlay_window` 파라미터로 매핑한다.
 */
export function resolveOverlayWindowParams(
  overlayState: OverlayState,
  isFocused: boolean,
): { mode: OverlayWindowMode; opacity: number } {
  switch (overlayState) {
    case 'Launcher':
    case 'Interviewing':
    case 'Planning':
    case 'Protected':
    case 'Collecting':
      return { mode: 'command_bar', opacity: OVERLAY_ACTIVE_OPACITY };
    case 'StatusBar':
      return { mode: 'status_bar', opacity: OVERLAY_ACTIVE_OPACITY };
    case 'StreamingOverlay':
    case 'ErrorOrAborted':
      return {
        mode: 'markdown_overlay',
        opacity: isFocused ? OVERLAY_ACTIVE_OPACITY : OVERLAY_INACTIVE_OPACITY,
      };
    case 'Idle':
    default:
      return { mode: 'hidden', opacity: 0 };
  }
}

/**
 * 투명 플로팅 AI 오버레이 창 모드 및 포커스 기반 불투명도(`0.85` ↔ `0.1`)를 백엔드에 동기화한다.
 */
export function useAiOverlayWindow(): void {
  const overlayState = useAiOverlayStore((s) => s.overlayState);
  const isOverlayFocused = useAiOverlayStore((s) => s.isOverlayFocused);
  const lastParamsRef = useRef<string>('');

  useEffect(() => {
    const currentLabel = (window as unknown as {
      __TAURI_INTERNALS__?: { metadata?: { currentWindow?: { label?: string } } };
    })?.__TAURI_INTERNALS__?.metadata?.currentWindow?.label;
    if (
      currentLabel === 'main' &&
      (overlayState === 'StreamingOverlay' || overlayState === 'ErrorOrAborted')
    ) {
      return;
    }
    if (
      currentLabel === 'ai_overlay' &&
      (overlayState === 'Idle' || overlayState === 'Launcher')
    ) {
      return;
    }
    const params = resolveOverlayWindowParams(overlayState, isOverlayFocused);
    const key = `${params.mode}:${params.opacity}`;
    if (lastParamsRef.current === key) {
      return;
    }
    lastParamsRef.current = key;

    if (isTauriRuntime()) {
      void aiOverlayApi
        .setOverlayWindow(params, { suppressAutoFeedback: true })
        .catch(() => {});
    }
  }, [overlayState, isOverlayFocused]);
}
