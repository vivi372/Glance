import { create } from 'zustand';
import type { AppErrorDto } from '../types/ipc';

export interface ToastItem extends AppErrorDto {
  id: string;
}

interface FeedbackState {
  modalError: AppErrorDto | null;
  toasts: ToastItem[];
  showModal: (error: AppErrorDto) => void;
  dismissModal: () => void;
  showToast: (error: AppErrorDto) => void;
  dismissToast: (id: string) => void;
  reset: () => void;
}

/**
 * 공용 MODAL / TOAST 피드백 상태를 관리하는 Zustand 스토어입니다.
 */
export const useFeedbackStore = create<FeedbackState>((set) => ({
  modalError: null,
  toasts: [],
  showModal: (error) => set({ modalError: error }),
  dismissModal: () => set({ modalError: null }),
  showToast: (error) =>
    set((state) => ({
      toasts: [
        ...state.toasts,
        {
          ...error,
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        },
      ],
    })),
  dismissToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((item) => item.id !== id),
    })),
  reset: () => set({ modalError: null, toasts: [] }),
}));
