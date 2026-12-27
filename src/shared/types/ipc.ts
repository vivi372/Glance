/** 테마 설정 값 */
export type ThemePreference = 'system' | 'light' | 'dark';

/** 해석된 실제 테마 */
export type ResolvedTheme = 'light' | 'dark';

/** 지원 LLM 프로바이더 타입 (3종 고정) */
export type ProviderType = 'google' | 'anthropic' | 'exaone';

/** 연결 테스트에서 반환되는 모델 옵션 DTO */
export interface ModelOptionDto {
  id: string;
  displayName: string;
}

/** AI 모델 슬롯 역할 */
export type ProviderRole = 'default' | 'vision';

/** OS 장치 권한 타입 */
export type SitePermissionType = 'camera' | 'microphone' | 'geolocation' | 'notifications';

/** OS 장치 권한 결정 */
export type SitePermissionDecision = 'allow' | 'deny';

export interface ImportSourceDto {
  browserId: string;
  browserName: string;
  profileDir: string;
  profileName: string;
  hasBookmarks: boolean;
  hasHistory: boolean;
}

export interface BrowserImportRequest {
  browserId: string;
  profileDir: string;
  importBookmarks: boolean;
  importHistory: boolean;
}

export interface BrowserImportResult {
  bookmarksImported: number;
  bookmarksSkipped: number;
  historyImported: number;
  historySkipped: number;
}

/** 자격 증명 저장 백엔드 */
export type StorageBackend = 'credential_manager' | 'encrypted_file';

export type NewTabMode = 'glance' | 'naver' | 'google' | 'custom';

/** 앱 설정 DTO */
export interface AppSettingsDto {
  theme: ThemePreference;
  dockAutoHide: boolean;
  adblockEnabled: boolean;
  adblockExceptions: string[];
  autoSwitchVision: boolean;
  visionUseSameAsDefault: boolean;
  defaultSearchEngine: string;
  newTabMode: NewTabMode;
  newTabCustomUrl: string;
  activeProvider: ProviderType;
  activeModel: string;
  autonomousDefault: boolean;
  alwaysOnTop: boolean;
  quickTemplates: string[];
}

/** 프로바이더 슬롯 설정 DTO (API 키 원문 제외) */
export interface ProviderConfigDto {
  providerType: ProviderType;
  model: string;
  hasApiKey: boolean;
  lastLatencyMs?: number;
}

/** 차단 도메인 DTO */
export interface BlockedDomainDto {
  id: string;
  domainPattern: string;
  isEnabled: boolean;
  createdAt: string;
}

/** 도메인별 OS 권한 예외 DTO */
export interface SitePermissionDto {
  id: string;
  domain: string;
  permissionType: SitePermissionType;
  decision: SitePermissionDecision;
  updatedAt: string;
}

/** 표준 백엔드 에러 응답 */
export interface AppErrorDto {
  code: string;
  message: string;
}

/** IPC 요청/응답 타입 */
export interface SettingsGetAllResponse {
  settings: AppSettingsDto;
  resolvedTheme: ResolvedTheme;
  defaultProvider: ProviderConfigDto;
  visionProvider: ProviderConfigDto;
}

export interface SettingsUpdateRequest {
  patch: Partial<AppSettingsDto>;
}

export interface SettingsUpdateResponse {
  settings: AppSettingsDto;
  resolvedTheme: ResolvedTheme;
}

export interface SettingsTestConnectionRequest {
  providerType: ProviderType;
  apiKey?: string;
  role?: ProviderRole;
}

export interface SettingsTestConnectionResponse {
  ok: boolean;
  latencyMs: number;
  models: ModelOptionDto[];
  message: string;
}

export interface SettingsSaveProviderRequest {
  providerType: ProviderType;
  model: string;
  apiKey?: string;
  setActive: boolean;
  role?: ProviderRole;
}

export interface SettingsSaveProviderResponse {
  saved: boolean;
  storageBackend: StorageBackend;
}

export interface SettingsOpenDefaultBrowserResponse {
  opened: boolean;
}

export interface SecurityListBlockedDomainsResponse {
  items: BlockedDomainDto[];
}

export interface SecurityUpsertBlockedDomainRequest {
  domainPattern: string;
  isEnabled: boolean;
}

export interface SecurityUpsertBlockedDomainResponse {
  item: BlockedDomainDto;
}

export interface SecurityDeleteBlockedDomainRequest {
  id: string;
}

export interface SecurityDeleteBlockedDomainResponse {
  success: boolean;
}

export interface SettingsListSitePermissionsRequest {
  domain?: string;
}

export interface SettingsListSitePermissionsResponse {
  items: SitePermissionDto[];
}

export interface SettingsUpsertSitePermissionRequest {
  domain: string;
  permissionType: SitePermissionType;
  decision: SitePermissionDecision;
}

export interface SettingsUpsertSitePermissionResponse {
  item: SitePermissionDto;
}

/** 실시간 이벤트 Payload */
export interface SystemThemeChangedPayload {
  osTheme: ResolvedTheme;
}

/** Unit 2: 브라우저 멀티 웹뷰 및 오버레이 창 DTO */
export type FocusedPane = 'left' | 'right';
export type HistoryActionType = 'back' | 'forward' | 'reload' | 'stop';
export type OverlayWindowMode = 'hidden' | 'command_bar' | 'status_bar' | 'markdown_overlay';
export type ContextMenuActionType =
  | 'new_tab'
  | 'preview'
  | 'reader_mode'
  | 'split_view'
  | 'print'
  | 'save_page'
  | 'save_image'
  | 'open_external'
  | 'open_settings'
  | 'copy_link'
  | 'translate'
  | 'close_tab'
  | 'history_back'
  | 'history_forward'
  | 'reload';

export interface TabDto {
  id: string;
  groupId?: string;
  url: string;
  title: string;
  orderIndex: number;
  isActive: boolean;
  isSleeping: boolean;
  isPinned: boolean;
  isMuted: boolean;
  lastActiveAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface SplitStateDto {
  enabled: boolean;
  activeTabId?: string;
  splitTabId?: string;
  focusedPane: FocusedPane;
  splitRatio: number;
}

export interface BrowserActivateTabRequest {
  tabId: string;
}

export interface BrowserActivateTabResponse {
  tab: TabDto;
}

export interface BrowserNavigateRequest {
  tabId: string;
  input: string;
}

export interface BrowserNavigateResponse {
  resolvedUrl: string;
}

export interface BrowserToggleTranslateRequest {
  tabId: string;
}

export interface BrowserToggleTranslateResponse {
  resolvedUrl: string;
  isTranslated: boolean;
}

export interface BrowserSetSplitViewRequest {
  enabled: boolean;
  splitTabId?: string;
  focusedPane?: FocusedPane;
  splitRatio?: number;
}

export interface BrowserSetSplitViewResponse {
  splitState: SplitStateDto;
}

export interface BrowserOpenPreviewRequest {
  url: string;
}

export interface BrowserOpenPreviewResponse {
  previewId: string;
  url: string;
}

export interface BrowserSuccessResponse {
  success: boolean;
}

export interface BrowserPromotePreviewResponse {
  tab: TabDto;
}

export interface BrowserHistoryActionRequest {
  tabId: string;
  action: HistoryActionType;
}

export interface BrowserSetZoomRequest {
  tabId: string;
  zoomFactor: number;
}

export interface BrowserSetZoomResponse {
  zoomFactor: number;
}

export interface BrowserSetViewportBoundsRequest {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BrowserSetModalOverlayRequest {
  open: boolean;
}

export interface BrowserSetReaderOpenRequest {
  tabId: string | null;
}

export interface BrowserStateSnapshotPayload {
  tabs: TabDto[];
  groups: TabGroupDto[];
  activeTabId: string | null;
  splitState: SplitStateDto;
  readerTabId: string | null;
  preview: { previewId: string; url: string } | null;
  canGoBackByTab: Record<string, boolean>;
  canGoForwardByTab: Record<string, boolean>;
  parentTabIdByTab?: Record<string, string>;
}

export interface BrowserToggleAlwaysOnTopRequest {
  pinned: boolean;
}

export interface BrowserToggleAlwaysOnTopResponse {
  pinned: boolean;
}

export interface AiSetOverlayWindowRequest {
  mode: OverlayWindowMode;
  opacity?: number;
}

export interface BrowserTabStateChangedPayload {
  tabId: string;
  isActive: boolean;
  isSleeping: boolean;
  isPinned: boolean;
  isMuted: boolean;
  isAudible: boolean;
  focusedPane?: FocusedPane;
}

export interface BrowserNavigationUpdatedPayload {
  tabId: string;
  url: string;
  title: string;
  isLoading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  isTranslated?: boolean;
  errorMessage?: string;
}

export interface BrowserWebviewCrashedPayload {
  tabId: string;
  reason: string;
}

export interface BrowserContextMenuActionPayload {
  tabId: string;
  action: ContextMenuActionType;
  linkUrl?: string;
  imageUrl?: string;
  originX?: number;
  originY?: number;
}

/** Unit 3: 탭 그룹, 로컬 자동완성, Boosts, 리더 모드, 북마크, 방문 기록, 다운로드 */
export interface TabGroupDto {
  id: string;
  name: string;
  color: string;
  isCollapsed: boolean;
  orderIndex: number;
  lastActiveTabId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BookmarkDto {
  id: string;
  url: string;
  title: string;
  createdAt: string;
}

export interface HistoryDto {
  id: string;
  url: string;
  title: string;
  visitCount: number;
  lastVisitedAt: string;
}

export type DownloadStatus = 'in_progress' | 'completed' | 'failed' | 'cancelled';

export interface DownloadDto {
  id: string;
  tabId?: string;
  url: string;
  fileName: string;
  savePath: string;
  totalBytes?: number;
  receivedBytes: number;
  status: DownloadStatus;
  errorMessage?: string;
  startedAt: string;
  completedAt?: string;
}

export interface SiteBoostDto {
  id: string;
  domainPattern: string;
  customCss: string;
  customJs: string;
  isEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AutocompleteItemDto {
  kind: 'tab' | 'bookmark' | 'history' | 'search';
  url: string;
  title: string;
}

export interface ReaderContentDto {
  title: string;
  contentHtml: string;
  byline?: string;
  siteName?: string;
}

export interface RefineReaderRequest {
  tabId: string;
  requestId: string;
  title: string;
  byline?: string;
  siteName?: string;
  contentHtml: string;
}

export interface RefineReaderResponse {
  refinedTitle: string;
  refinedContentHtml: string;
  removedCount: number;
  usedFallback: boolean;
  notice?: string;
}

export interface CursorPageResponse<T> {
  items: T[];
  hasMore: boolean;
  nextCursor: string | null;
}

export interface BrowserFindResultPayload {
  tabId: string;
  activeMatch: number;
  totalMatches: number;
}

export interface DownloadsUpdatedPayload {
  download: DownloadDto;
}

/** Unit 4: 컨텍스트 수집, 4중 보안, 단일 세션, 인터뷰, 플랜 모드, LLM 스트리밍 */
export interface ChatSessionDto {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessageDto {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant' | 'tool' | 'system';
  content: string;
  attachmentsJson?: string;
  isAborted: boolean;
  createdAt: string;
}

export type OverlayState =
  | 'Launcher'
  | 'Interviewing'
  | 'Planning'
  | 'Protected'
  | 'Collecting'
  | 'StatusBar'
  | 'StreamingOverlay'
  | 'ErrorOrAborted'
  | 'Idle';

export type WebviewActingState = 'Idle' | 'Acting' | 'HITL';

export type ExecutionMode = 'confirm' | 'autonomous' | 'full_auto_afk';

export interface AiGetActiveSessionResponse {
  session: ChatSessionDto;
  isConfigured: boolean;
  isAutonomous: boolean;
  executionMode?: ExecutionMode;
}

export interface AiResetSessionResponse {
  session: ChatSessionDto;
}

export interface AiSendMessageRequest {
  sessionId: string;
  tabId: string;
  text: string;
  quoteText?: string;
  regionCropBase64?: string;
  mentionedTabIds?: string[];
  useVision?: boolean;
  skipInterview?: boolean;
  planMode?: boolean;
  skillSlug?: string;
  usePopup?: boolean;
}

export interface AiSendMessageResponse {
  taskId: string;
  userMessageId: string;
}

export interface AiSubmitInterviewRequest {
  taskId: string;
  answers: Record<string, string>;
}

export interface AiAcceptedResponse {
  accepted: boolean;
}

export interface AiResolvePlanRequest {
  taskId: string;
  action: 'execute' | 'revise' | 'cancel';
  selectedStepIds?: string[];
  revisionPrompt?: string;
}

export interface AiGrantSensitiveOverrideRequest {
  tabId: string;
}

export interface AiGrantSensitiveOverrideResponse {
  granted: boolean;
}

export interface AiAbortTaskRequest {
  taskId: string;
}

export interface AiAbortTaskResponse {
  aborted: boolean;
}

export interface AiSkillSaveRequestedPayload {
  taskId: string;
  slug: string;
  name: string;
  description: string;
  prompt: string;
  targetUrls: string[];
  usePlanMode: boolean;
  alreadyExists: boolean;
}

export interface SkillDefinition {
  id: string;
  slug: string;
  name: string;
  description: string;
  prompt: string;
  targetUrls: string[];
  usePlanMode: boolean;
  updatedAt: number;
  lastUsedAt?: number | null;
  useCount: number;
}

export interface UpsertSkillInput {
  id?: string;
  slug: string;
  name: string;
  description: string;
  prompt: string;
  targetUrls: string[];
  usePlanMode: boolean;
  overwriteBySlug?: boolean;
}

export interface AiSetAutonomousModeRequest {
  enabled: boolean;
  executionMode?: ExecutionMode;
}

export interface AiSetAutonomousModeResponse {
  enabled: boolean;
  executionMode?: ExecutionMode;
}

export interface BrowserSelectionAskedPayload {
  tabId: string;
  selectedText: string;
}

export interface BrowserRegionCapturedPayload {
  tabId: string;
  cropImageBase64: string;
  width: number;
  height: number;
}

export interface AiStatusChangedPayload {
  taskId: string;
  sessionId: string;
  tabId: string;
  overlayState: OverlayState;
  webviewState: WebviewActingState;
  protectionReason?: string;
  switchedModel?: {
    provider: string;
    model: string;
    reason: 'visual_keyword' | 'dom_limit' | 'vision_fallback' | 'region_capture';
  };
}

export interface AiInterviewQuestionDto {
  id: string;
  prompt: string;
  options: { value: string; label: string }[];
}

export interface AiInterviewRequestedPayload {
  taskId: string;
  reason?: 'clarification' | 'unexpected_blocker';
  questions: AiInterviewQuestionDto[];
}

export interface AiPlanStepDto {
  id: string;
  order: number;
  title: string;
  description?: string;
  targetTabId?: string;
  included: boolean;
}

export interface AiPlanProposedPayload {
  taskId: string;
  steps: AiPlanStepDto[];
}

export interface AiPlanStepUpdatedPayload {
  taskId: string;
  stepId: string;
  status: 'pending' | 'running' | 'completed' | 'skipped' | 'aborted' | 'failed';
}

export interface AiStreamChunkPayload {
  taskId: string;
  sessionId: string;
  messageId: string;
  delta: string;
}

export interface AiTaskFinishedPayload {
  taskId: string;
  sessionId: string;
  messageId: string;
  outcome: 'completed' | 'aborted' | 'error';
  stoppedStepId?: string;
  inlineError?: {
    code: string;
    message: string;
    actionType?: 'open_settings' | 'retry';
  };
}

/** Unit 5 예약 IPC 스키마 */
export interface HitlResolveActionRequest {
  taskId: string;
  actionId: string;
  decision: 'approve' | 'reject';
  modifiedText?: string;
  rejectReason?: string;
}

export interface AiToolStepPayload {
  taskId: string;
  step: number;
  maxSteps: number;
  toolName: string;
  status: 'running' | 'succeeded' | 'retrying' | 'failed';
  detail?: string;
}

export interface AiCursorMovedPayload {
  taskId: string;
  tabId: string;
  x: number;
  y: number;
  actionType: 'move' | 'click' | 'type';
  targetLabel?: string;
}

export interface HitlApprovalRequestedPayload {
  taskId: string;
  actionId: string;
  tabId: string;
  toolName: 'click_element' | 'type_text' | 'press_key' | 'select_option';
  targetTag: string;
  targetLabel: string;
  cursorCoord: { x: number; y: number };
  inputValue?: string;
  forcedBySecurity: boolean;
  securityReason?: string;
  riskTier?: string;
  routeToOverlay?: boolean;
}

export interface AiPopupSessionDto {
  popupWebviewId: string;
  url: string;
  title: string;
}

export interface AiPopupChangedPayload {
  open: boolean;
  popupWebviewId?: string;
  url?: string;
  title?: string;
}

export interface HitlAbortedByUserPayload {
  taskId: string;
  tabId: string;
  trigger: 'webview_input' | 'abort_button' | 'esc';
}
