use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Url, WebviewBuilder, WebviewUrl};
use tauri::webview::NewWindowResponse;

use crate::shared::error::{AppError, AppResult};
use crate::shared::logger::{log_info, log_warn};

const CONTEXT_MENU_SCRIPT: &str = include_str!("../../scripts/context_menu.js");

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

pub type AdblockFilterFn = Arc<dyn Fn(&str, &str) -> bool + Send + Sync>;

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
}

/// Tauri v2 `add_child` 기반 자식 WebView2 및 투명 플로팅 오버레이 창 제어 어댑터입니다.
pub struct TauriWebviewController {
    app_handle: AppHandle,
    adblock_filter: Option<AdblockFilterFn>,
}

impl TauriWebviewController {
    pub fn new(app_handle: AppHandle, adblock_filter: Option<AdblockFilterFn>) -> Self {
        Self {
            app_handle,
            adblock_filter,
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
        let app_for_nav = self.app_handle.clone();
        let tab_label = webview_id.to_string();
        let app_for_popup = self.app_handle.clone();
        let tab_for_popup = webview_id.to_string();
        let page_host = parsed.host_str().unwrap_or_default().to_string();
        let filter = self.adblock_filter.clone();

        let mut builder = WebviewBuilder::new(webview_id, WebviewUrl::External(parsed))
            .initialization_script(CONTEXT_MENU_SCRIPT)
            .on_navigation(move |nav_url| {
                let _ = app_for_nav.emit(
                    "browser:navigation_updated",
                    serde_json::json!({
                        "tabId": tab_label,
                        "url": nav_url.as_str(),
                        "title": nav_url.host_str().unwrap_or("페이지"),
                        "isLoading": true,
                        "canGoBack": false,
                        "canGoForward": false
                    }),
                );
                true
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
            });

        if let Some(ad_filter) = filter {
            builder = builder.on_web_resource_request(move |req, resp| {
                let req_url = req.uri().to_string();
                if ad_filter(&req_url, &page_host) {
                    *resp.status_mut() = tauri::http::StatusCode::FORBIDDEN;
                    *resp.body_mut() = std::borrow::Cow::Borrowed(&[]);
                }
            });
        }

        let webview = main_win
            .add_child(
                builder,
                LogicalPosition::new(bounds.x, bounds.y),
                LogicalSize::new(bounds.width, bounds.height),
            )
            .map_err(|_| AppError::internal_toast("웹 페이지 영역을 생성할 수 없습니다."))?;

        if !visible {
            let _ = webview.hide();
        }
        Ok(())
    }

    async fn navigate_webview(&self, webview_id: &str, url: &str) -> AppResult<()> {
        let parsed = Url::parse(url)
            .map_err(|_| AppError::browser_invalid_url("올바르지 않은 페이지 주소입니다."))?;
        let webview = self
            .child_webview(webview_id)
            .ok_or_else(|| AppError::internal_toast("대상 탭 화면을 찾을 수 없습니다."))?;

        webview
            .navigate(parsed)
            .map_err(|_| AppError::internal_toast("페이지 이동을 시작할 수 없습니다."))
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
    pub last_history_action: Option<HistoryAction>,
}

#[derive(Default)]
pub struct MockWebviewController {
    pub webviews: Mutex<HashMap<String, MockWebviewEntry>>,
    pub always_on_top: Mutex<bool>,
    pub overlay_mode: Mutex<Option<(OverlayMode, Option<f64>)>>,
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
}
