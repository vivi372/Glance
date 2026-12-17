use tauri::State;
use uuid::Uuid;

use super::{
    log_cmd_err, parse_positive_limit, ActivateTabResponse, AutocompleteResponse,
    BoostItemResponse, BoostsListResponse, BrowserSuccessResponse, ClearHistoryResponse,
    CursorListResponse, SavePageResponse, TabGroupItemResponse, TabGroupsResponse,
    ToggleBookmarkResponse,
};
use crate::domains::browser::repository::{BookmarkDto, DownloadDto, HistoryDto};
use crate::domains::context::service::ReaderContentDto;
use crate::shared::error::{AppError, AppResult};
use crate::shared::logger::log_info;
use crate::AppState;

#[tauri::command]
pub async fn browser_list_tab_groups(
    state: State<'_, AppState>,
) -> AppResult<TabGroupsResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_list_tab_groups 호출");
    match state.browser.list_tab_groups().await {
        Ok(groups) => Ok(TabGroupsResponse { groups }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_list_tab_groups", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_upsert_tab_group(
    state: State<'_, AppState>,
    id: Option<String>,
    name: String,
    color: String,
    is_collapsed: Option<bool>,
) -> AppResult<TabGroupItemResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_upsert_tab_group 호출");
    match state
        .browser
        .upsert_tab_group(id.as_deref(), &name, &color, is_collapsed)
        .await
    {
        Ok(group) => Ok(TabGroupItemResponse { group }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_upsert_tab_group", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_delete_tab_group(
    state: State<'_, AppState>,
    group_id: String,
) -> AppResult<BrowserSuccessResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_delete_tab_group 호출");
    match state.browser.delete_tab_group(&group_id).await {
        Ok(success) => Ok(BrowserSuccessResponse { success }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_delete_tab_group", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_assign_tab_group(
    state: State<'_, AppState>,
    tab_id: String,
    group_id: Option<String>,
) -> AppResult<ActivateTabResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_assign_tab_group 호출");
    match state
        .browser
        .assign_tab_group(&tab_id, group_id.as_deref())
        .await
    {
        Ok(tab) => Ok(ActivateTabResponse { tab }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_assign_tab_group", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_get_autocomplete(
    state: State<'_, AppState>,
    query: String,
    limit: Option<i64>,
) -> AppResult<AutocompleteResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_get_autocomplete 호출");
    let parsed_limit = match limit {
        Some(v) if v <= 0 => {
            let err = AppError::browser_validation_failed("조회 개수는 1 이상이어야 합니다.");
            log_cmd_err(&trace_id, "browser_get_autocomplete", &err);
            return Err(err);
        }
        Some(v) => Some(v as usize),
        None => None,
    };
    match state.browser.get_autocomplete(&query, parsed_limit).await {
        Ok((inline_suggestion, items)) => Ok(AutocompleteResponse {
            inline_suggestion,
            items,
        }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_get_autocomplete", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_get_reader_content(
    state: State<'_, AppState>,
    tab_id: String,
) -> AppResult<ReaderContentDto> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_get_reader_content 호출");
    match state.browser.get_reader_content(&tab_id).await {
        Ok(dto) => Ok(dto),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_get_reader_content", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_list_boosts(state: State<'_, AppState>) -> AppResult<BoostsListResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_list_boosts 호출");
    match state.browser.list_boosts().await {
        Ok(items) => Ok(BoostsListResponse { items }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_list_boosts", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_upsert_boost(
    state: State<'_, AppState>,
    domain_pattern: String,
    custom_css: String,
    custom_js: String,
    is_enabled: bool,
) -> AppResult<BoostItemResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_upsert_boost 호출");
    match state
        .browser
        .upsert_boost(&domain_pattern, &custom_css, &custom_js, is_enabled)
        .await
    {
        Ok(item) => Ok(BoostItemResponse { item }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_upsert_boost", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_delete_boost(
    state: State<'_, AppState>,
    id: String,
) -> AppResult<BrowserSuccessResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_delete_boost 호출");
    match state.browser.delete_boost(&id).await {
        Ok(success) => Ok(BrowserSuccessResponse { success }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_delete_boost", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_find_in_page(
    state: State<'_, AppState>,
    tab_id: String,
    query: String,
    forward: Option<bool>,
) -> AppResult<BrowserSuccessResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_find_in_page 호출");
    match state.browser.find_in_page(&tab_id, &query, forward).await {
        Ok(success) => Ok(BrowserSuccessResponse { success }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_find_in_page", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_print_page(
    state: State<'_, AppState>,
    tab_id: String,
) -> AppResult<BrowserSuccessResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_print_page 호출");
    match state.browser.print_page(&tab_id).await {
        Ok(success) => Ok(BrowserSuccessResponse { success }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_print_page", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_save_page(
    state: State<'_, AppState>,
    tab_id: String,
    target_url: Option<String>,
    save_type: String,
) -> AppResult<SavePageResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_save_page 호출");
    match state
        .browser
        .save_page(&tab_id, target_url.as_deref(), &save_type)
        .await
    {
        Ok(download) => Ok(SavePageResponse { download }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_save_page", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_open_external(
    state: State<'_, AppState>,
    url: String,
) -> AppResult<BrowserSuccessResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_open_external 호출");
    match state.browser.open_external(&url).await {
        Ok(success) => Ok(BrowserSuccessResponse { success }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_open_external", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_clear_browsing_data(
    state: State<'_, AppState>,
    clear_cookies: bool,
    clear_cache: bool,
    clear_history: bool,
) -> AppResult<BrowserSuccessResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_clear_browsing_data 호출");
    match state
        .browser
        .clear_browsing_data(clear_cookies, clear_cache, clear_history)
        .await
    {
        Ok(success) => Ok(BrowserSuccessResponse { success }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_clear_browsing_data", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_list_bookmarks(
    state: State<'_, AppState>,
    cursor: Option<String>,
    limit: i64,
) -> AppResult<CursorListResponse<BookmarkDto>> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_list_bookmarks 호출");
    let parsed_limit = match parse_positive_limit(limit) {
        Ok(v) => v,
        Err(err) => {
            log_cmd_err(&trace_id, "browser_list_bookmarks", &err);
            return Err(err);
        }
    };
    match state
        .browser
        .list_bookmarks(cursor.as_deref(), parsed_limit)
        .await
    {
        Ok(page) => Ok(CursorListResponse {
            items: page.items,
            has_more: page.has_more,
            next_cursor: page.next_cursor,
        }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_list_bookmarks", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_toggle_bookmark(
    state: State<'_, AppState>,
    url: String,
    title: String,
) -> AppResult<ToggleBookmarkResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_toggle_bookmark 호출");
    match state.browser.toggle_bookmark(&url, &title).await {
        Ok((is_bookmarked, bookmark)) => Ok(ToggleBookmarkResponse {
            is_bookmarked,
            bookmark,
        }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_toggle_bookmark", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_list_history(
    state: State<'_, AppState>,
    query: Option<String>,
    cursor: Option<String>,
    limit: i64,
) -> AppResult<CursorListResponse<HistoryDto>> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_list_history 호출");
    let parsed_limit = match parse_positive_limit(limit) {
        Ok(v) => v,
        Err(err) => {
            log_cmd_err(&trace_id, "browser_list_history", &err);
            return Err(err);
        }
    };
    match state
        .browser
        .list_history(query.as_deref(), cursor.as_deref(), parsed_limit)
        .await
    {
        Ok(page) => Ok(CursorListResponse {
            items: page.items,
            has_more: page.has_more,
            next_cursor: page.next_cursor,
        }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_list_history", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_clear_history(
    state: State<'_, AppState>,
    before_iso: Option<String>,
) -> AppResult<ClearHistoryResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_clear_history 호출");
    match state.browser.clear_history(before_iso.as_deref()).await {
        Ok(deleted_count) => Ok(ClearHistoryResponse { deleted_count }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_clear_history", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_list_downloads(
    state: State<'_, AppState>,
    cursor: Option<String>,
    limit: i64,
) -> AppResult<CursorListResponse<DownloadDto>> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_list_downloads 호출");
    let parsed_limit = match parse_positive_limit(limit) {
        Ok(v) => v,
        Err(err) => {
            log_cmd_err(&trace_id, "browser_list_downloads", &err);
            return Err(err);
        }
    };
    match state
        .browser
        .list_downloads(cursor.as_deref(), parsed_limit)
        .await
    {
        Ok(page) => Ok(CursorListResponse {
            items: page.items,
            has_more: page.has_more,
            next_cursor: page.next_cursor,
        }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_list_downloads", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_cancel_download(
    state: State<'_, AppState>,
    download_id: String,
) -> AppResult<BrowserSuccessResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_cancel_download 호출");
    match state.browser.cancel_download(&download_id).await {
        Ok(success) => Ok(BrowserSuccessResponse { success }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_cancel_download", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_open_download_file(
    state: State<'_, AppState>,
    download_id: String,
) -> AppResult<BrowserSuccessResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_open_download_file 호출");
    match state.browser.open_download_file(&download_id).await {
        Ok(success) => Ok(BrowserSuccessResponse { success }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_open_download_file", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_open_download_folder(
    state: State<'_, AppState>,
    download_id: String,
) -> AppResult<BrowserSuccessResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_open_download_folder 호출");
    match state.browser.open_download_folder(&download_id).await {
        Ok(success) => Ok(BrowserSuccessResponse { success }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_open_download_folder", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_clear_download_history(
    state: State<'_, AppState>,
    download_id: Option<String>,
) -> AppResult<BrowserSuccessResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_clear_download_history 호출");
    match state
        .browser
        .clear_download_history(download_id.as_deref())
        .await
    {
        Ok(success) => Ok(BrowserSuccessResponse { success }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_clear_download_history", &err);
            Err(err)
        }
    }
}

