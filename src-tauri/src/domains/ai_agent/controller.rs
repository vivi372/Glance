use serde::Serialize;
use std::collections::HashMap;
use std::time::Instant;
use tauri::State;
use uuid::Uuid;

use crate::clients::webview::OverlayMode;
use crate::domains::ai_agent::repository::ChatSessionDto;
use crate::domains::ai_agent::service::SendMessageInput;
use crate::shared::error::AppResult;
use crate::shared::logger::{log_ipc_err, log_ipc_ok};
use crate::AppState;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiOverlayResponse {
    pub success: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiGetActiveSessionResponse {
    pub session: ChatSessionDto,
    pub is_configured: bool,
    pub is_autonomous: bool,
    pub execution_mode: crate::domains::security::service::ExecutionMode,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiResetSessionResponse {
    pub session: ChatSessionDto,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSendMessageResponse {
    pub task_id: String,
    pub user_message_id: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiAcceptedResponse {
    pub accepted: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiGrantOverrideResponse {
    pub granted: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiAbortResponse {
    pub aborted: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiAutonomousResponse {
    pub enabled: bool,
    pub execution_mode: crate::domains::security::service::ExecutionMode,
}

#[tauri::command]
pub async fn ai_set_overlay_window(
    state: State<'_, AppState>,
    webview: tauri::Webview,
    mode: OverlayMode,
    opacity: Option<f64>,
) -> AppResult<AiOverlayResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let caller_window = webview.label();
    let params = format!("callerWindow={caller_window},mode={mode:?},opacity={opacity:?}");
    match state.ai_agent.set_overlay_window(mode, opacity).await {
        Ok(success) => {
            log_ipc_ok(&trace_id, "ai_agent::controller", "ai_set_overlay_window", &params, &format!("success={success}"), started.elapsed().as_millis());
            Ok(AiOverlayResponse { success })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "ai_agent::controller", "ai_set_overlay_window", &params, &err, started.elapsed().as_millis());
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn ai_get_active_session(
    state: State<'_, AppState>,
) -> AppResult<AiGetActiveSessionResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    match state.ai_agent.get_active_session().await {
        Ok((session, is_configured, is_autonomous)) => {
            log_ipc_ok(
                &trace_id,
                "ai_agent::controller",
                "ai_get_active_session",
                "{}",
                &format!("sessionId={},isConfigured={is_configured},isAutonomous={is_autonomous}", session.id),
                started.elapsed().as_millis(),
            );
            let execution_mode = state.ai_agent.current_execution_mode();
            Ok(AiGetActiveSessionResponse {
                session,
                is_configured,
                is_autonomous,
                execution_mode,
            })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "ai_agent::controller", "ai_get_active_session", "{}", &err, started.elapsed().as_millis());
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn ai_reset_session(state: State<'_, AppState>) -> AppResult<AiResetSessionResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    match state.ai_agent.reset_session().await {
        Ok(session) => {
            log_ipc_ok(&trace_id, "ai_agent::controller", "ai_reset_session", "{}", &format!("sessionId={}", session.id), started.elapsed().as_millis());
            Ok(AiResetSessionResponse { session })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "ai_agent::controller", "ai_reset_session", "{}", &err, started.elapsed().as_millis());
            Err(err)
        }
    }
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn ai_send_message(
    state: State<'_, AppState>,
    session_id: String,
    tab_id: String,
    text: String,
    quote_text: Option<String>,
    region_crop_base64: Option<String>,
    mentioned_tab_ids: Option<Vec<String>>,
    use_vision: Option<bool>,
    skip_interview: Option<bool>,
    plan_mode: Option<bool>,
    skill_slug: Option<String>,
    use_popup: Option<bool>,
) -> AppResult<AiSendMessageResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let params = format!(
        "sessionId={session_id},tabId={tab_id},textLen={},hasQuote={},hasCrop={},planMode={plan_mode:?}",
        text.len(),
        quote_text.is_some(),
        region_crop_base64.is_some()
    );
    match state
        .ai_agent
        .send_message(SendMessageInput {
            trace_id: Some(trace_id.clone()),
            session_id,
            tab_id,
            text,
            quote_text,
            region_crop_base64,
            mentioned_tab_ids,
            use_vision,
            skip_interview,
            plan_mode,
            skill_slug,
            use_popup,
        })
        .await
    {
        Ok((task_id, user_message_id)) => {
            log_ipc_ok(&trace_id, "ai_agent::controller", "ai_send_message", &params, &format!("taskId={task_id},userMsgId={user_message_id}"), started.elapsed().as_millis());
            Ok(AiSendMessageResponse {
                task_id,
                user_message_id,
            })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "ai_agent::controller", "ai_send_message", &params, &err, started.elapsed().as_millis());
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn ai_submit_interview(
    state: State<'_, AppState>,
    task_id: String,
    answers: HashMap<String, String>,
) -> AppResult<AiAcceptedResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let params = format!("taskId={task_id},answersCount={}", answers.len());
    match state.ai_agent.submit_interview(&task_id, answers).await {
        Ok(accepted) => {
            log_ipc_ok(&trace_id, "ai_agent::controller", "ai_submit_interview", &params, &format!("accepted={accepted}"), started.elapsed().as_millis());
            Ok(AiAcceptedResponse { accepted })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "ai_agent::controller", "ai_submit_interview", &params, &err, started.elapsed().as_millis());
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn ai_resolve_plan(
    state: State<'_, AppState>,
    task_id: String,
    action: String,
    selected_step_ids: Option<Vec<String>>,
    revision_prompt: Option<String>,
) -> AppResult<AiAcceptedResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let params = format!("taskId={task_id},action={action},selectedSteps={}", selected_step_ids.as_ref().map_or(0, Vec::len));
    match state
        .ai_agent
        .resolve_plan(&task_id, &action, selected_step_ids, revision_prompt)
        .await
    {
        Ok(accepted) => {
            log_ipc_ok(&trace_id, "ai_agent::controller", "ai_resolve_plan", &params, &format!("accepted={accepted}"), started.elapsed().as_millis());
            Ok(AiAcceptedResponse { accepted })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "ai_agent::controller", "ai_resolve_plan", &params, &err, started.elapsed().as_millis());
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn ai_grant_sensitive_override(
    state: State<'_, AppState>,
    tab_id: String,
) -> AppResult<AiGrantOverrideResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let params = format!("tabId={tab_id}");
    match state.ai_agent.grant_sensitive_override(&tab_id).await {
        Ok(granted) => {
            log_ipc_ok(&trace_id, "ai_agent::controller", "ai_grant_sensitive_override", &params, &format!("granted={granted}"), started.elapsed().as_millis());
            Ok(AiGrantOverrideResponse { granted })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "ai_agent::controller", "ai_grant_sensitive_override", &params, &err, started.elapsed().as_millis());
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn ai_abort_task(
    state: State<'_, AppState>,
    task_id: String,
) -> AppResult<AiAbortResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let params = format!("taskId={task_id}");
    match state.ai_agent.abort_task(&task_id).await {
        Ok(aborted) => {
            log_ipc_ok(&trace_id, "ai_agent::controller", "ai_abort_task", &params, &format!("aborted={aborted}"), started.elapsed().as_millis());
            Ok(AiAbortResponse { aborted })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "ai_agent::controller", "ai_abort_task", &params, &err, started.elapsed().as_millis());
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn ai_set_autonomous_mode(
    state: State<'_, AppState>,
    enabled: bool,
    execution_mode: Option<crate::domains::security::service::ExecutionMode>,
) -> AppResult<AiAutonomousResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let target_mode = execution_mode.unwrap_or(if enabled {
        crate::domains::security::service::ExecutionMode::Autonomous
    } else {
        crate::domains::security::service::ExecutionMode::Confirm
    });
    let params = format!("enabled={enabled},executionMode={target_mode:?}");
    match state.ai_agent.set_execution_mode(target_mode).await {
        Ok(mode) => {
            let eff_enabled = !matches!(
                mode,
                crate::domains::security::service::ExecutionMode::Confirm
            );
            log_ipc_ok(
                &trace_id,
                "ai_agent::controller",
                "ai_set_autonomous_mode",
                &params,
                &format!("enabled={eff_enabled},executionMode={mode:?}"),
                started.elapsed().as_millis(),
            );
            Ok(AiAutonomousResponse {
                enabled: eff_enabled,
                execution_mode: mode,
            })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "ai_agent::controller", "ai_set_autonomous_mode", &params, &err, started.elapsed().as_millis());
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn hitl_resolve_action(
    state: State<'_, AppState>,
    task_id: String,
    action_id: String,
    decision: String,
    modified_text: Option<String>,
    reject_reason: Option<String>,
) -> AppResult<AiAcceptedResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let params = format!("taskId={task_id},actionId={action_id},decision={decision}");
    match state
        .ai_agent
        .resolve_hitl_action(&task_id, &action_id, &decision, modified_text, reject_reason)
        .await
    {
        Ok(accepted) => {
            log_ipc_ok(&trace_id, "ai_agent::controller", "hitl_resolve_action", &params, &format!("accepted={accepted}"), started.elapsed().as_millis());
            Ok(AiAcceptedResponse { accepted })
        }
        Err(err) => {
            log_ipc_err(&trace_id, "ai_agent::controller", "hitl_resolve_action", &params, &err, started.elapsed().as_millis());
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn ai_resolve_skill_save(
    state: State<'_, AppState>,
    task_id: String,
    approved: bool,
) -> AppResult<AiAcceptedResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let params = format!("taskId={task_id},approved={approved}");
    match state.ai_agent.resolve_skill_save(&task_id, approved).await {
        Ok(accepted) => {
            log_ipc_ok(
                &trace_id,
                "ai_agent::controller",
                "ai_resolve_skill_save",
                &params,
                &format!("accepted={accepted}"),
                started.elapsed().as_millis(),
            );
            Ok(AiAcceptedResponse { accepted })
        }
        Err(err) => {
            log_ipc_err(
                &trace_id,
                "ai_agent::controller",
                "ai_resolve_skill_save",
                &params,
                &err,
                started.elapsed().as_millis(),
            );
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn ai_translate_page_batch(
    state: State<'_, AppState>,
    input: crate::domains::ai_agent::service::translator::TranslateBatchRequest,
) -> AppResult<crate::domains::ai_agent::service::translator::TranslateBatchResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let params = format!(
        "tabId={},requestId={},items={}",
        input.tab_id,
        input.request_id,
        input.items.len()
    );
    match state.ai_agent.translate_page_batch(input).await {
        Ok(res) => {
            log_ipc_ok(
                &trace_id,
                "ai_agent::controller",
                "ai_translate_page_batch",
                &params,
                &format!("translated={}", res.items.len()),
                started.elapsed().as_millis(),
            );
            Ok(res)
        }
        Err(err) => {
            log_ipc_err(
                &trace_id,
                "ai_agent::controller",
                "ai_translate_page_batch",
                &params,
                &err,
                started.elapsed().as_millis(),
            );
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn ai_refine_reader_content(
    state: State<'_, AppState>,
    input: crate::domains::ai_agent::service::reader_refiner::RefineReaderRequest,
) -> AppResult<crate::domains::ai_agent::service::reader_refiner::RefineReaderResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let params = format!(
        "tabId={},requestId={},htmlLen={}",
        input.tab_id,
        input.request_id,
        input.content_html.len()
    );
    match state.ai_agent.refine_reader_content(input, &trace_id).await {
        Ok(res) => {
            log_ipc_ok(
                &trace_id,
                "ai_agent::controller",
                "ai_refine_reader_content",
                &params,
                &format!("removed={},fallback={}", res.removed_count, res.used_fallback),
                started.elapsed().as_millis(),
            );
            Ok(res)
        }
        Err(err) => {
            log_ipc_err(
                &trace_id,
                "ai_agent::controller",
                "ai_refine_reader_content",
                &params,
                &err,
                started.elapsed().as_millis(),
            );
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn ai_cancel_reader_refine(
    state: State<'_, AppState>,
    tab_id: String,
) -> AppResult<bool> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let params = format!("tabId={tab_id}");
    state.ai_agent.cancel_reader_refine(&tab_id);
    log_ipc_ok(
        &trace_id,
        "ai_agent::controller",
        "ai_cancel_reader_refine",
        &params,
        "cancelled=true",
        started.elapsed().as_millis(),
    );
    Ok(true)
}
