use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::Cursor;
use std::sync::{Arc, Mutex};
use url::Url;

use crate::clients::webview::{DomDiffSummary, RawDomElement, WebviewController};
use crate::shared::error::{AppError, AppResult};

const MAX_READER_CHARS: usize = 12_000;
const MAX_DOM_ELEMENTS: usize = 150;
const MAX_VISION_LONG_EDGE: u32 = 1280;
const VISION_JPEG_QUALITY: u8 = 80;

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

    /// 원시 HTML에서 비본문 태그(`script`/`style`/`nav`/`footer`/`aside`)를 제거하고 최대 12,000자 본문을 추출합니다.
    pub fn extract_reader_content(&self, raw_html: &str, page_url: &str) -> ReaderContentDto {
        let title = extract_tag_text(raw_html, "title")
            .filter(|t| !t.is_empty())
            .unwrap_or_else(|| "제목 없음".to_string());

        let byline = extract_meta_content(raw_html, "author");
        let site_name = extract_meta_content(raw_html, "og:site_name").or_else(|| {
            Url::parse(page_url)
                .ok()
                .and_then(|u| u.host_str().map(ToString::to_string))
        });

        let cleaned = strip_non_content_blocks(raw_html);
        let body_source = extract_tag_inner(&cleaned, "article")
            .or_else(|| extract_tag_inner(&cleaned, "main"))
            .or_else(|| extract_tag_inner(&cleaned, "body"))
            .unwrap_or(cleaned);

        let plain_text = strip_html_tags(&body_source);
        let truncated: String = plain_text.chars().take(MAX_READER_CHARS).collect();
        let paragraphs: String = truncated
            .lines()
            .map(str::trim)
            .filter(|line| !line.is_empty())
            .map(|line| format!("<p>{}</p>", escape_html(line)))
            .collect::<Vec<_>>()
            .join("\n");

        let content_html = if paragraphs.is_empty() {
            "<p>표시할 본문 내용이 없습니다.</p>".to_string()
        } else {
            paragraphs
        };

        ReaderContentDto {
            title,
            content_html,
            byline,
            site_name,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CollectedTabContext {
    pub tab_id: String,
    pub url: String,
    pub title: String,
    pub body_text: String,
    pub elements: Vec<RawDomElement>,
    pub has_sensitive_input: bool,
    pub is_visual_limit: bool,
    pub is_fallback_only: bool,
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
                elements: Vec::new(),
                has_sensitive_input: false,
                is_visual_limit: false,
                is_fallback_only: true,
            };
        }

        match self.webview.collect_dom_context(tab_id).await {
            Ok(raw) => {
                let body_text: String = raw.body_text.chars().take(MAX_READER_CHARS).collect();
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
                    elements,
                    has_sensitive_input: raw.has_sensitive_input,
                    is_visual_limit,
                    is_fallback_only: false,
                }
            }
            Err(_) => CollectedTabContext {
                tab_id: tab_id.to_string(),
                url: url.to_string(),
                title: title.to_string(),
                body_text: String::new(),
                elements: Vec::new(),
                has_sensitive_input: false,
                is_visual_limit: false,
                is_fallback_only: true,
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

fn strip_non_content_blocks(html: &str) -> String {
    let mut out = html.to_string();
    for tag in ["script", "style", "noscript", "nav", "footer", "aside"] {
        let pattern = format!(r"(?is)<{tag}\b[^>]*>.*?</{tag}>");
        if let Ok(re) = Regex::new(&pattern) {
            out = re.replace_all(&out, " ").into_owned();
        }
    }
    out
}

fn extract_tag_inner(html: &str, tag: &str) -> Option<String> {
    let pattern = format!(r"(?is)<{tag}\b[^>]*>(.*?)</{tag}>");
    let re = Regex::new(&pattern).ok()?;
    re.captures(html)
        .and_then(|cap| cap.get(1))
        .map(|m| m.as_str().to_string())
}

fn extract_tag_text(html: &str, tag: &str) -> Option<String> {
    extract_tag_inner(html, tag).map(|inner| strip_html_tags(&inner).trim().to_string())
}

fn extract_meta_content(html: &str, name: &str) -> Option<String> {
    let escaped = regex::escape(name);
    let pattern = format!(
        r#"(?is)<meta\b[^>]*(?:name|property)\s*=\s*["']{escaped}["'][^>]*content\s*=\s*["']([^"']+)["'][^>]*>"#
    );
    let re = Regex::new(&pattern).ok()?;
    re.captures(html)
        .and_then(|cap| cap.get(1))
        .map(|m| m.as_str().trim().to_string())
        .filter(|v| !v.is_empty())
}

fn strip_html_tags(input: &str) -> String {
    let with_breaks = if let Ok(re) = Regex::new(r"(?i)</?(?:p|div|br|h[1-6]|li|tr|section)[^>]*>") {
        re.replace_all(input, "\n").into_owned()
    } else {
        input.to_string()
    };

    if let Ok(re) = Regex::new(r"(?is)<[^>]+>") {
        re.replace_all(&with_breaks, " ").into_owned()
    } else {
        with_breaks
    }
}

fn escape_html(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

#[cfg(test)]
mod tests {
    use super::{ContextReaderService, MAX_READER_CHARS};

    #[test]
    fn 리더모드_추출시_비본문_제거_및_만2천자_상한을_준수한다() {
        let reader = ContextReaderService::new();
        let long_body = "가".repeat(13_000);
        let html = format!(
            r#"<html><head><title>테스트 글</title><meta name="author" content="홍길동"></head>
               <body><nav>메뉴 항목</nav><article><p>{long_body}</p></article><footer>푸터</footer><script>alert(1)</script></body></html>"#
        );

        let dto = reader.extract_reader_content(&html, "https://news.example.com/1");
        assert_eq!(dto.title, "테스트 글");
        assert_eq!(dto.byline.as_deref(), Some("홍길동"));
        assert_eq!(dto.site_name.as_deref(), Some("news.example.com"));
        assert!(!dto.content_html.contains("메뉴 항목"));
        assert!(!dto.content_html.contains("푸터"));
        assert!(!dto.content_html.contains("alert(1)"));
        assert!(dto.content_html.chars().count() <= MAX_READER_CHARS + 20);
    }

    #[tokio::test]
    async fn 절전탭_폴백_비전리사이즈_크롭_및_인메모리_썸네일_캐시를_검증한다() {
        use super::{crop_region_jpeg, resize_to_vision_jpeg, ContextService};
        use crate::clients::webview::{MockWebviewController, RawDomContext, WebviewController};
        use image::{ImageFormat, RgbaImage};
        use std::io::Cursor;
        use std::sync::Arc;

        let webview = Arc::new(MockWebviewController::default());
        let ctx = ContextService::new(Arc::clone(&webview) as Arc<dyn WebviewController>);

        // 1) 절전 탭은 웹뷰를 깨우지 않고 URL·제목만 폴백 반환
        let sleeping = ctx
            .collect_tab_context("sleep-tab", "https://sleep.example.com", "절전 탭", true)
            .await;
        assert!(sleeping.is_fallback_only);
        assert_eq!(sleeping.url, "https://sleep.example.com");
        assert!(sleeping.body_text.is_empty());

        // 2) 활성 탭 정상 수집 및 150개/12,000자 상한
        if let Ok(mut dom_map) = webview.mock_dom_by_tab.lock() {
            dom_map.insert(
                "active-tab".to_string(),
                RawDomContext {
                    url: "https://active.example.com".to_string(),
                    title: "활성 탭".to_string(),
                    body_text: "가".repeat(13_000),
                    elements: Vec::new(),
                    has_sensitive_input: false,
                    is_visual_limit: false,
                },
            );
        }
        let collected = ctx
            .collect_tab_context("active-tab", "https://active.example.com", "활성 탭", false)
            .await;
        assert!(!collected.is_fallback_only);
        assert_eq!(collected.body_text.chars().count(), 12_000);

        // 3) 2000x1000 PNG -> 긴 변 1280px JPEG 80% 리사이즈 및 크롭
        let big = RgbaImage::new(2000, 1000);
        let mut png_buf = Cursor::new(Vec::new());
        assert!(big.write_to(&mut png_buf, ImageFormat::Png).is_ok());

        let Ok(resized_jpeg) = resize_to_vision_jpeg(png_buf.get_ref()) else {
            panic!("비전 리사이즈 실패");
        };
        let Ok(decoded) = image::load_from_memory(&resized_jpeg) else {
            panic!("리사이즈 이미지 디코딩 실패");
        };
        assert_eq!(decoded.width(), 1280);
        assert_eq!(decoded.height(), 640);

        let Ok(cropped) = crop_region_jpeg(png_buf.get_ref(), 100, 100, 300, 200) else {
            panic!("크롭 실패");
        };
        let Ok(crop_dec) = image::load_from_memory(&cropped) else {
            panic!("크롭 디코딩 실패");
        };
        assert_eq!((crop_dec.width(), crop_dec.height()), (300, 200));

        // 4) 인메모리 썸네일 캐시 Base64 조회
        ctx.cache_thumbnail("active-tab", resized_jpeg);
        let b64_map = ctx.get_thumbnails_base64(&["active-tab".to_string()]);
        assert!(b64_map.contains_key("active-tab"));

        // 5) 상호작용 요소 150개 상한 절단 및 짧은 텍스트 비시각 페이지 오판 방지
        let many_elements: Vec<crate::clients::webview::RawDomElement> = (0..180)
            .map(|i| crate::clients::webview::RawDomElement {
                ai_id: format!("ai-{i}"),
                tag: "button".to_string(),
                role: None,
                input_type: None,
                label: Some("버튼".to_string()),
            })
            .collect();
        if let Ok(mut map) = webview.mock_dom_by_tab.lock() {
            map.insert(
                "cap-tab".to_string(),
                RawDomContext {
                    url: "https://example.com/cap".to_string(),
                    title: "상한 테스트".to_string(),
                    body_text: "짧은 안내문".to_string(),
                    elements: many_elements,
                    has_sensitive_input: false,
                    is_visual_limit: false,
                },
            );
        }
        let cap_ctx = ctx
            .collect_tab_context("cap-tab", "https://example.com/cap", "상한 테스트", false)
            .await;
        assert_eq!(cap_ctx.elements.len(), 150);
        assert!(!cap_ctx.is_visual_limit);
    }
}
