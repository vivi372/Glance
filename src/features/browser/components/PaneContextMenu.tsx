import {
  ArrowLeft,
  ArrowRight,
  RotateCw,
  Plus,
  Settings,
  Columns,
  Languages,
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
 * 네이티브 페이지(`glance://settings`, `glance://downloads`) 및 새 탭(`about:blank`) 전용
 * 커스텀 우클릭 컨텍스트 메뉴를 렌더링한다.
 * - 가짜 목업 토스트 없이 실제 IPC 연결 항목만 노출한다.
 * - `설정` 클릭 시 현재 탭을 덮어쓰지 않고 항상 새 탭(`glance://settings`)으로 열린다.
 */
export function PaneContextMenu({
  pane,
  tab,
  contextMenu,
  splitTabId,
  onDismiss,
  onRefresh,
  onNewTab,
  onCloseTab,
  onToggleSplitMode,
  onToggleTranslate,
  onOpenSettings,
}: PaneContextMenuProps) {
  if (!contextMenu || contextMenu.pane !== pane) return null;

  const isSettingsPage = Boolean(
    tab.url?.startsWith('glance://settings') || tab.type === 'settings',
  );
  const isNewTabPage = Boolean(tab.url === 'about:blank' || tab.type === 'newtab');
  const isInternalPage = Boolean(
    isNewTabPage || tab.url?.startsWith('glance://') || tab.type === 'settings' || tab.type === 'downloads',
  );

  const handleOpenNewTabClick = () => {
    onDismiss();
    onNewTab({ title: '새 탭', domain: '', url: 'about:blank' });
  };

  const handleToggleSplitClick = () => {
    onDismiss();
    onToggleSplitMode();
  };

  const handleToggleTranslateClick = () => {
    onDismiss();
    onToggleTranslate(tab.id);
  };

  const handleCloseTabClick = () => {
    onDismiss();
    onCloseTab?.(tab.id);
  };

  const handleOpenSettingsClick = () => {
    onDismiss();
    onOpenSettings();
  };

  const handleRefreshClick = () => {
    onDismiss();
    onRefresh();
  };

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      style={{ left: contextMenu.x, top: contextMenu.y }}
      className="absolute z-40 w-56 p-1.5 rounded-xl bg-[var(--bg-surface)] text-[var(--text-primary)] ring-1 ring-inset ring-[var(--ring-subtle)] shadow-xl space-y-0.5 text-[12px]"
    >
      {isNewTabPage && (
        <div className="grid grid-cols-3 gap-0.5 pb-1 border-b border-[var(--ring-subtle)]">
          <button
            type="button"
            title="뒤로"
            disabled={!tab.canGoBack}
            onClick={onDismiss}
            className="h-7 rounded-lg flex items-center justify-center text-[var(--text-muted)] disabled:opacity-35 hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
          <button
            type="button"
            title="앞으로"
            disabled={!tab.canGoForward}
            onClick={onDismiss}
            className="h-7 rounded-lg flex items-center justify-center text-[var(--text-muted)] disabled:opacity-35 hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
          <button
            type="button"
            title="새로고침"
            onClick={handleRefreshClick}
            className="h-7 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <RotateCw className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
        </div>
      )}

      <button
        type="button"
        onClick={handleOpenNewTabClick}
        className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
      >
        <Plus className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
        <span>새 탭에서 열기</span>
      </button>
      <button
        type="button"
        data-testid="context-menu-toggle-translate"
        disabled={isInternalPage}
        onClick={handleToggleTranslateClick}
        className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)] disabled:opacity-35 disabled:pointer-events-none"
      >
        <Languages className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
        <span>{tab.translated ? '원문 보기' : '페이지 번역'}</span>
      </button>
      {/* 화면 분할(2-Pane) 임시 비활성화 */}
      {false && (
        <button
          type="button"
          onClick={handleToggleSplitClick}
          className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
        >
          <Columns className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
          <span>{splitTabId ? '화면 분할 닫기' : '화면 분할'}</span>
        </button>
      )}
      {onCloseTab && (
        <button
          type="button"
          onClick={handleCloseTabClick}
          className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
        >
          <X className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
          <span>탭 닫기</span>
        </button>
      )}
      {!isSettingsPage && (
        <div className="pt-1 border-t border-[var(--ring-subtle)] space-y-0.5">
          <button
            type="button"
            onClick={handleOpenSettingsClick}
            className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
          >
            <Settings className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
            <span>설정</span>
          </button>
        </div>
      )}
    </div>
  );
}
