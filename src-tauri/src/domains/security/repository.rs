use chrono::Utc;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use uuid::Uuid;

use crate::shared::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BlockedDomainDto {
    pub id: String,
    pub domain_pattern: String,
    pub is_enabled: bool,
    pub created_at: String,
}

#[derive(Debug, sqlx::FromRow)]
struct BlockedDomainRow {
    id: String,
    domain_pattern: String,
    is_enabled: i64,
    created_at: String,
}

impl From<BlockedDomainRow> for BlockedDomainDto {
    fn from(row: BlockedDomainRow) -> Self {
        Self {
            id: row.id,
            domain_pattern: row.domain_pattern,
            is_enabled: row.is_enabled != 0,
            created_at: row.created_at,
        }
    }
}

pub struct SecurityRepository {
    pool: SqlitePool,
}

impl SecurityRepository {
    pub fn new(pool: SqlitePool) -> Self {
        Self { pool }
    }

    pub async fn list_blocked_domains(&self) -> AppResult<Vec<BlockedDomainDto>> {
        let rows: Vec<BlockedDomainRow> = sqlx::query_as(
            "SELECT id, domain_pattern, is_enabled, created_at FROM blocked_domains ORDER BY created_at DESC",
        )
        .fetch_all(&self.pool)
        .await
        .map_err(|_| AppError::internal_toast("차단 도메인 목록을 불러올 수 없습니다."))?;

        Ok(rows.into_iter().map(BlockedDomainDto::from).collect())
    }

    pub async fn upsert_blocked_domain(
        &self,
        domain_pattern: &str,
        is_enabled: bool,
    ) -> AppResult<BlockedDomainDto> {
        let now = Utc::now().to_rfc3339();
        let new_id = Uuid::new_v4().to_string();
        let enabled_int: i64 = if is_enabled { 1 } else { 0 };

        sqlx::query(
            "INSERT INTO blocked_domains (id, domain_pattern, is_enabled, created_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(domain_pattern) DO UPDATE SET is_enabled = excluded.is_enabled",
        )
        .bind(&new_id)
        .bind(domain_pattern)
        .bind(enabled_int)
        .bind(&now)
        .execute(&self.pool)
        .await
        .map_err(|_| AppError::internal_toast("차단 도메인을 저장할 수 없습니다."))?;

        let row: BlockedDomainRow = sqlx::query_as(
            "SELECT id, domain_pattern, is_enabled, created_at FROM blocked_domains WHERE domain_pattern = ?",
        )
        .bind(domain_pattern)
        .fetch_one(&self.pool)
        .await
        .map_err(|_| AppError::internal_toast("저장된 차단 도메인을 조회할 수 없습니다."))?;

        Ok(BlockedDomainDto::from(row))
    }

    pub async fn delete_blocked_domain(&self, id: &str) -> AppResult<bool> {
        let res = sqlx::query("DELETE FROM blocked_domains WHERE id = ?")
            .bind(id)
            .execute(&self.pool)
            .await
            .map_err(|_| AppError::internal_toast("차단 도메인을 삭제할 수 없습니다."))?;

        Ok(res.rows_affected() > 0)
    }
}
