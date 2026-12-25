use tauri::{AppHandle, Manager};

use crate::shared::error::{AppError, AppResult};
use crate::shared::logger::{log_info, log_warn};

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
