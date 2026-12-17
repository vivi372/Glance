import { useCallback } from 'react';
import type { ProviderType } from '../../../shared/types/ipc';
import { settingsApi } from '../api/settingsApi';
import { useSettingsStore } from '../store/settingsStore';

/**
 * AI 프로바이더·모델 연결 테스트 및 자격 증명 저장을 제어한다.
 * API 키 평문은 상태 스토어에 저장하지 않고 백엔드 저장소로만 전달한다.
 */
export function useProviderSettings() {
  const settings = useSettingsStore((s) => s.settings);
  const providers = useSettingsStore((s) => s.providers);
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
    }) => {
      setIsTestingConnection(true);
      setConnectionTestResult(null);
      try {
        const res = await settingsApi.testConnection(params);
        setConnectionTestResult(res);
        return res;
      } finally {
        setIsTestingConnection(false);
      }
    },
    [setConnectionTestResult, setIsTestingConnection],
  );

  const saveProvider = useCallback(
    async (params: {
      providerType: ProviderType;
      baseUrl?: string;
      model: string;
      apiKey?: string;
      setActive: boolean;
    }) => {
      setIsSavingProvider(true);
      try {
        const saveRes = await settingsApi.saveProvider(params);
        const refreshed = await settingsApi.getAll({ suppressAutoFeedback: true });
        hydrateSettings(refreshed.settings, refreshed.resolvedTheme, refreshed.providers);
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
    providers,
    connectionTestResult,
    isTestingConnection,
    isSavingProvider,
    testConnection,
    saveProvider,
    setAutoSwitchVision,
    setAutonomousDefault,
  };
}
