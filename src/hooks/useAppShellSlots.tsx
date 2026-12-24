import { useMemo } from 'react';
import { getThemeVars } from '../shared/constants/designTokens';
import type { Unit6PublishingBindings } from '../shared/types/publishingBindings';
import { WebViewPaneContent } from '../features/browser/components/WebViewPaneContent';
import { SettingsInternalPage } from '../features/settings/components/SettingsInternalPage';
import { DownloadsInternalPage } from '../features/downloads/components/DownloadsInternalPage';

function resolveProviderType(modelName: string) {
  const lower = modelName.toLowerCase();
  if (lower.includes('claude') || lower.includes('anthropic')) return 'anthropic' as const;
  if (lower.includes('exaone')) return 'exaone' as const;
  return 'google' as const;
}

/**
 * `AppShell`의 내부 페이지(`SettingsInternalPage`, `DownloadsInternalPage`)와 웹뷰 패널 슬롯을 조립한다.
 */
export function useAppShellSlots(
  st: any,
  bindings: Unit6PublishingBindings | undefined,
  browserActions: any,
  paneInteractions: any,
  richEditor: any,
  onOpenSplitPicker?: (pane: 'left' | 'right') => void,
) {
  const handleFocusPane = (pane: 'left' | 'right') => {
    st.setFocusedPane(pane);
    if (st.aiStage === 'result') st.setResultFocused(false);
  };

  const handleAskSelectionQuote = (text: string) => {
    const snippet = text.length > 26 ? `${text.slice(0, 26)}...` : text;
    st.setSelectionPopup(null);
    st.setAiStage('command');
    richEditor.activateAiMode('');
    setTimeout(() => richEditor.insertInlineChip('quote', `인용: ${snippet}`), 50);
    window.getSelection()?.removeAllRanges();
  };

  const handleExitReader = () => {
    void bindings?.onCloseReader?.();
    st.setReaderTabId(null);
  };

  const handleOpenPreviewFromMenu = (tab: any) => {
    void bindings?.onOpenPreview?.(tab.url);
    st.setMiniPreview({ title: tab.title, domain: tab.domain, url: tab.url });
  };

  const handleToggleReaderMode = (tabId: string) => {
    if (st.readerTabId === tabId) {
      void bindings?.onCloseReader?.();
      st.setReaderTabId(null);
    } else {
      void bindings?.onOpenReader?.(tabId);
      st.setReaderTabId(tabId);
    }
  };

  const handleAskAiFromMenu = () => {
    st.setAiStage('command');
    richEditor.activateAiMode('');
  };

  const handleClearData = (opts: { clearCookies: boolean; clearCache: boolean; clearHistory: boolean }) => {
    void bindings?.onClearBrowsingData?.(opts);
    const cleared = [opts.clearCookies && '쿠키', opts.clearCache && '캐시 · 썸네일', opts.clearHistory && '방문 기록']
      .filter(Boolean)
      .join(', ');
    st.showToast(`${cleared} 데이터를 초기화했습니다.`);
  };

  const handleCancelDownload = (id: string) => {
    void bindings?.onCancelDownload?.(id);
    st.setDownloads((prev: any[]) => prev.map((d) => (d.id === id ? { ...d, status: 'cancelled' } : d)));
    st.showToast('다운로드를 취소했습니다.');
  };

  const handleOpenDownload = (dl: any) => {
    void bindings?.onOpenDownload?.(dl.id);
    st.showToast(`${dl.filename} 파일을 열었습니다.`);
  };

  const handleOpenFolder = (dl: any) => {
    void bindings?.onOpenDownloadFolder?.(dl.id);
    st.showToast(`${dl.filename}이(가) 저장된 폴더를 열었습니다.`);
  };

  const handleRemoveDownload = (id: string) => {
    void bindings?.onRemoveDownload?.(id);
    st.setDownloads((prev: any[]) => prev.filter((d) => d.id !== id));
  };

  const handleClearDownloads = () => {
    void bindings?.onClearDownloadHistory?.();
    st.setDownloads((prev: any[]) => prev.filter((d) => d.status === 'downloading'));
    st.showToast('완료된 다운로드 기록을 비웠습니다.');
  };

  const handleSetIsDefaultBrowser = (val: boolean) => {
    if (val) void bindings?.onOpenDefaultBrowserSettings?.();
    st.setIsDefaultBrowser(val);
  };

  const handleSetDarkMode = (val: boolean) => {
    void bindings?.onUpdateSettings?.({ theme: val ? 'dark' : 'light' });
    st.setDarkMode(val);
  };

  const handleSetDockAutoHide = (val: boolean) => {
    void bindings?.onUpdateSettings?.({ dockAutoHide: val });
    st.setDockAutoHide(val);
  };

  const handleSetPinned = (val: boolean) => {
    void bindings?.onToggleAlwaysOnTop?.(val);
    void bindings?.onUpdateSettings?.({ alwaysOnTop: val });
    st.setPinned(val);
  };

  const handleSetPrimaryProvider = (val: string) => {
    void bindings?.onSaveProvider?.({ providerType: resolveProviderType(val), model: val, setActive: true });
    st.setPrimaryProvider(val);
  };

  const handleSetVisionAutoSwitch = (val: boolean) => {
    void bindings?.onUpdateSettings?.({ autoSwitchVision: val });
    st.setVisionAutoSwitch(val);
  };

  const handleSetDistractionFreeEnabled = (val: boolean) => {
    void bindings?.onUpdateSettings?.({ adblockEnabled: val });
    st.setDistractionFreeEnabled(val);
  };

  const handleSetDistractionExceptions = (val: string[] | ((prev: string[]) => string[])) => {
    const nextList = typeof val === 'function' ? val(st.distractionExceptions) : val;
    void bindings?.onUpdateSettings?.({ adblockExceptions: nextList });
    st.setDistractionExceptions(nextList);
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
        providerType: resolveProviderType(st.primaryProvider),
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
      st.setPrimaryProvider(params.model);
      if (params.apiKey?.trim()) {
        st.setApiConfigured(true);
      }
    }
    st.showToast('AI 모델 설정을 저장했습니다.');
  };

  const handleUpsertBlockedDomain = (domainPattern: string, isEnabled: boolean) => {
    void bindings?.onUpsertBlockedDomain?.(domainPattern, isEnabled);
  };

  const handleUpsertSitePermission = (domain: string, permissionType: any, decision: any) => {
    void bindings?.onUpsertSitePermission?.(domain, permissionType, decision);
  };

  const resolveSettingsSection = (tabId: string) => {
    const rawUrl = st.tabs.find((t: any) => t.id === tabId)?.url ?? '';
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
      theme={bindings?.syncedSettings?.theme}
      onChangeTheme={(theme) => {
        void bindings?.onUpdateSettings?.({ theme });
      }}
      isDefaultBrowser={st.isDefaultBrowser}
      setIsDefaultBrowser={handleSetIsDefaultBrowser}
      darkMode={st.darkMode}
      setDarkMode={handleSetDarkMode}
      dockAutoHide={st.dockAutoHide}
      setDockAutoHide={handleSetDockAutoHide}
      pinned={st.pinned}
      setPinned={handleSetPinned}
      defaultSearchEngine={bindings?.syncedSettings?.defaultSearchEngine ?? 'google'}
      onChangeSearchEngine={(engine) => {
        void bindings?.onUpdateSettings?.({ defaultSearchEngine: engine });
      }}
      defaultProvider={bindings?.syncedDefaultProvider}
      visionProvider={bindings?.syncedVisionProvider}
      primaryProvider={st.primaryProvider}
      setPrimaryProvider={handleSetPrimaryProvider}
      apiConfigured={st.apiConfigured}
      setApiConfigured={st.setApiConfigured}
      visionAutoSwitch={st.visionAutoSwitch}
      setVisionAutoSwitch={handleSetVisionAutoSwitch}
      visionUseSameAsDefault={bindings?.syncedSettings?.visionUseSameAsDefault ?? true}
      setVisionUseSameAsDefault={(val) => {
        void bindings?.onUpdateSettings?.({ visionUseSameAsDefault: val });
      }}
      distractionFreeEnabled={st.distractionFreeEnabled}
      setDistractionFreeEnabled={handleSetDistractionFreeEnabled}
      distractionExceptions={st.distractionExceptions}
      setDistractionExceptions={handleSetDistractionExceptions}
      boosts={st.boosts}
      setBoosts={st.setBoosts}
      onClearBrowsingData={handleClearData}
      onTestConnection={handleTestConnection}
      onSaveProvider={handleSaveProvider}
      onUpsertBoost={(boost: any) => void bindings?.onUpsertBoost?.(boost)}
      onDeleteBoost={(id: string) => void bindings?.onDeleteBoost?.(id)}
      blockedDomains={bindings?.syncedBlockedDomains}
      onUpsertBlockedDomain={handleUpsertBlockedDomain}
      onDeleteBlockedDomain={(id: string) => void bindings?.onDeleteBlockedDomain?.(id)}
      sitePermissions={bindings?.syncedSitePermissions}
      onUpsertSitePermission={handleUpsertSitePermission}
      onClosePage={() => browserActions.handleCloseTab(tabId)}
      showToast={st.showToast}
    />
  );

  const renderDownloadsSlot = (tabId: string) => {
    if (bindings?.hasUnreadCompletedDownload) {
      bindings.onClearUnreadDownload?.();
    }
    return (
      <DownloadsInternalPage
      downloads={st.downloads}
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
      splitTabId={st.splitTabId}
      focusedPane={st.focusedPane}
      splitRatio={st.splitRatio}
      splitBubblePos={st.splitBubblePos}
      draggingBubblePane={st.draggingBubblePane}
      pinned={st.pinned}
      readerTabId={st.readerTabId}
      tabSwitcherOpen={st.tabSwitcherOpen}
      selectionPopup={st.selectionPopup}
      capturePane={st.capturePane}
      captureRect={st.captureRect}
      capturedClip={st.capturedClip}
      contextMenu={st.contextMenu}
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
      onDismissContextMenu={() => st.setContextMenu(null)}
      onShowToast={(msg) => st.showToast(msg)}
      onNewTab={browserActions.handleNewTab}
      onCloseTab={browserActions.handleCloseTab}
      onOpenPreview={handleOpenPreviewFromMenu}
      onToggleSplitMode={() => browserActions.handleToggleSplitMode()}
      onToggleTranslate={browserActions.handleToggleTranslate}
      onToggleReaderMode={handleToggleReaderMode}
      onAskAiFromMenu={handleAskAiFromMenu}
      onStartCaptureFromMenu={(p) => st.setCapturePane(p)}
      onOpenSettings={() => browserActions.openInternalTab('settings')}
    />
  );

  const themeVars = getThemeVars(st.darkMode);
  const dockVisible = !st.tabSwitcherOpen && !st.miniPreview && (!st.dockAutoHide || st.dockRevealed || st.dockExpanded || st.dockMoreOpen);
  const activeBoostCss = useMemo(
    () =>
      st.boosts
        .filter((b: any) => b.isEnabled && st.activeTab?.domain?.includes(b.domainPattern))
        .map((b: any) => b.customCss)
        .join('\n'),
    [st.boosts, st.activeTab],
  );
  const allInterviewAnswered = Boolean(st.interviewAnswers.format && st.interviewAnswers.depth && st.interviewAnswers.tone);

  let aiContainerWidth = 540;
  if (st.aiStage === 'status') aiContainerWidth = 290;
  else if (st.aiStage === 'result') aiContainerWidth = 430;
  else if (st.cmdAiMode) aiContainerWidth = 580;

  const defaultTop = st.aiStage === 'status' ? 18 : 72;
  const aiPositionStyle = st.aiPos
    ? { left: st.aiPos.x, top: st.aiPos.y, transform: 'none' }
    : { left: '50%', top: defaultTop, transform: 'translateX(-50%)' };
  const isResultReceded = st.aiStage === 'result' && !st.resultFocused;

  const handleRootClick = () => {
    st.setContextMenu(null);
    st.setDockMoreOpen(false);
    richEditor.setMentionMenuOpen(false);
  };

  const handleCloseMiniPreview = () => {
    void bindings?.onClosePreview?.();
    st.setMiniPreview(null);
  };

  const handlePromoteMiniPreview = (preview: any) => {
    void bindings?.onPromotePreview?.();
    if (!bindings?.isTauri) browserActions.handleNewTab(preview);
    st.setMiniPreview(null);
    st.showToast('정식 탭으로 승격했습니다.');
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
