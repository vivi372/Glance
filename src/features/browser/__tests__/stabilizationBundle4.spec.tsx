// @vitest-environment jsdom
import { act, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FloatingDock } from '../components/FloatingDock';
import { useBrowserStore } from '../store/browserStore';
import contextCollectRaw from '../../../../src-tauri/scripts/context_collect.js?raw';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function mountContextCollectScript() {
  const script = contextCollectRaw
    .replaceAll('__GLANCE_CTX_TOKEN__', 'test-token')
    .replaceAll('__GLANCE_THEME__', 'light');
  new Function(script)();
}

describe('실사용 안정화 번들 4종 회귀 테스트', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    useBrowserStore.getState().reset();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    document.querySelectorAll('[data-glance-selection-host="1"]').forEach((el) => el.remove());
  });

  it('뒤로/앞으로 버튼은 히스토리 또는 parentTabId 유무에 따라 정확히 활성/비활성된다', async () => {
    const onHistoryAction = vi.fn();
    const baseProps = {
      floatingWindowMode: true,
      darkMode: false,
      activeTabId: 't1',
      addressDraft: '',
      addressInputRef: createRef<HTMLInputElement>(),
      assignActivePaneTab: vi.fn(),
      autocompleteData: { list: [], ghostSuffix: '' },
      bindings: { isTauri: true, onHistoryAction },
      dockExpanded: false,
      dockMoreOpen: false,
      dockVisible: true,
      domainHovered: false,
      findBarOpen: false,
      findQuery: '',
      handleNewTab: vi.fn(),
      handleRefresh: vi.fn(),
      handleReopenClosedTab: vi.fn(),
      handleToggleSplitMode: vi.fn(),
      isLoadingPage: false,
      navigateToUrl: vi.fn(),
      openInternalTab: vi.fn(),
      pinned: false,
      revealDockNow: vi.fn(),
      scheduleDockHide: vi.fn(),
      setAddressDraft: vi.fn(),
      setAiStage: vi.fn(),
      setCmdAiMode: vi.fn(),
      setDockExpanded: vi.fn(),
      setDockMoreOpen: vi.fn(),
      setDomainHovered: vi.fn(),
      setFindBarOpen: vi.fn(),
      setFindQuery: vi.fn(),
      setIsLoadingPage: vi.fn(),
      setPinned: vi.fn(),
      setSuggestionIdx: vi.fn(),
      setSwitcherViaCtrlTab: vi.fn(),
      setTabSwitcherOpen: vi.fn(),
      showToast: vi.fn(),
      splitTabId: null,
      suggestionIdx: -1,
      tabs: [],
    };

    await act(async () => {
      root.render(
        <FloatingDock
          {...baseProps}
          activeTab={{ id: 't1', title: 'New', url: 'https://a.com', domain: 'a.com', canGoBack: false, canGoForward: false }}
        />,
      );
    });

    const backBtn = container.querySelector('[data-testid="dock-back-btn"]') as HTMLButtonElement;
    const fwdBtn = container.querySelector('[data-testid="dock-forward-btn"]') as HTMLButtonElement;
    expect(backBtn.disabled).toBe(true);
    expect(fwdBtn.disabled).toBe(true);

    backBtn.click();
    fwdBtn.click();
    expect(onHistoryAction).not.toHaveBeenCalled();

    // 파생 탭(parentTabIdByTab 존재)은 히스토리가 없어도 store에서 canGoBack=true로 투영됨
    useBrowserStore.getState().applyStateSnapshot({
      tabs: [
        { id: 't1', title: 'Parent', url: 'https://a.com', isActive: false, isSleeping: false, isPinned: false, isMuted: false, lastActiveAt: '', createdAt: '', updatedAt: '', orderIndex: 0 },
        { id: 't2', title: 'Child', url: 'https://b.com', isActive: true, isSleeping: false, isPinned: false, isMuted: false, lastActiveAt: '', createdAt: '', updatedAt: '', orderIndex: 1 },
      ],
      groups: [],
      activeTabId: 't2',
      splitState: { enabled: false, activeTabId: 't2', splitTabId: undefined, focusedPane: 'left', splitRatio: 0.5 },
      readerTabId: null,
      preview: null,
      canGoBackByTab: { t1: false, t2: false },
      canGoForwardByTab: { t1: false, t2: false },
      parentTabIdByTab: { t2: 't1' },
    });
    expect(useBrowserStore.getState().canGoBackByTab.t2).toBe(true);
  });

  it('드래그 AI 묻기 버튼은 selectionchange 빈 선택, 바깥 mousedown, Escape 시 즉시 사라진다', async () => {
    vi.useFakeTimers();
    try {
      let capturedMouseUp: ((e: unknown) => void) | null = null;
      const origAdd = document.addEventListener.bind(document);
      vi.spyOn(document, 'addEventListener').mockImplementation((type: string, fn: any, opts?: any) => {
        if (type === 'mouseup') capturedMouseUp = fn;
        return origAdd(type, fn, opts);
      });

      mountContextCollectScript();
      expect(capturedMouseUp).not.toBeNull();

      let currentText = '선택된 테스트 문자열';
      let isCollapsed = false;
      vi.spyOn(window, 'getSelection').mockImplementation(
        () =>
          ({
            isCollapsed,
            toString: () => currentText,
          }) as unknown as Selection,
      );

      const dispatchTrustedUp = () =>
        capturedMouseUp?.({
          isTrusted: true,
          clientX: 50,
          clientY: 50,
          composedPath: () => [],
        });

      dispatchTrustedUp();

      let host = document.querySelector('[data-glance-selection-host="1"]');
      expect(host).not.toBeNull();

      // 1) selectionchange에서 빈 선택(collapsed) 시 60ms 디바운스 후 제거
      isCollapsed = true;
      currentText = '';
      document.dispatchEvent(new Event('selectionchange'));
      vi.advanceTimersByTime(70);
      expect(document.querySelector('[data-glance-selection-host="1"]')).toBeNull();

      // 2) 다시 생성 후 바깥 mousedown 시 즉시 제거
      isCollapsed = false;
      currentText = '다시 선택';
      dispatchTrustedUp();
      host = document.querySelector('[data-glance-selection-host="1"]');
      expect(host).not.toBeNull();

      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      expect(document.querySelector('[data-glance-selection-host="1"]')).toBeNull();

      // 3) 다시 생성 후 Escape 시 즉시 제거
      dispatchTrustedUp();
      expect(document.querySelector('[data-glance-selection-host="1"]')).not.toBeNull();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(document.querySelector('[data-glance-selection-host="1"]')).toBeNull();
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });
});
