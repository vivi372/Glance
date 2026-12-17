use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Arc, Mutex, RwLock};
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Url, WebviewBuilder, WebviewUrl};
use uuid::Uuid;

use crate::shared::error::{AppError, AppResult};
use crate::shared::logger::{log_info, log_warn};

const CONTEXT_MENU_SCRIPT_TEMPLATE: &str = include_str!("../../scripts/context_menu.js");
const CONTEXT_COLLECT_SCRIPT_TEMPLATE: &str = include_str!("../../scripts/context_collect.js");
const AGENT_CURSOR_HITL_SCRIPT_TEMPLATE: &str =
    include_str!("../../scripts/agent_cursor_hitl.js");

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
    #[serde(skip_serializing_if = "Option::is_none")]
    pub timeout_ms: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub disappear: Option<bool>,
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
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HitlCursorCoord {
    pub x: i32,
    pub y: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RawDomElement {
    pub ai_id: String,
    pub tag: String,
    pub role: Option<String>,
    pub input_type: Option<String>,
    pub label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RawDomContext {
    pub url: String,
    pub title: String,
    pub body_text: String,
    pub elements: Vec<RawDomElement>,
    pub has_sensitive_input: bool,
    pub is_visual_limit: bool,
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

/// 웹뷰 런타임 콜백(로드 완료, 커스텀 우클릭, 크래시 포착, 광고 차단 판별)을 서비스 계층으로 전달합니다.
pub trait WebviewRuntimeHooks: Send + Sync {
    fn on_navigation_finished(&self, tab_id: &str, url: &str);
    fn on_context_menu_action(
        &self,
        tab_id: &str,
        action: &str,
        link_url: Option<String>,
        image_url: Option<String>,
    );
    fn on_webview_crash(&self, tab_id: &str, reason: &str);
    fn should_block_request(&self, request_url: &str, page_host: &str) -> bool;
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
}

#[async_trait]
pub trait WebviewController: Send + Sync {
    async fn ensure_tab_webview(
        &self,
        webview_id: &str,
        url: &str,
        bounds: ViewportBounds,
        visible: bool,
    ) -> AppResult<()>;
    async fn navigate_webview(&self, webview_id: &str, url: &str) -> AppResult<()>;
    async fn set_webview_bounds(&self, webview_id: &str, bounds: ViewportBounds) -> AppResult<()>;
    async fn set_webview_visible(&self, webview_id: &str, visible: bool) -> AppResult<()>;
    async fn destroy_webview(&self, webview_id: &str) -> AppResult<()>;
    async fn set_zoom(&self, webview_id: &str, zoom_factor: f64) -> AppResult<()>;
    async fn history_action(&self, webview_id: &str, action: HistoryAction) -> AppResult<()>;
    async fn set_always_on_top(&self, pinned: bool) -> AppResult<()>;
    async fn set_overlay_window(&self, mode: OverlayMode, opacity: Option<f64>) -> AppResult<()>;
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
    async fn show_hitl_popover(
        &self,
        webview_id: &str,
        payload: HitlPopoverRequest,
    ) -> AppResult<()>;
    async fn clear_ai_overlays(&self, webview_id: &str) -> AppResult<()>;
}

/// Tauri v2 `add_child` 기반 자식 WebView2 및 투명 플로팅 오버레이 창 제어 어댑터입니다.
pub struct TauriWebviewController {
    app_handle: AppHandle,
    tab_hosts: Arc<RwLock<HashMap<String, String>>>,
    last_collected_urls: Arc<RwLock<HashMap<String, String>>>,
    hooks: Arc<RwLock<Option<Arc<dyn WebviewRuntimeHooks>>>>,
    boosts: Arc<RwLock<Vec<BoostScriptEntry>>>,
    pending_dom_collect: Arc<RwLock<HashMap<String, tokio::sync::oneshot::Sender<RawDomContext>>>>,
    pending_dom_actions: Arc<RwLock<HashMap<String, tokio::sync::oneshot::Sender<DomActionResult>>>>,
    pending_dom_diffs: Arc<RwLock<HashMap<String, tokio::sync::oneshot::Sender<DomDiffSummary>>>>,
}

impl TauriWebviewController {
    pub fn new(app_handle: AppHandle) -> Self {
        Self {
            app_handle,
            tab_hosts: Arc::new(RwLock::new(HashMap::new())),
            last_collected_urls: Arc::new(RwLock::new(HashMap::new())),
            hooks: Arc::new(RwLock::new(None)),
            boosts: Arc::new(RwLock::new(Vec::new())),
            pending_dom_collect: Arc::new(RwLock::new(HashMap::new())),
            pending_dom_actions: Arc::new(RwLock::new(HashMap::new())),
            pending_dom_diffs: Arc::new(RwLock::new(HashMap::new())),
        }
    }

    pub fn set_hooks(&self, hooks: Arc<dyn WebviewRuntimeHooks>) {
        if let Ok(mut guard) = self.hooks.write() {
            *guard = Some(hooks);
        }
    }

    fn main_window(&self) -> AppResult<tauri::Window> {
        self.app_handle
            .get_window("main")
            .ok_or_else(|| AppError::internal_toast("메인 브라우저 창을 찾을 수 없습니다."))
    }

    fn child_webview(&self, webview_id: &str) -> Option<tauri::Webview> {
        self.app_handle.get_webview(webview_id)
    }

    fn notify_crash(&self, tab_id: &str, reason: &str) {
        if let Ok(guard) = self.hooks.read() {
            if let Some(hooks) = guard.as_ref() {
                hooks.on_webview_crash(tab_id, reason);
            }
        }
    }
}

#[async_trait]
impl WebviewController for TauriWebviewController {
    async fn ensure_tab_webview(
        &self,
        webview_id: &str,
        url: &str,
        bounds: ViewportBounds,
        visible: bool,
    ) -> AppResult<()> {
        if let Some(existing) = self.child_webview(webview_id) {
            let _ = existing.set_position(LogicalPosition::new(bounds.x, bounds.y));
            let _ = existing.set_size(LogicalSize::new(bounds.width, bounds.height));
            if visible {
                let _ = existing.show();
            } else {
                let _ = existing.hide();
            }
            return Ok(());
        }

        let parsed = Url::parse(url)
            .map_err(|_| AppError::browser_invalid_url("올바르지 않은 페이지 주소입니다."))?;
        let main_win = self.main_window()?;

        if let Ok(mut hosts) = self.tab_hosts.write() {
            hosts.insert(
                webview_id.to_string(),
                parsed.host_str().unwrap_or_default().to_string(),
            );
        }

        let ctx_token = Uuid::new_v4().to_string();
        let boost_script = build_boost_injection_script(&self.boosts);
        let init_script = format!(
            "{}\n{}\n{}\n{}",
            CONTEXT_MENU_SCRIPT_TEMPLATE.replace("__GLANCE_CTX_TOKEN__", &ctx_token),
            CONTEXT_COLLECT_SCRIPT_TEMPLATE.replace("__GLANCE_CTX_TOKEN__", &ctx_token),
            AGENT_CURSOR_HITL_SCRIPT_TEMPLATE.replace("__GLANCE_CTX_TOKEN__", &ctx_token),
            boost_script
        );

        let app_for_nav = self.app_handle.clone();
        let tab_for_nav = webview_id.to_string();
        let hosts_for_nav = Arc::clone(&self.tab_hosts);
        let hooks_for_nav = Arc::clone(&self.hooks);
        let pending_dom_for_nav = Arc::clone(&self.pending_dom_collect);
        let pending_actions_for_nav = Arc::clone(&self.pending_dom_actions);
        let pending_diffs_for_nav = Arc::clone(&self.pending_dom_diffs);

        let hooks_for_load = Arc::clone(&self.hooks);
        let tab_for_load = webview_id.to_string();

        let app_for_popup = self.app_handle.clone();
        let tab_for_popup = webview_id.to_string();

        let hooks_for_req = Arc::clone(&self.hooks);
        let hosts_for_req = Arc::clone(&self.tab_hosts);
        let tab_for_req = webview_id.to_string();

        let builder = WebviewBuilder::new(webview_id, WebviewUrl::External(parsed))
            .initialization_script(&init_script)
            .on_navigation(move |nav_url| {
                if nav_url.scheme() == "glance-cmd" {
                    if nav_url.host_str() == Some("context-menu") {
                        let mut token: Option<String> = None;
                        let mut action: Option<String> = None;
                        let mut link_url: Option<String> = None;
                        let mut image_url: Option<String> = None;
                        for (k, v) in nav_url.query_pairs() {
                            match k.as_ref() {
                                "token" => token = Some(v.into_owned()),
                                "action" => action = Some(v.into_owned()),
                                "linkUrl" => link_url = Some(v.into_owned()),
                                "imageUrl" => image_url = Some(v.into_owned()),
                                _ => {}
                            }
                        }
                        if token.as_deref() == Some(ctx_token.as_str()) {
                            if let (Some(act), Ok(guard)) = (action, hooks_for_nav.read()) {
                                if let Some(hooks) = guard.as_ref() {
                                    hooks.on_context_menu_action(
                                        &tab_for_nav,
                                        &act,
                                        link_url,
                                        image_url,
                                    );
                                }
                            }
                        }
                    } else if nav_url.host_str() == Some("selection-asked") {
                        let mut token: Option<String> = None;
                        let mut text: Option<String> = None;
                        for (k, v) in nav_url.query_pairs() {
                            match k.as_ref() {
                                "token" => token = Some(v.into_owned()),
                                "text" => text = Some(v.into_owned()),
                                _ => {}
                            }
                        }
                        if token.as_deref() == Some(ctx_token.as_str()) {
                            if let (Some(sel), Ok(guard)) = (text, hooks_for_nav.read()) {
                                if let Some(hooks) = guard.as_ref() {
                                    hooks.on_selection_asked(&tab_for_nav, &sel);
                                }
                            }
                        }
                    } else if nav_url.host_str() == Some("dom-collected") {
                        let mut token: Option<String> = None;
                        let mut request_id: Option<String> = None;
                        let mut payload: Option<String> = None;
                        for (k, v) in nav_url.query_pairs() {
                            match k.as_ref() {
                                "token" => token = Some(v.into_owned()),
                                "requestId" => request_id = Some(v.into_owned()),
                                "payload" => payload = Some(v.into_owned()),
                                _ => {}
                            }
                        }
                        if token.as_deref() == Some(ctx_token.as_str()) {
                            if let (Some(req_id), Some(json_str)) = (request_id, payload) {
                                if let Ok(parsed_dom) = serde_json::from_str::<RawDomContext>(&json_str) {
                                    if let Ok(mut guard) = pending_dom_for_nav.write() {
                                        if let Some(tx) = guard.remove(&req_id) {
                                            let _ = tx.send(parsed_dom);
                                        }
                                    }
                                }
                            }
                        }
                    } else if nav_url.host_str() == Some("region-captured") {
                        let mut token: Option<String> = None;
                        let mut crop: Option<String> = None;
                        let mut x: u32 = 0;
                        let mut y: u32 = 0;
                        let mut width: u32 = 0;
                        let mut height: u32 = 0;
                        for (k, v) in nav_url.query_pairs() {
                            match k.as_ref() {
                                "token" => token = Some(v.into_owned()),
                                "cropImageBase64" => crop = Some(v.into_owned()),
                                "x" => x = v.parse().unwrap_or(0),
                                "y" => y = v.parse().unwrap_or(0),
                                "width" => width = v.parse().unwrap_or(0),
                                "height" => height = v.parse().unwrap_or(0),
                                _ => {}
                            }
                        }
                        if token.as_deref() == Some(ctx_token.as_str()) {
                            if let Some(b64) = crop.filter(|s| !s.is_empty()) {
                                if let Ok(guard) = hooks_for_nav.read() {
                                    if let Some(hooks) = guard.as_ref() {
                                        hooks.on_region_captured(&tab_for_nav, &b64, width, height);
                                    }
                                }
                            } else if width > 0 && height > 0 {
                                let app_clone = app_for_nav.clone();
                                let tab_clone = tab_for_nav.clone();
                                let hooks_clone = Arc::clone(&hooks_for_nav);
                                tauri::async_runtime::spawn(async move {
                                    let png_bytes =
                                        capture_webview_png_with_mask(&app_clone, &tab_clone, true)
                                            .await;
                                    let b64 = if png_bytes.is_empty() {
                                        String::new()
                                    } else {
                                        crop_region_to_base64(&png_bytes, x, y, width, height)
                                            .unwrap_or_default()
                                    };
                                    if let Ok(guard) = hooks_clone.read() {
                                        if let Some(hooks) = guard.as_ref() {
                                            hooks.on_region_captured(
                                                &tab_clone, &b64, width, height,
                                            );
                                        }
                                    }
                                });
                            }
                        }
                    } else if nav_url.host_str() == Some("dom-action-result") {
                        let mut token: Option<String> = None;
                        let mut request_id: Option<String> = None;
                        let mut payload: Option<String> = None;
                        for (k, v) in nav_url.query_pairs() {
                            match k.as_ref() {
                                "token" => token = Some(v.into_owned()),
                                "requestId" => request_id = Some(v.into_owned()),
                                "payload" => payload = Some(v.into_owned()),
                                _ => {}
                            }
                        }
                        if token.as_deref() == Some(ctx_token.as_str()) {
                            if let (Some(req_id), Some(json_str)) = (request_id, payload) {
                                if let Ok(parsed_res) =
                                    serde_json::from_str::<DomActionResult>(&json_str)
                                {
                                    if let Ok(mut guard) = pending_actions_for_nav.write() {
                                        if let Some(tx) = guard.remove(&req_id) {
                                            let _ = tx.send(parsed_res);
                                        }
                                    }
                                }
                            }
                        }
                    } else if nav_url.host_str() == Some("dom-diff-result") {
                        let mut token: Option<String> = None;
                        let mut request_id: Option<String> = None;
                        let mut payload: Option<String> = None;
                        for (k, v) in nav_url.query_pairs() {
                            match k.as_ref() {
                                "token" => token = Some(v.into_owned()),
                                "requestId" => request_id = Some(v.into_owned()),
                                "payload" => payload = Some(v.into_owned()),
                                _ => {}
                            }
                        }
                        if token.as_deref() == Some(ctx_token.as_str()) {
                            if let (Some(req_id), Some(json_str)) = (request_id, payload) {
                                if let Ok(parsed_diff) =
                                    serde_json::from_str::<DomDiffSummary>(&json_str)
                                {
                                    if let Ok(mut guard) = pending_diffs_for_nav.write() {
                                        if let Some(tx) = guard.remove(&req_id) {
                                            let _ = tx.send(parsed_diff);
                                        }
                                    }
                                }
                            }
                        }
                    } else if nav_url.host_str() == Some("hitl-resolve") {
                        let mut token: Option<String> = None;
                        let mut task_id: Option<String> = None;
                        let mut action_id: Option<String> = None;
                        let mut decision: Option<String> = None;
                        let mut modified_text: Option<String> = None;
                        let mut reject_reason: Option<String> = None;
                        for (k, v) in nav_url.query_pairs() {
                            match k.as_ref() {
                                "token" => token = Some(v.into_owned()),
                                "taskId" => task_id = Some(v.into_owned()),
                                "actionId" => action_id = Some(v.into_owned()),
                                "decision" => decision = Some(v.into_owned()),
                                "modifiedText" => modified_text = Some(v.into_owned()),
                                "rejectReason" => reject_reason = Some(v.into_owned()),
                                _ => {}
                            }
                        }
                        if token.as_deref() == Some(ctx_token.as_str()) {
                            if let (Some(tid), Some(aid), Some(dec), Ok(guard)) =
                                (task_id, action_id, decision, hooks_for_nav.read())
                            {
                                if let Some(hooks) = guard.as_ref() {
                                    hooks.on_hitl_resolved(
                                        &tid,
                                        &aid,
                                        &dec,
                                        modified_text,
                                        reject_reason,
                                    );
                                }
                            }
                        }
                    } else if nav_url.host_str() == Some("hitl-aborted") {
                        let mut token: Option<String> = None;
                        let mut task_id: Option<String> = None;
                        let mut trigger: Option<String> = None;
                        for (k, v) in nav_url.query_pairs() {
                            match k.as_ref() {
                                "token" => token = Some(v.into_owned()),
                                "taskId" => task_id = Some(v.into_owned()),
                                "trigger" => trigger = Some(v.into_owned()),
                                _ => {}
                            }
                        }
                        if token.as_deref() == Some(ctx_token.as_str()) {
                            if let (Some(tid), Some(trig), Ok(guard)) =
                                (task_id, trigger, hooks_for_nav.read())
                            {
                                if let Some(hooks) = guard.as_ref() {
                                    hooks.on_hitl_aborted_by_user(&tab_for_nav, &tid, &trig);
                                }
                            }
                        }
                    }
                    return false;
                }

                if let Ok(mut hosts) = hosts_for_nav.write() {
                    hosts.insert(
                        tab_for_nav.clone(),
                        nav_url.host_str().unwrap_or_default().to_string(),
                    );
                }

                let _ = app_for_nav.emit(
                    "browser:navigation_updated",
                    serde_json::json!({
                        "tabId": tab_for_nav,
                        "url": nav_url.as_str(),
                        "title": nav_url.host_str().unwrap_or("페이지"),
                        "isLoading": true,
                        "canGoBack": false,
                        "canGoForward": false
                    }),
                );
                true
            })
            .on_page_load(move |_webview, payload| {
                if matches!(payload.event(), PageLoadEvent::Finished) {
                    if let Ok(guard) = hooks_for_load.read() {
                        if let Some(hooks) = guard.as_ref() {
                            hooks.on_navigation_finished(&tab_for_load, payload.url().as_str());
                        }
                    }
                }
            })
            .on_new_window(move |popup_url, _features| {
                let url_str = popup_url.as_str();
                if is_oauth_popup_url(url_str) {
                    NewWindowResponse::Allow
                } else {
                    let _ = app_for_popup.emit(
                        "browser:context_menu_action",
                        serde_json::json!({
                            "tabId": tab_for_popup,
                            "action": "new_tab",
                            "linkUrl": url_str
                        }),
                    );
                    NewWindowResponse::Deny
                }
            })
            .on_web_resource_request(move |req, resp| {
                let current_host = hosts_for_req
                    .read()
                    .ok()
                    .and_then(|m| m.get(&tab_for_req).cloned())
                    .unwrap_or_default();
                let req_url = req.uri().to_string();
                let should_block = hooks_for_req
                    .read()
                    .ok()
                    .and_then(|guard| guard.as_ref().map(|h| h.should_block_request(&req_url, &current_host)))
                    .unwrap_or(false);
                if should_block {
                    *resp.status_mut() = tauri::http::StatusCode::FORBIDDEN;
                    *resp.body_mut() = std::borrow::Cow::Borrowed(&[]);
                }
            });

        let webview = main_win
            .add_child(
                builder,
                LogicalPosition::new(bounds.x, bounds.y),
                LogicalSize::new(bounds.width, bounds.height),
            )
            .map_err(|_| {
                self.notify_crash(webview_id, "웹 페이지 영역을 초기화하지 못했습니다.");
                AppError::browser_webview_crash(
                    "웹 페이지를 여는 중 문제가 발생했습니다. 탭을 다시 불러와 주세요.",
                )
            })?;

        if !visible {
            let _ = webview.hide();
        }
        Ok(())
    }

    async fn navigate_webview(&self, webview_id: &str, url: &str) -> AppResult<()> {
        let parsed = Url::parse(url)
            .map_err(|_| AppError::browser_invalid_url("올바르지 않은 페이지 주소입니다."))?;
        let webview = self.child_webview(webview_id).ok_or_else(|| {
            self.notify_crash(webview_id, "웹 뷰 인스턴스가 예기치 않게 종료되었습니다.");
            AppError::browser_webview_crash(
                "웹 페이지 연결이 끊어졌습니다. 탭을 다시 열어 주세요.",
            )
        })?;

        webview.navigate(parsed).map_err(|_| {
            self.notify_crash(webview_id, "페이지 이동 중 웹 뷰가 응답하지 않습니다.");
            AppError::browser_webview_crash(
                "페이지를 표시하는 중 문제가 발생했습니다. 다시 시도해 주세요.",
            )
        })
    }

    async fn set_webview_bounds(&self, webview_id: &str, bounds: ViewportBounds) -> AppResult<()> {
        if let Some(webview) = self.child_webview(webview_id) {
            webview
                .set_position(LogicalPosition::new(bounds.x, bounds.y))
                .map_err(|_| AppError::internal_toast("화면 위치를 조정할 수 없습니다."))?;
            webview
                .set_size(LogicalSize::new(bounds.width, bounds.height))
                .map_err(|_| AppError::internal_toast("화면 크기를 조정할 수 없습니다."))?;
        }
        Ok(())
    }

    async fn set_webview_visible(&self, webview_id: &str, visible: bool) -> AppResult<()> {
        if let Some(webview) = self.child_webview(webview_id) {
            let res = if visible {
                webview.show()
            } else {
                webview.hide()
            };
            res.map_err(|_| AppError::internal_toast("화면 표시 상태를 변경할 수 없습니다."))?;
        }
        Ok(())
    }

    async fn destroy_webview(&self, webview_id: &str) -> AppResult<()> {
        if let Ok(mut hosts) = self.tab_hosts.write() {
            hosts.remove(webview_id);
        }
        if let Some(webview) = self.child_webview(webview_id) {
            webview
                .close()
                .map_err(|_| AppError::internal_toast("화면 인스턴스를 닫을 수 없습니다."))?;
        }
        Ok(())
    }

    async fn set_zoom(&self, webview_id: &str, zoom_factor: f64) -> AppResult<()> {
        if let Some(webview) = self.child_webview(webview_id) {
            webview
                .set_zoom(zoom_factor)
                .map_err(|_| AppError::internal_toast("화면 확대 배율을 변경할 수 없습니다."))?;
        }
        Ok(())
    }

    async fn history_action(&self, webview_id: &str, action: HistoryAction) -> AppResult<()> {
        let Some(webview) = self.child_webview(webview_id) else {
            return Ok(());
        };
        let script = match action {
            HistoryAction::Back => "window.history.back();",
            HistoryAction::Forward => "window.history.forward();",
            HistoryAction::Reload => "window.location.reload();",
            HistoryAction::Stop => "window.stop();",
        };
        webview
            .eval(script)
            .map_err(|_| AppError::internal_toast("탐색 동작을 실행할 수 없습니다."))
    }

    async fn set_always_on_top(&self, pinned: bool) -> AppResult<()> {
        let win = self.main_window()?;
        win.set_always_on_top(pinned)
            .map_err(|_| AppError::internal_toast("항상 위 고정 상태를 변경할 수 없습니다."))
    }

    async fn set_overlay_window(&self, mode: OverlayMode, opacity: Option<f64>) -> AppResult<()> {
        let Some(overlay) = self.app_handle.get_webview_window("ai_overlay") else {
            log_warn(
                "overlay",
                "clients::webview",
                "ai_overlay 창이 등록되어 있지 않아 상태 변경을 건너뜁니다.",
            );
            return Ok(());
        };

        if mode == OverlayMode::Hidden {
            overlay
                .hide()
                .map_err(|_| AppError::internal_toast("오버레이 창을 숨길 수 없습니다."))?;
            return Ok(());
        }

        let click_through = opacity.is_some_and(|val| val <= 0.15);
        let _ = overlay.set_ignore_cursor_events(click_through);
        overlay
            .show()
            .map_err(|_| AppError::internal_toast("오버레이 창을 표시할 수 없습니다."))?;
        let _ = overlay.emit(
            "ai:overlay_mode_changed",
            serde_json::json!({
                "mode": mode,
                "opacity": opacity.unwrap_or(0.85)
            }),
        );
        log_info(
            "overlay",
            "clients::webview",
            "투명 플로팅 오버레이 창 모드를 전환했습니다.",
        );
        Ok(())
    }

    async fn set_muted(&self, webview_id: &str, muted: bool) -> AppResult<()> {
        if let Some(webview) = self.child_webview(webview_id) {
            let script = format!(
                "document.querySelectorAll('video,audio').forEach(el => {{ el.muted = {muted}; }});"
            );
            let _ = webview.eval(&script);
        }
        Ok(())
    }

    async fn find_in_page(
        &self,
        webview_id: &str,
        query: &str,
        forward: bool,
    ) -> AppResult<(u32, u32)> {
        if let Some(webview) = self.child_webview(webview_id) {
            let escaped = serde_json::to_string(query).unwrap_or_else(|_| "\"\"".to_string());
            let backwards = !forward;
            let script = format!("window.find({escaped}, false, {backwards}, true);");
            let _ = webview.eval(&script);
        }
        Ok((0, 0))
    }

    async fn print_page(&self, webview_id: &str) -> AppResult<()> {
        if let Some(webview) = self.child_webview(webview_id) {
            webview
                .print()
                .map_err(|_| AppError::internal_toast("인쇄 대화상자를 열 수 없습니다."))?;
        }
        Ok(())
    }

    async fn clear_browsing_data(&self, clear_cookies: bool, clear_cache: bool) -> AppResult<()> {
        if !clear_cookies && !clear_cache {
            return Ok(());
        }
        if clear_cookies && !clear_cache {
            let clear_cookie_js = r#"(() => {
  document.cookie.split(';').forEach(c => {
    const name = c.split('=')[0].trim();
    if (name) document.cookie = name + '=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/';
  });
})();"#;
            let tab_ids: Vec<String> = self
                .tab_hosts
                .read()
                .map(|m| m.keys().cloned().collect())
                .unwrap_or_default();
            for id in tab_ids {
                if let Some(wv) = self.child_webview(&id) {
                    let _ = wv.eval(clear_cookie_js);
                }
            }
            return Ok(());
        }

        if let Some(main_webview) = self.app_handle.get_webview("main") {
            let _ = main_webview.clear_all_browsing_data();
        }
        Ok(())
    }

    async fn sync_boost_scripts(&self, boosts: &[BoostScriptEntry]) -> AppResult<()> {
        let enabled_only: Vec<BoostScriptEntry> =
            boosts.iter().filter(|b| b.is_enabled).cloned().collect();
        if let Ok(mut guard) = self.boosts.write() {
            *guard = enabled_only;
        }
        let script = build_boost_injection_script(&self.boosts);
        let tab_ids: Vec<String> = self
            .tab_hosts
            .read()
            .map(|m| m.keys().cloned().collect())
            .unwrap_or_default();
        for id in tab_ids {
            if let Some(wv) = self.child_webview(&id) {
                let _ = wv.eval(&script);
            }
        }
        Ok(())
    }

    async fn get_page_html(&self, _webview_id: &str) -> AppResult<String> {
        Ok(String::new())
    }

    async fn collect_dom_context(&self, webview_id: &str) -> AppResult<RawDomContext> {
        if let Some(wv) = self.child_webview(webview_id) {
            let req_id = Uuid::new_v4().to_string();
            let (tx, rx) = tokio::sync::oneshot::channel();
            if let Ok(mut guard) = self.pending_dom_collect.write() {
                guard.insert(req_id.clone(), tx);
            }
            let script = format!("window.__GLANCE_COLLECT_API__?.sendDomToHost?.(\"{req_id}\");");
            if wv.eval(&script).is_ok() {
                if let Ok(Ok(dom)) =
                    tokio::time::timeout(std::time::Duration::from_millis(500), rx).await
                {
                    if !dom.url.is_empty() {
                        if let Ok(mut urls) = self.last_collected_urls.write() {
                            urls.insert(webview_id.to_string(), dom.url.clone());
                        }
                    }
                    return Ok(dom);
                }
            }
            if let Ok(mut guard) = self.pending_dom_collect.write() {
                guard.remove(&req_id);
            }
        }

        let host = self
            .tab_hosts
            .read()
            .ok()
            .and_then(|m| m.get(webview_id).cloned())
            .unwrap_or_default();
        Ok(RawDomContext {
            url: if host.is_empty() {
                String::new()
            } else {
                format!("https://{host}/")
            },
            title: host,
            ..Default::default()
        })
    }

    async fn capture_screenshot_png(&self, webview_id: &str, apply_mask: bool) -> AppResult<Vec<u8>> {
        Ok(capture_webview_png_with_mask(&self.app_handle, webview_id, apply_mask).await)
    }

    async fn evaluate_dom_diff(
        &self,
        webview_id: &str,
        previous_body: &str,
    ) -> AppResult<DomDiffSummary> {
        if let Some(wv) = self.child_webview(webview_id) {
            let req_id = Uuid::new_v4().to_string();
            let (tx, rx) = tokio::sync::oneshot::channel();
            if let Ok(mut guard) = self.pending_dom_diffs.write() {
                guard.insert(req_id.clone(), tx);
            }
            let prev_url = self
                .last_collected_urls
                .read()
                .ok()
                .and_then(|m| m.get(webview_id).cloned())
                .unwrap_or_default();
            let prev_json = serde_json::to_string(&serde_json::json!({
                "url": prev_url,
                "bodyText": previous_body,
                "activeId": ""
            }))
            .unwrap_or_else(|_| "{}".to_string());
            let prev_arg = serde_json::to_string(&prev_json).unwrap_or_else(|_| "\"{}\"".into());
            let script = format!(
                "window.__GLANCE_AGENT_API__?.evaluateDomDiff?.(\"{req_id}\", {prev_arg});"
            );
            if wv.eval(&script).is_ok() {
                if let Ok(Ok(diff)) =
                    tokio::time::timeout(std::time::Duration::from_millis(500), rx).await
                {
                    return Ok(diff);
                }
            }
            if let Ok(mut guard) = self.pending_dom_diffs.write() {
                guard.remove(&req_id);
            }
        }
        Ok(DomDiffSummary {
            url_changed: false,
            new_alerts: Vec::new(),
            focus_changed: false,
            summary: "화면 변화 없음".to_string(),
        })
    }

    async fn execute_dom_action(
        &self,
        webview_id: &str,
        action: DomActionRequest,
    ) -> AppResult<DomActionResult> {
        let Some(wv) = self.child_webview(webview_id) else {
            return Err(AppError::internal_toast("대상 웹뷰를 찾을 수 없습니다."));
        };
        let req_id = Uuid::new_v4().to_string();
        let (tx, rx) = tokio::sync::oneshot::channel();
        if let Ok(mut guard) = self.pending_dom_actions.write() {
            guard.insert(req_id.clone(), tx);
        }
        let action_json = serde_json::to_string(&action)
            .map_err(|_| AppError::internal_toast("동작 요청을 직렬화할 수 없습니다."))?;
        let script = format!(
            "window.__GLANCE_AGENT_API__?.executeDomAction?.(\"{req_id}\", {action_json});"
        );
        wv.eval(&script)
            .map_err(|_| AppError::internal_toast("웹뷰 동작 스크립트를 실행할 수 없습니다."))?;

        let wait_ms = if action.tool_name == "wait_for" {
            action.timeout_ms.unwrap_or(5000).min(20_000) + 500
        } else {
            4600
        };
        let res = tokio::time::timeout(std::time::Duration::from_millis(wait_ms), rx).await;
        if let Ok(mut guard) = self.pending_dom_actions.write() {
            guard.remove(&req_id);
        }
        match res {
            Ok(Ok(r)) => Ok(r),
            Ok(Err(_)) => Ok(DomActionResult {
                ok: false,
                error: Some("웹뷰 동작 결과를 수신하지 못했습니다.".to_string()),
                ..Default::default()
            }),
            Err(_) => Err(AppError::ai_inline_timeout()),
        }
    }

    async fn show_ai_cursor(
        &self,
        webview_id: &str,
        x: i32,
        y: i32,
        action_type: &str,
        target_label: Option<&str>,
    ) -> AppResult<()> {
        if let Some(wv) = self.child_webview(webview_id) {
            let label_json = serde_json::to_string(&target_label).unwrap_or_else(|_| "null".into());
            let action_json = serde_json::to_string(action_type).unwrap_or_else(|_| "\"move\"".into());
            let script = format!(
                "window.__GLANCE_AGENT_API__?.showCursor?.({x}, {y}, {action_json}, {label_json});"
            );
            let _ = wv.eval(&script);
        }
        Ok(())
    }

    async fn show_hitl_popover(
        &self,
        webview_id: &str,
        payload: HitlPopoverRequest,
    ) -> AppResult<()> {
        if let Some(wv) = self.child_webview(webview_id) {
            let json = serde_json::to_string(&payload)
                .map_err(|_| AppError::internal_toast("승인 카드 데이터를 직렬화할 수 없습니다."))?;
            let script = format!("window.__GLANCE_AGENT_API__?.showHitlPopover?.({json});");
            let _ = wv.eval(&script);
        }
        Ok(())
    }

    async fn clear_ai_overlays(&self, webview_id: &str) -> AppResult<()> {
        if let Some(wv) = self.child_webview(webview_id) {
            let _ = wv.eval("window.__GLANCE_AGENT_API__?.clearOverlays?.();");
        }
        Ok(())
    }
}

fn build_boost_injection_script(boosts: &Arc<RwLock<Vec<BoostScriptEntry>>>) -> String {
    let entries = boosts
        .read()
        .map(|g| {
            g.iter()
                .filter(|b| b.is_enabled)
                .cloned()
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let json = serde_json::to_string(&entries).unwrap_or_else(|_| "[]".to_string());
    format!(
        r#"(() => {{
  const boosts = {json};
  const applyBoosts = () => {{
    document.querySelectorAll('style[data-glance-boost="1"]').forEach(el => el.remove());
    if (!window.__GLANCE_APPLIED_BOOSTS__) {{
      window.__GLANCE_APPLIED_BOOSTS__ = new Set();
    }}
    const host = (window.location.hostname || '').toLowerCase();
    for (const b of boosts) {{
      const p = (b.domainPattern || '').toLowerCase().trim();
      if (!p) continue;
      const matched = p.startsWith('*.')
        ? (host === p.slice(2) || host.endsWith('.' + p.slice(2)))
        : (host === p || host.endsWith('.' + p));
      if (!matched) continue;
      if (b.customCss) {{
        const style = document.createElement('style');
        style.setAttribute('data-glance-boost', '1');
        style.textContent = b.customCss;
        (document.head || document.documentElement)?.appendChild(style);
      }}
      if (b.customJs) {{
        const jsKey = p + ':' + b.customJs;
        if (!window.__GLANCE_APPLIED_BOOSTS__.has(jsKey)) {{
          window.__GLANCE_APPLIED_BOOSTS__.add(jsKey);
          try {{ new Function(b.customJs)(); }} catch (_) {{}}
        }}
      }}
    }}
  }};
  if (document.head || document.documentElement) {{
    applyBoosts();
  }} else {{
    window.addEventListener('DOMContentLoaded', applyBoosts, {{ once: true }});
  }}
}})();"#
    )
}

fn is_oauth_popup_url(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    lower.contains("oauth")
        || lower.contains("accounts.google.com")
        || lower.contains("login.microsoftonline.com")
        || lower.contains("github.com/login")
        || lower.contains("appleid.apple.com")
}

/// 단위 테스트용 Mock WebView/Overlay 컨트롤러입니다.
#[derive(Debug, Clone, Default)]
pub struct MockWebviewEntry {
    pub url: String,
    pub bounds: Option<ViewportBounds>,
    pub visible: bool,
    pub zoom: f64,
    pub muted: bool,
    pub last_history_action: Option<HistoryAction>,
}

#[derive(Default)]
pub struct MockWebviewController {
    pub webviews: Mutex<HashMap<String, MockWebviewEntry>>,
    pub always_on_top: Mutex<bool>,
    pub overlay_mode: Mutex<Option<(OverlayMode, Option<f64>)>>,
    pub printed_tabs: Mutex<Vec<String>>,
    pub cleared_browsing_data_calls: Mutex<Vec<(bool, bool)>>,
    pub synced_boosts: Mutex<Vec<BoostScriptEntry>>,
    pub mock_html_by_tab: Mutex<HashMap<String, String>>,
    pub mock_dom_by_tab: Mutex<HashMap<String, RawDomContext>>,
    pub mock_screenshots_by_tab: Mutex<HashMap<String, Vec<u8>>>,
    pub mask_applied_tabs: Mutex<Vec<String>>,
    pub mock_action_results: Mutex<Vec<DomActionResult>>,
    pub mock_dom_diff_override: Mutex<Option<DomDiffSummary>>,
    pub mock_action_delay_ms: Mutex<u64>,
    pub mock_last_urls: Mutex<HashMap<String, String>>,
    pub recorded_actions: Mutex<Vec<(String, DomActionRequest)>>,
    pub cursor_events: Mutex<Vec<(String, i32, i32, String)>>,
    pub hitl_popovers: Mutex<Vec<HitlPopoverRequest>>,
    pub cleared_overlay_tabs: Mutex<Vec<String>>,
}

impl MockWebviewController {
    pub fn get_entry(&self, id: &str) -> Option<MockWebviewEntry> {
        self.webviews.lock().ok().and_then(|m| m.get(id).cloned())
    }
}

#[async_trait]
impl WebviewController for MockWebviewController {
    async fn ensure_tab_webview(
        &self,
        webview_id: &str,
        url: &str,
        bounds: ViewportBounds,
        visible: bool,
    ) -> AppResult<()> {
        let mut guard = self
            .webviews
            .lock()
            .map_err(|_| AppError::internal_toast("웹뷰 상태를 기록할 수 없습니다."))?;
        guard.insert(
            webview_id.to_string(),
            MockWebviewEntry {
                url: url.to_string(),
                bounds: Some(bounds),
                visible,
                zoom: 1.0,
                muted: false,
                last_history_action: None,
            },
        );
        Ok(())
    }

    async fn navigate_webview(&self, webview_id: &str, url: &str) -> AppResult<()> {
        let mut guard = self
            .webviews
            .lock()
            .map_err(|_| AppError::internal_toast("웹뷰 상태를 기록할 수 없습니다."))?;
        if let Some(entry) = guard.get_mut(webview_id) {
            entry.url = url.to_string();
        }
        Ok(())
    }

    async fn set_webview_bounds(&self, webview_id: &str, bounds: ViewportBounds) -> AppResult<()> {
        let mut guard = self
            .webviews
            .lock()
            .map_err(|_| AppError::internal_toast("웹뷰 상태를 기록할 수 없습니다."))?;
        if let Some(entry) = guard.get_mut(webview_id) {
            entry.bounds = Some(bounds);
        }
        Ok(())
    }

    async fn set_webview_visible(&self, webview_id: &str, visible: bool) -> AppResult<()> {
        let mut guard = self
            .webviews
            .lock()
            .map_err(|_| AppError::internal_toast("웹뷰 상태를 기록할 수 없습니다."))?;
        if let Some(entry) = guard.get_mut(webview_id) {
            entry.visible = visible;
        }
        Ok(())
    }

    async fn destroy_webview(&self, webview_id: &str) -> AppResult<()> {
        let mut guard = self
            .webviews
            .lock()
            .map_err(|_| AppError::internal_toast("웹뷰 상태를 기록할 수 없습니다."))?;
        guard.remove(webview_id);
        Ok(())
    }

    async fn set_zoom(&self, webview_id: &str, zoom_factor: f64) -> AppResult<()> {
        let mut guard = self
            .webviews
            .lock()
            .map_err(|_| AppError::internal_toast("웹뷰 상태를 기록할 수 없습니다."))?;
        if let Some(entry) = guard.get_mut(webview_id) {
            entry.zoom = zoom_factor;
        }
        Ok(())
    }

    async fn history_action(&self, webview_id: &str, action: HistoryAction) -> AppResult<()> {
        let mut guard = self
            .webviews
            .lock()
            .map_err(|_| AppError::internal_toast("웹뷰 상태를 기록할 수 없습니다."))?;
        if let Some(entry) = guard.get_mut(webview_id) {
            entry.last_history_action = Some(action);
        }
        Ok(())
    }

    async fn set_always_on_top(&self, pinned: bool) -> AppResult<()> {
        let mut guard = self
            .always_on_top
            .lock()
            .map_err(|_| AppError::internal_toast("창 고정 상태를 기록할 수 없습니다."))?;
        *guard = pinned;
        Ok(())
    }

    async fn set_overlay_window(&self, mode: OverlayMode, opacity: Option<f64>) -> AppResult<()> {
        let mut guard = self
            .overlay_mode
            .lock()
            .map_err(|_| AppError::internal_toast("오버레이 상태를 기록할 수 없습니다."))?;
        *guard = Some((mode, opacity));
        Ok(())
    }

    async fn set_muted(&self, webview_id: &str, muted: bool) -> AppResult<()> {
        let mut guard = self
            .webviews
            .lock()
            .map_err(|_| AppError::internal_toast("음소거 상태를 기록할 수 없습니다."))?;
        if let Some(entry) = guard.get_mut(webview_id) {
            entry.muted = muted;
        }
        Ok(())
    }

    async fn find_in_page(
        &self,
        _webview_id: &str,
        query: &str,
        _forward: bool,
    ) -> AppResult<(u32, u32)> {
        if query.trim().is_empty() {
            Ok((0, 0))
        } else {
            Ok((1, 3))
        }
    }

    async fn print_page(&self, webview_id: &str) -> AppResult<()> {
        if let Ok(mut guard) = self.printed_tabs.lock() {
            guard.push(webview_id.to_string());
        }
        Ok(())
    }

    async fn clear_browsing_data(&self, clear_cookies: bool, clear_cache: bool) -> AppResult<()> {
        if let Ok(mut guard) = self.cleared_browsing_data_calls.lock() {
            guard.push((clear_cookies, clear_cache));
        }
        Ok(())
    }

    async fn sync_boost_scripts(&self, boosts: &[BoostScriptEntry]) -> AppResult<()> {
        let enabled_only: Vec<BoostScriptEntry> =
            boosts.iter().filter(|b| b.is_enabled).cloned().collect();
        if let Ok(mut guard) = self.synced_boosts.lock() {
            *guard = enabled_only;
        }
        Ok(())
    }

    async fn get_page_html(&self, webview_id: &str) -> AppResult<String> {
        let html = self
            .mock_html_by_tab
            .lock()
            .ok()
            .and_then(|m| m.get(webview_id).cloned())
            .unwrap_or_default();
        Ok(html)
    }

    async fn collect_dom_context(&self, webview_id: &str) -> AppResult<RawDomContext> {
        let dom = self
            .mock_dom_by_tab
            .lock()
            .ok()
            .and_then(|m| m.get(webview_id).cloned())
            .ok_or_else(|| AppError::internal_toast("페이지 컨텍스트를 수집할 수 없습니다."))?;
        if !dom.url.is_empty() {
            if let Ok(mut urls) = self.mock_last_urls.lock() {
                urls.insert(webview_id.to_string(), dom.url.clone());
            }
        }
        Ok(dom)
    }

    async fn capture_screenshot_png(&self, webview_id: &str, apply_mask: bool) -> AppResult<Vec<u8>> {
        if apply_mask {
            if let Ok(mut guard) = self.mask_applied_tabs.lock() {
                guard.push(webview_id.to_string());
            }
        }
        let bytes = self
            .mock_screenshots_by_tab
            .lock()
            .ok()
            .and_then(|m| m.get(webview_id).cloned())
            .unwrap_or_default();
        Ok(bytes)
    }

    async fn evaluate_dom_diff(
        &self,
        webview_id: &str,
        previous_body: &str,
    ) -> AppResult<DomDiffSummary> {
        if let Ok(mut ov) = self.mock_dom_diff_override.lock() {
            if let Some(diff) = ov.take() {
                return Ok(diff);
            }
        }
        let prev_url = self
            .mock_last_urls
            .lock()
            .ok()
            .and_then(|m| m.get(webview_id).cloned())
            .unwrap_or_default();
        let current = self.collect_dom_context(webview_id).await.unwrap_or_default();
        let url_changed = !prev_url.is_empty() && !current.url.is_empty() && prev_url != current.url;
        let changed = current.body_text != previous_body;
        Ok(DomDiffSummary {
            url_changed,
            new_alerts: Vec::new(),
            focus_changed: changed,
            summary: if url_changed || changed {
                "화면 내용이 변경되었습니다.".to_string()
            } else {
                "화면 변화가 없습니다.".to_string()
            },
        })
    }

    async fn execute_dom_action(
        &self,
        webview_id: &str,
        action: DomActionRequest,
    ) -> AppResult<DomActionResult> {
        let delay = self.mock_action_delay_ms.lock().map(|g| *g).unwrap_or(0);
        if delay > 0 {
            tokio::time::sleep(std::time::Duration::from_millis(delay)).await;
        }
        let input_len = action.text.as_ref().map(|t| t.chars().count());
        if let Ok(mut rec) = self.recorded_actions.lock() {
            rec.push((webview_id.to_string(), action));
        }
        if let Ok(mut queue) = self.mock_action_results.lock() {
            if !queue.is_empty() {
                return Ok(queue.remove(0));
            }
        }
        Ok(DomActionResult {
            ok: true,
            error: None,
            input_length: input_len,
            x: Some(120),
            y: Some(240),
        })
    }

    async fn show_ai_cursor(
        &self,
        webview_id: &str,
        x: i32,
        y: i32,
        action_type: &str,
        _target_label: Option<&str>,
    ) -> AppResult<()> {
        if let Ok(mut guard) = self.cursor_events.lock() {
            guard.push((webview_id.to_string(), x, y, action_type.to_string()));
        }
        Ok(())
    }

    async fn show_hitl_popover(
        &self,
        _webview_id: &str,
        payload: HitlPopoverRequest,
    ) -> AppResult<()> {
        if let Ok(mut guard) = self.hitl_popovers.lock() {
            guard.push(payload);
        }
        Ok(())
    }

    async fn clear_ai_overlays(&self, webview_id: &str) -> AppResult<()> {
        if let Ok(mut guard) = self.cleared_overlay_tabs.lock() {
            guard.push(webview_id.to_string());
        }
        Ok(())
    }
}

async fn capture_webview_png_with_mask(
    app_handle: &AppHandle,
    webview_id: &str,
    apply_mask: bool,
) -> Vec<u8> {
    if apply_mask {
        if let Some(wv) = app_handle.get_webview(webview_id) {
            let _ = wv.eval("window.__GLANCE_COLLECT_API__?.showCaptureMask?.(50);");
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    }
    Vec::new()
}

pub fn crop_region_to_base64(
    png_bytes: &[u8],
    x: u32,
    y: u32,
    width: u32,
    height: u32,
) -> AppResult<String> {
    use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
    let jpeg = crate::shared::image_codec::crop_region_jpeg(png_bytes, x, y, width, height)?;
    Ok(BASE64.encode(jpeg))
}

#[cfg(test)]
mod tests {
    use super::crop_region_to_base64;
    use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
    use image::{ImageFormat, RgbaImage};
    use std::io::Cursor;

    #[test]
    fn 영역_좌표_크롭_후_base64_인코딩을_검증한다() {
        let img = RgbaImage::new(400, 300);
        let mut png_buf = Cursor::new(Vec::new());
        assert!(img.write_to(&mut png_buf, ImageFormat::Png).is_ok());

        let Ok(b64) = crop_region_to_base64(png_buf.get_ref(), 20, 30, 120, 80) else {
            panic!("영역 크롭 Base64 변환 실패");
        };
        assert!(!b64.is_empty());
        let Ok(decoded_jpeg) = BASE64.decode(b64) else {
            panic!("Base64 디코딩 실패");
        };
        let Ok(decoded_img) = image::load_from_memory(&decoded_jpeg) else {
            panic!("JPEG 디코딩 실패");
        };
        assert_eq!((decoded_img.width(), decoded_img.height()), (120, 80));
    }
}
