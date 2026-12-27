use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;

use crate::clients::keyring::{KeyringClient, StorageBackend};
use crate::clients::llm::{LlmClient, ProviderType, TestConnectionInput, TestConnectionResult};
use crate::clients::os::{OsClient, OsTheme};
use crate::domains::settings::repository::{SettingsRepository, SitePermissionDto};
use crate::shared::error::{AppError, AppResult};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum ProviderRole {
    #[default]
    Default,
    Vision,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppSettingsDto {
    pub theme: String,
    pub dock_auto_hide: bool,
    pub adblock_enabled: bool,
    pub adblock_exceptions: Vec<String>,
    pub auto_switch_vision: bool,
    pub vision_use_same_as_default: bool,
    pub default_search_engine: String,
    pub new_tab_mode: String,
    pub new_tab_custom_url: String,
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
    pub vision_use_same_as_default: Option<bool>,
    pub default_search_engine: Option<String>,
    pub new_tab_mode: Option<String>,
    pub new_tab_custom_url: Option<String>,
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
    pub model: String,
    pub has_api_key: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_latency_ms: Option<u64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredProviderMeta {
    pub model: String,
    #[serde(default)]
    pub last_latency_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredSlotMeta {
    pub provider_type: ProviderType,
    #[serde(default)]
    pub model: String,
    #[serde(default)]
    pub last_latency_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsGetAllResult {
    pub settings: AppSettingsDto,
    pub resolved_theme: OsTheme,
    pub default_provider: ProviderConfigDto,
    pub vision_provider: ProviderConfigDto,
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
        if settings.new_tab_mode == "custom" && settings.new_tab_custom_url.trim().is_empty() {
            return Err(AppError::validation_failed(
                "직접 입력 모드에서는 새 탭 URL을 입력해 주세요.",
            ));
        }
        let resolved_theme = self.resolve_theme(&settings.theme).await;
        let default_provider = self
            .load_slot_dto(&map, &settings, ProviderRole::Default)
            .await?;
        let vision_provider = self
            .load_slot_dto(&map, &settings, ProviderRole::Vision)
            .await?;

        Ok(SettingsGetAllResult {
            settings,
            resolved_theme,
            default_provider,
            vision_provider,
        })
    }

    async fn load_slot_dto(
        &self,
        map: &HashMap<String, String>,
        settings: &AppSettingsDto,
        role: ProviderRole,
    ) -> AppResult<ProviderConfigDto> {
        let slot_meta = load_slot_meta(map, settings, role);
        let has_api_key = self
            .get_slot_secret(role, slot_meta.provider_type)
            .await?
            .is_some_and(|v| !v.trim().is_empty());
        Ok(ProviderConfigDto {
            provider_type: slot_meta.provider_type,
            model: slot_meta.model,
            has_api_key,
            last_latency_ms: slot_meta.last_latency_ms,
        })
    }

    pub async fn get_slot_secret(
        &self,
        role: ProviderRole,
        provider_type: ProviderType,
    ) -> AppResult<Option<String>> {
        let slot_secret = self
            .keyring
            .get_secret(&keyring_slot_account(role, provider_type))
            .await?;
        if slot_secret.as_ref().is_some_and(|v| !v.trim().is_empty()) {
            return Ok(slot_secret);
        }
        // 기존 단일 슬롯으로 저장된 키가 있으면 default 슬롯에 한해 1회 폴백 읽기 지원
        if role == ProviderRole::Default {
            return self
                .keyring
                .get_secret(&keyring_account(provider_type))
                .await;
        }
        Ok(None)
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
        if let Some(val) = patch.vision_use_same_as_default {
            self.upsert_json("vision_use_same_as_default", &val).await?;
        }
        if let Some(ref val) = patch.default_search_engine {
            self.upsert_json("default_search_engine", val).await?;
        }
        if let Some(ref val) = patch.new_tab_mode {
            let trimmed = val.trim();
            if !matches!(trimmed, "glance" | "naver" | "google" | "custom") {
                return Err(AppError::validation_failed(
                    "새 탭 기본 페이지 모드가 올바르지 않습니다.",
                ));
            }
            self.upsert_json("new_tab_mode", &trimmed.to_string()).await?;
        }
        if let Some(ref val) = patch.new_tab_custom_url {
            let trimmed = val.trim();
            if trimmed.is_empty() {
                self.upsert_json("new_tab_custom_url", &String::new()).await?;
            } else {
                let normalized = normalize_custom_new_tab_url(trimmed)?;
                self.upsert_json("new_tab_custom_url", &normalized).await?;
            }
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
        if settings.new_tab_mode == "custom" && settings.new_tab_custom_url.trim().is_empty() {
            return Err(AppError::validation_failed(
                "직접 입력 모드에서는 새 탭 URL을 입력해 주세요.",
            ));
        }
        let resolved_theme = self.resolve_theme(&settings.theme).await;

        if let Some(ref hook) = self.on_adblock_changed {
            hook(settings.adblock_enabled, settings.adblock_exceptions.clone());
        }

        Ok(SettingsUpdateResult {
            settings,
            resolved_theme,
        })
    }

    pub async fn test_connection_for_role(
        &self,
        role: ProviderRole,
        provider_type: ProviderType,
        api_key: Option<String>,
    ) -> AppResult<TestConnectionResult> {
        let resolved_key = match api_key.filter(|k| !k.trim().is_empty()) {
            Some(k) => Some(k),
            None => self.get_slot_secret(role, provider_type).await?,
        };

        let result = self
            .llm
            .test_connection(&TestConnectionInput {
                provider_type,
                api_key: resolved_key,
            })
            .await?;

        if result.ok {
            let map = self.repo.get_all_settings_map().await?;
            let settings = build_settings_dto(&map);
            let mut slot = load_slot_meta(&map, &settings, role);
            slot.provider_type = provider_type;
            slot.last_latency_ms = Some(result.latency_ms);
            self.upsert_json(slot_storage_key(role), &slot).await?;
        }

        Ok(result)
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn save_provider_for_role(
        &self,
        role: ProviderRole,
        provider_type: ProviderType,
        model: String,
        api_key: Option<String>,
        set_active: bool,
        trace_id: &str,
    ) -> AppResult<SaveProviderResult> {
        let trimmed_model = if provider_type == ProviderType::Exaone {
            crate::clients::llm::EXAONE_FIXED_MODEL.to_string()
        } else {
            model.trim().to_string()
        };
        if trimmed_model.is_empty() {
            return Err(AppError::validation_failed("모델을 선택해 주세요."));
        }

        let storage_backend = if let Some(key) = api_key.filter(|k| !k.trim().is_empty()) {
            self.keyring
                .save_secret(&keyring_slot_account(role, provider_type), key.trim(), trace_id)
                .await?
        } else {
            StorageBackend::CredentialManager
        };

        let map = self.repo.get_all_settings_map().await?;
        let settings = build_settings_dto(&map);
        let prev_slot = load_slot_meta(&map, &settings, role);
        let slot_meta = StoredSlotMeta {
            provider_type,
            model: trimmed_model.clone(),
            last_latency_ms: if prev_slot.provider_type == provider_type
                && prev_slot.model == trimmed_model
            {
                prev_slot.last_latency_ms
            } else {
                None
            },
        };
        self.upsert_json(slot_storage_key(role), &slot_meta).await?;

        let mut providers = parse_providers_meta(&map);
        providers.insert(
            provider_key_name(provider_type),
            StoredProviderMeta {
                model: trimmed_model.clone(),
                last_latency_ms: slot_meta.last_latency_ms,
            },
        );
        self.upsert_json("providers_config", &providers).await?;

        if role == ProviderRole::Default && set_active {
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

    /// 새 탭 열기 시 적용할 기본 URL을 반환합니다(`None`이면 `about:blank` Glance 홈).
    pub async fn resolve_new_tab_url(&self) -> Option<String> {
        let Ok(map) = self.repo.get_all_settings_map().await else {
            return None;
        };
        let settings = build_settings_dto(&map);
        match settings.new_tab_mode.as_str() {
            "naver" => Some("https://www.naver.com/".to_string()),
            "google" => Some("https://www.google.com/".to_string()),
            "custom" => normalize_custom_new_tab_url(&settings.new_tab_custom_url).ok(),
            _ => None,
        }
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
    provider.key_name().to_string()
}

fn keyring_account(provider: ProviderType) -> String {
    format!("provider:{}", provider_key_name(provider))
}

fn keyring_slot_account(role: ProviderRole, provider: ProviderType) -> String {
    let role_str = match role {
        ProviderRole::Default => "default",
        ProviderRole::Vision => "vision",
    };
    format!("slot:{role_str}:{}", provider_key_name(provider))
}

fn slot_storage_key(role: ProviderRole) -> &'static str {
    match role {
        ProviderRole::Default => "provider_slot_default",
        ProviderRole::Vision => "provider_slot_vision",
    }
}

fn load_slot_meta(
    map: &HashMap<String, String>,
    settings: &AppSettingsDto,
    role: ProviderRole,
) -> StoredSlotMeta {
    if let Some(slot) = map
        .get(slot_storage_key(role))
        .and_then(|raw| serde_json::from_str::<StoredSlotMeta>(raw).ok())
    {
        return slot;
    }
    if role == ProviderRole::Default {
        let providers = parse_providers_meta(map);
        let key_name = provider_key_name(settings.active_provider);
        let meta = providers.get(&key_name).cloned().unwrap_or_default();
        return StoredSlotMeta {
            provider_type: settings.active_provider,
            model: if meta.model.is_empty() {
                settings.active_model.clone()
            } else {
                meta.model
            },
            last_latency_ms: meta.last_latency_ms,
        };
    }
    StoredSlotMeta {
        provider_type: ProviderType::Google,
        model: ProviderType::Google.default_model().to_string(),
        last_latency_ms: None,
    }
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

fn normalize_custom_new_tab_url(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(AppError::validation_failed(
            "새 탭에서 열 URL을 입력해 주세요.",
        ));
    }
    let with_scheme = if trimmed.to_ascii_lowercase().starts_with("http://")
        || trimmed.to_ascii_lowercase().starts_with("https://")
    {
        trimmed.to_string()
    } else {
        format!("https://{trimmed}")
    };
    let parsed = url::Url::parse(&with_scheme)
        .map_err(|_| AppError::validation_failed("올바른 http:// 또는 https:// 주소를 입력해 주세요."))?;
    if !matches!(parsed.scheme(), "http" | "https") || parsed.host_str().is_none() {
        return Err(AppError::validation_failed(
            "올바른 http:// 또는 https:// 주소를 입력해 주세요.",
        ));
    }
    Ok(parsed.to_string())
}

fn build_settings_dto(map: &HashMap<String, String>) -> AppSettingsDto {
    AppSettingsDto {
        theme: parse_or_default(map, "theme", "system".to_string()),
        dock_auto_hide: parse_or_default(map, "dock_auto_hide", false),
        adblock_enabled: parse_or_default(map, "adblock_enabled", true),
        adblock_exceptions: parse_or_default(map, "adblock_exceptions", Vec::new()),
        auto_switch_vision: parse_or_default(map, "auto_switch_vision", true),
        vision_use_same_as_default: parse_or_default(map, "vision_use_same_as_default", true),
        default_search_engine: parse_or_default(map, "default_search_engine", "google".to_string()),
        new_tab_mode: parse_or_default(map, "new_tab_mode", "glance".to_string()),
        new_tab_custom_url: parse_or_default(map, "new_tab_custom_url", String::new()),
        active_provider: parse_or_default(map, "active_provider", ProviderType::Google),
        active_model: parse_or_default(map, "active_model", String::new()),
        autonomous_default: parse_or_default(map, "autonomous_default", false),
        always_on_top: parse_or_default(map, "always_on_top", false),
        quick_templates: parse_or_default(map, "quick_templates", Vec::new()),
    }
}


#[cfg(test)]
#[path = "service_tests.rs"]
mod tests;
