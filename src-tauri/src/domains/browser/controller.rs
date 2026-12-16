use serde::Serialize;
use tauri::State;
use uuid::Uuid;

use crate::clients::webview::{HistoryAction, ViewportBounds};
use crate::domains::browser::repository::TabDto;
use crate::domains::browser::service::{FocusedPane, SplitStateDto};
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
