use super::{
    build_exaone_payload, classify_http_error, exaone_fixed_models, parse_anthropic_models,
    parse_google_models, parse_sse_line, ProviderType,
};

#[test]
fn k_exaone_고정_모델과_전용_파라미터가_주입된다() {
    let payload = build_exaone_payload(vec![]);
    assert_eq!(payload["model"], "k-exaone");
    assert_eq!(payload["temperature"], 1.0);
    assert_eq!(payload["top_p"], 0.95);
    assert_eq!(payload["reasoning_effort"], "max");

    let models = exaone_fixed_models();
    assert_eq!(models.len(), 1);
    assert_eq!(models[0].id, "k-exaone");
}

#[test]
fn google_및_anthropic_모델_목록_필터링이_정확히_동작한다() {
    let google_body = r#"{
        "models": [
            {
                "name": "models/gemini-2.5-flash",
                "displayName": "Gemini 2.5 Flash",
                "supportedGenerationMethods": ["generateContent", "countTokens"]
            },
            {
                "name": "models/text-embedding-004",
                "displayName": "Text Embedding",
                "supportedGenerationMethods": ["embedContent"]
            },
            {
                "name": "models/gemini-embedding-exp",
                "displayName": "Gemini Embedding",
                "supportedGenerationMethods": ["generateContent"]
            },
            { "name": "models/gemini-2.5-flash-tts", "supportedGenerationMethods": ["generateContent"] },
            { "name": "models/gemini-2.5-flash-image", "supportedGenerationMethods": ["generateContent"] },
            { "name": "models/nano-banana-pro", "supportedGenerationMethods": ["generateContent"] },
            { "name": "models/lyria-realtime", "supportedGenerationMethods": ["generateContent"] },
            { "name": "models/gemini-transcribe-1", "supportedGenerationMethods": ["generateContent"] },
            { "name": "models/gemini-robotics-er", "supportedGenerationMethods": ["generateContent"] },
            { "name": "models/gemini-computer-use-preview", "supportedGenerationMethods": ["generateContent"] },
            { "name": "models/antigravity-internal", "supportedGenerationMethods": ["generateContent"] }
        ]
    }"#;
    let g_models = parse_google_models(google_body);
    assert_eq!(g_models.len(), 1);
    assert_eq!(g_models[0].id, "gemini-2.5-flash");

    let anthropic_body = r#"{
        "data": [
            { "id": "claude-sonnet-4-20250514", "display_name": "Claude Sonnet 4", "lifecycle": "active" },
            { "id": "claude-2.1", "display_name": "Claude 2.1", "lifecycle": "deprecated" }
        ]
    }"#;
    let a_models = parse_anthropic_models(anthropic_body);
    assert_eq!(a_models.len(), 1);
    assert_eq!(a_models[0].id, "claude-sonnet-4-20250514");
}

#[test]
fn google_anthropic_exaone_sse_델타와_오류코드를_정확히_파싱한다() {
    let exaone_line = r#"data: {"choices":[{"delta":{"content":"반갑습니다"}}]}"#;
    assert_eq!(
        parse_sse_line(ProviderType::Exaone, exaone_line),
        Some("반갑습니다".to_string())
    );
    assert_eq!(parse_sse_line(ProviderType::Exaone, "data: [DONE]"), None);

    let google_line = r#"data: {"candidates":[{"content":{"parts":[{"text":"제미나이"}]}}]}"#;
    assert_eq!(
        parse_sse_line(ProviderType::Google, google_line),
        Some("제미나이".to_string())
    );

    let anthropic_line =
        r#"data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"클로드"}}"#;
    assert_eq!(
        parse_sse_line(ProviderType::Anthropic, anthropic_line),
        Some("클로드".to_string())
    );
    assert_eq!(
        parse_sse_line(
            ProviderType::Anthropic,
            r#"data: {"type":"message_start","message":{}}"#
        ),
        None
    );

    assert_eq!(classify_http_error(401, "").code, "AI_INLINE_UNAUTHORIZED");
    assert_eq!(classify_http_error(429, "").code, "AI_INLINE_RATE_LIMITED");
    assert_eq!(
        classify_http_error(400, "maximum context length exceeded").code,
        "AI_INLINE_CONTEXT_EXCEEDED"
    );
}
