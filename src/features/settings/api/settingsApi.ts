import { invokeCommand, type InvokeOptions } from '../../../shared/api/tauriClient';
import type {
  BrowserSuccessResponse,
  SecurityDeleteBlockedDomainResponse,
  SecurityListBlockedDomainsResponse,
  SecurityUpsertBlockedDomainRequest,
  SecurityUpsertBlockedDomainResponse,
  SettingsGetAllResponse,
  SettingsListSitePermissionsResponse,
  SettingsOpenDefaultBrowserResponse,
  SettingsSaveProviderRequest,
  SettingsSaveProviderResponse,
  SettingsTestConnectionRequest,
  SettingsTestConnectionResponse,
  SettingsUpdateRequest,
  SettingsUpdateResponse,
  SettingsUpsertSitePermissionRequest,
  SettingsUpsertSitePermissionResponse,
} from '../../../shared/types/ipc';

/**
 * `settings` 및 `security` 도메인 Tauri IPC 호출 래퍼.
 * 민감한 API 키는 백엔드 저장소에만 기록되며 프론트엔드 스토어에 평문 보관하지 않는다.
 */
export const settingsApi = {
  getAll(options?: InvokeOptions<SettingsGetAllResponse>) {
    return invokeCommand<SettingsGetAllResponse>('settings_get_all', undefined, options);
  },

  update(patch: SettingsUpdateRequest['patch'], options?: InvokeOptions<SettingsUpdateResponse>) {
    return invokeCommand<SettingsUpdateResponse>('settings_update', { patch }, options);
  },

  testConnection(
    req: SettingsTestConnectionRequest,
    options?: InvokeOptions<SettingsTestConnectionResponse>,
  ) {
    return invokeCommand<SettingsTestConnectionResponse>(
      'settings_test_connection',
      {
        providerType: req.providerType,
        baseUrl: req.baseUrl,
        model: req.model,
        apiKey: req.apiKey,
        role: req.role ?? 'default',
      },
      options,
    );
  },

  saveProvider(
    req: SettingsSaveProviderRequest,
    options?: InvokeOptions<SettingsSaveProviderResponse>,
  ) {
    return invokeCommand<SettingsSaveProviderResponse>(
      'settings_save_provider',
      {
        providerType: req.providerType,
        baseUrl: req.baseUrl,
        model: req.model,
        apiKey: req.apiKey,
        setActive: req.setActive,
        role: req.role ?? 'default',
      },
      options,
    );
  },

  openDefaultBrowserSettings(options?: InvokeOptions<SettingsOpenDefaultBrowserResponse>) {
    return invokeCommand<SettingsOpenDefaultBrowserResponse>(
      'settings_open_default_browser_settings',
      undefined,
      options,
    );
  },

  listSitePermissions(
    domain?: string,
    options?: InvokeOptions<SettingsListSitePermissionsResponse>,
  ) {
    return invokeCommand<SettingsListSitePermissionsResponse>(
      'settings_list_site_permissions',
      { domain },
      options,
    );
  },

  upsertSitePermission(
    req: SettingsUpsertSitePermissionRequest,
    options?: InvokeOptions<SettingsUpsertSitePermissionResponse>,
  ) {
    return invokeCommand<SettingsUpsertSitePermissionResponse>(
      'settings_upsert_site_permission',
      {
        domain: req.domain,
        permissionType: req.permissionType,
        decision: req.decision,
      },
      options,
    );
  },

  listBlockedDomains(options?: InvokeOptions<SecurityListBlockedDomainsResponse>) {
    return invokeCommand<SecurityListBlockedDomainsResponse>(
      'security_list_blocked_domains',
      undefined,
      options,
    );
  },

  upsertBlockedDomain(
    req: SecurityUpsertBlockedDomainRequest,
    options?: InvokeOptions<SecurityUpsertBlockedDomainResponse>,
  ) {
    return invokeCommand<SecurityUpsertBlockedDomainResponse>(
      'security_upsert_blocked_domain',
      {
        domainPattern: req.domainPattern,
        isEnabled: req.isEnabled,
      },
      options,
    );
  },

  deleteBlockedDomain(id: string, options?: InvokeOptions<SecurityDeleteBlockedDomainResponse>) {
    return invokeCommand<SecurityDeleteBlockedDomainResponse>(
      'security_delete_blocked_domain',
      { id },
      options,
    );
  },

  clearBrowsingData(
    opts: { clearCookies: boolean; clearCache: boolean; clearHistory: boolean },
    options?: InvokeOptions<BrowserSuccessResponse>,
  ) {
    return invokeCommand<BrowserSuccessResponse>(
      'browser_clear_browsing_data',
      {
        clearCookies: opts.clearCookies,
        clearCache: opts.clearCache,
        clearHistory: opts.clearHistory,
      },
      options,
    );
  },
};
