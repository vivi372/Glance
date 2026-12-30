mod capture;
mod dom_bridge;
mod overlay_windows;
mod scripts;
mod tab_controls;
mod tab_requests;
mod tab_webview;

pub(crate) use capture::reveal_captured_file_in_explorer;

#[cfg(windows)]
pub(crate) use self::overlay_windows::apply_dock_rgn_for_scale;
#[cfg(test)]
pub(crate) use self::overlay_windows::reset_ai_overlay_attach_state;
pub(crate) use self::overlay_windows::AI_OVERLAY_ATTACH_STATE;
#[cfg(test)]
pub(crate) use self::tab_webview::is_allowed_new_window_scheme;

use async_trait::async_trait;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, RwLock};
use tauri::{AppHandle, Emitter, Manager};

use super::{
    BoostScriptEntry, DomActionRequest, DomActionResult, DomDiffSummary, FxOverlayMode,
    HistoryAction, HitlPopoverRequest, OverlayMode, RawDomContext, ViewportBounds,
    WebviewController, WebviewRuntimeHooks,
};
use crate::shared::error::{AppError, AppResult};

pub use capture::crop_region_to_base64;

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
pub(super) fn focus_webview_window_programmatic(app_handle: &AppHandle, label: &str) {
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
        #[cfg(windows)]
        let _ = wv.with_webview(|platform_wv| unsafe {
            use webview2_com::Microsoft::Web::WebView2::Win32::COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC;
            let _ = platform_wv
                .controller()
                .MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
        });
        let _ = wv.eval("window.focus();");
    }
}

const HEADER_HEIGHT_PX: f64 = 28.0;

/// 활성 웹뷰가 HTML5 전체화면(`ContainsFullScreenElement`) 상태인지 추적한다.
pub(super) static PAGE_FULLSCREEN_ACTIVE: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);
static PAGE_FULLSCREEN_TAB_ID: std::sync::Mutex<Option<String>> = std::sync::Mutex::new(None);

/// HTML5 전체화면 상태를 단일 진실 원천으로 갱신하고 `main` 창과 프론트에 동기화한다.
pub(super) fn update_page_fullscreen(app_handle: &AppHandle, tab_id: &str, fullscreen: bool) {
    PAGE_FULLSCREEN_ACTIVE.store(fullscreen, std::sync::atomic::Ordering::Relaxed);
    if let Ok(mut guard) = PAGE_FULLSCREEN_TAB_ID.lock() {
        *guard = if fullscreen {
            Some(tab_id.to_string())
        } else {
            None
        };
    }
    if let Some(main_win) = app_handle.get_webview_window("main") {
        let _ = main_win.set_fullscreen(fullscreen);
    }
    let _ = app_handle.emit(
        "browser:fullscreen_changed",
        serde_json::json!({
            "tabId": tab_id,
            "fullscreen": fullscreen,
        }),
    );
}

/// 지정된 탭이 현재 전체화면 소유 탭이면 전체화면을 대칭 해제한다.
pub(super) fn clear_page_fullscreen_if_tab(app_handle: &AppHandle, tab_id: &str) {
    let should_clear = PAGE_FULLSCREEN_TAB_ID
        .lock()
        .ok()
        .is_some_and(|g| g.as_deref() == Some(tab_id));
    if should_clear {
        update_page_fullscreen(app_handle, tab_id, false);
    }
}

/// 유지 목록(`keep_ids`)에 전체화면 소유 탭이 없으면 전체화면을 대칭 해제한다.
pub(super) fn clear_page_fullscreen_unless_in(app_handle: &AppHandle, keep_ids: &[String]) {
    let fs_tab = PAGE_FULLSCREEN_TAB_ID
        .lock()
        .ok()
        .and_then(|g| g.clone());
    if let Some(tid) = fs_tab {
        if !keep_ids.iter().any(|k| k == &tid) {
            update_page_fullscreen(app_handle, &tid, false);
        }
    }
}

/// 메인 창 최상단 28px 어댑티브 앱 헤더 아래에 자식 웹뷰를 정렬한다.
/// 전체화면 상태에서는 상단 헤더를 숨기므로 오프셋 보정을 건너뛴다.
pub(super) fn offset_below_header(bounds: ViewportBounds) -> ViewportBounds {
    if PAGE_FULLSCREEN_ACTIVE.load(std::sync::atomic::Ordering::Relaxed) {
        return ViewportBounds {
            x: bounds.x,
            y: bounds.y,
            width: bounds.width.max(1.0),
            height: bounds.height.max(1.0),
        };
    }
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

/// Tauri v2 `add_child` 기반 자식 WebView2 및 투명 플로팅 오버레이 창 제어 어댑터입니다.
pub struct TauriWebviewController {
    pub(super) app_handle: AppHandle,
    pub(super) tab_hosts: Arc<RwLock<HashMap<String, String>>>,
    pub(super) last_collected_urls: Arc<RwLock<HashMap<String, String>>>,
    pub(super) hooks: Arc<RwLock<Option<Arc<dyn WebviewRuntimeHooks>>>>,
    pub(super) boosts: Arc<RwLock<Vec<BoostScriptEntry>>>,
    pub(super) pending_dom_collect:
        Arc<RwLock<HashMap<String, tokio::sync::oneshot::Sender<RawDomContext>>>>,
    pub(super) pending_dom_actions:
        Arc<RwLock<HashMap<String, (String, tokio::sync::oneshot::Sender<DomActionResult>)>>>,
    pub(super) pending_dom_diffs:
        Arc<RwLock<HashMap<String, tokio::sync::oneshot::Sender<DomDiffSummary>>>>,
    pub(super) pending_find_results:
        Arc<RwLock<HashMap<String, tokio::sync::oneshot::Sender<(u32, u32)>>>>,
    pub(super) pending_html_collect:
        Arc<RwLock<HashMap<String, tokio::sync::oneshot::Sender<String>>>>,
    pub(super) tab_ctx_tokens: Arc<RwLock<HashMap<String, String>>>,
    pub(super) resolved_theme: Arc<RwLock<String>>,
    pub(super) webview_create_lock: tokio::sync::Mutex<()>,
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
            pending_find_results: Arc::new(RwLock::new(HashMap::new())),
            pending_html_collect: Arc::new(RwLock::new(HashMap::new())),
            tab_ctx_tokens: Arc::new(RwLock::new(HashMap::new())),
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
        let bg_color = tauri::window::Color(255, 255, 255, 255);
        for (label, wv) in self.app_handle.webviews() {
            if matches!(
                label.as_str(),
                "main"
                    | "dock"
                    | "ai_overlay"
                    | "ai_popup"
                    | "split_bar_left"
                    | "split_bar_right"
                    | "fx_overlay"
            ) {
                continue;
            }
            let _ = wv.set_background_color(Some(bg_color));
            let _ = wv.eval(&script);
            sync_webview_preferred_color_scheme(&wv, safe_theme == "dark");
        }
    }

    pub(super) fn current_theme(&self) -> String {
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

    pub(super) fn main_window(&self) -> AppResult<tauri::Window> {
        self.app_handle
            .get_window("main")
            .ok_or_else(|| AppError::internal_toast("메인 브라우저 창을 찾을 수 없습니다."))
    }

    pub(super) fn child_webview(&self, webview_id: &str) -> Option<tauri::Webview> {
        self.app_handle.get_webview(webview_id)
    }

    pub(super) fn notify_crash(&self, tab_id: &str, reason: &str) {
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
    ) -> AppResult<bool> {
        self.ensure_tab_webview_impl(webview_id, url, bounds, visible)
            .await
    }

    async fn navigate_webview(&self, webview_id: &str, url: &str) -> AppResult<()> {
        self.navigate_webview_impl(webview_id, url).await
    }

    async fn set_webview_bounds(&self, webview_id: &str, bounds: ViewportBounds) -> AppResult<()> {
        self.set_webview_bounds_impl(webview_id, bounds).await
    }

    async fn set_webview_visible(&self, webview_id: &str, visible: bool) -> AppResult<()> {
        self.set_webview_visible_impl(webview_id, visible).await
    }

    async fn hide_all_webviews_except(&self, keep_ids: &[String]) -> AppResult<()> {
        self.hide_all_webviews_except_impl(keep_ids).await
    }

    async fn destroy_webview(&self, webview_id: &str) -> AppResult<()> {
        capture::clear_freeze_buffer(webview_id);
        self.destroy_webview_impl(webview_id).await
    }

    async fn set_zoom(&self, webview_id: &str, zoom_factor: f64) -> AppResult<()> {
        self.set_zoom_impl(webview_id, zoom_factor).await
    }

    async fn history_action(&self, webview_id: &str, action: HistoryAction) -> AppResult<()> {
        self.history_action_impl(webview_id, action).await
    }

    async fn go_back_if_possible(&self, webview_id: &str) -> AppResult<bool> {
        self.go_back_if_possible_impl(webview_id).await
    }

    async fn set_always_on_top(&self, pinned: bool) -> AppResult<()> {
        self.set_always_on_top_impl(pinned).await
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
        self.set_overlay_window_impl(mode, opacity).await
    }

    async fn ensure_ai_popup_window(&self) -> AppResult<()> {
        self.ensure_ai_popup_window_impl().await
    }

    async fn close_ai_popup_window(&self) -> AppResult<()> {
        self.close_ai_popup_window_impl().await
    }

    async fn sync_dock_window(&self, width: f64, height: f64, visible: bool) -> AppResult<()> {
        self.sync_dock_window_impl(width, height, visible).await
    }

    async fn sync_split_bars(
        &self,
        visible: bool,
        left_bounds: Option<ViewportBounds>,
        right_bounds: Option<ViewportBounds>,
    ) -> AppResult<()> {
        self.sync_split_bars_impl(visible, left_bounds, right_bounds)
            .await
    }

    async fn sync_fx_overlay(&self, visible: bool) -> AppResult<()> {
        let mode = if visible {
            FxOverlayMode::Full
        } else {
            FxOverlayMode::Hidden
        };
        self.sync_fx_overlay_mode(mode).await
    }

    async fn sync_fx_overlay_mode(&self, mode: FxOverlayMode) -> AppResult<()> {
        self.sync_fx_overlay_mode_impl(mode).await
    }

    fn set_resolved_theme(&self, theme: &str) {
        self.apply_resolved_theme(theme);
    }

    async fn set_muted(&self, webview_id: &str, muted: bool) -> AppResult<()> {
        self.set_muted_impl(webview_id, muted).await
    }

    async fn find_in_page(
        &self,
        webview_id: &str,
        query: &str,
        forward: bool,
    ) -> AppResult<(u32, u32)> {
        self.find_in_page_impl(webview_id, query, forward).await
    }

    async fn print_page(&self, webview_id: &str) -> AppResult<()> {
        self.print_page_impl(webview_id).await
    }

    async fn clear_browsing_data(&self, clear_cookies: bool, clear_cache: bool) -> AppResult<()> {
        self.clear_browsing_data_impl(clear_cookies, clear_cache)
            .await
    }

    async fn sync_boost_scripts(&self, boosts: &[BoostScriptEntry]) -> AppResult<()> {
        self.sync_boost_scripts_impl(boosts).await
    }

    fn sync_adblock_cosmetic(&self) {
        let Ok(guard) = self.hooks.read() else {
            return;
        };
        let Some(hooks) = guard.as_ref() else {
            return;
        };
        let hosts = self
            .tab_hosts
            .read()
            .map(|m| m.clone())
            .unwrap_or_default();
        for (tab_id, host) in hosts {
            if let Some(wv) = self.child_webview(&tab_id) {
                let css = hooks.get_cosmetic_adblock_css(&host);
                let script = scripts::build_adblock_cosmetic_script(css);
                let _ = wv.eval(&script);
            }
        }
    }

    async fn get_page_html(&self, webview_id: &str) -> AppResult<String> {
        if let Some(wv) = self.child_webview(webview_id) {
            let req_id = uuid::Uuid::new_v4().to_string();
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
        self.collect_dom_context_impl(webview_id).await
    }

    async fn capture_screenshot_png(&self, webview_id: &str, apply_mask: bool) -> AppResult<Vec<u8>> {
        Ok(capture::capture_webview_png_with_mask(&self.app_handle, webview_id, apply_mask).await)
    }

    async fn evaluate_dom_diff(
        &self,
        webview_id: &str,
        previous_body: &str,
    ) -> AppResult<DomDiffSummary> {
        self.evaluate_dom_diff_impl(webview_id, previous_body).await
    }

    async fn execute_dom_action(
        &self,
        webview_id: &str,
        action: DomActionRequest,
    ) -> AppResult<DomActionResult> {
        self.execute_dom_action_impl(webview_id, action).await
    }

    async fn show_ai_cursor(
        &self,
        webview_id: &str,
        x: i32,
        y: i32,
        action_type: &str,
        target_label: Option<&str>,
    ) -> AppResult<()> {
        self.show_ai_cursor_impl(webview_id, x, y, action_type, target_label, None, None)
            .await
    }

    async fn show_ai_cursor_with_glow(
        &self,
        webview_id: &str,
        x: i32,
        y: i32,
        action_type: &str,
        target_label: Option<&str>,
        target_bounds: Option<crate::clients::webview::ElementBounds>,
        plan_badge: Option<&str>,
    ) -> AppResult<()> {
        self.show_ai_cursor_impl(
            webview_id,
            x,
            y,
            action_type,
            target_label,
            target_bounds,
            plan_badge,
        )
        .await
    }

    async fn update_ai_cursor_status(
        &self,
        webview_id: &str,
        status_text: &str,
        plan_badge: Option<&str>,
    ) -> AppResult<()> {
        self.update_ai_cursor_status_impl(webview_id, status_text, plan_badge)
            .await
    }

    async fn show_hitl_popover(
        &self,
        webview_id: &str,
        payload: HitlPopoverRequest,
    ) -> AppResult<()> {
        self.show_hitl_popover_impl(webview_id, payload).await
    }

    async fn clear_ai_overlays(&self, webview_id: &str) -> AppResult<()> {
        self.clear_ai_overlays_impl(webview_id).await
    }

    async fn start_region_capture(&self, webview_id: &str) -> AppResult<()> {
        let Some(wv) = self.child_webview(webview_id) else {
            return Err(AppError::validation_failed(
                "영역 캡처를 시작할 활성 웹뷰를 찾을 수 없습니다.",
            ));
        };
        let trace_id = uuid::Uuid::new_v4().to_string();
        let freeze_data_url =
            capture::prepare_freeze_frame_data_url(&self.app_handle, webview_id, &trace_id)
                .await
                .unwrap_or_default();
        let freeze_json = serde_json::to_string(&freeze_data_url)
            .unwrap_or_else(|_| "\"\"".to_string());
        let _ = wv.set_focus();
        let script = format!("window.__GLANCE_COLLECT_API__?.startRegionCapture?.({freeze_json});");
        wv.eval(&script)
            .map_err(|_| AppError::internal_toast("영역 캡처 오버레이를 실행할 수 없습니다."))?;
        crate::shared::logger::log_info(
            &trace_id,
            "clients::webview",
            &format!("영역 캡처 오버레이 시작 webviewId={webview_id}"),
        );
        Ok(())
    }

    async fn clear_captured_region_highlight(&self, webview_id: &str) -> AppResult<()> {
        if let Some(wv) = self.child_webview(webview_id) {
            let _ = wv.eval("window.__GLANCE_COLLECT_API__?.clearCapturedRegionHighlight?.();");
        }
        Ok(())
    }

    async fn eval_webview_script(&self, webview_id: &str, script: &str) -> AppResult<()> {
        if let Some(wv) = self.child_webview(webview_id) {
            let _ = wv.eval(script);
        }
        Ok(())
    }
}

pub(super) fn sync_webview_preferred_color_scheme(wv: &tauri::Webview, use_dark: bool) {
    #[cfg(windows)]
    {
        let _ = wv.with_webview(move |platform_wv| {
            use webview2_com::Microsoft::Web::WebView2::Win32::{
                ICoreWebView2_13, COREWEBVIEW2_PREFERRED_COLOR_SCHEME_DARK,
                COREWEBVIEW2_PREFERRED_COLOR_SCHEME_LIGHT,
            };
            use windows_core::Interface;
            unsafe {
                if let Ok(core) = platform_wv.controller().CoreWebView2() {
                    if let Ok(core13) = core.cast::<ICoreWebView2_13>() {
                        if let Ok(profile) = core13.Profile() {
                            let scheme = if use_dark {
                                COREWEBVIEW2_PREFERRED_COLOR_SCHEME_DARK
                            } else {
                                COREWEBVIEW2_PREFERRED_COLOR_SCHEME_LIGHT
                            };
                            let _ = profile.SetPreferredColorScheme(scheme);
                        }
                    }
                }
            }
        });
    }
    #[cfg(not(windows))]
    let _ = (wv, use_dark);
}
