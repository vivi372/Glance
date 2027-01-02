use url::Url;
use uuid::Uuid;

use super::*;

impl BrowserService {
    pub fn get_ai_popup_state(&self) -> Option<AiPopupSession> {
        self.state.lock().ok().and_then(|g| g.ai_popup.clone())
    }

    fn is_url_in_blocked_domains(url: &str, blocked_domains: &[String]) -> bool {
        let Ok(parsed) = Url::parse(url) else {
            return false;
        };
        let Some(host) = parsed.host_str().map(str::to_ascii_lowercase) else {
            return false;
        };
        blocked_domains.iter().any(|pattern| {
            let clean = pattern.trim().trim_start_matches("*.").to_ascii_lowercase();
            !clean.is_empty() && (host == clean || host.ends_with(&format!(".{clean}")))
        })
    }

    /// 독립 플로팅 AI PiP 창(`ai_popup`)을 열거나 기존 팝업을 재사용합니다.
    /// - `explicit_url`이 있으면 해당 URL로 이동합니다.
    /// - `explicit_url`이 없고 이미 열린 `ai_popup`이 있으면 기존 페이지와 히스토리를 그대로 유지합니다.
    /// - 새로 열 때 `explicit_url`이 없으면 현재 `main` 활성 탭이 `http(s)://`이고 차단 도메인이 아닐 때만 상속하고, 아니면 `about:blank`로 엽니다.
    pub async fn open_ai_popup(
        &self,
        explicit_url: Option<&str>,
        blocked_domains: &[String],
    ) -> AppResult<AiPopupSession> {
        let search_engine = self.repo.get_default_search_engine().await?;
        let explicit_resolved = if let Some(raw) = explicit_url.map(str::trim).filter(|s| !s.is_empty()) {
            let resolved = resolve_navigation_input(raw, &search_engine)?;
            if is_internal_glance_url(&resolved) {
                return Err(AppError::browser_invalid_url(
                    "내부 페이지는 AI 팝업으로 열 수 없습니다.",
                ));
            }
            if Self::is_url_in_blocked_domains(&resolved, blocked_domains) {
                return Err(AppError::browser_invalid_url(
                    "보안 차단 도메인으로 설정된 페이지는 AI 팝업으로 열 수 없습니다.",
                ));
            }
            Some(resolved)
        } else {
            None
        };

        let existing = self.get_ai_popup_state();
        if let Some(mut sess) = existing {
            self.webview.ensure_ai_popup_window().await?;
            if let Some(target_url) = explicit_resolved {
                if sess.url != target_url {
                    if let Ok(mut hist) = self.nav_history.lock() {
                        hist.entry(sess.popup_webview_id.clone())
                            .or_insert_with(|| NavHistoryState::with_initial(&target_url))
                            .mark_user_gesture();
                    }
                    self.webview
                        .navigate_webview(&sess.popup_webview_id, &target_url)
                        .await?;
                    sess.url = target_url.clone();
                    sess.title = Url::parse(&target_url)
                        .ok()
                        .and_then(|u| u.host_str().map(String::from))
                        .unwrap_or_else(|| target_url.clone());
                    if let Ok(mut guard) = self.state.lock() {
                        guard.ai_popup = Some(sess.clone());
                    }
                }
            }
            self.emitter.emit_ai_popup_changed(AiPopupChangedEvent {
                open: true,
                popup_webview_id: Some(sess.popup_webview_id.clone()),
                url: Some(sess.url.clone()),
                title: Some(sess.title.clone()),
            });
            return Ok(sess);
        }

        let initial_url = if let Some(target) = explicit_resolved {
            target
        } else {
            let active_id = self
                .state
                .lock()
                .ok()
                .and_then(|g| g.active_tab_id.clone());
            if let Some(tid) = active_id {
                if let Ok(Some(tab)) = self.repo.get_tab(&tid).await {
                    let is_http =
                        tab.url.starts_with("http://") || tab.url.starts_with("https://");
                    if is_http && !Self::is_url_in_blocked_domains(&tab.url, blocked_domains) {
                        tab.url
                    } else {
                        "about:blank".to_string()
                    }
                } else {
                    "about:blank".to_string()
                }
            } else {
                "about:blank".to_string()
            }
        };

        let popup_webview_id = format!("ai-popup-{}", Uuid::new_v4());
        let initial_title = if initial_url == "about:blank" {
            "AI 팝업".to_string()
        } else {
            Url::parse(&initial_url)
                .ok()
                .and_then(|u| u.host_str().map(String::from))
                .unwrap_or_else(|| "AI 팝업".to_string())
        };
        let session = AiPopupSession {
            popup_webview_id: popup_webview_id.clone(),
            url: initial_url.clone(),
            title: initial_title.clone(),
        };

        self.webview.ensure_ai_popup_window().await?;
        if let Ok(mut guard) = self.state.lock() {
            guard.ai_popup = Some(session.clone());
        }
        if let Ok(mut hist) = self.nav_history.lock() {
            hist.insert(
                popup_webview_id.clone(),
                NavHistoryState::with_initial(&initial_url),
            );
        }

        // 4면 3px 일체형 글로우 프레임 안쪽(3, 39, 454, 558)에 자식 WebView2 배치
        let popup_bounds = ViewportBounds {
            x: 3.0,
            y: 39.0,
            width: 454.0,
            height: 558.0,
        };
        self.webview
            .ensure_tab_webview(&popup_webview_id, &initial_url, popup_bounds, true)
            .await?;

        self.emitter.emit_ai_popup_changed(AiPopupChangedEvent {
            open: true,
            popup_webview_id: Some(session.popup_webview_id.clone()),
            url: Some(session.url.clone()),
            title: Some(session.title.clone()),
        });
        Ok(session)
    }

    /// `ai_popup`을 닫고 진행 중인 팝업 AI 태스크와 자식 WebView2를 정리합니다.
    pub async fn close_ai_popup(&self) -> AppResult<bool> {
        let existing = self
            .state
            .lock()
            .map_err(|_| AppError::internal_toast("AI 팝업 상태를 갱신할 수 없습니다."))?
            .ai_popup
            .take();
        let Some(session) = existing else {
            let _ = self.webview.close_ai_popup_window().await;
            return Ok(false);
        };
        if let Ok(guard) = self.crash_hook.read() {
            if let Some(cb) = guard.as_ref() {
                cb(&session.popup_webview_id);
            }
        }
        let _ = self.webview.destroy_webview(&session.popup_webview_id).await;
        let _ = self.webview.close_ai_popup_window().await;
        if let Ok(mut hist) = self.nav_history.lock() {
            hist.remove(&session.popup_webview_id);
        }
        self.emitter.emit_ai_popup_changed(AiPopupChangedEvent {
            open: false,
            popup_webview_id: None,
            url: None,
            title: None,
        });
        Ok(true)
    }

    /// 현재 `ai_popup`의 URL을 `main` 창의 새 탭으로 승격·활성화하고 `ai_popup`을 닫습니다.
    pub async fn promote_ai_popup(&self) -> AppResult<TabDto> {
        let (session, parent_tab_id) = {
            let mut guard = self
                .state
                .lock()
                .map_err(|_| AppError::internal_toast("AI 팝업 상태를 갱신할 수 없습니다."))?;
            let parent_id = guard.active_tab_id.clone();
            let sess = guard.ai_popup.take().ok_or_else(|| {
                AppError::browser_validation_failed("승격할 AI 팝업이 열려 있지 않습니다.")
            })?;
            (sess, parent_id)
        };
        if let Ok(guard) = self.crash_hook.read() {
            if let Some(cb) = guard.as_ref() {
                cb(&session.popup_webview_id);
            }
        }
        let _ = self.webview.destroy_webview(&session.popup_webview_id).await;
        let _ = self.webview.close_ai_popup_window().await;
        if let Ok(mut hist) = self.nav_history.lock() {
            hist.remove(&session.popup_webview_id);
        }
        self.emitter.emit_ai_popup_changed(AiPopupChangedEvent {
            open: false,
            popup_webview_id: None,
            url: None,
            title: None,
        });

        let target_url = if session.url == "about:blank" || is_internal_glance_url(&session.url) {
            "glance://newtab".to_string()
        } else {
            session.url.clone()
        };
        let target_title = if session.title.trim().is_empty() {
            target_url.clone()
        } else {
            session.title.clone()
        };
        let tab = self
            .repo
            .create_tab_after_opener(
                &target_url,
                &target_title,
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
