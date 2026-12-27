import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useFeedbackStore } from '../../../shared/api/feedbackStore';
import type { DownloadDto } from '../../../shared/types/ipc';
import { downloadsApi } from '../api/downloadsApi';
import { computeDockDownloadProgress, useDownloadsStore } from '../store/downloadsStore';

function makeDownload(overrides: Partial<DownloadDto>): DownloadDto {
  return {
    id: 'dl-1',
    url: 'https://example.com/file.zip',
    fileName: 'file.zip',
    savePath: 'C:/Downloads/file.zip',
    totalBytes: 1000,
    receivedBytes: 500,
    status: 'in_progress',
    startedAt: '2026-12-17T00:00:00Z',
    ...overrides,
  };
}

describe('downloads feature', () => {
  beforeEach(() => {
    useDownloadsStore.getState().reset();
    useFeedbackStore.getState().reset();
  });

  it('진행 중인 다운로드 비율을 계산하고 완료 시 null을 반환한다', () => {
    expect(computeDockDownloadProgress([])).toBeNull();
    expect(computeDockDownloadProgress([makeDownload({ status: 'completed' })])).toBeNull();
    expect(
      computeDockDownloadProgress([
        makeDownload({ id: 'a', receivedBytes: 250, totalBytes: 1000 }),
        makeDownload({ id: 'b', receivedBytes: 750, totalBytes: 1000 }),
      ]),
    ).toBeCloseTo(0.5, 5);
  });

  it('downloadsStore의 커서 페이지네이션 메타와 upsertDownload/clearCompleted가 동작한다', () => {
    const dl1 = makeDownload({ id: 'dl-1', receivedBytes: 100 });
    const dl2 = makeDownload({ id: 'dl-2', status: 'completed', receivedBytes: 1000 });
    useDownloadsStore.getState().setDownloads([dl2], true, 'cursor-2');
    expect(useDownloadsStore.getState().hasMore).toBe(true);
    expect(useDownloadsStore.getState().nextCursor).toBe('cursor-2');

    useDownloadsStore.getState().upsertDownload(dl1);
    expect(useDownloadsStore.getState().items).toHaveLength(2);

    useDownloadsStore.getState().upsertDownload({ ...dl1, receivedBytes: 800 });
    expect(
      useDownloadsStore.getState().items.find((d) => d.id === 'dl-1')?.receivedBytes,
    ).toBe(800);

    useDownloadsStore.getState().clearCompleted();
    expect(useDownloadsStore.getState().items).toHaveLength(1);
    expect(useDownloadsStore.getState().items[0].id).toBe('dl-1');
  });

  it('downloadsApi가 단건/전체 이력 삭제 및 취소·열기 IPC 커맨드를 호출한다', async () => {
    const invoker = vi.fn().mockResolvedValue({ success: true });
    await downloadsApi.cancelDownload('dl-1', { invoker });
    expect(invoker).toHaveBeenCalledWith('browser_cancel_download', { downloadId: 'dl-1' });

    await downloadsApi.openDownloadFile('dl-1', { invoker });
    expect(invoker).toHaveBeenCalledWith('browser_open_download_file', { downloadId: 'dl-1' });

    await downloadsApi.openDownloadFolder('dl-1', { invoker });
    expect(invoker).toHaveBeenCalledWith('browser_open_download_folder', { downloadId: 'dl-1' });

    await downloadsApi.clearDownloadHistory('dl-1', { invoker });
    expect(invoker).toHaveBeenCalledWith('browser_clear_download_history', { downloadId: 'dl-1' });

    await downloadsApi.clearDownloadHistory(undefined, { invoker });
    expect(invoker).toHaveBeenCalledWith('browser_clear_download_history', {
      downloadId: undefined,
    });
  });

  it('진행 중 다운로드가 완료 상태로 전환되면 독 진행률 링이 null로 해제된다', () => {
    const inProgress = makeDownload({ id: 'dl-live', receivedBytes: 400, totalBytes: 1000 });
    useDownloadsStore.getState().upsertDownload(inProgress);
    expect(computeDockDownloadProgress(useDownloadsStore.getState().items)).toBeCloseTo(0.4, 5);

    useDownloadsStore.getState().upsertDownload({
      ...inProgress,
      receivedBytes: 1000,
      status: 'completed',
    });
    expect(computeDockDownloadProgress(useDownloadsStore.getState().items)).toBeNull();
  });
});
