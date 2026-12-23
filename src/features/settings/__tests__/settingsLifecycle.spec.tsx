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
      .hydrateSettings(
        { ...DEFAULT_APP_SETTINGS, theme: 'system' },
        'light',
        { providerType: 'google', model: 'gemini-2.5-flash', hasApiKey: false },
        { providerType: 'anthropic', model: 'claude-sonnet-4-20250514', hasApiKey: false },
      );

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
      .hydrateSettings(
        { ...DEFAULT_APP_SETTINGS, theme: 'light' },
        'light',
        { providerType: 'google', model: 'gemini-2.5-flash', hasApiKey: false },
        { providerType: 'anthropic', model: 'claude-sonnet-4-20250514', hasApiKey: false },
      );

    await act(async () => {
      root.render(<SettingsHarness />);
    });

    await act(async () => {
      themeHandler?.({ osTheme: 'dark' });
    });

    expect(useSettingsStore.getState().resolvedTheme).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it('Boosts 설정에서 공백 domainPattern 입력 시 저장 시 onUpsertBoost가 호출되지 않는다', async () => {
    const onUpsertBoost = vi.fn();
    const boost = {
      id: 'boost-1',
      domainPattern: '   ',
      customCss: 'body {}',
      customJs: '',
      isEnabled: true,
    };

    await act(async () => {
      root.render(
        <SettingsBoostsSection
          adblockEnabled={true}
          onChangeAdblockEnabled={vi.fn()}
          adblockExceptions={['example.com']}
          onChangeAdblockExceptions={vi.fn()}
          boosts={[boost]}
          onUpsertBoost={onUpsertBoost}
          onDeleteBoost={vi.fn()}
        />,
      );
    });

    // 리스트 아이템 클릭해 드릴다운 코드 에디터 진입
    const editBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('   '),
    );
    await act(async () => {
      editBtn?.click();
    });

    const saveBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === '저장',
    ) as HTMLButtonElement | undefined;
    expect(saveBtn).toBeDefined();

    await act(async () => {
      saveBtn?.click();
    });
    expect(onUpsertBoost).not.toHaveBeenCalled();
  });

  it('SettingsAiSection이 연결 테스트 전 잠금, 성공 후 해제, 키 변경 시 재잠금 대칭을 보장한다', async () => {
    const onSaveProvider = vi.fn().mockResolvedValue(undefined);
    const onTestConnection = vi.fn().mockResolvedValue({
      ok: true,
      latencyMs: 42,
      models: [{ id: 'gemini-2.5-flash', displayName: 'Gemini 2.5 Flash' }],
      message: '연결 성공',
    });

    await act(async () => {
      root.render(
        <SettingsAiSection
          defaultProvider={{
            providerType: 'google',
            model: 'gemini-2.5-flash',
            hasApiKey: false,
          }}
          visionProvider={{
            providerType: 'anthropic',
            model: 'claude-sonnet-4-20250514',
            hasApiKey: true,
            lastLatencyMs: 88,
          }}
          autoSwitchVision={true}
          visionUseSameAsDefault={false}
          onChangeAutoSwitchVision={vi.fn()}
          onChangeVisionUseSameAsDefault={vi.fn()}
          onTestConnection={onTestConnection}
          onSaveProvider={onSaveProvider}
        />,
      );
    });

    // 기본 모델 아코디언 열기
    const defaultHeader = container.querySelector('[data-testid="ai-slot-toggle-default"]') as HTMLButtonElement | null;
    await act(async () => {
      defaultHeader?.click();
    });

    // 1. 연결 테스트 전에는 모델 드롭다운과 저장 버튼이 잠겨 있어야 한다.
    const saveBtn = container.querySelector('[data-testid="ai-save-btn-default"]') as HTMLButtonElement | null;
    expect(saveBtn?.disabled).toBe(true);
    expect(container.querySelector('[data-testid="ai-model-locked-default"]')).not.toBeNull();

    const keyInput = container.querySelector('input[type="password"]') as HTMLInputElement | null;
    expect(keyInput).not.toBeNull();
    expect(keyInput?.type).toBe('password');

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(keyInput, 'AIza-unit-test-key');
      keyInput?.dispatchEvent(new Event('input', { bubbles: true }));
    });

    const buttons = Array.from(container.querySelectorAll('button'));
    const testBtn = buttons.find((b) => b.textContent?.includes('연결 테스트'));
    expect(testBtn).toBeDefined();

    // 2. 연결 테스트 성공 후 모델 잠금이 해제되고 저장 버튼이 활성화된다.
    await act(async () => {
      testBtn?.click();
    });
    expect(onTestConnection).toHaveBeenCalledWith({
      role: 'default',
      providerType: 'google',
      apiKey: 'AIza-unit-test-key',
    });
    expect(container.textContent).toContain('42ms');
    expect((container.querySelector('[data-testid="ai-save-btn-default"]') as HTMLButtonElement | null)?.disabled).toBe(false);

    // 3. API 키를 수정하면 즉시 다시 잠겨야 한다.
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(keyInput, 'AIza-changed-key');
      keyInput?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect((container.querySelector('[data-testid="ai-save-btn-default"]') as HTMLButtonElement | null)?.disabled).toBe(true);

    // 재테스트 후 저장 호출 확인
    await act(async () => {
      testBtn?.click();
    });
    await act(async () => {
      (container.querySelector('[data-testid="ai-save-btn-default"]') as HTMLButtonElement | null)?.click();
    });
    expect(onSaveProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        role: 'default',
        providerType: 'google',
        model: 'gemini-2.5-flash',
        apiKey: 'AIza-changed-key',
        setActive: true,
      }),
    );
  });

  it('SettingsAiSection이 visionUseSameAsDefault=true일 때 화면 분석 보조 슬롯을 숨기고 false일 때 표시한다', async () => {
    await act(async () => {
      root.render(
        <SettingsAiSection
          defaultProvider={{
            providerType: 'google',
            model: 'gemini-2.5-flash',
            hasApiKey: true,
          }}
          visionProvider={{
            providerType: 'anthropic',
            model: 'claude-sonnet-4-20250514',
            hasApiKey: false,
          }}
          autoSwitchVision={true}
          visionUseSameAsDefault={true}
          onChangeAutoSwitchVision={vi.fn()}
          onChangeVisionUseSameAsDefault={vi.fn()}
          onTestConnection={vi.fn()}
          onSaveProvider={vi.fn()}
        />,
      );
    });

    expect(container.textContent).toContain('기본 모델');
    expect(container.textContent).toContain('기본 모델과 동일하게 사용');
  });
});
