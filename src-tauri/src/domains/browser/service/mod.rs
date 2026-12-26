use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use tokio::task::JoinHandle;
use url::Url;
use uuid::Uuid;

use crate::clients::download::{DownloadClient, MockDownloadClient};
use crate::clients::webview::{HistoryAction, ViewportBounds, WebviewController, WebviewRuntimeHooks};
use crate::domains::browser::adblock::AdblockConfigStore;
use crate::domains::browser::repository::{BrowserRepository, DownloadDto, TabDto, TabGroupDto};
use crate::domains::context::service::ContextReaderService;
use crate::shared::error::{AppError, AppResult};

const MIN_PANE_WIDTH: f64 = 320.0;
const NAVIGATION_TIMEOUT_SECS: u64 = 15;
/// 추후 화면 분할 재개 전까지 임시 비활성화 플래그 (`false`: 단일 풀사이즈 격리)
pub const SPLIT_FEATURE_ENABLED: bool = false;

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
    #[serde(skip_serializing_if = "Option::is_none")]
    pub origin_x: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub origin_y: Option<f64>,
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

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ThumbnailStatus {
    Idle,
    Capturing,
    Ready,
    Failed,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThumbnailUpdatedEvent {
    pub tab_id: String,
    pub status: ThumbnailStatus,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PreviewSnapshotDto {
    pub preview_id: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserStateSnapshotEvent {
    pub tabs: Vec<TabDto>,
    pub groups: Vec<TabGroupDto>,
    pub active_tab_id: Option<String>,
    pub split_state: SplitStateDto,
    pub reader_tab_id: Option<String>,
    pub preview: Option<PreviewSnapshotDto>,
    pub can_go_back_by_tab: HashMap<String, bool>,
    pub can_go_forward_by_tab: HashMap<String, bool>,
    #[serde(default)]
    pub parent_tab_id_by_tab: HashMap<String, String>,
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
    fn emit_thumbnail_updated(&self, _payload: ThumbnailUpdatedEvent) {}
    fn emit_tab_ready_to_reveal(&self, _tab_id: &str) {}
    fn emit_reader_state_changed(&self, _reader_tab_id: Option<String>) {}
    fn emit_bookmarks_changed(&self) {}
    fn emit_state_snapshot(&self, _payload: BrowserStateSnapshotEvent) {}
    fn emit_ai_popup_changed(&self, _payload: AiPopupChangedEvent) {}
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
    pub bookmarks_changed_count: Mutex<usize>,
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

    fn emit_bookmarks_changed(&self) {
        if let Ok(mut guard) = self.bookmarks_changed_count.lock() {
            *guard += 1;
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

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiPopupSession {
    pub popup_webview_id: String,
    pub url: String,
    pub title: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiPopupChangedEvent {
    pub open: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub popup_webview_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
}

#[derive(Debug, Clone)]
struct PreviewSession {
    preview_id: String,
    url: String,
}

#[derive(Debug, Clone, Default)]
struct NavHistoryState {
    entries: Vec<String>,
    index: usize,
    pending: Option<HistoryAction>,
    user_gesture_at: Option<std::time::Instant>,
    native_can_go_back: Option<bool>,
    native_can_go_forward: Option<bool>,
}

impl NavHistoryState {
    fn with_initial(url: &str) -> Self {
        Self {
            entries: vec![url.to_string()],
            index: 0,
            pending: None,
            user_gesture_at: None,
            native_can_go_back: None,
            native_can_go_forward: None,
        }
    }

    fn mark_user_gesture(&mut self) {
        self.user_gesture_at = Some(std::time::Instant::now());
    }

    fn sync_native_history(&mut self, can_go_back: bool, can_go_forward: bool) {
        self.native_can_go_back = Some(can_go_back);
        self.native_can_go_forward = Some(can_go_forward);
    }

    fn can_go_back(&self) -> bool {
        self.native_can_go_back.unwrap_or(self.index > 0)
    }

    fn can_go_forward(&self) -> bool {
        self.native_can_go_forward
            .unwrap_or(self.index + 1 < self.entries.len())
    }

    fn record_navigation_finished(&mut self, url: &str) {
        if let Some(step) = self.pending.take() {
            match step {
                HistoryAction::Back => {
                    if self.index > 0 {
                        self.index -= 1;
                    }
                    if let Some(cur) = self.entries.get_mut(self.index) {
                        *cur = url.to_string();
                    }
                    return;
                }
                HistoryAction::Forward => {
                    if self.index + 1 < self.entries.len() {
                        self.index += 1;
                    }
                    if let Some(cur) = self.entries.get_mut(self.index) {
                        *cur = url.to_string();
                    }
                    return;
                }
                HistoryAction::Reload | HistoryAction::Stop => return,
            }
        }
        if self.entries.is_empty() {
            self.entries.push(url.to_string());
            self.index = 0;
            return;
        }
        if self.entries.get(self.index).map(String::as_str) == Some(url) {
            return;
        }
        // 사용자 제스처(클릭/Enter/submit/주소창 이동) 없는 리다이렉트(예: ader.naver.com -> smartstore)는
        // 새 히스토리로 쌓지 않고 현재 엔트리(entries[index])를 교체해 파생 탭 뒤로가기 닫힘을 보장한다.
        let is_user_initiated = self
            .user_gesture_at
            .take()
            .is_some_and(|t| t.elapsed() <= std::time::Duration::from_secs(5));
        if !is_user_initiated {
            if let Some(cur) = self.entries.get_mut(self.index) {
                *cur = url.to_string();
            }
            return;
        }
        self.entries.truncate(self.index + 1);
        self.entries.push(url.to_string());
        self.index = self.entries.len().saturating_sub(1);
    }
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
    reader_tab_id: Option<String>,
    modal_overlay_open: bool,
    split_bars_suppressed: bool,
    preview: Option<PreviewSession>,
    ai_popup: Option<AiPopupSession>,
    translated_tabs: std::collections::HashSet<String>,
}

impl BrowserRuntimeState {
    fn effective_webview_visible(&self) -> bool {
        self.reader_tab_id.is_none() && self.preview.is_none() && !self.modal_overlay_open
    }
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
            reader_tab_id: None,
            modal_overlay_open: false,
            split_bars_suppressed: false,
            preview: None,
            ai_popup: None,
            translated_tabs: std::collections::HashSet::new(),
        }
    }
}

pub type TranslateBatchCallback = Arc<dyn Fn(&str, &str, serde_json::Value) + Send + Sync>;
pub type TranslateCancelCallback = Arc<dyn Fn(&str) + Send + Sync>;

pub type HitlResolveCallback =
    Arc<dyn Fn(&str, &str, &str, Option<String>, Option<String>) + Send + Sync>;
pub type HitlAbortCallback = Arc<dyn Fn(&str, &str, &str) + Send + Sync>;
pub type WebviewCrashCallback = Arc<dyn Fn(&str) + Send + Sync>;

pub struct BrowserService {
    repo: BrowserRepository,
    webview: Arc<dyn WebviewController>,
    emitter: Arc<dyn BrowserEventEmitter>,
    download: Arc<dyn DownloadClient>,
    context_reader: Arc<ContextReaderService>,
    adblock_store: AdblockConfigStore,
    state: Arc<Mutex<BrowserRuntimeState>>,
    timeout_tasks: Mutex<HashMap<String, JoinHandle<()>>>,
    closed_tabs: Mutex<Vec<ClosedTabSnapshot>>,
    opener_tabs: Mutex<HashMap<String, String>>,
    nav_history: Mutex<HashMap<String, NavHistoryState>>,
    pending_reveal: Arc<Mutex<Option<(String, u64)>>>,
    reveal_seq: std::sync::atomic::AtomicU64,
    recent_queries: Mutex<Vec<String>>,
    download_cancellations: Mutex<HashMap<String, Arc<AtomicBool>>>,
    thumbnails: Arc<Mutex<HashMap<String, String>>>,
    thumbnail_statuses: Arc<Mutex<HashMap<String, ThumbnailStatus>>>,
    thumbnail_cache_dir: Option<std::path::PathBuf>,
    visibility_seq: std::sync::atomic::AtomicU64,
    hitl_resolve_cb: std::sync::RwLock<Option<HitlResolveCallback>>,
    hitl_abort_cb: std::sync::RwLock<Option<HitlAbortCallback>>,
    crash_hook: std::sync::RwLock<Option<WebviewCrashCallback>>,
    translate_batch_cb: std::sync::RwLock<Option<TranslateBatchCallback>>,
    translate_cancel_cb: std::sync::RwLock<Option<TranslateCancelCallback>>,
}

impl BrowserService {
    /// 현재 메인 뷰포트의 CSS 논리 크기(`ViewportBounds`)를 반환한다.
    pub fn current_viewport_bounds(&self) -> ViewportBounds {
        self.state
            .lock()
            .map(|g| g.viewport_bounds)
            .unwrap_or(ViewportBounds {
                x: 0.0,
                y: 0.0,
                width: 0.0,
                height: 0.0,
            })
    }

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
            state: Arc::new(Mutex::new(BrowserRuntimeState::default())),
            timeout_tasks: Mutex::new(HashMap::new()),
            closed_tabs: Mutex::new(Vec::new()),
            opener_tabs: Mutex::new(HashMap::new()),
            nav_history: Mutex::new(HashMap::new()),
            pending_reveal: Arc::new(Mutex::new(None)),
            reveal_seq: std::sync::atomic::AtomicU64::new(0),
            recent_queries: Mutex::new(Vec::new()),
            download_cancellations: Mutex::new(HashMap::new()),
            thumbnails: Arc::new(Mutex::new(HashMap::new())),
            thumbnail_statuses: Arc::new(Mutex::new(HashMap::new())),
            thumbnail_cache_dir: None,
            visibility_seq: std::sync::atomic::AtomicU64::new(0),
            hitl_resolve_cb: std::sync::RwLock::new(None),
            hitl_abort_cb: std::sync::RwLock::new(None),
            crash_hook: std::sync::RwLock::new(None),
            translate_batch_cb: std::sync::RwLock::new(None),
            translate_cancel_cb: std::sync::RwLock::new(None),
        }
    }

    pub fn set_translate_callbacks(
        &self,
        batch_cb: TranslateBatchCallback,
        cancel_cb: TranslateCancelCallback,
    ) {
        if let Ok(mut guard) = self.translate_batch_cb.write() {
            *guard = Some(batch_cb);
        }
        if let Ok(mut guard) = self.translate_cancel_cb.write() {
            *guard = Some(cancel_cb);
        }
    }

    pub fn is_tab_translated(&self, tab_id: &str) -> bool {
        self.state
            .lock()
            .map(|g| g.translated_tabs.contains(tab_id))
            .unwrap_or(false)
    }

    pub async fn get_tab_by_id(&self, tab_id: &str) -> AppResult<Option<TabDto>> {
        self.repo.get_tab(tab_id).await
    }

    /// `PathGuard`로 검증된 썸네일 디스크 캐시 디렉토리(`app_data_dir/thumbnails`)를 연결한다.
    pub fn with_thumbnail_cache_dir(mut self, dir: std::path::PathBuf) -> Self {
        let _ = std::fs::create_dir_all(&dir);
        self.thumbnail_cache_dir = Some(dir);
        self
    }

    /// 웹뷰 크래시 시 연결된 백그라운드 에이전트 작업을 중단하기 위한 콜백을 등록한다.
    pub fn set_crash_hook(&self, hook: WebviewCrashCallback) {
        if let Ok(mut g) = self.crash_hook.write() {
            *g = Some(hook);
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

    /// 새 탭을 생성하고 필요 시 즉시 활성화합니다.
    pub async fn create_tab(
        &self,
        url: Option<String>,
        group_id: Option<String>,
        activate: Option<bool>,
    ) -> AppResult<TabDto> {
        let resolved = match url.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(raw) => resolve_navigation_input(raw, "google")?,
            None => "about:blank".to_string(),
        };
        let title = if resolved == "about:blank" {
            "새 탭".to_string()
        } else if resolved == "glance://settings" {
            "설정".to_string()
        } else if resolved == "glance://downloads" {
            "다운로드".to_string()
        } else {
            resolved.clone()
        };
        let created = self
            .repo
            .create_tab_with_meta(&resolved, &title, group_id.as_deref(), false, false, false)
            .await?;
        if !is_internal_glance_url(&created.url) {
            if let Ok(mut hist) = self.nav_history.lock() {
                hist.insert(created.id.clone(), NavHistoryState::with_initial(&created.url));
            }
        }
        if activate.unwrap_or(true) {
            let split_replace_pane = if SPLIT_FEATURE_ENABLED {
                self.state.lock().ok().and_then(|g| {
                    if g.split_enabled && g.viewport_bounds.width >= MIN_PANE_WIDTH * 2.0 {
                        Some(g.focused_pane)
                    } else {
                        None
                    }
                })
            } else {
                None
            };
            if let Some(target_pane) = split_replace_pane {
                let (left_id, right_id, left_bounds, right_bounds, global_visible) = {
                    let mut guard = self
                        .state
                        .lock()
                        .map_err(|_| AppError::internal_toast("분할 상태를 갱신할 수 없습니다."))?;
                    match target_pane {
                        FocusedPane::Left => {
                            guard.active_tab_id = Some(created.id.clone());
                        }
                        FocusedPane::Right => {
                            guard.split_tab_id = Some(created.id.clone());
                        }
                    }
                    let (l_bounds, r_bounds) =
                        compute_split_bounds(guard.viewport_bounds, guard.split_ratio);
                    (
                        guard.active_tab_id.clone(),
                        guard.split_tab_id.clone(),
                        l_bounds,
                        r_bounds,
                        guard.webview_visible,
                    )
                };
                if target_pane == FocusedPane::Left {
                    let _ = self.repo.set_active_tab(&created.id).await;
                }
                let mut keep = Vec::new();
                if let Some(ref lid) = left_id {
                    if let Some(ltab) = self.repo.get_tab(lid).await? {
                        if !is_internal_glance_url(&ltab.url) {
                            keep.push(ltab.id.clone());
                            self.webview
                                .ensure_tab_webview(&ltab.id, &ltab.url, left_bounds, global_visible)
                                .await?;
                        }
                    }
                }
                if let Some(ref rid) = right_id {
                    if let Some(rtab) = self.repo.get_tab(rid).await? {
                        if !is_internal_glance_url(&rtab.url) {
                            keep.push(rtab.id.clone());
                            self.webview
                                .ensure_tab_webview(&rtab.id, &rtab.url, right_bounds, global_visible)
                                .await?;
                        }
                    }
                }
                if global_visible {
                    let _ = self.webview.hide_all_webviews_except(&keep).await;
                } else {
                    let _ = self.webview.hide_all_webviews_except(&[]).await;
                }
                let _ = self.refresh_split_bars_position().await;
                self.broadcast_state_snapshot().await;
                Ok(created)
            } else {
                self.activate_tab(&created.id).await
            }
        } else {
            self.emitter.emit_tab_state_changed(TabStateChangedEvent {
                tab_id: created.id.clone(),
                is_active: false,
                is_sleeping: created.is_sleeping,
                is_pinned: created.is_pinned,
                is_muted: created.is_muted,
                is_audible: false,
                focused_pane: None,
            });
            self.broadcast_state_snapshot().await;
            Ok(created)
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
        self.webview.sync_adblock_cosmetic();
    }

    pub fn get_reader_tab_id(&self) -> Option<String> {
        self.state.lock().ok().and_then(|g| g.reader_tab_id.clone())
    }

    pub async fn activate_tab(&self, tab_id: &str) -> AppResult<TabDto> {
        // 다른 탭으로 전환되면 이전 파생 탭의 뒤늦은 show()/커튼 해제를 차단한다.
        let prev_pending = self
            .pending_reveal
            .lock()
            .ok()
            .and_then(|g| g.as_ref().map(|(id, _)| id.clone()));
        if let Some(ref pid) = prev_pending {
            if pid != tab_id {
                self.cancel_deferred_reveal_if_matches(Some(pid));
            }
        }
        let (prev_active, split_tab_id_opt, split_enabled_now) = {
            let guard = self
                .state
                .lock()
                .map_err(|_| AppError::internal_toast("브라우저 상태를 읽을 수 없습니다."))?;
            (
                guard.active_tab_id.clone(),
                guard.split_tab_id.clone(),
                guard.split_enabled,
            )
        };

        if let Some(prev_id) = prev_active.filter(|id| {
            id != tab_id && !(split_enabled_now && split_tab_id_opt.as_deref() == Some(id.as_str()))
        }) {
            let _ = self.webview.clear_captured_region_highlight(&prev_id).await;
            let _ = self.webview.set_webview_visible(&prev_id, false).await;
        }

        let tab = self.repo.set_active_tab(tab_id).await?;
        let is_internal = is_internal_glance_url(&tab.url);

        let mut cleared_reader = false;
        let (bounds, right_opt, right_bounds, global_visible, focused_pane, mut keep_ids) = {
            let mut guard = self
                .state
                .lock()
                .map_err(|_| AppError::internal_toast("브라우저 상태를 갱신할 수 없습니다."))?;
            if guard.reader_tab_id.as_deref() != Some(tab.id.as_str())
                && guard.reader_tab_id.is_some()
            {
                guard.reader_tab_id = None;
                cleared_reader = true;
            }
            if guard.split_tab_id.as_deref() == Some(tab.id.as_str()) {
                guard.split_enabled = false;
                guard.split_tab_id = None;
                guard.focused_pane = FocusedPane::Left;
            }
            if guard.reader_tab_id.as_deref() != Some(tab.id.as_str()) {
                guard.reader_tab_id = None;
            }
            guard.active_tab_id = Some(tab.id.clone());
            guard.webview_visible = guard.effective_webview_visible();
            let is_split =
                guard.split_enabled && guard.viewport_bounds.width >= MIN_PANE_WIDTH * 2.0;
            let (l_bounds, r_bounds) = if is_split {
                compute_split_bounds(guard.viewport_bounds, guard.split_ratio)
            } else {
                (guard.viewport_bounds, guard.viewport_bounds)
            };
            let mut ids = Vec::new();
            if !is_internal {
                ids.push(tab.id.clone());
            }
            let r_opt = if is_split {
                guard.split_tab_id.clone()
            } else {
                None
            };
            if let Some(pid) = &guard.preview {
                ids.push(pid.preview_id.clone());
            }
            (l_bounds, r_opt, r_bounds, guard.webview_visible, guard.focused_pane, ids)
        };

        let should_show = global_visible && !is_internal;
        if !is_internal {
            self.webview
                .ensure_tab_webview(&tab.id, &tab.url, bounds, should_show)
                .await?;
            if tab.is_muted {
                let _ = self.webview.set_muted(&tab.id, true).await;
            }
        }
        if let Some(rid) = right_opt {
            if let Some(rtab) = self.repo.get_tab(&rid).await? {
                if !is_internal_glance_url(&rtab.url) {
                    keep_ids.push(rtab.id.clone());
                    self.webview
                        .ensure_tab_webview(&rtab.id, &rtab.url, right_bounds, global_visible)
                        .await?;
                }
            }
        }
        if global_visible {
            let _ = self.webview.hide_all_webviews_except(&keep_ids).await;
        } else {
            let _ = self.webview.hide_all_webviews_except(&[]).await;
        }
        if cleared_reader {
            self.emitter.emit_reader_state_changed(None);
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
        self.broadcast_state_snapshot().await;

        Ok(tab)
    }

    pub async fn navigate(&self, tab_id: &str, input: &str) -> AppResult<String> {
        self.on_user_gesture(tab_id);
        let _ = self.webview.clear_captured_region_highlight(tab_id).await;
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
            guard.translated_tabs.remove(tab_id);
            if guard.reader_tab_id.as_deref() == Some(tab_id) {
                guard.reader_tab_id = None;
            }
            if guard.active_tab_id.is_none() {
                guard.active_tab_id = Some(tab_id.to_string());
            }
            guard.webview_visible = guard.effective_webview_visible();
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
            let created = self
                .webview
                .ensure_tab_webview(tab_id, &resolved_url, bounds, should_show)
                .await?;
            if !created {
                self.webview.navigate_webview(tab_id, &resolved_url).await?;
            }
            self.schedule_navigation_timeout(tab_id, &resolved_url, NAVIGATION_TIMEOUT_SECS);
        }

        // 내부 페이지(glance://*) <-> 외부 URL 전환 포함 모든 이동 직후 단일 가시성 제어기로 bounds·show/hide 원자 동기화
        let _ = self.sync_active_webview_visibility().await;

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
        self.broadcast_state_snapshot().await;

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

        let is_translated = {
            let mut guard = self
                .state
                .lock()
                .map_err(|_| AppError::internal_toast("번역 상태를 갱신할 수 없습니다."))?;
            if guard.translated_tabs.contains(tab_id) {
                guard.translated_tabs.remove(tab_id);
                false
            } else {
                guard.translated_tabs.insert(tab_id.to_string());
                true
            }
        };

        if !is_translated {
            if let Ok(guard) = self.translate_cancel_cb.read() {
                if let Some(cb) = guard.as_ref() {
                    cb(tab_id);
                }
            }
            let _ = self
                .webview
                .eval_webview_script(tab_id, "window.__GLANCE_TRANSLATE_API__?.disable?.();")
                .await;
        } else {
            let _ = self
                .webview
                .eval_webview_script(tab_id, "window.__GLANCE_TRANSLATE_API__?.enable?.();")
                .await;
        }

        let (can_go_back, can_go_forward) = self
            .nav_history
            .lock()
            .ok()
            .and_then(|g| g.get(tab_id).map(|h| (h.can_go_back(), h.can_go_forward())))
            .unwrap_or((false, false));

        self.emitter.emit_navigation_updated(NavigationUpdatedEvent {
            tab_id: tab_id.to_string(),
            url: tab.url.clone(),
            title: tab.title,
            is_loading: false,
            can_go_back,
            can_go_forward,
            is_translated: Some(is_translated),
            error_message: None,
        });

        Ok((tab.url, is_translated))
    }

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

    /// 활성(또는 지정된) 탭 웹뷰에서 AI 영역 캡처 선택 오버레이를 시작한다.
    pub async fn start_region_capture(&self, tab_id: Option<String>) -> AppResult<bool> {
        let target_id = match tab_id.filter(|s| !s.trim().is_empty()) {
            Some(id) => id,
            None => self
                .state
                .lock()
                .ok()
                .and_then(|g| g.active_tab_id.clone())
                .ok_or_else(|| AppError::validation_failed("활성 탭이 없습니다."))?,
        };
        self.webview.start_region_capture(&target_id).await?;
        Ok(true)
    }

    /// 활성(또는 지정된) 탭 웹뷰에 남아 있는 영역 캡처 잔류 강조 프레임을 해제한다.
    pub async fn clear_captured_region_highlight(&self, tab_id: Option<String>) -> AppResult<bool> {
        let target_id = match tab_id.filter(|s| !s.trim().is_empty()) {
            Some(id) => Some(id),
            None => self.state.lock().ok().and_then(|g| g.active_tab_id.clone()),
        };
        if let Some(id) = target_id {
            self.webview.clear_captured_region_highlight(&id).await?;
        }
        Ok(true)
    }

    /// 백엔드 단일 진실(tabs/groups/activeTab/splitState/readerTabId/preview/history) 스냅샷을 `main`·`dock`에 직접 브로드캐스트한다.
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
            .create_tab(&session.url, &session.url, true)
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
        let tab = self.repo.create_tab(&target_url, &target_title, true).await?;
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

    pub fn record_opener_tab(&self, tab_id: &str, opener_tab_id: &str) {
        if tab_id != opener_tab_id {
            if let Ok(mut guard) = self.opener_tabs.lock() {
                guard.insert(tab_id.to_string(), opener_tab_id.to_string());
            }
        }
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
    fn cancel_deferred_reveal_if_matches(&self, tab_id: Option<&str>) {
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

    pub async fn history_action(&self, tab_id: &str, action: HistoryAction) -> AppResult<bool> {
        if action == HistoryAction::Stop {
            self.cancel_navigation_timeout(tab_id);
            let (can_go_back, can_go_forward) = self
                .nav_history
                .lock()
                .ok()
                .and_then(|g| g.get(tab_id).map(|h| (h.can_go_back(), h.can_go_forward())))
                .unwrap_or((false, false));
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
        }
        if action == HistoryAction::Back {
            let can_go_back = self
                .nav_history
                .lock()
                .ok()
                .and_then(|g| g.get(tab_id).map(NavHistoryState::can_go_back))
                .unwrap_or(false);
            if !can_go_back {
                let opener_opt = self
                    .opener_tabs
                    .lock()
                    .ok()
                    .and_then(|g| g.get(tab_id).cloned());
                if let Some(opener_id) = opener_opt {
                    if let Ok(mut guard) = self.opener_tabs.lock() {
                        guard.remove(tab_id);
                    }
                    let opener_alive = self.repo.get_tab(&opener_id).await?.is_some();
                    let _ = self.close_tab(tab_id).await;
                    if opener_alive {
                        let _ = self.activate_tab(&opener_id).await;
                    }
                    return Ok(true);
                }
                return Ok(false);
            } else if let Ok(mut hist) = self.nav_history.lock() {
                if let Some(entry) = hist.get_mut(tab_id) {
                    entry.pending = Some(HistoryAction::Back);
                }
            }
        } else if action == HistoryAction::Forward {
            let can_go_forward = self
                .nav_history
                .lock()
                .ok()
                .and_then(|g| g.get(tab_id).map(NavHistoryState::can_go_forward))
                .unwrap_or(false);
            if !can_go_forward {
                return Ok(false);
            }
            if let Ok(mut hist) = self.nav_history.lock() {
                if let Some(entry) = hist.get_mut(tab_id) {
                    entry.pending = Some(HistoryAction::Forward);
                }
            }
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

    pub async fn sync_dock_window(&self, width: f64, height: f64, visible: bool) -> AppResult<bool> {
        self.webview.sync_dock_window(width, height, visible).await?;
        Ok(true)
    }

    /// 활성 웹뷰 화면을 캡처해 인메모리 썸네일(`data:image/jpeg;base64,...`)로 캐싱합니다.
    pub async fn capture_and_cache_thumbnail(&self, tab_id: &str) {
        let is_visible_active = self.state.lock().ok().is_some_and(|g| {
            g.webview_visible
                && (g.active_tab_id.as_deref() == Some(tab_id)
                    || g.split_tab_id.as_deref() == Some(tab_id))
        });
        if !is_visible_active {
            return;
        }
        let Ok(Some(tab)) = self.repo.get_tab(tab_id).await else {
            return;
        };
        if is_internal_glance_url(&tab.url) || tab.url == "about:blank" || tab.is_sleeping {
            return;
        }
        let Ok(png) = self.webview.capture_screenshot_png(tab_id, false).await else {
            return;
        };
        if png.is_empty() {
            return;
        }
        if let Ok(jpeg) = crate::shared::image_codec::resize_to_thumbnail_jpeg(&png) {
            if let Some(ref dir) = self.thumbnail_cache_dir {
                persist_thumbnail_to_disk(dir, tab_id, &jpeg);
            }
            use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
            let data_url = format!("data:image/jpeg;base64,{}", BASE64.encode(jpeg));
            if let Ok(mut guard) = self.thumbnails.lock() {
                guard.insert(tab_id.to_string(), data_url);
            }
        }
    }

    /// 열린 탭들의 썸네일 맵(`tabId -> data URL`)을 반환합니다.
    /// 인메모리에 없는 절전 탭은 디스크 캐시(`app_data_dir/thumbnails/<tab_id>.jpg`)에서 즉시 복원합니다.
    pub async fn get_tab_thumbnails(&self) -> AppResult<HashMap<String, String>> {
        let tabs = self.repo.list_tabs().await?;
        let mut result = HashMap::new();
        for tab in tabs {
            let cached = self
                .thumbnails
                .lock()
                .ok()
                .and_then(|guard| guard.get(&tab.id).cloned());
            if let Some(data_url) = cached {
                result.insert(tab.id, data_url);
                continue;
            }
            if let Some(ref dir) = self.thumbnail_cache_dir {
                if let Some(data_url) = load_thumbnail_from_disk(dir, &tab.id) {
                    if let Ok(mut guard) = self.thumbnails.lock() {
                        guard.insert(tab.id.clone(), data_url.clone());
                    }
                    result.insert(tab.id, data_url);
                }
            }
        }
        Ok(result)
    }

    fn delete_thumbnail_disk_entry(&self, tab_id: &str) {
        if let Some(ref dir) = self.thumbnail_cache_dir {
            if let Some(path) = safe_thumbnail_path(dir, tab_id) {
                let _ = std::fs::remove_file(path);
            }
        }
    }

    fn clear_all_thumbnails(&self) {
        if let Ok(mut guard) = self.thumbnails.lock() {
            guard.clear();
        }
        if let Ok(mut st) = self.thumbnail_statuses.lock() {
            st.clear();
        }
        if let Some(ref dir) = self.thumbnail_cache_dir {
            if let Ok(entries) = std::fs::read_dir(dir) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    if path.is_file() {
                        let _ = std::fs::remove_file(path);
                    }
                }
            }
        }
    }

}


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
        let (can_go_back, can_go_forward) = if !is_internal_glance_url(url) && url != "about:blank" {
            if let Ok(mut hist) = self.nav_history.lock() {
                let entry = hist
                    .entry(tab_id.to_string())
                    .or_insert_with(|| NavHistoryState::with_initial(url));
                entry.record_navigation_finished(url);
                (entry.can_go_back(), entry.can_go_forward())
            } else {
                (false, false)
            }
        } else {
            (false, false)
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
                        tab_id: tid_cap,
                        status: ThumbnailStatus::Ready,
                        data_url: Some(data_url),
                    });
                } else {
                    if let Ok(mut st) = statuses.lock() {
                        st.insert(tid_cap.clone(), ThumbnailStatus::Failed);
                    }
                    emitter.emit_thumbnail_updated(ThumbnailUpdatedEvent {
                        tab_id: tid_cap,
                        status: ThumbnailStatus::Failed,
                        data_url: None,
                    });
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

/// 입력 문자열을 `glance://*`, 유효한 `http(s)` URL, 또는 기본 검색엔진 검색 URL로 판별합니다.
/// 사용자 입력 주소를 `about:blank`, `glance://` 내부 URL, `http(s)` URL 또는 기본 검색엔진 URL로 정규화한다.
pub fn resolve_navigation_input(input: &str, default_search_engine: &str) -> AppResult<String> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err(AppError::browser_invalid_url("이동할 주소나 검색어를 입력해 주세요."));
    }

    let lower = trimmed.to_ascii_lowercase();
    if lower == "about:blank" {
        return Ok("about:blank".to_string());
    }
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

/// `glance://` 내부 페이지 또는 `about:blank` 빈 새 탭처럼 셸 UI가 직접 렌더링하는 URL인지 판별한다.
fn is_internal_glance_url(url: &str) -> bool {
    let normalized = url.trim().to_ascii_lowercase();
    normalized.starts_with("glance://") || normalized == "about:blank"
}

fn clamp_split_ratio(ratio: f64, total_width: f64) -> f64 {
    if total_width < MIN_PANE_WIDTH * 2.0 {
        return 0.5;
    }
    let min_ratio = MIN_PANE_WIDTH / total_width;
    let max_ratio = 1.0 - min_ratio;
    ratio.clamp(min_ratio, max_ratio)
}

const SPLIT_DIVIDER_GAP: f64 = 6.0;

fn compute_split_bounds(total: ViewportBounds, ratio: f64) -> (ViewportBounds, ViewportBounds) {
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

fn compute_preview_bounds(total: ViewportBounds) -> ViewportBounds {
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


fn safe_thumbnail_path(dir: &std::path::Path, tab_id: &str) -> Option<std::path::PathBuf> {
    if tab_id.is_empty()
        || !tab_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return None;
    }
    Some(dir.join(format!("{tab_id}.jpg")))
}

fn persist_thumbnail_to_disk(dir: &std::path::Path, tab_id: &str, jpeg: &[u8]) {
    if jpeg.is_empty() {
        return;
    }
    if let Some(path) = safe_thumbnail_path(dir, tab_id) {
        let _ = std::fs::create_dir_all(dir);
        let _ = std::fs::write(path, jpeg);
    }
}

fn load_thumbnail_from_disk(dir: &std::path::Path, tab_id: &str) -> Option<String> {
    let path = safe_thumbnail_path(dir, tab_id)?;
    let bytes = std::fs::read(path).ok()?;
    // 최소 JPEG SOI/EOI 시그니처 검증으로 손상 파일 안전 폴백
    if bytes.len() < 4 || bytes[0] != 0xFF || bytes[1] != 0xD8 {
        return None;
    }
    use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
    Some(format!("data:image/jpeg;base64,{}", BASE64.encode(bytes)))
}

fn snapshot_nav_maps(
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

async fn emit_state_snapshot_from_parts_with_nav(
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

mod features;

#[cfg(test)]
mod tests;
