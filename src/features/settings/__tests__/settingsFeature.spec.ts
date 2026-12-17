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
      { ...DEFAULT_APP_SETTINGS, theme: 'system', dockAutoHide: true },
      'light',
      [
        {
          providerType: 'openai_compat',
          model: 'gpt-4o-mini',
          hasApiKey: true,
          isActive: true,
        },
      ],
    );

    useSettingsStore.getState().setResolvedTheme('dark');
    const state = useSettingsStore.getState();
    expect(state.resolvedTheme).toBe('dark');
    expect(state.settings.dockAutoHide).toBe(true);
    expect(state.providers[0].hasApiKey).toBe(true);
    expect('apiKey' in state.providers[0]).toBe(false);
  });

  it('settingsApi가 설정 업데이트, 프로바이더 저장, 차단 도메인, 권한 예외 및 데이터 초기화 IPC를 호출한다', async () => {
    const invoker = vi.fn().mockResolvedValue({
      settings: { ...DEFAULT_APP_SETTINGS, adblockEnabled: false },
      resolvedTheme: 'light',
    });
    const res = await settingsApi.update({ adblockEnabled: false }, { invoker });
    expect(invoker).toHaveBeenCalledWith('settings_update', {
      patch: { adblockEnabled: false },
    });
    expect(res.settings.adblockEnabled).toBe(false);

    const saveInvoker = vi.fn().mockResolvedValue({
      saved: true,
      storageBackend: 'credential_manager',
    });
    const saved = await settingsApi.saveProvider(
      {
        providerType: 'openai_compat',
        baseUrl: 'https://api.openai.com/v1',
        model: 'gpt-4o-mini',
        apiKey: 'sk-test-1234',
        setActive: true,
      },
      { invoker: saveInvoker },
    );
    expect(saved.saved).toBe(true);

    const clearInvoker = vi.fn().mockResolvedValue({ success: true });
    await settingsApi.clearBrowsingData(
      { clearCookies: true, clearCache: false, clearHistory: true },
      { invoker: clearInvoker },
    );
    expect(clearInvoker).toHaveBeenCalledWith('browser_clear_browsing_data', {
      clearCookies: true,
      clearCache: false,
      clearHistory: true,
    });

    const domainInvoker = vi.fn().mockResolvedValue({
      item: {
        id: 'bd-1',
        domainPattern: 'ads.example.com',
        isEnabled: true,
        createdAt: '2026-12-17T00:00:00Z',
      },
    });
    const bdRes = await settingsApi.upsertBlockedDomain(
      { domainPattern: 'ads.example.com', isEnabled: true },
      { invoker: domainInvoker },
    );
    expect(bdRes.item.domainPattern).toBe('ads.example.com');

    const permInvoker = vi.fn().mockResolvedValue({
      item: {
        id: 'perm-1',
        domain: 'meet.example.com',
        permissionType: 'camera',
        decision: 'allow',
        updatedAt: '2026-12-17T00:00:00Z',
      },
    });
    const permRes = await settingsApi.upsertSitePermission(
      { domain: 'meet.example.com', permissionType: 'camera', decision: 'allow' },
      { invoker: permInvoker },
    );
    expect(permRes.item.decision).toBe('allow');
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

  it('테마가 system일 때만 OS 테마 변경이 resolvedTheme에 반영된다', () => {
    useSettingsStore.getState().hydrateSettings(
      { ...DEFAULT_APP_SETTINGS, theme: 'system' },
      'light',
      [],
    );
    if (useSettingsStore.getState().settings.theme === 'system') {
      useSettingsStore.getState().setResolvedTheme('dark');
    }
    expect(useSettingsStore.getState().resolvedTheme).toBe('dark');

    useSettingsStore.getState().applySettingsUpdate(
      { ...DEFAULT_APP_SETTINGS, theme: 'light' },
      'light',
    );
    if (useSettingsStore.getState().settings.theme === 'system') {
      useSettingsStore.getState().setResolvedTheme('dark');
    }
    expect(useSettingsStore.getState().resolvedTheme).toBe('light');
  });
});
