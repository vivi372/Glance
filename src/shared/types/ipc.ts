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
