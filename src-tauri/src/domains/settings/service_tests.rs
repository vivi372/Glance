use super::{AppSettingsPatch, SettingsService};
use crate::clients::keyring::{InMemoryKeyringClient, StorageBackend};
use crate::clients::llm::{MockLlmClient, ProviderType};
use crate::clients::os::{MockOsClient, OsTheme};
use crate::domains::settings::repository::SettingsRepository;
use crate::shared::db::init_in_memory_pool;
use std::sync::Arc;

async fn create_test_service(
    os_theme: OsTheme,
    llm_ok: bool,
    storage_backend: StorageBackend,
) -> Option<SettingsService> {
    let pool = init_in_memory_pool().await.ok()?;
    Some(SettingsService::new(
        SettingsRepository::new(pool),
        Arc::new(InMemoryKeyringClient::new(storage_backend)),
        Arc::new(MockOsClient::new(os_theme, true)),
        Arc::new(MockLlmClient::new(llm_ok, 42)),
    ))
}

#[tokio::test]
async fn 설정_조회_및_부분_업데이트_os_테마_해석이_동작한다() {
    let Some(service) = create_test_service(OsTheme::Dark, true, StorageBackend::CredentialManager).await else {
        panic!("테스트 서비스 생성 실패");
    };

    let initial = service.get_all().await;
    assert!(initial.is_ok());
    let Ok(initial) = initial else { return };
    assert_eq!(initial.settings.theme, "system");
    assert_eq!(initial.resolved_theme, OsTheme::Dark);

    let updated = service
        .update(AppSettingsPatch {
            theme: Some("light".to_string()),
            dock_auto_hide: Some(true),
            ..Default::default()
        })
        .await;
    assert!(updated.is_ok());
    let Ok(updated) = updated else { return };
    assert_eq!(updated.settings.theme, "light");
    assert_eq!(updated.resolved_theme, OsTheme::Light);
    assert!(updated.settings.dock_auto_hide);
}

#[tokio::test]
async fn 프로바이더_저장시_api키는_키링에만_보관되고_조회응답에_노출되지_않는다() {
    let Some(service) = create_test_service(OsTheme::Light, true, StorageBackend::EncryptedFile).await else {
        panic!("테스트 서비스 생성 실패");
    };

    let saved = service
        .save_provider(
            ProviderType::Gemini,
            None,
            "gemini-2.5-flash".to_string(),
            Some("AIzaSySecretKey12345".to_string()),
            true,
            "test-trace",
        )
        .await;
    assert!(saved.is_ok());
    let Ok(saved) = saved else { return };
    assert!(saved.saved);
    assert_eq!(saved.storage_backend, StorageBackend::EncryptedFile);

    let all = service.get_all().await;
    assert!(all.is_ok());
    let Ok(all) = all else { return };
    assert_eq!(all.settings.active_provider, ProviderType::Gemini);
    assert_eq!(all.settings.active_model, "gemini-2.5-flash");

    let serialized = serde_json::to_string(&all).unwrap_or_default();
    assert!(!serialized.contains("AIzaSySecretKey12345"));

    let gemini = all
        .providers
        .iter()
        .find(|p| p.provider_type == ProviderType::Gemini);
    assert!(gemini.is_some_and(|p| p.has_api_key && p.is_active));
}

#[tokio::test]
async fn 연결_테스트_성공_및_실패_에러코드를_반환한다() {
    let Some(ok_service) = create_test_service(OsTheme::Light, true, StorageBackend::CredentialManager).await else {
        panic!("테스트 서비스 생성 실패");
    };
    let res = ok_service
        .test_connection(ProviderType::Ollama, None, "llama3".to_string(), None)
        .await;
    assert!(res.is_ok_and(|r| r.ok && r.latency_ms == 42));

    let Some(fail_service) = create_test_service(OsTheme::Light, false, StorageBackend::CredentialManager).await else {
        panic!("테스트 서비스 생성 실패");
    };
    let err = fail_service
        .test_connection(ProviderType::OpenaiCompat, None, "gpt-4o".to_string(), None)
        .await;
    assert!(err.is_err());
    if let Err(app_err) = err {
        assert_eq!(app_err.code, "SETTINGS_TOAST_CONNECTION_FAILED");
    }
}

#[tokio::test]
async fn 도메인별_os_권한_예외_저장_및_필터_조회가_동작한다() {
    let Some(service) = create_test_service(OsTheme::Light, true, StorageBackend::CredentialManager).await else {
        panic!("테스트 서비스 생성 실패");
    };

    let saved = service
        .upsert_site_permission("Meet.Example.com", "camera", "allow")
        .await;
    assert!(saved.is_ok());
    let Ok(saved) = saved else { return };
    assert_eq!(saved.domain, "meet.example.com");
    assert_eq!(saved.permission_type, "camera");
    assert_eq!(saved.decision, "allow");

    let filtered = service
        .list_site_permissions(Some("meet.example.com"))
        .await;
    assert_eq!(filtered.map(|v| v.len()), Ok(1));
}
