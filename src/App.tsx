import { useEffect, useMemo, useRef, useState } from 'react';
import { useFeedbackStore } from '@shared/api/feedbackStore';
import { listenEvent } from '@shared/api/tauriClient';
import type { AppErrorDto } from '@shared/types/ipc';
import type { Unit6PublishingBindings } from '@shared/types/publishingBindings';
import { FeedbackHost } from '@shared/ui/FeedbackHost';
import { isTauriRuntime } from '@shared/utils/runtime';
import GlancePublishing from './components/GlancePublishing';
import { browserApi } from './features/browser/api/browserApi';
import { useBrowserShellLifecycle } from './features/browser/containers/BrowserShellContainer';
import { useBrowserShortcuts } from './features/browser/hooks/useBrowserShortcuts';
import { useDockNavigation } from './features/browser/hooks/useDockNavigation';
import { useTabSwitcher } from './features/browser/hooks/useTabSwitcher';
import { useBrowserStore } from './features/browser/store/browserStore';
import { useDownloadsLifecycle } from './features/downloads/containers/DownloadsContainer';
import { useDownloads } from './features/downloads/hooks/useDownloads';
import { useSettingsLifecycle } from './features/settings/containers/SettingsContainer';
import { useGeneralSettings } from './features/settings/hooks/useGeneralSettings';
import { usePrivacyBoostsSettings } from './features/settings/hooks/usePrivacyBoostsSettings';
import { useProviderSettings } from './features/settings/hooks/useProviderSettings';

/**
 * Tauri 런타임에서만 IPC 액션을 실행하고 브라우저 프리뷰에서는 안전하게 무시한다.
 */
function guardTauri(fn: () => Promise<unknown>): void {
  if (!isTauriRuntime()) {
    return;
  }
  void fn().catch(() => {});
}

/**
 * Glance 데스크톱 셸 루트 컴포넌트.
 * `browser`, `downloads`, `settings` 피처의 상태/IPC 훅을 비침습 바인딩으로 `GlancePublishing`에 연결한다.
 */
export function App() {
  const viewportRef = useRef<HTMLElement | null>(null);
  const [activeUrl, setActiveUrl] = useState<string | undefined>(undefined);
  const [isOverlayOpen, setIsOverlayOpen] = useState(false);

  const tabs = useBrowserStore((s) => s.tabs);
  const activeTabId = useBrowserStore((s) => s.activeTabId);
  const errorByTab = useBrowserStore((s) => s.errorByTab);
  const setInternalModalOpen = useBrowserStore((s) => s.setInternalModalOpen);

  useBrowserShellLifecycle({ viewportRef, activeUrl, isOverlayOpen });
  useDownloadsLifecycle();
  useSettingsLifecycle();

  const dockNav = useDockNavigation();
  const tabSwitcher = useTabSwitcher();
  const downloads = useDownloads();
  const generalSettings = useGeneralSettings();
  const providerSettings = useProviderSettings();
  const privacySettings = usePrivacyBoostsSettings();

  useBrowserShortcuts(
    {
      onNewTab: () => guardTauri(() => tabSwitcher.createTab()),
      onCloseTab: () => {
        if (activeTabId) guardTauri(() => tabSwitcher.closeTab(activeTabId));
      },
      onReopenClosedTab: () => guardTauri(() => tabSwitcher.reopenClosedTab()),
      onReload: () => {
        if (activeTabId) guardTauri(() => dockNav.runHistoryAction('reload', activeTabId));
      },
      onHistoryBack: () => {
        if (activeTabId) guardTauri(() => dockNav.runHistoryAction('back', activeTabId));
      },
      onHistoryForward: () => {
        if (activeTabId) guardTauri(() => dockNav.runHistoryAction('forward', activeTabId));
      },
      onOpenDownloads: () => {
        if (activeTabId) guardTauri(() => dockNav.navigate('glance://downloads', activeTabId));
      },
      onPrint: () => {
        if (activeTabId) guardTauri(() => browserApi.printPage(activeTabId));
      },
      onSavePage: () => {
        if (activeTabId) guardTauri(() => browserApi.savePage(activeTabId, 'page'));
      },
    },
    isTauriRuntime(),
  );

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
      onNavigate: (tabId, rawInput) => guardTauri(() => dockNav.navigate(rawInput, tabId)),
      onActivateTab: (tabId) => guardTauri(() => tabSwitcher.activateTab(tabId)),
      onCreateTab: (url, groupId) => guardTauri(() => tabSwitcher.createTab(url, groupId)),
      onCloseTab: (tabId) => guardTauri(() => tabSwitcher.closeTab(tabId)),
      onReopenClosedTab: () => guardTauri(() => tabSwitcher.reopenClosedTab()),
      onTogglePinTab: (tabId) => guardTauri(() => tabSwitcher.togglePinTab(tabId)),
      onToggleMuteTab: (tabId) => guardTauri(() => tabSwitcher.toggleMuteTab(tabId)),
      onToggleTranslate: (tabId) => guardTauri(() => dockNav.toggleTranslate(tabId)),
      onHistoryAction: (tabId, action) => guardTauri(() => dockNav.runHistoryAction(action, tabId)),
      onToggleSplitView: (enabled, splitTabId, splitRatio) =>
        guardTauri(() => dockNav.toggleSplitView(enabled, splitTabId, undefined, splitRatio)),
      onToggleAlwaysOnTop: (pinned) => guardTauri(() => dockNav.toggleAlwaysOnTop(pinned)),
      onGetAutocomplete: async (query) => {
        if (!isTauriRuntime()) {
          return { items: [] };
        }
        return browserApi.getAutocomplete(query, 8, { suppressAutoFeedback: true });
      },
      onUpdateSettings: (patch) => guardTauri(() => generalSettings.updatePatch(patch)),
      onOpenDefaultBrowserSettings: () =>
        guardTauri(() => generalSettings.openDefaultBrowserSettings()),
      onClearBrowsingData: (opts) => guardTauri(() => privacySettings.clearBrowsingData(opts)),
      onTestProviderConnection: (params) =>
        guardTauri(() => providerSettings.testConnection(params)),
      onSaveProvider: (params) => guardTauri(() => providerSettings.saveProvider(params)),
      onCancelDownload: (downloadId) => guardTauri(() => downloads.cancelDownload(downloadId)),
      onOpenDownload: (downloadId) => guardTauri(() => downloads.openFile(downloadId)),
      onOpenDownloadFolder: (downloadId) => guardTauri(() => downloads.openFolder(downloadId)),
      onRemoveDownload: (downloadId) => guardTauri(() => downloads.clearHistory(downloadId)),
      dockDownloadProgress: downloads.dockProgress,
      resolvedTheme: generalSettings.resolvedTheme,
      errorByTab,
      syncedTabs: tabs,
      syncedDownloads: downloads.items,
      syncedSettings: generalSettings.settings,
    }),
    [
      dockNav,
      downloads,
      errorByTab,
      generalSettings,
      privacySettings,
      providerSettings,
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
