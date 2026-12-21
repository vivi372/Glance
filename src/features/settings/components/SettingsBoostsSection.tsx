import { useState } from 'react';
import { ArrowLeft, ChevronRight, Plus, Trash2, X } from 'lucide-react';
import { RecessedInput, SquashSwitch } from './SettingsControls';

interface BoostItem {
  id: string;
  domainPattern: string;
  isEnabled: boolean;
  customCss: string;
  customJs: string;
}

interface SettingsBoostsSectionProps {
  adblockEnabled: boolean;
  onChangeAdblockEnabled: (val: boolean) => void;
  adblockExceptions: string[];
  onChangeAdblockExceptions: (exceptions: string[]) => void;
  boosts: BoostItem[];
  onUpsertBoost: (boost: {
    id?: string;
    domainPattern: string;
    customCss: string;
    customJs: string;
    isEnabled: boolean;
  }) => void;
  onDeleteBoost: (id: string) => void;
}

/**
 * 방해 요소 숨기기(예외 도메인 포함) 및 Boosts 리스트→드릴다운 코드 에디터 섹션.
 */
export function SettingsBoostsSection({
  adblockEnabled,
  onChangeAdblockEnabled,
  adblockExceptions,
  onChangeAdblockExceptions,
  boosts,
  onUpsertBoost,
  onDeleteBoost,
}: SettingsBoostsSectionProps) {
  const [exceptionInput, setExceptionInput] = useState('');
  const [editingBoost, setEditingBoost] = useState<BoostItem | null>(null);
  const [codeTab, setCodeTab] = useState<'css' | 'js'>('css');

  const handleAddException = () => {
    const clean = exceptionInput.trim().toLowerCase();
    if (!clean || adblockExceptions.includes(clean)) return;
    onChangeAdblockExceptions([...adblockExceptions, clean]);
    setExceptionInput('');
  };

  const handleRemoveException = (domain: string) => {
    onChangeAdblockExceptions(adblockExceptions.filter((d) => d !== domain));
  };

  const handleCreateBoost = () => {
    setCodeTab('css');
    setEditingBoost({
      id: '',
      domainPattern: '',
      isEnabled: true,
      customCss: '',
      customJs: '',
    });
  };

  const handleSaveBoost = () => {
    if (!editingBoost || !editingBoost.domainPattern.trim()) return;
    onUpsertBoost({
      id: editingBoost.id || undefined,
      domainPattern: editingBoost.domainPattern.trim(),
      customCss: editingBoost.customCss,
      customJs: editingBoost.customJs,
      isEnabled: editingBoost.isEnabled,
    });
    setEditingBoost(null);
  };

  if (editingBoost) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => setEditingBoost(null)}
          className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span>목록으로</span>
        </button>

        <div className="rounded-[20px] p-4 space-y-4 glance-tactile-card">
          <div className="flex items-center justify-between gap-4">
            <div className="flex-1">
              <RecessedInput
                value={editingBoost.domainPattern}
                onChange={(e) =>
                  setEditingBoost({ ...editingBoost, domainPattern: e.target.value })
                }
                placeholder="적용 도메인 (예: docs.rs)"
                mono
              />
            </div>
            <SquashSwitch
              checked={editingBoost.isEnabled}
              onChange={(val) => setEditingBoost({ ...editingBoost, isEnabled: val })}
              ariaLabel="Boost 활성화"
            />
          </div>

          <div className="inline-flex p-1 rounded-[10px] bg-[var(--bg-subtle)]">
            <button
              type="button"
              onClick={() => setCodeTab('css')}
              className={`h-7 px-3 rounded-[7px] text-[12px] font-medium cursor-pointer ${
                codeTab === 'css'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] glance-keycap-surface'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              CSS
            </button>
            <button
              type="button"
              onClick={() => setCodeTab('js')}
              className={`h-7 px-3 rounded-[7px] text-[12px] font-medium cursor-pointer ${
                codeTab === 'js'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] glance-keycap-surface'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              JS
            </button>
          </div>

          <textarea
            value={codeTab === 'css' ? editingBoost.customCss : editingBoost.customJs}
            onChange={(e) =>
              setEditingBoost(
                codeTab === 'css'
                  ? { ...editingBoost, customCss: e.target.value }
                  : { ...editingBoost, customJs: e.target.value },
              )
            }
            placeholder={
              codeTab === 'css'
                ? '/* 페이지에 적용할 커스텀 CSS */'
                : '// 페이지 로드 시 실행할 커스텀 JS'
            }
            rows={10}
            className="w-full p-3.5 rounded-[12px] bg-[var(--bg-subtle)] text-[12px] font-mono text-[var(--text-primary)] focus:bg-[var(--bg-surface)] focus:outline-none focus:ring-[1.5px] focus:ring-[var(--accent-signal)] resize-y select-text"
          />

          <div className="flex items-center justify-between pt-1">
            {editingBoost.id ? (
              <button
                type="button"
                onClick={() => {
                  onDeleteBoost(editingBoost.id);
                  setEditingBoost(null);
                }}
                className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--status-danger)] hover:opacity-80 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>삭제</span>
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={handleSaveBoost}
              className="h-8 px-4 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium active:scale-[0.97] transition-transform glance-ink-btn cursor-pointer"
            >
              저장
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-[20px] p-1.5 glance-tactile-card">
        <div className="px-4 py-3.5 flex items-center justify-between gap-4">
          <div>
            <p className="text-[13.5px] font-medium">방해 요소 숨기기</p>
            <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
              광고 및 추적 요청을 차단해 가독성과 속도를 높입니다.
            </p>
          </div>
          <SquashSwitch
            checked={adblockEnabled}
            onChange={onChangeAdblockEnabled}
            ariaLabel="방해 요소 숨기기"
          />
        </div>

        <div className="mx-4 h-px bg-[var(--ring-subtle)]" />

        <div className="px-4 py-3.5 space-y-3">
          <div className="flex items-center gap-2">
            <div className="flex-1">
              <RecessedInput
                value={exceptionInput}
                onChange={(e) => setExceptionInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAddException();
                }}
                placeholder="예외 도메인 추가 (예: example.com)"
                mono
              />
            </div>
            <button
              type="button"
              onClick={handleAddException}
              className="h-9 px-3.5 rounded-[10px] bg-[var(--bg-subtle)] text-[12px] font-medium hover:opacity-90 shrink-0 cursor-pointer"
            >
              추가
            </button>
          </div>

          {adblockExceptions.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {adblockExceptions.map((domain) => (
                <span
                  key={domain}
                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-[var(--bg-subtle)] text-[11.5px] font-mono"
                >
                  <span>{domain}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveException(domain)}
                    className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <X className="w-3 h-3" strokeWidth={1.75} />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="rounded-[20px] p-1.5 glance-tactile-card">
        <div className="px-4 py-3 flex items-center justify-between gap-4">
          <p className="text-[13.5px] font-medium">사이트 Boosts</p>
          <button
            type="button"
            onClick={handleCreateBoost}
            className="h-8 px-3 rounded-full bg-[var(--bg-subtle)] text-[12px] font-medium inline-flex items-center gap-1 hover:opacity-90 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>새 Boost</span>
          </button>
        </div>

        {boosts.length === 0 ? (
          <div className="px-4 py-8 text-center text-[12.5px] text-[var(--text-muted)]">
            등록된 Boost가 없습니다.
          </div>
        ) : (
          <div className="space-y-0.5 pb-1">
            {boosts.map((boost, idx) => (
              <div key={boost.id}>
                {idx > 0 && <div className="mx-4 h-px bg-[var(--ring-subtle)]" />}
                <div className="px-4 py-3 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setCodeTab('css');
                      setEditingBoost(boost);
                    }}
                    className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left cursor-pointer"
                  >
                    <span className="text-[13px] font-mono font-medium truncate">
                      {boost.domainPattern}
                    </span>
                    <ChevronRight
                      className="w-4 h-4 text-[var(--text-muted)] shrink-0"
                      strokeWidth={1.5}
                    />
                  </button>
                  <SquashSwitch
                    checked={boost.isEnabled}
                    onChange={(val) =>
                      onUpsertBoost({
                        id: boost.id,
                        domainPattern: boost.domainPattern,
                        customCss: boost.customCss,
                        customJs: boost.customJs,
                        isEnabled: val,
                      })
                    }
                    ariaLabel={`${boost.domainPattern} Boost`}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
