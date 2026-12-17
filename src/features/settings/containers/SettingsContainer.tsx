import { useEffect } from 'react';
import { listenEvent } from '../../../shared/api/tauriClient';
import type { SystemThemeChangedPayload } from '../../../shared/types/ipc';
import { isTauriRuntime } from '../../../shared/utils/runtime';
import { settingsApi } from '../api/settingsApi';
import { useSettingsStore } from '../store/settingsStore';

/**
 * `settings_get_all` 초기 하이드레이션, OS 시스템 테마 변경 이벤트 구독 및
 * 루트 `dark` 클래스 동기화를 담당하는 비-UI 컨테이너 훅.
 */
export function useSettingsLifecycle(): void {
  const settingsTheme = useSettingsStore((s) => s.settings.theme);
  const resolvedTheme = useSettingsStore((s) => s.resolvedTheme);
  const hydrateSettings = useSettingsStore((s) => s.hydrateSettings);
  const setResolvedTheme = useSettingsStore((s) => s.setResolvedTheme);
  const setBlockedDomains = useSettingsStore((s) => s.setBlockedDomains);
  const setSitePermissions = useSettingsStore((s) => s.setSitePermissions);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', resolvedTheme === 'dark');
    }
  }, [resolvedTheme]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;

    const setup = async () => {
      unlisten = await listenEvent<SystemThemeChangedPayload>(
        'settings:system_theme_changed',
        (payload) => {
          if (useSettingsStore.getState().settings.theme === 'system') {
            setResolvedTheme(payload.osTheme);
          }
        },
      );

      if (!isTauriRuntime() || disposed) {
        return;
      }

      try {
        const [allRes, blockedRes, permsRes] = await Promise.all([
          settingsApi.getAll({ suppressAutoFeedback: true }),
          settingsApi.listBlockedDomains({ suppressAutoFeedback: true }),
          settingsApi.listSitePermissions(undefined, { suppressAutoFeedback: true }),
        ]);
        if (disposed) {
          return;
        }
        hydrateSettings(allRes.settings, allRes.resolvedTheme, allRes.providers);
        setBlockedDomains(blockedRes.items);
        setSitePermissions(permsRes.items);
      } catch {
        // 초기 설정 로드 실패 시 기본값 유지
      }
    };

    void setup();

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [hydrateSettings, setBlockedDomains, setResolvedTheme, setSitePermissions, settingsTheme]);
}
