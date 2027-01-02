use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use tokio::task::JoinHandle;
use url::Url;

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

const MAX_NAV_HISTORY_ENTRIES: usize = 50;

#[derive(Debug, Clone, Default)]
struct NavHistoryState {
    entries: Vec<String>,
    index: usize,
    pending: Option<HistoryAction>,
    pending_history_jump: Option<String>,
    user_gesture_at: Option<std::time::Instant>,
    /// WebView2 네이티브 히스토리와 동기화된 유효 구간 여부(재부팅 복원 및 가상 이동 후에는 `false`).
    native_synced: bool,
    native_can_go_back: Option<bool>,
    native_can_go_forward: Option<bool>,
}

impl NavHistoryState {
    fn with_initial(url: &str) -> Self {
        Self {
            entries: vec![url.to_string()],
            index: 0,
            pending: None,
            pending_history_jump: None,
            user_gesture_at: None,
            native_synced: true,
            native_can_go_back: None,
            native_can_go_forward: None,
        }
    }

    /// DB에 저장된 JSON 스택과 인덱스를 파싱해 재부팅 복원용 상태를 생성한다.
    fn from_persisted(fallback_url: &str, nav_entries_json: &str, nav_index: i64) -> Self {
        let parsed = serde_json::from_str::<Vec<String>>(nav_entries_json)
            .ok()
            .map(|list| {
                list.into_iter()
                    .map(|u| u.trim().to_string())
                    .filter(|u| !u.is_empty())
                    .collect::<Vec<_>>()
            })
            .filter(|list| !list.is_empty());

        let mut entries = parsed.unwrap_or_else(|| vec![fallback_url.to_string()]);
        let raw_idx = if nav_index < 0 { 0 } else { nav_index as usize };
        let index = raw_idx.min(entries.len().saturating_sub(1));
        let mut state = Self {
            entries: std::mem::take(&mut entries),
            index,
            pending: None,
            pending_history_jump: None,
            user_gesture_at: None,
            native_synced: false,
            native_can_go_back: None,
            native_can_go_forward: None,
        };
        state.trim_to_max_entries();
        state
    }

    fn trim_to_max_entries(&mut self) {
        if self.entries.len() > MAX_NAV_HISTORY_ENTRIES {
            let excess = self.entries.len() - MAX_NAV_HISTORY_ENTRIES;
            self.entries.drain(0..excess);
            self.index = self.index.saturating_sub(excess);
        }
        if !self.entries.is_empty() && self.index >= self.entries.len() {
            self.index = self.entries.len() - 1;
        }
    }

    fn to_persisted(&self) -> (String, i64) {
        let json = serde_json::to_string(&self.entries).unwrap_or_else(|_| "[]".to_string());
        (json, self.index as i64)
    }

    fn mark_user_gesture(&mut self) {
        self.user_gesture_at = Some(std::time::Instant::now());
    }

    fn sync_native_history(&mut self, can_go_back: bool, can_go_forward: bool) {
        if !self.native_synced {
            return;
        }
        self.native_can_go_back = Some(can_go_back);
        self.native_can_go_forward = Some(can_go_forward);
    }

    fn can_go_back(&self) -> bool {
        if self.native_synced {
            self.native_can_go_back.unwrap_or(self.index > 0)
        } else {
            self.index > 0
        }
    }

    fn can_go_forward(&self) -> bool {
        if self.native_synced {
            self.native_can_go_forward
                .unwrap_or(self.index + 1 < self.entries.len())
        } else {
            self.index + 1 < self.entries.len()
        }
    }

    fn record_navigation_finished(&mut self, url: &str) {
        // 가상 뒤로/앞으로가기(`navigate`) 도중 유입된 완료 이벤트는 새 방문으로 취급하지 않고 앞으로가기 스택을 보존한다.
        if self.pending_history_jump.take().is_some() {
            self.pending = None;
            if let Some(cur) = self.entries.get_mut(self.index) {
                *cur = url.to_string();
            }
            return;
        }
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
        self.trim_to_max_entries();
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
        self.create_tab_with_opener(url, group_id, activate, None)
            .await
    }

    /// 새 탭을 생성하며 `opener_tab_id`가 있으면 부모 탭 바로 뒤에 배치하고 파생 관계를 기록합니다.
    pub async fn create_tab_with_opener(
        &self,
        url: Option<String>,
        group_id: Option<String>,
        activate: Option<bool>,
        opener_tab_id: Option<&str>,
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
            .create_tab_after_opener(
                &resolved,
                &title,
                group_id.as_deref(),
                false,
                false,
                false,
                opener_tab_id,
            )
            .await?;
        if let Some(opener_id) = opener_tab_id {
            self.record_opener_tab(&created.id, opener_id);
        }
        if !is_internal_glance_url(&created.url) {
            let initial_state = NavHistoryState::with_initial(&created.url);
            let (entries_json, nav_index) = initial_state.to_persisted();
            if let Ok(mut hist) = self.nav_history.lock() {
                hist.insert(created.id.clone(), initial_state);
            }
            let _ = self
                .repo
                .update_tab_nav_history(&created.id, &entries_json, nav_index)
                .await;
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


    pub fn record_opener_tab(&self, tab_id: &str, opener_tab_id: &str) {
        if tab_id != opener_tab_id {
            if let Ok(mut guard) = self.opener_tabs.lock() {
                guard.insert(tab_id.to_string(), opener_tab_id.to_string());
            }
            if let Ok(handle) = tokio::runtime::Handle::try_current() {
                let repo = self.repo.clone();
                let tid = tab_id.to_string();
                let pid = opener_tab_id.to_string();
                handle.spawn(async move {
                    let _ = repo.update_tab_opener(&tid, Some(&pid)).await;
                });
            }
        }
    }

    async fn persist_tab_nav_history(&self, tab_id: &str) {
        let persisted = self
            .nav_history
            .lock()
            .ok()
            .and_then(|g| g.get(tab_id).map(NavHistoryState::to_persisted));
        if let Some((json, idx)) = persisted {
            let _ = self.repo.update_tab_nav_history(tab_id, &json, idx).await;
        }
    }

    /// 가상 뒤로/앞으로가기(`navigate` 기반)를 수행하고 DB·이벤트·스냅샷을 동기화한다.
    async fn perform_virtual_history_jump(
        &self,
        tab_id: &str,
        target_url: &str,
        can_go_back: bool,
        can_go_forward: bool,
    ) -> AppResult<bool> {
        self.repo.update_tab_url(tab_id, target_url).await?;
        self.persist_tab_nav_history(tab_id).await;
        if is_internal_glance_url(target_url) {
            self.webview.set_webview_visible(tab_id, false).await?;
        } else {
            self.webview.navigate_webview(tab_id, target_url).await?;
        }
        let _ = self.sync_active_webview_visibility().await;
        self.emitter.emit_navigation_updated(NavigationUpdatedEvent {
            tab_id: tab_id.to_string(),
            url: target_url.to_string(),
            title: String::new(),
            is_loading: !is_internal_glance_url(target_url),
            can_go_back,
            can_go_forward,
            is_translated: None,
            error_message: None,
        });
        self.broadcast_state_snapshot().await;
        Ok(true)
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
                    let _ = self.repo.update_tab_opener(tab_id, None).await;
                    let opener_alive = self.repo.get_tab(&opener_id).await?.is_some();
                    let _ = self.close_tab(tab_id).await;
                    if opener_alive {
                        let _ = self.activate_tab(&opener_id).await;
                    }
                    return Ok(true);
                }
                return Ok(false);
            }
            let virtual_jump = self
                .nav_history
                .lock()
                .ok()
                .and_then(|mut hist| {
                    let entry = hist.get_mut(tab_id)?;
                    if !entry.native_synced && entry.index > 0 {
                        entry.index -= 1;
                        let target = entry.entries.get(entry.index)?.clone();
                        entry.pending = Some(HistoryAction::Back);
                        entry.pending_history_jump = Some(target.clone());
                        entry.native_can_go_back = None;
                        entry.native_can_go_forward = None;
                        Some((target, entry.can_go_back(), entry.can_go_forward()))
                    } else {
                        entry.pending = Some(HistoryAction::Back);
                        None
                    }
                });
            if let Some((target_url, back, fwd)) = virtual_jump {
                return self
                    .perform_virtual_history_jump(tab_id, &target_url, back, fwd)
                    .await;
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
            let virtual_jump = self
                .nav_history
                .lock()
                .ok()
                .and_then(|mut hist| {
                    let entry = hist.get_mut(tab_id)?;
                    if !entry.native_synced && entry.index + 1 < entry.entries.len() {
                        entry.index += 1;
                        let target = entry.entries.get(entry.index)?.clone();
                        entry.pending = Some(HistoryAction::Forward);
                        entry.pending_history_jump = Some(target.clone());
                        entry.native_can_go_back = None;
                        entry.native_can_go_forward = None;
                        Some((target, entry.can_go_back(), entry.can_go_forward()))
                    } else {
                        entry.pending = Some(HistoryAction::Forward);
                        None
                    }
                });
            if let Some((target_url, back, fwd)) = virtual_jump {
                return self
                    .perform_virtual_history_jump(tab_id, &target_url, back, fwd)
                    .await;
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

mod ai_popup;
mod features;
mod preview;
mod visibility;
mod webview_hooks;

#[allow(unused_imports)]
use preview::compute_preview_bounds;
#[allow(unused_imports)]
use visibility::{clamp_split_ratio, compute_split_bounds, emit_state_snapshot_from_parts_with_nav, snapshot_nav_maps};

#[cfg(test)]
mod tests;
