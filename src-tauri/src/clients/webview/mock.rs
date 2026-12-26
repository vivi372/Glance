use async_trait::async_trait;
use std::collections::HashMap;
use std::sync::Mutex;

use super::{
    BoostScriptEntry, DomActionRequest, DomActionResult, DomDiffSummary, HistoryAction,
    HitlPopoverRequest, OverlayMode, RawDomContext, ViewportBounds, WebviewController,
};
use crate::shared::error::{AppError, AppResult};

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
    pub mock_can_go_back: Mutex<HashMap<String, bool>>,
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
    ) -> AppResult<bool> {
        let mut guard = self
            .webviews
            .lock()
            .map_err(|_| AppError::internal_toast("웹뷰 상태를 기록할 수 없습니다."))?;
        let created = !guard.contains_key(webview_id);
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
        Ok(created)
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

    async fn hide_all_webviews_except(&self, keep_ids: &[String]) -> AppResult<()> {
        let mut guard = self
            .webviews
            .lock()
            .map_err(|_| AppError::internal_toast("웹뷰 상태를 기록할 수 없습니다."))?;
        for (id, entry) in guard.iter_mut() {
            if !keep_ids.iter().any(|keep| keep == id) {
                entry.visible = false;
            }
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

    async fn go_back_if_possible(&self, webview_id: &str) -> AppResult<bool> {
        let can = self
            .mock_can_go_back
            .lock()
            .ok()
            .and_then(|m| m.get(webview_id).copied())
            .unwrap_or(false);
        if can {
            if let Ok(mut guard) = self.webviews.lock() {
                if let Some(entry) = guard.get_mut(webview_id) {
                    entry.last_history_action = Some(HistoryAction::Back);
                }
            }
        }
        Ok(can)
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
            ..Default::default()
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

