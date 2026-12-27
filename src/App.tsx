import { useEffect, useMemo, useRef, useState } from 'react';
import { useFeedbackStore } from '@shared/api/feedbackStore';
import { listenEvent } from '@shared/api/tauriClient';
import type { AppErrorDto } from '@shared/types/ipc';
import type { Unit6PublishingBindings } from '@shared/types/publishingBindings';
import { FeedbackHost } from '@shared/ui/FeedbackHost';
import { isTauriRuntime } from '@shared/utils/runtime';
import { AppShell } from './AppShell';
import { aiOverlayApi } from './features/ai_overlay/api/aiOverlayApi';
import { useAiOverlayLifecycle } from './features/ai_overlay/containers/AiOverlayContainer';
import { useAiCommandBar } from './features/ai_overlay/hooks/useAiCommandBar';
import { useAiPlanAndInterview } from './features/ai_overlay/hooks/useAiPlanAndInterview';
import { useAiOverlayStore } from './features/ai_overlay/store/aiOverlayStore';
import { browserApi } from './features/browser/api/browserApi';
import { useBrowserShellLifecycle } from './features/browser/containers/BrowserShellContainer';
import { useDockNavigation } from './features/browser/hooks/useDockNavigation';
import { useTabSwitcher } from './features/browser/hooks/useTabSwitcher';
import { useBrowserStore } from './features/browser/store/browserStore';
import { useDownloadsLifecycle } from './features/downloads/containers/DownloadsContainer';
import { useDownloads } from './features/downloads/hooks/useDownloads';
import { useHitlLifecycle } from './features/hitl/containers/HitlContainer';
import { useHitlActions } from './features/hitl/hooks/useHitlActions';
import { useSettingsLifecycle } from './features/settings/containers/SettingsContainer';
import { useGeneralSettings } from './features/settings/hooks/useGeneralSettings';
import { usePrivacyBoostsSettings } from './features/settings/hooks/usePrivacyBoostsSettings';
import { useProviderSettings } from './features/settings/hooks/useProviderSettings';

/**
 * Tauri 런타임에서만 IPC 액션을 실행하고 브라우저 프리뷰에서는 안전하게 무시한다.
 */
function guardTauri(fn: () => Promise<unknown>): Promise<void> {
  if (!isTauriRuntime()) {
    return Promise.resolve();
  }
  return Promise.resolve(fn()).then(
    () => undefined,
    () => undefined,
  );
}

/**
 * Glance 데스크톱 셸 루트 컴포넌트.
 * `browser`, `downloads`, `settings`, `ai_overlay`, `hitl` 피처의 상태/IPC 훅을 최상위 `AppShell`에 연결한다.
 */
export function App() {
  const viewportRef = useRef<HTMLElement | null>(null);
  const [activeUrl, setActiveUrl] = useState<string | undefined>(undefined);

  const activeTabId = useBrowserStore((s) => s.activeTabId);
  const effectiveActiveUrl = useBrowserStore(
    (s) => s.tabs.find((t) => t.id === s.activeTabId)?.url,
  ) ?? activeUrl;

  const dockNav = useDockNavigation();
  const tabSwitcher = useTabSwitcher();
  const downloads = useDownloads();
  const generalSettings = useGeneralSettings();

  useBrowserShellLifecycle({
    viewportRef,
    activeUrl: effectiveActiveUrl,
    dockAutoHide: generalSettings.settings.dockAutoHide,
  });
  useDownloadsLifecycle();
  useSettingsLifecycle();
  useAiOverlayLifecycle();
  useHitlLifecycle();
  const providerSettings = useProviderSettings();
  const privacySettings = usePrivacyBoostsSettings();
  const aiCommandBar = useAiCommandBar();
  const aiPlanAndInterview = useAiPlanAndInterview();
  const hitlActions = useHitlActions();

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
      onNavigate: (tabId, rawInput) => guardTauri(() => dockNav.navigate(rawInput, tabId)),
      onActivateTab: (tabId) => guardTauri(() => tabSwitcher.activateTab(tabId)),
      onCreateTab: (url, groupId) => guardTauri(() => tabSwitcher.createTab(url, groupId)),
      onCloseTab: (tabId) =>
        guardTauri(async () => {
          await tabSwitcher.closeTab(tabId);
          if (useBrowserStore.getState().readerTabId === tabId) {
            useBrowserStore.getState().setReaderView(null, null);
          }
        }),
      onReopenClosedTab: () => guardTauri(() => tabSwitcher.reopenClosedTab()),
      onTogglePinTab: (tabId) => guardTauri(() => tabSwitcher.togglePinTab(tabId)),
      onToggleMuteTab: (tabId) => guardTauri(() => tabSwitcher.toggleMuteTab(tabId)),
      onToggleTranslate: (tabId) => guardTauri(() => browserApi.toggleTranslate(tabId)),
      onHistoryAction: (tabId, action) => {
        if (action === 'back' && useBrowserStore.getState().readerTabId) {
          useBrowserStore.getState().setReaderView(null, null);
          return Promise.resolve();
        }
        return guardTauri(() => dockNav.runHistoryAction(action, tabId));
      },
      onToggleSplitView: (enabled, splitTabId, splitRatio, focusedPane) =>
        guardTauri(() => dockNav.toggleSplitView(enabled, splitTabId, focusedPane, splitRatio)),
      onToggleAlwaysOnTop: (pinned) =>
        guardTauri(async () => {
          const next = await dockNav.toggleAlwaysOnTop(pinned);
          await generalSettings.updatePatch({ alwaysOnTop: next });
          return next;
        }),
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
      onOpenReader: (tabId) => {
        useBrowserStore.getState().setReaderPending(tabId);
        return guardTauri(async () => {
          await browserApi.setReaderOpen(tabId, { suppressAutoFeedback: true });
          const content = await browserApi.getReaderContent(tabId);
          // 추출 대기 중 리더 모드가 닫혔거나 다른 탭으로 전환된 경우 지연 반영 차단
          if (useBrowserStore.getState().readerTabId !== tabId) return;
          useBrowserStore.getState().setReaderView(tabId, content);
        });
      },
      onCloseReader: () => {
        useBrowserStore.getState().setReaderView(null, null);
        void guardTauri(() => browserApi.setReaderOpen(null, { suppressAutoFeedback: true }));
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
        isTauriRuntime() ? providerSettings.testConnection(params).catch(() => undefined) : undefined,
      onSaveProvider: (params) =>
        isTauriRuntime()
          ? providerSettings.saveProvider(params).then(async (res) => {
              await aiCommandBar.refreshSession().catch(() => {});
              return res;
            })
          : undefined,
      onCancelDownload: (downloadId) => guardTauri(() => downloads.cancelDownload(downloadId)),
      onOpenDownload: (downloadId) => guardTauri(() => downloads.openFile(downloadId)),
      onOpenDownloadFolder: (downloadId) => guardTauri(() => downloads.openFolder(downloadId)),
      onRemoveDownload: (downloadId) => guardTauri(() => downloads.clearHistory(downloadId)),
      onClearDownloadHistory: () => guardTauri(() => downloads.clearHistory()),
      aiOverlay: {
        activeTaskId: null,
        isConfigured: true,
        isAutonomous: false,
        overlayState: 'Idle',
        protectionReason: null,
        switchedModel: null,
        quoteText: null,
        regionCropBase64: null,
        interviewReason: null,
        interviewQuestions: [],
        planSteps: [],
        planStepStatuses: {},
        toolSteps: [],
        streamText: '',
        stoppedStepId: null,
        inlineError: null,
        isOverlayFocused: true,
        onSendMessage: (params) => guardTauri(() => aiCommandBar.sendMessage(params)),
        onSubmitInterview: (answers) =>
          guardTauri(() => aiPlanAndInterview.submitInterview(answers)),
        onResolvePlan: (action, selectedStepIds, revisionPrompt) =>
          guardTauri(() => {
            if (action === 'execute') {
              return aiPlanAndInterview.executePlan(selectedStepIds ?? []);
            }
            if (action === 'revise') {
              return aiPlanAndInterview.revisePlan(revisionPrompt ?? '');
            }
            return aiPlanAndInterview.cancelPlan();
          }),
        onGrantSensitiveOverride: (tabId) =>
          guardTauri(() => aiCommandBar.grantSensitiveOverride(tabId)),
        onResetSession: () => guardTauri(() => aiCommandBar.resetSession()),
        onSetAutonomousMode: (enabled) =>
          guardTauri(() => aiCommandBar.setAutonomousMode(enabled)),
        onAbortTask: () => guardTauri(() => aiCommandBar.abortTask()),
        onRetryLastMessage: () => guardTauri(() => aiCommandBar.retryLastMessage()),
        onSetOverlayFocused: (focused) => useAiOverlayStore.getState().setOverlayFocused(focused),
        onSetOverlayState: (state) => {
          useAiOverlayStore.getState().setOverlayState(state);
          if (isTauriRuntime()) {
            void aiOverlayApi
              .setOverlayWindow(
                state === 'Idle'
                  ? { mode: 'hidden', opacity: 0 }
                  : { mode: 'command_bar', opacity: 0.85 },
                { suppressAutoFeedback: true },
              )
              .catch(() => {});
          }
        },
        onOpenSettings: () => {
          if (activeTabId) {
            guardTauri(() => dockNav.navigate('glance://settings', activeTabId));
          } else {
            guardTauri(() => tabSwitcher.createTab('glance://settings'));
          }
        },
      },
      hitl: {
        webviewState: 'Idle',
        cursor: null,
        pendingApproval: null,
        onApprove: (modifiedText) => guardTauri(() => hitlActions.approveAction(modifiedText)),
        onReject: (rejectReason) => guardTauri(() => hitlActions.rejectAction(rejectReason)),
        onEmergencyAbort: () =>
          guardTauri(() =>
            hitlActions.emergencyAbort(useAiOverlayStore.getState().activeTaskId ?? undefined),
          ),
      },
    }),
    [
      activeTabId,
      aiCommandBar,
      aiPlanAndInterview,
      dockNav,
      downloads,
      hitlActions,
      privacySettings,
      providerSettings,
      tabSwitcher,
    ],
  );

  return (
    <main data-testid="glance-shell-root" className="h-screen w-screen overflow-hidden">
      <AppShell bindings={bindings} />
      <FeedbackHost onModalOpenChange={(open) => useBrowserStore.getState().setInternalModalOpen(open)} />
    </main>
  );
}
