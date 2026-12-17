import { invokeCommand, type InvokeOptions } from '../../../shared/api/tauriClient';
import type {
  AiAbortTaskResponse,
  AiAcceptedResponse,
  HitlResolveActionRequest,
} from '../../../shared/types/ipc';

/**
 * `hitl` 도메인 Tauri IPC 호출 래퍼.
 */
export const hitlApi = {
  resolveAction(req: HitlResolveActionRequest, options?: InvokeOptions<AiAcceptedResponse>) {
    return invokeCommand<AiAcceptedResponse>(
      'hitl_resolve_action',
      {
        taskId: req.taskId,
        actionId: req.actionId,
        decision: req.decision,
        modifiedText: req.modifiedText,
        rejectReason: req.rejectReason,
      },
      options,
    );
  },

  abortTask(taskId: string, options?: InvokeOptions<AiAbortTaskResponse>) {
    return invokeCommand<AiAbortTaskResponse>('ai_abort_task', { taskId }, options);
  },
};
