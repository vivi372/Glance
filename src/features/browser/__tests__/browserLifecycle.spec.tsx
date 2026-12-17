// @vitest-environment jsdom
import { act, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as tauriClient from '../../../shared/api/tauriClient';
import { useFeedbackStore } from '../../../shared/api/feedbackStore';
import type { Unit6PublishingBindings } from '../../../shared/types/publishingBindings';
import GlancePublishing from '../../../components/GlancePublishing';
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

describe('browser lifecycle & GlancePublishing DOM integration', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    useBrowserStore.getState().reset();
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

  it('GlancePublishing이 errorByTab [다시 시도], dockDownloadProgress 링, Ctrl+F 인라인 찾기 및 findResult를 렌더링한다', async () => {
    const onHistoryAction = vi.fn();
    const onFindInPage = vi.fn();

    const bindings: Unit6PublishingBindings = {
      isTauri: false,
      dockDownloadProgress: 0.6,
      errorByTab: { 'tab-article': '페이지 응답 시간이 초과되었습니다.' },
      findResult: { tabId: 'tab-article', activeMatch: 2, totalMatches: 5 },
      onHistoryAction,
      onFindInPage,
    };

    await act(async () => {
      root.render(<GlancePublishing bindings={bindings} />);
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

    // Ctrl+Tab 으로 비주얼 탭 스위처 오픈 확인
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', ctrlKey: true, bubbles: true }));
    });
    expect(container.textContent).toContain('가로 이동');
  });
});
