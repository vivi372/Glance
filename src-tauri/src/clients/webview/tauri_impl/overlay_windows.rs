use tauri::{Emitter, LogicalSize, Manager};

use super::{
    focus_webview_window_programmatic, is_overlay_active, set_overlay_active, TauriWebviewController,
};
use crate::clients::webview::{FxOverlayMode, OverlayMode, ViewportBounds};
use crate::shared::error::{AppError, AppResult};
use crate::shared::logger::{log_info, log_warn};

#[derive(Clone, Copy, Default)]
pub(crate) struct AiOverlayAttachState {
    pub detached: bool,
    pub rel_dx: i32,
    pub rel_dy: i32,
    pub has_offset: bool,
    pub last_programmatic_pos: Option<(i32, i32)>,
    pub prev_main_pos: Option<(i32, i32)>,
}

pub(crate) static AI_OVERLAY_ATTACH_STATE: std::sync::Mutex<AiOverlayAttachState> =
    std::sync::Mutex::new(AiOverlayAttachState {
        detached: false,
        rel_dx: 0,
        rel_dy: 0,
        has_offset: false,
        last_programmatic_pos: None,
        prev_main_pos: None,
    });

static LAST_DOCK_LOGICAL_SIZE: std::sync::Mutex<(f64, f64)> =
    std::sync::Mutex::new((360.0, 104.0));
static LAST_OVERLAY_MODE: std::sync::Mutex<OverlayMode> =
    std::sync::Mutex::new(OverlayMode::Hidden);

#[cfg(windows)]
#[repr(C)]
struct DwmMargins {
    left: i32,
    right: i32,
    top: i32,
    bottom: i32,
}

#[cfg(windows)]
type DwmSetAttrFn = unsafe extern "system" fn(
    *mut core::ffi::c_void,
    u32,
    *const core::ffi::c_void,
    u32,
) -> i32;

#[cfg(windows)]
type DwmExtendFn = unsafe extern "system" fn(*mut core::ffi::c_void, *const DwmMargins) -> i32;

#[cfg(windows)]
struct DwmApi {
    set_window_attribute: Option<DwmSetAttrFn>,
    extend_frame_into_client_area: Option<DwmExtendFn>,
}

#[cfg(windows)]
static DWM_API: std::sync::OnceLock<DwmApi> = std::sync::OnceLock::new();

#[cfg(windows)]
fn get_dwm_api() -> &'static DwmApi {
    DWM_API.get_or_init(|| unsafe {
        #[link(name = "kernel32")]
        extern "system" {
            fn LoadLibraryA(lpLibFileName: *const u8) -> *mut core::ffi::c_void;
            fn GetProcAddress(
                hModule: *mut core::ffi::c_void,
                lpProcName: *const u8,
            ) -> *mut core::ffi::c_void;
        }
        let dwm = LoadLibraryA(b"dwmapi.dll\0".as_ptr());
        if dwm.is_null() {
            return DwmApi {
                set_window_attribute: None,
                extend_frame_into_client_area: None,
            };
        }
        let set_proc = GetProcAddress(dwm, b"DwmSetWindowAttribute\0".as_ptr());
        let ext_proc = GetProcAddress(dwm, b"DwmExtendFrameIntoClientArea\0".as_ptr());
        DwmApi {
            set_window_attribute: if set_proc.is_null() {
                None
            } else {
                Some(core::mem::transmute::<*mut core::ffi::c_void, DwmSetAttrFn>(set_proc))
            },
            extend_frame_into_client_area: if ext_proc.is_null() {
                None
            } else {
                Some(core::mem::transmute::<*mut core::ffi::c_void, DwmExtendFn>(ext_proc))
            },
        }
    })
}

#[cfg(test)]
pub(crate) fn reset_ai_overlay_attach_state(rel_dx: i32, rel_dy: i32) {
    if let Ok(mut guard) = AI_OVERLAY_ATTACH_STATE.lock() {
        *guard = AiOverlayAttachState {
            detached: false,
            rel_dx,
            rel_dy,
            has_offset: true,
            last_programmatic_pos: None,
            prev_main_pos: None,
        };
    }
}

fn init_ai_overlay_attach_state(
    rel_dx: i32,
    rel_dy: i32,
    main_x: i32,
    main_y: i32,
    ov_x: i32,
    ov_y: i32,
) {
    if let Ok(mut guard) = AI_OVERLAY_ATTACH_STATE.lock() {
        *guard = AiOverlayAttachState {
            detached: false,
            rel_dx,
            rel_dy,
            has_offset: true,
            last_programmatic_pos: Some((ov_x, ov_y)),
            prev_main_pos: Some((main_x, main_y)),
        };
    }
}

/// 현재 `scale_factor` 물리 픽셀 기준으로 `dock` 창의 `SetWindowRgn`을 재계산·적용한다.
#[cfg(windows)]
pub(crate) fn apply_dock_rgn_for_scale(dock_raw: isize, scale: f64) {
    const DOCK_CANVAS_W: f64 = 640.0;
    const DOCK_CANVAS_H: f64 = 520.0;
    const RGN_PAD: f64 = 32.0;

    let (width, height) = LAST_DOCK_LOGICAL_SIZE
        .lock()
        .map(|g| *g)
        .unwrap_or((360.0, 104.0));
    let safe_w = (width + RGN_PAD * 2.0).max(160.0).min(DOCK_CANVAS_W);
    let safe_h = (height + RGN_PAD).max(24.0).min(DOCK_CANVAS_H);

    let canvas_pw = (DOCK_CANVAS_W * scale).round() as i32;
    let canvas_ph = (DOCK_CANVAS_H * scale).round() as i32;
    let rgn_w = (safe_w * scale).round() as i32;
    let rgn_h = (safe_h * scale).round() as i32;
    let rgn_left = ((canvas_pw - rgn_w) / 2).max(0);
    let rgn_right = (rgn_left + rgn_w).min(canvas_pw);
    let rgn_top = (canvas_ph - rgn_h).max(4);
    let rgn_bottom = canvas_ph;
    let rgn_radius = (36.0 * scale).round() as i32;

    use windows_sys::Win32::Graphics::Gdi::{CreateRoundRectRgn, SetWindowRgn};
    unsafe {
        let hrgn = CreateRoundRectRgn(
            rgn_left,
            rgn_top,
            rgn_right,
            rgn_bottom,
            rgn_radius,
            rgn_radius,
        );
        if !hrgn.is_null() {
            // bRedraw = 0: 영역 축소 시 Windows 비클라이언트(클래식 헤더) 1프레임 잔상 방지
            SetWindowRgn(dock_raw as _, hrgn, 0);
        }
    }
}

#[cfg(windows)]
static DOCK_ORIG_WNDPROC: std::sync::atomic::AtomicIsize = std::sync::atomic::AtomicIsize::new(0);
#[cfg(windows)]
static DOCK_SUBCLASSED_HWND: std::sync::atomic::AtomicIsize = std::sync::atomic::AtomicIsize::new(0);

#[cfg(windows)]
unsafe extern "system" fn dock_nc_suppress_wndproc(
    hwnd: *mut core::ffi::c_void,
    msg: u32,
    wparam: usize,
    lparam: isize,
) -> isize {
    use windows_sys::Win32::UI::WindowsAndMessaging::CallWindowProcW;
    const WM_NCCALCSIZE: u32 = 0x0083;
    const WM_NCPAINT: u32 = 0x0085;
    const WM_NCACTIVATE: u32 = 0x0086;

    match msg {
        WM_NCPAINT => return 0,
        WM_NCACTIVATE => return 1,
        WM_NCCALCSIZE if wparam != 0 => return 0,
        _ => {}
    }

    let orig = DOCK_ORIG_WNDPROC.load(std::sync::atomic::Ordering::Acquire);
    if orig != 0 {
        let proc_fn: unsafe extern "system" fn(
            *mut core::ffi::c_void,
            u32,
            usize,
            isize,
        ) -> isize = core::mem::transmute(orig);
        CallWindowProcW(Some(proc_fn), hwnd as _, msg, wparam, lparam)
    } else {
        0
    }
}

/// `dock` 창의 비클라이언트(클래식 타이틀바) 스타일과 Windows 11 자동 둥근 모서리를 비활성화한다.
#[cfg(windows)]
unsafe fn disable_dock_non_client_frame(dock_raw: isize) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, GWLP_WNDPROC, GWL_STYLE,
        SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, WS_BORDER,
        WS_CAPTION, WS_THICKFRAME,
    };
    extern "system" {
        fn LoadLibraryA(lp_lib_file_name: *const u8) -> *mut core::ffi::c_void;
        fn GetProcAddress(
            h_module: *mut core::ffi::c_void,
            lp_proc_name: *const u8,
        ) -> *mut core::ffi::c_void;
    }
    type DwmSetWindowAttributeFn = unsafe extern "system" fn(
        hwnd: *mut core::ffi::c_void,
        dw_attribute: u32,
        pv_attribute: *const core::ffi::c_void,
        cb_attribute: u32,
    ) -> i32;

    let style = GetWindowLongPtrW(dock_raw as _, GWL_STYLE);
    let mask = (WS_CAPTION | WS_THICKFRAME | WS_BORDER) as isize;
    if (style & mask) != 0 {
        SetWindowLongPtrW(dock_raw as _, GWL_STYLE, style & !mask);
        SetWindowPos(
            dock_raw as _,
            core::ptr::null_mut(),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
        );
    }

    if DOCK_SUBCLASSED_HWND.load(std::sync::atomic::Ordering::Acquire) != dock_raw {
        let prev = SetWindowLongPtrW(
            dock_raw as _,
            GWLP_WNDPROC,
            dock_nc_suppress_wndproc as *const () as usize as isize,
        );
        if prev != 0 && prev != (dock_nc_suppress_wndproc as *const () as usize as isize) {
            DOCK_ORIG_WNDPROC.store(prev, std::sync::atomic::Ordering::Release);
            DOCK_SUBCLASSED_HWND.store(dock_raw, std::sync::atomic::Ordering::Release);
        }
    }

    let dwm = LoadLibraryA(b"dwmapi.dll\0".as_ptr());
    if !dwm.is_null() {
        let proc = GetProcAddress(dwm, b"DwmSetWindowAttribute\0".as_ptr());
        if !proc.is_null() {
            let fn_ptr: DwmSetWindowAttributeFn = core::mem::transmute(proc);
            // DWMWCP_DONOTROUND (1): Windows 11 기본 둥근 모서리/상단 테두리 하이라이트 차단
            let corner_pref: u32 = 1;
            let _ = fn_ptr(
                dock_raw as _,
                33, // DWMWA_WINDOW_CORNER_PREFERENCE
                &corner_pref as *const u32 as *const core::ffi::c_void,
                core::mem::size_of::<u32>() as u32,
            );
        }
    }
}

impl TauriWebviewController {
    pub(super) async fn set_always_on_top_impl(&self, pinned: bool) -> AppResult<()> {
        let win = self.main_window()?;
        win.set_always_on_top(pinned)
            .map_err(|_| AppError::internal_toast("항상 위 고정 상태를 변경할 수 없습니다."))
    }

    pub(super) async fn set_overlay_window_impl(
        &self,
        mode: OverlayMode,
        opacity: Option<f64>,
    ) -> AppResult<()> {
        let prev_mode = LAST_OVERLAY_MODE
            .lock()
            .map(|mut g| {
                let prev = *g;
                *g = mode;
                prev
            })
            .unwrap_or(OverlayMode::Hidden);
        log_info(
            "overlay",
            "clients::webview",
            &format!("오버레이 창 모드 전환 prevMode={prev_mode:?} nextMode={mode:?} opacity={opacity:?}"),
        );
        let Some(overlay) = self.app_handle.get_webview_window("ai_overlay") else {
            log_warn(
                "overlay",
                "clients::webview",
                "ai_overlay 창이 등록되어 있지 않아 상태 변경을 건너뜁니다.",
            );
            return Ok(());
        };

        if mode == OverlayMode::Hidden {
            let was_active = is_overlay_active();
            set_overlay_active(false);
            let _ = overlay.set_ignore_cursor_events(false);
            overlay
                .hide()
                .map_err(|_| AppError::internal_toast("오버레이 창을 숨길 수 없습니다."))?;
            let _ = self.app_handle.emit(
                "ai:overlay_mode_changed",
                serde_json::json!({
                    "mode": "hidden",
                    "opacity": 0.0
                }),
            );
            if was_active {
                focus_webview_window_programmatic(&self.app_handle, "main");
            }
            return Ok(());
        }

        let was_active = is_overlay_active();
        let _ = overlay.set_ignore_cursor_events(false);
        let _ = overlay.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)));
        let _ = overlay.set_always_on_top(false);

        // overlay.show() 이전에 메인 스레드에서 Win32 스타일(WS_POPUP) 및 DWM 속성을 동기화 완료할 때까지 대기
        #[cfg(windows)]
        let ov_sync_rx = if let Ok(main_win) = self.main_window() {
            if let (Ok(main_hwnd), Ok(ov_hwnd)) = (main_win.hwnd(), overlay.hwnd()) {
                let main_raw = main_hwnd.0 as isize;
                let ov_raw = ov_hwnd.0 as isize;
                let (tx, rx) = tokio::sync::oneshot::channel::<()>();
                let _ = self.app_handle.run_on_main_thread(move || {
                    use windows_sys::Win32::UI::WindowsAndMessaging::{
                        GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, GWLP_HWNDPARENT,
                        GWL_EXSTYLE, GWL_STYLE, HWND_TOP, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
                    };
                    unsafe {
                        let dwm_api = get_dwm_api();
                        if let Some(set_attr) = dwm_api.set_window_attribute {
                            let corner_none: u32 = 1;
                            let _ = set_attr(ov_raw as _, 33, (&corner_none as *const u32).cast(), 4);
                            let border_none: u32 = 0xFFFFFFFE;
                            let _ = set_attr(ov_raw as _, 34, (&border_none as *const u32).cast(), 4);
                        }
                        if let Some(extend) = dwm_api.extend_frame_into_client_area {
                            let margins = DwmMargins { left: -1, right: -1, top: -1, bottom: -1 };
                            let _ = extend(ov_raw as _, &margins);
                        }
                        let cur_style = GetWindowLongPtrW(ov_raw as _, GWL_STYLE);
                        let clean_style = (cur_style & !(0x00CF_0000isize)) | (0x8000_0000u32 as isize);
                        SetWindowLongPtrW(ov_raw as _, GWL_STYLE, clean_style);
                        let cur_ex = GetWindowLongPtrW(ov_raw as _, GWL_EXSTYLE);
                        let clean_ex = (cur_ex & !(0x0004_0301isize)) | 0x0000_0080isize;
                        SetWindowLongPtrW(ov_raw as _, GWL_EXSTYLE, clean_ex);
                        SetWindowLongPtrW(ov_raw as _, GWLP_HWNDPARENT, main_raw);
                        SetWindowPos(
                            ov_raw as _,
                            HWND_TOP,
                            0,
                            0,
                            0,
                            0,
                            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | 0x0020,
                        );
                    }
                    let _ = tx.send(());
                });
                Some(rx)
            } else {
                None
            }
        } else {
            None
        };
        #[cfg(windows)]
        if let Some(rx) = ov_sync_rx {
            let _ = rx.await;
        }

        if !was_active {
            if let Ok(main_win) = self.main_window() {
                if let (Ok(main_pos), Ok(main_size), Ok(ov_size), Ok(scale)) = (
                    main_win.inner_position(),
                    main_win.inner_size(),
                    overlay.outer_size(),
                    main_win.scale_factor(),
                ) {
                    let raw_x = main_pos.x + ((main_size.width as i32 - ov_size.width as i32) / 2);
                    let x = raw_x
                        .max(main_pos.x)
                        .min(main_pos.x + (main_size.width as i32 - ov_size.width as i32).max(0));
                    let y = main_pos.y + (36.0 * scale) as i32;
                    init_ai_overlay_attach_state(
                        x - main_pos.x,
                        y - main_pos.y,
                        main_pos.x,
                        main_pos.y,
                        x,
                        y,
                    );
                    let _ = overlay.set_position(tauri::PhysicalPosition::new(x, y));
                }
            }
        }
        set_overlay_active(true);
        overlay
            .show()
            .map_err(|_| AppError::internal_toast("오버레이 창을 표시할 수 없습니다."))?;
        if !was_active {
            focus_webview_window_programmatic(&self.app_handle, "ai_overlay");
            let app_clone = self.app_handle.clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_millis(45)).await;
                if is_overlay_active() {
                    focus_webview_window_programmatic(&app_clone, "ai_overlay");
                }
            });
        } else {
            focus_webview_window_programmatic(&self.app_handle, "ai_overlay");
        }
        let _ = self.app_handle.emit(
            "ai:overlay_mode_changed",
            serde_json::json!({
                "mode": mode,
                "opacity": opacity.unwrap_or(0.85)
            }),
        );
        log_info(
            "overlay",
            "clients::webview",
            "투명 플로팅 오버레이 창 모드를 전환했습니다.",
        );
        Ok(())
    }

    pub(super) fn raise_dock_on_top(&self) {
        #[cfg(windows)]
        if let Some(dock) = self.app_handle.get_webview_window("dock") {
            if dock.is_visible().unwrap_or(false) {
                if let Ok(dock_hwnd) = dock.hwnd() {
                    let dock_raw = dock_hwnd.0 as isize;
                    let _ = self.app_handle.run_on_main_thread(move || {
                        use windows_sys::Win32::UI::WindowsAndMessaging::{
                            SetWindowPos, HWND_TOP, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
                        };
                        unsafe {
                            SetWindowPos(
                                dock_raw as _,
                                HWND_TOP,
                                0,
                                0,
                                0,
                                0,
                                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                            );
                        }
                    });
                }
            }
        }
    }

    pub(super) async fn sync_dock_window_impl(
        &self,
        width: f64,
        height: f64,
        visible: bool,
    ) -> AppResult<()> {
        const DOCK_CANVAS_W: f64 = 640.0;
        const DOCK_CANVAS_H: f64 = 520.0;
        const RGN_PAD: f64 = 32.0;

        if let Ok(mut guard) = LAST_DOCK_LOGICAL_SIZE.lock() {
            *guard = (width, height);
        }
        let Some(dock) = self.app_handle.get_webview_window("dock") else {
            return Ok(());
        };
        let was_visible = dock.is_visible().unwrap_or(false);
        if !visible {
            if was_visible {
                let _ = dock.hide();
            }
            return Ok(());
        }
        let safe_w = (width + RGN_PAD * 2.0).max(160.0).min(DOCK_CANVAS_W);
        let safe_h = (height + RGN_PAD).max(24.0).min(DOCK_CANVAS_H);

        #[cfg(windows)]
        if let Ok(main_win) = self.main_window() {
            if let (Ok(main_pos), Ok(main_size), Ok(scale), Ok(main_hwnd), Ok(dock_hwnd)) = (
                main_win.inner_position(),
                main_win.inner_size(),
                main_win.scale_factor(),
                main_win.hwnd(),
                dock.hwnd(),
            ) {
                let canvas_pw = (DOCK_CANVAS_W * scale).round() as i32;
                let canvas_ph = (DOCK_CANVAS_H * scale).round() as i32;
                let tx = main_pos.x + ((main_size.width as i32 - canvas_pw) / 2);
                let ty = main_pos.y + main_size.height as i32 - canvas_ph;
                let need_pos = !was_visible
                    || dock
                        .outer_position()
                        .ok()
                        .is_none_or(|p| p.x != tx || p.y != ty)
                    || dock
                        .outer_size()
                        .ok()
                        .is_none_or(|s| s.width as i32 != canvas_pw || s.height as i32 != canvas_ph);

                let rgn_w = (safe_w * scale).round() as i32;
                let rgn_h = (safe_h * scale).round() as i32;
                let rgn_left = ((canvas_pw - rgn_w) / 2).max(0);
                let rgn_right = (rgn_left + rgn_w).min(canvas_pw);
                let rgn_top = (canvas_ph - rgn_h).max(4);
                let rgn_bottom = canvas_ph;
                let rgn_radius = (36.0 * scale).round() as i32;

                if !was_visible {
                    let _ = dock.set_always_on_top(false);
                }
                let main_raw = main_hwnd.0 as isize;
                let dock_raw = dock_hwnd.0 as isize;
                let show_flag = if !was_visible { 0x0040u32 } else { 0u32 };
                let _ = self.app_handle.run_on_main_thread(move || {
                    use windows_sys::Win32::Graphics::Gdi::{CreateRoundRectRgn, SetWindowRgn};
                    use windows_sys::Win32::UI::WindowsAndMessaging::{
                        GetWindow, SetWindowLongPtrW, SetWindowPos, GWLP_HWNDPARENT, GW_OWNER,
                        HWND_TOP, SWP_NOACTIVATE,
                    };
                    unsafe {
                        let owner = GetWindow(dock_raw as _, GW_OWNER) as isize;
                        let owner_changed = owner != main_raw;
                        if owner_changed {
                            SetWindowLongPtrW(dock_raw as _, GWLP_HWNDPARENT, main_raw);
                        }
                        disable_dock_non_client_frame(dock_raw);
                        if need_pos || owner_changed || !was_visible {
                            SetWindowPos(
                                dock_raw as _,
                                HWND_TOP,
                                tx,
                                ty,
                                canvas_pw,
                                canvas_ph,
                                SWP_NOACTIVATE | show_flag,
                            );
                        } else {
                            SetWindowPos(
                                dock_raw as _,
                                HWND_TOP,
                                0,
                                0,
                                0,
                                0,
                                0x0001 | 0x0002 | SWP_NOACTIVATE,
                            );
                        }
                        let hrgn = CreateRoundRectRgn(
                            rgn_left,
                            rgn_top,
                            rgn_right,
                            rgn_bottom,
                            rgn_radius,
                            rgn_radius,
                        );
                        if !hrgn.is_null() {
                            SetWindowRgn(dock_raw as _, hrgn, 0);
                        }
                    }
                });
                return Ok(());
            }
        }
        let safe_h = (height + RGN_PAD).max(24.0).min(DOCK_CANVAS_H);

        #[cfg(windows)]
        if let Ok(main_win) = self.main_window() {
            if let (Ok(main_pos), Ok(main_size), Ok(scale), Ok(main_hwnd), Ok(dock_hwnd)) = (
                main_win.inner_position(),
                main_win.inner_size(),
                main_win.scale_factor(),
                main_win.hwnd(),
                dock.hwnd(),
            ) {
                let canvas_pw = (DOCK_CANVAS_W * scale).round() as i32;
                let canvas_ph = (DOCK_CANVAS_H * scale).round() as i32;
                let tx = main_pos.x + ((main_size.width as i32 - canvas_pw) / 2);
                let ty = main_pos.y + main_size.height as i32 - canvas_ph;
                let need_pos = !was_visible
                    || dock
                        .outer_position()
                        .ok()
                        .is_none_or(|p| p.x != tx || p.y != ty)
                    || dock
                        .outer_size()
                        .ok()
                        .is_none_or(|s| s.width as i32 != canvas_pw || s.height as i32 != canvas_ph);

                let rgn_w = (safe_w * scale).round() as i32;
                let rgn_h = (safe_h * scale).round() as i32;
                let rgn_left = ((canvas_pw - rgn_w) / 2).max(0);
                let rgn_right = (rgn_left + rgn_w).min(canvas_pw);
                let rgn_top = (canvas_ph - rgn_h).max(4);
                let rgn_bottom = canvas_ph;
                let rgn_radius = (18.0 * scale).round() as i32;

                if !was_visible {
                    let _ = dock.set_always_on_top(false);
                }
                let main_raw = main_hwnd.0 as isize;
                let dock_raw = dock_hwnd.0 as isize;
                let show_flag = if !was_visible { 0x0040u32 } else { 0u32 };
                let _ = self.app_handle.run_on_main_thread(move || {
                    use windows_sys::Win32::Graphics::Gdi::{CreateRoundRectRgn, SetWindowRgn};
                    use windows_sys::Win32::UI::WindowsAndMessaging::{
                        GetWindow, SetWindowLongPtrW, SetWindowPos, GWLP_HWNDPARENT, GW_OWNER,
                        HWND_TOP, SWP_NOACTIVATE, SWP_NOZORDER,
                    };
                    unsafe {
                        let owner = GetWindow(dock_raw as _, GW_OWNER) as isize;
                        let owner_changed = owner != main_raw;
                        if owner_changed {
                            SetWindowLongPtrW(dock_raw as _, GWLP_HWNDPARENT, main_raw);
                        }
                        disable_dock_non_client_frame(dock_raw);
                        if need_pos || owner_changed {
                            let z_flag = if !was_visible || owner_changed {
                                0
                            } else {
                                SWP_NOZORDER
                            };
                            SetWindowPos(
                                dock_raw as _,
                                HWND_TOP,
                                tx,
                                ty,
                                canvas_pw,
                                canvas_ph,
                                SWP_NOACTIVATE | show_flag | z_flag,
                            );
                        }
                        let hrgn = CreateRoundRectRgn(
                            rgn_left,
                            rgn_top,
                            rgn_right,
                            rgn_bottom,
                            rgn_radius,
                            rgn_radius,
                        );
                        if !hrgn.is_null() {
                            SetWindowRgn(dock_raw as _, hrgn, 0);
                        }
                    }
                });
                return Ok(());
            }
        }

        let _ = dock.set_size(LogicalSize::new(safe_w, safe_h));
        if let Ok(main_win) = self.main_window() {
            if let (Ok(main_pos), Ok(main_size), Ok(scale)) = (
                main_win.inner_position(),
                main_win.inner_size(),
                main_win.scale_factor(),
            ) {
                let phys_w = (safe_w * scale).round() as i32;
                let phys_h = (safe_h * scale).round() as i32;
                let x = main_pos.x + ((main_size.width as i32 - phys_w) / 2);
                let y = main_pos.y + main_size.height as i32 - phys_h - (8.0 * scale) as i32;
                let _ = dock.set_position(tauri::PhysicalPosition::new(x, y));
            }
        }
        if !was_visible {
            let _ = dock.set_always_on_top(false);
            let _ = dock.show();
        }
        Ok(())
    }

    pub(super) async fn sync_split_bars_impl(
        &self,
        visible: bool,
        left_bounds: Option<ViewportBounds>,
        right_bounds: Option<ViewportBounds>,
    ) -> AppResult<()> {
        const BAR_W: f64 = 260.0;
        const BAR_H: f64 = 36.0;
        const INSET: f64 = 12.0;

        let pairs = [
            ("split_bar_left", left_bounds),
            ("split_bar_right", right_bounds),
        ];

        let Ok(main_win) = self.main_window() else {
            return Ok(());
        };
        let Ok(main_pos) = main_win.inner_position() else {
            return Ok(());
        };
        let Ok(scale) = main_win.scale_factor() else {
            return Ok(());
        };

        for (label, bounds_opt) in pairs {
            let Some(win) = self.app_handle.get_webview_window(label) else {
                continue;
            };
            if !visible {
                if win.is_visible().unwrap_or(false) {
                    let _ = win.hide();
                }
                continue;
            }
            let Some(b) = bounds_opt else {
                if win.is_visible().unwrap_or(false) {
                    let _ = win.hide();
                }
                continue;
            };
            let bar_w = BAR_W.min((b.width - INSET * 2.0).max(160.0));
            let lx = (b.x + b.width - bar_w - INSET).max(b.x + 4.0);
            let ly = b.y + INSET;
            let px = main_pos.x + (lx * scale).round() as i32;
            let py = main_pos.y + (ly * scale).round() as i32;
            let pw = (bar_w * scale).round() as u32;
            let ph = (BAR_H * scale).round() as u32;

            #[cfg(windows)]
            if let (Ok(main_hwnd), Ok(bar_hwnd)) = (main_win.hwnd(), win.hwnd()) {
                let main_raw = main_hwnd.0 as isize;
                let bar_raw = bar_hwnd.0 as isize;
                let need_show = !win.is_visible().unwrap_or(false);
                let _ = self.app_handle.run_on_main_thread(move || {
                    use windows_sys::Win32::UI::WindowsAndMessaging::{
                        GetWindow, SetWindowLongPtrW, SetWindowPos, GWLP_HWNDPARENT, GW_OWNER,
                        HWND_TOP, SWP_NOACTIVATE, SWP_NOZORDER, SWP_SHOWWINDOW,
                    };
                    unsafe {
                        if GetWindow(bar_raw as _, GW_OWNER) != main_raw as _ {
                            SetWindowLongPtrW(bar_raw as _, GWLP_HWNDPARENT, main_raw);
                        }
                        let mut flags = SWP_NOACTIVATE | SWP_NOZORDER;
                        if need_show {
                            flags |= SWP_SHOWWINDOW;
                        }
                        SetWindowPos(
                            bar_raw as _,
                            HWND_TOP,
                            px,
                            py,
                            pw as i32,
                            ph as i32,
                            flags,
                        );
                    }
                });
                continue;
            }
            let _ = win.set_size(tauri::PhysicalSize::new(pw, ph));
            let _ = win.set_position(tauri::PhysicalPosition::new(px, py));
            if !win.is_visible().unwrap_or(false) {
                let _ = win.set_always_on_top(false);
                let _ = win.show();
            }
        }
        Ok(())
    }

    pub(super) async fn sync_fx_overlay_mode_impl(&self, mode: FxOverlayMode) -> AppResult<()> {
        let Some(fx) = self.app_handle.get_webview_window("fx_overlay") else {
            return Ok(());
        };
        let was_visible = fx.is_visible().unwrap_or(false);
        if mode == FxOverlayMode::Hidden {
            #[cfg(windows)]
            if let Ok(fx_hwnd) = fx.hwnd() {
                let fx_raw = fx_hwnd.0 as isize;
                let fx_hide = fx.clone();
                let _ = self.app_handle.run_on_main_thread(move || {
                    use windows_sys::Win32::UI::WindowsAndMessaging::{
                        IsWindowVisible, SetWindowPos, ShowWindow, SWP_HIDEWINDOW, SWP_NOACTIVATE,
                        SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, SW_HIDE,
                    };
                    let _ = fx_hide.hide();
                    unsafe {
                        if IsWindowVisible(fx_raw as _) != 0 {
                            ShowWindow(fx_raw as _, SW_HIDE);
                            SetWindowPos(
                                fx_raw as _,
                                std::ptr::null_mut(),
                                0,
                                0,
                                0,
                                0,
                                SWP_HIDEWINDOW | SWP_NOACTIVATE | SWP_NOZORDER | SWP_NOMOVE | SWP_NOSIZE,
                            );
                        }
                    }
                });
                return Ok(());
            }
            if was_visible {
                let fx_hide = fx.clone();
                let _ = self.app_handle.run_on_main_thread(move || {
                    let _ = fx_hide.hide();
                });
            }
            return Ok(());
        }
        if let Ok(main_win) = self.main_window() {
            if let (Ok(main_pos), Ok(main_size), Ok(scale)) = (
                main_win.inner_position(),
                main_win.inner_size(),
                main_win.scale_factor(),
            ) {
                let target_h = match mode {
                    FxOverlayMode::LoadingBar => (4.0 * scale).round().max(4.0) as i32,
                    FxOverlayMode::Full => main_size.height as i32,
                    FxOverlayMode::Hidden => 0,
                };
                #[cfg(windows)]
                if let (Ok(main_hwnd), Ok(fx_hwnd)) = (main_win.hwnd(), fx.hwnd()) {
                    let main_raw = main_hwnd.0 as isize;
                    let fx_raw = fx_hwnd.0 as isize;
                    let fx_win = fx.clone();
                    let need_show = !was_visible;
                    let _ = self.app_handle.run_on_main_thread(move || {
                        use windows_sys::Win32::UI::WindowsAndMessaging::{
                            GetWindow, GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos,
                            GWLP_HWNDPARENT, GWL_EXSTYLE, GWL_STYLE, GW_OWNER, SWP_NOACTIVATE,
                            SWP_NOZORDER, SWP_SHOWWINDOW, WS_EX_NOACTIVATE, WS_EX_TRANSPARENT,
                        };
                        let _ = fx_win.set_ignore_cursor_events(true);
                        unsafe {
                            let cur_style = GetWindowLongPtrW(fx_raw as _, GWL_STYLE);
                            let clean_style = (cur_style & !(0x00CF_0000isize)) | (0x8800_0000u32 as isize);
                            if clean_style != cur_style {
                                SetWindowLongPtrW(fx_raw as _, GWL_STYLE, clean_style);
                            }
                            let cur_ex = GetWindowLongPtrW(fx_raw as _, GWL_EXSTYLE);
                            let clean_ex = cur_ex | (WS_EX_TRANSPARENT as isize) | (WS_EX_NOACTIVATE as isize);
                            if clean_ex != cur_ex {
                                SetWindowLongPtrW(fx_raw as _, GWL_EXSTYLE, clean_ex);
                            }
                            if GetWindow(fx_raw as _, GW_OWNER) != main_raw as _ {
                                SetWindowLongPtrW(fx_raw as _, GWLP_HWNDPARENT, main_raw);
                            }
                            let mut flags = SWP_NOACTIVATE | SWP_NOZORDER;
                            if need_show {
                                flags |= SWP_SHOWWINDOW;
                            }
                            SetWindowPos(
                                fx_raw as _,
                                std::ptr::null_mut(),
                                main_pos.x,
                                main_pos.y,
                                main_size.width as i32,
                                target_h,
                                flags,
                            );
                        }
                    });
                    return Ok(());
                }
                let _ = fx.set_position(main_pos);
                let _ = fx.set_size(tauri::PhysicalSize::new(main_size.width, target_h as u32));
            }
        }
        if !was_visible {
            let _ = fx.set_ignore_cursor_events(true);
            let _ = fx.set_always_on_top(false);
            let _ = fx.show();
        }
        Ok(())
    }
}

/// 지정된 부모 창(`main` 또는 `ai_popup`)의 자식 WebView2 HWND에 현재 모니터 DPI 물리 픽셀 기준 하단 `radius_logical`px 곡률(`SetWindowRgn`)을 적용한다.
pub(super) fn apply_bottom_rounded_rgn(
    app_handle: &tauri::AppHandle,
    parent_label: &str,
    webview_id: &str,
    radius_logical: f64,
) {
    #[cfg(windows)]
    {
        let Some(parent_win) = app_handle.get_window(parent_label) else {
            return;
        };
        let Some(wv) = app_handle.get_webview(webview_id) else {
            return;
        };
        let (Ok(parent_hwnd), Ok(pos), Ok(size)) =
            (parent_win.hwnd(), wv.position(), wv.size())
        else {
            return;
        };
        let scale = parent_win.scale_factor().unwrap_or(1.0);
        let radius_px = (radius_logical * scale).round().max(1.0) as i32;
        let main_raw = parent_hwnd.0 as isize;
        let tx = pos.x;
        let ty = pos.y;
        let tw = size.width as i32;
        let th = size.height as i32;
        let _ = app_handle.run_on_main_thread(move || {
            use windows_sys::Win32::Foundation::{BOOL, LPARAM, POINT, RECT};
            use windows_sys::Win32::Graphics::Gdi::{ClientToScreen, CreateRoundRectRgn, SetWindowRgn};
            use windows_sys::Win32::UI::WindowsAndMessaging::{EnumChildWindows, GetWindowRect};

            struct Ctx {
                target_left: i32,
                target_top: i32,
                tw: i32,
                th: i32,
                radius: i32,
            }
            unsafe extern "system" fn enum_cb(
                hwnd: *mut core::ffi::c_void,
                lparam: LPARAM,
            ) -> BOOL {
                let ctx = &*(lparam as *const Ctx);
                let mut r = RECT {
                    left: 0,
                    top: 0,
                    right: 0,
                    bottom: 0,
                };
                if GetWindowRect(hwnd as _, &mut r) != 0 {
                    let w = r.right - r.left;
                    let h = r.bottom - r.top;
                    if (r.left - ctx.target_left).abs() <= 4
                        && (r.top - ctx.target_top).abs() <= 4
                        && (w - ctx.tw).abs() <= 4
                        && (h - ctx.th).abs() <= 4
                    {
                        let hrgn = CreateRoundRectRgn(
                            0,
                            -ctx.radius,
                            w + 1,
                            h + 1,
                            ctx.radius * 2,
                            ctx.radius * 2,
                        );
                        if !hrgn.is_null() {
                            SetWindowRgn(hwnd as _, hrgn, 1);
                        }
                        return 0;
                    }
                }
                1
            }

            unsafe {
                let mut origin = POINT { x: 0, y: 0 };
                if ClientToScreen(main_raw as _, &mut origin) != 0 {
                    let ctx = Ctx {
                        target_left: origin.x + tx,
                        target_top: origin.y + ty,
                        tw,
                        th,
                        radius: radius_px,
                    };
                    EnumChildWindows(main_raw as _, Some(enum_cb), (&ctx as *const Ctx) as LPARAM);
                }
            }
        });
    }
    #[cfg(not(windows))]
    {
        let _ = (app_handle, parent_label, webview_id, radius_logical);
    }
}

impl TauriWebviewController {
    /// 독립 플로팅 PiP 창(`ai_popup`, 460×600px)을 `main` 창 우측 하단(20px 여백)에 배치하고 소유자 바인딩 후 표시합니다.
    pub(super) async fn ensure_ai_popup_window_impl(&self) -> AppResult<()> {
        let Some(popup) = self.app_handle.get_window("ai_popup") else {
            return Err(AppError::internal_toast("AI 팝업 창이 등록되어 있지 않습니다."));
        };
        let was_visible = popup.is_visible().unwrap_or(false);
        let _ = popup.set_background_color(Some(tauri::window::Color(20, 20, 19, 255)));
        let _ = popup.set_resizable(false);
        let _ = popup.set_always_on_top(false);

        if !was_visible {
            if let Ok(main_win) = self.main_window() {
                let scale = main_win.scale_factor().unwrap_or(1.0);
                let w_phys = (460.0 * scale).round() as i32;
                let h_phys = (600.0 * scale).round() as i32;
                let margin = (20.0 * scale).round() as i32;
                let _ = popup.set_size(tauri::LogicalSize::new(460.0, 600.0));
                if let (Ok(mp), Ok(ms)) = (main_win.outer_position(), main_win.outer_size()) {
                    let mut x = mp.x + ms.width as i32 - w_phys - margin;
                    let mut y = mp.y + ms.height as i32 - h_phys - margin;
                    if let Ok(Some(mon)) = main_win.current_monitor() {
                        let wa = mon.work_area();
                        let min_x = wa.position.x + 8;
                        let max_x = (wa.position.x + wa.size.width as i32 - w_phys - 8).max(min_x);
                        let min_y = wa.position.y + 8;
                        let max_y = (wa.position.y + wa.size.height as i32 - h_phys - 8).max(min_y);
                        x = x.clamp(min_x, max_x);
                        y = y.clamp(min_y, max_y);
                    }
                    let _ = popup.set_position(tauri::PhysicalPosition::new(x, y));
                }
            }
        }

        #[cfg(windows)]
        let sync_rx = if let (Ok(main_win), Ok(pop_hwnd)) = (self.main_window(), popup.hwnd()) {
            if let Ok(main_hwnd) = main_win.hwnd() {
                let main_raw = main_hwnd.0 as isize;
                let pop_raw = pop_hwnd.0 as isize;
                let pop_scale = popup.scale_factor().unwrap_or(1.0);
                let pop_w_px = (460.0 * pop_scale).round() as i32;
                let pop_h_px = (600.0 * pop_scale).round() as i32;
                let pop_r_px = (8.0 * pop_scale).round().max(1.0) as i32;
                let (tx, rx) = tokio::sync::oneshot::channel::<()>();
                let _ = self.app_handle.run_on_main_thread(move || {
                    use windows_sys::Win32::Graphics::Gdi::{CreateRoundRectRgn, SetWindowRgn};
                    use windows_sys::Win32::UI::WindowsAndMessaging::{
                        GetWindow, GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos,
                        GWLP_HWNDPARENT, GWL_STYLE, GW_OWNER, HWND_TOP, SWP_NOACTIVATE,
                        SWP_NOMOVE, SWP_NOSIZE,
                    };
                    unsafe {
                        if let Some(set_attr) = get_dwm_api().set_window_attribute {
                            let corner_round: u32 = 2; // DWMWCP_ROUND
                            let _ = set_attr(
                                pop_raw as _,
                                33,
                                (&corner_round as *const u32).cast(),
                                4,
                            );
                            let border_none: u32 = 0xFFFFFFFE; // DWMWA_COLOR_NONE
                            let _ = set_attr(
                                pop_raw as _,
                                34,
                                (&border_none as *const u32).cast(),
                                4,
                            );
                        }
                        let cur_style = GetWindowLongPtrW(pop_raw as _, GWL_STYLE);
                        let clean_style =
                            (cur_style & !(0x00CF_0000isize)) | (0x8000_0000u32 as isize);
                        if cur_style != clean_style {
                            SetWindowLongPtrW(pop_raw as _, GWL_STYLE, clean_style);
                        }
                        if GetWindow(pop_raw as _, GW_OWNER) != main_raw as _ {
                            SetWindowLongPtrW(pop_raw as _, GWLP_HWNDPARENT, main_raw);
                        }
                        SetWindowPos(
                            pop_raw as _,
                            HWND_TOP,
                            0,
                            0,
                            0,
                            0,
                            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | 0x0020,
                        );
                        let hrgn = CreateRoundRectRgn(
                            0,
                            0,
                            pop_w_px + 1,
                            pop_h_px + 1,
                            pop_r_px * 2,
                            pop_r_px * 2,
                        );
                        if !hrgn.is_null() {
                            SetWindowRgn(pop_raw as _, hrgn, 1);
                        }
                    }
                    let _ = tx.send(());
                });
                Some(rx)
            } else {
                None
            }
        } else {
            None
        };
        #[cfg(windows)]
        if let Some(rx) = sync_rx {
            let _ = tokio::time::timeout(std::time::Duration::from_millis(80), rx).await;
        }
        let _ = popup.set_size(tauri::LogicalSize::new(460.0, 600.0));

        if !was_visible {
            let _ = popup.show();
        }
        Ok(())
    }

    pub(super) async fn close_ai_popup_window_impl(&self) -> AppResult<()> {
        if let Some(popup) = self.app_handle.get_window("ai_popup") {
            let _ = popup.hide();
        }
        Ok(())
    }
}
