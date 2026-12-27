use serde::Serialize;
use std::time::Instant;
use tauri::State;
use uuid::Uuid;

use crate::domains::security::repository::BlockedDomainDto;
use crate::domains::security::service::PageProtectionStatus;
use crate::shared::error::AppResult;
use crate::shared::logger::{log_ipc_err, log_ipc_ok};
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
    let started = Instant::now();
    match state.security.list_blocked_domains().await {
        Ok(items) => {
            log_ipc_ok(
                &trace_id,
                "security::controller",
                "security_list_blocked_domains",
                "{}",
                &format!("count={}", items.len()),
                started.elapsed().as_millis(),
            );
            Ok(BlockedDomainListResponse { items })
        }
        Err(err) => {
            log_ipc_err(
                &trace_id,
                "security::controller",
                "security_list_blocked_domains",
                "{}",
                &err,
                started.elapsed().as_millis(),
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
    let started = Instant::now();
    let params = format!("domainPattern={domain_pattern},isEnabled={is_enabled}");
    match state
        .security
        .upsert_blocked_domain(&domain_pattern, is_enabled)
        .await
    {
        Ok(item) => {
            log_ipc_ok(
                &trace_id,
                "security::controller",
                "security_upsert_blocked_domain",
                &params,
                &format!("id={}", item.id),
                started.elapsed().as_millis(),
            );
            Ok(BlockedDomainItemResponse { item })
        }
        Err(err) => {
            log_ipc_err(
                &trace_id,
                "security::controller",
                "security_upsert_blocked_domain",
                &params,
                &err,
                started.elapsed().as_millis(),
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
    let started = Instant::now();
    let params = format!("id={id}");
    match state.security.delete_blocked_domain(&id).await {
        Ok(success) => {
            log_ipc_ok(
                &trace_id,
                "security::controller",
                "security_delete_blocked_domain",
                &params,
                &format!("success={success}"),
                started.elapsed().as_millis(),
            );
            Ok(DeleteSuccessResponse { success })
        }
        Err(err) => {
            log_ipc_err(
                &trace_id,
                "security::controller",
                "security_delete_blocked_domain",
                &params,
                &err,
                started.elapsed().as_millis(),
            );
            Err(err)
        }
    }
}

/// 1단계 보안: 활성 탭의 민감 페이지·차단 도메인·임시 허용 여부를 조회합니다.
#[tauri::command]
pub async fn security_check_page_protection(
    state: State<'_, AppState>,
    tab_id: String,
    url: String,
) -> AppResult<PageProtectionStatus> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let params = format!("tabId={tab_id}");
    match state.security.check_page_protection(&tab_id, &url).await {
        Ok(status) => {
            log_ipc_ok(
                &trace_id,
                "security::controller",
                "security_check_page_protection",
                &params,
                &format!(
                    "sensitive={} blocked={} override={}",
                    status.is_sensitive, status.is_blocked_domain, status.has_temporary_override
                ),
                started.elapsed().as_millis(),
            );
            Ok(status)
        }
        Err(err) => {
            log_ipc_err(
                &trace_id,
                "security::controller",
                "security_check_page_protection",
                &params,
                &err,
                started.elapsed().as_millis(),
            );
            Err(err)
        }
    }
}
