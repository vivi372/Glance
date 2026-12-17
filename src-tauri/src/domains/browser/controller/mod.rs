use std::time::Instant;
use serde::Serialize;
use tauri::State;
use uuid::Uuid;

use crate::clients::webview::{HistoryAction, ViewportBounds};
use crate::domains::browser::repository::{
    AutocompleteItemDto, BookmarkDto, DownloadDto, SiteBoostDto, TabDto, TabGroupDto,
};
use crate::domains::browser::service::{FocusedPane, SplitStateDto};
use crate::shared::error::{AppError, AppResult};
use crate::shared::logger::{log_error, log_info, log_ipc_err, log_ipc_ok};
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

pub(super) fn log_cmd_err(trace_id: &str, cmd: &str, err: &AppError) {
    log_error(
        trace_id,
        "browser::controller",
        &format!("{cmd} 실패 [{}]: {}", err.code, err.message),
    );
}

#[tauri::command]
pub async fn browser_create_tab(
    state: State<'_, AppState>,
    url: Option<String>,
    group_id: Option<String>,
    activate: Option<bool>,
) -> AppResult<ActivateTabResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    log_info(
        &trace_id,
        "browser::controller",
        &format!(
            "browser_create_tab 호출 params={{url:{:?},groupId:{:?},activate:{:?}}}",
            url, group_id, activate
        ),
    );
    match state.browser.create_tab(url, group_id, activate).await {
        Ok(tab) => {
            log_info(
                &trace_id,
                "browser::controller",
                &format!(
                    "browser_create_tab 완료 elapsedMs={} result={{tabId:{},url:{}}}",
                    started.elapsed().as_millis(),
                    tab.id,
                    tab.url
                ),
            );
            Ok(ActivateTabResponse { tab })
        }
        Err(err) => {
            log_cmd_err(&trace_id, "browser_create_tab", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_activate_tab(
    state: State<'_, AppState>,
    tab_id: String,
) -> AppResult<ActivateTabResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    log_info(
        &trace_id,
        "browser::controller",
        &format!("browser_activate_tab 호출 params={{tabId:{}}}", tab_id),
    );
    match state.browser.activate_tab(&tab_id).await {
        Ok(tab) => {
            log_info(
                &trace_id,
                "browser::controller",
                &format!(
                    "browser_activate_tab 완료 elapsedMs={} result={{tabId:{},url:{}}}",
                    started.elapsed().as_millis(),
                    tab.id,
                    tab.url
                ),
            );
            Ok(ActivateTabResponse { tab })
        }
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
    let started = Instant::now();
    log_info(
        &trace_id,
        "browser::controller",
        &format!(
            "browser_navigate 호출 params={{tabId:{},input:{}}}",
            tab_id, input
        ),
    );
    match state.browser.navigate(&tab_id, &input).await {
        Ok(resolved_url) => {
            log_info(
                &trace_id,
                "browser::controller",
                &format!(
                    "browser_navigate 완료 elapsedMs={} result={{resolvedUrl:{}}}",
                    started.elapsed().as_millis(),
                    resolved_url
                ),
            );
            Ok(NavigateResponse { resolved_url })
        }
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
    let started = Instant::now();
    let params = format!("tabId={tab_id}");
    match state.browser.toggle_translate(&tab_id).await {
        Ok((resolved_url, is_translated)) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_toggle_translate", &params, &format!("isTranslated={is_translated}"), started.elapsed().as_millis());
            Ok(ToggleTranslateResponse {
                resolved_url,
                is_translated,
            })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_toggle_translate", &params, &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("enabled={enabled},splitTabId={split_tab_id:?},focusedPane={focused_pane:?},splitRatio={split_ratio:?}");
    match state
        .browser
        .set_split_view(enabled, split_tab_id, focused_pane, split_ratio)
        .await
    {
        Ok(split_state) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_set_split_view", &params, &format!("enabled={}", split_state.enabled), started.elapsed().as_millis());
            Ok(SetSplitViewResponse { split_state })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_set_split_view", &params, &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("url={url}");
    match state.browser.open_preview(&url).await {
        Ok((preview_id, resolved_url)) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_open_preview", &params, &format!("previewId={preview_id}"), started.elapsed().as_millis());
            Ok(OpenPreviewResponse {
                preview_id,
                url: resolved_url,
            })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_open_preview", &params, &err, started.elapsed().as_millis());
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_close_preview(
    state: State<'_, AppState>,
) -> AppResult<BrowserSuccessResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    match state.browser.close_preview().await {
        Ok(success) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_close_preview", "{}", &format!("success={success}"), started.elapsed().as_millis());
            Ok(BrowserSuccessResponse { success })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_close_preview", "{}", &err, started.elapsed().as_millis());
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_promote_preview(
    state: State<'_, AppState>,
) -> AppResult<ActivateTabResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    match state.browser.promote_preview().await {
        Ok(tab) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_promote_preview", "{}", &format!("tabId={}", tab.id), started.elapsed().as_millis());
            Ok(ActivateTabResponse { tab })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_promote_preview", "{}", &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("tabId={tab_id},action={action:?}");
    match state.browser.history_action(&tab_id, action).await {
        Ok(success) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_history_action", &params, &format!("success={success}"), started.elapsed().as_millis());
            Ok(BrowserSuccessResponse { success })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_history_action", &params, &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("tabId={tab_id},zoomFactor={zoom_factor}");
    match state.browser.set_zoom(&tab_id, zoom_factor).await {
        Ok(applied) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_set_zoom", &params, &format!("applied={applied}"), started.elapsed().as_millis());
            Ok(SetZoomResponse {
                zoom_factor: applied,
            })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_set_zoom", &params, &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("x={x},y={y},width={width},height={height}");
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
        Ok(success) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_set_viewport_bounds", &params, &format!("success={success}"), started.elapsed().as_millis());
            Ok(BrowserSuccessResponse { success })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_set_viewport_bounds", &params, &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("visible={visible}");
    match state.browser.set_webview_visibility(visible).await {
        Ok(success) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_set_webview_visibility", &params, &format!("success={success}"), started.elapsed().as_millis());
            Ok(BrowserSuccessResponse { success })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_set_webview_visibility", &params, &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("pinned={pinned}");
    match state.browser.toggle_always_on_top(pinned).await {
        Ok(applied) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_toggle_always_on_top", &params, &format!("pinned={applied}"), started.elapsed().as_millis());
            Ok(AlwaysOnTopResponse { pinned: applied })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_toggle_always_on_top", &params, &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("action={action},hasLink={},hasImg={}", link_url.is_some(), image_url.is_some());
    match state
        .browser
        .dispatch_context_menu_action(None, &action, link_url, image_url)
    {
        Ok(()) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_dispatch_context_menu_action", &params, "success=true", started.elapsed().as_millis());
            Ok(BrowserSuccessResponse { success: true })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_dispatch_context_menu_action", &params, &err, started.elapsed().as_millis());
            Err(err)
        }
    }
}

pub(super) fn parse_positive_limit(limit: i64) -> AppResult<usize> {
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
    let started = Instant::now();
    log_info(&trace_id, "browser::controller", "browser_get_tabs 호출");
    match state.browser.get_tabs().await {
        Ok((tabs, groups, split_state)) => {
            log_info(
                &trace_id,
                "browser::controller",
                &format!(
                    "browser_get_tabs 완료 elapsedMs={} result={{tabCount:{},groupCount:{}}}",
                    started.elapsed().as_millis(),
                    tabs.len(),
                    groups.len()
                ),
            );
            Ok(GetTabsResponse {
                tabs,
                groups,
                split_state,
            })
        }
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
    let started = Instant::now();
    let params = format!("tabId={tab_id}");
    match state.browser.close_tab(&tab_id).await {
        Ok(next_active_tab_id) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_close_tab", &params, &format!("nextActive={next_active_tab_id:?}"), started.elapsed().as_millis());
            Ok(CloseTabResponse { next_active_tab_id })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_close_tab", &params, &err, started.elapsed().as_millis());
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_reopen_closed_tab(
    state: State<'_, AppState>,
) -> AppResult<OptionalTabResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    match state.browser.reopen_closed_tab().await {
        Ok(tab) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_reopen_closed_tab", "{}", &format!("reopened={}", tab.is_some()), started.elapsed().as_millis());
            Ok(OptionalTabResponse { tab })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_reopen_closed_tab", "{}", &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("tabId={tab_id}");
    match state.browser.toggle_pin_tab(&tab_id).await {
        Ok(tab) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_toggle_pin_tab", &params, &format!("isPinned={}", tab.is_pinned), started.elapsed().as_millis());
            Ok(ActivateTabResponse { tab })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_toggle_pin_tab", &params, &err, started.elapsed().as_millis());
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
    let started = Instant::now();
    let params = format!("tabId={tab_id}");
    match state.browser.toggle_mute_tab(&tab_id).await {
        Ok(tab) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_toggle_mute_tab", &params, &format!("isMuted={}", tab.is_muted), started.elapsed().as_millis());
            Ok(ActivateTabResponse { tab })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_toggle_mute_tab", &params, &err, started.elapsed().as_millis());
            Err(err)
        }
    }
}


pub mod extras;
pub use extras::*;

#[cfg(test)]
mod tests;
