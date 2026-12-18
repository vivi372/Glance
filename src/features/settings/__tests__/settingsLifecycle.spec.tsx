// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as tauriClient from '../../../shared/api/tauriClient';
import { SettingsAiSection } from '../components/SettingsAiSection';
import { SettingsBoostsSection } from '../components/SettingsBoostsSection';
import { useSettingsLifecycle } from '../containers/SettingsContainer';
import { DEFAULT_APP_SETTINGS, useSettingsStore } from '../store/settingsStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function SettingsHarness() {
  useSettingsLifecycle();
  return null;
}

describe('settings lifecycle integration', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    useSettingsStore.getState().reset();
    document.documentElement.classList.remove('dark');
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it('settings:system_theme_changed 수신 시 dark 클래스를 동기화하고 언마운트 시 리스너를 해제한다', async () => {
    let themeHandler: ((payload: { osTheme: 'light' | 'dark' }) => void) | null = null;
    const unlisten = vi.fn();

    vi.spyOn(tauriClient, 'listenEvent').mockImplementation(async (name, handler) => {
      if (name === 'settings:system_theme_changed') {
        themeHandler = handler as (payload: { osTheme: 'light' | 'dark' }) => void;
      }
      return unlisten;
    });

    useSettingsStore
      .getState()
      .hydrateSettings({ ...DEFAULT_APP_SETTINGS, theme: 'system' }, 'light', []);

    await act(async () => {
      root.render(<SettingsHarness />);
    });

    expect(themeHandler).not.toBeNull();
    await act(async () => {
      themeHandler?.({ osTheme: 'dark' });
    });

    expect(useSettingsStore.getState().resolvedTheme).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    await act(async () => {
      root.unmount();
    });
    expect(unlisten).toHaveBeenCalledTimes(1);
  });

  it('테마가 light로 고정된 경우 settings:system_theme_changed 이벤트를 무시한다', async () => {
    let themeHandler: ((payload: { osTheme: 'light' | 'dark' }) => void) | null = null;
    vi.spyOn(tauriClient, 'listenEvent').mockImplementation(async (name, handler) => {
      if (name === 'settings:system_theme_changed') {
        themeHandler = handler as (payload: { osTheme: 'light' | 'dark' }) => void;
      }
      return vi.fn<() => void>();
    });

    useSettingsStore
      .getState()
      .hydrateSettings({ ...DEFAULT_APP_SETTINGS, theme: 'light' }, 'light', []);

    await act(async () => {
      root.render(<SettingsHarness />);
    });

    await act(async () => {
      themeHandler?.({ osTheme: 'dark' });
    });

    expect(useSettingsStore.getState().resolvedTheme).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it('Boosts 설정에서 공백 domainPattern 입력 시 저장 버튼이 비활성화되고 onUpsertBoost가 호출되지 않는다', async () => {
    const onUpsertBoost = vi.fn();
    const selectedBoost = {
      id: 'boost-1',
      domainPattern: '   ',
      customCss: 'body {}',
      customJs: '',
      isEnabled: true,
    };

    await act(async () => {
      root.render(
        <SettingsBoostsSection
          boosts={[selectedBoost]}
          selectedBoost={selectedBoost}
          selectedBoostId="boost-1"
          setSelectedBoostId={vi.fn()}
          setBoosts={vi.fn()}
          updateSelectedBoost={vi.fn()}
          boostTab="css"
          setBoostTab={vi.fn()}
          handleCreateBoost={vi.fn()}
          onUpsertBoost={onUpsertBoost}
          onDeleteBoost={vi.fn()}
          showToast={vi.fn()}
        />,
      );
    });

    const saveBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === '저장',
    ) as HTMLButtonElement | undefined;
    const toggleInput = container.querySelector('input[type="checkbox"]') as HTMLInputElement | null;
    expect(saveBtn).toBeDefined();
    expect(saveBtn?.disabled).toBe(true);
    expect(toggleInput?.disabled).toBe(true);

    await act(async () => {
      saveBtn?.click();
      toggleInput?.click();
    });
    expect(onUpsertBoost).not.toHaveBeenCalled();
  });

  it('SettingsAiSection이 BYOK 입력 폼(프로바이더·모델·API 키)을 렌더링하고 저장 및 연결 테스트를 호출한다', async () => {
    const onSaveProvider = vi.fn().mockResolvedValue(undefined);
    const onTestConnection = vi.fn().mockResolvedValue({
      ok: true,
      latencyMs: 42,
      message: '연결 성공',
    });

    await act(async () => {
      root.render(
        <SettingsAiSection
          primaryProvider="K-EXAONE 2.5"
          setPrimaryProvider={vi.fn()}
          syncedProviders={[]}
          apiConfigured={false}
          onTestConnection={onTestConnection}
          onSaveProvider={onSaveProvider}
          visionAutoSwitch={true}
          setVisionAutoSwitch={vi.fn()}
        />,
      );
    });

    expect(container.textContent).not.toContain('미등록 (복구)');
    const keyInput = container.querySelector('#byok-apikey-input') as HTMLInputElement | null;
    expect(keyInput?.type).toBe('password');

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(keyInput, 'sk-unit-test-key');
      keyInput?.dispatchEvent(new Event('input', { bubbles: true }));
    });

    const buttons = Array.from(container.querySelectorAll('button'));
    const testBtn = buttons.find((b) => b.textContent?.includes('연결 테스트'));
    const saveBtn = buttons.find((b) => b.textContent?.trim() === '저장');
    expect(testBtn).toBeDefined();
    expect(saveBtn).toBeDefined();

    await act(async () => {
      testBtn?.click();
    });
    expect(onTestConnection).toHaveBeenCalledWith(
      expect.objectContaining({
        providerType: 'openai_compat',
        model: 'K-EXAONE 2.5',
        apiKey: 'sk-unit-test-key',
      }),
    );
    expect(container.textContent).toContain('42ms');

    await act(async () => {
      saveBtn?.click();
    });
    expect(onSaveProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        providerType: 'openai_compat',
        model: 'K-EXAONE 2.5',
        apiKey: 'sk-unit-test-key',
        setActive: true,
      }),
    );
  });
});
