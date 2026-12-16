use chrono::Utc;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use uuid::Uuid;

use crate::shared::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TabDto {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group_id: Option<String>,
    pub url: String,
    pub title: String,
    pub order_index: i64,
    pub is_active: bool,
    pub is_sleeping: bool,
    pub is_pinned: bool,
    pub is_muted: bool,
    pub last_active_at: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, sqlx::FromRow)]
struct TabRow {
    id: String,
    group_id: Option<String>,
    url: String,
    title: String,
    order_index: i64,
    is_active: i64,
    is_sleeping: i64,
    is_pinned: i64,
    is_muted: i64,
    last_active_at: String,
    created_at: String,
    updated_at: String,
}

impl From<TabRow> for TabDto {
    fn from(row: TabRow) -> Self {
        Self {
            id: row.id,
            group_id: row.group_id,
            url: row.url,
            title: row.title,
            order_index: row.order_index,
            is_active: row.is_active != 0,
            is_sleeping: row.is_sleeping != 0,
            is_pinned: row.is_pinned != 0,
            is_muted: row.is_muted != 0,
            last_active_at: row.last_active_at,
            created_at: row.created_at,
            updated_at: row.updated_at,
        }
    }
}

pub struct BrowserRepository {
    pool: SqlitePool,
}

impl BrowserRepository {
    pub fn new(pool: SqlitePool) -> Self {
        Self { pool }
    }

    pub async fn get_tab(&self, tab_id: &str) -> AppResult<Option<TabDto>> {
        let row: Option<TabRow> = sqlx::query_as(
            "SELECT id, group_id, url, title, order_index, is_active, is_sleeping,
                    is_pinned, is_muted, last_active_at, created_at, updated_at
             FROM tabs WHERE id = ?",
        )
        .bind(tab_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(|_| AppError::internal_toast("탭 정보를 조회할 수 없습니다."))?;

        Ok(row.map(TabDto::from))
    }

    pub async fn create_tab(&self, url: &str, title: &str, activate: bool) -> AppResult<TabDto> {
        let now = Utc::now().to_rfc3339();
        let id = Uuid::new_v4().to_string();

        let max_order: (Option<i64>,) = sqlx::query_as("SELECT MAX(order_index) FROM tabs")
            .fetch_one(&self.pool)
            .await
            .map_err(|_| AppError::internal_toast("탭 순서를 계산할 수 없습니다."))?;
        let next_order = max_order.0.unwrap_or(-1) + 1;

        if activate {
            sqlx::query("UPDATE tabs SET is_active = 0 WHERE is_active = 1")
                .execute(&self.pool)
                .await
                .map_err(|_| AppError::internal_toast("활성 탭 상태를 갱신할 수 없습니다."))?;
        }

        let is_active_int = if activate { 1 } else { 0 };
        sqlx::query(
            "INSERT INTO tabs (id, group_id, url, title, order_index, is_active, is_sleeping, is_pinned, is_muted, last_active_at, created_at, updated_at)
             VALUES (?, NULL, ?, ?, ?, ?, 0, 0, 0, ?, ?, ?)",
        )
        .bind(&id)
        .bind(url)
        .bind(title)
        .bind(next_order)
        .bind(is_active_int)
        .bind(&now)
        .bind(&now)
        .bind(&now)
        .execute(&self.pool)
        .await
        .map_err(|_| AppError::internal_toast("새 탭을 생성할 수 없습니다."))?;

        self.get_tab(&id)
            .await?
            .ok_or_else(|| AppError::internal_toast("생성된 탭을 찾을 수 없습니다."))
    }

    pub async fn set_active_tab(&self, tab_id: &str) -> AppResult<TabDto> {
        let now = Utc::now().to_rfc3339();
        let mut tx = self
            .pool
            .begin()
            .await
            .map_err(|_| AppError::internal_toast("탭 전환을 시작할 수 없습니다."))?;

        sqlx::query("UPDATE tabs SET is_active = 0 WHERE is_active = 1")
            .execute(&mut *tx)
            .await
            .map_err(|_| AppError::internal_toast("이전 활성 탭을 비활성화할 수 없습니다."))?;

        let updated = sqlx::query(
            "UPDATE tabs SET is_active = 1, is_sleeping = 0, last_active_at = ?, updated_at = ? WHERE id = ?",
        )
        .bind(&now)
        .bind(&now)
        .bind(tab_id)
        .execute(&mut *tx)
        .await
        .map_err(|_| AppError::internal_toast("대상 탭을 활성화할 수 없습니다."))?;

        if updated.rows_affected() == 0 {
            return Err(AppError::browser_validation_failed(
                "요청한 탭을 찾을 수 없습니다.",
            ));
        }

        tx.commit()
            .await
            .map_err(|_| AppError::internal_toast("탭 전환을 완료할 수 없습니다."))?;

        self.get_tab(tab_id)
            .await?
            .ok_or_else(|| AppError::browser_validation_failed("요청한 탭을 찾을 수 없습니다."))
    }

    pub async fn update_tab_url(&self, tab_id: &str, url: &str) -> AppResult<()> {
        let now = Utc::now().to_rfc3339();
        let res = sqlx::query("UPDATE tabs SET url = ?, updated_at = ? WHERE id = ?")
            .bind(url)
            .bind(&now)
            .bind(tab_id)
            .execute(&self.pool)
            .await
            .map_err(|_| AppError::internal_toast("탭 주소를 갱신할 수 없습니다."))?;

        if res.rows_affected() == 0 {
            return Err(AppError::browser_validation_failed(
                "요청한 탭을 찾을 수 없습니다.",
            ));
        }
        Ok(())
    }

    pub async fn get_default_search_engine(&self) -> AppResult<String> {
        let row: Option<(String,)> =
            sqlx::query_as("SELECT value_json FROM app_settings WHERE key = 'default_search_engine'")
                .fetch_optional(&self.pool)
                .await
                .map_err(|_| AppError::internal_toast("기본 검색엔진 설정을 읽을 수 없습니다."))?;

        Ok(row
            .and_then(|(raw,)| serde_json::from_str::<String>(&raw).ok())
            .unwrap_or_else(|| "google".to_string()))
    }

    pub async fn get_adblock_config(&self) -> AppResult<(bool, Vec<String>)> {
        let enabled_row: Option<(String,)> =
            sqlx::query_as("SELECT value_json FROM app_settings WHERE key = 'adblock_enabled'")
                .fetch_optional(&self.pool)
                .await
                .map_err(|_| AppError::internal_toast("광고 차단 설정을 읽을 수 없습니다."))?;

        let exceptions_row: Option<(String,)> =
            sqlx::query_as("SELECT value_json FROM app_settings WHERE key = 'adblock_exceptions'")
                .fetch_optional(&self.pool)
                .await
                .map_err(|_| AppError::internal_toast("광고 차단 예외 설정을 읽을 수 없습니다."))?;

        let enabled = enabled_row
            .and_then(|(raw,)| serde_json::from_str::<bool>(&raw).ok())
            .unwrap_or(true);
        let exceptions = exceptions_row
            .and_then(|(raw,)| serde_json::from_str::<Vec<String>>(&raw).ok())
            .unwrap_or_default();

        Ok((enabled, exceptions))
    }
}
