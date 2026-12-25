import type { DownloadDto, SiteBoostDto, TabDto, TabGroupDto } from '../../../shared/types/ipc';

/**
 * URL에서 표시용 도메인 문자열을 추출한다.
 */
export function extractDisplayDomain(url: string, fallback = ''): string {
  if (!url || url === 'about:blank' || url.startsWith('glance://')) return fallback;
  try {
    return new URL(url).hostname.replace(/^www\./, '') || fallback;
  } catch {
    return fallback;
  }
}

/**
 * 스토어 `TabDto`를 `AppShell` UI 컴포넌트가 사용하는 탭 뷰 모델로 변환한다.
 */
export function resolveShellTabType(url: string, explicitType?: string): 'settings' | 'downloads' | 'newtab' | 'web' {
  if (explicitType === 'settings' || url === 'glance://settings') return 'settings';
  if (explicitType === 'downloads' || url === 'glance://downloads') return 'downloads';
  if (explicitType === 'newtab' || !url || url === 'about:blank') return 'newtab';
  return 'web';
}

export function toShellTab(
  t: TabDto & { domain?: string; type?: string; translated?: boolean; canGoBack?: boolean; canGoForward?: boolean },
  canGoBackByTab: Record<string, boolean>,
  canGoForwardByTab: Record<string, boolean>,
  translatedByTab: Record<string, boolean>,
) {
  return {
    ...t,
    type: resolveShellTabType(t.url, t.type),
    domain: t.domain ?? extractDisplayDomain(t.url),
    translated: Boolean(t.translated ?? translatedByTab[t.id]),
    canGoBack: Boolean(t.canGoBack ?? canGoBackByTab[t.id]),
    canGoForward: Boolean(t.canGoForward ?? canGoForwardByTab[t.id]),
  };
}

/**
 * 스토어 `TabGroupDto`를 `AppShell` UI 그룹 뷰 모델로 변환한다.
 */
export function toShellGroup(
  g: TabGroupDto & { collapsed?: boolean; lastActiveTabId?: string },
  tabs: Array<{ id: string; groupId?: string | null; isActive?: boolean; lastActiveAt?: string }>,
) {
  const groupTabs = tabs.filter((t) => t.groupId === g.id);
  const activeInGroup = groupTabs.find((t) => t.isActive);
  const latestInGroup = [...groupTabs].sort((a, b) =>
    String(b.lastActiveAt || '').localeCompare(String(a.lastActiveAt || '')),
  )[0];
  return {
    ...g,
    collapsed: Boolean(g.collapsed ?? g.isCollapsed),
    lastActiveTabId: g.lastActiveTabId ?? activeInGroup?.id ?? latestInGroup?.id ?? '',
  };
}

/**
 * 스토어 `DownloadItemDto`를 다운로드 UI 아이템으로 변환한다.
 */
export function toShellDownload(d: DownloadDto) {
  return {
    id: d.id,
    filename: d.fileName,
    domain: extractDisplayDomain(d.url, 'download'),
    size: d.totalBytes ? `${(d.totalBytes / (1024 * 1024)).toFixed(1)} MB` : '진행 중',
    time: d.status === 'in_progress' ? '진행 중' : '완료',
    status: d.status === 'in_progress' ? 'downloading' : d.status,
    progress:
      d.totalBytes && d.totalBytes > 0
        ? Math.round((d.receivedBytes / d.totalBytes) * 100)
        : d.status === 'completed'
          ? 100
          : 0,
  };
}

/**
 * 스토어 `SiteBoostDto`를 부스트 UI 모델로 변환한다.
 */
export function toShellBoost(b: SiteBoostDto) {
  return {
    id: b.id,
    name: b.domainPattern,
    domainPattern: b.domainPattern,
    customCss: b.customCss,
    customJs: b.customJs,
    isEnabled: b.isEnabled,
  };
}

/**
 * 비-Tauri 미리보기 모드에서 주소창 로컬 자동완성 후보를 생성한다.
 */
export function buildLocalAutocomplete(
  addressDraft: string,
  tabs: Array<{ url: string; title: string; domain: string }>,
) {
  const raw = addressDraft.trim().toLowerCase().replace(/^https?:\/\//, '');
  const seen = new Set<string>();
  const unique = tabs
    .filter((t) => t.url && !t.url.startsWith('glance://') && t.url !== 'about:blank')
    .filter((t) => {
      if (seen.has(t.url)) return false;
      seen.add(t.url);
      return true;
    })
    .map((t, idx) => ({
      id: `tab-${idx}`,
      title: t.title || t.domain || t.url,
      url: t.url,
      domain: t.domain || extractDisplayDomain(t.url),
      kind: '열린 탭',
    }));

  const filtered = raw
    ? unique.filter(
        (c) =>
          c.domain.toLowerCase().includes(raw) ||
          c.url.toLowerCase().includes(raw) ||
          c.title.toLowerCase().includes(raw),
      )
    : unique;

  const list = filtered.slice(0, 4);
  if (raw) {
    list.push({
      id: 'search-fallback',
      title: `"${addressDraft.trim()}" 검색`,
      url: `https://www.google.com/search?q=${encodeURIComponent(addressDraft.trim())}`,
      domain: '웹 검색',
      kind: '검색',
    });
  }

  let ghostSuffix = '';
  if (raw && !raw.includes(' ')) {
    const match = unique.find(
      (c) =>
        c.domain.toLowerCase().startsWith(raw) ||
        c.url.replace(/^https?:\/\//, '').toLowerCase().startsWith(raw),
    );
    if (match) {
      const cleanTarget = match.url.replace(/^https?:\/\//, '');
      if (cleanTarget.toLowerCase().startsWith(raw)) {
        ghostSuffix = cleanTarget.slice(raw.length);
      }
    }
  }

  return { list: list.slice(0, 5), ghostSuffix };
}
