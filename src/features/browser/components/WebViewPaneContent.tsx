import { X, Pin, MessageSquare, GripVertical, ArrowLeftRight } from 'lucide-react';
import { useBrowserStore } from '../store/browserStore';
import type { Unit6PublishingBindings } from '../../../shared/types/publishingBindings';
import { ReaderViewOverlay } from './ReaderViewOverlay';
import { PaneContextMenu } from './PaneContextMenu';
import { GlanceLogo } from '../../../shared/ui/GlanceLogo';

interface WebViewPaneContentProps {
  pane: 'left' | 'right';
  tab: any;
  paneStyle?: React.CSSProperties;
  paneRef: React.RefObject<HTMLElement | null>;
  bindings?: Unit6PublishingBindings;
  splitTabId: string | null;
  focusedPane: 'left' | 'right';
  splitRatio: number;
  splitBubblePos: Record<string, { x: number; y: number } | null>;
  draggingBubblePane: string | null;
  pinned: boolean;
  readerTabId: string | null;
  tabSwitcherOpen: boolean;
  selectionPopup: { pane: string; text: string; x: number; y: number } | null;
  capturePane: string | null;
  captureRect: { x: number; y: number; w: number; h: number } | null;
  capturedClip: any;
  contextMenu: { pane: string; x: number; y: number; isOnImage: boolean } | null;
  settingsSlot: React.ReactNode;
  downloadsSlot: React.ReactNode;
  onFocusPane: (pane: 'left' | 'right') => void;
  onPaneContextMenu: (e: React.MouseEvent, pane: 'left' | 'right', tab: any) => void;
  onPaneMouseUp: (pane: 'left' | 'right') => void;
  onBubbleDragStart: (e: React.MouseEvent, pane: 'left' | 'right') => void;
  onSwapSplitPanes: () => void;
  onCloseSplitPane: (pane: 'left' | 'right') => void;
  onOpenSplitPicker?: (pane: 'left' | 'right') => void;
  onAskSelectionQuote: (text: string) => void;
  onRefresh: () => void;
  onExitReader: () => void;
  onCaptureMouseDown: (e: React.MouseEvent, pane: 'left' | 'right', tab: any) => void;
  onDismissContextMenu: () => void;
  onShowToast: (msg: string) => void;
  onNewTab: (tabInit: { title: string; domain: string; url: string }) => void;
  onCloseTab?: (tabId: string) => void;
  onOpenPreview: (tab: any) => void;
  onToggleSplitMode: () => void;
  onToggleTranslate: (tabId: string) => void;
  onToggleReaderMode: (tabId: string) => void;
  onAskAiFromMenu: () => void;
  onStartCaptureFromMenu: (pane: string) => void;
  onOpenSettings: () => void;
}

function resolvePaneBubbleLabel(tab: any): string {
  if (typeof tab.url === 'string' && tab.url.startsWith('glance://settings')) return '글랜스 설정';
  if (tab.url === 'glance://downloads') return '다운로드';
  if (tab.url === 'about:blank') return '새 탭';
  if (tab.title && tab.title !== tab.url) return tab.title;
  return tab.domain || tab.title || '새 탭';
}

/**
 * 단일/2분할 웹뷰 패널(포커스 버블, 선택 인용, 오류 폴백, 리더/설정/다운로드/새 탭 페이지, 캡처 오버레이, 우클릭 메뉴)을 렌더링한다.
 */
export function WebViewPaneContent({
  pane,
  tab,
  paneStyle = {},
  paneRef,
  bindings,
  splitTabId,
  focusedPane,
  splitRatio,
  splitBubblePos: _splitBubblePos,
  draggingBubblePane,
  pinned,
  readerTabId,
  tabSwitcherOpen,
  selectionPopup,
  capturePane,
  captureRect,
  capturedClip,
  contextMenu,
  settingsSlot,
  downloadsSlot,
  onFocusPane,
  onPaneContextMenu,
  onPaneMouseUp,
  onBubbleDragStart: _onBubbleDragStart,
  onSwapSplitPanes,
  onCloseSplitPane,
  onOpenSplitPicker,
  onAskSelectionQuote,
  onRefresh,
  onExitReader,
  onCaptureMouseDown,
  onDismissContextMenu,
  onShowToast,
  onNewTab,
  onCloseTab,
  onOpenPreview,
  onToggleSplitMode,
  onToggleTranslate,
  onToggleReaderMode,
  onAskAiFromMenu,
  onStartCaptureFromMenu,
  onOpenSettings,
}: WebViewPaneContentProps) {
  const isFocused = !splitTabId || focusedPane === pane;
  const isDraggingThisBubble = draggingBubblePane === pane;
  const isReaderOpenHere = readerTabId === tab.id;
  const readerContent = useBrowserStore((s) => s.readerContent);

  const handleMouseDownPane = () => {
    onFocusPane(pane);
    if (splitTabId) {
      void bindings?.onToggleSplitView?.(true, splitTabId, splitRatio / 100, pane);
    }
  };

  const handleSwapClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onSwapSplitPanes();
  };

  const handleCloseSplitClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onCloseSplitPane(pane);
  };

  let bubbleClass =
    'bg-[var(--bg-frame)] text-[var(--text-primary)] border-b border-[var(--ring-subtle)]';
  if (isFocused) {
    bubbleClass =
      'bg-[var(--bg-dock)] text-[var(--text-on-dock)] border-b border-transparent';
  } else if (isDraggingThisBubble) {
    bubbleClass =
      'bg-[var(--bg-frame)] text-[var(--text-primary)] border-b border-[var(--accent-signal)]';
  }

  const tabError = useBrowserStore((s) => s.errorByTab[tab.id]);

  return (
    <section
      key={pane}
      ref={paneRef}
      style={paneStyle}
      onMouseDown={handleMouseDownPane}
      onContextMenu={(e) => onPaneContextMenu(e, pane, tab)}
      onMouseUp={() => onPaneMouseUp(pane)}
      className="relative min-w-0 bg-[var(--bg-surface)] overflow-hidden flex flex-col group/pane"
    >
      {/* 비-Tauri 미리보기 환경 전용 우측 상단 플로팅 바 (Tauri 실창에서는 백엔드 단일 좌표 기반 split_bar_left/right 오버레이 창 사용) */}
      {splitTabId && !bindings?.isTauri && (
        <div
          data-split-bubble
          data-testid={`split-header-${pane}`}
          className={`absolute top-3 right-3 z-20 h-7 rounded-full flex items-center gap-1.5 px-2.5 shadow-md select-none transition-colors ${bubbleClass}`}
        >
          <GripVertical className="w-3 h-3 shrink-0 opacity-60" strokeWidth={1.5} />
          <span className="max-w-[140px] text-[11px] font-medium truncate">
            {resolvePaneBubbleLabel(tab)}
          </span>
          {onOpenSplitPicker && (
            <button
              type="button"
              data-testid={`split-change-tab-${pane}`}
              onClick={(e) => {
                e.stopPropagation();
                onOpenSplitPicker(pane);
              }}
              title="탭 변경"
              className="h-5 px-2 rounded-full text-[10.5px] font-medium opacity-85 hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/15"
            >
              탭 변경
            </button>
          )}
          <button
            type="button"
            onClick={handleSwapClick}
            title="좌우 교체"
            className="w-5 h-5 rounded-full flex items-center justify-center opacity-80 hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/15"
          >
            <ArrowLeftRight className="w-3 h-3" strokeWidth={1.5} />
          </button>
          <button
            type="button"
            onClick={handleCloseSplitClick}
            title="분할 닫기"
            className="w-5 h-5 rounded-full flex items-center justify-center opacity-80 hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/15"
          >
            <X className="w-3 h-3" strokeWidth={1.5} />
          </button>
        </div>
      )}

      {pane === 'left' && pinned && (
        <div className="absolute top-3 left-3 z-20 px-2.5 py-1 rounded-full bg-[var(--bg-subtle)] ring-1 ring-inset ring-[var(--ring-subtle)] text-[11px] font-medium text-[var(--text-muted)] inline-flex items-center gap-1 pointer-events-none">
          <Pin className="w-3 h-3" strokeWidth={1.5} />
          <span>고정됨</span>
        </div>
      )}

      {selectionPopup?.pane === pane && !tab.isProtected && (
        <button
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onAskSelectionQuote(selectionPopup.text)}
          style={{ left: selectionPopup.x, top: selectionPopup.y }}
          className="absolute -translate-x-1/2 z-30 h-8 px-3 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium shadow-lg inline-flex items-center gap-1.5"
        >
          <MessageSquare className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span>AI에게 묻기</span>
        </button>
      )}

      {tabError && (
        <div
          data-testid="tab-error-fallback"
          className="mx-4 mt-3 flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200"
        >
          <span>{tabError}</span>
          <button
            type="button"
            onClick={onRefresh}
            className="shrink-0 rounded-lg bg-red-700 px-3 py-1 font-medium text-white hover:bg-red-600"
          >
            다시 시도
          </button>
        </div>
      )}

      {isReaderOpenHere ? (
        <ReaderViewOverlay
          tab={tab}
          remoteContent={readerContent}
          onExit={onExitReader}
        />
      ) : (
        <div className={`flex-1 overflow-y-auto select-text ${tabSwitcherOpen ? 'pointer-events-none' : ''}`}>
          {tab.type === 'settings' && settingsSlot}
          {tab.type === 'downloads' && downloadsSlot}
          {tab.type !== 'settings' && tab.type !== 'downloads' && tab.type === 'newtab' && (
            <div className="flex h-full min-h-[320px] flex-col items-center justify-center px-6 text-center text-[var(--text-muted)]">
              <GlanceLogo className="mb-3 h-7 w-auto text-[var(--text-primary)]" />
              <p className="text-[14px] font-medium text-[var(--text-primary)]">새 탭</p>
              <p className="mt-1 text-[12px]">하단 주소창에 주소를 입력하거나 Ctrl+K로 검색을 시작하세요.</p>
            </div>
          )}
        </div>
      )}

      {capturePane === pane && (
        <div
          onMouseDown={(e) => onCaptureMouseDown(e, pane, tab)}
          className="absolute inset-0 z-40 bg-transparent cursor-crosshair select-none"
        >
          <div className="absolute top-4 left-1/2 -translate-x-1/2 px-3.5 py-1.5 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium shadow-lg pointer-events-none">
            질문할 영역을 드래그하세요 · Esc 취소
          </div>
          {captureRect && (
            <div
              style={{
                left: captureRect.x,
                top: captureRect.y,
                width: captureRect.w,
                height: captureRect.h,
              }}
              className="absolute glance-optical-frame bg-[#2563EB]/[0.04] pointer-events-none"
            />
          )}
        </div>
      )}

      {splitTabId && capturePane && capturePane !== pane && (
        <div className="absolute inset-0 z-30 bg-[#141413]/[0.16] pointer-events-none" />
      )}

      {capturedClip &&
        capturedClip.pane === pane &&
        capturedClip.tabId === tab.id &&
        capturedClip.rect &&
        !capturePane && (
          <div
            style={{
              left: capturedClip.rect.x,
              top: capturedClip.rect.y,
              width: capturedClip.rect.w,
              height: capturedClip.rect.h,
            }}
            className="absolute z-30 pointer-events-none glance-optical-frame glance-optical-pulse bg-[#2563EB]/[0.05]"
          />
        )}

      <PaneContextMenu
        pane={pane}
        tab={tab}
        contextMenu={contextMenu}
        splitTabId={splitTabId}
        readerTabId={readerTabId}
        onDismiss={onDismissContextMenu}
        onShowToast={onShowToast}
        onRefresh={onRefresh}
        onNewTab={onNewTab}
        onCloseTab={onCloseTab}
        onOpenPreview={onOpenPreview}
        onToggleSplitMode={onToggleSplitMode}
        onToggleTranslate={onToggleTranslate}
        onToggleReaderMode={onToggleReaderMode}
        onAskAi={onAskAiFromMenu}
        onStartCapture={onStartCaptureFromMenu}
        onOpenSettings={onOpenSettings}
      />
    </section>
  );
}
