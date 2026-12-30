use uuid::Uuid;

use super::TauriWebviewController;
use crate::clients::webview::{
    DomActionRequest, DomActionResult, DomDiffSummary, HitlPopoverRequest, RawDomContext,
};
use crate::shared::error::{AppError, AppResult};

impl TauriWebviewController {
    pub(super) async fn collect_dom_context_impl(
        &self,
        webview_id: &str,
    ) -> AppResult<RawDomContext> {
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

    pub(super) async fn evaluate_dom_diff_impl(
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

    pub(super) async fn execute_dom_action_impl(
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
            guard.insert(req_id.clone(), (webview_id.to_string(), tx));
        }
        let action_json = serde_json::to_string(&action)
            .map_err(|_| AppError::internal_toast("동작 요청을 직렬화할 수 없습니다."))?;
        let script = format!(
            "window.__GLANCE_AGENT_API__?.executeDomAction?.(\"{req_id}\", {action_json});"
        );
        wv.eval(&script)
            .map_err(|_| AppError::internal_toast("웹뷰 동작 스크립트를 실행할 수 없습니다."))?;

        let wait_ms = if action.tool_name == "wait_for" {
            action.timeout_ms.unwrap_or(5000).saturating_add(500)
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

    /// 페이지 내비게이션이 시작되면 대기 중인 해당 탭의 DOM 액션을 정상 완료로 해소한다.
    pub(super) fn resolve_pending_dom_actions_for_navigation(
        pending: &std::sync::Arc<
            std::sync::RwLock<
                std::collections::HashMap<
                    String,
                    (String, tokio::sync::oneshot::Sender<DomActionResult>),
                >,
            >,
        >,
        tab_id: &str,
    ) {
        let matched_keys: Vec<String> = if let Ok(guard) = pending.read() {
            guard
                .iter()
                .filter(|(_, (tid, _))| tid == tab_id)
                .map(|(k, _)| k.clone())
                .collect()
        } else {
            return;
        };
        if matched_keys.is_empty() {
            return;
        }
        if let Ok(mut guard) = pending.write() {
            for key in matched_keys {
                if let Some((_, tx)) = guard.remove(&key) {
                    let _ = tx.send(DomActionResult {
                        ok: true,
                        ..Default::default()
                    });
                }
            }
        }
    }

    pub(super) async fn show_ai_cursor_impl(
        &self,
        webview_id: &str,
        x: i32,
        y: i32,
        action_type: &str,
        target_label: Option<&str>,
        target_bounds: Option<crate::clients::webview::ElementBounds>,
        plan_badge: Option<&str>,
    ) -> AppResult<()> {
        if let Some(wv) = self.child_webview(webview_id) {
            let label_json = serde_json::to_string(&target_label).unwrap_or_else(|_| "null".into());
            let action_json =
                serde_json::to_string(action_type).unwrap_or_else(|_| "\"move\"".into());
            let bounds_json =
                serde_json::to_string(&target_bounds).unwrap_or_else(|_| "null".into());
            let badge_json = serde_json::to_string(&plan_badge).unwrap_or_else(|_| "null".into());
            let script = format!(
                "window.__GLANCE_AGENT_API__?.showCursor?.({x}, {y}, {action_json}, {label_json}, {bounds_json}, {badge_json});"
            );
            if let Err(err) = wv.eval(&script) {
                crate::shared::logger::log_warn(
                    webview_id,
                    "clients::webview",
                    &format!("AI 커서 표시 스크립트 실패(비차단): {err}"),
                );
            }
        }
        Ok(())
    }

    pub(super) async fn update_ai_cursor_status_impl(
        &self,
        webview_id: &str,
        status_text: &str,
        plan_badge: Option<&str>,
    ) -> AppResult<()> {
        if let Some(wv) = self.child_webview(webview_id) {
            let status_json = serde_json::to_string(status_text).unwrap_or_else(|_| "\"\"".into());
            let badge_json = serde_json::to_string(&plan_badge).unwrap_or_else(|_| "null".into());
            let script = format!(
                "window.__GLANCE_AGENT_API__?.updateCursorStatus?.({status_json}, {badge_json});"
            );
            if let Err(err) = wv.eval(&script) {
                crate::shared::logger::log_warn(
                    webview_id,
                    "clients::webview",
                    &format!("AI 상태 칩 갱신 스크립트 실패(비차단): {err}"),
                );
            }
        }
        Ok(())
    }

    pub(super) async fn show_hitl_popover_impl(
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

    pub(super) async fn clear_ai_overlays_impl(&self, webview_id: &str) -> AppResult<()> {
        if let Some(wv) = self.child_webview(webview_id) {
            let _ = wv.eval("window.__GLANCE_AGENT_API__?.clearOverlays?.();");
        }
        Ok(())
    }
}
