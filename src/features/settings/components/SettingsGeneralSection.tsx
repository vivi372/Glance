import {
  Check,
  Sun,
  Moon,
} from 'lucide-react';

export function SettingsGeneralSection({
  isDefaultBrowser,
  setIsDefaultBrowser,
  darkMode,
  setDarkMode,
  dockAutoHide,
  setDockAutoHide,
  pinned,
  setPinned,
  showToast,
}: any) {
  return (
            <div className="max-w-lg space-y-6">
              <h1 className="text-[16px] font-semibold tracking-[-0.02em]">일반</h1>

              <div className="p-4 rounded-xl bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] flex items-center justify-between gap-4">
                <div>
                  <p className="text-[13px] font-medium">Windows 기본 브라우저</p>
                  <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5">
                    {isDefaultBrowser
                      ? 'Glance가 시스템 기본 브라우저로 등록되어 있습니다.'
                      : '외부 앱에서 링크를 열 때 Glance를 기본으로 사용합니다.'}
                  </p>
                </div>
                {isDefaultBrowser ? (
                  <span className="h-7 px-2.5 rounded-full bg-[var(--bg-subtle)] text-[11.5px] font-medium inline-flex items-center gap-1 shrink-0">
                    <Check className="w-3 h-3" strokeWidth={1.75} />
                    <span>등록됨</span>
                  </span>
                ) : (
                  <button
                    onClick={() => {
                      setIsDefaultBrowser(true);
                      showToast('Glance를 Windows 기본 브라우저로 등록했습니다.');
                    }}
                    className="h-8 px-3.5 rounded-lg bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium shrink-0 active:scale-[0.98] transition-transform"
                  >
                    기본 브라우저로 등록
                  </button>
                )}
              </div>

              <div className="space-y-2.5">
                <label className="text-[12.5px] font-medium text-[var(--text-muted)] block">화면 테마</label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    onClick={() => setDarkMode(false)}
                    className={`h-10 rounded-lg text-[12.5px] font-medium inline-flex items-center justify-center gap-2 transition-all ${
                      !darkMode
                        ? 'bg-[var(--bg-dock)] text-[var(--text-on-dock)]'
                        : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Sun className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>라이트</span>
                  </button>
                  <button
                    onClick={() => setDarkMode(true)}
                    className={`h-10 rounded-lg text-[12.5px] font-medium inline-flex items-center justify-center gap-2 transition-all ${
                      darkMode
                        ? 'bg-[var(--bg-dock)] text-[var(--text-on-dock)]'
                        : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Moon className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>다크</span>
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 pt-1">
                <div>
                  <p className="text-[13px] font-medium">하단 독 자동 숨김</p>
                  <p className="text-[11.5px] text-[var(--text-muted)]">
                    평소에는 숨겨두고 마우스를 창 하단에 올릴 때만 표시합니다.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={dockAutoHide}
                  onChange={(e) => setDockAutoHide(e.target.checked)}
                  className="w-4 h-4 accent-[var(--text-primary)]"
                />
              </div>

              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-[13px] font-medium">항상 위에 고정</p>
                  <p className="text-[11.5px] text-[var(--text-muted)]">
                    다른 앱 창 위에 브라우저를 고정해 둡니다.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={pinned}
                  onChange={(e) => setPinned(e.target.checked)}
                  className="w-4 h-4 accent-[var(--text-primary)]"
                />
              </div>
            </div>
  );
}
