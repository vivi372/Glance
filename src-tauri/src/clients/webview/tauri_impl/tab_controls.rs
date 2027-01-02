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
            if visible {
                if webview_id.starts_with("preview-") {
                    super::overlay_windows::apply_bottom_rounded_rgn(
                        &self.app_handle,
                        "main",
                        webview_id,
                        16.0,
                    );
                } else if webview_id.starts_with("ai-popup-") {
                    super::overlay_windows::apply_bottom_rounded_rgn(
                        &self.app_handle,
                        "ai_popup",
                        webview_id,
                        5.0,
                    );
                }
                self.raise_dock_on_top();
            } else if !is_overlay_active() {
                focus_webview_window_programmatic(&self.app_handle, "main");
            }
        }
        Ok(())
    }

    pub(super) async fn hide_all_webviews_except_impl(
        &self,
        keep_ids: &[String],
    ) -> AppResult<()> {
        super::clear_page_fullscreen_unless_in(&self.app_handle, keep_ids);
        for (label, wv) in self.app_handle.webviews() {
            if matches!(
                label.as_str(),
                "main"
                    | "ai_overlay"
                    | "ai_popup"
                    | "dock"
                    | "split_bar_left"
                    | "split_bar_right"
                    | "fx_overlay"
            ) || label.starts_with("ai-popup-")
            {
                continue;
            }
            if !keep_ids.iter().any(|keep| keep == &label) {
                let _ = wv.hide();
            }
        }
        Ok(())
    }

    pub(super) async fn destroy_webview_impl(&self, webview_id: &str) -> AppResult<()> {
        super::clear_page_fullscreen_if_tab(&self.app_handle, webview_id);
        if webview_id.starts_with("preview-") {
            if let Some(wv) = self.app_handle.get_webview(webview_id) {
                let _ = wv.eval(
                    "if(document.fullscreenElement && document.exitFullscreen){document.exitFullscreen().catch(function(){});}",
                );
                // WebView2가 ContainsFullScreenElementChanged(false)를 처리해 OS 작업표시줄을 복구할 시간을 확보한다.
                tokio::time::sleep(std::time::Duration::from_millis(140)).await;
            }
            if let Some(main_win) = self.app_handle.get_webview_window("main") {
                let _ = main_win.set_fullscreen(false);
            }
        }
        if let Ok(mut hosts) = self.tab_hosts.write() {
            hosts.remove(webview_id);
        }
        if let Ok(mut tokens) = self.tab_ctx_tokens.write() {
            tokens.remove(webview_id);
        }
        if let Ok(mut collected) = self.last_collected_urls.write() {
            collected.remove(webview_id);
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

    /// 네이티브 WebView2 `CanGoBack()` 확인 후 가능한 경우에만 `GoBack()`을 실행합니다.
    pub(super) async fn go_back_if_possible_impl(&self, webview_id: &str) -> AppResult<bool> {
        let Some(webview) = self.child_webview(webview_id) else {
            return Ok(false);
        };
        #[cfg(target_os = "windows")]
        {
            let (tx, rx) = tokio::sync::oneshot::channel();
            let res = webview.with_webview(move |platform_wv| unsafe {
                let mut went_back = false;
                if let Ok(core) = platform_wv.controller().CoreWebView2() {
                    let mut can_back = Default::default();
                    if core.CanGoBack(&mut can_back).is_ok() && can_back.as_bool() {
                        went_back = core.GoBack().is_ok();
                    }
                }
                let _ = tx.send(went_back);
            });
            if res.is_err() {
                return Ok(false);
            }
            return Ok(rx.await.unwrap_or(false));
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = webview.eval("window.history.back();");
            Ok(true)
        }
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
        let req_id = uuid::Uuid::new_v4().to_string();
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
