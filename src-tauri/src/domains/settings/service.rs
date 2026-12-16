use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;

use crate::clients::keyring::{KeyringClient, StorageBackend};
use crate::clients::llm::{LlmClient, ProviderType, TestConnectionInput, TestConnectionResult};
use crate::clients::os::{OsClient, OsTheme};
use crate::domains::settings::repository::{SettingsRepository, SitePermissionDto};
use crate::shared::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppSettingsDto {
    pub theme: String,
    pub dock_auto_hide: bool,
    pub adblock_enabled: bool,
    pub adblock_exceptions: Vec<String>,
    pub auto_switch_vision: bool,
    pub default_search_engine: String,
    pub active_provider: ProviderType,
    pub active_model: String,
    pub autonomous_default: bool,
    pub always_on_top: bool,
    pub quick_templates: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettingsPatch {
    pub theme: Option<String>,
    pub dock_auto_hide: Option<bool>,
    pub adblock_enabled: Option<bool>,
    pub adblock_exceptions: Option<Vec<String>>,
    pub auto_switch_vision: Option<bool>,
    pub default_search_engine: Option<String>,
    pub active_provider: Option<ProviderType>,
    pub active_model: Option<String>,
    pub autonomous_default: Option<bool>,
    pub always_on_top: Option<bool>,
    pub quick_templates: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProviderConfigDto {
    pub provider_type: ProviderType,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub base_url: Option<String>,
    pub model: String,
    pub has_api_key: bool,
    pub is_active: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredProviderMeta {
    pub base_url: Option<String>,
    pub model: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsGetAllResult {
    pub settings: AppSettingsDto,
    pub resolved_theme: OsTheme,
    pub providers: Vec<ProviderConfigDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsUpdateResult {
    pub settings: AppSettingsDto,
    pub resolved_theme: OsTheme,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveProviderResult {
    pub saved: bool,
    pub storage_backend: StorageBackend,
}

pub type AdblockChangeHook = Arc<dyn Fn(bool, Vec<String>) + Send + Sync>;

pub struct SettingsService {
    repo: SettingsRepository,
    keyring: Arc<dyn KeyringClient>,
    os: Arc<dyn OsClient>,
    llm: Arc<dyn LlmClient>,
    on_adblock_changed: Option<AdblockChangeHook>,
}

impl SettingsService {
    pub fn new(
        repo: SettingsRepository,
        keyring: Arc<dyn KeyringClient>,
        os: Arc<dyn OsClient>,
        llm: Arc<dyn LlmClient>,
    ) -> Self {
        Self {
            repo,
            keyring,
            os,
            llm,
            on_adblock_changed: None,
        }
    }

    pub fn with_adblock_hook(mut self, hook: AdblockChangeHook) -> Self {
        self.on_adblock_changed = Some(hook);
        self
    }

    pub async fn get_all(&self) -> AppResult<SettingsGetAllResult> {
        let map = self.repo.get_all_settings_map().await?;
        let settings = build_settings_dto(&map);
        let resolved_theme = self.resolve_theme(&settings.theme).await;
        let stored_providers = parse_providers_meta(&map);

        let mut providers = Vec::with_capacity(3);
        for provider_type in [
            ProviderType::OpenaiCompat,
            ProviderType::Ollama,
            ProviderType::Gemini,
        ] {
            let key_name = provider_key_name(provider_type);
            let meta = stored_providers.get(&key_name).cloned().unwrap_or_default();
            let has_api_key = self
                .keyring
                .get_secret(&keyring_account(provider_type))
                .await?
                .is_some_and(|v| !v.trim().is_empty());

            providers.push(ProviderConfigDto {
                provider_type,
                base_url: meta.base_url,
                model: meta.model,
                has_api_key,
                is_active: settings.active_provider == provider_type,
            });
        }

        Ok(SettingsGetAllResult {
            settings,
            resolved_theme,
            providers,
        })
    }

    pub async fn update(&self, patch: AppSettingsPatch) -> AppResult<SettingsUpdateResult> {
        if let Some(ref theme) = patch.theme {
            if !matches!(theme.as_str(), "system" | "light" | "dark") {
                return Err(AppError::validation_failed(
                    "테마 설정 값이 올바르지 않습니다.",
                ));
            }
            self.upsert_json("theme", theme).await?;
        }
        if let Some(val) = patch.dock_auto_hide {
            self.upsert_json("dock_auto_hide", &val).await?;
        }
        if let Some(val) = patch.adblock_enabled {
            self.upsert_json("adblock_enabled", &val).await?;
        }
        if let Some(ref val) = patch.adblock_exceptions {
            self.upsert_json("adblock_exceptions", val).await?;
        }
        if let Some(val) = patch.auto_switch_vision {
            self.upsert_json("auto_switch_vision", &val).await?;
        }
        if let Some(ref val) = patch.default_search_engine {
            self.upsert_json("default_search_engine", val).await?;
        }
        if let Some(val) = patch.active_provider {
            self.upsert_json("active_provider", &val).await?;
        }
        if let Some(ref val) = patch.active_model {
            self.upsert_json("active_model", val).await?;
        }
        if let Some(val) = patch.autonomous_default {
            self.upsert_json("autonomous_default", &val).await?;
        }
        if let Some(val) = patch.always_on_top {
            self.upsert_json("always_on_top", &val).await?;
        }
        if let Some(ref val) = patch.quick_templates {
            self.upsert_json("quick_templates", val).await?;
        }

        let map = self.repo.get_all_settings_map().await?;
        let settings = build_settings_dto(&map);
        let resolved_theme = self.resolve_theme(&settings.theme).await;

        if let Some(ref hook) = self.on_adblock_changed {
            hook(settings.adblock_enabled, settings.adblock_exceptions.clone());
        }

        Ok(SettingsUpdateResult {
            settings,
            resolved_theme,
        })
    }

    pub async fn test_connection(
        &self,
        provider_type: ProviderType,
        base_url: Option<String>,
        model: String,
        api_key: Option<String>,
    ) -> AppResult<TestConnectionResult> {
        let resolved_key = match api_key.filter(|k| !k.trim().is_empty()) {
            Some(k) => Some(k),
            None => self.keyring.get_secret(&keyring_account(provider_type)).await?,
        };

        self.llm
            .test_connection(&TestConnectionInput {
                provider_type,
                base_url,
                model,
                api_key: resolved_key,
            })
            .await
    }

    pub async fn save_provider(
        &self,
        provider_type: ProviderType,
        base_url: Option<String>,
        model: String,
        api_key: Option<String>,
        set_active: bool,
        trace_id: &str,
    ) -> AppResult<SaveProviderResult> {
        let trimmed_model = model.trim().to_string();
        if trimmed_model.is_empty() {
            return Err(AppError::validation_failed("모델 이름을 입력해 주세요."));
        }

        let storage_backend = if let Some(key) = api_key.filter(|k| !k.trim().is_empty()) {
            self.keyring
                .save_secret(&keyring_account(provider_type), key.trim(), trace_id)
                .await?
        } else {
            StorageBackend::CredentialManager
        };

        let map = self.repo.get_all_settings_map().await?;
        let mut providers = parse_providers_meta(&map);
        providers.insert(
            provider_key_name(provider_type),
            StoredProviderMeta {
                base_url: base_url
                    .map(|u| u.trim().to_string())
                    .filter(|u| !u.is_empty()),
                model: trimmed_model.clone(),
            },
        );
        self.upsert_json("providers_config", &providers).await?;

        if set_active {
            self.upsert_json("active_provider", &provider_type).await?;
            self.upsert_json("active_model", &trimmed_model).await?;
        }

        Ok(SaveProviderResult {
            saved: true,
            storage_backend,
        })
    }

    pub async fn open_default_browser_settings(&self) -> AppResult<bool> {
        self.os.open_default_browser_settings().await
    }

    pub async fn list_site_permissions(
        &self,
        domain: Option<&str>,
    ) -> AppResult<Vec<SitePermissionDto>> {
        self.repo.list_site_permissions(domain).await
    }

    pub async fn upsert_site_permission(
        &self,
        domain: &str,
        permission_type: &str,
        decision: &str,
    ) -> AppResult<SitePermissionDto> {
        let normalized_domain = domain.trim().to_ascii_lowercase();
        if normalized_domain.is_empty() || normalized_domain.contains(' ') {
            return Err(AppError::validation_failed("올바른 도메인을 입력해 주세요."));
        }
        if !matches!(
            permission_type,
            "camera" | "microphone" | "geolocation" | "notifications"
        ) {
            return Err(AppError::validation_failed("지원하지 않는 권한 유형입니다."));
        }
        if !matches!(decision, "allow" | "deny") {
            return Err(AppError::validation_failed("권한 결정 값이 올바르지 않습니다."));
        }

        self.repo
            .upsert_site_permission(&normalized_domain, permission_type, decision)
            .await
    }

    pub async fn detect_os_theme(&self) -> OsTheme {
        self.os.detect_system_theme().await
    }

    pub async fn check_keyring_availability(&self) -> AppResult<()> {
        self.keyring.check_availability().await
    }

    async fn resolve_theme(&self, pref: &str) -> OsTheme {
        match pref {
            "dark" => OsTheme::Dark,
            "light" => OsTheme::Light,
            _ => self.os.detect_system_theme().await,
        }
    }

    async fn upsert_json<T: Serialize>(&self, key: &str, value: &T) -> AppResult<()> {
        let json = serde_json::to_string(value)
            .map_err(|_| AppError::internal_toast("설정 정보를 저장할 수 없습니다."))?;
        self.repo.upsert_setting(key, &json).await
    }
}

fn provider_key_name(provider: ProviderType) -> String {
    match provider {
        ProviderType::OpenaiCompat => "openai_compat".to_string(),
        ProviderType::Ollama => "ollama".to_string(),
        ProviderType::Gemini => "gemini".to_string(),
    }
}

fn keyring_account(provider: ProviderType) -> String {
    format!("provider:{}", provider_key_name(provider))
}

fn parse_providers_meta(map: &HashMap<String, String>) -> HashMap<String, StoredProviderMeta> {
    map.get("providers_config")
        .and_then(|raw| serde_json::from_str(raw).ok())
        .unwrap_or_default()
}

fn parse_or_default<T: for<'de> Deserialize<'de>>(
    map: &HashMap<String, String>,
    key: &str,
    default: T,
) -> T {
    map.get(key)
        .and_then(|raw| serde_json::from_str::<T>(raw).ok())
        .unwrap_or(default)
}

fn build_settings_dto(map: &HashMap<String, String>) -> AppSettingsDto {
    AppSettingsDto {
        theme: parse_or_default(map, "theme", "system".to_string()),
        dock_auto_hide: parse_or_default(map, "dock_auto_hide", false),
        adblock_enabled: parse_or_default(map, "adblock_enabled", true),
        adblock_exceptions: parse_or_default(map, "adblock_exceptions", Vec::new()),
        auto_switch_vision: parse_or_default(map, "auto_switch_vision", true),
        default_search_engine: parse_or_default(map, "default_search_engine", "google".to_string()),
        active_provider: parse_or_default(map, "active_provider", ProviderType::OpenaiCompat),
        active_model: parse_or_default(map, "active_model", String::new()),
        autonomous_default: parse_or_default(map, "autonomous_default", false),
        always_on_top: parse_or_default(map, "always_on_top", false),
        quick_templates: parse_or_default(map, "quick_templates", Vec::new()),
    }
}

#[cfg(test)]
mod tests {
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
}
