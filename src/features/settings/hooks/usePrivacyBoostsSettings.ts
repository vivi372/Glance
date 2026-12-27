import { useCallback } from 'react';
import type { SitePermissionDecision, SitePermissionType } from '../../../shared/types/ipc';
import { settingsApi } from '../api/settingsApi';
import { useSettingsStore } from '../store/settingsStore';

/**
 * 광고 차단(Adblock), 차단 도메인 목록, 사이트 OS 권한 및 인터넷 사용 기록 삭제를 제어한다.
 */
export function usePrivacyBoostsSettings() {
  const settings = useSettingsStore((s) => s.settings);
  const blockedDomains = useSettingsStore((s) => s.blockedDomains);
  const sitePermissions = useSettingsStore((s) => s.sitePermissions);
  const applySettingsUpdate = useSettingsStore((s) => s.applySettingsUpdate);
  const setBlockedDomains = useSettingsStore((s) => s.setBlockedDomains);
  const setSitePermissions = useSettingsStore((s) => s.setSitePermissions);

  const toggleAdblock = useCallback(
    async (adblockEnabled: boolean) => {
      const res = await settingsApi.update({ adblockEnabled });
      applySettingsUpdate(res.settings, res.resolvedTheme);
      return res;
    },
    [applySettingsUpdate],
  );

  const setAdblockExceptions = useCallback(
    async (adblockExceptions: string[]) => {
      const res = await settingsApi.update({ adblockExceptions });
      applySettingsUpdate(res.settings, res.resolvedTheme);
      return res;
    },
    [applySettingsUpdate],
  );

  const refreshBlockedDomains = useCallback(async () => {
    const res = await settingsApi.listBlockedDomains();
    setBlockedDomains(res.items);
    return res.items;
  }, [setBlockedDomains]);

  const upsertBlockedDomain = useCallback(
    async (domainPattern: string, isEnabled = true) => {
      await settingsApi.upsertBlockedDomain({ domainPattern, isEnabled });
      return refreshBlockedDomains();
    },
    [refreshBlockedDomains],
  );

  const deleteBlockedDomain = useCallback(
    async (id: string) => {
      await settingsApi.deleteBlockedDomain(id);
      return refreshBlockedDomains();
    },
    [refreshBlockedDomains],
  );

  const refreshSitePermissions = useCallback(
    async (domain?: string) => {
      const res = await settingsApi.listSitePermissions(domain);
      setSitePermissions(res.items);
      return res.items;
    },
    [setSitePermissions],
  );

  const upsertSitePermission = useCallback(
    async (domain: string, permissionType: SitePermissionType, decision: SitePermissionDecision) => {
      await settingsApi.upsertSitePermission({ domain, permissionType, decision });
      return refreshSitePermissions();
    },
    [refreshSitePermissions],
  );

  const clearBrowsingData = useCallback(
    async (opts: { clearCookies: boolean; clearCache: boolean; clearHistory: boolean }) => {
      return settingsApi.clearBrowsingData(opts);
    },
    [],
  );

  return {
    settings,
    blockedDomains,
    sitePermissions,
    toggleAdblock,
    setAdblockExceptions,
    refreshBlockedDomains,
    upsertBlockedDomain,
    deleteBlockedDomain,
    refreshSitePermissions,
    upsertSitePermission,
    clearBrowsingData,
  };
}
