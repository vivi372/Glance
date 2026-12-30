use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tokio::sync::{oneshot, watch};
use uuid::Uuid;

use crate::clients::keyring::KeyringClient;
use crate::clients::llm::LlmClient;
use crate::clients::webview::{HitlCursorCoord, OverlayMode, WebviewController};
use crate::domains::ai_agent::repository::{AiAgentRepository, ChatSessionDto};
use crate::domains::browser::service::BrowserService;
use crate::domains::context::service::ContextService;
use crate::domains::security::service::SecurityService;
use crate::domains::settings::service::{AppSettingsPatch, SettingsService};
use crate::domains::skills::service::SkillService;
use crate::shared::error::{AppError, AppResult};

pub(super) const STATIC_SYSTEM_PREFIX: &str = r#"당신은 Glance 브라우저의 AI 코파일럿 어시스턴트입니다. 사용자의 현재 화면 맥락을 바탕으로 정확하고 간결하게 한국어로 응답하세요.

[응답 및 도구 호출 규칙]
1. 단순 질문, 요약, 번역, 설명 요청에는 도구를 사용하지 말고 곧바로 간결한 한국어 마크다운으로 답변하세요.
2. 웹페이지 조작(검색, 입력, 클릭, 이동, 스크롤 등)이 필요한 요청에는 부가 설명 없이 한 번에 하나의 순수 JSON 객체만 출력하세요:
   {"tool": "<도구명>", "args": { ... }}
   도구 실행 결과(`[도구 실행 결과]`)를 받은 뒤 다음 단계 도구 JSON을 출력하거나 최종 한국어 마크다운 답변으로 마무리하세요.
3. `click_element`, `type_text`, `select_option`은 반드시 제공된 페이지 컨텍스트(`elements`)의 `aiId`(`data-ai-id`) 값을 사용하세요. 동일 출처 `iframe`과 Open Shadow DOM 내부 요소도 동일한 `ai-1`, `ai-2` 형식으로 제공됩니다.
4. 금지 사항: 파일 강제 업로드/다운로드, 클립보드 직접 조작, 임의 JavaScript 실행은 지원하지 않으므로 거부하고 안내하세요.
5. 로그인 필요, CAPTCHA, 품절 등 돌발 차단 화면이 감지되면 임의로 우회하지 말고 사용자에게 상황을 보고하고 대안 선택을 안내하세요.

[사용 가능한 14종 브라우저·스킬 도구]
- navigate: 현재 탭에서 URL 이동 | args: {"url": "https://..."}
- open_ai_popup: 메인 탭을 건드리지 않고 독립 AI 플로팅 PiP 창(`ai_popup`)을 열어 이후 도구 타깃을 팝업으로 전환(자연어로 "팝업에서 찾아줘", "메인 탭 건드리지 말고 조사해줘" 등 요청 시 호출) | args: {"url": "https://..."} (url 생략 시 현재 활성 탭 또는 빈 페이지로 오픈)
- open_new_tab: 새 탭으로 URL 열기 | args: {"url": "https://..."}
- switch_tab: `@탭`으로 연결된 탭으로 전환 | args: {"tabId": "<탭ID>"}
- click_element: DOM 요소 클릭 (DOM 미검출 시에만 x,y 좌표) | args: {"aiId": "<data-ai-id>"} 또는 {"x": 100, "y": 200}
- type_text: 입력란/리치 에디터(`contenteditable`)에 텍스트 입력(`\n` 줄바꿈 지원). `<input>`/`<textarea>`는 기본 덮어쓰기(`replace: true`), 리치 에디터는 기본 이어쓰기(`replace: false`, 전체 교체 시 `"replace": true` 명시) | args: {"aiId": "<data-ai-id>", "text": "입력값"}
- press_key: 키 입력 (`Enter`, `Tab`, `Escape` 등) | args: {"key": "Enter"} (선택: "aiId")
- select_option: 드롭다운(`<select>`) 옵션 선택 | args: {"aiId": "<data-ai-id>", "value": "옵션값"}
- scroll: 화면/요소/상하단 스크롤 (`aiId` → `edge` → `direction`/`amount` 우선순위) | args: {"aiId": "<data-ai-id>"} 또는 {"edge": "top" | "bottom"} 또는 {"direction": "down" | "up", "amount": 500}
- read_page_text: 현재 페이지 텍스트·구조·QA 진단 재수집 | args: {"mode": "viewport" | "article" | "interactive_map" | "qa_diagnostics"} (생략 시 "viewport", `qa_diagnostics`: 콘솔 에러·가로 오버플로우 진단)
- wait_for: 요소/텍스트 출현·소멸 또는 단순 시간 대기 | args: {"aiId": "<data-ai-id>", "timeoutMs": 5000, "disappear": false} (선택: "text"; 단순 시간 대기 시 aiId/text를 생략하고 timeoutMs만 지정)
- go_back: 현재 탭에서 이전 페이지 히스토리로 뒤로 이동 | args: {} (파생 탭에서 원본 탭 복귀 시에는 `go_back` 대신 `switch_tab` 사용)
- get_skill: 저장된 사용자 스킬 본문 또는 전체 목차 조회 | args: {"slug": "<스킬slug>"} (생략 시 전체 스킬 요약 반환). 사용자가 자연어로 스킬 실행을 요청하면 `get_skill`로 본문을 읽어 수행하고, 기존 스킬 수정을 요청하면 `get_skill`로 원문을 먼저 확인한 뒤 수정본으로 `save_skill`을 호출하세요.
- save_skill: 재사용 가능한 작업 루틴을 사용자 스킬로 저장 요청(승인 카드 필요) | args: {"slug": "<영문/한글slug>", "name": "스킬명", "description": "1줄 설명", "prompt": "스킬 프롬프트 본문", "targetUrls": ["https://..."], "usePlanMode": false}"#;
pub(super) const CHUNK_FLUSH_MS: u64 = 40;
pub(super) const MAX_NORMAL_STEPS: usize = 10;
#[allow(dead_code)]
pub(super) const NORMAL_TIMEOUT_SECS: u64 = 90;
pub(super) const MAX_PLAN_STEPS: usize = 20;
#[allow(dead_code)]
pub(super) const PLAN_TIMEOUT_SECS: u64 = 180;
pub(super) const DOM_STABILIZE_MS: u64 = 400;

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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub risk_tier: Option<String>,
    #[serde(default)]
    pub route_to_overlay: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HitlAbortedByUserEvent {
    pub task_id: String,
    pub tab_id: String,
    pub trigger: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSkillSaveRequestedEvent {
    pub task_id: String,
    pub slug: String,
    pub name: String,
    pub description: String,
    pub prompt: String,
    pub target_urls: Vec<String>,
    pub use_plan_mode: bool,
    pub already_exists: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReaderRefineChunkEvent {
    pub request_id: String,
    pub tab_id: String,
    pub delta: String,
    pub trace_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReaderRefineDoneEvent {
    pub request_id: String,
    pub tab_id: String,
    pub trace_id: String,
    pub used_fallback: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notice: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReaderRefineErrorEvent {
    pub request_id: String,
    pub tab_id: String,
    pub trace_id: String,
    pub message: String,
}

pub trait AiEventEmitter: Send + Sync {
    fn emit_status_changed(&self, payload: AiStatusChangedEvent);
    fn emit_interview_requested(&self, payload: AiInterviewRequestedEvent);
    fn emit_skill_save_requested(&self, _payload: AiSkillSaveRequestedEvent) {}
    fn emit_plan_proposed(&self, payload: AiPlanProposedEvent);
    fn emit_plan_step_updated(&self, payload: AiPlanStepUpdatedEvent);
    fn emit_stream_chunk(&self, payload: AiStreamChunkEvent);
    fn emit_task_finished(&self, payload: AiTaskFinishedEvent);
    fn emit_cursor_moved(&self, payload: AiCursorMovedEvent);
    fn emit_tool_step(&self, payload: AiToolStepEvent);
    fn emit_hitl_approval_requested(&self, payload: HitlApprovalRequestedEvent);
    fn emit_hitl_aborted_by_user(&self, payload: HitlAbortedByUserEvent);
    fn emit_reader_refine_chunk(&self, _payload: ReaderRefineChunkEvent) {}
    fn emit_reader_refine_done(&self, _payload: ReaderRefineDoneEvent) {}
    fn emit_reader_refine_error(&self, _payload: ReaderRefineErrorEvent) {}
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
    pub skill_save_requests: Mutex<Vec<AiSkillSaveRequestedEvent>>,
    pub reader_refine_chunks: Mutex<Vec<ReaderRefineChunkEvent>>,
    pub reader_refine_done: Mutex<Vec<ReaderRefineDoneEvent>>,
    pub reader_refine_errors: Mutex<Vec<ReaderRefineErrorEvent>>,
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
    fn emit_skill_save_requested(&self, payload: AiSkillSaveRequestedEvent) {
        if let Ok(mut g) = self.skill_save_requests.lock() {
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

    fn emit_reader_refine_chunk(&self, payload: ReaderRefineChunkEvent) {
        if let Ok(mut g) = self.reader_refine_chunks.lock() {
            g.push(payload);
        }
    }

    fn emit_reader_refine_done(&self, payload: ReaderRefineDoneEvent) {
        if let Ok(mut g) = self.reader_refine_done.lock() {
            g.push(payload);
        }
    }

    fn emit_reader_refine_error(&self, payload: ReaderRefineErrorEvent) {
        if let Ok(mut g) = self.reader_refine_errors.lock() {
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
    pub skill_slug: Option<String>,
    pub use_popup: Option<bool>,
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
    pub auto_approve_reversible: bool,
}

pub(super) struct TaskControlRegistry {
    pub(super) cancel_senders: Mutex<HashMap<String, watch::Sender<bool>>>,
    pub(super) translate_cancel_senders: Mutex<HashMap<String, watch::Sender<bool>>>,
    pub(super) reader_refine_cancel_senders: Mutex<HashMap<String, watch::Sender<bool>>>,
    pub(super) interview_waiters: Mutex<HashMap<String, oneshot::Sender<HashMap<String, String>>>>,
    pub(super) plan_waiters: Mutex<HashMap<String, oneshot::Sender<PlanResolution>>>,
    pub(super) hitl_waiters: Mutex<HashMap<String, (String, oneshot::Sender<HitlResolutionInput>)>>,
    pub(super) skill_save_waiters: Mutex<HashMap<String, oneshot::Sender<bool>>>,
    pub(super) active_tab_by_task: Mutex<HashMap<String, String>>,
    pub(super) execution_mode: Mutex<crate::domains::security::service::ExecutionMode>,
}

impl Default for TaskControlRegistry {
    fn default() -> Self {
        Self {
            cancel_senders: Mutex::new(HashMap::new()),
            translate_cancel_senders: Mutex::new(HashMap::new()),
            reader_refine_cancel_senders: Mutex::new(HashMap::new()),
            interview_waiters: Mutex::new(HashMap::new()),
            plan_waiters: Mutex::new(HashMap::new()),
            hitl_waiters: Mutex::new(HashMap::new()),
            skill_save_waiters: Mutex::new(HashMap::new()),
            active_tab_by_task: Mutex::new(HashMap::new()),
            execution_mode: Mutex::new(crate::domains::security::service::ExecutionMode::Confirm),
        }
    }
}

pub struct AiAgentService {
    repo: Arc<AiAgentRepository>,
    browser: Arc<BrowserService>,
    settings: Arc<SettingsService>,
    context: Arc<ContextService>,
    security: Arc<SecurityService>,
    skills: Arc<SkillService>,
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
        skills: Arc<SkillService>,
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
            skills,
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
        let default_slot = &all_settings.default_provider;
        let is_configured = default_slot.has_api_key
            || self
                .settings
                .get_slot_secret(
                    crate::domains::settings::service::ProviderRole::Default,
                    default_slot.provider_type,
                )
                .await?
                .is_some_and(|k| !k.trim().is_empty());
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

    pub async fn check_tab_translatable(&self, tab_id: &str) -> AppResult<String> {
        let url = translator::ensure_tab_translatable(&self.browser, &self.security, tab_id).await?;
        let all_settings = self.settings.get_all().await?;
        let provider_type = all_settings.default_provider.provider_type;
        let has_key = self
            .settings
            .get_slot_secret(
                crate::domains::settings::service::ProviderRole::Default,
                provider_type,
            )
            .await?
            .is_some_and(|k| !k.trim().is_empty());
        if !has_key {
            return Err(AppError::ai_validation_failed(
                "페이지 번역을 사용하려면 설정 > AI 모델에서 API 키를 먼저 등록해 주세요.",
            ));
        }
        Ok(url)
    }

    pub async fn translate_page_batch(
        &self,
        req: translator::TranslateBatchRequest,
    ) -> AppResult<translator::TranslateBatchResponse> {
        translator::execute_translate_batch(
            &self.browser,
            &self.security,
            &self.settings,
            &self.llm,
            &self.controls,
            req,
        )
        .await
    }

    pub fn cancel_translation_for_tab(&self, tab_id: &str) {
        if let Ok(mut map) = self.controls.translate_cancel_senders.lock() {
            if let Some(tx) = map.remove(tab_id) {
                let _ = tx.send(true);
            }
        }
    }

    pub async fn refine_reader_content(
        &self,
        req: reader_refiner::RefineReaderRequest,
        trace_id: &str,
    ) -> AppResult<reader_refiner::RefineReaderResponse> {
        reader_refiner::execute_refine_reader(
            &self.browser,
            &self.security,
            &self.settings,
            &self.llm,
            &self.emitter,
            &self.controls,
            req,
            trace_id,
        )
        .await
    }

    pub fn cancel_reader_refine(&self, tab_id: &str) {
        if let Ok(mut map) = self.controls.reader_refine_cancel_senders.lock() {
            if let Some(tx) = map.remove(tab_id) {
                let _ = tx.send(true);
            }
        }
    }

    pub async fn set_autonomous_mode(&self, enabled: bool) -> AppResult<bool> {
        let mode = if enabled {
            crate::domains::security::service::ExecutionMode::Autonomous
        } else {
            crate::domains::security::service::ExecutionMode::Confirm
        };
        if let Ok(mut guard) = self.controls.execution_mode.lock() {
            *guard = mode;
        }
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
        if !matches!(decision, "approve" | "approve_auto" | "reject") {
            return Err(AppError::ai_validation_failed(
                "올바르지 않은 승인 결정입니다.",
            ));
        }
        let auto_approve_reversible = decision == "approve_auto";
        let normalized_decision = if auto_approve_reversible {
            "approve"
        } else {
            decision
        };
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
                    decision: normalized_decision.to_string(),
                    modified_text,
                    reject_reason,
                    auto_approve_reversible,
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

    /// 현재 실행 모드(`Confirm` | `Autonomous` | `FullAutoAfk`)를 조회합니다. (앱 재시작 시 항상 `Confirm` 초기화)
    pub fn current_execution_mode(&self) -> crate::domains::security::service::ExecutionMode {
        self.controls
            .execution_mode
            .lock()
            .map(|g| *g)
            .unwrap_or(crate::domains::security::service::ExecutionMode::Confirm)
    }

    /// 3단 실행 모드를 전환합니다. `FullAutoAfk`는 메모리에만 유지되어 재시작 시 `Confirm`으로 복원됩니다.
    pub async fn set_execution_mode(
        &self,
        mode: crate::domains::security::service::ExecutionMode,
    ) -> AppResult<crate::domains::security::service::ExecutionMode> {
        if let Ok(mut guard) = self.controls.execution_mode.lock() {
            *guard = mode;
        }
        let persist_auto = matches!(
            mode,
            crate::domains::security::service::ExecutionMode::Autonomous
        );
        let _ = self
            .settings
            .update(AppSettingsPatch {
                autonomous_default: Some(persist_auto),
                ..Default::default()
            })
            .await;
        Ok(mode)
    }

    pub async fn resolve_skill_save(&self, task_id: &str, approved: bool) -> AppResult<bool> {
        let sender = self
            .controls
            .skill_save_waiters
            .lock()
            .map_err(|_| AppError::internal_toast("스킬 저장 응답을 전달할 수 없습니다."))?
            .remove(task_id);
        if let Some(tx) = sender {
            Ok(tx.send(approved).is_ok())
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
        if sent {
            crate::shared::logger::log_warn(
                task_id,
                "ai_agent::service",
                &format!("taskId={task_id} stage=CancelTokenTriggered reason=abort_task"),
            );
        }

        if let Ok(mut iw) = self.controls.interview_waiters.lock() {
            iw.remove(task_id);
        }
        if let Ok(mut pw) = self.controls.plan_waiters.lock() {
            pw.remove(task_id);
        }
        if let Ok(mut hw) = self.controls.hitl_waiters.lock() {
            hw.remove(task_id);
        }
        if let Ok(mut sw) = self.controls.skill_save_waiters.lock() {
            sw.remove(task_id);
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

    /// 특정 탭의 WebView2 크래시 시 해당 탭에 연결된 활성 AI 작업과 오버레이를 즉시 중단한다.
    pub async fn abort_tasks_for_tab(&self, tab_id: &str) -> Vec<String> {
        let task_ids: Vec<String> = self
            .controls
            .active_tab_by_task
            .lock()
            .map(|guard| {
                guard
                    .iter()
                    .filter(|(_, tid)| tid.as_str() == tab_id)
                    .map(|(task_id, _)| task_id.clone())
                    .collect()
            })
            .unwrap_or_default();

        for task_id in &task_ids {
            let _ = self.abort_task(task_id).await;
        }
        task_ids
    }

    /// 메시지 전송 요청을 검증·저장하고 비동기 AI 파이프라인을 시작합니다.
    pub async fn send_message(&self, mut req: SendMessageInput) -> AppResult<(String, String)> {
        let has_skill = req
            .skill_slug
            .as_deref()
            .is_some_and(|s| !s.trim().is_empty());
        if req.text.trim().is_empty() && !has_skill {
            return Err(AppError::ai_validation_failed("질문 내용을 입력해 주세요."));
        }
        if let Some(ref slug) = req.skill_slug {
            if !slug.trim().is_empty() && self.skills.get_by_slug(slug).is_none() {
                return Err(AppError::ai_validation_failed(format!(
                    "요청한 스킬(@{})을 찾을 수 없습니다.",
                    slug.trim().trim_start_matches('@')
                )));
            }
        }

        if req.use_popup == Some(true) {
            if let Some(existing_popup) = self.browser.get_ai_popup_state() {
                let _ = self
                    .abort_tasks_for_tab(&existing_popup.popup_webview_id)
                    .await;
            }
            let blocked: Vec<String> = self
                .security
                .list_blocked_domains()
                .await
                .unwrap_or_default()
                .into_iter()
                .filter(|d| d.is_enabled)
                .map(|d| d.domain_pattern)
                .collect();
            let popup_sess = self.browser.open_ai_popup(None, &blocked).await?;
            req.tab_id = popup_sess.popup_webview_id;
        }

        // 차단 도메인 사전 검사 (SECURITY_TOAST_BLOCKED_DOMAIN 즉시 반환, 1회 허용 토큰은 파이프라인에서 소비)
        if let Some(tab_meta) = find_tab_meta(&self.browser, &req.tab_id).await? {
            self.security
                .ensure_not_blocked_domain(&tab_meta.url)
                .await?;
        }

        let stored_text = if req.text.trim().is_empty() {
            format!(
                "@{}",
                req.skill_slug
                    .as_deref()
                    .unwrap_or("")
                    .trim()
                    .trim_start_matches('@')
            )
        } else {
            req.text.trim().to_string()
        };
        let user_msg = self
            .repo
            .append_message(&req.session_id, "user", &stored_text, None, false)
            .await?;

        let _ = self.webview.clear_captured_region_highlight(&req.tab_id).await;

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
            skills: Arc::clone(&self.skills),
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


pub(super) fn cleanup_task_controls(controls: &TaskControlRegistry, task_id: &str) {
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
    if let Ok(mut g) = controls.skill_save_waiters.lock() {
        g.remove(task_id);
    }
    if let Ok(mut g) = controls.active_tab_by_task.lock() {
        g.remove(task_id);
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ParsedToolCall {
    tool: String,
    #[serde(default)]
    args: serde_json::Value,
}


pub(super) fn emit_status(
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

pub(super) fn emit_error_finish(
    emitter: &Arc<dyn AiEventEmitter>,
    task_id: &str,
    session_id: &str,
    message_id: &str,
    stopped_step_id: Option<String>,
    err: AppError,
) {
    crate::shared::logger::log_error(
        task_id,
        "ai_agent::service",
        &format!(
            "taskId={task_id} stage=ErrorOrAborted code={} reason={}",
            err.code, err.message
        ),
    );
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


/// 태스크 내 누적 허용 탭의 계보 및 외부 도메인 여부를 추적합니다.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct TabLineage {
    pub parent_tab_id: Option<String>,
    pub is_derived: bool,
    pub is_external_domain: bool,
}

pub(super) mod budget_tracker;
pub(super) mod coordinate_mapper;
mod pipeline;
mod tool_helpers;
mod tool_loop;
pub mod reader_refiner;
pub mod translator;

use pipeline::{find_tab_meta, run_task_pipeline, PipelineDeps};

#[cfg(test)]
mod reader_refiner_tests;
#[cfg(test)]
mod tests;
