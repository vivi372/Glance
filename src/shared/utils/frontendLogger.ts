import { invoke } from '@tauri-apps/api/core';
import { createTraceId, getTauriWindowLabel, isTauriRuntime } from './runtime';

export type FrontendLogLevel = 'INFO' | 'WARN' | 'ERROR';

let errorHandlersInstalled = false;

/**
 * 로그 전송 전 API 키·토큰·쿠키·비밀번호·개인식별정보 패턴을 1차 마스킹합니다.
 */
export function maskSensitiveText(input: string): string {
  return input
    .replace(/(bearer\s+)[A-Za-z0-9\-._~+/]+=*/gi, '$1***')
    .replace(/sk-[A-Za-z0-9\-_]{8,}/g, '***')
    .replace(/AIza[0-9A-Za-z\-_]{10,}/g, '***')
    .replace(/(cookie\s*[:=]\s*)[^,\r\n}]+/gi, '$1***')
    .replace(
      /(["']?(?:api[_-]?key|token|cookie|password|secret)["']?\s*[:=]\s*["']?)([^"'\s,;}\]]+)(["']?)/gi,
      '$1***$3',
    )
    .replace(/\b\d{6}-[1-4]\d{6}\b/g, '[MASKED]')
    .replace(/\b(?:\d{4}[-\s]?){3}\d{4}\b/g, '[MASKED]');
}

/**
 * 프론트엔드 로그를 백엔드 `shared/logger`(`app_log_frontend`)로 전달합니다.
 * 비-Tauri 환경에서는 콘솔로만 출력합니다.
 */
export function logFrontend(
  level: FrontendLogLevel,
  target: string,
  message: string,
  traceId?: string,
): void {
  const safeTraceId = traceId ?? createTraceId('fe');
  const masked = maskSensitiveText(message);
  const summary =
    masked.length > 600 ? `${masked.slice(0, 600)}...(len=${masked.length})` : masked;

  const windowLabel = getTauriWindowLabel();

  if (!isTauriRuntime()) {
    if (typeof console !== 'undefined') {
      const fn = level === 'ERROR' ? console.error : level === 'WARN' ? console.warn : console.info;
      fn(`[${safeTraceId}][${windowLabel}][${target}] ${summary}`);
    }
    return;
  }

  void invoke('app_log_frontend', {
    level,
    traceId: safeTraceId,
    target,
    windowLabel,
    message: summary,
  }).catch(() => {});
}

/**
 * 앱 최상단 전역 미처리 예외(`error`, `unhandledrejection`)를 백엔드 로거로 연결합니다.
 */
export function installGlobalErrorHandlers(windowLabel: string): void {
  if (typeof window === 'undefined' || errorHandlersInstalled) {
    return;
  }
  errorHandlersInstalled = true;

  window.addEventListener('error', (event) => {
    const loc = event.filename ? ` (${event.filename}:${event.lineno}:${event.colno})` : '';
    const detail = event.error instanceof Error ? event.error.stack || event.error.message : event.message;
    logFrontend('ERROR', `window::${windowLabel}`, `미처리 예외${loc}: ${detail}`);
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason =
      event.reason instanceof Error
        ? event.reason.stack || event.reason.message
        : String(event.reason);
    logFrontend('ERROR', `promise::${windowLabel}`, `미처리 Promise 거부: ${reason}`);
  });
}
