use serde::Serialize;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

use crate::clients;
use crate::clients::os::OsTheme;
use crate::clients::webview::TauriWebviewController;
use crate::domains::settings::service::SettingsService;
use crate::AppState;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SystemThemeChangedPayload {
    os_theme: OsTheme,
}

static APP_EXIT_STARTED: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);

/// 메인 창·오버레이 창·로그 플러시를 원자적으로 정리하고 앱을 종료합니다.
pub(crate) fn request_app_exit(app_handle: &AppHandle) {
    if APP_EXIT_STARTED.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return;
    }
    for child_label in [
        "ai_overlay",
        "dock",
        "split_bar_left",
        "split_bar_right",
        "fx_overlay",
    ] {
        if let Some(child) = app_handle.get_webview_window(child_label) {
            let _ = child.close();
        }
    }
    if let Some(popup) = app_handle.get_window("ai_popup") {
        let _ = popup.close();
    }
    crate::shared::logger::flush_logger();
    app_handle.exit(0);
}

#[tauri::command]

pub(crate) fn handle_window_event(
    window: &tauri::Window,
    event: &tauri::WindowEvent,
    last_main_pos: &std::sync::Mutex<Option<tauri::PhysicalPosition<i32>>>,
) {
                let label = window.label();
                if label == "main" {
                    match event {
                        tauri::WindowEvent::CloseRequested { .. } => {
                            request_app_exit(window.app_handle());
                            return;
                        }
                        tauri::WindowEvent::Moved(_)
                        | tauri::WindowEvent::Resized(_)
                        | tauri::WindowEvent::ScaleFactorChanged { .. } => {
                            let is_resized = matches!(
                                event,
                                tauri::WindowEvent::Resized(_)
                                    | tauri::WindowEvent::ScaleFactorChanged { .. }
                            );
                            if let Some(dock) = window.app_handle().get_webview_window("dock") {
                                if dock.is_visible().unwrap_or(false) {
                                    #[cfg(windows)]
                                    if let (Ok(main_hwnd), Ok(dock_hwnd)) =
                                        (window.hwnd(), dock.hwnd())
                                    {
                                        sync_dock_physical_win32(
                                            main_hwnd.0 as isize,
                                            dock_hwnd.0 as isize,
                                            dock.scale_factor().unwrap_or(1.0),
                                        );
                                    }
                                    #[cfg(not(windows))]
                                    if let (Ok(mp), Ok(ms), Ok(ds), Ok(scale)) = (
                                        window.inner_position(),
                                        window.inner_size(),
                                        dock.outer_size(),
                                        window.scale_factor(),
                                    ) {
                                        let x = mp.x + ((ms.width as i32 - ds.width as i32) / 2);
                                        let y = mp.y + ms.height as i32 - ds.height as i32 - (8.0 * scale) as i32;
                                        let _ = dock.set_position(tauri::PhysicalPosition::new(x, y));
                                    }
                                }
                            }
                            if let (Ok(mp), Ok(ms), Ok(scale)) = (
                                window.inner_position(),
                                window.inner_size(),
                                window.scale_factor(),
                            ) {
                                if let Some(ov) = window.app_handle().get_webview_window("ai_overlay") {
                                    if ov.is_visible().unwrap_or(false) {
                                        if let (Ok(op), Ok(os)) = (ov.outer_position(), ov.outer_size()) {
                                            let attach = {
                                                let mut guard = clients::webview::AI_OVERLAY_ATTACH_STATE
                                                    .lock()
                                                    .map(|g| *g)
                                                    .unwrap_or_default();
                                                // 직전 프로그램 위치와 다르면 사용자가 드래그/이동한 것으로 간주해 최신 상대 오프셋 갱신
                                                if guard.last_programmatic_pos.is_some_and(|p| p != (op.x, op.y)) {
                                                    let ref_mp = guard.prev_main_pos.unwrap_or((mp.x, mp.y));
                                                    let pad_px = (56.0 * scale).round() as i32;
                                                    let vis_l = op.x + pad_px;
                                                    let vis_t = op.y + pad_px;
                                                    let vis_r = op.x + os.width as i32 - pad_px;
                                                    let vis_b = op.y + os.height as i32 - pad_px;
                                                    let is_inside = vis_l >= ref_mp.0
                                                        && vis_t >= ref_mp.1
                                                        && vis_r <= ref_mp.0 + ms.width as i32
                                                        && vis_b <= ref_mp.1 + ms.height as i32;
                                                    guard.detached = !is_inside;
                                                    if is_inside {
                                                        guard.rel_dx = op.x - ref_mp.0;
                                                        guard.rel_dy = op.y - ref_mp.1;
                                                        guard.has_offset = true;
                                                    }
                                                }
                                                if let Ok(mut real_guard) = clients::webview::AI_OVERLAY_ATTACH_STATE.lock() {
                                                    *real_guard = guard;
                                                }
                                                guard
                                            };
                                            // detached == true이면 완전 독립 유지, detached == false일 때만 main 창 상대 오프셋으로 함께 이동
                                            if !attach.detached {
                                                let (raw_x, raw_y) = if attach.has_offset {
                                                    (mp.x + attach.rel_dx, mp.y + attach.rel_dy)
                                                } else {
                                                    (
                                                        mp.x + ((ms.width as i32 - os.width as i32) / 2),
                                                        mp.y + (36.0 * scale) as i32,
                                                    )
                                                };
                                                let (x, y) = clamp_ai_overlay_to_main(mp, ms, os, scale, raw_x, raw_y);
                                                if let Ok(mut guard) = clients::webview::AI_OVERLAY_ATTACH_STATE.lock() {
                                                    guard.last_programmatic_pos = Some((x, y));
                                                    guard.prev_main_pos = Some((mp.x, mp.y));
                                                }
                                                #[cfg(windows)]
                                                if let (Ok(main_hwnd), Ok(ov_hwnd)) = (window.hwnd(), ov.hwnd()) {
                                                    use windows_sys::Win32::UI::WindowsAndMessaging::{
                                                        GetWindow, SetWindowLongPtrW, SetWindowPos,
                                                        GWLP_HWNDPARENT, GW_OWNER, HWND_TOP,
                                                        SWP_NOACTIVATE, SWP_NOSIZE,
                                                    };
                                                    unsafe {
                                                        if GetWindow(ov_hwnd.0 as _, GW_OWNER) as isize != main_hwnd.0 as isize {
                                                            SetWindowLongPtrW(ov_hwnd.0 as _, GWLP_HWNDPARENT, main_hwnd.0 as isize);
                                                        }
                                                        SetWindowPos(
                                                            ov_hwnd.0 as _,
                                                            HWND_TOP,
                                                            x,
                                                            y,
                                                            0,
                                                            0,
                                                            SWP_NOSIZE | SWP_NOACTIVATE,
                                                        );
                                                    }
                                                }
                                                #[cfg(not(windows))]
                                                {
                                                    let _ = ov.set_position(tauri::PhysicalPosition::new(x, y));
                                                }
                                            }
                                        }
                                    }
                                }
                                if is_resized {
                                    if let Some(fx) = window.app_handle().get_webview_window("fx_overlay") {
                                        if fx.is_visible().unwrap_or(false) {
                                            let _ = fx.set_position(mp);
                                            let _ = fx.set_size(ms);
                                        }
                                    }
                                    if let Some(app_state) = window.app_handle().try_state::<AppState>() {
                                        let browser = Arc::clone(&app_state.browser);
                                        tauri::async_runtime::spawn(async move {
                                            let _ = browser.refresh_split_bars_position().await;
                                        });
                                        if let Some(popup) = window.app_handle().get_window("ai_popup") {
                                            let is_min = window.is_minimized().unwrap_or(false);
                                            if is_min {
                                                let _ = popup.hide();
                                            } else if app_state.browser.get_ai_popup_state().is_some()
                                                && !popup.is_visible().unwrap_or(false)
                                            {
                                                let _ = popup.show();
                                            }
                                        }
                                    }
                                }
                            }
                            let _ = &last_main_pos;
                        }
                        _ => {}
                    }
                } else if label == "dock"
                    && matches!(event, tauri::WindowEvent::ScaleFactorChanged { .. })
                {
                    if let tauri::WindowEvent::ScaleFactorChanged { scale_factor, .. } = event {
                        #[cfg(windows)]
                        if let (Some(main_win), Ok(dock_hwnd)) = (
                            window.app_handle().get_webview_window("main"),
                            window.hwnd(),
                        ) {
                            if let Ok(main_hwnd) = main_win.hwnd() {
                                clients::webview::apply_dock_rgn_for_scale(
                                    dock_hwnd.0 as isize,
                                    *scale_factor,
                                );
                                sync_dock_physical_win32(
                                    main_hwnd.0 as isize,
                                    dock_hwnd.0 as isize,
                                    *scale_factor,
                                );
                            }
                        }
                    }
                } else if label == "ai_overlay"
                    && matches!(
                        event,
                        tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_)
                    )
                {
                    if let (Some(main_win), Ok(op), Ok(os), Ok(ov_scale), Ok(mp), Ok(ms)) = (
                        window.app_handle().get_webview_window("main"),
                        window.outer_position(),
                        window.outer_size(),
                        window.scale_factor(),
                        window
                            .app_handle()
                            .get_webview_window("main")
                            .map(|m| m.inner_position())
                            .unwrap_or_else(|| Ok(tauri::PhysicalPosition::new(0, 0))),
                        window
                            .app_handle()
                            .get_webview_window("main")
                            .map(|m| m.inner_size())
                            .unwrap_or_else(|| Ok(tauri::PhysicalSize::new(0, 0))),
                    ) {
                        let _ = &main_win;
                        if window.is_visible().unwrap_or(false) && ms.width > 0 && ms.height > 0 {
                            if matches!(event, tauri::WindowEvent::Moved(_)) {
                                // 프로그램에 의한 이동(클램핑/추종)인지 사용자 드래그인지 구분
                                let is_prog = clients::webview::AI_OVERLAY_ATTACH_STATE
                                    .lock()
                                    .ok()
                                    .and_then(|mut g| {
                                        if g.last_programmatic_pos == Some((op.x, op.y)) {
                                            g.last_programmatic_pos = None;
                                            Some(true)
                                        } else {
                                            Some(false)
                                        }
                                    })
                                    .unwrap_or(false);
                                if !is_prog {
                                    // 사방 56px 투명 그림자 패딩을 제외한 실제 보이는 카드 영역(visible rect) 기준으로 종속/분리 판정
                                    let pad_px = (56.0 * ov_scale).round() as i32;
                                    let vis_l = op.x + pad_px;
                                    let vis_t = op.y + pad_px;
                                    let vis_r = op.x + os.width as i32 - pad_px;
                                    let vis_b = op.y + os.height as i32 - pad_px;
                                    let main_r = mp.x + ms.width as i32;
                                    let main_b = mp.y + ms.height as i32;
                                    let is_inside =
                                        vis_l >= mp.x && vis_t >= mp.y && vis_r <= main_r && vis_b <= main_b;
                                    if let Ok(mut guard) = clients::webview::AI_OVERLAY_ATTACH_STATE.lock() {
                                        guard.detached = !is_inside;
                                        if is_inside {
                                            guard.rel_dx = op.x - mp.x;
                                            guard.rel_dy = op.y - mp.y;
                                            guard.has_offset = true;
                                        }
                                    }
                                }
                            } else if matches!(event, tauri::WindowEvent::Resized(_)) {
                                let attach = clients::webview::AI_OVERLAY_ATTACH_STATE
                                    .lock()
                                    .map(|g| *g)
                                    .unwrap_or_default();
                                if !attach.detached {
                                    let scale = main_win.scale_factor().unwrap_or(1.0);
                                    let (raw_x, raw_y) = if attach.has_offset {
                                        (mp.x + attach.rel_dx, mp.y + attach.rel_dy)
                                    } else {
                                        (
                                            mp.x + ((ms.width as i32 - os.width as i32) / 2),
                                            mp.y + (36.0 * scale) as i32,
                                        )
                                    };
                                    let (x, y) = clamp_ai_overlay_to_main(mp, ms, os, scale, raw_x, raw_y);
                                    if op.x != x || op.y != y {
                                        if let Ok(mut guard) = clients::webview::AI_OVERLAY_ATTACH_STATE.lock() {
                                            guard.last_programmatic_pos = Some((x, y));
                                        }
                                        let _ = window.set_position(tauri::PhysicalPosition::new(x, y));
                                    }
                                }
                            }
                        }
                    }
                }
                if (label == "main" || label == "ai_overlay")
                    && matches!(event, tauri::WindowEvent::Focused(true))
                {
                    #[cfg(windows)]
                    if label == "main" {
                        if let Some(dock) = window.app_handle().get_webview_window("dock") {
                            if dock.is_visible().unwrap_or(false) {
                                if let Ok(dock_hwnd) = dock.hwnd() {
                                    use windows_sys::Win32::UI::WindowsAndMessaging::{
                                        SetWindowPos, HWND_TOP, SWP_NOACTIVATE, SWP_NOMOVE,
                                        SWP_NOSIZE,
                                    };
                                    unsafe {
                                        SetWindowPos(
                                            dock_hwnd.0 as _,
                                            HWND_TOP,
                                            0,
                                            0,
                                            0,
                                            0,
                                            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                                        );
                                    }
                                }
                            }
                        }
                    }
                }
}

/// 순수 Win32 물리 픽셀(`GetClientRect` + `ClientToScreen` + `GetWindowRect`) 기준으로 `dock` 창을 `main` 하단 중앙에 배치하고,
/// 모니터 경계 이동 중 DPI 변경으로 크기가 변하면 `SetWindowRgn`과 위치를 1회 더 보정한다.
/// `ai_overlay`의 사방 56px 투명 그림자 패딩을 제외한 실제 카드 영역이 `main` 창 내부를 벗어나지 않도록 좌표를 클램핑한다.
fn clamp_ai_overlay_to_main(
    mp: tauri::PhysicalPosition<i32>,
    ms: tauri::PhysicalSize<u32>,
    os: tauri::PhysicalSize<u32>,
    scale: f64,
    desired_x: i32,
    desired_y: i32,
) -> (i32, i32) {
    let pad_px = (56.0 * scale).round() as i32;
    let header_px = (28.0 * scale).round() as i32;
    let min_x = mp.x - pad_px;
    let max_x = (mp.x + ms.width as i32 - os.width as i32 + pad_px).max(min_x);
    let min_y = mp.y + header_px - pad_px;
    let max_y = (mp.y + ms.height as i32 - os.height as i32 + pad_px).max(min_y);
    (desired_x.clamp(min_x, max_x), desired_y.clamp(min_y, max_y))
}

#[cfg(windows)]
fn sync_dock_physical_win32(main_raw: isize, dock_raw: isize, fallback_scale: f64) {
    use windows_sys::Win32::Foundation::{POINT, RECT};
    use windows_sys::Win32::Graphics::Gdi::ClientToScreen;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetClientRect, GetWindow, GetWindowRect, SetWindowLongPtrW, SetWindowPos, GWLP_HWNDPARENT,
        GW_OWNER, HWND_TOP, SWP_NOACTIVATE, SWP_NOSIZE,
    };

    unsafe {
        if GetWindow(dock_raw as _, GW_OWNER) as isize != main_raw {
            SetWindowLongPtrW(dock_raw as _, GWLP_HWNDPARENT, main_raw);
        }

        let mut cr = RECT { left: 0, top: 0, right: 0, bottom: 0 };
        if GetClientRect(main_raw as _, &mut cr) == 0 {
            return;
        }
        let mut pt = POINT { x: 0, y: 0 };
        if ClientToScreen(main_raw as _, &mut pt) == 0 {
            return;
        }
        let cw = (cr.right - cr.left).max(0);
        let ch = (cr.bottom - cr.top).max(0);

        let mut dr = RECT { left: 0, top: 0, right: 0, bottom: 0 };
        if GetWindowRect(dock_raw as _, &mut dr) == 0 {
            return;
        }
        let dw = (dr.right - dr.left).max(0);
        let dh = (dr.bottom - dr.top).max(0);

        let dock_scale = ((dw as f64) / 640.0).max(0.5);
        let effective_scale = if (dw - 640).abs() > 8 { dock_scale } else { fallback_scale };
        let margin_b = (8.0 * effective_scale).round() as i32;

        let x = pt.x + ((cw - dw) / 2);
        let y = pt.y + ch - dh - margin_b;

        SetWindowPos(
            dock_raw as _,
            HWND_TOP,
            x,
            y,
            0,
            0,
            SWP_NOSIZE | SWP_NOACTIVATE,
        );

        // 모니터 경계를 넘으며 DPI 변경으로 dock 물리 크기가 변한 경우 Rgn 재계산 + 1회 추가 위치 보정
        let mut after_dr = RECT { left: 0, top: 0, right: 0, bottom: 0 };
        if GetWindowRect(dock_raw as _, &mut after_dr) != 0 {
            let aw = (after_dr.right - after_dr.left).max(0);
            let ah = (after_dr.bottom - after_dr.top).max(0);
            if aw != dw || ah != dh {
                let new_scale = ((aw as f64) / 640.0).max(0.5);
                clients::webview::apply_dock_rgn_for_scale(dock_raw, new_scale);
                let new_margin = (8.0 * new_scale).round() as i32;
                let ax = pt.x + ((cw - aw) / 2);
                let ay = pt.y + ch - ah - new_margin;
                SetWindowPos(
                    dock_raw as _,
                    HWND_TOP,
                    ax,
                    ay,
                    0,
                    0,
                    SWP_NOSIZE | SWP_NOACTIVATE,
                );
            }
        }
    }
}

#[cfg(windows)]
static ORIG_OVERLAY_WNDPROCS: std::sync::OnceLock<
    std::sync::Mutex<std::collections::HashMap<isize, isize>>,
> = std::sync::OnceLock::new();

#[cfg(windows)]
unsafe extern "system" fn frameless_overlay_wndproc(
    hwnd: *mut core::ffi::c_void,
    msg: u32,
    wparam: usize,
    lparam: isize,
) -> isize {
    const WM_STYLECHANGING: u32 = 0x007C;
    const WM_NCCALCSIZE: u32 = 0x0083;
    const WM_NCPAINT: u32 = 0x0085;
    const WM_NCACTIVATE: u32 = 0x0086;
    const WM_NCLBUTTONDBLCLK: u32 = 0x00A3;
    const WM_DPICHANGED: u32 = 0x02E0;
    const GWL_STYLE_VAL: usize = (-16isize) as usize;
    if msg == WM_STYLECHANGING && wparam == GWL_STYLE_VAL && lparam != 0 {
        #[repr(C)]
        struct StyleStruct {
            style_old: u32,
            style_new: u32,
        }
        let ss = &mut *(lparam as *mut StyleStruct);
        ss.style_new = (ss.style_new & !0x00CF_0000u32) | 0x8000_0000u32;
    }
    if msg == WM_NCLBUTTONDBLCLK {
        return 0;
    }
    if msg == WM_NCCALCSIZE && wparam != 0 {
        return 0;
    }
    if msg == WM_NCPAINT {
        return 0;
    }
    if msg == WM_NCACTIVATE {
        // lParam = -1: 비클라이언트 영역 리페인트만 차단하고 창 포커스 활성화(SetFocus/키보드 입력)는 정상 유지
        #[link(name = "user32")]
        extern "system" {
            fn DefWindowProcW(
                hWnd: *mut core::ffi::c_void,
                Msg: u32,
                wParam: usize,
                lParam: isize,
            ) -> isize;
        }
        return DefWindowProcW(hwnd, msg, wparam, -1);
    }
    let orig = ORIG_OVERLAY_WNDPROCS
        .get()
        .and_then(|m| m.lock().ok())
        .and_then(|map| map.get(&(hwnd as isize)).copied())
        .unwrap_or(0);
    if orig != 0 {
        #[link(name = "user32")]
        extern "system" {
            fn CallWindowProcW(
                lpPrevWndFunc: isize,
                hWnd: *mut core::ffi::c_void,
                Msg: u32,
                wParam: usize,
                lParam: isize,
            ) -> isize;
        }
        let res = CallWindowProcW(orig, hwnd, msg, wparam, lparam);
        if msg == WM_DPICHANGED {
            use windows_sys::Win32::UI::WindowsAndMessaging::{
                GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, GWL_STYLE, SWP_FRAMECHANGED,
                SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER,
            };
            let cur = GetWindowLongPtrW(hwnd as _, GWL_STYLE);
            let clean = (cur & !(0x00CF_0000isize)) | (0x8000_0000u32 as isize);
            SetWindowLongPtrW(hwnd as _, GWL_STYLE, clean);
            SetWindowPos(
                hwnd as _,
                std::ptr::null_mut(),
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            );
        }
        return res;
    }
    0
}

/// Win32 WndProc 서브클래싱으로 `WM_NCCALCSIZE` / `WM_NCPAINT`를 차단해 DPI 전환 시에도 비클라이언트 타이틀바가 1px도 생기지 않게 한다.
#[cfg(windows)]
pub(crate) fn install_frameless_subclass(hwnd_raw: isize) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{SetWindowLongPtrW, GWLP_WNDPROC};
    let map = ORIG_OVERLAY_WNDPROCS
        .get_or_init(|| std::sync::Mutex::new(std::collections::HashMap::new()));
    if let Ok(mut guard) = map.lock() {
        if guard.contains_key(&hwnd_raw) {
            return;
        }
        unsafe {
            let prev = SetWindowLongPtrW(
                hwnd_raw as _,
                GWLP_WNDPROC,
                frameless_overlay_wndproc as *const () as isize,
            );
            if prev != 0 {
                guard.insert(hwnd_raw, prev);
            }
        }
    }
}

#[cfg(windows)]
static ORIG_MAIN_MOUSE_WNDPROC: std::sync::atomic::AtomicIsize =
    std::sync::atomic::AtomicIsize::new(0);

/// `main` HWND `WndProc` 서브클래싱으로 자식 WebView2에서 `SendMessage`로 올라오는 `WM_APPCOMMAND`(측면 버튼)를 포착해 단일 `browser:mouse_nav`를 발행한다.
#[cfg(windows)]
unsafe extern "system" fn main_mouse_nav_wndproc(
    hwnd: *mut core::ffi::c_void,
    msg: u32,
    wparam: usize,
    lparam: isize,
) -> isize {
    const WM_XBUTTONUP: u32 = 0x020C;
    const WM_APPCOMMAND: u32 = 0x0319;
    let dir: Option<&str> = if msg == WM_APPCOMMAND {
        let cmd = ((lparam >> 16) as u16) & 0x0FFF;
        if cmd == 1 {
            Some("back")
        } else if cmd == 2 {
            Some("forward")
        } else {
            None
        }
    } else if msg == WM_XBUTTONUP {
        let xbtn = (wparam >> 16) & 0xFFFF;
        if xbtn == 1 {
            Some("back")
        } else if xbtn == 2 {
            Some("forward")
        } else {
            None
        }
    } else {
        None
    };

    if let Some(direction) = dir {
        let now_ms = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        let prev = LAST_THREAD_MOUSE_NAV_MS.load(std::sync::atomic::Ordering::Relaxed);
        if now_ms.saturating_sub(prev) >= 120 {
            LAST_THREAD_MOUSE_NAV_MS.store(now_ms, std::sync::atomic::Ordering::Relaxed);
            if let Some(app) = THREAD_MOUSE_NAV_APP.get() {
                let app_c = app.clone();
                let d_owned = direction.to_string();
                tauri::async_runtime::spawn(async move {
                    let _ = app_c.emit(
                        "browser:mouse_nav",
                        serde_json::json!({ "direction": d_owned }),
                    );
                });
            }
        }
        return 1;
    }

    let orig = ORIG_MAIN_MOUSE_WNDPROC.load(std::sync::atomic::Ordering::Acquire);
    if orig != 0 {
        #[link(name = "user32")]
        extern "system" {
            fn CallWindowProcW(
                lpPrevWndFunc: isize,
                hWnd: *mut core::ffi::c_void,
                Msg: u32,
                wParam: usize,
                lParam: isize,
            ) -> isize;
        }
        return CallWindowProcW(orig, hwnd, msg, wparam, lparam);
    }
    0
}

#[cfg(windows)]
pub(crate) fn install_main_mouse_nav_subclass(main_hwnd_raw: isize) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{SetWindowLongPtrW, GWLP_WNDPROC};
    if ORIG_MAIN_MOUSE_WNDPROC.load(std::sync::atomic::Ordering::Acquire) != 0 {
        return;
    }
    unsafe {
        let prev = SetWindowLongPtrW(
            main_hwnd_raw as _,
            GWLP_WNDPROC,
            main_mouse_nav_wndproc as *const () as isize,
        );
        if prev != 0 {
            ORIG_MAIN_MOUSE_WNDPROC.store(prev, std::sync::atomic::Ordering::Release);
        }
    }
}

/// Glance UI 스레드 전용 `WH_GETMESSAGE`(`GetCurrentThreadId`) 훅으로
/// `WM_XBUTTONUP`/`WM_APPCOMMAND`를 가로채 외부 앱에 영향 없이 단일 `browser:mouse_nav` 이벤트를 발행한다.
#[cfg(windows)]
static THREAD_MOUSE_NAV_APP: std::sync::OnceLock<tauri::AppHandle> = std::sync::OnceLock::new();
#[cfg(windows)]
static THREAD_MOUSE_NAV_HHK: std::sync::OnceLock<isize> = std::sync::OnceLock::new();
#[cfg(windows)]
static LAST_THREAD_MOUSE_NAV_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

#[cfg(windows)]
unsafe extern "system" fn thread_mouse_nav_proc(code: i32, wparam: usize, lparam: isize) -> isize {
    #[repr(C)]
    struct Win32Msg {
        hwnd: *mut core::ffi::c_void,
        message: u32,
        wparam: usize,
        lparam: isize,
        time: u32,
        pt_x: i32,
        pt_y: i32,
    }
    #[link(name = "user32")]
    extern "system" {
        fn CallNextHookEx(hhk: isize, nCode: i32, wParam: usize, lParam: isize) -> isize;
    }
    const HC_ACTION: i32 = 0;
    const PM_REMOVE: usize = 0x0001;
    const WM_NULL: u32 = 0x0000;
    const WM_XBUTTONDOWN: u32 = 0x020B;
    const WM_XBUTTONUP: u32 = 0x020C;
    const WM_APPCOMMAND: u32 = 0x0319;

    if code == HC_ACTION && (wparam & PM_REMOVE) != 0 && lparam != 0 {
        let msg = &mut *(lparam as *mut Win32Msg);
        let dir: Option<&str> = if msg.message == WM_XBUTTONDOWN || msg.message == WM_XBUTTONUP {
            let xbtn = (msg.wparam >> 16) & 0xFFFF;
            if xbtn == 1 || xbtn == 2 {
                let is_up = msg.message == WM_XBUTTONUP;
                msg.message = WM_NULL;
                if is_up {
                    Some(if xbtn == 1 { "back" } else { "forward" })
                } else {
                    None
                }
            } else {
                None
            }
        } else if msg.message == WM_APPCOMMAND {
            let cmd = ((msg.lparam >> 16) as u16) & 0x0FFF;
            if cmd == 1 {
                msg.message = WM_NULL;
                Some("back")
            } else if cmd == 2 {
                msg.message = WM_NULL;
                Some("forward")
            } else {
                None
            }
        } else {
            None
        };

        if let Some(direction) = dir {
            let now_ms = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            let prev = LAST_THREAD_MOUSE_NAV_MS.load(std::sync::atomic::Ordering::Relaxed);
            if now_ms.saturating_sub(prev) >= 120 {
                LAST_THREAD_MOUSE_NAV_MS.store(now_ms, std::sync::atomic::Ordering::Relaxed);
                if let Some(app) = THREAD_MOUSE_NAV_APP.get() {
                    let app_c = app.clone();
                    let d_owned = direction.to_string();
                    tauri::async_runtime::spawn(async move {
                        let _ = app_c.emit(
                            "browser:mouse_nav",
                            serde_json::json!({ "direction": d_owned }),
                        );
                    });
                }
            }
        }
    }
    let hhk = THREAD_MOUSE_NAV_HHK.get().copied().unwrap_or(0);
    CallNextHookEx(hhk, code, wparam, lparam)
}

#[cfg(windows)]
pub(crate) fn install_thread_mouse_nav_hook(app_handle: tauri::AppHandle) {
    #[link(name = "user32")]
    extern "system" {
        fn SetWindowsHookExW(
            idHook: i32,
            lpfn: unsafe extern "system" fn(i32, usize, isize) -> isize,
            hmod: *mut core::ffi::c_void,
            dwThreadId: u32,
        ) -> isize;
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentThreadId() -> u32;
    }
    const WH_GETMESSAGE: i32 = 3;
    let _ = THREAD_MOUSE_NAV_APP.set(app_handle);
    if THREAD_MOUSE_NAV_HHK.get().is_none() {
        unsafe {
            let tid = GetCurrentThreadId();
            let hhk = SetWindowsHookExW(WH_GETMESSAGE, thread_mouse_nav_proc, std::ptr::null_mut(), tid);
            if hhk != 0 {
                let _ = THREAD_MOUSE_NAV_HHK.set(hhk);
            }
        }
    }
}

pub(crate) fn spawn_theme_watcher(
    app_handle: tauri::AppHandle,
    settings: Arc<SettingsService>,
    webview_controller: Arc<TauriWebviewController>,
) {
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
                if let Ok(all) = settings.get_all().await {
                    let theme_str = match all.resolved_theme {
                        OsTheme::Dark => "dark",
                        OsTheme::Light => "light",
                    };
                    webview_controller.apply_resolved_theme(theme_str);
                }
            }
        }
    });
}
