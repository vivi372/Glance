use super::AppError;

#[test]
fn 에러_직렬화시_camel_case_형식과_민감정보_마스킹을_준수한다() {
    let err = AppError::connection_failed("키 오류: apiKey=sk-secret99999999");
    let json = serde_json::to_string(&err).unwrap_or_default();

    assert!(json.contains("\"code\":\"SETTINGS_TOAST_CONNECTION_FAILED\""));
    assert!(json.contains("\"message\":"));
    assert!(!json.contains("sk-secret99999999"));
    assert!(json.contains("***"));
}
