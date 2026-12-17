import { useEffect, useRef } from 'react';
import type { HitlBindings } from '../../../shared/types/publishingBindings';

interface UseHitlSyncOptions {
  isTauri?: boolean;
  hitl?: HitlBindings;
  setAiCursor: (v: any) => void;
  setInlineApproval: (v: any) => void;
}

/**
 * Tauri 환경에서 `bindings.hitl`의 AI 가짜 커서 및 인라인 승인 요청 상태를 UI 상태로 동기화한다.
 */
export function useHitlSync({
  isTauri,
  hitl,
  setAiCursor,
  setInlineApproval,
}: UseHitlSyncOptions): void {
  const lastSyncedApprovalIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isTauri || !hitl) return;
    if (hitl.cursor) {
      setAiCursor({
        x: hitl.cursor.x,
        y: hitl.cursor.y,
        tilt: 0,
        pressing: hitl.cursor.actionType === 'click',
        rippleKey: 0,
        targetId: hitl.cursor.tabId,
      });
    } else {
      setAiCursor(null);
    }

    if (hitl.pendingApproval) {
      if (lastSyncedApprovalIdRef.current !== hitl.pendingApproval.actionId) {
        lastSyncedApprovalIdRef.current = hitl.pendingApproval.actionId;
        setInlineApproval({
          x: hitl.pendingApproval.cursorCoord.x,
          y: hitl.pendingApproval.cursorCoord.y,
          action: hitl.pendingApproval.toolName,
          fieldLabel: hitl.pendingApproval.targetLabel,
          targetTag: hitl.pendingApproval.targetTag,
          forcedBySecurity: hitl.pendingApproval.forcedBySecurity,
          summary: hitl.pendingApproval.securityReason || `${hitl.pendingApproval.targetLabel} 실행 승인`,
          value: hitl.pendingApproval.inputValue || '',
          targetId: hitl.pendingApproval.actionId,
          fromPlan: false,
          rejecting: false,
          rejectReason: '',
        });
      }
    } else {
      lastSyncedApprovalIdRef.current = null;
      setInlineApproval(null);
    }
  }, [isTauri, hitl, setAiCursor, setInlineApproval]);
}
