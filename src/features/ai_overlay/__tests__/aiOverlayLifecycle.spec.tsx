// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as tauriClient from '../../../shared/api/tauriClient';
import * as runtimeUtils from '../../../shared/utils/runtime';
import { aiOverlayApi } from '../api/aiOverlayApi';
import { useAiOverlayLifecycle } from '../containers/AiOverlayContainer';
import { useAiOverlayStore } from '../store/aiOverlayStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function AiOverlayHarness() {
  useAiOverlayLifecycle();
  return null;
}

describe('ai_overlay lifecycle integration', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    useAiOverlayStore.getState().reset();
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

  it('실시간 이벤트 구독(selection/region/stream/plan/status), 오버레이 불투명도 동기화 및 언마운트 해제를 검증한다', async () => {
    vi.spyOn(runtimeUtils, 'isTauriRuntime').mockReturnValue(true);
    vi.spyOn(aiOverlayApi, 'getActiveSession').mockResolvedValue({
      session: {
        id: 'sess-1',
        title: '새 대화',
        createdAt: '2026-12-17T00:00:00Z',
        updatedAt: '2026-12-17T00:00:00Z',
      },
      isConfigured: true,
      isAutonomous: false,
    });
    const windowSpy = vi
      .spyOn(aiOverlayApi, 'setOverlayWindow')
      .mockResolvedValue({ success: true });

    const handlers: Record<string, (payload: unknown) => void> = {};
    const unlistenFns = Array.from({ length: 9 }, () => vi.fn<() => void>());
    let idx = 0;

    vi.spyOn(tauriClient, 'listenEvent').mockImplementation(async (name, handler) => {
      handlers[name] = handler as (payload: unknown) => void;
      return unlistenFns[idx++] ?? vi.fn<() => void>();
    });

    await act(async () => {
      root.render(<AiOverlayHarness />);
    });

    // 드래그 인용 이벤트 -> quoteText 저장 및 Launcher 오픈
    await act(async () => {
      handlers['browser:selection_asked']?.({ tabId: 'tab-1', selectedText: '인용 문장' });
    });
    expect(useAiOverlayStore.getState().quoteText).toBe('인용 문장');
    expect(useAiOverlayStore.getState().overlayState).toBe('Launcher');
    expect(windowSpy).toHaveBeenLastCalledWith(
      { mode: 'command_bar', opacity: 0.85 },
      { suppressAutoFeedback: true },
    );

    // 첫 스트리밍 청크 수신 -> StreamingOverlay 전환 및 포커스 해제 시 0.1 투시 전환
    await act(async () => {
      handlers['ai:stream_chunk']?.({
        taskId: 'task-1',
        sessionId: 'sess-1',
        messageId: 'msg-1',
        delta: '안녕하세요',
      });
    });
    expect(useAiOverlayStore.getState().overlayState).toBe('StreamingOverlay');
    expect(windowSpy).toHaveBeenLastCalledWith(
      { mode: 'markdown_overlay', opacity: 0.85 },
      { suppressAutoFeedback: true },
    );

    await act(async () => {
      useAiOverlayStore.getState().setOverlayFocused(false);
    });
    expect(windowSpy).toHaveBeenLastCalledWith(
      { mode: 'markdown_overlay', opacity: 0.1 },
      { suppressAutoFeedback: true },
    );

    // 언마운트 시 9개 리스너 모두 해제 확인
    await act(async () => {
      root.unmount();
    });
    for (const fn of unlistenFns) {
      expect(fn).toHaveBeenCalledTimes(1);
    }
  });
});
