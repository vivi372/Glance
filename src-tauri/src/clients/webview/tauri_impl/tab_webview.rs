use std::sync::Arc;
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{Emitter, LogicalPosition, LogicalSize, Url, WebviewBuilder, WebviewUrl};
use uuid::Uuid;

use super::scripts::{
    build_boost_injection_script, AGENT_CURSOR_HITL_SCRIPT_TEMPLATE,
    CONTEXT_COLLECT_SCRIPT_TEMPLATE, CONTEXT_MENU_SCRIPT_TEMPLATE,
    SHORTCUT_FORWARD_SCRIPT_TEMPLATE,
};
use super::tab_requests::{handle_glance_cmd_navigation, handle_web_resource_request, NavCmdContext};
use super::{offset_below_header, TauriWebviewController};
use crate::clients::webview::ViewportBounds;
use crate::shared::error::{AppError, AppResult};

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

        let nav_ctx = NavCmdContext {
            app: self.app_handle.clone(),
            tab_id: webview_id.to_string(),
            ctx_token: ctx_token.clone(),
            hooks: Arc::clone(&self.hooks),
            pending_dom: Arc::clone(&self.pending_dom_collect),
            pending_actions: Arc::clone(&self.pending_dom_actions),
            pending_diffs: Arc::clone(&self.pending_dom_diffs),
        };
        let hosts_for_nav = Arc::clone(&self.tab_hosts);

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
        let ctx_token_for_req = ctx_token;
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
                    handle_glance_cmd_navigation(&nav_url, &nav_ctx);
                    return false;
                }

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
    var img = new Image();
    img.src = 'https://glance-title.invalid/?token=' + encodeURIComponent(tok) + '&title=' + encodeURIComponent(t) + '&url=' + encodeURIComponent(window.location.href);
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
                handle_web_resource_request(
                    &req_url,
                    resp,
                    &app_for_req,
                    &tab_for_req,
                    &ctx_token_for_req,
                    &hooks_for_req,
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
}
