use chrono::Utc;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use std::collections::HashMap;
use uuid::Uuid;

use crate::shared::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SitePermissionDto {
    pub id: String,
    pub domain: String,
    pub permission_type: String,
    pub decision: String,
    pub updated_at: String,
}

#[derive(Debug, sqlx::FromRow)]
struct AppSettingRow {
    key: String,
    value_json: String,
}

#[derive(Debug, sqlx::FromRow)]
struct SitePermissionRow {
    id: String,
    domain: String,
    permission_type: String,
    decision: String,
    updated_at: String,
}

impl From<SitePermissionRow> for SitePermissionDto {
    fn from(row: SitePermissionRow) -> Self {
        Self {
            id: row.id,
            domain: row.domain,
            permission_type: row.permission_type,
            decision: row.decision,
            updated_at: row.updated_at,
        }
    }
}

pub struct SettingsRepository {
    pool: SqlitePool,
}

impl SettingsRepository {
    pub fn new(pool: SqlitePool) -> Self {
        Self { pool }
    }

    pub async fn get_all_settings_map(&self) -> AppResult<HashMap<String, String>> {
        let rows: Vec<AppSettingRow> =
            sqlx::query_as("SELECT key, value_json FROM app_settings")
                .fetch_all(&self.pool)
                .await
                .map_err(|_| AppError::internal_toast("설정을 불러올 수 없습니다."))?;

        Ok(rows
            .into_iter()
            .map(|r| (r.key, r.value_json))
            .collect())
    }

    pub async fn upsert_setting(&self, key: &str, value_json: &str) -> AppResult<()> {
        let now = Utc::now().to_rfc3339();
        sqlx::query(
            "INSERT INTO app_settings (key, value_json, updated_at)
             VALUES (?, ?, ?)
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at",
        )
        .bind(key)
        .bind(value_json)
        .bind(&now)
        .execute(&self.pool)
        .await
        .map_err(|_| AppError::internal_toast("설정을 저장할 수 없습니다."))?;

        Ok(())
    }

    pub async fn list_site_permissions(
        &self,
        domain_filter: Option<&str>,
    ) -> AppResult<Vec<SitePermissionDto>> {
        let rows: Vec<SitePermissionRow> = if let Some(domain) = domain_filter.filter(|d| !d.trim().is_empty()) {
            sqlx::query_as(
                "SELECT id, domain, permission_type, decision, updated_at
                 FROM site_permissions WHERE domain = ? ORDER BY updated_at DESC",
            )
            .bind(domain.trim().to_ascii_lowercase())
            .fetch_all(&self.pool)
            .await
            .map_err(|_| AppError::internal_toast("권한 예외 목록을 불러올 수 없습니다."))?
        } else {
            sqlx::query_as(
                "SELECT id, domain, permission_type, decision, updated_at
                 FROM site_permissions ORDER BY updated_at DESC",
            )
            .fetch_all(&self.pool)
            .await
            .map_err(|_| AppError::internal_toast("권한 예외 목록을 불러올 수 없습니다."))?
        };

        Ok(rows.into_iter().map(SitePermissionDto::from).collect())
    }

    pub async fn upsert_site_permission(
        &self,
        domain: &str,
        permission_type: &str,
        decision: &str,
    ) -> AppResult<SitePermissionDto> {
        let now = Utc::now().to_rfc3339();
        let new_id = Uuid::new_v4().to_string();

        sqlx::query(
            "INSERT INTO site_permissions (id, domain, permission_type, decision, updated_at)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(domain, permission_type)
             DO UPDATE SET decision = excluded.decision, updated_at = excluded.updated_at",
        )
        .bind(&new_id)
        .bind(domain)
        .bind(permission_type)
        .bind(decision)
        .bind(&now)
        .execute(&self.pool)
        .await
        .map_err(|_| AppError::internal_toast("사이트 권한 예외를 저장할 수 없습니다."))?;

        let row: SitePermissionRow = sqlx::query_as(
            "SELECT id, domain, permission_type, decision, updated_at
             FROM site_permissions WHERE domain = ? AND permission_type = ?",
        )
        .bind(domain)
        .bind(permission_type)
        .fetch_one(&self.pool)
        .await
        .map_err(|_| AppError::internal_toast("저장된 권한 예외를 조회할 수 없습니다."))?;

        Ok(SitePermissionDto::from(row))
    }
}
