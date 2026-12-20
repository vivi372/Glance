import {
  ArrowLeft,
  ArrowRight,
  RotateCw,
  Plus,
  Settings,
  Languages,
  Crop,
  Copy,
  MessageSquare,
  Columns,
  BookOpen,
  ExternalLink,
  Printer,
  Maximize2,
  Save,
  Image as ImageIcon,
  X,
} from 'lucide-react';

interface PaneContextMenuProps {
  pane: string;
  tab: any;
  contextMenu: { pane: string; x: number; y: number; isOnImage: boolean } | null;
  splitTabId: string | null;
  readerTabId: string | null;
  onDismiss: () => void;
  onShowToast: (msg: string) => void;
  onRefresh: () => void;
  onNewTab: (tabInit: { title: string; domain: string; url: string }) => void;
  onCloseTab?: (tabId: string) => void;
  onOpenPreview: (tab: any) => void;
  onToggleSplitMode: () => void;
  onToggleTranslate: (tabId: string) => void;
  onToggleReaderMode: (tabId: string) => void;
  onAskAi: () => void;
  onStartCapture: (pane: string) => void;
  onOpenSettings: () => void;
}

/**
 * 웹뷰 패널의 커스텀 우클릭 컨텍스트 메뉴를 렌더링한다.
 */
export function PaneContextMenu({
  pane,
  tab,
  contextMenu,
  splitTabId,
  readerTabId,
  onDismiss,
  onShowToast,
  onRefresh,
  onNewTab,
  onCloseTab,
  onOpenPreview,
  onToggleSplitMode,
  onToggleTranslate,
  onToggleReaderMode,
  onAskAi,
  onStartCapture,
  onOpenSettings,
}: PaneContextMenuProps) {
  if (!contextMenu || contextMenu.pane !== pane) return null;

  const handleCopyLink = () => {
    navigator.clipboard?.writeText(tab.url || '').catch(() => {});
    onShowToast('링크를 복사했습니다.');
  };

  const quickActions: Array<[string, any, () => void]> = [
    ['뒤로', ArrowLeft, () => onShowToast('이전 기록이 없습니다.')],
    ['앞으로', ArrowRight, () => onShowToast('다음 기록이 없습니다.')],
    ['새로고침', RotateCw, onRefresh],
    ['링크 복사', Copy, handleCopyLink],
  ];

  const isInternalPage = Boolean(
    tab.url?.startsWith('glance://') || tab.type === 'settings' || tab.type === 'downloads',
  );

  const handleOpenNewTabClick = () => {
    onDismiss();
    if (isInternalPage) {
      onNewTab({ title: '새 탭', domain: '', url: 'about:blank' });
    } else {
      onNewTab({ title: tab.title, domain: tab.domain, url: tab.url });
    }
  };

  const handleCloseTabClick = () => {
    onDismiss();
    onCloseTab?.(tab.id);
  };

  const handleToggleSplitClick = () => {
    onDismiss();
    onToggleSplitMode();
  };

  const handleOpenSettingsClick = () => {
    onDismiss();
    onOpenSettings();
  };

  const handleOpenPreviewClick = () => {
    onDismiss();
    onOpenPreview(tab);
  };

  const handleToggleReaderClick = () => {
    onDismiss();
    onToggleReaderMode(tab.id);
  };

  const handleAskAiClick = () => {
    onDismiss();
    onAskAi();
  };

  const handleCaptureClick = () => {
    onDismiss();
    onStartCapture(pane);
  };

  const handleSaveImageClick = () => {
    onDismiss();
    onShowToast('이미지를 다운로드 폴더에 저장했습니다.');
  };

  const handleSavePageClick = () => {
    onDismiss();
    onShowToast('페이지를 HTML 파일로 저장했습니다.');
  };

  const handlePrintClick = () => {
    onDismiss();
    onShowToast('인쇄 미리보기를 준비했습니다.');
  };

  const handleOpenExternalClick = () => {
    onDismiss();
    onShowToast(`외부 기본 브라우저로 ${tab.domain}을(를) 열었습니다.`);
  };

  const handleQuickActionClick = (fn: () => void) => {
    onDismiss();
    fn();
  };

  if (isInternalPage) {
    return (
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ left: contextMenu.x, top: contextMenu.y }}
        className="absolute z-40 w-52 p-1.5 rounded-xl bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] shadow-xl space-y-0.5 text-[12px]"
      >
        <button
          onClick={handleToggleSplitClick}
          className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
        >
          <Columns className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
          <span>{splitTabId ? '화면 분할 닫기' : '화면 분할'}</span>
        </button>
        <button
          onClick={handleOpenNewTabClick}
          className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
        >
          <Plus className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
          <span>새 탭에서 열기</span>
        </button>
        {onCloseTab && (
          <button
            onClick={handleCloseTabClick}
            className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
          >
            <X className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
            <span>탭 닫기</span>
          </button>
        )}
        <div className="pt-1 border-t border-[var(--ring-subtle)] space-y-0.5">
          <button
            onClick={handleOpenSettingsClick}
            className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
          >
            <Settings className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
            <span>설정</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      style={{ left: contextMenu.x, top: contextMenu.y }}
      className="absolute z-40 w-56 p-1.5 rounded-xl bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] shadow-xl space-y-0.5 text-[12px]"
    >
      <div className="grid grid-cols-4 gap-0.5 pb-1 border-b border-[var(--ring-subtle)]">
        {quickActions.map(([label, Icon, fn]) => (
          <button
            key={label}
            title={label}
            onClick={() => handleQuickActionClick(fn)}
            className="h-7 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <Icon className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
        ))}
      </div>

      <button
        onClick={handleOpenNewTabClick}
        className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
      >
        <Plus className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
        <span>새 탭에서 열기</span>
      </button>
      <button
        onClick={handleOpenPreviewClick}
        className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
      >
        <Maximize2 className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
        <span>미니 프리뷰로 열기</span>
      </button>
      <button
        onClick={onToggleSplitMode}
        className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
      >
        <Columns className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
        <span>{splitTabId ? '화면 분할 닫기' : '화면 분할'}</span>
      </button>

      <div className="pt-1 border-t border-[var(--ring-subtle)] space-y-0.5">
        <button
          onClick={() => onToggleTranslate(tab.id)}
          className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
        >
          <Languages className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
          <span>{tab.translated ? '원문 보기' : '페이지 번역'}</span>
        </button>
        <button
          onClick={handleToggleReaderClick}
          className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
        >
          <BookOpen className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
          <span>{readerTabId === tab.id ? '리더 모드 종료' : '리더 모드'}</span>
        </button>
        <button
          onClick={handleAskAiClick}
          className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
        >
          <MessageSquare className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
          <span>AI에게 묻기</span>
        </button>
        <button
          onClick={handleCaptureClick}
          className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
        >
          <Crop className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
          <span>영역 캡처해서 AI에게 묻기</span>
        </button>
      </div>

      <div className="pt-1 border-t border-[var(--ring-subtle)] space-y-0.5">
        {contextMenu.isOnImage && (
          <button
            onClick={handleSaveImageClick}
            className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
          >
            <ImageIcon className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
            <span>이미지 저장</span>
          </button>
        )}
        <button
          onClick={handleSavePageClick}
          className="w-full h-7 px-2.5 rounded-lg flex items-center justify-between hover:bg-[var(--bg-subtle)]"
        >
          <span className="inline-flex items-center gap-2.5">
            <Save className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
            <span>페이지 저장</span>
          </span>
          <span className="font-mono text-[10px] text-[var(--text-muted)]">Ctrl+S</span>
        </button>
        <button
          onClick={handlePrintClick}
          className="w-full h-7 px-2.5 rounded-lg flex items-center justify-between hover:bg-[var(--bg-subtle)]"
        >
          <span className="inline-flex items-center gap-2.5">
            <Printer className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
            <span>인쇄</span>
          </span>
          <span className="font-mono text-[10px] text-[var(--text-muted)]">Ctrl+P</span>
        </button>
        <button
          onClick={handleOpenExternalClick}
          className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
        >
          <ExternalLink className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
          <span>외부 브라우저로 열기</span>
        </button>
        <button
          onClick={onOpenSettings}
          className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
        >
          <Settings className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
          <span>설정</span>
        </button>
      </div>
    </div>
  );
}
