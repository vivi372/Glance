export interface ToastState {
  id: number;
  message: string;
  actionLabel?: string | null;
  onAction?: (() => void) | null;
}

interface ToastBannerProps {
  toast: ToastState | null;
  onDismiss: () => void;
}

/**
 * 상단 중앙 비차단 토스트 알림 배너를 렌더링한다.
 */
export function ToastBanner({ toast, onDismiss }: ToastBannerProps) {
  if (!toast) return null;

  const handleActionClick = () => {
    toast.onAction?.();
    onDismiss();
  };

  return (
    <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 h-9 px-4 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] shadow-xl text-[12px] font-medium flex items-center gap-3">
      <span>{toast.message}</span>
      {toast.actionLabel && (
        <button
          onClick={handleActionClick}
          className="underline opacity-85 hover:opacity-100"
        >
          {toast.actionLabel}
        </button>
      )}
    </div>
  );
}
