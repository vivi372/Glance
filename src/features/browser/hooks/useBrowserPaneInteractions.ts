import { useCallback, useEffect, useRef } from 'react';
import { emitTo } from '@tauri-apps/api/event';
import type { Unit6PublishingBindings } from '../../../shared/types/publishingBindings';
import { isTauriRuntime } from '../../../shared/utils/runtime';
import { browserApi } from '../api/browserApi';

interface UseBrowserPaneInteractionsOptions {
  bindings?: Unit6PublishingBindings;
  splitTabId: string | null;
  splitRatio: number;
  isSplitResizing: boolean;
  capturePane: string | null;
  mainStageRef: React.RefObject<HTMLDivElement | null>;
  leftPaneRef: React.RefObject<HTMLElement | null>;
  rightPaneRef: React.RefObject<HTMLElement | null>;
  activateAiMode: (initialText?: string) => void;
  insertInlineChip: (kind: string, rawLabel: string, meta?: string) => void;
  setFocusedPane: (pane: 'left' | 'right') => void;
  setSplitRatio: (ratio: number) => void;
  setIsSplitResizing: (v: boolean) => void;
  setContextMenu: (v: any) => void;
  setSelectionPopup: (v: any) => void;
  setCapturePane: (v: string | null) => void;
  setCaptureRect: (v: any) => void;
  setCapturedClip: (v: any) => void;
  setAiStage: (v: string) => void;
  setSplitBubblePos: (updater: any) => void;
  setDraggingBubblePane: (pane: string | null) => void;
}

/**
 * 2분할 리사이즈(320px 가드), 우클릭 메뉴, 텍스트 선택 인용, 영역 캡처, 분할 버블 드래그를 처리한다.
 */
export function useBrowserPaneInteractions({
  bindings,
  splitTabId,
  splitRatio,
  isSplitResizing,
  capturePane,
  mainStageRef,
  leftPaneRef,
  rightPaneRef,
  activateAiMode,
  insertInlineChip,
  setFocusedPane,
  setSplitRatio,
  setIsSplitResizing,
  setContextMenu,
  setSelectionPopup,
  setCapturePane,
  setCaptureRect,
  setCapturedClip,
  setAiStage,
  setSplitBubblePos,
  setDraggingBubblePane,
}: UseBrowserPaneInteractionsOptions) {
  const splitRatioRef = useRef(splitRatio);
  const captureStartRef = useRef<{ x: number; y: number } | null>(null);
  const captureRectRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);

  useEffect(() => {
    splitRatioRef.current = splitRatio;
  }, [splitRatio]);

  useEffect(() => {
    if (!isSplitResizing) return;
    let latestRatio = splitRatioRef.current;
    const isTauri = Boolean(bindings?.isTauri) && isTauriRuntime();
    if (isTauri) {
      void browserApi.setSplitBarsVisible(false, { suppressAutoFeedback: true }).catch(() => {});
      void browserApi.syncFxOverlay(true, 'full', { suppressAutoFeedback: true }).catch(() => {});
      void emitTo('fx_overlay', 'browser:fx_state', {
        splitDrag: { active: true, ratioPct: latestRatio },
      }).catch(() => {});
    }
    const onMove = (e: MouseEvent) => {
      if (!mainStageRef.current) return;
      const rect = mainStageRef.current.getBoundingClientRect();
      if (rect.width <= 0) return;
      const minPct = rect.width >= 640 ? (320 / rect.width) * 100 : 25;
      const maxPct = 100 - minPct;
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      latestRatio = Math.min(maxPct, Math.max(minPct, pct));
      setSplitRatio(latestRatio);
      if (isTauri) {
        void emitTo('fx_overlay', 'browser:fx_state', {
          splitDrag: { active: true, ratioPct: latestRatio },
        }).catch(() => {});
      }
    };
    const onUp = () => {
      setIsSplitResizing(false);
      if (isTauri) {
        void emitTo('fx_overlay', 'browser:fx_state', {
          splitDrag: { active: false, ratioPct: latestRatio },
        }).catch(() => {});
      }
      if (splitTabId) {
        void bindings?.onToggleSplitView?.(true, splitTabId, latestRatio / 100);
      } else if (isTauri) {
        void browserApi.setSplitBarsVisible(true, { suppressAutoFeedback: true }).catch(() => {});
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [isSplitResizing, splitTabId, bindings, mainStageRef, setIsSplitResizing, setSplitRatio]);

  const getPaneRef = useCallback(
    (pane: 'left' | 'right') => (pane === 'right' ? rightPaneRef : leftPaneRef),
    [leftPaneRef, rightPaneRef],
  );

  const handlePaneContextMenu = useCallback(
    (e: React.MouseEvent, pane: 'left' | 'right', tab: any) => {
      e.preventDefault();
      setFocusedPane(pane);
      const paneEl = getPaneRef(pane).current;
      if (!paneEl) return;
      const isCompact = Boolean(
        tab.url?.startsWith('glance://') ||
          tab.url === 'about:blank' ||
          tab.type === 'settings' ||
          tab.type === 'downloads' ||
          tab.type === 'newtab',
      );
      const isOnImage = Boolean((e.target as HTMLElement).closest('[data-saveable-image]'));
      const rect = paneEl.getBoundingClientRect();
      const x = Math.min(e.clientX - rect.left, Math.max(8, rect.width - 230));
      const y = Math.min(e.clientY - rect.top, Math.max(8, rect.height - (isCompact ? 220 : 390)));
      setContextMenu({ pane, x: Math.max(8, x), y: Math.max(8, y), isOnImage });
      setSelectionPopup(null);
    },
    [getPaneRef, setContextMenu, setFocusedPane, setSelectionPopup],
  );

  const handlePaneMouseUp = useCallback(
    (pane: 'left' | 'right') => {
      if (capturePane) return;
      const sel = window.getSelection();
      const text = sel?.toString().trim();
      const paneEl = getPaneRef(pane).current;
      if (text && text.length > 3 && paneEl && sel && sel.rangeCount > 0) {
        const rangeRect = sel.getRangeAt(0).getBoundingClientRect();
        const paneRect = paneEl.getBoundingClientRect();
        if (rangeRect.left >= paneRect.left && rangeRect.right <= paneRect.right + 20 && rangeRect.top >= paneRect.top) {
          setSelectionPopup({
            pane,
            text,
            x: Math.min(Math.max(80, rangeRect.left - paneRect.left + rangeRect.width / 2), paneRect.width - 80),
            y: Math.max(12, rangeRect.top - paneRect.top - 42),
          });
          return;
        }
      }
      setSelectionPopup(null);
    },
    [capturePane, getPaneRef, setSelectionPopup],
  );

  const handleCaptureMouseDown = useCallback(
    (e: React.MouseEvent, pane: 'left' | 'right', tab: any) => {
      e.preventDefault();
      e.stopPropagation();
      const paneEl = getPaneRef(pane).current;
      if (!paneEl) return;
      const box = paneEl.getBoundingClientRect();
      const startX = Math.min(Math.max(0, e.clientX - box.left), box.width);
      const startY = Math.min(Math.max(0, e.clientY - box.top), box.height);
      captureStartRef.current = { x: startX, y: startY };
      const initial = { x: startX, y: startY, w: 0, h: 0 };
      captureRectRef.current = initial;
      setCaptureRect(initial);

      const onWinMove = (mv: MouseEvent) => {
        if (!captureStartRef.current) return;
        const curBox = paneEl.getBoundingClientRect();
        const cx = Math.min(Math.max(0, mv.clientX - curBox.left), curBox.width);
        const cy = Math.min(Math.max(0, mv.clientY - curBox.top), curBox.height);
        const sx = captureStartRef.current.x;
        const sy = captureStartRef.current.y;
        const next = { x: Math.min(sx, cx), y: Math.min(sy, cy), w: Math.abs(cx - sx), h: Math.abs(cy - sy) };
        captureRectRef.current = next;
        setCaptureRect(next);
      };

      const onWinUp = () => {
        window.removeEventListener('mousemove', onWinMove);
        window.removeEventListener('mouseup', onWinUp);
        const rect = captureRectRef.current;
        captureStartRef.current = null;
        captureRectRef.current = null;
        setCapturePane(null);
        setCaptureRect(null);
        if (rect && rect.w > 8 && rect.h > 8) {
          const label = `영역 캡처 (${Math.round(rect.w)}x${Math.round(rect.h)})`;
          setCapturedClip({ label, domain: tab.domain, pane, tabId: tab.id, rect });
          setAiStage('command');
          activateAiMode('');
          setTimeout(() => insertInlineChip('capture', label), 50);
        }
      };

      window.addEventListener('mousemove', onWinMove);
      window.addEventListener('mouseup', onWinUp);
    },
    [activateAiMode, getPaneRef, insertInlineChip, setAiStage, setCapturePane, setCaptureRect, setCapturedClip],
  );

  const handleBubbleDragStart = useCallback(
    (e: React.MouseEvent, pane: 'left' | 'right') => {
      e.preventDefault();
      e.stopPropagation();
      const paneEl = getPaneRef(pane).current;
      if (!paneEl) return;
      const bubbleEl = (e.currentTarget as HTMLElement).closest('[data-split-bubble]') as HTMLElement | null;
      if (!bubbleEl) return;
      const bubbleBox = bubbleEl.getBoundingClientRect();
      const offsetX = e.clientX - bubbleBox.left;
      const offsetY = e.clientY - bubbleBox.top;
      let latestPos = { x: bubbleBox.left - paneEl.getBoundingClientRect().left, y: bubbleBox.top - paneEl.getBoundingClientRect().top };
      let rafId: number | null = null;
      setDraggingBubblePane(pane);

      const applyDomPos = () => {
        rafId = null;
        bubbleEl.style.left = `${latestPos.x}px`;
        bubbleEl.style.top = `${latestPos.y}px`;
        bubbleEl.style.right = 'auto';
      };

      const onMove = (mv: MouseEvent) => {
        const curPaneBox = paneEl.getBoundingClientRect();
        const maxX = Math.max(8, curPaneBox.width - bubbleBox.width - 8);
        const maxY = Math.max(8, curPaneBox.height - bubbleBox.height - 8);
        latestPos = {
          x: Math.min(Math.max(8, mv.clientX - curPaneBox.left - offsetX), maxX),
          y: Math.min(Math.max(8, mv.clientY - curPaneBox.top - offsetY), maxY),
        };
        if (rafId === null) {
          rafId = requestAnimationFrame(applyDomPos);
        }
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        if (rafId !== null) cancelAnimationFrame(rafId);
        setSplitBubblePos((prev: any) => ({ ...prev, [pane]: latestPos }));
        setDraggingBubblePane(null);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [getPaneRef, setDraggingBubblePane, setSplitBubblePos],
  );

  return {
    getPaneRef,
    handlePaneContextMenu,
    handlePaneMouseUp,
    handleCaptureMouseDown,
    handleBubbleDragStart,
  };
}
