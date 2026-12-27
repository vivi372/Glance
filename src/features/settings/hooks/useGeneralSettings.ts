import { useCallback } from 'react';
import type { AppSettingsDto, ThemePreference } from '../../../shared/types/ipc';
import { settingsApi } from '../api/settingsApi';
import { useSettingsStore } from '../store/settingsStore';

/**
 * 일반 설정(테마, 하단 독 자동 숨김, 기본 검색엔진, 기본 브라우저 설정)을 제어한다.
 */
export function useGeneralSettings() {
  const settings = useSettingsStore((s) => s.settings);
  const resolvedTheme = useSettingsStore((s) => s.resolvedTheme);
  const applySettingsUpdate = useSettingsStore((s) => s.applySettingsUpdate);

  const updatePatch = useCallback(
    async (patch: Partial<AppSettingsDto>) => {
      const res = await settingsApi.update(patch);
      applySettingsUpdate(res.settings, res.resolvedTheme);
      return res;
    },
    [applySettingsUpdate],
  );

  const setTheme = useCallback(
    (theme: ThemePreference) => updatePatch({ theme }),
    [updatePatch],
  );

  const setDockAutoHide = useCallback(
    (dockAutoHide: boolean) => updatePatch({ dockAutoHide }),
    [updatePatch],
  );

  const setDefaultSearchEngine = useCallback(
    (defaultSearchEngine: string) => updatePatch({ defaultSearchEngine }),
    [updatePatch],
  );

  const setAlwaysOnTop = useCallback(
    (alwaysOnTop: boolean) => updatePatch({ alwaysOnTop }),
    [updatePatch],
  );

  const openDefaultBrowserSettings = useCallback(async () => {
    return settingsApi.openDefaultBrowserSettings();
  }, []);

  return {
    settings,
    resolvedTheme,
    updatePatch,
    setTheme,
    setDockAutoHide,
    setDefaultSearchEngine,
    setAlwaysOnTop,
    openDefaultBrowserSettings,
  };
}
