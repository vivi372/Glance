import { useState } from 'react';
import {
  X,
  Shield,
  Key,
  Sliders,
  Keyboard,
  Code2,
} from 'lucide-react';
import { GlanceLogo } from '../../../shared/ui/GlanceLogo';
import { SettingsGeneralSection } from './SettingsGeneralSection';
import { SettingsAiSection } from './SettingsAiSection';
import { SettingsPrivacySection } from './SettingsPrivacySection';
import { SettingsBoostsSection } from './SettingsBoostsSection';
import { SettingsShortcutsSection } from './SettingsShortcutsSection';

export 
const SettingsInternalPage = ({
  isDefaultBrowser,
  setIsDefaultBrowser,
  darkMode,
  setDarkMode,
  dockAutoHide,
  setDockAutoHide,
  pinned,
  setPinned,
  primaryProvider,
  setPrimaryProvider,
  apiConfigured,
  setApiConfigured,
  visionAutoSwitch,
  setVisionAutoSwitch,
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
  syncedProviders = [],
  blockedDomains = [],
  onUpsertBlockedDomain,
  onDeleteBlockedDomain,
  sitePermissions = [],
  onUpsertSitePermission,
  onClosePage,
  showToast,
}: any) => {
  const [section, setSection] = useState('general');
  const [exceptionInput, setExceptionInput] = useState('');
  const [blockedDomainInput, setBlockedDomainInput] = useState('');
  const [permDomainInput, setPermDomainInput] = useState('');
  const [permTypeInput, setPermTypeInput] = useState('camera');
  const [permDecisionInput, setPermDecisionInput] = useState('allow');
  const [clearOpts, setClearOpts] = useState({ cookies: true, cache: true, history: false });
  const [selectedBoostId, setSelectedBoostId] = useState(boosts[0]?.id || null);
  const [boostCodeTab, setBoostCodeTab] = useState('css');

  const selectedBoost = boosts.find((b: any) => b.id === selectedBoostId) || boosts[0] || null;

  const navItems = [
    { id: 'general', label: '일반', icon: Sliders },
    { id: 'ai', label: 'AI 모델', icon: Key },
    { id: 'privacy', label: '프라이버시', icon: Shield },
    { id: 'boosts', label: 'Boosts', icon: Code2 },
    { id: 'shortcuts', label: '단축키', icon: Keyboard },
  ];

  const handleAddBoost = () => {
    const id = `boost-${Date.now()}`;
    const newBoost = {
      id,
      name: '새 사이트 스타일',
      domainPattern: 'example.com',
      isEnabled: true,
      customCss: `/* 사용자 지정 CSS */\n`,
      customJs: `// 사용자 지정 JS\n`,
    };
    setBoosts((prev: any) => [newBoost, ...prev]);
    setSelectedBoostId(id);
  };

  const updateSelectedBoost = (patch: any) => {
    if (!selectedBoost) return;
    const updated = { ...selectedBoost, ...patch };
    setBoosts((prev: any) => prev.map((b: any) => (b.id === selectedBoost.id ? updated : b)));
  };

  return (
    <div className="relative h-full flex bg-[var(--bg-surface)] text-[var(--text-primary)]">
      <button
        onClick={onClosePage}
        title="닫기 (Esc)"
        className="absolute top-4 right-5 z-10 h-8 px-2.5 rounded-lg bg-[var(--bg-subtle)]/80 hover:bg-[var(--bg-subtle)] text-[12px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors"
      >
        <span>닫기</span>
        <X className="w-3.5 h-3.5" strokeWidth={1.5} />
      </button>

      <nav className="w-44 shrink-0 p-5 space-y-1 bg-[var(--bg-sidebar)]">
        <div className="px-2.5 pb-5 pt-0.5 flex items-center">
          <GlanceLogo className="h-[19px] w-auto" />
        </div>
        {navItems.map((item) => (
          <button
            key={item.id}
            onClick={() => setSection(item.id)}
            className={`w-full flex items-center gap-2.5 px-2.5 h-8 rounded-lg text-[12.5px] font-medium transition-colors ${
              section === item.id
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] ring-1 ring-inset ring-[var(--ring-subtle)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <item.icon className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      <div className="flex-1 overflow-y-auto p-8 md:p-10 pb-24">
        <div className="max-w-2xl space-y-8">
          {section === 'general' && (
            <SettingsGeneralSection
              isDefaultBrowser={isDefaultBrowser}
              setIsDefaultBrowser={setIsDefaultBrowser}
              darkMode={darkMode}
              setDarkMode={setDarkMode}
              dockAutoHide={dockAutoHide}
              setDockAutoHide={setDockAutoHide}
              pinned={pinned}
              setPinned={setPinned}
              showToast={showToast}
            />
          )}

          {section === 'ai' && (
            <SettingsAiSection
              primaryProvider={primaryProvider}
              setPrimaryProvider={setPrimaryProvider}
              syncedProviders={syncedProviders}
              apiConfigured={apiConfigured}
              setApiConfigured={setApiConfigured}
              onTestConnection={onTestConnection}
              onSaveProvider={onSaveProvider}
              visionAutoSwitch={visionAutoSwitch}
              setVisionAutoSwitch={setVisionAutoSwitch}
            />
          )}

          {section === 'privacy' && (
            <SettingsPrivacySection
              distractionFreeEnabled={distractionFreeEnabled}
              setDistractionFreeEnabled={setDistractionFreeEnabled}
              distractionExceptions={distractionExceptions}
              setDistractionExceptions={setDistractionExceptions}
              exceptionInput={exceptionInput}
              setExceptionInput={setExceptionInput}
              blockedDomains={blockedDomains}
              blockedDomainInput={blockedDomainInput}
              setBlockedDomainInput={setBlockedDomainInput}
              onUpsertBlockedDomain={onUpsertBlockedDomain}
              onDeleteBlockedDomain={onDeleteBlockedDomain}
              sitePermissions={sitePermissions}
              permDomainInput={permDomainInput}
              setPermDomainInput={setPermDomainInput}
              permTypeInput={permTypeInput}
              setPermTypeInput={setPermTypeInput}
              permDecisionInput={permDecisionInput}
              setPermDecisionInput={setPermDecisionInput}
              onUpsertSitePermission={onUpsertSitePermission}
              clearOpts={clearOpts}
              setClearOpts={setClearOpts}
              onClearBrowsingData={onClearBrowsingData}
            />
          )}

          {section === 'boosts' && (
            <SettingsBoostsSection
              boosts={boosts}
              setBoosts={setBoosts}
              setSelectedBoostId={setSelectedBoostId}
              selectedBoost={selectedBoost}
              boostCodeTab={boostCodeTab}
              setBoostCodeTab={setBoostCodeTab}
              handleAddBoost={handleAddBoost}
              updateSelectedBoost={updateSelectedBoost}
              onUpsertBoost={onUpsertBoost}
              onDeleteBoost={onDeleteBoost}
              showToast={showToast}
            />
          )}

          {section === 'shortcuts' && <SettingsShortcutsSection />}
        </div>
      </div>
    </div>
  );
};
