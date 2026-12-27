import type { BookmarkDto, HistoryDto } from '../../../shared/types/ipc';
import { launcherApi } from '../../../shared/api/launcherApi';
import { useAiOverlayStore } from '../store/aiOverlayStore';

export type LauncherActionId =
  | 'reader'
  | 'bookmark'
  | 'region_capture'
  | 'print'
  | 'save_page'
  | 'open_external'
  | 'adblock_exception'
  | 'boosts';

export interface LauncherTabLike {
  id: string;
  title: string;
  url: string;
  domain?: string;
  isActive?: boolean;
}

export interface LauncherSearchItem {
  id: string;
  kind: 'tab' | 'history' | 'bookmark' | 'action';
  label: string;
  sub: string;
  badge: string;
  tabId?: string;
  url?: string;
  actionId?: LauncherActionId;
}

export interface BuildLauncherSearchItemsParams {
  query: string;
  tabs: LauncherTabLike[];
  activeTab: LauncherTabLike | undefined;
  readerTabId: string | null;
  adblockExceptions: string[];
  historyItems: HistoryDto[];
  bookmarkItems: BookmarkDto[];
}

/**
 * URL이 `glance://` 내부 페이지 또는 `about:blank`인지 판별한다.
 */
export function isInternalBrowserUrl(url?: string | null): boolean {
  const normalized = (url ?? '').trim().toLowerCase();
  return !normalized || normalized.startsWith('glance://') || normalized === 'about:blank';
}

/**
 * 외부 URL에서 소문자 호스트명(`hostname`)을 추출한다. 내부 페이지나 잘못된 URL이면 빈 문자열을 반환한다.
 */
export function extractHostname(url?: string | null): string {
  if (isInternalBrowserUrl(url)) return '';
  try {
    return new URL(String(url)).hostname.trim().toLowerCase();
  } catch {
    return '';
  }
}

/**
 * `Ctrl+K` 일반 모드(런처)에서 표시할 브라우저 액션 및 열린 탭·북마크·방문기록 검색 결과를 생성한다.
 * - 빈 검색어: 열린 탭(최대 4) + 핵심 브라우저 명령(최대 4)만 노출
 * - 접두사 필터(`>`: 명령, `*`: 북마크, `#`: 열린 탭, `!`: 방문기록): 해당 카테고리만 최대 20개 노출
 * - 일반 검색어: 열린 탭 → 브라우저 명령 → 북마크 → 방문기록 순으로 각 최대 4개 노출
 */
export function buildLauncherSearchItems({
  query,
  tabs,
  activeTab,
  readerTabId,
  adblockExceptions,
  historyItems,
  bookmarkItems,
}: BuildLauncherSearchItemsParams): LauncherSearchItem[] {
  const rawTrimmed = query.trim();
  // 일반 모드에서 '?'로 시작하는 입력은 AI 모드 전환 의도이므로 검색 결과를 비워 하단 전환 힌트를 노출한다.
  if (rawTrimmed.startsWith('?')) {
    return [];
  }

  const firstChar = rawTrimmed[0];
  const prefixMode: 'action' | 'bookmark' | 'tab' | 'history' | null =
    firstChar === '>'
      ? 'action'
      : firstChar === '*'
        ? 'bookmark'
        : firstChar === '#'
          ? 'tab'
          : firstChar === '!'
            ? 'history'
            : null;
  const q = (prefixMode ? rawTrimmed.slice(1).trim() : rawTrimmed).toLowerCase();

  const activeUrl = activeTab?.url ?? '';
  const isInternal = isInternalBrowserUrl(activeUrl);
  const activeDomain = extractHostname(activeUrl);
  const isReaderActive = Boolean(activeTab?.id && readerTabId === activeTab.id);
  const isBookmarked = Boolean(
    activeUrl && !isInternal && bookmarkItems.some((b) => b.url === activeUrl),
  );
  const isAdblockExcepted = Boolean(activeDomain && adblockExceptions.includes(activeDomain));

  const rawActions: Array<{
    id: LauncherActionId;
    label: string;
    sub: string;
    keywords: string;
    visible: boolean;
  }> = [
    {
      id: 'reader',
      label: isReaderActive ? '리더 모드 끄기' : '리더 모드',
      sub: isReaderActive ? '원본 웹 페이지로 돌아가기' : '본문만 깔끔하게 읽기',
      keywords: 'reader 리더 모드 원본',
      visible: !isInternal,
    },
    {
      id: 'bookmark',
      label: isBookmarked ? '북마크 해제' : '북마크 추가',
      sub: activeDomain || '현재 페이지 북마크 토글',
      keywords: 'bookmark 북마크 즐겨찾기 추가 해제',
      visible: !isInternal,
    },
    {
      id: 'region_capture',
      label: '영역 캡처',
      sub: '화면 영역을 선택해 복사 · 저장 · AI 질문',
      keywords: 'region capture crop area 영역 캡처 스크린샷 복사 저장',
      visible: !isInternal,
    },
    {
      id: 'print',
      label: '인쇄',
      sub: '현재 페이지 인쇄',
      keywords: 'print 인쇄',
      visible: !isInternal,
    },
    {
      id: 'open_external',
      label: '외부 브라우저로 열기',
      sub: activeDomain || '기본 브라우저에서 열기',
      keywords: 'external browser 외부 브라우저',
      visible: !isInternal,
    },
    {
      id: 'save_page',
      label: '페이지 저장',
      sub: '현재 웹 페이지를 파일로 저장',
      keywords: 'save page 페이지 저장',
      visible: !isInternal,
    },
    {
      id: 'adblock_exception',
      label: isAdblockExcepted ? '광고 차단 예외 해제' : '광고 차단 예외 추가',
      sub: activeDomain ? `${activeDomain} 방해 요소 숨기기` : '방해 요소 숨기기 예외',
      keywords: 'adblock distraction 광고 차단 방해 요소 예외',
      visible: Boolean(activeDomain),
    },
    {
      id: 'boosts',
      label: 'Boosts',
      sub: '사이트별 CSS/JS 커스텀 및 관리',
      keywords: 'boosts 부스트 css js 설정',
      visible: true,
    },
  ];

  const matchesQuery = (...fields: Array<string | undefined>) =>
    !q || fields.some((f) => (f ?? '').toLowerCase().includes(q));

  const actionItems: LauncherSearchItem[] = rawActions
    .filter((a) => a.visible && matchesQuery(a.label, a.sub, a.keywords))
    .map((a) => ({
      id: `act-${a.id}`,
      kind: 'action',
      actionId: a.id,
      label: a.label,
      sub: a.sub,
      badge: '실행',
    }));

  const tabItems: LauncherSearchItem[] = tabs
    .filter((t) => matchesQuery(t.title, t.url, t.domain))
    .map((t) => ({
      id: `tab-${t.id}`,
      kind: 'tab',
      tabId: t.id,
      url: t.url,
      label: t.title || t.url || '새 탭',
      sub: t.domain || t.url,
      badge: '열린 탭',
    }));

  const bookmarkItemsMapped: LauncherSearchItem[] = bookmarkItems
    .filter((b) => matchesQuery(b.title, b.url))
    .map((b) => ({
      id: `bm-${b.id}`,
      kind: 'bookmark',
      url: b.url,
      label: b.title || b.url,
      sub: b.url,
      badge: '북마크',
    }));

  const historyItemsMapped: LauncherSearchItem[] = historyItems
    .filter((h) => matchesQuery(h.title, h.url))
    .map((h) => ({
      id: `hist-${h.id}`,
      kind: 'history',
      url: h.url,
      label: h.title || h.url,
      sub: h.url,
      badge: '방문 기록',
    }));

  if (prefixMode === 'action') return actionItems.slice(0, 20);
  if (prefixMode === 'bookmark') return bookmarkItemsMapped.slice(0, 20);
  if (prefixMode === 'tab') return tabItems.slice(0, 20);
  if (prefixMode === 'history') return historyItemsMapped.slice(0, 20);

  if (!q) {
    return [...tabItems.slice(0, 4), ...actionItems.slice(0, 4)];
  }

  return [
    ...tabItems.slice(0, 4),
    ...actionItems.slice(0, 4),
    ...bookmarkItemsMapped.slice(0, 4),
    ...historyItemsMapped.slice(0, 4),
  ];
}

/**
 * 커맨드 바가 명시적으로 닫힐 때 첨부된 영역 캡처 데이터·인라인 칩 및 웹뷰 잔류 강조 프레임을 초기화한다.
 */
export function cancelAttachedRegionCapture(params: {
  tabId?: string;
  richEditorEl?: HTMLElement | null;
  setCapturedClip: (v: unknown) => void;
  syncEditorState?: () => void;
  clearHighlight?: (tabId?: string) => Promise<unknown>;
}): void {
  const store = useAiOverlayStore.getState();
  const hadCapture = Boolean(store.regionCropBase64);
  store.setRegionCropBase64(null);
  params.setCapturedClip(null);
  if (params.richEditorEl) {
    const chips = params.richEditorEl.querySelectorAll('[data-inline-chip="capture"]');
    for (const chip of Array.from(chips)) {
      chip.remove();
    }
    params.syncEditorState?.();
  }
  if (hadCapture) {
    const clearFn =
      params.clearHighlight ??
      ((id?: string) =>
        launcherApi.clearCapturedRegionHighlight(id, { suppressAutoFeedback: true }));
    void clearFn(params.tabId).catch(() => {});
  }
}
