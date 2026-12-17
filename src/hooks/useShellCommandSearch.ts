import { useEffect, useMemo } from 'react';
import { LOCAL_BOOKMARKS, LOCAL_HISTORY } from '../shared/constants/publishingMockData';
import type { Unit6PublishingBindings } from '../shared/types/publishingBindings';

interface UseShellCommandSearchOptions {
  bindings?: Unit6PublishingBindings;
  cmdAiMode: boolean;
  cmdQuery: string;
  tabs: any[];
  activeTab: any;
  activeTabId: string;
  readerTabId: string | null;
  distractionExceptions: string[];
  aiContainerRef: React.RefObject<HTMLDivElement | null>;
  setCmdSelectedIdx: (v: number) => void;
  setAiStage: (v: string) => void;
  setReaderTabId: (v: string | null) => void;
  setDistractionExceptions: (updater: (prev: string[]) => string[]) => void;
  setIsDraggingAi: (v: boolean) => void;
  setAiPos: (v: { x: number; y: number } | null) => void;
  assignActivePaneTab: (id: string) => void;
  navigateToUrl: (url: string) => void;
  handleToggleTranslate: (tabId: string) => void;
  handleToggleSplitMode: () => void;
  openInternalTab: (kind: 'settings' | 'downloads') => void;
  showToast: (msg: string) => void;
}

/**
 * `Ctrl+K` 검색 모드의 브라우저 액션·열린 탭·북마크/기록 필터링 및 드래그 이동 핸들러를 제공한다.
 */
export function useShellCommandSearch({
  bindings,
  cmdAiMode,
  cmdQuery,
  tabs,
  activeTab,
  activeTabId,
  readerTabId,
  distractionExceptions,
  aiContainerRef,
  setCmdSelectedIdx,
  setAiStage,
  setReaderTabId,
  setDistractionExceptions,
  setIsDraggingAi,
  setAiPos,
  assignActivePaneTab,
  navigateToUrl,
  handleToggleTranslate,
  handleToggleSplitMode,
  openInternalTab,
  showToast,
}: UseShellCommandSearchOptions) {
  const commandSearchItems = useMemo(() => {
    if (cmdAiMode) return [];
    const q = cmdQuery.trim().toLowerCase();
    const browserActions = [
      { id: 'translate', label: activeTab?.translated ? '원문 보기' : '페이지 번역', sub: '브라우저 액션', badge: '실행' },
      { id: 'reader', label: '리더 모드 전환', sub: '브라우저 액션', badge: '실행' },
      { id: 'split', label: '2분할 화면 전환', sub: '브라우저 액션', badge: '실행' },
      { id: 'distraction-exception', label: '방해 요소 숨기기 예외 추가', sub: '브라우저 액션', badge: '실행' },
      { id: 'boosts', label: 'Boosts 실행 및 관리', sub: '브라우저 액션', badge: '실행' },
      { id: 'external', label: '외부 기본 브라우저로 열기', sub: '브라우저 액션', badge: '실행' },
      { id: 'settings', label: '설정 열기', sub: '브라우저 액션', badge: '실행' },
    ];
    const openTabItems = tabs
      .filter((t) => !q || t.title.toLowerCase().includes(q) || (t.domain || '').toLowerCase().includes(q))
      .map((t) => ({ id: `tab-${t.id}`, kind: 'tab', tabId: t.id, label: t.title, sub: t.domain || t.url, badge: '열린 탭' }));
    const actionItems = browserActions
      .filter((a) => !q || a.label.toLowerCase().includes(q) || a.sub.toLowerCase().includes(q))
      .map((a) => ({ id: `act-${a.id}`, kind: 'action', actionId: a.id, label: a.label, sub: a.sub, badge: a.badge }));
    const localItems = [...LOCAL_BOOKMARKS, ...LOCAL_HISTORY]
      .filter((b) => q && (b.title.toLowerCase().includes(q) || b.url.toLowerCase().includes(q)))
      .slice(0, 3)
      .map((b) => ({ id: `loc-${b.id}`, kind: 'url', url: b.url, label: b.title, sub: b.domain, badge: b.kind }));
    return [...actionItems.slice(0, 5), ...openTabItems.slice(0, 3), ...localItems];
  }, [cmdQuery, cmdAiMode, tabs, activeTab]);

  useEffect(() => {
    setCmdSelectedIdx(0);
  }, [cmdQuery, cmdAiMode, setCmdSelectedIdx]);

  const handleExecuteCommandItem = (item: any) => {
    if (item.kind === 'tab') {
      assignActivePaneTab(item.tabId);
      setAiStage('closed');
    } else if (item.kind === 'url') {
      navigateToUrl(item.url);
      setAiStage('closed');
    } else if (item.kind === 'action') {
      const id = item.actionId;
      if (id === 'translate') handleToggleTranslate(activeTabId);
      else if (id === 'reader') {
        if (readerTabId) {
          void bindings?.onCloseReader?.();
          setReaderTabId(null);
        } else {
          void bindings?.onOpenReader?.(activeTabId);
          setReaderTabId(activeTabId);
        }
      } else if (id === 'split') handleToggleSplitMode();
      else if (id === 'distraction-exception') {
        if (activeTab.domain && !distractionExceptions.includes(activeTab.domain)) {
          setDistractionExceptions((prev) => [...prev, activeTab.domain]);
          showToast(`${activeTab.domain}을(를) 방해 요소 숨기기 예외에 추가했습니다.`);
        }
      } else if (id === 'boosts' || id === 'settings') openInternalTab('settings');
      else if (id === 'external') showToast(`외부 기본 브라우저로 ${activeTab.domain}을(를) 열었습니다.`);
      setAiStage('closed');
    }
  };

  const handleDragAiStart = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const el = aiContainerRef.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const offsetX = e.clientX - box.left;
    const offsetY = e.clientY - box.top;
    setIsDraggingAi(true);
    const onMove = (mv: MouseEvent) => {
      const nextX = Math.min(Math.max(12, mv.clientX - offsetX), Math.max(12, window.innerWidth - box.width - 12));
      const nextY = Math.min(Math.max(12, mv.clientY - offsetY), Math.max(12, window.innerHeight - 72));
      setAiPos({ x: nextX, y: nextY });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setIsDraggingAi(false);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return { commandSearchItems, handleExecuteCommandItem, handleDragAiStart };
}
