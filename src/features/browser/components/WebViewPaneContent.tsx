import { X, Pin, MessageSquare, GripVertical, ArrowLeftRight } from 'lucide-react';
import type { Unit6PublishingBindings } from '../../../shared/types/publishingBindings';
import { ReaderViewOverlay } from './ReaderViewOverlay';
import { DemoWebViewPages } from './DemoWebViewPages';
import { PaneContextMenu } from './PaneContextMenu';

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
  mockEmail: string;
  mockFrequency: string;
  aiCursor: any;
  aiStage: string;
  inlineApproval: any;
  targetEmailRef: React.RefObject<HTMLDivElement | null>;
  targetSelectRef: React.RefObject<HTMLDivElement | null>;
  settingsSlot: React.ReactNode;
  downloadsSlot: React.ReactNode;
  onFocusPane: (pane: 'left' | 'right') => void;
  onPaneContextMenu: (e: React.MouseEvent, pane: 'left' | 'right', tab: any) => void;
  onPaneMouseUp: (pane: 'left' | 'right') => void;
  onBubbleDragStart: (e: React.MouseEvent, pane: 'left' | 'right') => void;
  onSwapSplitPanes: () => void;
  onCloseSplitPane: (pane: 'left' | 'right') => void;
  onAskSelectionQuote: (text: string) => void;
  onRefresh: () => void;
  onExitReader: () => void;
  onCaptureMouseDown: (e: React.MouseEvent, pane: 'left' | 'right', tab: any) => void;
  onDismissContextMenu: () => void;
  onShowToast: (msg: string) => void;
  onNewTab: (tabInit: { title: string; domain: string; url: string }) => void;
  onOpenPreview: (tab: any) => void;
  onToggleSplitMode: () => void;
  onToggleTranslate: (tabId: string) => void;
  onToggleReaderMode: (tabId: string) => void;
  onAskAiFromMenu: () => void;
  onStartCaptureFromMenu: (pane: string) => void;
  onOpenSettings: () => void;
  onToggleAudioPlaying: (tabId: string) => void;
  onToggleMuteTab: (tabId: string) => void;
  onOpenShiftPreview: (previewUrl: string) => void;
  onStartCursorActionFlow: (fromPlan: boolean, startAtSelectOnly: boolean) => void;
  onChangeMockEmail: (value: string) => void;
  onChangeMockFrequency: (value: string) => void;
  onAbortAi: (reason: string) => void;
  onTriggerSampleDownload: () => void;
}

/**
 * 단일/2분할 웹뷰 패널(포커스 버블, 선택 인용, 오류 폴백, 리더/설정/다운로드/데모 페이지, 캡처 오버레이, 우클릭 메뉴)을 렌더링한다.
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
  splitBubblePos,
  draggingBubblePane,
  pinned,
  readerTabId,
  tabSwitcherOpen,
  selectionPopup,
  capturePane,
  captureRect,
  capturedClip,
  contextMenu,
  mockEmail,
  mockFrequency,
  aiCursor,
  aiStage,
  inlineApproval,
  targetEmailRef,
  targetSelectRef,
  settingsSlot,
  downloadsSlot,
  onFocusPane,
  onPaneContextMenu,
  onPaneMouseUp,
  onBubbleDragStart,
  onSwapSplitPanes,
  onCloseSplitPane,
  onAskSelectionQuote,
  onRefresh,
  onExitReader,
  onCaptureMouseDown,
  onDismissContextMenu,
  onShowToast,
  onNewTab,
  onOpenPreview,
  onToggleSplitMode,
  onToggleTranslate,
  onToggleReaderMode,
  onAskAiFromMenu,
  onStartCaptureFromMenu,
  onOpenSettings,
  onToggleAudioPlaying,
  onToggleMuteTab,
  onOpenShiftPreview,
  onStartCursorActionFlow,
  onChangeMockEmail,
  onChangeMockFrequency,
  onAbortAi,
  onTriggerSampleDownload,
}: WebViewPaneContentProps) {
  const isFocused = !splitTabId || focusedPane === pane;
  const bubblePos = splitBubblePos[pane];
  const isDraggingThisBubble = draggingBubblePane === pane;
  const isReaderOpenHere = readerTabId === tab.id;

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
    'opacity-0 group-hover/pane:opacity-100 bg-[var(--bg-surface)]/95 text-[var(--text-primary)] ring-1 ring-inset ring-[var(--ring-subtle)]';
  if (isFocused) {
    bubbleClass = 'opacity-100 bg-[var(--bg-dock)] text-[var(--text-on-dock)]';
  } else if (isDraggingThisBubble) {
    bubbleClass =
      'opacity-100 bg-[var(--bg-surface)]/95 text-[var(--text-primary)] ring-1 ring-inset ring-[var(--accent-signal)]/50';
  }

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
      {splitTabId && (
        <div
          data-split-bubble
          style={bubblePos ? { left: bubblePos.x, top: bubblePos.y } : { right: 10, top: 10 }}
          className={`absolute z-30 flex items-center gap-1 px-1.5 h-7 rounded-full shadow-md backdrop-blur-sm transition-all duration-150 ${bubbleClass}`}
        >
          <div
            onMouseDown={(e) => onBubbleDragStart(e, pane)}
            title="드래그하여 위치 이동"
            className={`flex items-center gap-1 pl-0.5 pr-1 cursor-grab active:cursor-grabbing ${
              isFocused
                ? 'opacity-85 hover:opacity-100'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <GripVertical className="w-3 h-3 shrink-0" strokeWidth={1.5} />
            <span className="text-[10.5px] font-medium max-w-[105px] truncate">
              {tab.domain || tab.title}
            </span>
          </div>
          <button
            onClick={handleSwapClick}
            title="좌우 교체"
            className="w-5 h-5 rounded-full flex items-center justify-center opacity-75 hover:opacity-100 hover:bg-white/15"
          >
            <ArrowLeftRight className="w-3 h-3" strokeWidth={1.5} />
          </button>
          <button
            onClick={handleCloseSplitClick}
            title="분할 닫기"
            className="w-5 h-5 rounded-full flex items-center justify-center opacity-75 hover:opacity-100 hover:bg-white/15"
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

      {bindings?.errorByTab?.[tab.id] && (
        <div
          data-testid="tab-error-fallback"
          className="mx-4 mt-3 flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200"
        >
          <span>{bindings.errorByTab[tab.id]}</span>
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
          remoteContent={bindings?.readerContent}
          onExit={onExitReader}
        />
      ) : (
        <div className={`flex-1 overflow-y-auto select-text ${tabSwitcherOpen ? 'pointer-events-none' : ''}`}>
          {tab.type === 'settings' && settingsSlot}
          {tab.type === 'downloads' && downloadsSlot}
          {tab.type !== 'settings' && tab.type !== 'downloads' && (
            <DemoWebViewPages
              tab={tab}
              mockEmail={mockEmail}
              mockFrequency={mockFrequency}
              aiCursor={aiCursor}
              aiStage={aiStage}
              inlineApproval={inlineApproval}
              targetEmailRef={targetEmailRef}
              targetSelectRef={targetSelectRef}
              onToggleAudioPlaying={onToggleAudioPlaying}
              onToggleMuteTab={onToggleMuteTab}
              onOpenShiftPreview={onOpenShiftPreview}
              onShowToast={onShowToast}
              onStartCursorActionFlow={onStartCursorActionFlow}
              onChangeMockEmail={onChangeMockEmail}
              onChangeMockFrequency={onChangeMockFrequency}
              onAbortAi={onAbortAi}
              onTriggerSampleDownload={onTriggerSampleDownload}
            />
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
