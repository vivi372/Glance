use uuid::Uuid;

use super::*;

impl BrowserService {
    pub async fn open_preview(&self, url: &str) -> AppResult<(String, String)> {
        let search_engine = self.repo.get_default_search_engine().await?;
        let resolved = resolve_navigation_input(url, &search_engine)?;
        if is_internal_glance_url(&resolved) {
            return Err(AppError::browser_invalid_url(
                "내부 페이지는 미니 프리뷰로 열 수 없습니다.",
            ));
        }

        let preview_id = format!("preview-{}", Uuid::new_v4());
        let (old_preview, preview_bounds) = {
            let mut guard = self
                .state
                .lock()
                .map_err(|_| AppError::internal_toast("프리뷰 상태를 갱신할 수 없습니다."))?;
            let old = guard.preview.take();
            let pb = compute_preview_bounds(guard.viewport_bounds);
            guard.preview = Some(PreviewSession {
                preview_id: preview_id.clone(),
                url: resolved.clone(),
            });
            guard.webview_visible = guard.effective_webview_visible();
            (old, pb)
        };

        if let Some(old) = old_preview {
            let _ = self.webview.destroy_webview(&old.preview_id).await;
        }
        if let Ok(mut hist) = self.nav_history.lock() {
            hist.insert(preview_id.clone(), NavHistoryState::with_initial(&resolved));
        }

        self.webview
            .ensure_tab_webview(&preview_id, &resolved, preview_bounds, true)
            .await?;
        let _ = self.sync_active_webview_visibility().await;
        self.broadcast_state_snapshot().await;

        Ok((preview_id, resolved))
    }

    pub async fn preview_history_back(&self) -> AppResult<bool> {
        let preview_id = {
            let guard = self
                .state
                .lock()
                .map_err(|_| AppError::internal_toast("프리뷰 상태를 읽을 수 없습니다."))?;
            guard.preview.as_ref().map(|p| p.preview_id.clone())
        };
        let Some(pid) = preview_id else {
            return Ok(false);
        };
        let can_go_back = self
            .nav_history
            .lock()
            .ok()
            .and_then(|g| g.get(&pid).map(NavHistoryState::can_go_back))
            .unwrap_or(false);
        if can_go_back {
            if let Ok(mut hist) = self.nav_history.lock() {
                if let Some(entry) = hist.get_mut(&pid) {
                    entry.pending = Some(HistoryAction::Back);
                }
            }
            let _ = self.webview.history_action(&pid, HistoryAction::Back).await;
            return Ok(true);
        }
        let _ = self.close_preview().await;
        Ok(false)
    }

    pub async fn close_preview(&self) -> AppResult<bool> {
        let existing = {
            let mut guard = self
                .state
                .lock()
                .map_err(|_| AppError::internal_toast("프리뷰 상태를 갱신할 수 없습니다."))?;
            let prev = guard.preview.take();
            guard.webview_visible = guard.effective_webview_visible();
            prev
        };

        if let Some(session) = existing {
            self.webview.destroy_webview(&session.preview_id).await?;
            let _ = self.sync_active_webview_visibility().await;
            self.broadcast_state_snapshot().await;
            Ok(true)
        } else {
            Ok(false)
        }
    }

    pub async fn hide_preview(&self) -> AppResult<bool> {
        let preview_id = {
            let guard = self
                .state
                .lock()
                .map_err(|_| AppError::internal_toast("프리뷰 상태를 읽을 수 없습니다."))?;
            guard.preview.as_ref().map(|p| p.preview_id.clone())
        };
        if let Some(pid) = preview_id {
            let _ = self.webview.set_webview_visible(&pid, false).await;
            return Ok(true);
        }
        Ok(false)
    }

    pub async fn promote_preview(&self) -> AppResult<TabDto> {
        let (session, parent_tab_id) = {
            let mut guard = self
                .state
                .lock()
                .map_err(|_| AppError::internal_toast("프리뷰 상태를 갱신할 수 없습니다."))?;
            let parent_id = guard.active_tab_id.clone();
            let sess = guard.preview.take().ok_or_else(|| {
                AppError::browser_validation_failed("승격할 미니 프리뷰가 열려 있지 않습니다.")
            })?;
            (sess, parent_id)
        };

        let _ = self.webview.destroy_webview(&session.preview_id).await;
        let tab = self
            .repo
            .create_tab_after_opener(
                &session.url,
                &session.url,
                None,
                false,
                false,
                true,
                parent_tab_id.as_deref(),
            )
            .await?;
        if !is_internal_glance_url(&tab.url) {
            if let Ok(mut hist) = self.nav_history.lock() {
                hist.insert(tab.id.clone(), NavHistoryState::with_initial(&tab.url));
            }
        }
        if let Some(ref pid) = parent_tab_id {
            self.record_opener_tab(&tab.id, pid);
        }
        self.activate_tab(&tab.id).await
    }
}

pub(super) fn compute_preview_bounds(total: ViewportBounds) -> ViewportBounds {
    let card_w = (total.width * 0.78).min(920.0).max(MIN_PANE_WIDTH).min(total.width);
    let card_h = (total.height * 0.82).max(360.0).min(total.height);
    let card_x = total.x + (total.width - card_w) / 2.0;
    let card_y = total.y + (total.height - card_h) / 2.0;
    let header_h = 40.0;
    ViewportBounds {
        x: card_x,
        y: (card_y + header_h).max(28.0 + header_h),
        width: card_w,
        height: (card_h - header_h).max(200.0),
    }
}
