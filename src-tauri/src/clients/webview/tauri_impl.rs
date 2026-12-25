use async_trait::async_trait;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, RwLock};

static OVERLAY_ACTIVE: AtomicBool = AtomicBool::new(false);

/// `ai_overlay` 창이 논리적으로 활성(표시 중) 상태인지 반환합니다.
pub fn is_overlay_active() -> bool {
    OVERLAY_ACTIVE.load(Ordering::Relaxed)
}

/// `ai_overlay` 창의 논리적 활성 상태를 갱신합니다.
pub fn set_overlay_active(active: bool) {
    OVERLAY_ACTIVE.store(active, Ordering::Relaxed);
}

/// 지정한 창(`main` / `ai_overlay` 등)을 포그라운드로 올리고 웹뷰 포커스(`Webview::set_focus`)까지 동기화한다.
fn focus_webview_window_programmatic(app_handle: &AppHandle, label: &str) {
    if let Some(win) = app_handle.get_window(label) {
        #[cfg(windows)]
        if let Ok(hwnd) = win.hwnd() {
            let raw = hwnd.0 as isize;
            unsafe {
                windows_sys::Win32::UI::WindowsAndMessaging::SetForegroundWindow(raw as _);
            }
        }
        let _ = win.set_focus();
    }
    if let Some(wv) = app_handle.get_webview(label) {
        let _ = wv.set_focus();
        let _ = wv.eval("window.focus();");
    }
}
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Url, WebviewBuilder, WebviewUrl};
use uuid::Uuid;

use super::{
    BoostScriptEntry, DomActionRequest, DomActionResult, DomDiffSummary, HistoryAction,
    HitlPopoverRequest, OverlayMode, RawDomContext, ViewportBounds, WebviewController,
    WebviewRuntimeHooks,
};
use crate::shared::error::{AppError, AppResult};
use crate::shared::logger::{log_info, log_warn};

const CONTEXT_MENU_SCRIPT_TEMPLATE: &str = include_str!("../../../scripts/context_menu.js");
const CONTEXT_COLLECT_SCRIPT_TEMPLATE: &str = include_str!("../../../scripts/context_collect.js");
const AGENT_CURSOR_HITL_SCRIPT_TEMPLATE: &str = include_str!("../../../scripts/agent_cursor_hitl.js");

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
    resolved_theme: Arc<RwLock<String>>,
    webview_create_lock: tokio::sync::Mutex<()>,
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
            resolved_theme: Arc::new(RwLock::new("light".to_string())),
            webview_create_lock: tokio::sync::Mutex::new(()),
        }
    }

    /// 앱 해석 테마(`"light" | "dark"`)를 갱신하고 모든 창 및 이미 열린 자식 WebView2 Shadow DOM에 즉시 전파합니다.
    pub fn apply_resolved_theme(&self, theme: &str) {
        let safe_theme = if theme.eq_ignore_ascii_case("dark") {
            "dark"
        } else {
            "light"
        };
        if let Ok(mut guard) = self.resolved_theme.write() {
            *guard = safe_theme.to_string();
        }
        let _ = self.app_handle.emit(
            "settings:resolved_theme_changed",
            serde_json::json!({ "resolvedTheme": safe_theme }),
        );
        let script = format!(
            "window.__GLANCE_SET_THEME__ && window.__GLANCE_SET_THEME__('{safe_theme}');"
        );
        let bg_color = if safe_theme == "dark" {
            tauri::window::Color(20, 20, 19, 255)
        } else {
            tauri::window::Color(244, 244, 242, 255)
        };
        for (label, wv) in self.app_handle.webviews() {
            if matches!(
                label.as_str(),
                "main" | "dock" | "ai_overlay" | "split_bar_left" | "split_bar_right" | "fx_overlay"
            ) {
                continue;
            }
            let _ = wv.set_background_color(Some(bg_color));
            let _ = wv.eval(&script);
        }
    }

    fn current_theme(&self) -> String {
        self.resolved_theme
            .read()
            .map(|g| g.clone())
            .unwrap_or_else(|_| "light".to_string())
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

const HEADER_HEIGHT_PX: f64 = 28.0;

/// 메인 창 최상단 28px 어댑티브 앱 헤더 아래에 자식 웹뷰를 정렬한다.
fn offset_below_header(bounds: ViewportBounds) -> ViewportBounds {
    let y = if bounds.y < HEADER_HEIGHT_PX {
        HEADER_HEIGHT_PX
    } else {
        bounds.y
    };
    let delta = (y - bounds.y).max(0.0);
    ViewportBounds {
        x: bounds.x,
        y,
        width: bounds.width.max(1.0),
        height: (bounds.height - delta).max(1.0),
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
    ) -> AppResult<bool> {
        let bounds = offset_below_header(bounds);
        let _create_guard = self.webview_create_lock.lock().await;
        if let Some(existing) = self.child_webview(webview_id) {
            let _ = existing.set_position(LogicalPosition::new(bounds.x, bounds.y));
            let _ = existing.set_size(LogicalSize::new(bounds.width, bounds.height));
            if visible {
                let _ = existing.show();
            } else {
                let _ = existing.hide();
            }
            return Ok(false);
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
        let initial_theme = self.current_theme();
        let boost_script = build_boost_injection_script(&self.boosts);
        let init_script = format!(
            "{}\n{}\n{}\n{}\n{}",
            CONTEXT_MENU_SCRIPT_TEMPLATE
                .replace("__GLANCE_CTX_TOKEN__", &ctx_token)
                .replace("__GLANCE_THEME__", &initial_theme),
            CONTEXT_COLLECT_SCRIPT_TEMPLATE
                .replace("__GLANCE_CTX_TOKEN__", &ctx_token)
                .replace("__GLANCE_THEME__", &initial_theme),
            AGENT_CURSOR_HITL_SCRIPT_TEMPLATE
                .replace("__GLANCE_CTX_TOKEN__", &ctx_token)
                .replace("__GLANCE_THEME__", &initial_theme),
            SHORTCUT_FORWARD_SCRIPT_TEMPLATE.replace("__GLANCE_CTX_TOKEN__", &ctx_token),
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
        let ctx_token_for_load = ctx_token.clone();
        let theme_for_load = Arc::clone(&self.resolved_theme);

        let app_for_popup = self.app_handle.clone();
        let app_for_req = self.app_handle.clone();
        let tab_for_popup = webview_id.to_string();

        let hooks_for_req = Arc::clone(&self.hooks);
        let hosts_for_req = Arc::clone(&self.tab_hosts);
        let tab_for_req = webview_id.to_string();
        let ctx_token_for_req = ctx_token.clone();
        let hooks_for_dl = Arc::clone(&self.hooks);
        let tab_for_dl = webview_id.to_string();
        let initial_bg = if self.current_theme() == "dark" {
            tauri::window::Color(20, 20, 19, 255)
        } else {
            tauri::window::Color(244, 244, 242, 255)
        };

        let builder = WebviewBuilder::new(webview_id, WebviewUrl::External(parsed))
            .background_color(initial_bg)
            .initialization_script(&init_script)
            .on_navigation(move |nav_url| {
                if nav_url.scheme() == "glance-cmd" {
                    if nav_url.host_str() == Some("context-menu") {
                        let mut token: Option<String> = None;
                        let mut action: Option<String> = None;
                        let mut link_url: Option<String> = None;
                        let mut image_url: Option<String> = None;
                        let mut selected_text: Option<String> = None;
                        for (k, v) in nav_url.query_pairs() {
                            match k.as_ref() {
                                "token" => token = Some(v.into_owned()),
                                "action" => action = Some(v.into_owned()),
                                "linkUrl" => link_url = Some(v.into_owned()),
                                "imageUrl" => image_url = Some(v.into_owned()),
                                "selectedText" => selected_text = Some(v.into_owned()),
                                _ => {}
                            }
                        }
                        if token.as_deref() == Some(ctx_token.as_str()) {
                            if let (Some(act), Ok(guard)) = (action, hooks_for_nav.read()) {
                                if let Some(hooks) = guard.as_ref() {
                                    if act == "ask_ai" {
                                        if let Some(sel) = selected_text
                                            .map(|s| s.trim().chars().take(500).collect::<String>())
                                            .filter(|s| !s.is_empty())
                                        {
                                            hooks.on_selection_asked(&tab_for_nav, &sel);
                                        }
                                    } else {
                                        hooks.on_context_menu_action(
                                            &tab_for_nav,
                                            &act,
                                            link_url,
                                            image_url,
                                        );
                                    }
                                }
                            }
                        }
                    } else if nav_url.host_str() == Some("dismiss-ephemeral") {
                        let mut token: Option<String> = None;
                        for (k, v) in nav_url.query_pairs() {
                            if k.as_ref() == "token" {
                                token = Some(v.into_owned());
                            }
                        }
                        if token.as_deref() == Some(ctx_token.as_str()) {
                            let _ = app_for_nav.emit(
                                "ui:dismiss_ephemeral",
                                serde_json::json!({ "source": format!("webview:{tab_for_nav}") }),
                            );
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
                    } else if nav_url.host_str() == Some("shortcut") {
                        let mut token: Option<String> = None;
                        let mut key: Option<String> = None;
                        let mut ctrl_key = false;
                        let mut shift_key = false;
                        for (k, v) in nav_url.query_pairs() {
                            match k.as_ref() {
                                "token" => token = Some(v.into_owned()),
                                "key" => key = Some(v.into_owned()),
                                "ctrl" => ctrl_key = v == "true",
                                "shift" => shift_key = v == "true",
                                _ => {}
                            }
                        }
                        if token.as_deref() == Some(ctx_token.as_str()) {
                            if let Some(k) = key {
                                let _ = app_for_nav.emit(
                                    "browser:shortcut_forwarded",
                                    serde_json::json!({
                                        "key": k,
                                        "ctrlKey": ctrl_key,
                                        "shiftKey": shift_key,
                                    }),
                                );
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
                    } else if nav_url.host_str() == Some("page-title") {
                        let mut token: Option<String> = None;
                        let mut title: Option<String> = None;
                        let mut page_url: Option<String> = None;
                        for (k, v) in nav_url.query_pairs() {
                            match k.as_ref() {
                                "token" => token = Some(v.into_owned()),
                                "title" => title = Some(v.into_owned()),
                                "url" => page_url = Some(v.into_owned()),
                                _ => {}
                            }
                        }
                        if token.as_deref() == Some(ctx_token.as_str()) {
                            if let (Some(t), Ok(guard)) = (title, hooks_for_nav.read()) {
                                if let Some(hooks) = guard.as_ref() {
                                    hooks.on_page_title_updated(
                                        &tab_for_nav,
                                        page_url.as_deref().unwrap_or(""),
                                        &t,
                                    );
                                }
                            }
                        }
                    } else if nav_url.host_str() == Some("theme-color") {
                        let mut token: Option<String> = None;
                        let mut color = String::new();
                        for (k, v) in nav_url.query_pairs() {
                            match k.as_ref() {
                                "token" => token = Some(v.into_owned()),
                                "color" => color = v.into_owned(),
                                _ => {}
                            }
                        }
                        if token.as_deref() == Some(ctx_token.as_str()) {
                            let _ = app_for_nav.emit(
                                "browser:theme_color_changed",
                                serde_json::json!({
                                    "tabId": tab_for_nav,
                                    "themeColor": color,
                                }),
                            );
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

                if let Ok(guard) = hooks_for_nav.read() {
                    if let Some(hooks) = guard.as_ref() {
                        hooks.on_navigation_started(&tab_for_nav, nav_url.as_str());
                        return true;
                    }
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
            .on_page_load(move |webview, payload| {
                if matches!(payload.event(), PageLoadEvent::Finished) {
                    if let Ok(guard) = hooks_for_load.read() {
                        if let Some(hooks) = guard.as_ref() {
                            hooks.on_navigation_finished(&tab_for_load, payload.url().as_str());
                        }
                    }
                    let title_script = format!(
                        r#"(function(){{
  var tok = '{tok}';
  var send = function(){{
    var t = (document.title || '').trim();
    if (!t) return;
    if (window.__GLANCE_LAST_TITLE__ === t && window.__GLANCE_LAST_URL__ === window.location.href) return;
    window.__GLANCE_LAST_TITLE__ = t;
    window.__GLANCE_LAST_URL__ = window.location.href;
    window.location.href = 'glance-cmd://page-title?token=' + encodeURIComponent(tok) + '&title=' + encodeURIComponent(t) + '&url=' + encodeURIComponent(window.location.href);
  }};
  send();
  if (!window.__GLANCE_TITLE_OBS__) {{
    window.__GLANCE_TITLE_OBS__ = true;
    var target = document.querySelector('title') || document.head || document.documentElement;
    if (target && typeof MutationObserver !== 'undefined') {{
      new MutationObserver(function(){{ send(); }}).observe(target, {{ childList: true, subtree: true, characterData: true }});
    }}
  }}
}})();"#,
                        tok = ctx_token_for_load
                    );
                    let _ = webview.eval(&title_script);
                    let current_theme = theme_for_load
                        .read()
                        .map(|g| g.clone())
                        .unwrap_or_else(|_| "light".to_string());
                    let theme_script = format!(
                        "window.__GLANCE_SET_THEME__ && window.__GLANCE_SET_THEME__('{current_theme}'); window.__GLANCE_REPORT_THEME_COLOR__ && window.__GLANCE_REPORT_THEME_COLOR__(true);"
                    );
                    let _ = webview.eval(&theme_script);
                    if let Ok(guard) = hooks_for_load.read() {
                        if let Some(hooks) = guard.as_ref() {
                            hooks.on_capture_thumbnail_requested(&tab_for_load);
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
                let req_url = req.uri().to_string();
                if req_url.starts_with("https://glance-cmd.invalid/context-menu") {
                    if let Ok(parsed_req) = Url::parse(&req_url) {
                        let mut token: Option<String> = None;
                        let mut action: Option<String> = None;
                        let mut link_url: Option<String> = None;
                        let mut image_url: Option<String> = None;
                        let mut selected_text: Option<String> = None;
                        for (k, v) in parsed_req.query_pairs() {
                            match k.as_ref() {
                                "token" => token = Some(v.into_owned()),
                                "action" => action = Some(v.into_owned()),
                                "linkUrl" => link_url = Some(v.into_owned()),
                                "imageUrl" => image_url = Some(v.into_owned()),
                                "selectedText" => selected_text = Some(v.into_owned()),
                                _ => {}
                            }
                        }
                        if token.as_deref() == Some(ctx_token_for_req.as_str()) {
                            if let (Some(act), Ok(guard)) = (action, hooks_for_req.read()) {
                                if let Some(hooks) = guard.as_ref() {
                                    if act == "ask_ai" {
                                        if let Some(sel) = selected_text
                                            .map(|s| s.trim().chars().take(500).collect::<String>())
                                            .filter(|s| !s.is_empty())
                                        {
                                            hooks.on_selection_asked(&tab_for_req, &sel);
                                        }
                                    } else {
                                        hooks.on_context_menu_action(
                                            &tab_for_req,
                                            &act,
                                            link_url,
                                            image_url,
                                        );
                                    }
                                }
                            }
                        }
                    }
                    *resp.status_mut() = tauri::http::StatusCode::NO_CONTENT;
                    *resp.body_mut() = std::borrow::Cow::Borrowed(&[]);
                    return;
                }
                if req_url.starts_with("https://glance-theme.invalid/") {
                    if let Ok(parsed_req) = Url::parse(&req_url) {
                        let valid_tok = parsed_req
                            .query_pairs()
                            .any(|(k, v)| k == "token" && v == ctx_token_for_req.as_str());
                        if valid_tok {
                            let color = parsed_req
                                .query_pairs()
                                .find(|(k, _)| k == "color")
                                .map(|(_, v)| v.to_string())
                                .unwrap_or_default();
                            let _ = app_for_req.emit(
                                "browser:theme_color_changed",
                                serde_json::json!({
                                    "tabId": tab_for_req,
                                    "themeColor": color,
                                }),
                            );
                        }
                    }
                    *resp.status_mut() = tauri::http::StatusCode::NO_CONTENT;
                    *resp.body_mut() = std::borrow::Cow::Borrowed(&[]);
                    return;
                }
                if req_url.starts_with("https://glance-gesture.invalid/") {
                    if let Ok(parsed_req) = Url::parse(&req_url) {
                        let valid_tok = parsed_req
                            .query_pairs()
                            .any(|(k, v)| k == "token" && v == ctx_token_for_req.as_str());
                        if valid_tok {
                            if let Ok(guard) = hooks_for_req.read() {
                                if let Some(hooks) = guard.as_ref() {
                                    hooks.on_user_gesture(&tab_for_req);
                                }
                            }
                        }
                    }
                    *resp.status_mut() = tauri::http::StatusCode::NO_CONTENT;
                    *resp.body_mut() = std::borrow::Cow::Borrowed(&[]);
                    return;
                }
                let current_host = hosts_for_req
                    .read()
                    .ok()
                    .and_then(|m| m.get(&tab_for_req).cloned())
                    .unwrap_or_default();
                let should_block = hooks_for_req
                    .read()
                    .ok()
                    .and_then(|guard| guard.as_ref().map(|h| h.should_block_request(&req_url, &current_host)))
                    .unwrap_or(false);
                if should_block {
                    *resp.status_mut() = tauri::http::StatusCode::FORBIDDEN;
                    *resp.body_mut() = std::borrow::Cow::Borrowed(&[]);
                }
            })
            .on_download(move |_webview, event| {
                if let tauri::webview::DownloadEvent::Requested { url, .. } = event {
                    let url_str = url.as_str().to_string();
                    if url_str.starts_with("http://") || url_str.starts_with("https://") {
                        if let Ok(guard) = hooks_for_dl.read() {
                            if let Some(hooks) = guard.as_ref() {
                                hooks.on_download_requested(&tab_for_dl, &url_str);
                                return false;
                            }
                        }
                    }
                }
                true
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

        if visible {
            let _ = webview.show();
        } else {
            let _ = webview.hide();
        }
        Ok(true)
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
        let bounds = offset_below_header(bounds);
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
            if !visible && !is_overlay_active() {
                focus_webview_window_programmatic(&self.app_handle, "main");
            }
        }
        Ok(())
    }

    async fn hide_all_webviews_except(&self, keep_ids: &[String]) -> AppResult<()> {
        for (label, wv) in self.app_handle.webviews() {
            if matches!(
                label.as_str(),
                "main" | "ai_overlay" | "dock" | "split_bar_left" | "split_bar_right" | "fx_overlay"
            ) {
                continue;
            }
            if !keep_ids.iter().any(|keep| keep == &label) {
                let _ = wv.hide();
            }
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
            let was_active = is_overlay_active();
            set_overlay_active(false);
            overlay
                .hide()
                .map_err(|_| AppError::internal_toast("오버레이 창을 숨길 수 없습니다."))?;
            let _ = self.app_handle.emit(
                "ai:overlay_mode_changed",
                serde_json::json!({
                    "mode": "hidden",
                    "opacity": 0.0
                }),
            );
            if was_active {
                focus_webview_window_programmatic(&self.app_handle, "main");
            }
            return Ok(());
        }

        let click_through = opacity.is_some_and(|val| val <= 0.15);
        let _ = overlay.set_ignore_cursor_events(click_through);
        if let Ok(main_win) = self.main_window() {
            if let (Ok(main_pos), Ok(main_size), Ok(ov_size), Ok(scale)) = (
                main_win.inner_position(),
                main_win.inner_size(),
                overlay.outer_size(),
                main_win.scale_factor(),
            ) {
                let x = main_pos.x + ((main_size.width as i32 - ov_size.width as i32) / 2);
                let y = main_pos.y + (64.0 * scale) as i32;
                let _ = overlay.set_position(tauri::PhysicalPosition::new(x, y));
            }
        }
        set_overlay_active(true);
        let _ = overlay.set_always_on_top(false);
        overlay
            .show()
            .map_err(|_| AppError::internal_toast("오버레이 창을 표시할 수 없습니다."))?;
        #[cfg(windows)]
        if let Ok(main_win) = self.main_window() {
            if let (Ok(main_hwnd), Ok(ov_hwnd)) = (main_win.hwnd(), overlay.hwnd()) {
                let main_raw = main_hwnd.0 as isize;
                let ov_raw = ov_hwnd.0 as isize;
                let _ = self.app_handle.run_on_main_thread(move || {
                    use windows_sys::Win32::UI::WindowsAndMessaging::{
                        GetWindow, SetWindowLongPtrW, SetWindowPos, GWLP_HWNDPARENT, GW_OWNER,
                        HWND_TOP, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
                    };
                    unsafe {
                        let prev = SetWindowLongPtrW(ov_raw as _, GWLP_HWNDPARENT, main_raw);
                        let err = std::io::Error::last_os_error();
                        SetWindowPos(
                            ov_raw as _,
                            HWND_TOP,
                            0,
                            0,
                            0,
                            0,
                            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED,
                        );
                        let owner_after = GetWindow(ov_raw as _, GW_OWNER) as isize;
                        log_info(
                            "overlay",
                            "clients::webview",
                            &format!(
                                "Win32 소유 창 바인딩 main={main_raw} ov={ov_raw} prev={prev} ownerAfter={owner_after} err={err}"
                            ),
                        );
                    }
                });
            }
        }
        if !click_through {
            focus_webview_window_programmatic(&self.app_handle, "ai_overlay");
        }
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

    async fn sync_dock_window(&self, width: f64, height: f64, visible: bool) -> AppResult<()> {
        const DOCK_CANVAS_W: f64 = 560.0;
        const DOCK_CANVAS_H: f64 = 460.0;
        const RGN_PAD: f64 = 12.0;

        let Some(dock) = self.app_handle.get_webview_window("dock") else {
            return Ok(());
        };
        let was_visible = dock.is_visible().unwrap_or(false);
        if !visible {
            if was_visible {
                let _ = dock.hide();
            }
            return Ok(());
        }
        let safe_w = (width + RGN_PAD * 2.0).max(160.0).min(DOCK_CANVAS_W);
        let safe_h = (height + RGN_PAD).max(24.0).min(DOCK_CANVAS_H);

        #[cfg(windows)]
        if let Ok(main_win) = self.main_window() {
            if let (Ok(main_pos), Ok(main_size), Ok(scale), Ok(main_hwnd), Ok(dock_hwnd)) = (
                main_win.inner_position(),
                main_win.inner_size(),
                main_win.scale_factor(),
                main_win.hwnd(),
                dock.hwnd(),
            ) {
                let canvas_pw = (DOCK_CANVAS_W * scale).round() as i32;
                let canvas_ph = (DOCK_CANVAS_H * scale).round() as i32;
                let tx = main_pos.x + ((main_size.width as i32 - canvas_pw) / 2);
                let ty = main_pos.y + main_size.height as i32 - canvas_ph - (8.0 * scale) as i32;
                let need_pos = !was_visible
                    || dock
                        .outer_position()
                        .ok()
                        .is_none_or(|p| p.x != tx || p.y != ty)
                    || dock
                        .outer_size()
                        .ok()
                        .is_none_or(|s| s.width as i32 != canvas_pw || s.height as i32 != canvas_ph);

                let rgn_w = (safe_w * scale).round() as i32;
                let rgn_h = (safe_h * scale).round() as i32;
                let rgn_left = ((canvas_pw - rgn_w) / 2).max(0);
                let rgn_right = (rgn_left + rgn_w).min(canvas_pw);
                let rgn_top = (canvas_ph - rgn_h).max(0);
                let rgn_bottom = canvas_ph;
                let rgn_radius = (18.0 * scale).round() as i32;

                if !was_visible {
                    let _ = dock.set_always_on_top(false);
                }
                let main_raw = main_hwnd.0 as isize;
                let dock_raw = dock_hwnd.0 as isize;
                let show_flag = if !was_visible { 0x0040u32 } else { 0u32 }; // SWP_SHOWWINDOW
                let _ = self.app_handle.run_on_main_thread(move || {
                    use windows_sys::Win32::Graphics::Gdi::{CreateRoundRectRgn, SetWindowRgn};
                    use windows_sys::Win32::UI::WindowsAndMessaging::{
                        GetWindow, SetWindowLongPtrW, SetWindowPos, GWLP_HWNDPARENT, GW_OWNER,
                        HWND_TOP, SWP_NOACTIVATE, SWP_NOZORDER,
                    };
                    unsafe {
                        let owner = GetWindow(dock_raw as _, GW_OWNER) as isize;
                        let owner_changed = owner != main_raw;
                        if owner_changed {
                            SetWindowLongPtrW(dock_raw as _, GWLP_HWNDPARENT, main_raw);
                        }
                        if need_pos || owner_changed {
                            let z_flag = if !was_visible || owner_changed {
                                0
                            } else {
                                SWP_NOZORDER
                            };
                            SetWindowPos(
                                dock_raw as _,
                                HWND_TOP,
                                tx,
                                ty,
                                canvas_pw,
                                canvas_ph,
                                SWP_NOACTIVATE | show_flag | z_flag,
                            );
                        }
                        let hrgn = CreateRoundRectRgn(
                            rgn_left,
                            rgn_top,
                            rgn_right,
                            rgn_bottom,
                            rgn_radius,
                            rgn_radius,
                        );
                        if !hrgn.is_null() {
                            SetWindowRgn(dock_raw as _, hrgn, 1);
                        }
                    }
                });
                return Ok(());
            }
        }

        let _ = dock.set_size(LogicalSize::new(safe_w, safe_h));
        if let Ok(main_win) = self.main_window() {
            if let (Ok(main_pos), Ok(main_size), Ok(scale)) = (
                main_win.inner_position(),
                main_win.inner_size(),
                main_win.scale_factor(),
            ) {
                let phys_w = (safe_w * scale).round() as i32;
                let phys_h = (safe_h * scale).round() as i32;
                let x = main_pos.x + ((main_size.width as i32 - phys_w) / 2);
                let y = main_pos.y + main_size.height as i32 - phys_h - (8.0 * scale) as i32;
                let _ = dock.set_position(tauri::PhysicalPosition::new(x, y));
            }
        }
        if !was_visible {
            let _ = dock.set_always_on_top(false);
            let _ = dock.show();
        }
        Ok(())
    }

    async fn sync_split_bars(
        &self,
        visible: bool,
        left_bounds: Option<ViewportBounds>,
        right_bounds: Option<ViewportBounds>,
    ) -> AppResult<()> {
        const BAR_W: f64 = 260.0;
        const BAR_H: f64 = 36.0;
        const INSET: f64 = 12.0;

        let pairs = [
            ("split_bar_left", left_bounds),
            ("split_bar_right", right_bounds),
        ];

        let Ok(main_win) = self.main_window() else {
            return Ok(());
        };
        let Ok(main_pos) = main_win.inner_position() else {
            return Ok(());
        };
        let Ok(scale) = main_win.scale_factor() else {
            return Ok(());
        };

        for (label, bounds_opt) in pairs {
            let Some(win) = self.app_handle.get_webview_window(label) else {
                continue;
            };
            if !visible {
                if win.is_visible().unwrap_or(false) {
                    let _ = win.hide();
                }
                continue;
            }
            let Some(b) = bounds_opt else {
                if win.is_visible().unwrap_or(false) {
                    let _ = win.hide();
                }
                continue;
            };
            let bar_w = BAR_W.min((b.width - INSET * 2.0).max(160.0));
            let lx = (b.x + b.width - bar_w - INSET).max(b.x + 4.0);
            let ly = b.y + INSET;
            let px = main_pos.x + (lx * scale).round() as i32;
            let py = main_pos.y + (ly * scale).round() as i32;
            let pw = (bar_w * scale).round() as u32;
            let ph = (BAR_H * scale).round() as u32;

            #[cfg(windows)]
            if let (Ok(main_hwnd), Ok(bar_hwnd)) = (main_win.hwnd(), win.hwnd()) {
                let main_raw = main_hwnd.0 as isize;
                let bar_raw = bar_hwnd.0 as isize;
                let need_show = !win.is_visible().unwrap_or(false);
                let _ = self.app_handle.run_on_main_thread(move || {
                    use windows_sys::Win32::UI::WindowsAndMessaging::{
                        GetWindow, SetWindowLongPtrW, SetWindowPos, GWLP_HWNDPARENT, GW_OWNER,
                        HWND_TOP, SWP_NOACTIVATE, SWP_NOZORDER, SWP_SHOWWINDOW,
                    };
                    unsafe {
                        if GetWindow(bar_raw as _, GW_OWNER) != main_raw as _ {
                            SetWindowLongPtrW(bar_raw as _, GWLP_HWNDPARENT, main_raw);
                        }
                        let mut flags = SWP_NOACTIVATE | SWP_NOZORDER;
                        if need_show {
                            flags |= SWP_SHOWWINDOW;
                        }
                        SetWindowPos(
                            bar_raw as _,
                            HWND_TOP,
                            px,
                            py,
                            pw as i32,
                            ph as i32,
                            flags,
                        );
                    }
                });
                continue;
            }
            let _ = win.set_size(tauri::PhysicalSize::new(pw, ph));
            let _ = win.set_position(tauri::PhysicalPosition::new(px, py));
            if !win.is_visible().unwrap_or(false) {
                let _ = win.set_always_on_top(false);
                let _ = win.show();
            }
        }
        Ok(())
    }

    async fn sync_fx_overlay(&self, visible: bool) -> AppResult<()> {
        let mode = if visible {
            super::FxOverlayMode::Full
        } else {
            super::FxOverlayMode::Hidden
        };
        self.sync_fx_overlay_mode(mode).await
    }

    async fn sync_fx_overlay_mode(&self, mode: super::FxOverlayMode) -> AppResult<()> {
        let Some(fx) = self.app_handle.get_webview_window("fx_overlay") else {
            return Ok(());
        };
        let was_visible = fx.is_visible().unwrap_or(false);
        if mode == super::FxOverlayMode::Hidden {
            if was_visible {
                let fx_hide = fx.clone();
                let _ = self.app_handle.run_on_main_thread(move || {
                    let _ = fx_hide.hide();
                });
            }
            return Ok(());
        }
        if let Ok(main_win) = self.main_window() {
            if let (Ok(main_pos), Ok(main_size), Ok(scale)) = (
                main_win.inner_position(),
                main_win.inner_size(),
                main_win.scale_factor(),
            ) {
                let target_h = match mode {
                    super::FxOverlayMode::LoadingBar => (4.0 * scale).round().max(4.0) as i32,
                    super::FxOverlayMode::Full => main_size.height as i32,
                    super::FxOverlayMode::Hidden => 0,
                };
                #[cfg(windows)]
                if let (Ok(main_hwnd), Ok(fx_hwnd)) = (main_win.hwnd(), fx.hwnd()) {
                    let main_raw = main_hwnd.0 as isize;
                    let fx_raw = fx_hwnd.0 as isize;
                    let fx_win = fx.clone();
                    let need_show = !was_visible;
                    let _ = self.app_handle.run_on_main_thread(move || {
                        use windows_sys::Win32::UI::WindowsAndMessaging::{
                            GetWindow, SetWindowLongPtrW, SetWindowPos, GWLP_HWNDPARENT, GW_OWNER,
                            SWP_NOACTIVATE, SWP_NOZORDER, SWP_SHOWWINDOW,
                        };
                        let _ = fx_win.set_ignore_cursor_events(true);
                        unsafe {
                            if GetWindow(fx_raw as _, GW_OWNER) != main_raw as _ {
                                SetWindowLongPtrW(fx_raw as _, GWLP_HWNDPARENT, main_raw);
                            }
                            let mut flags = SWP_NOACTIVATE | SWP_NOZORDER;
                            if need_show {
                                flags |= SWP_SHOWWINDOW;
                            }
                            SetWindowPos(
                                fx_raw as _,
                                std::ptr::null_mut(),
                                main_pos.x,
                                main_pos.y,
                                main_size.width as i32,
                                target_h,
                                flags,
                            );
                        }
                    });
                    return Ok(());
                }
                let _ = fx.set_position(main_pos);
                let _ = fx.set_size(tauri::PhysicalSize::new(main_size.width, target_h as u32));
            }
        }
        if !was_visible {
            let _ = fx.set_ignore_cursor_events(true);
            let _ = fx.set_always_on_top(false);
            let _ = fx.show();
        }
        Ok(())
    }

    fn set_resolved_theme(&self, theme: &str) {
        self.apply_resolved_theme(theme);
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

const SHORTCUT_FORWARD_SCRIPT_TEMPLATE: &str = r#"(() => {
  if (window.__GLANCE_SHORTCUT_FORWARD_INSTALLED__) return;
  window.__GLANCE_SHORTCUT_FORWARD_INSTALLED__ = true;
  const TOKEN = "__GLANCE_CTX_TOKEN__";
  const FORWARDED_CTRL_KEYS = new Set(["k", "l", "t", "w", "j", "f", "r", "p", "s", "d", "\\", "=", "+", "-", "0", "tab"]);
  window.__GLANCE_CONSUME_ESCAPE__ = () => {
    if (window.__GLANCE_CONSUME_MENU_ESCAPE__ && window.__GLANCE_CONSUME_MENU_ESCAPE__()) {
      return true;
    }
    if (window.__GLANCE_CONSUME_CAPTURE_ESCAPE__ && window.__GLANCE_CONSUME_CAPTURE_ESCAPE__()) {
      return true;
    }
    return false;
  };
  let lastDismissAt = 0;
  window.addEventListener("pointerdown", (e) => {
    if (!e.isTrusted) return;
    if (window.__GLANCE_IS_OWN_POPUP_EVENT__ && window.__GLANCE_IS_OWN_POPUP_EVENT__(e)) return;
    const now = Date.now();
    if (now - lastDismissAt < 80) return;
    lastDismissAt = now;
    window.location.href = "glance-cmd://dismiss-ephemeral?token=" + encodeURIComponent(TOKEN);
  }, true);
  window.addEventListener("keydown", (e) => {
    const key = (e.key || "").toLowerCase();
    const isCtrlShortcut = (e.ctrlKey || e.metaKey) && FORWARDED_CTRL_KEYS.has(key);
    const isSingleShortcut = !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "F5" || e.key === "Escape");
    if (!isCtrlShortcut && !isSingleShortcut) return;
    if (e.key === "Escape" && window.__GLANCE_CONSUME_ESCAPE__()) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const q = new URLSearchParams({
      token: TOKEN,
      key: e.key,
      ctrl: String(Boolean(e.ctrlKey || e.metaKey)),
      shift: String(Boolean(e.shiftKey)),
    });
    window.location.href = "glance-cmd://shortcut?" + q.toString();
  }, true);
})();"#;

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
    #[cfg(windows)]
    {
        let Some(main_win) = app_handle.get_window("main") else {
            return Vec::new();
        };
        let Ok(main_hwnd) = main_win.hwnd() else {
            return Vec::new();
        };
        let scale = main_win.scale_factor().unwrap_or(1.0);
        let crop_rect = app_handle.get_webview(webview_id).and_then(|wv| {
            let pos = wv.position().ok()?;
            let size = wv.size().ok()?;
            Some((
                pos.x.max(0) as u32,
                pos.y.max(0) as u32,
                size.width,
                size.height,
            ))
        });
        let hwnd_raw = main_hwnd.0 as isize;
        let _ = scale;
        return tokio::task::spawn_blocking(move || {
            use std::io::Cursor;
            use windows_sys::Win32::Foundation::RECT;
            use windows_sys::Win32::Graphics::Gdi::{
                BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject,
                GetDC, GetDIBits, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER,
                BI_RGB, DIB_RGB_COLORS, SRCCOPY,
            };
            use windows_sys::Win32::UI::WindowsAndMessaging::GetClientRect;

            #[link(name = "user32")]
            extern "system" {
                fn PrintWindow(hwnd: *mut core::ffi::c_void, hdc: *mut core::ffi::c_void, flags: u32) -> i32;
            }

            unsafe {
                let hwnd = hwnd_raw as *mut core::ffi::c_void;
                let mut rect = RECT {
                    left: 0,
                    top: 0,
                    right: 0,
                    bottom: 0,
                };
                if GetClientRect(hwnd as _, &mut rect) == 0 {
                    return Vec::new();
                }
                let full_w = (rect.right - rect.left).max(1);
                let full_h = (rect.bottom - rect.top).max(1);
                let hdc_win = GetDC(hwnd as _);
                if hdc_win.is_null() {
                    return Vec::new();
                }
                let hdc_mem = CreateCompatibleDC(hdc_win);
                let hbm = CreateCompatibleBitmap(hdc_win, full_w, full_h);
                if hdc_mem.is_null() || hbm.is_null() {
                    if !hbm.is_null() {
                        DeleteObject(hbm);
                    }
                    if !hdc_mem.is_null() {
                        DeleteDC(hdc_mem);
                    }
                    ReleaseDC(hwnd as _, hdc_win);
                    return Vec::new();
                }
                let old_obj = SelectObject(hdc_mem, hbm);
                // PW_RENDERFULLCONTENT(2)로 DirectComposition/WebView2 포함 전체 콘텐츠 캡처
                let ok = PrintWindow(hwnd, hdc_mem as _, 2);
                if ok == 0 {
                    let _ = BitBlt(hdc_mem, 0, 0, full_w, full_h, hdc_win, 0, 0, SRCCOPY);
                }
                // GetDIBits 호출 전 반드시 DC에서 비트맵 선택 해제
                SelectObject(hdc_mem, old_obj);

                let mut bmi: BITMAPINFO = std::mem::zeroed();
                bmi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
                bmi.bmiHeader.biWidth = full_w;
                bmi.bmiHeader.biHeight = -full_h;
                bmi.bmiHeader.biPlanes = 1;
                bmi.bmiHeader.biBitCount = 32;
                bmi.bmiHeader.biCompression = BI_RGB;
                let mut bgra = vec![0u8; (full_w as usize) * (full_h as usize) * 4];
                let lines = GetDIBits(
                    hdc_mem,
                    hbm,
                    0,
                    full_h as u32,
                    bgra.as_mut_ptr() as *mut _,
                    &mut bmi,
                    DIB_RGB_COLORS,
                );
                DeleteObject(hbm);
                DeleteDC(hdc_mem);
                ReleaseDC(hwnd as _, hdc_win);
                if lines == 0 {
                    return Vec::new();
                }

                for px in bgra.chunks_exact_mut(4) {
                    px.swap(0, 2);
                    px[3] = 255;
                }
                let Some(img) =
                    image::RgbaImage::from_raw(full_w as u32, full_h as u32, bgra)
                else {
                    return Vec::new();
                };
                let mut dyn_img = image::DynamicImage::ImageRgba8(img);
                if let Some((cx, cy, cw, ch)) = crop_rect {
                    let x = cx.min((full_w as u32).saturating_sub(1));
                    let y = cy.min((full_h as u32).saturating_sub(1));
                    let w = cw.min((full_w as u32).saturating_sub(x)).max(1);
                    let h = ch.min((full_h as u32).saturating_sub(y)).max(1);
                    dyn_img = dyn_img.crop_imm(x, y, w, h);
                }
                let mut png_out = Cursor::new(Vec::new());
                if dyn_img
                    .write_to(&mut png_out, image::ImageFormat::Png)
                    .is_ok()
                {
                    png_out.into_inner()
                } else {
                    Vec::new()
                }
            }
        })
        .await
        .unwrap_or_default();
    }
    #[cfg(not(windows))]
    {
        let _ = (app_handle, webview_id);
        Vec::new()
    }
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

