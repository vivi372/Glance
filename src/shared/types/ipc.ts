/** 테마 설정 값 */
export type ThemePreference = 'system' | 'light' | 'dark';

/** 해석된 실제 테마 */
export type ResolvedTheme = 'light' | 'dark';

/** 지원 LLM 프로바이더 타입 */
export type ProviderType = 'openai_compat' | 'ollama' | 'gemini';

/** OS 장치 권한 타입 */
export type SitePermissionType = 'camera' | 'microphone' | 'geolocation' | 'notifications';

/** OS 장치 권한 결정 */
export type SitePermissionDecision = 'allow' | 'deny';

/** 자격 증명 저장 백엔드 */
export type StorageBackend = 'credential_manager' | 'encrypted_file';

/** 앱 설정 DTO */
export interface AppSettingsDto {
  theme: ThemePreference;
  dockAutoHide: boolean;
  adblockEnabled: boolean;
  adblockExceptions: string[];
  autoSwitchVision: boolean;
  defaultSearchEngine: string;
  activeProvider: ProviderType;
  activeModel: string;
  autonomousDefault: boolean;
  alwaysOnTop: boolean;
  quickTemplates: string[];
}

/** 프로바이더 설정 DTO (API 키 원문 제외) */
export interface ProviderConfigDto {
  providerType: ProviderType;
  baseUrl?: string;
  model: string;
  hasApiKey: boolean;
  isActive: boolean;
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
  providers: ProviderConfigDto[];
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
  baseUrl?: string;
  model: string;
  apiKey?: string;
}

export interface SettingsTestConnectionResponse {
  ok: boolean;
  latencyMs: number;
  message: string;
}

export interface SettingsSaveProviderRequest {
  providerType: ProviderType;
  baseUrl?: string;
  model: string;
  apiKey?: string;
  setActive: boolean;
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
  | 'copy_link';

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

export interface BrowserSetWebviewVisibilityRequest {
  visible: boolean;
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
}

/** Unit 3: 탭 그룹, 로컬 자동완성, Boosts, 리더 모드, 북마크, 방문 기록, 다운로드 */
export interface TabGroupDto {
  id: string;
  name: string;
  color: string;
  isCollapsed: boolean;
  orderIndex: number;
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
