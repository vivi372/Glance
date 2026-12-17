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
