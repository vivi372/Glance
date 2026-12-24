import type { MutableRefObject } from 'react';
import type {
  AiInterviewQuestionDto,
  AiInterviewRequestedPayload,
  AiPlanStepDto,
  AiPlanStepUpdatedPayload,
  AiStatusChangedPayload,
  AiTaskFinishedPayload,
  AiToolStepPayload,
  AppSettingsDto,
  AutocompleteItemDto,
  BlockedDomainDto,
  BrowserFindResultPayload,
  DownloadDto,
  FocusedPane,
  HistoryActionType,
  HitlApprovalRequestedPayload,
  OverlayState,
  ProviderConfigDto,
  ProviderRole,
  ProviderType,
  ReaderContentDto,
  ResolvedTheme,
  SiteBoostDto,
  SettingsTestConnectionResponse,
  SitePermissionDecision,
  SitePermissionDto,
  SitePermissionType,
  SplitStateDto,
  TabDto,
  TabGroupDto,
  WebviewActingState,
} from './ipc';

export interface ClearBrowsingDataOptions {
  clearCookies: boolean;
  clearCache: boolean;
  clearHistory: boolean;
}

export interface AiOverlayBindings {
  activeTaskId?: string | null;
  isConfigured: boolean;
  isAutonomous: boolean;
  overlayState: OverlayState;
  protectionReason: string | null;
  switchedModel: AiStatusChangedPayload['switchedModel'] | null;
  quoteText: string | null;
  regionCropBase64: string | null;
  interviewReason: AiInterviewRequestedPayload['reason'] | null;
  interviewQuestions: AiInterviewQuestionDto[];
  planSteps: AiPlanStepDto[];
  planStepStatuses: Record<string, AiPlanStepUpdatedPayload['status']>;
  toolSteps: AiToolStepPayload[];
  streamText: string;
  stoppedStepId: string | null;
  inlineError: AiTaskFinishedPayload['inlineError'] | null;
  isOverlayFocused: boolean;
  onSendMessage: (params: {
    tabId: string;
    text: string;
    quoteText?: string;
    regionCropBase64?: string;
    mentionedTabIds?: string[];
    planMode?: boolean;
  }) => Promise<void> | void;
  onSubmitInterview: (answers: Record<string, string>) => Promise<void> | void;
  onResolvePlan: (
    action: 'execute' | 'revise' | 'cancel',
    selectedStepIds?: string[],
    revisionPrompt?: string,
  ) => Promise<void> | void;
  onGrantSensitiveOverride: (tabId: string) => Promise<void> | void;
  onResetSession: () => Promise<void> | void;
  onSetAutonomousMode: (enabled: boolean) => Promise<void> | void;
  onAbortTask: () => Promise<void> | void;
  onRetryLastMessage: () => Promise<void> | void;
  onSetOverlayFocused: (focused: boolean) => void;
  onSetOverlayState: (state: OverlayState) => void;
  onOpenSettings: () => void;
}

export interface HitlBindings {
  webviewState: WebviewActingState;
  cursor: {
    tabId: string;
    x: number;
    y: number;
    actionType: 'move' | 'click' | 'type';
    targetLabel?: string;
  } | null;
  pendingApproval: HitlApprovalRequestedPayload | null;
  onApprove: (modifiedText?: string) => Promise<void> | void;
  onReject: (rejectReason?: string) => Promise<void> | void;
  onEmergencyAbort: () => Promise<void> | void;
}

/**
 * `AppShell` 조립부를 `features/`(`browser`, `downloads`, `settings`, `ai_overlay`, `hitl`)에
 * 비침습적으로 바인딩하기 위한 선택적 어댑터 인터페이스.
 */
export interface Unit6PublishingBindings {
  isTauri?: boolean;
  viewportRef?: MutableRefObject<HTMLElement | null>;
  onActiveUrlChange?: (url: string | undefined) => void;
  onOverlayOpenChange?: (open: boolean) => void;
  onNavigate?: (tabId: string, rawInput: string) => Promise<void> | void;
  onActivateTab?: (tabId: string) => Promise<void> | void;
  onCreateTab?: (url?: string, groupId?: string) => Promise<void> | void;
  onCloseTab?: (tabId: string) => Promise<void> | void;
  onReopenClosedTab?: () => Promise<void> | void;
  onTogglePinTab?: (tabId: string) => Promise<void> | void;
  onToggleMuteTab?: (tabId: string) => Promise<void> | void;
  onToggleTranslate?: (tabId: string) => Promise<void> | void;
  onHistoryAction?: (tabId: string, action: HistoryActionType) => Promise<void> | void;
  onToggleSplitView?: (
    enabled: boolean,
    splitTabId?: string,
    splitRatio?: number,
    focusedPane?: FocusedPane,
  ) => Promise<void> | void;
  onToggleAlwaysOnTop?: (pinned: boolean) => Promise<void> | void;
  onFindInPage?: (tabId: string, query: string, forward?: boolean) => Promise<void> | void;
  onSetZoom?: (tabId: string, zoomFactor: number) => Promise<void> | void;
  onPrintPage?: (tabId: string) => Promise<void> | void;
  onSavePage?: (tabId: string) => Promise<void> | void;
  onOpenPreview?: (url: string) => Promise<void> | void;
  onClosePreview?: () => Promise<void> | void;
  onPromotePreview?: () => Promise<void> | void;
  onOpenReader?: (tabId: string) => Promise<void> | void;
  onCloseReader?: () => void;
  onOpenExternal?: (url: string) => Promise<void> | void;
  onGetTabThumbnails?: () => Promise<Record<string, string>> | void;
  onUpsertGroup?: (req: {
    id?: string;
    name: string;
    color: string;
    isCollapsed?: boolean;
  }) => Promise<void> | void;
  onDeleteGroup?: (groupId: string) => Promise<void> | void;
  onAssignTabGroup?: (tabId: string, groupId: string | null) => Promise<void> | void;
  onUpsertBoost?: (req: {
    id?: string;
    domainPattern: string;
    customCss: string;
    customJs: string;
    isEnabled: boolean;
  }) => Promise<void> | void;
  onDeleteBoost?: (id: string) => Promise<void> | void;
  findResult?: BrowserFindResultPayload | null;
  readerContent?: ReaderContentDto | null;
  readerTabId?: string | null;
  miniPreview?: { previewId?: string; url: string; originX?: number; originY?: number } | null;
  syncedBoosts?: SiteBoostDto[];
  onGetAutocomplete?: (
    query: string,
  ) => Promise<{ inlineSuggestion?: string; items: AutocompleteItemDto[] }> | void;
  onUpdateSettings?: (patch: Partial<AppSettingsDto>) => Promise<void> | void;
  onOpenDefaultBrowserSettings?: () => Promise<void> | void;
  onUpsertBlockedDomain?: (domainPattern: string, isEnabled?: boolean) => Promise<void> | void;
  onDeleteBlockedDomain?: (id: string) => Promise<void> | void;
  onUpsertSitePermission?: (
    domain: string,
    permissionType: SitePermissionType,
    decision: SitePermissionDecision,
  ) => Promise<void> | void;
  onClearBrowsingData?: (opts: ClearBrowsingDataOptions) => Promise<void> | void;
  onTestProviderConnection?: (params: {
    role?: ProviderRole;
    providerType: ProviderType;
    apiKey?: string;
  }) => Promise<SettingsTestConnectionResponse | undefined> | void;
  onSaveProvider?: (params: {
    role?: ProviderRole;
    providerType: ProviderType;
    model: string;
    apiKey?: string;
    setActive: boolean;
  }) => Promise<unknown> | void;
  onCancelDownload?: (downloadId: string) => Promise<void> | void;
  onOpenDownload?: (downloadId: string) => Promise<void> | void;
  onOpenDownloadFolder?: (downloadId: string) => Promise<void> | void;
  onRemoveDownload?: (downloadId: string) => Promise<void> | void;
  onClearDownloadHistory?: () => Promise<void> | void;
  dockDownloadProgress?: number | null;
  hasUnreadCompletedDownload?: boolean;
  onClearUnreadDownload?: () => void;
  resolvedTheme?: ResolvedTheme;
  errorByTab?: Record<string, string | undefined>;
  loadingByTab?: Record<string, boolean>;
  translatedByTab?: Record<string, boolean>;
  audibleByTab?: Record<string, boolean>;
  zoomByTab?: Record<string, number>;
  syncedTabs?: TabDto[];
  syncedGroups?: TabGroupDto[];
  syncedSplitState?: SplitStateDto;
  syncedDefaultProvider?: ProviderConfigDto;
  syncedVisionProvider?: ProviderConfigDto;
  syncedBlockedDomains?: BlockedDomainDto[];
  syncedSitePermissions?: SitePermissionDto[];
  syncedDownloads?: DownloadDto[];
  syncedSettings?: AppSettingsDto;
  aiOverlay?: AiOverlayBindings;
  hitl?: HitlBindings;
}
