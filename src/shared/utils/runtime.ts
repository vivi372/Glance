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
