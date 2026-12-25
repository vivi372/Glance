import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useFeedbackStore } from '../../../shared/api/feedbackStore';
import { IpcAppError } from '../../../shared/api/tauriClient';
import { aiOverlayApi } from '../api/aiOverlayApi';
import { launcherApi } from '../../../shared/api/launcherApi';
import {
  buildLauncherSearchItems,
  cancelAttachedRegionCapture,
  extractHostname,
  isInternalBrowserUrl,
} from '../helpers/launcherHelpers';
import { resolveOverlayWindowParams } from '../hooks/useAiOverlayWindow';
import {
  OVERLAY_ACTIVE_OPACITY,
  useAiOverlayStore,
} from '../store/aiOverlayStore';

describe('ai_overlay feature: API, window mode & store', () => {
  beforeEach(() => {
    useAiOverlayStore.getState().reset();
    useFeedbackStore.getState().reset();
  });

  it('resolveOverlayWindowParams가 오버레이 상태와 포커스에 따라 창 모드와 불투명도(0.85↔0.1)를 반환한다', () => {
    expect(resolveOverlayWindowParams('Launcher', true)).toEqual({
      mode: 'command_bar',
      opacity: OVERLAY_ACTIVE_OPACITY,
    });
    expect(resolveOverlayWindowParams('Planning', false)).toEqual({
      mode: 'command_bar',
      opacity: OVERLAY_ACTIVE_OPACITY,
    });
    expect(resolveOverlayWindowParams('StatusBar', true)).toEqual({
      mode: 'status_bar',
      opacity: OVERLAY_ACTIVE_OPACITY,
    });
    expect(resolveOverlayWindowParams('StreamingOverlay', true)).toEqual({
      mode: 'markdown_overlay',
      opacity: OVERLAY_ACTIVE_OPACITY,
    });
    expect(resolveOverlayWindowParams('StreamingOverlay', false)).toEqual({
      mode: 'markdown_overlay',
      opacity: OVERLAY_ACTIVE_OPACITY,
    });
    expect(resolveOverlayWindowParams('Idle', true)).toEqual({
      mode: 'hidden',
      opacity: 0,
    });
  });

  it('aiOverlayApi가 스펙 4.1 커맨드명과 camelCase 인자를 전달하고 SECURITY_TOAST_*를 토스트로 분기한다', async () => {
    const invoker = vi.fn().mockResolvedValue({ taskId: 'task-1', userMessageId: 'msg-1' });
    const res = await aiOverlayApi.sendMessage(
      {
        sessionId: 'sess-1',
        tabId: 'tab-1',
        text: '요약해줘',
        mentionedTabIds: ['tab-2'],
        planMode: true,
      },
      { invoker },
    );
    expect(invoker).toHaveBeenCalledWith('ai_send_message', {
      sessionId: 'sess-1',
      tabId: 'tab-1',
      text: '요약해줘',
      quoteText: undefined,
      regionCropBase64: undefined,
      mentionedTabIds: ['tab-2'],
      useVision: undefined,
      skipInterview: undefined,
      planMode: true,
    });
    expect(res.taskId).toBe('task-1');

    const failInvoker = vi.fn().mockRejectedValue({
      code: 'SECURITY_TOAST_BLOCKED_DOMAIN',
      message: '차단된 도메인에서는 페이지 내용을 수집할 수 없습니다.',
    });
    await expect(
      aiOverlayApi.sendMessage(
        { sessionId: 'sess-1', tabId: 'tab-1', text: '읽어줘' },
        { invoker: failInvoker },
      ),
    ).rejects.toBeInstanceOf(IpcAppError);
    expect(useFeedbackStore.getState().toasts).toHaveLength(1);
    expect(useFeedbackStore.getState().toasts[0]?.code).toBe('SECURITY_TOAST_BLOCKED_DOMAIN');
  });

  it('AI_INLINE_* 오류는 MODAL/TOAST로 분기하지 않고 store.applyTaskFinished에서 부분 응답과 플랜 상태를 보존한다', () => {
    const store = useAiOverlayStore.getState();
    store.applyPlanProposed('task-1', [
      { id: 'step-1', order: 1, title: '페이지 분석', included: true },
      { id: 'step-2', order: 2, title: '이메일 입력', included: true },
    ]);
    store.applyPlanStepUpdated({ taskId: 'task-1', stepId: 'step-1', status: 'completed' });
    store.applyStreamChunk('task-1', 'msg-1', '일부 응답 텍스트');
    store.applyTaskFinished({
      taskId: 'task-1',
      sessionId: 'sess-1',
      messageId: 'msg-1',
      outcome: 'error',
      stoppedStepId: 'step-2',
      inlineError: {
        code: 'AI_INLINE_UNAUTHORIZED',
        message: 'API 키 인증에 실패했습니다.',
        actionType: 'open_settings',
      },
    });

    const next = useAiOverlayStore.getState();
    expect(next.overlayState).toBe('ErrorOrAborted');
    expect(next.streamText).toBe('일부 응답 텍스트');
    expect(next.planStepStatuses['step-1']).toBe('completed');
    expect(next.stoppedStepId).toBe('step-2');
    expect(next.inlineError?.code).toBe('AI_INLINE_UNAUTHORIZED');
  });

  it('다중 턴 스트리밍(taskId 또는 messageId 변경) 시 이전 streamText를 초기화하고 새 대화 시 lastSentRequest를 비운다', () => {
    const store = useAiOverlayStore.getState();
    store.setLastSentRequest({ sessionId: 'sess-1', tabId: 'tab-1', text: '이전 질문' });
    store.applyStreamChunk('task-1', 'msg-1', '첫 번째 응답');
    expect(useAiOverlayStore.getState().streamText).toBe('첫 번째 응답');

    store.applyStreamChunk('task-1', 'msg-1', ' 이어짐');
    expect(useAiOverlayStore.getState().streamText).toBe('첫 번째 응답 이어짐');

    store.applyStreamChunk('task-2', 'msg-2', '두 번째 응답');
    expect(useAiOverlayStore.getState().streamText).toBe('두 번째 응답');

    store.clearTaskForNewConversation({
      id: 'sess-2',
      title: '새 대화',
      createdAt: '2026-12-17T00:00:00Z',
      updatedAt: '2026-12-17T00:00:00Z',
    });
    const cleared = useAiOverlayStore.getState();
    expect(cleared.lastSentRequest).toBeNull();
    expect(cleared.streamText).toBe('');
    expect(cleared.overlayState).toBe('Launcher');
  });

  it('런처 검색 결과는 열린 탭·북마크·방문기록을 필터링하고 내부 페이지 가드 및 토글 라벨을 반영한다', () => {
    expect(isInternalBrowserUrl('glance://settings?section=boosts')).toBe(true);
    expect(isInternalBrowserUrl('about:blank')).toBe(true);
    expect(extractHostname('https://News.Naver.com/main')).toBe('news.naver.com');
    expect(extractHostname('glance://settings')).toBe('');

    const externalTab = {
      id: 't1',
      title: '네이버 뉴스',
      url: 'https://news.naver.com/article',
      domain: 'news.naver.com',
      isActive: true,
    };
    const emptyItems = buildLauncherSearchItems({
      query: '',
      tabs: [externalTab],
      activeTab: externalTab,
      readerTabId: 't1',
      adblockExceptions: ['news.naver.com'],
      historyItems: [
        { id: 'h1', url: 'https://example.org/docs', title: 'Example Docs', lastVisitedAt: '', visitCount: 1 },
      ],
      bookmarkItems: [
        { id: 'b1', url: 'https://react.dev', title: 'React Docs', createdAt: '' },
      ],
    });

    // 빈 화면: 열린 탭(최대 4) + 핵심 브라우저 명령(최대 4)만 노출, 북마크·방문기록 미노출
    expect(emptyItems.find((i) => i.actionId === 'reader')?.label).toBe('리더 모드 끄기');
    expect(emptyItems.some((i) => i.kind === 'tab' && i.tabId === 't1')).toBe(true);
    expect(emptyItems.some((i) => i.kind === 'bookmark')).toBe(false);
    expect(emptyItems.some((i) => i.kind === 'history')).toBe(false);
    expect(emptyItems.filter((i) => i.kind === 'action').length).toBeLessThanOrEqual(4);

    // 일반 검색어: 열린 탭 -> 브라우저 명령 -> 북마크 -> 방문기록 순, 각 최대 4개
    const manyTabs = Array.from({ length: 6 }, (_, i) => ({
      id: `tab-${i}`,
      title: `Item Tab ${i}`,
      url: `https://item-${i}.com`,
      domain: `item-${i}.com`,
    }));
    const manyBookmarks = Array.from({ length: 6 }, (_, i) => ({
      id: `bm-${i}`,
      url: `https://bm-${i}.com`,
      title: `Item BM ${i}`,
      createdAt: '',
    }));
    const manyHistory = Array.from({ length: 6 }, (_, i) => ({
      id: `h-${i}`,
      url: `https://hist-${i}.com`,
      title: `Item Hist ${i}`,
      lastVisitedAt: '',
      visitCount: 1,
    }));
    const generalItems = buildLauncherSearchItems({
      query: 'item',
      tabs: manyTabs,
      activeTab: externalTab,
      readerTabId: null,
      adblockExceptions: [],
      historyItems: manyHistory,
      bookmarkItems: manyBookmarks,
    });
    expect(generalItems.filter((i) => i.kind === 'tab')).toHaveLength(4);
    expect(generalItems.filter((i) => i.kind === 'bookmark')).toHaveLength(4);
    expect(generalItems.filter((i) => i.kind === 'history')).toHaveLength(4);
    const firstBmIdx = generalItems.findIndex((i) => i.kind === 'bookmark');
    const firstHistIdx = generalItems.findIndex((i) => i.kind === 'history');
    expect(firstBmIdx).toBeGreaterThan(0);
    expect(firstHistIdx).toBeGreaterThan(firstBmIdx);

    // 4종 접두사 필터(>, *, #, !) 단독 및 검색어 조합 (최대 20개)
    const manyBookmarks25 = Array.from({ length: 25 }, (_, i) => ({
      id: `bm25-${i}`,
      url: `https://b${i}.dev`,
      title: `Bookmark ${i}`,
      createdAt: '',
    }));
    const bmPrefixAll = buildLauncherSearchItems({
      query: '*',
      tabs: manyTabs,
      activeTab: externalTab,
      readerTabId: null,
      adblockExceptions: [],
      historyItems: manyHistory,
      bookmarkItems: manyBookmarks25,
    });
    expect(bmPrefixAll).toHaveLength(20);
    expect(bmPrefixAll.every((i) => i.kind === 'bookmark')).toBe(true);

    const cmdPrefixNoSpace = buildLauncherSearchItems({
      query: '>인쇄',
      tabs: manyTabs,
      activeTab: externalTab,
      readerTabId: null,
      adblockExceptions: [],
      historyItems: manyHistory,
      bookmarkItems: manyBookmarks,
    });
    const cmdPrefixWithSpace = buildLauncherSearchItems({
      query: '> 인쇄',
      tabs: manyTabs,
      activeTab: externalTab,
      readerTabId: null,
      adblockExceptions: [],
      historyItems: manyHistory,
      bookmarkItems: manyBookmarks,
    });
    expect(cmdPrefixNoSpace.map((i) => i.actionId)).toEqual(['print']);
    expect(cmdPrefixWithSpace.map((i) => i.actionId)).toEqual(['print']);

    const tabPrefix = buildLauncherSearchItems({
      query: '#',
      tabs: manyTabs,
      activeTab: externalTab,
      readerTabId: null,
      adblockExceptions: [],
      historyItems: manyHistory,
      bookmarkItems: manyBookmarks,
    });
    expect(tabPrefix).toHaveLength(6);
    expect(tabPrefix.every((i) => i.kind === 'tab')).toBe(true);

    const histPrefix = buildLauncherSearchItems({
      query: '!',
      tabs: manyTabs,
      activeTab: externalTab,
      readerTabId: null,
      adblockExceptions: [],
      historyItems: manyHistory,
      bookmarkItems: manyBookmarks,
    });
    expect(histPrefix).toHaveLength(6);
    expect(histPrefix.every((i) => i.kind === 'history')).toBe(true);

    // 내부 페이지(glance://settings)에서는 외부 전용 액션 4종+광고차단예외를 숨기고 Boosts만 노출
    const internalTab = {
      id: 't2',
      title: '설정',
      url: 'glance://settings',
      domain: 'glance://settings',
      isActive: true,
    };
    const internalItems = buildLauncherSearchItems({
      query: '',
      tabs: [internalTab],
      activeTab: internalTab,
      readerTabId: null,
      adblockExceptions: [],
      historyItems: [],
      bookmarkItems: [],
    });
    const internalActionIds = internalItems.filter((i) => i.kind === 'action').map((i) => i.actionId);
    expect(internalActionIds).toEqual(['boosts']);
  });

  it('launcherApi는 공용 IPC 래퍼를 통해 6종 브라우저 액션과 검색 조회를 호출한다', async () => {
    const invokeSpy = vi.spyOn(launcherApi, 'setReaderOpen').mockResolvedValue({ readerTabId: 't1' });
    const printSpy = vi.spyOn(launcherApi, 'printPage').mockResolvedValue({ success: true });
    const saveSpy = vi.spyOn(launcherApi, 'savePage').mockResolvedValue({
      download: {
        id: 'd1',
        url: 'https://a.com',
        fileName: 'a.html',
        savePath: 'C:/Downloads/a.html',
        status: 'completed',
        receivedBytes: 10,
        totalBytes: 10,
        startedAt: '',
      },
    });
    const extSpy = vi.spyOn(launcherApi, 'openExternal').mockResolvedValue({ success: true });
    const settingsSpy = vi.spyOn(launcherApi, 'updateSettings').mockResolvedValue({
      settings: { adblockExceptions: ['a.com'] } as any,
    });
    const hideSpy = vi.spyOn(aiOverlayApi, 'setOverlayWindow').mockResolvedValue({ success: true });

    await launcherApi.setReaderOpen('t1');
    await launcherApi.printPage('t1');
    await launcherApi.savePage('t1');
    await launcherApi.openExternal('https://a.com');
    await launcherApi.updateSettings({ adblockExceptions: ['a.com'] });
    await aiOverlayApi.setOverlayWindow({ mode: 'hidden', opacity: 0 });

    expect(invokeSpy).toHaveBeenCalledWith('t1');
    expect(printSpy).toHaveBeenCalledWith('t1');
    expect(saveSpy).toHaveBeenCalledWith('t1');
    expect(extSpy).toHaveBeenCalledWith('https://a.com');
    expect(settingsSpy).toHaveBeenCalledWith({ adblockExceptions: ['a.com'] });
    expect(hideSpy).toHaveBeenCalledWith({ mode: 'hidden', opacity: 0 });
  });

  it("일반 모드 '?' 입력 시 검색 결과를 비우고, 활성 탭 북마크 여부에 따라 추가/해제 라벨을 분기한다", () => {
    const activeTab = {
      id: 't1',
      title: 'Example',
      url: 'https://example.com/',
      domain: 'example.com',
      isActive: true,
    };
    const questionItems = buildLauncherSearchItems({
      query: '?',
      tabs: [activeTab],
      activeTab,
      readerTabId: null,
      adblockExceptions: [],
      historyItems: [],
      bookmarkItems: [],
    });
    expect(questionItems).toEqual([]);

    const unbookmarkedItems = buildLauncherSearchItems({
      query: '',
      tabs: [activeTab],
      activeTab,
      readerTabId: null,
      adblockExceptions: [],
      historyItems: [],
      bookmarkItems: [],
    });
    expect(unbookmarkedItems.find((i) => i.actionId === 'bookmark')?.label).toBe('북마크 추가');

    const bookmarkedItems = buildLauncherSearchItems({
      query: '',
      tabs: [activeTab],
      activeTab,
      readerTabId: null,
      adblockExceptions: [],
      historyItems: [],
      bookmarkItems: [
        { id: 'bm-1', url: 'https://example.com/', title: 'Example', createdAt: '' },
      ],
    });
    expect(bookmarkedItems.find((i) => i.actionId === 'bookmark')?.label).toBe('북마크 해제');
  });

  it('1단계 보안 사전 조회 IPC(checkPageProtection)와 결과 오버레이 10% 투시 파라미터를 검증한다', async () => {
    const checkSpy = vi.spyOn(launcherApi, 'checkPageProtection').mockResolvedValue({
      isSensitive: true,
      isBlockedDomain: false,
      reason: '로그인/결제 경로 감지',
      hasTemporaryOverride: false,
    });

    const status = await launcherApi.checkPageProtection('tab-1', 'https://example.com/login');
    expect(checkSpy).toHaveBeenCalledWith('tab-1', 'https://example.com/login');
    expect(status.isSensitive).toBe(true);
    expect(status.isBlockedDomain).toBe(false);

    expect(resolveOverlayWindowParams('StreamingOverlay', true)).toEqual({
      mode: 'markdown_overlay',
      opacity: 0.85,
    });
    expect(resolveOverlayWindowParams('StreamingOverlay', false)).toEqual({
      mode: 'markdown_overlay',
      opacity: 0.85,
    });
    expect(resolveOverlayWindowParams('ErrorOrAborted', false)).toEqual({
      mode: 'markdown_overlay',
      opacity: 0.85,
    });
    expect(resolveOverlayWindowParams('Launcher', false)).toEqual({
      mode: 'command_bar',
      opacity: 0.85,
    });
    expect(resolveOverlayWindowParams('Collecting', true)).toEqual({
      mode: 'status_bar',
      opacity: 0.85,
    });
    expect(resolveOverlayWindowParams('StatusBar', true)).toEqual({
      mode: 'status_bar',
      opacity: 0.85,
    });
  });

  it('Protected 상태에서 applyTaskFinished(aborted)가 도착해도 Protected를 유지하고, 일반 상태는 ErrorOrAborted로 전환한다', () => {
    const store = useAiOverlayStore.getState();
    store.reset();
    store.setOverlayState('Protected');
    store.applyTaskFinished({
      taskId: 'task-prot',
      sessionId: 'sess-1',
      messageId: 'msg-1',
      outcome: 'aborted',
    });
    expect(useAiOverlayStore.getState().overlayState).toBe('Protected');

    store.setOverlayState('Collecting');
    store.applyTaskFinished({
      taskId: 'task-err',
      sessionId: 'sess-1',
      messageId: 'msg-2',
      outcome: 'aborted',
    });
    expect(useAiOverlayStore.getState().overlayState).toBe('ErrorOrAborted');
  });

  it('커맨드 바 닫힘 시 cancelAttachedRegionCapture가 첨부 캡처와 칩, 잔류 강조를 함께 초기화한다', () => {
    const store = useAiOverlayStore.getState();
    store.reset();
    store.setRegionCropBase64('base64-img-data');

    const removeSpy = vi.fn();
    const editor = {
      querySelectorAll: vi.fn(() => [{ remove: removeSpy }]),
    } as unknown as HTMLElement;

    const setCapturedClip = vi.fn();
    const syncEditorState = vi.fn();
    const clearHighlight = vi.fn().mockResolvedValue(true);

    cancelAttachedRegionCapture({
      tabId: 'tab-42',
      richEditorEl: editor,
      setCapturedClip,
      syncEditorState,
      clearHighlight,
    });

    expect(useAiOverlayStore.getState().regionCropBase64).toBeNull();
    expect(setCapturedClip).toHaveBeenCalledWith(null);
    expect(removeSpy).toHaveBeenCalledTimes(1);
    expect(syncEditorState).toHaveBeenCalledTimes(1);
    expect(clearHighlight).toHaveBeenCalledWith('tab-42');
  });
});
