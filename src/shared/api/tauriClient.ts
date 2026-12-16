import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { AppErrorDto } from '../types/ipc';
import { classifyErrorUx, normalizeAppError } from '../utils/errorClassifier';
import { useFeedbackStore } from './feedbackStore';

export type InvokeFn<T = unknown> = (cmd: string, args?: Record<string, unknown>) => Promise<T>;

export interface InvokeOptions<T = unknown> {
  /** 테스트 더블 주입용 invoker */
  invoker?: InvokeFn<T>;
  /** 자동 MODAL/TOAST 분기를 건너뛸지 여부 (예: 인라인 처리) */
  suppressAutoFeedback?: boolean;
}

export class IpcAppError extends Error {
  public readonly code: string;
  public readonly uxKind: ReturnType<typeof classifyErrorUx>;

  constructor(dto: AppErrorDto) {
    super(dto.message);
    this.name = 'IpcAppError';
    this.code = dto.code;
    this.uxKind = classifyErrorUx(dto.code);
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
  const executor: InvokeFn<T> = options?.invoker ?? ((c, a) => invoke<T>(c, a));
  try {
    return await executor(cmd, args);
  } catch (rawError) {
    const normalized = normalizeAppError(rawError);
    const uxKind = classifyErrorUx(normalized.code);

    if (!options?.suppressAutoFeedback) {
      const store = useFeedbackStore.getState();
      if (uxKind === 'MODAL') {
        store.showModal(normalized);
      } else if (uxKind === 'TOAST' || uxKind === 'UNKNOWN') {
        store.showToast(normalized);
      }
    }

    throw new IpcAppError(normalized);
  }
}

/**
 * 백엔드 실시간 Tauri 이벤트를 구독합니다.
 */
export async function listenEvent<T>(
  eventName: string,
  handler: (payload: T) => void,
): Promise<UnlistenFn> {
  return listen<T>(eventName, (event) => {
    handler(event.payload);
  });
}
