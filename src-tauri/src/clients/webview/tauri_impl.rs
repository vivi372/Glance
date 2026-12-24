use async_trait::async_trait;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, RwLock};

static OVERLAY_ACTIVE: AtomicBool = AtomicBool::new(false);
static LAST_DOCK_LOGICAL_SIZE: std::sync::Mutex<(f64, f64)> = std::sync::Mutex::new((360.0, 104.0));

#[derive(Debug, Clone, Copy, Default)]
pub(crate) struct AiOverlayAttachState {
    pub detached: bool,
    pub rel_dx: i32,
    pub rel_dy: i32,
    pub has_offset: bool,
    pub last_programmatic_pos: Option<(i32, i32)>,
    pub prev_main_pos: Option<(i32, i32)>,
}

pub(crate) static AI_OVERLAY_ATTACH_STATE: std::sync::Mutex<AiOverlayAttachState> =
    std::sync::Mutex::new(AiOverlayAttachState {
        detached: false,
        rel_dx: 0,
        rel_dy: 0,
        has_offset: false,
        last_programmatic_pos: None,
        prev_main_pos: None,
    });

#[cfg(test)]
pub(crate) fn reset_ai_overlay_attach_state(rel_dx: i32, rel_dy: i32) {
    if let Ok(mut guard) = AI_OVERLAY_ATTACH_STATE.lock() {
        *guard = AiOverlayAttachState {
            detached: false,
            rel_dx,
            rel_dy,
            has_offset: true,
            last_programmatic_pos: None,
            prev_main_pos: None,
        };
    }
}

pub(crate) fn init_ai_overlay_attach_state(
    rel_dx: i32,
    rel_dy: i32,
    main_x: i32,
    main_y: i32,
    ov_x: i32,
    ov_y: i32,
) {
    if let Ok(mut guard) = AI_OVERLAY_ATTACH_STATE.lock() {
        *guard = AiOverlayAttachState {
            detached: false,
            rel_dx,
            rel_dy,
            has_offset: true,
            last_programmatic_pos: Some((ov_x, ov_y)),
            prev_main_pos: Some((main_x, main_y)),
        };
    }
}

/// Tauri 창과 내부 WebView2 컨트롤에 Win32 실제 키보드 포커스(`SetForegroundWindow` + `MoveFocus(PROGRAMMATIC)`)를 순차 전달한다.
fn focus_webview_window_programmatic(app_handle: &AppHandle, label: &str) {
    let Some(win) = app_handle.get_webview_window(label) else {
        return;
    };
    #[cfg(windows)]
    {
        let app_clone = app_handle.clone();
        let label_owned = label.to_string();
        let raw_opt = win.hwnd().ok().map(|h| h.0 as isize);
        let _ = app_handle.run_on_main_thread(move || {
            if let Some(raw) = raw_opt {
                unsafe {
                    let _ = windows_sys::Win32::UI::WindowsAndMessaging::SetForegroundWindow(
                        raw as _,
                    );
                }
            }
            if let Some(target_win) = app_clone.get_webview_window(&label_owned) {
                let _ = target_win.set_focus();
                let _ = target_win.with_webview(|platform_wv| unsafe {
                    use webview2_com::Microsoft::Web::WebView2::Win32::COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC;
                    let _ = platform_wv
                        .controller()
                        .MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
                });
                let _ = target_win.eval("window.focus();");
            }
        });
    }
    #[cfg(not(windows))]
    {
        let _ = win.set_focus();
        let _ = win.eval("window.focus();");
    }
}

/// 현재 `scale_factor` 물리 픽셀 기준으로 `dock` 창의 `SetWindowRgn`을 재계산·적용한다.
#[cfg(windows)]
pub(crate) fn apply_dock_rgn_for_scale(dock_raw: isize, scale: f64) {
    const DOCK_CANVAS_W: f64 = 640.0;
    const DOCK_CANVAS_H: f64 = 520.0;
    const RGN_PAD: f64 = 32.0;

    let (width, height) = LAST_DOCK_LOGICAL_SIZE
        .lock()
        .map(|g| *g)
        .unwrap_or((360.0, 104.0));
    let safe_w = (width + RGN_PAD * 2.0).max(160.0).min(DOCK_CANVAS_W);
    let safe_h = (height + RGN_PAD).max(24.0).min(DOCK_CANVAS_H);

    let canvas_pw = (DOCK_CANVAS_W * scale).round() as i32;
    let canvas_ph = (DOCK_CANVAS_H * scale).round() as i32;
    let rgn_w = (safe_w * scale).round() as i32;
    let rgn_h = (safe_h * scale).round() as i32;
    let rgn_left = ((canvas_pw - rgn_w) / 2).max(0);
    let rgn_right = (rgn_left + rgn_w).min(canvas_pw);
    let rgn_top = (canvas_ph - rgn_h).max(0);
    let rgn_bottom = canvas_ph;
    let rgn_radius = (36.0 * scale).round() as i32;

    use windows_sys::Win32::Graphics::Gdi::{CreateRoundRectRgn, SetWindowRgn};
    unsafe {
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
}

/// `ai_overlay` 창이 논리적으로 활성(표시 중) 상태인지 반환합니다.
pub fn is_overlay_active() -> bool {
    OVERLAY_ACTIVE.load(Ordering::Relaxed)
}

/// `ai_overlay` 창의 논리적 활성 상태를 갱신합니다.
pub fn set_overlay_active(active: bool) {
    OVERLAY_ACTIVE.store(active, Ordering::Relaxed);
}
use tauri::webview::PageLoadEvent;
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
    tab_ctx_tokens: Arc<RwLock<HashMap<String, String>>>,
    last_collected_urls: Arc<RwLock<HashMap<String, String>>>,
    hooks: Arc<RwLock<Option<Arc<dyn WebviewRuntimeHooks>>>>,
    boosts: Arc<RwLock<Vec<BoostScriptEntry>>>,
    pending_dom_collect: Arc<RwLock<HashMap<String, tokio::sync::oneshot::Sender<RawDomContext>>>>,
    pending_html_collect: Arc<RwLock<HashMap<String, tokio::sync::oneshot::Sender<String>>>>,
    pending_dom_actions: Arc<RwLock<HashMap<String, tokio::sync::oneshot::Sender<DomActionResult>>>>,
    pending_dom_diffs: Arc<RwLock<HashMap<String, tokio::sync::oneshot::Sender<DomDiffSummary>>>>,
    pending_find_results: Arc<RwLock<HashMap<String, tokio::sync::oneshot::Sender<(u32, u32)>>>>,
    resolved_theme: Arc<RwLock<String>>,
    webview_create_lock: tokio::sync::Mutex<()>,
}

impl TauriWebviewController {
    pub fn new(app_handle: AppHandle) -> Self {
        Self {
            app_handle,
            tab_hosts: Arc::new(RwLock::new(HashMap::new())),
            tab_ctx_tokens: Arc::new(RwLock::new(HashMap::new())),
            last_collected_urls: Arc::new(RwLock::new(HashMap::new())),
            hooks: Arc::new(RwLock::new(None)),
            boosts: Arc::new(RwLock::new(Vec::new())),
            pending_dom_collect: Arc::new(RwLock::new(HashMap::new())),
            pending_html_collect: Arc::new(RwLock::new(HashMap::new())),
            pending_dom_actions: Arc::new(RwLock::new(HashMap::new())),
            pending_dom_diffs: Arc::new(RwLock::new(HashMap::new())),
            pending_find_results: Arc::new(RwLock::new(HashMap::new())),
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

    /// 자식 WebView2 표시 직후에도 `dock` 오버레이가 메인 창 뒤에 밀리지 않도록 `HWND_TOP`을 재보장한다.
    fn raise_dock_on_top(&self) {
        #[cfg(windows)]
        if let Some(dock) = self.app_handle.get_webview_window("dock") {
            if dock.is_visible().unwrap_or(false) {
                if let Ok(dock_hwnd) = dock.hwnd() {
                    let dock_raw = dock_hwnd.0 as isize;
                    let _ = self.app_handle.run_on_main_thread(move || {
                        use windows_sys::Win32::UI::WindowsAndMessaging::{
                            SetWindowPos, HWND_TOP, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
                        };
                        unsafe {
                            SetWindowPos(
                                dock_raw as _,
                                HWND_TOP,
                                0,
                                0,
                                0,
                                0,
                                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                            );
                        }
                    });
                }
            }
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
        if let Ok(mut guard) = self.tab_ctx_tokens.write() {
            guard.insert(webview_id.to_string(), ctx_token.clone());
        }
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
        let pending_html_for_nav = Arc::clone(&self.pending_html_collect);
        let pending_actions_for_nav = Arc::clone(&self.pending_dom_actions);
        let pending_diffs_for_nav = Arc::clone(&self.pending_dom_diffs);

        let hooks_for_load = Arc::clone(&self.hooks);
        let tab_for_load = webview_id.to_string();
        let ctx_token_for_load = ctx_token.clone();
        let theme_for_load = Arc::clone(&self.resolved_theme);

        let app_for_req = self.app_handle.clone();

        let hooks_for_req = Arc::clone(&self.hooks);
        let hosts_for_req = Arc::clone(&self.tab_hosts);
        let tab_for_req = webview_id.to_string();
        let ctx_token_for_req = ctx_token.clone();
        let ctx_token_for_wv2 = ctx_token.clone();
        let pending_html_for_wv2 = Arc::clone(&self.pending_html_collect);
        let pending_find_for_wv2 = Arc::clone(&self.pending_find_results);
        let hooks_for_dl = Arc::clone(&self.hooks);
        let tab_for_dl = webview_id.to_string();
        let initial_bg = if self.current_theme() == "dark" {
            tauri::window::Color(20, 20, 19, 255)
        } else {
            tauri::window::Color(244, 244, 242, 255)
        };

        #[allow(unused_mut)]
        let mut builder = WebviewBuilder::new(webview_id, WebviewUrl::External(parsed))
            .background_color(initial_bg)
            .initialization_script(&init_script);
        let builder = builder
            .on_navigation(move |nav_url| {
                if nav_url.scheme() == "glance-cmd" {
                    if nav_url.host_str() == Some("context-menu") {
                        let mut token: Option<String> = None;
                        let mut action: Option<String> = None;
                        let mut link_url: Option<String> = None;
                        let mut image_url: Option<String> = None;
                        let mut selected_text: Option<String> = None;
                        let mut origin_x: Option<f64> = None;
                        let mut origin_y: Option<f64> = None;
                        for (k, v) in nav_url.query_pairs() {
                            match k.as_ref() {
                                "token" => token = Some(v.into_owned()),
                                "action" => action = Some(v.into_owned()),
                                "linkUrl" => link_url = Some(v.into_owned()),
                                "imageUrl" => image_url = Some(v.into_owned()),
                                "selectedText" => selected_text = Some(v.into_owned()),
                                "originX" => origin_x = v.parse::<f64>().ok(),
                                "originY" => origin_y = v.parse::<f64>().ok(),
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
                                        hooks.on_context_menu_action_with_origin(
                                            &tab_for_nav,
                                            &act,
                                            link_url,
                                            image_url,
                                            origin_x,
                                            origin_y,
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
                    } else if nav_url.host_str() == Some("html-collected") {
                        let mut token: Option<String> = None;
                        let mut request_id: Option<String> = None;
                        let mut html: Option<String> = None;
                        for (k, v) in nav_url.query_pairs() {
                            match k.as_ref() {
                                "token" => token = Some(v.into_owned()),
                                "requestId" => request_id = Some(v.into_owned()),
                                "html" => html = Some(v.into_owned()),
                                _ => {}
                            }
                        }
                        if token.as_deref() == Some(ctx_token.as_str()) {
                            if let (Some(req_id), Some(raw_html)) = (request_id, html) {
                                if let Ok(mut guard) = pending_html_for_nav.write() {
                                    if let Some(tx) = guard.remove(&req_id) {
                                        let _ = tx.send(raw_html);
                                    }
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
                    } else if nav_url.host_str() == Some("mouse-nav") {
                        let mut token: Option<String> = None;
                        let mut dir: Option<String> = None;
                        for (k, v) in nav_url.query_pairs() {
                            match k.as_ref() {
                                "token" => token = Some(v.into_owned()),
                                "dir" => dir = Some(v.into_owned()),
                                _ => {}
                            }
                        }
                        if token.as_deref() == Some(ctx_token.as_str()) && !tab_for_nav.starts_with("preview-") {
                            if let Some(d) = dir.filter(|s| s == "back" || s == "forward") {
                                let _ = app_for_nav.emit(
                                    "browser:mouse_nav",
                                    serde_json::json!({ "direction": d }),
                                );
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
            });
        #[cfg(not(windows))]
        let builder = {
            let app_for_popup = app_for_popup.clone();
            let hooks_for_popup = Arc::clone(&hooks_for_popup);
            let tab_for_popup = tab_for_popup.clone();
            builder.on_new_window(move |popup_url, features| {
                let url_str = popup_url.as_str();
                if tab_for_popup.starts_with("preview-") {
                    if is_oauth_popup_url(url_str) {
                        return NewWindowResponse::Allow;
                    }
                    if let Some(wv) = app_for_popup.get_webview(&tab_for_popup) {
                        let _ = wv.navigate(popup_url);
                    }
                    return NewWindowResponse::Deny;
                }
                let is_user_initiated = is_oauth_popup_url(url_str)
                    || hooks_for_popup
                        .read()
                        .ok()
                        .and_then(|g| g.as_ref().map(|h| h.is_recent_user_gesture(&tab_for_popup)))
                        .unwrap_or(false);
                if !is_user_initiated {
                    let _ = app_for_popup.emit(
                        "browser:popup_blocked",
                        serde_json::json!({ "tabId": tab_for_popup, "url": url_str }),
                    );
                    NewWindowResponse::Deny
                } else if features.size().is_some() || is_oauth_popup_url(url_str) {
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
        };
        let builder = builder
            .on_web_resource_request(move |req, resp| {
                let req_url = req.uri().to_string();
                if req_url.starts_with("https://glance-cmd.invalid/context-menu") {
                    if let Ok(parsed_req) = Url::parse(&req_url) {
                        let mut token: Option<String> = None;
                        let mut action: Option<String> = None;
                        let mut link_url: Option<String> = None;
                        let mut image_url: Option<String> = None;
                        let mut selected_text: Option<String> = None;
                        let mut origin_x: Option<f64> = None;
                        let mut origin_y: Option<f64> = None;
                        for (k, v) in parsed_req.query_pairs() {
                            match k.as_ref() {
                                "token" => token = Some(v.into_owned()),
                                "action" => action = Some(v.into_owned()),
                                "linkUrl" => link_url = Some(v.into_owned()),
                                "imageUrl" => image_url = Some(v.into_owned()),
                                "selectedText" => selected_text = Some(v.into_owned()),
                                "originX" => origin_x = v.parse::<f64>().ok(),
                                "originY" => origin_y = v.parse::<f64>().ok(),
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
                                        hooks.on_context_menu_action_with_origin(
                                            &tab_for_req,
                                            &act,
                                            link_url,
                                            image_url,
                                            origin_x,
                                            origin_y,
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

        #[cfg(windows)]
        {
            let init_script_all = init_script.clone();
            let app_wv2 = self.app_handle.clone();
            let tab_wv2 = webview_id.to_string();
            let _ = webview.with_webview(move |platform_wv| {
                use webview2_com::Microsoft::Web::WebView2::Win32::{
                    ICoreWebView2NewWindowRequestedEventArgs,
                    ICoreWebView2WebMessageReceivedEventArgs,
                };
                use webview2_com::{
                    take_pwstr, NewWindowRequestedEventHandler, WebMessageReceivedEventHandler,
                };
                use windows_core::{BOOL, HSTRING, PCWSTR, PWSTR};
                unsafe {
                    let Ok(core) = platform_wv.controller().CoreWebView2() else {
                        return;
                    };
                    // 최상위 + 모든 iframe(#mainFrame 포함)에 초기화 스크립트 주입
                    let script_h = HSTRING::from(init_script_all.as_str());
                    let _ = core.AddScriptToExecuteOnDocumentCreated(
                        PCWSTR(script_h.as_ptr()),
                        None,
                    );

                    // 대용량 HTML 수집용 WebMessage 브리지 (URL 길이 제한 회피)
                    if let Ok(settings) = core.Settings() {
                        let _ = settings.SetIsWebMessageEnabled(true);
                    }
                    let mut wm_token: i64 = 0;
                    let pending_html_wm = Arc::clone(&pending_html_for_wv2);
                    let pending_find_wm = Arc::clone(&pending_find_for_wv2);
                    let ctx_tok_wm = ctx_token_for_wv2.clone();
                    let wm_handler = WebMessageReceivedEventHandler::create(Box::new(
                        move |_sender, args: Option<ICoreWebView2WebMessageReceivedEventArgs>| {
                            let Some(args) = args else {
                                return Ok(());
                            };
                            let mut ptr = PWSTR::null();
                            if args.TryGetWebMessageAsString(&mut ptr).is_ok() {
                                let raw = take_pwstr(ptr);
                                if let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) {
                                    let msg_type = v.get("type").and_then(|x| x.as_str());
                                    let tok_ok = v.get("token").and_then(|x| x.as_str())
                                        == Some(ctx_tok_wm.as_str());
                                    if tok_ok && msg_type == Some("glance-html-collected") {
                                        if let (Some(req_id), Some(html)) = (
                                            v.get("requestId").and_then(|x| x.as_str()),
                                            v.get("html").and_then(|x| x.as_str()),
                                        ) {
                                            if let Ok(mut guard) = pending_html_wm.write() {
                                                if let Some(tx) = guard.remove(req_id) {
                                                    let _ = tx.send(html.to_string());
                                                }
                                            }
                                        }
                                    } else if tok_ok && msg_type == Some("glance-find-result") {
                                        if let Some(req_id) =
                                            v.get("requestId").and_then(|x| x.as_str())
                                        {
                                            let active = v
                                                .get("activeMatch")
                                                .and_then(|x| x.as_u64())
                                                .unwrap_or(0)
                                                as u32;
                                            let total = v
                                                .get("totalMatches")
                                                .and_then(|x| x.as_u64())
                                                .unwrap_or(0)
                                                as u32;
                                            if let Ok(mut guard) = pending_find_wm.write() {
                                                if let Some(tx) = guard.remove(req_id) {
                                                    let _ = tx.send((active, total));
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                            Ok(())
                        },
                    ));
                    let _ = core.add_WebMessageReceived(&wm_handler, &mut wm_token);

                    // 네이티브 WebView2 IsUserInitiated() 기반 팝업 3분기 정책
                    let mut token: i64 = 0;
                    let handler = NewWindowRequestedEventHandler::create(Box::new(
                        move |_sender, args: Option<ICoreWebView2NewWindowRequestedEventArgs>| {
                            let Some(args) = args else {
                                return Ok(());
                            };
                            let mut uri_ptr = PWSTR::null();
                            let _ = args.Uri(&mut uri_ptr);
                            let url_str = take_pwstr(uri_ptr);
                            let mut is_user = BOOL(0);
                            let _ = args.IsUserInitiated(&mut is_user);
                            let has_size = args
                                .WindowFeatures()
                                .ok()
                                .map(|f| {
                                    let mut hs = BOOL(0);
                                    let _ = f.HasSize(&mut hs);
                                    hs.as_bool()
                                })
                                .unwrap_or(false);

                            if tab_wv2.starts_with("preview-") {
                                if is_oauth_popup_url(&url_str) {
                                    let _ = args.SetHandled(false);
                                } else {
                                    let _ = args.SetHandled(true);
                                    if let (Some(wv), Ok(parsed)) =
                                        (app_wv2.get_webview(&tab_wv2), Url::parse(&url_str))
                                    {
                                        let _ = wv.navigate(parsed);
                                    }
                                }
                                return Ok(());
                            }

                            if !is_user.as_bool() && !is_oauth_popup_url(&url_str) {
                                // (a) 자동 팝업 차단 + 하단 토스트 [열기]
                                let _ = args.SetHandled(true);
                                let _ = app_wv2.emit(
                                    "browser:popup_blocked",
                                    serde_json::json!({ "tabId": tab_wv2, "url": url_str }),
                                );
                            } else if has_size || is_oauth_popup_url(&url_str) {
                                // (b) 사용자 클릭 크기 지정 독립 팝업
                                let _ = args.SetHandled(false);
                            } else {
                                // (c) 사용자 클릭 일반 새 탭(target="_blank")
                                let _ = args.SetHandled(true);
                                let _ = app_wv2.emit(
                                    "browser:context_menu_action",
                                    serde_json::json!({
                                        "tabId": tab_wv2,
                                        "action": "new_tab",
                                        "linkUrl": url_str
                                    }),
                                );
                            }
                            Ok(())
                        },
                    ));
                    let _ = core.add_NewWindowRequested(&handler, &mut token);
                }
            });
        }

        if visible {
            let _ = webview.show();
            if webview_id.starts_with("preview-") {
                apply_preview_bottom_rounded_rgn(&self.app_handle, webview_id, 16.0);
            }
            self.raise_dock_on_top();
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
            if webview_id.starts_with("preview-") {
                apply_preview_bottom_rounded_rgn(&self.app_handle, webview_id, 16.0);
            }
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
            if visible {
                if webview_id.starts_with("preview-") {
                    apply_preview_bottom_rounded_rgn(&self.app_handle, webview_id, 16.0);
                }
                self.raise_dock_on_top();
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

    async fn focus_main_window(&self) {
        focus_webview_window_programmatic(&self.app_handle, "main");
        // dock/우클릭 메뉴 닫힘 및 본문 추출 완료 타이밍 이후에도 main WebView2 포커스가 유지되도록 보강
        let app_clone = self.app_handle.clone();
        tauri::async_runtime::spawn(async move {
            for ms in [60u64, 160] {
                tokio::time::sleep(std::time::Duration::from_millis(ms)).await;
                if !is_overlay_active() {
                    focus_webview_window_programmatic(&app_clone, "main");
                }
            }
        });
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
            if self.app_handle.get_webview_window("main").is_some() {
                focus_webview_window_programmatic(&self.app_handle, "main");
            }
            return Ok(());
        }

        let click_through = opacity.is_some_and(|val| val <= 0.15);
        let _ = overlay.set_ignore_cursor_events(click_through);
        let _ = overlay.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)));
        let _ = overlay.set_always_on_top(false);

        // overlay.show() 이전에 메인 스레드에서 Win32 스타일(WS_POPUP) 및 DWM 속성을 동기화 완료할 때까지 대기
        #[cfg(windows)]
        let ov_sync_rx = if let Ok(main_win) = self.main_window() {
            if let (Ok(main_hwnd), Ok(ov_hwnd)) = (main_win.hwnd(), overlay.hwnd()) {
                let main_raw = main_hwnd.0 as isize;
                let ov_raw = ov_hwnd.0 as isize;
                let (tx, rx) = tokio::sync::oneshot::channel::<()>();
                let _ = self.app_handle.run_on_main_thread(move || {
                    use windows_sys::Win32::UI::WindowsAndMessaging::{
                        GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, GWLP_HWNDPARENT,
                        GWL_EXSTYLE, GWL_STYLE, HWND_TOP, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
                    };
                    unsafe {
                        #[link(name = "kernel32")]
                        extern "system" {
                            fn LoadLibraryA(lpLibFileName: *const u8) -> *mut core::ffi::c_void;
                            fn GetProcAddress(
                                hModule: *mut core::ffi::c_void,
                                lpProcName: *const u8,
                            ) -> *mut core::ffi::c_void;
                        }
                        type DwmSetAttrFn = unsafe extern "system" fn(
                            *mut core::ffi::c_void,
                            u32,
                            *const core::ffi::c_void,
                            u32,
                        ) -> i32;
                        #[repr(C)]
                        struct Margins {
                            left: i32,
                            right: i32,
                            top: i32,
                            bottom: i32,
                        }
                        type DwmExtendFn = unsafe extern "system" fn(
                            *mut core::ffi::c_void,
                            *const Margins,
                        ) -> i32;
                        let dwm = LoadLibraryA(b"dwmapi.dll\0".as_ptr());
                        if !dwm.is_null() {
                            let proc = GetProcAddress(dwm, b"DwmSetWindowAttribute\0".as_ptr());
                            if !proc.is_null() {
                                let set_attr: DwmSetAttrFn = core::mem::transmute(proc);
                                let corner_none: u32 = 1;
                                let _ = set_attr(ov_raw as _, 33, (&corner_none as *const u32).cast(), 4);
                                let border_none: u32 = 0xFFFFFFFE;
                                let _ = set_attr(ov_raw as _, 34, (&border_none as *const u32).cast(), 4);
                            }
                            let ext_proc = GetProcAddress(dwm, b"DwmExtendFrameIntoClientArea\0".as_ptr());
                            if !ext_proc.is_null() {
                                let extend: DwmExtendFn = core::mem::transmute(ext_proc);
                                let margins = Margins { left: -1, right: -1, top: -1, bottom: -1 };
                                let _ = extend(ov_raw as _, &margins);
                            }
                        }
                        let cur_style = GetWindowLongPtrW(ov_raw as _, GWL_STYLE);
                        let clean_style = (cur_style & !(0x00CF_0000isize)) | (0x8000_0000u32 as isize);
                        SetWindowLongPtrW(ov_raw as _, GWL_STYLE, clean_style);
                        let cur_ex = GetWindowLongPtrW(ov_raw as _, GWL_EXSTYLE);
                        let clean_ex = (cur_ex & !(0x0004_0301isize)) | 0x0000_0080isize;
                        SetWindowLongPtrW(ov_raw as _, GWL_EXSTYLE, clean_ex);
                        SetWindowLongPtrW(ov_raw as _, GWLP_HWNDPARENT, main_raw);
                        SetWindowPos(
                            ov_raw as _,
                            HWND_TOP,
                            0,
                            0,
                            0,
                            0,
                            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                        );
                    }
                    let _ = tx.send(());
                });
                Some(rx)
            } else {
                None
            }
        } else {
            None
        };
        #[cfg(windows)]
        if let Some(rx) = ov_sync_rx {
            let _ = rx.await;
        }

        if let Ok(main_win) = self.main_window() {
            if let (Ok(main_pos), Ok(main_size), Ok(ov_size), Ok(scale)) = (
                main_win.inner_position(),
                main_win.inner_size(),
                overlay.outer_size(),
                main_win.scale_factor(),
            ) {
                let raw_x = main_pos.x + ((main_size.width as i32 - ov_size.width as i32) / 2);
                let x = raw_x
                    .max(main_pos.x)
                    .min(main_pos.x + (main_size.width as i32 - ov_size.width as i32).max(0));
                let y = main_pos.y + (36.0 * scale) as i32;
                let _ = overlay.set_position(tauri::PhysicalPosition::new(x, y));
                // Esc 후 Ctrl+K 재오픈 시 항상 종속(detached=false) 상태로 main 중앙 기준 리셋
                init_ai_overlay_attach_state(
                    x - main_pos.x,
                    y - main_pos.y,
                    main_pos.x,
                    main_pos.y,
                    x,
                    y,
                );
            }
        }
        set_overlay_active(true);
        overlay
            .show()
            .map_err(|_| AppError::internal_toast("오버레이 창을 표시할 수 없습니다."))?;
        if !click_through {
            focus_webview_window_programmatic(&self.app_handle, "ai_overlay");
            let app_clone = self.app_handle.clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_millis(45)).await;
                if is_overlay_active() {
                    focus_webview_window_programmatic(&app_clone, "ai_overlay");
                }
            });
        }
        let mode_str = match mode {
            OverlayMode::Hidden => "hidden",
            OverlayMode::CommandBar => "command_bar",
            OverlayMode::StatusBar => "status_bar",
            OverlayMode::MarkdownOverlay => "markdown_overlay",
        };
        let _ = self.app_handle.emit(
            "ai:overlay_mode_changed",
            serde_json::json!({
                "mode": mode_str,
                "opacity": opacity.unwrap_or(0.92),
            }),
        );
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
        const DOCK_CANVAS_W: f64 = 640.0;
        const DOCK_CANVAS_H: f64 = 520.0;
        const RGN_PAD: f64 = 32.0;

        if let Ok(mut guard) = LAST_DOCK_LOGICAL_SIZE.lock() {
            *guard = (width, height);
        }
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
                let rgn_radius = (36.0 * scale).round() as i32;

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
                        HWND_TOP, SWP_NOACTIVATE,
                    };
                    unsafe {
                        let owner = GetWindow(dock_raw as _, GW_OWNER) as isize;
                        let owner_changed = owner != main_raw;
                        if owner_changed {
                            SetWindowLongPtrW(dock_raw as _, GWLP_HWNDPARENT, main_raw);
                        }
                        if need_pos || owner_changed || !was_visible {
                            SetWindowPos(
                                dock_raw as _,
                                HWND_TOP,
                                tx,
                                ty,
                                canvas_pw,
                                canvas_ph,
                                SWP_NOACTIVATE | show_flag,
                            );
                        } else {
                            // 기존 위치 유지 시에도 Z-Order가 메인 뒤로 밀리지 않도록 HWND_TOP 보장
                            SetWindowPos(
                                dock_raw as _,
                                HWND_TOP,
                                0,
                                0,
                                0,
                                0,
                                0x0001 | 0x0002 | SWP_NOACTIVATE, // SWP_NOSIZE | SWP_NOMOVE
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
            #[cfg(windows)]
            if let Ok(fx_hwnd) = fx.hwnd() {
                let fx_raw = fx_hwnd.0 as isize;
                let fx_hide = fx.clone();
                let _ = self.app_handle.run_on_main_thread(move || {
                    use windows_sys::Win32::UI::WindowsAndMessaging::{
                        IsWindowVisible, SetWindowPos, ShowWindow, SWP_HIDEWINDOW, SWP_NOACTIVATE,
                        SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, SW_HIDE,
                    };
                    let _ = fx_hide.hide();
                    unsafe {
                        if IsWindowVisible(fx_raw as _) != 0 {
                            ShowWindow(fx_raw as _, SW_HIDE);
                            SetWindowPos(
                                fx_raw as _,
                                std::ptr::null_mut(),
                                0,
                                0,
                                0,
                                0,
                                SWP_HIDEWINDOW | SWP_NOACTIVATE | SWP_NOZORDER | SWP_NOMOVE | SWP_NOSIZE,
                            );
                        }
                    }
                });
                return Ok(());
            }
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
                            GetWindow, GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos,
                            GWLP_HWNDPARENT, GWL_EXSTYLE, GWL_STYLE, GW_OWNER, SWP_NOACTIVATE,
                            SWP_NOZORDER, SWP_SHOWWINDOW, WS_EX_NOACTIVATE, WS_EX_TRANSPARENT,
                        };
                        let _ = fx_win.set_ignore_cursor_events(true);
                        unsafe {
                            // WS_POPUP | WS_DISABLED + WS_EX_TRANSPARENT | WS_EX_NOACTIVATE 유지로 입력 가로채기 원천 차단
                            let cur_style = GetWindowLongPtrW(fx_raw as _, GWL_STYLE);
                            let clean_style = (cur_style & !(0x00CF_0000isize)) | (0x8800_0000u32 as isize);
                            if clean_style != cur_style {
                                SetWindowLongPtrW(fx_raw as _, GWL_STYLE, clean_style);
                            }
                            let cur_ex = GetWindowLongPtrW(fx_raw as _, GWL_EXSTYLE);
                            let clean_ex = cur_ex | (WS_EX_TRANSPARENT as isize) | (WS_EX_NOACTIVATE as isize);
                            if clean_ex != cur_ex {
                                SetWindowLongPtrW(fx_raw as _, GWL_EXSTYLE, clean_ex);
                            }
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
        let Some(webview) = self.child_webview(webview_id) else {
            return Ok((0, 0));
        };
        let Some(ctx_token) = self
            .tab_ctx_tokens
            .read()
            .ok()
            .and_then(|g| g.get(webview_id).cloned())
        else {
            return Ok((0, 0));
        };
        let req_id = Uuid::new_v4().to_string();
        let (tx, rx) = tokio::sync::oneshot::channel();
        if let Ok(mut guard) = self.pending_find_results.write() {
            guard.insert(req_id.clone(), tx);
        }
        let escaped_q = serde_json::to_string(query).unwrap_or_else(|_| "\"\"".to_string());
        let escaped_req = serde_json::to_string(&req_id).unwrap_or_else(|_| "\"\"".to_string());
        let escaped_tok = serde_json::to_string(&ctx_token).unwrap_or_else(|_| "\"\"".to_string());
        let backwards = !forward;
        let script = format!(
            r#"(() => {{
  const q = {escaped_q};
  const reqId = {escaped_req};
  const tok = {escaped_tok};
  let activeMatch = 0;
  let totalMatches = 0;
  try {{
    const trimmed = q;
    if (!trimmed) {{
      window.getSelection()?.removeAllRanges();
    }} else {{
      const lowerQ = trimmed.toLowerCase();
      const positions = [];
      const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {{
        const parent = node.parentElement;
        if (parent) {{
          const tag = parent.tagName;
          if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') continue;
          const st = window.getComputedStyle(parent);
          if (st.display === 'none' || st.visibility === 'hidden') continue;
        }}
        const text = (node.nodeValue || '').toLowerCase();
        let idx = 0;
        while (idx <= text.length - lowerQ.length) {{
          const hit = text.indexOf(lowerQ, idx);
          if (hit === -1) break;
          positions.push([node, hit]);
          idx = hit + Math.max(1, lowerQ.length);
        }}
      }}
      totalMatches = positions.length;
      const found = window.find(trimmed, false, {backwards}, true);
      if (totalMatches > 0 && found) {{
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {{
          const range = sel.getRangeAt(0);
          for (let i = 0; i < positions.length; i++) {{
            const [n, off] = positions[i];
            if (n === range.startContainer && Math.abs(off - range.startOffset) <= 1) {{
              activeMatch = i + 1;
              break;
            }}
          }}
          if (activeMatch === 0) {{
            activeMatch = 1;
          }}
        }}
      }}
    }}
  }} catch {{}}
  window.chrome?.webview?.postMessage?.(JSON.stringify({{
    type: 'glance-find-result',
    token: tok,
    requestId: reqId,
    activeMatch,
    totalMatches,
  }}));
}})();"#
        );
        let _ = webview.eval(&script);
        let res = tokio::time::timeout(std::time::Duration::from_millis(450), rx).await;
        if let Ok(mut guard) = self.pending_find_results.write() {
            guard.remove(&req_id);
        }
        Ok(res.ok().and_then(|r| r.ok()).unwrap_or((0, 0)))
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

    async fn get_page_html(&self, webview_id: &str) -> AppResult<String> {
        if let Some(wv) = self.child_webview(webview_id) {
            let req_id = Uuid::new_v4().to_string();
            let (tx, rx) = tokio::sync::oneshot::channel();
            if let Ok(mut guard) = self.pending_html_collect.write() {
                guard.insert(req_id.clone(), tx);
            }
            let ctx_tok = self
                .tab_ctx_tokens
                .read()
                .ok()
                .and_then(|g| g.get(webview_id).cloned())
                .unwrap_or_default();
            let script = format!(
                r#"(() => {{
  if (window.__GLANCE_COLLECT_API__ && window.__GLANCE_COLLECT_API__.sendHtmlToHost) {{
    window.__GLANCE_COLLECT_API__.sendHtmlToHost({req_id:?});
    return;
  }}
  try {{
    let targetDoc = document;
    let fallbackIframeSrc = '';
    const topTextLen = (document.body?.innerText || '').trim().length;
    const frames = Array.from(document.querySelectorAll('iframe'));
    let bestFrame = null;
    let bestArea = 0;
    for (const f of frames) {{
      const r = f.getBoundingClientRect();
      const area = r.width * r.height;
      if (r.width >= 300 && r.height >= 240 && area > bestArea) {{
        bestArea = area;
        bestFrame = f;
      }}
    }}
    if (bestFrame) {{
      try {{
        if (bestFrame.contentDocument && bestFrame.contentDocument.body) {{
          const frameTextLen = (bestFrame.contentDocument.body.innerText || '').trim().length;
          if (frameTextLen > topTextLen || topTextLen < 300) {{
            targetDoc = bestFrame.contentDocument;
          }}
        }}
      }} catch {{
        if (topTextLen < 300 && bestFrame.src && /^https?:\/\//i.test(bestFrame.src)) {{
          fallbackIframeSrc = bestFrame.src;
        }}
      }}
    }}
    const titleText = (targetDoc.title || document.title || '').trim();
    const authorMeta = targetDoc.querySelector('meta[name="author"]')?.getAttribute('content') || document.querySelector('meta[name="author"]')?.getAttribute('content') || '';
    const siteMeta = targetDoc.querySelector('meta[property="og:site_name"]')?.getAttribute('content') || document.querySelector('meta[property="og:site_name"]')?.getAttribute('content') || '';
    const rootEl = targetDoc.querySelector('article') || targetDoc.querySelector('main') || targetDoc.body || targetDoc.documentElement;
    const clone = rootEl ? rootEl.cloneNode(true) : null;
    if (clone && typeof clone.querySelectorAll === 'function') {{
      clone.querySelectorAll('script, style, noscript, svg, iframe, template').forEach((n) => n.remove());
    }}
    const bodyHtml = clone && 'innerHTML' in clone ? String(clone.innerHTML || '') : '';
    const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const iframeMarker = fallbackIframeSrc ? '<glance-iframe-src data-src="' + esc(fallbackIframeSrc) + '"></glance-iframe-src>' : '';
    const assembled = '<!doctype html><html><head><title>' + esc(titleText) + '</title>' +
      (authorMeta ? '<meta name="author" content="' + esc(authorMeta) + '">' : '') +
      (siteMeta ? '<meta property="og:site_name" content="' + esc(siteMeta) + '">' : '') +
      '</head><body>' + iframeMarker + '<article>' + bodyHtml.slice(0, 150000) + '</article></body></html>';
    window.chrome?.webview?.postMessage?.(JSON.stringify({{
      type: 'glance-html-collected',
      token: {ctx_tok:?},
      requestId: {req_id:?},
      html: assembled,
    }}));
  }} catch {{}}
}})();"#,
                req_id = req_id,
                ctx_tok = ctx_tok
            );
            if wv.eval(&script).is_ok() {
                if let Ok(Ok(html)) =
                    tokio::time::timeout(std::time::Duration::from_millis(800), rx).await
                {
                    // 크로스 오리진 대형 iframe(예: 블로그 본문 프레임)만 존재할 경우 src를 fetch해 보강
                    if let Some(start) = html.find("<glance-iframe-src data-src=\"") {
                        let rest = &html[start + "<glance-iframe-src data-src=\"".len()..];
                        if let Some(end) = rest.find('"') {
                            let iframe_url = rest[..end]
                                .replace("&amp;", "&")
                                .replace("&quot;", "\"");
                            if iframe_url.starts_with("http://") || iframe_url.starts_with("https://") {
                                if let Ok(client) = reqwest::Client::builder()
                                    .timeout(std::time::Duration::from_millis(2000))
                                    .build()
                                {
                                    if let Ok(resp) = client.get(&iframe_url).send().await {
                                        if let Ok(fetched) = resp.text().await {
                                            if !fetched.trim().is_empty() {
                                                return Ok(fetched);
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                    return Ok(html);
                }
            }
            if let Ok(mut guard) = self.pending_html_collect.write() {
                guard.remove(&req_id);
            }
        }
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
  const emitGlanceCmd = (url) => {
    if (window === window.top) {
      window.location.href = url;
    } else {
      try { window.top.postMessage({ __glanceCmdUrl: url }, "*"); } catch {}
    }
  };
  if (window === window.top) {
    window.addEventListener("message", (ev) => {
      if (ev.data && typeof ev.data.__glanceCmdUrl === "string" && ev.data.__glanceCmdUrl.startsWith("glance-cmd://")) {
        window.location.href = ev.data.__glanceCmdUrl;
      }
    });
  }
  const FORWARDED_CTRL_KEYS = new Set(["k", "l", "t", "w", "j", "f", "r", "p", "s", "\\", "=", "+", "-", "0", "tab"]);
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
  const handleKeyDown = (e) => {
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
    emitGlanceCmd("glance-cmd://shortcut?" + q.toString());
  };
  const handlePointerDown = (e) => {
    if (!e.isTrusted) return;
    if (window.__GLANCE_IS_OWN_POPUP_EVENT__ && window.__GLANCE_IS_OWN_POPUP_EVENT__(e)) return;
    const now = Date.now();
    if (now - lastDismissAt < 80) return;
    lastDismissAt = now;
    emitGlanceCmd("glance-cmd://dismiss-ephemeral?token=" + encodeURIComponent(TOKEN));
  };
  window.addEventListener("pointerdown", handlePointerDown, true);
  window.addEventListener("keydown", handleKeyDown, true);
  const attachIframeShortcuts = (frame) => {
    if (!frame || frame.__GLANCE_SHORTCUT_ATTACHED__) return;
    frame.__GLANCE_SHORTCUT_ATTACHED__ = true;
    const bind = () => {
      try {
        const fw = frame.contentWindow;
        if (!fw || fw.__GLANCE_IFRAME_SHORTCUTS__) return;
        fw.__GLANCE_IFRAME_SHORTCUTS__ = true;
        fw.addEventListener("pointerdown", handlePointerDown, true);
        fw.addEventListener("keydown", handleKeyDown, true);
      } catch {}
    };
    frame.addEventListener("load", bind);
    bind();
  };
  const scanIframes = () => {
    try { document.querySelectorAll("iframe").forEach(attachIframeShortcuts); } catch {}
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", scanIframes, { once: true });
  } else {
    scanIframes();
  }
  try {
    new MutationObserver(scanIframes).observe(document, { childList: true, subtree: true });
  } catch {}
  let lastMouseNavAt = 0;
  const forwardMouseNav = (e) => {
    if (e.button !== 3 && e.button !== 4) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    if (e.type === "pointerdown" || e.type === "mousedown") return;
    const now = Date.now();
    if (now - lastMouseNavAt < 120) return;
    lastMouseNavAt = now;
    const dir = e.button === 3 ? "back" : "forward";
    emitGlanceCmd("glance-cmd://mouse-nav?token=" + encodeURIComponent(TOKEN) + "&dir=" + dir);
  };
  for (const evt of ["pointerdown", "mousedown", "pointerup", "mouseup", "auxclick"]) {
    window.addEventListener(evt, forwardMouseNav, true);
  }
})();"#;

/// 미니 프리뷰 자식 WebView2 HWND에 현재 모니터 DPI 물리 픽셀 기준 하단 `radius_logical`px 곡률(`SetWindowRgn`)을 적용한다.
fn apply_preview_bottom_rounded_rgn(app_handle: &AppHandle, webview_id: &str, radius_logical: f64) {
    #[cfg(windows)]
    {
        let Some(main_win) = app_handle.get_window("main") else {
            return;
        };
        let Some(wv) = app_handle.get_webview(webview_id) else {
            return;
        };
        let (Ok(main_hwnd), Ok(pos), Ok(size)) = (main_win.hwnd(), wv.position(), wv.size()) else {
            return;
        };
        let scale = main_win.scale_factor().unwrap_or(1.0);
        let radius_px = (radius_logical * scale).round().max(1.0) as i32;
        let main_raw = main_hwnd.0 as isize;
        let tx = pos.x;
        let ty = pos.y;
        let tw = size.width as i32;
        let th = size.height as i32;
        let _ = app_handle.run_on_main_thread(move || {
            use windows_sys::Win32::Foundation::{BOOL, LPARAM, POINT, RECT};
            use windows_sys::Win32::Graphics::Gdi::{ClientToScreen, CreateRoundRectRgn, SetWindowRgn};
            use windows_sys::Win32::UI::WindowsAndMessaging::{EnumChildWindows, GetWindowRect};

            struct Ctx {
                target_left: i32,
                target_top: i32,
                tw: i32,
                th: i32,
                radius: i32,
            }
            unsafe extern "system" fn enum_cb(hwnd: *mut core::ffi::c_void, lparam: LPARAM) -> BOOL {
                let ctx = &*(lparam as *const Ctx);
                let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
                if GetWindowRect(hwnd as _, &mut r) != 0 {
                    let w = r.right - r.left;
                    let h = r.bottom - r.top;
                    if (r.left - ctx.target_left).abs() <= 4
                        && (r.top - ctx.target_top).abs() <= 4
                        && (w - ctx.tw).abs() <= 4
                        && (h - ctx.th).abs() <= 4
                    {
                        let hrgn = CreateRoundRectRgn(
                            0,
                            -ctx.radius,
                            w + 1,
                            h + 1,
                            ctx.radius * 2,
                            ctx.radius * 2,
                        );
                        if !hrgn.is_null() {
                            SetWindowRgn(hwnd as _, hrgn, 1);
                        }
                        return 0;
                    }
                }
                1
            }

            unsafe {
                let mut origin = POINT { x: 0, y: 0 };
                if ClientToScreen(main_raw as _, &mut origin) != 0 {
                    let ctx = Ctx {
                        target_left: origin.x + tx,
                        target_top: origin.y + ty,
                        tw,
                        th,
                        radius: radius_px,
                    };
                    EnumChildWindows(
                        main_raw as _,
                        Some(enum_cb),
                        (&ctx as *const Ctx) as LPARAM,
                    );
                }
            }
        });
    }
    #[cfg(not(windows))]
    {
        let _ = (app_handle, webview_id, radius_logical);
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

