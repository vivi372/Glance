import type { TabDto } from '../../../shared/types/ipc';

/** 2분할 모드에서 단일 패널에 보장되는 최소 너비(px) */
export const MIN_SPLIT_PANE_WIDTH = 320;

/** 2분할 모드 진입 가능한 최소 컨테이너 너비(px) */
export const MIN_SPLIT_CONTAINER_WIDTH = MIN_SPLIT_PANE_WIDTH * 2;

/**
 * 현재 뷰포트 너비에서 2분할 모드 진입/유지가 가능한지 판별한다.
 */
export function canEnableSplitView(containerWidth: number): boolean {
  if (!Number.isFinite(containerWidth) || containerWidth <= 0) {
    return false;
  }
  return containerWidth >= MIN_SPLIT_CONTAINER_WIDTH;
}

/**
 * 좌/우 패널 모두 최소 320px을 유지하도록 분할 비율(0.0~1.0)을 보정한다.
 */
export function clampSplitRatio(ratio: number, containerWidth: number): number {
  const safeRatio = Number.isFinite(ratio) ? ratio : 0.5;
  if (!canEnableSplitView(containerWidth)) {
    return Math.min(0.8, Math.max(0.2, safeRatio));
  }
  const minRatio = MIN_SPLIT_PANE_WIDTH / containerWidth;
  const maxRatio = 1 - minRatio;
  return Math.min(maxRatio, Math.max(minRatio, safeRatio));
}

/**
 * 그룹 내 탭 목록에서 `lastActiveAt`이 가장 최신인 대표 탭을 선택한다.
 */
export function selectRepresentativeTab(tabs: TabDto[]): TabDto | undefined {
  if (tabs.length === 0) {
    return undefined;
  }
  return [...tabs].sort((a, b) => {
    const timeA = Date.parse(a.lastActiveAt || '') || 0;
    const timeB = Date.parse(b.lastActiveAt || '') || 0;
    if (timeB !== timeA) {
      return timeB - timeA;
    }
    if (a.isActive !== b.isActive) {
      return a.isActive ? -1 : 1;
    }
    return a.orderIndex - b.orderIndex;
  })[0];
}

export type InternalGlancePage = 'settings' | 'downloads' | 'newtab';

/**
 * URL이 Glance 내부 페이지(`glance://...`)인지 판별하고 페이지 종류를 반환한다.
 */
export function resolveInternalPage(url: string | undefined): InternalGlancePage | null {
  if (!url) {
    return null;
  }
  const normalized = url.trim().toLowerCase();
  if (normalized.startsWith('glance://settings')) {
    return 'settings';
  }
  if (normalized.startsWith('glance://downloads')) {
    return 'downloads';
  }
  if (
    normalized === 'about:blank' ||
    normalized.startsWith('glance://newtab') ||
    normalized.startsWith('glance://home')
  ) {
    return 'newtab';
  }
  return null;
}

/**
 * 현재 URL이 내부 페이지(`glance://`)인지 여부를 반환한다.
 */
export function isInternalGlanceUrl(url: string | undefined): boolean {
  return resolveInternalPage(url) !== null;
}
