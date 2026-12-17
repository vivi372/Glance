import { invokeCommand, type InvokeOptions } from '../../../shared/api/tauriClient';
import type {
  BrowserSuccessResponse,
  CursorPageResponse,
  DownloadDto,
} from '../../../shared/types/ipc';

/**
 * `downloads` 피처용 Tauri IPC 호출 래퍼.
 */
export const downloadsApi = {
  listDownloads(
    limit = 30,
    cursor?: string,
    options?: InvokeOptions<CursorPageResponse<DownloadDto>>,
  ) {
    return invokeCommand<CursorPageResponse<DownloadDto>>(
      'browser_list_downloads',
      { limit, cursor },
      options,
    );
  },

  cancelDownload(downloadId: string, options?: InvokeOptions<BrowserSuccessResponse>) {
    return invokeCommand<BrowserSuccessResponse>(
      'browser_cancel_download',
      { downloadId },
      options,
    );
  },

  openDownloadFile(downloadId: string, options?: InvokeOptions<BrowserSuccessResponse>) {
    return invokeCommand<BrowserSuccessResponse>(
      'browser_open_download_file',
      { downloadId },
      options,
    );
  },

  openDownloadFolder(downloadId: string, options?: InvokeOptions<BrowserSuccessResponse>) {
    return invokeCommand<BrowserSuccessResponse>(
      'browser_open_download_folder',
      { downloadId },
      options,
    );
  },

  clearDownloadHistory(
    downloadId?: string,
    options?: InvokeOptions<BrowserSuccessResponse>,
  ) {
    return invokeCommand<BrowserSuccessResponse>(
      'browser_clear_download_history',
      { downloadId },
      options,
    );
  },
};
