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
use crate::clients::webview::{OverlayMode, WebviewController};
use crate::domains::ai_agent::repository::{AiAgentRepository, ChatSessionDto};
use crate::domains::browser::repository::TabDto;
use crate::domains::browser::service::BrowserService;
use crate::domains::context::service::{CollectedTabContext, ContextService};
use crate::domains::security::service::SecurityService;
use crate::domains::settings::service::{AppSettingsPatch, SettingsService};
use crate::shared::error::{AppError, AppResult};
use crate::shared::logger::{log_error, log_info};

const STATIC_SYSTEM_PREFIX: &str = "당신은 Glance 브라우저의 AI 코파일럿 어시스턴트입니다. 사용자의 현재 화면 맥락을 바탕으로 정확하고 간결하게 한국어로 응답하세요.";
const CHUNK_FLUSH_MS: u64 = 40;
const MAX_PLAN_STEPS: usize = 20;
const PLAN_TIMEOUT_SECS: u64 = 180;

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

pub trait AiEventEmitter: Send + Sync {
    fn emit_status_changed(&self, payload: AiStatusChangedEvent);
    fn emit_interview_requested(&self, payload: AiInterviewRequestedEvent);
    fn emit_plan_proposed(&self, payload: AiPlanProposedEvent);
    fn emit_plan_step_updated(&self, payload: AiPlanStepUpdatedEvent);
    fn emit_stream_chunk(&self, payload: AiStreamChunkEvent);
    fn emit_task_finished(&self, payload: AiTaskFinishedEvent);
}

#[derive(Default)]
pub struct MockAiEventEmitter {
    pub statuses: Mutex<Vec<AiStatusChangedEvent>>,
    pub interviews: Mutex<Vec<AiInterviewRequestedEvent>>,
    pub plans: Mutex<Vec<AiPlanProposedEvent>>,
    pub plan_steps: Mutex<Vec<AiPlanStepUpdatedEvent>>,
    pub stream_chunks: Mutex<Vec<AiStreamChunkEvent>>,
    pub finished: Mutex<Vec<AiTaskFinishedEvent>>,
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

/// Unit 4 기본 플랜 단계 실행기(Unit 5에서 10종 도구 루프로 대체).
#[derive(Default)]
pub struct DefaultPlanStepExecutor;

#[async_trait]
impl ToolLoopExecutor for DefaultPlanStepExecutor {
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

            emitter.emit_plan_step_updated(AiPlanStepUpdatedEvent {
                task_id: task_id.to_string(),
                step_id: step.id.clone(),
                status: "running".to_string(),
            });
            emitter.emit_plan_step_updated(AiPlanStepUpdatedEvent {
                task_id: task_id.to_string(),
                step_id: step.id.clone(),
                status: "completed".to_string(),
            });
        }
        Ok(PlanExecutionOutcome {
            completed: true,
            stopped_step_id: None,
            blocker_prompt: None,
        })
    }
}

struct TaskControlRegistry {
    cancel_senders: Mutex<HashMap<String, watch::Sender<bool>>>,
    interview_waiters: Mutex<HashMap<String, oneshot::Sender<HashMap<String, String>>>>,
    plan_waiters: Mutex<HashMap<String, oneshot::Sender<PlanResolution>>>,
}

impl Default for TaskControlRegistry {
    fn default() -> Self {
        Self {
            cancel_senders: Mutex::new(HashMap::new()),
            interview_waiters: Mutex::new(HashMap::new()),
            plan_waiters: Mutex::new(HashMap::new()),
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
            tool_executor: Arc::new(DefaultPlanStepExecutor),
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

        let ctx = PipelineDeps {
            repo: Arc::clone(&self.repo),
            browser: Arc::clone(&self.browser),
            settings: Arc::clone(&self.settings),
            context: Arc::clone(&self.context),
            security: Arc::clone(&self.security),
            keyring: Arc::clone(&self.keyring),
            llm: Arc::clone(&self.llm),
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
    let accumulated = Arc::new(Mutex::new(String::new()));
    let chunk_buffer = Arc::new(Mutex::new(String::new()));

    loop {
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

        let stream_res = deps
            .llm
            .stream_chat(&stream_input, cancel_rx.clone(), delta_cb)
            .await;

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
                let partial = accumulated.lock().map(|g| g.clone()).unwrap_or_default();
                let _ = deps
                    .repo
                    .update_message_result(&assistant_msg.id, &partial, true)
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
                let partial = accumulated.lock().map(|g| g.clone()).unwrap_or_default();
                let _ = deps
                    .repo
                    .update_message_result(&assistant_msg.id, &partial, true)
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
}
