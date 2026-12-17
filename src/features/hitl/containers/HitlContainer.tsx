import { useHitlEvents } from '../hooks/useHitlEvents';

/**
 * `hitl` 피처의 실시간 커서·승인 이벤트를 구독하는 비-UI 컨테이너 훅.
 */
export function useHitlLifecycle(): void {
  useHitlEvents();
}
