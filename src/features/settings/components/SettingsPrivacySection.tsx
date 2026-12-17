import {
  X,
} from 'lucide-react';

export function SettingsPrivacySection({
  distractionFreeEnabled,
  setDistractionFreeEnabled,
  distractionExceptions,
  setDistractionExceptions,
  exceptionInput,
  setExceptionInput,
  blockedDomains,
  blockedDomainInput,
  setBlockedDomainInput,
  onUpsertBlockedDomain,
  onDeleteBlockedDomain,
  sitePermissions,
  permDomainInput,
  setPermDomainInput,
  permTypeInput,
  setPermTypeInput,
  permDecisionInput,
  setPermDecisionInput,
  onUpsertSitePermission,
  clearOpts,
  setClearOpts,
  onClearBrowsingData,
}: any) {
  return (
            <div className="max-w-lg space-y-7">
              <h1 className="text-[16px] font-semibold tracking-[-0.02em]">프라이버시</h1>

              <div className="space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-[13px] font-medium">방해 요소 숨기기</p>
                    <p className="text-[11.5px] text-[var(--text-muted)]">
                      웹페이지의 배너, 팝업, 추적 스크립트를 백그라운드에서 조용히 숨깁니다.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={distractionFreeEnabled}
                    onChange={(e) => setDistractionFreeEnabled(e.target.checked)}
                    className="w-4 h-4 accent-[var(--text-primary)]"
                  />
                </div>

                <div className="space-y-2">
                  <p className="text-[12px] font-medium text-[var(--text-muted)]">예외 도메인</p>
                  <div className="flex flex-wrap gap-1.5">
                    {distractionExceptions.map((d: any) => (
                      <span
                        key={d}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--bg-subtle)] text-[11.5px] font-mono"
                      >
                        {d}
                        <button
                          onClick={() =>
                            setDistractionExceptions((prev: any) => prev.filter((item: any) => item !== d))
                          }
                          className="text-[var(--text-muted)] hover:text-[var(--status-danger)]"
                        >
                          <X className="w-3 h-3" strokeWidth={1.5} />
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={exceptionInput}
                      onChange={(e) => setExceptionInput(e.target.value)}
                      placeholder="예외 도메인 입력 (예: news.site.com)"
                      className="flex-1 h-8 px-3 rounded-lg bg-[var(--bg-subtle)] text-[12px] focus:outline-none ring-1 ring-inset ring-[var(--ring-subtle)] select-text"
                    />
                    <button
                      onClick={() => {
                        if (!exceptionInput.trim()) return;
                        setDistractionExceptions((prev: any) => [...prev, exceptionInput.trim()]);
                        setExceptionInput('');
                      }}
                      className="h-8 px-3.5 rounded-lg bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium"
                    >
                      추가
                    </button>
                  </div>
                </div>
              </div>

              <div className="pt-5 border-t border-[var(--ring-subtle)] space-y-3">
                <p className="text-[13.5px] font-semibold">차단 도메인 (AI 수집·접근 거부)</p>
                <div className="flex flex-wrap gap-1.5">
                  {blockedDomains.map((bd: any) => (
                    <span
                      key={bd.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--bg-subtle)] text-[11.5px] font-mono"
                    >
                      {bd.domainPattern}
                      <button
                        onClick={() => onDeleteBlockedDomain?.(bd.id)}
                        className="text-[var(--text-muted)] hover:text-[var(--status-danger)]"
                      >
                        <X className="w-3 h-3" strokeWidth={1.5} />
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={blockedDomainInput}
                    onChange={(e) => setBlockedDomainInput(e.target.value)}
                    placeholder="차단 도메인 (예: bank.example.com)"
                    className="flex-1 h-8 px-3 rounded-lg bg-[var(--bg-subtle)] text-[12px] focus:outline-none ring-1 ring-inset ring-[var(--ring-subtle)] select-text"
                  />
                  <button
                    onClick={() => {
                      if (!blockedDomainInput.trim()) return;
                      onUpsertBlockedDomain?.(blockedDomainInput.trim(), true);
                      setBlockedDomainInput('');
                    }}
                    className="h-8 px-3.5 rounded-lg bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium"
                  >
                    차단 추가
                  </button>
                </div>
              </div>

              <div className="pt-5 border-t border-[var(--ring-subtle)] space-y-3">
                <p className="text-[13.5px] font-semibold">OS 장치 권한 예외</p>
                <div className="space-y-1.5">
                  {sitePermissions.map((sp: any) => (
                    <div
                      key={sp.id}
                      className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-[var(--bg-subtle)] text-[11.5px]"
                    >
                      <span className="font-mono">{sp.domain}</span>
                      <span className="text-[var(--text-muted)]">
                        {sp.permissionType} · {sp.decision === 'allow' ? '허용' : '거부'}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={permDomainInput}
                    onChange={(e) => setPermDomainInput(e.target.value)}
                    placeholder="도메인 (예: meet.example.com)"
                    className="flex-1 h-8 px-3 rounded-lg bg-[var(--bg-subtle)] text-[12px] focus:outline-none ring-1 ring-inset ring-[var(--ring-subtle)] select-text"
                  />
                  <select
                    value={permTypeInput}
                    onChange={(e) => setPermTypeInput(e.target.value)}
                    className="h-8 px-2 rounded-lg bg-[var(--bg-subtle)] text-[12px] ring-1 ring-inset ring-[var(--ring-subtle)]"
                  >
                    <option value="camera">카메라</option>
                    <option value="microphone">마이크</option>
                    <option value="geolocation">위치</option>
                    <option value="notifications">알림</option>
                  </select>
                  <select
                    value={permDecisionInput}
                    onChange={(e) => setPermDecisionInput(e.target.value)}
                    className="h-8 px-2 rounded-lg bg-[var(--bg-subtle)] text-[12px] ring-1 ring-inset ring-[var(--ring-subtle)]"
                  >
                    <option value="allow">허용</option>
                    <option value="deny">거부</option>
                  </select>
                  <button
                    onClick={() => {
                      if (!permDomainInput.trim()) return;
                      onUpsertSitePermission?.(
                        permDomainInput.trim(),
                        permTypeInput,
                        permDecisionInput
                      );
                      setPermDomainInput('');
                    }}
                    className="h-8 px-3 rounded-lg bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium"
                  >
                    저장
                  </button>
                </div>
              </div>

              <div className="pt-5 border-t border-[var(--ring-subtle)] space-y-4">
                <div>
                  <p className="text-[13.5px] font-semibold">브라우징 데이터 초기화</p>
                  <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5">
                    선택한 로컬 데이터를 즉시 삭제합니다.
                  </p>
                </div>

                <div className="space-y-2.5">
                  {[
                    ['cookies', '쿠키 및 사이트 로그인 세션 (clearCookies)'],
                    ['cache', '임시 캐시 이미지 및 파일 (clearCache)'],
                    ['history', '로컬 방문 기록 및 자동완성 이력 (clearHistory)'],
                  ].map(([key, label]) => (
                    <label key={key} className="flex items-center gap-2.5 text-[12.5px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={clearOpts[key]}
                        onChange={(e) =>
                          setClearOpts((prev: any) => ({ ...prev, [key]: e.target.checked }))
                        }
                        className="w-4 h-4 accent-[var(--text-primary)]"
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>

                <button
                  onClick={() => onClearBrowsingData(clearOpts)}
                  disabled={!clearOpts.cookies && !clearOpts.cache && !clearOpts.history}
                  className="h-8 px-4 rounded-lg bg-[var(--status-danger)] text-white text-[12px] font-medium disabled:opacity-35 active:scale-[0.98] transition-transform"
                >
                  선택 항목 초기화
                </button>
              </div>
            </div>
  );
}
