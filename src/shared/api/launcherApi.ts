import { invokeCommand, type InvokeOptions } from './tauriClient';
import type {
  AppSettingsDto,
  BookmarkDto,
  BrowserImportRequest,
  BrowserImportResult,
  BrowserSuccessResponse,
  CursorPageResponse,
  DownloadDto,
  HistoryDto,
  ImportSourceDto,
  SplitStateDto,
  TabDto,
  TabGroupDto,
} from '../types/ipc';

export interface LauncherTabsResponse {
  tabs: TabDto[];
  groups: TabGroupDto[];
  splitState: SplitStateDto;
  readerTabId?: string | null;
}

export interface PageProtectionStatusDto {
  isSensitive: boolean;
  isBlockedDomain: boolean;
  reason?: string | null;
  hasTemporaryOverride: boolean;
}

/**
 * `ai_overlay` 런처(일반 모드)가 다른 feature(`browser`, `settings`)를 직접 import하지 않고
 * 공용 Tauri IPC를 호출할 수 있도록 제공하는 어댑터.
 */
export const launcherApi = {
  getTabs(options?: InvokeOptions<LauncherTabsResponse>) {
    return invokeCommand<LauncherTabsResponse>('browser_get_tabs', undefined, options);
  },

  activateTab(tabId: string, options?: InvokeOptions<{ tab: TabDto }>) {
    return invokeCommand<{ tab: TabDto }>('browser_activate_tab', { tabId }, options);
  },

  createTab(
    params: { url?: string; activate?: boolean },
    options?: InvokeOptions<{ tab: TabDto }>,
  ) {
    return invokeCommand<{ tab: TabDto }>(
      'browser_create_tab',
      { url: params.url, activate: params.activate ?? true },
      options,
    );
  },

  navigate(tabId: string, input: string, options?: InvokeOptions<{ url: string }>) {
    return invokeCommand<{ url: string }>('browser_navigate', { tabId, input }, options);
  },

  listHistory(
    limit = 20,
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

  listBookmarks(
    limit = 30,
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
    options?: InvokeOptions<{ isBookmarked: boolean; bookmark?: BookmarkDto }>,
  ) {
    return invokeCommand<{ isBookmarked: boolean; bookmark?: BookmarkDto }>(
      'browser_toggle_bookmark',
      { url, title },
      options,
    );
  },

  setReaderOpen(tabId: string | null, options?: InvokeOptions<{ readerTabId: string | null }>) {
    return invokeCommand<{ readerTabId: string | null }>(
      'browser_set_reader_open',
      { tabId },
      options,
    );
  },

  printPage(tabId: string, options?: InvokeOptions<BrowserSuccessResponse>) {
    return invokeCommand<BrowserSuccessResponse>('browser_print_page', { tabId }, options);
  },

  savePage(tabId: string, options?: InvokeOptions<{ download: DownloadDto }>) {
    return invokeCommand<{ download: DownloadDto }>(
      'browser_save_page',
      { tabId, saveType: 'page' },
      options,
    );
  },

  openExternal(url: string, options?: InvokeOptions<BrowserSuccessResponse>) {
    return invokeCommand<BrowserSuccessResponse>('browser_open_external', { url }, options);
  },

  startRegionCapture(tabId?: string, options?: InvokeOptions<boolean>) {
    return invokeCommand<boolean>('browser_start_region_capture', { tabId }, options);
  },

  clearCapturedRegionHighlight(tabId?: string, options?: InvokeOptions<boolean>) {
    return invokeCommand<boolean>('browser_clear_captured_region_highlight', { tabId }, options);
  },

  getSettings(options?: InvokeOptions<{ settings: AppSettingsDto }>) {
    return invokeCommand<{ settings: AppSettingsDto }>('settings_get_all', undefined, options);
  },

  updateSettings(
    patch: Partial<AppSettingsDto>,
    options?: InvokeOptions<{ settings: AppSettingsDto }>,
  ) {
    return invokeCommand<{ settings: AppSettingsDto }>('settings_update', { patch }, options);
  },

  checkPageProtection(
    tabId: string,
    url: string,
    options?: InvokeOptions<PageProtectionStatusDto>,
  ) {
    return invokeCommand<PageProtectionStatusDto>(
      'security_check_page_protection',
      { tabId, url },
      options,
    );
  },

  detectImportSources(options?: InvokeOptions<ImportSourceDto[]>) {
    return invokeCommand<ImportSourceDto[]>(
      'browser_detect_import_sources',
      undefined,
      options,
    );
  },

  importBrowserData(
    input: BrowserImportRequest,
    options?: InvokeOptions<BrowserImportResult>,
  ) {
    return invokeCommand<BrowserImportResult>(
      'browser_import_data',
      { input },
      options,
    );
  },
};
