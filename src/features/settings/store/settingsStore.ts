import { create } from 'zustand';
import type {
  AppSettingsDto,
  BlockedDomainDto,
  ProviderConfigDto,
  ResolvedTheme,
  SitePermissionDto,
} from '../../../shared/types/ipc';

export interface SettingsState {
  settings: AppSettingsDto;
  resolvedTheme: ResolvedTheme;
  providers: ProviderConfigDto[];
  blockedDomains: BlockedDomainDto[];
  sitePermissions: SitePermissionDto[];
  connectionTestResult: { ok: boolean; latencyMs: number; message: string } | null;
  isTestingConnection: boolean;
  isSavingProvider: boolean;

  hydrateSettings: (
    settings: AppSettingsDto,
    resolvedTheme: ResolvedTheme,
    providers: ProviderConfigDto[],
  ) => void;
  applySettingsUpdate: (settings: AppSettingsDto, resolvedTheme: ResolvedTheme) => void;
  setResolvedTheme: (resolvedTheme: ResolvedTheme) => void;
  setBlockedDomains: (items: BlockedDomainDto[]) => void;
  setSitePermissions: (items: SitePermissionDto[]) => void;
  setConnectionTestResult: (
    result: { ok: boolean; latencyMs: number; message: string } | null,
  ) => void;
  setIsTestingConnection: (testing: boolean) => void;
  setIsSavingProvider: (saving: boolean) => void;
  reset: () => void;
}

export const DEFAULT_APP_SETTINGS: AppSettingsDto = {
  theme: 'system',
  dockAutoHide: false,
  adblockEnabled: true,
  adblockExceptions: [],
  autoSwitchVision: true,
  defaultSearchEngine: 'google',
  activeProvider: 'openai_compat',
  activeModel: 'gpt-4o-mini',
  autonomousDefault: false,
  alwaysOnTop: false,
  quickTemplates: [],
};

export const useSettingsStore = create<SettingsState>((set) => ({
  settings: DEFAULT_APP_SETTINGS,
  resolvedTheme: 'light',
  providers: [],
  blockedDomains: [],
  sitePermissions: [],
  connectionTestResult: null,
  isTestingConnection: false,
  isSavingProvider: false,

  hydrateSettings: (settings, resolvedTheme, providers) =>
    set({ settings, resolvedTheme, providers }),

  applySettingsUpdate: (settings, resolvedTheme) => set({ settings, resolvedTheme }),

  setResolvedTheme: (resolvedTheme) => set({ resolvedTheme }),
  setBlockedDomains: (blockedDomains) => set({ blockedDomains }),
  setSitePermissions: (sitePermissions) => set({ sitePermissions }),
  setConnectionTestResult: (connectionTestResult) => set({ connectionTestResult }),
  setIsTestingConnection: (isTestingConnection) => set({ isTestingConnection }),
  setIsSavingProvider: (isSavingProvider) => set({ isSavingProvider }),

  reset: () =>
    set({
      settings: DEFAULT_APP_SETTINGS,
      resolvedTheme: 'light',
      providers: [],
      blockedDomains: [],
      sitePermissions: [],
      connectionTestResult: null,
      isTestingConnection: false,
      isSavingProvider: false,
    }),
}));
