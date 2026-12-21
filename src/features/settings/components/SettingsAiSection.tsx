import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { ProviderConfigDto, ProviderRole, ProviderType } from '../../../shared/types/ipc';
import { MODEL_PRESETS, PROVIDER_OPTIONS, VISION_PRESETS } from './settingsConstants';
import {
  GlanceDropdown,
  ModelCombobox,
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
    baseUrl?: string;
    model: string;
    apiKey?: string;
    setActive: boolean;
  }) => Promise<unknown> | void;
  onTestConnection: (params: {
    role: ProviderRole;
    providerType: ProviderType;
    baseUrl?: string;
    model: string;
    apiKey?: string;
  }) => Promise<{ ok: boolean; latencyMs: number; message: string } | undefined>;
}

/**
 * 2슬롯(default 기본 모델 / vision 화면 분석 보조 모델) AI 모델 설정 섹션.
 * API 키 평문은 상태에 보관하지 않고 입력 직후 저장소로 전달하며, 빈 값 저장 시 기존 키를 보존한다.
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

  const [defType, setDefType] = useState<ProviderType>(defaultProvider.providerType);
  const [defBaseUrl, setDefBaseUrl] = useState(defaultProvider.baseUrl ?? '');
  const [defModel, setDefModel] = useState(defaultProvider.model);
  const [defApiKey, setDefApiKey] = useState('');
  const [defTestStatus, setDefTestStatus] = useState<'idle' | 'testing' | 'success' | 'error'>('idle');
  const [defLatency, setDefLatency] = useState<number | null>(defaultProvider.lastLatencyMs ?? null);
  const [defGlow, setDefGlow] = useState(false);

  const [visType, setVisType] = useState<ProviderType>(visionProvider.providerType);
  const [visBaseUrl, setVisBaseUrl] = useState(visionProvider.baseUrl ?? '');
  const [visModel, setVisModel] = useState(visionProvider.model);
  const [visApiKey, setVisApiKey] = useState('');
  const [visTestStatus, setVisTestStatus] = useState<'idle' | 'testing' | 'success' | 'error'>('idle');
  const [visLatency, setVisLatency] = useState<number | null>(visionProvider.lastLatencyMs ?? null);
  const [visGlow, setVisGlow] = useState(false);

  useEffect(() => {
    setDefType(defaultProvider.providerType);
    setDefBaseUrl(defaultProvider.baseUrl ?? '');
    setDefModel(defaultProvider.model);
    if (typeof defaultProvider.lastLatencyMs === 'number') {
      setDefLatency(defaultProvider.lastLatencyMs);
    }
  }, [defaultProvider]);

  useEffect(() => {
    setVisType(visionProvider.providerType);
    setVisBaseUrl(visionProvider.baseUrl ?? '');
    setVisModel(visionProvider.model);
    if (typeof visionProvider.lastLatencyMs === 'number') {
      setVisLatency(visionProvider.lastLatencyMs);
    }
  }, [visionProvider]);

  const pulseGlow = (role: ProviderRole) => {
    if (role === 'default') {
      setDefGlow(false);
      requestAnimationFrame(() => setDefGlow(true));
    } else {
      setVisGlow(false);
      requestAnimationFrame(() => setVisGlow(true));
    }
  };

  const handleTest = async (role: ProviderRole) => {
    const isDef = role === 'default';
    const setStatus = isDef ? setDefTestStatus : setVisTestStatus;
    const setLat = isDef ? setDefLatency : setVisLatency;
    setStatus('testing');
    try {
      const res = await onTestConnection({
        role,
        providerType: isDef ? defType : visType,
        baseUrl: (isDef ? defBaseUrl : visBaseUrl).trim() || undefined,
        model: (isDef ? defModel : visModel).trim(),
        apiKey: (isDef ? defApiKey : visApiKey).trim() || undefined,
      });
      if (res?.ok) {
        setStatus('success');
        setLat(res.latencyMs);
        pulseGlow(role);
      } else {
        setStatus('error');
      }
    } catch {
      setStatus('error');
    }
  };

  const handleSave = async (role: ProviderRole) => {
    const isDef = role === 'default';
    await onSaveProvider({
      role,
      providerType: isDef ? defType : visType,
      baseUrl: (isDef ? defBaseUrl : visBaseUrl).trim() || undefined,
      model: (isDef ? defModel : visModel).trim(),
      apiKey: (isDef ? defApiKey : visApiKey).trim() || undefined,
      setActive: isDef,
    });
    if (isDef) setDefApiKey('');
    else setVisApiKey('');
    pulseGlow(role);
  };

  const defProviderLabel =
    PROVIDER_OPTIONS.find((p) => p.value === defType)?.label ?? defType;
  const visProviderLabel =
    PROVIDER_OPTIONS.find((p) => p.value === visType)?.label ?? visType;

  return (
    <div className="space-y-4">
      {/* 슬롯 1: 기본 AI 모델 */}
      <div
        className={`rounded-[20px] p-1.5 glance-tactile-card ${
          defGlow ? 'glance-optical-glow' : ''
        }`}
      >
        <button
          type="button"
          onClick={() => setDefaultOpen((v) => !v)}
          className="w-full px-4 py-3.5 flex items-center justify-between gap-4 text-left cursor-pointer"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="text-[13.5px] font-medium">기본 모델</p>
              <span
                className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium ${
                  defaultProvider.hasApiKey || defType === 'ollama'
                    ? 'bg-[var(--accent-signal)]/12 text-[var(--accent-signal)]'
                    : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                }`}
              >
                {defaultProvider.hasApiKey || defType === 'ollama' ? '연결됨' : '미등록'}
              </span>
            </div>
            <p className="text-[12px] text-[var(--text-muted)] mt-0.5 font-mono truncate">
              {defProviderLabel} · {defModel || '모델 미설정'}
              {typeof defLatency === 'number' ? ` · ${defLatency}ms` : ''}
            </p>
          </div>
          <ChevronRight
            className={`w-4 h-4 text-[var(--text-muted)] shrink-0 transition-transform duration-300 ${
              defaultOpen ? 'rotate-90' : ''
            }`}
            strokeWidth={1.5}
          />
        </button>

        <div className="glance-fold" data-open={defaultOpen ? 'true' : 'false'}>
          <div>
            <div className="px-4 pb-4 pt-2 border-t border-[var(--ring-subtle)] space-y-3.5">
              <div className="flex items-center justify-between gap-4">
                <span className="text-[12.5px] text-[var(--text-muted)]">프로바이더</span>
                <GlanceDropdown
                  value={defType}
                  onChange={(next) => {
                    setDefType(next);
                    setDefModel(MODEL_PRESETS[next][0] ?? '');
                    setDefTestStatus('idle');
                  }}
                  options={PROVIDER_OPTIONS}
                  widthClass="w-48"
                />
              </div>

              <div className="space-y-1.5">
                <span className="text-[12px] text-[var(--text-muted)]">모델 이름</span>
                <ModelCombobox
                  value={defModel}
                  onChange={setDefModel}
                  presets={MODEL_PRESETS[defType]}
                />
              </div>

              {defType !== 'gemini' && (
                <div className="space-y-1.5">
                  <span className="text-[12px] text-[var(--text-muted)]">엔드포인트 URL (선택)</span>
                  <RecessedInput
                    value={defBaseUrl}
                    onChange={(e) => setDefBaseUrl(e.target.value)}
                    placeholder={
                      defType === 'ollama'
                        ? 'http://127.0.0.1:11434'
                        : 'https://api.openai.com/v1'
                    }
                    mono
                  />
                </div>
              )}

              {defType !== 'ollama' && (
                <div className="space-y-1.5">
                  <span className="text-[12px] text-[var(--text-muted)]">API 키</span>
                  <RecessedInput
                    type="password"
                    value={defApiKey}
                    onChange={(e) => setDefApiKey(e.target.value)}
                    placeholder={
                      defaultProvider.hasApiKey
                        ? '기존 키 유지 (변경 시에만 입력)'
                        : 'API 키 입력'
                    }
                    mono
                    rightBadge={defaultProvider.hasApiKey ? '저장됨' : null}
                  />
                </div>
              )}

              <div className="pt-1 flex items-center justify-end gap-2">
                <MorphingTestButton
                  status={defTestStatus}
                  latencyMs={defLatency}
                  onTest={() => void handleTest('default')}
                />
                <button
                  type="button"
                  onClick={() => void handleSave('default')}
                  className="h-8 px-4 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium active:scale-[0.97] transition-transform glance-ink-btn cursor-pointer"
                >
                  저장
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 자동 비전 전환 & 기본 모델 공유 스위치 */}
      <div className="rounded-[20px] p-1.5 space-y-0.5 glance-tactile-card">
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

      {/* 슬롯 2: 화면 분석 보조 모델 */}
      {!visionUseSameAsDefault && (
        <div
          className={`rounded-[20px] p-1.5 glance-tactile-card ${
            visGlow ? 'glance-optical-glow' : ''
          }`}
        >
          <button
            type="button"
            onClick={() => setVisionOpen((v) => !v)}
            className="w-full px-4 py-3.5 flex items-center justify-between gap-4 text-left cursor-pointer"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="text-[13.5px] font-medium">화면 분석 보조 모델</p>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium ${
                    visionProvider.hasApiKey || visType === 'ollama'
                      ? 'bg-[var(--accent-signal)]/12 text-[var(--accent-signal)]'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                  }`}
                >
                  {visionProvider.hasApiKey || visType === 'ollama' ? '연결됨' : '미등록'}
                </span>
              </div>
              <p className="text-[12px] text-[var(--text-muted)] mt-0.5 font-mono truncate">
                {visProviderLabel} · {visModel || '모델 미설정'}
                {typeof visLatency === 'number' ? ` · ${visLatency}ms` : ''}
              </p>
            </div>
            <ChevronRight
              className={`w-4 h-4 text-[var(--text-muted)] shrink-0 transition-transform duration-300 ${
                visionOpen ? 'rotate-90' : ''
              }`}
              strokeWidth={1.5}
            />
          </button>

          <div className="glance-fold" data-open={visionOpen ? 'true' : 'false'}>
            <div>
              <div className="px-4 pb-4 pt-2 border-t border-[var(--ring-subtle)] space-y-3.5">
                <div className="flex items-center justify-between gap-4">
                  <span className="text-[12.5px] text-[var(--text-muted)]">프로바이더</span>
                  <GlanceDropdown
                    value={visType}
                    onChange={(next) => {
                      setVisType(next);
                      setVisModel(VISION_PRESETS[next][0] ?? '');
                      setVisTestStatus('idle');
                    }}
                    options={PROVIDER_OPTIONS}
                    widthClass="w-48"
                  />
                </div>

                <div className="space-y-1.5">
                  <span className="text-[12px] text-[var(--text-muted)]">모델 이름</span>
                  <ModelCombobox
                    value={visModel}
                    onChange={setVisModel}
                    presets={VISION_PRESETS[visType]}
                  />
                </div>

                {visType !== 'gemini' && (
                  <div className="space-y-1.5">
                    <span className="text-[12px] text-[var(--text-muted)]">엔드포인트 URL (선택)</span>
                    <RecessedInput
                      value={visBaseUrl}
                      onChange={(e) => setVisBaseUrl(e.target.value)}
                      placeholder={
                        visType === 'ollama'
                          ? 'http://127.0.0.1:11434'
                          : 'https://api.openai.com/v1'
                      }
                      mono
                    />
                  </div>
                )}

                {visType !== 'ollama' && (
                  <div className="space-y-1.5">
                    <span className="text-[12px] text-[var(--text-muted)]">API 키</span>
                    <RecessedInput
                      type="password"
                      value={visApiKey}
                      onChange={(e) => setVisApiKey(e.target.value)}
                      placeholder={
                        visionProvider.hasApiKey
                          ? '기존 키 유지 (변경 시에만 입력)'
                          : 'API 키 입력'
                      }
                      mono
                      rightBadge={visionProvider.hasApiKey ? '저장됨' : null}
                    />
                  </div>
                )}

                <div className="pt-1 flex items-center justify-end gap-2">
                  <MorphingTestButton
                    status={visTestStatus}
                    latencyMs={visLatency}
                    onTest={() => void handleTest('vision')}
                  />
                  <button
                    type="button"
                    onClick={() => void handleSave('vision')}
                    className="h-8 px-4 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium active:scale-[0.97] transition-transform glance-ink-btn cursor-pointer"
                  >
                    저장
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
