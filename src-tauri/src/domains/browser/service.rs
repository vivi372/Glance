use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::task::JoinHandle;
use url::Url;
use uuid::Uuid;

use crate::clients::download::{sanitize_file_name, DownloadClient, MockDownloadClient};
use crate::clients::webview::{
    BoostScriptEntry, HistoryAction, ViewportBounds, WebviewController, WebviewRuntimeHooks,
};
use crate::domains::browser::adblock::{should_block_request, AdblockConfigStore};
use crate::domains::browser::repository::{
    AutocompleteItemDto, BookmarkDto, BrowserRepository, CursorPage, DownloadDto, HistoryDto,
    SiteBoostDto, TabDto, TabGroupDto,
};
use crate::domains::context::service::{ContextReaderService, ReaderContentDto};
use crate::shared::error::{AppError, AppResult};

const MIN_PANE_WIDTH: f64 = 320.0;
const NAVIGATION_TIMEOUT_SECS: u64 = 15;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum FocusedPane {
    Left,
    Right,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SplitStateDto {
    pub enabled: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub active_tab_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub split_tab_id: Option<String>,
    pub focused_pane: FocusedPane,
    pub split_ratio: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NavigationUpdatedEvent {
    pub tab_id: String,
    pub url: String,
    pub title: String,
    pub is_loading: bool,
    pub can_go_back: bool,
    pub can_go_forward: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_translated: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TabStateChangedEvent {
    pub tab_id: String,
    pub is_active: bool,
    pub is_sleeping: bool,
    pub is_pinned: bool,
    pub is_muted: bool,
    pub is_audible: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub focused_pane: Option<FocusedPane>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebviewCrashedEvent {
    pub tab_id: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContextMenuActionEvent {
    pub tab_id: String,
    pub action: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub link_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FindResultEvent {
    pub tab_id: String,
    pub active_match: u32,
    pub total_matches: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadUpdatedEvent {
    pub download: DownloadDto,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SelectionAskedEvent {
    pub tab_id: String,
    pub selected_text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegionCapturedEvent {
    pub tab_id: String,
    pub crop_image_base64: String,
    pub width: u32,
    pub height: u32,
}

pub trait BrowserEventEmitter: Send + Sync {
    fn emit_navigation_updated(&self, payload: NavigationUpdatedEvent);
    fn emit_tab_state_changed(&self, payload: TabStateChangedEvent);
    fn emit_webview_crashed(&self, payload: WebviewCrashedEvent);
    fn emit_context_menu_action(&self, payload: ContextMenuActionEvent);
    fn emit_find_result(&self, payload: FindResultEvent);
    fn emit_download_updated(&self, payload: DownloadUpdatedEvent);
    fn emit_selection_asked(&self, payload: SelectionAskedEvent);
    fn emit_region_captured(&self, payload: RegionCapturedEvent);
}

#[derive(Default)]
pub struct MockBrowserEventEmitter {
    pub navigations: Mutex<Vec<NavigationUpdatedEvent>>,
    pub tab_states: Mutex<Vec<TabStateChangedEvent>>,
    pub crashes: Mutex<Vec<WebviewCrashedEvent>>,
    pub context_actions: Mutex<Vec<ContextMenuActionEvent>>,
    pub find_results: Mutex<Vec<FindResultEvent>>,
    pub download_updates: Mutex<Vec<DownloadUpdatedEvent>>,
    pub selection_asked: Mutex<Vec<SelectionAskedEvent>>,
    pub region_captured: Mutex<Vec<RegionCapturedEvent>>,
}

impl BrowserEventEmitter for MockBrowserEventEmitter {
    fn emit_navigation_updated(&self, payload: NavigationUpdatedEvent) {
        if let Ok(mut guard) = self.navigations.lock() {
            guard.push(payload);
        }
    }

    fn emit_tab_state_changed(&self, payload: TabStateChangedEvent) {
        if let Ok(mut guard) = self.tab_states.lock() {
            guard.push(payload);
        }
    }

    fn emit_webview_crashed(&self, payload: WebviewCrashedEvent) {
        if let Ok(mut guard) = self.crashes.lock() {
            guard.push(payload);
        }
    }

    fn emit_context_menu_action(&self, payload: ContextMenuActionEvent) {
        if let Ok(mut guard) = self.context_actions.lock() {
            guard.push(payload);
        }
    }

    fn emit_find_result(&self, payload: FindResultEvent) {
        if let Ok(mut guard) = self.find_results.lock() {
            guard.push(payload);
        }
    }

    fn emit_download_updated(&self, payload: DownloadUpdatedEvent) {
        if let Ok(mut guard) = self.download_updates.lock() {
            guard.push(payload);
        }
    }

    fn emit_selection_asked(&self, payload: SelectionAskedEvent) {
        if let Ok(mut guard) = self.selection_asked.lock() {
            guard.push(payload);
        }
    }

    fn emit_region_captured(&self, payload: RegionCapturedEvent) {
        if let Ok(mut guard) = self.region_captured.lock() {
            guard.push(payload);
        }
    }
}

#[derive(Debug, Clone)]
struct ClosedTabSnapshot {
    url: String,
    title: String,
    group_id: Option<String>,
    is_pinned: bool,
    is_muted: bool,
}

#[derive(Debug, Clone)]
struct PreviewSession {
    preview_id: String,
    url: String,
}

#[derive(Debug)]
struct BrowserRuntimeState {
    active_tab_id: Option<String>,
    split_tab_id: Option<String>,
    split_enabled: bool,
    focused_pane: FocusedPane,
    split_ratio: f64,
    viewport_bounds: ViewportBounds,
    webview_visible: bool,
    preview: Option<PreviewSession>,
    translated_originals: HashMap<String, String>,
}

impl Default for BrowserRuntimeState {
    fn default() -> Self {
        Self {
            active_tab_id: None,
            split_tab_id: None,
            split_enabled: false,
            focused_pane: FocusedPane::Left,
            split_ratio: 0.5,
            viewport_bounds: ViewportBounds {
                x: 0.0,
                y: 0.0,
                width: 1200.0,
                height: 720.0,
            },
            webview_visible: true,
            preview: None,
            translated_originals: HashMap::new(),
        }
    }
}

pub type HitlResolveCallback =
    Arc<dyn Fn(&str, &str, &str, Option<String>, Option<String>) + Send + Sync>;
pub type HitlAbortCallback = Arc<dyn Fn(&str, &str, &str) + Send + Sync>;

pub struct BrowserService {
    repo: BrowserRepository,
    webview: Arc<dyn WebviewController>,
    emitter: Arc<dyn BrowserEventEmitter>,
    download: Arc<dyn DownloadClient>,
    context_reader: Arc<ContextReaderService>,
    adblock_store: AdblockConfigStore,
    state: Mutex<BrowserRuntimeState>,
    timeout_tasks: Mutex<HashMap<String, JoinHandle<()>>>,
    closed_tabs: Mutex<Vec<ClosedTabSnapshot>>,
    recent_queries: Mutex<Vec<String>>,
    download_cancellations: Mutex<HashMap<String, Arc<AtomicBool>>>,
    hitl_resolve_cb: std::sync::RwLock<Option<HitlResolveCallback>>,
    hitl_abort_cb: std::sync::RwLock<Option<HitlAbortCallback>>,
}

impl BrowserService {
    pub fn new(
        repo: BrowserRepository,
        webview: Arc<dyn WebviewController>,
        emitter: Arc<dyn BrowserEventEmitter>,
    ) -> Self {
        Self::new_with_deps(
            repo,
            webview,
            emitter,
            Arc::new(MockDownloadClient::new(std::env::temp_dir().join("glance-downloads"))),
            Arc::new(ContextReaderService::new()),
            AdblockConfigStore::default(),
        )
    }

    pub fn new_with_deps(
        repo: BrowserRepository,
        webview: Arc<dyn WebviewController>,
        emitter: Arc<dyn BrowserEventEmitter>,
        download: Arc<dyn DownloadClient>,
        context_reader: Arc<ContextReaderService>,
        adblock_store: AdblockConfigStore,
    ) -> Self {
        Self {
            repo,
            webview,
            emitter,
            download,
            context_reader,
            adblock_store,
            state: Mutex::new(BrowserRuntimeState::default()),
            timeout_tasks: Mutex::new(HashMap::new()),
            closed_tabs: Mutex::new(Vec::new()),
            recent_queries: Mutex::new(Vec::new()),
            download_cancellations: Mutex::new(HashMap::new()),
            hitl_resolve_cb: std::sync::RwLock::new(None),
            hitl_abort_cb: std::sync::RwLock::new(None),
        }
    }

    pub fn set_hitl_hooks(
        &self,
        resolve_cb: HitlResolveCallback,
        abort_cb: HitlAbortCallback,
    ) {
        if let Ok(mut g) = self.hitl_resolve_cb.write() {
            *g = Some(resolve_cb);
        }
        if let Ok(mut g) = self.hitl_abort_cb.write() {
            *g = Some(abort_cb);
        }
    }

    /// AI 에이전트 `open_new_tab` 전용 새 탭 생성 및 활성화입니다.
    pub async fn open_new_tab_from_url(&self, input: &str) -> AppResult<TabDto> {
        let resolved = resolve_navigation_input(input, "google")?;
        let created = self.repo.create_tab(&resolved, &resolved, true).await?;
        self.activate_tab(&created.id).await
    }

    /// AI 에이전트 `switch_tab` 전용 전환: 2분할 반대편 패널이면 탭 교체 없이 포커스만 전환하고, 절전 탭은 재로드 후 활성화합니다.
    pub async fn switch_tab_for_agent(&self, tab_id: &str) -> AppResult<TabDto> {
        let split_target = {
            let mut st = self
                .state
                .lock()
                .map_err(|_| AppError::internal_toast("브라우저 상태를 확인할 수 없습니다."))?;
            if st.split_enabled {
                if st.active_tab_id.as_deref() == Some(tab_id) {
                    st.focused_pane = FocusedPane::Left;
                    Some(FocusedPane::Left)
                } else if st.split_tab_id.as_deref() == Some(tab_id) {
                    st.focused_pane = FocusedPane::Right;
                    Some(FocusedPane::Right)
                } else {
                    None
                }
            } else {
                None
            }
        };

        if let Some(pane) = split_target {
            let mut tab = self
                .repo
                .list_tabs()
                .await?
                .into_iter()
                .find(|t| t.id == tab_id)
                .ok_or_else(|| AppError::browser_validation_failed("대상 탭을 찾을 수 없습니다."))?;
            if tab.is_sleeping {
                let bounds = {
                    let st = self
                        .state
                        .lock()
                        .map_err(|_| AppError::internal_toast("브라우저 상태를 확인할 수 없습니다."))?;
                    let ratio = st.split_ratio;
                    let vp = st.viewport_bounds;
                    if pane == FocusedPane::Left {
                        ViewportBounds {
                            x: vp.x,
                            y: vp.y,
                            width: (vp.width * ratio).max(120.0),
                            height: vp.height,
                        }
                    } else {
                        let lw = (vp.width * ratio).max(120.0);
                        ViewportBounds {
                            x: vp.x + lw,
                            y: vp.y,
                            width: (vp.width - lw).max(120.0),
                            height: vp.height,
                        }
                    }
                };
                self.webview
                    .ensure_tab_webview(&tab.id, &tab.url, bounds, true)
                    .await?;
                self.repo.set_tab_sleeping(&tab.id, false).await?;
                tab.is_sleeping = false;
            }
            self.emitter.emit_tab_state_changed(TabStateChangedEvent {
                tab_id: tab.id.clone(),
                is_active: true,
                is_sleeping: tab.is_sleeping,
                is_pinned: tab.is_pinned,
                is_muted: tab.is_muted,
                is_audible: false,
                focused_pane: Some(pane),
            });
            return Ok(tab);
        }

        self.activate_tab(tab_id).await
    }

    pub fn update_adblock_config(&self, enabled: bool, exceptions: Vec<String>) {
        self.adblock_store.update(enabled, exceptions);
    }

    pub async fn activate_tab(&self, tab_id: &str) -> AppResult<TabDto> {
        let prev_active = self
            .state
            .lock()
            .map_err(|_| AppError::internal_toast("브라우저 상태를 읽을 수 없습니다."))?
            .active_tab_id
            .clone();

        if let Some(prev_id) = prev_active.filter(|id| id != tab_id) {
            let _ = self.webview.set_webview_visible(&prev_id, false).await;
        }

        let tab = self.repo.set_active_tab(tab_id).await?;
        let is_internal = is_internal_glance_url(&tab.url);

        let (bounds, global_visible, focused_pane) = {
            let mut guard = self
                .state
                .lock()
                .map_err(|_| AppError::internal_toast("브라우저 상태를 갱신할 수 없습니다."))?;
            if guard.split_tab_id.as_deref() == Some(tab.id.as_str()) {
                guard.split_enabled = false;
                guard.split_tab_id = None;
                guard.focused_pane = FocusedPane::Left;
            }
            guard.active_tab_id = Some(tab.id.clone());
            let target_bounds =
                if guard.split_enabled && guard.viewport_bounds.width >= MIN_PANE_WIDTH * 2.0 {
                    compute_split_bounds(guard.viewport_bounds, guard.split_ratio).0
                } else {
                    guard.viewport_bounds
                };
            (target_bounds, guard.webview_visible, guard.focused_pane)
        };

        let should_show = global_visible && !is_internal;
        if is_internal {
            let _ = self.webview.set_webview_visible(&tab.id, false).await;
        } else {
            self.webview
                .ensure_tab_webview(&tab.id, &tab.url, bounds, should_show)
                .await?;
            if tab.is_muted {
                let _ = self.webview.set_muted(&tab.id, true).await;
            }
        }

        self.emitter.emit_tab_state_changed(TabStateChangedEvent {
            tab_id: tab.id.clone(),
            is_active: true,
            is_sleeping: false,
            is_pinned: tab.is_pinned,
            is_muted: tab.is_muted,
            is_audible: false,
            focused_pane: Some(focused_pane),
        });

        Ok(tab)
    }

    pub async fn navigate(&self, tab_id: &str, input: &str) -> AppResult<String> {
        let search_engine = self.repo.get_default_search_engine().await?;
        let resolved_url = resolve_navigation_input(input, &search_engine)?;
        self.repo.update_tab_url(tab_id, &resolved_url).await?;

        let is_internal = is_internal_glance_url(&resolved_url);
        if !is_internal {
            let _ = self.repo.record_history_visit(&resolved_url, &resolved_url).await;
            let trimmed_input = input.trim();
            if !trimmed_input.is_empty()
                && !trimmed_input.contains("://")
                && (trimmed_input.contains(' ') || !trimmed_input.contains('.'))
            {
                if let Ok(mut queries) = self.recent_queries.lock() {
                    queries.retain(|q| q != trimmed_input);
                    queries.insert(0, trimmed_input.to_string());
                    queries.truncate(30);
                }
            }
        }
        let (bounds, should_show) = {
            let mut guard = self
                .state
                .lock()
                .map_err(|_| AppError::internal_toast("브라우저 상태를 갱신할 수 없습니다."))?;
            guard.translated_originals.remove(tab_id);
            if guard.active_tab_id.is_none() {
                guard.active_tab_id = Some(tab_id.to_string());
            }
            let can_split = guard.split_enabled && guard.viewport_bounds.width >= MIN_PANE_WIDTH * 2.0;
            let is_left_active = guard.active_tab_id.as_deref() == Some(tab_id);
            let is_right_split = can_split && guard.split_tab_id.as_deref() == Some(tab_id);

            let target_bounds = if can_split {
                let (lb, rb) = compute_split_bounds(guard.viewport_bounds, guard.split_ratio);
                if is_right_split { rb } else { lb }
            } else {
                guard.viewport_bounds
            };
            let visible = guard.webview_visible && !is_internal && (is_left_active || is_right_split);
            (target_bounds, visible)
        };

        if is_internal {
            self.cancel_navigation_timeout(tab_id);
            self.webview.set_webview_visible(tab_id, false).await?;
        } else {
            self.webview
                .ensure_tab_webview(tab_id, &resolved_url, bounds, should_show)
                .await?;
            self.webview.navigate_webview(tab_id, &resolved_url).await?;
            self.schedule_navigation_timeout(tab_id, &resolved_url, NAVIGATION_TIMEOUT_SECS);
        }

        self.emitter.emit_navigation_updated(NavigationUpdatedEvent {
            tab_id: tab_id.to_string(),
            url: resolved_url.clone(),
            title: resolved_url.clone(),
            is_loading: !is_internal,
            can_go_back: false,
            can_go_forward: false,
            is_translated: Some(false),
            error_message: None,
        });

        Ok(resolved_url)
    }

    pub async fn toggle_translate(&self, tab_id: &str) -> AppResult<(String, bool)> {
        let tab = self
            .repo
            .get_tab(tab_id)
            .await?
            .ok_or_else(|| AppError::browser_validation_failed("요청한 탭을 찾을 수 없습니다."))?;

        let current_url = Url::parse(&tab.url)
            .map_err(|_| AppError::browser_invalid_url("번역할 수 없는 페이지 주소입니다."))?;
        if !matches!(current_url.scheme(), "http" | "https") {
            return Err(AppError::browser_invalid_url(
                "일반 웹 페이지에서만 번역을 사용할 수 있습니다.",
            ));
        }

        let (next_url, is_translated) = {
            let mut guard = self
                .state
                .lock()
                .map_err(|_| AppError::internal_toast("번역 상태를 갱신할 수 없습니다."))?;

            if let Some(original) = guard.translated_originals.remove(tab_id) {
                (original, false)
            } else if current_url.host_str() == Some("translate.google.com") {
                let extracted = current_url
                    .query_pairs()
                    .find(|(k, _)| k == "u")
                    .map(|(_, v)| v.into_owned())
                    .ok_or_else(|| {
                        AppError::browser_invalid_url("원문 주소를 복구할 수 없습니다.")
                    })?;
                (extracted, false)
            } else {
                guard
                    .translated_originals
                    .insert(tab_id.to_string(), tab.url.clone());
                let mut proxy = Url::parse("https://translate.google.com/translate")
                    .map_err(|_| AppError::internal_toast("번역 주소를 생성할 수 없습니다."))?;
                proxy
                    .query_pairs_mut()
                    .append_pair("sl", "auto")
                    .append_pair("tl", "ko")
                    .append_pair("u", &tab.url);
                (proxy.to_string(), true)
            }
        };

        self.repo.update_tab_url(tab_id, &next_url).await?;
        let _ = self.webview.navigate_webview(tab_id, &next_url).await;

        self.emitter.emit_navigation_updated(NavigationUpdatedEvent {
            tab_id: tab_id.to_string(),
            url: next_url.clone(),
            title: tab.title,
            is_loading: true,
            can_go_back: false,
            can_go_forward: false,
            is_translated: Some(is_translated),
            error_message: None,
        });

        Ok((next_url, is_translated))
    }

    pub async fn set_split_view(
        &self,
        enabled: bool,
        split_tab_id: Option<String>,
        focused_pane: Option<FocusedPane>,
        split_ratio: Option<f64>,
    ) -> AppResult<SplitStateDto> {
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

        Ok(true)
    }

    pub async fn set_webview_visibility(&self, visible: bool) -> AppResult<bool> {
        let (left_id, right_id, preview_id) = {
            let mut guard = self
                .state
                .lock()
                .map_err(|_| AppError::internal_toast("웹뷰 표시 상태를 갱신할 수 없습니다."))?;
            guard.webview_visible = visible;
            (
                guard.active_tab_id.clone(),
                if guard.split_enabled && guard.viewport_bounds.width >= MIN_PANE_WIDTH * 2.0 {
                    guard.split_tab_id.clone()
                } else {
                    None
                },
                guard.preview.as_ref().map(|p| p.preview_id.clone()),
            )
        };

        if let Some(lid) = left_id {
            let is_internal = self
                .repo
                .get_tab(&lid)
                .await?
                .is_some_and(|t| is_internal_glance_url(&t.url));
            self.webview
                .set_webview_visible(&lid, visible && !is_internal)
                .await?;
        }
        if let Some(rid) = right_id {
            let is_internal = self
                .repo
                .get_tab(&rid)
                .await?
                .is_some_and(|t| is_internal_glance_url(&t.url));
            self.webview
                .set_webview_visible(&rid, visible && !is_internal)
                .await?;
        }
        if let Some(pid) = preview_id {
            self.webview.set_webview_visible(&pid, visible).await?;
        }

        Ok(true)
    }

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
            (old, pb)
        };

        if let Some(old) = old_preview {
            let _ = self.webview.destroy_webview(&old.preview_id).await;
        }

        self.webview
            .ensure_tab_webview(&preview_id, &resolved, preview_bounds, true)
            .await?;

        Ok((preview_id, resolved))
    }

    pub async fn close_preview(&self) -> AppResult<bool> {
        let existing = {
            let mut guard = self
                .state
                .lock()
                .map_err(|_| AppError::internal_toast("프리뷰 상태를 갱신할 수 없습니다."))?;
            guard.preview.take()
        };

        if let Some(session) = existing {
            self.webview.destroy_webview(&session.preview_id).await?;
            Ok(true)
        } else {
            Ok(false)
        }
    }

    pub async fn promote_preview(&self) -> AppResult<TabDto> {
        let session = {
            let mut guard = self
                .state
                .lock()
                .map_err(|_| AppError::internal_toast("프리뷰 상태를 갱신할 수 없습니다."))?;
            guard.preview.take().ok_or_else(|| {
                AppError::browser_validation_failed("승격할 미니 프리뷰가 열려 있지 않습니다.")
            })?
        };

        let _ = self.webview.destroy_webview(&session.preview_id).await;
        let tab = self
            .repo
            .create_tab(&session.url, &session.url, true)
            .await?;
        self.activate_tab(&tab.id).await
    }

    pub async fn history_action(&self, tab_id: &str, action: HistoryAction) -> AppResult<bool> {
        if action == HistoryAction::Stop {
            self.cancel_navigation_timeout(tab_id);
        }
        self.webview.history_action(tab_id, action).await?;
        Ok(true)
    }

    pub async fn set_zoom(&self, tab_id: &str, zoom_factor: f64) -> AppResult<f64> {
        if !(0.25..=5.0).contains(&zoom_factor) {
            return Err(AppError::browser_validation_failed(
                "화면 배율은 25%에서 500% 사이여야 합니다.",
            ));
        }
        self.webview.set_zoom(tab_id, zoom_factor).await?;
        Ok(zoom_factor)
    }

    pub async fn toggle_always_on_top(&self, pinned: bool) -> AppResult<bool> {
        self.webview.set_always_on_top(pinned).await?;
        Ok(pinned)
    }

    pub async fn restore_session_on_startup(&self) -> AppResult<()> {
        self.repo.restore_session_on_startup().await?;
        let tabs = self.repo.list_tabs().await?;
        let active_id = tabs.into_iter().find(|t| t.is_active).map(|t| t.id);
        if let Ok(mut guard) = self.state.lock() {
            guard.active_tab_id = active_id;
        }
        self.sync_boosts_to_webview().await?;
        Ok(())
    }

    pub async fn get_tabs(&self) -> AppResult<(Vec<TabDto>, Vec<TabGroupDto>, SplitStateDto)> {
        let tabs = self.repo.list_tabs().await?;
        let groups = self.repo.list_tab_groups().await?;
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
        let (closed, next_id) = self.repo.delete_tab_and_pick_next(tab_id).await?;
        let _ = self.webview.destroy_webview(tab_id).await;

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
        }

        if let Some((lid, full_bounds)) = restore_left_bounds {
            let _ = self.webview.set_webview_bounds(&lid, full_bounds).await;
        }

        if let Some(ref nid) = next_id {
            if closed.is_active {
                let _ = self.activate_tab(nid).await;
            }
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
        self.repo
            .upsert_tab_group(id, trimmed_name, trimmed_color, is_collapsed)
            .await
    }

    pub async fn delete_tab_group(&self, group_id: &str) -> AppResult<bool> {
        self.repo.delete_tab_group(group_id).await
    }

    pub async fn assign_tab_group(
        &self,
        tab_id: &str,
        group_id: Option<&str>,
    ) -> AppResult<TabDto> {
        self.repo.assign_tab_group(tab_id, group_id).await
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

        let html = self.webview.get_page_html(tab_id).await?;
        Ok(self
            .context_reader
            .extract_reader_content(&html, &tab.url))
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

        let raw_file_name = if save_type == "image" {
            parsed
                .path_segments()
                .and_then(|mut s| s.next_back())
                .filter(|name| !name.is_empty())
                .unwrap_or("image.png")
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
            let cancel_flag = Arc::new(AtomicBool::new(false));
            if let Ok(mut guard) = self.download_cancellations.lock() {
                guard.insert(download.id.clone(), Arc::clone(&cancel_flag));
            }
            let emitter = Arc::clone(&self.emitter);
            let dl_snapshot = download.clone();
            let progress_cb = Arc::new(move |received: u64, total: Option<u64>| {
                let mut progress_dto = dl_snapshot.clone();
                progress_dto.received_bytes = received as i64;
                progress_dto.total_bytes = total.map(|t| t as i64);
                emitter.emit_download_updated(DownloadUpdatedEvent {
                    download: progress_dto,
                });
            });

            let dl_res = self
                .download
                .download_url(&source_url, &save_path, Arc::clone(&cancel_flag), progress_cb)
                .await;

            if let Ok(mut guard) = self.download_cancellations.lock() {
                guard.remove(&download.id);
            }

            match dl_res {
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
                    let status = if cancel_flag.load(Ordering::SeqCst) {
                        "cancelled"
                    } else {
                        "failed"
                    };
                    let failed = self
                        .repo
                        .update_download_state(&download.id, status, 0, None, Some(&err.message))
                        .await?;
                    self.emitter.emit_download_updated(DownloadUpdatedEvent {
                        download: failed,
                    });
                    return Err(err);
                }
            }
        };

        self.emitter.emit_download_updated(DownloadUpdatedEvent {
            download: result_dto.clone(),
        });
        Ok(result_dto)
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
        self.repo.toggle_bookmark(parsed.as_str(), clean_title).await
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
        if !matches!(
            action,
            "new_tab"
                | "preview"
                | "reader_mode"
                | "split_view"
                | "print"
                | "save_page"
                | "save_image"
                | "open_external"
                | "open_settings"
                | "copy_link"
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
        });
        Ok(())
    }

    pub fn report_webview_crash(&self, tab_id: &str, reason: &str) {
        self.cancel_navigation_timeout(tab_id);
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

    fn schedule_navigation_timeout(&self, tab_id: &str, url: &str, timeout_secs: u64) {
        self.schedule_navigation_timeout_duration(tab_id, url, Duration::from_secs(timeout_secs));
    }

    fn schedule_navigation_timeout_duration(&self, tab_id: &str, url: &str, duration: Duration) {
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
    fn has_pending_timeout(&self, tab_id: &str) -> bool {
        self.timeout_tasks
            .lock()
            .map(|guard| guard.contains_key(tab_id))
            .unwrap_or(false)
    }

    fn cancel_navigation_timeout(&self, tab_id: &str) {
        if let Ok(mut guard) = self.timeout_tasks.lock() {
            if let Some(handle) = guard.remove(tab_id) {
                handle.abort();
            }
        }
    }
}

impl WebviewRuntimeHooks for BrowserService {
    fn on_navigation_finished(&self, tab_id: &str, url: &str) {
        self.mark_navigation_completed(tab_id);
        self.emitter.emit_navigation_updated(NavigationUpdatedEvent {
            tab_id: tab_id.to_string(),
            url: url.to_string(),
            title: url.to_string(),
            is_loading: false,
            can_go_back: false,
            can_go_forward: false,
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

    fn on_webview_crash(&self, tab_id: &str, reason: &str) {
        self.report_webview_crash(tab_id, reason);
    }

    fn should_block_request(&self, request_url: &str, page_host: &str) -> bool {
        self.adblock_store.should_block(request_url, page_host)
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

/// 입력 문자열을 `glance://*`, 유효한 `http(s)` URL, 또는 기본 검색엔진 검색 URL로 판별합니다.
pub fn resolve_navigation_input(input: &str, default_search_engine: &str) -> AppResult<String> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err(AppError::browser_invalid_url("이동할 주소나 검색어를 입력해 주세요."));
    }

    let lower = trimmed.to_ascii_lowercase();
    if lower.starts_with("glance://") {
        let parsed = Url::parse(trimmed)
            .map_err(|_| AppError::browser_invalid_url("올바르지 않은 내부 페이지 주소입니다."))?;
        let host = parsed.host_str().unwrap_or_default();
        if matches!(host, "settings" | "downloads" | "history" | "bookmarks") {
            return Ok(parsed.to_string());
        }
        return Err(AppError::browser_invalid_url("존재하지 않는 내부 페이지 주소입니다."));
    }

    if let Ok(parsed) = Url::parse(trimmed) {
        if matches!(parsed.scheme(), "http" | "https") && parsed.host_str().is_some() {
            return Ok(parsed.to_string());
        }
        return Err(AppError::browser_invalid_url("지원하지 않는 주소 형식입니다."));
    }

    if !trimmed.contains(' ') && trimmed.contains('.') {
        let candidate = format!("https://{trimmed}");
        if let Ok(parsed) = Url::parse(&candidate) {
            if parsed.host_str().is_some() {
                return Ok(parsed.to_string());
            }
        }
    }

    let base = match default_search_engine.trim().to_ascii_lowercase().as_str() {
        "naver" => "https://search.naver.com/search.naver",
        "duckduckgo" => "https://duckduckgo.com/",
        "bing" => "https://www.bing.com/search",
        _ => "https://www.google.com/search",
    };

    let mut search_url =
        Url::parse(base).map_err(|_| AppError::browser_invalid_url("검색 주소를 만들 수 없습니다."))?;
    let query_key = if base.contains("naver.com") { "query" } else { "q" };
    search_url.query_pairs_mut().append_pair(query_key, trimmed);
    Ok(search_url.to_string())
}

fn is_internal_glance_url(url: &str) -> bool {
    url.trim().to_ascii_lowercase().starts_with("glance://")
}

fn clamp_split_ratio(ratio: f64, total_width: f64) -> f64 {
    if total_width < MIN_PANE_WIDTH * 2.0 {
        return 0.5;
    }
    let min_ratio = MIN_PANE_WIDTH / total_width;
    let max_ratio = 1.0 - min_ratio;
    ratio.clamp(min_ratio, max_ratio)
}

fn compute_split_bounds(total: ViewportBounds, ratio: f64) -> (ViewportBounds, ViewportBounds) {
    let left_width = (total.width * ratio).round();
    let right_width = (total.width - left_width).max(MIN_PANE_WIDTH);
    (
        ViewportBounds {
            x: total.x,
            y: total.y,
            width: left_width,
            height: total.height,
        },
        ViewportBounds {
            x: total.x + left_width,
            y: total.y,
            width: right_width,
            height: total.height,
        },
    )
}

fn compute_preview_bounds(total: ViewportBounds) -> ViewportBounds {
    let width = (total.width * 0.72).max(MIN_PANE_WIDTH).min(total.width);
    let height = (total.height * 0.78).max(320.0).min(total.height);
    ViewportBounds {
        x: total.x + (total.width - width) / 2.0,
        y: total.y + (total.height - height) / 2.0,
        width,
        height,
    }
}

#[cfg(test)]
mod tests {
    use super::{
        resolve_navigation_input, BrowserService, FocusedPane, MockBrowserEventEmitter,
    };
    use crate::clients::webview::{
        HistoryAction, MockWebviewController, ViewportBounds, WebviewRuntimeHooks,
    };
    use crate::domains::browser::repository::BrowserRepository;
    use crate::shared::db::init_in_memory_pool;
    use std::sync::Arc;

    async fn create_test_browser() -> Option<(
        BrowserService,
        BrowserRepository,
        Arc<MockWebviewController>,
        Arc<MockBrowserEventEmitter>,
    )> {
        let pool = init_in_memory_pool().await.ok()?;
        let repo = BrowserRepository::new(pool.clone());
        let webview = Arc::new(MockWebviewController::default());
        let emitter = Arc::new(MockBrowserEventEmitter::default());
        let service = BrowserService::new(
            BrowserRepository::new(pool),
            Arc::clone(&webview) as Arc<dyn crate::clients::webview::WebviewController>,
            Arc::clone(&emitter) as Arc<dyn super::BrowserEventEmitter>,
        );
        Some((service, repo, webview, emitter))
    }

    #[test]
    fn url_판별_및_비허용_스킴_차단이_동작한다() {
        assert_eq!(
            resolve_navigation_input("glance://settings", "google"),
            Ok("glance://settings".to_string())
        );
        assert_eq!(
            resolve_navigation_input("example.com", "google"),
            Ok("https://example.com/".to_string())
        );
        assert_eq!(
            resolve_navigation_input("글랜스 브라우저", "google"),
            Ok("https://www.google.com/search?q=%EA%B8%80%EB%9E%9C%EC%8A%A4+%EB%B8%8C%EB%9D%BC%EC%9A%B0%EC%A0%80".to_string())
        );

        let invalid = resolve_navigation_input("javascript:alert(1)", "google");
        assert!(invalid.is_err());
        if let Err(err) = invalid {
            assert_eq!(err.code, "BROWSER_TOAST_INVALID_URL");
        }
    }

    #[tokio::test]
    async fn 이분할_최소폭_가드_및_포커스_전환이_동작한다() {
        let Some((service, repo, webview, _)) = create_test_browser().await else {
            panic!("브라우저 테스트 서비스 생성 실패");
        };

        let Ok(tab1) = repo.create_tab("https://one.example.com", "One", true).await else {
            panic!("탭1 생성 실패");
        };
        let Ok(tab2) = repo.create_tab("https://two.example.com", "Two", false).await else {
            panic!("탭2 생성 실패");
        };

        assert!(service.activate_tab(&tab1.id).await.is_ok());
        assert!(service
            .set_viewport_bounds(ViewportBounds {
                x: 0.0,
                y: 0.0,
                width: 1000.0,
                height: 700.0,
            })
            .await
            .is_ok());

        // 극단적 비율(0.1) 요청 시 최소 폭 320px 가드로 클램핑
        let split = service
            .set_split_view(true, Some(tab2.id.clone()), Some(FocusedPane::Right), Some(0.1))
            .await;
        assert!(split.is_ok());
        let Ok(split) = split else { return };
        assert_eq!(split.focused_pane, FocusedPane::Right);
        assert!(split.split_ratio >= 0.32);

        let left_entry = webview.get_entry(&tab1.id);
        let right_entry = webview.get_entry(&tab2.id);
        assert!(left_entry.and_then(|e| e.bounds).is_some_and(|b| b.width >= 320.0));
        assert!(right_entry.and_then(|e| e.bounds).is_some_and(|b| b.width >= 320.0));
    }

    #[tokio::test]
    async fn 미니_프리뷰_생성_닫기_승격_및_가시성_제어가_동작한다() {
        let Some((service, repo, webview, _)) = create_test_browser().await else {
            panic!("브라우저 테스트 서비스 생성 실패");
        };

        let opened = service.open_preview("https://preview.example.com").await;
        assert!(opened.is_ok());
        let Ok((preview_id, _)) = opened else { return };
        assert!(webview.get_entry(&preview_id).is_some_and(|e| e.visible));

        let promoted = service.promote_preview().await;
        assert!(promoted.is_ok());
        assert!(webview.get_entry(&preview_id).is_none());

        let Ok(glance_tab) = repo.create_tab("glance://settings", "설정", false).await else {
            panic!("내부 탭 생성 실패");
        };
        assert!(service.activate_tab(&glance_tab.id).await.is_ok());
        assert!(webview
            .get_entry(&glance_tab.id)
            .map(|e| !e.visible)
            .unwrap_or(true));
    }

    #[tokio::test]
    async fn 구글_번역_프록시_왕복_및_타임아웃_콜백이_동작한다() {
        let Some((service, repo, webview, emitter)) = create_test_browser().await else {
            panic!("브라우저 테스트 서비스 생성 실패");
        };

        let Ok(tab) = repo.create_tab("https://example.org/docs", "Docs", true).await else {
            panic!("탭 생성 실패");
        };
        assert!(service.activate_tab(&tab.id).await.is_ok());

        let translated = service.toggle_translate(&tab.id).await;
        assert!(translated.is_ok());
        let Ok((proxy_url, is_tr)) = translated else { return };
        assert!(is_tr);
        assert!(proxy_url.starts_with("https://translate.google.com/translate"));

        let restored = service.toggle_translate(&tab.id).await;
        assert_eq!(restored, Ok(("https://example.org/docs".to_string(), false)));

        assert!(service.history_action(&tab.id, HistoryAction::Reload).await.is_ok());
        assert_eq!(
            webview.get_entry(&tab.id).and_then(|e| e.last_history_action),
            Some(HistoryAction::Reload)
        );

        service.schedule_navigation_timeout(&tab.id, "https://slow.example.com", 0);
        tokio::time::sleep(tokio::time::Duration::from_millis(30)).await;
        let has_timeout_msg = emitter
            .navigations
            .lock()
            .map(|v| v.iter().any(|n| n.error_message.is_some()))
            .unwrap_or(false);
        assert!(has_timeout_msg);
    }

    #[tokio::test]
    async fn 로드_완료시_타임아웃이_취소되고_크래시_보고시_이벤트가_발행된다() {
        let Some((service, repo, _, emitter)) = create_test_browser().await else {
            panic!("브라우저 테스트 서비스 생성 실패");
        };
        let Ok(tab) = repo.create_tab("https://fast.example.com", "Fast", true).await else {
            panic!("탭 생성 실패");
        };

        service.schedule_navigation_timeout(&tab.id, "https://fast.example.com", 1);
        service.on_navigation_finished(&tab.id, "https://fast.example.com");
        let finished_ok = emitter
            .navigations
            .lock()
            .map(|v| v.iter().any(|n| !n.is_loading && n.error_message.is_none()))
            .unwrap_or(false);
        assert!(finished_ok);

        service.on_webview_crash(&tab.id, "renderer crashed");
        let crash_ok = emitter
            .crashes
            .lock()
            .map(|v| v.iter().any(|c| c.tab_id == tab.id))
            .unwrap_or(false);
        assert!(crash_ok);
    }

    #[tokio::test]
    async fn 육백사십픽셀_미만_이분할_가드_및_가시성_프리뷰닫기_번역거부를_검증한다() {
        let Some((service, repo, webview, emitter)) = create_test_browser().await else {
            panic!("브라우저 테스트 서비스 생성 실패");
        };
        let Ok(tab1) = repo.create_tab("https://a.example.com", "A", true).await else {
            panic!("탭1 생성 실패");
        };
        let Ok(tab2) = repo.create_tab("https://b.example.com", "B", false).await else {
            panic!("탭2 생성 실패");
        };
        let Ok(glance_tab) = repo.create_tab("glance://downloads", "다운로드", false).await else {
            panic!("내부 탭 생성 실패");
        };

        assert!(service.activate_tab(&tab1.id).await.is_ok());

        // 동일 탭 분할 및 미존재 탭 분할 거부
        assert!(service
            .set_split_view(true, Some(tab1.id.clone()), None, None)
            .await
            .is_err());
        assert!(service
            .set_split_view(true, Some("missing-id".to_string()), None, None)
            .await
            .is_err());

        // 정상 2분할 후 640px 미만으로 축소하면 우측 웹뷰 숨김
        assert!(service
            .set_split_view(true, Some(tab2.id.clone()), Some(FocusedPane::Right), Some(0.5))
            .await
            .is_ok());
        assert!(service
            .set_viewport_bounds(ViewportBounds {
                x: 0.0,
                y: 0.0,
                width: 500.0,
                height: 700.0,
            })
            .await
            .is_ok());
        assert!(webview.get_entry(&tab2.id).is_some_and(|e| !e.visible));

        // 640px 이상 복귀 시 우측 웹뷰 재표시
        assert!(service
            .set_viewport_bounds(ViewportBounds {
                x: 0.0,
                y: 0.0,
                width: 1000.0,
                height: 700.0,
            })
            .await
            .is_ok());
        assert!(webview.get_entry(&tab2.id).is_some_and(|e| e.visible));

        // 우클릭 액션 화이트리스트 검증 및 포커스 패널(tab2) 타겟팅
        assert!(service
            .dispatch_context_menu_action(None, "unknown_action", None, None)
            .is_err());
        assert!(service
            .dispatch_context_menu_action(None, "split_view", None, None)
            .is_ok());
        let right_targeted = emitter
            .context_actions
            .lock()
            .map(|v| v.last().is_some_and(|a| a.tab_id == tab2.id))
            .unwrap_or(false);
        assert!(right_targeted);

        // 웹뷰 가시성 전환/복원 및 close_preview 파기 검증
        assert!(service.set_webview_visibility(false).await.is_ok());
        assert!(webview.get_entry(&tab1.id).is_some_and(|e| !e.visible));
        assert!(service.set_webview_visibility(true).await.is_ok());
        assert!(webview.get_entry(&tab1.id).is_some_and(|e| e.visible));

        let Ok((preview_id, _)) = service.open_preview("https://mini.example.com").await else {
            panic!("프리뷰 열기 실패");
        };
        assert_eq!(service.close_preview().await, Ok(true));
        assert!(webview.get_entry(&preview_id).is_none());

        // 비-http(s) 탭 번역 거부 검증
        let err = service.toggle_translate(&glance_tab.id).await;
        assert!(err.is_err());
        if let Err(app_err) = err {
            assert_eq!(app_err.code, "BROWSER_TOAST_INVALID_URL");
        }

        // 표준 크래시 에러 직렬화 확인
        let crash_err = crate::shared::error::AppError::browser_webview_crash("종료됨");
        assert_eq!(crash_err.code, "BROWSER_MODAL_WEBVIEW_CRASH");
    }

    #[tokio::test]
    async fn 타임아웃_취소_비활성탭_가시성_및_동적_광고차단_직렬화를_검증한다() {
        let Some((service, repo, webview, emitter)) = create_test_browser().await else {
            panic!("브라우저 테스트 서비스 생성 실패");
        };
        let Ok(tab1) = repo.create_tab("https://left.example.com", "Left", true).await else {
            panic!("탭1 생성 실패");
        };
        let Ok(tab2) = repo.create_tab("https://right.example.com", "Right", false).await else {
            panic!("탭2 생성 실패");
        };
        let Ok(tab3) = repo.create_tab("https://bg.example.com", "Bg", false).await else {
            panic!("탭3 생성 실패");
        };

        // 1) 타임아웃 실제 취소 및 회수 검증 (on_navigation_finished / HistoryAction::Stop / on_webview_crash 각각)
        service.schedule_navigation_timeout_duration(
            &tab1.id,
            "https://left.example.com",
            std::time::Duration::from_millis(50),
        );
        assert!(service.has_pending_timeout(&tab1.id));
        service.on_navigation_finished(&tab1.id, "https://left.example.com");
        assert!(!service.has_pending_timeout(&tab1.id));

        service.schedule_navigation_timeout_duration(
            &tab1.id,
            "https://left.example.com",
            std::time::Duration::from_millis(50),
        );
        assert!(service.has_pending_timeout(&tab1.id));
        assert!(service.history_action(&tab1.id, HistoryAction::Stop).await.is_ok());
        assert!(!service.has_pending_timeout(&tab1.id));

        service.schedule_navigation_timeout_duration(
            &tab1.id,
            "https://left.example.com",
            std::time::Duration::from_millis(50),
        );
        assert!(service.has_pending_timeout(&tab1.id));
        service.on_webview_crash(&tab1.id, "crashed");
        assert!(!service.has_pending_timeout(&tab1.id));

        tokio::time::sleep(std::time::Duration::from_millis(80)).await;
        let has_err = emitter
            .navigations
            .lock()
            .map(|v| v.iter().any(|n| n.error_message.is_some()))
            .unwrap_or(true);
        assert!(!has_err);

        // 2) 비활성 탭 navigate 시 화면에 노출되지 않아야 함
        assert!(service.activate_tab(&tab1.id).await.is_ok());
        assert!(service.navigate(&tab3.id, "https://bg2.example.com").await.is_ok());
        assert!(webview.get_entry(&tab3.id).is_some_and(|e| !e.visible));

        // 3) glance://* 재탐색 시 숨김 유지 + set_webview_visibility(true) 호출에도 숨김 유지
        assert!(service.navigate(&tab1.id, "glance://settings").await.is_ok());
        assert!(service.set_webview_visibility(true).await.is_ok());
        assert!(webview.get_entry(&tab1.id).is_some_and(|e| !e.visible));

        // 4) 2분할 상태에서 640px 미만 축소 후 set_webview_visibility(true) 호출해도 우측 탭 미노출
        assert!(service.navigate(&tab1.id, "https://left.example.com").await.is_ok());
        assert!(service
            .set_split_view(true, Some(tab2.id.clone()), Some(FocusedPane::Right), Some(0.5))
            .await
            .is_ok());
        assert!(service
            .set_viewport_bounds(ViewportBounds {
                x: 0.0,
                y: 0.0,
                width: 500.0,
                height: 700.0,
            })
            .await
            .is_ok());
        assert!(service.set_webview_visibility(true).await.is_ok());
        assert!(webview.get_entry(&tab2.id).is_some_and(|e| !e.visible));

        // 5) activate_tab(tab2) 시 split_tab_id 충돌 해제
        assert!(service.activate_tab(&tab2.id).await.is_ok());

        // 6) 동적 광고 차단 갱신 및 DTO camelCase 직렬화 검증
        service.update_adblock_config(false, vec![]);
        assert!(!service.should_block_request(
            "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js",
            "news.example.com"
        ));
        service.update_adblock_config(true, vec!["news.example.com".to_string()]);
        assert!(!service.should_block_request(
            "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js",
            "news.example.com"
        ));
        assert!(service.should_block_request(
            "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js",
            "other.example.com"
        ));

        let tab_json = serde_json::to_string(&tab1).unwrap_or_default();
        assert!(tab_json.contains("\"isActive\":"));
        assert!(tab_json.contains("\"lastActiveAt\":"));

        let split_json = serde_json::to_string(&super::SplitStateDto {
            enabled: true,
            active_tab_id: Some("t1".to_string()),
            split_tab_id: Some("t2".to_string()),
            focused_pane: FocusedPane::Right,
            split_ratio: 0.5,
        })
        .unwrap_or_default();
        assert!(split_json.contains("\"activeTabId\":"));
        assert!(split_json.contains("\"splitTabId\":"));
        assert!(split_json.contains("\"focusedPane\":\"right\""));
        assert!(split_json.contains("\"splitRatio\":0.5"));

        let nav_json = serde_json::to_string(&super::NavigationUpdatedEvent {
            tab_id: "t1".to_string(),
            url: "https://example.com".to_string(),
            title: "Example".to_string(),
            is_loading: false,
            can_go_back: true,
            can_go_forward: false,
            is_translated: Some(false),
            error_message: None,
        })
        .unwrap_or_default();
        assert!(nav_json.contains("\"tabId\":"));
        assert!(nav_json.contains("\"isLoading\":"));
        assert!(nav_json.contains("\"canGoBack\":"));
        assert!(nav_json.contains("\"canGoForward\":"));

        let tab_state_json = serde_json::to_string(&super::TabStateChangedEvent {
            tab_id: "t1".to_string(),
            is_active: true,
            is_sleeping: false,
            is_pinned: false,
            is_muted: false,
            is_audible: false,
            focused_pane: Some(FocusedPane::Left),
        })
        .unwrap_or_default();
        assert!(tab_state_json.contains("\"isSleeping\":"));
        assert!(tab_state_json.contains("\"isPinned\":"));
        assert!(tab_state_json.contains("\"isMuted\":"));
        assert!(tab_state_json.contains("\"isAudible\":"));

        let crash_evt_json = serde_json::to_string(&super::WebviewCrashedEvent {
            tab_id: "t1".to_string(),
            reason: "crash".to_string(),
        })
        .unwrap_or_default();
        assert!(crash_evt_json.contains("\"tabId\":"));

        let ctx_evt_json = serde_json::to_string(&super::ContextMenuActionEvent {
            tab_id: "t1".to_string(),
            action: "new_tab".to_string(),
            link_url: Some("https://example.com".to_string()),
            image_url: None,
        })
        .unwrap_or_default();
        assert!(ctx_evt_json.contains("\"linkUrl\":"));

        let invalid_url_json =
            serde_json::to_string(&crate::shared::error::AppError::browser_invalid_url("오류"))
                .unwrap_or_default();
        assert!(invalid_url_json.contains("\"code\":\"BROWSER_TOAST_INVALID_URL\""));
        assert!(invalid_url_json.contains("\"message\":"));

        let crash_err_json =
            serde_json::to_string(&crate::shared::error::AppError::browser_webview_crash("종료"))
                .unwrap_or_default();
        assert!(crash_err_json.contains("\"code\":\"BROWSER_MODAL_WEBVIEW_CRASH\""));
    }

    #[tokio::test]
    async fn 탭그룹_고정음소거_닫은탭복구_세션복원_로컬자동완성_부스트를_검증한다() {
        let Some((service, repo, webview, _)) = create_test_browser().await else {
            panic!("브라우저 테스트 서비스 생성 실패");
        };

        let Ok(group) = service.upsert_tab_group(None, "업무", "#4F46E5", Some(false)).await else {
            panic!("탭 그룹 생성 실패");
        };
        let Ok(tab1) = repo.create_tab("https://docs.example.com", "문서", true).await else {
            panic!("탭1 생성 실패");
        };
        let Ok(tab2) = repo.create_tab("https://mail.example.com", "메일", false).await else {
            panic!("탭2 생성 실패");
        };

        // 그룹 할당, 고정, 음소거
        assert!(service.assign_tab_group(&tab2.id, Some(&group.id)).await.is_ok());
        let Ok(pinned) = service.toggle_pin_tab(&tab2.id).await else {
            panic!("고정 토글 실패");
        };
        assert!(pinned.is_pinned);
        let Ok(muted) = service.toggle_mute_tab(&tab2.id).await else {
            panic!("음소거 토글 실패");
        };
        assert!(muted.is_muted);
        assert!(webview.get_entry(&tab2.id).is_none_or(|e| e.muted));

        // 닫은 탭 복구 시 메타데이터 보존
        assert!(service.close_tab(&tab2.id).await.is_ok());
        let Ok(Some(reopened)) = service.reopen_closed_tab().await else {
            panic!("닫은 탭 복구 실패");
        };
        assert_eq!(reopened.url, "https://mail.example.com");
        assert_eq!(reopened.group_id.as_deref(), Some(group.id.as_str()));
        assert!(reopened.is_pinned);
        assert!(reopened.is_muted);

        // 그룹 삭제 시 소속 탭은 group_id = None 으로 전환
        assert_eq!(service.delete_tab_group(&group.id).await, Ok(true));
        let Ok(Some(after_del)) = repo.get_tab(&reopened.id).await else {
            panic!("탭 조회 실패");
        };
        assert_eq!(after_del.group_id, None);

        // 재시작 시 비활성 탭 절전 복원
        assert!(service.restore_session_on_startup().await.is_ok());
        let Ok((tabs, _, _)) = service.get_tabs().await else {
            panic!("탭 목록 조회 실패");
        };
        assert!(tabs.iter().any(|t| t.id == tab1.id && t.is_sleeping));

        // 로컬 자동완성 및 Boosts
        assert!(service.navigate(&reopened.id, "rust async").await.is_ok());
        let Ok((inline, items)) = service.get_autocomplete("docs.example", Some(5)).await else {
            panic!("자동완성 조회 실패");
        };
        assert!(inline.is_some());
        assert!(!items.is_empty());

        let Ok(boost) = service
            .upsert_boost("example.com", "body { color: #fff; }", "", true)
            .await
        else {
            panic!("Boost 저장 실패");
        };
        assert_eq!(webview.synced_boosts.lock().map(|v| v.len()).unwrap_or(0), 1);
        assert_eq!(service.delete_boost(&boost.id).await, Ok(true));
    }

    #[tokio::test]
    async fn 리더모드_북마크_방문기록_다운로드_커서페이지네이션을_검증한다() {
        let Some((service, repo, webview, emitter)) = create_test_browser().await else {
            panic!("브라우저 테스트 서비스 생성 실패");
        };

        let Ok(tab) = repo.create_tab("https://article.example.com", "기사", true).await else {
            panic!("탭 생성 실패");
        };
        if let Ok(mut html_map) = webview.mock_html_by_tab.lock() {
            html_map.insert(
                tab.id.clone(),
                "<html><head><title>기사 제목</title></head><body><nav>네비</nav><article><p>본문 내용입니다.</p></article></body></html>".to_string(),
            );
        }

        let Ok(reader) = service.get_reader_content(&tab.id).await else {
            panic!("리더 모드 추출 실패");
        };
        assert_eq!(reader.title, "기사 제목");
        assert!(reader.content_html.contains("본문 내용입니다."));
        assert!(!reader.content_html.contains("네비"));

        // 북마크 커서 페이지네이션
        for i in 0..3 {
            let url = format!("https://bm{i}.example.com");
            let res = service.toggle_bookmark(&url, &format!("BM {i}")).await;
            assert!(res.is_ok_and(|(added, _)| added));
        }
        let Ok(page1) = service.list_bookmarks(None, 2).await else {
            panic!("북마크 1페이지 조회 실패");
        };
        assert_eq!(page1.items.len(), 2);
        assert!(page1.has_more);
        let Ok(page2) = service.list_bookmarks(page1.next_cursor.as_deref(), 2).await else {
            panic!("북마크 2페이지 조회 실패");
        };
        assert_eq!(page2.items.len(), 1);
        assert!(!page2.has_more);

        // 페이지 저장 및 이미지 다운로드 + 이력 삭제
        let Ok(dl_page) = service.save_page(&tab.id, None, "page").await else {
            panic!("페이지 저장 실패");
        };
        assert_eq!(dl_page.status, "completed");
        let Ok(dl_img) = service
            .save_page(&tab.id, Some("https://cdn.example.com/pic.png"), "image")
            .await
        else {
            panic!("이미지 저장 실패");
        };
        assert_eq!(dl_img.status, "completed");
        assert!(emitter.download_updates.lock().map(|v| v.len()).unwrap_or(0) >= 2);
        assert_eq!(service.open_download_file(&dl_img.id).await, Ok(true));
        assert_eq!(service.open_download_folder(&dl_img.id).await, Ok(true));
        assert_eq!(service.clear_download_history(Some(&dl_img.id)).await, Ok(true));

        // 찾기, 인쇄, 외부 브라우저, 브라우징 데이터 초기화
        assert_eq!(service.find_in_page(&tab.id, "본문", Some(true)).await, Ok(true));
        assert!(emitter.find_results.lock().map(|v| v.len()).unwrap_or(0) >= 1);
        assert_eq!(service.print_page(&tab.id).await, Ok(true));
        assert_eq!(service.open_external("https://example.com").await, Ok(true));
        assert!(service.open_external("javascript:alert(1)").await.is_err());
        assert_eq!(service.clear_browsing_data(true, true, true).await, Ok(true));
    }

    #[tokio::test]
    async fn 유닛3_예외_및_경계값_시나리오를_전수_검증한다() {
        let Some((service, repo, webview, _)) = create_test_browser().await else {
            panic!("브라우저 테스트 서비스 생성 실패");
        };

        // 1) 빈 닫은 탭 스택 -> Ok(None)
        assert_eq!(service.reopen_closed_tab().await, Ok(None));

        // 2) 비활성 탭 닫기 시 기존 활성 탭 유지 + 삭제된 그룹 탭 복구 시 group_id = None 폴백
        let Ok(group) = service.upsert_tab_group(None, "임시", "#000000", None).await else {
            panic!("그룹 생성 실패");
        };
        let Ok(active) = repo.create_tab("https://active.example.com", "활성", true).await else {
            panic!("활성 탭 생성 실패");
        };
        let Ok(bg) = repo
            .create_tab_with_meta("https://bg.example.com", "배경", Some(&group.id), false, true, false)
            .await
        else {
            panic!("배경 탭 생성 실패");
        };
        assert!(service.activate_tab(&active.id).await.is_ok());
        assert_eq!(service.close_tab(&bg.id).await, Ok(Some(active.id.clone())));
        assert_eq!(service.delete_tab_group(&group.id).await, Ok(true));
        let Ok(Some(restored)) = service.reopen_closed_tab().await else {
            panic!("복구 실패");
        };
        assert_eq!(restored.group_id, None);
        assert!(webview.get_entry(&restored.id).is_some_and(|e| e.muted));

        // 3) 우측 분할 탭 닫기 시 좌측 탭 전체 뷰포트 복원
        assert!(service
            .set_viewport_bounds(ViewportBounds {
                x: 0.0,
                y: 0.0,
                width: 1000.0,
                height: 700.0,
            })
            .await
            .is_ok());
        assert!(service.activate_tab(&active.id).await.is_ok());
        assert!(service
            .set_split_view(true, Some(restored.id.clone()), Some(FocusedPane::Left), Some(0.5))
            .await
            .is_ok());
        assert!(service.close_tab(&restored.id).await.is_ok());
        assert!(webview
            .get_entry(&active.id)
            .and_then(|e| e.bounds)
            .is_some_and(|b| (b.width - 1000.0).abs() < 0.01));

        // 4) 자동완성 빈 문자열 / 0건 경계
        assert_eq!(service.get_autocomplete("   ", Some(5)).await, Ok((None, Vec::new())));
        assert_eq!(service.get_autocomplete("no_match_xyz_999", Some(5)).await, Ok((None, Vec::new())));

        // 5) isEnabled: false Boosts 제외
        assert!(service
            .upsert_boost("disabled.example.com", "body{}", "", false)
            .await
            .is_ok());
        assert_eq!(webview.synced_boosts.lock().map(|v| v.len()).unwrap_or(99), 0);

        // 6) 리더 모드 빈 HTML 폴백 및 glance://* 거부
        let reader_empty = service.get_reader_content(&active.id).await;
        assert!(reader_empty.is_ok_and(|r| r.content_html.contains("표시할 본문 내용이 없습니다.")));
        let Ok(internal_tab) = repo.create_tab("glance://settings", "설정", false).await else {
            panic!("내부 탭 생성 실패");
        };
        assert_eq!(
            service.get_reader_content(&internal_tab.id).await.err().map(|e| e.code),
            Some("BROWSER_TOAST_INVALID_URL".to_string())
        );

        // 7) save_page 비허용 스킴 거부 및 이미 완료된 다운로드 취소 시 Ok(false)
        assert_eq!(
            service.save_page(&internal_tab.id, None, "page").await.err().map(|e| e.code),
            Some("BROWSER_TOAST_INVALID_URL".to_string())
        );
        let Ok(dl) = service.save_page(&active.id, None, "page").await else {
            panic!("저장 실패");
        };
        assert_eq!(service.cancel_download(&dl.id).await, Ok(false));

        // 8) 데이터 초기화 조합별 분리 동작
        assert_eq!(service.clear_browsing_data(true, false, false).await, Ok(true));
        assert_eq!(service.clear_browsing_data(false, true, false).await, Ok(true));
        let calls = webview
            .cleared_browsing_data_calls
            .lock()
            .map(|v| v.clone())
            .unwrap_or_default();
        assert_eq!(calls, vec![(true, false), (false, true)]);
    }

    #[tokio::test]
    async fn 유닛3_세부_경계값_업서트갱신_파일보존_세션동기화_음소거재적용을_검증한다() {
        let temp_dir =
            std::env::temp_dir().join(format!("glance-unit3-edge-{}", uuid::Uuid::new_v4()));
        let _ = std::fs::create_dir_all(&temp_dir);

        let Ok(pool) = init_in_memory_pool().await else {
            panic!("DB 생성 실패");
        };
        let repo = BrowserRepository::new(pool.clone());
        let webview = Arc::new(MockWebviewController::default());
        let emitter = Arc::new(MockBrowserEventEmitter::default());
        let dl_client = Arc::new(crate::clients::download::MockDownloadClient::new(
            temp_dir.clone(),
        ));
        let service = BrowserService::new_with_deps(
            BrowserRepository::new(pool),
            Arc::clone(&webview) as Arc<dyn crate::clients::webview::WebviewController>,
            Arc::clone(&emitter) as Arc<dyn super::BrowserEventEmitter>,
            dl_client,
            Arc::new(crate::domains::context::service::ContextReaderService::new()),
            crate::domains::browser::adblock::AdblockConfigStore::default(),
        );

        // 1) restore_session_on_startup 직후 splitState.activeTabId 복원 + 음소거 절전 탭 activate_tab 재적용
        let Ok(tab_a) = repo
            .create_tab_with_meta("https://a.example.com", "A", None, false, false, true)
            .await
        else {
            panic!("탭 A 생성 실패");
        };
        let Ok(tab_b) = repo
            .create_tab_with_meta("https://b.example.com", "B", None, false, true, false)
            .await
        else {
            panic!("탭 B 생성 실패");
        };
        assert!(service.restore_session_on_startup().await.is_ok());
        let Ok((tabs_after_boot, _, split_after_boot)) = service.get_tabs().await else {
            panic!("부팅 후 탭 조회 실패");
        };
        assert_eq!(split_after_boot.active_tab_id.as_deref(), Some(tab_a.id.as_str()));
        assert!(tabs_after_boot.iter().any(|t| t.id == tab_b.id && t.is_sleeping));

        assert!(service.activate_tab(&tab_b.id).await.is_ok());
        assert!(webview.get_entry(&tab_b.id).is_some_and(|e| e.muted));

        // 2) 동일 domainPattern upsert_boost 재호출 시 UNIQUE 충돌 없이 갱신
        assert!(service
            .upsert_boost("same.example.com", "body{color:red;}", "", true)
            .await
            .is_ok());
        let Ok(updated_boost) = service
            .upsert_boost("same.example.com", "body{color:blue;}", "", true)
            .await
        else {
            panic!("동일 도메인 Boost 갱신 실패");
        };
        assert_eq!(updated_boost.custom_css, "body{color:blue;}");
        assert_eq!(service.list_boosts().await.map(|v| v.len()), Ok(1));

        // 3) 자동완성 빈 문자열 및 limit 0 / 대용량 경계
        assert_eq!(service.get_autocomplete("", Some(0)).await, Ok((None, Vec::new())));
        let Ok((_, items_capped)) = service.get_autocomplete("example.com", Some(0)).await else {
            panic!("limit 0 자동완성 실패");
        };
        assert!(items_capped.len() <= 1);
        let Ok((_, items_large)) = service.get_autocomplete("example.com", Some(500)).await else {
            panic!("대용량 limit 자동완성 실패");
        };
        assert!(items_large.len() <= 20);

        // 4) clear_download_history 시 DB 레코드만 삭제되고 실제 OS 파일은 잔존함 검증
        let real_file = temp_dir.join("keep-me.txt");
        assert!(std::fs::write(&real_file, b"hello").is_ok());
        let Ok(dl_rec) = repo
            .create_download(
                Some(&tab_a.id),
                "https://example.com/keep-me.txt",
                "keep-me.txt",
                &real_file.to_string_lossy(),
            )
            .await
        else {
            panic!("다운로드 레코드 생성 실패");
        };
        assert_eq!(service.clear_download_history(Some(&dl_rec.id)).await, Ok(true));
        assert!(repo.get_download(&dl_rec.id).await.is_ok_and(|o| o.is_none()));
        assert!(real_file.exists());

        // 5) clear_browsing_data(false, false, true) 시 webview 캐시/쿠키 미호출 + DB 방문 기록만 삭제
        assert!(repo.record_history_visit("https://hist.example.com", "Hist").await.is_ok());
        assert_eq!(service.clear_browsing_data(false, false, true).await, Ok(true));
        assert!(webview
            .cleared_browsing_data_calls
            .lock()
            .map(|v| v.is_empty())
            .unwrap_or(false));
        assert!(service
            .list_history(None, None, 10)
            .await
            .is_ok_and(|p| p.items.is_empty()));

        let _ = std::fs::remove_dir_all(&temp_dir);
    }

    #[tokio::test]
    async fn 에이전트_switch_tab_2분할_포커스전환_및_절전탭_재로드를_검증한다() {
        let Ok(pool) = crate::shared::db::init_in_memory_pool().await else {
            panic!("인메모리 DB 생성 실패");
        };
        let repo = BrowserRepository::new(pool.clone());
        let webview = Arc::new(MockWebviewController::default());
        let emitter = Arc::new(MockBrowserEventEmitter::default());
        let service = BrowserService::new(
            BrowserRepository::new(pool),
            Arc::clone(&webview) as Arc<dyn super::WebviewController>,
            Arc::clone(&emitter) as Arc<dyn super::BrowserEventEmitter>,
        );

        let Ok(left_tab) = repo.create_tab("https://left.example.com", "왼쪽", true).await else {
            panic!("왼쪽 탭 생성 실패");
        };
        let Ok(right_tab) = repo.create_tab("https://right.example.com", "오른쪽", false).await else {
            panic!("오른쪽 탭 생성 실패");
        };
        assert!(repo.set_tab_sleeping(&right_tab.id, true).await.is_ok());
        assert!(service.activate_tab(&left_tab.id).await.is_ok());
        assert!(service
            .set_split_view(true, Some(right_tab.id.clone()), Some(FocusedPane::Left), None)
            .await
            .is_ok());

        let Ok(switched) = service.switch_tab_for_agent(&right_tab.id).await else {
            panic!("switch_tab_for_agent 실패");
        };
        assert!(!switched.is_sleeping);
        assert!(emitter
            .tab_states
            .lock()
            .map(|v| v.last().is_some_and(|e| {
                e.tab_id == right_tab.id && e.focused_pane == Some(FocusedPane::Right)
            }))
            .unwrap_or(false));
    }
}
