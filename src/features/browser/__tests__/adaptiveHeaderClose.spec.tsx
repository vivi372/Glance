// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as tauriClient from '../../../shared/api/tauriClient';
import * as runtimeUtils from '../../../shared/utils/runtime';
import { AdaptiveAppHeader } from '../components/AdaptiveAppHeader';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    isMaximized: vi.fn().mockResolvedValue(false),
    onResized: vi.fn().mockResolvedValue(() => {}),
    toggleMaximize: vi.fn().mockResolvedValue(undefined),
    minimize: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    startDragging: vi.fn().mockResolvedValue(undefined),
  }),
}));

describe('AdaptiveAppHeader 닫기 버튼 1클릭 종료 검증', () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  beforeEach(() => {
    vi.spyOn(runtimeUtils, 'isTauriRuntime').mockReturnValue(true);
  });

  afterEach(() => {
    if (root) {
      act(() => root?.unmount());
      root = null;
    }
    container?.remove();
    container = null;
    vi.restoreAllMocks();
  });

  it('닫기 버튼 1회 클릭 시 app_request_exit IPC가 즉시 1회 호출된다', async () => {
    const invokeSpy = vi
      .spyOn(tauriClient, 'invokeCommand')
      .mockResolvedValue(undefined as never);

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root?.render(
        <AdaptiveAppHeader
          darkMode={false}
          isInternalPage={false}
          alwaysOnTop={false}
          onUnpinAlwaysOnTop={vi.fn()}
        />,
      );
    });

    const closeBtn = container.querySelector(
      '[data-testid="adaptive-header-close-btn"]',
    ) as HTMLButtonElement | null;
    expect(closeBtn).toBeTruthy();

    await act(async () => {
      closeBtn?.click();
    });

    expect(invokeSpy).toHaveBeenCalledTimes(1);
    expect(invokeSpy).toHaveBeenCalledWith('app_request_exit', undefined, {
      suppressAutoFeedback: true,
    });
  });
});
