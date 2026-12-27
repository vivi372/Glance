use async_trait::async_trait;
use serde::{Deserialize, Serialize};

use crate::shared::error::AppResult;


#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DomActionRequest {
    pub tool_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ai_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub x: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub y: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub replace: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub value: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub delta_x: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub delta_y: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub timeout_ms: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub disappear: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub edge: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub direction: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub amount: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ScrollMetrics {
    pub scroll_y: i32,
    pub at_top: bool,
    pub at_bottom: bool,
    pub doc_height_before: i32,
    pub doc_height_after: i32,
    pub new_content_loaded: bool,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum FailureKind {
    ElementNotFound,
    OccludedOrDisabled,
    NoDomEffect,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DomActionResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub input_length: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub x: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub y: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scroll_metrics: Option<ScrollMetrics>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub failure_kind: Option<FailureKind>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub blocker_tag: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub blocker_text: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HitlPopoverRequest {
    pub task_id: String,
    pub action_id: String,
    pub tab_id: String,
    pub tool_name: String,
    pub target_tag: String,
    pub target_label: String,
    pub cursor_coord: HitlCursorCoord,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub input_value: Option<String>,
    pub forced_by_security: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub security_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub risk_tier: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HitlCursorCoord {
    pub x: i32,
    pub y: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ElementBounds {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ViewportMetrics {
    pub viewport_css_w: f64,
    pub viewport_css_h: f64,
    pub dpr: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RawDomElement {
    pub ai_id: String,
    pub tag: String,
    pub role: Option<String>,
    pub input_type: Option<String>,
    pub label: Option<String>,
    #[serde(default)]
    pub frame_path: Option<String>,
    #[serde(default)]
    pub landmark: Option<String>,
    #[serde(default)]
    pub state: Option<String>,
    #[serde(default)]
    pub form_hint: Option<String>,
    #[serde(default)]
    pub bounds: Option<ElementBounds>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct QaConsoleError {
    pub kind: String,
    pub message: String,
    #[serde(default)]
    pub source: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct QaOverflowElement {
    pub tag: String,
    pub class_name: String,
    pub overflow_px: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct QaDiagnostics {
    #[serde(default)]
    pub console_errors: Vec<QaConsoleError>,
    pub has_horizontal_overflow: bool,
    pub viewport_width: i32,
    pub scroll_width: i32,
    #[serde(default)]
    pub overflow_elements: Vec<QaOverflowElement>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RawDomContext {
    pub url: String,
    pub title: String,
    pub body_text: String,
    #[serde(default)]
    pub viewport_text: Option<String>,
    pub elements: Vec<RawDomElement>,
    pub has_sensitive_input: bool,
    pub is_visual_limit: bool,
    #[serde(default)]
    pub blocked_cross_origin_frames: usize,
    #[serde(default)]
    pub viewport_metrics: Option<ViewportMetrics>,
    #[serde(default)]
    pub ready_state: Option<String>,
    #[serde(default)]
    pub qa_diagnostics: Option<QaDiagnostics>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DomDiffSummary {
    pub url_changed: bool,
    pub new_alerts: Vec<String>,
    pub focus_changed: bool,
    pub summary: String,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ViewportBounds {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum HistoryAction {
    Back,
    Forward,
    Reload,
    Stop,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum OverlayMode {
    Hidden,
    CommandBar,
    StatusBar,
    MarkdownOverlay,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BoostScriptEntry {
    pub domain_pattern: String,
    pub custom_css: String,
    pub custom_js: String,
    pub is_enabled: bool,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum FxOverlayMode {
    Hidden,
    LoadingBar,
    Full,
}

/// 웹뷰 런타임 콜백(로드 완료, 커스텀 우클릭, 크래시 포착, 광고 차단 판별)을 서비스 계층으로 전달합니다.
pub trait WebviewRuntimeHooks: Send + Sync {
    fn on_navigation_started(&self, _tab_id: &str, _url: &str) {}
    fn on_navigation_finished(&self, tab_id: &str, url: &str);
    fn on_user_gesture(&self, _tab_id: &str) {}
    fn on_page_title_updated(&self, _tab_id: &str, _url: &str, _title: &str) {}
    fn on_context_menu_action(
        &self,
        tab_id: &str,
        action: &str,
        link_url: Option<String>,
        image_url: Option<String>,
    );
    fn on_context_menu_action_with_origin(
        &self,
        tab_id: &str,
        action: &str,
        link_url: Option<String>,
        image_url: Option<String>,
        _origin_x: Option<f64>,
        _origin_y: Option<f64>,
    ) {
        self.on_context_menu_action(tab_id, action, link_url, image_url);
    }
    fn on_webview_crash(&self, tab_id: &str, reason: &str);
    fn should_block_request(&self, request_url: &str, page_host: &str) -> bool;
    fn get_cosmetic_adblock_css(&self, _page_host: &str) -> Option<&'static str> {
        None
    }
    fn on_selection_asked(&self, tab_id: &str, selected_text: &str);
    fn on_region_captured(&self, tab_id: &str, crop_base64: &str, width: u32, height: u32);
    fn on_hitl_resolved(
        &self,
        _task_id: &str,
        _action_id: &str,
        _decision: &str,
        _modified_text: Option<String>,
        _reject_reason: Option<String>,
    ) {
    }
    fn on_hitl_aborted_by_user(&self, _tab_id: &str, _task_id: &str, _trigger: &str) {}
    fn on_capture_thumbnail_requested(&self, _tab_id: &str) {}
    fn on_download_requested(&self, _tab_id: &str, _url: &str) {}
    fn on_history_state_changed(&self, _tab_id: &str, _can_go_back: bool, _can_go_forward: bool) {}
    fn on_translate_batch_requested(
        &self,
        _tab_id: &str,
        _request_id: &str,
        _items_json: serde_json::Value,
    ) {
    }
}

pub fn should_block_non_user_preview_popup(webview_id: &str, is_user_initiated: bool) -> bool {
    webview_id.starts_with("preview-") && !is_user_initiated
}

#[async_trait]
pub trait WebviewController: Send + Sync {
    /// 탭용 자식 웹뷰를 보장합니다. 신규 생성 시 `Ok(true)`, 기존 웹뷰 재사용 시 `Ok(false)`를 반환합니다.
    async fn ensure_tab_webview(
        &self,
        webview_id: &str,
        url: &str,
        bounds: ViewportBounds,
        visible: bool,
    ) -> AppResult<bool>;
    async fn navigate_webview(&self, webview_id: &str, url: &str) -> AppResult<()>;
    async fn set_webview_bounds(&self, webview_id: &str, bounds: ViewportBounds) -> AppResult<()>;
    async fn set_webview_visible(&self, webview_id: &str, visible: bool) -> AppResult<()>;
    async fn hide_all_webviews_except(&self, keep_ids: &[String]) -> AppResult<()>;
    async fn destroy_webview(&self, webview_id: &str) -> AppResult<()>;
    async fn set_zoom(&self, webview_id: &str, zoom_factor: f64) -> AppResult<()>;
    async fn history_action(&self, webview_id: &str, action: HistoryAction) -> AppResult<()>;
    async fn go_back_if_possible(&self, _webview_id: &str) -> AppResult<bool> {
        Ok(false)
    }
    async fn set_always_on_top(&self, pinned: bool) -> AppResult<()>;
    async fn focus_main_window(&self) {}
    async fn set_overlay_window(&self, mode: OverlayMode, opacity: Option<f64>) -> AppResult<()>;
    async fn ensure_ai_popup_window(&self) -> AppResult<()> {
        Ok(())
    }
    async fn close_ai_popup_window(&self) -> AppResult<()> {
        Ok(())
    }
    async fn sync_dock_window(&self, _width: f64, _height: f64, _visible: bool) -> AppResult<()> {
        Ok(())
    }
    async fn sync_split_bars(
        &self,
        _visible: bool,
        _left_bounds: Option<ViewportBounds>,
        _right_bounds: Option<ViewportBounds>,
    ) -> AppResult<()> {
        Ok(())
    }
    async fn sync_fx_overlay(&self, _visible: bool) -> AppResult<()> {
        Ok(())
    }
    async fn sync_fx_overlay_mode(&self, mode: FxOverlayMode) -> AppResult<()> {
        self.sync_fx_overlay(mode != FxOverlayMode::Hidden).await
    }
    fn set_resolved_theme(&self, _theme: &str) {}
    async fn set_muted(&self, webview_id: &str, muted: bool) -> AppResult<()>;
    async fn find_in_page(
        &self,
        webview_id: &str,
        query: &str,
        forward: bool,
    ) -> AppResult<(u32, u32)>;
    async fn print_page(&self, webview_id: &str) -> AppResult<()>;
    async fn clear_browsing_data(&self, clear_cookies: bool, clear_cache: bool) -> AppResult<()>;
    async fn sync_boost_scripts(&self, boosts: &[BoostScriptEntry]) -> AppResult<()>;
    fn sync_adblock_cosmetic(&self) {}
    async fn get_page_html(&self, webview_id: &str) -> AppResult<String>;
    async fn collect_dom_context(&self, webview_id: &str) -> AppResult<RawDomContext>;
    async fn capture_screenshot_png(&self, webview_id: &str, apply_mask: bool) -> AppResult<Vec<u8>>;
    async fn evaluate_dom_diff(
        &self,
        webview_id: &str,
        previous_body: &str,
    ) -> AppResult<DomDiffSummary>;
    async fn execute_dom_action(
        &self,
        webview_id: &str,
        action: DomActionRequest,
    ) -> AppResult<DomActionResult>;
    async fn show_ai_cursor(
        &self,
        webview_id: &str,
        x: i32,
        y: i32,
        action_type: &str,
        target_label: Option<&str>,
    ) -> AppResult<()>;
    async fn show_ai_cursor_with_glow(
        &self,
        webview_id: &str,
        x: i32,
        y: i32,
        action_type: &str,
        target_label: Option<&str>,
        _target_bounds: Option<ElementBounds>,
        _plan_badge: Option<&str>,
    ) -> AppResult<()> {
        self.show_ai_cursor(webview_id, x, y, action_type, target_label)
            .await
    }
    async fn update_ai_cursor_status(
        &self,
        _webview_id: &str,
        _status_text: &str,
        _plan_badge: Option<&str>,
    ) -> AppResult<()> {
        Ok(())
    }
    async fn show_hitl_popover(
        &self,
        webview_id: &str,
        payload: HitlPopoverRequest,
    ) -> AppResult<()>;
    async fn clear_ai_overlays(&self, webview_id: &str) -> AppResult<()>;
    async fn start_region_capture(&self, _webview_id: &str) -> AppResult<()> {
        Ok(())
    }
    async fn clear_captured_region_highlight(&self, _webview_id: &str) -> AppResult<()> {
        Ok(())
    }
    async fn eval_webview_script(&self, _webview_id: &str, _script: &str) -> AppResult<()> {
        Ok(())
    }
}


mod mock;
mod tauri_impl;
pub use tauri_impl::is_overlay_active;
#[cfg(windows)]
pub(crate) use tauri_impl::apply_dock_rgn_for_scale;
pub(crate) use tauri_impl::{
    reveal_captured_file_in_explorer, AI_OVERLAY_ATTACH_STATE,
};

pub use mock::{MockWebviewController, MockWebviewEntry};
pub use tauri_impl::{crop_region_to_base64, TauriWebviewController};

#[cfg(test)]
mod tests;
