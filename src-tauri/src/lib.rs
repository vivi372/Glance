pub mod clients;
pub mod domains;
pub mod shared;
mod window_lifecycle;

pub(crate) use window_lifecycle::request_app_exit;

use std::sync::Arc;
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
    AiPopupChangedEvent, BrowserEventEmitter, BrowserService, ContextMenuActionEvent,
    DownloadUpdatedEvent, FindResultEvent, NavigationUpdatedEvent, RegionCapturedEvent,
    SelectionAskedEvent, TabStateChangedEvent, ThumbnailUpdatedEvent, WebviewCrashedEvent,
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
    pub skills: Arc<domains::skills::service::SkillService>,
    pub browser: Arc<BrowserService>,
    pub ai_agent: Arc<AiAgentService>,
    pub webview_controller: Arc<TauriWebviewController>,
    pub path_guard: PathGuard,
    pub llm_client: Arc<HttpLlmClient>,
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

    fn emit_thumbnail_updated(&self, payload: ThumbnailUpdatedEvent) {
        let _ = self.app_handle.emit("browser:thumbnail_updated", payload);
    }

    fn emit_reader_state_changed(&self, reader_tab_id: Option<String>) {
        let _ = self.app_handle.emit(
            "browser:reader_state_changed",
            serde_json::json!({ "readerTabId": reader_tab_id }),
        );
    }

    fn emit_bookmarks_changed(&self) {
        let _ = self
            .app_handle
            .emit("browser:bookmarks_changed", serde_json::json!({}));
    }

    fn emit_tab_ready_to_reveal(&self, tab_id: &str) {
        let _ = self.app_handle.emit(
            "browser:tab_ready_to_reveal",
            serde_json::json!({ "tabId": tab_id }),
        );
    }

    fn emit_ai_popup_changed(&self, payload: AiPopupChangedEvent) {
        let _ = self.app_handle.emit("browser:ai_popup_changed", payload);
    }

    fn emit_state_snapshot(
        &self,
        payload: domains::browser::service::BrowserStateSnapshotEvent,
    ) {
        let _ = self.app_handle.emit("browser:state_snapshot", payload);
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

    fn emit_skill_save_requested(
        &self,
        payload: domains::ai_agent::service::AiSkillSaveRequestedEvent,
    ) {
        let _ = self.app_handle.emit("ai:skill_save_requested", payload);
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

    fn emit_reader_refine_chunk(
        &self,
        payload: crate::domains::ai_agent::service::ReaderRefineChunkEvent,
    ) {
        let _ = self.app_handle.emit_to("main", "reader:refine_chunk", payload);
    }

    fn emit_reader_refine_done(
        &self,
        payload: crate::domains::ai_agent::service::ReaderRefineDoneEvent,
    ) {
        let _ = self.app_handle.emit_to("main", "reader:refine_done", payload);
    }

    fn emit_reader_refine_error(
        &self,
        payload: crate::domains::ai_agent::service::ReaderRefineErrorEvent,
    ) {
        let _ = self.app_handle.emit_to("main", "reader:refine_error", payload);
    }
}

#[tauri::command]
fn app_is_ready(state: tauri::State<'_, AppState>) -> bool {
    let _ = &*state;
    true
}

#[tauri::command]
fn app_request_exit(app_handle: AppHandle) {
    request_app_exit(&app_handle);
}

#[tauri::command]
fn app_log_frontend(
    level: String,
    trace_id: String,
    target: String,
    window_label: Option<String>,
    message: String,
) {
    let safe_target = if target.starts_with("frontend::") {
        target
    } else {
        format!("frontend::{target}")
    };
    let truncated = if message.chars().count() > 800 {
        let head: String = message.chars().take(800).collect();
        format!("{head}...(총 {}자)", message.chars().count())
    } else {
        message
    };
    shared::logger::log_frontend_event(
        &level,
        &trace_id,
        &safe_target,
        window_label.as_deref(),
        &truncated,
    );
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

            let thumbnail_dir = path_guard
                .ensure_app_data_path(std::path::Path::new("thumbnails"))
                .ok();
            let mut browser_svc = BrowserService::new_with_deps(
                browser_repo,
                Arc::clone(&webview_controller) as Arc<dyn crate::clients::webview::WebviewController>,
                browser_emitter,
                download_client,
                context_reader,
                adblock_store.clone(),
            );
            if let Some(dir) = thumbnail_dir {
                browser_svc = browser_svc.with_thumbnail_cache_dir(dir);
            }
            let browser_service = Arc::new(browser_svc);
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

            let skill_service = Arc::new(domains::skills::service::SkillService::new(
                Some(app_data_dir.join("skills.json")),
                Arc::clone(&security_service),
            ));
            let app_for_skills = app.handle().clone();
            skill_service.set_on_changed(Arc::new(move || {
                let _ = app_for_skills.emit("skills:changed", serde_json::json!({}));
            }));

            let ai_emitter = Arc::new(TauriAiEmitter {
                app_handle: app.handle().clone(),
            });
            let ai_agent_service = Arc::new(AiAgentService::new_with_deps(
                Arc::new(AiAgentRepository::new(pool)),
                Arc::clone(&browser_service),
                Arc::clone(&settings_service),
                context_service,
                Arc::clone(&security_service),
                Arc::clone(&skill_service),
                Arc::clone(&keyring_client) as Arc<dyn crate::clients::keyring::KeyringClient>,
                Arc::clone(&llm_client) as Arc<dyn crate::clients::llm::LlmClient>,
                Arc::clone(&webview_controller) as Arc<dyn crate::clients::webview::WebviewController>,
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

            let ai_for_tr_batch = Arc::clone(&ai_agent_service);
            let wv_for_tr_batch = Arc::clone(&webview_controller);
            let ai_for_tr_cancel = Arc::clone(&ai_agent_service);
            browser_service.set_translate_callbacks(
                Arc::new(move |tab_id, request_id, items_json| {
                    let svc = Arc::clone(&ai_for_tr_batch);
                    let wv = Arc::clone(&wv_for_tr_batch);
                    let tid = tab_id.to_string();
                    let rid = request_id.to_string();
                    tauri::async_runtime::spawn(async move {
                        let items = serde_json::from_value::<
                            Vec<domains::ai_agent::service::translator::TranslateItemInput>,
                        >(items_json)
                        .unwrap_or_default();
                        let res = svc
                            .translate_page_batch(
                                domains::ai_agent::service::translator::TranslateBatchRequest {
                                    tab_id: tid.clone(),
                                    request_id: rid.clone(),
                                    items,
                                },
                            )
                            .await;
                        let payload = match res {
                            Ok(ok) => serde_json::json!({
                                "requestId": rid,
                                "items": ok.items,
                            }),
                            Err(err) => serde_json::json!({
                                "requestId": rid,
                                "error": err.message,
                                "items": [],
                            }),
                        };
                        let payload_str =
                            serde_json::to_string(&payload).unwrap_or_else(|_| "{}".to_string());
                        let js = format!(
                            "window.__GLANCE_TRANSLATE_API__?.onBatchResult?.({payload_str});"
                        );
                        let _ = crate::clients::webview::WebviewController::eval_webview_script(
                            &*wv, &tid, &js,
                        )
                        .await;
                    });
                }),
                Arc::new(move |tab_id| {
                    ai_for_tr_cancel.cancel_translation_for_tab(tab_id);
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

            let app_handle_for_dismiss = app.handle().clone();
            use tauri::Listener;
            app.listen("ui:dismiss_ephemeral", move |event| {
                let payload = event.payload();
                if payload.contains("\"webview:") {
                    return;
                }
                for (label, wv) in app_handle_for_dismiss.webviews() {
                    if matches!(
                        label.as_str(),
                        "main"
                            | "dock"
                            | "ai_overlay"
                            | "split_bar_left"
                            | "split_bar_right"
                            | "fx_overlay"
                    ) {
                        continue;
                    }
                    let _ = wv.eval(
                        "window.__GLANCE_DISMISS_EPHEMERAL__ && window.__GLANCE_DISMISS_EPHEMERAL__();",
                    );
                }
            });

            let app_handle_for_dock_focus = app.handle().clone();
            app.listen("browser:dock_focus_address", move |_| {
                if let Some(dock) = app_handle_for_dock_focus.get_webview_window("dock") {
                    let _ = dock.show();
                    let _ = dock.set_focus();
                    #[cfg(windows)]
                    if let Ok(hwnd) = dock.hwnd() {
                        #[link(name = "user32")]
                        extern "system" {
                            fn SetForegroundWindow(h: *mut core::ffi::c_void) -> i32;
                        }
                        unsafe {
                            let _ = SetForegroundWindow(hwnd.0 as *mut core::ffi::c_void);
                        }
                    }
                }
            });

            if let Ok(initial_settings) = tauri::async_runtime::block_on(settings_service.get_all()) {
                let theme_str = match initial_settings.resolved_theme {
                    OsTheme::Dark => "dark",
                    OsTheme::Light => "light",
                };
                webview_controller.apply_resolved_theme(theme_str);
            }

            window_lifecycle::spawn_theme_watcher(
                app.handle().clone(),
                Arc::clone(&settings_service),
                Arc::clone(&webview_controller),
            );

            app.manage(AppState {
                settings: settings_service,
                security: security_service,
                skills: skill_service,
                browser: browser_service,
                ai_agent: ai_agent_service,
                webview_controller,
                path_guard,
                llm_client,
            });

            #[cfg(windows)]
            if let Some(main_win) = app.get_window("main") {
                if let Ok(main_hwnd) = main_win.hwnd() {
                    use windows_sys::Win32::UI::WindowsAndMessaging::{
                        GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, GWLP_HWNDPARENT,
                        GWL_EXSTYLE, GWL_STYLE, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
                        SWP_NOZORDER, WS_EX_NOACTIVATE, WS_EX_TRANSPARENT,
                    };
                    for label in [
                        "ai_overlay",
                        "dock",
                        "split_bar_left",
                        "split_bar_right",
                        "fx_overlay",
                    ] {
                        if let Some(child_win) = app.get_webview_window(label) {
                            let _ = child_win.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)));
                            if let Ok(child_hwnd) = child_win.hwnd() {
                                unsafe {
                                    #[link(name = "kernel32")]
                                    extern "system" {
                                        fn LoadLibraryA(lpLibFileName: *const u8) -> *mut core::ffi::c_void;
                                        fn GetProcAddress(
                                            hModule: *mut core::ffi::c_void,
                                            lpProcName: *const u8,
                                        ) -> *mut core::ffi::c_void;
                                    }
                                    type DwmSetAttrFn = unsafe extern "system" fn(
                                        *mut core::ffi::c_void,
                                        u32,
                                        *const core::ffi::c_void,
                                        u32,
                                    ) -> i32;
                                    #[repr(C)]
                                    struct Margins {
                                        left: i32,
                                        right: i32,
                                        top: i32,
                                        bottom: i32,
                                    }
                                    type DwmExtendFn = unsafe extern "system" fn(
                                        *mut core::ffi::c_void,
                                        *const Margins,
                                    ) -> i32;
                                    // Windows 11 DWM 코너 라운딩/1px 외곽선 제거 + 전체 투명 클라이언트 영역 확장
                                    let dwm = LoadLibraryA(b"dwmapi.dll\0".as_ptr());
                                    if !dwm.is_null() {
                                        let proc = GetProcAddress(
                                            dwm,
                                            b"DwmSetWindowAttribute\0".as_ptr(),
                                        );
                                        if !proc.is_null() {
                                            let set_attr: DwmSetAttrFn = core::mem::transmute(proc);
                                            let corner_none: u32 = 1; // DWMWCP_DONOTROUND
                                            let _ = set_attr(
                                                child_hwnd.0 as _,
                                                33, // DWMWA_WINDOW_CORNER_PREFERENCE
                                                (&corner_none as *const u32).cast(),
                                                4,
                                            );
                                            let border_none: u32 = 0xFFFFFFFE; // DWMWA_COLOR_NONE
                                            let _ = set_attr(
                                                child_hwnd.0 as _,
                                                34, // DWMWA_BORDER_COLOR
                                                (&border_none as *const u32).cast(),
                                                4,
                                            );
                                        }
                                        let ext_proc = GetProcAddress(
                                            dwm,
                                            b"DwmExtendFrameIntoClientArea\0".as_ptr(),
                                        );
                                        if !ext_proc.is_null() {
                                            let extend: DwmExtendFn = core::mem::transmute(ext_proc);
                                            let margins = Margins { left: -1, right: -1, top: -1, bottom: -1 };
                                            let _ = extend(child_hwnd.0 as _, &margins);
                                        }
                                    }
                                    // WS_CAPTION | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_SYSMENU 제거 후 WS_POPUP 강제
                                    let cur_style = GetWindowLongPtrW(child_hwnd.0 as _, GWL_STYLE);
                                    let mut clean_style = (cur_style & !(0x00CF_0000isize)) | (0x8000_0000u32 as isize);
                                    if label == "fx_overlay" {
                                        // WS_DISABLED(0x08000000)로 시각 전용 오버레이가 입력·포커스를 가로채지 못하게 원천 차단
                                        clean_style |= 0x0800_0000isize;
                                    }
                                    SetWindowLongPtrW(child_hwnd.0 as _, GWL_STYLE, clean_style);

                                    // WS_EX_APPWINDOW | WS_EX_WINDOWEDGE | WS_EX_DLGMODALFRAME | WS_EX_CLIENTEDGE 제거 후 WS_EX_TOOLWINDOW 강제
                                    let cur_ex = GetWindowLongPtrW(child_hwnd.0 as _, GWL_EXSTYLE);
                                    let mut clean_ex = (cur_ex & !(0x0004_0301isize)) | 0x0000_0080isize;
                                    if label == "fx_overlay" {
                                        let _ = child_win.set_ignore_cursor_events(true);
                                        clean_ex |= (WS_EX_TRANSPARENT as isize) | (WS_EX_NOACTIVATE as isize);
                                    }
                                    SetWindowLongPtrW(child_hwnd.0 as _, GWL_EXSTYLE, clean_ex);
                                    SetWindowLongPtrW(
                                        child_hwnd.0 as _,
                                        GWLP_HWNDPARENT,
                                        main_hwnd.0 as isize,
                                    );
                                    if label == "ai_overlay" {
                                        window_lifecycle::install_frameless_subclass(child_hwnd.0 as isize);
                                    }
                                    let flags = SWP_NOMOVE
                                        | SWP_NOSIZE
                                        | SWP_NOZORDER
                                        | SWP_NOACTIVATE
                                        | if label == "ai_overlay" { 0x0020 } else { 0 };
                                    SetWindowPos(
                                        child_hwnd.0 as _,
                                        std::ptr::null_mut(),
                                        0,
                                        0,
                                        0,
                                        0,
                                        flags,
                                    );
                                }
                            }
                        }
                        if let Ok(main_hwnd) = main_win.hwnd() {
                            window_lifecycle::install_main_mouse_nav_subclass(main_hwnd.0 as isize);
                        }
                    }
                    if let (Some(dock), Ok(mp), Ok(ms), Ok(ds), Ok(scale)) = (
                        app.get_webview_window("dock"),
                        main_win.inner_position(),
                        main_win.inner_size(),
                        app.get_webview_window("dock")
                            .map(|d| d.outer_size())
                            .unwrap_or(Ok(tauri::PhysicalSize::new(520, 64))),
                        main_win.scale_factor(),
                    ) {
                        let x = mp.x + ((ms.width as i32 - ds.width as i32) / 2);
                        let y = mp.y + ms.height as i32 - ds.height as i32 - (12.0 * scale) as i32;
                        let _ = dock.set_position(tauri::PhysicalPosition::new(x, y));
                    }
                }
            }

            #[cfg(windows)]
            window_lifecycle::install_thread_mouse_nav_hook(app.handle().clone());

            log_info(&trace_id, "app::setup", "Glance 백엔드 초기화가 완료되었습니다.");
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_is_ready,
            app_request_exit,
            app_log_frontend,
            domains::settings::controller::settings_get_all,
            domains::settings::controller::settings_update,
            domains::settings::controller::settings_test_connection,
            domains::settings::controller::settings_save_provider,
            domains::settings::controller::settings_open_default_browser_settings,
            domains::settings::controller::settings_list_site_permissions,
            domains::settings::controller::settings_upsert_site_permission,
            domains::settings::controller::settings_set_mock_endpoints_for_test,
            domains::security::controller::security_list_blocked_domains,
            domains::security::controller::security_upsert_blocked_domain,
            domains::security::controller::security_delete_blocked_domain,
            domains::security::controller::security_check_page_protection,
            domains::browser::controller::browser_create_tab,
            domains::browser::controller::browser_activate_tab,
            domains::browser::controller::browser_navigate,
            domains::browser::controller::browser_set_split_view,
            domains::browser::controller::browser_open_preview,
            domains::browser::controller::browser_close_preview,
            domains::browser::controller::browser_hide_preview,
            domains::browser::controller::browser_promote_preview,
            domains::browser::controller::browser_preview_back,
            domains::browser::controller::browser_history_action,
            domains::browser::controller::browser_set_zoom,
            domains::browser::controller::browser_set_viewport_bounds,
            domains::browser::controller::browser_set_modal_overlay,
            domains::browser::controller::browser_set_reader_open,
            domains::browser::controller::browser_toggle_always_on_top,
            domains::browser::controller::browser_dispatch_context_menu_action,
            domains::browser::controller::browser_get_tabs,
            domains::browser::controller::browser_close_tab,
            domains::browser::controller::browser_reopen_closed_tab,
            domains::browser::controller::browser_toggle_pin_tab,
            domains::browser::controller::browser_toggle_mute_tab,
            domains::browser::controller::browser_toggle_translate,
            domains::browser::controller::browser_list_tab_groups,
            domains::browser::controller::browser_upsert_tab_group,
            domains::browser::controller::browser_delete_tab_group,
            domains::browser::controller::browser_assign_tab_group,
            domains::browser::controller::browser_get_autocomplete,
            domains::browser::controller::browser_get_reader_content,
            domains::browser::controller::browser_set_reader_open,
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
            domains::browser::controller::browser_get_tab_thumbnails,
            domains::browser::controller::browser_sync_dock_window,
            domains::browser::controller::browser_detect_import_sources,
            domains::browser::controller::browser_import_data,
            domains::browser::controller::browser_sync_fx_overlay,
            domains::browser::controller::browser_set_split_bars_visible,
            domains::browser::controller::browser_start_region_capture,
            domains::browser::controller::browser_clear_captured_region_highlight,
            domains::browser::controller::browser_reveal_captured_file,
            domains::browser::controller::browser_open_ai_popup,
            domains::browser::controller::browser_close_ai_popup,
            domains::browser::controller::browser_promote_ai_popup,
            domains::browser::controller::browser_get_ai_popup_state,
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
            domains::ai_agent::controller::ai_resolve_skill_save,
            domains::ai_agent::controller::ai_translate_page_batch,
            domains::ai_agent::controller::ai_refine_reader_content,
            domains::ai_agent::controller::ai_cancel_reader_refine,
            domains::skills::controller::list_skills,
            domains::skills::controller::upsert_skill,
            domains::skills::controller::delete_skill,
        ])
        .on_window_event({
            let last_main_pos: std::sync::Mutex<Option<tauri::PhysicalPosition<i32>>> =
                std::sync::Mutex::new(None);
            move |window, event| {
                window_lifecycle::handle_window_event(window, event, &last_main_pos);
            }
        });

    match builder.build(tauri::generate_context!()) {
        Ok(app) => {
            app.run(|_app_handle, event| {
                if matches!(event, tauri::RunEvent::Exit) {
                    crate::shared::logger::flush_logger();
                }
            });
        }
        Err(err) => {
            eprintln!("Glance 실행 실패: {err}");
        }
    }
}
