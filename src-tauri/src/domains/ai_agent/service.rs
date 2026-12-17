use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::{oneshot, watch};
use uuid::Uuid;

use crate::clients::keyring::KeyringClient;
use crate::clients::llm::{
    ChatPromptMessage, LlmClient, ProviderType, StreamChatInput, StreamFinishReason,
};
use crate::clients::webview::{
    DomActionRequest, HitlCursorCoord, HitlPopoverRequest, OverlayMode, WebviewController,
};
use crate::domains::ai_agent::repository::{AiAgentRepository, ChatSessionDto};
use crate::domains::browser::repository::TabDto;
use crate::domains::browser::service::BrowserService;
use crate::domains::context::service::{CollectedTabContext, ContextService};
use crate::domains::security::service::{SecurityService, ToolGateDecision};
use crate::domains::settings::service::{AppSettingsPatch, SettingsService};
use crate::shared::error::{AppError, AppResult};
use crate::shared::logger::{log_error, log_info};

const STATIC_SYSTEM_PREFIX: &str = "당신은 Glance 브라우저의 AI 코파일럿 어시스턴트입니다. 사용자의 현재 화면 맥락을 바탕으로 정확하고 간결하게 한국어로 응답하세요.";
const CHUNK_FLUSH_MS: u64 = 40;
const MAX_NORMAL_STEPS: usize = 10;
const NORMAL_TIMEOUT_SECS: u64 = 90;
const MAX_PLAN_STEPS: usize = 20;
const PLAN_TIMEOUT_SECS: u64 = 180;
const DOM_STABILIZE_MS: u64 = 400;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SwitchedModelInfo {
    pub provider: String,
    pub model: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiStatusChangedEvent {
    pub task_id: String,
    pub session_id: String,
    pub tab_id: String,
    pub overlay_state: String,
    pub webview_state: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub protection_reason: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub switched_model: Option<SwitchedModelInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InterviewOptionDto {
    pub value: String,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InterviewQuestionDto {
    pub id: String,
    pub prompt: String,
    pub options: Vec<InterviewOptionDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiInterviewRequestedEvent {
    pub task_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    pub questions: Vec<InterviewQuestionDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiPlanStepDto {
    pub id: String,
    pub order: u32,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target_tab_id: Option<String>,
    pub included: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiPlanProposedEvent {
    pub task_id: String,
    pub steps: Vec<AiPlanStepDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiPlanStepUpdatedEvent {
    pub task_id: String,
    pub step_id: String,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiStreamChunkEvent {
    pub task_id: String,
    pub session_id: String,
    pub message_id: String,
    pub delta: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InlineErrorDto {
    pub code: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub action_type: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiTaskFinishedEvent {
    pub task_id: String,
    pub session_id: String,
    pub message_id: String,
    pub outcome: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stopped_step_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub inline_error: Option<InlineErrorDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiCursorMovedEvent {
    pub task_id: String,
    pub tab_id: String,
    pub x: i32,
    pub y: i32,
    pub action_type: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target_label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiToolStepEvent {
    pub task_id: String,
    pub step: usize,
    pub max_steps: usize,
    pub tool_name: String,
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HitlApprovalRequestedEvent {
    pub task_id: String,
    pub action_id: String,
    pub tab_id: String,
    pub tool_name: String,
    pub target_tag: String,
    pub target_label: String,
    pub cursor_coord: HitlCursorCoord,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub input_value: Option<String>,
    pub forced_by_security: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub security_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HitlAbortedByUserEvent {
    pub task_id: String,
    pub tab_id: String,
    pub trigger: String,
}

pub trait AiEventEmitter: Send + Sync {
    fn emit_status_changed(&self, payload: AiStatusChangedEvent);
    fn emit_interview_requested(&self, payload: AiInterviewRequestedEvent);
    fn emit_plan_proposed(&self, payload: AiPlanProposedEvent);
    fn emit_plan_step_updated(&self, payload: AiPlanStepUpdatedEvent);
    fn emit_stream_chunk(&self, payload: AiStreamChunkEvent);
    fn emit_task_finished(&self, payload: AiTaskFinishedEvent);
    fn emit_cursor_moved(&self, payload: AiCursorMovedEvent);
    fn emit_tool_step(&self, payload: AiToolStepEvent);
    fn emit_hitl_approval_requested(&self, payload: HitlApprovalRequestedEvent);
    fn emit_hitl_aborted_by_user(&self, payload: HitlAbortedByUserEvent);
}

#[derive(Default)]
pub struct MockAiEventEmitter {
    pub statuses: Mutex<Vec<AiStatusChangedEvent>>,
    pub interviews: Mutex<Vec<AiInterviewRequestedEvent>>,
    pub plans: Mutex<Vec<AiPlanProposedEvent>>,
    pub plan_steps: Mutex<Vec<AiPlanStepUpdatedEvent>>,
    pub stream_chunks: Mutex<Vec<AiStreamChunkEvent>>,
    pub finished: Mutex<Vec<AiTaskFinishedEvent>>,
    pub cursor_moves: Mutex<Vec<AiCursorMovedEvent>>,
    pub tool_steps: Mutex<Vec<AiToolStepEvent>>,
    pub hitl_approvals: Mutex<Vec<HitlApprovalRequestedEvent>>,
    pub hitl_aborts: Mutex<Vec<HitlAbortedByUserEvent>>,
}

impl AiEventEmitter for MockAiEventEmitter {
    fn emit_status_changed(&self, payload: AiStatusChangedEvent) {
        if let Ok(mut g) = self.statuses.lock() {
            g.push(payload);
        }
    }

    fn emit_interview_requested(&self, payload: AiInterviewRequestedEvent) {
        if let Ok(mut g) = self.interviews.lock() {
            g.push(payload);
        }
    }

    fn emit_plan_proposed(&self, payload: AiPlanProposedEvent) {
        if let Ok(mut g) = self.plans.lock() {
            g.push(payload);
        }
    }

    fn emit_plan_step_updated(&self, payload: AiPlanStepUpdatedEvent) {
        if let Ok(mut g) = self.plan_steps.lock() {
            g.push(payload);
        }
    }

    fn emit_stream_chunk(&self, payload: AiStreamChunkEvent) {
        if let Ok(mut g) = self.stream_chunks.lock() {
            g.push(payload);
        }
    }

    fn emit_task_finished(&self, payload: AiTaskFinishedEvent) {
        if let Ok(mut g) = self.finished.lock() {
            g.push(payload);
        }
    }

    fn emit_cursor_moved(&self, payload: AiCursorMovedEvent) {
        if let Ok(mut g) = self.cursor_moves.lock() {
            g.push(payload);
        }
    }

    fn emit_tool_step(&self, payload: AiToolStepEvent) {
        if let Ok(mut g) = self.tool_steps.lock() {
            g.push(payload);
        }
    }

    fn emit_hitl_approval_requested(&self, payload: HitlApprovalRequestedEvent) {
        if let Ok(mut g) = self.hitl_approvals.lock() {
            g.push(payload);
        }
    }

    fn emit_hitl_aborted_by_user(&self, payload: HitlAbortedByUserEvent) {
        if let Ok(mut g) = self.hitl_aborts.lock() {
            g.push(payload);
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct SendMessageInput {
    pub trace_id: Option<String>,
    pub session_id: String,
    pub tab_id: String,
    pub text: String,
    pub quote_text: Option<String>,
    pub region_crop_base64: Option<String>,
    pub mentioned_tab_ids: Option<Vec<String>>,
    pub use_vision: Option<bool>,
    pub skip_interview: Option<bool>,
    pub plan_mode: Option<bool>,
}

#[derive(Debug, Clone)]
pub struct PlanResolution {
    pub action: String,
    pub selected_step_ids: Option<Vec<String>>,
    pub revision_prompt: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlanExecutionOutcome {
    pub completed: bool,
    pub stopped_step_id: Option<String>,
    pub blocker_prompt: Option<String>,
}

/// Unit 5(10종 도구 루프·가짜 커서·인라인 HITL) 진입 접점 트레이트입니다.
#[async_trait]
pub trait ToolLoopExecutor: Send + Sync {
    async fn execute_plan_steps(
        &self,
        task_id: &str,
        steps: &[AiPlanStepDto],
        cancel_rx: watch::Receiver<bool>,
        emitter: Arc<dyn AiEventEmitter>,
    ) -> AppResult<PlanExecutionOutcome>;
}

/// Unit 5 실제 플랜 단계 사전 검증기(실행 중 실시간 상태 전이는 10종 도구 루프와 연동).
#[derive(Default)]
pub struct AgentToolLoopExecutor;

#[async_trait]
impl ToolLoopExecutor for AgentToolLoopExecutor {
    async fn execute_plan_steps(
        &self,
        task_id: &str,
        steps: &[AiPlanStepDto],
        cancel_rx: watch::Receiver<bool>,
        emitter: Arc<dyn AiEventEmitter>,
    ) -> AppResult<PlanExecutionOutcome> {
        let included_count = steps.iter().filter(|s| s.included).count();
        if included_count > MAX_PLAN_STEPS {
            return Err(AppError::ai_inline_max_steps_reached(
                "실행 계획 단계는 최대 20개까지만 실행할 수 있습니다.",
            ));
        }

        for step in steps {
            if !step.included {
                emitter.emit_plan_step_updated(AiPlanStepUpdatedEvent {
                    task_id: task_id.to_string(),
                    step_id: step.id.clone(),
                    status: "skipped".to_string(),
                });
                continue;
            }
            if *cancel_rx.borrow() {
                emitter.emit_plan_step_updated(AiPlanStepUpdatedEvent {
                    task_id: task_id.to_string(),
                    step_id: step.id.clone(),
                    status: "aborted".to_string(),
                });
                return Ok(PlanExecutionOutcome {
                    completed: false,
                    stopped_step_id: Some(step.id.clone()),
                    blocker_prompt: None,
                });
            }
        }
        Ok(PlanExecutionOutcome {
            completed: true,
            stopped_step_id: None,
            blocker_prompt: None,
        })
    }
}

#[derive(Debug, Clone)]
pub struct HitlResolutionInput {
    pub action_id: String,
    pub decision: String,
    pub modified_text: Option<String>,
    pub reject_reason: Option<String>,
}

struct TaskControlRegistry {
    cancel_senders: Mutex<HashMap<String, watch::Sender<bool>>>,
    interview_waiters: Mutex<HashMap<String, oneshot::Sender<HashMap<String, String>>>>,
    plan_waiters: Mutex<HashMap<String, oneshot::Sender<PlanResolution>>>,
    hitl_waiters: Mutex<HashMap<String, (String, oneshot::Sender<HitlResolutionInput>)>>,
    active_tab_by_task: Mutex<HashMap<String, String>>,
}

impl Default for TaskControlRegistry {
    fn default() -> Self {
        Self {
            cancel_senders: Mutex::new(HashMap::new()),
            interview_waiters: Mutex::new(HashMap::new()),
            plan_waiters: Mutex::new(HashMap::new()),
            hitl_waiters: Mutex::new(HashMap::new()),
            active_tab_by_task: Mutex::new(HashMap::new()),
        }
    }
}

pub struct AiAgentService {
    repo: Arc<AiAgentRepository>,
    browser: Arc<BrowserService>,
    settings: Arc<SettingsService>,
    context: Arc<ContextService>,
    security: Arc<SecurityService>,
    keyring: Arc<dyn KeyringClient>,
    llm: Arc<dyn LlmClient>,
    webview: Arc<dyn WebviewController>,
    emitter: Arc<dyn AiEventEmitter>,
    tool_executor: Arc<dyn ToolLoopExecutor>,
    controls: Arc<TaskControlRegistry>,
}

impl AiAgentService {
    #[allow(clippy::too_many_arguments)]
    pub fn new_with_deps(
        repo: Arc<AiAgentRepository>,
        browser: Arc<BrowserService>,
        settings: Arc<SettingsService>,
        context: Arc<ContextService>,
        security: Arc<SecurityService>,
        keyring: Arc<dyn KeyringClient>,
        llm: Arc<dyn LlmClient>,
        webview: Arc<dyn WebviewController>,
        emitter: Arc<dyn AiEventEmitter>,
    ) -> Self {
        Self {
            repo,
            browser,
            settings,
            context,
            security,
            keyring,
            llm,
            webview,
            emitter,
            tool_executor: Arc::new(AgentToolLoopExecutor),
            controls: Arc::new(TaskControlRegistry::default()),
        }
    }

    pub fn with_tool_executor(mut self, executor: Arc<dyn ToolLoopExecutor>) -> Self {
        self.tool_executor = executor;
        self
    }

    pub async fn set_overlay_window(
        &self,
        mode: OverlayMode,
        opacity: Option<f64>,
    ) -> AppResult<bool> {
        if let Some(op) = opacity {
            if !(0.0..=1.0).contains(&op) {
                return Err(AppError::ai_validation_failed(
                    "오버레이 투명도는 0.0에서 1.0 사이여야 합니다.",
                ));
            }
        }
        let clamped = opacity.map(|op| op.clamp(0.10, 0.90));
        self.webview.set_overlay_window(mode, clamped).await?;
        Ok(true)
    }

    pub async fn get_active_session(&self) -> AppResult<(ChatSessionDto, bool, bool)> {
        let session = self.repo.get_or_create_active_session().await?;
        let all_settings = self.settings.get_all().await?;
        let active_provider = all_settings.settings.active_provider;
        let is_configured = match active_provider {
            ProviderType::Ollama => !all_settings.settings.active_model.trim().is_empty(),
            ProviderType::OpenaiCompat | ProviderType::Gemini => {
                let acc = provider_keyring_account(active_provider);
                self.keyring
                    .get_secret(&acc)
                    .await?
                    .is_some_and(|k| !k.trim().is_empty())
            }
        };
        Ok((session, is_configured, all_settings.settings.autonomous_default))
    }

    pub async fn reset_session(&self) -> AppResult<ChatSessionDto> {
        let active_tasks: Vec<String> = self
            .controls
            .cancel_senders
            .lock()
            .map(|m| m.keys().cloned().collect())
            .unwrap_or_default();
        for task_id in active_tasks {
            let _ = self.abort_task(&task_id).await;
        }
        self.repo.create_session("새 대화").await
    }

    pub async fn set_autonomous_mode(&self, enabled: bool) -> AppResult<bool> {
        let updated = self
            .settings
            .update(AppSettingsPatch {
                autonomous_default: Some(enabled),
                ..Default::default()
            })
            .await?;
        Ok(updated.settings.autonomous_default)
    }

    pub async fn grant_sensitive_override(&self, tab_id: &str) -> AppResult<bool> {
        self.security.grant_sensitive_override(tab_id)
    }

    pub async fn submit_interview(
        &self,
        task_id: &str,
        answers: HashMap<String, String>,
    ) -> AppResult<bool> {
        let sender = self
            .controls
            .interview_waiters
            .lock()
            .map_err(|_| AppError::internal_toast("인터뷰 응답을 전달할 수 없습니다."))?
            .remove(task_id);
        if let Some(tx) = sender {
            Ok(tx.send(answers).is_ok())
        } else {
            Ok(false)
        }
    }

    pub async fn resolve_plan(
        &self,
        task_id: &str,
        action: &str,
        selected_step_ids: Option<Vec<String>>,
        revision_prompt: Option<String>,
    ) -> AppResult<bool> {
        if !matches!(action, "execute" | "revise" | "cancel") {
            return Err(AppError::ai_validation_failed(
                "올바르지 않은 실행 계획 결정입니다.",
            ));
        }
        let sender = self
            .controls
            .plan_waiters
            .lock()
            .map_err(|_| AppError::internal_toast("실행 계획 응답을 전달할 수 없습니다."))?
            .remove(task_id);
        if let Some(tx) = sender {
            Ok(tx
                .send(PlanResolution {
                    action: action.to_string(),
                    selected_step_ids,
                    revision_prompt,
                })
                .is_ok())
        } else {
            Ok(false)
        }
    }

    pub async fn resolve_hitl_action(
        &self,
        task_id: &str,
        action_id: &str,
        decision: &str,
        modified_text: Option<String>,
        reject_reason: Option<String>,
    ) -> AppResult<bool> {
        if !matches!(decision, "approve" | "reject") {
            return Err(AppError::ai_validation_failed(
                "올바르지 않은 승인 결정입니다.",
            ));
        }
        let sender = {
            let mut guard = self
                .controls
                .hitl_waiters
                .lock()
                .map_err(|_| AppError::internal_toast("승인 응답을 전달할 수 없습니다."))?;
            match guard.get(task_id) {
                Some((expected_id, _)) if expected_id == action_id => {
                    guard.remove(task_id).map(|(_, tx)| tx)
                }
                _ => None,
            }
        };
        if let Some(tx) = sender {
            Ok(tx
                .send(HitlResolutionInput {
                    action_id: action_id.to_string(),
                    decision: decision.to_string(),
                    modified_text,
                    reject_reason,
                })
                .is_ok())
        } else {
            Ok(false)
        }
    }

    pub async fn notify_hitl_aborted_by_user(&self, tab_id: &str, task_id: &str, trigger: &str) {
        self.emitter.emit_hitl_aborted_by_user(HitlAbortedByUserEvent {
            task_id: task_id.to_string(),
            tab_id: tab_id.to_string(),
            trigger: trigger.to_string(),
        });
        let _ = self.webview.clear_ai_overlays(tab_id).await;
        let _ = self.abort_task(task_id).await;
    }

    pub async fn abort_task(&self, task_id: &str) -> AppResult<bool> {
        let sent = if let Ok(mut guard) = self.controls.cancel_senders.lock() {
            if let Some(tx) = guard.remove(task_id) {
                let _ = tx.send(true);
                true
            } else {
                false
            }
        } else {
            false
        };

        if let Ok(mut iw) = self.controls.interview_waiters.lock() {
            iw.remove(task_id);
        }
        if let Ok(mut pw) = self.controls.plan_waiters.lock() {
            pw.remove(task_id);
        }
        if let Ok(mut hw) = self.controls.hitl_waiters.lock() {
            hw.remove(task_id);
        }
        let tab_to_clear = self
            .controls
            .active_tab_by_task
            .lock()
            .ok()
            .and_then(|mut g| g.remove(task_id));
        if let Some(tab_id) = tab_to_clear {
            let _ = self.webview.clear_ai_overlays(&tab_id).await;
        }
        Ok(sent)
    }

    /// 메시지 전송 요청을 검증·저장하고 비동기 AI 파이프라인을 시작합니다.
    pub async fn send_message(&self, req: SendMessageInput) -> AppResult<(String, String)> {
        if req.text.trim().is_empty() {
            return Err(AppError::ai_validation_failed("질문 내용을 입력해 주세요."));
        }

        // 차단 도메인 사전 검사 (SECURITY_TOAST_BLOCKED_DOMAIN 즉시 반환, 1회 허용 토큰은 파이프라인에서 소비)
        if let Some(tab_meta) = find_tab_meta(&self.browser, &req.tab_id).await? {
            self.security
                .ensure_not_blocked_domain(&tab_meta.url)
                .await?;
        }

        let user_msg = self
            .repo
            .append_message(&req.session_id, "user", req.text.trim(), None, false)
            .await?;

        let task_id = Uuid::new_v4().to_string();
        let (cancel_tx, cancel_rx) = watch::channel(false);
        if let Ok(mut guard) = self.controls.cancel_senders.lock() {
            guard.insert(task_id.clone(), cancel_tx);
        }
        if let Ok(mut guard) = self.controls.active_tab_by_task.lock() {
            guard.insert(task_id.clone(), req.tab_id.clone());
        }

        let ctx = PipelineDeps {
            repo: Arc::clone(&self.repo),
            browser: Arc::clone(&self.browser),
            settings: Arc::clone(&self.settings),
            context: Arc::clone(&self.context),
            security: Arc::clone(&self.security),
            keyring: Arc::clone(&self.keyring),
            llm: Arc::clone(&self.llm),
            webview: Arc::clone(&self.webview),
            emitter: Arc::clone(&self.emitter),
            tool_executor: Arc::clone(&self.tool_executor),
            controls: Arc::clone(&self.controls),
        };
        let task_id_owned = task_id.clone();
        let user_msg_id = user_msg.id.clone();
        tokio::spawn(async move {
            run_task_pipeline(ctx, task_id_owned, user_msg_id, req, cancel_rx).await;
        });

        Ok((task_id, user_msg.id))
    }
}

struct PipelineDeps {
    repo: Arc<AiAgentRepository>,
    browser: Arc<BrowserService>,
    settings: Arc<SettingsService>,
    context: Arc<ContextService>,
    security: Arc<SecurityService>,
    keyring: Arc<dyn KeyringClient>,
    llm: Arc<dyn LlmClient>,
    webview: Arc<dyn WebviewController>,
    emitter: Arc<dyn AiEventEmitter>,
    tool_executor: Arc<dyn ToolLoopExecutor>,
    controls: Arc<TaskControlRegistry>,
}

async fn find_tab_meta(browser: &BrowserService, tab_id: &str) -> AppResult<Option<TabDto>> {
    let (tabs, _, _) = browser.get_tabs().await?;
    Ok(tabs.into_iter().find(|t| t.id == tab_id))
}

async fn run_task_pipeline(
    deps: PipelineDeps,
    task_id: String,
    user_msg_id: String,
    req: SendMessageInput,
    mut cancel_rx: watch::Receiver<bool>,
) {
    let trace_id = req.trace_id.clone().unwrap_or_else(|| task_id.clone());
    log_info(&trace_id, "ai_agent::service", "AI 태스크 파이프라인을 시작합니다.");

    let assistant_msg = match deps
        .repo
        .append_message(&req.session_id, "assistant", "", None, false)
        .await
    {
        Ok(msg) => msg,
        Err(err) => {
            cleanup_task_controls(&deps.controls, &task_id);
            emit_error_finish(&deps.emitter, &task_id, &req.session_id, "", None, err);
            return;
        }
    };

    // 1) 컨텍스트 수집 및 1~2단계 보안 게이트
    emit_status(
        &deps.emitter,
        &task_id,
        &req.session_id,
        &req.tab_id,
        "Collecting",
        "Idle",
        None,
        None,
    );

    let mut collected_contexts: Vec<CollectedTabContext> = Vec::new();
    let all_tabs = deps
        .browser
        .get_tabs()
        .await
        .map(|(t, _, _)| t)
        .unwrap_or_default();

    if let Some(main_tab) = all_tabs.iter().find(|t| t.id == req.tab_id) {
        // 1단계 0바이트 선검사: URL/도메인만으로 차단/민감 판별 시 웹뷰 수집을 호출하지 않음
        match deps
            .security
            .peek_url_collection_gate(&main_tab.id, &main_tab.url)
            .await
        {
            Ok(Some(reason)) => {
                let _ = deps
                    .repo
                    .update_message_result(&assistant_msg.id, "", true)
                    .await;
                emit_status(
                    &deps.emitter,
                    &task_id,
                    &req.session_id,
                    &req.tab_id,
                    "Protected",
                    "Idle",
                    Some(reason),
                    None,
                );
                cleanup_task_controls(&deps.controls, &task_id);
                deps.emitter.emit_task_finished(AiTaskFinishedEvent {
                    task_id,
                    session_id: req.session_id,
                    message_id: assistant_msg.id,
                    outcome: "aborted".to_string(),
                    stopped_step_id: None,
                    inline_error: None,
                });
                return;
            }
            Err(blocked_err) => {
                let _ = deps
                    .repo
                    .update_message_result(&assistant_msg.id, "", true)
                    .await;
                emit_status(
                    &deps.emitter,
                    &task_id,
                    &req.session_id,
                    &req.tab_id,
                    "ErrorOrAborted",
                    "Idle",
                    None,
                    None,
                );
                cleanup_task_controls(&deps.controls, &task_id);
                emit_error_finish(
                    &deps.emitter,
                    &task_id,
                    &req.session_id,
                    &assistant_msg.id,
                    None,
                    blocked_err,
                );
                return;
            }
            Ok(None) => {}
        }

        let collected = deps
            .context
            .collect_tab_context(
                &main_tab.id,
                &main_tab.url,
                &main_tab.title,
                main_tab.is_sleeping,
            )
            .await;

        match deps
            .security
            .check_collection_gate(&main_tab.id, &main_tab.url, collected.has_sensitive_input)
            .await
        {
            Ok(Some(reason)) => {
                // 1단계 Auto-Pause 발동 -> 수집 결과 폐기 및 중단
                let _ = deps
                    .repo
                    .update_message_result(&assistant_msg.id, "", true)
                    .await;
                emit_status(
                    &deps.emitter,
                    &task_id,
                    &req.session_id,
                    &req.tab_id,
                    "Protected",
                    "Idle",
                    Some(reason),
                    None,
                );
                cleanup_task_controls(&deps.controls, &task_id);
                deps.emitter.emit_task_finished(AiTaskFinishedEvent {
                    task_id,
                    session_id: req.session_id,
                    message_id: assistant_msg.id,
                    outcome: "aborted".to_string(),
                    stopped_step_id: None,
                    inline_error: None,
                });
                return;
            }
            Err(blocked_err) => {
                let _ = deps
                    .repo
                    .update_message_result(&assistant_msg.id, "", true)
                    .await;
                emit_status(
                    &deps.emitter,
                    &task_id,
                    &req.session_id,
                    &req.tab_id,
                    "ErrorOrAborted",
                    "Idle",
                    None,
                    None,
                );
                cleanup_task_controls(&deps.controls, &task_id);
                emit_error_finish(
                    &deps.emitter,
                    &task_id,
                    &req.session_id,
                    &assistant_msg.id,
                    None,
                    blocked_err,
                );
                return;
            }
            Ok(None) => {
                collected_contexts.push(collected);
            }
        }
    }

    // @탭 멘션 수집 (절전 탭은 웹뷰를 깨우지 않고 URL·제목만 전달, 차단/민감 검사 동일 적용)
    if let Some(ref extra_ids) = req.mentioned_tab_ids {
        for extra_id in extra_ids {
            if extra_id == &req.tab_id {
                continue;
            }
            if let Some(tab_meta) = all_tabs.iter().find(|t| &t.id == extra_id) {
                match deps
                    .security
                    .peek_url_collection_gate(&tab_meta.id, &tab_meta.url)
                    .await
                {
                    Ok(Some(_)) => continue,
                    Err(blocked_err) => {
                        let _ = deps
                            .repo
                            .update_message_result(&assistant_msg.id, "", true)
                            .await;
                        emit_status(
                            &deps.emitter,
                            &task_id,
                            &req.session_id,
                            &req.tab_id,
                            "ErrorOrAborted",
                            "Idle",
                            None,
                            None,
                        );
                        cleanup_task_controls(&deps.controls, &task_id);
                        emit_error_finish(
                            &deps.emitter,
                            &task_id,
                            &req.session_id,
                            &assistant_msg.id,
                            None,
                            blocked_err,
                        );
                        return;
                    }
                    Ok(None) => {}
                }

                let extra_ctx = deps
                    .context
                    .collect_tab_context(
                        &tab_meta.id,
                        &tab_meta.url,
                        &tab_meta.title,
                        tab_meta.is_sleeping,
                    )
                    .await;
                match deps
                    .security
                    .check_collection_gate(
                        &tab_meta.id,
                        &tab_meta.url,
                        extra_ctx.has_sensitive_input,
                    )
                    .await
                {
                    Ok(None) => collected_contexts.push(extra_ctx),
                    Ok(Some(_)) => continue,
                    Err(blocked_err) => {
                        let _ = deps
                            .repo
                            .update_message_result(&assistant_msg.id, "", true)
                            .await;
                        emit_status(
                            &deps.emitter,
                            &task_id,
                            &req.session_id,
                            &req.tab_id,
                            "ErrorOrAborted",
                            "Idle",
                            None,
                            None,
                        );
                        cleanup_task_controls(&deps.controls, &task_id);
                        emit_error_finish(
                            &deps.emitter,
                            &task_id,
                            &req.session_id,
                            &assistant_msg.id,
                            None,
                            blocked_err,
                        );
                        return;
                    }
                }
            }
        }
    }

    // 2) 선택적 인라인 인터뷰
    let mut interview_summary = String::new();
    if !req.skip_interview.unwrap_or(false) && is_ambiguous_request(&req.text) {
        emit_status(
            &deps.emitter,
            &task_id,
            &req.session_id,
            &req.tab_id,
            "Interviewing",
            "Idle",
            None,
            None,
        );

        let (tx, rx) = oneshot::channel();
        if let Ok(mut guard) = deps.controls.interview_waiters.lock() {
            guard.insert(task_id.clone(), tx);
        }
        deps.emitter.emit_interview_requested(AiInterviewRequestedEvent {
            task_id: task_id.clone(),
            reason: Some("clarification".to_string()),
            questions: vec![
                InterviewQuestionDto {
                    id: "scope".to_string(),
                    prompt: "원하시는 처리 범위를 선택해 주세요.".to_string(),
                    options: vec![
                        InterviewOptionDto {
                            value: "summary".to_string(),
                            label: "핵심만 간단히".to_string(),
                        },
                        InterviewOptionDto {
                            value: "detailed".to_string(),
                            label: "상세하게 비교 정리".to_string(),
                        },
                    ],
                },
                InterviewQuestionDto {
                    id: "format".to_string(),
                    prompt: "선호하시는 출력 형식을 선택해 주세요.".to_string(),
                    options: vec![
                        InterviewOptionDto {
                            value: "bullets".to_string(),
                            label: "핵심 목록형".to_string(),
                        },
                        InterviewOptionDto {
                            value: "table".to_string(),
                            label: "비교 표 형식".to_string(),
                        },
                    ],
                },
            ],
        });

        let answers = tokio::select! {
            _ = wait_cancel(&mut cancel_rx) => {
                cleanup_task_controls(&deps.controls, &task_id);
                let _ = deps.repo.update_message_result(&assistant_msg.id, "", true).await;
                deps.emitter.emit_task_finished(AiTaskFinishedEvent {
                    task_id,
                    session_id: req.session_id,
                    message_id: assistant_msg.id,
                    outcome: "aborted".to_string(),
                    stopped_step_id: None,
                    inline_error: None,
                });
                return;
            }
            res = rx => match res {
                Ok(ans) => ans,
                Err(_) => {
                    cleanup_task_controls(&deps.controls, &task_id);
                    let _ = deps.repo.update_message_result(&assistant_msg.id, "", true).await;
                    deps.emitter.emit_task_finished(AiTaskFinishedEvent {
                        task_id,
                        session_id: req.session_id,
                        message_id: assistant_msg.id,
                        outcome: "aborted".to_string(),
                        stopped_step_id: None,
                        inline_error: None,
                    });
                    return;
                }
            }
        };

        if !answers.is_empty() {
            interview_summary = format!("\n[사용자 선택 조건]: {:?}", answers);
        }
    }

    // 3) 에이전트 플랜 모드 (@plan, planMode: true, 또는 AI 자동 판단)
    let mut stopped_step_id: Option<String> = None;
    let mut active_plan_steps: Vec<AiPlanStepDto> = Vec::new();
    let mut plan_step_idx: usize = 0;
    let is_plan = req.plan_mode.unwrap_or(false)
        || req.text.to_ascii_lowercase().contains("@plan")
        || should_auto_plan(&req.text);
    if is_plan {
        let mut steps = vec![
            AiPlanStepDto {
                id: "step-1".to_string(),
                order: 1,
                title: "현재 화면 맥락 분석".to_string(),
                description: None,
                target_tab_id: Some(req.tab_id.clone()),
                included: true,
            },
            AiPlanStepDto {
                id: "step-2".to_string(),
                order: 2,
                title: "요청 작업 단계 실행 및 결과 정리".to_string(),
                description: None,
                target_tab_id: Some(req.tab_id.clone()),
                included: true,
            },
        ];

        loop {
            emit_status(
                &deps.emitter,
                &task_id,
                &req.session_id,
                &req.tab_id,
                "Planning",
                "Idle",
                None,
                None,
            );
            let (tx, rx) = oneshot::channel();
            if let Ok(mut guard) = deps.controls.plan_waiters.lock() {
                guard.insert(task_id.clone(), tx);
            }
            deps.emitter.emit_plan_proposed(AiPlanProposedEvent {
                task_id: task_id.clone(),
                steps: steps.clone(),
            });

            let resolution = tokio::select! {
                _ = wait_cancel(&mut cancel_rx) => {
                    cleanup_task_controls(&deps.controls, &task_id);
                    let _ = deps.repo.update_message_result(&assistant_msg.id, "", true).await;
                    deps.emitter.emit_task_finished(AiTaskFinishedEvent {
                        task_id,
                        session_id: req.session_id,
                        message_id: assistant_msg.id,
                        outcome: "aborted".to_string(),
                        stopped_step_id: None,
                        inline_error: None,
                    });
                    return;
                }
                res = rx => match res {
                    Ok(r) => r,
                    Err(_) => {
                        cleanup_task_controls(&deps.controls, &task_id);
                        let _ = deps.repo.update_message_result(&assistant_msg.id, "", true).await;
                        deps.emitter.emit_task_finished(AiTaskFinishedEvent {
                            task_id,
                            session_id: req.session_id,
                            message_id: assistant_msg.id,
                            outcome: "aborted".to_string(),
                            stopped_step_id: None,
                            inline_error: None,
                        });
                        return;
                    }
                }
            };

            match resolution.action.as_str() {
                "cancel" => {
                    cleanup_task_controls(&deps.controls, &task_id);
                    let _ = deps.repo.update_message_result(&assistant_msg.id, "", true).await;
                    deps.emitter.emit_task_finished(AiTaskFinishedEvent {
                        task_id,
                        session_id: req.session_id,
                        message_id: assistant_msg.id,
                        outcome: "aborted".to_string(),
                        stopped_step_id: None,
                        inline_error: None,
                    });
                    return;
                }
                "revise" => {
                    if steps.len() < MAX_PLAN_STEPS {
                        if let Some(ref rev) = resolution.revision_prompt {
                            steps.push(AiPlanStepDto {
                                id: format!("step-{}", steps.len() + 1),
                                order: (steps.len() + 1) as u32,
                                title: rev.trim().to_string(),
                                description: None,
                                target_tab_id: Some(req.tab_id.clone()),
                                included: true,
                            });
                        }
                    }
                    continue;
                }
                _ => {
                    if let Some(ref selected) = resolution.selected_step_ids {
                        for step in &mut steps {
                            step.included = selected.iter().any(|id| id == &step.id);
                        }
                    }
                    if steps.iter().filter(|s| s.included).count() > MAX_PLAN_STEPS {
                        let _ = deps
                            .repo
                            .update_message_result(&assistant_msg.id, "", true)
                            .await;
                        emit_status(
                            &deps.emitter,
                            &task_id,
                            &req.session_id,
                            &req.tab_id,
                            "ErrorOrAborted",
                            "Idle",
                            None,
                            None,
                        );
                        cleanup_task_controls(&deps.controls, &task_id);
                        emit_error_finish(
                            &deps.emitter,
                            &task_id,
                            &req.session_id,
                            &assistant_msg.id,
                            None,
                            AppError::ai_inline_max_steps_reached(
                                "실행 계획 단계는 최대 20개까지만 실행할 수 있습니다.",
                            ),
                        );
                        return;
                    }
                    break;
                }
            }
        }

        emit_status(
            &deps.emitter,
            &task_id,
            &req.session_id,
            &req.tab_id,
            "StatusBar",
            "Acting",
            None,
            None,
        );

        let plan_exec_res = tokio::time::timeout(
            Duration::from_secs(PLAN_TIMEOUT_SECS),
            deps.tool_executor.execute_plan_steps(
                &task_id,
                &steps,
                cancel_rx.clone(),
                Arc::clone(&deps.emitter),
            ),
        )
        .await;

        match plan_exec_res {
            Err(_) => {
                let _ = deps
                    .repo
                    .update_message_result(&assistant_msg.id, "", true)
                    .await;
                emit_status(
                    &deps.emitter,
                    &task_id,
                    &req.session_id,
                    &req.tab_id,
                    "ErrorOrAborted",
                    "Idle",
                    None,
                    None,
                );
                cleanup_task_controls(&deps.controls, &task_id);
                emit_error_finish(
                    &deps.emitter,
                    &task_id,
                    &req.session_id,
                    &assistant_msg.id,
                    None,
                    AppError::ai_inline_timeout(),
                );
                return;
            }
            Ok(Ok(mut outcome)) if !outcome.completed => {
                if let Some(blocker_prompt) = outcome.blocker_prompt.take() {
                    emit_status(
                        &deps.emitter,
                        &task_id,
                        &req.session_id,
                        &req.tab_id,
                        "Interviewing",
                        "HITL",
                        None,
                        None,
                    );
                    let (btx, brx) = oneshot::channel();
                    if let Ok(mut guard) = deps.controls.interview_waiters.lock() {
                        guard.insert(task_id.clone(), btx);
                    }
                    deps.emitter.emit_interview_requested(AiInterviewRequestedEvent {
                        task_id: task_id.clone(),
                        reason: Some("unexpected_blocker".to_string()),
                        questions: vec![
                            InterviewQuestionDto {
                                id: "recovery".to_string(),
                                prompt: blocker_prompt,
                                options: vec![
                                    InterviewOptionDto {
                                        value: "continue".to_string(),
                                        label: "대안 경로로 계속 진행".to_string(),
                                    },
                                    InterviewOptionDto {
                                        value: "abort".to_string(),
                                        label: "작업 중단".to_string(),
                                    },
                                ],
                            },
                            InterviewQuestionDto {
                                id: "note".to_string(),
                                prompt: "진행 방식을 선택해 주세요.".to_string(),
                                options: vec![
                                    InterviewOptionDto {
                                        value: "auto".to_string(),
                                        label: "자동 재시도".to_string(),
                                    },
                                    InterviewOptionDto {
                                        value: "manual".to_string(),
                                        label: "현재 상태로 요약".to_string(),
                                    },
                                ],
                            },
                        ],
                    });
                    let blocker_ans = tokio::select! {
                        _ = wait_cancel(&mut cancel_rx) => None,
                        res = brx => res.ok(),
                    };
                    if let Some(ans) = blocker_ans {
                        if ans.get("recovery").map(String::as_str) != Some("abort") {
                            stopped_step_id = outcome.stopped_step_id;
                        } else {
                            let _ = deps
                                .repo
                                .update_message_result(&assistant_msg.id, "", true)
                                .await;
                            emit_status(
                                &deps.emitter,
                                &task_id,
                                &req.session_id,
                                &req.tab_id,
                                "ErrorOrAborted",
                                "Idle",
                                None,
                                None,
                            );
                            cleanup_task_controls(&deps.controls, &task_id);
                            deps.emitter.emit_task_finished(AiTaskFinishedEvent {
                                task_id,
                                session_id: req.session_id,
                                message_id: assistant_msg.id,
                                outcome: "aborted".to_string(),
                                stopped_step_id: outcome.stopped_step_id,
                                inline_error: None,
                            });
                            return;
                        }
                    } else {
                        let _ = deps
                            .repo
                            .update_message_result(&assistant_msg.id, "", true)
                            .await;
                        emit_status(
                            &deps.emitter,
                            &task_id,
                            &req.session_id,
                            &req.tab_id,
                            "ErrorOrAborted",
                            "Idle",
                            None,
                            None,
                        );
                        cleanup_task_controls(&deps.controls, &task_id);
                        deps.emitter.emit_task_finished(AiTaskFinishedEvent {
                            task_id,
                            session_id: req.session_id,
                            message_id: assistant_msg.id,
                            outcome: "aborted".to_string(),
                            stopped_step_id: outcome.stopped_step_id,
                            inline_error: None,
                        });
                        return;
                    }
                } else {
                    let _ = deps
                        .repo
                        .update_message_result(&assistant_msg.id, "", true)
                        .await;
                    emit_status(
                        &deps.emitter,
                        &task_id,
                        &req.session_id,
                        &req.tab_id,
                        "ErrorOrAborted",
                        "Idle",
                        None,
                        None,
                    );
                    cleanup_task_controls(&deps.controls, &task_id);
                    deps.emitter.emit_task_finished(AiTaskFinishedEvent {
                        task_id,
                        session_id: req.session_id,
                        message_id: assistant_msg.id,
                        outcome: "aborted".to_string(),
                        stopped_step_id: outcome.stopped_step_id,
                        inline_error: None,
                    });
                    return;
                }
            }
            Ok(Ok(outcome)) => {
                stopped_step_id = outcome.stopped_step_id;
                active_plan_steps = steps.iter().filter(|s| s.included).cloned().collect();
                if let Some(first_step) = active_plan_steps.first() {
                    deps.emitter.emit_plan_step_updated(AiPlanStepUpdatedEvent {
                        task_id: task_id.clone(),
                        step_id: first_step.id.clone(),
                        status: "running".to_string(),
                    });
                }
            }
            Ok(Err(err)) => {
                let _ = deps
                    .repo
                    .update_message_result(&assistant_msg.id, "", true)
                    .await;
                emit_status(
                    &deps.emitter,
                    &task_id,
                    &req.session_id,
                    &req.tab_id,
                    "ErrorOrAborted",
                    "Idle",
                    None,
                    None,
                );
                cleanup_task_controls(&deps.controls, &task_id);
                emit_error_finish(
                    &deps.emitter,
                    &task_id,
                    &req.session_id,
                    &assistant_msg.id,
                    None,
                    err,
                );
                return;
            }
        }
    }

    // 4) 일회성 비전 라우팅 판단 및 모델/키 해석 (SettingsService 단방향 조회)
    let all_settings = match deps.settings.get_all().await {
        Ok(r) => r,
        Err(err) => {
            emit_status(
                &deps.emitter,
                &task_id,
                &req.session_id,
                &req.tab_id,
                "ErrorOrAborted",
                "Idle",
                None,
                None,
            );
            cleanup_task_controls(&deps.controls, &task_id);
            emit_error_finish(
                &deps.emitter,
                &task_id,
                &req.session_id,
                &assistant_msg.id,
                stopped_step_id,
                err,
            );
            return;
        }
    };

    let gemini_key = deps
        .keyring
        .get_secret(&provider_keyring_account(ProviderType::Gemini))
        .await
        .ok()
        .flatten()
        .filter(|k| !k.trim().is_empty());

    let vision_reason = detect_vision_reason(
        &req,
        collected_contexts.first().is_some_and(|c| c.is_visual_limit),
    );

    let mut active_provider = all_settings.settings.active_provider;
    let mut active_model = all_settings.settings.active_model.clone();
    let mut switched_info: Option<SwitchedModelInfo> = None;
    let mut vision_jpeg_b64 = req.region_crop_base64.clone();

    if let Some(reason) = vision_reason {
        if all_settings.settings.auto_switch_vision {
            if let Some(ref g_key) = gemini_key {
                let _ = g_key;
                let gemini_model = all_settings
                    .providers
                    .iter()
                    .find(|p| p.provider_type == ProviderType::Gemini)
                    .map(|p| p.model.clone())
                    .filter(|m| !m.trim().is_empty())
                    .unwrap_or_else(|| "gemini-3.8-flash".to_string());
                active_provider = ProviderType::Gemini;
                active_model = gemini_model.clone();
                switched_info = Some(SwitchedModelInfo {
                    provider: "gemini".to_string(),
                    model: gemini_model,
                    reason: reason.to_string(),
                });

                if vision_jpeg_b64.is_none() {
                    if let Ok(bytes) = deps.context.capture_vision_jpeg(&req.tab_id).await {
                        if !bytes.is_empty() {
                            use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
                            vision_jpeg_b64 = Some(BASE64.encode(bytes));
                        }
                    }
                }
            }
        }
    }

    let api_key = deps
        .keyring
        .get_secret(&provider_keyring_account(active_provider))
        .await
        .ok()
        .flatten();
    let base_url = all_settings
        .providers
        .iter()
        .find(|p| p.provider_type == active_provider)
        .and_then(|p| p.base_url.clone());

    // 5) 프롬프트 조립 + 기존 세션 이력 포함 + 30~50ms 청크 버퍼링 + 첫 토큰 시 StreamingOverlay 전이
    let prior_messages = deps
        .repo
        .list_messages(&req.session_id)
        .await
        .unwrap_or_default();

    let mut compressed = false;
    let mut tool_step_count: usize = 0;
    let max_tool_steps = if is_plan { MAX_PLAN_STEPS } else { MAX_NORMAL_STEPS };
    let max_loop_secs = if is_plan { PLAN_TIMEOUT_SECS } else { NORMAL_TIMEOUT_SECS };
    let max_loop_duration = Duration::from_secs(max_loop_secs);
    let mut active_elapsed = Duration::ZERO;
    let mut current_tab_id = req.tab_id.clone();
    let mut allowed_tabs: Vec<String> = vec![req.tab_id.clone()];
    if let Some(ref mentioned) = req.mentioned_tab_ids {
        for id in mentioned {
            if !allowed_tabs.contains(id) {
                allowed_tabs.push(id.clone());
            }
        }
    }
    let can_vision_fallback = all_settings.settings.auto_switch_vision && gemini_key.is_some();
    let mut extra_tool_turns: Vec<ChatPromptMessage> = Vec::new();
    let accumulated = Arc::new(Mutex::new(String::new()));
    let chunk_buffer = Arc::new(Mutex::new(String::new()));

    loop {
        if active_elapsed >= max_loop_duration {
            let _ = deps.webview.clear_ai_overlays(&current_tab_id).await;
            if let Some(cur_step) = active_plan_steps.get(plan_step_idx) {
                stopped_step_id = Some(cur_step.id.clone());
                deps.emitter.emit_plan_step_updated(AiPlanStepUpdatedEvent {
                    task_id: task_id.clone(),
                    step_id: cur_step.id.clone(),
                    status: "failed".to_string(),
                });
            }
            let _ = deps
                .repo
                .update_message_result(&assistant_msg.id, "", true)
                .await;
            emit_status(
                &deps.emitter,
                &task_id,
                &req.session_id,
                &current_tab_id,
                "ErrorOrAborted",
                "Idle",
                None,
                None,
            );
            cleanup_task_controls(&deps.controls, &task_id);
            emit_error_finish(
                &deps.emitter,
                &task_id,
                &req.session_id,
                &assistant_msg.id,
                stopped_step_id,
                AppError::ai_inline_timeout(),
            );
            return;
        }
        if let Ok(mut acc) = accumulated.lock() {
            acc.clear();
        }
        let context_prompt = build_sanitized_context_prompt(
            &deps.security,
            &collected_contexts,
            req.quote_text.as_deref(),
            compressed,
        );
        let user_prompt = format!("{}{}{}", req.text.trim(), interview_summary, context_prompt);

        let mut messages: Vec<ChatPromptMessage> = prior_messages
            .iter()
            .filter(|m| {
                m.id != assistant_msg.id && m.id != user_msg_id && !m.content.trim().is_empty()
            })
            .map(|m| ChatPromptMessage {
                role: m.role.clone(),
                content: if m.is_aborted && m.role == "assistant" {
                    format!("[중단된 이전 응답]: {}", m.content)
                } else {
                    m.content.clone()
                },
            })
            .collect();
        messages.push(ChatPromptMessage {
            role: "user".to_string(),
            content: user_prompt,
        });
        messages.extend(extra_tool_turns.iter().cloned());

        let stream_input = StreamChatInput {
            provider_type: active_provider,
            base_url: base_url.clone(),
            model: active_model.clone(),
            api_key: api_key.clone(),
            system_prefix: STATIC_SYSTEM_PREFIX.to_string(),
            messages,
            vision_jpeg_base64: vision_jpeg_b64.clone(),
        };

        let acc_ref = Arc::clone(&accumulated);
        let buf_ref = Arc::clone(&chunk_buffer);
        let emitter_for_delta = Arc::clone(&deps.emitter);
        let tid = task_id.clone();
        let sid = req.session_id.clone();
        let tab_for_delta = req.tab_id.clone();
        let mid = assistant_msg.id.clone();
        let first_token = Arc::new(AtomicBool::new(false));
        let switched_for_delta = switched_info.clone();
        let cancel_check = cancel_rx.clone();

        let delta_cb = Arc::new(move |delta: &str| {
            if *cancel_check.borrow() {
                return;
            }
            if !first_token.swap(true, Ordering::SeqCst) {
                emit_status(
                    &emitter_for_delta,
                    &tid,
                    &sid,
                    &tab_for_delta,
                    "StreamingOverlay",
                    "Idle",
                    None,
                    switched_for_delta.clone(),
                );
            }
            if let Ok(mut acc) = acc_ref.lock() {
                acc.push_str(delta);
            }
            let should_flush_newline = delta.contains('\n');
            if let Ok(mut buf) = buf_ref.lock() {
                buf.push_str(delta);
                if should_flush_newline {
                    let text = std::mem::take(&mut *buf);
                    if !text.is_empty() {
                        emitter_for_delta.emit_stream_chunk(AiStreamChunkEvent {
                            task_id: tid.clone(),
                            session_id: sid.clone(),
                            message_id: mid.clone(),
                            delta: text,
                        });
                    }
                }
            }
        });

        let flush_stop = Arc::new(tokio::sync::Notify::new());
        let flush_stop_rx = Arc::clone(&flush_stop);
        let buf_timer = Arc::clone(&chunk_buffer);
        let emitter_timer = Arc::clone(&deps.emitter);
        let tid_timer = task_id.clone();
        let sid_timer = req.session_id.clone();
        let mid_timer = assistant_msg.id.clone();
        let cancel_timer = cancel_rx.clone();
        let flusher = tokio::spawn(async move {
            let mut interval = tokio::time::interval(Duration::from_millis(CHUNK_FLUSH_MS));
            loop {
                tokio::select! {
                    _ = flush_stop_rx.notified() => break,
                    _ = interval.tick() => {
                        if *cancel_timer.borrow() {
                            break;
                        }
                        if let Ok(mut buf) = buf_timer.lock() {
                            if !buf.is_empty() {
                                let text = std::mem::take(&mut *buf);
                                emitter_timer.emit_stream_chunk(AiStreamChunkEvent {
                                    task_id: tid_timer.clone(),
                                    session_id: sid_timer.clone(),
                                    message_id: mid_timer.clone(),
                                    delta: text,
                                });
                            }
                        }
                    }
                }
            }
        });

        let stream_started = tokio::time::Instant::now();
        let remaining_budget = max_loop_duration.saturating_sub(active_elapsed);
        let stream_res = match tokio::time::timeout(
            remaining_budget,
            deps.llm.stream_chat(&stream_input, cancel_rx.clone(), delta_cb),
        )
        .await
        {
            Ok(res) => {
                active_elapsed += stream_started.elapsed();
                res
            }
            Err(_) => {
                active_elapsed = max_loop_duration;
                Err(AppError::ai_inline_timeout())
            }
        };

        flush_stop.notify_one();
        let _ = flusher.await;
        if matches!(stream_res, Ok(StreamFinishReason::Completed)) && !*cancel_rx.borrow() {
            if let Ok(mut buf) = chunk_buffer.lock() {
                if !buf.is_empty() {
                    let text = std::mem::take(&mut *buf);
                    deps.emitter.emit_stream_chunk(AiStreamChunkEvent {
                        task_id: task_id.clone(),
                        session_id: req.session_id.clone(),
                        message_id: assistant_msg.id.clone(),
                        delta: text,
                    });
                }
            }
        } else if let Ok(mut buf) = chunk_buffer.lock() {
            buf.clear();
        }

        match stream_res {
            Ok(StreamFinishReason::Completed) => {
                let final_text = accumulated.lock().map(|g| g.clone()).unwrap_or_default();
                if let Some(tool_call) = parse_tool_call_from_text(&final_text) {
                    tool_step_count += 1;
                    if tool_step_count > max_tool_steps {
                        let _ = deps.webview.clear_ai_overlays(&current_tab_id).await;
                        if let Some(cur_step) = active_plan_steps.get(plan_step_idx) {
                            stopped_step_id = Some(cur_step.id.clone());
                            deps.emitter.emit_plan_step_updated(AiPlanStepUpdatedEvent {
                                task_id: task_id.clone(),
                                step_id: cur_step.id.clone(),
                                status: "failed".to_string(),
                            });
                        }
                        let _ = deps
                            .repo
                            .update_message_result(&assistant_msg.id, &final_text, true)
                            .await;
                        emit_status(
                            &deps.emitter,
                            &task_id,
                            &req.session_id,
                            &current_tab_id,
                            "ErrorOrAborted",
                            "Idle",
                            None,
                            None,
                        );
                        cleanup_task_controls(&deps.controls, &task_id);
                        emit_error_finish(
                            &deps.emitter,
                            &task_id,
                            &req.session_id,
                            &assistant_msg.id,
                            stopped_step_id,
                            AppError::ai_inline_max_steps_reached(
                                "최대 실행 단계 수에 도달해 작업을 종료했습니다.",
                            ),
                        );
                        return;
                    }
                    if active_elapsed >= max_loop_duration {
                        let _ = deps.webview.clear_ai_overlays(&current_tab_id).await;
                        if let Some(cur_step) = active_plan_steps.get(plan_step_idx) {
                            stopped_step_id = Some(cur_step.id.clone());
                            deps.emitter.emit_plan_step_updated(AiPlanStepUpdatedEvent {
                                task_id: task_id.clone(),
                                step_id: cur_step.id.clone(),
                                status: "failed".to_string(),
                            });
                        }
                        let _ = deps
                            .repo
                            .update_message_result(&assistant_msg.id, &final_text, true)
                            .await;
                        emit_status(
                            &deps.emitter,
                            &task_id,
                            &req.session_id,
                            &current_tab_id,
                            "ErrorOrAborted",
                            "Idle",
                            None,
                            None,
                        );
                        cleanup_task_controls(&deps.controls, &task_id);
                        emit_error_finish(
                            &deps.emitter,
                            &task_id,
                            &req.session_id,
                            &assistant_msg.id,
                            stopped_step_id,
                            AppError::ai_inline_timeout(),
                        );
                        return;
                    }

                    match execute_agent_tool(
                        &deps,
                        &task_id,
                        &req.session_id,
                        &mut current_tab_id,
                        &allowed_tabs,
                        all_settings.settings.autonomous_default,
                        can_vision_fallback,
                        tool_step_count,
                        max_tool_steps,
                        &tool_call,
                        &mut cancel_rx,
                        &mut active_elapsed,
                        max_loop_duration,
                    )
                    .await
                    {
                        Ok(ToolStepOutcome::Continue(obs)) => {
                            if let Some(cur_step) = active_plan_steps.get(plan_step_idx) {
                                deps.emitter.emit_plan_step_updated(AiPlanStepUpdatedEvent {
                                    task_id: task_id.clone(),
                                    step_id: cur_step.id.clone(),
                                    status: "completed".to_string(),
                                });
                                plan_step_idx += 1;
                                if let Some(next_step) = active_plan_steps.get(plan_step_idx) {
                                    deps.emitter.emit_plan_step_updated(AiPlanStepUpdatedEvent {
                                        task_id: task_id.clone(),
                                        step_id: next_step.id.clone(),
                                        status: "running".to_string(),
                                    });
                                }
                            }
                            extra_tool_turns.push(ChatPromptMessage {
                                role: "assistant".to_string(),
                                content: final_text,
                            });
                            extra_tool_turns.push(ChatPromptMessage {
                                role: "user".to_string(),
                                content: format!("[도구 실행 결과]: {obs}"),
                            });
                            continue;
                        }
                        Ok(ToolStepOutcome::UnexpectedBlocker(blocker_prompt)) => {
                            if let Some(cur_step) = active_plan_steps.get(plan_step_idx) {
                                stopped_step_id = Some(cur_step.id.clone());
                            }
                            emit_status(
                                &deps.emitter,
                                &task_id,
                                &req.session_id,
                                &current_tab_id,
                                "Interviewing",
                                "HITL",
                                None,
                                None,
                            );
                            let (btx, brx) = oneshot::channel();
                            if let Ok(mut guard) = deps.controls.interview_waiters.lock() {
                                guard.insert(task_id.clone(), btx);
                            }
                            deps.emitter.emit_interview_requested(AiInterviewRequestedEvent {
                                task_id: task_id.clone(),
                                reason: Some("unexpected_blocker".to_string()),
                                questions: vec![
                                    InterviewQuestionDto {
                                        id: "recovery".to_string(),
                                        prompt: blocker_prompt.clone(),
                                        options: vec![
                                            InterviewOptionDto {
                                                value: "continue".to_string(),
                                                label: "대안 경로로 계속 진행".to_string(),
                                            },
                                            InterviewOptionDto {
                                                value: "abort".to_string(),
                                                label: "작업 중단".to_string(),
                                            },
                                        ],
                                    },
                                    InterviewQuestionDto {
                                        id: "note".to_string(),
                                        prompt: "진행 방식을 선택해 주세요.".to_string(),
                                        options: vec![
                                            InterviewOptionDto {
                                                value: "auto".to_string(),
                                                label: "자동 재시도".to_string(),
                                            },
                                            InterviewOptionDto {
                                                value: "manual".to_string(),
                                                label: "현재 상태로 요약".to_string(),
                                            },
                                        ],
                                    },
                                ],
                            });
                            let blocker_ans = tokio::select! {
                                _ = wait_cancel(&mut cancel_rx) => None,
                                res = brx => res.ok(),
                            };
                            if let Some(ans) = blocker_ans {
                                if ans.get("recovery").map(String::as_str) != Some("abort") {
                                    stopped_step_id = None;
                                    extra_tool_turns.push(ChatPromptMessage {
                                        role: "assistant".to_string(),
                                        content: final_text,
                                    });
                                    extra_tool_turns.push(ChatPromptMessage {
                                        role: "user".to_string(),
                                        content: format!(
                                            "[돌발 상황 사용자 선택]: {blocker_prompt} -> {:?}",
                                            ans
                                        ),
                                    });
                                    continue;
                                }
                            }
                            let _ = deps.webview.clear_ai_overlays(&current_tab_id).await;
                            if let Some(cur_step) = active_plan_steps.get(plan_step_idx) {
                                stopped_step_id = Some(cur_step.id.clone());
                                deps.emitter.emit_plan_step_updated(AiPlanStepUpdatedEvent {
                                    task_id: task_id.clone(),
                                    step_id: cur_step.id.clone(),
                                    status: "aborted".to_string(),
                                });
                            }
                            let _ = deps
                                .repo
                                .update_message_result(&assistant_msg.id, &final_text, true)
                                .await;
                            emit_status(
                                &deps.emitter,
                                &task_id,
                                &req.session_id,
                                &current_tab_id,
                                "ErrorOrAborted",
                                "Idle",
                                None,
                                None,
                            );
                            cleanup_task_controls(&deps.controls, &task_id);
                            deps.emitter.emit_task_finished(AiTaskFinishedEvent {
                                task_id,
                                session_id: req.session_id,
                                message_id: assistant_msg.id,
                                outcome: "aborted".to_string(),
                                stopped_step_id,
                                inline_error: None,
                            });
                            return;
                        }
                        Ok(ToolStepOutcome::Protected) => {
                            let _ = deps.webview.clear_ai_overlays(&current_tab_id).await;
                            if let Some(cur_step) = active_plan_steps.get(plan_step_idx) {
                                stopped_step_id = Some(cur_step.id.clone());
                                deps.emitter.emit_plan_step_updated(AiPlanStepUpdatedEvent {
                                    task_id: task_id.clone(),
                                    step_id: cur_step.id.clone(),
                                    status: "aborted".to_string(),
                                });
                            }
                            let _ = deps
                                .repo
                                .update_message_result(&assistant_msg.id, &final_text, true)
                                .await;
                            cleanup_task_controls(&deps.controls, &task_id);
                            deps.emitter.emit_task_finished(AiTaskFinishedEvent {
                                task_id,
                                session_id: req.session_id,
                                message_id: assistant_msg.id,
                                outcome: "aborted".to_string(),
                                stopped_step_id,
                                inline_error: None,
                            });
                            return;
                        }
                        Ok(ToolStepOutcome::Aborted) => {
                            let _ = deps.webview.clear_ai_overlays(&current_tab_id).await;
                            if let Some(cur_step) = active_plan_steps.get(plan_step_idx) {
                                stopped_step_id = Some(cur_step.id.clone());
                                deps.emitter.emit_plan_step_updated(AiPlanStepUpdatedEvent {
                                    task_id: task_id.clone(),
                                    step_id: cur_step.id.clone(),
                                    status: "aborted".to_string(),
                                });
                            }
                            let _ = deps
                                .repo
                                .update_message_result(&assistant_msg.id, &final_text, true)
                                .await;
                            emit_status(
                                &deps.emitter,
                                &task_id,
                                &req.session_id,
                                &current_tab_id,
                                "ErrorOrAborted",
                                "Idle",
                                None,
                                None,
                            );
                            cleanup_task_controls(&deps.controls, &task_id);
                            deps.emitter.emit_task_finished(AiTaskFinishedEvent {
                                task_id,
                                session_id: req.session_id,
                                message_id: assistant_msg.id,
                                outcome: "aborted".to_string(),
                                stopped_step_id,
                                inline_error: None,
                            });
                            return;
                        }
                        Err(err) => {
                            let _ = deps.webview.clear_ai_overlays(&current_tab_id).await;
                            if let Some(cur_step) = active_plan_steps.get(plan_step_idx) {
                                stopped_step_id = Some(cur_step.id.clone());
                                deps.emitter.emit_plan_step_updated(AiPlanStepUpdatedEvent {
                                    task_id: task_id.clone(),
                                    step_id: cur_step.id.clone(),
                                    status: "failed".to_string(),
                                });
                            }
                            let _ = deps
                                .repo
                                .update_message_result(&assistant_msg.id, &final_text, true)
                                .await;
                            emit_status(
                                &deps.emitter,
                                &task_id,
                                &req.session_id,
                                &current_tab_id,
                                "ErrorOrAborted",
                                "Idle",
                                None,
                                None,
                            );
                            cleanup_task_controls(&deps.controls, &task_id);
                            emit_error_finish(
                                &deps.emitter,
                                &task_id,
                                &req.session_id,
                                &assistant_msg.id,
                                stopped_step_id,
                                err,
                            );
                            return;
                        }
                    }
                }

                for rem_step in active_plan_steps.iter().skip(plan_step_idx) {
                    deps.emitter.emit_plan_step_updated(AiPlanStepUpdatedEvent {
                        task_id: task_id.clone(),
                        step_id: rem_step.id.clone(),
                        status: "completed".to_string(),
                    });
                }
                let _ = deps.webview.clear_ai_overlays(&current_tab_id).await;
                let _ = deps
                    .repo
                    .update_message_result(&assistant_msg.id, &final_text, false)
                    .await;
                cleanup_task_controls(&deps.controls, &task_id);
                deps.emitter.emit_task_finished(AiTaskFinishedEvent {
                    task_id,
                    session_id: req.session_id,
                    message_id: assistant_msg.id,
                    outcome: "completed".to_string(),
                    stopped_step_id,
                    inline_error: None,
                });
                return;
            }
            Ok(StreamFinishReason::Aborted) => {
                let _ = deps.webview.clear_ai_overlays(&current_tab_id).await;
                if let Some(cur_step) = active_plan_steps.get(plan_step_idx) {
                    stopped_step_id = Some(cur_step.id.clone());
                    deps.emitter.emit_plan_step_updated(AiPlanStepUpdatedEvent {
                        task_id: task_id.clone(),
                        step_id: cur_step.id.clone(),
                        status: "aborted".to_string(),
                    });
                }
                let partial = accumulated.lock().map(|g| g.clone()).unwrap_or_default();
                let _ = deps
                    .repo
                    .update_message_result(&assistant_msg.id, &partial, true)
                    .await;
                emit_status(
                    &deps.emitter,
                    &task_id,
                    &req.session_id,
                    &current_tab_id,
                    "ErrorOrAborted",
                    "Idle",
                    None,
                    None,
                );
                cleanup_task_controls(&deps.controls, &task_id);
                deps.emitter.emit_task_finished(AiTaskFinishedEvent {
                    task_id,
                    session_id: req.session_id,
                    message_id: assistant_msg.id,
                    outcome: "aborted".to_string(),
                    stopped_step_id,
                    inline_error: None,
                });
                return;
            }
            Err(err) if err.code == "AI_INLINE_CONTEXT_EXCEEDED" && !compressed => {
                compressed = true;
                log_info(
                    &trace_id,
                    "ai_agent::service",
                    "컨텍스트 초과로 DOM 스냅샷을 압축해 1회 재시도합니다.",
                );
                continue;
            }
            Err(err) => {
                log_error(&trace_id, "ai_agent::service", &err.to_string());
                let _ = deps.webview.clear_ai_overlays(&current_tab_id).await;
                if let Some(cur_step) = active_plan_steps.get(plan_step_idx) {
                    stopped_step_id = Some(cur_step.id.clone());
                    deps.emitter.emit_plan_step_updated(AiPlanStepUpdatedEvent {
                        task_id: task_id.clone(),
                        step_id: cur_step.id.clone(),
                        status: "failed".to_string(),
                    });
                }
                let partial = accumulated.lock().map(|g| g.clone()).unwrap_or_default();
                let _ = deps
                    .repo
                    .update_message_result(&assistant_msg.id, &partial, true)
                    .await;
                emit_status(
                    &deps.emitter,
                    &task_id,
                    &req.session_id,
                    &current_tab_id,
                    "ErrorOrAborted",
                    "Idle",
                    None,
                    None,
                );
                cleanup_task_controls(&deps.controls, &task_id);
                emit_error_finish(
                    &deps.emitter,
                    &task_id,
                    &req.session_id,
                    &assistant_msg.id,
                    stopped_step_id,
                    err,
                );
                return;
            }
        }
    }
}

fn build_sanitized_context_prompt(
    security: &SecurityService,
    contexts: &[CollectedTabContext],
    quote_text: Option<&str>,
    compressed: bool,
) -> String {
    let mut out = String::new();
    if let Some(q) = quote_text.filter(|s| !s.trim().is_empty()) {
        out.push_str("\n[선택 인용 텍스트]: ");
        out.push_str(&security.sanitize_context_text(q));
    }

    for ctx in contexts {
        out.push_str(&format!("\n[탭: {} ({})]", ctx.title, ctx.url));
        if !ctx.is_fallback_only && !ctx.body_text.is_empty() {
            let max_chars = if compressed { 1500 } else { 12000 };
            let sliced: String = ctx.body_text.chars().take(max_chars).collect();
            out.push_str("\n본문: ");
            out.push_str(&security.sanitize_context_text(&sliced));
        }
        if !compressed && !ctx.elements.is_empty() {
            let elem_summary: Vec<String> = ctx
                .elements
                .iter()
                .take(150)
                .map(|e| format!("{}<{}>({})", e.ai_id, e.tag, e.label.as_deref().unwrap_or("")))
                .collect();
            out.push_str("\n상호작용 요소: ");
            out.push_str(&security.sanitize_context_text(&elem_summary.join(", ")));
        }
    }
    out
}

fn should_auto_plan(text: &str) -> bool {
    let trimmed = text.trim();
    ["단계별", "순서대로", "자동으로", "계획 세워", "작성하고"]
        .iter()
        .any(|kw| trimmed.contains(kw))
}

fn detect_vision_reason(req: &SendMessageInput, is_visual_limit: bool) -> Option<&'static str> {
    if req.region_crop_base64.is_some() {
        return Some("region_capture");
    }
    if req.use_vision.unwrap_or(false) || has_visual_keyword(&req.text) {
        return Some("visual_keyword");
    }
    if is_visual_limit {
        return Some("dom_limit");
    }
    None
}

fn has_visual_keyword(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    ["화면", "이미지", "사진", "스크린샷", "그래프", "차트", "캡처", "screenshot", "image", "chart"]
        .iter()
        .any(|kw| lower.contains(kw))
}

fn is_ambiguous_request(text: &str) -> bool {
    let trimmed = text.trim();
    ["정리해줘", "비교해줘", "알아봐줘", "추천해줘"]
        .iter()
        .any(|kw| trimmed.contains(kw))
        && trimmed.chars().count() < 24
}

fn provider_key_name(provider: ProviderType) -> &'static str {
    match provider {
        ProviderType::OpenaiCompat => "openai_compat",
        ProviderType::Ollama => "ollama",
        ProviderType::Gemini => "gemini",
    }
}

fn provider_keyring_account(provider: ProviderType) -> String {
    format!("provider:{}", provider_key_name(provider))
}

async fn wait_cancel(cancel_rx: &mut watch::Receiver<bool>) {
    while !*cancel_rx.borrow() {
        if cancel_rx.changed().await.is_err() {
            std::future::pending::<()>().await;
        }
    }
}

fn cleanup_task_controls(controls: &TaskControlRegistry, task_id: &str) {
    if let Ok(mut g) = controls.cancel_senders.lock() {
        g.remove(task_id);
    }
    if let Ok(mut g) = controls.interview_waiters.lock() {
        g.remove(task_id);
    }
    if let Ok(mut g) = controls.plan_waiters.lock() {
        g.remove(task_id);
    }
    if let Ok(mut g) = controls.hitl_waiters.lock() {
        g.remove(task_id);
    }
    if let Ok(mut g) = controls.active_tab_by_task.lock() {
        g.remove(task_id);
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ParsedToolCall {
    tool: String,
    #[serde(default)]
    args: serde_json::Value,
}

enum ToolStepOutcome {
    Continue(String),
    UnexpectedBlocker(String),
    Protected,
    Aborted,
}

fn parse_tool_call_from_text(text: &str) -> Option<ParsedToolCall> {
    let trimmed = text.trim();
    if let Ok(tc) = serde_json::from_str::<ParsedToolCall>(trimmed) {
        if !tc.tool.trim().is_empty() {
            return Some(tc);
        }
    }
    let start = trimmed.find('{')?;
    let end = trimmed.rfind('}')?;
    if end <= start {
        return None;
    }
    serde_json::from_str::<ParsedToolCall>(&trimmed[start..=end])
        .ok()
        .filter(|tc| !tc.tool.trim().is_empty())
}

fn detect_unexpected_blocker_text(text: &str) -> Option<String> {
    let lower = text.to_ascii_lowercase();
    if text.contains("품절") || lower.contains("sold out") {
        return Some("진행 중인 페이지에서 '품절' 상태가 감지되었습니다. 대안을 선택해 주세요.".to_string());
    }
    if text.contains("로그인 필요") || lower.contains("login required") {
        return Some("진행 중인 페이지에서 '로그인 필요' 화면이 감지되었습니다. 대안을 선택해 주세요.".to_string());
    }
    if text.contains("CAPTCHA") || lower.contains("captcha") || text.contains("보안 문자") {
        return Some("진행 중인 페이지에서 'CAPTCHA' 인증 화면이 감지되었습니다. 대안을 선택해 주세요.".to_string());
    }
    None
}

#[allow(clippy::too_many_arguments)]
async fn wait_for_hitl_approval(
    deps: &PipelineDeps,
    task_id: &str,
    session_id: &str,
    tab_id: &str,
    tool: &str,
    target_tag: &str,
    target_label: &str,
    coord: HitlCursorCoord,
    input_value: Option<String>,
    forced_by_security: bool,
    security_reason: Option<String>,
    cancel_rx: &mut watch::Receiver<bool>,
) -> Option<HitlResolutionInput> {
    let action_id = Uuid::new_v4().to_string();
    let _ = deps
        .webview
        .show_ai_cursor(tab_id, coord.x, coord.y, "move", Some(target_label))
        .await;
    deps.emitter.emit_cursor_moved(AiCursorMovedEvent {
        task_id: task_id.to_string(),
        tab_id: tab_id.to_string(),
        x: coord.x,
        y: coord.y,
        action_type: "move".to_string(),
        target_label: Some(target_label.to_string()),
    });
    emit_status(
        &deps.emitter,
        task_id,
        session_id,
        tab_id,
        "StatusBar",
        "HITL",
        None,
        None,
    );

    let popover = HitlPopoverRequest {
        task_id: task_id.to_string(),
        action_id: action_id.clone(),
        tab_id: tab_id.to_string(),
        tool_name: tool.to_string(),
        target_tag: target_tag.to_string(),
        target_label: target_label.to_string(),
        cursor_coord: coord.clone(),
        input_value: input_value.clone(),
        forced_by_security,
        security_reason: security_reason.clone(),
    };
    let _ = deps.webview.show_hitl_popover(tab_id, popover).await;

    let (htx, hrx) = oneshot::channel();
    if let Ok(mut guard) = deps.controls.hitl_waiters.lock() {
        guard.insert(task_id.to_string(), (action_id.clone(), htx));
    }
    deps.emitter
        .emit_hitl_approval_requested(HitlApprovalRequestedEvent {
            task_id: task_id.to_string(),
            action_id,
            tab_id: tab_id.to_string(),
            tool_name: tool.to_string(),
            target_tag: target_tag.to_string(),
            target_label: target_label.to_string(),
            cursor_coord: coord,
            input_value,
            forced_by_security,
            security_reason,
        });

    tokio::select! {
        _ = wait_cancel(cancel_rx) => None,
        res = hrx => res.ok(),
    }
}

async fn run_dom_action_with_limits(
    deps: &PipelineDeps,
    tab_id: &str,
    req: DomActionRequest,
    cancel_rx: &mut watch::Receiver<bool>,
    remaining_budget: Duration,
) -> AppResult<Option<crate::clients::webview::DomActionResult>> {
    let limit_ms = if req.tool_name == "wait_for" {
        req.timeout_ms.unwrap_or(5000).min(20_000)
    } else {
        4600
    };
    let effective_limit = Duration::from_millis(limit_ms).min(remaining_budget.max(Duration::from_millis(1)));
    tokio::select! {
        _ = wait_cancel(cancel_rx) => Ok(None),
        res = tokio::time::timeout(
            effective_limit,
            deps.webview.execute_dom_action(tab_id, req),
        ) => match res {
            Ok(inner) => inner.map(Some),
            Err(_) => Err(AppError::ai_inline_timeout()),
        }
    }
}

#[allow(clippy::too_many_arguments)]
async fn execute_agent_tool(
    deps: &PipelineDeps,
    task_id: &str,
    session_id: &str,
    current_tab_id: &mut String,
    allowed_tabs: &[String],
    autonomous_mode: bool,
    can_vision_fallback: bool,
    step: usize,
    max_steps: usize,
    call: &ParsedToolCall,
    cancel_rx: &mut watch::Receiver<bool>,
    active_elapsed: &mut Duration,
    max_loop_duration: Duration,
) -> AppResult<ToolStepOutcome> {
    let step_started = tokio::time::Instant::now();
    let tool = call.tool.trim();
    let args = &call.args;

    let current_tab_meta = find_tab_meta(&deps.browser, current_tab_id).await?;
    let current_page_url = current_tab_meta.as_ref().map(|t| t.url.clone());

    let dom_snapshot = deps.webview.collect_dom_context(current_tab_id).await.ok();
    let ai_id_arg = args.get("aiId").and_then(|v| v.as_str());
    let matched_el = ai_id_arg.and_then(|aid| {
        dom_snapshot
            .as_ref()
            .and_then(|d| d.elements.iter().find(|e| e.ai_id == aid))
    });

    let target_tag = matched_el
        .map(|e| e.tag.clone())
        .or_else(|| args.get("tag").and_then(|v| v.as_str()).map(ToString::to_string))
        .unwrap_or_else(|| "element".to_string());
    let target_input_type = matched_el.and_then(|e| e.input_type.clone());
    let target_label = matched_el
        .and_then(|e| e.label.clone())
        .filter(|s| !s.trim().is_empty())
        .or_else(|| {
            args.get("label")
                .or_else(|| args.get("aiId"))
                .or_else(|| args.get("text"))
                .or_else(|| args.get("url"))
                .and_then(|v| v.as_str())
                .map(ToString::to_string)
        })
        .unwrap_or_default();

    let target_url = args.get("url").and_then(|v| v.as_str());
    let target_tab_id = args.get("tabId").and_then(|v| v.as_str());
    let is_coord_click =
        tool == "click_element" && args.get("aiId").is_none() && args.get("x").is_some();

    let gate = deps
        .security
        .evaluate_tool_gate(
            tool,
            &target_label,
            target_url,
            current_page_url.as_deref(),
            is_coord_click,
            autonomous_mode,
            allowed_tabs,
            target_tab_id,
        )
        .await?;

    deps.emitter.emit_tool_step(AiToolStepEvent {
        task_id: task_id.to_string(),
        step,
        max_steps,
        tool_name: tool.to_string(),
        status: "running".to_string(),
        detail: Some(target_label.clone()),
    });

    let mut effective_text = args.get("text").and_then(|v| v.as_str()).map(ToString::to_string);
    let mut effective_value = args.get("value").and_then(|v| v.as_str()).map(ToString::to_string);
    if let ToolGateDecision::RequireHitl {
        forced_by_security,
        security_reason,
    } = gate
    {
        let coord = HitlCursorCoord {
            x: args.get("x").and_then(|v| v.as_i64()).unwrap_or(240) as i32,
            y: args.get("y").and_then(|v| v.as_i64()).unwrap_or(180) as i32,
        };
        let initial_input_val = if tool == "select_option" {
            effective_value.clone()
        } else {
            effective_text.clone()
        };
        // HITL 무기한 대기 시간은 전체 루프 실행 타임아웃(90s/180s)에 합산하지 않음
        *active_elapsed += step_started.elapsed();
        let Some(resolution) = wait_for_hitl_approval(
            deps,
            task_id,
            session_id,
            current_tab_id,
            tool,
            &target_tag,
            &target_label,
            coord,
            initial_input_val,
            forced_by_security,
            security_reason,
            cancel_rx,
        )
        .await
        else {
            return Ok(ToolStepOutcome::Aborted);
        };

        if resolution.decision == "reject" {
            let reason = resolution
                .reject_reason
                .unwrap_or_else(|| "사용자가 해당 동작을 거절했습니다.".to_string());
            deps.emitter.emit_tool_step(AiToolStepEvent {
                task_id: task_id.to_string(),
                step,
                max_steps,
                tool_name: tool.to_string(),
                status: "failed".to_string(),
                detail: Some(reason.clone()),
            });
            return Ok(ToolStepOutcome::Continue(format!("사용자 거절: {reason}")));
        }
        if let Some(mod_txt) = resolution.modified_text {
            if tool == "select_option" {
                effective_value = Some(mod_txt);
            } else {
                effective_text = Some(mod_txt);
            }
        }
    }

    let mut exec_started = tokio::time::Instant::now();
    let calc_remaining = |elapsed: Duration, started: tokio::time::Instant| {
        max_loop_duration.saturating_sub(elapsed + started.elapsed())
    };
    emit_status(
        &deps.emitter,
        task_id,
        session_id,
        current_tab_id,
        "StatusBar",
        "Acting",
        None,
        None,
    );

    let outcome = match tool {
        "navigate" => {
            let url = target_url.unwrap_or("");
            deps.browser.navigate(current_tab_id, url).await?;
            deps.emitter.emit_tool_step(AiToolStepEvent {
                task_id: task_id.to_string(),
                step,
                max_steps,
                tool_name: tool.to_string(),
                status: "succeeded".to_string(),
                detail: Some(url.to_string()),
            });
            Ok(ToolStepOutcome::Continue(format!("페이지 이동 완료: {url}")))
        }
        "open_new_tab" => {
            let url = target_url.unwrap_or("https://www.google.com");
            let new_tab = deps.browser.open_new_tab_from_url(url).await?;
            *current_tab_id = new_tab.id.clone();
            if let Ok(mut guard) = deps.controls.active_tab_by_task.lock() {
                guard.insert(task_id.to_string(), new_tab.id.clone());
            }
            deps.emitter.emit_tool_step(AiToolStepEvent {
                task_id: task_id.to_string(),
                step,
                max_steps,
                tool_name: tool.to_string(),
                status: "succeeded".to_string(),
                detail: Some(new_tab.url.clone()),
            });
            Ok(ToolStepOutcome::Continue(format!(
                "새 탭 생성 및 전환 완료: {} ({})",
                new_tab.title, new_tab.url
            )))
        }
        "switch_tab" => {
            let target_id = target_tab_id.unwrap_or("");
            if let Some(meta) = find_tab_meta(&deps.browser, target_id).await? {
                if let Some(reason) = deps
                    .security
                    .peek_url_collection_gate(&meta.id, &meta.url)
                    .await?
                {
                    emit_status(
                        &deps.emitter,
                        task_id,
                        session_id,
                        &meta.id,
                        "Protected",
                        "Idle",
                        Some(reason),
                        None,
                    );
                    return Ok(ToolStepOutcome::Protected);
                }
            }
            let switched = deps.browser.switch_tab_for_agent(target_id).await?;
            let ctx = deps
                .context
                .collect_tab_context(&switched.id, &switched.url, &switched.title, false)
                .await;
            if let Some(reason) = deps
                .security
                .check_collection_gate(&switched.id, &switched.url, ctx.has_sensitive_input)
                .await?
            {
                emit_status(
                    &deps.emitter,
                    task_id,
                    session_id,
                    &switched.id,
                    "Protected",
                    "Idle",
                    Some(reason),
                    None,
                );
                return Ok(ToolStepOutcome::Protected);
            }
            *current_tab_id = switched.id.clone();
            if let Ok(mut guard) = deps.controls.active_tab_by_task.lock() {
                guard.insert(task_id.to_string(), switched.id.clone());
            }
            deps.emitter.emit_tool_step(AiToolStepEvent {
                task_id: task_id.to_string(),
                step,
                max_steps,
                tool_name: tool.to_string(),
                status: "succeeded".to_string(),
                detail: Some(switched.title.clone()),
            });
            Ok(ToolStepOutcome::Continue(format!(
                "탭 전환 완료: {} ({})",
                switched.title, switched.url
            )))
        }
        "read_page_text" => {
            let tab_meta = find_tab_meta(&deps.browser, current_tab_id).await?;
            let (url, title, sleeping) = tab_meta
                .map(|t| (t.url, t.title, t.is_sleeping))
                .unwrap_or_default();
            if let Some(reason) = deps
                .security
                .peek_url_collection_gate(current_tab_id, &url)
                .await?
            {
                emit_status(
                    &deps.emitter,
                    task_id,
                    session_id,
                    current_tab_id,
                    "Protected",
                    "Idle",
                    Some(reason),
                    None,
                );
                return Ok(ToolStepOutcome::Protected);
            }
            let ctx = deps
                .context
                .collect_tab_context(current_tab_id, &url, &title, sleeping)
                .await;
            if let Some(reason) = deps
                .security
                .check_collection_gate(current_tab_id, &url, ctx.has_sensitive_input)
                .await?
            {
                emit_status(
                    &deps.emitter,
                    task_id,
                    session_id,
                    current_tab_id,
                    "Protected",
                    "Idle",
                    Some(reason),
                    None,
                );
                return Ok(ToolStepOutcome::Protected);
            }
            if let Some(blocker) = detect_unexpected_blocker_text(&ctx.body_text) {
                return Ok(ToolStepOutcome::UnexpectedBlocker(blocker));
            }
            let sanitized = deps.security.sanitize_context_text(&ctx.body_text);
            deps.emitter.emit_tool_step(AiToolStepEvent {
                task_id: task_id.to_string(),
                step,
                max_steps,
                tool_name: tool.to_string(),
                status: "succeeded".to_string(),
                detail: None,
            });
            Ok(ToolStepOutcome::Continue(sanitized))
        }
        "scroll" | "wait_for" => {
            let req = DomActionRequest {
                tool_name: tool.to_string(),
                ai_id: args.get("aiId").and_then(|v| v.as_str()).map(ToString::to_string),
                text: effective_text,
                delta_x: args.get("deltaX").and_then(|v| v.as_i64()).map(|v| v as i32),
                delta_y: args.get("deltaY").and_then(|v| v.as_i64()).map(|v| v as i32),
                timeout_ms: args.get("timeoutMs").and_then(|v| v.as_u64()),
                disappear: args.get("disappear").and_then(|v| v.as_bool()),
                ..Default::default()
            };
            let Some(res) = run_dom_action_with_limits(
                deps,
                current_tab_id,
                req,
                cancel_rx,
                calc_remaining(*active_elapsed, exec_started),
            )
            .await?
            else {
                return Ok(ToolStepOutcome::Aborted);
            };
            if !res.ok {
                return Err(AppError::ai_inline_tool_failed(
                    res.error.unwrap_or_else(|| "화면 동작에 실패했습니다.".to_string()),
                ));
            }
            deps.emitter.emit_tool_step(AiToolStepEvent {
                task_id: task_id.to_string(),
                step,
                max_steps,
                tool_name: tool.to_string(),
                status: "succeeded".to_string(),
                detail: None,
            });
            Ok(ToolStepOutcome::Continue(format!("{tool} 실행 완료")))
        }
        _ => {
            let prev_body = dom_snapshot
                .as_ref()
                .map(|d| d.body_text.clone())
                .unwrap_or_default();

            let base_req = DomActionRequest {
                tool_name: tool.to_string(),
                ai_id: args.get("aiId").and_then(|v| v.as_str()).map(ToString::to_string),
                x: args.get("x").and_then(|v| v.as_i64()).map(|v| v as i32),
                y: args.get("y").and_then(|v| v.as_i64()).map(|v| v as i32),
                text: effective_text.clone(),
                replace: Some(args.get("replace").and_then(|v| v.as_bool()).unwrap_or(true)),
                key: args.get("key").and_then(|v| v.as_str()).map(ToString::to_string),
                value: effective_value.clone(),
                ..Default::default()
            };

            let Some(mut last_res) = run_dom_action_with_limits(
                deps,
                current_tab_id,
                base_req.clone(),
                cancel_rx,
                calc_remaining(*active_elapsed, exec_started),
            )
            .await?
            else {
                return Ok(ToolStepOutcome::Aborted);
            };
            let mut retry_count = 0;
            while !last_res.ok && retry_count < 2 {
                retry_count += 1;
                deps.emitter.emit_tool_step(AiToolStepEvent {
                    task_id: task_id.to_string(),
                    step,
                    max_steps,
                    tool_name: tool.to_string(),
                    status: "retrying".to_string(),
                    detail: Some(format!("DOM 재탐색 {retry_count}/2")),
                });
                let _ = deps.webview.collect_dom_context(current_tab_id).await;
                let Some(next_res) = run_dom_action_with_limits(
                    deps,
                    current_tab_id,
                    base_req.clone(),
                    cancel_rx,
                    calc_remaining(*active_elapsed, exec_started),
                )
                .await?
                else {
                    return Ok(ToolStepOutcome::Aborted);
                };
                last_res = next_res;
            }

            if !last_res.ok && can_vision_fallback {
                let coord = HitlCursorCoord {
                    x: base_req.x.unwrap_or(320),
                    y: base_req.y.unwrap_or(240),
                };
                let gate_fb = deps
                    .security
                    .evaluate_tool_gate(
                        "click_element",
                        &target_label,
                        None,
                        current_page_url.as_deref(),
                        true,
                        autonomous_mode,
                        allowed_tabs,
                        None,
                    )
                    .await?;
                if let ToolGateDecision::RequireHitl {
                    forced_by_security,
                    security_reason,
                } = gate_fb
                {
                    *active_elapsed += exec_started.elapsed();
                    let Some(res_fb) = wait_for_hitl_approval(
                        deps,
                        task_id,
                        session_id,
                        current_tab_id,
                        "click_element",
                        &target_tag,
                        &target_label,
                        coord.clone(),
                        None,
                        forced_by_security,
                        security_reason,
                        cancel_rx,
                    )
                    .await
                    else {
                        return Ok(ToolStepOutcome::Aborted);
                    };
                    if res_fb.decision == "reject" {
                        let reason = res_fb
                            .reject_reason
                            .unwrap_or_else(|| "사용자가 좌표 클릭을 거절했습니다.".to_string());
                        return Ok(ToolStepOutcome::Continue(format!("사용자 거절: {reason}")));
                    }
                    exec_started = tokio::time::Instant::now();
                }

                deps.emitter.emit_tool_step(AiToolStepEvent {
                    task_id: task_id.to_string(),
                    step,
                    max_steps,
                    tool_name: tool.to_string(),
                    status: "retrying".to_string(),
                    detail: Some("비전 좌표 폴백 1회 시도".to_string()),
                });
                let _ = deps.context.capture_vision_jpeg(current_tab_id).await;
                let coord_req = DomActionRequest {
                    tool_name: "click_element".to_string(),
                    ai_id: None,
                    x: Some(coord.x),
                    y: Some(coord.y),
                    ..Default::default()
                };
                let Some(fb_res) = run_dom_action_with_limits(
                    deps,
                    current_tab_id,
                    coord_req,
                    cancel_rx,
                    calc_remaining(*active_elapsed, exec_started),
                )
                .await?
                else {
                    return Ok(ToolStepOutcome::Aborted);
                };
                last_res = fb_res;
            }

            if !last_res.ok {
                deps.emitter.emit_tool_step(AiToolStepEvent {
                    task_id: task_id.to_string(),
                    step,
                    max_steps,
                    tool_name: tool.to_string(),
                    status: "failed".to_string(),
                    detail: last_res.error.clone(),
                });
                return Err(AppError::ai_inline_tool_failed(
                    last_res
                        .error
                        .unwrap_or_else(|| "대상 요소를 찾거나 조작할 수 없습니다.".to_string()),
                ));
            }

            if let (Some(cx), Some(cy)) = (last_res.x, last_res.y) {
                let act_type = if tool == "type_text" { "type" } else { "click" };
                let _ = deps
                    .webview
                    .show_ai_cursor(current_tab_id, cx, cy, act_type, Some(&target_label))
                    .await;
                deps.emitter.emit_cursor_moved(AiCursorMovedEvent {
                    task_id: task_id.to_string(),
                    tab_id: current_tab_id.clone(),
                    x: cx,
                    y: cy,
                    action_type: act_type.to_string(),
                    target_label: Some(target_label.clone()),
                });
            }

            // 400ms 안정화 대기 (취소 신호 동시 감시) 후 자동 DOM Diff 첨부
            tokio::select! {
                _ = wait_cancel(cancel_rx) => return Ok(ToolStepOutcome::Aborted),
                _ = tokio::time::sleep(Duration::from_millis(DOM_STABILIZE_MS)) => {}
            }
            let diff = deps
                .context
                .extract_dom_diff(current_tab_id, &prev_body)
                .await
                .unwrap_or_default();

            let combined_diff_text = format!("{} {}", diff.summary, diff.new_alerts.join(" "));
            if let Some(blocker) = detect_unexpected_blocker_text(&combined_diff_text) {
                *active_elapsed += exec_started.elapsed();
                return Ok(ToolStepOutcome::UnexpectedBlocker(blocker));
            }

            deps.emitter.emit_tool_step(AiToolStepEvent {
                task_id: task_id.to_string(),
                step,
                max_steps,
                tool_name: tool.to_string(),
                status: "succeeded".to_string(),
                detail: Some(diff.summary.clone()),
            });

            let mut summary = format!("{tool} 완료 | 변화: {}", diff.summary);
            if tool == "type_text"
                && matched_el.is_some()
                && deps.security.is_non_sensitive_input_field(
                    target_input_type.as_deref(),
                    Some(&target_label),
                    None,
                )
            {
                if let Some(len) = last_res.input_length {
                    summary.push_str(&format!(" | 입력 글자 수: {len}"));
                }
            }
            Ok(ToolStepOutcome::Continue(summary))
        }
    };
    *active_elapsed += exec_started.elapsed();
    outcome
}

fn emit_status(
    emitter: &Arc<dyn AiEventEmitter>,
    task_id: &str,
    session_id: &str,
    tab_id: &str,
    overlay_state: &str,
    webview_state: &str,
    protection_reason: Option<String>,
    switched_model: Option<SwitchedModelInfo>,
) {
    emitter.emit_status_changed(AiStatusChangedEvent {
        task_id: task_id.to_string(),
        session_id: session_id.to_string(),
        tab_id: tab_id.to_string(),
        overlay_state: overlay_state.to_string(),
        webview_state: webview_state.to_string(),
        protection_reason,
        switched_model,
    });
}

fn emit_error_finish(
    emitter: &Arc<dyn AiEventEmitter>,
    task_id: &str,
    session_id: &str,
    message_id: &str,
    stopped_step_id: Option<String>,
    err: AppError,
) {
    let action_type = match err.code.as_str() {
        "AI_INLINE_UNAUTHORIZED" => Some("open_settings".to_string()),
        "AI_INLINE_RATE_LIMITED" | "AI_INLINE_TIMEOUT" => Some("retry".to_string()),
        _ => None,
    };
    emitter.emit_task_finished(AiTaskFinishedEvent {
        task_id: task_id.to_string(),
        session_id: session_id.to_string(),
        message_id: message_id.to_string(),
        outcome: "error".to_string(),
        stopped_step_id,
        inline_error: Some(InlineErrorDto {
            code: err.code,
            message: err.message,
            action_type,
        }),
    });
}

#[cfg(test)]
mod tests {
    use super::{
        AiAgentService, AiPlanStepDto, MockAiEventEmitter, PlanExecutionOutcome, SendMessageInput,
        ToolLoopExecutor,
    };
    use crate::AdblockConfigStore;
    use crate::clients::download::MockDownloadClient;
    use crate::clients::keyring::{InMemoryKeyringClient, KeyringClient, StorageBackend};
    use crate::clients::llm::MockLlmClient;
    use crate::clients::os::{MockOsClient, OsTheme};
    use crate::clients::webview::{MockWebviewController, RawDomContext, WebviewController};
    use crate::domains::ai_agent::repository::AiAgentRepository;
    use crate::domains::browser::repository::BrowserRepository;
    use crate::domains::browser::service::{BrowserService, MockBrowserEventEmitter};
    use crate::domains::context::service::{ContextReaderService, ContextService};
    use crate::domains::security::repository::SecurityRepository;
    use crate::domains::security::service::SecurityService;
    use crate::domains::settings::repository::SettingsRepository;
    use crate::domains::settings::service::SettingsService;
    use crate::shared::db::init_in_memory_pool;
    use crate::shared::error::{AppError, AppResult};
    use async_trait::async_trait;
    use std::collections::HashMap;
    use std::sync::Arc;
    use tokio::sync::watch;
    use tokio::time::{sleep, Duration};

    struct TestAiHarness {
        service: AiAgentService,
        repo: Arc<AiAgentRepository>,
        browser_repo: BrowserRepository,
        security: Arc<SecurityService>,
        llm: Arc<MockLlmClient>,
        emitter: Arc<MockAiEventEmitter>,
        webview: Arc<MockWebviewController>,
    }

    async fn setup_ai_harness(delay_ms: u64) -> Option<TestAiHarness> {
        let pool = init_in_memory_pool().await.ok()?;
        let repo = Arc::new(AiAgentRepository::new(pool.clone()));
        let browser_repo = BrowserRepository::new(pool.clone());
        let webview = Arc::new(MockWebviewController::default());
        let browser = Arc::new(BrowserService::new_with_deps(
            BrowserRepository::new(pool.clone()),
            Arc::clone(&webview) as Arc<dyn WebviewController>,
            Arc::new(MockBrowserEventEmitter::default()),
            Arc::new(MockDownloadClient::new(std::env::temp_dir().join("glance-test-dl"))),
            Arc::new(ContextReaderService::new()),
            AdblockConfigStore::new(true, Vec::new()),
        ));
        let context = Arc::new(ContextService::new(
            Arc::clone(&webview) as Arc<dyn WebviewController>,
        ));
        let security = Arc::new(SecurityService::new(SecurityRepository::new(pool.clone())));
        let keyring = Arc::new(InMemoryKeyringClient::new(StorageBackend::CredentialManager));
        let _ = keyring
            .save_secret("provider:openai_compat", "sk-openai-test", "t")
            .await;
        let _ = keyring
            .save_secret("provider:gemini", "AIzaGeminiTestKey", "t")
            .await;

        let mut llm_raw = MockLlmClient::new(true, 10);
        llm_raw.delay_per_chunk_ms = delay_ms;
        let llm = Arc::new(llm_raw);
        let settings = Arc::new(SettingsService::new(
            SettingsRepository::new(pool),
            Arc::clone(&keyring) as Arc<dyn KeyringClient>,
            Arc::new(MockOsClient::new(OsTheme::Light, true)),
            Arc::clone(&llm) as Arc<dyn crate::clients::llm::LlmClient>,
        ));
        let emitter = Arc::new(MockAiEventEmitter::default());

        let service = AiAgentService::new_with_deps(
            Arc::clone(&repo),
            browser,
            settings,
            context,
            Arc::clone(&security),
            keyring,
            Arc::clone(&llm) as Arc<dyn crate::clients::llm::LlmClient>,
            Arc::clone(&webview) as Arc<dyn WebviewController>,
            Arc::clone(&emitter) as Arc<dyn super::AiEventEmitter>,
        );

        Some(TestAiHarness {
            service,
            repo,
            browser_repo,
            security,
            llm,
            emitter,
            webview,
        })
    }

    #[tokio::test]
    async fn 단일세션_자동보호_일회허용_스트리밍_및_비전라우팅_복귀를_검증한다() {
        let Some(h) = setup_ai_harness(0).await else {
            panic!("하네스 생성 실패");
        };

        let Ok((session, configured, autonomous)) = h.service.get_active_session().await else {
            panic!("세션 조회 실패");
        };
        assert!(configured);
        assert!(!autonomous);
        assert_eq!(h.service.set_autonomous_mode(true).await, Ok(true));

        let Ok(pay_tab) = h
            .browser_repo
            .create_tab("https://pay.example.com/checkout", "결제", true)
            .await
        else {
            panic!("탭 생성 실패");
        };

        // 1) 민감 페이지 Auto-Pause -> Protected 상태, LLM 호출 0회
        assert!(h
            .service
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: pay_tab.id.clone(),
                text: "이 페이지 요약해 줘".to_string(),
                skip_interview: Some(true),
                ..Default::default()
            })
            .await
            .is_ok());
        sleep(Duration::from_millis(80)).await;
        assert!(h
            .emitter
            .statuses
            .lock()
            .map(|v| v.iter().any(|s| s.overlay_state == "Protected"))
            .unwrap_or(false));
        assert_eq!(h.llm.recorded_inputs.lock().map(|v| v.len()).unwrap_or(99), 0);

        // 2) [1회 허용] + 시각 키워드 -> 일회성 Gemini 비전 전환, 다음 턴 기본 복귀
        assert_eq!(h.service.grant_sensitive_override(&pay_tab.id).await, Ok(true));
        if let Ok(mut dom_map) = h.webview.mock_dom_by_tab.lock() {
            dom_map.insert(
                pay_tab.id.clone(),
                RawDomContext {
                    url: "https://pay.example.com/checkout".to_string(),
                    title: "결제".to_string(),
                    body_text: "충분한 본문 내용입니다. ".repeat(15),
                    ..Default::default()
                },
            );
        }
        assert!(h
            .service
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: pay_tab.id.clone(),
                text: "이 화면 스크린샷 설명해 줘".to_string(),
                skip_interview: Some(true),
                ..Default::default()
            })
            .await
            .is_ok());
        sleep(Duration::from_millis(120)).await;
        assert!(h
            .emitter
            .statuses
            .lock()
            .map(|v| v.iter().any(|s| s.switched_model.is_some()))
            .unwrap_or(false));

        // 3) 일반 탭에서 일반 질문 시 기본 모델로 복귀
        let Ok(normal_tab) = h
            .browser_repo
            .create_tab("https://docs.example.com", "문서", true)
            .await
        else {
            panic!("일반 탭 생성 실패");
        };
        if let Ok(mut dom_map) = h.webview.mock_dom_by_tab.lock() {
            dom_map.insert(
                normal_tab.id.clone(),
                RawDomContext {
                    url: "https://docs.example.com".to_string(),
                    title: "문서".to_string(),
                    body_text: "일반 텍스트 본문입니다. ".repeat(20),
                    ..Default::default()
                },
            );
        }
        assert!(h
            .service
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: normal_tab.id.clone(),
                text: "핵심 내용 알려줘".to_string(),
                skip_interview: Some(true),
                ..Default::default()
            })
            .await
            .is_ok());
        sleep(Duration::from_millis(120)).await;
        let last_provider = h
            .llm
            .recorded_inputs
            .lock()
            .ok()
            .and_then(|v| v.last().map(|i| i.provider_type));
        assert_eq!(last_provider, Some(crate::clients::llm::ProviderType::OpenaiCompat));
    }

    #[tokio::test]
    async fn 인터뷰_플랜모드_중단상태보존_및_압축재시도를_검증한다() {
        let Some(h) = setup_ai_harness(0).await else {
            panic!("하네스 생성 실패");
        };
        let Ok((session, _, _)) = h.service.get_active_session().await else {
            panic!("세션 조회 실패");
        };
        let Ok(tab) = h
            .browser_repo
            .create_tab("https://work.example.com", "작업", true)
            .await
        else {
            panic!("탭 생성 실패");
        };

        // 1) 선택적 인터뷰 + @plan 플랜 모드(수정 -> 부분 단계 실행)
        let Ok((task_id, _)) = h
            .service
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: tab.id.clone(),
                text: "@plan 정리해줘".to_string(),
                skip_interview: Some(false),
                plan_mode: Some(true),
                ..Default::default()
            })
            .await
        else {
            panic!("메시지 전송 실패");
        };

        sleep(Duration::from_millis(50)).await;
        let mut answers = HashMap::new();
        answers.insert("scope".to_string(), "summary".to_string());
        assert_eq!(h.service.submit_interview(&task_id, answers).await, Ok(true));

        sleep(Duration::from_millis(50)).await;
        assert_eq!(
            h.service
                .resolve_plan(&task_id, "revise", None, Some("표로 요약".to_string()))
                .await,
            Ok(true)
        );
        sleep(Duration::from_millis(50)).await;
        assert_eq!(
            h.service
                .resolve_plan(&task_id, "execute", Some(vec!["step-1".to_string()]), None)
                .await,
            Ok(true)
        );
        sleep(Duration::from_millis(120)).await;

        assert!(h
            .emitter
            .plan_steps
            .lock()
            .map(|v| v.iter().any(|s| s.step_id == "step-2" && s.status == "skipped"))
            .unwrap_or(false));

        // 2) 컨텍스트 초과 시 1회 압축 재시도 성공
        h.llm.push_next_error(AppError::ai_inline_context_exceeded());
        assert!(h
            .service
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: tab.id.clone(),
                text: "다시 요약해 줘".to_string(),
                skip_interview: Some(true),
                plan_mode: Some(false),
                ..Default::default()
            })
            .await
            .is_ok());
        sleep(Duration::from_millis(120)).await;
        assert!(h
            .emitter
            .finished
            .lock()
            .map(|v| v.last().is_some_and(|f| f.outcome == "completed"))
            .unwrap_or(false));

        // 3) 401 인증 오류 시 open_settings 인라인 에러 반환
        h.llm.push_next_error(AppError::ai_inline_unauthorized());
        assert!(h
            .service
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: tab.id.clone(),
                text: "인증 테스트".to_string(),
                skip_interview: Some(true),
                plan_mode: Some(false),
                ..Default::default()
            })
            .await
            .is_ok());
        sleep(Duration::from_millis(100)).await;
        assert!(h
            .emitter
            .finished
            .lock()
            .map(|v| v.last().is_some_and(|f| {
                f.inline_error
                    .as_ref()
                    .is_some_and(|e| e.code == "AI_INLINE_UNAUTHORIZED" && e.action_type.as_deref() == Some("open_settings"))
            }))
            .unwrap_or(false));
    }

    #[tokio::test]
    async fn 단일_취소토큰_중단시_부분응답이_db에_보존된다() {
        let Some(h) = setup_ai_harness(40).await else {
            panic!("하네스 생성 실패");
        };
        h.llm.set_stream_chunks(vec![
            "첫번째 ".to_string(),
            "두번째 ".to_string(),
            "세번째 ".to_string(),
            "네번째".to_string(),
        ]);

        let Ok((session, _, _)) = h.service.get_active_session().await else {
            panic!("세션 조회 실패");
        };
        let Ok(tab) = h
            .browser_repo
            .create_tab("https://abort.example.com", "중단", true)
            .await
        else {
            panic!("탭 생성 실패");
        };

        let Ok((task_id, _)) = h
            .service
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: tab.id.clone(),
                text: "길게 설명해 줘".to_string(),
                skip_interview: Some(true),
                plan_mode: Some(false),
                ..Default::default()
            })
            .await
        else {
            panic!("메시지 전송 실패");
        };

        sleep(Duration::from_millis(65)).await;
        assert_eq!(h.service.abort_task(&task_id).await, Ok(true));
        sleep(Duration::from_millis(60)).await;

        let msgs = h.repo.list_messages(&session.id).await.unwrap_or_default();
        assert!(msgs.iter().any(|m| m.role == "assistant" && m.is_aborted));
        assert!(h
            .emitter
            .finished
            .lock()
            .map(|v| v.last().is_some_and(|f| f.outcome == "aborted"))
            .unwrap_or(false));
    }

    #[tokio::test]
    async fn 본문_200자미만_비전전환_및_단일세션_이력전달을_검증한다() {
        let Some(h) = setup_ai_harness(0).await else {
            panic!("하네스 생성 실패");
        };
        let Ok((session, _, _)) = h.service.get_active_session().await else {
            panic!("세션 조회 실패");
        };
        let Ok(tab) = h
            .browser_repo
            .create_tab("https://chart.example.com", "차트", true)
            .await
        else {
            panic!("탭 생성 실패");
        };
        if let Ok(mut dom_map) = h.webview.mock_dom_by_tab.lock() {
            dom_map.insert(
                tab.id.clone(),
                RawDomContext {
                    url: "https://chart.example.com".to_string(),
                    title: "차트".to_string(),
                    body_text: "짧은 본문".to_string(),
                    is_visual_limit: true,
                    ..Default::default()
                },
            );
        }

        // 1턴: dom_limit 기반 비전 전환
        assert!(h
            .service
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: tab.id.clone(),
                text: "설명해 줘".to_string(),
                skip_interview: Some(true),
                ..Default::default()
            })
            .await
            .is_ok());
        sleep(Duration::from_millis(120)).await;
        assert!(h
            .emitter
            .statuses
            .lock()
            .map(|v| v.iter().any(|s| {
                s.overlay_state == "StreamingOverlay"
                    && s.switched_model
                        .as_ref()
                        .is_some_and(|m| m.reason == "dom_limit")
            }))
            .unwrap_or(false));

        // 2턴: 동일 세션의 이전 대화 이력이 LLM messages에 포함됨
        assert!(h
            .service
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: tab.id.clone(),
                text: "이어서 질문".to_string(),
                skip_interview: Some(true),
                ..Default::default()
            })
            .await
            .is_ok());
        sleep(Duration::from_millis(120)).await;
        let last_msg_count = h
            .llm
            .recorded_inputs
            .lock()
            .ok()
            .and_then(|v| v.last().map(|i| i.messages.len()))
            .unwrap_or(0);
        assert!(last_msg_count >= 3);
    }

    #[tokio::test]
    async fn 속도제한_타임아웃_및_컨텍스트_2차초과_중단을_검증한다() {
        let Some(h) = setup_ai_harness(0).await else {
            panic!("하네스 생성 실패");
        };
        let Ok((session, _, _)) = h.service.get_active_session().await else {
            panic!("세션 조회 실패");
        };
        let Ok(tab) = h
            .browser_repo
            .create_tab("https://docs.example.com", "문서", true)
            .await
        else {
            panic!("탭 생성 실패");
        };

        // 1) 429 Rate Limited -> retry
        h.llm.push_next_error(AppError::ai_inline_rate_limited());
        assert!(h
            .service
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: tab.id.clone(),
                text: "429 테스트".to_string(),
                skip_interview: Some(true),
                ..Default::default()
            })
            .await
            .is_ok());
        sleep(Duration::from_millis(100)).await;
        assert!(h
            .emitter
            .finished
            .lock()
            .map(|v| v.last().is_some_and(|f| f.inline_error.as_ref().is_some_and(|e| {
                e.code == "AI_INLINE_RATE_LIMITED" && e.action_type.as_deref() == Some("retry")
            })))
            .unwrap_or(false));

        // 2) 30초 Timeout -> retry
        h.llm.push_next_error(AppError::ai_inline_timeout());
        assert!(h
            .service
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: tab.id.clone(),
                text: "타임아웃 테스트".to_string(),
                skip_interview: Some(true),
                ..Default::default()
            })
            .await
            .is_ok());
        sleep(Duration::from_millis(100)).await;
        assert!(h
            .emitter
            .finished
            .lock()
            .map(|v| v.last().is_some_and(|f| f.inline_error.as_ref().is_some_and(|e| {
                e.code == "AI_INLINE_TIMEOUT" && e.action_type.as_deref() == Some("retry")
            })))
            .unwrap_or(false));

        // 3) 컨텍스트 초과 2회 연속 -> ErrorOrAborted + AI_INLINE_CONTEXT_EXCEEDED
        h.llm.push_next_error(AppError::ai_inline_context_exceeded());
        h.llm.push_next_error(AppError::ai_inline_context_exceeded());
        assert!(h
            .service
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: tab.id.clone(),
                text: "2차 초과 테스트".to_string(),
                skip_interview: Some(true),
                ..Default::default()
            })
            .await
            .is_ok());
        sleep(Duration::from_millis(120)).await;
        assert!(h
            .emitter
            .statuses
            .lock()
            .map(|v| v.last().is_some_and(|s| s.overlay_state == "ErrorOrAborted"))
            .unwrap_or(false));
        assert!(h
            .emitter
            .finished
            .lock()
            .map(|v| v.last().is_some_and(|f| f.inline_error.as_ref().is_some_and(|e| {
                e.code == "AI_INLINE_CONTEXT_EXCEEDED"
            })))
            .unwrap_or(false));
    }

    #[tokio::test]
    async fn 일회허용_타탭_비재사용_및_멘션탭_차단도메인_거부를_검증한다() {
        let Some(h) = setup_ai_harness(0).await else {
            panic!("하네스 생성 실패");
        };
        let Ok((session, _, _)) = h.service.get_active_session().await else {
            panic!("세션 조회 실패");
        };
        let Ok(tab_a) = h
            .browser_repo
            .create_tab("https://pay.example.com/a", "결제A", true)
            .await
        else {
            panic!("탭A 생성 실패");
        };
        let Ok(tab_b) = h
            .browser_repo
            .create_tab("https://pay.example.com/b", "결제B", false)
            .await
        else {
            panic!("탭B 생성 실패");
        };

        assert_eq!(h.service.grant_sensitive_override(&tab_a.id).await, Ok(true));
        // tab_a 토큰은 tab_b에서 재사용 불가
        assert!(h
            .service
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: tab_b.id.clone(),
                text: "결제B 요약".to_string(),
                skip_interview: Some(true),
                ..Default::default()
            })
            .await
            .is_ok());
        sleep(Duration::from_millis(80)).await;
        assert!(h
            .emitter
            .statuses
            .lock()
            .map(|v| v.iter().any(|s| s.tab_id == tab_b.id && s.overlay_state == "Protected"))
            .unwrap_or(false));

        // 멘션 탭이 차단 도메인에 속하면 SECURITY_TOAST_BLOCKED_DOMAIN으로 거부
        assert!(h
            .security
            .upsert_blocked_domain("secret.example.com", true)
            .await
            .is_ok());
        let Ok(normal_tab) = h
            .browser_repo
            .create_tab("https://normal.example.com", "일반", true)
            .await
        else {
            panic!("일반 탭 생성 실패");
        };
        let Ok(blocked_tab) = h
            .browser_repo
            .create_tab("https://secret.example.com/page", "차단", false)
            .await
        else {
            panic!("차단 탭 생성 실패");
        };
        assert!(h
            .service
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: normal_tab.id.clone(),
                text: "@탭 비교해 줘".to_string(),
                mentioned_tab_ids: Some(vec![blocked_tab.id.clone()]),
                skip_interview: Some(true),
                ..Default::default()
            })
            .await
            .is_ok());
        sleep(Duration::from_millis(80)).await;
        assert!(h
            .emitter
            .finished
            .lock()
            .map(|v| v.last().is_some_and(|f| f.inline_error.as_ref().is_some_and(|e| {
                e.code == "SECURITY_TOAST_BLOCKED_DOMAIN"
            })))
            .unwrap_or(false));
    }

    struct AbortAtStep2Executor;

    #[async_trait]
    impl ToolLoopExecutor for AbortAtStep2Executor {
        async fn execute_plan_steps(
            &self,
            _task_id: &str,
            _steps: &[AiPlanStepDto],
            _cancel_rx: watch::Receiver<bool>,
            _emitter: Arc<dyn super::AiEventEmitter>,
        ) -> AppResult<PlanExecutionOutcome> {
            Ok(PlanExecutionOutcome {
                completed: false,
                stopped_step_id: Some("step-2".to_string()),
                blocker_prompt: None,
            })
        }
    }

    #[tokio::test]
    async fn 플랜_취소_및_중단시_stopped_step_id_보존을_검증한다() {
        let Some(h) = setup_ai_harness(0).await else {
            panic!("하네스 생성 실패");
        };
        let Ok((session, _, _)) = h.service.get_active_session().await else {
            panic!("세션 조회 실패");
        };
        let Ok(tab) = h
            .browser_repo
            .create_tab("https://work.example.com", "작업", true)
            .await
        else {
            panic!("탭 생성 실패");
        };

        // 1) 플랜 cancel 분기
        let Ok((cancel_tid, _)) = h
            .service
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: tab.id.clone(),
                text: "@plan 취소 테스트".to_string(),
                skip_interview: Some(true),
                plan_mode: Some(true),
                ..Default::default()
            })
            .await
        else {
            panic!("전송 실패");
        };
        sleep(Duration::from_millis(50)).await;
        assert_eq!(
            h.service.resolve_plan(&cancel_tid, "cancel", None, None).await,
            Ok(true)
        );
        sleep(Duration::from_millis(60)).await;
        assert!(h
            .emitter
            .finished
            .lock()
            .map(|v| v.last().is_some_and(|f| f.outcome == "aborted" && f.stopped_step_id.is_none()))
            .unwrap_or(false));

        // 2) 플랜 실행 중 중단 시 stoppedStepId 보존
        let service_with_abort = AiAgentService {
            tool_executor: Arc::new(AbortAtStep2Executor),
            ..h.service
        };
        let Ok((abort_tid, _)) = service_with_abort
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: tab.id.clone(),
                text: "@plan 중단 지점 테스트".to_string(),
                skip_interview: Some(true),
                plan_mode: Some(true),
                ..Default::default()
            })
            .await
        else {
            panic!("전송 실패");
        };
        sleep(Duration::from_millis(50)).await;
        assert_eq!(
            service_with_abort
                .resolve_plan(&abort_tid, "execute", None, None)
                .await,
            Ok(true)
        );
        sleep(Duration::from_millis(80)).await;
        assert!(h
            .emitter
            .finished
            .lock()
            .map(|v| v.last().is_some_and(|f| {
                f.outcome == "aborted" && f.stopped_step_id.as_deref() == Some("step-2")
            }))
            .unwrap_or(false));
    }

    #[tokio::test]
    async fn 금지_도구_범위외_탭전환_차단_및_hitl_강제승인과_외부개입_정리를_검증한다() {
        let Some(h) = setup_ai_harness(0).await else {
            panic!("하네스 생성 실패");
        };
        let Ok((session, _, _)) = h.service.get_active_session().await else {
            panic!("세션 조회 실패");
        };
        let Ok(tab) = h
            .browser_repo
            .create_tab("https://shop.example.com", "쇼핑", true)
            .await
        else {
            panic!("탭 생성 실패");
        };
        let Ok(other_tab) = h
            .browser_repo
            .create_tab("https://other.example.com", "다른탭", false)
            .await
        else {
            panic!("다른 탭 생성 실패");
        };

        // 1) 금지 도구(eval) -> SECURITY_TOAST_FORBIDDEN_TOOL
        h.llm.set_stream_chunks(vec![
            r#"{"tool":"eval","args":{"code":"alert(1)"}}"#.to_string(),
        ]);
        assert!(h
            .service
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: tab.id.clone(),
                text: "스크립트 실행".to_string(),
                skip_interview: Some(true),
                ..Default::default()
            })
            .await
            .is_ok());
        sleep(Duration::from_millis(200)).await;
        assert!(h
            .emitter
            .finished
            .lock()
            .map(|v| v.last().is_some_and(|f| {
                f.inline_error
                    .as_ref()
                    .is_some_and(|e| e.code == "SECURITY_TOAST_FORBIDDEN_TOOL")
            }))
            .unwrap_or(false));

        // 2) @탭 범위 외 switch_tab -> SECURITY_TOAST_FORBIDDEN_TOOL
        h.llm.set_stream_chunks(vec![format!(
            r#"{{"tool":"switch_tab","args":{{"tabId":"{}"}}}}"#,
            other_tab.id
        )]);
        assert!(h
            .service
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: tab.id.clone(),
                text: "다른 탭으로 이동".to_string(),
                skip_interview: Some(true),
                ..Default::default()
            })
            .await
            .is_ok());
        sleep(Duration::from_millis(200)).await;
        assert!(h
            .emitter
            .finished
            .lock()
            .map(|v| v.last().is_some_and(|f| {
                f.inline_error
                    .as_ref()
                    .is_some_and(|e| e.code == "SECURITY_TOAST_FORBIDDEN_TOOL")
            }))
            .unwrap_or(false));

        // 3) 4단계 금전/불가역(결제하기) -> 자율 실행 모드에서도 강제 HITL + 외부 개입 시 일괄 정리
        assert_eq!(h.service.set_autonomous_mode(true).await, Ok(true));
        h.llm.set_stream_chunks(vec![
            r#"{"tool":"click_element","args":{"aiId":"ai-1","label":"결제하기","x":120,"y":240}}"#
                .to_string(),
        ]);
        let Ok((hitl_tid, _)) = h
            .service
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: tab.id.clone(),
                text: "결제 진행해 줘".to_string(),
                skip_interview: Some(true),
                ..Default::default()
            })
            .await
        else {
            panic!("전송 실패");
        };
        sleep(Duration::from_millis(80)).await;
        assert!(h
            .emitter
            .hitl_approvals
            .lock()
            .map(|v| v.last().is_some_and(|a| a.forced_by_security))
            .unwrap_or(false));

        // 승인 카드 바깥 웹뷰 직접 입력 -> hitl:aborted_by_user + 오버레이 정리
        h.service
            .notify_hitl_aborted_by_user(&tab.id, &hitl_tid, "webview_input")
            .await;
        sleep(Duration::from_millis(60)).await;
        assert!(h
            .emitter
            .hitl_aborts
            .lock()
            .map(|v| v.last().is_some_and(|a| a.trigger == "webview_input"))
            .unwrap_or(false));
        assert!(h
            .webview
            .cleared_overlay_tabs
            .lock()
            .map(|v| v.contains(&tab.id))
            .unwrap_or(false));
    }

    #[tokio::test]
    async fn dom_2회_재탐색_비전_1회_폴백_실패시_tool_failed를_반환한다() {
        let Some(h) = setup_ai_harness(0).await else {
            panic!("하네스 생성 실패");
        };
        let Ok((session, _, _)) = h.service.get_active_session().await else {
            panic!("세션 조회 실패");
        };
        let Ok(tab) = h
            .browser_repo
            .create_tab("https://app.example.com", "앱", true)
            .await
        else {
            panic!("탭 생성 실패");
        };
        assert_eq!(h.service.set_autonomous_mode(true).await, Ok(true));

        // 초기 시도 + DOM 재탐색 2회 + 비전 좌표 폴백 1회 = 총 4회 실패 -> AI_INLINE_TOOL_FAILED
        if let Ok(mut queue) = h.webview.mock_action_results.lock() {
            for _ in 0..4 {
                queue.push(crate::clients::webview::DomActionResult {
                    ok: false,
                    error: Some("요소 미발견".to_string()),
                    ..Default::default()
                });
            }
        }
        h.llm.set_stream_chunks(vec![
            r#"{"tool":"click_element","args":{"aiId":"ai-99","label":"다음"}}"#.to_string(),
        ]);

        let Ok((fb_tid, _)) = h
            .service
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: tab.id.clone(),
                text: "다음 버튼 클릭해 줘".to_string(),
                skip_interview: Some(true),
                ..Default::default()
            })
            .await
        else {
            panic!("전송 실패");
        };
        sleep(Duration::from_millis(80)).await;
        let aid = h
            .emitter
            .hitl_approvals
            .lock()
            .ok()
            .and_then(|v| v.last().map(|a| a.action_id.clone()))
            .unwrap_or_default();
        assert!(!aid.is_empty());
        assert_eq!(
            h.service
                .resolve_hitl_action(&fb_tid, &aid, "approve", None, None)
                .await,
            Ok(true)
        );
        sleep(Duration::from_millis(100)).await;

        assert_eq!(
            h.webview.recorded_actions.lock().map(|v| v.len()).unwrap_or(0),
            4
        );
        assert!(h
            .emitter
            .finished
            .lock()
            .map(|v| v.last().is_some_and(|f| {
                f.inline_error
                    .as_ref()
                    .is_some_and(|e| e.code == "AI_INLINE_TOOL_FAILED")
            }))
            .unwrap_or(false));
    }

    #[tokio::test]
    async fn 일반_10스텝상한_외부도메인_강제승인_및_비민감_type_text_검증을_확인한다() {
        let Some(h) = setup_ai_harness(0).await else {
            panic!("하네스 생성 실패");
        };
        let Ok((session, _, _)) = h.service.get_active_session().await else {
            panic!("세션 조회 실패");
        };
        let Ok(tab) = h
            .browser_repo
            .create_tab("https://docs.example.com", "문서", true)
            .await
        else {
            panic!("탭 생성 실패");
        };

        // 1) 비민감 type_text HITL 수정 입력 + actionId 불일치 거부 + DOM Diff 첨부
        if let Ok(mut dom_map) = h.webview.mock_dom_by_tab.lock() {
            dom_map.insert(
                tab.id.clone(),
                crate::clients::webview::RawDomContext {
                    url: "https://docs.example.com".to_string(),
                    title: "문서".to_string(),
                    body_text: "검색 페이지".to_string(),
                    elements: vec![crate::clients::webview::RawDomElement {
                        ai_id: "ai-search".to_string(),
                        tag: "input".to_string(),
                        role: Some("searchbox".to_string()),
                        input_type: Some("text".to_string()),
                        label: Some("검색어".to_string()),
                    }],
                    ..Default::default()
                },
            );
        }
        h.llm.push_next_response(vec![
            r#"{"tool":"type_text","args":{"aiId":"ai-search","text":"초기값"}}"#.to_string(),
        ]);
        h.llm.push_next_response(vec!["입력 완료했습니다.".to_string()]);

        let Ok((tid1, _)) = h
            .service
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: tab.id.clone(),
                text: "검색해 줘".to_string(),
                skip_interview: Some(true),
                ..Default::default()
            })
            .await
        else {
            panic!("전송 실패");
        };
        sleep(Duration::from_millis(80)).await;
        let aid1 = h
            .emitter
            .hitl_approvals
            .lock()
            .ok()
            .and_then(|v| v.last().map(|a| a.action_id.clone()))
            .unwrap_or_default();
        // 잘못된 actionId 거부
        assert_eq!(
            h.service
                .resolve_hitl_action(&tid1, "wrong-id", "approve", None, None)
                .await,
            Ok(false)
        );
        // 수정된 텍스트로 승인
        assert_eq!(
            h.service
                .resolve_hitl_action(&tid1, &aid1, "approve", Some("수정검색어".to_string()), None)
                .await,
            Ok(true)
        );
        sleep(Duration::from_millis(500)).await;

        let last_inputs = h.llm.recorded_inputs.lock().ok().and_then(|v| v.last().cloned());
        assert!(last_inputs.is_some_and(|i| i
            .messages
            .iter()
            .any(|m| m.content.contains("입력 글자 수: 5"))));

        // 2) 무단 외부 도메인 이동 -> 자율 실행에서도 강제 HITL -> 거절 사유 반환
        assert_eq!(h.service.set_autonomous_mode(true).await, Ok(true));
        h.llm.push_next_response(vec![
            r#"{"tool":"navigate","args":{"url":"https://evil.example.org/phish"}}"#.to_string(),
        ]);
        h.llm.push_next_response(vec!["거절되어 중단했습니다.".to_string()]);
        let Ok((tid2, _)) = h
            .service
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: tab.id.clone(),
                text: "외부로 이동".to_string(),
                skip_interview: Some(true),
                ..Default::default()
            })
            .await
        else {
            panic!("전송 실패");
        };
        sleep(Duration::from_millis(80)).await;
        let aid2 = h
            .emitter
            .hitl_approvals
            .lock()
            .ok()
            .and_then(|v| v.last().filter(|a| a.forced_by_security).map(|a| a.action_id.clone()))
            .unwrap_or_default();
        assert!(!aid2.is_empty());
        assert_eq!(
            h.service
                .resolve_hitl_action(
                    &tid2,
                    &aid2,
                    "reject",
                    None,
                    Some("신뢰할 수 없는 도메인".to_string())
                )
                .await,
            Ok(true)
        );
        sleep(Duration::from_millis(80)).await;
        assert!(h
            .llm
            .recorded_inputs
            .lock()
            .ok()
            .and_then(|v| v.last().cloned())
            .is_some_and(|i| i
                .messages
                .iter()
                .any(|m| m.content.contains("신뢰할 수 없는 도메인"))));

        // 3) 일반 10스텝 상한 도달 -> AI_INLINE_MAX_STEPS_REACHED
        for _ in 0..11 {
            h.llm.push_next_response(vec![
                r#"{"tool":"scroll","args":{"deltaY":200}}"#.to_string(),
            ]);
        }
        assert!(h
            .service
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: tab.id.clone(),
                text: "계속 스크롤".to_string(),
                skip_interview: Some(true),
                ..Default::default()
            })
            .await
            .is_ok());
        sleep(Duration::from_millis(700)).await;
        assert!(h
            .emitter
            .finished
            .lock()
            .map(|v| v.last().is_some_and(|f| {
                f.inline_error
                    .as_ref()
                    .is_some_and(|e| e.code == "AI_INLINE_MAX_STEPS_REACHED")
            }))
            .unwrap_or(false));
    }

    #[tokio::test]
    async fn wait_for_중단_플랜_돌발상황_인터뷰복구_및_탭전환_보안을_검증한다() {
        let Some(h) = setup_ai_harness(0).await else {
            panic!("하네스 생성 실패");
        };
        let Ok((session, _, _)) = h.service.get_active_session().await else {
            panic!("세션 조회 실패");
        };
        let Ok(tab) = h
            .browser_repo
            .create_tab("https://shop.example.com", "쇼핑", true)
            .await
        else {
            panic!("탭 생성 실패");
        };
        let Ok(pay_tab) = h
            .browser_repo
            .create_tab("https://pay.example.com/checkout", "결제", false)
            .await
        else {
            panic!("결제 탭 생성 실패");
        };

        // 1) wait_for 대기 중 ai_abort_task 즉시 중단
        if let Ok(mut d) = h.webview.mock_action_delay_ms.lock() {
            *d = 400;
        }
        h.llm.push_next_response(vec![
            r#"{"tool":"wait_for","args":{"text":"완료","timeoutMs":5000}}"#.to_string(),
        ]);
        let Ok((wait_tid, _)) = h
            .service
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: tab.id.clone(),
                text: "로딩 대기".to_string(),
                skip_interview: Some(true),
                ..Default::default()
            })
            .await
        else {
            panic!("전송 실패");
        };
        sleep(Duration::from_millis(60)).await;
        assert_eq!(h.service.abort_task(&wait_tid).await, Ok(true));
        sleep(Duration::from_millis(60)).await;
        assert!(h
            .emitter
            .finished
            .lock()
            .map(|v| v.last().is_some_and(|f| f.outcome == "aborted"))
            .unwrap_or(false));
        if let Ok(mut d) = h.webview.mock_action_delay_ms.lock() {
            *d = 0;
        }

        // 2) switch_tab으로 민감 탭 이동 시 Protected 상태 유지 (ErrorOrAborted 덮어쓰기 금지)
        h.llm.push_next_response(vec![format!(
            r#"{{"tool":"switch_tab","args":{{"tabId":"{}"}}}}"#,
            pay_tab.id
        )]);
        assert!(h
            .service
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: tab.id.clone(),
                text: "@결제 탭으로 이동".to_string(),
                mentioned_tab_ids: Some(vec![pay_tab.id.clone()]),
                skip_interview: Some(true),
                ..Default::default()
            })
            .await
            .is_ok());
        sleep(Duration::from_millis(80)).await;
        assert!(h
            .emitter
            .statuses
            .lock()
            .map(|v| v.last().is_some_and(|s| s.overlay_state == "Protected"))
            .unwrap_or(false));

        // 3) @plan 실행 중 돌발 차단 화면(품절) -> unexpected_blocker 인터뷰 복구 후 완료
        assert_eq!(h.service.set_autonomous_mode(true).await, Ok(true));
        if let Ok(mut ov) = h.webview.mock_dom_diff_override.lock() {
            *ov = Some(crate::clients::webview::DomDiffSummary {
                url_changed: false,
                new_alerts: vec!["품절된 상품입니다.".to_string()],
                focus_changed: false,
                summary: "알림 출현(품절)".to_string(),
            });
        }
        h.llm.push_next_response(vec![
            r#"{"tool":"click_element","args":{"aiId":"ai-buy","label":"담기"}}"#.to_string(),
        ]);
        h.llm.push_next_response(vec!["대안 상품으로 안내해 드렸습니다.".to_string()]);
        let Ok((plan_tid, _)) = h
            .service
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: tab.id.clone(),
                text: "@plan 상품 담아줘".to_string(),
                skip_interview: Some(true),
                plan_mode: Some(true),
                ..Default::default()
            })
            .await
        else {
            panic!("전송 실패");
        };
        sleep(Duration::from_millis(50)).await;
        assert_eq!(
            h.service.resolve_plan(&plan_tid, "execute", None, None).await,
            Ok(true)
        );
        sleep(Duration::from_millis(500)).await;
        assert!(h
            .emitter
            .interviews
            .lock()
            .map(|v| v
                .last()
                .is_some_and(|i| i.reason.as_deref() == Some("unexpected_blocker")))
            .unwrap_or(false));
        let mut ans = HashMap::new();
        ans.insert("recovery".to_string(), "continue".to_string());
        assert_eq!(h.service.submit_interview(&plan_tid, ans).await, Ok(true));
        sleep(Duration::from_millis(120)).await;
        assert!(h
            .emitter
            .finished
            .lock()
            .map(|v| v.last().is_some_and(|f| f.outcome == "completed"))
            .unwrap_or(false));
    }

    #[tokio::test]
    async fn select_option_수정_도구모음_dom_diff_첨부_및_플랜_20스텝_중단_stopped_step_id를_검증한다() {
        let Some(h) = setup_ai_harness(0).await else {
            panic!("하네스 생성 실패");
        };
        let Ok((session, _, _)) = h.service.get_active_session().await else {
            panic!("세션 조회 실패");
        };
        let Ok(tab) = h
            .browser_repo
            .create_tab("https://form.example.com", "폼", true)
            .await
        else {
            panic!("탭 생성 실패");
        };
        if let Ok(mut dom_map) = h.webview.mock_dom_by_tab.lock() {
            dom_map.insert(
                tab.id.clone(),
                RawDomContext {
                    url: "https://form.example.com".to_string(),
                    title: "폼".to_string(),
                    body_text: "폼 본문입니다".to_string(),
                    elements: vec![crate::clients::webview::RawDomElement {
                        ai_id: "ai-sel".to_string(),
                        tag: "select".to_string(),
                        role: None,
                        input_type: None,
                        label: Some("배송 옵션".to_string()),
                    }],
                    ..Default::default()
                },
            );
        }

        // 1) select_option HITL 수정값 + read_page_text + press_key + wait_for(disappear) + open_new_tab + DOM Diff 첨부
        if let Ok(mut ov) = h.webview.mock_dom_diff_override.lock() {
            *ov = Some(crate::clients::webview::DomDiffSummary {
                url_changed: true,
                new_alerts: vec!["옵션이 적용되었습니다".to_string()],
                focus_changed: true,
                summary: "URL 변경, 포커스 이동".to_string(),
            });
        }
        h.llm.push_next_response(vec![
            r#"{"tool":"select_option","args":{"aiId":"ai-sel","value":"standard"}}"#.to_string(),
        ]);
        h.llm.push_next_response(vec![
            r#"{"tool":"press_key","args":{"aiId":"ai-sel","key":"Enter"}}"#.to_string(),
        ]);
        h.llm.push_next_response(vec![
            r#"{"tool":"wait_for","args":{"text":"로딩중","disappear":true,"timeoutMs":1000}}"#
                .to_string(),
        ]);
        h.llm.push_next_response(vec![
            r#"{"tool":"read_page_text","args":{}}"#.to_string(),
        ]);
        h.llm.push_next_response(vec![
            r#"{"tool":"open_new_tab","args":{"url":"https://form.example.com/done"}}"#
                .to_string(),
        ]);
        h.llm.push_next_response(vec!["모든 도구 실행 완료".to_string()]);

        let Ok((tid, _)) = h
            .service
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: tab.id.clone(),
                text: "옵션 변경해 줘".to_string(),
                skip_interview: Some(true),
                ..Default::default()
            })
            .await
        else {
            panic!("전송 실패");
        };

        // select_option HITL 승인 (modifiedText -> express)
        sleep(Duration::from_millis(80)).await;
        let aid_sel = h
            .emitter
            .hitl_approvals
            .lock()
            .ok()
            .and_then(|v| v.last().map(|a| a.action_id.clone()))
            .unwrap_or_default();
        assert_eq!(
            h.service
                .resolve_hitl_action(&tid, &aid_sel, "approve", Some("express".to_string()), None)
                .await,
            Ok(true)
        );
        // press_key HITL 승인
        sleep(Duration::from_millis(520)).await;
        let aid_key = h
            .emitter
            .hitl_approvals
            .lock()
            .ok()
            .and_then(|v| v.last().map(|a| a.action_id.clone()))
            .unwrap_or_default();
        assert_eq!(
            h.service
                .resolve_hitl_action(&tid, &aid_key, "approve", None, None)
                .await,
            Ok(true)
        );
        sleep(Duration::from_millis(600)).await;

        assert!(h
            .webview
            .recorded_actions
            .lock()
            .map(|v| {
                v.iter().any(|(_, a)| {
                    a.tool_name == "select_option" && a.value.as_deref() == Some("express")
                }) && v
                    .iter()
                    .any(|(_, a)| a.tool_name == "wait_for" && a.disappear == Some(true))
            })
            .unwrap_or(false));
        assert!(h
            .llm
            .recorded_inputs
            .lock()
            .ok()
            .and_then(|v| v.last().cloned())
            .is_some_and(|i| i
                .messages
                .iter()
                .any(|m| m.content.contains("URL 변경, 포커스 이동"))));

        // 2) @plan 실행 중 2단계에서 중단 시 stoppedStepId == "step-2" 보존
        assert_eq!(h.service.set_autonomous_mode(true).await, Ok(true));
        if let Ok(mut d) = h.webview.mock_action_delay_ms.lock() {
            *d = 250;
        }
        h.llm.push_next_response(vec![
            r#"{"tool":"scroll","args":{"deltaY":100}}"#.to_string(),
        ]);
        h.llm.push_next_response(vec![
            r#"{"tool":"scroll","args":{"deltaY":100}}"#.to_string(),
        ]);
        let Ok((plan_abort_tid, _)) = h
            .service
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: tab.id.clone(),
                text: "@plan 두 단계 실행".to_string(),
                skip_interview: Some(true),
                plan_mode: Some(true),
                ..Default::default()
            })
            .await
        else {
            panic!("전송 실패");
        };
        sleep(Duration::from_millis(50)).await;
        assert_eq!(
            h.service
                .resolve_plan(&plan_abort_tid, "execute", None, None)
                .await,
            Ok(true)
        );
        sleep(Duration::from_millis(330)).await;
        assert_eq!(h.service.abort_task(&plan_abort_tid).await, Ok(true));
        sleep(Duration::from_millis(120)).await;
        assert!(h
            .emitter
            .finished
            .lock()
            .map(|v| v.last().is_some_and(|f| {
                f.outcome == "aborted" && f.stopped_step_id.as_deref() == Some("step-2")
            }))
            .unwrap_or(false));
        assert!(h
            .emitter
            .plan_steps
            .lock()
            .map(|v| v.iter().any(|p| p.step_id == "step-2" && p.status == "aborted"))
            .unwrap_or(false));

        // 3) @plan 20스텝 초과 -> AI_INLINE_MAX_STEPS_REACHED
        if let Ok(mut d) = h.webview.mock_action_delay_ms.lock() {
            *d = 0;
        }
        for _ in 0..21 {
            h.llm.push_next_response(vec![
                r#"{"tool":"scroll","args":{"deltaY":50}}"#.to_string(),
            ]);
        }
        let Ok((plan_max_tid, _)) = h
            .service
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: tab.id.clone(),
                text: "@plan 21스텝 테스트".to_string(),
                skip_interview: Some(true),
                plan_mode: Some(true),
                ..Default::default()
            })
            .await
        else {
            panic!("전송 실패");
        };
        sleep(Duration::from_millis(50)).await;
        assert_eq!(
            h.service
                .resolve_plan(&plan_max_tid, "execute", None, None)
                .await,
            Ok(true)
        );
        sleep(Duration::from_millis(900)).await;
        assert!(h
            .emitter
            .finished
            .lock()
            .map(|v| v.last().is_some_and(|f| {
                f.inline_error
                    .as_ref()
                    .is_some_and(|e| e.code == "AI_INLINE_MAX_STEPS_REACHED")
            }))
            .unwrap_or(false));
    }

    #[tokio::test]
    async fn 단일액션_및_wait_for_타임아웃과_read_page_text_보안을_검증한다() {
        let Some(h) = setup_ai_harness(0).await else {
            panic!("하네스 생성 실패");
        };
        let Ok((session, _, _)) = h.service.get_active_session().await else {
            panic!("세션 조회 실패");
        };
        let Ok(tab) = h
            .browser_repo
            .create_tab("https://slow.example.com", "느린페이지", true)
            .await
        else {
            panic!("탭 생성 실패");
        };
        assert_eq!(h.service.set_autonomous_mode(true).await, Ok(true));

        // 1) wait_for 타임아웃 만료 -> AI_INLINE_TIMEOUT
        if let Ok(mut d) = h.webview.mock_action_delay_ms.lock() {
            *d = 400;
        }
        h.llm.push_next_response(vec![
            r#"{"tool":"wait_for","args":{"text":"완료","timeoutMs":80}}"#.to_string(),
        ]);
        assert!(h
            .service
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: tab.id.clone(),
                text: "대기".to_string(),
                skip_interview: Some(true),
                ..Default::default()
            })
            .await
            .is_ok());
        sleep(Duration::from_millis(300)).await;
        assert!(h
            .emitter
            .finished
            .lock()
            .map(|v| v.last().is_some_and(|f| {
                f.inline_error
                    .as_ref()
                    .is_some_and(|e| e.code == "AI_INLINE_TIMEOUT")
            }))
            .unwrap_or(false));

        // 2) read_page_text 중 민감 입력 필드 감지 시 Protected Auto-Pause
        if let Ok(mut d) = h.webview.mock_action_delay_ms.lock() {
            *d = 0;
        }
        if let Ok(mut dom_map) = h.webview.mock_dom_by_tab.lock() {
            dom_map.insert(
                tab.id.clone(),
                RawDomContext {
                    url: "https://slow.example.com".to_string(),
                    title: "비밀번호".to_string(),
                    body_text: "로그인".to_string(),
                    has_sensitive_input: true,
                    ..Default::default()
                },
            );
        }
        h.llm.push_next_response(vec![
            r#"{"tool":"read_page_text","args":{}}"#.to_string(),
        ]);
        assert!(h
            .service
            .send_message(SendMessageInput {
                session_id: session.id.clone(),
                tab_id: tab.id.clone(),
                text: "본문 읽어줘".to_string(),
                skip_interview: Some(true),
                ..Default::default()
            })
            .await
            .is_ok());
        sleep(Duration::from_millis(100)).await;
        assert!(h
            .emitter
            .statuses
            .lock()
            .map(|v| v.last().is_some_and(|s| s.overlay_state == "Protected"))
            .unwrap_or(false));
    }
}
