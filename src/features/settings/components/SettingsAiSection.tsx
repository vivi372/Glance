import { useEffect, useMemo, useRef, useState } from 'react';
import type { ProviderType, SettingsTestConnectionResponse } from '../../../shared/types/ipc';

type ProviderOption = 'k-exaone' | 'openai_compat' | 'ollama' | 'gemini';

const EXAONE_DEFAULT_BASE_URL = 'https://api.exaone.ai/v1';

const OPTION_TO_PROVIDER_TYPE: Record<ProviderOption, ProviderType> = {
  'k-exaone': 'openai_compat',
  openai_compat: 'openai_compat',
  ollama: 'ollama',
  gemini: 'gemini',
};

const MODEL_PRESETS: Record<ProviderOption, string[]> = {
  'k-exaone': ['k-exaone'],
  openai_compat: ['gpt-4o-mini', 'Claude 3.7 Sonnet'],
  ollama: ['llama3.2', 'qwen2.5:14b', 'gemma3'],
  gemini: ['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.8-flash'],
};

function inferProviderOption(provider?: {
  providerType?: string;
  model?: string;
  baseUrl?: string;
} | null): ProviderOption {
  const pType = provider?.providerType as ProviderType | undefined;
  if (pType === 'ollama') return 'ollama';
  if (pType === 'gemini') return 'gemini';
  const modelLower = provider?.model?.trim().toLowerCase() ?? '';
  if (
    modelLower === 'k-exaone' ||
    modelLower === 'k-exaone 2.5' ||
    provider?.baseUrl?.includes('api.exaone.ai')
  ) {
    return 'k-exaone';
  }
  return pType === 'openai_compat' ? 'openai_compat' : 'k-exaone';
}

function normalizeSavedModel(opt: ProviderOption, rawModel?: string): string {
  const trimmed = rawModel?.trim() ?? '';
  if (opt === 'k-exaone' && (!trimmed || trimmed.toLowerCase() === 'k-exaone 2.5')) {
    return MODEL_PRESETS['k-exaone'][0];
  }
  return trimmed || MODEL_PRESETS[opt][0];
}

/**
 * `glance://settings` 내 AI 모델 BYOK 설정(프로바이더·엔드포인트·모델·API 키 저장 및 연결 테스트) 섹션.
 */
export function SettingsAiSection({
  primaryProvider,
  syncedProviders = [],
  apiConfigured,
  onTestConnection,
  onSaveProvider,
  visionAutoSwitch,
  setVisionAutoSwitch,
}: any) {
  const activeSaved = useMemo(
    () => syncedProviders.find((p: any) => p.isActive) ?? syncedProviders[0] ?? null,
    [syncedProviders],
  );

  const [providerOption, setProviderOption] = useState<ProviderOption>(() =>
    inferProviderOption(activeSaved),
  );
  const providerType = OPTION_TO_PROVIDER_TYPE[providerOption];
  const [baseUrl, setBaseUrl] = useState<string>(() => {
    const opt = inferProviderOption(activeSaved);
    if (opt === 'k-exaone') return activeSaved?.baseUrl || EXAONE_DEFAULT_BASE_URL;
    if (opt === 'gemini') return '';
    return activeSaved?.baseUrl || (opt === 'ollama' ? 'http://localhost:11434' : '');
  });
  const [model, setModel] = useState<string>(() => {
    const opt = inferProviderOption(activeSaved);
    return normalizeSavedModel(opt, activeSaved?.model);
  });
  const [apiKey, setApiKey] = useState<string>('');
  const [isTesting, setIsTesting] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [testResult, setTestResult] = useState<SettingsTestConnectionResponse | null>(null);

  const initializedFromSavedRef = useRef(false);

  useEffect(() => {
    if (!activeSaved || initializedFromSavedRef.current) return;
    initializedFromSavedRef.current = true;
    const opt = inferProviderOption(activeSaved);
    setProviderOption(opt);
    if (opt === 'k-exaone') {
      setBaseUrl(activeSaved.baseUrl || EXAONE_DEFAULT_BASE_URL);
    } else if (opt === 'gemini') {
      setBaseUrl('');
    } else {
      setBaseUrl(activeSaved.baseUrl || (opt === 'ollama' ? 'http://localhost:11434' : ''));
    }
    setModel(normalizeSavedModel(opt, activeSaved.model));
  }, [activeSaved, primaryProvider]);

  const selectedSaved = syncedProviders.find((p: any) => p.providerType === providerType);
  const hasSavedKey = Boolean(selectedSaved?.hasApiKey || (selectedSaved?.isActive && apiConfigured));
  const canSave = Boolean(model.trim()) && (providerType === 'ollama' || Boolean(apiKey.trim()) || hasSavedKey);
  const showBaseUrlInput = providerOption === 'openai_compat' || providerOption === 'ollama';

  const handleProviderOptionChange = (nextOption: ProviderOption) => {
    setProviderOption(nextOption);
    setTestResult(null);
    const nextType = OPTION_TO_PROVIDER_TYPE[nextOption];
    const matched = syncedProviders.find((p: any) => p.providerType === nextType);
    if (nextOption === 'k-exaone') {
      setModel(
        matched?.model?.toLowerCase() === 'k-exaone' ? matched.model : MODEL_PRESETS['k-exaone'][0],
      );
      setBaseUrl(EXAONE_DEFAULT_BASE_URL);
    } else if (nextOption === 'gemini') {
      setModel(matched?.model || MODEL_PRESETS.gemini[0]);
      setBaseUrl('');
    } else if (nextOption === 'ollama') {
      setModel(matched?.model || MODEL_PRESETS.ollama[0]);
      setBaseUrl(matched?.baseUrl || 'http://localhost:11434');
    } else {
      const isSavedExaone =
        matched?.model?.toLowerCase() === 'k-exaone' || matched?.baseUrl?.includes('api.exaone.ai');
      setModel(!isSavedExaone && matched?.model ? matched.model : MODEL_PRESETS.openai_compat[0]);
      setBaseUrl(!isSavedExaone && matched?.baseUrl ? matched.baseUrl : '');
    }
  };

  const resolveEffectiveBaseUrl = () => {
    if (providerOption === 'k-exaone') return EXAONE_DEFAULT_BASE_URL;
    if (providerOption === 'gemini') return undefined;
    return baseUrl.trim() || undefined;
  };

  const handleRunTest = async () => {
    if (!onTestConnection || !model.trim()) return;
    setIsTesting(true);
    setTestResult(null);
    try {
      const res = await onTestConnection({
        providerType,
        baseUrl: resolveEffectiveBaseUrl(),
        model: model.trim(),
        apiKey: apiKey.trim() || undefined,
      });
      if (res) {
        setTestResult(res);
      }
    } finally {
      setIsTesting(false);
    }
  };

  const handleSave = async () => {
    if (!onSaveProvider || !canSave) return;
    setIsSaving(true);
    try {
      await onSaveProvider({
        providerType,
        baseUrl: resolveEffectiveBaseUrl(),
        model: model.trim(),
        apiKey: apiKey.trim() || undefined,
        setActive: true,
      });
      setApiKey('');
    } catch {
      // 에러 피드백은 공통 IPC 래퍼(TOAST/MODAL)에서 처리
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="max-w-lg space-y-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-[16px] font-semibold tracking-[-0.02em]">AI 모델</h1>
        <span
          data-testid="ai-provider-status-badge"
          className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap ${
            hasSavedKey
              ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] ring-1 ring-inset ring-[var(--ring-subtle)]'
              : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
          }`}
        >
          {hasSavedKey ? '등록됨' : '미등록'}
        </span>
      </div>

      <div className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-[13px] font-medium">프로바이더 유형</p>
            <p className="text-[11.5px] text-[var(--text-muted)]">
              K-EXAONE 2.5, 커스텀 OpenAI 호환, 로컬 Ollama 또는 Google Gemini 선택
            </p>
          </div>
          <select
            aria-label="프로바이더 유형"
            value={providerOption}
            onChange={(e) => handleProviderOptionChange(e.target.value as ProviderOption)}
            className="h-8 px-3 rounded-lg bg-[var(--bg-subtle)] text-[12.5px] ring-1 ring-inset ring-[var(--ring-subtle)] focus:outline-none"
          >
            <option value="k-exaone">K-EXAONE 2.5</option>
            <option value="openai_compat">커스텀 OpenAI 호환</option>
            <option value="ollama">로컬 Ollama</option>
            <option value="gemini">Google Gemini</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="block text-[13px] font-medium" htmlFor="byok-model-input">
            모델명
          </label>
          <input
            id="byok-model-input"
            type="text"
            list="glance-byok-model-presets"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="예: k-exaone, gemini-helium"
            className="w-full h-9 px-3 rounded-lg bg-[var(--bg-subtle)] text-[12.5px] ring-1 ring-inset ring-[var(--ring-subtle)] focus:outline-none"
          />
          <datalist id="glance-byok-model-presets">
            {MODEL_PRESETS[providerOption].map((preset) => (
              <option key={preset} value={preset} />
            ))}
          </datalist>
        </div>

        {showBaseUrlInput && (
          <div className="space-y-1.5">
            <label className="block text-[13px] font-medium" htmlFor="byok-baseurl-input">
              엔드포인트 URL (선택)
            </label>
            <input
              id="byok-baseurl-input"
              type="url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder={
                providerOption === 'ollama'
                  ? 'http://localhost:11434'
                  : 'https://api.openai.com/v1 (기본값 사용 시 비워두기)'
              }
              className="w-full h-9 px-3 rounded-lg bg-[var(--bg-subtle)] text-[12.5px] ring-1 ring-inset ring-[var(--ring-subtle)] focus:outline-none"
            />
          </div>
        )}

        <div className="space-y-1.5">
          <label className="block text-[13px] font-medium" htmlFor="byok-apikey-input">
            API 키
          </label>
          <input
            id="byok-apikey-input"
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={
              hasSavedKey
                ? '저장된 키가 있습니다 (변경 시에만 새로 입력)'
                : 'API 키를 입력하세요'
            }
            className="w-full h-9 px-3 rounded-lg bg-[var(--bg-subtle)] text-[12.5px] ring-1 ring-inset ring-[var(--ring-subtle)] focus:outline-none"
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          {onTestConnection && (
            <button
              type="button"
              onClick={() => void handleRunTest()}
              disabled={isTesting || !model.trim()}
              className="h-8 px-3.5 rounded-lg bg-[var(--bg-subtle)] text-[var(--text-primary)] text-[12px] font-medium whitespace-nowrap shrink-0 hover:opacity-85 disabled:opacity-40"
            >
              {isTesting ? '테스트 중...' : '연결 테스트'}
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={isSaving || !canSave}
            className="h-8 px-4 rounded-lg bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium whitespace-nowrap shrink-0 hover:opacity-90 disabled:opacity-40"
          >
            {isSaving ? '저장 중...' : '저장'}
          </button>
        </div>

        {testResult && (
          <div
            data-testid="byok-test-result"
            className={`px-3 py-2 rounded-lg text-[12px] ring-1 ring-inset ${
              testResult.ok
                ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] ring-[var(--ring-subtle)]'
                : 'bg-red-500/10 text-[var(--status-danger)] ring-[var(--status-danger)]/30'
            }`}
          >
            {testResult.ok
              ? `연결 성공 (${testResult.latencyMs}ms): ${testResult.message}`
              : testResult.message}
          </div>
        )}

        <div className="flex items-center justify-between gap-4 pt-2 border-t border-[var(--ring-subtle)]">
          <div>
            <p className="text-[13px] font-medium">화면 분석 모드 자동 전환</p>
            <p className="text-[11.5px] text-[var(--text-muted)]">
              차트·이미지 질문이나 영역 캡처 시 시각 분석 모드로 자동 전환합니다.
            </p>
          </div>
          <input
            type="checkbox"
            checked={visionAutoSwitch}
            onChange={(e) => setVisionAutoSwitch(e.target.checked)}
            className="w-4 h-4 accent-[var(--text-primary)]"
          />
        </div>
      </div>
    </div>
  );
}
