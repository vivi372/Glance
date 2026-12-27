use serde::Serialize;
use std::time::Instant;
use tauri::State;
use uuid::Uuid;

use crate::domains::skills::service::{SkillDefinition, UpsertSkillInput};
use crate::shared::error::AppResult;
use crate::shared::logger::{log_ipc_err, log_ipc_ok};
use crate::AppState;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteSkillResponse {
    pub deleted: bool,
}

#[tauri::command]
pub async fn list_skills(state: State<'_, AppState>) -> AppResult<Vec<SkillDefinition>> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let list = state.skills.list_skills();
    log_ipc_ok(
        &trace_id,
        "skills::controller",
        "list_skills",
        "{}",
        &format!("count={}", list.len()),
        started.elapsed().as_millis(),
    );
    Ok(list)
}

#[tauri::command]
pub async fn upsert_skill(
    state: State<'_, AppState>,
    input: UpsertSkillInput,
) -> AppResult<SkillDefinition> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let params = format!("slug={},hasId={}", input.slug, input.id.is_some());
    match state.skills.upsert_skill(input).await {
        Ok(saved) => {
            log_ipc_ok(
                &trace_id,
                "skills::controller",
                "upsert_skill",
                &params,
                &format!("id={},slug={}", saved.id, saved.slug),
                started.elapsed().as_millis(),
            );
            Ok(saved)
        }
        Err(err) => {
            log_ipc_err(
                &trace_id,
                "skills::controller",
                "upsert_skill",
                &params,
                &err,
                started.elapsed().as_millis(),
            );
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn delete_skill(
    state: State<'_, AppState>,
    id: String,
) -> AppResult<DeleteSkillResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let params = format!("id={id}");
    match state.skills.delete_skill(&id) {
        Ok(deleted) => {
            log_ipc_ok(
                &trace_id,
                "skills::controller",
                "delete_skill",
                &params,
                &format!("deleted={deleted}"),
                started.elapsed().as_millis(),
            );
            Ok(DeleteSkillResponse { deleted })
        }
        Err(err) => {
            log_ipc_err(
                &trace_id,
                "skills::controller",
                "delete_skill",
                &params,
                &err,
                started.elapsed().as_millis(),
            );
            Err(err)
        }
    }
}
