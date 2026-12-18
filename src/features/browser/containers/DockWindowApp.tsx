import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { emitTo, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getThemeVars } from '../../../shared/constants/designTokens';
import { invokeCommand, listenEvent } from '../../../shared/api/tauriClient';
import type { BrowserFindResultPayload } from '../../../shared/types/ipc';
import type { Unit6PublishingBindings } from '../../../shared/types/publishingBindings';
import { aiOverlayApi } from '../../ai_overlay/api/aiOverlayApi';
import { browserApi } from '../api/browserApi';
import { FloatingDock } from '../components/FloatingDock';

export interface DockSyncPayload {
  tabs: any[];
  activeTabId: string;
  splitTabId: string | null;
  pinned: boolean;
  darkMode: boolean;
  dockAutoHide: boolean;
  dockVisible: boolean;
  activeDownload: any;
  isLoadingPage: boolean;
  translatedByTab?: Record<string, boolean>;
  findResult?: BrowserFindResultPayload | null;
  overlayState?: string;
}

/**
 * 별도 투명 플로팅 `dock` 창 전용 루트 컴포넌트.
 * `main` 창 위의 자식 WebView2 영역을 침범·가림 없이 하단 중앙에 부유하며,
 * `ResizeObserver`로 독/드롭다운 크기를 측정해 `browser_sync_dock_window`로 창 크기·위치를 동기화한다.
 */
export function DockWindowApp() {
  const [dockState, setDockState] = useState<DockSyncPayload>({
    tabs: [],
    activeTabId: '',
    splitTabId: null,
    pinned: false,
    darkMode: false,
    dockAutoHide: false,
    dockVisible: true,
    activeDownload: null,
    isLoadingPage: false,
    translatedByTab: {},
    findResult: null,
    overlayState: 'Idle',
  });

  const [dockReady, setDockReady] = useState(false);
  const [dockExpanded, setDockExpanded] = useState(false);
  const [dockMoreOpen, setDockMoreOpen] = useState(false);
  const [domainHovered, setDomainHovered] = useState(false);
  const [addressDraft, setAddressDraft] = useState('');
  const [suggestionIdx, setSuggestionIdx] = useState(-1);
  const [findBarOpen, setFindBarOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [remoteAutocomplete, setRemoteAutocomplete] = useState<{
    inlineSuggestion?: string;
    items: Array<{ kind: string; url: string; title?: string }>;
  } | null>(null);

  const addressInputRef = useRef<HTMLInputElement | null>(null);
  const dockMeasureRef = useRef<HTMLDivElement | null>(null);

  const activeTab = useMemo(
    () =>
      dockState.tabs.find((t) => t.id === dockState.activeTabId) ??
      dockState.tabs[0] ?? {
        id: '',
        title: '새 탭',
        url: 'about:blank',
        domain: '',
        type: 'newtab',
      },
    [dockState.tabs, dockState.activeTabId],
  );

  useEffect(() => {
    document.title = 'Glance Dock';
  }, []);

  useEffect(() => {
    if (!dockExpanded) {
      const url = activeTab?.url ?? '';
      setAddressDraft(url === 'about:blank' ? '' : url);
    }
  }, [activeTab?.url, dockExpanded]);

  useEffect(() => {
    let cancelled = false;
    const unlisteners: Array<() => void> = [];

    const setup = async () => {
      const u1 = await listen<DockSyncPayload>('browser:dock_state', (event) => {
        if (!cancelled && event.payload) {
          setDockState(event.payload);
        }
      });
      const u2 = await listen('browser:dock_focus_address', () => {
        if (cancelled) return;
        setDockMoreOpen(false);
        setFindBarOpen(false);
        setDockExpanded(true);
        void getCurrentWindow().setFocus().catch(() => {});
        setTimeout(() => {
          addressInputRef.current?.focus();
          addressInputRef.current?.select();
        }, 30);
      });
      const u3 = await listen('browser:dock_focus_find', () => {
        if (cancelled) return;
        setDockMoreOpen(false);
        setDockExpanded(false);
        setFindBarOpen(true);
        void getCurrentWindow().setFocus().catch(() => {});
      });
      const u4 = await listenEvent<{ mode?: string }>('ai:overlay_mode_changed', (payload) => {
        if (cancelled) return;
        setDockState((prev) => ({
          ...prev,
          overlayState: payload?.mode === 'hidden' ? 'Idle' : 'Launcher',
        }));
      });
      if (cancelled) {
        u1();
        u2();
        u3();
        u4();
        return;
      }
      unlisteners.push(u1, u2, u3, u4);
      setDockReady(true);
      void emitTo('main', 'browser:dock_ready', {}).catch(() => {});

      try {
        const initialTabs = await browserApi.getTabs({ suppressAutoFeedback: true });
        if (!cancelled && initialTabs && Array.isArray(initialTabs.tabs) && initialTabs.tabs.length > 0) {
          const active = initialTabs.tabs.find((t: any) => t.isActive) ?? initialTabs.tabs[0];
          setDockState((prev) => ({
            ...prev,
            tabs: prev.tabs.length > 0 ? prev.tabs : initialTabs.tabs,
            activeTabId: prev.activeTabId || active?.id || '',
          }));
        }
      } catch {
        // 초기 탭 조회 실패 시 main의 browser:dock_state 동기화를 대기
      }
    };

    void setup();
    return () => {
      cancelled = true;
      unlisteners.forEach((fn) => fn());
    };
  }, []);

  useEffect(() => {
    if (!dockExpanded || !addressDraft.trim()) {
      setRemoteAutocomplete(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void browserApi
        .getAutocomplete(addressDraft.trim(), 5, { suppressAutoFeedback: true })
        .then((res) => {
          if (!cancelled && res) {
            setRemoteAutocomplete(res);
          }
        })
        .catch(() => {});
    }, 60);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [dockExpanded, addressDraft]);

  const autocompleteData = useMemo(() => {
    const raw = addressDraft.trim().toLowerCase();
    if (!raw || !remoteAutocomplete) {
      return { list: [], ghostSuffix: '' };
    }
    const mapped = (remoteAutocomplete.items || []).map((item, idx) => ({
      id: `remote-ac-${idx}`,
      title: item.title || item.url,
      url: item.url,
      domain: item.url,
      kind:
        item.kind === 'tab'
          ? '열린 탭'
          : item.kind === 'bookmark'
            ? '북마크'
            : item.kind === 'history'
              ? '방문 기록'
              : '검색',
    }));
    const inline = remoteAutocomplete.inlineSuggestion || '';
    const ghostSuffix = inline.toLowerCase().startsWith(raw) ? inline.slice(raw.length) : '';
    return { list: mapped.slice(0, 5), ghostSuffix };
  }, [addressDraft, remoteAutocomplete]);

  // 독/드롭다운 실제 크기 측정 -> 백엔드 browser_sync_dock_window로 투명 창 크기 및 위치 동기화
  useEffect(() => {
    const el = dockMeasureRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;

    const sync = () => {
      const rect = el.getBoundingClientRect();
      const visible = dockState.dockVisible || dockExpanded || dockMoreOpen || findBarOpen;
      const w = Math.max(260, Math.ceil(rect.width + 16));
      const h = visible ? Math.max(48, Math.ceil(rect.height + 16)) : 12;
      void invokeCommand(
        'browser_sync_dock_window',
        {
          width: w,
          height: h,
          visible: visible || dockState.dockAutoHide,
        },
        { suppressAutoFeedback: true },
      ).catch(() => {});
    };

    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    return () => observer.disconnect();
  }, [
    dockState.dockVisible,
    dockState.dockAutoHide,
    dockExpanded,
    dockMoreOpen,
    findBarOpen,
    autocompleteData.list.length,
  ]);

  // dock 창에 포커스가 있을 때 전역 단축키를 main 창 또는 로컬 상태로 라우팅
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (findBarOpen) {
          setFindBarOpen(false);
          return;
        }
        if (dockMoreOpen) {
          setDockMoreOpen(false);
          return;
        }
        if (dockExpanded) {
          setDockExpanded(false);
          return;
        }
        void emitTo('main', 'browser:shortcut_forwarded', {
          key: 'Escape',
          ctrlKey: false,
          shiftKey: false,
        }).catch(() => {});
        return;
      }
      if (e.ctrlKey || e.metaKey) {
        const lower = e.key.toLowerCase();
        if (lower === 'l') {
          e.preventDefault();
          setDockExpanded(true);
          setTimeout(() => {
            addressInputRef.current?.focus();
            addressInputRef.current?.select();
          }, 20);
          return;
        }
        if (lower === 'f') {
          e.preventDefault();
          setFindBarOpen(true);
          return;
        }
        if (['k', 't', 'w', 'j', 'r', 'tab'].includes(lower)) {
          e.preventDefault();
          void emitTo('main', 'browser:shortcut_forwarded', {
            key: e.key,
            ctrlKey: true,
            shiftKey: e.shiftKey,
          }).catch(() => {});
        }
      }
    };
    let unlistenCollapse: (() => void) | undefined;
    void listen('browser:dock_collapse', () => {
      setDockExpanded(false);
      setDockMoreOpen(false);
    }).then((fn) => {
      unlistenCollapse = fn;
    });
    window.addEventListener('keydown', onKeyDown);
    return () => {
      unlistenCollapse?.();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [dockExpanded, dockMoreOpen, findBarOpen]);

  const sendMainCommand = useCallback((type: string, payload?: unknown) => {
    void emitTo('main', 'browser:dock_command', { type, payload }).catch(() => {});
  }, []);

  const bindings: Unit6PublishingBindings = useMemo(
    () => ({
      isTauri: true,
      translatedByTab: dockState.translatedByTab,
      findResult: dockState.findResult,
      onHistoryAction: (tabId, action) => {
        void browserApi.historyAction(tabId, action).catch(() => {});
      },
      onFindInPage: (tabId, query, forward) => {
        void browserApi.findInPage(tabId, query, forward).catch(() => {});
      },
      onSetZoom: (tabId, zoomFactor) => {
        void browserApi.setZoom(tabId, zoomFactor).catch(() => {});
      },
      onPrintPage: (tabId) => {
        void browserApi.printPage(tabId).catch(() => {});
      },
      onSavePage: (tabId) => {
        void browserApi.savePage(tabId, 'page').catch(() => {});
      },
      onOpenExternal: (url) => {
        void browserApi.openExternal(url).catch(() => {});
      },
      aiOverlay: {
        activeTaskId: null,
        isConfigured: true,
        isAutonomous: false,
        overlayState: (dockState.overlayState as any) || 'Idle',
        protectionReason: null,
        switchedModel: null,
        quoteText: null,
        regionCropBase64: null,
        interviewReason: null,
        interviewQuestions: [],
        planSteps: [],
        planStepStatuses: {},
        toolSteps: [],
        streamText: '',
        stoppedStepId: null,
        inlineError: null,
        isOverlayFocused: true,
        onSendMessage: () => {},
        onSubmitInterview: () => {},
        onResolvePlan: () => {},
        onAbortTask: () => {},
        onResetSession: () => {},
        onGrantSensitiveOverride: () => {},
        onSetAutonomousMode: () => {},
        onRetryLastMessage: () => {},
        onOpenSettings: () => sendMainCommand('openInternalTab', 'settings'),
        onSetOverlayState: (state) => {
          void aiOverlayApi
            .setOverlayWindow(
              state === 'Idle' ? { mode: 'hidden', opacity: 0 } : { mode: 'command_bar', opacity: 0.85 },
              { suppressAutoFeedback: true },
            )
            .catch(() => {});
        },
        onSetOverlayFocused: () => {},
      },
    }),
    [dockState.findResult, dockState.overlayState, dockState.translatedByTab, sendMainCommand],
  );

  const themeVars = getThemeVars(dockState.darkMode);
  const isShown = dockState.dockVisible || dockExpanded || dockMoreOpen || findBarOpen;

  return (
    <div
      style={{ ...themeVars, background: 'transparent' }}
      onMouseEnter={() => {
        if (dockState.dockAutoHide && !isShown) {
          sendMainCommand('revealDock');
        }
      }}
      className="w-screen h-screen flex items-end justify-center pb-1 bg-transparent overflow-hidden select-none"
    >
      <div
        ref={dockMeasureRef}
        data-dock-ready={dockReady ? 'true' : 'false'}
        className={`w-fit flex flex-col items-center transition-opacity duration-150 ${
          isShown ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      >
        <FloatingDock
          floatingWindowMode
          activeDownload={dockState.activeDownload}
          activeTab={activeTab}
          activeTabId={dockState.activeTabId}
          addressDraft={addressDraft}
          addressInputRef={addressInputRef}
          assignActivePaneTab={(id: string) => sendMainCommand('activateTab', id)}
          autocompleteData={autocompleteData}
          bindings={bindings}
          dockExpanded={dockExpanded}
          dockMoreOpen={dockMoreOpen}
          dockVisible={isShown}
          domainHovered={domainHovered}
          findBarOpen={findBarOpen}
          findQuery={findQuery}
          handleNewTab={() => sendMainCommand('newTab')}
          handleRefresh={() => sendMainCommand('refresh')}
          handleReopenClosedTab={() => sendMainCommand('reopenClosedTab')}
          handleToggleSplitMode={() => sendMainCommand('toggleSplit')}
          handleToggleTranslate={() => sendMainCommand('toggleTranslate')}
          isLoadingPage={dockState.isLoadingPage}
          navigateToUrl={(url: string) => {
            const trimmed = (url || '').trim();
            setDockExpanded(false);
            setDockMoreOpen(false);
            if (!trimmed) return;
            if (trimmed === 'glance://settings') {
              sendMainCommand('openInternalTab', 'settings');
              return;
            }
            if (trimmed === 'glance://downloads') {
              sendMainCommand('openInternalTab', 'downloads');
              return;
            }
            if (dockState.activeTabId) {
              void browserApi.navigate(dockState.activeTabId, trimmed).catch(() => {});
              sendMainCommand('loadingPulse');
            } else {
              void browserApi
                .getTabs({ suppressAutoFeedback: true })
                .then((res) => {
                  const active = res?.tabs?.find((t: any) => t.isActive) ?? res?.tabs?.[0];
                  if (active?.id) {
                    return browserApi.navigate(active.id, trimmed);
                  }
                  sendMainCommand('navigate', trimmed);
                  return undefined;
                })
                .catch(() => sendMainCommand('navigate', trimmed));
            }
          }}
          openInternalTab={(kind: 'settings' | 'downloads') => {
            setDockMoreOpen(false);
            sendMainCommand('openInternalTab', kind);
          }}
          pinned={dockState.pinned}
          revealDockNow={() => sendMainCommand('revealDock')}
          scheduleDockHide={() => sendMainCommand('scheduleDockHide')}
          setAddressDraft={setAddressDraft}
          setAiStage={() => {}}
          setCmdAiMode={() => {}}
          setDockExpanded={setDockExpanded}
          setDockMoreOpen={setDockMoreOpen}
          setDomainHovered={setDomainHovered}
          setFindBarOpen={setFindBarOpen}
          setFindQuery={setFindQuery}
          setIsLoadingPage={() => {}}
          setPinned={(val: boolean) => sendMainCommand('setPinned', val)}
          setSuggestionIdx={setSuggestionIdx}
          setSwitcherViaCtrlTab={() => {}}
          setTabSwitcherOpen={(open: boolean) => {
            if (open) sendMainCommand('openSwitcher');
          }}
          showToast={(msg: string) => sendMainCommand('toast', msg)}
          splitTabId={dockState.splitTabId}
          suggestionIdx={suggestionIdx}
          tabs={dockState.tabs}
        />
      </div>
    </div>
  );
}
