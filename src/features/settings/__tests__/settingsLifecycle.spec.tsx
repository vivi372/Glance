// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as tauriClient from '../../../shared/api/tauriClient';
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
});
