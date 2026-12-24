import { useEffect, useRef } from 'react';
import { useHitlStore } from '../store/hitlStore';
import type { HitlBindings } from '../../../shared/types/publishingBindings';

interface UseHitlSyncOptions {
  isTauri?: boolean;
  hitl?: HitlBindings;
  setAiCursor: (v: any) => void;
  setInlineApproval: (v: any) => void;
}

/**
 * Tauri 환경에서 `useHitlStore`의 AI 가짜 커서 및 인라인 승인 요청 상태를 UI 상태로 동기화한다.
 */
export function useHitlSync({
  isTauri,
  setAiCursor,
  setInlineApproval,
}: UseHitlSyncOptions): void {
  const lastSyncedApprovalIdRef = useRef<string | null>(null);
  const cursor = useHitlStore((s) => s.cursor);
  const pendingApproval = useHitlStore((s) => s.pendingApproval);

  useEffect(() => {
    if (!isTauri) return;
    if (cursor) {
      setAiCursor({
        x: cursor.x,
        y: cursor.y,
        tilt: 0,
        pressing: cursor.actionType === 'click',
        rippleKey: 0,
        targetId: cursor.tabId,
      });
    } else {
      setAiCursor(null);
    }

    if (pendingApproval) {
      if (lastSyncedApprovalIdRef.current !== pendingApproval.actionId) {
        lastSyncedApprovalIdRef.current = pendingApproval.actionId;
        setInlineApproval({
          x: pendingApproval.cursorCoord.x,
          y: pendingApproval.cursorCoord.y,
          action: pendingApproval.toolName,
          fieldLabel: pendingApproval.targetLabel,
          targetTag: pendingApproval.targetTag,
          forcedBySecurity: pendingApproval.forcedBySecurity,
          summary: pendingApproval.securityReason || `${pendingApproval.targetLabel} 실행 승인`,
          value: pendingApproval.inputValue || '',
          targetId: pendingApproval.actionId,
          fromPlan: false,
          rejecting: false,
          rejectReason: '',
        });
      }
    } else {
      lastSyncedApprovalIdRef.current = null;
      setInlineApproval(null);
    }
  }, [isTauri, cursor, pendingApproval, setAiCursor, setInlineApproval]);
}
