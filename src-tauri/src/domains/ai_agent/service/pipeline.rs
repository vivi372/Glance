use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::{oneshot, watch};

use super::tool_loop::{execute_agent_tool, parse_tool_call_from_text, ToolStepOutcome};
use super::{
    cleanup_task_controls, emit_error_finish, emit_status, AiEventEmitter,
    AiInterviewRequestedEvent, AiPlanProposedEvent, AiPlanStepDto, AiPlanStepUpdatedEvent,
    AiStreamChunkEvent, AiTaskFinishedEvent, InterviewOptionDto, InterviewQuestionDto,
    SendMessageInput, SwitchedModelInfo, TaskControlRegistry, ToolLoopExecutor, CHUNK_FLUSH_MS,
    MAX_NORMAL_STEPS, MAX_PLAN_STEPS, PLAN_TIMEOUT_SECS,
    STATIC_SYSTEM_PREFIX,
};
use crate::clients::keyring::KeyringClient;
use crate::clients::llm::{
    ChatPromptMessage, LlmClient, ProviderType, StreamChatInput, StreamFinishReason,
};
use crate::clients::webview::WebviewController;
use crate::domains::ai_agent::repository::AiAgentRepository;
use crate::domains::browser::repository::TabDto;
use crate::domains::browser::service::BrowserService;
use crate::domains::context::service::{CollectedTabContext, ContextService};
use crate::domains::security::service::SecurityService;
use crate::domains::settings::service::{ProviderConfigDto, ProviderRole, SettingsService};
use crate::shared::error::{AppError, AppResult};
use crate::shared::logger::{log_error, log_info, log_warn};

pub(super) struct PipelineDeps {
    pub(super) repo: Arc<AiAgentRepository>,
    pub(super) browser: Arc<BrowserService>,
    pub(super) settings: Arc<SettingsService>,
    pub(super) context: Arc<ContextService>,
    pub(super) security: Arc<SecurityService>,
    pub(super) skills: Arc<crate::domains::skills::service::SkillService>,
    pub(super) keyring: Arc<dyn KeyringClient>,
    pub(super) llm: Arc<dyn LlmClient>,
    pub(super) webview: Arc<dyn WebviewController>,
    pub(super) emitter: Arc<dyn AiEventEmitter>,
    pub(super) tool_executor: Arc<dyn ToolLoopExecutor>,
    pub(super) controls: Arc<TaskControlRegistry>,
}

pub(super) async fn find_tab_meta(browser: &BrowserService, tab_id: &str) -> AppResult<Option<TabDto>> {
    if tab_id.starts_with("ai-popup-") {
        if let Some(sess) = browser.get_ai_popup_state() {
            if sess.popup_webview_id == tab_id {
                return Ok(Some(TabDto {
                    id: sess.popup_webview_id,
                    group_id: None,
                    url: sess.url,
                    title: sess.title,
                    order_index: 0,
                    is_active: true,
                    is_sleeping: false,
                    is_pinned: false,
                    is_muted: false,
                    last_active_at: String::new(),
                    created_at: String::new(),
                    updated_at: String::new(),
                }));
            }
        }
    }
    let (tabs, _, _) = browser.get_tabs().await?;
    Ok(tabs.into_iter().find(|t| t.id == tab_id))
}

pub(super) async fn run_task_pipeline(
    deps: PipelineDeps,
    task_id: String,
    user_msg_id: String,
    mut req: SendMessageInput,
    mut cancel_rx: watch::Receiver<bool>,
) {
    let trace_id = req.trace_id.clone().unwrap_or_else(|| task_id.clone());
    log_info(&trace_id, "ai_agent::service", "AI 태스크 파이프라인을 시작합니다.");

    // 0) @스킬명 실행 시 스킬 조회·프롬프트 합성·@plan 자동 활성화·target_urls 미오픈 탭 자동 오픈
    if let Some(slug_raw) = req
        .skill_slug
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let Some(skill) = deps.skills.get_by_slug(slug_raw) else {
            cleanup_task_controls(&deps.controls, &task_id);
            emit_error_finish(
                &deps.emitter,
                &task_id,
                &req.session_id,
                "",
                None,
                AppError::ai_validation_failed(format!(
                    "요청한 스킬(@{})을 찾을 수 없습니다.",
                    slug_raw.trim_start_matches('@')
                )),
            );
            return;
        };
        req.text = crate::domains::skills::service::SkillService::compose_skill_prompt(
            &skill,
            &req.text,
        );
        if skill.use_plan_mode {
            req.plan_mode = Some(true);
        }
        deps.skills.record_usage(&skill.slug);

        let mut bound_ids = req.mentioned_tab_ids.clone().unwrap_or_default();
        let mut auto_opened_count: usize = 0;
        let existing_tabs = deps
            .browser
            .get_tabs()
            .await
            .map(|(t, _, _)| t)
            .unwrap_or_default();
        for target_u in skill.target_urls.iter().take(5) {
            if let Err(err) = deps.security.ensure_not_blocked_domain(target_u).await {
                cleanup_task_controls(&deps.controls, &task_id);
                emit_error_finish(&deps.emitter, &task_id, &req.session_id, "", None, err);
                return;
            }
            let norm_target = target_u.trim_end_matches('/');
            if let Some(matched) = existing_tabs
                .iter()
                .find(|t| t.url.trim_end_matches('/') == norm_target)
            {
                if !bound_ids.contains(&matched.id) {
                    bound_ids.push(matched.id.clone());
                }
            } else if let Ok(opened) = deps.browser.open_new_tab_from_url(target_u).await {
                auto_opened_count += 1;
                if !bound_ids.contains(&opened.id) {
                    bound_ids.push(opened.id.clone());
                }
            }
        }
        if auto_opened_count > 0 {
            tokio::time::sleep(Duration::from_millis(500)).await;
        }
        if !bound_ids.is_empty() {
            req.mentioned_tab_ids = Some(bound_ids);
        }
        log_info(
            &trace_id,
            "ai_agent::service",
            &format!(
                "스킬 실행 바인딩 skillSlug={} autoOpenedTabs={auto_opened_count}",
                skill.slug
            ),
        );
    }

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
    let primary_tab = find_tab_meta(&deps.browser, &req.tab_id)
        .await
        .ok()
        .flatten();

    if let Some(main_tab) = primary_tab {
        // 1단계 0바이트 선검사: URL/도메인만으로 차단/민감 판별 시 웹뷰 수집을 호출하지 않음
        match deps
            .security
            .peek_url_collection_gate(&main_tab.id, &main_tab.url)
            .await
        {
            Ok(Some(reason)) => {
                log_warn(
                    &trace_id,
                    "ai_agent::service",
                    &format!("taskId={task_id} stage=SecurityGate code=PROTECTED reason={reason}"),
                );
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
                log_warn(
                    &trace_id,
                    "ai_agent::service",
                    &format!(
                        "taskId={task_id} stage=SecurityGate code={} reason={}",
                        blocked_err.code, blocked_err.message
                    ),
                );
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

        let collected = if main_tab.url == "about:blank" {
            CollectedTabContext {
                tab_id: main_tab.id.clone(),
                url: main_tab.url.clone(),
                title: main_tab.title.clone(),
                body_text: String::new(),
                viewport_text: String::new(),
                elements: Vec::new(),
                has_sensitive_input: false,
                is_visual_limit: false,
                is_fallback_only: false,
                blocked_cross_origin_frames: 0,
                viewport_metrics: Some(crate::clients::webview::ViewportMetrics {
                    viewport_css_w: 454.0 / 0.75,
                    viewport_css_h: 558.0 / 0.75,
                    dpr: 1.0,
                }),
                ready_state: Some("complete".to_string()),
                qa_diagnostics: None,
            }
        } else {
            deps.context
                .collect_tab_context(
                    &main_tab.id,
                    &main_tab.url,
                    &main_tab.title,
                    main_tab.is_sleeping,
                )
                .await
        };

        match deps
            .security
            .check_collection_gate(&main_tab.id, &main_tab.url, collected.has_sensitive_input)
            .await
        {
            Ok(Some(reason)) => {
                log_warn(
                    &trace_id,
                    "ai_agent::service",
                    &format!("taskId={task_id} stage=SecurityGate code=PROTECTED reason={reason}"),
                );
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
                log_warn(
                    &trace_id,
                    "ai_agent::service",
                    &format!(
                        "taskId={task_id} stage=SecurityGate code={} reason={}",
                        blocked_err.code, blocked_err.message
                    ),
                );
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
        let (plan_provider, plan_model, plan_api_key) = match deps.settings.get_all().await {
            Ok(all_cfg) => {
                let p = all_cfg.default_provider.provider_type;
                let m = if all_cfg.default_provider.model.trim().is_empty() {
                    if all_cfg.settings.active_model.trim().is_empty() {
                        p.default_model().to_string()
                    } else {
                        all_cfg.settings.active_model.clone()
                    }
                } else {
                    all_cfg.default_provider.model.clone()
                };
                let k = match deps.settings.get_slot_secret(ProviderRole::Default, p).await {
                    Ok(Some(secret)) if !secret.trim().is_empty() => Some(secret),
                    _ => deps
                        .keyring
                        .get_secret(&provider_keyring_account(p))
                        .await
                        .ok()
                        .flatten()
                        .filter(|s| !s.trim().is_empty()),
                };
                (p, m, k)
            }
            Err(_) => (
                ProviderType::Google,
                ProviderType::Google.default_model().to_string(),
                None,
            ),
        };
        let plan_context_prompt = build_sanitized_context_prompt(
            &deps.security,
            &collected_contexts,
            req.quote_text.as_deref(),
            false,
        );
        let mut steps = generate_llm_plan_steps(
            &deps,
            plan_provider,
            &plan_model,
            plan_api_key.clone(),
            &req.text,
            &plan_context_prompt,
            &req.tab_id,
            None,
            None,
            cancel_rx.clone(),
        )
        .await;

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
                    if let Some(ref rev) = resolution.revision_prompt {
                        let rev_trimmed = rev.trim();
                        if !rev_trimmed.is_empty() {
                            steps = generate_llm_plan_steps(
                                &deps,
                                plan_provider,
                                &plan_model,
                                plan_api_key.clone(),
                                &req.text,
                                &plan_context_prompt,
                                &req.tab_id,
                                Some(&steps),
                                Some(rev_trimmed),
                                cancel_rx.clone(),
                            )
                            .await;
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

    let google_key = deps
        .settings
        .get_slot_secret(ProviderRole::Vision, ProviderType::Google)
        .await
        .ok()
        .flatten()
        .filter(|k| !k.trim().is_empty());
    let legacy_google_key = if google_key.is_some() {
        google_key.clone()
    } else {
        deps.keyring
            .get_secret(&provider_keyring_account(ProviderType::Google))
            .await
            .ok()
            .flatten()
            .filter(|k| !k.trim().is_empty())
    };

    let vision_reason = detect_vision_reason(
        &req,
        collected_contexts.first().is_some_and(|c| c.is_visual_limit),
    );

    let mut active_role = ProviderRole::Default;
    let mut active_provider = all_settings.default_provider.provider_type;
    let mut active_model = if all_settings.default_provider.model.trim().is_empty() {
        if all_settings.settings.active_model.trim().is_empty() {
            active_provider.default_model().to_string()
        } else {
            all_settings.settings.active_model.clone()
        }
    } else {
        all_settings.default_provider.model.clone()
    };
    let mut switched_info: Option<SwitchedModelInfo> = None;
    let mut vision_jpeg_b64 = req.region_crop_base64.clone();

    let resolved_vision = resolve_vision_slot(
        all_settings.settings.auto_switch_vision,
        all_settings.settings.vision_use_same_as_default,
        &all_settings.default_provider,
        &all_settings.vision_provider,
        legacy_google_key.is_some(),
    );

    if let Some(reason) = vision_reason {
        if let Some((target_role, target_provider, target_model)) = resolved_vision.clone() {
            active_role = target_role;
            active_provider = target_provider;
            active_model = target_model.clone();
            switched_info = Some(SwitchedModelInfo {
                provider: provider_key_name(target_provider).to_string(),
                model: target_model,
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

    let api_key = deps
        .settings
        .get_slot_secret(active_role, active_provider)
        .await
        .ok()
        .flatten()
        .filter(|k| !k.trim().is_empty());

    // 5) 프롬프트 조립 + 기존 세션 이력 포함 + 30~50ms 청크 버퍼링 + 첫 토큰 시 StreamingOverlay 전이
    let prior_messages = deps
        .repo
        .list_messages(&req.session_id)
        .await
        .unwrap_or_default();

    let mut compressed = false;
    let mut tool_step_count: usize = 0;
    let max_tool_steps = if is_plan { MAX_PLAN_STEPS } else { MAX_NORMAL_STEPS };
    let mut budget = super::budget_tracker::TaskBudgetTracker::new();
    let execution_mode = deps
        .controls
        .execution_mode
        .lock()
        .map(|g| *g)
        .unwrap_or(crate::domains::security::service::ExecutionMode::Confirm);
    let mut auto_approve_reversible_host: Option<String> = None;
    let mut current_tab_id = req.tab_id.clone();
    let mut allowed_tabs: std::collections::HashMap<String, super::TabLineage> =
        std::collections::HashMap::new();
    allowed_tabs.insert(
        req.tab_id.clone(),
        super::TabLineage {
            parent_tab_id: None,
            is_derived: false,
            is_external_domain: false,
        },
    );
    if let Some(ref mentioned) = req.mentioned_tab_ids {
        for id in mentioned {
            allowed_tabs.entry(id.clone()).or_insert(super::TabLineage {
                parent_tab_id: None,
                is_derived: false,
                is_external_domain: false,
            });
        }
    }
    let can_vision_fallback = resolved_vision.is_some();
    let mut extra_tool_turns: Vec<ChatPromptMessage> = Vec::new();
    let accumulated = Arc::new(Mutex::new(String::new()));
    let chunk_buffer = Arc::new(Mutex::new(String::new()));

    loop {
        if budget.is_exec_exhausted() || budget.is_wall_cap_exceeded() {
            let (exec_ms, wait_ms, hitl_ms) = budget.snapshot_ms();
            let timeout_kind = if budget.is_wall_cap_exceeded() {
                "wall_clock_cap"
            } else {
                "execution_budget"
            };
            crate::shared::logger::log_warn(
                &task_id,
                "ai_agent::pipeline",
                &format!(
                    "Timeout: {timeout_kind} execUsedMs={exec_ms} waitUsedMs={wait_ms} hitlPausedMs={hitl_ms}"
                ),
            );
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
        let mut context_prompt = build_sanitized_context_prompt(
            &deps.security,
            &collected_contexts,
            req.quote_text.as_deref(),
            compressed,
        );
        if !compressed {
            if let Some(toc) = deps.skills.format_lightweight_toc(20) {
                context_prompt.push('\n');
                context_prompt.push_str(&toc);
            }
        }
        let plan_summary = if active_plan_steps.is_empty() {
            String::new()
        } else {
            let lines: Vec<String> = active_plan_steps
                .iter()
                .enumerate()
                .map(|(i, s)| match &s.description {
                    Some(desc) if !desc.trim().is_empty() => {
                        format!("{}. {} — {}", i + 1, s.title, desc.trim())
                    }
                    _ => format!("{}. {}", i + 1, s.title),
                })
                .collect();
            format!("\n\n[확정된 실행 계획]\n{}", lines.join("\n"))
        };
        let vision_size_hint = vision_jpeg_b64
            .as_deref()
            .and_then(|b64| {
                use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
                BASE64.decode(b64).ok()
            })
            .and_then(|bytes| image::load_from_memory(&bytes).ok())
            .map(|img| {
                let (w, h) = image::GenericImageView::dimensions(&img);
                format!("\n[비전 캡처 해상도: {w}x{h} — 좌표 기반 클릭 시 반드시 이 이미지 픽셀 좌표({w}x{h}) 기준으로 x, y를 지정하세요]")
            })
            .unwrap_or_default();
        let user_prompt = format!(
            "{}{}{}{}{}",
            req.text.trim(),
            interview_summary,
            plan_summary,
            context_prompt,
            vision_size_hint
        );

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
        let first_token_cb = Arc::clone(&first_token);
        let stream_filter = Arc::new(Mutex::new(StreamOutputFilter::default()));
        let stream_filter_cb = Arc::clone(&stream_filter);
        let switched_for_delta = switched_info.clone();
        let cancel_check = cancel_rx.clone();

        let delta_cb = Arc::new(move |delta: &str| {
            if *cancel_check.borrow() {
                return;
            }
            if let Ok(mut acc) = acc_ref.lock() {
                acc.push_str(delta);
            }
            let emit_piece = stream_filter_cb
                .lock()
                .ok()
                .and_then(|mut f| f.push(delta));
            let Some(piece) = emit_piece else {
                return;
            };
            if !first_token_cb.swap(true, Ordering::SeqCst) {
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
            let should_flush_newline = piece.contains('\n');
            if let Ok(mut buf) = buf_ref.lock() {
                buf.push_str(&piece);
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

        let remaining_budget = budget.remaining_exec().max(Duration::from_millis(1));
        let stream_res = match tokio::time::timeout(
            remaining_budget,
            deps.llm.stream_chat(&stream_input, cancel_rx.clone(), delta_cb),
        )
        .await
        {
            Ok(res) => {
                budget.flush_exec();
                res
            }
            Err(_) => {
                budget.flush_exec();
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
                    if budget.is_exec_exhausted() || budget.is_wall_cap_exceeded() {
                        let (exec_ms, wait_ms, hitl_ms) = budget.snapshot_ms();
                        let timeout_kind = if budget.is_wall_cap_exceeded() {
                            "wall_clock_cap"
                        } else {
                            "execution_budget"
                        };
                        crate::shared::logger::log_warn(
                            &task_id,
                            "ai_agent::pipeline",
                            &format!(
                                "Timeout: {timeout_kind} execUsedMs={exec_ms} waitUsedMs={wait_ms} hitlPausedMs={hitl_ms}"
                            ),
                        );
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

                    let plan_badge = if is_plan && !active_plan_steps.is_empty() {
                        Some(format!(
                            "{}/{}",
                            (plan_step_idx + 1).min(active_plan_steps.len()),
                            active_plan_steps.len()
                        ))
                    } else {
                        None
                    };
                    let _ = deps
                        .webview
                        .update_ai_cursor_status(&current_tab_id, "읽는 중…", plan_badge.as_deref())
                        .await;
                    match execute_agent_tool(
                        &deps,
                        &task_id,
                        &req.session_id,
                        &mut current_tab_id,
                        &mut allowed_tabs,
                        execution_mode,
                        &mut auto_approve_reversible_host,
                        plan_badge.as_deref(),
                        can_vision_fallback,
                        tool_step_count,
                        max_tool_steps,
                        &tool_call,
                        &mut cancel_rx,
                        &mut budget,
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
                            // 도구 실행 후 최신 화면 요소가 다음 턴 프롬프트에 반영되도록 현재 탭 DOM 요소 요약을 첨부
                            let mut fresh_dom_hint = String::new();
                            if let Some(meta) = find_tab_meta(&deps.browser, &current_tab_id).await.ok().flatten() {
                                if !deps.security.peek_url_collection_gate(&meta.id, &meta.url).await.ok().flatten().is_some() {
                                    let fresh_ctx = deps.context.collect_tab_context(&meta.id, &meta.url, &meta.title, meta.is_sleeping).await;
                                    if !fresh_ctx.elements.is_empty() {
                                        let elems: Vec<String> = fresh_ctx
                                            .elements
                                            .iter()
                                            .take(80)
                                            .map(|e| format!("{}<{}>({})", e.ai_id, e.tag, e.label.as_deref().unwrap_or("")))
                                            .collect();
                                        fresh_dom_hint = format!(
                                            "\n[최신 화면 ({}) 상호작용 요소]: {}",
                                            meta.url,
                                            deps.security.sanitize_context_text(&elems.join(", "))
                                        );
                                    }
                                }
                            }
                            extra_tool_turns.push(ChatPromptMessage {
                                role: "assistant".to_string(),
                                content: final_text,
                            });
                            extra_tool_turns.push(ChatPromptMessage {
                                role: "user".to_string(),
                                content: format!("[도구 실행 결과]: {obs}{fresh_dom_hint}"),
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

                let was_suppressed = stream_filter
                    .lock()
                    .map(|f| f.was_suppressed())
                    .unwrap_or(false);
                if was_suppressed && !final_text.trim().is_empty() {
                    emit_status(
                        &deps.emitter,
                        &task_id,
                        &req.session_id,
                        &req.tab_id,
                        "StreamingOverlay",
                        "Idle",
                        None,
                        switched_info.clone(),
                    );
                    deps.emitter.emit_stream_chunk(AiStreamChunkEvent {
                        task_id: task_id.clone(),
                        session_id: req.session_id.clone(),
                        message_id: assistant_msg.id.clone(),
                        delta: final_text.clone(),
                    });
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
                log_warn(
                    &trace_id,
                    "ai_agent::service",
                    &format!("taskId={task_id} stage=StreamAborted reason=cancelled_or_aborted"),
                );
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
        if ctx.blocked_cross_origin_frames > 0 {
            out.push_str(&format!(
                "\n[참고: 외부 도메인(Cross-Origin) iframe {}개 감지됨 — DOM 미접근 영역은 비전 좌표 폴백이 필요할 수 있음]",
                ctx.blocked_cross_origin_frames
            ));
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

pub(super) fn provider_key_name(provider: ProviderType) -> &'static str {
    provider.key_name()
}

/// 비전 자동 전환 조건 충족 시 사용할 (역할, 프로바이더, 모델) 슬롯을 결정한다.
pub(super) fn resolve_vision_slot(
    auto_switch_vision: bool,
    vision_use_same_as_default: bool,
    default_slot: &ProviderConfigDto,
    vision_slot: &ProviderConfigDto,
    has_legacy_google_key: bool,
) -> Option<(ProviderRole, ProviderType, String)> {
    if !auto_switch_vision {
        return None;
    }
    let (role, slot) = if vision_use_same_as_default {
        (ProviderRole::Default, default_slot)
    } else {
        (ProviderRole::Vision, vision_slot)
    };
    if slot.has_api_key {
        let model = if slot.model.trim().is_empty() {
            slot.provider_type.default_model().to_string()
        } else {
            slot.model.clone()
        };
        return Some((role, slot.provider_type, model));
    }
    if has_legacy_google_key {
        return Some((
            ProviderRole::Vision,
            ProviderType::Google,
            ProviderType::Google.default_model().to_string(),
        ));
    }
    None
}

pub(super) fn provider_keyring_account(provider: ProviderType) -> String {
    format!("provider:{}", provider_key_name(provider))
}

#[cfg(test)]
#[path = "pipeline_tests.rs"]
mod pipeline_tests;

pub(super) async fn wait_cancel(cancel_rx: &mut watch::Receiver<bool>) {
    while !*cancel_rx.borrow() {
        if cancel_rx.changed().await.is_err() {
            std::future::pending::<()>().await;
        }
    }
}

/// LLM 스트리밍 출력이 도구 호출 JSON(`{` 또는 ```` ```json ````)일 때 날것 JSON이 마크다운 오버레이로 노출되지 않도록 억제하고,
/// 일반 한국어 텍스트는 첫 토큰 즉시 스트리밍한다.
#[derive(Default)]
pub(super) struct StreamOutputFilter {
    raw_prefix: String,
    decided: Option<bool>,
}

impl StreamOutputFilter {
    pub(super) fn push(&mut self, delta: &str) -> Option<String> {
        if let Some(allow_stream) = self.decided {
            return if allow_stream {
                Some(delta.to_string())
            } else {
                None
            };
        }
        self.raw_prefix.push_str(delta);
        let trimmed = self.raw_prefix.trim_start();
        if trimmed.is_empty() {
            return None;
        }
        if trimmed.starts_with('{') {
            self.decided = Some(false);
            return None;
        }
        if let Some(after_fence) = trimmed.strip_prefix("```") {
            let lower = after_fence.to_ascii_lowercase();
            if lower.starts_with("json") || after_fence.starts_with('{') {
                self.decided = Some(false);
                return None;
            }
            if lower.is_empty() || "json".starts_with(&lower) {
                return None;
            }
            if after_fence.starts_with('\n') || after_fence.starts_with('\r') {
                let inner = after_fence.trim_start();
                if inner.is_empty() {
                    return None;
                }
                if inner.starts_with('{') {
                    self.decided = Some(false);
                    return None;
                }
                self.decided = Some(true);
                return Some(std::mem::take(&mut self.raw_prefix));
            }
            self.decided = Some(true);
            return Some(std::mem::take(&mut self.raw_prefix));
        }
        self.decided = Some(true);
        Some(std::mem::take(&mut self.raw_prefix))
    }

    pub(super) fn was_suppressed(&self) -> bool {
        self.decided == Some(false)
    }
}

#[derive(serde::Deserialize)]
struct RawPlanStep {
    title: String,
    #[serde(default)]
    description: Option<String>,
}

/// LLM이 출력한 JSON 배열(순수 JSON 또는 코드펜스 JSON)에서 2~6단계 실행 계획을 파싱한다.
pub(super) fn parse_plan_steps_from_text(
    text: &str,
    tab_id: &str,
) -> Option<Vec<AiPlanStepDto>> {
    let trimmed = text.trim();
    let start = trimmed.find('[')?;
    let end = trimmed.rfind(']')?;
    if end <= start {
        return None;
    }
    let parsed: Vec<RawPlanStep> = serde_json::from_str(&trimmed[start..=end]).ok()?;
    let steps: Vec<AiPlanStepDto> = parsed
        .into_iter()
        .filter(|s| !s.title.trim().is_empty())
        .take(MAX_PLAN_STEPS)
        .enumerate()
        .map(|(i, s)| AiPlanStepDto {
            id: format!("step-{}", i + 1),
            order: (i + 1) as u32,
            title: s.title.trim().to_string(),
            description: s
                .description
                .map(|d| d.trim().to_string())
                .filter(|d| !d.is_empty()),
            target_tab_id: Some(tab_id.to_string()),
            included: true,
        })
        .collect();
    if steps.is_empty() {
        None
    } else {
        Some(steps)
    }
}

fn default_fallback_plan_steps(tab_id: &str) -> Vec<AiPlanStepDto> {
    vec![
        AiPlanStepDto {
            id: "step-1".to_string(),
            order: 1,
            title: "현재 화면 맥락 분석".to_string(),
            description: None,
            target_tab_id: Some(tab_id.to_string()),
            included: true,
        },
        AiPlanStepDto {
            id: "step-2".to_string(),
            order: 2,
            title: "요청 작업 단계 실행 및 결과 정리".to_string(),
            description: None,
            target_tab_id: Some(tab_id.to_string()),
            included: true,
        },
    ]
}

#[allow(clippy::too_many_arguments)]
async fn generate_llm_plan_steps(
    deps: &PipelineDeps,
    provider_type: ProviderType,
    model: &str,
    api_key: Option<String>,
    user_text: &str,
    context_prompt: &str,
    tab_id: &str,
    existing_steps: Option<&[AiPlanStepDto]>,
    revision_prompt: Option<&str>,
    cancel_rx: watch::Receiver<bool>,
) -> Vec<AiPlanStepDto> {
    let plan_system = "당신은 Glance 브라우저의 작업 계획 수립기입니다. 사용자의 요청과 현재 페이지 컨텍스트를 바탕으로 실제 브라우저에서 수행할 2~6단계 실행 계획을 순수 JSON 배열로만 출력하세요. 형식: [{\"title\":\"단계 제목\",\"description\":\"구체적 실행 방법\"}]. 마크다운 코드펜스나 부가 설명 없이 JSON 배열만 출력하세요.";
    let user_content = match (existing_steps, revision_prompt) {
        (Some(prev), Some(rev)) => {
            let prev_lines: Vec<String> = prev
                .iter()
                .map(|s| format!("{}. {}", s.order, s.title))
                .collect();
            format!(
                "[원래 요청]: {}\n\n[기존 계획]:\n{}\n\n[사용자 수정 요청]: {}\n\n위 수정 요청을 반영해 전체 실행 계획을 2~6단계 JSON 배열로 재구성하세요.{}",
                user_text.trim(),
                prev_lines.join("\n"),
                rev,
                context_prompt
            )
        }
        _ => format!(
            "[사용자 요청]: {}\n\n위 요청을 현재 페이지에서 수행하기 위한 2~6단계 실행 계획을 JSON 배열로 작성하세요.{}",
            user_text.trim(),
            context_prompt
        ),
    };
    let input = StreamChatInput {
        provider_type,
        model: model.to_string(),
        api_key,
        system_prefix: plan_system.to_string(),
        messages: vec![ChatPromptMessage {
            role: "user".to_string(),
            content: user_content,
        }],
        vision_jpeg_base64: None,
    };
    let acc = Arc::new(Mutex::new(String::new()));
    let acc_cb = Arc::clone(&acc);
    let cb = Arc::new(move |delta: &str| {
        if let Ok(mut g) = acc_cb.lock() {
            g.push_str(delta);
        }
    });
    let res = tokio::time::timeout(
        Duration::from_secs(25),
        deps.llm.stream_chat(&input, cancel_rx, cb),
    )
    .await;
    if matches!(res, Ok(Ok(StreamFinishReason::Completed))) {
        let raw = acc.lock().map(|g| g.clone()).unwrap_or_default();
        if let Some(parsed) = parse_plan_steps_from_text(&raw, tab_id) {
            return parsed;
        }
    }
    if let (Some(prev), Some(rev)) = (existing_steps, revision_prompt) {
        let mut fallback = prev.to_vec();
        if fallback.len() < MAX_PLAN_STEPS {
            fallback.push(AiPlanStepDto {
                id: format!("step-{}", fallback.len() + 1),
                order: (fallback.len() + 1) as u32,
                title: rev.to_string(),
                description: None,
                target_tab_id: Some(tab_id.to_string()),
                included: true,
            });
        }
        return fallback;
    }
    default_fallback_plan_steps(tab_id)
}

