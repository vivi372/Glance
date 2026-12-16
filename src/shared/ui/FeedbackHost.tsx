import { useFeedbackStore } from '../api/feedbackStore';

/**
 * 공용 MODAL / TOAST 렌더링 골격 컴포넌트입니다.
 * 실제 디자인·스타일은 Phase 2 퍼블리싱 UI 투입 시 바인딩됩니다.
 */
export function FeedbackHost() {
  const modalError = useFeedbackStore((state) => state.modalError);
  const toasts = useFeedbackStore((state) => state.toasts);
  const dismissModal = useFeedbackStore((state) => state.dismissModal);
  const dismissToast = useFeedbackStore((state) => state.dismissToast);

  return (
    <div data-testid="feedback-host">
      {modalError && (
        <div role="alertdialog" aria-modal="true" data-error-code={modalError.code}>
          <p>{modalError.message}</p>
          <button type="button" onClick={dismissModal}>
            확인
          </button>
        </div>
      )}

      {toasts.length > 0 && (
        <div role="status" aria-live="polite" data-testid="toast-container">
          {toasts.map((toast) => (
            <div key={toast.id} data-error-code={toast.code}>
              <span>{toast.message}</span>
              <button type="button" onClick={() => dismissToast(toast.id)}>
                닫기
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
