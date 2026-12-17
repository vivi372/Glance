use super::{HybridKeyringClient, KeyringClient, StorageBackend};
use crate::clients::filesystem::PathGuard;

#[tokio::test]
async fn 크리덴셜_매니저_불가시_암호화_로컬_파일_폴백으로_저장_조회된다() {
    let temp_dir = std::env::temp_dir().join(format!("glance-keyring-test-{}", uuid::Uuid::new_v4()));
    let guard = PathGuard::new(temp_dir.clone(), None);
    let client = HybridKeyringClient::new_with_forced_fallback(guard);

    let backend = client
        .save_secret("provider:openai_compat", "sk-test-secret-123456", "test-trace")
        .await;
    assert_eq!(backend, Ok(StorageBackend::EncryptedFile));
    assert_eq!(
        client.check_availability().await.err().map(|e| e.code),
        Some("SETTINGS_MODAL_KEYCHAIN_UNAVAILABLE".to_string())
    );

    let loaded = client.get_secret("provider:openai_compat").await;
    assert_eq!(loaded, Ok(Some("sk-test-secret-123456".to_string())));

    let enc_file = temp_dir.join("secrets.enc");
    assert!(enc_file.exists());
    let raw_text = std::fs::read_to_string(&enc_file).unwrap_or_default();
    assert!(!raw_text.contains("sk-test-secret-123456"));

    let _ = std::fs::remove_dir_all(&temp_dir);
}

#[test]
fn 잘못된_길이_논스_복호화시_패닉없이_에러를_반환한다() {
    let bad_blob = br#"{"mode":"aes256gcm","nonce_b64":"AAAA","cipher_b64":"AAAA"}"#;
    let res = super::decrypt_blob(bad_blob, std::path::Path::new("C:/temp"));
    assert!(res.is_err());
}
