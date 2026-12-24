import { create } from 'zustand';
import type {
  AutocompleteItemDto,
  BookmarkDto,
  BrowserFindResultPayload,
  BrowserNavigationUpdatedPayload,
  BrowserSetViewportBoundsRequest,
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

  hydrateTabs: (tabs: TabDto[], groups: TabGroupDto[], splitState?: SplitStateDto) => void;
  setActiveTabId: (tabId: string | null) => void;
  setSplitState: (splitState: SplitStateDto) => void;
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
    }),
}));
