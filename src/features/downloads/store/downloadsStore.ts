import { create } from 'zustand';
import type { DownloadDto } from '../../../shared/types/ipc';

export interface DownloadsState {
  items: DownloadDto[];
  hasMore: boolean;
  nextCursor: string | null;
  setDownloads: (items: DownloadDto[], hasMore?: boolean, nextCursor?: string | null) => void;
  upsertDownload: (download: DownloadDto) => void;
  clearCompleted: () => void;
  reset: () => void;
}

/**
 * 진행 중인 다운로드 항목들의 전체 진행률(0~1)을 계산한다. 진행 중인 항목이 없으면 `null`을 반환한다.
 */
export function computeDockDownloadProgress(items: DownloadDto[]): number | null {
  const active = items.filter((d) => d.status === 'in_progress');
  if (active.length === 0) {
    return null;
  }
  const known = active.filter((d) => typeof d.totalBytes === 'number' && d.totalBytes > 0);
  if (known.length === 0) {
    return 0.15;
  }
  const received = known.reduce((acc, d) => acc + d.receivedBytes, 0);
  const total = known.reduce((acc, d) => acc + (d.totalBytes ?? 0), 0);
  if (total <= 0) {
    return 0.15;
  }
  return Math.min(1, Math.max(0.05, received / total));
}

export const useDownloadsStore = create<DownloadsState>((set) => ({
  items: [],
  hasMore: false,
  nextCursor: null,

  setDownloads: (items, hasMore = false, nextCursor = null) =>
    set({ items, hasMore, nextCursor }),

  upsertDownload: (download) =>
    set((state) => {
      const idx = state.items.findIndex((item) => item.id === download.id);
      if (idx === -1) {
        return { items: [download, ...state.items] };
      }
      const next = [...state.items];
      next[idx] = download;
      return { items: next };
    }),

  clearCompleted: () =>
    set((state) => ({
      items: state.items.filter((item) => item.status === 'in_progress'),
    })),

  reset: () => set({ items: [], hasMore: false, nextCursor: null }),
}));
