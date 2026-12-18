use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use std::io::Cursor;

use crate::shared::error::{AppError, AppResult};

const MAX_VISION_LONG_EDGE: u32 = 1280;
const VISION_JPEG_QUALITY: u8 = 80;

/// 원본 이미지를 긴 변 1280px 이하로 축소하고 JPEG 80%로 인코딩합니다.
pub fn resize_to_vision_jpeg(image_bytes: &[u8]) -> AppResult<Vec<u8>> {
    let img = image::load_from_memory(image_bytes)
        .map_err(|_| AppError::internal_toast("화면 이미지를 처리할 수 없습니다."))?;
    let (w, h) = (img.width(), img.height());
    let resized = if w.max(h) > MAX_VISION_LONG_EDGE {
        img.resize(MAX_VISION_LONG_EDGE, MAX_VISION_LONG_EDGE, FilterType::Triangle)
    } else {
        img
    };

    let mut out = Vec::new();
    let mut encoder = JpegEncoder::new_with_quality(&mut out, VISION_JPEG_QUALITY);
    encoder
        .encode_image(&resized)
        .map_err(|_| AppError::internal_toast("화면 이미지를 변환할 수 없습니다."))?;
    Ok(out)
}

/// 탭 스위처 카드용 저해상도 썸네일(긴 변 480px, JPEG 70%)을 생성합니다.
pub fn resize_to_thumbnail_jpeg(image_bytes: &[u8]) -> AppResult<Vec<u8>> {
    let img = image::load_from_memory(image_bytes)
        .map_err(|_| AppError::internal_toast("썸네일 이미지를 처리할 수 없습니다."))?;
    let (w, h) = (img.width(), img.height());
    let resized = if w.max(h) > 480 {
        img.resize(480, 480, FilterType::Triangle)
    } else {
        img
    };

    let mut out = Vec::new();
    let mut encoder = JpegEncoder::new_with_quality(&mut out, 70);
    encoder
        .encode_image(&resized)
        .map_err(|_| AppError::internal_toast("썸네일 이미지를 변환할 수 없습니다."))?;
    Ok(out)
}

/// 원본 이미지에서 지정 영역을 크롭한 뒤 JPEG 80%로 인코딩합니다.
pub fn crop_region_jpeg(
    image_bytes: &[u8],
    x: u32,
    y: u32,
    width: u32,
    height: u32,
) -> AppResult<Vec<u8>> {
    if width == 0 || height == 0 {
        return Err(AppError::validation_failed("영역 크기가 올바르지 않습니다."));
    }
    let img = image::load_from_memory(image_bytes)
        .map_err(|_| AppError::internal_toast("영역 이미지를 읽을 수 없습니다."))?;
    let safe_x = x.min(img.width().saturating_sub(1));
    let safe_y = y.min(img.height().saturating_sub(1));
    let safe_w = width.min(img.width().saturating_sub(safe_x)).max(1);
    let safe_h = height.min(img.height().saturating_sub(safe_y)).max(1);

    let cropped = img.crop_imm(safe_x, safe_y, safe_w, safe_h);
    let mut cursor = Cursor::new(Vec::new());
    let mut encoder = JpegEncoder::new_with_quality(&mut cursor, VISION_JPEG_QUALITY);
    encoder
        .encode_image(&cropped)
        .map_err(|_| AppError::internal_toast("영역 이미지를 변환할 수 없습니다."))?;
    Ok(cursor.into_inner())
}
