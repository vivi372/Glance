import type { AppErrorDto } from '../types/ipc';

/** 에러 코드 기반 프론트엔드 UX 표시 분기 */
export type ErrorUxKind = 'MODAL' | 'TOAST' | 'INLINE' | 'UNKNOWN';

/**
 * 표준 에러 코드(`[도메인]_[UX태그]_[상세원인]`)에서 UX 분기를 추출합니다.
 */
export function classifyErrorUx(code: string): ErrorUxKind {
  const normalized = code.trim().toUpperCase();
  if (normalized.includes('_MODAL_')) {
    return 'MODAL';
  }
  if (normalized.includes('_TOAST_')) {
    return 'TOAST';
  }
  if (normalized.startsWith('AI_INLINE_') || normalized.includes('_INLINE_')) {
    return 'INLINE';
  }
  return 'UNKNOWN';
}

/**
 * Tauri invoke 실패 값을 표준 `AppErrorDto`로 정규화합니다.
 */
export function normalizeAppError(error: unknown): AppErrorDto {
  if (typeof error === 'object' && error !== null) {
    const record = error as Record<string, unknown>;
    if (typeof record.code === 'string' && typeof record.message === 'string') {
      return { code: record.code, message: record.message };
    }
    if (typeof record.message === 'string') {
      return { code: 'SYSTEM_TOAST_UNKNOWN', message: record.message };
    }
  }

  if (typeof error === 'string') {
    try {
      const parsed = JSON.parse(error) as Record<string, unknown>;
      if (typeof parsed.code === 'string' && typeof parsed.message === 'string') {
        return { code: parsed.code, message: parsed.message };
      }
    } catch {
      // JSON 파싱 실패 시 일반 평문 메시지로 처리
    }
    return { code: 'SYSTEM_TOAST_UNKNOWN', message: error };
  }

  return {
    code: 'SYSTEM_TOAST_UNKNOWN',
    message: '요청을 처리하는 중 문제가 발생했습니다.',
  };
}
