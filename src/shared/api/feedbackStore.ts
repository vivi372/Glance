import { create } from 'zustand';
import type { AppErrorDto } from '../types/ipc';

export interface ToastItem extends AppErrorDto {
  id: string;
}

export interface ShellToastState {
  id: number;
  message: string;
  actionLabel?: string | null;
  onAction?: (() => void) | null;
}

interface FeedbackState {
  modalError: AppErrorDto | null;
  toasts: ToastItem[];
  shellToast: ShellToastState | null;
  showModal: (error: AppErrorDto) => void;
  dismissModal: () => void;
  showToast: (error: AppErrorDto) => void;
  dismissToast: (id: string) => void;
  showShellToast: (message: string, actionLabel?: string | null, onAction?: (() => void) | null) => void;
  dismissShellToast: () => void;
  reset: () => void;
}

const MAX_VISIBLE_TOASTS = 2;
const ERROR_TOAST_TTL_MS = 6000;
const toastTimers = new Map<string, ReturnType<typeof setTimeout>>();
let shellToastTimer: ReturnType<typeof setTimeout> | null = null;

function clearToastTimer(id: string) {
  const timer = toastTimers.get(id);
  if (timer) {
    clearTimeout(timer);
    toastTimers.delete(id);
  }
}

/**
 * 공용 MODAL / TOAST 피드백 상태를 관리하는 Zustand 스토어입니다.
 * 최대 2개 표시, 오류 토스트 6초 자동 만료(수동 닫기 병행) 정책을 적용합니다.
 */
export const useFeedbackStore = create<FeedbackState>((set) => ({
  modalError: null,
  toasts: [],
  shellToast: null,
  showModal: (error) => set({ modalError: error }),
  dismissModal: () => set({ modalError: null }),
  showToast: (error) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    set((state) => {
      const next = [...state.toasts, { ...error, id }];
      const trimmed = next.length > MAX_VISIBLE_TOASTS ? next.slice(-MAX_VISIBLE_TOASTS) : next;
      for (const old of next) {
        if (!trimmed.some((t) => t.id === old.id)) {
          clearToastTimer(old.id);
        }
      }
      return { toasts: trimmed };
    });
    const timer = setTimeout(() => {
      toastTimers.delete(id);
      set((state) => ({ toasts: state.toasts.filter((item) => item.id !== id) }));
    }, ERROR_TOAST_TTL_MS);
    toastTimers.set(id, timer);
  },
  dismissToast: (id) => {
    clearToastTimer(id);
    set((state) => ({
      toasts: state.toasts.filter((item) => item.id !== id),
    }));
  },
  showShellToast: (message, actionLabel = null, onAction = null) => {
    if (shellToastTimer) {
      clearTimeout(shellToastTimer);
      shellToastTimer = null;
    }
    const item: ShellToastState = { id: Date.now(), message, actionLabel, onAction };
    set({ shellToast: item });
    const ttl = actionLabel ? 6000 : 4000;
    shellToastTimer = setTimeout(() => {
      shellToastTimer = null;
      set((state) => (state.shellToast?.id === item.id ? { shellToast: null } : state));
    }, ttl);
  },
  dismissShellToast: () => {
    if (shellToastTimer) {
      clearTimeout(shellToastTimer);
      shellToastTimer = null;
    }
    set({ shellToast: null });
  },
  reset: () => {
    for (const timer of toastTimers.values()) {
      clearTimeout(timer);
    }
    toastTimers.clear();
    if (shellToastTimer) {
      clearTimeout(shellToastTimer);
      shellToastTimer = null;
    }
    set({ modalError: null, toasts: [], shellToast: null });
  },
}));
