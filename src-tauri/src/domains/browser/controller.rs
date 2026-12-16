use serde::Serialize;
use tauri::State;
use uuid::Uuid;

use crate::clients::webview::{HistoryAction, ViewportBounds};
use crate::domains::browser::repository::{
    AutocompleteItemDto, BookmarkDto, DownloadDto, HistoryDto, SiteBoostDto, TabDto, TabGroupDto,
};
use crate::domains::browser::service::{FocusedPane, SplitStateDto};
use crate::domains::context::service::ReaderContentDto;
use crate::shared::error::{AppError, AppResult};
use crate::shared::logger::{log_error, log_info};
use crate::AppState;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivateTabResponse {
    pub tab: TabDto,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NavigateResponse {
    pub resolved_url: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToggleTranslateResponse {
    pub resolved_url: String,
    pub is_translated: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SetSplitViewResponse {
    pub split_state: SplitStateDto,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenPreviewResponse {
    pub preview_id: String,
    pub url: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserSuccessResponse {
    pub success: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SetZoomResponse {
    pub zoom_factor: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AlwaysOnTopResponse {
    pub pinned: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GetTabsResponse {
    pub tabs: Vec<TabDto>,
    pub groups: Vec<TabGroupDto>,
    pub split_state: SplitStateDto,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloseTabResponse {
    pub next_active_tab_id: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OptionalTabResponse {
    pub tab: Option<TabDto>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TabGroupsResponse {
    pub groups: Vec<TabGroupDto>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TabGroupItemResponse {
    pub group: TabGroupDto,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AutocompleteResponse {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub inline_suggestion: Option<String>,
    pub items: Vec<AutocompleteItemDto>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BoostsListResponse {
    pub items: Vec<SiteBoostDto>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BoostItemResponse {
    pub item: SiteBoostDto,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavePageResponse {
    pub download: DownloadDto,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToggleBookmarkResponse {
    pub is_bookmarked: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bookmark: Option<BookmarkDto>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClearHistoryResponse {
    pub deleted_count: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CursorListResponse<T> {
    pub items: Vec<T>,
    pub has_more: bool,
    pub next_cursor: Option<String>,
}

fn log_cmd_err(trace_id: &str, cmd: &str, err: &AppError) {
    log_error(
        trace_id,
        "browser::controller",
        &format!("{cmd} 실패 [{}]: {}", err.code, err.message),
    );
}

#[tauri::command]
pub async fn browser_activate_tab(
    state: State<'_, AppState>,
    tab_id: String,
) -> AppResult<ActivateTabResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_activate_tab 호출");
    match state.browser.activate_tab(&tab_id).await {
        Ok(tab) => Ok(ActivateTabResponse { tab }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_activate_tab", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_navigate(
    state: State<'_, AppState>,
    tab_id: String,
    input: String,
) -> AppResult<NavigateResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_navigate 호출");
    match state.browser.navigate(&tab_id, &input).await {
        Ok(resolved_url) => Ok(NavigateResponse { resolved_url }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_navigate", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_toggle_translate(
    state: State<'_, AppState>,
    tab_id: String,
) -> AppResult<ToggleTranslateResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_toggle_translate 호출");
    match state.browser.toggle_translate(&tab_id).await {
        Ok((resolved_url, is_translated)) => Ok(ToggleTranslateResponse {
            resolved_url,
            is_translated,
        }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_toggle_translate", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_set_split_view(
    state: State<'_, AppState>,
    enabled: bool,
    split_tab_id: Option<String>,
    focused_pane: Option<FocusedPane>,
    split_ratio: Option<f64>,
) -> AppResult<SetSplitViewResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_set_split_view 호출");
    match state
        .browser
        .set_split_view(enabled, split_tab_id, focused_pane, split_ratio)
        .await
    {
        Ok(split_state) => Ok(SetSplitViewResponse { split_state }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_set_split_view", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_open_preview(
    state: State<'_, AppState>,
    url: String,
) -> AppResult<OpenPreviewResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_open_preview 호출");
    match state.browser.open_preview(&url).await {
        Ok((preview_id, resolved_url)) => Ok(OpenPreviewResponse {
            preview_id,
            url: resolved_url,
        }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_open_preview", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_close_preview(
    state: State<'_, AppState>,
) -> AppResult<BrowserSuccessResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_close_preview 호출");
    match state.browser.close_preview().await {
        Ok(success) => Ok(BrowserSuccessResponse { success }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_close_preview", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_promote_preview(
    state: State<'_, AppState>,
) -> AppResult<ActivateTabResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_promote_preview 호출");
    match state.browser.promote_preview().await {
        Ok(tab) => Ok(ActivateTabResponse { tab }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_promote_preview", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_history_action(
    state: State<'_, AppState>,
    tab_id: String,
    action: HistoryAction,
) -> AppResult<BrowserSuccessResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_history_action 호출");
    match state.browser.history_action(&tab_id, action).await {
        Ok(success) => Ok(BrowserSuccessResponse { success }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_history_action", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_set_zoom(
    state: State<'_, AppState>,
    tab_id: String,
    zoom_factor: f64,
) -> AppResult<SetZoomResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_set_zoom 호출");
    match state.browser.set_zoom(&tab_id, zoom_factor).await {
        Ok(applied) => Ok(SetZoomResponse {
            zoom_factor: applied,
        }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_set_zoom", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_set_viewport_bounds(
    state: State<'_, AppState>,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> AppResult<BrowserSuccessResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_set_viewport_bounds 호출");
    match state
        .browser
        .set_viewport_bounds(ViewportBounds {
            x,
            y,
            width,
            height,
        })
        .await
    {
        Ok(success) => Ok(BrowserSuccessResponse { success }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_set_viewport_bounds", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_set_webview_visibility(
    state: State<'_, AppState>,
    visible: bool,
) -> AppResult<BrowserSuccessResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_set_webview_visibility 호출");
    match state.browser.set_webview_visibility(visible).await {
        Ok(success) => Ok(BrowserSuccessResponse { success }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_set_webview_visibility", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_toggle_always_on_top(
    state: State<'_, AppState>,
    pinned: bool,
) -> AppResult<AlwaysOnTopResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_toggle_always_on_top 호출");
    match state.browser.toggle_always_on_top(pinned).await {
        Ok(applied) => Ok(AlwaysOnTopResponse { pinned: applied }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_toggle_always_on_top", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_dispatch_context_menu_action(
    state: State<'_, AppState>,
    action: String,
    link_url: Option<String>,
    image_url: Option<String>,
) -> AppResult<BrowserSuccessResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(
        &trace_id,
        "browser::controller",
        "browser_dispatch_context_menu_action 호출",
    );
    match state
        .browser
        .dispatch_context_menu_action(None, &action, link_url, image_url)
    {
        Ok(()) => Ok(BrowserSuccessResponse { success: true }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_dispatch_context_menu_action", &err);
            Err(err)
        }
    }
}

fn parse_positive_limit(limit: i64) -> AppResult<usize> {
    if limit <= 0 {
        return Err(AppError::browser_validation_failed(
            "조회 개수는 1 이상이어야 합니다.",
        ));
    }
    Ok(limit as usize)
}

#[tauri::command]
pub async fn browser_get_tabs(state: State<'_, AppState>) -> AppResult<GetTabsResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_get_tabs 호출");
    match state.browser.get_tabs().await {
        Ok((tabs, groups, split_state)) => Ok(GetTabsResponse {
            tabs,
            groups,
            split_state,
        }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_get_tabs", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_close_tab(
    state: State<'_, AppState>,
    tab_id: String,
) -> AppResult<CloseTabResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_close_tab 호출");
    match state.browser.close_tab(&tab_id).await {
        Ok(next_active_tab_id) => Ok(CloseTabResponse { next_active_tab_id }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_close_tab", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_reopen_closed_tab(
    state: State<'_, AppState>,
) -> AppResult<OptionalTabResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_reopen_closed_tab 호출");
    match state.browser.reopen_closed_tab().await {
        Ok(tab) => Ok(OptionalTabResponse { tab }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_reopen_closed_tab", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_toggle_pin_tab(
    state: State<'_, AppState>,
    tab_id: String,
) -> AppResult<ActivateTabResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_toggle_pin_tab 호출");
    match state.browser.toggle_pin_tab(&tab_id).await {
        Ok(tab) => Ok(ActivateTabResponse { tab }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_toggle_pin_tab", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_toggle_mute_tab(
    state: State<'_, AppState>,
    tab_id: String,
) -> AppResult<ActivateTabResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "browser::controller", "browser_toggle_mute_tab 호출");
    match state.browser.toggle_mute_tab(&tab_id).await {
        Ok(tab) => Ok(ActivateTabResponse { tab }),
        Err(err) => {
            log_cmd_err(&trace_id, "browser_toggle_mute_tab", &err);
            Err(err)
        }
    }
}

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

#[cfg(test)]
mod tests {
    use super::parse_positive_limit;

    #[test]
    fn 음수_및_0_limit_입력시_표준_에러를_반환한다() {
        assert_eq!(parse_positive_limit(10), Ok(10));
        assert_eq!(
            parse_positive_limit(0).err().map(|e| e.code),
            Some("BROWSER_TOAST_VALIDATION_FAILED".to_string())
        );
        assert_eq!(
            parse_positive_limit(-5).err().map(|e| e.code),
            Some("BROWSER_TOAST_VALIDATION_FAILED".to_string())
        );
    }
}
