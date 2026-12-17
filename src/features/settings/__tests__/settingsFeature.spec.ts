import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useFeedbackStore } from '../../../shared/api/feedbackStore';
import { IpcAppError } from '../../../shared/api/tauriClient';
import { settingsApi } from '../api/settingsApi';
import { DEFAULT_APP_SETTINGS, useSettingsStore } from '../store/settingsStore';

describe('settings feature', () => {
  beforeEach(() => {
    useSettingsStore.getState().reset();
    useFeedbackStore.getState().reset();
  });

  it('settingsStore는 설정과 해석된 테마를 관리하며 API 키 평문을 보관하지 않는다', () => {
    useSettingsStore.getState().hydrateSettings(
      { ...DEFAULT_APP_SETTINGS, theme: 'dark', dockAutoHide: true },
      'dark',
      [
        {
          providerType: 'openai_compat',
          model: 'gpt-4o-mini',
          hasApiKey: true,
          isActive: true,
        },
      ],
    );

    const state = useSettingsStore.getState();
    expect(state.resolvedTheme).toBe('dark');
    expect(state.settings.dockAutoHide).toBe(true);
    expect(state.providers[0].hasApiKey).toBe(true);
    expect('apiKey' in state.providers[0]).toBe(false);
  });

  it('settingsApi가 설정 업데이트 및 차단 도메인 IPC를 호출한다', async () => {
    const invoker = vi.fn().mockResolvedValue({
      settings: { ...DEFAULT_APP_SETTINGS, adblockEnabled: false },
      resolvedTheme: 'light',
    });
    const res = await settingsApi.update({ adblockEnabled: false }, { invoker });
    expect(invoker).toHaveBeenCalledWith('settings_update', {
      patch: { adblockEnabled: false },
    });
    expect(res.settings.adblockEnabled).toBe(false);
  });

  it('연결 테스트 실패 시 MODAL/TOAST 에러 분기가 동작한다', async () => {
    const invoker = vi.fn().mockRejectedValue({
      code: 'SETTINGS_MODAL_INVALID_API_KEY',
      message: 'API 키가 유효하지 않습니다.',
    });
    await expect(
      settingsApi.testConnection(
        { providerType: 'openai_compat', model: 'gpt-4o-mini', apiKey: 'bad' },
        { invoker },
      ),
    ).rejects.toBeInstanceOf(IpcAppError);
    expect(useFeedbackStore.getState().modalError?.code).toBe('SETTINGS_MODAL_INVALID_API_KEY');
  });
});
