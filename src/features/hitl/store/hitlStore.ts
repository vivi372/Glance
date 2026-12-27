import { create } from 'zustand';
import type {
  AiCursorMovedPayload,
  HitlAbortedByUserPayload,
  HitlApprovalRequestedPayload,
  WebviewActingState,
} from '../../../shared/types/ipc';

export interface HitlCursorState {
  tabId: string;
  x: number;
  y: number;
  actionType: AiCursorMovedPayload['actionType'];
  targetLabel?: string;
}

export interface HitlState {
  webviewState: WebviewActingState;
  activeTabId: string | null;
  cursor: HitlCursorState | null;
  pendingApproval: HitlApprovalRequestedPayload | null;
  lastAbortedTrigger: HitlAbortedByUserPayload['trigger'] | 'webview_crashed' | null;

  setWebviewState: (webviewState: WebviewActingState) => void;
  setStatusState: (tabId: string, webviewState: WebviewActingState) => void;
  applyCursorMoved: (payload: AiCursorMovedPayload) => void;
  applyApprovalRequested: (payload: HitlApprovalRequestedPayload) => void;
  clearApprovalAndCursor: (
    trigger?: HitlAbortedByUserPayload['trigger'] | 'webview_crashed',
  ) => void;
  reset: () => void;
}

export const useHitlStore = create<HitlState>((set) => ({
  webviewState: 'Idle',
  activeTabId: null,
  cursor: null,
  pendingApproval: null,
  lastAbortedTrigger: null,

  setWebviewState: (webviewState) => set({ webviewState }),
  setStatusState: (activeTabId, webviewState) =>
    set({ activeTabId: webviewState === 'Idle' ? null : activeTabId, webviewState }),

  applyCursorMoved: (payload) =>
    set({
      cursor: {
        tabId: payload.tabId,
        x: payload.x,
        y: payload.y,
        actionType: payload.actionType,
        targetLabel: payload.targetLabel,
      },
    }),

  applyApprovalRequested: (payload) =>
    set({
      webviewState: 'HITL',
      pendingApproval: payload,
      cursor: {
        tabId: payload.tabId,
        x: payload.cursorCoord.x,
        y: payload.cursorCoord.y,
        actionType: 'click',
        targetLabel: payload.targetLabel,
      },
    }),

  clearApprovalAndCursor: (trigger) =>
    set((state) => ({
      webviewState: 'Idle',
      activeTabId: null,
      cursor: null,
      pendingApproval: null,
      lastAbortedTrigger: trigger ?? state.lastAbortedTrigger,
    })),

  reset: () =>
    set({
      webviewState: 'Idle',
      activeTabId: null,
      cursor: null,
      pendingApproval: null,
      lastAbortedTrigger: null,
    }),
}));
