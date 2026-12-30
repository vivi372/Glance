import { useMemo } from 'react';
import { getThemeVars } from '../shared/constants/designTokens';
import type { Unit6PublishingBindings } from '../shared/types/publishingBindings';
import { WebViewPaneContent } from '../features/browser/components/WebViewPaneContent';
import { SettingsInternalPage } from '../features/settings/components/SettingsInternalPage';
import { DownloadsInternalPage } from '../features/downloads/components/DownloadsInternalPage';
import { useBrowserStore } from '../features/browser/store/browserStore';
import { useAiOverlayStore } from '../features/ai_overlay/store/aiOverlayStore';
import { useSettingsStore } from '../features/settings/store/settingsStore';
import { useDownloadsStore } from '../features/downloads/store/downloadsStore';
import { useFeedbackStore } from '../shared/api/feedbackStore';
import { toShellBoost, toShellDownload } from '../features/browser/helpers/shellSelectors';

function resolveProviderType(modelName: string) {
  const lower = modelName.toLowerCase();
  if (lower.includes('claude') || lower.includes('anthropic')) return 'anthropic' as const;
  if (lower.includes('exaone')) return 'exaone' as const;
  return 'google' as const;
}

/**
 * `AppShell`의 내부 페이지(`SettingsInternalPage`, `DownloadsInternalPage`)와 웹뷰 패널 슬롯을 조립한다.
 * 모든 도메인 상태는 Zustand 스토어에서 직접 구독한다.
 */
export function useAppShellSlots(
  opts: {
    bindings?: Unit6PublishingBindings;
    browserActions: any;
    paneInteractions: any;
    richEditor: any;
    activeTab: any;
    leftTabId: string;
    splitTabId: string | null;
    focusedPane: 'left' | 'right';
    splitRatio: number;
    splitBubblePos: Record<string, { x: number; y: number } | null>;
    draggingBubblePane: string | null;
    dockMoreOpen: boolean;
    setDockMoreOpen: (v: boolean) => void;
    onOpenSplitPicker?: (pane: 'left' | 'right') => void;
    pageFullscreen?: boolean;
  },
) {
  const {
    bindings,
    browserActions,
    paneInteractions,
    richEditor,
    activeTab,
    splitTabId,
    focusedPane,
    splitRatio,
    splitBubblePos,
    draggingBubblePane,
    dockMoreOpen,
    setDockMoreOpen,
    onOpenSplitPicker,
    pageFullscreen = false,
  } = opts;

  const readerTabId = useBrowserStore((s) => s.readerTabId);
  const setReaderView = useBrowserStore((s) => s.setReaderView);
  const setMiniPreview = useBrowserStore((s) => s.setMiniPreview);
  const tabSwitcherOpen = useBrowserStore((s) => s.tabSwitcherOpen);
  const selectionPopup = useBrowserStore((s) => s.selectionPopup);
  const setSelectionPopup = useBrowserStore((s) => s.setSelectionPopup);
  const contextMenu = useBrowserStore((s) => s.contextMenu);
  const setContextMenu = useBrowserStore((s) => s.setContextMenu);
  const dockExpanded = useBrowserStore((s) => s.dockExpanded);
  const dockRevealed = useBrowserStore((s) => s.dockRevealed);
  const miniPreview = useBrowserStore((s) => s.miniPreview);
  const setBoosts = useBrowserStore((s) => s.setBoosts);
  const storeBoosts = useBrowserStore((s) => s.boosts);

  const aiStage = useAiOverlayStore((s) => s.aiStage);
  const cmdAiMode = useAiOverlayStore((s) => s.cmdAiMode);
  const aiPos = useAiOverlayStore((s) => s.aiPos);
  const resultFocused = useAiOverlayStore((s) => s.resultFocused);
  const interviewAnswers = useAiOverlayStore((s) => s.interviewAnswers);
  const capturePane = useAiOverlayStore((s) => s.capturePane);
  const captureRect = useAiOverlayStore((s) => s.captureRect);
  const capturedClip = useAiOverlayStore((s) => s.capturedClip);
  const setAiStage = useAiOverlayStore((s) => s.setAiStage);
  const setResultFocused = useAiOverlayStore((s) => s.setResultFocused);
  const setCapturePane = useAiOverlayStore((s) => s.setCapturePane);

  const settings = useSettingsStore((s) => s.settings);
  const resolvedTheme = useSettingsStore((s) => s.resolvedTheme);
  const defaultProvider = useSettingsStore((s) => s.defaultProvider);
  const visionProvider = useSettingsStore((s) => s.visionProvider);
  const blockedDomains = useSettingsStore((s) => s.blockedDomains);
  const sitePermissions = useSettingsStore((s) => s.sitePermissions);
  const applySettingsUpdate = useSettingsStore((s) => s.applySettingsUpdate);

  const downloadItems = useDownloadsStore((s) => s.items);
  const hasUnreadCompletedDownload = useDownloadsStore((s) => s.hasUnreadCompleted);
  const clearUnreadCompleted = useDownloadsStore((s) => s.clearUnreadCompleted);
  const applyDownloadUpdated = useDownloadsStore((s) => s.upsertDownload);

  const showToast = useFeedbackStore((s) => s.showShellToast);

  const darkMode = resolvedTheme === 'dark';
  const dockAutoHide = settings.dockAutoHide;
  const pinned = settings.alwaysOnTop;
  const primaryProvider = defaultProvider.model;
  const apiConfigured = defaultProvider.hasApiKey;
  const visionAutoSwitch = settings.autoSwitchVision;
  const distractionFreeEnabled = settings.adblockEnabled;
  const distractionExceptions = settings.adblockExceptions;

  const boosts = useMemo(() => storeBoosts.map(toShellBoost), [storeBoosts]);
  const downloads = useMemo(() => downloadItems.map(toShellDownload), [downloadItems]);

  const handleFocusPane = (pane: 'left' | 'right') => {
    const cur = useBrowserStore.getState().splitState;
    useBrowserStore.getState().setSplitState({ ...cur, focusedPane: pane });
    if (aiStage === 'result') setResultFocused(false);
  };

  const handleAskSelectionQuote = (text: string) => {
    const snippet = text.length > 26 ? `${text.slice(0, 26)}...` : text;
    setSelectionPopup(null);
    setAiStage('command');
    richEditor.activateAiMode('');
    setTimeout(() => richEditor.insertInlineChip('quote', `인용: ${snippet}`), 50);
    window.getSelection()?.removeAllRanges();
  };

  const handleExitReader = () => {
    void bindings?.onCloseReader?.();
    setReaderView(null, null);
  };

  const handleOpenPreviewFromMenu = (tab: any) => {
    void bindings?.onOpenPreview?.(tab.url);
    setMiniPreview({ url: tab.url });
  };

  const handleToggleReaderMode = (tabId: string) => {
    if (readerTabId === tabId) {
      void bindings?.onCloseReader?.();
      setReaderView(null, null);
    } else {
      void bindings?.onOpenReader?.(tabId);
      useBrowserStore.getState().setReaderPending(tabId);
    }
  };

  const handleAskAiFromMenu = () => {
    setAiStage('command');
    richEditor.activateAiMode('');
  };

  const handleClearData = (optsData: { clearCookies: boolean; clearCache: boolean; clearHistory: boolean }) => {
    void bindings?.onClearBrowsingData?.(optsData);
    const cleared = [
      optsData.clearCookies && '쿠키',
      optsData.clearCache && '캐시 · 썸네일',
      optsData.clearHistory && '방문 기록',
    ]
      .filter(Boolean)
      .join(', ');
    showToast(`${cleared} 데이터를 초기화했습니다.`);
  };

  const handleCancelDownload = (id: string) => {
    void bindings?.onCancelDownload?.(id);
    const existing = downloadItems.find((d) => d.id === id);
    if (existing) {
      applyDownloadUpdated({ ...existing, status: 'cancelled' });
    }
    showToast('다운로드를 취소했습니다.');
  };

  const handleOpenDownload = (dl: any) => {
    void bindings?.onOpenDownload?.(dl.id);
    showToast(`${dl.filename} 파일을 열었습니다.`);
  };

  const handleOpenFolder = (dl: any) => {
    void bindings?.onOpenDownloadFolder?.(dl.id);
    showToast(`${dl.filename}이(가) 저장된 폴더를 열었습니다.`);
  };

  const handleRemoveDownload = (id: string) => {
    void bindings?.onRemoveDownload?.(id);
    useDownloadsStore.setState((s) => ({ items: s.items.filter((d) => d.id !== id) }));
  };

  const handleClearDownloads = () => {
    void bindings?.onClearDownloadHistory?.();
    useDownloadsStore.setState((s) => ({
      items: s.items.filter((d) => d.status === 'in_progress'),
    }));
    showToast('완료된 다운로드 기록을 비웠습니다.');
  };

  const handleSetIsDefaultBrowser = (val: boolean) => {
    if (val) void bindings?.onOpenDefaultBrowserSettings?.();
  };

  const handleSetDarkMode = (val: boolean) => {
    void bindings?.onUpdateSettings?.({ theme: val ? 'dark' : 'light' });
    applySettingsUpdate({ ...settings, theme: val ? 'dark' : 'light' }, val ? 'dark' : 'light');
  };

  const handleSetDockAutoHide = (val: boolean) => {
    void bindings?.onUpdateSettings?.({ dockAutoHide: val });
    applySettingsUpdate({ ...settings, dockAutoHide: val }, resolvedTheme);
  };

  const handleSetPinned = (val: boolean) => {
    void bindings?.onToggleAlwaysOnTop?.(val);
    void bindings?.onUpdateSettings?.({ alwaysOnTop: val });
    applySettingsUpdate({ ...settings, alwaysOnTop: val }, resolvedTheme);
    useBrowserStore.getState().setAlwaysOnTop(val);
  };

  const handleSetPrimaryProvider = (val: string) => {
    void bindings?.onSaveProvider?.({ providerType: resolveProviderType(val), model: val, setActive: true });
    useSettingsStore.setState((s) => ({
      defaultProvider: { ...s.defaultProvider, model: val },
    }));
  };

  const handleSetVisionAutoSwitch = (val: boolean) => {
    void bindings?.onUpdateSettings?.({ autoSwitchVision: val });
    applySettingsUpdate({ ...settings, autoSwitchVision: val }, resolvedTheme);
  };

  const handleSetDistractionFreeEnabled = (val: boolean) => {
    void bindings?.onUpdateSettings?.({ adblockEnabled: val });
    applySettingsUpdate({ ...settings, adblockEnabled: val }, resolvedTheme);
  };

  const handleSetDistractionExceptions = (val: string[] | ((prev: string[]) => string[])) => {
    const nextList = typeof val === 'function' ? val(distractionExceptions) : val;
    void bindings?.onUpdateSettings?.({ adblockExceptions: nextList });
    applySettingsUpdate({ ...settings, adblockExceptions: nextList }, resolvedTheme);
  };

  const handleTestConnection = async (params?: {
    role?: 'default' | 'vision';
    providerType: 'google' | 'anthropic' | 'exaone';
    apiKey?: string;
  }) => {
    if (!bindings?.onTestProviderConnection) return undefined;
    const res = await bindings.onTestProviderConnection(
      params ?? {
        role: 'default',
        providerType: resolveProviderType(primaryProvider),
      },
    );
    return res ?? undefined;
  };

  const handleSaveProvider = async (params: {
    role?: 'default' | 'vision';
    providerType: 'google' | 'anthropic' | 'exaone';
    model: string;
    apiKey?: string;
    setActive: boolean;
  }) => {
    await bindings?.onSaveProvider?.(params);
    if (!params.role || params.role === 'default') {
      useSettingsStore.setState((s) => ({
        defaultProvider: {
          ...s.defaultProvider,
          model: params.model,
          hasApiKey: params.apiKey?.trim() ? true : s.defaultProvider.hasApiKey,
        },
      }));
    }
    showToast('AI 모델 설정을 저장했습니다.');
  };

  const handleUpsertBlockedDomain = (domainPattern: string, isEnabled: boolean) => {
    void bindings?.onUpsertBlockedDomain?.(domainPattern, isEnabled);
  };

  const handleUpsertSitePermission = (domain: string, permissionType: any, decision: any) => {
    void bindings?.onUpsertSitePermission?.(domain, permissionType, decision);
  };

  const resolveSettingsSection = (tabId: string) => {
    const rawUrl = useBrowserStore.getState().tabs.find((t: any) => t.id === tabId)?.url ?? '';
    const match = rawUrl.match(/(?:[?&]section=|#)(general|ai|boosts|security|shortcuts)/i);
    return (match ? match[1].toLowerCase() : 'general') as
      | 'general'
      | 'ai'
      | 'boosts'
      | 'security'
      | 'shortcuts';
  };

  const renderSettingsSlot = (tabId: string) => (
    <SettingsInternalPage
      initialSection={resolveSettingsSection(tabId)}
      theme={settings.theme}
      onChangeTheme={(theme) => {
        void bindings?.onUpdateSettings?.({ theme });
      }}
      isDefaultBrowser={false}
      setIsDefaultBrowser={handleSetIsDefaultBrowser}
      darkMode={darkMode}
      setDarkMode={handleSetDarkMode}
      dockAutoHide={dockAutoHide}
      setDockAutoHide={handleSetDockAutoHide}
      pinned={pinned}
      setPinned={handleSetPinned}
      defaultSearchEngine={settings.defaultSearchEngine ?? 'google'}
      onChangeSearchEngine={(engine) => {
        void bindings?.onUpdateSettings?.({ defaultSearchEngine: engine });
      }}
      newTabMode={settings.newTabMode ?? 'glance'}
      newTabCustomUrl={settings.newTabCustomUrl ?? ''}
      onChangeNewTabSetting={(newTabMode, newTabCustomUrl) => {
        void bindings?.onUpdateSettings?.(
          newTabCustomUrl !== undefined ? { newTabMode, newTabCustomUrl } : { newTabMode },
        );
      }}
      defaultProvider={defaultProvider}
      visionProvider={visionProvider}
      primaryProvider={primaryProvider}
      setPrimaryProvider={handleSetPrimaryProvider}
      apiConfigured={apiConfigured}
      setApiConfigured={(val: boolean) =>
        useSettingsStore.setState((s) => ({
          defaultProvider: { ...s.defaultProvider, hasApiKey: val },
        }))
      }
      visionAutoSwitch={visionAutoSwitch}
      setVisionAutoSwitch={handleSetVisionAutoSwitch}
      visionUseSameAsDefault={settings.visionUseSameAsDefault ?? true}
      setVisionUseSameAsDefault={(val) => {
        void bindings?.onUpdateSettings?.({ visionUseSameAsDefault: val });
      }}
      distractionFreeEnabled={distractionFreeEnabled}
      setDistractionFreeEnabled={handleSetDistractionFreeEnabled}
      distractionExceptions={distractionExceptions}
      setDistractionExceptions={handleSetDistractionExceptions}
      boosts={boosts}
      setBoosts={setBoosts}
      onClearBrowsingData={handleClearData}
      onTestConnection={handleTestConnection}
      onSaveProvider={handleSaveProvider}
      onUpsertBoost={(boost: any) => void bindings?.onUpsertBoost?.(boost)}
      onDeleteBoost={(id: string) => void bindings?.onDeleteBoost?.(id)}
      blockedDomains={blockedDomains}
      onUpsertBlockedDomain={handleUpsertBlockedDomain}
      onDeleteBlockedDomain={(id: string) => void bindings?.onDeleteBlockedDomain?.(id)}
      sitePermissions={sitePermissions}
      onUpsertSitePermission={handleUpsertSitePermission}
      onClosePage={() => browserActions.handleCloseTab(tabId)}
      showToast={showToast}
    />
  );

  const renderDownloadsSlot = (tabId: string) => {
    if (hasUnreadCompletedDownload) {
      clearUnreadCompleted();
    }
    return (
      <DownloadsInternalPage
        downloads={downloads}
        onTriggerSampleDownload={browserActions.triggerSampleDownload}
        onCancelDownload={handleCancelDownload}
        onOpenDownload={handleOpenDownload}
        onOpenFolder={handleOpenFolder}
        onRemoveDownload={handleRemoveDownload}
        onClearAll={handleClearDownloads}
        onClosePage={() => browserActions.handleCloseTab(tabId)}
      />
    );
  };

  const renderPane = (pane: 'left' | 'right', tab: any, paneStyle: React.CSSProperties) => (
    <WebViewPaneContent
      key={pane}
      pane={pane}
      tab={tab}
      paneStyle={paneStyle}
      paneRef={paneInteractions.getPaneRef(pane)}
      bindings={bindings}
      splitTabId={splitTabId}
      focusedPane={focusedPane}
      splitRatio={splitRatio}
      splitBubblePos={splitBubblePos}
      draggingBubblePane={draggingBubblePane}
      pinned={pinned}
      readerTabId={readerTabId}
      tabSwitcherOpen={tabSwitcherOpen}
      selectionPopup={selectionPopup}
      capturePane={capturePane}
      captureRect={captureRect}
      capturedClip={capturedClip}
      contextMenu={contextMenu}
      settingsSlot={tab.type === 'settings' ? renderSettingsSlot(tab.id) : undefined}
      downloadsSlot={tab.type === 'downloads' ? renderDownloadsSlot(tab.id) : undefined}
      onFocusPane={handleFocusPane}
      onPaneContextMenu={paneInteractions.handlePaneContextMenu}
      onPaneMouseUp={paneInteractions.handlePaneMouseUp}
      onBubbleDragStart={paneInteractions.handleBubbleDragStart}
      onSwapSplitPanes={browserActions.handleSwapSplitPanes}
      onCloseSplitPane={browserActions.handleCloseSplitPane}
      onOpenSplitPicker={onOpenSplitPicker}
      onAskSelectionQuote={handleAskSelectionQuote}
      onRefresh={browserActions.handleRefresh}
      onExitReader={handleExitReader}
      onCaptureMouseDown={paneInteractions.handleCaptureMouseDown}
      onDismissContextMenu={() => setContextMenu(null)}
      onShowToast={(msg) => showToast(msg)}
      onNewTab={browserActions.handleNewTab}
      onCloseTab={browserActions.handleCloseTab}
      onOpenPreview={handleOpenPreviewFromMenu}
      onToggleSplitMode={() => browserActions.handleToggleSplitMode()}
      onToggleTranslate={browserActions.handleToggleTranslate}
      onToggleReaderMode={handleToggleReaderMode}
      onAskAiFromMenu={handleAskAiFromMenu}
      onStartCaptureFromMenu={(p) => setCapturePane(p)}
      onOpenSettings={() => browserActions.openInternalTab('settings')}
    />
  );

  const themeVars = getThemeVars(darkMode);
  const dockVisible =
    !pageFullscreen &&
    !tabSwitcherOpen &&
    !miniPreview &&
    (!dockAutoHide || dockRevealed || dockExpanded || dockMoreOpen);
  const activeBoostCss = useMemo(
    () =>
      boosts
        .filter((b: any) => b.isEnabled && activeTab?.domain?.includes(b.domainPattern))
        .map((b: any) => b.customCss)
        .join('\n'),
    [boosts, activeTab],
  );
  const allInterviewAnswered = Boolean(
    interviewAnswers.format && interviewAnswers.depth && interviewAnswers.tone,
  );

  let aiContainerWidth = 540;
  if (aiStage === 'status') aiContainerWidth = 290;
  else if (aiStage === 'result') aiContainerWidth = 430;
  else if (cmdAiMode) aiContainerWidth = 580;

  const defaultTop = aiStage === 'status' ? 18 : 72;
  const aiPositionStyle = aiPos
    ? { left: aiPos.x, top: aiPos.y, transform: 'none' }
    : { left: '50%', top: defaultTop, transform: 'translateX(-50%)' };
  const isResultReceded = aiStage === 'result' && !resultFocused;

  const handleRootClick = () => {
    setContextMenu(null);
    setDockMoreOpen(false);
    richEditor.setMentionMenuOpen(false);
  };

  const handleCloseMiniPreview = () => {
    void bindings?.onClosePreview?.();
    setMiniPreview(null);
  };

  const handlePromoteMiniPreview = (preview: any) => {
    void bindings?.onPromotePreview?.();
    if (!bindings?.isTauri) browserActions.handleNewTab(preview);
    setMiniPreview(null);
    showToast('정식 탭으로 승격했습니다.');
  };

  return {
    renderPane,
    themeVars,
    dockVisible,
    activeBoostCss,
    allInterviewAnswered,
    aiContainerWidth,
    aiPositionStyle,
    isResultReceded,
    handleRootClick,
    handleCloseMiniPreview,
    handlePromoteMiniPreview,
  };
}
