use std::collections::HashMap;
use std::sync::Mutex;

use super::*;
use super::preview::compute_preview_bounds;

impl BrowserService {
    pub async fn set_split_view(
        &self,
        enabled: bool,
        split_tab_id: Option<String>,
        focused_pane: Option<FocusedPane>,
        split_ratio: Option<f64>,
    ) -> AppResult<SplitStateDto> {
        let enabled = enabled && SPLIT_FEATURE_ENABLED;
        if enabled {
            let candidate_right = {
                let guard = self
                    .state
                    .lock()
                    .map_err(|_| AppError::internal_toast("화면 분할 상태를 읽을 수 없습니다."))?;
                if guard.viewport_bounds.width < MIN_PANE_WIDTH * 2.0 {
                    return Err(AppError::browser_validation_failed(
                        "화면 너비가 좁아 2분할 모드를 사용할 수 없습니다.",
                    ));
                }
                let target_right = split_tab_id.clone().or_else(|| guard.split_tab_id.clone());
                let Some(rtab_id) = target_right else {
                    return Err(AppError::browser_validation_failed(
                        "분할 화면에 표시할 탭을 선택해 주세요.",
                    ));
                };
                if guard.active_tab_id.as_deref() == Some(rtab_id.as_str()) {
                    return Err(AppError::browser_validation_failed(
                        "같은 탭을 양쪽 화면에 동시에 분할할 수 없습니다.",
                    ));
                }
                rtab_id
            };

            if self.repo.get_tab(&candidate_right).await?.is_none() {
                return Err(AppError::browser_validation_failed(
                    "분할 화면에 표시할 탭을 찾을 수 없습니다.",
                ));
            }
        }

        let (left_id, right_id, left_bounds, right_bounds, visible, dto) = {
            let mut guard = self
                .state
                .lock()
                .map_err(|_| AppError::internal_toast("화면 분할 상태를 갱신할 수 없습니다."))?;

            if enabled {
                let target_right = split_tab_id.or_else(|| guard.split_tab_id.clone());
                let Some(right_tab) = target_right else {
                    return Err(AppError::browser_validation_failed(
                        "분할 화면에 표시할 탭을 선택해 주세요.",
                    ));
                };

                let clamped_ratio = clamp_split_ratio(
                    split_ratio.unwrap_or(guard.split_ratio),
                    guard.viewport_bounds.width,
                );
                guard.split_enabled = true;
                guard.split_tab_id = Some(right_tab.clone());
                guard.split_ratio = clamped_ratio;
                if let Some(pane) = focused_pane {
                    guard.focused_pane = pane;
                }

                let (lb, rb) = compute_split_bounds(guard.viewport_bounds, clamped_ratio);
                let dto = SplitStateDto {
                    enabled: true,
                    active_tab_id: guard.active_tab_id.clone(),
                    split_tab_id: guard.split_tab_id.clone(),
                    focused_pane: guard.focused_pane,
                    split_ratio: guard.split_ratio,
                };
                (
                    guard.active_tab_id.clone(),
                    Some(right_tab),
                    Some(lb),
                    Some(rb),
                    guard.webview_visible,
                    dto,
                )
            } else {
                let prev_right = guard.split_tab_id.take();
                guard.split_enabled = false;
                guard.focused_pane = FocusedPane::Left;
                let dto = SplitStateDto {
                    enabled: false,
                    active_tab_id: guard.active_tab_id.clone(),
                    split_tab_id: None,
                    focused_pane: FocusedPane::Left,
                    split_ratio: guard.split_ratio,
                };
                (
                    guard.active_tab_id.clone(),
                    prev_right,
                    Some(guard.viewport_bounds),
                    None,
                    guard.webview_visible,
                    dto,
                )
            }
        };

        if enabled {
            if let (Some(lid), Some(lb)) = (&left_id, left_bounds) {
                let left_internal = self
                    .repo
                    .get_tab(lid)
                    .await?
                    .is_some_and(|t| is_internal_glance_url(&t.url));
                self.webview.set_webview_bounds(lid, lb).await?;
                self.webview
                    .set_webview_visible(lid, visible && !left_internal)
                    .await?;
            }
            if let (Some(rid), Some(rb)) = (&right_id, right_bounds) {
                if let Some(rtab) = self.repo.get_tab(rid).await? {
                    self.webview
                        .ensure_tab_webview(rid, &rtab.url, rb, visible && !is_internal_glance_url(&rtab.url))
                        .await?;
                }
            }
        } else {
            if let Some(rid) = &right_id {
                let _ = self.webview.set_webview_visible(rid, false).await;
            }
            if let (Some(lid), Some(lb)) = (&left_id, left_bounds) {
                let left_internal = self
                    .repo
                    .get_tab(lid)
                    .await?
                    .is_some_and(|t| is_internal_glance_url(&t.url));
                self.webview.set_webview_bounds(lid, lb).await?;
                self.webview
                    .set_webview_visible(lid, visible && !left_internal)
                    .await?;
            }
        }

        if let Ok(mut guard) = self.state.lock() {
            guard.split_bars_suppressed = false;
        }
        let _ = self.refresh_split_bars_position().await;
        Ok(dto)
    }

    pub async fn set_viewport_bounds(&self, bounds: ViewportBounds) -> AppResult<bool> {
        if bounds.width <= 0.0 || bounds.height <= 0.0 {
            return Err(AppError::browser_validation_failed(
                "유효하지 않은 화면 영역 크기입니다.",
            ));
        }

        let (split_enabled, left_id, right_id, ratio, preview_id, global_visible) = {
            let mut guard = self
                .state
                .lock()
                .map_err(|_| AppError::internal_toast("화면 영역 상태를 갱신할 수 없습니다."))?;
            guard.viewport_bounds = bounds;
            if guard.split_enabled && bounds.width >= MIN_PANE_WIDTH * 2.0 {
                guard.split_ratio = clamp_split_ratio(guard.split_ratio, bounds.width);
            }
            (
                guard.split_enabled,
                guard.active_tab_id.clone(),
                guard.split_tab_id.clone(),
                guard.split_ratio,
                guard.preview.as_ref().map(|p| p.preview_id.clone()),
                guard.webview_visible,
            )
        };

        if split_enabled && bounds.width >= MIN_PANE_WIDTH * 2.0 {
            let (lb, rb) = compute_split_bounds(bounds, ratio);
            if let Some(lid) = left_id {
                self.webview.set_webview_bounds(&lid, lb).await?;
            }
            if let Some(rid) = right_id {
                let right_internal = self
                    .repo
                    .get_tab(&rid)
                    .await?
                    .is_some_and(|t| is_internal_glance_url(&t.url));
                self.webview.set_webview_bounds(&rid, rb).await?;
                self.webview
                    .set_webview_visible(&rid, global_visible && !right_internal)
                    .await?;
            }
        } else {
            if let Some(lid) = left_id {
                self.webview.set_webview_bounds(&lid, bounds).await?;
            }
            if split_enabled {
                if let Some(rid) = right_id {
                    let _ = self.webview.set_webview_visible(&rid, false).await;
                }
            }
        }

        if let Some(pid) = preview_id {
            self.webview
                .set_webview_bounds(&pid, compute_preview_bounds(bounds))
                .await?;
        }

        let _ = self.refresh_split_bars_position().await;
        Ok(true)
    }

    /// 백엔드 단일 좌표(`compute_split_bounds`) 기준으로 `split_bar_left/right` 오버레이 창을 배치·표시/숨김합니다.
    pub async fn refresh_split_bars_position(&self) -> AppResult<()> {
        let (show, lb, rb) = {
            let guard = self
                .state
                .lock()
                .map_err(|_| AppError::internal_toast("분할 상태를 읽을 수 없습니다."))?;
            let can_show = SPLIT_FEATURE_ENABLED
                && guard.split_enabled
                && guard.webview_visible
                && !guard.split_bars_suppressed
                && guard.viewport_bounds.width >= MIN_PANE_WIDTH * 2.0;
            if can_show {
                let (l, r) = compute_split_bounds(guard.viewport_bounds, guard.split_ratio);
                (true, Some(l), Some(r))
            } else {
                (false, None, None)
            }
        };
        self.webview.sync_split_bars(show, lb, rb).await
    }

    /// 경계선 드래그 등 일시적으로 `split_bar_left/right`를 숨기거나 복귀시킵니다.
    pub async fn set_split_bars_visible(&self, visible: bool) -> AppResult<bool> {
        if let Ok(mut guard) = self.state.lock() {
            guard.split_bars_suppressed = !visible;
        }
        self.refresh_split_bars_position().await?;
        Ok(visible)
    }

    /// `fx_overlay` OS 창 표시 상태/모드를 동기화합니다(평상시 `hide()`, 로딩바 전용 `4px`, 커튼·드래그 `full`).
    pub async fn sync_fx_overlay(&self, visible: bool) -> AppResult<bool> {
        self.webview.sync_fx_overlay(visible).await?;
        Ok(visible)
    }

    pub async fn sync_fx_overlay_mode(
        &self,
        mode: crate::clients::webview::FxOverlayMode,
    ) -> AppResult<bool> {
        self.webview.sync_fx_overlay_mode(mode).await?;
        Ok(mode != crate::clients::webview::FxOverlayMode::Hidden)
    }


    pub async fn broadcast_state_snapshot(&self) {
        let parent_map = self
            .opener_tabs
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default();
        let nav_snap = snapshot_nav_maps(&self.nav_history);
        emit_state_snapshot_from_parts_with_nav(
            &self.repo,
            &self.state,
            nav_snap,
            parent_map,
            self.emitter.as_ref(),
        )
        .await;
    }

    /// 프론트 전용 모달 오버레이(탭 스위처·컨텍스트 메뉴 등) 점유 상태를 갱신하고 가시성을 동기화한다.
    pub async fn set_modal_overlay_open(&self, open: bool) -> AppResult<bool> {
        {
            let mut guard = self
                .state
                .lock()
                .map_err(|_| AppError::internal_toast("모달 오버레이 상태를 갱신할 수 없습니다."))?;
            guard.modal_overlay_open = open;
            guard.webview_visible = guard.effective_webview_visible();
        }
        self.sync_active_webview_visibility().await
    }

    /// 리더 모드 점유 탭 ID(`Some(tab_id)` / `None`)를 원자적으로 갱신하고 가시성을 동기화한다.
    pub async fn set_reader_open(&self, tab_id: Option<String>) -> AppResult<bool> {
        let (is_opening, next_id) = {
            let mut guard = self
                .state
                .lock()
                .map_err(|_| AppError::internal_toast("리더 모드 상태를 갱신할 수 없습니다."))?;
            let normalized = tab_id.filter(|id| !id.trim().is_empty());
            let opening = normalized.is_some();
            guard.reader_tab_id = normalized.clone();
            guard.webview_visible = guard.effective_webview_visible();
            (opening, normalized)
        };
        let res = self.sync_active_webview_visibility().await;
        if is_opening {
            self.webview.focus_main_window().await;
        }
        self.emitter.emit_reader_state_changed(next_id);
        self.broadcast_state_snapshot().await;
        res
    }

    /// `reader_tab_id`, `preview`, `modal_overlay_open`, 내부 페이지(`glance://*`) 상태를 종합해 WebView2 `show/hide`를 원자적으로 동기화한다.
    pub async fn sync_active_webview_visibility(&self) -> AppResult<bool> {
        let my_seq = self
            .visibility_seq
            .fetch_add(1, std::sync::atomic::Ordering::SeqCst)
            + 1;
        let (visible, active_preview) = {
            let mut guard = self
                .state
                .lock()
                .map_err(|_| AppError::internal_toast("웹뷰 표시 상태를 갱신할 수 없습니다."))?;
            let vis = guard.effective_webview_visible();
            guard.webview_visible = vis;
            (vis, guard.preview.as_ref().map(|p| p.preview_id.clone()))
        };
        if !visible {
            if let Some(pid) = active_preview {
                self.webview.hide_all_webviews_except(&[pid]).await?;
            } else {
                self.webview.hide_all_webviews_except(&[]).await?;
            }
            let _ = self.webview.sync_split_bars(false, None, None).await;
            return Ok(true);
        }

        let (left_id, right_id, preview_id, left_bounds, right_bounds) = {
            let guard = self
                .state
                .lock()
                .map_err(|_| AppError::internal_toast("웹뷰 표시 상태를 읽을 수 없습니다."))?;
            let is_split =
                guard.split_enabled && guard.viewport_bounds.width >= MIN_PANE_WIDTH * 2.0;
            let (l_bounds, r_bounds) = if is_split {
                compute_split_bounds(guard.viewport_bounds, guard.split_ratio)
            } else {
                (guard.viewport_bounds, guard.viewport_bounds)
            };
            (
                guard.active_tab_id.clone(),
                if is_split {
                    guard.split_tab_id.clone()
                } else {
                    None
                },
                guard.preview.as_ref().map(|p| p.preview_id.clone()),
                l_bounds,
                r_bounds,
            )
        };

        let mut keep_ids = Vec::new();
        if let Some(lid) = left_id {
            if let Some(tab) = self.repo.get_tab(&lid).await? {
                if self
                    .visibility_seq
                    .load(std::sync::atomic::Ordering::SeqCst)
                    != my_seq
                {
                    return Ok(false);
                }
                if !is_internal_glance_url(&tab.url) {
                    keep_ids.push(tab.id.clone());
                    self.webview
                        .ensure_tab_webview(&tab.id, &tab.url, left_bounds, true)
                        .await?;
                    if self
                        .visibility_seq
                        .load(std::sync::atomic::Ordering::SeqCst)
                        != my_seq
                    {
                        let _ = self.webview.set_webview_visible(&tab.id, false).await;
                        return Ok(false);
                    }
                } else {
                    self.webview.set_webview_visible(&lid, false).await?;
                }
            }
        }
        if let Some(rid) = right_id {
            if let Some(tab) = self.repo.get_tab(&rid).await? {
                if self
                    .visibility_seq
                    .load(std::sync::atomic::Ordering::SeqCst)
                    != my_seq
                {
                    return Ok(false);
                }
                if !is_internal_glance_url(&tab.url) {
                    keep_ids.push(tab.id.clone());
                    self.webview
                        .ensure_tab_webview(&tab.id, &tab.url, right_bounds, true)
                        .await?;
                    if self
                        .visibility_seq
                        .load(std::sync::atomic::Ordering::SeqCst)
                        != my_seq
                    {
                        let _ = self.webview.set_webview_visible(&tab.id, false).await;
                        return Ok(false);
                    }
                } else {
                    self.webview.set_webview_visible(&rid, false).await?;
                }
            }
        }
        if let Some(pid) = preview_id {
            if self
                .visibility_seq
                .load(std::sync::atomic::Ordering::SeqCst)
                != my_seq
            {
                return Ok(false);
            }
            keep_ids.push(pid.clone());
            self.webview.set_webview_visible(&pid, true).await?;
        }
        if self
            .visibility_seq
            .load(std::sync::atomic::Ordering::SeqCst)
            != my_seq
        {
            return Ok(false);
        }
        self.webview.hide_all_webviews_except(&keep_ids).await?;
        let _ = self.refresh_split_bars_position().await;

        Ok(true)
    }

    /// 파생 탭의 초기 미렌더(검은 버퍼) 노출을 막기 위해 첫 로드 완료 또는 900ms 타임아웃까지 웹뷰를 숨겨 둔다.
    pub async fn schedule_deferred_reveal(&self, tab_id: &str) {
        let Ok(Some(tab)) = self.repo.get_tab(tab_id).await else {
            self.emitter.emit_tab_ready_to_reveal(tab_id);
            return;
        };
        if is_internal_glance_url(&tab.url) || tab.url == "about:blank" {
            self.emitter.emit_tab_ready_to_reveal(tab_id);
            return;
        }
        let seq = self
            .reveal_seq
            .fetch_add(1, std::sync::atomic::Ordering::SeqCst)
            + 1;
        if let Ok(mut guard) = self.pending_reveal.lock() {
            *guard = Some((tab_id.to_string(), seq));
        }
        let _ = self.webview.set_webview_visible(tab_id, false).await;

        let pending = Arc::clone(&self.pending_reveal);
        let state = Arc::clone(&self.state);
        let webview = Arc::clone(&self.webview);
        let emitter = Arc::clone(&self.emitter);
        let repo = self.repo.clone();
        let tid = tab_id.to_string();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(900)).await;
            let matched = pending
                .lock()
                .ok()
                .is_some_and(|g| g.as_ref().is_some_and(|(id, s)| id == &tid && *s == seq));
            if !matched {
                return;
            }
            if let Ok(mut g) = pending.lock() {
                if g.as_ref().is_some_and(|(id, s)| id == &tid && *s == seq) {
                    *g = None;
                }
            }
            let still_active = state.lock().ok().is_some_and(|st| {
                st.webview_visible
                    && (st.active_tab_id.as_deref() == Some(tid.as_str())
                        || st.split_tab_id.as_deref() == Some(tid.as_str()))
            });
            if still_active && repo.get_tab(&tid).await.ok().flatten().is_some() {
                let _ = webview.set_webview_visible(&tid, true).await;
            }
            emitter.emit_tab_ready_to_reveal(&tid);
        });
    }

    /// 대기 중인 파생 탭 공개 예약이 해당 탭이면 즉시 취소한다(탭 전환/닫기 경합 차단).
    pub(super) fn cancel_deferred_reveal_if_matches(&self, tab_id: Option<&str>) {
        let should_clear = if let Ok(mut guard) = self.pending_reveal.lock() {
            if let Some((ref tid, _)) = *guard {
                if tab_id.is_none() || tab_id == Some(tid.as_str()) {
                    *guard = None;
                    true
                } else {
                    false
                }
            } else {
                false
            }
        } else {
            false
        };
        if should_clear {
            if let Some(tid) = tab_id {
                self.emitter.emit_tab_ready_to_reveal(tid);
            }
        }
    }

    pub async fn toggle_always_on_top(&self, pinned: bool) -> AppResult<bool> {
        self.webview.set_always_on_top(pinned).await?;
        Ok(pinned)
    }

    pub async fn sync_dock_window(&self, width: f64, height: f64, visible: bool) -> AppResult<bool> {
        self.webview.sync_dock_window(width, height, visible).await?;
        Ok(true)
    }

}

pub(super) fn clamp_split_ratio(ratio: f64, total_width: f64) -> f64 {
    if total_width < MIN_PANE_WIDTH * 2.0 {
        return 0.5;
    }
    let min_ratio = MIN_PANE_WIDTH / total_width;
    let max_ratio = 1.0 - min_ratio;
    ratio.clamp(min_ratio, max_ratio)
}

const SPLIT_DIVIDER_GAP: f64 = 6.0;

pub(super) fn compute_split_bounds(total: ViewportBounds, ratio: f64) -> (ViewportBounds, ViewportBounds) {
    let available_width = (total.width - SPLIT_DIVIDER_GAP).max(MIN_PANE_WIDTH * 2.0);
    let left_width = (available_width * ratio)
        .round()
        .clamp(MIN_PANE_WIDTH, available_width - MIN_PANE_WIDTH);
    let right_width = (total.width - left_width - SPLIT_DIVIDER_GAP).max(MIN_PANE_WIDTH);
    (
        ViewportBounds {
            x: total.x,
            y: total.y,
            width: left_width,
            height: total.height,
        },
        ViewportBounds {
            x: total.x + left_width + SPLIT_DIVIDER_GAP,
            y: total.y,
            width: right_width,
            height: total.height,
        },
    )
}

pub(super) fn snapshot_nav_maps(
    nav_history: &Mutex<HashMap<String, NavHistoryState>>,
) -> (HashMap<String, bool>, HashMap<String, bool>) {
    let mut back_map = HashMap::new();
    let mut fwd_map = HashMap::new();
    if let Ok(hist) = nav_history.lock() {
        for (id, entry) in hist.iter() {
            back_map.insert(id.clone(), entry.can_go_back());
            fwd_map.insert(id.clone(), entry.can_go_forward());
        }
    }
    (back_map, fwd_map)
}

pub(super) async fn emit_state_snapshot_from_parts_with_nav(
    repo: &BrowserRepository,
    state: &Mutex<BrowserRuntimeState>,
    (can_go_back_by_tab, can_go_forward_by_tab): (HashMap<String, bool>, HashMap<String, bool>),
    parent_tab_id_by_tab: HashMap<String, String>,
    emitter: &dyn BrowserEventEmitter,
) {
    let Ok(tabs) = repo.list_tabs().await else {
        return;
    };
    let groups = repo.list_tab_groups().await.unwrap_or_default();
    let (active_tab_id, split_state, reader_tab_id, preview) = {
        let Ok(guard) = state.lock() else {
            return;
        };
        (
            guard.active_tab_id.clone(),
            SplitStateDto {
                enabled: guard.split_enabled,
                active_tab_id: guard.active_tab_id.clone(),
                split_tab_id: guard.split_tab_id.clone(),
                focused_pane: guard.focused_pane,
                split_ratio: guard.split_ratio,
            },
            guard.reader_tab_id.clone(),
            guard.preview.as_ref().map(|p| PreviewSnapshotDto {
                preview_id: p.preview_id.clone(),
                url: p.url.clone(),
            }),
        )
    };
    emitter.emit_state_snapshot(BrowserStateSnapshotEvent {
        tabs,
        groups,
        active_tab_id,
        split_state,
        reader_tab_id,
        preview,
        can_go_back_by_tab,
        can_go_forward_by_tab,
        parent_tab_id_by_tab,
    });
}
