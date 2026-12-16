use serde::Serialize;
use tauri::State;
use uuid::Uuid;

use crate::domains::security::repository::BlockedDomainDto;
use crate::shared::error::AppResult;
use crate::shared::logger::log_info;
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
    let items = state.security.list_blocked_domains().await?;
    Ok(BlockedDomainListResponse { items })
}

#[tauri::command]
#[allow(non_snake_case)]
pub async fn security_upsert_blocked_domain(
    state: State<'_, AppState>,
    domainPattern: String,
    isEnabled: bool,
) -> AppResult<BlockedDomainItemResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "security::controller", "security_upsert_blocked_domain 호출");
    let item = state
        .security
        .upsert_blocked_domain(&domainPattern, isEnabled)
        .await?;
    Ok(BlockedDomainItemResponse { item })
}

#[tauri::command]
pub async fn security_delete_blocked_domain(
    state: State<'_, AppState>,
    id: String,
) -> AppResult<DeleteSuccessResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "security::controller", "security_delete_blocked_domain 호출");
    let success = state.security.delete_blocked_domain(&id).await?;
    Ok(DeleteSuccessResponse { success })
}
