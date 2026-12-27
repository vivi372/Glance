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
import { dispatchContextMenuAction } from '../hooks/useBrowserEvents';
import { computeShouldShowWebview } from '../hooks/useViewportSync';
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

  it('dispatchContextMenuAction이 10종 우클릭 메뉴 액션을 모두 올바른 IPC로 라우팅한다', async () => {
    const t1 = makeTab({ id: 'tab-1', url: 'https://glance.dev', isActive: true });
    useBrowserStore.getState().hydrateTabs([t1], []);

    const createTabSpy = vi.spyOn(browserApi, 'createTab').mockResolvedValue({ tab: t1 });
    const getTabsSpy = vi.spyOn(browserApi, 'getTabs').mockResolvedValue({
      tabs: [t1],
      groups: [],
      splitState: { enabled: false, focusedPane: 'left', splitRatio: 0.5 },
    });
    const openPreviewSpy = vi
      .spyOn(browserApi, 'openPreview')
      .mockResolvedValue({ previewId: 'pv-1', url: 'https://glance.dev/link' });
    const splitSpy = vi.spyOn(browserApi, 'setSplitView').mockResolvedValue({
      splitState: { enabled: true, focusedPane: 'right', splitRatio: 0.5 },
    });
    const printSpy = vi.spyOn(browserApi, 'printPage').mockResolvedValue({ success: true });
    const saveSpy = vi.spyOn(browserApi, 'savePage').mockResolvedValue({
      download: {
        id: 'dl-1',
        url: 'https://glance.dev',
        fileName: 'page.html',
        savePath: 'C:/Downloads/page.html',
        receivedBytes: 10,
        status: 'completed',
        startedAt: '2026-12-17T00:00:00Z',
      },
    });
    const externalSpy = vi.spyOn(browserApi, 'openExternal').mockResolvedValue({ success: true });
    const navSpy = vi
      .spyOn(browserApi, 'navigate')
      .mockResolvedValue({ resolvedUrl: 'glance://settings' });

    await dispatchContextMenuAction({ tabId: 'tab-1', action: 'new_tab', linkUrl: 'https://a.dev' });
    expect(createTabSpy).toHaveBeenCalled();
    void getTabsSpy;

    await dispatchContextMenuAction({ tabId: 'tab-1', action: 'preview', linkUrl: 'https://glance.dev/link' });
    expect(openPreviewSpy).toHaveBeenCalledWith('https://glance.dev/link');
    expect(useBrowserStore.getState().miniPreview?.previewId).toBe('pv-1');


    useBrowserStore.getState().hydrateTabs(
      [
        {
          id: 'tab-1',
          url: 'https://naver.com',
          title: 'NAVER',
          orderIndex: 0,
          isActive: true,
          isSleeping: false,
          isPinned: false,
          isMuted: false,
          lastActiveAt: '2026-12-20T00:00:00Z',
          createdAt: '2026-12-20T00:00:00Z',
          updatedAt: '2026-12-20T00:00:00Z',
        },
        {
          id: 'tab-2',
          url: 'https://youtube.com',
          title: 'YouTube',
          orderIndex: 1,
          isActive: false,
          isSleeping: false,
          isPinned: false,
          isMuted: false,
          lastActiveAt: '2026-12-20T00:00:01Z',
          createdAt: '2026-12-20T00:00:01Z',
          updatedAt: '2026-12-20T00:00:01Z',
        },
      ],
      [],
      { enabled: false, focusedPane: 'left', splitRatio: 0.5 },
    );
    await dispatchContextMenuAction({ tabId: 'tab-1', action: 'split_view' });
    // 화면 분할(2-Pane) 임시 비활성화 상태에서는 활성화 IPC가 호출되지 않는다.
    expect(splitSpy).not.toHaveBeenCalled();

    await dispatchContextMenuAction({ tabId: 'tab-1', action: 'print' });
    expect(printSpy).toHaveBeenCalledWith('tab-1');

    await dispatchContextMenuAction({ tabId: 'tab-1', action: 'save_page', linkUrl: 'https://glance.dev' });
    expect(saveSpy).toHaveBeenCalledWith('tab-1', 'page', 'https://glance.dev');

    await dispatchContextMenuAction({ tabId: 'tab-1', action: 'save_image', imageUrl: 'https://glance.dev/a.png' });
    expect(saveSpy).toHaveBeenCalledWith('tab-1', 'image', 'https://glance.dev/a.png');

    await dispatchContextMenuAction({ tabId: 'tab-1', action: 'open_external', linkUrl: 'https://glance.dev' });
    expect(externalSpy).toHaveBeenCalledWith('https://glance.dev');

    await dispatchContextMenuAction({ tabId: 'tab-1', action: 'open_settings' });
    expect(createTabSpy).toHaveBeenCalledWith({ url: 'glance://settings', activate: true });
    expect(navSpy).not.toHaveBeenCalled();

    const closeSpy = vi.spyOn(browserApi, 'closeTab').mockResolvedValue({ nextActiveTabId: 'tab-2' });
    await dispatchContextMenuAction({ tabId: 'tab-1', action: 'close_tab' });
    expect(closeSpy).toHaveBeenCalledWith('tab-1');

    await dispatchContextMenuAction({ tabId: 'tab-1', action: 'copy_link', linkUrl: 'https://glance.dev' });

    vi.restoreAllMocks();
  });

  it('browserApi Boosts CRUD 및 썸네일 조회가 스펙 4.1 계약을 따른다', async () => {
    const invoker = vi.fn().mockResolvedValue({
      item: {
        id: 'boost-1',
        domainPattern: 'example.com',
        customCss: 'body{color:red;}',
        customJs: '',
        isEnabled: true,
        createdAt: '2026-12-17T00:00:00Z',
        updatedAt: '2026-12-17T00:00:00Z',
      },
    });
    const boostRes = await browserApi.upsertBoost(
      { domainPattern: 'example.com', customCss: 'body{color:red;}', customJs: '', isEnabled: true },
      { invoker },
    );
    expect(boostRes.item.domainPattern).toBe('example.com');

    const thumbInvoker = vi.fn().mockResolvedValue({ thumbnails: { 'tab-1': 'data:image/jpeg;base64,AAA' } });
    const thumbs = await browserApi.getTabThumbnails({ invoker: thumbInvoker });
    expect(thumbs.thumbnails['tab-1']).toContain('data:image/jpeg');
  });

  it('computeShouldShowWebview가 겹침 가시성(내부 페이지·모달·리더·미니프리뷰·오류·오버레이)을 모두 반영한다', () => {
    const base = {
      activeUrl: 'https://glance.dev',
      isInternalModalOpen: false,
      hasReaderOpen: false,
      hasMiniPreviewOpen: false,
      hasFeedbackModal: false,
      hasTabError: false,
      isOverlayOpen: false,
    };
    expect(computeShouldShowWebview(base)).toBe(true);
    expect(computeShouldShowWebview({ ...base, activeUrl: 'glance://settings' })).toBe(false);
    expect(computeShouldShowWebview({ ...base, activeUrl: 'glance://downloads' })).toBe(false);
    expect(computeShouldShowWebview({ ...base, isInternalModalOpen: true })).toBe(false);
    expect(computeShouldShowWebview({ ...base, hasReaderOpen: true })).toBe(false);
    expect(computeShouldShowWebview({ ...base, hasMiniPreviewOpen: true })).toBe(false);
    expect(computeShouldShowWebview({ ...base, hasFeedbackModal: true })).toBe(false);
    expect(computeShouldShowWebview({ ...base, hasTabError: true })).toBe(false);
    expect(computeShouldShowWebview({ ...base, isOverlayOpen: true })).toBe(false);
  });

  it('iframe 빈 공간 우클릭 new_tab 시 linkUrl이 없으면 최상위 활성 탭 URL로 새 탭을 연다', async () => {
    useBrowserStore.getState().hydrateTabs(
      [
        {
          id: 'tab-top',
          url: 'https://www.naver.com/',
          title: 'NAVER',
          orderIndex: 0,
          isActive: true,
          isSleeping: false,
          isPinned: false,
          isMuted: false,
          lastActiveAt: '2026-12-24T00:00:00Z',
          createdAt: '2026-12-24T00:00:00Z',
          updatedAt: '2026-12-24T00:00:00Z',
        },
      ],
      [],
      { enabled: false, focusedPane: 'left', splitRatio: 0.5 },
    );
    const createTabSpy = vi.spyOn(browserApi, 'createTab').mockResolvedValue({
      tab: {
        id: 'tab-new',
        url: 'https://www.naver.com/',
        title: 'NAVER',
        orderIndex: 1,
        isActive: true,
        isSleeping: false,
        isPinned: false,
        isMuted: false,
        lastActiveAt: '2026-12-24T00:00:01Z',
        createdAt: '2026-12-24T00:00:01Z',
        updatedAt: '2026-12-24T00:00:01Z',
      },
    });

    await dispatchContextMenuAction({ tabId: 'tab-top', action: 'new_tab' });
    expect(createTabSpy).toHaveBeenCalledWith(
      expect.objectContaining({ url: 'https://www.naver.com/', openerTabId: 'tab-top' }),
    );
  });

  it('setTabs 및 applyStateSnapshot 호출 시 닫힌 탭의 *ByTab 고아 키가 정리된다', () => {
    const store = useBrowserStore.getState();
    store.setTabs([
      {
        id: 'tab-keep',
        url: 'https://keep.example',
        title: 'Keep',
        orderIndex: 0,
        isActive: true,
        isSleeping: false,
        isPinned: false,
        isMuted: false,
        lastActiveAt: '2026-12-27T00:00:00Z',
        createdAt: '2026-12-27T00:00:00Z',
        updatedAt: '2026-12-27T00:00:00Z',
      },
      {
        id: 'tab-closed',
        url: 'https://closed.example',
        title: 'Closed',
        orderIndex: 1,
        isActive: false,
        isSleeping: false,
        isPinned: false,
        isMuted: false,
        lastActiveAt: '2026-12-27T00:00:00Z',
        createdAt: '2026-12-27T00:00:00Z',
        updatedAt: '2026-12-27T00:00:00Z',
      },
    ]);
    useBrowserStore.setState({
      thumbnailDataByTab: { 'tab-keep': 'data:keep', 'tab-closed': 'data:closed' },
      thumbnailStatusByTab: { 'tab-keep': 'ready', 'tab-closed': 'ready' },
      translatedByTab: { 'tab-keep': true, 'tab-closed': true },
      loadingByTab: { 'tab-keep': false, 'tab-closed': true },
      canGoBackByTab: { 'tab-keep': true, 'tab-closed': true },
      canGoForwardByTab: { 'tab-keep': false, 'tab-closed': true },
      audibleByTab: { 'tab-keep': false, 'tab-closed': true },
      errorByTab: { 'tab-keep': undefined, 'tab-closed': 'err' },
      zoomByTab: { 'tab-keep': 100, 'tab-closed': 125 },
      themeColorByTab: { 'tab-keep': '#111111', 'tab-closed': '#222222' },
    });

    // 1) setTabs로 tab-closed 제거 시 모든 *ByTab 맵에서 tab-closed 고아 키가 정리됨
    useBrowserStore.getState().setTabs((prev) => prev.filter((t) => t.id === 'tab-keep'));
    let state = useBrowserStore.getState();
    expect(state.thumbnailDataByTab).toEqual({ 'tab-keep': 'data:keep' });
    expect(state.translatedByTab).toEqual({ 'tab-keep': true });
    expect(state.zoomByTab).toEqual({ 'tab-keep': 100 });
    expect(state.themeColorByTab).toEqual({ 'tab-keep': '#111111' });
    expect('tab-closed' in state.canGoBackByTab).toBe(false);
    expect('tab-closed' in state.audibleByTab).toBe(false);

    // 2) applyStateSnapshot으로 tab-keep도 교체 시 이전 고아 키가 정리됨
    useBrowserStore.getState().applyStateSnapshot({
      tabs: [
        {
          id: 'tab-new',
          url: 'https://new.example',
          title: 'New',
          orderIndex: 0,
          isActive: true,
          isSleeping: false,
          isPinned: false,
          isMuted: false,
          lastActiveAt: '2026-12-27T00:01:00Z',
          createdAt: '2026-12-27T00:01:00Z',
          updatedAt: '2026-12-27T00:01:00Z',
        },
      ],
      groups: [],
      activeTabId: 'tab-new',
      splitState: { enabled: false, focusedPane: 'left', splitRatio: 0.5 },
      readerTabId: null,
      preview: null,
      canGoBackByTab: { 'tab-new': false },
      canGoForwardByTab: { 'tab-new': false, 'tab-keep': true },
    });
    state = useBrowserStore.getState();
    expect(state.thumbnailDataByTab).toEqual({});
    expect(state.translatedByTab).toEqual({});
    expect(state.canGoForwardByTab).toEqual({ 'tab-new': false });
  });
});
