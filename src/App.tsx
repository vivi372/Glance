import { useEffect, useMemo, useRef, useState } from 'react';
import { useFeedbackStore } from '@shared/api/feedbackStore';
import { listenEvent } from '@shared/api/tauriClient';
import type { AppErrorDto } from '@shared/types/ipc';
import type { Unit6PublishingBindings } from '@shared/types/publishingBindings';
import { FeedbackHost } from '@shared/ui/FeedbackHost';
import GlancePublishing from './components/GlancePublishing';
import { useBrowserShellLifecycle } from './features/browser/containers/BrowserShellContainer';
import { useDockNavigation } from './features/browser/hooks/useDockNavigation';
import { useTabSwitcher } from './features/browser/hooks/useTabSwitcher';
import { useBrowserStore } from './features/browser/store/browserStore';
import { useDownloadsLifecycle } from './features/downloads/containers/DownloadsContainer';
import { useDownloads } from './features/downloads/hooks/useDownloads';
import { useSettingsLifecycle } from './features/settings/containers/SettingsContainer';
import { useGeneralSettings } from './features/settings/hooks/useGeneralSettings';
import { usePrivacyBoostsSettings } from './features/settings/hooks/usePrivacyBoostsSettings';

/**
 * Glance 데스크톱 셸 루트 컴포넌트.
 * `browser`, `downloads`, `settings` 피처의 상태/IPC 훅을 비침습 바인딩으로 `GlancePublishing`에 연결한다.
 */
export function App() {
  const viewportRef = useRef<HTMLElement | null>(null);
  const [activeUrl, setActiveUrl] = useState<string | undefined>(undefined);
  const [isOverlayOpen, setIsOverlayOpen] = useState(false);

  const tabs = useBrowserStore((s) => s.tabs);
  const setInternalModalOpen = useBrowserStore((s) => s.setInternalModalOpen);

  useBrowserShellLifecycle({ viewportRef, activeUrl, isOverlayOpen });
  useDownloadsLifecycle();
  useSettingsLifecycle();

  const dockNav = useDockNavigation();
  const tabSwitcher = useTabSwitcher();
  const downloads = useDownloads();
  const generalSettings = useGeneralSettings();
  const privacySettings = usePrivacyBoostsSettings();

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;

    void listenEvent<AppErrorDto>('settings:keychain_unavailable', (payload) => {
      if (!cancelled) {
        useFeedbackStore.getState().showModal(payload);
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

  const bindings: Unit6PublishingBindings = useMemo(
    () => ({
      viewportRef,
      onActiveUrlChange: setActiveUrl,
      onOverlayOpenChange: setIsOverlayOpen,
      onNavigate: async (tabId, rawInput) => {
        await dockNav.navigate(rawInput, tabId);
      },
      onActivateTab: async (tabId) => {
        await tabSwitcher.activateTab(tabId);
      },
      onCloseTab: async (tabId) => {
        await tabSwitcher.closeTab(tabId);
      },
      onReopenClosedTab: async () => {
        await tabSwitcher.reopenClosedTab();
      },
      onTogglePinTab: async (tabId) => {
        await tabSwitcher.togglePinTab(tabId);
      },
      onToggleMuteTab: async (tabId) => {
        await tabSwitcher.toggleMuteTab(tabId);
      },
      onToggleTranslate: async (tabId) => {
        await dockNav.toggleTranslate(tabId);
      },
      onHistoryAction: async (tabId, action) => {
        await dockNav.runHistoryAction(action, tabId);
      },
      onToggleAlwaysOnTop: async (pinned) => {
        await dockNav.toggleAlwaysOnTop(pinned);
      },
      onUpdateSettings: async (patch) => {
        await generalSettings.updatePatch(patch);
      },
      onOpenDefaultBrowserSettings: async () => {
        await generalSettings.openDefaultBrowserSettings();
      },
      onClearBrowsingData: async (scope) => {
        await privacySettings.clearBrowsingData(scope);
      },
      onCancelDownload: async (downloadId) => {
        await downloads.cancelDownload(downloadId);
      },
      onOpenDownload: async (downloadId) => {
        await downloads.openFile(downloadId);
      },
      onOpenDownloadFolder: async (downloadId) => {
        await downloads.openFolder(downloadId);
      },
      dockDownloadProgress: downloads.dockProgress,
      resolvedTheme: generalSettings.resolvedTheme,
      syncedTabs: tabs,
      syncedDownloads: downloads.items,
      syncedSettings: generalSettings.settings,
    }),
    [
      dockNav,
      downloads,
      generalSettings,
      privacySettings,
      tabSwitcher,
      tabs,
    ],
  );

  return (
    <main data-testid="glance-shell-root" className="h-screen w-screen overflow-hidden">
      <GlancePublishing bindings={bindings} />
      <FeedbackHost onModalOpenChange={setInternalModalOpen} />
    </main>
  );
}
