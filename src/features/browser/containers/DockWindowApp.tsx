import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { emit, emitTo, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getThemeVars } from '../../../shared/constants/designTokens';
import { logFrontend } from '../../../shared/utils/frontendLogger';
import { invokeCommand, listenEvent } from '../../../shared/api/tauriClient';
import type {
  BrowserFindResultPayload,
  BrowserStateSnapshotPayload,
} from '../../../shared/types/ipc';
import type { Unit6PublishingBindings } from '../../../shared/types/publishingBindings';
import { browserApi } from '../api/browserApi';
import { FloatingDock } from '../components/FloatingDock';

export interface DockToastItem {
  id: string;
  message: string;
  source: 'feedback' | 'shell';
  actionLabel?: string | null;
}

export interface DockActiveTabSummary {
  id: string;
  title: string;
  url: string;
  domain: string;
  type: string;
  translated?: boolean;
  canGoBack?: boolean;
  canGoForward?: boolean;
}

export interface DockSyncPayload {
  tabCount?: number;
  activeTabId?: string;
  activeTab?: DockActiveTabSummary;
  readerTabId?: string | null;
  splitTabId?: string | null;
  pinned: boolean;
  darkMode: boolean;
  dockAutoHide: boolean;
  dockVisible: boolean;
  activeDownload: any;
  dockDownloadProgress?: number | null;
  hasUnreadCompletedDownload?: boolean;
  isLoadingPage: boolean;
  translatedByTab?: Record<string, boolean>;
  findResult?: BrowserFindResultPayload | null;
  overlayState?: string;
  toasts?: DockToastItem[];
}

const EMPTY_ACTIVE_TAB: DockActiveTabSummary = {
  id: '',
  title: '새 탭',
  url: 'about:blank',
  domain: '',
  type: 'newtab',
};

/**
 * 별도 투명 플로팅 `dock` 창 전용 루트 컴포넌트.
 * `main` 창 위의 자식 WebView2 영역을 침범·가림 없이 하단 중앙에 부유하며,
 * 고정 캔버스(`560x460`) + `SetWindowRgn` 영역 제어로 깜빡임 없이 독·드롭다운·토스트를 표시한다.
 */
export function DockWindowApp() {
  const [dockState, setDockState] = useState<DockSyncPayload>({
    tabCount: 0,
    activeTabId: '',
    activeTab: EMPTY_ACTIVE_TAB,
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
    toasts: [],
  });

  const [dockReady, setDockReady] = useState(false);
  const [dockExpanded, setDockExpandedState] = useState(false);
  const [dockMoreOpen, setDockMoreOpenState] = useState(false);
  const [domainHovered, setDomainHovered] = useState(false);
  const [addressDraft, setAddressDraft] = useState('');
  const [suggestionIdx, setSuggestionIdx] = useState(-1);
  const [findBarOpen, setFindBarOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [bookmarkedUrls, setBookmarkedUrls] = useState<string[]>([]);
  const [darkModeExceptions, setDarkModeExceptions] = useState<string[]>([]);
  const [remoteAutocomplete, setRemoteAutocomplete] = useState<{
    inlineSuggestion?: string;
    items: Array<{ kind: string; url: string; title?: string }>;
  } | null>(null);

  const addressInputRef = useRef<HTMLInputElement | null>(null);
  const dockMeasureRef = useRef<HTMLDivElement | null>(null);
  const lastDockSyncRef = useRef<{ w: number; h: number; visible: boolean } | null>(null);
  const lastOverlayHiddenAtRef = useRef<number>(0);

  // ··· 더보기 메뉴와 주소창 복수 자동완성 상호 배타 규칙
  const setDockExpanded = useCallback((next: boolean | ((prev: boolean) => boolean)) => {
    setDockExpandedState((prev) => {
      const value = typeof next === 'function' ? next(prev) : next;
      if (value) {
        setDockMoreOpenState(false);
        setFindBarOpen(false);
      }
      return value;
    });
  }, []);

  const setDockMoreOpen = useCallback((next: boolean | ((prev: boolean) => boolean)) => {
    setDockMoreOpenState((prev) => {
      const value = typeof next === 'function' ? next(prev) : next;
      if (value) {
        setDockExpandedState(false);
        setFindBarOpen(false);
      }
      return value;
    });
  }, []);

  const activeTab = dockState.activeTab ?? EMPTY_ACTIVE_TAB;
  const tabCountProxy = useMemo(
    () => Array.from({ length: Math.max(0, dockState.tabCount ?? 0) }),
    [dockState.tabCount],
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
      const u1 = await listen<Partial<DockSyncPayload>>('browser:dock_state', (event) => {
        if (!cancelled && event.payload) {
          const patch = event.payload;
          setDockState((prev) => {
            const changed = (Object.keys(patch) as (keyof DockSyncPayload)[]).some(
              (k) => prev[k] !== patch[k],
            );
            return changed ? { ...prev, ...patch } : prev;
          });
        }
      });
      const uDarkEx = await listenEvent<{ darkModeExceptions?: string[] }>(
        'settings:dark_mode_exceptions_changed',
        (payload) => {
          if (!cancelled && Array.isArray(payload?.darkModeExceptions)) {
            setDarkModeExceptions(payload.darkModeExceptions);
          }
        },
      );
      unlisteners.push(uDarkEx);
      void invokeCommand<{ settings?: { darkModeExceptions?: string[] } }>(
        'settings_get_all',
        undefined,
        { suppressAutoFeedback: true },
      )
        .then((res) => {
          if (!cancelled && Array.isArray(res?.settings?.darkModeExceptions)) {
            setDarkModeExceptions(res.settings.darkModeExceptions);
          }
        })
        .catch(() => {});
      const uSnap = await listenEvent<BrowserStateSnapshotPayload>(
        'browser:state_snapshot',
        (snap) => {
          if (cancelled || !snap) return;
          const active =
            snap.tabs.find((t) => t.id === snap.activeTabId) ??
            snap.tabs.find((t) => t.isActive) ??
            snap.tabs[0];
          const url = active?.url ?? 'about:blank';
          let domain = '';
          try {
            domain = url.startsWith('http') ? new URL(url).hostname.replace(/^www\./, '') : '';
          } catch {
            domain = '';
          }
          const tabType =
            url === 'glance://settings'
              ? 'settings'
              : url === 'glance://downloads'
                ? 'downloads'
                : !url || url === 'about:blank'
                  ? 'newtab'
                  : 'web';
          setDockState((prev) => {
            const nextReaderId = snap.readerTabId ?? null;
            const nextSplitId = snap.splitState?.enabled ? snap.splitState.splitTabId ?? null : null;
            const nextActiveId = active?.id ?? '';
            const nextTitle = active?.title || '새 탭';
            const nextCanGoBack = Boolean(
              active && (snap.canGoBackByTab?.[active.id] || snap.parentTabIdByTab?.[active.id]),
            );
            const nextCanGoForward = Boolean(active && snap.canGoForwardByTab?.[active.id]);
            if (
              prev.tabCount === snap.tabs.length &&
              prev.activeTabId === nextActiveId &&
              prev.readerTabId === nextReaderId &&
              prev.splitTabId === nextSplitId &&
              prev.activeTab?.url === url &&
              prev.activeTab?.title === nextTitle &&
              prev.activeTab?.canGoBack === nextCanGoBack &&
              prev.activeTab?.canGoForward === nextCanGoForward
            ) {
              return prev;
            }
            return {
              ...prev,
              tabCount: snap.tabs.length,
              activeTabId: nextActiveId,
              readerTabId: nextReaderId,
              splitTabId: nextSplitId,
              activeTab: active
                ? {
                    id: active.id,
                    title: nextTitle,
                    url,
                    domain,
                    type: tabType,
                    translated: Boolean(prev.translatedByTab?.[active.id]),
                    canGoBack: nextCanGoBack,
                    canGoForward: nextCanGoForward,
                  }
                : EMPTY_ACTIVE_TAB,
            };
          });
        },
      );
      const u2 = await listen('browser:dock_focus_address', () => {
        if (cancelled) return;
        logFrontend('INFO', 'lifecycle::dock', 'event=browser:dock_focus_address');
        setDockMoreOpen(false);
        setFindBarOpen(false);
        setDockExpanded(true);
        void getCurrentWindow().setFocus().catch(() => {});
        const applyFocus = () => {
          if (document.activeElement !== addressInputRef.current) {
            addressInputRef.current?.focus();
            addressInputRef.current?.select();
          }
        };
        requestAnimationFrame(applyFocus);
        setTimeout(applyFocus, 40);
        setTimeout(applyFocus, 110);
      });
      const u3 = await listen('browser:dock_focus_find', () => {
        if (cancelled) return;
        logFrontend('INFO', 'lifecycle::dock', 'event=browser:dock_focus_find');
        setDockMoreOpen(false);
        setDockExpanded(false);
        setFindBarOpen((prev) => {
          const next = !prev;
          if (next) {
            void getCurrentWindow().setFocus().catch(() => {});
          } else {
            setDockState((st) => ({ ...st, findResult: null }));
            if (activeTabIdRef.current) {
              void browserApi
                .findInPage(activeTabIdRef.current, '', true, { suppressAutoFeedback: true })
                .catch(() => {});
            }
          }
          return next;
        });
      });
      const uCloseFind = await listen('browser:close_find_bar', () => {
        if (cancelled) return;
        setFindBarOpen(false);
        setDockState((st) => ({ ...st, findResult: null }));
        if (activeTabIdRef.current) {
          void browserApi
            .findInPage(activeTabIdRef.current, '', true, { suppressAutoFeedback: true })
            .catch(() => {});
        }
      });
      const uFindRes = await listenEvent<BrowserFindResultPayload>('browser:find_result', (payload) => {
        if (cancelled || !payload) return;
        setDockState((prev) => ({ ...prev, findResult: payload }));
      });
      const u4 = await listenEvent<{ mode?: string }>('ai:overlay_mode_changed', (payload) => {
        if (cancelled) return;
        if (payload?.mode === 'hidden') {
          lastOverlayHiddenAtRef.current = Date.now();
        }
        setDockState((prev) => ({
          ...prev,
          overlayState: payload?.mode === 'hidden' ? 'Idle' : 'Launcher',
        }));
      });
      const u5 = await listen('browser:dock_collapse', () => {
        if (cancelled) return;
        setDockExpanded(false);
        setDockMoreOpen(false);
      });
      const u6 = await listen('browser:dock_ping', () => {
        if (cancelled) return;
        void emitTo('main', 'browser:dock_ready', {}).catch(() => {});
      });
      const u7 = await listen<{ source?: string }>('ui:dismiss_ephemeral', (event) => {
        if (cancelled || event.payload?.source === 'dock') return;
        setDockExpandedState(false);
        setDockMoreOpenState(false);
      });
      const refreshBookmarks = () => {
        void browserApi
          .listBookmarks(50, undefined, { suppressAutoFeedback: true })
          .then((res) => {
            if (!cancelled) {
              setBookmarkedUrls((res.items ?? []).map((b) => b.url));
            }
          })
          .catch(() => {});
      };
      refreshBookmarks();
      const u9 = await listenEvent('browser:bookmarks_changed', () => {
        if (!cancelled) refreshBookmarks();
      });
      const u8 = await listenEvent<{ resolvedTheme?: string }>(
        'settings:resolved_theme_changed',
        (payload) => {
          if (!cancelled && payload?.resolvedTheme) {
            setDockState((prev) => ({
              ...prev,
              darkMode: payload.resolvedTheme === 'dark',
            }));
          }
        },
      );
      if (cancelled) {
        u1();
        uSnap();
        u2();
        u3();
        uCloseFind();
        uFindRes();
        u4();
        u5();
        u6();
        u7();
        u8();
        u9();
        return;
      }
      unlisteners.push(u1, uSnap, u2, u3, uCloseFind, uFindRes, u4, u5, u6, u7, u8, u9);
      setDockReady(true);
      void emitTo('main', 'browser:dock_ready', {}).catch(() => {});

      try {
        const initialTabs = await browserApi.getTabs({ suppressAutoFeedback: true });
        if (!cancelled && initialTabs && Array.isArray(initialTabs.tabs) && initialTabs.tabs.length > 0) {
          const active = initialTabs.tabs.find((t: any) => t.isActive) ?? initialTabs.tabs[0];
          setDockState((prev) => {
            if ((prev.tabCount ?? 0) > 0) return prev;
            const url = active?.url ?? 'about:blank';
            let domain = '';
            try {
              domain = url.startsWith('http') ? new URL(url).hostname : url;
            } catch {
              domain = url;
            }
            return {
              ...prev,
              tabCount: initialTabs.tabs.length,
              activeTabId: prev.activeTabId || active?.id || '',
              activeTab: {
                id: active?.id ?? '',
                title: active?.title ?? '새 탭',
                url,
                domain,
                type: url.startsWith('glance://settings')
                  ? 'settings'
                  : url.startsWith('glance://downloads')
                    ? 'downloads'
                    : url === 'about:blank'
                      ? 'newtab'
                      : 'web',
              },
            };
          });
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

  // 독/드롭다운/토스트 실제 크기 측정 -> 백엔드 고정 캔버스 SetWindowRgn 동기화 (rAF + 중복 억제)
  useEffect(() => {
    const el = dockMeasureRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;

    let rafId: number | null = null;
    const sync = () => {
      const rect = el.getBoundingClientRect();
      const hasToasts = Boolean(dockState.toasts && dockState.toasts.length > 0);
      const visible = dockState.dockVisible || dockExpanded || dockMoreOpen || findBarOpen || hasToasts;
      const effectiveVisible = visible || dockState.dockAutoHide;
      const w = Math.max(300, Math.ceil(rect.width + 96));
      const h = visible ? Math.max(100, Math.ceil(rect.height + 80)) : 12;
      const prev = lastDockSyncRef.current;
      if (prev && prev.w === w && prev.h === h && prev.visible === effectiveVisible) {
        return;
      }
      lastDockSyncRef.current = { w, h, visible: effectiveVisible };
      void invokeCommand(
        'browser_sync_dock_window',
        {
          width: w,
          height: h,
          visible: effectiveVisible,
        },
        { suppressAutoFeedback: true },
      ).catch(() => {});
    };

    const scheduleSync = () => {
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
      if (typeof requestAnimationFrame === 'function') {
        rafId = requestAnimationFrame(() => {
          rafId = null;
          sync();
        });
      } else {
        sync();
      }
    };

    scheduleSync();
    const observer = new ResizeObserver(scheduleSync);
    observer.observe(el);
    return () => {
      observer.disconnect();
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
    };
  }, [
    dockState.dockVisible,
    dockState.dockAutoHide,
    dockExpanded,
    dockMoreOpen,
    findBarOpen,
    autocompleteData.list.length,
    dockState.toasts?.length,
  ]);

  const activeTabIdRef = useRef(dockState.activeTabId);
  activeTabIdRef.current = dockState.activeTabId;

  useEffect(() => {
    void emitTo('main', 'browser:find_bar_state', { open: findBarOpen }).catch(() => {});
    if (!findBarOpen) {
      setDockState((prev) => (prev.findResult ? { ...prev, findResult: null } : prev));
      if (activeTabIdRef.current) {
        void browserApi
          .findInPage(activeTabIdRef.current, '', true, { suppressAutoFeedback: true })
          .catch(() => {});
      }
    }
  }, [findBarOpen]);

  // dock 창에 포커스가 있을 때 전역 단축키를 main 창 또는 로컬 상태로 라우팅 (7단계 Esc 우선순위 준수)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        // 1. 독 팝오버 (더보기/주소창)
        if (dockMoreOpen) {
          setDockMoreOpen(false);
          return;
        }
        if (dockExpanded) {
          setDockExpanded(false);
          return;
        }
        // 2. AI 커맨드바(ai_overlay)가 열려 있으면 찾기 바보다 먼저 닫기
        if (dockState.overlayState && dockState.overlayState !== 'Idle') {
          void invokeCommand(
            'ai_set_overlay_window',
            { mode: 'hidden', opacity: 0 },
            { suppressAutoFeedback: true },
          ).catch(() => {});
          return;
        }
        // 3. 찾기 바
        if (findBarOpen) {
          setFindBarOpen(false);
          return;
        }
        // 4~6. 탭 스위처 · 미니 프리뷰 · 리더 모드는 main 창 라우터로 전달
        void emitTo('main', 'browser:shortcut_forwarded', {
          key: 'Escape',
          ctrlKey: false,
          shiftKey: false,
        }).catch(() => {});
        return;
      }
      if (e.ctrlKey || e.metaKey) {
        const codeMap: Record<string, string> = {
          KeyK: 'k', KeyL: 'l', KeyT: 't', KeyW: 'w',
          KeyJ: 'j', KeyF: 'f', KeyR: 'r', KeyD: 'd', Tab: 'tab',
        };
        const rawLower = e.key.toLowerCase();
        const lower = codeMap[e.code] ?? rawLower;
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
          setFindBarOpen((prev) => !prev);
          return;
        }
        if (['k', 't', 'w', 'j', 'r', 'd', 'tab'].includes(lower)) {
          e.preventDefault();
          void emitTo('main', 'browser:shortcut_forwarded', {
            key: lower === 'tab' ? 'Tab' : lower,
            ctrlKey: true,
            shiftKey: e.shiftKey,
          }).catch(() => {});
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [dockExpanded, dockMoreOpen, dockState.overlayState, findBarOpen]);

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
          if (state !== 'Idle' && Date.now() - lastOverlayHiddenAtRef.current < 350) {
            return;
          }
          void invokeCommand(
            'ai_set_overlay_window',
            state === 'Idle'
              ? { mode: 'hidden', opacity: 0 }
              : { mode: 'command_bar', opacity: 0.85 },
            { suppressAutoFeedback: true },
          ).catch(() => {});
        },
        onSetOverlayFocused: () => {},
      },
    }),
    [dockState.findResult, dockState.overlayState, dockState.translatedByTab, sendMainCommand],
  );

  const handleNavigateToUrl = useCallback(
    (url: string) => {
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
        return;
      }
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
    },
    [dockState.activeTabId, sendMainCommand],
  );

  const handleOpenInternalTab = useCallback(
    (kind: 'settings' | 'downloads') => {
      setDockMoreOpen(false);
      sendMainCommand('openInternalTab', kind);
    },
    [sendMainCommand],
  );

  const handleSetAiStageFromDock = useCallback((stage: string) => {
    if (stage === 'command') {
      if (Date.now() - lastOverlayHiddenAtRef.current < 350) {
        return;
      }
      void invokeCommand(
        'ai_set_overlay_window',
        { mode: 'command_bar', opacity: 0.85 },
        { suppressAutoFeedback: true },
      )
        .then(() => emitTo('ai_overlay', 'ai:open_ai_mode', {}))
        .catch(() => {});
    }
  }, []);

  const handleSetLoadingFromDock = useCallback(
    (loading: boolean) => {
      if (!loading && dockState.activeTabId) {
        void browserApi.historyAction(dockState.activeTabId, 'stop').catch(() => {});
        sendMainCommand('stopLoading');
      }
    },
    [dockState.activeTabId, sendMainCommand],
  );

  const handleSetTabSwitcherFromDock = useCallback(
    (open: boolean) => {
      if (open) sendMainCommand('openSwitcher');
    },
    [sendMainCommand],
  );

  const handleMouseEnterDock = useCallback(() => {
    if (dockState.dockAutoHide && !(dockState.dockVisible || dockExpanded || dockMoreOpen || findBarOpen)) {
      sendMainCommand('revealDock');
    }
  }, [dockState.dockAutoHide, dockState.dockVisible, dockExpanded, dockMoreOpen, findBarOpen, sendMainCommand]);

  const prevToastsRef = useRef<DockToastItem[]>([]);
  const [exitingToasts, setExitingToasts] = useState<DockToastItem[]>([]);
  const exitTimersRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    const timers = exitTimersRef.current;
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      timers.clear();
    };
  }, []);

  useEffect(() => {
    const curr = dockState.toasts ?? [];
    const currIds = new Set(curr.map((t) => t.id));
    // 다시 활성화된 토스트가 있으면 퇴장 목록/타이머에서 제거
    curr.forEach((t) => {
      const tid = exitTimersRef.current.get(t.id);
      if (tid !== undefined) {
        window.clearTimeout(tid);
        exitTimersRef.current.delete(t.id);
      }
    });
    const removed = prevToastsRef.current.filter((t) => !currIds.has(t.id));
    prevToastsRef.current = curr;
    if (removed.length === 0) return;

    setExitingToasts((prev) => {
      const existingIds = new Set(prev.map((t) => t.id));
      return [...prev, ...removed.filter((t) => !existingIds.has(t.id))];
    });
    for (const item of removed) {
      if (exitTimersRef.current.has(item.id)) continue;
      const timerId = window.setTimeout(() => {
        exitTimersRef.current.delete(item.id);
        setExitingToasts((prev) => prev.filter((t) => t.id !== item.id));
      }, 180);
      exitTimersRef.current.set(item.id, timerId);
    }
  }, [dockState.toasts]);

  const themeVars = getThemeVars(dockState.darkMode);
  const activeToasts = dockState.toasts ?? [];
  const renderedToasts = [
    ...activeToasts.map((t) => ({ item: t, exiting: false })),
    ...exitingToasts
      .filter((t) => !activeToasts.some((a) => a.id === t.id))
      .map((t) => ({ item: t, exiting: true })),
  ];
  const dockBarShown = dockState.dockVisible || dockExpanded || dockMoreOpen || findBarOpen;
  const toastStackReservePx = renderedToasts.length > 0 ? renderedToasts.length * 46 + 12 : 8;

  return (
    <div
      data-theme={dockState.darkMode ? 'dark' : 'light'}
      style={{ ...themeVars, background: 'transparent' }}
      onMouseEnter={handleMouseEnterDock}
      onPointerDown={() => {
        void emit('ui:dismiss_ephemeral', { source: 'dock' }).catch(() => {});
      }}
      className={`w-screen h-screen flex items-end justify-center pb-8 px-8 bg-transparent text-[var(--text-primary)] overflow-hidden select-none ${
        dockState.darkMode ? 'dark' : ''
      }`}
    >
      <div
        ref={dockMeasureRef}
        data-dock-ready={dockReady ? 'true' : 'false'}
        style={{ paddingTop: toastStackReservePx }}
        className="relative w-fit max-w-[536px] flex flex-col items-center pointer-events-none"
      >
        {renderedToasts.length > 0 && (
          <div
            role="status"
            aria-live="polite"
            style={{ bottom: dockBarShown ? 48 : 8 }}
            className="pointer-events-auto absolute left-1/2 -translate-x-1/2 z-0 flex flex-col items-center gap-1.5 w-max max-w-[520px] transition-[bottom] duration-200 ease-out"
          >
            {renderedToasts.map(({ item, exiting }) => {
              const animClass = dockBarShown
                ? exiting
                  ? 'glance-toast-dock-exit pointer-events-none'
                  : 'glance-toast-dock-enter'
                : exiting
                  ? 'glance-toast-autohide-exit pointer-events-none'
                  : 'glance-toast-autohide-enter';
              return (
                <div
                  key={item.id}
                  data-testid="dock-micro-toast"
                  className={`min-h-9 max-w-[520px] px-4 py-1.5 rounded-2xl text-[12px] font-medium flex items-center gap-3 ${
                    dockState.darkMode ? 'glance-glass-smoke' : 'glance-glass-dock-light'
                  } ${animClass}`}
                >
                  <span className="break-words min-w-0 leading-snug">{item.message}</span>
                  {item.actionLabel && (
                    <button
                      type="button"
                      onClick={() => sendMainCommand('toastAction', { id: item.id, source: item.source })}
                      className="shrink-0 underline opacity-90 hover:opacity-100"
                    >
                      {item.actionLabel}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => sendMainCommand('dismissToast', { id: item.id, source: item.source })}
                    className="shrink-0 text-[11px] opacity-75 hover:opacity-100"
                  >
                    닫기
                  </button>
                </div>
              );
            })}
          </div>
        )}
        <div
          style={{
            transform: dockBarShown ? 'translateY(0)' : 'translateY(calc(100% + 16px))',
            opacity: dockBarShown ? 1 : 0,
            pointerEvents: dockBarShown ? 'auto' : 'none',
            transition: 'transform 260ms var(--ease-spring-out), opacity 180ms ease-out',
          }}
          className="relative z-10"
        >
        <FloatingDock
          floatingWindowMode
          darkMode={dockState.darkMode}
          activeDownload={dockState.activeDownload}
          activeTab={activeTab}
          activeTabId={dockState.activeTabId}
          addressDraft={addressDraft}
          addressInputRef={addressInputRef}
          assignActivePaneTab={(id: string) => sendMainCommand('activateTab', id)}
          autocompleteData={autocompleteData}
          bindings={{
            ...bindings,
            dockDownloadProgress: dockState.dockDownloadProgress,
            hasUnreadCompletedDownload: dockState.hasUnreadCompletedDownload,
            onClearUnreadDownload: () => sendMainCommand('clearUnreadDownload'),
          }}
          dockExpanded={dockExpanded}
          dockMoreOpen={dockMoreOpen}
          dockVisible={dockBarShown}
          domainHovered={domainHovered}
          findBarOpen={findBarOpen}
          findQuery={findQuery}
          handleNewTab={() => sendMainCommand('newTab')}
          handleRefresh={() => sendMainCommand('refresh')}
          handleReopenClosedTab={() => sendMainCommand('reopenClosedTab')}
          handleToggleSplitMode={() => sendMainCommand('toggleSplit')}
          handleToggleTranslate={() => sendMainCommand('toggleTranslate')}
          isLoadingPage={dockState.isLoadingPage}
          isBookmarked={Boolean(
            activeTab.url &&
              /^https?:\/\//i.test(activeTab.url) &&
              bookmarkedUrls.includes(activeTab.url),
          )}
          isDarkModeExcluded={Boolean(
            activeTab.domain &&
              darkModeExceptions.some(
                (ex) =>
                  activeTab.domain.toLowerCase() === ex.toLowerCase() ||
                  activeTab.domain.toLowerCase().endsWith(`.${ex.toLowerCase()}`),
              ),
          )}
          onToggleDarkModeException={(domain: string) => {
            const clean = domain.trim().toLowerCase();
            if (!clean) return;
            const exists = darkModeExceptions.some((ex) => ex.toLowerCase() === clean);
            const next = exists
              ? darkModeExceptions.filter((ex) => ex.toLowerCase() !== clean)
              : [...darkModeExceptions, clean];
            setDarkModeExceptions(next);
            void invokeCommand(
              'settings_update',
              { patch: { darkModeExceptions: next } },
              { suppressAutoFeedback: true },
            )
              .then(() => {
                sendMainCommand(
                  'toast',
                  exists
                    ? `${clean} 사이트에서 다크 모드를 다시 켭니다.`
                    : `${clean} 사이트를 다크 모드 예외에 추가했습니다.`,
                );
              })
              .catch(() => {});
          }}
          navigateToUrl={handleNavigateToUrl}
          onToggleBookmark={() => {
            if (!activeTab.url || !/^https?:\/\//i.test(activeTab.url)) return;
            void browserApi
              .toggleBookmark(activeTab.url, activeTab.title || activeTab.url, {
                suppressAutoFeedback: true,
              })
              .then((res) => {
                sendMainCommand(
                  'toast',
                  res.isBookmarked ? '북마크에 추가했습니다.' : '북마크에서 해제했습니다.',
                );
              })
              .catch(() => {});
          }}
          onToggleReaderMode={() => {
            setDockMoreOpen(false);
            sendMainCommand('toggleReader');
          }}
          openInternalTab={handleOpenInternalTab}
          pinned={dockState.pinned}
          readerActive={Boolean(dockState.readerTabId && dockState.readerTabId === dockState.activeTabId)}
          revealDockNow={() => sendMainCommand('revealDock')}
          scheduleDockHide={() => sendMainCommand('scheduleDockHide')}
          setAddressDraft={setAddressDraft}
          setAiStage={handleSetAiStageFromDock}
          setCmdAiMode={() => {}}
          setDockExpanded={setDockExpanded}
          setDockMoreOpen={setDockMoreOpen}
          setDomainHovered={setDomainHovered}
          setFindBarOpen={setFindBarOpen}
          setFindQuery={setFindQuery}
          setIsLoadingPage={handleSetLoadingFromDock}
          setPinned={(val: boolean) => sendMainCommand('setPinned', val)}
          setSuggestionIdx={setSuggestionIdx}
          setSwitcherViaCtrlTab={() => {}}
          setTabSwitcherOpen={handleSetTabSwitcherFromDock}
          showToast={(msg: string) => sendMainCommand('toast', msg)}
          splitTabId={dockState.splitTabId}
          suggestionIdx={suggestionIdx}
          tabs={tabCountProxy}
        />
        </div>
      </div>
    </div>
  );
}
