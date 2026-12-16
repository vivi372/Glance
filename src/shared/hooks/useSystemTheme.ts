import { useEffect, useState } from 'react';
import { listenEvent } from '../api/tauriClient';
import type { ResolvedTheme, SystemThemeChangedPayload } from '../types/ipc';

/**
 * 백엔드의 `settings:system_theme_changed` 이벤트를 구독해 현재 OS 테마 상태를 유지합니다.
 */
export function useSystemTheme(initialTheme: ResolvedTheme = 'light'): ResolvedTheme {
  const [osTheme, setOsTheme] = useState<ResolvedTheme>(initialTheme);

  useEffect(() => {
    setOsTheme(initialTheme);
  }, [initialTheme]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;

    void listenEvent<SystemThemeChangedPayload>('settings:system_theme_changed', (payload) => {
      if (!cancelled) {
        setOsTheme(payload.osTheme);
      }
    }).then((fn) => {
      if (cancelled) {
        fn();
      } else {
        unlisten = fn;
      }
    });

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  return osTheme;
}
