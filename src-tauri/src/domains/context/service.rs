use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use crate::clients::webview::{
    DomDiffSummary, QaDiagnostics, RawDomElement, ViewportMetrics, WebviewController,
};
use crate::shared::error::AppResult;
pub use crate::shared::image_codec::{crop_region_jpeg, resize_to_vision_jpeg};

#[path = "reader.rs"]
mod reader;

const MAX_READER_CHARS: usize = 12_000;
const MAX_DOM_ELEMENTS: usize = 150;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ReaderContentDto {
    pub title: String,
    pub content_html: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub byline: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub site_name: Option<String>,
}

/// 리더 모드 본문 조회용 공용 읽기 인터페이스입니다 (`browser` 도메인에서 단방향 호출 허용).
#[derive(Default)]
pub struct ContextReaderService;

impl ContextReaderService {
    pub fn new() -> Self {
        Self
    }

    /// 원시 HTML에서 비본문/메뉴/주석/숨김 요소를 제거하고 본문 후보 스코어링으로 최대 12,000자 본문을 추출합니다.
    pub fn extract_reader_content(&self, raw_html: &str, page_url: &str) -> ReaderContentDto {
        reader::extract_reader_content(raw_html, page_url)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CollectedTabContext {
    pub tab_id: String,
    pub url: String,
    pub title: String,
    pub body_text: String,
    #[serde(default)]
    pub viewport_text: String,
    pub elements: Vec<RawDomElement>,
    pub has_sensitive_input: bool,
    pub is_visual_limit: bool,
    pub is_fallback_only: bool,
    #[serde(default)]
    pub blocked_cross_origin_frames: usize,
    #[serde(default)]
    pub viewport_metrics: Option<ViewportMetrics>,
    #[serde(default)]
    pub ready_state: Option<String>,
    #[serde(default)]
    pub qa_diagnostics: Option<QaDiagnostics>,
}

/// 컨텍스트 수집(DOM 150개·본문 12,000자·DOM Diff), 비전 리사이즈(1280px JPEG 80%),
/// 영역 캡처 크롭 및 인메모리 탭 썸네일 캐싱을 담당하는 내부 서비스입니다.
pub struct ContextService {
    webview: Arc<dyn WebviewController>,
    thumbnails: Mutex<HashMap<String, Vec<u8>>>,
}

impl ContextService {
    pub fn new(webview: Arc<dyn WebviewController>) -> Self {
        Self {
            webview,
            thumbnails: Mutex::new(HashMap::new()),
        }
    }

    /// 탭 컨텍스트를 수집합니다. 절전 탭(`is_sleeping`)은 웹뷰를 깨우지 않고 URL·제목만 폴백 반환합니다.
    pub async fn collect_tab_context(
        &self,
        tab_id: &str,
        url: &str,
        title: &str,
        is_sleeping: bool,
    ) -> CollectedTabContext {
        if is_sleeping || url.trim().to_ascii_lowercase().starts_with("glance://") {
            return CollectedTabContext {
                tab_id: tab_id.to_string(),
                url: url.to_string(),
                title: title.to_string(),
                body_text: String::new(),
                viewport_text: String::new(),
                elements: Vec::new(),
                has_sensitive_input: false,
                is_visual_limit: false,
                is_fallback_only: true,
                blocked_cross_origin_frames: 0,
                viewport_metrics: None,
                ready_state: None,
                qa_diagnostics: None,
            };
        }

        match self.webview.collect_dom_context(tab_id).await {
            Ok(raw) => {
                let body_text: String = raw.body_text.chars().take(MAX_READER_CHARS).collect();
                let viewport_text: String = raw
                    .viewport_text
                    .unwrap_or_else(|| body_text.clone())
                    .chars()
                    .take(6_000)
                    .collect();
                let elements: Vec<RawDomElement> =
                    raw.elements.into_iter().take(MAX_DOM_ELEMENTS).collect();
                let effective_url = if raw.url.is_empty() {
                    url.to_string()
                } else {
                    raw.url
                };
                let effective_title = if raw.title.is_empty() {
                    title.to_string()
                } else {
                    raw.title
                };
                let is_visual_limit = raw.is_visual_limit && body_text.chars().count() < 200;

                CollectedTabContext {
                    tab_id: tab_id.to_string(),
                    url: effective_url,
                    title: effective_title,
                    body_text,
                    viewport_text,
                    elements,
                    has_sensitive_input: raw.has_sensitive_input,
                    is_visual_limit,
                    is_fallback_only: false,
                    blocked_cross_origin_frames: raw.blocked_cross_origin_frames,
                    viewport_metrics: raw.viewport_metrics,
                    ready_state: raw.ready_state,
                    qa_diagnostics: raw.qa_diagnostics,
                }
            }
            Err(_) => CollectedTabContext {
                tab_id: tab_id.to_string(),
                url: url.to_string(),
                title: title.to_string(),
                body_text: String::new(),
                viewport_text: String::new(),
                elements: Vec::new(),
                has_sensitive_input: false,
                is_visual_limit: false,
                is_fallback_only: true,
                blocked_cross_origin_frames: 0,
                viewport_metrics: None,
                ready_state: None,
                qa_diagnostics: None,
            },
        }
    }

    /// 3단계 0.05초 마스킹 후 캡처한 이미지를 긴 변 1280px, JPEG 80%로 리사이즈합니다.
    pub async fn capture_vision_jpeg(&self, tab_id: &str) -> AppResult<Vec<u8>> {
        let png_bytes = self.webview.capture_screenshot_png(tab_id, true).await?;
        if png_bytes.is_empty() {
            return Ok(Vec::new());
        }
        resize_to_vision_jpeg(&png_bytes)
    }

    /// 액션 실행 및 400ms 안정화 후 DOM Diff 요약을 추출합니다(Unit 5 접점).
    pub async fn extract_dom_diff(
        &self,
        tab_id: &str,
        previous_body: &str,
    ) -> AppResult<DomDiffSummary> {
        self.webview.evaluate_dom_diff(tab_id, previous_body).await
    }

    /// 인메모리 썸네일 캐시에 JPEG 바이트를 저장합니다(디스크·SQLite 미저장).
    pub fn cache_thumbnail(&self, tab_id: &str, jpeg_bytes: Vec<u8>) {
        if let Ok(mut guard) = self.thumbnails.lock() {
            guard.insert(tab_id.to_string(), jpeg_bytes);
        }
    }

    /// 요청된 탭 ID들의 인메모리 썸네일을 Base64 맵(`Record<string, string>`)으로 반환합니다.
    pub fn get_thumbnails_base64(&self, tab_ids: &[String]) -> HashMap<String, String> {
        let mut out = HashMap::new();
        if let Ok(guard) = self.thumbnails.lock() {
            for id in tab_ids {
                if let Some(bytes) = guard.get(id) {
                    out.insert(id.clone(), BASE64.encode(bytes));
                }
            }
        }
        out
    }

    pub fn evict_thumbnail(&self, tab_id: &str) {
        if let Ok(mut guard) = self.thumbnails.lock() {
            guard.remove(tab_id);
        }
    }
}

#[cfg(test)]
#[path = "service_tests.rs"]
mod tests;
