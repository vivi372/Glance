export function SettingsAiSection({
  primaryProvider,
  setPrimaryProvider,
  syncedProviders,
  apiConfigured,
  setApiConfigured,
  onTestConnection,
  visionAutoSwitch,
  setVisionAutoSwitch,
}: any) {
  return (
            <div className="max-w-lg space-y-6">
              <h1 className="text-[16px] font-semibold tracking-[-0.02em]">AI 모델</h1>
              <div className="space-y-5">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-[13px] font-medium">기본 프로바이더</p>
                    <p className="text-[11.5px] text-[var(--text-muted)]">
                      플로팅 커맨드 바에서 사용할 기본 모델
                    </p>
                  </div>
                  <select
                    value={primaryProvider}
                    onChange={(e) => setPrimaryProvider(e.target.value)}
                    className="h-8 px-3 rounded-lg bg-[var(--bg-subtle)] text-[12.5px] ring-1 ring-inset ring-[var(--ring-subtle)] focus:outline-none"
                  >
                    {Array.from(
                      new Set([
                        primaryProvider,
                        ...syncedProviders.map((p: any) => p.model),
                        'K-EXAONE 2.5',
                        'Claude 3.7 Sonnet',
                        'Ollama (Local)',
                      ].filter(Boolean))
                    ).map((modelName) => (
                      <option key={modelName} value={modelName}>
                        {modelName}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-[13px] font-medium">API 키 연결</p>
                    <p className="text-[11.5px] text-[var(--text-muted)]">
                      비활성화하면 Ctrl+K AI 모드에서 API 키 미설정 안내를 테스트할 수 있습니다.
                    </p>
                  </div>
                  <button
                    onClick={() => setApiConfigured((v: any) => !v)}
                    className={`h-8 px-3 rounded-lg text-[12px] font-medium transition-colors ${
                      apiConfigured
                        ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                        : 'bg-[var(--status-danger)] text-white'
                    }`}
                  >
                    {apiConfigured ? '연결됨 (비우기)' : '미등록 (복구)'}
                  </button>
                  {onTestConnection && (
                    <button
                      onClick={() => onTestConnection()}
                      className="h-8 px-3 rounded-lg bg-[var(--bg-subtle)] text-[var(--text-primary)] text-[12px] font-medium hover:opacity-85"
                    >
                      연결 테스트
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between gap-4">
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
