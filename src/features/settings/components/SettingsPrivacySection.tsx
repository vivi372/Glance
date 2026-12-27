import { useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type {
  BlockedDomainDto,
  SitePermissionDecision,
  SitePermissionDto,
  SitePermissionType,
} from '../../../shared/types/ipc';
import { PERMISSION_META } from './settingsConstants';
import { RecessedInput, SquashSwitch } from './SettingsControls';

interface SettingsPrivacySectionProps {
  blockedDomains: BlockedDomainDto[];
  onUpsertBlockedDomain: (domainPattern: string, isEnabled: boolean) => void;
  onDeleteBlockedDomain: (id: string) => void;
  sitePermissions: SitePermissionDto[];
  onUpsertSitePermission: (
    domain: string,
    permissionType: SitePermissionType,
    decision: SitePermissionDecision,
  ) => void;
}

/**
 * 보안 · 권한 섹션: AI 실행 차단 도메인 + 도메인 중심 OS 장치 권한(allow/deny) 칩.
 */
export function SettingsPrivacySection({
  blockedDomains,
  onUpsertBlockedDomain,
  onDeleteBlockedDomain,
  sitePermissions,
  onUpsertSitePermission,
}: SettingsPrivacySectionProps) {
  const [blockInput, setBlockInput] = useState('');
  const [permDomainInput, setPermDomainInput] = useState('');

  const groupedPermissions = useMemo(() => {
    const map = new Map<string, Record<string, SitePermissionDecision>>();
    for (const row of sitePermissions) {
      const current = map.get(row.domain) ?? {};
      current[row.permissionType] = row.decision;
      map.set(row.domain, current);
    }
    return Array.from(map.entries()).map(([domain, permissions]) => ({
      domain,
      permissions,
    }));
  }, [sitePermissions]);

  const handleAddBlocked = () => {
    const clean = blockInput.trim();
    if (!clean) return;
    onUpsertBlockedDomain(clean, true);
    setBlockInput('');
  };

  const handleAddPermDomain = () => {
    const clean = permDomainInput.trim().toLowerCase();
    if (!clean) return;
    onUpsertSitePermission(clean, 'camera', 'deny');
    setPermDomainInput('');
  };

  return (
    <div className="space-y-4">
      <div className="rounded-[20px] p-1.5 glance-tactile-card">
        <div className="px-4 pt-3.5 pb-2">
          <p className="text-[13.5px] font-medium">AI 실행 차단 도메인</p>
          <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
            금융·결제 등 민감 도메인에서는 AI 읽기와 조작을 자동으로 차단합니다.
          </p>
        </div>

        <div className="px-4 pb-3 flex items-center gap-2">
          <div className="flex-1">
            <RecessedInput
              value={blockInput}
              onChange={(e) => setBlockInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleAddBlocked();
              }}
              placeholder="예: *.bank.co.kr"
              mono
            />
          </div>
          <button
            type="button"
            onClick={handleAddBlocked}
            className="h-9 px-3.5 rounded-[10px] bg-[var(--bg-subtle)] text-[12px] font-medium hover:opacity-90 shrink-0 cursor-pointer"
          >
            추가
          </button>
        </div>

        {blockedDomains.length > 0 && (
          <div className="space-y-0.5 pb-1">
            {blockedDomains.map((item, idx) => (
              <div key={item.id}>
                {idx > 0 && <div className="mx-4 h-px bg-[var(--ring-subtle)]" />}
                <div className="px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-[12.5px] font-mono truncate">{item.domainPattern}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    <SquashSwitch
                      checked={item.isEnabled}
                      onChange={(val) => onUpsertBlockedDomain(item.domainPattern, val)}
                      ariaLabel={`${item.domainPattern} 차단`}
                    />
                    <button
                      type="button"
                      onClick={() => onDeleteBlockedDomain(item.id)}
                      className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--status-danger)] cursor-pointer"
                      title="삭제"
                    >
                      <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-[20px] p-1.5 glance-tactile-card">
        <div className="px-4 pt-3.5 pb-2">
          <p className="text-[13.5px] font-medium">사이트 장치 권한</p>
          <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
            기본적으로 차단되며, 도메인별로 허용 또는 거부를 지정할 수 있습니다.
          </p>
        </div>

        <div className="px-4 pb-3 flex items-center gap-2">
          <div className="flex-1">
            <RecessedInput
              value={permDomainInput}
              onChange={(e) => setPermDomainInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleAddPermDomain();
              }}
              placeholder="도메인 추가 (예: meet.google.com)"
              mono
            />
          </div>
          <button
            type="button"
            onClick={handleAddPermDomain}
            className="h-9 px-3.5 rounded-[10px] bg-[var(--bg-subtle)] text-[12px] font-medium hover:opacity-90 shrink-0 cursor-pointer"
          >
            추가
          </button>
        </div>

        {groupedPermissions.length === 0 ? (
          <div className="px-4 py-8 text-center text-[12.5px] text-[var(--text-muted)]">
            지정된 도메인 권한 예외가 없습니다.
          </div>
        ) : (
          <div className="space-y-0.5 pb-1">
            {groupedPermissions.map((entry, idx) => (
              <div key={entry.domain}>
                {idx > 0 && <div className="mx-4 h-px bg-[var(--ring-subtle)]" />}
                <div className="px-4 py-3 space-y-2.5">
                  <p className="text-[12.5px] font-mono font-medium">{entry.domain}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {PERMISSION_META.map(({ key, label, icon: Icon }) => {
                      const decision = entry.permissions[key] ?? 'deny';
                      const allowed = decision === 'allow';
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() =>
                            onUpsertSitePermission(
                              entry.domain,
                              key,
                              allowed ? 'deny' : 'allow',
                            )
                          }
                          className={`h-7 px-2.5 rounded-full text-[11.5px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                            allowed
                              ? 'bg-[var(--accent-signal)]/12 text-[var(--accent-signal)]'
                              : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <Icon className="w-3 h-3" strokeWidth={1.5} />
                          <span>{label}</span>
                          <span className="text-[10px] opacity-80">
                            {allowed ? '허용' : '차단'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
