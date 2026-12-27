import { SHORTCUT_GROUPS } from './settingsConstants';

/**
 * 읽기 전용 단축키 키캡 가이드 섹션.
 */
export function SettingsShortcutsSection() {
  return (
    <div className="space-y-4">
      {SHORTCUT_GROUPS.map((group) => (
        <div key={group.group} className="rounded-[20px] p-1.5 glance-tactile-card">
          <div className="px-4 pt-3 pb-1.5">
            <p className="text-[11.5px] font-semibold tracking-[-0.01em] text-[var(--text-muted)]">
              {group.group}
            </p>
          </div>
          <div className="space-y-0.5 pb-1">
            {group.items.map((item, idx) => (
              <div key={item.label}>
                {idx > 0 && <div className="mx-4 h-px bg-[var(--ring-subtle)]" />}
                <div className="px-4 py-3 flex items-center justify-between gap-4">
                  <span className="text-[13px] font-medium">{item.label}</span>
                  <div className="flex items-center gap-1 shrink-0">
                    {item.keys.map((k) => (
                      <kbd
                        key={k}
                        className="h-6 min-w-[26px] px-2 rounded-[7px] bg-[var(--bg-subtle)] text-[11px] font-mono font-medium text-[var(--text-primary)] inline-flex items-center justify-center glance-keycap"
                      >
                        {k}
                      </kbd>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
