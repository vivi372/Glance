import { useEffect } from 'react';
import { useFeedbackStore } from '../api/feedbackStore';
import { isTauriRuntime } from '../utils/runtime';

export interface FeedbackHostProps {
  /** 모달 표시 여부가 변경될 때 호출 (자식 WebView2 숨김 연동용) */
  onModalOpenChange?: (open: boolean) => void;
}

/**
 * 공용 MODAL / TOAST 렌더링 컴포넌트입니다.
 * 이모지를 포함하지 않으며 접근성 속성(`role="alertdialog"`, `role="status"`)을 제공합니다.
 */
export function FeedbackHost({ onModalOpenChange }: FeedbackHostProps = {}) {
  const modalError = useFeedbackStore((state) => state.modalError);
  const toasts = useFeedbackStore((state) => state.toasts);
  const dismissModal = useFeedbackStore((state) => state.dismissModal);
  const dismissToast = useFeedbackStore((state) => state.dismissToast);

  useEffect(() => {
    onModalOpenChange?.(Boolean(modalError));
  }, [modalError, onModalOpenChange]);

  return (
    <div data-testid="feedback-host" className="pointer-events-none fixed inset-0 z-[9999]">
      {modalError && (
        <div
          role="alertdialog"
          aria-modal="true"
          data-error-code={modalError.code}
          className="pointer-events-auto fixed inset-0 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-2xl border border-black/10 bg-white p-5 shadow-2xl dark:border-white/15 dark:bg-zinc-900">
            <div className="text-xs font-semibold text-red-600 dark:text-red-400">
              안내
            </div>
            <p className="mt-2 text-sm leading-relaxed text-zinc-800 dark:text-zinc-100">
              {modalError.message}
            </p>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={dismissModal}
                className="rounded-lg bg-zinc-900 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
              >
                확인
              </button>
            </div>
          </div>
        </div>
      )}

      {!isTauriRuntime() && toasts.length > 0 && (
        <div
          role="status"
          aria-live="polite"
          data-testid="toast-container"
          className="pointer-events-none fixed right-4 top-4 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              data-error-code={toast.code}
              className="pointer-events-auto flex items-start justify-between gap-3 rounded-xl border border-black/10 bg-white/95 px-3.5 py-2.5 text-xs shadow-lg backdrop-blur-md dark:border-white/15 dark:bg-zinc-900/95"
            >
              <span className="leading-snug text-zinc-800 dark:text-zinc-100">{toast.message}</span>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
              >
                닫기
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
