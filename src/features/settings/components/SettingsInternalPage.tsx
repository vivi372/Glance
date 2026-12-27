import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { GlanceLogo } from '../../../shared/ui/GlanceLogo';
import type {
  BlockedDomainDto,
  NewTabMode,
  ProviderConfigDto,
  ProviderRole,
  ProviderType,
  SitePermissionDecision,
  SitePermissionDto,
  SitePermissionType,
  ThemePreference,
} from '../../../shared/types/ipc';
import { NAV_SECTIONS, type SettingsSectionId } from './settingsConstants';
import { SlidingSegmentedControl } from './SettingsControls';
import { SettingsGeneralSection } from './SettingsGeneralSection';
import { SettingsAiSection } from './SettingsAiSection';
import { SettingsSkillsSection } from './SettingsSkillsSection';
import { SettingsBoostsSection } from './SettingsBoostsSection';
import { SettingsPrivacySection } from './SettingsPrivacySection';
import { SettingsShortcutsSection } from './SettingsShortcutsSection';
import './settingsStyles.css';

interface SettingsInternalPageProps {
  initialSection?: SettingsSectionId;
  theme?: ThemePreference;
  onChangeTheme?: (theme: ThemePreference) => void;
  isDefaultBrowser: boolean;
  setIsDefaultBrowser: (val: boolean) => void;
  darkMode: boolean;
  setDarkMode: (val: boolean) => void;
  dockAutoHide: boolean;
  setDockAutoHide: (val: boolean) => void;
  pinned: boolean;
  setPinned: (val: boolean) => void;
  defaultSearchEngine?: string;
  onChangeSearchEngine?: (engine: string) => void;
  newTabMode?: NewTabMode;
  newTabCustomUrl?: string;
  onChangeNewTabSetting?: (mode: NewTabMode, customUrl?: string) => void;
  defaultProvider?: ProviderConfigDto;
  visionProvider?: ProviderConfigDto;
  primaryProvider?: string;
  setPrimaryProvider?: (val: string) => void;
  apiConfigured?: boolean;
  setApiConfigured?: (val: boolean) => void;
  visionAutoSwitch: boolean;
  setVisionAutoSwitch: (val: boolean) => void;
  visionUseSameAsDefault?: boolean;
  setVisionUseSameAsDefault?: (val: boolean) => void;
  distractionFreeEnabled: boolean;
  setDistractionFreeEnabled: (val: boolean) => void;
  distractionExceptions: string[];
  setDistractionExceptions: (items: string[]) => void;
  boosts: any[];
  setBoosts: (items: any[]) => void;
  onClearBrowsingData?: (targets: {
    clearCookies: boolean;
    clearCache: boolean;
    clearHistory: boolean;
  }) => void;
  onTestConnection?: (params: {
    role?: ProviderRole;
    providerType: ProviderType;
    apiKey?: string;
  }) => Promise<
    | {
        ok: boolean;
        latencyMs: number;
        models: Array<{ id: string; displayName: string }>;
        message: string;
      }
    | undefined
  >;
  onSaveProvider?: (params: {
    role?: ProviderRole;
    providerType: ProviderType;
    model: string;
    apiKey?: string;
    setActive: boolean;
  }) => Promise<unknown> | void;
  onUpsertBoost?: (boost: any) => void;
  onDeleteBoost?: (id: string) => void;
  blockedDomains?: BlockedDomainDto[];
  onUpsertBlockedDomain?: (domainPattern: string, isEnabled: boolean) => void;
  onDeleteBlockedDomain?: (id: string) => void;
  sitePermissions?: SitePermissionDto[];
  onUpsertSitePermission?: (
    domain: string,
    permissionType: SitePermissionType,
    decision: SitePermissionDecision,
  ) => void;
  onClosePage: () => void;
  showToast?: (msg: string) => void;
}

const FALLBACK_DEFAULT_SLOT: ProviderConfigDto = {
  providerType: 'google',
  model: 'gemini-2.5-flash',
  hasApiKey: false,
};

const FALLBACK_VISION_SLOT: ProviderConfigDto = {
  providerType: 'google',
  model: 'gemini-2.5-flash',
  hasApiKey: false,
};

/**
 * 새 `glance://settings` 내부 페이지 (좌측 사이드바 없는 상단 중앙 플로팅 세그먼트 바 + 5개 섹션).
 */
export function SettingsInternalPage({
  initialSection,
  theme,
  onChangeTheme,
  isDefaultBrowser,
  setIsDefaultBrowser,
  darkMode,
  setDarkMode,
  dockAutoHide,
  setDockAutoHide,
  pinned,
  setPinned,
  defaultSearchEngine = 'google',
  onChangeSearchEngine,
  newTabMode = 'glance',
  newTabCustomUrl = '',
  onChangeNewTabSetting,
  defaultProvider = FALLBACK_DEFAULT_SLOT,
  visionProvider = FALLBACK_VISION_SLOT,
  visionAutoSwitch,
  setVisionAutoSwitch,
  visionUseSameAsDefault = true,
  setVisionUseSameAsDefault,
  distractionFreeEnabled,
  setDistractionFreeEnabled,
  distractionExceptions,
  setDistractionExceptions,
  boosts,
  setBoosts,
  onClearBrowsingData,
  onTestConnection,
  onSaveProvider,
  onUpsertBoost,
  onDeleteBoost,
  blockedDomains = [],
  onUpsertBlockedDomain,
  onDeleteBlockedDomain,
  sitePermissions = [],
  onUpsertSitePermission,
  onClosePage,
  showToast,
}: SettingsInternalPageProps) {
  const [activeSection, setActiveSection] = useState<SettingsSectionId>(
    initialSection ?? 'general',
  );
  const [sectionKey, setSectionKey] = useState(0);

  useEffect(() => {
    if (initialSection && initialSection !== activeSection) {
      setActiveSection(initialSection);
      setSectionKey((k) => k + 1);
    }
  }, [initialSection]);

  const effectiveTheme: ThemePreference = theme ?? (darkMode ? 'dark' : 'light');

  const handleSectionChange = (next: SettingsSectionId) => {
    if (next === activeSection) return;
    setActiveSection(next);
    setSectionKey((k) => k + 1);
  };

  const handleThemeChange = (next: ThemePreference) => {
    onChangeTheme?.(next);
    if (next === 'dark') setDarkMode(true);
    else if (next === 'light') setDarkMode(false);
  };

  const handleSaveProvider = async (params: {
    role: ProviderRole;
    providerType: ProviderType;
    model: string;
    apiKey?: string;
    setActive: boolean;
  }) => {
    await onSaveProvider?.(params);
    showToast?.(
      params.role === 'vision'
        ? '화면 분석 보조 모델 설정을 저장했습니다.'
        : '기본 AI 모델 설정을 저장했습니다.',
    );
  };

  const handleTestConnection = async (params: {
    role: ProviderRole;
    providerType: ProviderType;
    apiKey?: string;
  }) => {
    return onTestConnection?.(params);
  };

  return (
    <div className="glance-settings-v2 h-full w-full flex flex-col bg-[var(--bg-frame)] text-[var(--text-primary)] overflow-hidden">
      <header className="shrink-0 h-16 px-6 md:px-8 flex items-center justify-between gap-4 z-30">
        <div className="w-28 flex items-center shrink-0">
          <GlanceLogo className="h-[18px] w-auto" />
        </div>

        <div className="overflow-x-auto max-w-full py-1">
          <SlidingSegmentedControl
            variant="nav"
            value={activeSection}
            onChange={(id) => handleSectionChange(id as SettingsSectionId)}
            options={NAV_SECTIONS}
          />
        </div>

        <div className="w-28 flex items-center justify-end shrink-0">
          <button
            type="button"
            data-testid="settings-close-btn"
            onClick={onClosePage}
            title="닫기 (Esc)"
            className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            <span>닫기</span>
            <X className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto px-5 md:px-8 pt-4 pb-24">
        <div
          key={`${activeSection}-${sectionKey}`}
          className={`${activeSection === 'skills' ? 'max-w-[920px]' : 'max-w-[680px]'} mx-auto glance-section-enter`}
        >
          {activeSection === 'general' && (
            <SettingsGeneralSection
              theme={effectiveTheme}
              isDarkResolved={darkMode}
              onChangeTheme={handleThemeChange}
              dockAutoHide={dockAutoHide}
              onChangeDockAutoHide={setDockAutoHide}
              alwaysOnTop={pinned}
              onChangeAlwaysOnTop={setPinned}
              defaultSearchEngine={defaultSearchEngine}
              onChangeSearchEngine={(engine) => onChangeSearchEngine?.(engine)}
              newTabMode={newTabMode}
              newTabCustomUrl={newTabCustomUrl}
              onChangeNewTabSetting={(mode, customUrl) =>
                onChangeNewTabSetting?.(mode, customUrl)
              }
              isDefaultBrowser={isDefaultBrowser}
              onOpenDefaultBrowser={() => setIsDefaultBrowser(true)}
              onClearBrowsingData={(targets) => onClearBrowsingData?.(targets)}
            />
          )}

          {activeSection === 'ai' && (
            <SettingsAiSection
              defaultProvider={defaultProvider}
              visionProvider={visionProvider}
              autoSwitchVision={visionAutoSwitch}
              visionUseSameAsDefault={visionUseSameAsDefault}
              onChangeAutoSwitchVision={setVisionAutoSwitch}
              onChangeVisionUseSameAsDefault={(val) => setVisionUseSameAsDefault?.(val)}
              onSaveProvider={handleSaveProvider}
              onTestConnection={handleTestConnection}
            />
          )}

          {activeSection === 'skills' && <SettingsSkillsSection />}

          {activeSection === 'boosts' && (
            <SettingsBoostsSection
              adblockEnabled={distractionFreeEnabled}
              onChangeAdblockEnabled={setDistractionFreeEnabled}
              adblockExceptions={distractionExceptions}
              onChangeAdblockExceptions={setDistractionExceptions}
              boosts={boosts}
              onUpsertBoost={(boost) => {
                if (onUpsertBoost) {
                  onUpsertBoost(boost);
                } else {
                  setBoosts(
                    boost.id
                      ? boosts.map((b) => (b.id === boost.id ? { ...b, ...boost } : b))
                      : [...boosts, { ...boost, id: `boost-${Date.now()}` }],
                  );
                }
              }}
              onDeleteBoost={(id) => {
                if (onDeleteBoost) {
                  onDeleteBoost(id);
                } else {
                  setBoosts(boosts.filter((b) => b.id !== id));
                }
              }}
            />
          )}

          {activeSection === 'security' && (
            <SettingsPrivacySection
              blockedDomains={blockedDomains}
              onUpsertBlockedDomain={(pattern, enabled) =>
                onUpsertBlockedDomain?.(pattern, enabled)
              }
              onDeleteBlockedDomain={(id) => onDeleteBlockedDomain?.(id)}
              sitePermissions={sitePermissions}
              onUpsertSitePermission={(domain, permType, decision) =>
                onUpsertSitePermission?.(domain, permType, decision)
              }
            />
          )}

          {activeSection === 'shortcuts' && <SettingsShortcutsSection />}
        </div>
      </main>
    </div>
  );
}
