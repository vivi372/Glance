import {
  Plus,
  Trash2,
} from 'lucide-react';

export function SettingsBoostsSection({
  boosts,
  setBoosts,
  setSelectedBoostId,
  selectedBoost,
  boostCodeTab,
  setBoostCodeTab,
  handleAddBoost,
  updateSelectedBoost,
  onUpsertBoost,
  onDeleteBoost,
  showToast,
}: any) {
  return (
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <h1 className="text-[16px] font-semibold tracking-[-0.02em]">Boosts</h1>
                  <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
                    특정 도메인에 사용자 지정 CSS 및 JS를 주입합니다. (techblog.dev 토글 시 실시간 반영)
                  </p>
                </div>
                <button
                  onClick={handleAddBoost}
                  className="h-8 px-3 rounded-lg bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>새 Boost</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                <div className="md:col-span-5 space-y-1.5">
                  {boosts.map((b: any) => (
                    <div
                      key={b.id}
                      onClick={() => setSelectedBoostId(b.id)}
                      className={`p-3 rounded-xl cursor-pointer transition-colors flex items-center justify-between gap-2 ${
                        selectedBoost?.id === b.id
                          ? 'bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--text-primary)]/25'
                          : 'bg-[var(--bg-sidebar)]/60 hover:bg-[var(--bg-sidebar)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-medium truncate">{b.name}</div>
                        <div className="text-[11px] font-mono text-[var(--text-muted)] truncate">
                          {b.domainPattern}
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={b.isEnabled}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => {
                          const nextEnabled = e.target.checked;
                          onUpsertBoost?.({
                            id: b.id,
                            domainPattern: b.domainPattern,
                            customCss: b.customCss,
                            customJs: b.customJs,
                            isEnabled: nextEnabled,
                          });
                          setBoosts((prev: any) =>
                            prev.map((item: any) =>
                              item.id === b.id ? { ...item, isEnabled: nextEnabled } : item
                            )
                          );
                          showToast(
                            `${b.domainPattern} Boost가 ${nextEnabled ? '활성화' : '비활성화'}되었습니다.`
                          );
                        }}
                        className="w-4 h-4 accent-[var(--text-primary)] shrink-0"
                      />
                    </div>
                  ))}
                </div>

                {selectedBoost && (
                  <div className="md:col-span-7 p-4 rounded-xl bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <input
                        type="text"
                        value={selectedBoost.domainPattern}
                        onChange={(e) => updateSelectedBoost({ domainPattern: e.target.value })}
                        placeholder="도메인 패턴 (예: techblog.dev)"
                        className="flex-1 h-8 px-2.5 rounded-lg bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] font-mono text-[12px] focus:outline-none select-text"
                      />
                      <button
                        disabled={!selectedBoost.domainPattern.trim()}
                        onClick={() => {
                          const trimmedPattern = selectedBoost.domainPattern.trim();
                          if (!trimmedPattern) return;
                          onUpsertBoost?.({ ...selectedBoost, domainPattern: trimmedPattern });
                          showToast(`${trimmedPattern} Boost를 저장했습니다.`);
                        }}
                        className="h-8 px-3 rounded-lg bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium shrink-0 disabled:opacity-35"
                      >
                        저장
                      </button>
                      <button
                        onClick={() => {
                          onDeleteBoost?.(selectedBoost.id);
                          setBoosts((prev: any) => prev.filter((b: any) => b.id !== selectedBoost.id));
                          setSelectedBoostId(null);
                        }}
                        title="Boost 삭제"
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--status-danger)] hover:bg-[var(--bg-subtle)]"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                    </div>

                    <div className="flex items-center gap-1">
                      {['css', 'js'].map((tab) => (
                        <button
                          key={tab}
                          onClick={() => setBoostCodeTab(tab)}
                          className={`h-7 px-3 rounded-lg text-[11.5px] font-mono uppercase transition-colors ${
                            boostCodeTab === tab
                              ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] ring-1 ring-inset ring-[var(--ring-subtle)]'
                              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {tab}
                        </button>
                      ))}
                    </div>

                    <textarea
                      rows={7}
                      value={boostCodeTab === 'css' ? selectedBoost.customCss : selectedBoost.customJs}
                      onChange={(e) =>
                        updateSelectedBoost(
                          boostCodeTab === 'css'
                            ? { customCss: e.target.value }
                            : { customJs: e.target.value }
                        )
                      }
                      className="w-full p-3 rounded-lg bg-[var(--bg-subtle)] font-mono text-[11.5px] leading-relaxed text-[var(--text-primary)] focus:outline-none resize-none select-text"
                    />
                  </div>
                )}
              </div>
            </div>
  );
}
