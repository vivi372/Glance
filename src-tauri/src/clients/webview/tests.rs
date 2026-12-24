use super::crop_region_to_base64;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use image::{ImageFormat, RgbaImage};
use std::io::Cursor;

#[test]
fn 영역_좌표_크롭_후_base64_인코딩을_검증한다() {
    let img = RgbaImage::new(400, 300);
    let mut png_buf = Cursor::new(Vec::new());
    assert!(img.write_to(&mut png_buf, ImageFormat::Png).is_ok());

    let Ok(b64) = crop_region_to_base64(png_buf.get_ref(), 20, 30, 120, 80) else {
        panic!("영역 크롭 Base64 변환 실패");
    };
    assert!(!b64.is_empty());
    let Ok(decoded_jpeg) = BASE64.decode(b64) else {
        panic!("Base64 디코딩 실패");
    };
    let Ok(decoded_img) = image::load_from_memory(&decoded_jpeg) else {
        panic!("JPEG 디코딩 실패");
    };
    assert_eq!((decoded_img.width(), decoded_img.height()), (120, 80));
}

#[test]
fn ai_overlay_오프셋_초기화_및_프로그램_이동_플래그를_검증한다() {
    super::tauri_impl::reset_ai_overlay_attach_state(120, 48);
    let Ok(mut guard) = super::tauri_impl::AI_OVERLAY_ATTACH_STATE.lock() else {
        panic!("AI_OVERLAY_ATTACH_STATE 락 실패");
    };
    assert!(!guard.detached);
    assert!(guard.has_offset);
    assert_eq!((guard.rel_dx, guard.rel_dy), (120, 48));
    assert_eq!(guard.last_programmatic_pos, None);

    guard.last_programmatic_pos = Some((300, 200));
    assert_eq!(guard.last_programmatic_pos, Some((300, 200)));
}

#[test]
fn 새_창_및_팝업_안전_스킴_가드를_검증한다() {
    assert!(super::tauri_impl::is_allowed_new_window_scheme("https://example.com/path"));
    assert!(super::tauri_impl::is_allowed_new_window_scheme("http://localhost:3000/popup"));
    assert!(super::tauri_impl::is_allowed_new_window_scheme("about:blank"));
    assert!(!super::tauri_impl::is_allowed_new_window_scheme("javascript:alert(1)"));
    assert!(!super::tauri_impl::is_allowed_new_window_scheme("file:///C:/Windows/System32"));
    assert!(!super::tauri_impl::is_allowed_new_window_scheme("data:text/html,<script>alert(1)</script>"));
    assert!(!super::tauri_impl::is_allowed_new_window_scheme("not-a-valid-url"));
}
