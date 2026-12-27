use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Manager};

use crate::clients::filesystem::PathGuard;
use crate::shared::error::{AppError, AppResult};
use crate::shared::logger::{log_info, log_warn};

#[derive(Clone)]
struct FreezeFrameBuffer {
    rgba: Vec<u8>,
    width: u32,
    height: u32,
}

static FREEZE_BUFFERS: OnceLock<Mutex<HashMap<String, FreezeFrameBuffer>>> = OnceLock::new();

fn freeze_buffer_store() -> &'static Mutex<HashMap<String, FreezeFrameBuffer>> {
    FREEZE_BUFFERS.get_or_init(|| Mutex::new(HashMap::new()))
}

/// 지정 웹뷰에 보관 중인 Freeze-Frame 원본 버퍼를 해제합니다.
pub(crate) fn clear_freeze_buffer(webview_id: &str) {
    if let Ok(mut guard) = freeze_buffer_store().lock() {
        guard.remove(webview_id);
    }
}

pub(crate) enum RegionCaptureResolveResult {
    Cancelled,
    Copied,
    Saved { file_path: String },
    Ai { base64: String, width: u32, height: u32 },
}

/// 영역 캡처 시작 시 활성 웹뷰의 깨끗한 풀뷰포트 스냅샷을 1회 캡처해 메모리에 보관하고,
/// 오버레이 배경 고정용 JPEG Data URL을 반환합니다.
pub(crate) async fn prepare_freeze_frame_data_url(
    app_handle: &AppHandle,
    webview_id: &str,
    trace_id: &str,
) -> AppResult<String> {
    if let Some(wv) = app_handle.get_webview(webview_id) {
        let _ = wv.eval(
            "if(window.__GLANCE_COLLECT_API__?.hasSensitiveFields?.()){window.__GLANCE_COLLECT_API__.showCaptureMask?.(50);}",
        );
    }

    #[cfg(windows)]
    {
        let Some(main_win) = app_handle.get_window("main") else {
            return Ok(String::new());
        };
        let Ok(main_hwnd) = main_win.hwnd() else {
            return Ok(String::new());
        };
        let scale = main_win.scale_factor().unwrap_or(1.0);
        let main_inner_pos = main_win.inner_position().ok();
        let header_px = (28.0 * scale).round() as u32;
        let crop_rect = app_handle.get_webview(webview_id).and_then(|wv| {
            let pos = wv.position().ok()?;
            let size = wv.size().ok()?;
            let (rel_x, rel_y) = if let Some(mp) = main_inner_pos {
                // Tauri Webview::position()이 스크린 절대 좌표를 반환하는 경우 main 클라이언트 기준 상대 좌표로 보정
                let rx = if pos.x >= mp.x && pos.x < mp.x + 4096 {
                    (pos.x - mp.x).max(0) as u32
                } else {
                    pos.x.max(0) as u32
                };
                let ry = if pos.y >= mp.y && pos.y < mp.y + 4096 {
                    (pos.y - mp.y).max(0) as u32
                } else {
                    pos.y.max(0) as u32
                };
                (rx, ry)
            } else {
                (pos.x.max(0) as u32, pos.y.max(0) as u32)
            };
            Some((rel_x, rel_y.max(header_px), size.width, size.height))
        });
        let hwnd_raw = main_hwnd.0 as isize;
        let webview_id_owned = webview_id.to_string();
        let trace_owned = trace_id.to_string();
        return tokio::task::spawn_blocking(move || {
            use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
            use image::codecs::jpeg::JpegEncoder;
            use image::ImageEncoder;
            use std::io::Cursor;

            let Some((full_w, full_h, mut rgba)) = capture_hwnd_rgba(hwnd_raw) else {
                return Ok(String::new());
            };
            let Some(img) = image::RgbaImage::from_raw(full_w, full_h, std::mem::take(&mut rgba))
            else {
                return Ok(String::new());
            };
            let (base_x, base_y, base_w, base_h) = crop_rect.unwrap_or((
                0,
                header_px,
                full_w,
                full_h.saturating_sub(header_px),
            ));
            let safe_x = base_x.min(full_w.saturating_sub(1));
            let safe_y = base_y.min(full_h.saturating_sub(1));
            let safe_w = base_w.min(full_w.saturating_sub(safe_x)).max(1);
            let safe_h = base_h.min(full_h.saturating_sub(safe_y)).max(1);

            let view_img = image::DynamicImage::ImageRgba8(img)
                .crop_imm(safe_x, safe_y, safe_w, safe_h)
                .to_rgba8();
            let view_w = view_img.width();
            let view_h = view_img.height();

            let mut preview_cursor = Cursor::new(Vec::new());
            JpegEncoder::new_with_quality(&mut preview_cursor, 70)
                .write_image(
                    view_img.as_raw(),
                    view_w,
                    view_h,
                    image::ExtendedColorType::Rgba8,
                )
                .map_err(|_| AppError::internal_toast("캡처 미리보기를 생성할 수 없습니다."))?;

            if let Ok(mut guard) = freeze_buffer_store().lock() {
                guard.insert(
                    webview_id_owned.clone(),
                    FreezeFrameBuffer {
                        rgba: view_img.into_raw(),
                        width: view_w,
                        height: view_h,
                    },
                );
            }
            let data_url = format!(
                "data:image/jpeg;base64,{}",
                BASE64.encode(preview_cursor.into_inner())
            );
            log_info(
                &trace_owned,
                "clients::webview",
                &format!("Freeze-Frame 준비 완료 webviewId={webview_id_owned} size={view_w}x{view_h}"),
            );
            Ok(data_url)
        })
        .await
        .map_err(|_| AppError::internal_toast("영역 캡처를 시작할 수 없습니다."))?;
    }
    #[cfg(not(windows))]
    {
        let _ = (app_handle, webview_id, trace_id);
        Ok(String::new())
    }
}

/// 확정된 선택 영역으로 Freeze-Frame 버퍼를 크롭해 `copy` / `save` / `ai` / `cancel` 액션을 수행하고 버퍼를 해제합니다.
pub(crate) async fn resolve_region_capture_action(
    app_handle: &AppHandle,
    webview_id: &str,
    trace_id: &str,
    action: &str,
    x: u32,
    y: u32,
    width: u32,
    height: u32,
) -> AppResult<RegionCaptureResolveResult> {
    let buffered = freeze_buffer_store()
        .lock()
        .ok()
        .and_then(|mut g| g.remove(webview_id));

    if action == "cancel" {
        return Ok(RegionCaptureResolveResult::Cancelled);
    }
    if width == 0 || height == 0 {
        return Err(AppError::validation_failed("영역 크기가 올바르지 않습니다."));
    }

    let cropped = if let Some(buf) = buffered {
        let Some(img) = image::RgbaImage::from_raw(buf.width, buf.height, buf.rgba) else {
            return Err(AppError::internal_toast("캡처 버퍼를 복원할 수 없습니다."));
        };
        let cx = x.min(buf.width.saturating_sub(1));
        let cy = y.min(buf.height.saturating_sub(1));
        let cw = width.min(buf.width.saturating_sub(cx)).max(1);
        let ch = height.min(buf.height.saturating_sub(cy)).max(1);
        image::DynamicImage::ImageRgba8(img)
            .crop_imm(cx, cy, cw, ch)
            .to_rgba8()
    } else {
        // Freeze-Frame 버퍼가 없는 예외 경로에서는 직접 캡처 폴백
        let encoded = capture_region_jpeg_base64_with_mask(
            app_handle, webview_id, trace_id, x, y, width, height, true,
        )
        .await?;
        if action == "ai" {
            return Ok(RegionCaptureResolveResult::Ai {
                base64: encoded,
                width,
                height,
            });
        }
        use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
        let bytes = BASE64
            .decode(&encoded)
            .map_err(|_| AppError::internal_toast("캡처 이미지를 디코딩할 수 없습니다."))?;
        image::load_from_memory(&bytes)
            .map_err(|_| AppError::internal_toast("캡처 이미지를 디코딩할 수 없습니다."))?
            .to_rgba8()
    };

    let out_w = cropped.width();
    let out_h = cropped.height();
    let action_owned = action.to_string();
    let app_clone = app_handle.clone();
    let trace_owned = trace_id.to_string();

    match action_owned.as_str() {
        "copy" => {
            tokio::task::spawn_blocking(move || copy_rgba_to_windows_clipboard(&cropped))
                .await
                .map_err(|_| AppError::internal_toast("클립보드 복사 작업에 실패했습니다."))??;
            log_info(
                &trace_owned,
                "clients::webview",
                &format!("영역 캡처 클립보드 복사 완료 size={out_w}x{out_h}"),
            );
            Ok(RegionCaptureResolveResult::Copied)
        }
        "save" => {
            let file_path = tokio::task::spawn_blocking(move || {
                save_rgba_to_downloads_png(&app_clone, &cropped)
            })
            .await
            .map_err(|_| AppError::internal_toast("파일 저장 작업에 실패했습니다."))??;
            log_info(
                &trace_owned,
                "clients::webview",
                &format!("영역 캡처 PNG 저장 완료 size={out_w}x{out_h} path={file_path}"),
            );
            Ok(RegionCaptureResolveResult::Saved { file_path })
        }
        _ => {
            let b64 = tokio::task::spawn_blocking(move || {
                use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
                use image::codecs::jpeg::JpegEncoder;
                use std::io::Cursor;
                let mut cursor = Cursor::new(Vec::new());
                let mut encoder = JpegEncoder::new_with_quality(&mut cursor, 80);
                encoder
                    .encode_image(&image::DynamicImage::ImageRgba8(cropped))
                    .map_err(|_| AppError::internal_toast("영역 이미지를 변환할 수 없습니다."))?;
                Ok::<String, AppError>(BASE64.encode(cursor.into_inner()))
            })
            .await
            .map_err(|_| AppError::internal_toast("영역 이미지를 변환할 수 없습니다."))??;
            Ok(RegionCaptureResolveResult::Ai {
                base64: b64,
                width: out_w,
                height: out_h,
            })
        }
    }
}

/// 저장된 캡처 PNG 파일을 OS 탐색기에서 선택하여 엽니다(`PathGuard` 검증 필수).
pub(crate) fn reveal_captured_file_in_explorer(
    path_guard: &PathGuard,
    raw_path: &str,
) -> AppResult<bool> {
    let target = std::path::Path::new(raw_path);
    let safe_path = path_guard.ensure_writable_path(target)?;
    if !safe_path.exists() {
        return Err(AppError::validation_failed(
            "저장된 캡처 파일을 찾을 수 없습니다.",
        ));
    }
    #[cfg(windows)]
    {
        let arg = format!("/select,{}", safe_path.display());
        std::process::Command::new("explorer")
            .arg(arg)
            .spawn()
            .map_err(|_| AppError::internal_toast("탐색기를 열 수 없습니다."))?;
    }
    Ok(true)
}

#[cfg(windows)]
fn capture_hwnd_rgba(hwnd_raw: isize) -> Option<(u32, u32, Vec<u8>)> {
    use windows_sys::Win32::Foundation::RECT;
    use windows_sys::Win32::Graphics::Gdi::{
        BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC,
        GetDIBits, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
        SRCCOPY,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::GetClientRect;

    #[link(name = "user32")]
    extern "system" {
        fn PrintWindow(
            hwnd: *mut core::ffi::c_void,
            hdc: *mut core::ffi::c_void,
            flags: u32,
        ) -> i32;
    }

    unsafe {
        let hwnd = hwnd_raw as *mut core::ffi::c_void;
        let mut rect = RECT {
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
        };
        if GetClientRect(hwnd as _, &mut rect) == 0 {
            return None;
        }
        let full_w = (rect.right - rect.left).max(1);
        let full_h = (rect.bottom - rect.top).max(1);
        let hdc_win = GetDC(hwnd as _);
        if hdc_win.is_null() {
            return None;
        }
        let hdc_mem = CreateCompatibleDC(hdc_win);
        let hbm = CreateCompatibleBitmap(hdc_win, full_w, full_h);
        if hdc_mem.is_null() || hbm.is_null() {
            if !hbm.is_null() {
                DeleteObject(hbm);
            }
            if !hdc_mem.is_null() {
                DeleteDC(hdc_mem);
            }
            ReleaseDC(hwnd as _, hdc_win);
            return None;
        }
        let old_obj = SelectObject(hdc_mem, hbm);
        let ok = PrintWindow(hwnd, hdc_mem as _, 2);
        if ok == 0 {
            let _ = BitBlt(hdc_mem, 0, 0, full_w, full_h, hdc_win, 0, 0, SRCCOPY);
        }
        SelectObject(hdc_mem, old_obj);

        let mut bmi: BITMAPINFO = std::mem::zeroed();
        bmi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
        bmi.bmiHeader.biWidth = full_w;
        bmi.bmiHeader.biHeight = -full_h;
        bmi.bmiHeader.biPlanes = 1;
        bmi.bmiHeader.biBitCount = 32;
        bmi.bmiHeader.biCompression = BI_RGB;
        let mut bgra = vec![0u8; (full_w as usize) * (full_h as usize) * 4];
        let lines = GetDIBits(
            hdc_mem,
            hbm,
            0,
            full_h as u32,
            bgra.as_mut_ptr() as *mut _,
            &mut bmi,
            DIB_RGB_COLORS,
        );
        DeleteObject(hbm);
        DeleteDC(hdc_mem);
        ReleaseDC(hwnd as _, hdc_win);
        if lines == 0 {
            return None;
        }
        for px in bgra.chunks_exact_mut(4) {
            px.swap(0, 2);
            px[3] = 255;
        }
        Some((full_w as u32, full_h as u32, bgra))
    }
}

#[cfg(windows)]
fn copy_rgba_to_windows_clipboard(img: &image::RgbaImage) -> AppResult<()> {
    use image::codecs::png::PngEncoder;
    use image::ImageEncoder;
    use std::io::Cursor;

    let w = img.width();
    let h = img.height();
    let mut png_buf = Cursor::new(Vec::new());
    PngEncoder::new(&mut png_buf)
        .write_image(img.as_raw(), w, h, image::ExtendedColorType::Rgba8)
        .map_err(|_| AppError::internal_toast("PNG 인코딩에 실패했습니다."))?;
    let png_bytes = png_buf.into_inner();

    #[repr(C)]
    struct BitmapInfoHeader {
        bi_size: u32,
        bi_width: i32,
        bi_height: i32,
        bi_planes: u16,
        bi_bit_count: u16,
        bi_compression: u32,
        bi_size_image: u32,
        bi_x_pels_per_meter: i32,
        bi_y_pels_per_meter: i32,
        bi_clr_used: u32,
        bi_clr_important: u32,
    }

    #[link(name = "user32")]
    extern "system" {
        fn OpenClipboard(hwnd: *mut core::ffi::c_void) -> i32;
        fn CloseClipboard() -> i32;
        fn EmptyClipboard() -> i32;
        fn SetClipboardData(uFormat: u32, hMem: *mut core::ffi::c_void) -> *mut core::ffi::c_void;
        fn RegisterClipboardFormatW(lpszFormat: *const u16) -> u32;
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GlobalAlloc(uFlags: u32, dwBytes: usize) -> *mut core::ffi::c_void;
        fn GlobalLock(hMem: *mut core::ffi::c_void) -> *mut u8;
        fn GlobalUnlock(hMem: *mut core::ffi::c_void) -> i32;
        fn GlobalFree(hMem: *mut core::ffi::c_void) -> *mut core::ffi::c_void;
    }

    const GMEM_MOVEABLE: u32 = 0x0002;
    const CF_DIB: u32 = 8;

    let header_size = std::mem::size_of::<BitmapInfoHeader>();
    let row_bytes = (w as usize) * 4;
    let dib_size = header_size + row_bytes * (h as usize);
    let header = BitmapInfoHeader {
        bi_size: header_size as u32,
        bi_width: w as i32,
        bi_height: h as i32, // bottom-up DIB
        bi_planes: 1,
        bi_bit_count: 32,
        bi_compression: 0, // BI_RGB
        bi_size_image: (row_bytes * (h as usize)) as u32,
        bi_x_pels_per_meter: 0,
        bi_y_pels_per_meter: 0,
        bi_clr_used: 0,
        bi_clr_important: 0,
    };

    unsafe {
        if OpenClipboard(std::ptr::null_mut()) == 0 {
            return Err(AppError::internal_toast("클립보드를 열 수 없습니다."));
        }
        EmptyClipboard();

        // 1) CF_DIB (bottom-up 32bpp BGRA)
        let h_dib = GlobalAlloc(GMEM_MOVEABLE, dib_size);
        if !h_dib.is_null() {
            let ptr = GlobalLock(h_dib);
            if !ptr.is_null() {
                std::ptr::copy_nonoverlapping(
                    (&header as *const BitmapInfoHeader).cast::<u8>(),
                    ptr,
                    header_size,
                );
                let src_raw = img.as_raw();
                let dst_pixels = ptr.add(header_size);
                for y_idx in 0..(h as usize) {
                    let src_y = (h as usize) - 1 - y_idx;
                    let src_row = &src_raw[src_y * row_bytes..(src_y + 1) * row_bytes];
                    let dst_row = std::slice::from_raw_parts_mut(
                        dst_pixels.add(y_idx * row_bytes),
                        row_bytes,
                    );
                    for (dst_px, src_px) in dst_row.chunks_exact_mut(4).zip(src_row.chunks_exact(4)) {
                        dst_px[0] = src_px[2];
                        dst_px[1] = src_px[1];
                        dst_px[2] = src_px[0];
                        dst_px[3] = src_px[3];
                    }
                }
                GlobalUnlock(h_dib);
                if SetClipboardData(CF_DIB, h_dib).is_null() {
                    GlobalFree(h_dib);
                }
            } else {
                GlobalFree(h_dib);
            }
        }

        // 2) 등록 포맷 "PNG"
        let png_name: [u16; 4] = [b'P' as u16, b'N' as u16, b'G' as u16, 0];
        let cf_png = RegisterClipboardFormatW(png_name.as_ptr());
        if cf_png != 0 && !png_bytes.is_empty() {
            let h_png = GlobalAlloc(GMEM_MOVEABLE, png_bytes.len());
            if !h_png.is_null() {
                let ptr = GlobalLock(h_png);
                if !ptr.is_null() {
                    std::ptr::copy_nonoverlapping(png_bytes.as_ptr(), ptr, png_bytes.len());
                    GlobalUnlock(h_png);
                    if SetClipboardData(cf_png, h_png).is_null() {
                        GlobalFree(h_png);
                    }
                } else {
                    GlobalFree(h_png);
                }
            }
        }

        CloseClipboard();
    }
    Ok(())
}

#[cfg(not(windows))]
fn copy_rgba_to_windows_clipboard(_img: &image::RgbaImage) -> AppResult<()> {
    Err(AppError::internal_toast("Windows 환경에서만 클립보드 복사를 지원합니다."))
}

fn save_rgba_to_downloads_png(app_handle: &AppHandle, img: &image::RgbaImage) -> AppResult<String> {
    let dir = app_handle
        .path()
        .download_dir()
        .or_else(|_| app_handle.path().app_data_dir())
        .map_err(|_| AppError::internal_toast("다운로드 폴더 경로를 확인할 수 없습니다."))?;
    let _ = std::fs::create_dir_all(&dir);
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
    let mut candidate = dir.join(format!("glance-capture-{stamp}.png"));
    if candidate.exists() {
        let suffix = uuid::Uuid::new_v4().to_string();
        let short = suffix.get(..4).unwrap_or("1");
        candidate = dir.join(format!("glance-capture-{stamp}-{short}.png"));
    }
    img.save_with_format(&candidate, image::ImageFormat::Png)
        .map_err(|_| AppError::internal_toast("캡처 이미지를 저장할 수 없습니다."))?;
    Ok(candidate.to_string_lossy().into_owned())
}

/// 메인 창 DirectComposition/WebView2 콘텐츠를 캡처하고 대상 자식 웹뷰 영역으로 크롭한 PNG 바이트를 반환한다.
pub(super) async fn capture_webview_png_with_mask(
    app_handle: &AppHandle,
    webview_id: &str,
    apply_mask: bool,
) -> Vec<u8> {
    if apply_mask {
        if let Some(wv) = app_handle.get_webview(webview_id) {
            let _ = wv.eval("window.__GLANCE_COLLECT_API__?.showCaptureMask?.(50);");
            log_info(
                "capture",
                "clients::webview",
                &format!("showCaptureMask(50) 실행 webviewId={webview_id}"),
            );
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    }
    #[cfg(windows)]
    {
        let Some(main_win) = app_handle.get_window("main") else {
            return Vec::new();
        };
        let Ok(main_hwnd) = main_win.hwnd() else {
            return Vec::new();
        };
        let scale = main_win.scale_factor().unwrap_or(1.0);
        let crop_rect = app_handle.get_webview(webview_id).and_then(|wv| {
            let pos = wv.position().ok()?;
            let size = wv.size().ok()?;
            Some((
                pos.x.max(0) as u32,
                pos.y.max(0) as u32,
                size.width,
                size.height,
            ))
        });
        let hwnd_raw = main_hwnd.0 as isize;
        let _ = scale;
        let webview_id_log = webview_id.to_string();
        let bytes = tokio::task::spawn_blocking(move || {
            use std::io::Cursor;
            use windows_sys::Win32::Foundation::RECT;
            use windows_sys::Win32::Graphics::Gdi::{
                BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject,
                GetDC, GetDIBits, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER,
                BI_RGB, DIB_RGB_COLORS, SRCCOPY,
            };
            use windows_sys::Win32::UI::WindowsAndMessaging::GetClientRect;

            #[link(name = "user32")]
            extern "system" {
                fn PrintWindow(
                    hwnd: *mut core::ffi::c_void,
                    hdc: *mut core::ffi::c_void,
                    flags: u32,
                ) -> i32;
            }

            unsafe {
                let hwnd = hwnd_raw as *mut core::ffi::c_void;
                let mut rect = RECT {
                    left: 0,
                    top: 0,
                    right: 0,
                    bottom: 0,
                };
                if GetClientRect(hwnd as _, &mut rect) == 0 {
                    return Vec::new();
                }
                let full_w = (rect.right - rect.left).max(1);
                let full_h = (rect.bottom - rect.top).max(1);
                let hdc_win = GetDC(hwnd as _);
                if hdc_win.is_null() {
                    return Vec::new();
                }
                let hdc_mem = CreateCompatibleDC(hdc_win);
                let hbm = CreateCompatibleBitmap(hdc_win, full_w, full_h);
                if hdc_mem.is_null() || hbm.is_null() {
                    if !hbm.is_null() {
                        DeleteObject(hbm);
                    }
                    if !hdc_mem.is_null() {
                        DeleteDC(hdc_mem);
                    }
                    ReleaseDC(hwnd as _, hdc_win);
                    return Vec::new();
                }
                let old_obj = SelectObject(hdc_mem, hbm);
                // PW_RENDERFULLCONTENT(2)로 DirectComposition/WebView2 포함 전체 콘텐츠 캡처
                let ok = PrintWindow(hwnd, hdc_mem as _, 2);
                if ok == 0 {
                    let _ = BitBlt(hdc_mem, 0, 0, full_w, full_h, hdc_win, 0, 0, SRCCOPY);
                }
                // GetDIBits 호출 전 반드시 DC에서 비트맵 선택 해제
                SelectObject(hdc_mem, old_obj);

                let mut bmi: BITMAPINFO = std::mem::zeroed();
                bmi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
                bmi.bmiHeader.biWidth = full_w;
                bmi.bmiHeader.biHeight = -full_h;
                bmi.bmiHeader.biPlanes = 1;
                bmi.bmiHeader.biBitCount = 32;
                bmi.bmiHeader.biCompression = BI_RGB;
                let mut bgra = vec![0u8; (full_w as usize) * (full_h as usize) * 4];
                let lines = GetDIBits(
                    hdc_mem,
                    hbm,
                    0,
                    full_h as u32,
                    bgra.as_mut_ptr() as *mut _,
                    &mut bmi,
                    DIB_RGB_COLORS,
                );
                DeleteObject(hbm);
                DeleteDC(hdc_mem);
                ReleaseDC(hwnd as _, hdc_win);
                if lines == 0 {
                    return Vec::new();
                }

                for px in bgra.chunks_exact_mut(4) {
                    px.swap(0, 2);
                    px[3] = 255;
                }
                let Some(img) =
                    image::RgbaImage::from_raw(full_w as u32, full_h as u32, bgra)
                else {
                    return Vec::new();
                };
                let mut dyn_img = image::DynamicImage::ImageRgba8(img);
                if let Some((cx, cy, cw, ch)) = crop_rect {
                    let x = cx.min((full_w as u32).saturating_sub(1));
                    let y = cy.min((full_h as u32).saturating_sub(1));
                    let w = cw.min((full_w as u32).saturating_sub(x)).max(1);
                    let h = ch.min((full_h as u32).saturating_sub(y)).max(1);
                    dyn_img = dyn_img.crop_imm(x, y, w, h);
                }
                let mut png_out = Cursor::new(Vec::new());
                if dyn_img
                    .write_to(&mut png_out, image::ImageFormat::Png)
                    .is_ok()
                {
                    png_out.into_inner()
                } else {
                    Vec::new()
                }
            }
        })
        .await
        .unwrap_or_default();
        if bytes.is_empty() {
            log_warn(
                "capture",
                "clients::webview",
                &format!("CapturePreview 실패 webviewId={webview_id_log} reason=empty_png"),
            );
        } else {
            log_info(
                "capture",
                "clients::webview",
                &format!(
                    "CapturePreview 완료 webviewId={webview_id_log} bytes={} crop={crop_rect:?}",
                    bytes.len()
                ),
            );
        }
        return bytes;
    }
    #[cfg(not(windows))]
    {
        let _ = (app_handle, webview_id);
        Vec::new()
    }
}

/// PNG 바이트에서 지정 사각형 영역을 잘라 JPEG Base64 문자열로 변환한다.
pub fn crop_region_to_base64(
    png_bytes: &[u8],
    x: u32,
    y: u32,
    width: u32,
    height: u32,
) -> AppResult<String> {
    use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
    let jpeg = crate::shared::image_codec::crop_region_jpeg(png_bytes, x, y, width, height)?;
    Ok(BASE64.encode(jpeg))
}

/// 자식 웹뷰 영역을 캡처한 뒤 지정 사각형을 즉시 크롭해 JPEG Base64 문자열로 반환한다(전체 PNG 왕복 생략).
pub(super) async fn capture_region_jpeg_base64_with_mask(
    app_handle: &AppHandle,
    webview_id: &str,
    trace_id: &str,
    x: u32,
    y: u32,
    width: u32,
    height: u32,
    apply_mask: bool,
) -> AppResult<String> {
    if width == 0 || height == 0 {
        return Err(AppError::validation_failed("영역 크기가 올바르지 않습니다."));
    }
    if apply_mask {
        if let Some(wv) = app_handle.get_webview(webview_id) {
            let _ = wv.eval("window.__GLANCE_COLLECT_API__?.showCaptureMask?.(50);");
            log_info(
                trace_id,
                "clients::webview",
                &format!("showCaptureMask(50) 실행 webviewId={webview_id}"),
            );
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    }
    #[cfg(windows)]
    {
        let Some(main_win) = app_handle.get_window("main") else {
            return Ok(String::new());
        };
        let Ok(main_hwnd) = main_win.hwnd() else {
            return Ok(String::new());
        };
        let crop_rect = app_handle.get_webview(webview_id).and_then(|wv| {
            let pos = wv.position().ok()?;
            let size = wv.size().ok()?;
            Some((
                pos.x.max(0) as u32,
                pos.y.max(0) as u32,
                size.width,
                size.height,
            ))
        });
        let hwnd_raw = main_hwnd.0 as isize;
        let webview_id_log = webview_id.to_string();
        let trace_id_log = trace_id.to_string();
        return tokio::task::spawn_blocking(move || {
            use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
            use image::codecs::jpeg::JpegEncoder;
            use std::io::Cursor;
            use windows_sys::Win32::Foundation::RECT;
            use windows_sys::Win32::Graphics::Gdi::{
                BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject,
                GetDC, GetDIBits, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER,
                BI_RGB, DIB_RGB_COLORS, SRCCOPY,
            };
            use windows_sys::Win32::UI::WindowsAndMessaging::GetClientRect;

            #[link(name = "user32")]
            extern "system" {
                fn PrintWindow(
                    hwnd: *mut core::ffi::c_void,
                    hdc: *mut core::ffi::c_void,
                    flags: u32,
                ) -> i32;
            }

            unsafe {
                let hwnd = hwnd_raw as *mut core::ffi::c_void;
                let mut rect = RECT {
                    left: 0,
                    top: 0,
                    right: 0,
                    bottom: 0,
                };
                if GetClientRect(hwnd as _, &mut rect) == 0 {
                    return Ok(String::new());
                }
                let full_w = (rect.right - rect.left).max(1);
                let full_h = (rect.bottom - rect.top).max(1);
                let hdc_win = GetDC(hwnd as _);
                if hdc_win.is_null() {
                    return Ok(String::new());
                }
                let hdc_mem = CreateCompatibleDC(hdc_win);
                let hbm = CreateCompatibleBitmap(hdc_win, full_w, full_h);
                if hdc_mem.is_null() || hbm.is_null() {
                    if !hbm.is_null() {
                        DeleteObject(hbm);
                    }
                    if !hdc_mem.is_null() {
                        DeleteDC(hdc_mem);
                    }
                    ReleaseDC(hwnd as _, hdc_win);
                    return Ok(String::new());
                }
                let old_obj = SelectObject(hdc_mem, hbm);
                let ok = PrintWindow(hwnd, hdc_mem as _, 2);
                if ok == 0 {
                    let _ = BitBlt(hdc_mem, 0, 0, full_w, full_h, hdc_win, 0, 0, SRCCOPY);
                }
                SelectObject(hdc_mem, old_obj);

                let mut bmi: BITMAPINFO = std::mem::zeroed();
                bmi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
                bmi.bmiHeader.biWidth = full_w;
                bmi.bmiHeader.biHeight = -full_h;
                bmi.bmiHeader.biPlanes = 1;
                bmi.bmiHeader.biBitCount = 32;
                bmi.bmiHeader.biCompression = BI_RGB;
                let mut bgra = vec![0u8; (full_w as usize) * (full_h as usize) * 4];
                let lines = GetDIBits(
                    hdc_mem,
                    hbm,
                    0,
                    full_h as u32,
                    bgra.as_mut_ptr() as *mut _,
                    &mut bmi,
                    DIB_RGB_COLORS,
                );
                DeleteObject(hbm);
                DeleteDC(hdc_mem);
                ReleaseDC(hwnd as _, hdc_win);
                if lines == 0 {
                    return Ok(String::new());
                }

                for px in bgra.chunks_exact_mut(4) {
                    px.swap(0, 2);
                    px[3] = 255;
                }
                let Some(img) =
                    image::RgbaImage::from_raw(full_w as u32, full_h as u32, bgra)
                else {
                    return Ok(String::new());
                };
                let (base_x, base_y, base_w, base_h) = crop_rect.unwrap_or((
                    0,
                    0,
                    full_w as u32,
                    full_h as u32,
                ));
                let region_x = base_x
                    .saturating_add(x.min(base_w.saturating_sub(1)))
                    .min((full_w as u32).saturating_sub(1));
                let region_y = base_y
                    .saturating_add(y.min(base_h.saturating_sub(1)))
                    .min((full_h as u32).saturating_sub(1));
                let region_w = width.min((full_w as u32).saturating_sub(region_x)).max(1);
                let region_h = height.min((full_h as u32).saturating_sub(region_y)).max(1);

                let dyn_img = image::DynamicImage::ImageRgba8(img)
                    .crop_imm(region_x, region_y, region_w, region_h);
                let mut cursor = Cursor::new(Vec::new());
                let mut encoder = JpegEncoder::new_with_quality(&mut cursor, 80);
                encoder
                    .encode_image(&dyn_img)
                    .map_err(|_| AppError::internal_toast("영역 이미지를 변환할 수 없습니다."))?;
                let encoded = BASE64.encode(cursor.into_inner());
                log_info(
                    &trace_id_log,
                    "clients::webview",
                    &format!(
                        "영역 직접 크롭 완료 webviewId={webview_id_log} b64Len={} size={region_w}x{region_h}",
                        encoded.len()
                    ),
                );
                Ok(encoded)
            }
        })
        .await
        .map_err(|_| AppError::internal_toast("영역 이미지를 캡처할 수 없습니다."))?;
    }
    #[cfg(not(windows))]
    {
        let _ = (app_handle, webview_id, x, y, width, height, apply_mask);
        Ok(String::new())
    }
}
