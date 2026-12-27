import { beforeEach, describe, expect, it } from 'vitest';
import { useFeedbackStore } from '../feedbackStore';
import { IpcAppError, invokeCommand } from '../tauriClient';

describe('invokeCommand', () => {
  beforeEach(() => {
    useFeedbackStore.getState().reset();
  });

  it('성공 시 백엔드 응답을 그대로 반환한다', async () => {
    const result = await invokeCommand<{ opened: boolean }>(
      'settings_open_default_browser_settings',
      undefined,
      {
        invoker: async () => ({ opened: true }),
      },
    );

    expect(result).toEqual({ opened: true });
    expect(useFeedbackStore.getState().modalError).toBeNull();
    expect(useFeedbackStore.getState().toasts).toHaveLength(0);
  });

  it('MODAL 태그 에러 발생 시 모달 스토어로 자동 분기한다', async () => {
    await expect(
      invokeCommand('settings_get_all', undefined, {
        invoker: async () => {
          throw {
            code: 'SETTINGS_MODAL_KEYCHAIN_UNAVAILABLE',
            message: '자격 증명 저장소에 접근할 수 없어 암호화 파일로 전환합니다.',
          };
        },
      }),
    ).rejects.toBeInstanceOf(IpcAppError);

    expect(useFeedbackStore.getState().modalError).toEqual({
      code: 'SETTINGS_MODAL_KEYCHAIN_UNAVAILABLE',
      message: '자격 증명 저장소에 접근할 수 없어 암호화 파일로 전환합니다.',
    });
    expect(useFeedbackStore.getState().toasts).toHaveLength(0);
  });

  it('TOAST 태그 에러 발생 시 토스트 스토어로 자동 분기한다', async () => {
    await expect(
      invokeCommand('settings_test_connection', undefined, {
        invoker: async () => {
          throw {
            code: 'SETTINGS_TOAST_CONNECTION_FAILED',
            message: '연결 테스트에 실패했습니다.',
          };
        },
      }),
    ).rejects.toBeInstanceOf(IpcAppError);

    expect(useFeedbackStore.getState().modalError).toBeNull();
    expect(useFeedbackStore.getState().toasts).toHaveLength(1);
    expect(useFeedbackStore.getState().toasts[0]?.code).toBe('SETTINGS_TOAST_CONNECTION_FAILED');
  });

  it('AI_INLINE_* 에러는 MODAL/TOAST로 자동 분기하지 않는다', async () => {
    await expect(
      invokeCommand('ai_send_message', undefined, {
        invoker: async () => {
          throw {
            code: 'AI_INLINE_RATE_LIMITED',
            message: '요청 한도에 도달했습니다.',
          };
        },
      }),
    ).rejects.toBeInstanceOf(IpcAppError);

    expect(useFeedbackStore.getState().modalError).toBeNull();
    expect(useFeedbackStore.getState().toasts).toHaveLength(0);
  });

  it('실패 시 traceId를 자동 생성하여 IpcAppError에 주입하고 BROWSER_MODAL_WEBVIEW_CRASH를 모달로 분기한다', async () => {
    let caught: unknown;
    try {
      await invokeCommand('browser_activate_tab', { tabId: 'tab-1' }, {
        invoker: async () => {
          throw {
            code: 'BROWSER_MODAL_WEBVIEW_CRASH',
            message: '웹 페이지가 예기치 않게 종료되었습니다.',
          };
        },
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(IpcAppError);
    expect((caught as IpcAppError).traceId).toMatch(/^ipc-/);
    expect(useFeedbackStore.getState().modalError?.code).toBe('BROWSER_MODAL_WEBVIEW_CRASH');
  });
});
