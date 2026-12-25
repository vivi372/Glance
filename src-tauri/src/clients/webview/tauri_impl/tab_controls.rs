use tauri::{LogicalPosition, LogicalSize, Manager, Url};

use super::scripts::build_boost_injection_script;
use super::{
    focus_webview_window_programmatic, is_overlay_active, offset_below_header,
    TauriWebviewController,
};
use crate::clients::webview::{BoostScriptEntry, HistoryAction, ViewportBounds};
use crate::shared::error::{AppError, AppResult};

impl TauriWebviewController {
    pub(super) async fn navigate_webview_impl(&self, webview_id: &str, url: &str) -> AppResult<()> {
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

    pub(super) async fn set_webview_bounds_impl(
        &self,
        webview_id: &str,
        bounds: ViewportBounds,
    ) -> AppResult<()> {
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

    pub(super) async fn set_webview_visible_impl(
        &self,
        webview_id: &str,
        visible: bool,
    ) -> AppResult<()> {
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

    pub(super) async fn hide_all_webviews_except_impl(
        &self,
        keep_ids: &[String],
    ) -> AppResult<()> {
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

    pub(super) async fn destroy_webview_impl(&self, webview_id: &str) -> AppResult<()> {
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

    pub(super) async fn set_zoom_impl(&self, webview_id: &str, zoom_factor: f64) -> AppResult<()> {
        if let Some(webview) = self.child_webview(webview_id) {
            webview
                .set_zoom(zoom_factor)
                .map_err(|_| AppError::internal_toast("화면 확대 배율을 변경할 수 없습니다."))?;
        }
        Ok(())
    }

    pub(super) async fn history_action_impl(
        &self,
        webview_id: &str,
        action: HistoryAction,
    ) -> AppResult<()> {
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

    pub(super) async fn set_muted_impl(&self, webview_id: &str, muted: bool) -> AppResult<()> {
        if let Some(webview) = self.child_webview(webview_id) {
            let script = format!(
                "document.querySelectorAll('video,audio').forEach(el => {{ el.muted = {muted}; }});"
            );
            let _ = webview.eval(&script);
        }
        Ok(())
    }

    pub(super) async fn find_in_page_impl(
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

    pub(super) async fn print_page_impl(&self, webview_id: &str) -> AppResult<()> {
        if let Some(webview) = self.child_webview(webview_id) {
            webview
                .print()
                .map_err(|_| AppError::internal_toast("인쇄 대화상자를 열 수 없습니다."))?;
        }
        Ok(())
    }

    pub(super) async fn clear_browsing_data_impl(
        &self,
        clear_cookies: bool,
        clear_cache: bool,
    ) -> AppResult<()> {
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

    pub(super) async fn sync_boost_scripts_impl(
        &self,
        boosts: &[BoostScriptEntry],
    ) -> AppResult<()> {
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
}
