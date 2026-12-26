/**
 * Tauri 런타임 환경(`window.__TAURI_INTERNALS__`) 여부를 판별한다.
 * 브라우저 프리뷰나 단위 테스트 환경에서는 `false`를 반환한다.
 */
export function isTauriRuntime(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const win = window as unknown as { __TAURI_INTERNALS__?: unknown };
  return typeof win.__TAURI_INTERNALS__ !== 'undefined';
}

export type GlanceWindowLabel =
  | 'main'
  | 'ai_overlay'
  | 'dock'
  | 'split_bar_left'
  | 'split_bar_right'
  | 'fx_overlay'
  | 'ai_popup';

/**
 * 현재 Tauri 창의 라벨(`main` | `ai_overlay` | `dock` | `split_bar_left` | `split_bar_right` | `fx_overlay`)을 반환한다.
 */
export function getTauriWindowLabel(): GlanceWindowLabel {
  if (!isTauriRuntime()) {
    return 'main';
  }
  const win = window as unknown as {
    __TAURI_INTERNALS__?: { metadata?: { currentWindow?: { label?: string } } };
  };
  const label = win.__TAURI_INTERNALS__?.metadata?.currentWindow?.label;
  if (
    label === 'ai_overlay' ||
    label === 'dock' ||
    label === 'split_bar_left' ||
    label === 'split_bar_right' ||
    label === 'fx_overlay' ||
    label === 'ai_popup'
  ) {
    return label;
  }
  return 'main';
}

/**
 * 현재 창이 메인 브라우저 창(`main` 또는 비-Tauri 테스트 환경)인지 판별한다.
 * 보조 창(`ai_overlay`, `dock`)에서는 메인 브라우저 셸/뷰포트 동기화를 실행하지 않도록 격리한다.
 */
export function isMainBrowserWindow(): boolean {
  return getTauriWindowLabel() === 'main';
}

/**
 * 프론트엔드-백엔드 종단간 추적용 `traceId`를 생성한다.
 */
export function createTraceId(prefix = 'fe'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}
