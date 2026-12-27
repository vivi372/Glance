use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::{Arc, Mutex, RwLock};
use uuid::Uuid;

use crate::domains::security::service::SecurityService;
use crate::shared::error::{AppError, AppResult};

pub const MAX_SKILL_PROMPT_CHARS: usize = 4_000;
pub const MAX_SKILL_TARGET_URLS: usize = 5;
const RESERVED_SLUGS: &[&str] = &["plan", "popup", "help", "reset", "clear", "settings"];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SkillDefinition {
    pub id: String,
    pub slug: String,
    pub name: String,
    pub description: String,
    pub prompt: String,
    #[serde(default)]
    pub target_urls: Vec<String>,
    #[serde(default)]
    pub use_plan_mode: bool,
    pub updated_at: i64,
    #[serde(default)]
    pub last_used_at: Option<i64>,
    #[serde(default)]
    pub use_count: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct UpsertSkillInput {
    #[serde(default)]
    pub id: Option<String>,
    pub slug: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    pub prompt: String,
    #[serde(default)]
    pub target_urls: Vec<String>,
    #[serde(default)]
    pub use_plan_mode: bool,
    #[serde(default)]
    pub overwrite_by_slug: bool,
}

pub type SkillsChangedCallback = Arc<dyn Fn() + Send + Sync>;

/// `app_data_dir/skills.json` 영속화와 스킬 유효성·보안 검증을 담당하는 SSOT 서비스입니다.
pub struct SkillService {
    storage_path: Option<PathBuf>,
    security: Arc<SecurityService>,
    skills: Mutex<Vec<SkillDefinition>>,
    on_changed: RwLock<Option<SkillsChangedCallback>>,
}

impl SkillService {
    pub fn new(storage_path: Option<PathBuf>, security: Arc<SecurityService>) -> Self {
        let initial = storage_path
            .as_ref()
            .and_then(|p| std::fs::read_to_string(p).ok())
            .and_then(|raw| serde_json::from_str::<Vec<SkillDefinition>>(&raw).ok())
            .unwrap_or_default();
        Self {
            storage_path,
            security,
            skills: Mutex::new(initial),
            on_changed: RwLock::new(None),
        }
    }

    pub fn in_memory(security: Arc<SecurityService>) -> Self {
        Self::new(None, security)
    }

    pub fn set_on_changed(&self, cb: SkillsChangedCallback) {
        if let Ok(mut guard) = self.on_changed.write() {
            *guard = Some(cb);
        }
    }

    fn notify_changed(&self) {
        if let Ok(guard) = self.on_changed.read() {
            if let Some(cb) = guard.as_ref() {
                cb();
            }
        }
    }

    fn persist_locked(&self, list: &[SkillDefinition]) -> AppResult<()> {
        let Some(ref path) = self.storage_path else {
            return Ok(());
        };
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let json = serde_json::to_string_pretty(list)
            .map_err(|_| AppError::internal_toast("스킬 데이터를 직렬화할 수 없습니다."))?;
        let tmp_path = path.with_extension("json.tmp");
        std::fs::write(&tmp_path, json)
            .map_err(|_| AppError::internal_toast("스킬 파일을 저장할 수 없습니다."))?;
        if std::fs::rename(&tmp_path, path).is_err() {
            let _ = std::fs::copy(&tmp_path, path);
            let _ = std::fs::remove_file(&tmp_path);
        }
        Ok(())
    }

    /// `@` 접두사·공백을 정규화하고 시스템 예약어(`plan` 등) 여부를 검증합니다.
    pub fn normalize_and_validate_slug(raw: &str) -> AppResult<String> {
        let stripped = raw.trim().trim_start_matches('@').trim();
        let normalized: String = stripped
            .split_whitespace()
            .collect::<Vec<_>>()
            .join("-")
            .to_ascii_lowercase();
        if normalized.is_empty() {
            return Err(AppError::ai_validation_failed(
                "스킬 호출명(@slug)을 입력해 주세요.",
            ));
        }
        if RESERVED_SLUGS.contains(&normalized.as_str()) {
            return Err(AppError::ai_validation_failed(format!(
                "'@{normalized}'는 시스템 예약어이므로 스킬 호출명으로 사용할 수 없습니다."
            )));
        }
        Ok(normalized)
    }

    pub fn list_skills(&self) -> Vec<SkillDefinition> {
        let mut list = self
            .skills
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default();
        list.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        list
    }

    pub fn get_by_slug(&self, slug: &str) -> Option<SkillDefinition> {
        let norm = slug.trim().trim_start_matches('@').trim().to_ascii_lowercase();
        if norm.is_empty() {
            return None;
        }
        self.skills
            .lock()
            .ok()
            .and_then(|g| g.iter().find(|s| s.slug.eq_ignore_ascii_case(&norm)).cloned())
    }

    pub async fn upsert_skill(&self, input: UpsertSkillInput) -> AppResult<SkillDefinition> {
        let slug = Self::normalize_and_validate_slug(&input.slug)?;
        let name = input.name.trim().to_string();
        if name.is_empty() {
            return Err(AppError::ai_validation_failed("스킬 이름을 입력해 주세요."));
        }
        let prompt = input.prompt.trim().to_string();
        if prompt.is_empty() {
            return Err(AppError::ai_validation_failed("스킬 프롬프트 본문을 입력해 주세요."));
        }
        if prompt.chars().count() > MAX_SKILL_PROMPT_CHARS {
            return Err(AppError::ai_validation_failed(format!(
                "스킬 프롬프트는 최대 {MAX_SKILL_PROMPT_CHARS}자까지 저장할 수 있습니다."
            )));
        }
        let description = input.description.trim().chars().take(160).collect::<String>();

        let mut clean_urls = Vec::new();
        for raw_u in input.target_urls {
            let trimmed = raw_u.trim().to_string();
            if trimmed.is_empty() {
                continue;
            }
            let parsed = url::Url::parse(&trimmed).map_err(|_| {
                AppError::ai_validation_failed(format!("올바르지 않은 URL 형식입니다: {trimmed}"))
            })?;
            if !matches!(parsed.scheme(), "http" | "https") {
                return Err(AppError::ai_validation_failed(
                    "연결 탭 URL은 http 또는 https만 허용됩니다.",
                ));
            }
            self.security.ensure_not_blocked_domain(&trimmed).await?;
            if !clean_urls.iter().any(|u| u == &trimmed) {
                clean_urls.push(trimmed);
            }
            if clean_urls.len() >= MAX_SKILL_TARGET_URLS {
                break;
            }
        }

        let now = chrono::Utc::now().timestamp_millis();
        let saved = {
            let mut guard = self
                .skills
                .lock()
                .map_err(|_| AppError::internal_toast("스킬 저장소에 접근할 수 없습니다."))?;

            let req_id = input.id.as_deref().map(str::trim).filter(|s| !s.is_empty());
            let dup_idx = guard.iter().position(|s| s.slug.eq_ignore_ascii_case(&slug));
            let target_idx = if let Some(id) = req_id {
                let by_id = guard.iter().position(|s| s.id == id);
                if let Some(di) = dup_idx {
                    if by_id != Some(di) {
                        return Err(AppError::ai_validation_failed(format!(
                            "이미 사용 중인 호출명(@{slug})입니다."
                        )));
                    }
                }
                by_id
            } else if let Some(di) = dup_idx {
                if input.overwrite_by_slug {
                    Some(di)
                } else {
                    return Err(AppError::ai_validation_failed(format!(
                        "이미 사용 중인 호출명(@{slug})입니다."
                    )));
                }
            } else {
                None
            };

            let skill = if let Some(idx) = target_idx {
                let existing = &mut guard[idx];
                existing.slug = slug;
                existing.name = name;
                existing.description = description;
                existing.prompt = prompt;
                existing.target_urls = clean_urls;
                existing.use_plan_mode = input.use_plan_mode;
                existing.updated_at = now;
                existing.clone()
            } else {
                let created = SkillDefinition {
                    id: req_id.map(ToString::to_string).unwrap_or_else(|| Uuid::new_v4().to_string()),
                    slug,
                    name,
                    description,
                    prompt,
                    target_urls: clean_urls,
                    use_plan_mode: input.use_plan_mode,
                    updated_at: now,
                    last_used_at: None,
                    use_count: 0,
                };
                guard.push(created.clone());
                created
            };

            self.persist_locked(&guard)?;
            skill
        };

        self.notify_changed();
        Ok(saved)
    }

    pub fn delete_skill(&self, id: &str) -> AppResult<bool> {
        let removed = {
            let mut guard = self
                .skills
                .lock()
                .map_err(|_| AppError::internal_toast("스킬 저장소에 접근할 수 없습니다."))?;
            let before = guard.len();
            guard.retain(|s| s.id != id);
            let changed = guard.len() != before;
            if changed {
                self.persist_locked(&guard)?;
            }
            changed
        };
        if removed {
            self.notify_changed();
        }
        Ok(removed)
    }

    pub fn record_usage(&self, slug: &str) {
        let norm = slug.trim().trim_start_matches('@').trim().to_ascii_lowercase();
        let now = chrono::Utc::now().timestamp_millis();
        let updated = {
            let Ok(mut guard) = self.skills.lock() else {
                return;
            };
            if let Some(s) = guard.iter_mut().find(|s| s.slug.eq_ignore_ascii_case(&norm)) {
                s.use_count = s.use_count.saturating_add(1);
                s.last_used_at = Some(now);
                let _ = self.persist_locked(&guard);
                true
            } else {
                false
            }
        };
        if updated {
            self.notify_changed();
        }
    }

    /// 최근/자주 사용한 순 최대 `limit`개 스킬의 1줄 경량 목차(`@slug | name | description`)를 생성합니다.
    pub fn format_lightweight_toc(&self, limit: usize) -> Option<String> {
        let mut list = self.skills.lock().ok().map(|g| g.clone()).unwrap_or_default();
        if list.is_empty() {
            return None;
        }
        list.sort_by(|a, b| {
            b.use_count
                .cmp(&a.use_count)
                .then_with(|| b.last_used_at.unwrap_or(0).cmp(&a.last_used_at.unwrap_or(0)))
                .then_with(|| b.updated_at.cmp(&a.updated_at))
        });
        let lines: Vec<String> = list
            .into_iter()
            .take(limit)
            .map(|s| format!("- @{} | {} | {}", s.slug, s.name, s.description))
            .collect();
        Some(format!(
            "[저장된 사용자 스킬 목차 (get_skill로 본문 조회 가능)]\n{}",
            lines.join("\n")
        ))
    }

    /// 스킬 본문과 사용자 추가 지시문을 합성합니다.
    pub fn compose_skill_prompt(skill: &SkillDefinition, extra_text: &str) -> String {
        let trimmed = extra_text.trim();
        if trimmed.is_empty() {
            format!("[스킬 지시문: @{} ({})]\n{}", skill.slug, skill.name, skill.prompt)
        } else {
            format!(
                "[스킬 지시문: @{} ({})]\n{}\n\n[사용자 추가 지시]\n{}",
                skill.slug, skill.name, skill.prompt, trimmed
            )
        }
    }
}
