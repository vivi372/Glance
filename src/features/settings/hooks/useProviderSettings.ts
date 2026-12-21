import { useCallback } from 'react';
import type { ProviderRole, ProviderType } from '../../../shared/types/ipc';
import { settingsApi } from '../api/settingsApi';
import { useSettingsStore } from '../store/settingsStore';

/**
 * AI 프로바이더·모델 2슬롯(default / vision) 연결 테스트 및 자격 증명 저장을 제어한다.
 * API 키 평문은 상태 스토어에 저장하지 않고 백엔드 저장소로만 전달한다.
 */
export function useProviderSettings() {
  const settings = useSettingsStore((s) => s.settings);
  const defaultProvider = useSettingsStore((s) => s.defaultProvider);
  const visionProvider = useSettingsStore((s) => s.visionProvider);
  const connectionTestResult = useSettingsStore((s) => s.connectionTestResult);
  const isTestingConnection = useSettingsStore((s) => s.isTestingConnection);
  const isSavingProvider = useSettingsStore((s) => s.isSavingProvider);
  const hydrateSettings = useSettingsStore((s) => s.hydrateSettings);
  const applySettingsUpdate = useSettingsStore((s) => s.applySettingsUpdate);
  const setConnectionTestResult = useSettingsStore((s) => s.setConnectionTestResult);
  const setIsTestingConnection = useSettingsStore((s) => s.setIsTestingConnection);
  const setIsSavingProvider = useSettingsStore((s) => s.setIsSavingProvider);

  const testConnection = useCallback(
    async (params: {
      providerType: ProviderType;
      baseUrl?: string;
      model: string;
      apiKey?: string;
      role?: ProviderRole;
    }) => {
      setIsTestingConnection(true);
      setConnectionTestResult(null);
      try {
        const res = await settingsApi.testConnection(params);
        setConnectionTestResult(res);
        if (res.ok) {
          const refreshed = await settingsApi.getAll({ suppressAutoFeedback: true });
          hydrateSettings(
            refreshed.settings,
            refreshed.resolvedTheme,
            refreshed.defaultProvider,
            refreshed.visionProvider,
          );
        }
        return res;
      } finally {
        setIsTestingConnection(false);
      }
    },
    [hydrateSettings, setConnectionTestResult, setIsTestingConnection],
  );

  const saveProvider = useCallback(
    async (params: {
      providerType: ProviderType;
      baseUrl?: string;
      model: string;
      apiKey?: string;
      setActive: boolean;
      role?: ProviderRole;
    }) => {
      setIsSavingProvider(true);
      try {
        const saveRes = await settingsApi.saveProvider(params);
        const refreshed = await settingsApi.getAll({ suppressAutoFeedback: true });
        hydrateSettings(
          refreshed.settings,
          refreshed.resolvedTheme,
          refreshed.defaultProvider,
          refreshed.visionProvider,
        );
        return saveRes;
      } finally {
        setIsSavingProvider(false);
      }
    },
    [hydrateSettings, setIsSavingProvider],
  );

  const setAutoSwitchVision = useCallback(
    async (autoSwitchVision: boolean) => {
      const res = await settingsApi.update({ autoSwitchVision });
      applySettingsUpdate(res.settings, res.resolvedTheme);
      return res;
    },
    [applySettingsUpdate],
  );

  const setVisionUseSameAsDefault = useCallback(
    async (visionUseSameAsDefault: boolean) => {
      const res = await settingsApi.update({ visionUseSameAsDefault });
      applySettingsUpdate(res.settings, res.resolvedTheme);
      return res;
    },
    [applySettingsUpdate],
  );

  const setAutonomousDefault = useCallback(
    async (autonomousDefault: boolean) => {
      const res = await settingsApi.update({ autonomousDefault });
      applySettingsUpdate(res.settings, res.resolvedTheme);
      return res;
    },
    [applySettingsUpdate],
  );

  return {
    settings,
    defaultProvider,
    visionProvider,
    connectionTestResult,
    isTestingConnection,
    isSavingProvider,
    testConnection,
    saveProvider,
    setAutoSwitchVision,
    setVisionUseSameAsDefault,
    setAutonomousDefault,
  };
}
