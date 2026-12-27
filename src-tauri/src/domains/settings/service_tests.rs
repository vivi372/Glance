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
        .save_provider_for_role(
            super::ProviderRole::Default,
            ProviderType::Google,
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
    assert_eq!(all.settings.active_provider, ProviderType::Google);
    assert_eq!(all.settings.active_model, "gemini-2.5-flash");

    let serialized = serde_json::to_string(&all).unwrap_or_default();
    assert!(!serialized.contains("AIzaSySecretKey12345"));

    let google = &all.default_provider;
    assert_eq!(google.provider_type, ProviderType::Google);
    assert!(google.has_api_key);

    // 2슬롯(vision) 분리 저장 및 빈 키 재사용 확인
    let saved_vision = service
        .save_provider_for_role(
            super::ProviderRole::Vision,
            ProviderType::Anthropic,
            "claude-sonnet-4-20250514".to_string(),
            Some("sk-ant-vision-secret-999".to_string()),
            false,
            "test-trace-v",
        )
        .await;
    assert!(saved_vision.is_ok());

    let test_res = service
        .test_connection_for_role(
            super::ProviderRole::Vision,
            ProviderType::Anthropic,
            None,
        )
        .await;
    assert!(test_res.is_ok_and(|r| r.ok && r.latency_ms == 42 && !r.models.is_empty()));

    let refreshed = service.get_all().await;
    assert!(refreshed.is_ok());
    let Ok(refreshed) = refreshed else { return };
    assert_eq!(refreshed.vision_provider.provider_type, ProviderType::Anthropic);
    assert_eq!(refreshed.vision_provider.model, "claude-sonnet-4-20250514");
    assert!(refreshed.vision_provider.has_api_key);
    assert_eq!(refreshed.vision_provider.last_latency_ms, Some(42));
    assert!(!serde_json::to_string(&refreshed)
        .unwrap_or_default()
        .contains("sk-ant-vision-secret-999"));
}

#[tokio::test]
async fn 연결_테스트_성공_및_실패_에러코드를_반환한다() {
    let Some(ok_service) = create_test_service(OsTheme::Light, true, StorageBackend::CredentialManager).await else {
        panic!("테스트 서비스 생성 실패");
    };
    let res = ok_service
        .test_connection_for_role(
            super::ProviderRole::Default,
            ProviderType::Exaone,
            Some("exaone-test-key".to_string()),
        )
        .await;
    assert!(res.is_ok_and(|r| r.ok && r.latency_ms == 42 && r.models.len() == 1 && r.models[0].id == "k-exaone"));

    let Some(fail_service) = create_test_service(OsTheme::Light, false, StorageBackend::CredentialManager).await else {
        panic!("테스트 서비스 생성 실패");
    };
    let err = fail_service
        .test_connection_for_role(
            super::ProviderRole::Default,
            ProviderType::Google,
            Some("bad-key".to_string()),
        )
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

#[tokio::test]
async fn 새_탭_기본_페이지_설정_하위_호환_및_스킴_자동_보정이_동작한다() {
    let Some(service) = create_test_service(OsTheme::Light, true, StorageBackend::CredentialManager).await else {
        panic!("테스트 서비스 생성 실패");
    };

    // 초기 상태: 누락 시 기본값 'glance' 및 None 반환
    let initial = service.get_all().await;
    assert!(initial.is_ok());
    if let Ok(all) = initial {
        assert_eq!(all.settings.new_tab_mode, "glance");
        assert_eq!(all.settings.new_tab_custom_url, "");
    }
    assert_eq!(service.resolve_new_tab_url().await, None);

    // 프리셋 네이버 선택
    let naver_res = service
        .update(AppSettingsPatch {
            new_tab_mode: Some("naver".to_string()),
            ..Default::default()
        })
        .await;
    assert!(naver_res.is_ok());
    assert_eq!(
        service.resolve_new_tab_url().await.as_deref(),
        Some("https://www.naver.com/")
    );

    // 직접 입력 시 스킴 누락이면 https:// 자동 보정
    let custom_res = service
        .update(AppSettingsPatch {
            new_tab_mode: Some("custom".to_string()),
            new_tab_custom_url: Some("news.ycombinator.com".to_string()),
            ..Default::default()
        })
        .await;
    assert!(custom_res.is_ok());
    assert_eq!(
        service.resolve_new_tab_url().await.as_deref(),
        Some("https://news.ycombinator.com/")
    );
}
