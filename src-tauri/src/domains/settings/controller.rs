use serde::Serialize;
use tauri::State;
use uuid::Uuid;

use crate::clients::keyring::StorageBackend;
use crate::clients::llm::{ProviderType, TestConnectionResult};
use crate::clients::os::OsTheme;
use crate::domains::settings::repository::SitePermissionDto;
use crate::domains::settings::service::{
    AppSettingsDto, AppSettingsPatch, ProviderConfigDto, SettingsGetAllResult, SettingsUpdateResult,
};
use crate::shared::error::AppResult;
use crate::shared::logger::{log_error, log_info};
use crate::AppState;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenBrowserSettingsResponse {
    pub opened: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveProviderResponse {
    pub saved: bool,
    pub storage_backend: StorageBackend,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SitePermissionListResponse {
    pub items: Vec<SitePermissionDto>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SitePermissionItemResponse {
    pub item: SitePermissionDto,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsGetAllResponse {
    pub settings: AppSettingsDto,
    pub resolved_theme: OsTheme,
    pub providers: Vec<ProviderConfigDto>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsUpdateResponse {
    pub settings: AppSettingsDto,
    pub resolved_theme: OsTheme,
}

fn log_cmd_err(trace_id: &str, cmd: &str, err: &crate::shared::error::AppError) {
    log_error(
        trace_id,
        "settings::controller",
        &format!("{cmd} 실패 [{}]: {}", err.code, err.message),
    );
}

#[tauri::command]
pub async fn settings_get_all(state: State<'_, AppState>) -> AppResult<SettingsGetAllResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "settings::controller", "settings_get_all 호출");
    match state.settings.get_all().await {
        Ok(SettingsGetAllResult {
            settings,
            resolved_theme,
            providers,
        }) => Ok(SettingsGetAllResponse {
            settings,
            resolved_theme,
            providers,
        }),
        Err(err) => {
            log_cmd_err(&trace_id, "settings_get_all", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn settings_update(
    state: State<'_, AppState>,
    patch: AppSettingsPatch,
) -> AppResult<SettingsUpdateResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "settings::controller", "settings_update 호출");
    match state.settings.update(patch).await {
        Ok(SettingsUpdateResult {
            settings,
            resolved_theme,
        }) => {
            state
                .adblock_store
                .update(settings.adblock_enabled, settings.adblock_exceptions.clone());
            Ok(SettingsUpdateResponse {
                settings,
                resolved_theme,
            })
        }
        Err(err) => {
            log_cmd_err(&trace_id, "settings_update", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn settings_test_connection(
    state: State<'_, AppState>,
    provider_type: ProviderType,
    base_url: Option<String>,
    model: String,
    api_key: Option<String>,
) -> AppResult<TestConnectionResult> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "settings::controller", "settings_test_connection 호출");
    match state
        .settings
        .test_connection(provider_type, base_url, model, api_key)
        .await
    {
        Ok(res) => Ok(res),
        Err(err) => {
            log_cmd_err(&trace_id, "settings_test_connection", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn settings_save_provider(
    state: State<'_, AppState>,
    provider_type: ProviderType,
    base_url: Option<String>,
    model: String,
    api_key: Option<String>,
    set_active: bool,
) -> AppResult<SaveProviderResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(&trace_id, "settings::controller", "settings_save_provider 호출");
    match state
        .settings
        .save_provider(provider_type, base_url, model, api_key, set_active, &trace_id)
        .await
    {
        Ok(res) => Ok(SaveProviderResponse {
            saved: res.saved,
            storage_backend: res.storage_backend,
        }),
        Err(err) => {
            log_cmd_err(&trace_id, "settings_save_provider", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn settings_open_default_browser_settings(
    state: State<'_, AppState>,
) -> AppResult<OpenBrowserSettingsResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(
        &trace_id,
        "settings::controller",
        "settings_open_default_browser_settings 호출",
    );
    match state.settings.open_default_browser_settings().await {
        Ok(opened) => Ok(OpenBrowserSettingsResponse { opened }),
        Err(err) => {
            log_cmd_err(&trace_id, "settings_open_default_browser_settings", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn settings_list_site_permissions(
    state: State<'_, AppState>,
    domain: Option<String>,
) -> AppResult<SitePermissionListResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(
        &trace_id,
        "settings::controller",
        "settings_list_site_permissions 호출",
    );
    match state
        .settings
        .list_site_permissions(domain.as_deref())
        .await
    {
        Ok(items) => Ok(SitePermissionListResponse { items }),
        Err(err) => {
            log_cmd_err(&trace_id, "settings_list_site_permissions", &err);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn settings_upsert_site_permission(
    state: State<'_, AppState>,
    domain: String,
    permission_type: String,
    decision: String,
) -> AppResult<SitePermissionItemResponse> {
    let trace_id = Uuid::new_v4().to_string();
    log_info(
        &trace_id,
        "settings::controller",
        "settings_upsert_site_permission 호출",
    );
    match state
        .settings
        .upsert_site_permission(&domain, &permission_type, &decision)
        .await
    {
        Ok(item) => Ok(SitePermissionItemResponse { item }),
        Err(err) => {
            log_cmd_err(&trace_id, "settings_upsert_site_permission", &err);
            Err(err)
        }
    }
}
