import { invokeCommand, type InvokeOptions } from '../../../shared/api/tauriClient';
import type {
  AutocompleteItemDto,
  BookmarkDto,
  BrowserActivateTabResponse,
  BrowserNavigateResponse,
  BrowserOpenPreviewResponse,
  BrowserPromotePreviewResponse,
  BrowserSetSplitViewRequest,
  BrowserSetSplitViewResponse,
  BrowserSetViewportBoundsRequest,
  BrowserSetZoomResponse,
  BrowserSuccessResponse,
  BrowserToggleAlwaysOnTopResponse,
  BrowserToggleTranslateResponse,
  CursorPageResponse,
  DownloadDto,
  HistoryActionType,
  HistoryDto,
  ReaderContentDto,
  RefineReaderRequest,
  RefineReaderResponse,
  SiteBoostDto,
  SplitStateDto,
  TabDto,
  TabGroupDto,
} from '../../../shared/types/ipc';

export interface BrowserGetTabsResponse {
  tabs: TabDto[];
  groups: TabGroupDto[];
  splitState: SplitStateDto;
}

export interface BrowserCreateTabRequest {
  url?: string;
  groupId?: string;
  activate?: boolean;
  openerTabId?: string;
  deferReveal?: boolean;
}

export interface BrowserCloseTabResponse {
  nextActiveTabId: string | null;
}

export interface BrowserReopenClosedTabResponse {
  tab: TabDto | null;
}

export interface BrowserUpsertTabGroupRequest {
  id?: string;
  name: string;
  color: string;
  isCollapsed?: boolean;
  orderIndex?: number;
}

export interface BrowserGetAutocompleteResponse {
  inlineSuggestion?: string;
  items: AutocompleteItemDto[];
}

export interface BrowserUpsertBoostRequest {
  id?: string;
  domainPattern: string;
  customCss: string;
  customJs: string;
  isEnabled: boolean;
}

export interface BrowserToggleBookmarkResponse {
  isBookmarked: boolean;
  bookmark?: BookmarkDto;
}

export interface BrowserClearHistoryResponse {
  deletedCount: number;
}

/**
 * `browser` 도메인 Tauri IPC 호출 래퍼.
 * 모든 호출은 `invokeCommand`를 통해 `traceId` 로깅 및 `MODAL`/`TOAST` 자동 분기를 거친다.
 */
export const browserApi = {
  getTabs(options?: InvokeOptions<BrowserGetTabsResponse>) {
    return invokeCommand<BrowserGetTabsResponse>('browser_get_tabs', undefined, options);
  },

  createTab(req?: BrowserCreateTabRequest, options?: InvokeOptions<BrowserActivateTabResponse>) {
    return invokeCommand<BrowserActivateTabResponse>(
      'browser_create_tab',
      req ? { ...req } : {},
      options,
    );
  },

  activateTab(tabId: string, options?: InvokeOptions<BrowserActivateTabResponse>) {
    return invokeCommand<BrowserActivateTabResponse>('browser_activate_tab', { tabId }, options);
  },

  closeTab(tabId: string, options?: InvokeOptions<BrowserCloseTabResponse>) {
    return invokeCommand<BrowserCloseTabResponse>('browser_close_tab', { tabId }, options);
  },

  reopenClosedTab(options?: InvokeOptions<BrowserReopenClosedTabResponse>) {
    return invokeCommand<BrowserReopenClosedTabResponse>(
      'browser_reopen_closed_tab',
      undefined,
      options,
    );
  },

  togglePinTab(tabId: string, options?: InvokeOptions<BrowserActivateTabResponse>) {
    return invokeCommand<BrowserActivateTabResponse>('browser_toggle_pin_tab', { tabId }, options);
  },

  toggleMuteTab(tabId: string, options?: InvokeOptions<BrowserActivateTabResponse>) {
    return invokeCommand<BrowserActivateTabResponse>('browser_toggle_mute_tab', { tabId }, options);
  },

  navigate(tabId: string, input: string, options?: InvokeOptions<BrowserNavigateResponse>) {
    return invokeCommand<BrowserNavigateResponse>(
      'browser_navigate',
      { tabId, input },
      options,
    );
  },

  toggleTranslate(tabId: string, options?: InvokeOptions<BrowserToggleTranslateResponse>) {
    return invokeCommand<BrowserToggleTranslateResponse>(
      'browser_toggle_translate',
      { tabId },
      options,
    );
  },

  historyAction(
    tabId: string,
    action: HistoryActionType,
    options?: InvokeOptions<BrowserSuccessResponse>,
  ) {
    return invokeCommand<BrowserSuccessResponse>(
      'browser_history_action',
      { tabId, action },
      options,
    );
  },

  setZoom(
    tabId: string,
    zoomFactor: number,
    options?: InvokeOptions<BrowserSetZoomResponse>,
  ) {
    return invokeCommand<BrowserSetZoomResponse>(
      'browser_set_zoom',
      { tabId, zoomFactor },
      options,
    );
  },

  setSplitView(
    req: BrowserSetSplitViewRequest,
    options?: InvokeOptions<BrowserSetSplitViewResponse>,
  ) {
    return invokeCommand<BrowserSetSplitViewResponse>(
      'browser_set_split_view',
      {
        enabled: req.enabled,
        splitTabId: req.splitTabId,
        focusedPane: req.focusedPane,
        splitRatio: req.splitRatio,
      },
      options,
    );
  },

  setViewportBounds(
    bounds: BrowserSetViewportBoundsRequest,
    options?: InvokeOptions<BrowserSuccessResponse>,
  ) {
    return invokeCommand<BrowserSuccessResponse>(
      'browser_set_viewport_bounds',
      {
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
      },
      options,
    );
  },

  setModalOverlay(open: boolean, options?: InvokeOptions<BrowserSuccessResponse>) {
    return invokeCommand<BrowserSuccessResponse>('browser_set_modal_overlay', { open }, options);
  },

  setReaderOpen(tabId: string | null, options?: InvokeOptions<BrowserSuccessResponse>) {
    return invokeCommand<BrowserSuccessResponse>('browser_set_reader_open', { tabId }, options);
  },

  toggleAlwaysOnTop(pinned: boolean, options?: InvokeOptions<BrowserToggleAlwaysOnTopResponse>) {
    return invokeCommand<BrowserToggleAlwaysOnTopResponse>(
      'browser_toggle_always_on_top',
      { pinned },
      options,
    );
  },

  openPreview(url: string, options?: InvokeOptions<BrowserOpenPreviewResponse>) {
    return invokeCommand<BrowserOpenPreviewResponse>('browser_open_preview', { url }, options);
  },

  closePreview(options?: InvokeOptions<BrowserSuccessResponse>) {
    return invokeCommand<BrowserSuccessResponse>('browser_close_preview', undefined, options);
  },
  hidePreview(options?: InvokeOptions<BrowserSuccessResponse>) {
    return invokeCommand<BrowserSuccessResponse>('browser_hide_preview', undefined, options);
  },

  promotePreview(options?: InvokeOptions<BrowserPromotePreviewResponse>) {
    return invokeCommand<BrowserPromotePreviewResponse>(
      'browser_promote_preview',
      undefined,
      options,
    );
  },

  previewBack(options?: InvokeOptions<BrowserSuccessResponse>) {
    return invokeCommand<BrowserSuccessResponse>('browser_preview_back', undefined, options);
  },

  listTabGroups(options?: InvokeOptions<{ groups: TabGroupDto[] }>) {
    return invokeCommand<{ groups: TabGroupDto[] }>('browser_list_tab_groups', undefined, options);
  },

  upsertTabGroup(
    req: BrowserUpsertTabGroupRequest,
    options?: InvokeOptions<{ group: TabGroupDto }>,
  ) {
    return invokeCommand<{ group: TabGroupDto }>(
      'browser_upsert_tab_group',
      { ...req },
      options,
    );
  },

  deleteTabGroup(groupId: string, options?: InvokeOptions<BrowserSuccessResponse>) {
    return invokeCommand<BrowserSuccessResponse>(
      'browser_delete_tab_group',
      { groupId },
      options,
    );
  },

  assignTabGroup(
    tabId: string,
    groupId: string | null,
    options?: InvokeOptions<BrowserActivateTabResponse>,
  ) {
    return invokeCommand<BrowserActivateTabResponse>(
      'browser_assign_tab_group',
      { tabId, groupId },
      options,
    );
  },

  getAutocomplete(
    query: string,
    limit = 8,
    options?: InvokeOptions<BrowserGetAutocompleteResponse>,
  ) {
    return invokeCommand<BrowserGetAutocompleteResponse>(
      'browser_get_autocomplete',
      { query, limit },
      options,
    );
  },

  getReaderContent(tabId: string, options?: InvokeOptions<ReaderContentDto>) {
    return invokeCommand<ReaderContentDto>('browser_get_reader_content', { tabId }, options);
  },

  refineReaderContent(
    input: RefineReaderRequest,
    options?: InvokeOptions<RefineReaderResponse>,
  ) {
    return invokeCommand<RefineReaderResponse>('ai_refine_reader_content', { input }, options);
  },

  cancelReaderRefine(tabId: string, options?: InvokeOptions<boolean>) {
    return invokeCommand<boolean>('ai_cancel_reader_refine', { tabId }, options);
  },

  getTabThumbnails(options?: InvokeOptions<{ thumbnails: Record<string, string> }>) {
    return invokeCommand<{ thumbnails: Record<string, string> }>(
      'browser_get_tab_thumbnails',
      undefined,
      options,
    );
  },

  syncFxOverlay(
    visible: boolean,
    mode?: 'hidden' | 'loading_bar' | 'full',
    options?: InvokeOptions<boolean>,
  ) {
    return invokeCommand<boolean>('browser_sync_fx_overlay', { visible, mode }, options);
  },

  setSplitBarsVisible(visible: boolean, options?: InvokeOptions<boolean>) {
    return invokeCommand<boolean>('browser_set_split_bars_visible', { visible }, options);
  },

  listBoosts(options?: InvokeOptions<{ items: SiteBoostDto[] }>) {
    return invokeCommand<{ items: SiteBoostDto[] }>('browser_list_boosts', undefined, options);
  },

  upsertBoost(req: BrowserUpsertBoostRequest, options?: InvokeOptions<{ item: SiteBoostDto }>) {
    return invokeCommand<{ item: SiteBoostDto }>('browser_upsert_boost', { ...req }, options);
  },

  deleteBoost(id: string, options?: InvokeOptions<BrowserSuccessResponse>) {
    return invokeCommand<BrowserSuccessResponse>('browser_delete_boost', { id }, options);
  },

  findInPage(
    tabId: string,
    query: string,
    forward = true,
    options?: InvokeOptions<BrowserSuccessResponse>,
  ) {
    return invokeCommand<BrowserSuccessResponse>(
      'browser_find_in_page',
      { tabId, query, forward },
      options,
    );
  },

  printPage(tabId: string, options?: InvokeOptions<BrowserSuccessResponse>) {
    return invokeCommand<BrowserSuccessResponse>('browser_print_page', { tabId }, options);
  },

  savePage(
    tabId: string,
    saveType: 'page' | 'image' = 'page',
    targetUrl?: string,
    options?: InvokeOptions<{ download: DownloadDto }>,
  ) {
    return invokeCommand<{ download: DownloadDto }>(
      'browser_save_page',
      { tabId, saveType, targetUrl },
      options,
    );
  },

  openExternal(url: string, options?: InvokeOptions<BrowserSuccessResponse>) {
    return invokeCommand<BrowserSuccessResponse>('browser_open_external', { url }, options);
  },

  listBookmarks(
    limit = 50,
    cursor?: string,
    options?: InvokeOptions<CursorPageResponse<BookmarkDto>>,
  ) {
    return invokeCommand<CursorPageResponse<BookmarkDto>>(
      'browser_list_bookmarks',
      { limit, cursor },
      options,
    );
  },

  toggleBookmark(
    url: string,
    title: string,
    options?: InvokeOptions<BrowserToggleBookmarkResponse>,
  ) {
    return invokeCommand<BrowserToggleBookmarkResponse>(
      'browser_toggle_bookmark',
      { url, title },
      options,
    );
  },

  listHistory(
    limit = 30,
    cursor?: string,
    query?: string,
    options?: InvokeOptions<CursorPageResponse<HistoryDto>>,
  ) {
    return invokeCommand<CursorPageResponse<HistoryDto>>(
      'browser_list_history',
      { limit, cursor, query },
      options,
    );
  },

  clearHistory(beforeIso?: string, options?: InvokeOptions<BrowserClearHistoryResponse>) {
    return invokeCommand<BrowserClearHistoryResponse>(
      'browser_clear_history',
      { beforeIso },
      options,
    );
  },

  openAiPopup(
    url?: string,
    options?: InvokeOptions<import('../../../shared/types/ipc').AiPopupSessionDto>,
  ) {
    return invokeCommand<import('../../../shared/types/ipc').AiPopupSessionDto>(
      'browser_open_ai_popup',
      { url },
      options,
    );
  },

  closeAiPopup(options?: InvokeOptions<BrowserSuccessResponse>) {
    return invokeCommand<BrowserSuccessResponse>('browser_close_ai_popup', undefined, options);
  },

  promoteAiPopup(options?: InvokeOptions<BrowserActivateTabResponse>) {
    return invokeCommand<BrowserActivateTabResponse>(
      'browser_promote_ai_popup',
      undefined,
      options,
    );
  },

  getAiPopupState(
    options?: InvokeOptions<import('../../../shared/types/ipc').AiPopupSessionDto | null>,
  ) {
    return invokeCommand<import('../../../shared/types/ipc').AiPopupSessionDto | null>(
      'browser_get_ai_popup_state',
      undefined,
      options,
    );
  },

  revealCapturedFile(filePath: string, options?: InvokeOptions<boolean>) {
    return invokeCommand<boolean>('browser_reveal_captured_file', { filePath }, options);
  },
};
