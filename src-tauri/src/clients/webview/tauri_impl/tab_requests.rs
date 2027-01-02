use std::collections::HashMap;
use std::sync::{Arc, RwLock};
use tauri::{AppHandle, Emitter, Manager, Url};

use super::capture::{capture_webview_png_with_mask, crop_region_to_base64};
use crate::clients::webview::{
    DomActionResult, DomDiffSummary, RawDomContext, WebviewRuntimeHooks,
};

pub(super) struct NavCmdContext {
    pub app: AppHandle,
    pub tab_id: String,
    pub ctx_token: String,
    pub hooks: Arc<RwLock<Option<Arc<dyn WebviewRuntimeHooks>>>>,
    pub pending_dom: Arc<RwLock<HashMap<String, tokio::sync::oneshot::Sender<RawDomContext>>>>,
    pub pending_actions:
        Arc<RwLock<HashMap<String, (String, tokio::sync::oneshot::Sender<DomActionResult>)>>>,
    pub pending_diffs: Arc<RwLock<HashMap<String, tokio::sync::oneshot::Sender<DomDiffSummary>>>>,
}

fn dispatch_context_menu_from_query(
    nav_url: &Url,
    tab_id: &str,
    ctx_token: &str,
    hooks_lock: &Arc<RwLock<Option<Arc<dyn WebviewRuntimeHooks>>>>,
) {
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
    if token.as_deref() != Some(ctx_token) {
        return;
    }
    if let (Some(act), Ok(guard)) = (action, hooks_lock.read()) {
        if let Some(hooks) = guard.as_ref() {
            if act == "ask_ai" {
                if let Some(sel) = selected_text
                    .map(|s| s.trim().chars().take(500).collect::<String>())
                    .filter(|s| !s.is_empty())
                {
                    hooks.on_selection_asked(tab_id, &sel);
                }
            } else {
                hooks.on_context_menu_action(tab_id, &act, link_url, image_url);
            }
        }
    }
}

/// `https://glance-cmd.invalid/` 내부 브리지 URL을 파싱해 해당 런타임 훅 및 비동기 대기 채널로 라우팅한다.
pub(super) fn handle_glance_cmd_navigation(nav_url: &Url, ctx: &NavCmdContext) {
    let cmd = if nav_url.host_str() == Some("glance-cmd.invalid") {
        nav_url.path().trim_start_matches('/')
    } else {
        nav_url.host_str().unwrap_or_default()
    };
    match Some(cmd) {
        Some("context-menu") => {
            dispatch_context_menu_from_query(nav_url, &ctx.tab_id, &ctx.ctx_token, &ctx.hooks);
        }
        Some("dismiss-ephemeral") => {
            let valid = nav_url
                .query_pairs()
                .any(|(k, v)| k == "token" && v == ctx.ctx_token.as_str());
            if valid {
                let _ = ctx.app.emit(
                    "ui:dismiss_ephemeral",
                    serde_json::json!({ "source": format!("webview:{}", ctx.tab_id) }),
                );
            }
        }
        Some("selection-asked") => {
            let mut token: Option<String> = None;
            let mut text: Option<String> = None;
            for (k, v) in nav_url.query_pairs() {
                match k.as_ref() {
                    "token" => token = Some(v.into_owned()),
                    "text" => text = Some(v.into_owned()),
                    _ => {}
                }
            }
            if token.as_deref() == Some(ctx.ctx_token.as_str()) {
                if let (Some(sel), Ok(guard)) = (text, ctx.hooks.read()) {
                    if let Some(hooks) = guard.as_ref() {
                        hooks.on_selection_asked(&ctx.tab_id, &sel);
                    }
                }
            }
        }
        Some("dom-collected") => {
            resolve_pending_json(nav_url, &ctx.ctx_token, &ctx.pending_dom);
        }
        Some("dom-action-result") => {
            resolve_pending_action_json(nav_url, &ctx.ctx_token, &ctx.pending_actions);
        }
        Some("dom-diff-result") => {
            resolve_pending_json(nav_url, &ctx.ctx_token, &ctx.pending_diffs);
        }
        Some("region-captured") => {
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
            if token.as_deref() != Some(ctx.ctx_token.as_str()) {
                return;
            }
            if let Some(b64) = crop.filter(|s| !s.is_empty()) {
                if let Ok(guard) = ctx.hooks.read() {
                    if let Some(hooks) = guard.as_ref() {
                        hooks.on_region_captured(&ctx.tab_id, &b64, width, height);
                    }
                }
            } else if width > 0 && height > 0 {
                let app_clone = ctx.app.clone();
                let tab_clone = ctx.tab_id.clone();
                let hooks_clone = Arc::clone(&ctx.hooks);
                tauri::async_runtime::spawn(async move {
                    let png_bytes = capture_webview_png_with_mask(&app_clone, &tab_clone, true).await;
                    let b64 = if png_bytes.is_empty() {
                        String::new()
                    } else {
                        crop_region_to_base64(&png_bytes, x, y, width, height).unwrap_or_default()
                    };
                    if let Ok(guard) = hooks_clone.read() {
                        if let Some(hooks) = guard.as_ref() {
                            hooks.on_region_captured(&tab_clone, &b64, width, height);
                        }
                    }
                });
            }
        }
        Some("shortcut") => {
            let mut token: Option<String> = None;
            let mut key: Option<String> = None;
            let mut ctrl_key = false;
            let mut shift_key = false;
            let mut alt_key = false;
            for (k, v) in nav_url.query_pairs() {
                match k.as_ref() {
                    "token" => token = Some(v.into_owned()),
                    "key" => key = Some(v.into_owned()),
                    "ctrl" => ctrl_key = v == "true",
                    "shift" => shift_key = v == "true",
                    "alt" => alt_key = v == "true",
                    _ => {}
                }
            }
            if token.as_deref() == Some(ctx.ctx_token.as_str()) {
                if let Some(k) = key {
                    if k.eq_ignore_ascii_case("x") && alt_key && !ctrl_key && !shift_key {
                        let app_c = ctx.app.clone();
                        let tab_c = ctx.tab_id.clone();
                        tauri::async_runtime::spawn(async move {
                            let state = app_c.state::<crate::AppState>();
                            let _ = state.browser.start_region_capture(Some(tab_c)).await;
                        });
                    } else {
                        let _ = ctx.app.emit(
                            "browser:shortcut_forwarded",
                            serde_json::json!({
                                "key": k,
                                "ctrlKey": ctrl_key,
                                "shiftKey": shift_key,
                                "altKey": alt_key,
                            }),
                        );
                    }
                }
            }
        }
        Some("shortcut-keyup") => {
            let mut token: Option<String> = None;
            let mut key: Option<String> = None;
            for (k, v) in nav_url.query_pairs() {
                match k.as_ref() {
                    "token" => token = Some(v.into_owned()),
                    "key" => key = Some(v.into_owned()),
                    _ => {}
                }
            }
            if token.as_deref() == Some(ctx.ctx_token.as_str()) {
                if let Some(k) = key {
                    let _ = ctx.app.emit(
                        "browser:shortcut_keyup",
                        serde_json::json!({ "key": k }),
                    );
                }
            }
        }
        Some("mouse-nav") => {
            let mut token: Option<String> = None;
            let mut dir: Option<String> = None;
            for (k, v) in nav_url.query_pairs() {
                match k.as_ref() {
                    "token" => token = Some(v.into_owned()),
                    "dir" => dir = Some(v.into_owned()),
                    _ => {}
                }
            }
            if token.as_deref() == Some(ctx.ctx_token.as_str()) && !ctx.tab_id.starts_with("preview-") {
                if let Some(d) = dir.filter(|s| s == "back" || s == "forward") {
                    let _ = ctx.app.emit(
                        "browser:mouse_nav",
                        serde_json::json!({ "direction": d }),
                    );
                }
            }
        }
        Some("hitl-resolve") => {
            let mut token: Option<String> = None;
            let mut task_id: Option<String> = None;
            let mut action_id: Option<String> = None;
            let mut decision: Option<String> = None;
            let mut modified_text: Option<String> = None;
            let mut reject_reason: Option<String> = None;
            let mut auto_approve_rev = false;
            for (k, v) in nav_url.query_pairs() {
                match k.as_ref() {
                    "token" => token = Some(v.into_owned()),
                    "taskId" => task_id = Some(v.into_owned()),
                    "actionId" => action_id = Some(v.into_owned()),
                    "decision" => decision = Some(v.into_owned()),
                    "modifiedText" => modified_text = Some(v.into_owned()),
                    "rejectReason" => reject_reason = Some(v.into_owned()),
                    "autoApproveReversible" => {
                        auto_approve_rev = matches!(v.as_ref(), "1" | "true");
                    }
                    _ => {}
                }
            }
            if token.as_deref() == Some(ctx.ctx_token.as_str()) {
                if let (Some(tid), Some(aid), Some(dec), Ok(guard)) =
                    (task_id, action_id, decision, ctx.hooks.read())
                {
                    let eff_dec = if dec == "approve" && auto_approve_rev {
                        "approve_auto"
                    } else {
                        dec.as_str()
                    };
                    if let Some(hooks) = guard.as_ref() {
                        hooks.on_hitl_resolved(&tid, &aid, eff_dec, modified_text, reject_reason);
                    }
                }
            }
        }
        Some("hitl-aborted") => {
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
            if token.as_deref() == Some(ctx.ctx_token.as_str()) {
                if let (Some(tid), Some(trig), Ok(guard)) = (task_id, trigger, ctx.hooks.read()) {
                    if let Some(hooks) = guard.as_ref() {
                        hooks.on_hitl_aborted_by_user(&ctx.tab_id, &tid, &trig);
                    }
                }
            }
        }
        Some("page-title") => {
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
            if token.as_deref() == Some(ctx.ctx_token.as_str()) {
                if let (Some(t), Ok(guard)) = (title, ctx.hooks.read()) {
                    if let Some(hooks) = guard.as_ref() {
                        hooks.on_page_title_updated(
                            &ctx.tab_id,
                            page_url.as_deref().unwrap_or(""),
                            &t,
                        );
                    }
                }
            }
        }
        Some("theme-color") => {
            let mut token: Option<String> = None;
            let mut color = String::new();
            for (k, v) in nav_url.query_pairs() {
                match k.as_ref() {
                    "token" => token = Some(v.into_owned()),
                    "color" => color = v.into_owned(),
                    _ => {}
                }
            }
            if token.as_deref() == Some(ctx.ctx_token.as_str()) {
                let _ = ctx.app.emit(
                    "browser:theme_color_changed",
                    serde_json::json!({
                        "tabId": ctx.tab_id,
                        "themeColor": color,
                    }),
                );
            }
        }
        _ => {}
    }
}

fn resolve_pending_json<T: serde::de::DeserializeOwned>(
    nav_url: &Url,
    ctx_token: &str,
    pending: &Arc<RwLock<HashMap<String, tokio::sync::oneshot::Sender<T>>>>,
) {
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
    if token.as_deref() != Some(ctx_token) {
        return;
    }
    if let (Some(req_id), Some(json_str)) = (request_id, payload) {
        if let Ok(parsed) = serde_json::from_str::<T>(&json_str) {
            if let Ok(mut guard) = pending.write() {
                if let Some(tx) = guard.remove(&req_id) {
                    let _ = tx.send(parsed);
                }
            }
        }
    }
}

fn resolve_pending_action_json(
    nav_url: &Url,
    ctx_token: &str,
    pending: &Arc<RwLock<HashMap<String, (String, tokio::sync::oneshot::Sender<DomActionResult>)>>>,
) {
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
    if token.as_deref() != Some(ctx_token) {
        return;
    }
    if let (Some(req_id), Some(json_str)) = (request_id, payload) {
        if let Ok(parsed) = serde_json::from_str::<DomActionResult>(&json_str) {
            if let Ok(mut guard) = pending.write() {
                if let Some((_, tx)) = guard.remove(&req_id) {
                    let _ = tx.send(parsed);
                }
            }
        }
    }
}

/// `on_web_resource_request`에서 가상 호스트 요청과 광고 차단 규칙을 처리한다.
pub(super) fn handle_web_resource_request(
    req_url: &str,
    is_top_level_document: bool,
    resp: &mut tauri::http::Response<std::borrow::Cow<'static, [u8]>>,
    nav_ctx: &NavCmdContext,
    hosts_lock: &Arc<RwLock<HashMap<String, String>>>,
) {
    let app = &nav_ctx.app;
    let tab_id = &nav_ctx.tab_id;
    let ctx_token = &nav_ctx.ctx_token;
    let hooks_lock = &nav_ctx.hooks;
    if req_url.starts_with("https://glance-cmd.invalid/") {
        if let Ok(parsed_req) = Url::parse(req_url) {
            handle_glance_cmd_navigation(&parsed_req, nav_ctx);
        }
        *resp.status_mut() = tauri::http::StatusCode::NO_CONTENT;
        *resp.body_mut() = std::borrow::Cow::Borrowed(&[]);
        return;
    }
    if req_url.starts_with("https://glance-theme.invalid/") {
        if let Ok(parsed_req) = Url::parse(req_url) {
            let valid_tok = parsed_req
                .query_pairs()
                .any(|(k, v)| k == "token" && v == ctx_token.as_str());
            if valid_tok {
                let color = parsed_req
                    .query_pairs()
                    .find(|(k, _)| k == "color")
                    .map(|(_, v)| v.to_string())
                    .unwrap_or_default();
                let _ = app.emit(
                    "browser:theme_color_changed",
                    serde_json::json!({
                        "tabId": tab_id,
                        "themeColor": color,
                    }),
                );
            }
        }
        *resp.status_mut() = tauri::http::StatusCode::NO_CONTENT;
        *resp.body_mut() = std::borrow::Cow::Borrowed(&[]);
        return;
    }
    if req_url.starts_with("https://glance-title.invalid/") {
        if let Ok(parsed_req) = Url::parse(req_url) {
            let mut token: Option<String> = None;
            let mut title: Option<String> = None;
            let mut page_url: Option<String> = None;
            for (k, v) in parsed_req.query_pairs() {
                match k.as_ref() {
                    "token" => token = Some(v.into_owned()),
                    "title" => title = Some(v.into_owned()),
                    "url" => page_url = Some(v.into_owned()),
                    _ => {}
                }
            }
            if token.as_deref() == Some(ctx_token) {
                if let (Some(t), Ok(guard)) = (title, hooks_lock.read()) {
                    if let Some(hooks) = guard.as_ref() {
                        hooks.on_page_title_updated(
                            tab_id,
                            page_url.as_deref().unwrap_or(""),
                            &t,
                        );
                    }
                }
            }
        }
        *resp.status_mut() = tauri::http::StatusCode::NO_CONTENT;
        *resp.body_mut() = std::borrow::Cow::Borrowed(&[]);
        return;
    }
    if req_url.starts_with("https://glance-gesture.invalid/") {
        if let Ok(parsed_req) = Url::parse(req_url) {
            let valid_tok = parsed_req
                .query_pairs()
                .any(|(k, v)| k == "token" && v == ctx_token.as_str());
            if valid_tok {
                if let Ok(guard) = hooks_lock.read() {
                    if let Some(hooks) = guard.as_ref() {
                        hooks.on_user_gesture(tab_id);
                    }
                }
            }
        }
        *resp.status_mut() = tauri::http::StatusCode::NO_CONTENT;
        *resp.body_mut() = std::borrow::Cow::Borrowed(&[]);
        return;
    }
    // 최상위 문서 네비게이션은 403으로 깨지지 않도록 차단 대상에서 제외한다.
    if is_top_level_document {
        return;
    }
    let current_host = hosts_lock
        .read()
        .ok()
        .and_then(|m| m.get(tab_id).cloned())
        .unwrap_or_default();
    let should_block = hooks_lock
        .read()
        .ok()
        .and_then(|guard| {
            guard
                .as_ref()
                .map(|h| h.should_block_request(req_url, &current_host))
        })
        .unwrap_or(false);
    if should_block {
        *resp.status_mut() = tauri::http::StatusCode::FORBIDDEN;
        *resp.body_mut() = std::borrow::Cow::Borrowed(&[]);
    }
}
