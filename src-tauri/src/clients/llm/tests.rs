use super::{build_openai_compat_payload, classify_http_error, parse_sse_line, ProviderType, StreamChatInput};

#[test]
fn k_exaone_전용_파라미터는_exaone_모델_또는_엔드포인트에서만_주입된다() {
    let exaone_input = StreamChatInput {
        provider_type: ProviderType::OpenaiCompat,
        base_url: Some("https://api.exaone.ai/v1".to_string()),
        model: "k-exaone".to_string(),
        api_key: Some("test-key".to_string()),
        system_prefix: String::new(),
        messages: vec![],
        vision_jpeg_base64: None,
    };
    let exaone_payload = build_openai_compat_payload(&exaone_input, "https://api.exaone.ai/v1", vec![]);
    assert_eq!(exaone_payload["temperature"], 1.0);
    assert_eq!(exaone_payload["top_p"], 0.95);
    assert_eq!(exaone_payload["reasoning_effort"], "max");

    let custom_input = StreamChatInput {
        provider_type: ProviderType::OpenaiCompat,
        base_url: Some("https://api.openai.com/v1".to_string()),
        model: "gpt-4o-mini".to_string(),
        api_key: Some("test-key".to_string()),
        system_prefix: String::new(),
        messages: vec![],
        vision_jpeg_base64: None,
    };
    let custom_payload = build_openai_compat_payload(&custom_input, "https://api.openai.com/v1", vec![]);
    assert!(custom_payload.get("temperature").is_none());
    assert!(custom_payload.get("top_p").is_none());
    assert!(custom_payload.get("reasoning_effort").is_none());
}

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
