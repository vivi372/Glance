pub mod clients;
pub mod domains;
pub mod shared;

use serde::Serialize;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use uuid::Uuid;

use crate::clients::filesystem::PathGuard;
use crate::clients::keyring::HybridKeyringClient;
use crate::clients::llm::HttpLlmClient;
use crate::clients::os::{OsTheme, WindowsOsClient};
use crate::clients::webview::{TauriWebviewController, WebviewRuntimeHooks};
use crate::domains::ai_agent::service::AiAgentService;
use crate::domains::browser::adblock::AdblockConfigStore;
use crate::domains::browser::repository::BrowserRepository;
use crate::domains::browser::service::{
    BrowserEventEmitter, BrowserService, ContextMenuActionEvent, NavigationUpdatedEvent,
    TabStateChangedEvent, WebviewCrashedEvent,
};
use crate::domains::security::repository::SecurityRepository;
use crate::domains::security::service::SecurityService;
use crate::domains::settings::repository::SettingsRepository;
use crate::domains::settings::service::SettingsService;
use crate::shared::db::init_sqlite_pool;
use crate::shared::error::AppError;
use crate::shared::logger::{init_logger, log_error, log_info};

/// Tauri 전역 상태 컨테이너입니다.
pub struct AppState {
    pub settings: Arc<SettingsService>,
    pub security: Arc<SecurityService>,
    pub browser: Arc<BrowserService>,
    pub ai_agent: Arc<AiAgentService>,
    pub path_guard: PathGuard,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SystemThemeChangedPayload {
    os_theme: OsTheme,
}

struct TauriBrowserEmitter {
    app_handle: AppHandle,
}

impl BrowserEventEmitter for TauriBrowserEmitter {
    fn emit_navigation_updated(&self, payload: NavigationUpdatedEvent) {
        let _ = self.app_handle.emit("browser:navigation_updated", payload);
    }

    fn emit_tab_state_changed(&self, payload: TabStateChangedEvent) {
        let _ = self.app_handle.emit("browser:tab_state_changed", payload);
    }

    fn emit_webview_crashed(&self, payload: WebviewCrashedEvent) {
        let _ = self.app_handle.emit("browser:webview_crashed", payload);
    }

    fn emit_context_menu_action(&self, payload: ContextMenuActionEvent) {
        let _ = self.app_handle.emit("browser:context_menu_action", payload);
    }
}

pub fn run() {
    let builder = tauri::Builder::default()
        .setup(|app| {
            let trace_id = Uuid::new_v4().to_string();
            let app_data_dir = app.path().app_data_dir().map_err(|e| {
                Box::new(AppError::db_init_failed(e.to_string())) as Box<dyn std::error::Error>
            })?;
            let downloads_dir = app.path().download_dir().ok();

            if let Err(err) = init_logger(&app_data_dir) {
                return Err(Box::new(AppError::db_init_failed(err)));
            }

            log_info(&trace_id, "app::setup", "Glance 백엔드 초기화를 시작합니다.");

            let path_guard = PathGuard::new(app_data_dir.clone(), downloads_dir);
            let db_path = path_guard
                .ensure_app_data_path(std::path::Path::new("glance.db"))
                .map_err(|e| Box::new(e) as Box<dyn std::error::Error>)?;

            let pool = tauri::async_runtime::block_on(init_sqlite_pool(&db_path, &trace_id))
                .map_err(|e| {
                    log_error(&trace_id, "app::setup", &e.to_string());
                    Box::new(e) as Box<dyn std::error::Error>
                })?;

            let keyring_client = Arc::new(HybridKeyringClient::new(path_guard.clone()));
            let os_client = Arc::new(WindowsOsClient);
            let llm_client = Arc::new(
                HttpLlmClient::new()
                    .map_err(|e| Box::new(e) as Box<dyn std::error::Error>)?,
            );

            let browser_repo = BrowserRepository::new(pool.clone());
            let (adblock_enabled, adblock_exceptions) =
                tauri::async_runtime::block_on(browser_repo.get_adblock_config())
                    .unwrap_or((true, Vec::new()));
            let adblock_store = AdblockConfigStore::new(adblock_enabled, adblock_exceptions);

            let webview_controller = Arc::new(TauriWebviewController::new(app.handle().clone()));
            let browser_emitter = Arc::new(TauriBrowserEmitter {
                app_handle: app.handle().clone(),
            });
            let browser_service = Arc::new(BrowserService::new_with_adblock(
                browser_repo,
                Arc::clone(&webview_controller) as Arc<dyn crate::clients::webview::WebviewController>,
                browser_emitter,
                adblock_store.clone(),
            ));
            webview_controller
                .set_hooks(Arc::clone(&browser_service) as Arc<dyn WebviewRuntimeHooks>);
            let ai_agent_service = Arc::new(AiAgentService::new(
                webview_controller as Arc<dyn crate::clients::webview::WebviewController>,
            ));

            let browser_for_hook = Arc::clone(&browser_service);
            let settings_service = Arc::new(
                SettingsService::new(
                    SettingsRepository::new(pool.clone()),
                    keyring_client,
                    os_client,
                    llm_client,
                )
                .with_adblock_hook(Arc::new(move |enabled, exceptions| {
                    browser_for_hook.update_adblock_config(enabled, exceptions);
                })),
            );
            let security_service =
                Arc::new(SecurityService::new(SecurityRepository::new(pool)));

            if let Err(keychain_err) =
                tauri::async_runtime::block_on(settings_service.check_keyring_availability())
            {
                log_error(&trace_id, "app::setup", &keychain_err.to_string());
                let _ = app.emit("settings:keychain_unavailable", keychain_err);
            }

            spawn_theme_watcher(app.handle().clone(), Arc::clone(&settings_service));

            app.manage(AppState {
                settings: settings_service,
                security: security_service,
                browser: browser_service,
                ai_agent: ai_agent_service,
                path_guard,
            });

            log_info(&trace_id, "app::setup", "Glance 백엔드 초기화가 완료되었습니다.");
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            domains::settings::controller::settings_get_all,
            domains::settings::controller::settings_update,
            domains::settings::controller::settings_test_connection,
            domains::settings::controller::settings_save_provider,
            domains::settings::controller::settings_open_default_browser_settings,
            domains::settings::controller::settings_list_site_permissions,
            domains::settings::controller::settings_upsert_site_permission,
            domains::security::controller::security_list_blocked_domains,
            domains::security::controller::security_upsert_blocked_domain,
            domains::security::controller::security_delete_blocked_domain,
            domains::browser::controller::browser_activate_tab,
            domains::browser::controller::browser_navigate,
            domains::browser::controller::browser_toggle_translate,
            domains::browser::controller::browser_set_split_view,
            domains::browser::controller::browser_open_preview,
            domains::browser::controller::browser_close_preview,
            domains::browser::controller::browser_promote_preview,
            domains::browser::controller::browser_history_action,
            domains::browser::controller::browser_set_zoom,
            domains::browser::controller::browser_set_viewport_bounds,
            domains::browser::controller::browser_set_webview_visibility,
            domains::browser::controller::browser_toggle_always_on_top,
            domains::browser::controller::browser_dispatch_context_menu_action,
            domains::ai_agent::controller::ai_set_overlay_window,
        ]);

    if let Err(err) = builder.run(tauri::generate_context!()) {
        eprintln!("Glance 실행 실패: {err}");
    }
}

fn spawn_theme_watcher(app_handle: tauri::AppHandle, settings: Arc<SettingsService>) {
    tauri::async_runtime::spawn(async move {
        let mut last_theme = settings.detect_os_theme().await;
        let mut interval = tokio::time::interval(Duration::from_secs(5));
        loop {
            interval.tick().await;
            let current = settings.detect_os_theme().await;
            if current != last_theme {
                last_theme = current;
                let _ = app_handle.emit(
                    "settings:system_theme_changed",
                    SystemThemeChangedPayload { os_theme: current },
                );
            }
        }
    });
}
