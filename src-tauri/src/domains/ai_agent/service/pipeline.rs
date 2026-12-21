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
    MAX_NORMAL_STEPS, MAX_PLAN_STEPS, NORMAL_TIMEOUT_SECS, PLAN_TIMEOUT_SECS,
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
use crate::shared::logger::{log_error, log_info};

pub(super) struct PipelineDeps {
    pub(super) repo: Arc<AiAgentRepository>,
    pub(super) browser: Arc<BrowserService>,
    pub(super) settings: Arc<SettingsService>,
    pub(super) context: Arc<ContextService>,
    pub(super) security: Arc<SecurityService>,
    pub(super) keyring: Arc<dyn KeyringClient>,
    pub(super) llm: Arc<dyn LlmClient>,
    pub(super) webview: Arc<dyn WebviewController>,
    pub(super) emitter: Arc<dyn AiEventEmitter>,
    pub(super) tool_executor: Arc<dyn ToolLoopExecutor>,
    pub(super) controls: Arc<TaskControlRegistry>,
}

pub(super) async fn find_tab_meta(browser: &BrowserService, tab_id: &str) -> AppResult<Option<TabDto>> {
    let (tabs, _, _) = browser.get_tabs().await?;
    Ok(tabs.into_iter().find(|t| t.id == tab_id))
}

pub(super) async fn run_task_pipeline(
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
        .settings
        .get_slot_secret(ProviderRole::Vision, ProviderType::Gemini)
        .await
        .ok()
        .flatten()
        .filter(|k| !k.trim().is_empty())
        .or_else(|| None);
    let legacy_gemini_key = if gemini_key.is_some() {
        gemini_key.clone()
    } else {
        deps.keyring
            .get_secret(&provider_keyring_account(ProviderType::Gemini))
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
        all_settings.settings.active_model.clone()
    } else {
        all_settings.default_provider.model.clone()
    };
    let mut active_base_url = all_settings.default_provider.base_url.clone();
    let mut switched_info: Option<SwitchedModelInfo> = None;
    let mut vision_jpeg_b64 = req.region_crop_base64.clone();

    let resolved_vision = resolve_vision_slot(
        all_settings.settings.auto_switch_vision,
        all_settings.settings.vision_use_same_as_default,
        &all_settings.default_provider,
        &all_settings.vision_provider,
        legacy_gemini_key.is_some(),
    );

    if let Some(reason) = vision_reason {
        if let Some((target_role, target_provider, target_model, target_base_url)) =
            resolved_vision.clone()
        {
            active_role = target_role;
            active_provider = target_provider;
            active_model = target_model.clone();
            active_base_url = target_base_url;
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

    let api_key = match active_provider {
        ProviderType::Ollama => None,
        _ => deps
            .settings
            .get_slot_secret(active_role, active_provider)
            .await
            .ok()
            .flatten()
            .filter(|k| !k.trim().is_empty()),
    };
    let base_url = active_base_url;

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
    let can_vision_fallback = resolved_vision.is_some();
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

pub(super) fn provider_key_name(provider: ProviderType) -> &'static str {
    match provider {
        ProviderType::OpenaiCompat => "openai_compat",
        ProviderType::Ollama => "ollama",
        ProviderType::Gemini => "gemini",
    }
}

/// 비전 자동 전환 조건 충족 시 사용할 (역할, 프로바이더, 모델, 엔드포인트) 슬롯을 결정한다.
/// - `vision_use_same_as_default == true`: `Default` 슬롯을 그대로 공유한다.
/// - `vision_use_same_as_default == false`: `Vision` 슬롯을 우선 사용하며, 키 불필요 프로바이더(`Ollama`)도 허용한다.
/// - `Vision` 슬롯이 준비되지 않았고 구형 Gemini 키가 있는 경우에만 Gemini 폴백을 반환한다.
pub(super) fn resolve_vision_slot(
    auto_switch_vision: bool,
    vision_use_same_as_default: bool,
    default_slot: &ProviderConfigDto,
    vision_slot: &ProviderConfigDto,
    has_legacy_gemini_key: bool,
) -> Option<(ProviderRole, ProviderType, String, Option<String>)> {
    if !auto_switch_vision {
        return None;
    }
    let (role, slot) = if vision_use_same_as_default {
        (ProviderRole::Default, default_slot)
    } else {
        (ProviderRole::Vision, vision_slot)
    };
    let slot_ready = match slot.provider_type {
        ProviderType::Ollama => !slot.model.trim().is_empty(),
        ProviderType::OpenaiCompat | ProviderType::Gemini => slot.has_api_key,
    };
    if slot_ready {
        let model = if slot.model.trim().is_empty() {
            "gemini-2.5-flash".to_string()
        } else {
            slot.model.clone()
        };
        return Some((role, slot.provider_type, model, slot.base_url.clone()));
    }
    if has_legacy_gemini_key {
        return Some((
            ProviderRole::Vision,
            ProviderType::Gemini,
            "gemini-3.8-flash".to_string(),
            None,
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

