import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useFeedbackStore } from '../../../shared/api/feedbackStore';
import { IpcAppError, listenEvent } from '../../../shared/api/tauriClient';
import type { TabDto } from '../../../shared/types/ipc';
import { isTauriRuntime } from '../../../shared/utils/runtime';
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

describe('browser feature: browserApi, browserStore & runtime fallback', () => {
  beforeEach(() => {
    useBrowserStore.getState().reset();
    useFeedbackStore.getState().reset();
  });

  it('비-Tauri 런타임에서는 listenEvent가 예외나 토스트 없이 no-op 해제를 반환한다', async () => {
    expect(isTauriRuntime()).toBe(false);
    const unlisten = await listenEvent('browser:tab_state_changed', () => {});
    expect(() => unlisten()).not.toThrow();
    expect(useFeedbackStore.getState().toasts).toHaveLength(0);
  });

  it('browserApi 요청/응답 계약이 스펙 4.1(listBookmarks limit, savePage saveType, getReaderContent 등)과 일치한다', async () => {
    const invoker = vi.fn().mockResolvedValue({
      items: [],
      hasMore: false,
      nextCursor: null,
    });
    await browserApi.listBookmarks(50, undefined, { invoker });
    expect(invoker).toHaveBeenCalledWith('browser_list_bookmarks', {
      limit: 50,
      cursor: undefined,
    });

    const saveInvoker = vi.fn().mockResolvedValue({
      download: {
        id: 'dl-1',
        url: 'https://glance.dev',
        fileName: 'page.html',
        savePath: 'C:/Downloads/page.html',
        receivedBytes: 100,
        status: 'completed',
        startedAt: '2026-12-17T00:00:00Z',
      },
    });
    const saved = await browserApi.savePage('tab-1', 'page', undefined, { invoker: saveInvoker });
    expect(saveInvoker).toHaveBeenCalledWith('browser_save_page', {
      tabId: 'tab-1',
      saveType: 'page',
      targetUrl: undefined,
    });
    expect(saved.download.id).toBe('dl-1');

    const readerInvoker = vi.fn().mockResolvedValue({
      title: '리더 제목',
      contentHtml: '<p>본문</p>',
    });
    const reader = await browserApi.getReaderContent('tab-1', { invoker: readerInvoker });
    expect(reader.title).toBe('리더 제목');

    const acInvoker = vi.fn().mockResolvedValue({
      inlineSuggestion: 'glance.dev',
      items: [{ kind: 'history', url: 'https://glance.dev', title: 'Glance' }],
    });
    const ac = await browserApi.getAutocomplete('glan', 8, { invoker: acInvoker });
    expect(ac.inlineSuggestion).toBe('glance.dev');
    expect(ac.items).toHaveLength(1);
  });

  it('IPC 실패 시 TOAST 에러 코드를 피드백 스토어로 라우팅한다', async () => {
    const invoker = vi.fn().mockRejectedValue({
      code: 'BROWSER_TOAST_INVALID_URL',
      message: '올바른 주소가 아닙니다.',
    });
    await expect(browserApi.navigate('tab-1', 'bad://url', { invoker })).rejects.toBeInstanceOf(
      IpcAppError,
    );
    expect(useFeedbackStore.getState().toasts).toHaveLength(1);
    expect(useFeedbackStore.getState().toasts[0].code).toBe('BROWSER_TOAST_INVALID_URL');
  });

  it('browserStore가 탭 하이드레이션, errorMessage 로딩 오류 폴백, 리더/미니프리뷰 상태를 관리한다', () => {
    const t1 = makeTab({ id: 'tab-1', isActive: true, title: 'Tab 1' });
    const t2 = makeTab({ id: 'tab-2', isActive: false, isSleeping: true, title: 'Tab 2' });
    useBrowserStore.getState().hydrateTabs([t1, t2], []);
    expect(useBrowserStore.getState().activeTabId).toBe('tab-1');

    useBrowserStore.getState().applyNavigationUpdated({
      tabId: 'tab-1',
      url: 'https://timeout.dev',
      title: 'Timeout',
      isLoading: false,
      canGoBack: false,
      canGoForward: false,
      errorMessage: '페이지 응답 시간이 초과되었습니다.',
    });
    expect(useBrowserStore.getState().errorByTab['tab-1']).toBe(
      '페이지 응답 시간이 초과되었습니다.',
    );

    useBrowserStore.getState().applyNavigationUpdated({
      tabId: 'tab-1',
      url: 'https://timeout.dev',
      title: 'Recovered',
      isLoading: false,
      canGoBack: false,
      canGoForward: false,
    });
    expect(useBrowserStore.getState().errorByTab['tab-1']).toBeUndefined();

    useBrowserStore.getState().setReaderView('tab-1', {
      title: 'Article',
      contentHtml: '<p>Body</p>',
    });
    expect(useBrowserStore.getState().readerContent?.title).toBe('Article');
  });
});
