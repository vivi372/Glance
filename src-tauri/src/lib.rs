pub mod clients;
pub mod domains;
pub mod shared;

use serde::Serialize;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use uuid::Uuid;

use crate::clients::download::SystemDownloadClient;
use crate::clients::filesystem::PathGuard;
use crate::clients::keyring::HybridKeyringClient;
use crate::clients::llm::HttpLlmClient;
use crate::clients::os::{OsTheme, WindowsOsClient};
use crate::clients::webview::{TauriWebviewController, WebviewRuntimeHooks};
use crate::domains::ai_agent::repository::AiAgentRepository;
use crate::domains::ai_agent::service::{
    AiAgentService, AiEventEmitter, AiInterviewRequestedEvent, AiPlanProposedEvent,
    AiPlanStepUpdatedEvent, AiStatusChangedEvent, AiStreamChunkEvent, AiTaskFinishedEvent,
};
use crate::domains::browser::adblock::AdblockConfigStore;
use crate::domains::browser::repository::BrowserRepository;
use crate::domains::browser::service::{
    BrowserEventEmitter, BrowserService, ContextMenuActionEvent, DownloadUpdatedEvent,
    FindResultEvent, NavigationUpdatedEvent, RegionCapturedEvent, SelectionAskedEvent,
    TabStateChangedEvent, WebviewCrashedEvent,
};
use crate::domains::context::service::{ContextReaderService, ContextService};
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

    fn emit_find_result(&self, payload: FindResultEvent) {
        let _ = self.app_handle.emit("browser:find_result", payload);
    }

    fn emit_download_updated(&self, payload: DownloadUpdatedEvent) {
        let _ = self.app_handle.emit("downloads:updated", payload);
    }

    fn emit_selection_asked(&self, payload: SelectionAskedEvent) {
        let _ = self.app_handle.emit("browser:selection_asked", payload);
    }

    fn emit_region_captured(&self, payload: RegionCapturedEvent) {
        let _ = self.app_handle.emit("browser:region_captured", payload);
    }
}

struct TauriAiEmitter {
    app_handle: AppHandle,
}

impl AiEventEmitter for TauriAiEmitter {
    fn emit_status_changed(&self, payload: AiStatusChangedEvent) {
        let _ = self.app_handle.emit("ai:status_changed", payload);
    }

    fn emit_interview_requested(&self, payload: AiInterviewRequestedEvent) {
        let _ = self.app_handle.emit("ai:interview_requested", payload);
    }

    fn emit_plan_proposed(&self, payload: AiPlanProposedEvent) {
        let _ = self.app_handle.emit("ai:plan_proposed", payload);
    }

    fn emit_plan_step_updated(&self, payload: AiPlanStepUpdatedEvent) {
        let _ = self.app_handle.emit("ai:plan_step_updated", payload);
    }

    fn emit_stream_chunk(&self, payload: AiStreamChunkEvent) {
        let _ = self.app_handle.emit("ai:stream_chunk", payload);
    }

    fn emit_task_finished(&self, payload: AiTaskFinishedEvent) {
        let _ = self.app_handle.emit("ai:task_finished", payload);
    }

    fn emit_cursor_moved(&self, payload: crate::domains::ai_agent::service::AiCursorMovedEvent) {
        let _ = self.app_handle.emit("ai:cursor_moved", payload);
    }

    fn emit_tool_step(&self, payload: crate::domains::ai_agent::service::AiToolStepEvent) {
        let _ = self.app_handle.emit("ai:tool_step", payload);
    }

    fn emit_hitl_approval_requested(
        &self,
        payload: crate::domains::ai_agent::service::HitlApprovalRequestedEvent,
    ) {
        let _ = self.app_handle.emit("hitl:approval_requested", payload);
    }

    fn emit_hitl_aborted_by_user(
        &self,
        payload: crate::domains::ai_agent::service::HitlAbortedByUserEvent,
    ) {
        let _ = self.app_handle.emit("hitl:aborted_by_user", payload);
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

            let path_guard = PathGuard::new(app_data_dir.clone(), downloads_dir.clone());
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
            let downloads_root = downloads_dir.unwrap_or_else(|| app_data_dir.join("downloads"));
            let download_client = Arc::new(
                SystemDownloadClient::new(path_guard.clone(), downloads_root)
                    .map_err(|e| Box::new(e) as Box<dyn std::error::Error>)?,
            );
            let context_reader = Arc::new(ContextReaderService::new());
            let context_service = Arc::new(ContextService::new(
                Arc::clone(&webview_controller) as Arc<dyn crate::clients::webview::WebviewController>,
            ));

            let browser_service = Arc::new(BrowserService::new_with_deps(
                browser_repo,
                Arc::clone(&webview_controller) as Arc<dyn crate::clients::webview::WebviewController>,
                browser_emitter,
                download_client,
                context_reader,
                adblock_store.clone(),
            ));
            let _ = tauri::async_runtime::block_on(browser_service.restore_session_on_startup());
            webview_controller
                .set_hooks(Arc::clone(&browser_service) as Arc<dyn WebviewRuntimeHooks>);

            let security_service =
                Arc::new(SecurityService::new(SecurityRepository::new(pool.clone())));
            let browser_for_hook = Arc::clone(&browser_service);
            let settings_service = Arc::new(
                SettingsService::new(
                    SettingsRepository::new(pool.clone()),
                    Arc::clone(&keyring_client) as Arc<dyn crate::clients::keyring::KeyringClient>,
                    os_client,
                    Arc::clone(&llm_client) as Arc<dyn crate::clients::llm::LlmClient>,
                )
                .with_adblock_hook(Arc::new(move |enabled, exceptions| {
                    browser_for_hook.update_adblock_config(enabled, exceptions);
                })),
            );

            let ai_emitter = Arc::new(TauriAiEmitter {
                app_handle: app.handle().clone(),
            });
            let ai_agent_service = Arc::new(AiAgentService::new_with_deps(
                Arc::new(AiAgentRepository::new(pool)),
                Arc::clone(&browser_service),
                Arc::clone(&settings_service),
                context_service,
                Arc::clone(&security_service),
                Arc::clone(&keyring_client) as Arc<dyn crate::clients::keyring::KeyringClient>,
                Arc::clone(&llm_client) as Arc<dyn crate::clients::llm::LlmClient>,
                webview_controller as Arc<dyn crate::clients::webview::WebviewController>,
                ai_emitter,
            ));

            let ai_for_resolve = Arc::clone(&ai_agent_service);
            let ai_for_abort = Arc::clone(&ai_agent_service);
            browser_service.set_hitl_hooks(
                Arc::new(move |task_id, action_id, decision, modified_text, reject_reason| {
                    let svc = Arc::clone(&ai_for_resolve);
                    let tid = task_id.to_string();
                    let aid = action_id.to_string();
                    let dec = decision.to_string();
                    tauri::async_runtime::spawn(async move {
                        let _ = svc
                            .resolve_hitl_action(&tid, &aid, &dec, modified_text, reject_reason)
                            .await;
                    });
                }),
                Arc::new(move |tab_id, task_id, trigger| {
                    let svc = Arc::clone(&ai_for_abort);
                    let tab = tab_id.to_string();
                    let tid = task_id.to_string();
                    let trig = trigger.to_string();
                    tauri::async_runtime::spawn(async move {
                        svc.notify_hitl_aborted_by_user(&tab, &tid, &trig).await;
                    });
                }),
            );

            let ai_for_crash = Arc::clone(&ai_agent_service);
            browser_service.set_crash_hook(Arc::new(move |crashed_tab_id| {
                let svc = Arc::clone(&ai_for_crash);
                let tab = crashed_tab_id.to_string();
                tauri::async_runtime::spawn(async move {
                    let _ = svc.abort_tasks_for_tab(&tab).await;
                });
            }));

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
            domains::browser::controller::browser_create_tab,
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
            domains::browser::controller::browser_get_tabs,
            domains::browser::controller::browser_close_tab,
            domains::browser::controller::browser_reopen_closed_tab,
            domains::browser::controller::browser_toggle_pin_tab,
            domains::browser::controller::browser_toggle_mute_tab,
            domains::browser::controller::browser_list_tab_groups,
            domains::browser::controller::browser_upsert_tab_group,
            domains::browser::controller::browser_delete_tab_group,
            domains::browser::controller::browser_assign_tab_group,
            domains::browser::controller::browser_get_autocomplete,
            domains::browser::controller::browser_get_reader_content,
            domains::browser::controller::browser_list_boosts,
            domains::browser::controller::browser_upsert_boost,
            domains::browser::controller::browser_delete_boost,
            domains::browser::controller::browser_find_in_page,
            domains::browser::controller::browser_print_page,
            domains::browser::controller::browser_save_page,
            domains::browser::controller::browser_open_external,
            domains::browser::controller::browser_clear_browsing_data,
            domains::browser::controller::browser_list_bookmarks,
            domains::browser::controller::browser_toggle_bookmark,
            domains::browser::controller::browser_list_history,
            domains::browser::controller::browser_clear_history,
            domains::browser::controller::browser_list_downloads,
            domains::browser::controller::browser_cancel_download,
            domains::browser::controller::browser_open_download_file,
            domains::browser::controller::browser_open_download_folder,
            domains::browser::controller::browser_clear_download_history,
            domains::ai_agent::controller::ai_set_overlay_window,
            domains::ai_agent::controller::ai_get_active_session,
            domains::ai_agent::controller::ai_reset_session,
            domains::ai_agent::controller::ai_send_message,
            domains::ai_agent::controller::ai_submit_interview,
            domains::ai_agent::controller::ai_resolve_plan,
            domains::ai_agent::controller::ai_grant_sensitive_override,
            domains::ai_agent::controller::ai_abort_task,
            domains::ai_agent::controller::ai_set_autonomous_mode,
            domains::ai_agent::controller::hitl_resolve_action,
        ])
        .on_window_event({
            let last_main_pos: std::sync::Mutex<Option<tauri::PhysicalPosition<i32>>> =
                std::sync::Mutex::new(None);
            move |window, event| {
                let label = window.label();
                if label == "main" {
                    match event {
                        tauri::WindowEvent::CloseRequested { .. } => {
                            if let Some(overlay) = window.app_handle().get_webview_window("ai_overlay") {
                                let _ = overlay.close();
                            }
                            window.app_handle().exit(0);
                            return;
                        }
                        tauri::WindowEvent::Moved(pos) => {
                            let delta = if let Ok(mut guard) = last_main_pos.lock() {
                                let d = guard.map(|prev| (pos.x - prev.x, pos.y - prev.y));
                                *guard = Some(*pos);
                                d
                            } else {
                                None
                            };
                            if let Some((dx, dy)) = delta {
                                if dx != 0 || dy != 0 {
                                    if let Some(overlay) =
                                        window.app_handle().get_webview_window("ai_overlay")
                                    {
                                        if overlay.is_visible().unwrap_or(false) {
                                            if let Ok(ov_pos) = overlay.outer_position() {
                                                let _ = overlay.set_position(
                                                    tauri::PhysicalPosition::new(
                                                        ov_pos.x + dx,
                                                        ov_pos.y + dy,
                                                    ),
                                                );
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        _ => {}
                    }
                }
                if (label == "main" || label == "ai_overlay")
                    && matches!(event, tauri::WindowEvent::Focused(_))
                {
                    let app = window.app_handle().clone();
                    if let tauri::WindowEvent::Focused(true) = event {
                        if let (Some(main_win), Some(overlay)) = (
                            app.get_webview_window("main"),
                            app.get_webview_window("ai_overlay"),
                        ) {
                            let is_app_focused = main_win.is_focused().unwrap_or(false)
                                || overlay.is_focused().unwrap_or(false);
                            if is_app_focused && clients::webview::is_overlay_active() {
                                let _ = overlay.set_always_on_top(true);
                                let _ = overlay.show();
                            }
                        }
                    } else {
                        tauri::async_runtime::spawn(async move {
                            tokio::time::sleep(Duration::from_millis(60)).await;
                            if let (Some(main_win), Some(overlay)) = (
                                app.get_webview_window("main"),
                                app.get_webview_window("ai_overlay"),
                            ) {
                                let is_app_focused = main_win.is_focused().unwrap_or(false)
                                    || overlay.is_focused().unwrap_or(false);
                                if !is_app_focused {
                                    let _ = overlay.set_always_on_top(false);
                                    let _ = overlay.hide();
                                }
                            }
                        });
                    }
                }
            }
        });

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
