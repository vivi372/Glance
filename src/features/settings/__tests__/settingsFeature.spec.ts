import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useFeedbackStore } from '../../../shared/api/feedbackStore';
import { IpcAppError } from '../../../shared/api/tauriClient';
import { settingsApi } from '../api/settingsApi';
import { SHORTCUT_GROUPS } from '../components/settingsConstants';
import { DEFAULT_APP_SETTINGS, useSettingsStore } from '../store/settingsStore';

describe('settings feature', () => {
  beforeEach(() => {
    useSettingsStore.getState().reset();
    useFeedbackStore.getState().reset();
  });

  it('settingsStore는 설정과 2슬롯(default/vision) 메타를 관리하며 API 키 평문을 보관하지 않는다', () => {
    useSettingsStore.getState().hydrateSettings(
      { ...DEFAULT_APP_SETTINGS, theme: 'system', dockAutoHide: true },
      'light',
      {
        providerType: 'google',
        model: 'gemini-2.5-flash',
        hasApiKey: true,
        lastLatencyMs: 120,
      },
      {
        providerType: 'anthropic',
        model: 'claude-sonnet-4-20250514',
        hasApiKey: false,
      },
    );

    useSettingsStore.getState().setResolvedTheme('dark');
    const state = useSettingsStore.getState();
    expect(state.resolvedTheme).toBe('dark');
    expect(state.settings.dockAutoHide).toBe(true);
    expect(state.defaultProvider.hasApiKey).toBe(true);
    expect(state.defaultProvider.lastLatencyMs).toBe(120);
    expect(state.visionProvider.providerType).toBe('anthropic');
    expect('apiKey' in state.defaultProvider).toBe(false);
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
        providerType: 'google',
        model: 'gemini-2.5-flash',
        apiKey: 'sk-test-1234',
        setActive: true,
        role: 'default',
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
        { providerType: 'google', apiKey: 'bad' },
        { invoker },
      ),
    ).rejects.toBeInstanceOf(IpcAppError);
    expect(useFeedbackStore.getState().modalError?.code).toBe('SETTINGS_MODAL_INVALID_API_KEY');
  });

  it('단축키 탭 목록에 Ctrl+D 북마크 토글과 양방향 Tab 문구가 반영되어 있다', () => {
    const allItems = SHORTCUT_GROUPS.flatMap((g) => g.items);
    const bookmarkItem = allItems.find(
      (i) => i.keys.join('+') === 'Ctrl+D' && i.label.includes('북마크'),
    );
    const tabItem = allItems.find((i) => i.keys.join('+') === 'Tab');
    expect(bookmarkItem?.label).toBe('북마크 추가 / 해제');
    expect(tabItem?.label).toBe('커맨드 바 모드 전환 (일반 ↔ AI)');
    expect(allItems.find((i) => i.keys.join('+') === '>')?.label).toBe('커맨드 바에서 명령만 검색');
    expect(allItems.find((i) => i.keys.join('+') === '*')?.label).toBe('커맨드 바에서 북마크만 검색');
    expect(allItems.find((i) => i.keys.join('+') === '#')?.label).toBe('커맨드 바에서 열린 탭만 검색');
    expect(allItems.find((i) => i.keys.join('+') === '!')?.label).toBe('커맨드 바에서 방문기록만 검색');
  });
});
