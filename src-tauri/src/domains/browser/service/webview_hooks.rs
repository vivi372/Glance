use std::sync::Arc;

use super::*;
use super::visibility::{emit_state_snapshot_from_parts_with_nav, snapshot_nav_maps};

impl WebviewRuntimeHooks for BrowserService {
    fn on_history_state_changed(&self, tab_id: &str, can_go_back: bool, can_go_forward: bool) {
        if let Ok(mut hist) = self.nav_history.lock() {
            let entry = hist.entry(tab_id.to_string()).or_default();
            entry.sync_native_history(can_go_back, can_go_forward);
        }
        self.emitter.emit_navigation_updated(NavigationUpdatedEvent {
            tab_id: tab_id.to_string(),
            url: String::new(),
            title: String::new(),
            is_loading: false,
            can_go_back,
            can_go_forward,
            is_translated: None,
            error_message: None,
        });
        if !tab_id.starts_with("preview-") {
            let repo = self.repo.clone();
            let state_snap = Arc::clone(&self.state);
            let nav_snap = snapshot_nav_maps(&self.nav_history);
            let parent_map = self
                .opener_tabs
                .lock()
                .map(|g| g.clone())
                .unwrap_or_default();
            let emitter_snap = Arc::clone(&self.emitter);
            tauri::async_runtime::spawn(async move {
                emit_state_snapshot_from_parts_with_nav(
                    &repo,
                    &state_snap,
                    nav_snap,
                    parent_map,
                    emitter_snap.as_ref(),
                )
                .await;
            });
        }
    }

    fn on_download_requested(&self, tab_id: &str, url: &str) {
        self.start_url_download_detached(tab_id, url);
    }

    fn on_translate_batch_requested(
        &self,
        tab_id: &str,
        request_id: &str,
        items_json: serde_json::Value,
    ) {
        if let Ok(guard) = self.translate_batch_cb.read() {
            if let Some(cb) = guard.as_ref() {
                cb(tab_id, request_id, items_json);
            }
        }
    }

    fn on_user_gesture(&self, tab_id: &str) {
        if let Ok(mut hist) = self.nav_history.lock() {
            hist.entry(tab_id.to_string())
                .or_default()
                .mark_user_gesture();
        }
    }

    fn on_navigation_started(&self, tab_id: &str, url: &str) {
        if tab_id.starts_with("ai-popup-") {
            if let Ok(mut guard) = self.state.lock() {
                if let Some(ref mut sess) = guard.ai_popup {
                    if sess.popup_webview_id == tab_id {
                        sess.url = url.to_string();
                        self.emitter.emit_ai_popup_changed(AiPopupChangedEvent {
                            open: true,
                            popup_webview_id: Some(sess.popup_webview_id.clone()),
                            url: Some(sess.url.clone()),
                            title: Some(sess.title.clone()),
                        });
                    }
                }
            }
            return;
        }
        let was_translated = self
            .state
            .lock()
            .map(|mut g| g.translated_tabs.remove(tab_id))
            .unwrap_or(false);
        if was_translated {
            if let Ok(guard) = self.translate_cancel_cb.read() {
                if let Some(cb) = guard.as_ref() {
                    cb(tab_id);
                }
            }
        }
        let (can_go_back, can_go_forward) = self
            .nav_history
            .lock()
            .ok()
            .and_then(|g| {
                g.get(tab_id)
                    .map(|h| (h.can_go_back(), h.can_go_forward()))
            })
            .unwrap_or((false, false));
        let title = Url::parse(url)
            .ok()
            .and_then(|u| u.host_str().map(String::from))
            .unwrap_or_else(|| "페이지".to_string());
        self.emitter.emit_navigation_updated(NavigationUpdatedEvent {
            tab_id: tab_id.to_string(),
            url: url.to_string(),
            title,
            is_loading: true,
            can_go_back,
            can_go_forward,
            is_translated: if was_translated { Some(false) } else { None },
            error_message: None,
        });
    }

    fn on_navigation_finished(&self, tab_id: &str, url: &str) {
        self.mark_navigation_completed(tab_id);
        if tab_id.starts_with("ai-popup-") {
            if let Ok(mut guard) = self.state.lock() {
                if let Some(ref mut sess) = guard.ai_popup {
                    if sess.popup_webview_id == tab_id {
                        sess.url = url.to_string();
                        self.emitter.emit_ai_popup_changed(AiPopupChangedEvent {
                            open: true,
                            popup_webview_id: Some(sess.popup_webview_id.clone()),
                            url: Some(sess.url.clone()),
                            title: Some(sess.title.clone()),
                        });
                    }
                }
            }
            return;
        }
        let should_reveal = self
            .pending_reveal
            .lock()
            .ok()
            .and_then(|mut g| {
                if g.as_ref().is_some_and(|(id, _)| id == tab_id) {
                    *g = None;
                    Some(())
                } else {
                    None
                }
            })
            .is_some();
        if should_reveal {
            let still_active = self.state.lock().ok().is_some_and(|st| {
                st.webview_visible
                    && (st.active_tab_id.as_deref() == Some(tab_id)
                        || st.split_tab_id.as_deref() == Some(tab_id))
            });
            if still_active {
                let webview = Arc::clone(&self.webview);
                let tid_reveal = tab_id.to_string();
                let emitter_reveal = Arc::clone(&self.emitter);
                tauri::async_runtime::spawn(async move {
                    let _ = webview.set_webview_visible(&tid_reveal, true).await;
                    emitter_reveal.emit_tab_ready_to_reveal(&tid_reveal);
                });
            } else {
                self.emitter.emit_tab_ready_to_reveal(tab_id);
            }
        }
        let ((can_go_back, can_go_forward), persisted_nav) =
            if !is_internal_glance_url(url) && url != "about:blank" {
                if let Ok(mut hist) = self.nav_history.lock() {
                    let entry = hist
                        .entry(tab_id.to_string())
                        .or_insert_with(|| NavHistoryState::with_initial(url));
                    entry.record_navigation_finished(url);
                    (
                        (entry.can_go_back(), entry.can_go_forward()),
                        Some(entry.to_persisted()),
                    )
                } else {
                    ((false, false), None)
                }
            } else {
                ((false, false), None)
            };
        if tab_id.starts_with("preview-") {
            if url.starts_with("http://") || url.starts_with("https://") {
                if let Ok(mut hist) = self.nav_history.lock() {
                    let entry = hist
                        .entry(tab_id.to_string())
                        .or_insert_with(|| NavHistoryState::with_initial(url));
                    entry.record_navigation_finished(url);
                }
                if let Ok(mut guard) = self.state.lock() {
                    if let Some(ref mut pv) = guard.preview {
                        if pv.preview_id == tab_id {
                            pv.url = url.to_string();
                        }
                    }
                }
            }
            return;
        }
        let repo = self.repo.clone();
        let tid = tab_id.to_string();
        let url_owned = url.to_string();
        let state_snap = Arc::clone(&self.state);
        let nav_snap = snapshot_nav_maps(&self.nav_history);
        let parent_map = self
            .opener_tabs
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default();
        let emitter_snap = Arc::clone(&self.emitter);
        tauri::async_runtime::spawn(async move {
            let _ = repo.update_tab_url_and_title(&tid, &url_owned, None).await;
            if let Some((entries_json, nav_index)) = persisted_nav {
                let _ = repo
                    .update_tab_nav_history(&tid, &entries_json, nav_index)
                    .await;
            }
            emit_state_snapshot_from_parts_with_nav(
                &repo,
                &state_snap,
                nav_snap,
                parent_map,
                emitter_snap.as_ref(),
            )
            .await;
        });
        if !is_internal_glance_url(url) && url != "about:blank" {
            if let Ok(mut statuses) = self.thumbnail_statuses.lock() {
                statuses.insert(tab_id.to_string(), ThumbnailStatus::Capturing);
            }
            self.emitter.emit_thumbnail_updated(ThumbnailUpdatedEvent {
                tab_id: tab_id.to_string(),
                status: ThumbnailStatus::Capturing,
                data_url: None,
            });
            let webview = Arc::clone(&self.webview);
            let thumbs = Arc::clone(&self.thumbnails);
            let thumb_dir = self.thumbnail_cache_dir.clone();
            let statuses = Arc::clone(&self.thumbnail_statuses);
            let emitter = Arc::clone(&self.emitter);
            let state = Arc::clone(&self.state);
            let repo_cap = self.repo.clone();
            let tid_cap = tab_id.to_string();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_millis(250)).await;
                let is_sleeping = repo_cap
                    .get_tab(&tid_cap)
                    .await
                    .ok()
                    .flatten()
                    .is_some_and(|t| t.is_sleeping);
                let can_capture = !is_sleeping
                    && state.lock().ok().is_some_and(|g| {
                        g.webview_visible
                            && (g.active_tab_id.as_deref() == Some(tid_cap.as_str())
                                || g.split_tab_id.as_deref() == Some(tid_cap.as_str()))
                    });
                if !can_capture {
                    if let Ok(mut st) = statuses.lock() {
                        st.insert(tid_cap.clone(), ThumbnailStatus::Failed);
                    }
                    emitter.emit_thumbnail_updated(ThumbnailUpdatedEvent {
                        tab_id: tid_cap,
                        status: ThumbnailStatus::Failed,
                        data_url: None,
                    });
                    return;
                }
                let capture_res = tokio::time::timeout(
                    std::time::Duration::from_secs(3),
                    webview.capture_screenshot_png(&tid_cap, false),
                )
                .await;
                let encoded = match capture_res {
                    Ok(Ok(png)) if !png.is_empty() => {
                        crate::shared::image_codec::resize_to_thumbnail_jpeg(&png).ok().map(|jpeg| {
                            if let Some(ref dir) = thumb_dir {
                                persist_thumbnail_to_disk(dir, &tid_cap, &jpeg);
                            }
                            use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
                            format!("data:image/jpeg;base64,{}", BASE64.encode(jpeg))
                        })
                    }
                    _ => None,
                };
                if let Some(data_url) = encoded {
                    if let Ok(mut guard) = thumbs.lock() {
                        guard.insert(tid_cap.clone(), data_url.clone());
                    }
                    if let Ok(mut st) = statuses.lock() {
                        st.insert(tid_cap.clone(), ThumbnailStatus::Ready);
                    }
                    emitter.emit_thumbnail_updated(ThumbnailUpdatedEvent {
                        tab_id: tid_cap.clone(),
                        status: ThumbnailStatus::Ready,
                        data_url: Some(data_url),
                    });
                } else {
                    if let Ok(mut st) = statuses.lock() {
                        st.insert(tid_cap.clone(), ThumbnailStatus::Failed);
                    }
                    emitter.emit_thumbnail_updated(ThumbnailUpdatedEvent {
                        tab_id: tid_cap.clone(),
                        status: ThumbnailStatus::Failed,
                        data_url: None,
                    });
                }

                // SPA/무거운 페이지가 Finished+250ms 시점에 덜 그려진 경우를 보완하기 위한 2차 지연 확인 캡처
                tokio::time::sleep(std::time::Duration::from_millis(1200)).await;
                let still_visible = state.lock().ok().is_some_and(|g| {
                    g.webview_visible
                        && (g.active_tab_id.as_deref() == Some(tid_cap.as_str())
                            || g.split_tab_id.as_deref() == Some(tid_cap.as_str()))
                });
                if still_visible {
                    if let Ok(Ok(png2)) = tokio::time::timeout(
                        std::time::Duration::from_secs(3),
                        webview.capture_screenshot_png(&tid_cap, false),
                    )
                    .await
                    {
                        if !png2.is_empty() {
                            if let Ok(jpeg2) = crate::shared::image_codec::resize_to_thumbnail_jpeg(&png2) {
                                if let Some(ref dir) = thumb_dir {
                                    persist_thumbnail_to_disk(dir, &tid_cap, &jpeg2);
                                }
                                use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
                                let data_url2 = format!("data:image/jpeg;base64,{}", BASE64.encode(jpeg2));
                                if let Ok(mut guard) = thumbs.lock() {
                                    guard.insert(tid_cap.clone(), data_url2.clone());
                                }
                                if let Ok(mut st) = statuses.lock() {
                                    st.insert(tid_cap.clone(), ThumbnailStatus::Ready);
                                }
                                emitter.emit_thumbnail_updated(ThumbnailUpdatedEvent {
                                    tab_id: tid_cap,
                                    status: ThumbnailStatus::Ready,
                                    data_url: Some(data_url2),
                                });
                            }
                        }
                    }
                }
            });
        }
        let was_translated = self
            .state
            .lock()
            .ok()
            .is_some_and(|mut g| g.translated_tabs.remove(tab_id));
        self.emitter.emit_navigation_updated(NavigationUpdatedEvent {
            tab_id: tab_id.to_string(),
            url: url.to_string(),
            title: String::new(),
            is_loading: false,
            can_go_back,
            can_go_forward,
            is_translated: if was_translated { Some(false) } else { None },
            error_message: None,
        });
    }

    fn on_page_title_updated(&self, tab_id: &str, url: &str, title: &str) {
        let trimmed_title = title.trim();
        if trimmed_title.is_empty() {
            return;
        }
        if tab_id.starts_with("ai-popup-") {
            if let Ok(mut guard) = self.state.lock() {
                if let Some(ref mut sess) = guard.ai_popup {
                    if sess.popup_webview_id == tab_id {
                        sess.url = url.to_string();
                        sess.title = trimmed_title.to_string();
                        self.emitter.emit_ai_popup_changed(AiPopupChangedEvent {
                            open: true,
                            popup_webview_id: Some(sess.popup_webview_id.clone()),
                            url: Some(sess.url.clone()),
                            title: Some(sess.title.clone()),
                        });
                    }
                }
            }
            return;
        }
        let ((can_go_back, can_go_forward), persisted_nav) = if !url.is_empty()
            && !is_internal_glance_url(url)
            && url != "about:blank"
        {
            if let Ok(mut hist) = self.nav_history.lock() {
                let entry = hist
                    .entry(tab_id.to_string())
                    .or_insert_with(|| NavHistoryState::with_initial(url));
                let cur_url = entry.entries.get(entry.index).map(|s| s.as_str());
                let changed = cur_url != Some(url);
                if changed {
                    entry.record_navigation_finished(url);
                }
                (
                    (entry.can_go_back(), entry.can_go_forward()),
                    if changed { Some(entry.to_persisted()) } else { None },
                )
            } else {
                ((false, false), None)
            }
        } else {
            ((false, false), None)
        };
        let repo = self.repo.clone();
        let tid = tab_id.to_string();
        let url_owned = url.to_string();
        let title_owned = trimmed_title.to_string();
        let state_snap = Arc::clone(&self.state);
        let nav_snap = snapshot_nav_maps(&self.nav_history);
        let parent_map = self
            .opener_tabs
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default();
        let emitter_snap = Arc::clone(&self.emitter);
        tauri::async_runtime::spawn(async move {
            if url_owned.is_empty() {
                let _ = repo.update_tab_title(&tid, &title_owned).await;
            } else {
                let _ = repo
                    .update_tab_url_and_title(&tid, &url_owned, Some(&title_owned))
                    .await;
            }
            if let Some((entries_json, nav_index)) = persisted_nav {
                let _ = repo
                    .update_tab_nav_history(&tid, &entries_json, nav_index)
                    .await;
            }
            emit_state_snapshot_from_parts_with_nav(
                &repo,
                &state_snap,
                nav_snap,
                parent_map,
                emitter_snap.as_ref(),
            )
            .await;
        });
        self.emitter.emit_navigation_updated(NavigationUpdatedEvent {
            tab_id: tab_id.to_string(),
            url: url.to_string(),
            title: trimmed_title.to_string(),
            is_loading: false,
            can_go_back,
            can_go_forward,
            is_translated: None,
            error_message: None,
        });
    }

    fn on_context_menu_action(
        &self,
        tab_id: &str,
        action: &str,
        link_url: Option<String>,
        image_url: Option<String>,
    ) {
        let _ = self.dispatch_context_menu_action(Some(tab_id), action, link_url, image_url);
    }

    fn on_context_menu_action_with_origin(
        &self,
        tab_id: &str,
        action: &str,
        link_url: Option<String>,
        image_url: Option<String>,
        origin_x: Option<f64>,
        origin_y: Option<f64>,
    ) {
        let _ = self.dispatch_context_menu_action_with_origin(
            Some(tab_id),
            action,
            link_url,
            image_url,
            origin_x,
            origin_y,
        );
    }

    fn on_webview_crash(&self, tab_id: &str, reason: &str) {
        self.report_webview_crash(tab_id, reason);
    }

    fn should_block_request(&self, request_url: &str, page_host: &str) -> bool {
        self.adblock_store.should_block(request_url, page_host)
    }

    fn get_cosmetic_adblock_css(&self, page_host: &str) -> Option<&'static str> {
        self.adblock_store.cosmetic_css_for_host(page_host)
    }

    fn on_selection_asked(&self, tab_id: &str, selected_text: &str) {
        self.emitter.emit_selection_asked(SelectionAskedEvent {
            tab_id: tab_id.to_string(),
            selected_text: selected_text.to_string(),
        });
    }

    fn on_region_captured(&self, tab_id: &str, crop_base64: &str, width: u32, height: u32) {
        self.emitter.emit_region_captured(RegionCapturedEvent {
            tab_id: tab_id.to_string(),
            crop_image_base64: crop_base64.to_string(),
            width,
            height,
        });
    }

    fn on_hitl_resolved(
        &self,
        task_id: &str,
        action_id: &str,
        decision: &str,
        modified_text: Option<String>,
        reject_reason: Option<String>,
    ) {
        if let Ok(guard) = self.hitl_resolve_cb.read() {
            if let Some(cb) = guard.as_ref() {
                cb(task_id, action_id, decision, modified_text, reject_reason);
            }
        }
    }

    fn on_hitl_aborted_by_user(&self, tab_id: &str, task_id: &str, trigger: &str) {
        if let Ok(guard) = self.hitl_abort_cb.read() {
            if let Some(cb) = guard.as_ref() {
                cb(tab_id, task_id, trigger);
            }
        }
    }
}

