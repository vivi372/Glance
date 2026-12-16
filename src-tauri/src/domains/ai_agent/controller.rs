use serde::Serialize;
use tauri::State;
use uuid::Uuid;

use crate::clients::webview::OverlayMode;
use crate::shared::error::AppResult;
use crate::shared::logger::{log_error, log_info};
use crate::AppState;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiOverlayResponse {
    pub success: bool,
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
            log_error(
                &trace_id,
                "ai_agent::controller",
                &format!("ai_set_overlay_window 실패 [{}]: {}", err.code, err.message),
            );
            Err(err)
        }
    }
}
