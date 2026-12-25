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
    let rgn_top = (canvas_ph - rgn_h).max(0);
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
            SetWindowRgn(dock_raw as _, hrgn, 1);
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
        let click_through = opacity.is_some_and(|val| val <= 0.15);
        let _ = overlay.set_ignore_cursor_events(click_through);
        if !was_active {
            if let Ok(main_win) = self.main_window() {
                if let (Ok(main_pos), Ok(main_size), Ok(ov_size), Ok(scale)) = (
                    main_win.inner_position(),
                    main_win.inner_size(),
                    overlay.outer_size(),
                    main_win.scale_factor(),
                ) {
                    let x = main_pos.x + ((main_size.width as i32 - ov_size.width as i32) / 2);
                    let y = main_pos.y + (64.0 * scale) as i32;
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
        let _ = overlay.set_always_on_top(false);
        overlay
            .show()
            .map_err(|_| AppError::internal_toast("오버레이 창을 표시할 수 없습니다."))?;
        #[cfg(windows)]
        if let Ok(main_win) = self.main_window() {
            if let (Ok(main_hwnd), Ok(ov_hwnd)) = (main_win.hwnd(), overlay.hwnd()) {
                let main_raw = main_hwnd.0 as isize;
                let ov_raw = ov_hwnd.0 as isize;
                let _ = self.app_handle.run_on_main_thread(move || {
                    use windows_sys::Win32::UI::WindowsAndMessaging::{
                        GetWindow, SetWindowLongPtrW, SetWindowPos, GWLP_HWNDPARENT, GW_OWNER,
                        HWND_TOP, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
                    };
                    unsafe {
                        let prev = SetWindowLongPtrW(ov_raw as _, GWLP_HWNDPARENT, main_raw);
                        let err = std::io::Error::last_os_error();
                        SetWindowPos(
                            ov_raw as _,
                            HWND_TOP,
                            0,
                            0,
                            0,
                            0,
                            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED,
                        );
                        let owner_after = GetWindow(ov_raw as _, GW_OWNER) as isize;
                        log_info(
                            "overlay",
                            "clients::webview",
                            &format!(
                                "Win32 소유 창 바인딩 main={main_raw} ov={ov_raw} prev={prev} ownerAfter={owner_after} err={err}"
                            ),
                        );
                    }
                });
            }
        }
        if !click_through {
            focus_webview_window_programmatic(&self.app_handle, "ai_overlay");
        }
        let _ = overlay.emit(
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

    pub(super) async fn sync_dock_window_impl(
        &self,
        width: f64,
        height: f64,
        visible: bool,
    ) -> AppResult<()> {
        const DOCK_CANVAS_W: f64 = 560.0;
        const DOCK_CANVAS_H: f64 = 460.0;
        const RGN_PAD: f64 = 12.0;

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
                let ty = main_pos.y + main_size.height as i32 - canvas_ph - (8.0 * scale) as i32;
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
                let rgn_top = (canvas_ph - rgn_h).max(0);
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
                            SetWindowRgn(dock_raw as _, hrgn, 1);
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
                            GetWindow, SetWindowLongPtrW, SetWindowPos, GWLP_HWNDPARENT, GW_OWNER,
                            SWP_NOACTIVATE, SWP_NOZORDER, SWP_SHOWWINDOW,
                        };
                        let _ = fx_win.set_ignore_cursor_events(true);
                        unsafe {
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
