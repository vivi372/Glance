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
import { useDockNavigation } from './features/browser/hooks/useDockNavigation';
import { useTabSwitcher } from './features/browser/hooks/useTabSwitcher';
import { useBrowserStore } from './features/browser/store/browserStore';
import { useDownloadsLifecycle } from './features/downloads/containers/DownloadsContainer';
import { useDownloads } from './features/downloads/hooks/useDownloads';
import { useSettingsLifecycle } from './features/settings/containers/SettingsContainer';
import { useGeneralSettings } from './features/settings/hooks/useGeneralSettings';
import { usePrivacyBoostsSettings } from './features/settings/hooks/usePrivacyBoostsSettings';
import { useProviderSettings } from './features/settings/hooks/useProviderSettings';
import { useSettingsStore } from './features/settings/store/settingsStore';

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
  const groups = useBrowserStore((s) => s.groups);
  const splitState = useBrowserStore((s) => s.splitState);
  const boosts = useBrowserStore((s) => s.boosts);
  const readerContent = useBrowserStore((s) => s.readerContent);
  const miniPreview = useBrowserStore((s) => s.miniPreview);
  const errorByTab = useBrowserStore((s) => s.errorByTab);
  const translatedByTab = useBrowserStore((s) => s.translatedByTab);
  const audibleByTab = useBrowserStore((s) => s.audibleByTab);
  const zoomByTab = useBrowserStore((s) => s.zoomByTab);
  const findResult = useBrowserStore((s) => s.findResult);
  const providers = useSettingsStore((s) => s.providers);
  const blockedDomains = useSettingsStore((s) => s.blockedDomains);
  const sitePermissions = useSettingsStore((s) => s.sitePermissions);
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
      isTauri: isTauriRuntime(),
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
      onToggleSplitView: (enabled, splitTabId, splitRatio, focusedPane) =>
        guardTauri(() => dockNav.toggleSplitView(enabled, splitTabId, focusedPane, splitRatio)),
      onToggleAlwaysOnTop: (pinned) => guardTauri(() => dockNav.toggleAlwaysOnTop(pinned)),
      onFindInPage: (tabId, query, forward) =>
        guardTauri(() => browserApi.findInPage(tabId, query, forward)),
      onSetZoom: (tabId, zoomFactor) => guardTauri(() => dockNav.setZoom(zoomFactor, tabId)),
      onPrintPage: (tabId) => guardTauri(() => browserApi.printPage(tabId)),
      onSavePage: (tabId) => guardTauri(() => browserApi.savePage(tabId, 'page')),
      onOpenPreview: (url) =>
        guardTauri(async () => {
          const res = await browserApi.openPreview(url);
          useBrowserStore.getState().setMiniPreview({ previewId: res.previewId, url: res.url });
        }),
      onClosePreview: () => {
        useBrowserStore.getState().setMiniPreview(null);
        guardTauri(() => browserApi.closePreview());
      },
      onPromotePreview: () => {
        useBrowserStore.getState().setMiniPreview(null);
        guardTauri(async () => {
          await browserApi.promotePreview();
          await tabSwitcher.refreshTabs();
        });
      },
      onOpenReader: (tabId) =>
        guardTauri(async () => {
          const content = await browserApi.getReaderContent(tabId);
          useBrowserStore.getState().setReaderView(tabId, content);
        }),
      onCloseReader: () => {
        useBrowserStore.getState().setReaderView(null, null);
      },
      onOpenExternal: (url) => guardTauri(() => browserApi.openExternal(url)),
      onGetTabThumbnails: async () => {
        if (!isTauriRuntime()) return {};
        const res = await browserApi.getTabThumbnails({ suppressAutoFeedback: true });
        return res.thumbnails;
      },
      onUpsertGroup: (req) => guardTauri(() => tabSwitcher.upsertGroup(req)),
      onDeleteGroup: (groupId) => guardTauri(() => tabSwitcher.deleteGroup(groupId)),
      onAssignTabGroup: (tabId, groupId) =>
        guardTauri(() => tabSwitcher.assignTabGroup(tabId, groupId)),
      onUpsertBoost: (req) =>
        guardTauri(async () => {
          await browserApi.upsertBoost(req);
          const list = await browserApi.listBoosts({ suppressAutoFeedback: true });
          useBrowserStore.getState().setBoosts(list.items);
        }),
      onDeleteBoost: (id) =>
        guardTauri(async () => {
          await browserApi.deleteBoost(id);
          const list = await browserApi.listBoosts({ suppressAutoFeedback: true });
          useBrowserStore.getState().setBoosts(list.items);
        }),
      onUpsertBlockedDomain: (domainPattern, isEnabled = true) =>
        guardTauri(() => privacySettings.upsertBlockedDomain(domainPattern, isEnabled)),
      onDeleteBlockedDomain: (id) => guardTauri(() => privacySettings.deleteBlockedDomain(id)),
      onUpsertSitePermission: (domain, permissionType, decision) =>
        guardTauri(() => privacySettings.upsertSitePermission(domain, permissionType, decision)),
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
      onClearDownloadHistory: () => guardTauri(() => downloads.clearHistory()),
      dockDownloadProgress: downloads.dockProgress,
      resolvedTheme: generalSettings.resolvedTheme,
      errorByTab,
      translatedByTab,
      audibleByTab,
      zoomByTab,
      findResult,
      readerContent,
      miniPreview,
      syncedTabs: tabs,
      syncedGroups: groups,
      syncedSplitState: splitState,
      syncedBoosts: boosts,
      syncedProviders: providers,
      syncedBlockedDomains: blockedDomains,
      syncedSitePermissions: sitePermissions,
      syncedDownloads: downloads.items,
      syncedSettings: generalSettings.settings,
    }),
    [
      audibleByTab,
      blockedDomains,
      boosts,
      dockNav,
      downloads,
      errorByTab,
      findResult,
      generalSettings,
      groups,
      miniPreview,
      privacySettings,
      providerSettings,
      providers,
      readerContent,
      sitePermissions,
      splitState,
      tabSwitcher,
      tabs,
      translatedByTab,
      zoomByTab,
    ],
  );

  return (
    <main data-testid="glance-shell-root" className="h-screen w-screen overflow-hidden">
      <GlancePublishing bindings={bindings} />
      <FeedbackHost onModalOpenChange={setInternalModalOpen} />
    </main>
  );
}
