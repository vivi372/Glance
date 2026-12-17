use super::mask_sensitive;

#[test]
fn 민감_정보_패턴과_json_복수_쿠키를_모두_마스킹한다() {
    let raw = r#"Authorization: Bearer abcdef123456, {"apiKey":"sk-secretkey123456","token":"tok_999"}, AIzaSyD1234567890, Cookie: sid=abc123; csrf=xyz789; theme=dark, rrn=900101-1234567, card=1234-5678-9012-3456"#;
    let masked = mask_sensitive(raw);

    assert!(!masked.contains("abcdef123456"));
    assert!(!masked.contains("sk-secretkey123456"));
    assert!(!masked.contains("tok_999"));
    assert!(!masked.contains("AIzaSyD1234567890"));
    assert!(!masked.contains("sid=abc123"));
    assert!(!masked.contains("csrf=xyz789"));
    assert!(!masked.contains("900101-1234567"));
    assert!(!masked.contains("1234-5678-9012-3456"));
    assert!(masked.contains("***"));
    assert!(masked.contains("[MASKED]"));
}
