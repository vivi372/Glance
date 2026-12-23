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
 * 하단 독 연동 마이크로 토스트 배너를 렌더링한다 (고밀도 스모크 다크 글래스 + 탄성 솟아오름).
 */
export function ToastBanner({ toast, onDismiss }: ToastBannerProps) {
  if (!toast) return null;

  const handleActionClick = () => {
    toast.onAction?.();
    onDismiss();
  };

  return (
    <div
      key={toast.id}
      data-testid="dock-micro-toast"
      className="fixed bottom-16 left-1/2 -translate-x-1/2 z-50 h-9 px-4 rounded-full glance-glass-smoke glance-toast-dock-enter text-[var(--text-on-dock)] text-[12px] font-medium flex items-center gap-3"
    >
      <span>{toast.message}</span>
      {toast.actionLabel && (
        <button
          type="button"
          onClick={handleActionClick}
          className="underline opacity-85 hover:opacity-100 cursor-pointer"
        >
          {toast.actionLabel}
        </button>
      )}
    </div>
  );
}
