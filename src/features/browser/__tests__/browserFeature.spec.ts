import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useFeedbackStore } from '../../../shared/api/feedbackStore';
import { IpcAppError } from '../../../shared/api/tauriClient';
import type { TabDto } from '../../../shared/types/ipc';
import { browserApi } from '../api/browserApi';
import {
  canEnableSplitView,
  clampSplitRatio,
  isInternalGlanceUrl,
  resolveInternalPage,
  selectRepresentativeTab,
} from '../helpers/splitLayout';
import { useBrowserStore } from '../store/browserStore';

function makeTab(overrides: Partial<TabDto>): TabDto {
  return {
    id: 'tab-1',
    url: 'https://example.com',
    title: 'Example',
    orderIndex: 0,
    isActive: false,
    isSleeping: false,
    isPinned: false,
    isMuted: false,
    lastActiveAt: '2026-12-17T00:00:00Z',
    createdAt: '2026-12-17T00:00:00Z',
    updatedAt: '2026-12-17T00:00:00Z',
    ...overrides,
  };
}

describe('browser feature: splitLayout & internal URLs', () => {
  it('640px 미만 너비에서는 2분할 진입을 차단하고 320px 최소 폭을 보장한다', () => {
    expect(canEnableSplitView(639)).toBe(false);
    expect(canEnableSplitView(640)).toBe(true);
    expect(canEnableSplitView(0)).toBe(false);

    // 800px 컨테이너에서 최소 비율은 320/800 = 0.4, 최대 비율은 0.6
    expect(clampSplitRatio(0.1, 800)).toBeCloseTo(0.4, 5);
    expect(clampSplitRatio(0.95, 800)).toBeCloseTo(0.6, 5);
    expect(clampSplitRatio(0.5, 800)).toBeCloseTo(0.5, 5);
  });

  it('그룹 대표 탭은 lastActiveAt이 가장 최신인 탭을 선택한다', () => {
    const older = makeTab({ id: 'tab-old', lastActiveAt: '2026-12-17T01:00:00Z', orderIndex: 0 });
    const newer = makeTab({ id: 'tab-new', lastActiveAt: '2026-12-17T03:00:00Z', orderIndex: 1 });
    expect(selectRepresentativeTab([older, newer])?.id).toBe('tab-new');
    expect(selectRepresentativeTab([])).toBeUndefined();
  });

  it('glance:// 내부 페이지 URL을 정확히 판별한다', () => {
    expect(resolveInternalPage('glance://settings')).toBe('settings');
    expect(resolveInternalPage('glance://downloads')).toBe('downloads');
    expect(resolveInternalPage('glance://newtab')).toBe('newtab');
    expect(resolveInternalPage('https://example.com')).toBeNull();
    expect(isInternalGlanceUrl('glance://settings')).toBe(true);
    expect(isInternalGlanceUrl('https://example.com')).toBe(false);
  });
});

describe('browser feature: browserApi & browserStore', () => {
  beforeEach(() => {
    useBrowserStore.getState().reset();
    useFeedbackStore.getState().reset();
  });

  it('browserApi.navigate가 IPC 커맨드명과 인자를 전달하고 응답을 반환한다', async () => {
    const invoker = vi.fn().mockResolvedValue({ resolvedUrl: 'https://glance.dev' });
    const res = await browserApi.navigate('tab-1', 'glance.dev', { invoker });
    expect(invoker).toHaveBeenCalledWith('browser_navigate', {
      tabId: 'tab-1',
      input: 'glance.dev',
    });
    expect(res.resolvedUrl).toBe('https://glance.dev');
  });

  it('IPC 실패 시 TOAST 에러 코드를 피드백 스토어로 라우팅한다', async () => {
    const invoker = vi.fn().mockRejectedValue({
      code: 'BROWSER_TOAST_NAVIGATE_FAILED',
      message: '페이지 이동에 실패했습니다.',
    });
    await expect(browserApi.navigate('tab-1', 'bad://url', { invoker })).rejects.toBeInstanceOf(
      IpcAppError,
    );
    expect(useFeedbackStore.getState().toasts).toHaveLength(1);
    expect(useFeedbackStore.getState().toasts[0].code).toBe('BROWSER_TOAST_NAVIGATE_FAILED');
  });

  it('browserStore가 탭 하이드레이션 및 실시간 이벤트 패치를 반영한다', () => {
    const t1 = makeTab({ id: 'tab-1', isActive: true, title: 'Tab 1' });
    const t2 = makeTab({ id: 'tab-2', isActive: false, isSleeping: true, title: 'Tab 2' });
    useBrowserStore.getState().hydrateTabs([t1, t2], []);
    expect(useBrowserStore.getState().activeTabId).toBe('tab-1');

    useBrowserStore.getState().applyTabStateChanged({
      tabId: 'tab-2',
      isActive: true,
      isSleeping: false,
      isPinned: true,
      isMuted: false,
      isAudible: true,
    });
    const state = useBrowserStore.getState();
    expect(state.activeTabId).toBe('tab-2');
    expect(state.tabs.find((t) => t.id === 'tab-2')?.isPinned).toBe(true);
    expect(state.audibleByTab['tab-2']).toBe(true);

    useBrowserStore.getState().applyNavigationUpdated({
      tabId: 'tab-2',
      url: 'https://updated.dev',
      title: 'Updated',
      isLoading: false,
      canGoBack: true,
      canGoForward: false,
      isTranslated: true,
    });
    expect(useBrowserStore.getState().translatedByTab['tab-2']).toBe(true);
    expect(useBrowserStore.getState().canGoBackByTab['tab-2']).toBe(true);
  });
});
