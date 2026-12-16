use chrono::Utc;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use std::collections::HashMap;
use uuid::Uuid;

use crate::clients::llm::ProviderType;
use crate::shared::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ChatSessionDto {
    pub id: String,
    pub title: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ChatMessageDto {
    pub id: String,
    pub session_id: String,
    pub role: String,
    pub content: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub attachments_json: Option<String>,
    pub is_aborted: bool,
    pub created_at: String,
}

#[derive(Debug, Clone)]
pub struct TabMeta {
    pub id: String,
    pub url: String,
    pub title: String,
    pub is_sleeping: bool,
}

#[derive(Debug, Clone)]
pub struct RuntimeLlmSettings {
    pub active_provider: ProviderType,
    pub active_model: String,
    pub auto_switch_vision: bool,
    pub autonomous_default: bool,
    pub providers_base_urls: HashMap<String, Option<String>>,
    pub providers_models: HashMap<String, String>,
}

#[derive(Debug, sqlx::FromRow)]
struct ChatSessionRow {
    id: String,
    title: String,
    created_at: String,
    updated_at: String,
}

impl From<ChatSessionRow> for ChatSessionDto {
    fn from(r: ChatSessionRow) -> Self {
        Self {
            id: r.id,
            title: r.title,
            created_at: r.created_at,
            updated_at: r.updated_at,
        }
    }
}

#[derive(Debug, sqlx::FromRow)]
struct ChatMessageRow {
    id: String,
    session_id: String,
    role: String,
    content: String,
    attachments_json: Option<String>,
    is_aborted: i64,
    created_at: String,
}

impl From<ChatMessageRow> for ChatMessageDto {
    fn from(r: ChatMessageRow) -> Self {
        Self {
            id: r.id,
            session_id: r.session_id,
            role: r.role,
            content: r.content,
            attachments_json: r.attachments_json,
            is_aborted: r.is_aborted != 0,
            created_at: r.created_at,
        }
    }
}

pub struct AiAgentRepository {
    pool: SqlitePool,
}

impl AiAgentRepository {
    pub fn new(pool: SqlitePool) -> Self {
        Self { pool }
    }

    pub async fn get_or_create_active_session(&self) -> AppResult<ChatSessionDto> {
        let existing: Option<ChatSessionRow> = sqlx::query_as(
            "SELECT id, title, created_at, updated_at FROM chat_sessions ORDER BY updated_at DESC LIMIT 1",
        )
        .fetch_optional(&self.pool)
        .await
        .map_err(|_| AppError::internal_toast("대화 세션을 조회할 수 없습니다."))?;

        if let Some(row) = existing {
            return Ok(ChatSessionDto::from(row));
        }
        self.create_session("새 대화").await
    }

    pub async fn create_session(&self, title: &str) -> AppResult<ChatSessionDto> {
        let now = Utc::now().to_rfc3339();
        let id = Uuid::new_v4().to_string();
        sqlx::query(
            "INSERT INTO chat_sessions (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(title)
        .bind(&now)
        .bind(&now)
        .execute(&self.pool)
        .await
        .map_err(|_| AppError::internal_toast("새 대화 세션을 생성할 수 없습니다."))?;

        Ok(ChatSessionDto {
            id,
            title: title.to_string(),
            created_at: now.clone(),
            updated_at: now,
        })
    }

    pub async fn append_message(
        &self,
        session_id: &str,
        role: &str,
        content: &str,
        attachments_json: Option<&str>,
        is_aborted: bool,
    ) -> AppResult<ChatMessageDto> {
        let now = Utc::now().to_rfc3339();
        let id = Uuid::new_v4().to_string();
        sqlx::query(
            "INSERT INTO chat_messages (id, session_id, role, content, attachments_json, is_aborted, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(session_id)
        .bind(role)
        .bind(content)
        .bind(attachments_json)
        .bind(if is_aborted { 1 } else { 0 })
        .bind(&now)
        .execute(&self.pool)
        .await
        .map_err(|_| AppError::internal_toast("메시지를 저장할 수 없습니다."))?;

        let _ = sqlx::query("UPDATE chat_sessions SET updated_at = ? WHERE id = ?")
            .bind(&now)
            .bind(session_id)
            .execute(&self.pool)
            .await;

        Ok(ChatMessageDto {
            id,
            session_id: session_id.to_string(),
            role: role.to_string(),
            content: content.to_string(),
            attachments_json: attachments_json.map(ToString::to_string),
            is_aborted,
            created_at: now,
        })
    }

    pub async fn update_message_result(
        &self,
        message_id: &str,
        content: &str,
        is_aborted: bool,
    ) -> AppResult<()> {
        sqlx::query("UPDATE chat_messages SET content = ?, is_aborted = ? WHERE id = ?")
            .bind(content)
            .bind(if is_aborted { 1 } else { 0 })
            .bind(message_id)
            .execute(&self.pool)
            .await
            .map_err(|_| AppError::internal_toast("응답 내용을 저장할 수 없습니다."))?;
        Ok(())
    }

    pub async fn list_messages(&self, session_id: &str) -> AppResult<Vec<ChatMessageDto>> {
        let rows: Vec<ChatMessageRow> = sqlx::query_as(
            "SELECT id, session_id, role, content, attachments_json, is_aborted, created_at
             FROM chat_messages WHERE session_id = ? ORDER BY created_at ASC",
        )
        .bind(session_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|_| AppError::internal_toast("대화 내역을 불러올 수 없습니다."))?;
        Ok(rows.into_iter().map(ChatMessageDto::from).collect())
    }

    pub async fn get_tab_meta(&self, tab_id: &str) -> AppResult<Option<TabMeta>> {
        let row: Option<(String, String, String, i64)> =
            sqlx::query_as("SELECT id, url, title, is_sleeping FROM tabs WHERE id = ?")
                .bind(tab_id)
                .fetch_optional(&self.pool)
                .await
                .map_err(|_| AppError::internal_toast("탭 정보를 조회할 수 없습니다."))?;
        Ok(row.map(|(id, url, title, sleeping)| TabMeta {
            id,
            url,
            title,
            is_sleeping: sleeping != 0,
        }))
    }

    pub async fn set_autonomous_mode(&self, enabled: bool) -> AppResult<bool> {
        let now = Utc::now().to_rfc3339();
        let val = if enabled { "true" } else { "false" };
        sqlx::query(
            "INSERT INTO app_settings (key, value_json, updated_at) VALUES ('autonomous_default', ?, ?)
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at",
        )
        .bind(val)
        .bind(&now)
        .execute(&self.pool)
        .await
        .map_err(|_| AppError::internal_toast("자율 실행 설정을 저장할 수 없습니다."))?;
        Ok(enabled)
    }

    pub async fn load_runtime_llm_settings(&self) -> AppResult<RuntimeLlmSettings> {
        let rows: Vec<(String, String)> = sqlx::query_as(
            "SELECT key, value_json FROM app_settings WHERE key IN ('active_provider', 'active_model', 'auto_switch_vision', 'autonomous_default', 'providers_config')",
        )
        .fetch_all(&self.pool)
        .await
        .map_err(|_| AppError::internal_toast("AI 설정을 불러올 수 없습니다."))?;

        let map: HashMap<String, String> = rows.into_iter().collect();
        let active_provider = map
            .get("active_provider")
            .and_then(|v| serde_json::from_str::<ProviderType>(v).ok())
            .unwrap_or(ProviderType::OpenaiCompat);
        let active_model = map
            .get("active_model")
            .and_then(|v| serde_json::from_str::<String>(v).ok())
            .unwrap_or_default();
        let auto_switch_vision = map
            .get("auto_switch_vision")
            .and_then(|v| serde_json::from_str::<bool>(v).ok())
            .unwrap_or(true);
        let autonomous_default = map
            .get("autonomous_default")
            .and_then(|v| serde_json::from_str::<bool>(v).ok())
            .unwrap_or(false);

        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct Meta {
            base_url: Option<String>,
            model: String,
        }

        let meta_map: HashMap<String, Meta> = map
            .get("providers_config")
            .and_then(|v| serde_json::from_str(v).ok())
            .unwrap_or_default();

        let mut providers_base_urls = HashMap::new();
        let mut providers_models = HashMap::new();
        for (k, v) in meta_map {
            providers_base_urls.insert(k.clone(), v.base_url);
            providers_models.insert(k, v.model);
        }

        Ok(RuntimeLlmSettings {
            active_provider,
            active_model,
            auto_switch_vision,
            autonomous_default,
            providers_base_urls,
            providers_models,
        })
    }
}
