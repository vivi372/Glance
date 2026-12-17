// @ts-nocheck
export function SettingsShortcutsSection() {
  return (
            <div className="max-w-lg space-y-6">
              <h1 className="text-[16px] font-semibold tracking-[-0.02em]">단축키</h1>
              <div className="divide-y divide-[var(--ring-subtle)]">
                {[
                  ['플로팅 커맨드 바 & AI (Tab/? 전환)', 'Ctrl + K'],
                  ['AI 에디터 줄바꿈 / 멘션 호출', 'Ctrl + Enter / @'],
                  ['주소 입력 및 인라인 자동완성', 'Ctrl + L'],
                  ['비주얼 탭 스위처 (2축 스택 탐색)', 'Ctrl + Tab'],
                  ['새 탭 열기 / 현재 탭 닫기', 'Ctrl + T / Ctrl + W'],
                  ['닫은 탭 복구', 'Ctrl + Shift + T'],
                  ['미니 팝업 프리뷰로 열기', 'Shift + Click'],
                ].map(([label, keys]) => (
                  <div key={label} className="py-2.5 flex items-center justify-between text-[13px]">
                    <span>{label}</span>
                    <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                      {keys}
                    </span>
                  </div>
                ))}
              </div>
            </div>
  );
}
