// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as tauriClient from '../../../shared/api/tauriClient';
import type { DownloadsUpdatedPayload } from '../../../shared/types/ipc';
import { useDownloadsLifecycle } from '../containers/DownloadsContainer';
import { computeDockDownloadProgress, useDownloadsStore } from '../store/downloadsStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function DownloadsHarness() {
  useDownloadsLifecycle();
  return null;
}

describe('downloads lifecycle integration', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    useDownloadsStore.getState().reset();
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

  it('downloads:updated 이벤트로 진행률을 갱신하고 언마운트 시 리스너를 해제한다', async () => {
    let dlHandler: ((payload: DownloadsUpdatedPayload) => void) | null = null;
    const unlisten = vi.fn();

    vi.spyOn(tauriClient, 'listenEvent').mockImplementation(async (name, handler) => {
      if (name === 'downloads:updated') {
        dlHandler = handler as (payload: DownloadsUpdatedPayload) => void;
      }
      return unlisten;
    });

    await act(async () => {
      root.render(<DownloadsHarness />);
    });

    await act(async () => {
      dlHandler?.({
        download: {
          id: 'dl-100',
          url: 'https://glance.dev/app.exe',
          fileName: 'app.exe',
          savePath: 'C:/Downloads/app.exe',
          totalBytes: 1000,
          receivedBytes: 250,
          status: 'in_progress',
          startedAt: '2026-12-17T00:00:00Z',
        },
      });
    });

    expect(computeDockDownloadProgress(useDownloadsStore.getState().items)).toBeCloseTo(0.25, 5);

    await act(async () => {
      root.unmount();
    });
    expect(unlisten).toHaveBeenCalledTimes(1);
  });
});
