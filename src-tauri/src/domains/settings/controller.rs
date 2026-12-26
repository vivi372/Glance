use serde::Serialize;
use std::time::Instant;
use tauri::State;
use uuid::Uuid;

use crate::clients::keyring::StorageBackend;
use crate::clients::llm::{ProviderType, TestConnectionResult};
use crate::clients::os::OsTheme;
use crate::domains::settings::repository::SitePermissionDto;
use crate::domains::settings::service::{
    AppSettingsDto, AppSettingsPatch, ProviderConfigDto, ProviderRole, SettingsGetAllResult,
    SettingsUpdateResult,
};
use crate::shared::error::AppResult;
use crate::shared::logger::{log_ipc_err, log_ipc_ok};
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
    pub default_provider: ProviderConfigDto,
    pub vision_provider: ProviderConfigDto,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsUpdateResponse {
    pub settings: AppSettingsDto,
    pub resolved_theme: OsTheme,
}

#[tauri::command]
pub async fn settings_get_all(state: State<'_, AppState>) -> AppResult<SettingsGetAllResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    match state.settings.get_all().await {
        Ok(SettingsGetAllResult {
            settings,
            resolved_theme,
            default_provider,
            vision_provider,
        }) => {
            let theme_str = match resolved_theme {
                crate::clients::os::OsTheme::Dark => "dark",
                crate::clients::os::OsTheme::Light => "light",
            };
            state.webview_controller.apply_resolved_theme(theme_str);
            state
                .webview_controller
                .apply_dark_mode_exceptions(&settings.dark_mode_exceptions);
            log_ipc_ok(
                &trace_id,
                "settings::controller",
                "settings_get_all",
                "{}",
                &format!(
                    "default={:?},vision={:?}",
                    default_provider.provider_type, vision_provider.provider_type
                ),
                started.elapsed().as_millis(),
            );
            Ok(SettingsGetAllResponse {
                settings,
                resolved_theme,
                default_provider,
                vision_provider,
            })
        }
        Err(err) => {
            log_ipc_err(
                &trace_id,
                "settings::controller",
                "settings_get_all",
                "{}",
                &err,
                started.elapsed().as_millis(),
            );
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn settings_update(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    patch: AppSettingsPatch,
) -> AppResult<SettingsUpdateResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let params = format!(
        "theme={:?},dockAutoHide={:?},alwaysOnTop={:?}",
        patch.theme, patch.dock_auto_hide, patch.always_on_top
    );
    match state.settings.update(patch).await {
        Ok(SettingsUpdateResult {
            settings,
            resolved_theme,
        }) => {
            let theme_str = match resolved_theme {
                crate::clients::os::OsTheme::Dark => "dark",
                crate::clients::os::OsTheme::Light => "light",
            };
            state.webview_controller.apply_resolved_theme(theme_str);
            state
                .webview_controller
                .apply_dark_mode_exceptions(&settings.dark_mode_exceptions);
            let _ = tauri::Emitter::emit(
                &app,
                "settings:dark_mode_exceptions_changed",
                serde_json::json!({ "darkModeExceptions": settings.dark_mode_exceptions }),
            );
            log_ipc_ok(
                &trace_id,
                "settings::controller",
                "settings_update",
                &params,
                &format!("resolvedTheme={resolved_theme:?}"),
                started.elapsed().as_millis(),
            );
            Ok(SettingsUpdateResponse {
                settings,
                resolved_theme,
            })
        }
        Err(err) => {
            log_ipc_err(
                &trace_id,
                "settings::controller",
                "settings_update",
                &params,
                &err,
                started.elapsed().as_millis(),
            );
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn settings_test_connection(
    state: State<'_, AppState>,
    provider_type: ProviderType,
    api_key: Option<String>,
    role: Option<ProviderRole>,
) -> AppResult<TestConnectionResult> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let target_role = role.unwrap_or_default();
    let params = format!(
        "role={target_role:?},provider={provider_type:?},hasApiKey={}",
        api_key.as_ref().is_some_and(|k| !k.trim().is_empty())
    );
    match state
        .settings
        .test_connection_for_role(target_role, provider_type, api_key)
        .await
    {
        Ok(res) => {
            log_ipc_ok(
                &trace_id,
                "settings::controller",
                "settings_test_connection",
                &params,
                &format!("ok={},models={}", res.ok, res.models.len()),
                started.elapsed().as_millis(),
            );
            Ok(res)
        }
        Err(err) => {
            log_ipc_err(
                &trace_id,
                "settings::controller",
                "settings_test_connection",
                &params,
                &err,
                started.elapsed().as_millis(),
            );
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn settings_save_provider(
    state: State<'_, AppState>,
    provider_type: ProviderType,
    model: String,
    api_key: Option<String>,
    set_active: bool,
    role: Option<ProviderRole>,
) -> AppResult<SaveProviderResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    let target_role = role.unwrap_or_default();
    let params = format!(
        "role={target_role:?},provider={provider_type:?},model={model},setActive={set_active},hasApiKey={}",
        api_key.as_ref().is_some_and(|k| !k.trim().is_empty())
    );
    match state
        .settings
        .save_provider_for_role(
            target_role,
            provider_type,
            model,
            api_key,
            set_active,
            &trace_id,
        )
        .await
    {
        Ok(res) => {
            log_ipc_ok(
                &trace_id,
                "settings::controller",
                "settings_save_provider",
                &params,
                &format!("saved={},backend={:?}", res.saved, res.storage_backend),
                started.elapsed().as_millis(),
            );
            Ok(SaveProviderResponse {
                saved: res.saved,
                storage_backend: res.storage_backend,
            })
        }
        Err(err) => {
            log_ipc_err(
                &trace_id,
                "settings::controller",
                "settings_save_provider",
                &params,
                &err,
                started.elapsed().as_millis(),
            );
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn settings_open_default_browser_settings(
    state: State<'_, AppState>,
) -> AppResult<OpenBrowserSettingsResponse> {
    let trace_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    match state.settings.open_default_browser_settings().await {
        Ok(opened) => {
            log_ipc_ok(
                &trace_id,
                "settings::controller",
                "settings_open_default_browser_settings",
                "{}",
                &format!("opened={opened}"),
                started.elapsed().as_millis(),
            );
            Ok(OpenBrowserSettingsResponse { opened })
        }
        Err(err) => {
            log_ipc_err(
                &trace_id,
                "settings::controller",
                "settings_open_default_browser_settings",
                "{}",
                &err,
                started.elapsed().as_millis(),
            );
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
    let started = Instant::now();
    let params = format!("domain={domain:?}");
    match state
        .settings
        .list_site_permissions(domain.as_deref())
        .await
    {
        Ok(items) => {
            log_ipc_ok(
                &trace_id,
                "settings::controller",
                "settings_list_site_permissions",
                &params,
                &format!("count={}", items.len()),
                started.elapsed().as_millis(),
            );
            Ok(SitePermissionListResponse { items })
        }
        Err(err) => {
            log_ipc_err(
                &trace_id,
                "settings::controller",
                "settings_list_site_permissions",
                &params,
                &err,
                started.elapsed().as_millis(),
            );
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
    let started = Instant::now();
    let params = format!("domain={domain},permissionType={permission_type},decision={decision}");
    match state
        .settings
        .upsert_site_permission(&domain, &permission_type, &decision)
        .await
    {
        Ok(item) => {
            log_ipc_ok(
                &trace_id,
                "settings::controller",
                "settings_upsert_site_permission",
                &params,
                &format!("id={}", item.id),
                started.elapsed().as_millis(),
            );
            Ok(SitePermissionItemResponse { item })
        }
        Err(err) => {
            log_ipc_err(
                &trace_id,
                "settings::controller",
                "settings_upsert_site_permission",
                &params,
                &err,
                started.elapsed().as_millis(),
            );
            Err(err)
        }
    }
}

/// E2E 테스트 전용: 프로바이더별 Mock 엔드포인트 URL을 런타임에 주입/해제한다.
#[tauri::command]
pub async fn settings_set_mock_endpoints_for_test(
    state: State<'_, AppState>,
    google: Option<String>,
    anthropic: Option<String>,
    exaone: Option<String>,
) -> AppResult<()> {
    state.llm_client.set_mock_endpoints(google, anthropic, exaone);
    Ok(())
}
