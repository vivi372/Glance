use serde::Serialize;
use std::collections::HashMap;
use tauri::State;
use uuid::Uuid;

use crate::clients::webview::OverlayMode;
use crate::domains::ai_agent::repository::ChatSessionDto;
use crate::domains::ai_agent::service::SendMessageInput;
use crate::shared::error::{AppError, AppResult};
use crate::shared::logger::{log_error, log_info};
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
}

fn log_cmd_err(trace_id: &str, cmd: &str, err: &AppError) {
    log_error(
        trace_id,
        "ai_agent::controller",
        &format!("{cmd} 실패 [{}]: {}", err.code, err.message),
    );
}

#[tauri::command]
pub async fn ai_set_overlay_window(
    state: State<'_, AppState>,
    mode: OverlayMode,
    opacity: Option<f64>,
) -> AppResult<AiOverlayResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "ai_agent::controller", "ai_set_overlay_window 호출");
    match state.ai_agent.set_overlay_window(mode, opacity).await {
        Ok(success) => Ok(AiOverlayResponse { success }),
        Err(err) => {
            log_cmd_err(&trace_id, "ai_set_overlay_window", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn ai_get_active_session(
    state: State<'_, AppState>,
) -> AppResult<AiGetActiveSessionResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "ai_agent::controller", "ai_get_active_session 호출");
    match state.ai_agent.get_active_session().await {
        Ok((session, is_configured, is_autonomous)) => Ok(AiGetActiveSessionResponse {
            session,
            is_configured,
            is_autonomous,
        }),
        Err(err) => {
            log_cmd_err(&trace_id, "ai_get_active_session", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn ai_reset_session(state: State<'_, AppState>) -> AppResult<AiResetSessionResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "ai_agent::controller", "ai_reset_session 호출");
    match state.ai_agent.reset_session().await {
        Ok(session) => Ok(AiResetSessionResponse { session }),
        Err(err) => {
            log_cmd_err(&trace_id, "ai_reset_session", &err);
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
) -> AppResult<AiSendMessageResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "ai_agent::controller", "ai_send_message 호출");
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
        })
        .await
    {
        Ok((task_id, user_message_id)) => Ok(AiSendMessageResponse {
            task_id,
            user_message_id,
        }),
        Err(err) => {
            log_cmd_err(&trace_id, "ai_send_message", &err);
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
    log_info(&trace_id, "ai_agent::controller", "ai_submit_interview 호출");
    match state.ai_agent.submit_interview(&task_id, answers).await {
        Ok(accepted) => Ok(AiAcceptedResponse { accepted }),
        Err(err) => {
            log_cmd_err(&trace_id, "ai_submit_interview", &err);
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
    log_info(&trace_id, "ai_agent::controller", "ai_resolve_plan 호출");
    match state
        .ai_agent
        .resolve_plan(&task_id, &action, selected_step_ids, revision_prompt)
        .await
    {
        Ok(accepted) => Ok(AiAcceptedResponse { accepted }),
        Err(err) => {
            log_cmd_err(&trace_id, "ai_resolve_plan", &err);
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
    log_info(
        &trace_id,
        "ai_agent::controller",
        "ai_grant_sensitive_override 호출",
    );
    match state.ai_agent.grant_sensitive_override(&tab_id).await {
        Ok(granted) => Ok(AiGrantOverrideResponse { granted }),
        Err(err) => {
            log_cmd_err(&trace_id, "ai_grant_sensitive_override", &err);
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
    log_info(&trace_id, "ai_agent::controller", "ai_abort_task 호출");
    match state.ai_agent.abort_task(&task_id).await {
        Ok(aborted) => Ok(AiAbortResponse { aborted }),
        Err(err) => {
            log_cmd_err(&trace_id, "ai_abort_task", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn ai_set_autonomous_mode(
    state: State<'_, AppState>,
    enabled: bool,
) -> AppResult<AiAutonomousResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "ai_agent::controller", "ai_set_autonomous_mode 호출");
    match state.ai_agent.set_autonomous_mode(enabled).await {
        Ok(enabled) => Ok(AiAutonomousResponse { enabled }),
        Err(err) => {
            log_cmd_err(&trace_id, "ai_set_autonomous_mode", &err);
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
    log_info(&trace_id, "ai_agent::controller", "hitl_resolve_action 호출");
    match state
        .ai_agent
        .resolve_hitl_action(&task_id, &action_id, &decision, modified_text, reject_reason)
        .await
    {
        Ok(accepted) => Ok(AiAcceptedResponse { accepted }),
        Err(err) => {
            log_cmd_err(&trace_id, "hitl_resolve_action", &err);
            Err(err)
        }
    }
}
