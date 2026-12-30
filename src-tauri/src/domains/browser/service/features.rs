use std::collections::HashSet;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tokio::time::Duration;
use url::Url;
use uuid::Uuid;

use super::{
    is_internal_glance_url, BrowserService, ClosedTabSnapshot, ContextMenuActionEvent,
    DownloadUpdatedEvent, FindResultEvent, FocusedPane, NavigationUpdatedEvent, SplitStateDto,
    TabStateChangedEvent, WebviewCrashedEvent,
};
use crate::clients::download::sanitize_file_name;
use crate::clients::webview::{BoostScriptEntry, ViewportBounds};
use crate::domains::browser::adblock::should_block_request;
use crate::domains::browser::repository::{
    AutocompleteItemDto, BookmarkDto, CursorPage, DownloadDto, HistoryDto, SiteBoostDto, TabDto,
    TabGroupDto,
};
use crate::domains::context::service::ReaderContentDto;
use crate::shared::error::{AppError, AppResult};

impl BrowserService {
    pub async fn restore_session_on_startup(&self) -> AppResult<()> {
        self.repo.restore_session_on_startup().await?;
        let tabs = self.repo.list_tabs().await?;
        let alive_ids: HashSet<String> = tabs.iter().map(|t| t.id.clone()).collect();
        if let Ok(mut hist) = self.nav_history.lock() {
            hist.clear();
            for tab in &tabs {
                hist.insert(
                    tab.id.clone(),
                    super::NavHistoryState::from_persisted(
                        &tab.url,
                        &tab.nav_entries_json,
                        tab.nav_index,
                    ),
                );
            }
        }
        if let Ok(mut openers) = self.opener_tabs.lock() {
            openers.clear();
            for tab in &tabs {
                if let Some(ref pid) = tab.opener_tab_id {
                    if alive_ids.contains(pid) && pid != &tab.id {
                        openers.insert(tab.id.clone(), pid.clone());
                    }
                }
            }
        }
        let active_id = tabs.into_iter().find(|t| t.is_active).map(|t| t.id);
        if let Ok(mut guard) = self.state.lock() {
            guard.active_tab_id = active_id;
        }
        self.sync_boosts_to_webview().await?;
        Ok(())
    }

    pub async fn get_tabs(&self) -> AppResult<(Vec<TabDto>, Vec<TabGroupDto>, SplitStateDto)> {
        let tabs = self.repo.list_tabs().await?;
        let mut groups = self.repo.list_tab_groups().await?;
        for group in &mut groups {
            group.last_active_tab_id = tabs
                .iter()
                .filter(|t| t.group_id.as_deref() == Some(group.id.as_str()))
                .max_by(|a, b| a.last_active_at.cmp(&b.last_active_at))
                .map(|t| t.id.clone());
        }
        let split_state = {
            let guard = self
                .state
                .lock()
                .map_err(|_| AppError::internal_toast("브라우저 상태를 읽을 수 없습니다."))?;
            SplitStateDto {
                enabled: guard.split_enabled,
                active_tab_id: guard.active_tab_id.clone(),
                split_tab_id: guard.split_tab_id.clone(),
                focused_pane: guard.focused_pane,
                split_ratio: guard.split_ratio,
            }
        };
        Ok((tabs, groups, split_state))
    }

    pub async fn close_tab(&self, tab_id: &str) -> AppResult<Option<String>> {
        self.cancel_navigation_timeout(tab_id);
        self.cancel_deferred_reveal_if_matches(Some(tab_id));
        if let Ok(mut guard) = self.state.lock() {
            guard.translated_tabs.remove(tab_id);
        }
        if let Ok(guard) = self.translate_cancel_cb.read() {
            if let Some(cb) = guard.as_ref() {
                cb(tab_id);
            }
        }
        let (closed, next_id) = self.repo.delete_tab_and_pick_next(tab_id).await?;
        let _ = self.webview.destroy_webview(tab_id).await;
        if let Ok(mut thumbs) = self.thumbnails.lock() {
            thumbs.remove(tab_id);
        }
        self.delete_thumbnail_disk_entry(tab_id);
        if let Ok(mut statuses) = self.thumbnail_statuses.lock() {
            statuses.remove(tab_id);
        }
        if let Ok(mut hist) = self.nav_history.lock() {
            hist.remove(tab_id);
        }
        if let Ok(mut openers) = self.opener_tabs.lock() {
            openers.remove(tab_id);
            openers.retain(|_, v| v != tab_id);
        }

        if let Ok(mut stack) = self.closed_tabs.lock() {
            stack.push(ClosedTabSnapshot {
                url: closed.url,
                title: closed.title,
                group_id: closed.group_id,
                is_pinned: closed.is_pinned,
                is_muted: closed.is_muted,
            });
            if stack.len() > 50 {
                stack.remove(0);
            }
        }

        let mut restore_left_bounds: Option<(String, ViewportBounds)> = None;
        if let Ok(mut guard) = self.state.lock() {
            if guard.split_tab_id.as_deref() == Some(tab_id) {
                guard.split_enabled = false;
                guard.split_tab_id = None;
                guard.focused_pane = FocusedPane::Left;
                if let Some(ref lid) = guard.active_tab_id {
                    if lid != tab_id {
                        restore_left_bounds = Some((lid.clone(), guard.viewport_bounds));
                    }
                }
            }
            if guard.active_tab_id.as_deref() == Some(tab_id) {
                guard.active_tab_id = next_id.clone();
            }
            if guard.reader_tab_id.as_deref() == Some(tab_id) {
                guard.reader_tab_id = None;
            }
            guard.webview_visible = guard.effective_webview_visible();
        }

        if let Some((lid, full_bounds)) = restore_left_bounds {
            let _ = self.webview.set_webview_bounds(&lid, full_bounds).await;
            let _ = self.refresh_split_bars_position().await;
        }

        if let Some(ref nid) = next_id {
            if closed.is_active {
                let _ = self.activate_tab(nid).await;
            } else {
                let _ = self.sync_active_webview_visibility().await;
                self.broadcast_state_snapshot().await;
            }
        } else {
            let _ = self.sync_active_webview_visibility().await;
            self.broadcast_state_snapshot().await;
        }

        Ok(next_id)
    }

    pub async fn reopen_closed_tab(&self) -> AppResult<Option<TabDto>> {
        let snapshot = self
            .closed_tabs
            .lock()
            .map_err(|_| AppError::internal_toast("닫은 탭 기록을 읽을 수 없습니다."))?
            .pop();

        let Some(item) = snapshot else {
            return Ok(None);
        };

        let created = self
            .repo
            .create_tab_with_meta(
                &item.url,
                &item.title,
                item.group_id.as_deref(),
                item.is_pinned,
                item.is_muted,
                true,
            )
            .await?;

        let activated = self.activate_tab(&created.id).await?;
        if activated.is_muted {
            let _ = self.webview.set_muted(&activated.id, true).await;
        }
        Ok(Some(activated))
    }

    pub async fn toggle_pin_tab(&self, tab_id: &str) -> AppResult<TabDto> {
        let tab = self.repo.toggle_pin_tab(tab_id).await?;
        self.emitter.emit_tab_state_changed(TabStateChangedEvent {
            tab_id: tab.id.clone(),
            is_active: tab.is_active,
            is_sleeping: tab.is_sleeping,
            is_pinned: tab.is_pinned,
            is_muted: tab.is_muted,
            is_audible: false,
            focused_pane: None,
        });
        self.broadcast_state_snapshot().await;
        Ok(tab)
    }

    pub async fn toggle_mute_tab(&self, tab_id: &str) -> AppResult<TabDto> {
        let tab = self.repo.toggle_mute_tab(tab_id).await?;
        self.webview.set_muted(&tab.id, tab.is_muted).await?;
        self.emitter.emit_tab_state_changed(TabStateChangedEvent {
            tab_id: tab.id.clone(),
            is_active: tab.is_active,
            is_sleeping: tab.is_sleeping,
            is_pinned: tab.is_pinned,
            is_muted: tab.is_muted,
            is_audible: false,
            focused_pane: None,
        });
        self.broadcast_state_snapshot().await;
        Ok(tab)
    }

    pub async fn list_tab_groups(&self) -> AppResult<Vec<TabGroupDto>> {
        self.repo.list_tab_groups().await
    }

    pub async fn upsert_tab_group(
        &self,
        id: Option<&str>,
        name: &str,
        color: &str,
        is_collapsed: Option<bool>,
    ) -> AppResult<TabGroupDto> {
        let trimmed_name = name.trim();
        if trimmed_name.is_empty() {
            return Err(AppError::browser_validation_failed(
                "탭 그룹 이름을 입력해 주세요.",
            ));
        }
        let trimmed_color = color.trim();
        if trimmed_color.is_empty() {
            return Err(AppError::browser_validation_failed(
                "탭 그룹 색상을 선택해 주세요.",
            ));
        }
        let group = self
            .repo
            .upsert_tab_group(id, trimmed_name, trimmed_color, is_collapsed)
            .await?;
        self.broadcast_state_snapshot().await;
        Ok(group)
    }

    pub async fn delete_tab_group(&self, group_id: &str) -> AppResult<bool> {
        let ok = self.repo.delete_tab_group(group_id).await?;
        self.broadcast_state_snapshot().await;
        Ok(ok)
    }

    pub async fn assign_tab_group(
        &self,
        tab_id: &str,
        group_id: Option<&str>,
    ) -> AppResult<TabDto> {
        let tab = self.repo.assign_tab_group(tab_id, group_id).await?;
        self.broadcast_state_snapshot().await;
        Ok(tab)
    }

    pub async fn get_autocomplete(
        &self,
        query: &str,
        limit: Option<usize>,
    ) -> AppResult<(Option<String>, Vec<AutocompleteItemDto>)> {
        let trimmed = query.trim();
        let cap = limit.unwrap_or(8).clamp(1, 20);
        if trimmed.is_empty() {
            return Ok((None, Vec::new()));
        }

        let db_items = self.repo.search_local_autocomplete(trimmed, cap).await?;
        let lower_q = trimmed.to_ascii_lowercase();

        let mut seen = HashSet::new();
        let mut items = Vec::new();
        for item in db_items {
            if seen.insert(item.url.clone()) {
                items.push(item);
            }
        }

        if let Ok(queries) = self.recent_queries.lock() {
            for rq in queries.iter() {
                if rq.to_ascii_lowercase().contains(&lower_q) {
                    let key = format!("query:{rq}");
                    if seen.insert(key) {
                        items.push(AutocompleteItemDto {
                            kind: "search".to_string(),
                            url: rq.clone(),
                            title: rq.clone(),
                        });
                    }
                }
            }
        }

        items.truncate(cap);

        let inline_suggestion = items
            .iter()
            .find_map(|item| {
                if item.kind == "search" {
                    if item.title.to_ascii_lowercase().starts_with(&lower_q) {
                        return Some(item.title.clone());
                    }
                    return None;
                }
                let stripped = item
                    .url
                    .trim_start_matches("https://")
                    .trim_start_matches("http://");
                if stripped.to_ascii_lowercase().starts_with(&lower_q) {
                    Some(stripped.to_string())
                } else if item.url.to_ascii_lowercase().starts_with(&lower_q) {
                    Some(item.url.clone())
                } else {
                    None
                }
            });

        Ok((inline_suggestion, items))
    }

    pub async fn get_reader_content(&self, tab_id: &str) -> AppResult<ReaderContentDto> {
        let tab = self
            .repo
            .get_tab(tab_id)
            .await?
            .ok_or_else(|| AppError::browser_validation_failed("요청한 탭을 찾을 수 없습니다."))?;

        if is_internal_glance_url(&tab.url) {
            return Err(AppError::browser_invalid_url(
                "내부 페이지에서는 리더 모드를 사용할 수 없습니다.",
            ));
        }

        let _ = self.set_reader_open(Some(tab_id.to_string())).await;
        let html = self.webview.get_page_html(tab_id).await?;
        let extracted = self
            .context_reader
            .extract_reader_content(&html, &tab.url);
        // 본문 HTML 수집(수백 ms 소요 가능) 완료 후 main Shell WebView2로 포커스 재확정
        self.webview.focus_main_window().await;
        Ok(extracted)
    }

    pub async fn list_boosts(&self) -> AppResult<Vec<SiteBoostDto>> {
        self.repo.list_boosts().await
    }

    pub async fn upsert_boost(
        &self,
        domain_pattern: &str,
        custom_css: &str,
        custom_js: &str,
        is_enabled: bool,
    ) -> AppResult<SiteBoostDto> {
        let pattern = domain_pattern.trim().to_ascii_lowercase();
        if pattern.is_empty() || pattern.contains(' ') {
            return Err(AppError::browser_validation_failed(
                "올바른 도메인 패턴을 입력해 주세요.",
            ));
        }
        let item = self
            .repo
            .upsert_boost(&pattern, custom_css, custom_js, is_enabled)
            .await?;
        self.sync_boosts_to_webview().await?;
        Ok(item)
    }

    pub async fn delete_boost(&self, id: &str) -> AppResult<bool> {
        let deleted = self.repo.delete_boost(id).await?;
        if deleted {
            self.sync_boosts_to_webview().await?;
        }
        Ok(deleted)
    }

    async fn sync_boosts_to_webview(&self) -> AppResult<()> {
        let boosts = self.repo.list_boosts().await?;
        let entries: Vec<BoostScriptEntry> = boosts
            .into_iter()
            .filter(|b| b.is_enabled)
            .map(|b| BoostScriptEntry {
                domain_pattern: b.domain_pattern,
                custom_css: b.custom_css,
                custom_js: b.custom_js,
                is_enabled: b.is_enabled,
            })
            .collect();
        self.webview.sync_boost_scripts(&entries).await
    }

    pub async fn find_in_page(
        &self,
        tab_id: &str,
        query: &str,
        forward: Option<bool>,
    ) -> AppResult<bool> {
        let (active_match, total_matches) = self
            .webview
            .find_in_page(tab_id, query, forward.unwrap_or(true))
            .await?;
        self.emitter.emit_find_result(FindResultEvent {
            tab_id: tab_id.to_string(),
            active_match,
            total_matches,
        });
        Ok(true)
    }

    pub async fn print_page(&self, tab_id: &str) -> AppResult<bool> {
        self.webview.print_page(tab_id).await?;
        Ok(true)
    }

    pub async fn save_page(
        &self,
        tab_id: &str,
        target_url: Option<&str>,
        save_type: &str,
    ) -> AppResult<DownloadDto> {
        let tab = self
            .repo
            .get_tab(tab_id)
            .await?
            .ok_or_else(|| AppError::browser_validation_failed("요청한 탭을 찾을 수 없습니다."))?;

        let source_url = target_url
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&tab.url)
            .to_string();

        let parsed = Url::parse(&source_url)
            .map_err(|_| AppError::browser_invalid_url("올바르지 않은 저장 주소입니다."))?;
        if !matches!(parsed.scheme(), "http" | "https") {
            return Err(AppError::browser_invalid_url(
                "일반 웹 페이지만 저장할 수 있습니다.",
            ));
        }

        let raw_file_name = if save_type == "image" || save_type == "file" {
            parsed
                .path_segments()
                .and_then(|mut s| s.next_back())
                .filter(|name| !name.is_empty())
                .unwrap_or(if save_type == "image" { "image.png" } else { "download.bin" })
                .to_string()
        } else if save_type == "page" {
            format!("page-{}.html", Uuid::new_v4().simple())
        } else {
            return Err(AppError::browser_validation_failed(
                "지원하지 않는 저장 형식입니다.",
            ));
        };

        let file_name = sanitize_file_name(&raw_file_name);
        let save_path = self.download.resolve_download_path(&file_name)?;
        let save_path_str = save_path.to_string_lossy().to_string();
        let download = self
            .repo
            .create_download(Some(tab_id), &source_url, &file_name, &save_path_str)
            .await?;

        self.emitter.emit_download_updated(DownloadUpdatedEvent {
            download: download.clone(),
        });

        let result_dto = if save_type == "page" {
            let html = self.webview.get_page_html(tab_id).await?;
            match self.download.save_bytes(html.as_bytes(), &save_path).await {
                Ok(written) => {
                    self.repo
                        .update_download_state(
                            &download.id,
                            "completed",
                            written as i64,
                            Some(written as i64),
                            None,
                        )
                        .await?
                }
                Err(err) => {
                    let failed = self
                        .repo
                        .update_download_state(&download.id, "failed", 0, None, Some(&err.message))
                        .await?;
                    self.emitter.emit_download_updated(DownloadUpdatedEvent {
                        download: failed,
                    });
                    return Err(err);
                }
            }
        } else {
            let result_dto = execute_streaming_download(
                &self.repo,
                &self.download,
                &self.emitter,
                Some(&self.download_cancellations),
                &download,
                &source_url,
                &save_path,
            )
            .await?;
            result_dto
        };

        self.emitter.emit_download_updated(DownloadUpdatedEvent {
            download: result_dto.clone(),
        });
        Ok(result_dto)
    }

    /// 웹뷰 `<a download>` 등에서 발생한 다운로드 요청을 비동기 워커로 위임해 진행률·완료를 추적한다.
    pub fn start_url_download_detached(&self, tab_id: &str, url: &str) {
        let Ok(parsed) = Url::parse(url.trim()) else {
            return;
        };
        if !matches!(parsed.scheme(), "http" | "https") {
            return;
        }
        let raw_file_name = parsed
            .path_segments()
            .and_then(|mut s| s.next_back())
            .filter(|name| !name.is_empty())
            .unwrap_or("download.bin")
            .to_string();
        let file_name = sanitize_file_name(&raw_file_name);
        let Ok(save_path) = self.download.resolve_download_path(&file_name) else {
            return;
        };
        let save_path_str = save_path.to_string_lossy().to_string();
        let repo = self.repo.clone();
        let download_client = Arc::clone(&self.download);
        let emitter = Arc::clone(&self.emitter);
        let tab = tab_id.to_string();
        let source_url = url.trim().to_string();

        tauri::async_runtime::spawn(async move {
            let download = match repo
                .create_download(Some(&tab), &source_url, &file_name, &save_path_str)
                .await
            {
                Ok(d) => d,
                Err(err) => {
                    crate::shared::logger::log_error("browser::download", "create_download_failed", &err.message);
                    return;
                }
            };
            emitter.emit_download_updated(DownloadUpdatedEvent {
                download: download.clone(),
            });
            match execute_streaming_download(
                &repo,
                &download_client,
                &emitter,
                None,
                &download,
                &source_url,
                &save_path,
            )
            .await
            {
                Ok(result_dto) => {
                    crate::shared::logger::log_info("browser::download", "download_completed", &format!("id={},status={}", result_dto.id, result_dto.status));
                    emitter.emit_download_updated(DownloadUpdatedEvent {
                        download: result_dto,
                    });
                }
                Err(err) => {
                    crate::shared::logger::log_error("browser::download", "download_failed", &err.message);
                }
            }
        });
    }

    pub async fn open_external(&self, url: &str) -> AppResult<bool> {
        self.download.open_external_url(url).await
    }

    pub async fn clear_browsing_data(
        &self,
        clear_cookies: bool,
        clear_cache: bool,
        clear_history: bool,
    ) -> AppResult<bool> {
        if clear_cookies || clear_cache {
            self.webview
                .clear_browsing_data(clear_cookies, clear_cache)
                .await?;
        }
        if clear_history {
            self.repo.clear_history(None).await?;
        }
        if clear_cache || clear_history || clear_cookies {
            self.clear_all_thumbnails();
        }
        Ok(true)
    }

    pub async fn list_bookmarks(
        &self,
        cursor: Option<&str>,
        limit: usize,
    ) -> AppResult<CursorPage<BookmarkDto>> {
        self.repo.list_bookmarks(cursor, limit.clamp(1, 100)).await
    }

    pub async fn toggle_bookmark(
        &self,
        url: &str,
        title: &str,
    ) -> AppResult<(bool, Option<BookmarkDto>)> {
        let parsed = Url::parse(url.trim())
            .map_err(|_| AppError::browser_invalid_url("올바르지 않은 북마크 주소입니다."))?;
        if !matches!(parsed.scheme(), "http" | "https") {
            return Err(AppError::browser_invalid_url(
                "일반 웹 페이지만 북마크에 추가할 수 있습니다.",
            ));
        }
        let clean_title = if title.trim().is_empty() {
            parsed.as_str()
        } else {
            title.trim()
        };
        let result = self.repo.toggle_bookmark(parsed.as_str(), clean_title).await?;
        self.emitter.emit_bookmarks_changed();
        Ok(result)
    }

    pub async fn list_history(
        &self,
        query: Option<&str>,
        cursor: Option<&str>,
        limit: usize,
    ) -> AppResult<CursorPage<HistoryDto>> {
        self.repo
            .list_history(query, cursor, limit.clamp(1, 100))
            .await
    }

    pub async fn clear_history(&self, before_iso: Option<&str>) -> AppResult<u64> {
        self.repo.clear_history(before_iso).await
    }

    pub async fn list_downloads(
        &self,
        cursor: Option<&str>,
        limit: usize,
    ) -> AppResult<CursorPage<DownloadDto>> {
        self.repo.list_downloads(cursor, limit.clamp(1, 100)).await
    }

    pub async fn cancel_download(&self, download_id: &str) -> AppResult<bool> {
        let existing = self
            .repo
            .get_download(download_id)
            .await?
            .ok_or_else(|| {
                AppError::browser_download_failed("취소할 다운로드 항목을 찾을 수 없습니다.")
            })?;

        if let Ok(guard) = self.download_cancellations.lock() {
            if let Some(flag) = guard.get(download_id) {
                flag.store(true, Ordering::SeqCst);
            }
        }

        if existing.status == "in_progress" {
            let updated = self
                .repo
                .update_download_state(
                    download_id,
                    "cancelled",
                    existing.received_bytes,
                    existing.total_bytes,
                    None,
                )
                .await?;
            self.emitter
                .emit_download_updated(DownloadUpdatedEvent { download: updated });
            Ok(true)
        } else {
            Ok(false)
        }
    }

    pub async fn open_download_file(&self, download_id: &str) -> AppResult<bool> {
        let item = self
            .repo
            .get_download(download_id)
            .await?
            .ok_or_else(|| {
                AppError::browser_download_failed("열 수 있는 다운로드 항목을 찾을 수 없습니다.")
            })?;
        self.download.open_file(Path::new(&item.save_path)).await
    }

    pub async fn open_download_folder(&self, download_id: &str) -> AppResult<bool> {
        let item = self
            .repo
            .get_download(download_id)
            .await?
            .ok_or_else(|| {
                AppError::browser_download_failed("폴더를 열 수 있는 다운로드 항목을 찾을 수 없습니다.")
            })?;
        self.download.open_folder(Path::new(&item.save_path)).await
    }

    pub async fn clear_download_history(&self, download_id: Option<&str>) -> AppResult<bool> {
        self.repo.clear_download_history(download_id).await
    }

    pub fn dispatch_context_menu_action(
        &self,
        tab_id_override: Option<&str>,
        action: &str,
        link_url: Option<String>,
        image_url: Option<String>,
    ) -> AppResult<()> {
        self.dispatch_context_menu_action_with_origin(
            tab_id_override,
            action,
            link_url,
            image_url,
            None,
            None,
        )
    }

    pub fn dispatch_context_menu_action_with_origin(
        &self,
        tab_id_override: Option<&str>,
        action: &str,
        link_url: Option<String>,
        image_url: Option<String>,
        origin_x: Option<f64>,
        origin_y: Option<f64>,
    ) -> AppResult<()> {
        if !matches!(
            action,
            "new_tab"
                | "preview"
                | "reader_mode"
                | "split_view"
                | "translate"
                | "close_tab"
                | "print"
                | "save_page"
                | "save_image"
                | "open_external"
                | "open_settings"
                | "copy_link"
                | "history_back"
                | "history_forward"
                | "reload"
        ) {
            return Err(AppError::browser_validation_failed(
                "지원하지 않는 우클릭 메뉴 동작입니다.",
            ));
        }

        let tab_id = if let Some(explicit) = tab_id_override.filter(|t| !t.trim().is_empty()) {
            explicit.to_string()
        } else {
            let guard = self
                .state
                .lock()
                .map_err(|_| AppError::internal_toast("현재 탭 정보를 읽을 수 없습니다."))?;
            if guard.split_enabled && guard.focused_pane == FocusedPane::Right {
                guard
                    .split_tab_id
                    .clone()
                    .or_else(|| guard.active_tab_id.clone())
                    .unwrap_or_default()
            } else {
                guard.active_tab_id.clone().unwrap_or_default()
            }
        };

        self.emitter.emit_context_menu_action(ContextMenuActionEvent {
            tab_id,
            action: action.to_string(),
            link_url,
            image_url,
            origin_x,
            origin_y,
        });
        Ok(())
    }

    pub fn report_webview_crash(&self, tab_id: &str, reason: &str) {
        self.cancel_navigation_timeout(tab_id);
        if let Ok(guard) = self.crash_hook.read() {
            if let Some(hook) = guard.as_ref() {
                hook(tab_id);
            }
        }
        self.emitter.emit_webview_crashed(WebviewCrashedEvent {
            tab_id: tab_id.to_string(),
            reason: reason.to_string(),
        });
    }

    pub fn mark_navigation_completed(&self, tab_id: &str) {
        self.cancel_navigation_timeout(tab_id);
    }

    pub async fn check_adblock_request(&self, request_url: &str, page_host: &str) -> AppResult<bool> {
        let (enabled, exceptions) = self.repo.get_adblock_config().await?;
        Ok(should_block_request(
            request_url,
            page_host,
            enabled,
            &exceptions,
        ))
    }

    pub(super) fn schedule_navigation_timeout(&self, tab_id: &str, url: &str, timeout_secs: u64) {
        self.schedule_navigation_timeout_duration(tab_id, url, Duration::from_secs(timeout_secs));
    }

    pub(super) fn schedule_navigation_timeout_duration(&self, tab_id: &str, url: &str, duration: Duration) {
        self.cancel_navigation_timeout(tab_id);
        let tab_id_owned = tab_id.to_string();
        let url_owned = url.to_string();
        let emitter = Arc::clone(&self.emitter);

        let handle = tokio::spawn(async move {
            tokio::time::sleep(duration).await;
            emitter.emit_navigation_updated(NavigationUpdatedEvent {
                tab_id: tab_id_owned,
                url: url_owned.clone(),
                title: url_owned,
                is_loading: false,
                can_go_back: false,
                can_go_forward: false,
                is_translated: None,
                error_message: Some(
                    "페이지 응답 시간이 15초를 초과했습니다. 다시 시도해 주세요.".to_string(),
                ),
            });
        });

        if let Ok(mut guard) = self.timeout_tasks.lock() {
            guard.insert(tab_id.to_string(), handle);
        }
    }

    #[cfg(test)]
    pub(super) fn has_pending_timeout(&self, tab_id: &str) -> bool {
        self.timeout_tasks
            .lock()
            .map(|guard| guard.contains_key(tab_id))
            .unwrap_or(false)
    }

    pub(super) fn cancel_navigation_timeout(&self, tab_id: &str) {
        if let Ok(mut guard) = self.timeout_tasks.lock() {
            if let Some(handle) = guard.remove(tab_id) {
                handle.abort();
            }
        }
    }

    pub async fn import_browser_data(
        &self,
        input: crate::domains::browser::importer::BrowserImportRequest,
    ) -> AppResult<crate::domains::browser::importer::BrowserImportResult> {
        let local_app_data = std::env::var_os("LOCALAPPDATA")
            .ok_or_else(|| AppError::internal_toast("로컬 앱 데이터 경로를 찾을 수 없습니다."))?;
        self.import_browser_data_from_base(Path::new(&local_app_data), input)
            .await
    }

    pub async fn import_browser_data_from_base(
        &self,
        local_app_data: &Path,
        input: crate::domains::browser::importer::BrowserImportRequest,
    ) -> AppResult<crate::domains::browser::importer::BrowserImportResult> {
        use crate::domains::browser::importer::{
            parse_chromium_bookmarks, read_chromium_history_file, resolve_profile_path,
            BrowserImportResult,
        };

        let profile_path =
            resolve_profile_path(local_app_data, &input.browser_id, &input.profile_dir)?;
        let mut result = BrowserImportResult::default();

        if input.import_bookmarks {
            let bookmarks_path = profile_path.join("Bookmarks");
            if bookmarks_path.is_file() {
                let raw = std::fs::read_to_string(&bookmarks_path).map_err(|_| {
                    AppError::internal_toast("북마크 파일을 읽을 수 없습니다.")
                })?;
                let parsed = parse_chromium_bookmarks(&raw)?;
                let (imported, skipped) = self.repo.import_bookmarks_bulk(&parsed).await?;
                result.bookmarks_imported = imported;
                result.bookmarks_skipped = skipped;
            }
        }

        if input.import_history {
            let history_path = profile_path.join("History");
            if history_path.is_file() {
                let items = read_chromium_history_file(&history_path).await?;
                let (imported, skipped) = self.repo.import_history_bulk(&items).await?;
                result.history_imported = imported;
                result.history_skipped = skipped;
            }
        }

        Ok(result)
    }
}

async fn execute_streaming_download(
    repo: &crate::domains::browser::repository::BrowserRepository,
    download_client: &Arc<dyn crate::clients::download::DownloadClient>,
    emitter: &Arc<dyn super::BrowserEventEmitter>,
    cancellations: Option<&std::sync::Mutex<std::collections::HashMap<String, Arc<AtomicBool>>>>,
    download: &DownloadDto,
    source_url: &str,
    save_path: &Path,
) -> AppResult<DownloadDto> {
    let cancel_flag = Arc::new(AtomicBool::new(false));
    if let Some(map) = cancellations {
        if let Ok(mut guard) = map.lock() {
            guard.insert(download.id.clone(), Arc::clone(&cancel_flag));
        }
    }
    let emitter_clone = Arc::clone(emitter);
    let dl_snapshot = download.clone();
    let progress_cb = Arc::new(move |received: u64, total: Option<u64>| {
        let mut progress_dto = dl_snapshot.clone();
        progress_dto.received_bytes = received as i64;
        progress_dto.total_bytes = total.map(|t| t as i64);
        emitter_clone.emit_download_updated(DownloadUpdatedEvent {
            download: progress_dto,
        });
    });

    let dl_res = download_client
        .download_url(source_url, save_path, Arc::clone(&cancel_flag), progress_cb)
        .await;

    if let Some(map) = cancellations {
        if let Ok(mut guard) = map.lock() {
            guard.remove(&download.id);
        }
    }

    match dl_res {
        Ok(written) => {
            repo.update_download_state(
                &download.id,
                "completed",
                written as i64,
                Some(written as i64),
                None,
            )
            .await
        }
        Err(err) => {
            let status = if cancel_flag.load(Ordering::SeqCst) {
                "cancelled"
            } else {
                "failed"
            };
            let failed = repo
                .update_download_state(&download.id, status, 0, None, Some(&err.message))
                .await?;
            emitter.emit_download_updated(DownloadUpdatedEvent {
                download: failed,
            });
            Err(err)
        }
    }
}
