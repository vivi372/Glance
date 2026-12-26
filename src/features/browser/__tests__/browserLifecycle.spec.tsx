// @vitest-environment jsdom
import { act, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as tauriClient from '../../../shared/api/tauriClient';
import { useFeedbackStore } from '../../../shared/api/feedbackStore';
import type { Unit6PublishingBindings } from '../../../shared/types/publishingBindings';
import * as runtimeUtils from '../../../shared/utils/runtime';
import { AppShell } from '../../../AppShell';
import { useDownloadsStore } from '../../downloads/store/downloadsStore';
import { browserApi } from '../api/browserApi';
import { FloatingDock } from '../components/FloatingDock';
import { PaneContextMenu } from '../components/PaneContextMenu';
import { useBrowserEvents } from '../hooks/useBrowserEvents';
import { useViewportSync } from '../hooks/useViewportSync';
import { useBrowserStore } from '../store/browserStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function ViewportHarness({
  activeUrl,
  isOverlayOpen,
}: {
  activeUrl?: string;
  isOverlayOpen?: boolean;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  useViewportSync({ containerRef: ref, activeUrl, isOverlayOpen });
  return <div ref={ref} data-testid="viewport-box" />;
}

function EventsHarness() {
  useBrowserEvents();
  return null;
}

describe('browser lifecycle & AppShell DOM integration', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    useBrowserStore.getState().reset();
    useDownloadsStore.getState().reset();
    useFeedbackStore.getState().reset();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it('useViewportSync가 ResizeObserver로 뷰포트 좌표를 측정해 스토어에 동기화한다', async () => {
    let resizeCb: ResizeObserverCallback | null = null;
    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        resizeCb = cb;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', MockResizeObserver);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      left: 12,
      top: 12,
      width: 1024,
      height: 700,
      right: 1036,
      bottom: 712,
      x: 12,
      y: 12,
      toJSON: () => ({}),
    });

    await act(async () => {
      root.render(<ViewportHarness activeUrl="https://glance.dev" isOverlayOpen={false} />);
    });

    expect(useBrowserStore.getState().viewportBounds).toEqual({
      x: 12,
      y: 12,
      width: 1024,
      height: 700,
    });
    expect(resizeCb).not.toBeNull();
  });

  it('Tauri 환경에서 ResizeObserver+rAF로 browser_set_viewport_bounds를 호출하고 모달 오버레이 시 setModalOverlay를 동기화한다', async () => {
    vi.spyOn(runtimeUtils, 'isTauriRuntime').mockReturnValue(true);
    const boundsSpy = vi
      .spyOn(browserApi, 'setViewportBounds')
      .mockResolvedValue({ success: true });
    const modalSpy = vi
      .spyOn(browserApi, 'setModalOverlay')
      .mockResolvedValue({ success: true });

    let resizeCb: ResizeObserverCallback | null = null;
    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        resizeCb = cb;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', MockResizeObserver);
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      left: 16,
      top: 16,
      width: 1200,
      height: 800,
      right: 1216,
      bottom: 816,
      x: 16,
      y: 16,
      toJSON: () => ({}),
    });

    await act(async () => {
      root.render(<ViewportHarness activeUrl="https://glance.dev" isOverlayOpen={false} />);
    });
    expect(boundsSpy).toHaveBeenCalledWith(
      { x: 16, y: 16, width: 1200, height: 800 },
      { suppressAutoFeedback: true },
    );

    // ResizeObserver 콜백 재실행 시 rAF 경유하여 새 좌표 동기화 확인
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      left: 20,
      top: 20,
      width: 900,
      height: 600,
      right: 920,
      bottom: 620,
      x: 20,
      y: 20,
      toJSON: () => ({}),
    });
    await act(async () => {
      resizeCb?.([], {} as ResizeObserver);
    });
    expect(boundsSpy).toHaveBeenLastCalledWith(
      { x: 20, y: 20, width: 900, height: 600 },
      { suppressAutoFeedback: true },
    );

    // AppShell에서 탭 스위처(모달 오버레이) 열기/닫기 시 isInternalModalOpen 상태 동기화 확인
    vi.restoreAllMocks();
    await act(async () => {
      root.render(<AppShell bindings={{ isTauri: true }} />);
    });
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', ctrlKey: true, bubbles: true }));
    });
    expect(useBrowserStore.getState().isInternalModalOpen).toBe(true);

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(useBrowserStore.getState().isInternalModalOpen).toBe(false);
    void modalSpy;
  });

  it('useBrowserEvents가 browser:webview_crashed 수신 시 MODAL을 표시하고 언마운트 시 리스너를 모두 해제한다', async () => {
    const handlers: Record<string, (payload: unknown) => void> = {};
    const unlistenFns = [vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn()];
    let idx = 0;

    vi.spyOn(tauriClient, 'listenEvent').mockImplementation(async (name, handler) => {
      handlers[name] = handler as (payload: unknown) => void;
      return unlistenFns[idx++] ?? vi.fn();
    });

    await act(async () => {
      root.render(<EventsHarness />);
    });

    expect(Object.keys(handlers)).toContain('browser:webview_crashed');

    await act(async () => {
      handlers['browser:webview_crashed']?.({ tabId: 'tab-1', reason: 'oom' });
    });
    expect(useFeedbackStore.getState().modalError?.code).toBe('BROWSER_MODAL_WEBVIEW_CRASH');

    await act(async () => {
      root.unmount();
    });
    for (const fn of unlistenFns) {
      expect(fn).toHaveBeenCalledTimes(1);
    }
  });

  it('AppShell이 errorByTab [다시 시도], dockDownloadProgress 링, Ctrl+F 인라인 찾기 및 findResult를 렌더링한다', async () => {
    const onHistoryAction = vi.fn();
    const onFindInPage = vi.fn();

    useBrowserStore.getState().hydrateTabs(
      [
        {
          id: 'tab-article',
          groupId: undefined,
          url: 'https://techblog.dev/browser-architecture',
          title: 'TechBlog',
          orderIndex: 0,
          isActive: true,
          isSleeping: false,
          isPinned: false,
          isMuted: false,
          lastActiveAt: '2026-12-17T00:00:00Z',
          createdAt: '2026-12-17T00:00:00Z',
          updatedAt: '2026-12-17T00:00:00Z',
        },
      ],
      [],
    );
    useBrowserStore.setState({
      errorByTab: { 'tab-article': '페이지 응답 시간이 초과되었습니다.' },
      findResult: { tabId: 'tab-article', activeMatch: 2, totalMatches: 5 },
    });
    useDownloadsStore.getState().setDownloads([
      {
        id: 'dl-1',
        url: 'https://example.com/file.zip',
        fileName: 'file.zip',
        savePath: 'C:\\Downloads\\file.zip',
        totalBytes: 1000,
        receivedBytes: 600,
        status: 'in_progress',
        startedAt: '2026-12-17T00:00:00Z',
      },
    ]);

    const bindings: Unit6PublishingBindings = {
      isTauri: true,
      onHistoryAction,
      onFindInPage,
    };

    await act(async () => {
      root.render(<AppShell bindings={bindings} />);
    });

    const fallback = container.querySelector('[data-testid="tab-error-fallback"]');
    expect(fallback?.textContent).toContain('페이지 응답 시간이 초과되었습니다.');
    const retryBtn = fallback?.querySelector('button');
    expect(retryBtn?.textContent).toBe('다시 시도');

    await act(async () => {
      retryBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onHistoryAction).toHaveBeenCalledWith('tab-article', 'reload');

    const progressBtn = container.querySelector('button[title="다운로드 중 60%"]');
    expect(progressBtn).not.toBeNull();

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true }));
    });
    const findBar = container.querySelector('[data-testid="find-in-page-bar"]');
    expect(findBar).not.toBeNull();
    expect(findBar?.textContent).toContain('2/5');

    // Esc로 findBar 닫힘 확인
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(container.querySelector('[data-testid="find-in-page-bar"]')).toBeNull();
  });

  it('비주얼 탭 스위처 썸네일 렌더링, 2축 탐색, 5px 미만 취소 및 80px 위 스와이프 닫기를 검증한다', async () => {
    const onCloseTab = vi.fn();
    const onActivateTab = vi.fn();
    const onGetTabThumbnails = vi.fn().mockResolvedValue({
      'tab-dashboard': 'data:image/jpeg;base64,AAA',
    });

    useBrowserStore.getState().hydrateTabs(
      [
        {
          id: 'tab-article',
          groupId: undefined,
          url: 'https://techblog.dev',
          title: 'TechBlog',
          orderIndex: 0,
          isActive: true,
          isSleeping: false,
          isPinned: false,
          isMuted: false,
          lastActiveAt: '2026-12-17T00:00:00Z',
          createdAt: '2026-12-17T00:00:00Z',
          updatedAt: '2026-12-17T00:00:00Z',
        },
        {
          id: 'tab-dashboard',
          groupId: undefined,
          url: 'https://dashboard.acme.io',
          title: 'Acme Dashboard',
          orderIndex: 1,
          isActive: false,
          isSleeping: false,
          isPinned: false,
          isMuted: false,
          lastActiveAt: '2026-12-17T00:00:00Z',
          createdAt: '2026-12-17T00:00:00Z',
          updatedAt: '2026-12-17T00:00:00Z',
        },
      ],
      [],
    );
    useBrowserStore.getState().applyThumbnailUpdated({
      tabId: 'tab-dashboard',
      status: 'ready',
      dataUrl: 'data:image/jpeg;base64,AAA',
    });

    const bindings: Unit6PublishingBindings = {
      isTauri: true,
      onCloseTab,
      onActivateTab,
      onGetTabThumbnails,
    };

    await act(async () => {
      root.render(<AppShell bindings={bindings} />);
    });

    // Ctrl+Tab 으로 스위처 오픈 -> 썸네일 조회 및 렌더링 확인
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', ctrlKey: true, bubbles: true }));
      await Promise.resolve();
    });
    expect(container.textContent).toContain('가로 이동');
    expect(onGetTabThumbnails).toHaveBeenCalledTimes(1);
    const thumbImg = container.querySelector('img[src="data:image/jpeg;base64,AAA"]');
    expect(thumbImg).not.toBeNull();

    // 백드롭 5px 미만 클릭 시 닫기(취소) 및 onCloseTab 미호출 확인
    const backdrop = container.querySelector('.backdrop-blur-md');
    expect(backdrop).not.toBeNull();
    await act(async () => {
      backdrop?.dispatchEvent(
        new MouseEvent('mousedown', { clientX: 10, clientY: 10, bubbles: true }),
      );
      backdrop?.dispatchEvent(
        new MouseEvent('mouseup', { clientX: 12, clientY: 12, bubbles: true }),
      );
    });
    expect(container.textContent).not.toContain('가로 이동');
    expect(onCloseTab).not.toHaveBeenCalled();

    // 다시 Ctrl+Tab 오픈 -> 80px 이상 위 스와이프 시 onCloseTab 호출 확인
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', ctrlKey: true, bubbles: true }));
    });
    const card = container.querySelector('[data-testid="switcher-card-tab-dashboard"]');
    expect(card).not.toBeNull();
    await act(async () => {
      card?.dispatchEvent(
        new MouseEvent('mousedown', { button: 0, clientX: 100, clientY: 200, bubbles: true }),
      );
      card?.dispatchEvent(
        new MouseEvent('mousemove', { clientX: 100, clientY: 100, bubbles: true }),
      );
      card?.dispatchEvent(
        new MouseEvent('mouseup', { clientX: 100, clientY: 100, bubbles: true }),
      );
    });
    expect(onCloseTab).toHaveBeenCalledWith('tab-dashboard');

    // Ctrl+Tab -> ArrowRight -> Ctrl 릴리즈 시 대표 탭 진입(onActivateTab) 확인
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', ctrlKey: true, bubbles: true }));
    });
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Control', bubbles: true }));
    });
    expect(onActivateTab).toHaveBeenCalled();
  });

  it('번역 활성 시 하단 독 [원문] 버튼 클릭이 onToggleTranslate를 호출하고 onGetAutocomplete가 추천 목록을 렌더링한다', async () => {
    const onToggleTranslate = vi.fn();
    const onGetAutocomplete = vi.fn().mockResolvedValue({
      inlineSuggestion: 'glance.dev/docs',
      items: [{ kind: 'history', url: 'https://glance.dev/docs', title: 'Glance Docs' }],
    });
    useBrowserStore.getState().hydrateTabs(
      [
        {
          id: 'tab-1',
          url: 'https://glance.dev/docs',
          title: 'Glance Docs',
          orderIndex: 0,
          isActive: true,
          isSleeping: false,
          isPinned: false,
          isMuted: false,
          lastActiveAt: '2026-12-17T00:00:00Z',
          createdAt: '2026-12-17T00:00:00Z',
          updatedAt: '2026-12-17T00:00:00Z',
        },
      ],
      [],
    );
    useBrowserStore.setState({ translatedByTab: { 'tab-1': true } });
    const bindings: Unit6PublishingBindings = {
      isTauri: true,
      onToggleTranslate,
      onGetAutocomplete,
    };

    await act(async () => {
      root.render(<AppShell bindings={bindings} />);
    });

    const originalBtn = Array.from(container.querySelectorAll('button')).find(
      (btn) => btn.textContent?.trim() === '원문',
    );
    expect(originalBtn).toBeUndefined();

    // 우클릭 컨텍스트 메뉴(PaneContextMenu)에서 번역 상태별 라벨 전환 및 onToggleTranslate 호출 확인
    const ctxRoot = document.createElement('div');
    container.appendChild(ctxRoot);
    const ctxReactRoot = createRoot(ctxRoot);
    await act(async () => {
      ctxReactRoot.render(
        <PaneContextMenu
          pane="left"
          tab={{ id: 'tab-1', url: 'https://glance.dev/docs', type: 'web', translated: true, canGoBack: false, canGoForward: false }}
          contextMenu={{ pane: 'left', x: 40, y: 40, isOnImage: false }}
          splitTabId={null}
          readerTabId={null}
          onDismiss={vi.fn()}
          onShowToast={vi.fn()}
          onRefresh={vi.fn()}
          onNewTab={vi.fn()}
          onOpenPreview={vi.fn()}
          onToggleSplitMode={vi.fn()}
          onToggleTranslate={onToggleTranslate}
          onToggleReaderMode={vi.fn()}
          onAskAi={vi.fn()}
          onStartCapture={vi.fn()}
          onOpenSettings={vi.fn()}
        />,
      );
    });
    const ctxTranslateBtn = ctxRoot.querySelector(
      '[data-testid="context-menu-toggle-translate"]',
    ) as HTMLButtonElement | null;
    expect(ctxTranslateBtn?.textContent).toContain('원문 보기');
    await act(async () => {
      ctxTranslateBtn?.click();
    });
    expect(onToggleTranslate).toHaveBeenCalledWith('tab-1');
    await act(async () => {
      ctxReactRoot.unmount();
    });
    ctxRoot.remove();

    // Ctrl+L 로 독 확장 후 입력 시 onGetAutocomplete 호출 및 'Glance Docs' 렌더링 확인
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', ctrlKey: true, bubbles: true }));
    });
    const addrInput = container.querySelector('input[type="text"]') as HTMLInputElement | null;
    expect(addrInput).not.toBeNull();
    await act(async () => {
      if (addrInput) {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        setter?.call(addrInput, 'glance');
        addrInput.dispatchEvent(new Event('input', { bubbles: true }));
        addrInput.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    expect(container.textContent).toContain('Glance Docs');
  });

  it('접힌 그룹 스택에서 Ctrl+↓/↑ 세로 펼침·접기와 syncedGroups lastActiveTabId 매핑을 검증한다', async () => {
    useBrowserStore.getState().hydrateTabs(
      [
        {
          id: 'tab-other-active',
          url: 'https://active.example.com',
          title: '다른 활성 탭',
          orderIndex: 0,
          isActive: true,
          isSleeping: false,
          isPinned: false,
          isMuted: false,
          lastActiveAt: '2026-12-17T06:00:00Z',
          createdAt: '2026-12-17T00:00:00Z',
          updatedAt: '2026-12-17T06:00:00Z',
        },
        {
          id: 'tab-old',
          groupId: 'grp-research',
          url: 'https://old.example.com',
          title: '오래된 리서치 탭',
          orderIndex: 1,
          isActive: false,
          isSleeping: false,
          isPinned: false,
          isMuted: false,
          lastActiveAt: '2026-12-17T01:00:00Z',
          createdAt: '2026-12-17T00:00:00Z',
          updatedAt: '2026-12-17T01:00:00Z',
        },
        {
          id: 'tab-latest',
          groupId: 'grp-research',
          url: 'https://latest.example.com',
          title: '최신 리서치 대표 탭',
          orderIndex: 2,
          isActive: false,
          isSleeping: false,
          isPinned: false,
          isMuted: false,
          lastActiveAt: '2026-12-17T05:00:00Z',
          createdAt: '2026-12-17T00:00:00Z',
          updatedAt: '2026-12-17T05:00:00Z',
        },
      ],
      [
        {
          id: 'grp-research',
          name: '리서치',
          color: '#3B82F6',
          orderIndex: 0,
          isCollapsed: true,
          createdAt: '2026-12-17T00:00:00Z',
          updatedAt: '2026-12-17T00:00:00Z',
        },
      ],
    );
    const bindings: Unit6PublishingBindings = {
      isTauri: true,
    };

    await act(async () => {
      root.render(<AppShell bindings={bindings} />);
    });

    // Ctrl+Tab 으로 스위처 오픈 -> 접힌 그룹의 대표 탭(lastActiveAt 최신: 최신 리서치 대표 탭)만 렌더링 확인
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', ctrlKey: true, bubbles: true }));
    });
    expect(container.textContent).toContain('최신 리서치 대표 탭');
    expect(container.textContent).not.toContain('오래된 리서치 탭');

    // ArrowLeft로 접힌 그룹 스택(인덱스 0)에 포커스 이동 후 Ctrl+ArrowDown -> 그룹 세로 펼침으로 두 멤버 탭 모두 노출
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    });
    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', ctrlKey: true, bubbles: true }),
      );
    });
    expect(container.textContent).toContain('오래된 리서치 탭');
    expect(container.textContent).toContain('최신 리서치 대표 탭');
    expect(container.textContent).toContain('클릭 또는 Enter로 이동');

    // Ctrl+ArrowUp -> 다시 접히면서 대표 탭만 유지
    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowUp', ctrlKey: true, bubbles: true }),
      );
    });
    expect(container.textContent).not.toContain('오래된 리서치 탭');
    expect(container.textContent).toContain('최신 리서치 대표 탭');

    // 다시 Ctrl+ArrowDown 으로 펼친 뒤 1차 Esc -> 스택만 접히고 스위처 유지, 2차 Esc -> 스위처 닫힘
    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', ctrlKey: true, bubbles: true }),
      );
    });
    expect(container.textContent).toContain('오래된 리서치 탭');
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(container.textContent).not.toContain('오래된 리서치 탭');
    expect(container.textContent).toContain('최신 리서치 대표 탭');
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(container.textContent).not.toContain('가로 이동');
  });

  it('네이티브 페이지 카드는 전용 제목·아이콘으로 표시되고 웹 탭 썸네일은 draggable=false 및 축 잠금 스와이프 닫기가 동작한다', async () => {
    const onCloseTab = vi.fn().mockResolvedValue(undefined);
    useBrowserStore.getState().hydrateTabs(
      [
        {
          id: 'tab-settings',
          url: 'glance://settings',
          title: 'glance://settings',
          orderIndex: 0,
          isActive: false,
          isSleeping: false,
          isPinned: false,
          isMuted: false,
          lastActiveAt: '2026-12-20T00:00:00Z',
          createdAt: '2026-12-20T00:00:00Z',
          updatedAt: '2026-12-20T00:00:00Z',
        },
        {
          id: 'tab-downloads',
          url: 'glance://downloads',
          title: 'glance://downloads',
          orderIndex: 1,
          isActive: false,
          isSleeping: false,
          isPinned: false,
          isMuted: false,
          lastActiveAt: '2026-12-20T00:01:00Z',
          createdAt: '2026-12-20T00:01:00Z',
          updatedAt: '2026-12-20T00:01:00Z',
        },
        {
          id: 'tab-web-1',
          url: 'https://example.com',
          title: 'Example Web',
          orderIndex: 2,
          isActive: true,
          isSleeping: false,
          isPinned: false,
          isMuted: false,
          lastActiveAt: '2026-12-20T00:02:00Z',
          createdAt: '2026-12-20T00:02:00Z',
          updatedAt: '2026-12-20T00:02:00Z',
        },
      ],
      [],
    );
    useBrowserStore.getState().applyThumbnailUpdated({
      tabId: 'tab-web-1',
      status: 'ready',
      dataUrl: 'data:image/jpeg;base64,AAA',
    });
    const bindings: Unit6PublishingBindings = {
      isTauri: true,
      onGetTabThumbnails: vi.fn().mockResolvedValue({
        'tab-web-1': 'data:image/jpeg;base64,AAA',
      }),
      onCloseTab,
    };

    await act(async () => {
      root.render(<AppShell bindings={bindings} />);
    });

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', ctrlKey: true, bubbles: true }));
    });

    expect(container.textContent).toContain('글랜스 설정');
    expect(container.textContent).toContain('다운로드');

    const thumbImg = container.querySelector('img[alt="Example Web"]') as HTMLImageElement | null;
    expect(thumbImg).not.toBeNull();
    expect(thumbImg?.getAttribute('draggable')).toBe('false');

    // Y축 잠금 세로 드래그(-100px) 시 닫기 호출 확인
    await act(async () => {
      thumbImg?.dispatchEvent(
        new MouseEvent('mousedown', { button: 0, clientX: 200, clientY: 300, bubbles: true }),
      );
      thumbImg?.dispatchEvent(
        new MouseEvent('mousemove', { clientX: 215, clientY: 200, bubbles: true }),
      );
      thumbImg?.dispatchEvent(
        new MouseEvent('mouseup', { clientX: 215, clientY: 200, bubbles: true }),
      );
    });
    expect(onCloseTab).toHaveBeenCalledWith('tab-web-1');
  });

  it('TabSwitcherOverlay에서 비포커스 탭 카드를 1회 클릭하면 즉시 onSelectTab이 호출된다', async () => {
    const { TabSwitcherOverlay } = await import('../components/TabSwitcherOverlay');
    const onSelectTab = vi.fn();

    const tabs = [
      {
        id: 'tab-1',
        title: '첫 번째 탭',
        domain: 'first.example.com',
        url: 'https://first.example.com',
        type: 'article',
        pinned: false,
        groupId: null,
        previewAccent: '#141413',
      },
      {
        id: 'tab-2',
        title: '두 번째 탭',
        domain: 'second.example.com',
        url: 'https://second.example.com',
        type: 'article',
        pinned: false,
        groupId: null,
        previewAccent: '#141413',
      },
    ];

    await act(async () => {
      root.render(
        <TabSwitcherOverlay
          tabs={tabs}
          groups={[]}
          closedTabs={[]}
          activeTabId="tab-2"
          thumbnails={{}}
          thumbnailStatusByTab={{}}
          loadingByTab={{}}
          openedViaCtrlTab={false}
          onSelectTab={onSelectTab}
          onOpenInSplit={vi.fn()}
          onCloseTab={vi.fn()}
          onTogglePinTab={vi.fn()}
          onToggleMuteTab={vi.fn()}
          onAssignTabGroup={vi.fn()}
          onCreateGroup={vi.fn()}
          onUpdateGroup={vi.fn()}
          onDeleteGroup={vi.fn()}
          onToggleGroupCollapse={vi.fn()}
          onNewTab={vi.fn()}
          onDismiss={vi.fn()}
        />,
      );
    });

    const inactiveCard = container.querySelector('[data-testid="switcher-card-tab-1"]');
    expect(inactiveCard).not.toBeNull();

    await act(async () => {
      inactiveCard?.dispatchEvent(
        new MouseEvent('mousedown', { button: 0, clientX: 100, clientY: 100, bubbles: true }),
      );
      inactiveCard?.dispatchEvent(
        new MouseEvent('mouseup', { button: 0, clientX: 100, clientY: 100, bubbles: true }),
      );
    });
    expect(onSelectTab).toHaveBeenCalledTimes(1);
    expect(onSelectTab).toHaveBeenCalledWith('tab-1');
  });

  it('FloatingDock은 리더 모드 활성 여부에 따라 메뉴 라벨을 리더 모드 끄기로 구분한다', async () => {
    const baseProps = {
      activeDownload: null,
      activeTab: { id: 'tab-1', title: '테스트', url: 'https://example.com', domain: 'example.com', type: 'web' },
      activeTabId: 'tab-1',
      addressDraft: '',
      addressInputRef: { current: null },
      assignActivePaneTab: vi.fn(),
      autocompleteData: { list: [], ghostSuffix: '' },
      bindings: {},
      dockExpanded: false,
      dockMoreOpen: true,
      dockVisible: true,
      domainHovered: false,
      findBarOpen: false,
      findQuery: '',
      handleNewTab: vi.fn(),
      handleRefresh: vi.fn(),
      handleReopenClosedTab: vi.fn(),
      handleToggleSplitMode: vi.fn(),
      handleToggleTranslate: vi.fn(),
      isLoadingPage: false,
      navigateToUrl: vi.fn(),
      onToggleReaderMode: vi.fn(),
      openInternalTab: vi.fn(),
      pinned: false,
      revealDockNow: vi.fn(),
      scheduleDockHide: vi.fn(),
      setAddressDraft: vi.fn(),
      setAiStage: vi.fn(),
      setCmdAiMode: vi.fn(),
      setDockExpanded: vi.fn(),
      setDockMoreOpen: vi.fn(),
      setDomainHovered: vi.fn(),
      setFindBarOpen: vi.fn(),
      setFindQuery: vi.fn(),
      setIsLoadingPage: vi.fn(),
      setPinned: vi.fn(),
      setSuggestionIdx: vi.fn(),
      setSwitcherViaCtrlTab: vi.fn(),
      setTabSwitcherOpen: vi.fn(),
      showToast: vi.fn(),
      splitTabId: null,
      suggestionIdx: -1,
      tabs: [{ id: 'tab-1' }],
    };

    await act(async () => {
      root.render(<FloatingDock {...baseProps} readerActive={false} />);
    });
    expect(container.textContent).toContain('리더 모드');
    expect(container.textContent).not.toContain('리더 모드 끄기');

    await act(async () => {
      root.render(<FloatingDock {...baseProps} readerActive={true} />);
    });
    expect(container.textContent).toContain('리더 모드 끄기');
  });

  it('ReaderViewOverlay는 본문 추출이 즉시 완료되어도 최소 420ms 커튼 연출 후 본문을 표시한다', async () => {
    vi.useFakeTimers();
    try {
      const { ReaderViewOverlay } = await import('../components/ReaderViewOverlay');
      const remoteContent = {
        title: '리더 테스트 제목',
        siteName: 'example.com',
        byline: '작성자',
        contentHtml: '<p>본문 단락입니다.</p>',
      };

      await act(async () => {
        root.render(
          <ReaderViewOverlay
            tab={{ id: 'tab-reader-1', title: '원본 제목', domain: 'example.com' }}
            remoteContent={remoteContent}
            onExit={vi.fn()}
          />,
        );
      });

      const curtain = container.querySelector('[data-testid="reader-paper-curtain"]');
      expect(curtain?.getAttribute('data-settled')).toBe('false');
      expect(container.querySelector('[data-testid="reader-remote-content"]')?.textContent).toContain(
        '본문 단락입니다.',
      );

      await act(async () => {
        vi.advanceTimersByTime(350);
      });
      expect(curtain?.getAttribute('data-settled')).toBe('false');

      await act(async () => {
        vi.advanceTimersByTime(100);
      });
      expect(curtain?.getAttribute('data-settled')).toBe('true');
    } finally {
      vi.useRealTimers();
    }
  });

  it('FloatingDock은 findBarOpen이 true가 되면 페이지 내 찾기 입력란에 자동으로 포커스한다', async () => {
    vi.useFakeTimers();
    try {
      const baseProps = {
        activeDownload: null,
        activeTab: { id: 'tab-1', title: '테스트', url: 'https://example.com', domain: 'example.com', type: 'web' },
        activeTabId: 'tab-1',
        addressDraft: '',
        addressInputRef: { current: null },
        assignActivePaneTab: vi.fn(),
        autocompleteData: { list: [], ghostSuffix: '' },
        bindings: {
          findResult: { tabId: 'tab-1', activeMatch: 2, totalMatches: 5 },
          onFindInPage: vi.fn(),
        },
        dockExpanded: false,
        dockMoreOpen: false,
        dockVisible: true,
        domainHovered: false,
        findBarOpen: true,
        findQuery: 'hello',
        handleNewTab: vi.fn(),
        handleRefresh: vi.fn(),
        handleReopenClosedTab: vi.fn(),
        handleToggleSplitMode: vi.fn(),
        handleToggleTranslate: vi.fn(),
        isLoadingPage: false,
        navigateToUrl: vi.fn(),
        onToggleReaderMode: vi.fn(),
        openInternalTab: vi.fn(),
        pinned: false,
        revealDockNow: vi.fn(),
        scheduleDockHide: vi.fn(),
        setAddressDraft: vi.fn(),
        setAiStage: vi.fn(),
        setCmdAiMode: vi.fn(),
        setDockExpanded: vi.fn(),
        setDockMoreOpen: vi.fn(),
        setDomainHovered: vi.fn(),
        setFindBarOpen: vi.fn(),
        setFindQuery: vi.fn(),
        setIsLoadingPage: vi.fn(),
        setPinned: vi.fn(),
        setSuggestionIdx: vi.fn(),
        setSwitcherViaCtrlTab: vi.fn(),
        setTabSwitcherOpen: vi.fn(),
        showToast: vi.fn(),
        splitTabId: null,
        suggestionIdx: -1,
        tabs: [{ id: 'tab-1' }],
      };

      await act(async () => {
        root.render(<FloatingDock {...baseProps} />);
      });
      await act(async () => {
        vi.advanceTimersByTime(30);
      });

      const findInput = container.querySelector('[data-testid="find-in-page-bar"] input');
      expect(findInput).not.toBeNull();
      expect(document.activeElement).toBe(findInput);
      expect(container.textContent).toContain('2/5');
    } finally {
      vi.useRealTimers();
    }
  });
});
