use super::parse_positive_limit;

#[test]
fn 음수_및_0_limit_입력시_표준_에러를_반환한다() {
    assert_eq!(parse_positive_limit(10), Ok(10));
    assert_eq!(
        parse_positive_limit(0).err().map(|e| e.code),
        Some("BROWSER_TOAST_VALIDATION_FAILED".to_string())
    );
    assert_eq!(
        parse_positive_limit(-5).err().map(|e| e.code),
        Some("BROWSER_TOAST_VALIDATION_FAILED".to_string())
    );
}
