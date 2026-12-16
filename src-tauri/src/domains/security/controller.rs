use serde::Serialize;
use tauri::State;
use uuid::Uuid;

use crate::domains::security::repository::BlockedDomainDto;
use crate::shared::error::AppResult;
use crate::shared::logger::{log_error, log_info};
use crate::AppState;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BlockedDomainListResponse {
    pub items: Vec<BlockedDomainDto>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BlockedDomainItemResponse {
    pub item: BlockedDomainDto,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteSuccessResponse {
    pub success: bool,
}

#[tauri::command]
pub async fn security_list_blocked_domains(
    state: State<'_, AppState>,
) -> AppResult<BlockedDomainListResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "security::controller", "security_list_blocked_domains 호출");
    match state.security.list_blocked_domains().await {
        Ok(items) => Ok(BlockedDomainListResponse { items }),
        Err(err) => {
            log_error(
                &trace_id,
                "security::controller",
                &format!("security_list_blocked_domains 실패 [{}]: {}", err.code, err.message),
            );
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn security_upsert_blocked_domain(
    state: State<'_, AppState>,
    domain_pattern: String,
    is_enabled: bool,
) -> AppResult<BlockedDomainItemResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "security::controller", "security_upsert_blocked_domain 호출");
    match state
        .security
        .upsert_blocked_domain(&domain_pattern, is_enabled)
        .await
    {
        Ok(item) => Ok(BlockedDomainItemResponse { item }),
        Err(err) => {
            log_error(
                &trace_id,
                "security::controller",
                &format!("security_upsert_blocked_domain 실패 [{}]: {}", err.code, err.message),
            );
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn security_delete_blocked_domain(
    state: State<'_, AppState>,
    id: String,
) -> AppResult<DeleteSuccessResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "security::controller", "security_delete_blocked_domain 호출");
    match state.security.delete_blocked_domain(&id).await {
        Ok(success) => Ok(DeleteSuccessResponse { success }),
        Err(err) => {
            log_error(
                &trace_id,
                "security::controller",
                &format!("security_delete_blocked_domain 실패 [{}]: {}", err.code, err.message),
            );
            Err(err)
        }
    }
}
