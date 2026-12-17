use super::{classify_http_error, parse_sse_line, ProviderType};

#[test]
fn openai_및_gemini_sse_델타와_오류코드를_정확히_파싱한다() {
    let openai_line = r#"data: {"choices":[{"delta":{"content":"반갑습니다"}}]}"#;
    assert_eq!(
        parse_sse_line(ProviderType::OpenaiCompat, openai_line),
        Some("반갑습니다".to_string())
    );
    assert_eq!(parse_sse_line(ProviderType::OpenaiCompat, "data: [DONE]"), None);

    let gemini_line = r#"data: {"candidates":[{"content":{"parts":[{"text":"제미나이"}]}}]}"#;
    assert_eq!(
        parse_sse_line(ProviderType::Gemini, gemini_line),
        Some("제미나이".to_string())
    );

    assert_eq!(classify_http_error(401, "").code, "AI_INLINE_UNAUTHORIZED");
    assert_eq!(classify_http_error(429, "").code, "AI_INLINE_RATE_LIMITED");
    assert_eq!(
        classify_http_error(400, "maximum context length exceeded").code,
        "AI_INLINE_CONTEXT_EXCEEDED"
    );
}
