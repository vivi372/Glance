import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { AppErrorDto } from '../types/ipc';
import { classifyErrorUx, normalizeAppError } from '../utils/errorClassifier';
import { logFrontend } from '../utils/frontendLogger';
import { createTraceId, isTauriRuntime } from '../utils/runtime';
import { useFeedbackStore } from './feedbackStore';

export type InvokeFn<T = unknown> = (cmd: string, args?: Record<string, unknown>) => Promise<T>;

export interface InvokeOptions<T = unknown> {
  /** 테스트 더블 주입용 invoker */
  invoker?: InvokeFn<T>;
  /** 자동 MODAL/TOAST 분기를 건너뛸지 여부 (예: 인라인 처리) */
  suppressAutoFeedback?: boolean;
  /** 종단간 추적용 traceId (미지정 시 자동 생성) */
  traceId?: string;
}

export class IpcAppError extends Error {
  public readonly code: string;
  public readonly uxKind: ReturnType<typeof classifyErrorUx>;
  public readonly traceId?: string;

  constructor(dto: AppErrorDto, traceId?: string) {
    super(dto.message);
    this.name = 'IpcAppError';
    this.code = dto.code;
    this.uxKind = classifyErrorUx(dto.code);
    this.traceId = traceId;
  }
}

/**
 * Tauri IPC 커맨드를 호출하고 실패 시 UX 태그(`MODAL`/`TOAST`)에 따라 자동 피드백을 분기합니다.
 */
export async function invokeCommand<T>(
  cmd: string,
  args?: Record<string, unknown>,
  options?: InvokeOptions<T>,
): Promise<T> {
  const traceId = options?.traceId ?? createTraceId('ipc');
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const executor: InvokeFn<T> = options?.invoker ?? ((c, a) => invoke<T>(c, a));
  try {
    const result = await executor(cmd, args);
    const elapsedMs = Math.round(
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt,
    );
    if (!options?.invoker && isTauriRuntime() && cmd !== 'app_log_frontend') {
      logFrontend('INFO', 'ipc_client', `ok cmd=${cmd} elapsedMs=${elapsedMs}`, traceId);
    }
    return result;
  } catch (rawError) {
    const normalized = normalizeAppError(rawError);
    const uxKind = classifyErrorUx(normalized.code);
    const elapsedMs = Math.round(
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt,
    );
    if (!options?.invoker && isTauriRuntime() && cmd !== 'app_log_frontend') {
      logFrontend(
        'ERROR',
        'ipc_client',
        `err cmd=${cmd} code=${normalized.code} message=${normalized.message} elapsedMs=${elapsedMs}`,
        traceId,
      );
    }

    if (!options?.suppressAutoFeedback) {
      const store = useFeedbackStore.getState();
      if (uxKind === 'MODAL') {
        store.showModal(normalized);
      } else if (uxKind === 'TOAST' || uxKind === 'UNKNOWN') {
        store.showToast(normalized);
      }
    }

    throw new IpcAppError(normalized, traceId);
  }
}

/**
 * 백엔드 실시간 Tauri 이벤트를 구독합니다.
 * 비-Tauri(브라우저 프리뷰/테스트) 환경에서는 안전한 no-op 해제 함수를 반환합니다.
 */
export async function listenEvent<T>(
  eventName: string,
  handler: (payload: T) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) {
    return () => {};
  }
  return listen<T>(eventName, (event) => {
    handler(event.payload);
  });
}
