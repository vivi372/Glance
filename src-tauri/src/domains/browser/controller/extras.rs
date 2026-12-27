use std::time::Instant;
use tauri::State;
use uuid::Uuid;

use super::{
    parse_positive_limit, ActivateTabResponse, AutocompleteResponse,
    BoostItemResponse, BoostsListResponse, BrowserSuccessResponse, ClearHistoryResponse,
    CursorListResponse, SavePageResponse, TabGroupItemResponse, TabGroupsResponse,
    ToggleBookmarkResponse,
};
use crate::domains::browser::repository::{BookmarkDto, DownloadDto, HistoryDto};
use crate::domains::context::service::ReaderContentDto;
use crate::shared::error::{AppError, AppResult};
use crate::shared::logger::{log_ipc_err, log_ipc_ok};
use crate::AppState;

#[tauri::command]
pub async fn browser_list_tab_groups(
    state: State<'_, AppState>,
) -> AppResult<TabGroupsResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    match state.browser.list_tab_groups().await {
        Ok(groups) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_list_tab_groups", "{}", &format!("count={}", groups.len()), started.elapsed().as_millis());
            Ok(TabGroupsResponse { groups })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_list_tab_groups", "{}", &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("id={id:?},name={name},color={color},isCollapsed={is_collapsed:?}");
    match state
        .browser
        .upsert_tab_group(id.as_deref(), &name, &color, is_collapsed)
        .await
    {
        Ok(group) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_upsert_tab_group", &params, &format!("id={}", group.id), started.elapsed().as_millis());
            Ok(TabGroupItemResponse { group })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_upsert_tab_group", &params, &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("groupId={group_id}");
    match state.browser.delete_tab_group(&group_id).await {
        Ok(success) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_delete_tab_group", &params, &format!("success={success}"), started.elapsed().as_millis());
            Ok(BrowserSuccessResponse { success })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_delete_tab_group", &params, &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("tabId={tab_id},groupId={group_id:?}");
    match state
        .browser
        .assign_tab_group(&tab_id, group_id.as_deref())
        .await
    {
        Ok(tab) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_assign_tab_group", &params, &format!("tabId={},groupId={:?}", tab.id, tab.group_id), started.elapsed().as_millis());
            Ok(ActivateTabResponse { tab })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_assign_tab_group", &params, &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("query={query},limit={limit:?}");
    let parsed_limit = match limit {
        Some(v) if v <= 0 => {
            let err = AppError::browser_validation_failed("조회 개수는 1 이상이어야 합니다.");
            log_ipc_err(&trace_id, "browser::controller", "browser_get_autocomplete", &params, &err, started.elapsed().as_millis());
            return Err(err);
        }
        Some(v) => Some(v as usize),
        None => None,
    };
    match state.browser.get_autocomplete(&query, parsed_limit).await {
        Ok((inline_suggestion, items)) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_get_autocomplete", &params, &format!("count={}", items.len()), started.elapsed().as_millis());
            Ok(AutocompleteResponse {
                inline_suggestion,
                items,
            })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_get_autocomplete", &params, &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("tabId={tab_id}");
    match state.browser.get_reader_content(&tab_id).await {
        Ok(dto) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_get_reader_content", &params, &format!("htmlLen={}", dto.content_html.len()), started.elapsed().as_millis());
            Ok(dto)
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_get_reader_content", &params, &err, started.elapsed().as_millis());
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_list_boosts(state: State<'_, AppState>) -> AppResult<BoostsListResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    match state.browser.list_boosts().await {
        Ok(items) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_list_boosts", "{}", &format!("count={}", items.len()), started.elapsed().as_millis());
            Ok(BoostsListResponse { items })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_list_boosts", "{}", &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("domainPattern={domain_pattern},isEnabled={is_enabled},cssLen={},jsLen={}", custom_css.len(), custom_js.len());
    match state
        .browser
        .upsert_boost(&domain_pattern, &custom_css, &custom_js, is_enabled)
        .await
    {
        Ok(item) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_upsert_boost", &params, &format!("id={}", item.id), started.elapsed().as_millis());
            Ok(BoostItemResponse { item })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_upsert_boost", &params, &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("id={id}");
    match state.browser.delete_boost(&id).await {
        Ok(success) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_delete_boost", &params, &format!("success={success}"), started.elapsed().as_millis());
            Ok(BrowserSuccessResponse { success })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_delete_boost", &params, &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("tabId={tab_id},query={query},forward={forward:?}");
    match state.browser.find_in_page(&tab_id, &query, forward).await {
        Ok(success) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_find_in_page", &params, &format!("success={success}"), started.elapsed().as_millis());
            Ok(BrowserSuccessResponse { success })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_find_in_page", &params, &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("tabId={tab_id}");
    match state.browser.print_page(&tab_id).await {
        Ok(success) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_print_page", &params, &format!("success={success}"), started.elapsed().as_millis());
            Ok(BrowserSuccessResponse { success })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_print_page", &params, &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("tabId={tab_id},targetUrl={target_url:?},saveType={save_type}");
    match state
        .browser
        .save_page(&tab_id, target_url.as_deref(), &save_type)
        .await
    {
        Ok(download) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_save_page", &params, &format!("downloadId={}", download.id), started.elapsed().as_millis());
            Ok(SavePageResponse { download })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_save_page", &params, &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("url={url}");
    match state.browser.open_external(&url).await {
        Ok(success) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_open_external", &params, &format!("success={success}"), started.elapsed().as_millis());
            Ok(BrowserSuccessResponse { success })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_open_external", &params, &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("cookies={clear_cookies},cache={clear_cache},history={clear_history}");
    match state
        .browser
        .clear_browsing_data(clear_cookies, clear_cache, clear_history)
        .await
    {
        Ok(success) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_clear_browsing_data", &params, &format!("success={success}"), started.elapsed().as_millis());
            Ok(BrowserSuccessResponse { success })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_clear_browsing_data", &params, &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("cursor={cursor:?},limit={limit}");
    let parsed_limit = match parse_positive_limit(limit) {
        Ok(v) => v,
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_list_bookmarks", &params, &err, started.elapsed().as_millis());
            return Err(err);
        }
    };
    match state
        .browser
        .list_bookmarks(cursor.as_deref(), parsed_limit)
        .await
    {
        Ok(page) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_list_bookmarks", &params, &format!("count={},hasMore={}", page.items.len(), page.has_more), started.elapsed().as_millis());
            Ok(CursorListResponse {
                items: page.items,
                has_more: page.has_more,
                next_cursor: page.next_cursor,
            })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_list_bookmarks", &params, &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("url={url},title={title}");
    match state.browser.toggle_bookmark(&url, &title).await {
        Ok((is_bookmarked, bookmark)) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_toggle_bookmark", &params, &format!("isBookmarked={is_bookmarked}"), started.elapsed().as_millis());
            Ok(ToggleBookmarkResponse {
                is_bookmarked,
                bookmark,
            })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_toggle_bookmark", &params, &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("query={query:?},cursor={cursor:?},limit={limit}");
    let parsed_limit = match parse_positive_limit(limit) {
        Ok(v) => v,
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_list_history", &params, &err, started.elapsed().as_millis());
            return Err(err);
        }
    };
    match state
        .browser
        .list_history(query.as_deref(), cursor.as_deref(), parsed_limit)
        .await
    {
        Ok(page) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_list_history", &params, &format!("count={},hasMore={}", page.items.len(), page.has_more), started.elapsed().as_millis());
            Ok(CursorListResponse {
                items: page.items,
                has_more: page.has_more,
                next_cursor: page.next_cursor,
            })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_list_history", &params, &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("beforeIso={before_iso:?}");
    match state.browser.clear_history(before_iso.as_deref()).await {
        Ok(deleted_count) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_clear_history", &params, &format!("deleted={deleted_count}"), started.elapsed().as_millis());
            Ok(ClearHistoryResponse { deleted_count })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_clear_history", &params, &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("cursor={cursor:?},limit={limit}");
    let parsed_limit = match parse_positive_limit(limit) {
        Ok(v) => v,
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_list_downloads", &params, &err, started.elapsed().as_millis());
            return Err(err);
        }
    };
    match state
        .browser
        .list_downloads(cursor.as_deref(), parsed_limit)
        .await
    {
        Ok(page) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_list_downloads", &params, &format!("count={},hasMore={}", page.items.len(), page.has_more), started.elapsed().as_millis());
            Ok(CursorListResponse {
                items: page.items,
                has_more: page.has_more,
                next_cursor: page.next_cursor,
            })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_list_downloads", &params, &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("downloadId={download_id}");
    match state.browser.cancel_download(&download_id).await {
        Ok(success) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_cancel_download", &params, &format!("success={success}"), started.elapsed().as_millis());
            Ok(BrowserSuccessResponse { success })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_cancel_download", &params, &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("downloadId={download_id}");
    match state.browser.open_download_file(&download_id).await {
        Ok(success) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_open_download_file", &params, &format!("success={success}"), started.elapsed().as_millis());
            Ok(BrowserSuccessResponse { success })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_open_download_file", &params, &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("downloadId={download_id}");
    match state.browser.open_download_folder(&download_id).await {
        Ok(success) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_open_download_folder", &params, &format!("success={success}"), started.elapsed().as_millis());
            Ok(BrowserSuccessResponse { success })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_open_download_folder", &params, &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("downloadId={download_id:?}");
    match state
        .browser
        .clear_download_history(download_id.as_deref())
        .await
    {
        Ok(success) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_clear_download_history", &params, &format!("success={success}"), started.elapsed().as_millis());
            Ok(BrowserSuccessResponse { success })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_clear_download_history", &params, &err, started.elapsed().as_millis());
            Err(err)
        }
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TabThumbnailsResponse {
    pub thumbnails: std::collections::HashMap<String, String>,
}

#[tauri::command]
pub async fn browser_get_tab_thumbnails(
    state: State<'_, AppState>,
) -> AppResult<TabThumbnailsResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    match state.browser.get_tab_thumbnails().await {
        Ok(thumbnails) => {
            log_ipc_ok(
                &trace_id,
                "browser::controller",
                "browser_get_tab_thumbnails",
                "{}",
                &format!("count={}", thumbnails.len()),
                started.elapsed().as_millis(),
            );
            Ok(TabThumbnailsResponse { thumbnails })
        }
        Err(err) => {
            log_ipc_err(
                &trace_id,
                "browser::controller",
                "browser_get_tab_thumbnails",
                "{}",
                &err,
                started.elapsed().as_millis(),
            );
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_sync_dock_window(
    state: State<'_, AppState>,
    width: f64,
    height: f64,
    visible: bool,
) -> AppResult<BrowserSuccessResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let params = format!("width={width},height={height},visible={visible}");
    match state.browser.sync_dock_window(width, height, visible).await {
        Ok(success) => {
            log_ipc_ok(
                &trace_id,
                "browser::controller",
                "browser_sync_dock_window",
                &params,
                &format!("success={success}"),
                started.elapsed().as_millis(),
            );
            Ok(BrowserSuccessResponse { success })
        }
        Err(err) => {
            log_ipc_err(
                &trace_id,
                "browser::controller",
                "browser_sync_dock_window",
                &params,
                &err,
                started.elapsed().as_millis(),
            );
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_detect_import_sources(
) -> AppResult<Vec<crate::domains::browser::importer::ImportSourceDto>> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let sources = crate::domains::browser::importer::detect_import_sources();
    log_ipc_ok(
        &trace_id,
        "browser::controller",
        "browser_detect_import_sources",
        "{}",
        &format!("count={}", sources.len()),
        started.elapsed().as_millis(),
    );
    Ok(sources)
}

#[tauri::command]
pub async fn browser_import_data(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    input: crate::domains::browser::importer::BrowserImportRequest,
) -> AppResult<crate::domains::browser::importer::BrowserImportResult> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let params = format!(
        "browserId={},profileDir={},bookmarks={},history={}",
        input.browser_id, input.profile_dir, input.import_bookmarks, input.import_history
    );
    match state.browser.import_browser_data(input).await {
        Ok(res) => {
            if res.bookmarks_imported > 0 {
                let _ = tauri::Emitter::emit(&app, "browser:bookmarks_changed", serde_json::json!({}));
            }
            log_ipc_ok(
                &trace_id,
                "browser::controller",
                "browser_import_data",
                &params,
                &format!(
                    "bm={}/{},hist={}/{}",
                    res.bookmarks_imported,
                    res.bookmarks_skipped,
                    res.history_imported,
                    res.history_skipped
                ),
                started.elapsed().as_millis(),
            );
            Ok(res)
        }
        Err(err) => {
            log_ipc_err(
                &trace_id,
                "browser::controller",
                "browser_import_data",
                &params,
                &err,
                started.elapsed().as_millis(),
            );
            Err(err)
        }
    }
}

