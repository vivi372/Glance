import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type {
  ModelOptionDto,
  ProviderConfigDto,
  ProviderRole,
  ProviderType,
} from '../../../shared/types/ipc';
import { EXAONE_FIXED_MODEL, PROVIDER_OPTIONS } from './settingsConstants';
import {
  GlanceDropdown,
  MorphingTestButton,
  RecessedInput,
  SquashSwitch,
} from './SettingsControls';

interface SettingsAiSectionProps {
  defaultProvider: ProviderConfigDto;
  visionProvider: ProviderConfigDto;
  autoSwitchVision: boolean;
  visionUseSameAsDefault: boolean;
  onChangeAutoSwitchVision: (val: boolean) => void;
  onChangeVisionUseSameAsDefault: (val: boolean) => void;
  onSaveProvider: (params: {
    role: ProviderRole;
    providerType: ProviderType;
    model: string;
    apiKey?: string;
    setActive: boolean;
  }) => Promise<unknown> | void;
  onTestConnection: (params: {
    role: ProviderRole;
    providerType: ProviderType;
    apiKey?: string;
  }) => Promise<
    { ok: boolean; latencyMs: number; models: ModelOptionDto[]; message: string } | undefined
  >;
}

/**
 * 2슬롯(default 기본 모델 / vision 화면 분석 보조 모델) AI 모델 설정 섹션.
 * - Google / Anthropic / EXAONE 3종 고정, Base URL 수동 입력 없음.
 * - 연결 테스트 성공 전까지 모델 드롭다운(EXAONE 제외)과 저장 버튼을 잠금 상태로 유지한다.
 * - 프로바이더 또는 API 키 입력값을 변경하는 즉시 잠금 상태로 복귀해 재테스트를 요구한다.
 */
export function SettingsAiSection({
  defaultProvider,
  visionProvider,
  autoSwitchVision,
  visionUseSameAsDefault,
  onChangeAutoSwitchVision,
  onChangeVisionUseSameAsDefault,
  onSaveProvider,
  onTestConnection,
}: SettingsAiSectionProps) {
  const [defaultOpen, setDefaultOpen] = useState(false);
  const [visionOpen, setVisionOpen] = useState(false);

  // default 슬롯 상태
  const [defType, setDefType] = useState<ProviderType>(defaultProvider.providerType);
  const [defModel, setDefModel] = useState(
    defaultProvider.providerType === 'exaone' ? EXAONE_FIXED_MODEL : defaultProvider.model,
  );
  const [defApiKey, setDefApiKey] = useState('');
  const [defModels, setDefModels] = useState<ModelOptionDto[]>([]);
  const [defVerified, setDefVerified] = useState(false);
  const [defTestStatus, setDefTestStatus] = useState<'idle' | 'testing' | 'success' | 'error'>(
    'idle',
  );
  const [defLatency, setDefLatency] = useState<number | null>(
    defaultProvider.lastLatencyMs ?? null,
  );
  const [defGlow, setDefGlow] = useState(false);

  // vision 슬롯 상태
  const [visType, setVisType] = useState<ProviderType>(visionProvider.providerType);
  const [visModel, setVisModel] = useState(
    visionProvider.providerType === 'exaone' ? EXAONE_FIXED_MODEL : visionProvider.model,
  );
  const [visApiKey, setVisApiKey] = useState('');
  const [visModels, setVisModels] = useState<ModelOptionDto[]>([]);
  const [visVerified, setVisVerified] = useState(false);
  const [visTestStatus, setVisTestStatus] = useState<'idle' | 'testing' | 'success' | 'error'>(
    'idle',
  );
  const [visLatency, setVisLatency] = useState<number | null>(
    visionProvider.lastLatencyMs ?? null,
  );
  const [visGlow, setVisGlow] = useState(false);

  useEffect(() => {
    setDefType(defaultProvider.providerType);
    setDefModel(
      defaultProvider.providerType === 'exaone' ? EXAONE_FIXED_MODEL : defaultProvider.model,
    );
    setDefLatency(defaultProvider.lastLatencyMs ?? null);
  }, [defaultProvider.providerType, defaultProvider.model, defaultProvider.lastLatencyMs]);

  useEffect(() => {
    setVisType(visionProvider.providerType);
    setVisModel(
      visionProvider.providerType === 'exaone' ? EXAONE_FIXED_MODEL : visionProvider.model,
    );
    setVisLatency(visionProvider.lastLatencyMs ?? null);
  }, [visionProvider.providerType, visionProvider.model, visionProvider.lastLatencyMs]);

  const handleResetLock = (role: ProviderRole) => {
    if (role === 'default') {
      setDefVerified(false);
      setDefModels([]);
      setDefTestStatus('idle');
    } else {
      setVisVerified(false);
      setVisModels([]);
      setVisTestStatus('idle');
    }
  };

  const handleChangeProvider = (role: ProviderRole, next: ProviderType) => {
    handleResetLock(role);
    if (role === 'default') {
      setDefType(next);
      setDefModel(next === 'exaone' ? EXAONE_FIXED_MODEL : '');
    } else {
      setVisType(next);
      setVisModel(next === 'exaone' ? EXAONE_FIXED_MODEL : '');
    }
  };

  const handleChangeApiKey = (role: ProviderRole, value: string) => {
    handleResetLock(role);
    if (role === 'default') {
      setDefApiKey(value);
    } else {
      setVisApiKey(value);
    }
  };

  const handleTest = async (role: ProviderRole) => {
    const isDefault = role === 'default';
    const providerType = isDefault ? defType : visType;
    const rawKey = isDefault ? defApiKey : visApiKey;
    const setStatus = isDefault ? setDefTestStatus : setVisTestStatus;
    const setLat = isDefault ? setDefLatency : setVisLatency;
    const setGlow = isDefault ? setDefGlow : setVisGlow;
    const setVerified = isDefault ? setDefVerified : setVisVerified;
    const setModels = isDefault ? setDefModels : setVisModels;
    const setModel = isDefault ? setDefModel : setVisModel;
    const currentModel = isDefault ? defModel : visModel;

    setStatus('testing');
    setVerified(false);
    try {
      const res = await onTestConnection({
        role,
        providerType,
        apiKey: rawKey.trim() || undefined,
      });
      if (res?.ok) {
        setStatus('success');
        setLat(res.latencyMs);
        const list =
          providerType === 'exaone'
            ? [{ id: EXAONE_FIXED_MODEL, displayName: 'EXAONE (k-exaone)' }]
            : res.models ?? [];
        setModels(list);
        if (providerType === 'exaone') {
          setModel(EXAONE_FIXED_MODEL);
        } else if (list.length > 0 && !list.some((m) => m.id === currentModel)) {
          setModel(list[0].id);
        }
        setVerified(true);
        setGlow(true);
        window.setTimeout(() => setGlow(false), 900);
      } else {
        setStatus('error');
        setModels([]);
        setVerified(false);
      }
    } catch {
      setStatus('error');
      setModels([]);
      setVerified(false);
    }
  };

  const handleSave = async (role: ProviderRole) => {
    const isDefault = role === 'default';
    const providerType = isDefault ? defType : visType;
    const verified = isDefault ? defVerified : visVerified;
    const model =
      providerType === 'exaone'
        ? EXAONE_FIXED_MODEL
        : (isDefault ? defModel : visModel).trim();
    const rawKey = isDefault ? defApiKey : visApiKey;
    if (!verified || !model) return;

    await onSaveProvider({
      role,
      providerType,
      model,
      apiKey: rawKey.trim() || undefined,
      setActive: isDefault,
    });
    if (isDefault) setDefApiKey('');
    else setVisApiKey('');
  };

  const renderSlotCard = (role: ProviderRole) => {
    const isDefault = role === 'default';
    const title = isDefault ? '기본 모델' : '화면 분석 보조 모델';
    const open = isDefault ? defaultOpen : visionOpen;
    const setOpen = isDefault ? setDefaultOpen : setVisionOpen;
    const providerType = isDefault ? defType : visType;
    const model = isDefault ? defModel : visModel;
    const setModel = isDefault ? setDefModel : setVisModel;
    const apiKey = isDefault ? defApiKey : visApiKey;
    const models = isDefault ? defModels : visModels;
    const verified = isDefault ? defVerified : visVerified;
    const testStatus = isDefault ? defTestStatus : visTestStatus;
    const latency = isDefault ? defLatency : visLatency;
    const glow = isDefault ? defGlow : visGlow;
    const savedSlot = isDefault ? defaultProvider : visionProvider;
    const providerLabel =
      PROVIDER_OPTIONS.find((p) => p.value === providerType)?.label ?? providerType;
    const canSave = verified && (providerType === 'exaone' || model.trim().length > 0);
    const modelOptions = models.map((m) => ({
      value: m.id,
      label: m.displayName || m.id,
    }));

    return (
      <div
        className={`rounded-[20px] p-1.5 glance-tactile-card transition-shadow ${
          glow ? 'glance-optical-glow-flash' : ''
        }`}
      >
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          data-testid={`ai-slot-toggle-${role}`}
          className="w-full px-4 py-3.5 flex items-center justify-between gap-4 text-left cursor-pointer"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="text-[13.5px] font-medium">{title}</p>
              <span
                className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium ${
                  savedSlot.hasApiKey
                    ? 'bg-[var(--accent-signal)]/12 text-[var(--accent-signal)]'
                    : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                }`}
              >
                {savedSlot.hasApiKey ? '연결됨' : '미등록'}
              </span>
            </div>
            <p className="text-[12px] text-[var(--text-muted)] mt-0.5 font-mono truncate">
              {providerLabel} ·{' '}
              {providerType === 'exaone' ? EXAONE_FIXED_MODEL : model || '모델 미선택'}
              {typeof latency === 'number' ? ` · ${latency}ms` : ''}
            </p>
          </div>
          <ChevronRight
            className={`w-4 h-4 text-[var(--text-muted)] shrink-0 transition-transform duration-300 ${
              open ? 'rotate-90' : ''
            }`}
            strokeWidth={1.5}
          />
        </button>

        <div className="glance-fold" data-open={open ? 'true' : 'false'}>
          <div>
            <div className="px-4 pb-4 pt-2 border-t border-[var(--ring-subtle)] space-y-3.5">
              <div className="flex items-center justify-between gap-4">
                <span className="text-[12.5px] text-[var(--text-muted)]">프로바이더</span>
                <GlanceDropdown
                  testId={`ai-provider-dropdown-${role}`}
                  value={providerType}
                  onChange={(next) => handleChangeProvider(role, next)}
                  options={PROVIDER_OPTIONS}
                  widthClass="w-52"
                />
              </div>

              <div className="space-y-1.5">
                <span className="text-[12px] text-[var(--text-muted)]">API 키</span>
                <RecessedInput
                  type="password"
                  value={apiKey}
                  onChange={(e) => handleChangeApiKey(role, e.target.value)}
                  placeholder={
                    savedSlot.hasApiKey
                      ? '기존 키 유지 (변경 시에만 입력)'
                      : 'API 키 입력'
                  }
                  mono
                  rightBadge={savedSlot.hasApiKey ? '저장됨' : null}
                />
              </div>

              {providerType === 'exaone' ? (
                <div className="flex items-center justify-between gap-4">
                  <span className="text-[12.5px] text-[var(--text-muted)]">모델</span>
                  <span className="px-2.5 py-1 rounded-[10px] bg-[var(--bg-subtle)] text-[12px] font-mono text-[var(--text-primary)]">
                    {EXAONE_FIXED_MODEL} (고정)
                  </span>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-4">
                  <span className="text-[12.5px] text-[var(--text-muted)]">모델</span>
                  {verified && modelOptions.length > 0 ? (
                    <GlanceDropdown
                      testId={`ai-model-dropdown-${role}`}
                      value={model}
                      onChange={setModel}
                      options={modelOptions}
                      widthClass="w-60"
                    />
                  ) : (
                    <span
                      data-testid={`ai-model-locked-${role}`}
                      className="px-2.5 py-1 rounded-[10px] bg-[var(--bg-subtle)] text-[11.5px] text-[var(--text-muted)]"
                    >
                      연결 테스트 후 선택 가능
                    </span>
                  )}
                </div>
              )}

              <div className="pt-1 flex items-center justify-end gap-2">
                <MorphingTestButton
                  testId={`ai-test-btn-${role}`}
                  status={testStatus}
                  latencyMs={latency}
                  onTest={() => void handleTest(role)}
                />
                <button
                  type="button"
                  disabled={!canSave}
                  data-testid={`ai-save-btn-${role}`}
                  onClick={() => void handleSave(role)}
                  className={`h-8 px-4 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium transition-all glance-ink-btn ${
                    canSave
                      ? 'active:scale-[0.95] cursor-pointer opacity-100'
                      : 'opacity-40 cursor-not-allowed'
                  }`}
                >
                  저장
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {renderSlotCard('default')}

      <div className="rounded-[20px] p-1.5 glance-tactile-card">
        <div className="px-4 py-3.5 flex items-center justify-between gap-4">
          <div>
            <p className="text-[13.5px] font-medium">화면 분석 자동 전환</p>
            <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
              문서 구조 한계나 영역 캡처 요청 시 시각 분석을 자동으로 수행합니다.
            </p>
          </div>
          <SquashSwitch
            checked={autoSwitchVision}
            onChange={onChangeAutoSwitchVision}
            ariaLabel="화면 분석 자동 전환"
          />
        </div>

        <div className="mx-4 h-px bg-[var(--ring-subtle)]" />

        <div className="px-4 py-3.5 flex items-center justify-between gap-4">
          <div>
            <p className="text-[13.5px] font-medium">기본 모델과 동일하게 사용</p>
            <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
              끄면 아래 화면 분석 보조 모델 슬롯을 별도로 사용합니다.
            </p>
          </div>
          <SquashSwitch
            checked={visionUseSameAsDefault}
            onChange={onChangeVisionUseSameAsDefault}
            ariaLabel="기본 모델과 동일하게 사용"
          />
        </div>
      </div>

      {!visionUseSameAsDefault && renderSlotCard('vision')}
    </div>
  );
}
