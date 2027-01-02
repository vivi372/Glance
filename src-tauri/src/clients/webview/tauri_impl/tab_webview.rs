use std::sync::Arc;
use tauri::webview::PageLoadEvent;
use tauri::{Emitter, LogicalPosition, LogicalSize, Manager, Url, WebviewBuilder, WebviewUrl};
use uuid::Uuid;

use super::capture::{
    capture_region_jpeg_base64_with_mask, clear_freeze_buffer, prepare_freeze_frame_data_url,
    resolve_region_capture_action, RegionCaptureResolveResult,
};
use super::scripts::{
    build_adblock_cosmetic_script, build_boost_injection_script, AGENT_CURSOR_HITL_SCRIPT_TEMPLATE,
    CONTEXT_COLLECT_SCRIPT_TEMPLATE, CONTEXT_MENU_SCRIPT_TEMPLATE,
    PAGE_TRANSLATE_SCRIPT_TEMPLATE, SHORTCUT_FORWARD_SCRIPT_TEMPLATE, YOUTUBE_ADBLOCK_SCRIPT,
};
use super::tab_requests::{handle_glance_cmd_navigation, handle_web_resource_request, NavCmdContext};
use super::{offset_below_header, TauriWebviewController};
use crate::clients::webview::{RawDomContext, ViewportBounds};
use crate::shared::error::{AppError, AppResult};

pub(crate) fn is_allowed_new_window_scheme(url: &str) -> bool {
    let lower = url.trim().to_ascii_lowercase();
    lower.starts_with("http://") || lower.starts_with("https://") || lower == "about:blank"
}

fn is_oauth_popup_url(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    lower.contains("oauth")
        || lower.contains("accounts.google.com")
        || lower.contains("login.microsoftonline.com")
        || lower.contains("github.com/login")
        || lower.contains("appleid.apple.com")
}

impl TauriWebviewController {
    pub(super) async fn ensure_tab_webview_impl(
        &self,
        webview_id: &str,
        url: &str,
        bounds: ViewportBounds,
        visible: bool,
    ) -> AppResult<bool> {
        let is_ai_popup = webview_id.starts_with("ai-popup-");
        let bounds = if is_ai_popup {
            bounds
        } else {
            offset_below_header(bounds)
        };
        let _create_guard = self.webview_create_lock.lock().await;
        if let Some(existing) = self.child_webview(webview_id) {
            let _ = existing.set_position(LogicalPosition::new(bounds.x, bounds.y));
            let _ = existing.set_size(LogicalSize::new(bounds.width, bounds.height));
            if is_ai_popup {
                let _ = existing.set_zoom(0.75);
            }
            if visible {
                let _ = existing.show();
                if is_ai_popup {
                    super::overlay_windows::apply_bottom_rounded_rgn(
                        &self.app_handle,
                        "ai_popup",
                        webview_id,
                        5.0,
                    );
                }
            } else {
                let _ = existing.hide();
            }
            return Ok(false);
        }

        let parsed = Url::parse(url)
            .map_err(|_| AppError::browser_invalid_url("올바르지 않은 페이지 주소입니다."))?;
        let parent_win = if is_ai_popup {
            self.app_handle
                .get_window("ai_popup")
                .ok_or_else(|| AppError::internal_toast("AI 팝업 창을 찾을 수 없습니다."))?
        } else {
            self.main_window()?
        };

        if let Ok(mut hosts) = self.tab_hosts.write() {
            hosts.insert(
                webview_id.to_string(),
                parsed.host_str().unwrap_or_default().to_string(),
            );
        }

        let ctx_token = Uuid::new_v4().to_string();
        let initial_theme = self.current_theme();
        let initial_dark = initial_theme == "dark";
        let boost_script = build_boost_injection_script(&self.boosts);
        let init_script = format!(
            "{}\n{}\n{}\n{}\n{}\n{}\n{}",
            CONTEXT_MENU_SCRIPT_TEMPLATE
                .replace("__GLANCE_CTX_TOKEN__", &ctx_token)
                .replace("__GLANCE_THEME__", &initial_theme),
            CONTEXT_COLLECT_SCRIPT_TEMPLATE
                .replace("__GLANCE_CTX_TOKEN__", &ctx_token)
                .replace("__GLANCE_THEME__", &initial_theme),
            AGENT_CURSOR_HITL_SCRIPT_TEMPLATE
                .replace("__GLANCE_CTX_TOKEN__", &ctx_token)
                .replace("__GLANCE_THEME__", &initial_theme),
            PAGE_TRANSLATE_SCRIPT_TEMPLATE.replace("__GLANCE_CTX_TOKEN__", &ctx_token),
            SHORTCUT_FORWARD_SCRIPT_TEMPLATE.replace("__GLANCE_CTX_TOKEN__", &ctx_token),
            YOUTUBE_ADBLOCK_SCRIPT,
            boost_script
        );

        if let Ok(mut tokens) = self.tab_ctx_tokens.write() {
            tokens.insert(webview_id.to_string(), ctx_token.clone());
        }

        let nav_ctx = Arc::new(NavCmdContext {
            app: self.app_handle.clone(),
            tab_id: webview_id.to_string(),
            ctx_token: ctx_token.clone(),
            hooks: Arc::clone(&self.hooks),
            pending_dom: Arc::clone(&self.pending_dom_collect),
            pending_actions: Arc::clone(&self.pending_dom_actions),
            pending_diffs: Arc::clone(&self.pending_dom_diffs),
        });
        let nav_ctx_for_req = Arc::clone(&nav_ctx);
        let nav_ctx_for_wm = Arc::clone(&nav_ctx);
        let hosts_for_nav = Arc::clone(&self.tab_hosts);

        let hooks_for_load = Arc::clone(&self.hooks);
        let tab_for_load = webview_id.to_string();
        let ctx_token_for_load = ctx_token.clone();
        let theme_for_load = Arc::clone(&self.resolved_theme);

        let hosts_for_req = Arc::clone(&self.tab_hosts);
        let ctx_token_for_wm = ctx_token;
        let pending_find_for_wm = Arc::clone(&self.pending_find_results);
        let pending_html_for_wm = Arc::clone(&self.pending_html_collect);
        let pending_dom_for_wm = Arc::clone(&self.pending_dom_collect);
        let hooks_for_wm = Arc::clone(&self.hooks);
        let app_for_wm = self.app_handle.clone();
        let tab_for_wm = webview_id.to_string();
        let app_wv2 = self.app_handle.clone();
        let tab_wv2 = webview_id.to_string();
        let app_for_fs = self.app_handle.clone();
        let tab_for_fs = webview_id.to_string();
        let hooks_for_hist = Arc::clone(&self.hooks);
        let tab_for_hist = webview_id.to_string();
        let hooks_for_nav_done = Arc::clone(&self.hooks);
        let tab_for_nav_done = webview_id.to_string();
        let hooks_for_dl = Arc::clone(&self.hooks);
        let tab_for_dl = webview_id.to_string();
        let initial_bg = tauri::window::Color(255, 255, 255, 255);

        let builder = WebviewBuilder::new(webview_id, WebviewUrl::External(parsed))
            .background_color(initial_bg)
            .disable_drag_drop_handler()
            .initialization_script(&init_script)
            .on_navigation(move |nav_url| {
                if nav_url.scheme() == "glance-cmd" {
                    handle_glance_cmd_navigation(&nav_url, &nav_ctx);
                    return false;
                }

                clear_freeze_buffer(&nav_ctx.tab_id);
                TauriWebviewController::resolve_pending_dom_actions_for_navigation(
                    &nav_ctx.pending_actions,
                    &nav_ctx.tab_id,
                );
                if let Ok(mut hosts) = hosts_for_nav.write() {
                    hosts.insert(
                        nav_ctx.tab_id.clone(),
                        nav_url.host_str().unwrap_or_default().to_string(),
                    );
                }

                if let Ok(guard) = nav_ctx.hooks.read() {
                    if let Some(hooks) = guard.as_ref() {
                        hooks.on_navigation_started(&nav_ctx.tab_id, nav_url.as_str());
                        return true;
                    }
                }
                let _ = nav_ctx.app.emit(
                    "browser:navigation_updated",
                    serde_json::json!({
                        "tabId": nav_ctx.tab_id,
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
    if (window.chrome && window.chrome.webview && typeof window.chrome.webview.postMessage === 'function') {{
      window.chrome.webview.postMessage(JSON.stringify({{
        type: 'glance-page-title',
        token: tok,
        title: t,
        url: window.location.href
      }}));
    }} else {{
      var img = new Image();
      img.src = 'https://glance-title.invalid/?token=' + encodeURIComponent(tok) + '&title=' + encodeURIComponent(t) + '&url=' + encodeURIComponent(window.location.href);
    }}
  }};
  send();
  if (!window.__GLANCE_TITLE_OBS__) {{
    window.__GLANCE_TITLE_OBS__ = true;
    var titleEl = document.querySelector('title');
    var target = titleEl || document.head;
    if (target && typeof MutationObserver !== 'undefined') {{
      var opts = titleEl ? {{ childList: true, characterData: true, subtree: true }} : {{ childList: true }};
      new MutationObserver(function(){{ send(); }}).observe(target, opts);
    }}
    var wrapHistory = function(fnName) {{
      try {{
        var orig = history[fnName];
        if (typeof orig === 'function') {{
          history[fnName] = function() {{
            var r = orig.apply(this, arguments);
            setTimeout(send, 0);
            return r;
          }};
        }}
      }} catch (_e) {{}}
    }};
    wrapHistory('pushState');
    wrapHistory('replaceState');
    window.addEventListener('popstate', function(){{ setTimeout(send, 0); }});
    window.addEventListener('hashchange', function(){{ setTimeout(send, 0); }});
    window.addEventListener('yt-navigate-finish', function(){{ setTimeout(send, 0); }});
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
                            let page_host = payload.url().host_str().unwrap_or_default();
                            let cosmetic_css = hooks.get_cosmetic_adblock_css(page_host);
                            let cosmetic_script = build_adblock_cosmetic_script(cosmetic_css);
                            let _ = webview.eval(&cosmetic_script);
                            hooks.on_capture_thumbnail_requested(&tab_for_load);
                        }
                    }
                }
            })
            .on_web_resource_request(move |req, resp| {
                let req_url = req.uri().to_string();
                let is_top_level_doc = req
                    .headers()
                    .get("sec-fetch-dest")
                    .and_then(|v| v.to_str().ok())
                    .is_some_and(|v| v.eq_ignore_ascii_case("document"));
                handle_web_resource_request(
                    &req_url,
                    is_top_level_doc,
                    resp,
                    &nav_ctx_for_req,
                    &hosts_for_req,
                );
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

        let webview = parent_win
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
            super::sync_webview_preferred_color_scheme(&webview, initial_dark);
            let _ = webview.with_webview(move |platform_wv| {
                use webview2_com::Microsoft::Web::WebView2::Win32::{
                    ICoreWebView2NavigationCompletedEventArgs,
                    ICoreWebView2NewWindowRequestedEventArgs,
                    ICoreWebView2WebMessageReceivedEventArgs,
                };
                use webview2_com::{
                    take_pwstr, ContainsFullScreenElementChangedEventHandler,
                    HistoryChangedEventHandler, NavigationCompletedEventHandler,
                    NewWindowRequestedEventHandler, WebMessageReceivedEventHandler,
                };
                use windows_core::{IUnknown, BOOL, PWSTR};
                unsafe {
                    let Ok(core) = platform_wv.controller().CoreWebView2() else {
                        return;
                    };
                    let mut wm_token: i64 = 0;
                    let wm_handler = WebMessageReceivedEventHandler::create(Box::new(
                        move |_sender, args: Option<ICoreWebView2WebMessageReceivedEventArgs>| {
                            let Some(args) = args else {
                                return Ok(());
                            };
                            let mut msg_ptr = PWSTR::null();
                            if args.TryGetWebMessageAsString(&mut msg_ptr).is_ok() {
                                let msg = take_pwstr(msg_ptr);
                                if let Ok(v) = serde_json::from_str::<serde_json::Value>(&msg) {
                                    if v.get("token").and_then(|t| t.as_str())
                                        == Some(ctx_token_for_wm.as_str())
                                    {
                                        match v.get("type").and_then(|t| t.as_str()) {
                                            Some("glance-bridge-cmd") => {
                                                if let Some(cmd_url_str) =
                                                    v.get("url").and_then(|u| u.as_str())
                                                {
                                                    if let Ok(parsed_req) = Url::parse(cmd_url_str)
                                                    {
                                                        if parsed_req.host_str()
                                                            == Some("glance-cmd.invalid")
                                                        {
                                                            handle_glance_cmd_navigation(
                                                                &parsed_req,
                                                                &nav_ctx_for_wm,
                                                            );
                                                        } else if parsed_req.host_str()
                                                            == Some("glance-theme.invalid")
                                                        {
                                                            let mut color = String::new();
                                                            for (k, val) in
                                                                parsed_req.query_pairs()
                                                            {
                                                                if k == "color" {
                                                                    color = val.into_owned();
                                                                }
                                                            }
                                                            let _ = app_for_wm.emit(
                                                                "browser:theme_color_changed",
                                                                serde_json::json!({
                                                                    "tabId": tab_for_wm,
                                                                    "themeColor": color,
                                                                }),
                                                            );
                                                        }
                                                    }
                                                }
                                            }
                                            Some("glance-find-result") => {
                                                if let Some(req_id) =
                                                    v.get("requestId").and_then(|r| r.as_str())
                                                {
                                                    let active = v
                                                        .get("activeMatch")
                                                        .and_then(|n| n.as_u64())
                                                        .unwrap_or(0)
                                                        as u32;
                                                    let total = v
                                                        .get("totalMatches")
                                                        .and_then(|n| n.as_u64())
                                                        .unwrap_or(0)
                                                        as u32;
                                                    if let Ok(mut guard) =
                                                        pending_find_for_wm.write()
                                                    {
                                                        if let Some(tx) = guard.remove(req_id) {
                                                            let _ = tx.send((active, total));
                                                        }
                                                    }
                                                }
                                            }
                                            Some("glance-html-collected") => {
                                                if let Some(req_id) =
                                                    v.get("requestId").and_then(|r| r.as_str())
                                                {
                                                    let html = v
                                                        .get("html")
                                                        .and_then(|h| h.as_str())
                                                        .unwrap_or("")
                                                        .to_string();
                                                    if let Ok(mut guard) =
                                                        pending_html_for_wm.write()
                                                    {
                                                        if let Some(tx) = guard.remove(req_id) {
                                                            let _ = tx.send(html);
                                                        }
                                                    }
                                                }
                                            }
                                            Some("glance-dom-collected") => {
                                                if let Some(req_id) =
                                                    v.get("requestId").and_then(|r| r.as_str())
                                                {
                                                    if let Some(payload) = v.get("payload") {
                                                        if let Ok(parsed) =
                                                            serde_json::from_value::<RawDomContext>(
                                                                payload.clone(),
                                                            )
                                                        {
                                                            if let Ok(mut guard) =
                                                                pending_dom_for_wm.write()
                                                            {
                                                                if let Some(tx) =
                                                                    guard.remove(req_id)
                                                                {
                                                                    let _ = tx.send(parsed);
                                                                }
                                                            }
                                                        }
                                                    }
                                                }
                                            }
                                            Some("glance-user-gesture") => {
                                                if let Ok(guard) = hooks_for_wm.read() {
                                                    if let Some(hooks) = guard.as_ref() {
                                                        hooks.on_user_gesture(&tab_for_wm);
                                                    }
                                                }
                                            }
                                            Some("glance-page-title") => {
                                                let title = v
                                                    .get("title")
                                                    .and_then(|t| t.as_str())
                                                    .unwrap_or("")
                                                    .trim();
                                                let page_url = v
                                                    .get("url")
                                                    .and_then(|u| u.as_str())
                                                    .unwrap_or("");
                                                if !title.is_empty() {
                                                    if let Ok(guard) = hooks_for_wm.read() {
                                                        if let Some(hooks) = guard.as_ref() {
                                                            hooks.on_page_title_updated(
                                                                &tab_for_wm,
                                                                page_url,
                                                                title,
                                                            );
                                                        }
                                                    }
                                                }
                                            }
                                            Some("glance-selection-asked") => {
                                                if let Some(text) =
                                                    v.get("text").and_then(|t| t.as_str())
                                                {
                                                    if let Ok(guard) = hooks_for_wm.read() {
                                                        if let Some(hooks) = guard.as_ref() {
                                                            hooks.on_selection_asked(
                                                                &tab_for_wm,
                                                                text,
                                                            );
                                                        }
                                                    }
                                                }
                                            }
                                            Some("glance-translate-batch") => {
                                                if let Some(req_id) =
                                                    v.get("requestId").and_then(|r| r.as_str())
                                                {
                                                    let items_val = v
                                                        .get("items")
                                                        .cloned()
                                                        .unwrap_or(serde_json::Value::Array(vec![]));
                                                    if let Ok(guard) = hooks_for_wm.read() {
                                                        if let Some(hooks) = guard.as_ref() {
                                                            hooks.on_translate_batch_requested(
                                                                &tab_for_wm,
                                                                req_id,
                                                                items_val,
                                                            );
                                                        }
                                                    }
                                                }
                                            }
                                            Some("glance-start-region-capture") => {
                                                let app_clone = app_for_wm.clone();
                                                let tab_clone = tab_for_wm.clone();
                                                let capture_trace_id =
                                                    uuid::Uuid::new_v4().to_string();
                                                tauri::async_runtime::spawn(async move {
                                                    tokio::time::sleep(
                                                        std::time::Duration::from_millis(24),
                                                    )
                                                    .await;
                                                    let freeze_url =
                                                        prepare_freeze_frame_data_url(
                                                            &app_clone,
                                                            &tab_clone,
                                                            &capture_trace_id,
                                                        )
                                                        .await
                                                        .unwrap_or_default();
                                                    let freeze_json =
                                                        serde_json::to_string(&freeze_url)
                                                            .unwrap_or_else(|_| "\"\"".to_string());
                                                    if let Some(wv) =
                                                        app_clone.get_webview(&tab_clone)
                                                    {
                                                        let _ = wv.set_focus();
                                                        let script = format!(
                                                            "window.__GLANCE_COLLECT_API__?.startRegionCapture?.({freeze_json});"
                                                        );
                                                        let _ = wv.eval(&script);
                                                    }
                                                });
                                            }
                                            Some("glance-region-action") => {
                                                let action = v
                                                    .get("action")
                                                    .and_then(|s| s.as_str())
                                                    .unwrap_or("cancel")
                                                    .to_string();
                                                let x = v
                                                    .get("x")
                                                    .and_then(|n| n.as_u64())
                                                    .unwrap_or(0)
                                                    as u32;
                                                let y = v
                                                    .get("y")
                                                    .and_then(|n| n.as_u64())
                                                    .unwrap_or(0)
                                                    as u32;
                                                let width = v
                                                    .get("width")
                                                    .and_then(|n| n.as_u64())
                                                    .unwrap_or(0)
                                                    as u32;
                                                let height = v
                                                    .get("height")
                                                    .and_then(|n| n.as_u64())
                                                    .unwrap_or(0)
                                                    as u32;
                                                let css_w = v
                                                    .get("cssWidth")
                                                    .and_then(|n| n.as_u64())
                                                    .unwrap_or(width as u64)
                                                    as u32;
                                                let css_h = v
                                                    .get("cssHeight")
                                                    .and_then(|n| n.as_u64())
                                                    .unwrap_or(height as u64)
                                                    as u32;
                                                let capture_trace_id =
                                                    uuid::Uuid::new_v4().to_string();
                                                let app_clone = app_for_wm.clone();
                                                let tab_clone = tab_for_wm.clone();
                                                let hooks_clone = Arc::clone(&hooks_for_wm);
                                                tauri::async_runtime::spawn(async move {
                                                    match resolve_region_capture_action(
                                                        &app_clone,
                                                        &tab_clone,
                                                        &capture_trace_id,
                                                        &action,
                                                        x,
                                                        y,
                                                        width,
                                                        height,
                                                    )
                                                    .await
                                                    {
                                                        Ok(RegionCaptureResolveResult::Cancelled) => {}
                                                        Ok(RegionCaptureResolveResult::Copied) => {
                                                            let _ = app_clone.emit(
                                                                "browser:region_capture_feedback",
                                                                serde_json::json!({
                                                                    "kind": "copied",
                                                                    "width": css_w,
                                                                    "height": css_h,
                                                                }),
                                                            );
                                                        }
                                                        Ok(RegionCaptureResolveResult::Saved {
                                                            file_path,
                                                            ..
                                                        }) => {
                                                            let _ = app_clone.emit(
                                                                "browser:region_capture_feedback",
                                                                serde_json::json!({
                                                                    "kind": "saved",
                                                                    "width": css_w,
                                                                    "height": css_h,
                                                                    "filePath": file_path,
                                                                }),
                                                            );
                                                        }
                                                        Ok(RegionCaptureResolveResult::Ai {
                                                            base64,
                                                            width: out_w,
                                                            height: out_h,
                                                        }) => {
                                                            if let Ok(guard) = hooks_clone.read() {
                                                                if let Some(hooks) = guard.as_ref() {
                                                                    hooks.on_region_captured(
                                                                        &tab_clone, &base64, out_w, out_h,
                                                                    );
                                                                }
                                                            }
                                                        }
                                                        Err(err) => {
                                                            crate::shared::logger::log_warn(
                                                                &capture_trace_id,
                                                                "clients::webview",
                                                                &format!("영역 캡처 액션 처리 실패 action={action} reason={}", err.message),
                                                            );
                                                        }
                                                    }
                                                });
                                            }
                                            Some("glance-region-captured") => {
                                                let x = v
                                                    .get("x")
                                                    .and_then(|n| n.as_u64())
                                                    .unwrap_or(0)
                                                    as u32;
                                                let y = v
                                                    .get("y")
                                                    .and_then(|n| n.as_u64())
                                                    .unwrap_or(0)
                                                    as u32;
                                                let width = v
                                                    .get("width")
                                                    .and_then(|n| n.as_u64())
                                                    .unwrap_or(0)
                                                    as u32;
                                                let height = v
                                                    .get("height")
                                                    .and_then(|n| n.as_u64())
                                                    .unwrap_or(0)
                                                    as u32;
                                                let capture_trace_id =
                                                    uuid::Uuid::new_v4().to_string();
                                                crate::shared::logger::log_info(
                                                    &capture_trace_id,
                                                    "clients::webview",
                                                    &format!("region-captured WebMessageReceived tabId={tab_for_wm} x={x} y={y} size={width}x{height}"),
                                                );
                                                if width > 0 && height > 0 {
                                                    let app_clone = app_for_wm.clone();
                                                    let tab_clone = tab_for_wm.clone();
                                                    let hooks_clone = Arc::clone(&hooks_for_wm);
                                                    let trace_clone = capture_trace_id.clone();
                                                    tauri::async_runtime::spawn(async move {
                                                        let b64 = match capture_region_jpeg_base64_with_mask(
                                                            &app_clone,
                                                            &tab_clone,
                                                            &trace_clone,
                                                            x,
                                                            y,
                                                            width,
                                                            height,
                                                            true,
                                                        )
                                                        .await
                                                        {
                                                            Ok(encoded) => encoded,
                                                            Err(err) => {
                                                                crate::shared::logger::log_warn(
                                                                    &trace_clone,
                                                                    "clients::webview",
                                                                    &format!("영역 크롭 실패 tabId={tab_clone} reason={}", err.message),
                                                                );
                                                                String::new()
                                                            }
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
                                            _ => {}
                                        }
                                    }
                                }
                            }
                            Ok(())
                        },
                    ));
                    let _ = core.add_WebMessageReceived(&wm_handler, &mut wm_token);

                    let mut hist_token: i64 = 0;
                    let core_for_hist = core.clone();
                    let hist_handler = HistoryChangedEventHandler::create(Box::new(
                        move |_sender, _args: Option<IUnknown>| {
                            let mut back = BOOL(0);
                            let mut fwd = BOOL(0);
                            let _ = core_for_hist.CanGoBack(&mut back);
                            let _ = core_for_hist.CanGoForward(&mut fwd);
                            if let Ok(guard) = hooks_for_hist.read() {
                                if let Some(hooks) = guard.as_ref() {
                                    hooks.on_history_state_changed(
                                        &tab_for_hist,
                                        back.as_bool(),
                                        fwd.as_bool(),
                                    );
                                }
                            }
                            Ok(())
                        },
                    ));
                    let _ = core.add_HistoryChanged(&hist_handler, &mut hist_token);

                    let mut nav_done_token: i64 = 0;
                    let core_for_nav = core.clone();
                    let nav_done_handler = NavigationCompletedEventHandler::create(Box::new(
                        move |_sender, _args: Option<ICoreWebView2NavigationCompletedEventArgs>| {
                            let mut back = BOOL(0);
                            let mut fwd = BOOL(0);
                            let _ = core_for_nav.CanGoBack(&mut back);
                            let _ = core_for_nav.CanGoForward(&mut fwd);
                            if let Ok(guard) = hooks_for_nav_done.read() {
                                if let Some(hooks) = guard.as_ref() {
                                    hooks.on_history_state_changed(
                                        &tab_for_nav_done,
                                        back.as_bool(),
                                        fwd.as_bool(),
                                    );
                                }
                            }
                            Ok(())
                        },
                    ));
                    let _ = core.add_NavigationCompleted(&nav_done_handler, &mut nav_done_token);

                    let mut token: i64 = 0;
                    let handler = NewWindowRequestedEventHandler::create(Box::new(
                        move |_sender, args: Option<ICoreWebView2NewWindowRequestedEventArgs>| {
                            let Some(args) = args else {
                                return Ok(());
                            };
                            let mut uri_ptr = PWSTR::null();
                            let _ = args.Uri(&mut uri_ptr);
                            let url_str = take_pwstr(uri_ptr);
                            if !is_allowed_new_window_scheme(&url_str) {
                                let _ = args.SetHandled(true);
                                return Ok(());
                            }
                            let mut user_initiated = BOOL(0);
                            let _ = args.IsUserInitiated(&mut user_initiated);
                            if crate::clients::webview::should_block_non_user_preview_popup(
                                &tab_wv2,
                                user_initiated.as_bool(),
                            ) {
                                let _ = args.SetHandled(true);
                                crate::shared::logger::log_info(
                                    "webview",
                                    "clients::webview",
                                    &format!(
                                        "[DEBUG] 미니 프리뷰 비사용자 자동 팝업 차단 previewId={tab_wv2} url={url_str}"
                                    ),
                                );
                                return Ok(());
                            }
                            let has_size = args
                                .WindowFeatures()
                                .ok()
                                .map(|f| {
                                    let mut hs = BOOL(0);
                                    let _ = f.HasSize(&mut hs);
                                    hs.as_bool()
                                })
                                .unwrap_or(false);

                            if tab_wv2.starts_with("preview-") || tab_wv2.starts_with("ai-popup-") {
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

                            if has_size || is_oauth_popup_url(&url_str) {
                                let _ = args.SetHandled(false);
                            } else {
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

                    if !is_ai_popup {
                        let mut fs_token: i64 = 0;
                        let core_for_fs = core.clone();
                        let is_preview_fs = tab_for_fs.starts_with("preview-");
                        let fs_handler = ContainsFullScreenElementChangedEventHandler::create(
                            Box::new(move |_sender, _args: Option<IUnknown>| {
                                let mut is_full = BOOL(0);
                                let _ = core_for_fs.ContainsFullScreenElement(&mut is_full);
                                let fullscreen = is_full.as_bool();
                                super::update_page_fullscreen(&app_for_fs, &tab_for_fs, fullscreen);
                                if fullscreen && !is_preview_fs {
                                    if let (Some(main_win), Some(wv)) = (
                                        app_for_fs.get_webview_window("main"),
                                        app_for_fs.get_webview(&tab_for_fs),
                                    ) {
                                        if let (Ok(sz), Ok(scale)) =
                                            (main_win.inner_size(), main_win.scale_factor())
                                        {
                                            let lw = (sz.width as f64 / scale).max(1.0);
                                            let lh = (sz.height as f64 / scale).max(1.0);
                                            let _ = wv.set_position(LogicalPosition::new(0.0, 0.0));
                                            let _ = wv.set_size(LogicalSize::new(lw, lh));
                                        }
                                    }
                                }
                                Ok(())
                            }),
                        );
                        let _ = core.add_ContainsFullScreenElementChanged(&fs_handler, &mut fs_token);
                    }
                }
            });
        }

        if is_ai_popup {
            let _ = webview.set_zoom(0.75);
        }
        if visible {
            let _ = webview.show();
            if is_ai_popup {
                super::overlay_windows::apply_bottom_rounded_rgn(
                    &self.app_handle,
                    "ai_popup",
                    webview_id,
                    5.0,
                );
            }
        } else {
            let _ = webview.hide();
        }
        Ok(true)
    }
}
