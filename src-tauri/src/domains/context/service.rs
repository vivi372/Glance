use regex::Regex;
use serde::{Deserialize, Serialize};
use url::Url;

const MAX_READER_CHARS: usize = 12_000;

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
}
