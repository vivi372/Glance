import { create } from 'zustand';
import type {
  AutocompleteItemDto,
  BookmarkDto,
  BrowserFindResultPayload,
  BrowserNavigationUpdatedPayload,
  BrowserSetViewportBoundsRequest,
  BrowserStateSnapshotPayload,
  BrowserTabStateChangedPayload,
  HistoryDto,
  ReaderContentDto,
  SiteBoostDto,
  SplitStateDto,
  TabDto,
  TabGroupDto,
} from '../../../shared/types/ipc';

export interface MiniPreviewState {
  previewId?: string;
  url: string;
  originX?: number;
  originY?: number;
}

export type ThumbnailStatus = 'idle' | 'capturing' | 'ready' | 'failed';

export interface ThumbnailUpdatedPayload {
  tabId: string;
  status: ThumbnailStatus;
  dataUrl?: string;
}

export interface BrowserState {
  tabs: TabDto[];
  groups: TabGroupDto[];
  activeTabId: string | null;
  splitState: SplitStateDto;
  loadingByTab: Record<string, boolean>;
  thumbnailStatusByTab: Record<string, ThumbnailStatus>;
  thumbnailDataByTab: Record<string, string>;
  canGoBackByTab: Record<string, boolean>;
  canGoForwardByTab: Record<string, boolean>;
  translatedByTab: Record<string, boolean>;
  audibleByTab: Record<string, boolean>;
  errorByTab: Record<string, string | undefined>;
  zoomByTab: Record<string, number>;
  themeColorByTab: Record<string, string>;
  bookmarks: BookmarkDto[];
  historyItems: HistoryDto[];
  boosts: SiteBoostDto[];
  autocompleteItems: AutocompleteItemDto[];
  readerContent: ReaderContentDto | null;
  readerTabId: string | null;
  findResult: BrowserFindResultPayload | null;
  miniPreview: MiniPreviewState | null;
  alwaysOnTop: boolean;
  isInternalModalOpen: boolean;
  viewportBounds: BrowserSetViewportBoundsRequest | null;
  closedTabs: any[];
  isSplitResizing: boolean;
  tabSwitcherOpen: boolean;
  switcherViaCtrlTab: boolean;
  contextMenu: any;
  selectionPopup: any;
  dockExpanded: boolean;
  dockRevealed: boolean;
  addressDraft: string;
  suggestionIdx: number;
  findBarOpen: boolean;
  findQuery: string;
  isLoadingPage: boolean;
  pageFullscreen: boolean;

  hydrateTabs: (tabs: TabDto[], groups: TabGroupDto[], splitState?: SplitStateDto) => void;
  applyStateSnapshot: (snapshot: BrowserStateSnapshotPayload) => void;
  setTabs: (updater: TabDto[] | ((prev: any[]) => any[])) => void;
  setGroups: (updater: TabGroupDto[] | ((prev: any[]) => any[])) => void;
  setActiveTabId: (tabId: string | null) => void;
  setSplitState: (splitState: SplitStateDto) => void;
  setClosedTabs: (updater: any[] | ((prev: any[]) => any[])) => void;
  setIsSplitResizing: (resizing: boolean) => void;
  setTabSwitcherOpen: (open: boolean | ((prev: boolean) => boolean)) => void;
  setSwitcherViaCtrlTab: (via: boolean) => void;
  setContextMenu: (menu: any) => void;
  setSelectionPopup: (popup: any) => void;
  setDockExpanded: (expanded: boolean) => void;
  setDockRevealed: (revealed: boolean) => void;
  setAddressDraft: (draft: string) => void;
  setSuggestionIdx: (idx: number | ((prev: number) => number)) => void;
  setFindBarOpen: (open: boolean | ((prev: boolean) => boolean)) => void;
  setFindQuery: (query: string) => void;
  setIsLoadingPage: (loading: boolean) => void;
  setPageFullscreen: (fullscreen: boolean) => void;
  applyTabStateChanged: (payload: BrowserTabStateChangedPayload) => void;
  applyNavigationUpdated: (payload: BrowserNavigationUpdatedPayload) => void;
  applyThumbnailUpdated: (payload: ThumbnailUpdatedPayload) => void;
  setBookmarks: (items: BookmarkDto[]) => void;
  setHistoryItems: (items: HistoryDto[]) => void;
  setBoosts: (items: SiteBoostDto[]) => void;
  setAutocompleteItems: (items: AutocompleteItemDto[]) => void;
  setReaderPending: (tabId: string) => void;
  setReaderView: (tabId: string | null, content: ReaderContentDto | null) => void;
  setFindResult: (result: BrowserFindResultPayload | null) => void;
  setMiniPreview: (preview: MiniPreviewState | null) => void;
  setAlwaysOnTop: (pinned: boolean) => void;
  setZoomForTab: (tabId: string, zoomFactor: number) => void;
  setThemeColorForTab: (tabId: string, themeColor: string) => void;
  setInternalModalOpen: (open: boolean) => void;
  setViewportBounds: (bounds: BrowserSetViewportBoundsRequest) => void;
  reset: () => void;
}

const DEFAULT_SPLIT_STATE: SplitStateDto = {
  enabled: false,
  focusedPane: 'left',
  splitRatio: 0.5,
};

/** 닫힌 탭 ID의 고아 키를 제거한다. 제거할 키가 없으면 기존 참조를 그대로 반환해 불필요한 리렌더링을 막는다. */
function pruneTabRecord<T>(record: Record<string, T>, validIds: Set<string>): Record<string, T> {
  const keys = Object.keys(record);
  if (keys.length === 0) return record;
  let removed = false;
  for (const key of keys) {
    if (!validIds.has(key)) {
      removed = true;
      break;
    }
  }
  if (!removed) return record;
  const next: Record<string, T> = {};
  for (const key of keys) {
    if (validIds.has(key)) {
      next[key] = record[key];
    }
  }
  return next;
}

export const useBrowserStore = create<BrowserState>((set) => ({
  tabs: [],
  groups: [],
  activeTabId: null,
  splitState: DEFAULT_SPLIT_STATE,
  loadingByTab: {},
  thumbnailStatusByTab: {},
  thumbnailDataByTab: {},
  canGoBackByTab: {},
  canGoForwardByTab: {},
  translatedByTab: {},
  audibleByTab: {},
  errorByTab: {},
  zoomByTab: {},
  themeColorByTab: {},
  bookmarks: [],
  historyItems: [],
  boosts: [],
  autocompleteItems: [],
  readerContent: null,
  readerTabId: null,
  findResult: null,
  miniPreview: null,
  alwaysOnTop: false,
  isInternalModalOpen: false,
  viewportBounds: null,
  closedTabs: [],
  isSplitResizing: false,
  tabSwitcherOpen: false,
  switcherViaCtrlTab: false,
  contextMenu: null,
  selectionPopup: null,
  dockExpanded: false,
  dockRevealed: true,
  addressDraft: '',
  suggestionIdx: -1,
  findBarOpen: false,
  findQuery: '',
  isLoadingPage: false,
  pageFullscreen: false,

  hydrateTabs: (tabs, groups, splitState) =>
    set((state) => {
      const active = tabs.find((t) => t.isActive) ?? tabs[0];
      return {
        tabs,
        groups,
        activeTabId: active ? active.id : null,
        splitState: splitState ?? state.splitState,
      };
    }),

  applyStateSnapshot: (snapshot) =>
    set((state) => {
      const validIds = new Set(snapshot.tabs.map((t) => t.id));
      return {
        tabs: snapshot.tabs,
        groups: snapshot.groups,
        activeTabId:
          snapshot.activeTabId ??
          (snapshot.tabs.find((t) => t.isActive) ?? snapshot.tabs[0])?.id ??
          null,
        splitState: snapshot.splitState,
        readerTabId: snapshot.readerTabId,
        readerContent: snapshot.readerTabId ? state.readerContent : null,
        miniPreview: snapshot.preview
          ? { previewId: snapshot.preview.previewId, url: snapshot.preview.url }
          : null,
        canGoBackByTab: Object.fromEntries(
          snapshot.tabs.map((t) => [
            t.id,
            Boolean(snapshot.canGoBackByTab[t.id] || snapshot.parentTabIdByTab?.[t.id]),
          ]),
        ),
        canGoForwardByTab: pruneTabRecord(snapshot.canGoForwardByTab, validIds),
        loadingByTab: pruneTabRecord(state.loadingByTab, validIds),
        thumbnailStatusByTab: pruneTabRecord(state.thumbnailStatusByTab, validIds),
        thumbnailDataByTab: pruneTabRecord(state.thumbnailDataByTab, validIds),
        translatedByTab: pruneTabRecord(state.translatedByTab, validIds),
        audibleByTab: pruneTabRecord(state.audibleByTab, validIds),
        errorByTab: pruneTabRecord(state.errorByTab, validIds),
        zoomByTab: pruneTabRecord(state.zoomByTab, validIds),
        themeColorByTab: pruneTabRecord(state.themeColorByTab, validIds),
      };
    }),

  setTabs: (updater) =>
    set((state) => {
      const nextTabs = typeof updater === 'function' ? updater(state.tabs) : updater;
      const validIds = new Set(nextTabs.map((t) => t.id));
      return {
        tabs: nextTabs,
        loadingByTab: pruneTabRecord(state.loadingByTab, validIds),
        thumbnailStatusByTab: pruneTabRecord(state.thumbnailStatusByTab, validIds),
        thumbnailDataByTab: pruneTabRecord(state.thumbnailDataByTab, validIds),
        canGoBackByTab: pruneTabRecord(state.canGoBackByTab, validIds),
        canGoForwardByTab: pruneTabRecord(state.canGoForwardByTab, validIds),
        translatedByTab: pruneTabRecord(state.translatedByTab, validIds),
        audibleByTab: pruneTabRecord(state.audibleByTab, validIds),
        errorByTab: pruneTabRecord(state.errorByTab, validIds),
        zoomByTab: pruneTabRecord(state.zoomByTab, validIds),
        themeColorByTab: pruneTabRecord(state.themeColorByTab, validIds),
      };
    }),

  setGroups: (updater) =>
    set((state) => ({
      groups: typeof updater === 'function' ? updater(state.groups) : updater,
    })),

  setActiveTabId: (activeTabId) =>
    set((state) => ({
      activeTabId,
      tabs: state.tabs.map((tab) => ({
        ...tab,
        isActive: tab.id === activeTabId,
        isSleeping: tab.id === activeTabId ? false : tab.isSleeping,
      })),
    })),

  setSplitState: (splitState) => set({ splitState }),

  applyTabStateChanged: (payload) =>
    set((state) => ({
      activeTabId: payload.isActive ? payload.tabId : state.activeTabId,
      tabs: state.tabs.map((tab) =>
        tab.id === payload.tabId
          ? {
              ...tab,
              isActive: payload.isActive,
              isSleeping: payload.isSleeping,
              isPinned: payload.isPinned,
              isMuted: payload.isMuted,
            }
          : payload.isActive
            ? { ...tab, isActive: false }
            : tab,
      ),
      audibleByTab: {
        ...state.audibleByTab,
        [payload.tabId]: payload.isAudible,
      },
      splitState: payload.focusedPane
        ? { ...state.splitState, focusedPane: payload.focusedPane }
        : state.splitState,
    })),

  applyNavigationUpdated: (payload) =>
    set((state) => ({
      tabs: state.tabs.map((tab) =>
        tab.id === payload.tabId
          ? {
              ...tab,
              url: payload.url || tab.url,
              title: payload.title || tab.title,
            }
          : tab,
      ),
      loadingByTab: { ...state.loadingByTab, [payload.tabId]: payload.isLoading },
      canGoBackByTab: { ...state.canGoBackByTab, [payload.tabId]: payload.canGoBack },
      canGoForwardByTab: { ...state.canGoForwardByTab, [payload.tabId]: payload.canGoForward },
      translatedByTab:
        typeof payload.isTranslated === 'boolean'
          ? { ...state.translatedByTab, [payload.tabId]: payload.isTranslated }
          : state.translatedByTab,
      errorByTab: {
        ...state.errorByTab,
        [payload.tabId]: payload.errorMessage || undefined,
      },
    })),

  applyThumbnailUpdated: (payload) =>
    set((state) => ({
      thumbnailStatusByTab: {
        ...state.thumbnailStatusByTab,
        [payload.tabId]: payload.status,
      },
      thumbnailDataByTab:
        payload.status === 'ready' && payload.dataUrl
          ? { ...state.thumbnailDataByTab, [payload.tabId]: payload.dataUrl }
          : state.thumbnailDataByTab,
    })),

  setBookmarks: (bookmarks) => set({ bookmarks }),
  setHistoryItems: (historyItems) => set({ historyItems }),
  setBoosts: (boosts) => set({ boosts }),
  setAutocompleteItems: (autocompleteItems) => set({ autocompleteItems }),
  setReaderPending: (readerTabId) => set({ readerTabId, readerContent: null }),
  setReaderView: (readerTabId, readerContent) => set({ readerTabId, readerContent }),
  setFindResult: (findResult) => set({ findResult }),
  setMiniPreview: (miniPreview) => set({ miniPreview }),
  setAlwaysOnTop: (alwaysOnTop) => set({ alwaysOnTop }),
  setThemeColorForTab: (tabId, themeColor) =>
    set((state) => ({
      themeColorByTab: { ...state.themeColorByTab, [tabId]: themeColor },
    })),
  setZoomForTab: (tabId, zoomFactor) =>
    set((state) => ({
      zoomByTab: { ...state.zoomByTab, [tabId]: zoomFactor },
    })),
  setInternalModalOpen: (isInternalModalOpen) => set({ isInternalModalOpen }),
  setViewportBounds: (viewportBounds) => set({ viewportBounds }),
  setClosedTabs: (updater) =>
    set((state) => ({
      closedTabs: typeof updater === 'function' ? updater(state.closedTabs) : updater,
    })),
  setIsSplitResizing: (isSplitResizing) => set({ isSplitResizing }),
  setTabSwitcherOpen: (updater) =>
    set((state) => ({
      tabSwitcherOpen: typeof updater === 'function' ? updater(state.tabSwitcherOpen) : updater,
    })),
  setSwitcherViaCtrlTab: (switcherViaCtrlTab) => set({ switcherViaCtrlTab }),
  setContextMenu: (contextMenu) => set({ contextMenu }),
  setSelectionPopup: (selectionPopup) => set({ selectionPopup }),
  setDockExpanded: (dockExpanded) => set({ dockExpanded }),
  setDockRevealed: (dockRevealed) => set({ dockRevealed }),
  setAddressDraft: (addressDraft) => set({ addressDraft }),
  setSuggestionIdx: (updater) =>
    set((state) => ({
      suggestionIdx: typeof updater === 'function' ? updater(state.suggestionIdx) : updater,
    })),
  setFindBarOpen: (updater) =>
    set((state) => ({
      findBarOpen: typeof updater === 'function' ? updater(state.findBarOpen) : updater,
    })),
  setFindQuery: (findQuery) => set({ findQuery }),
  setIsLoadingPage: (isLoadingPage) => set({ isLoadingPage }),
  setPageFullscreen: (pageFullscreen) => set({ pageFullscreen }),
  reset: () =>
    set({
      tabs: [],
      groups: [],
      activeTabId: null,
      splitState: DEFAULT_SPLIT_STATE,
      loadingByTab: {},
      thumbnailStatusByTab: {},
      thumbnailDataByTab: {},
      canGoBackByTab: {},
      canGoForwardByTab: {},
      translatedByTab: {},
      audibleByTab: {},
      errorByTab: {},
      zoomByTab: {},
      bookmarks: [],
      historyItems: [],
      boosts: [],
      autocompleteItems: [],
      readerContent: null,
      readerTabId: null,
      findResult: null,
      miniPreview: null,
      alwaysOnTop: false,
      isInternalModalOpen: false,
      viewportBounds: null,
      closedTabs: [],
      isSplitResizing: false,
      tabSwitcherOpen: false,
      switcherViaCtrlTab: false,
      contextMenu: null,
      selectionPopup: null,
      dockExpanded: false,
      dockRevealed: true,
      addressDraft: '',
      suggestionIdx: -1,
      findBarOpen: false,
      findQuery: '',
      isLoadingPage: false,
      pageFullscreen: false,
    }),
}));
