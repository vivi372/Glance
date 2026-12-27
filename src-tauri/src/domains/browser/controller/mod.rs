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
use crate::shared::logger::{log_ipc_err, log_ipc_ok};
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
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reader_tab_id: Option<String>,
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

#[tauri::command]
pub async fn browser_create_tab(
    state: State<'_, AppState>,
    url: Option<String>,
    group_id: Option<String>,
    activate: Option<bool>,
    opener_tab_id: Option<String>,
    defer_reveal: Option<bool>,
) -> AppResult<ActivateTabResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let effective_url = match url.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(raw) => Some(raw.to_string()),
        None => state.settings.resolve_new_tab_url().await,
    };
    let params = format!(
        "url={effective_url:?},groupId={group_id:?},activate={activate:?},openerTabId={opener_tab_id:?},deferReveal={defer_reveal:?}"
    );
    match state.browser.create_tab(effective_url, group_id, activate).await {
        Ok(tab) => {
            if let Some(ref opener_id) = opener_tab_id {
                state.browser.record_opener_tab(&tab.id, opener_id);
            }
            if defer_reveal.unwrap_or(false) {
                state.browser.schedule_deferred_reveal(&tab.id).await;
            }
            log_ipc_ok(
                &trace_id,
                "browser::controller",
                "browser_create_tab",
                &params,
                &format!("tabId={},url={}", tab.id, tab.url),
                started.elapsed().as_millis(),
            );
            Ok(ActivateTabResponse { tab })
        }
        Err(err) => {
            log_ipc_err(
                &trace_id,
                "browser::controller",
                "browser_create_tab",
                &params,
                &err,
                started.elapsed().as_millis(),
            );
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
    let params = format!("tabId={tab_id}");
    match state.browser.activate_tab(&tab_id).await {
        Ok(tab) => {
            state.security.clear_all_sensitive_overrides();
            log_ipc_ok(
                &trace_id,
                "browser::controller",
                "browser_activate_tab",
                &params,
                &format!("tabId={},url={}", tab.id, tab.url),
                started.elapsed().as_millis(),
            );
            Ok(ActivateTabResponse { tab })
        }
        Err(err) => {
            log_ipc_err(
                &trace_id,
                "browser::controller",
                "browser_activate_tab",
                &params,
                &err,
                started.elapsed().as_millis(),
            );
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
    let params = format!("tabId={tab_id},input={input}");
    match state.browser.navigate(&tab_id, &input).await {
        Ok(resolved_url) => {
            state.security.clear_sensitive_override(&tab_id);
            log_ipc_ok(
                &trace_id,
                "browser::controller",
                "browser_navigate",
                &params,
                &format!("resolvedUrl={resolved_url}"),
                started.elapsed().as_millis(),
            );
            Ok(NavigateResponse { resolved_url })
        }
        Err(err) => {
            log_ipc_err(
                &trace_id,
                "browser::controller",
                "browser_navigate",
                &params,
                &err,
                started.elapsed().as_millis(),
            );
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
    if !state.browser.is_tab_translated(&tab_id) {
        if let Err(err) = state.ai_agent.check_tab_translatable(&tab_id).await {
            log_ipc_err(
                &trace_id,
                "browser::controller",
                "browser_toggle_translate",
                &params,
                &err,
                started.elapsed().as_millis(),
            );
            return Err(err);
        }
    }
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
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    url: String,
) -> AppResult<OpenPreviewResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let params = format!("url={url}");
    match state.browser.open_preview(&url).await {
        Ok((preview_id, resolved_url)) => {
            use tauri::Emitter;
            let _ = app.emit(
                "browser:preview_changed",
                serde_json::json!({
                    "previewId": preview_id,
                    "url": resolved_url,
                }),
            );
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
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> AppResult<BrowserSuccessResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    match state.browser.close_preview().await {
        Ok(success) => {
            if success {
                use tauri::Emitter;
                let _ = app.emit(
                    "browser:preview_changed",
                    serde_json::json!({ "previewId": null, "url": null }),
                );
            }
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
pub async fn browser_hide_preview(state: State<'_, AppState>) -> AppResult<BrowserSuccessResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    match state.browser.hide_preview().await {
        Ok(success) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_hide_preview", "{}", &format!("success={success}"), started.elapsed().as_millis());
            Ok(BrowserSuccessResponse { success })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_hide_preview", "{}", &err, started.elapsed().as_millis());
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
pub async fn browser_preview_back(
    state: State<'_, AppState>,
) -> AppResult<BrowserSuccessResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    match state.browser.preview_history_back().await {
        Ok(success) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_preview_back", "{}", &format!("success={success}"), started.elapsed().as_millis());
            Ok(BrowserSuccessResponse { success })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_preview_back", "{}", &err, started.elapsed().as_millis());
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_open_ai_popup(
    state: State<'_, AppState>,
    url: Option<String>,
) -> AppResult<crate::domains::browser::service::AiPopupSession> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let params = format!("url={}", url.as_deref().unwrap_or("<inherit>"));
    let blocked: Vec<String> = state
        .security
        .list_blocked_domains()
        .await
        .unwrap_or_default()
        .into_iter()
        .filter(|d| d.is_enabled)
        .map(|d| d.domain_pattern)
        .collect();
    match state.browser.open_ai_popup(url.as_deref(), &blocked).await {
        Ok(session) => {
            log_ipc_ok(
                &trace_id,
                "browser::controller",
                "browser_open_ai_popup",
                &params,
                &format!("popupId={}", session.popup_webview_id),
                started.elapsed().as_millis(),
            );
            Ok(session)
        }
        Err(err) => {
            log_ipc_err(
                &trace_id,
                "browser::controller",
                "browser_open_ai_popup",
                &params,
                &err,
                started.elapsed().as_millis(),
            );
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_close_ai_popup(
    state: State<'_, AppState>,
) -> AppResult<BrowserSuccessResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    match state.browser.close_ai_popup().await {
        Ok(success) => {
            log_ipc_ok(
                &trace_id,
                "browser::controller",
                "browser_close_ai_popup",
                "{}",
                &format!("success={success}"),
                started.elapsed().as_millis(),
            );
            Ok(BrowserSuccessResponse { success })
        }
        Err(err) => {
            log_ipc_err(
                &trace_id,
                "browser::controller",
                "browser_close_ai_popup",
                "{}",
                &err,
                started.elapsed().as_millis(),
            );
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_promote_ai_popup(
    state: State<'_, AppState>,
) -> AppResult<ActivateTabResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    match state.browser.promote_ai_popup().await {
        Ok(tab) => {
            log_ipc_ok(
                &trace_id,
                "browser::controller",
                "browser_promote_ai_popup",
                "{}",
                &format!("tabId={}", tab.id),
                started.elapsed().as_millis(),
            );
            Ok(ActivateTabResponse { tab })
        }
        Err(err) => {
            log_ipc_err(
                &trace_id,
                "browser::controller",
                "browser_promote_ai_popup",
                "{}",
                &err,
                started.elapsed().as_millis(),
            );
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_get_ai_popup_state(
    state: State<'_, AppState>,
) -> AppResult<Option<crate::domains::browser::service::AiPopupSession>> {
    Ok(state.browser.get_ai_popup_state())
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
            state.security.clear_sensitive_override(&tab_id);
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
pub async fn browser_set_modal_overlay(
    state: State<'_, AppState>,
    open: bool,
) -> AppResult<BrowserSuccessResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let params = format!("open={open}");
    match state.browser.set_modal_overlay_open(open).await {
        Ok(success) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_set_modal_overlay", &params, &format!("success={success}"), started.elapsed().as_millis());
            Ok(BrowserSuccessResponse { success })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_set_modal_overlay", &params, &err, started.elapsed().as_millis());
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_set_reader_open(
    state: State<'_, AppState>,
    tab_id: Option<String>,
) -> AppResult<BrowserSuccessResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let params = format!("tabId={tab_id:?}");
    match state.browser.set_reader_open(tab_id).await {
        Ok(success) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_set_reader_open", &params, &format!("success={success}"), started.elapsed().as_millis());
            Ok(BrowserSuccessResponse { success })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_set_reader_open", &params, &err, started.elapsed().as_millis());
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
    match state.browser.get_tabs().await {
        Ok((tabs, groups, split_state)) => {
            log_ipc_ok(
                &trace_id,
                "browser::controller",
                "browser_get_tabs",
                "{}",
                &format!("tabCount={},groupCount={}", tabs.len(), groups.len()),
                started.elapsed().as_millis(),
            );
            Ok(GetTabsResponse {
                tabs,
                groups,
                split_state,
                reader_tab_id: state.browser.get_reader_tab_id(),
            })
        }
        Err(err) => {
            log_ipc_err(
                &trace_id,
                "browser::controller",
                "browser_get_tabs",
                "{}",
                &err,
                started.elapsed().as_millis(),
            );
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
            state.security.clear_sensitive_override(&tab_id);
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


#[tauri::command]
pub async fn browser_sync_fx_overlay(
    state: State<'_, AppState>,
    visible: bool,
    mode: Option<String>,
) -> AppResult<bool> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let params = format!("visible={visible},mode={mode:?}");
    let resolved_mode = match mode.as_deref() {
        Some("loading_bar") if visible => crate::clients::webview::FxOverlayMode::LoadingBar,
        Some("full") if visible => crate::clients::webview::FxOverlayMode::Full,
        Some("hidden") => crate::clients::webview::FxOverlayMode::Hidden,
        _ if visible => crate::clients::webview::FxOverlayMode::Full,
        _ => crate::clients::webview::FxOverlayMode::Hidden,
    };
    match state.browser.sync_fx_overlay_mode(resolved_mode).await {
        Ok(ok) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_sync_fx_overlay", &params, &format!("ok={ok}"), started.elapsed().as_millis());
            Ok(ok)
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_sync_fx_overlay", &params, &err, started.elapsed().as_millis());
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn browser_set_split_bars_visible(
    state: State<'_, AppState>,
    visible: bool,
) -> AppResult<bool> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let params = format!("visible={visible}");
    match state.browser.set_split_bars_visible(visible).await {
        Ok(ok) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_set_split_bars_visible", &params, &format!("ok={ok}"), started.elapsed().as_millis());
            Ok(ok)
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_set_split_bars_visible", &params, &err, started.elapsed().as_millis());
            Err(err)
        }
    }
}

/// 활성 탭 웹뷰에서 AI 영역 캡처 선택 오버레이를 시작한다.
#[tauri::command]
pub async fn browser_start_region_capture(
    state: State<'_, AppState>,
    tab_id: Option<String>,
) -> AppResult<bool> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let params = format!("tabId={tab_id:?}");
    match state.browser.start_region_capture(tab_id).await {
        Ok(ok) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_start_region_capture", &params, &format!("ok={ok}"), started.elapsed().as_millis());
            Ok(ok)
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_start_region_capture", &params, &err, started.elapsed().as_millis());
            Err(err)
        }
    }
}

/// 활성 탭 웹뷰에 남아 있는 AI 영역 캡처 잔류 강조 프레임을 해제한다.
#[tauri::command]
pub async fn browser_clear_captured_region_highlight(
    state: State<'_, AppState>,
    tab_id: Option<String>,
) -> AppResult<bool> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let params = format!("tabId={tab_id:?}");
    match state.browser.clear_captured_region_highlight(tab_id).await {
        Ok(ok) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_clear_captured_region_highlight", &params, &format!("ok={ok}"), started.elapsed().as_millis());
            Ok(ok)
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_clear_captured_region_highlight", &params, &err, started.elapsed().as_millis());
            Err(err)
        }
    }
}

/// 다운로드 폴더에 저장된 캡처 PNG 파일을 OS 탐색기에서 선택하여 엽니다.
#[tauri::command]
pub async fn browser_reveal_captured_file(
    state: State<'_, AppState>,
    file_path: String,
) -> AppResult<bool> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let params = format!("filePath={file_path}");
    match crate::clients::webview::reveal_captured_file_in_explorer(
        &state.path_guard,
        &file_path,
    ) {
        Ok(ok) => {
            log_ipc_ok(&trace_id, "browser::controller", "browser_reveal_captured_file", &params, &format!("ok={ok}"), started.elapsed().as_millis());
            Ok(ok)
        }
        Err(err) => {
            log_ipc_err(&trace_id, "browser::controller", "browser_reveal_captured_file", &params, &err, started.elapsed().as_millis());
            Err(err)
        }
    }
}

pub mod extras;
pub use extras::*;

#[cfg(test)]
mod tests;
