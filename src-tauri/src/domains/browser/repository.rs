use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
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

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TabGroupDto {
    pub id: String,
    pub name: String,
    pub color: String,
    pub is_collapsed: bool,
    pub order_index: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BookmarkDto {
    pub id: String,
    pub url: String,
    pub title: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HistoryDto {
    pub id: String,
    pub url: String,
    pub title: String,
    pub visit_count: i64,
    pub last_visited_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DownloadDto {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tab_id: Option<String>,
    pub url: String,
    pub file_name: String,
    pub save_path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total_bytes: Option<i64>,
    pub received_bytes: i64,
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_message: Option<String>,
    pub started_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub completed_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SiteBoostDto {
    pub id: String,
    pub domain_pattern: String,
    pub custom_css: String,
    pub custom_js: String,
    pub is_enabled: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AutocompleteItemDto {
    pub kind: String,
    pub url: String,
    pub title: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CursorPage<T> {
    pub items: Vec<T>,
    pub has_more: bool,
    pub next_cursor: Option<String>,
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

#[derive(Debug, sqlx::FromRow)]
struct TabGroupRow {
    id: String,
    name: String,
    color: String,
    is_collapsed: i64,
    order_index: i64,
    created_at: String,
    updated_at: String,
}

impl From<TabGroupRow> for TabGroupDto {
    fn from(row: TabGroupRow) -> Self {
        Self {
            id: row.id,
            name: row.name,
            color: row.color,
            is_collapsed: row.is_collapsed != 0,
            order_index: row.order_index,
            created_at: row.created_at,
            updated_at: row.updated_at,
        }
    }
}

#[derive(Debug, sqlx::FromRow)]
struct BookmarkRow {
    id: String,
    url: String,
    title: String,
    created_at: String,
}

impl From<BookmarkRow> for BookmarkDto {
    fn from(row: BookmarkRow) -> Self {
        Self {
            id: row.id,
            url: row.url,
            title: row.title,
            created_at: row.created_at,
        }
    }
}

#[derive(Debug, sqlx::FromRow)]
struct HistoryRow {
    id: String,
    url: String,
    title: String,
    visit_count: i64,
    last_visited_at: String,
}

impl From<HistoryRow> for HistoryDto {
    fn from(row: HistoryRow) -> Self {
        Self {
            id: row.id,
            url: row.url,
            title: row.title,
            visit_count: row.visit_count,
            last_visited_at: row.last_visited_at,
        }
    }
}

#[derive(Debug, sqlx::FromRow)]
struct DownloadRow {
    id: String,
    tab_id: Option<String>,
    url: String,
    file_name: String,
    save_path: String,
    total_bytes: Option<i64>,
    received_bytes: i64,
    status: String,
    error_message: Option<String>,
    started_at: String,
    completed_at: Option<String>,
}

impl From<DownloadRow> for DownloadDto {
    fn from(row: DownloadRow) -> Self {
        Self {
            id: row.id,
            tab_id: row.tab_id,
            url: row.url,
            file_name: row.file_name,
            save_path: row.save_path,
            total_bytes: row.total_bytes,
            received_bytes: row.received_bytes,
            status: row.status,
            error_message: row.error_message,
            started_at: row.started_at,
            completed_at: row.completed_at,
        }
    }
}

#[derive(Debug, sqlx::FromRow)]
struct SiteBoostRow {
    id: String,
    domain_pattern: String,
    custom_css: String,
    custom_js: String,
    is_enabled: i64,
    created_at: String,
    updated_at: String,
}

impl From<SiteBoostRow> for SiteBoostDto {
    fn from(row: SiteBoostRow) -> Self {
        Self {
            id: row.id,
            domain_pattern: row.domain_pattern,
            custom_css: row.custom_css,
            custom_js: row.custom_js,
            is_enabled: row.is_enabled != 0,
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

    pub async fn restore_session_on_startup(&self) -> AppResult<()> {
        sqlx::query("UPDATE tabs SET is_sleeping = CASE WHEN is_active = 1 THEN 0 ELSE 1 END")
            .execute(&self.pool)
            .await
            .map_err(|_| AppError::internal_toast("이전 탭 세션을 복원할 수 없습니다."))?;
        Ok(())
    }

    pub async fn list_tabs(&self) -> AppResult<Vec<TabDto>> {
        let rows: Vec<TabRow> = sqlx::query_as(
            "SELECT id, group_id, url, title, order_index, is_active, is_sleeping,
                    is_pinned, is_muted, last_active_at, created_at, updated_at
             FROM tabs ORDER BY is_pinned DESC, order_index ASC",
        )
        .fetch_all(&self.pool)
        .await
        .map_err(|_| AppError::internal_toast("탭 목록을 불러올 수 없습니다."))?;
        Ok(rows.into_iter().map(TabDto::from).collect())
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
        self.create_tab_with_meta(url, title, None, false, false, activate)
            .await
    }

    pub async fn create_tab_with_meta(
        &self,
        url: &str,
        title: &str,
        group_id: Option<&str>,
        is_pinned: bool,
        is_muted: bool,
        activate: bool,
    ) -> AppResult<TabDto> {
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

        let valid_group_id = if let Some(gid) = group_id {
            let exists: Option<(String,)> =
                sqlx::query_as("SELECT id FROM tab_groups WHERE id = ?")
                    .bind(gid)
                    .fetch_optional(&self.pool)
                    .await
                    .map_err(|_| AppError::internal_toast("탭 그룹을 확인할 수 없습니다."))?;
            exists.map(|(g,)| g)
        } else {
            None
        };

        sqlx::query(
            "INSERT INTO tabs (id, group_id, url, title, order_index, is_active, is_sleeping, is_pinned, is_muted, last_active_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(valid_group_id)
        .bind(url)
        .bind(title)
        .bind(next_order)
        .bind(if activate { 1 } else { 0 })
        .bind(if is_pinned { 1 } else { 0 })
        .bind(if is_muted { 1 } else { 0 })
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

    pub async fn delete_tab_and_pick_next(&self, tab_id: &str) -> AppResult<(TabDto, Option<String>)> {
        let target = self
            .get_tab(tab_id)
            .await?
            .ok_or_else(|| AppError::browser_validation_failed("요청한 탭을 찾을 수 없습니다."))?;

        sqlx::query("DELETE FROM tabs WHERE id = ?")
            .bind(tab_id)
            .execute(&self.pool)
            .await
            .map_err(|_| AppError::internal_toast("탭을 닫을 수 없습니다."))?;

        let next_id = if target.is_active {
            let next_row: Option<(String,)> = sqlx::query_as(
                "SELECT id FROM tabs ORDER BY last_active_at DESC, order_index ASC LIMIT 1",
            )
            .fetch_optional(&self.pool)
            .await
            .map_err(|_| AppError::internal_toast("다음 활성 탭을 찾을 수 없습니다."))?;
            let picked = next_row.map(|(id,)| id);
            if let Some(ref nid) = picked {
                let _ = self.set_active_tab(nid).await;
            }
            picked
        } else {
            let active_row: Option<(String,)> =
                sqlx::query_as("SELECT id FROM tabs WHERE is_active = 1 LIMIT 1")
                    .fetch_optional(&self.pool)
                    .await
                    .map_err(|_| AppError::internal_toast("활성 탭을 조회할 수 없습니다."))?;
            if let Some((aid,)) = active_row {
                Some(aid)
            } else {
                let fallback: Option<(String,)> = sqlx::query_as(
                    "SELECT id FROM tabs ORDER BY last_active_at DESC, order_index ASC LIMIT 1",
                )
                .fetch_optional(&self.pool)
                .await
                .map_err(|_| AppError::internal_toast("다음 활성 탭을 찾을 수 없습니다."))?;
                fallback.map(|(id,)| id)
            }
        };

        Ok((target, next_id))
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

    pub async fn set_tab_sleeping(&self, tab_id: &str, sleeping: bool) -> AppResult<()> {
        let now = Utc::now().to_rfc3339();
        sqlx::query("UPDATE tabs SET is_sleeping = ?, updated_at = ? WHERE id = ?")
            .bind(if sleeping { 1 } else { 0 })
            .bind(&now)
            .bind(tab_id)
            .execute(&self.pool)
            .await
            .map_err(|_| AppError::internal_toast("탭 절전 상태를 변경할 수 없습니다."))?;
        Ok(())
    }

    pub async fn toggle_pin_tab(&self, tab_id: &str) -> AppResult<TabDto> {
        let now = Utc::now().to_rfc3339();
        let res = sqlx::query(
            "UPDATE tabs SET is_pinned = CASE WHEN is_pinned = 1 THEN 0 ELSE 1 END, updated_at = ? WHERE id = ?",
        )
        .bind(&now)
        .bind(tab_id)
        .execute(&self.pool)
        .await
        .map_err(|_| AppError::internal_toast("탭 고정 상태를 변경할 수 없습니다."))?;

        if res.rows_affected() == 0 {
            return Err(AppError::browser_validation_failed("요청한 탭을 찾을 수 없습니다."));
        }
        self.get_tab(tab_id)
            .await?
            .ok_or_else(|| AppError::browser_validation_failed("요청한 탭을 찾을 수 없습니다."))
    }

    pub async fn toggle_mute_tab(&self, tab_id: &str) -> AppResult<TabDto> {
        let now = Utc::now().to_rfc3339();
        let res = sqlx::query(
            "UPDATE tabs SET is_muted = CASE WHEN is_muted = 1 THEN 0 ELSE 1 END, updated_at = ? WHERE id = ?",
        )
        .bind(&now)
        .bind(tab_id)
        .execute(&self.pool)
        .await
        .map_err(|_| AppError::internal_toast("탭 음소거 상태를 변경할 수 없습니다."))?;

        if res.rows_affected() == 0 {
            return Err(AppError::browser_validation_failed("요청한 탭을 찾을 수 없습니다."));
        }
        self.get_tab(tab_id)
            .await?
            .ok_or_else(|| AppError::browser_validation_failed("요청한 탭을 찾을 수 없습니다."))
    }

    pub async fn list_tab_groups(&self) -> AppResult<Vec<TabGroupDto>> {
        let rows: Vec<TabGroupRow> = sqlx::query_as(
            "SELECT id, name, color, is_collapsed, order_index, created_at, updated_at
             FROM tab_groups ORDER BY order_index ASC",
        )
        .fetch_all(&self.pool)
        .await
        .map_err(|_| AppError::internal_toast("탭 그룹 목록을 불러올 수 없습니다."))?;
        Ok(rows.into_iter().map(TabGroupDto::from).collect())
    }

    pub async fn upsert_tab_group(
        &self,
        id: Option<&str>,
        name: &str,
        color: &str,
        is_collapsed: Option<bool>,
    ) -> AppResult<TabGroupDto> {
        let now = Utc::now().to_rfc3339();
        let collapsed_int = if is_collapsed.unwrap_or(false) { 1 } else { 0 };

        let target_id = if let Some(existing_id) = id.filter(|s| !s.trim().is_empty()) {
            let res = sqlx::query(
                "UPDATE tab_groups SET name = ?, color = ?, is_collapsed = COALESCE(?, is_collapsed), updated_at = ? WHERE id = ?",
            )
            .bind(name)
            .bind(color)
            .bind(is_collapsed.map(|b| if b { 1_i64 } else { 0_i64 }))
            .bind(&now)
            .bind(existing_id)
            .execute(&self.pool)
            .await
            .map_err(|_| AppError::internal_toast("탭 그룹을 수정할 수 없습니다."))?;
            if res.rows_affected() == 0 {
                return Err(AppError::browser_validation_failed(
                    "수정할 탭 그룹을 찾을 수 없습니다.",
                ));
            }
            existing_id.to_string()
        } else {
            let new_id = Uuid::new_v4().to_string();
            let max_order: (Option<i64>,) =
                sqlx::query_as("SELECT MAX(order_index) FROM tab_groups")
                    .fetch_one(&self.pool)
                    .await
                    .map_err(|_| AppError::internal_toast("그룹 순서를 계산할 수 없습니다."))?;
            let next_order = max_order.0.unwrap_or(-1) + 1;

            sqlx::query(
                "INSERT INTO tab_groups (id, name, color, is_collapsed, order_index, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(&new_id)
            .bind(name)
            .bind(color)
            .bind(collapsed_int)
            .bind(next_order)
            .bind(&now)
            .bind(&now)
            .execute(&self.pool)
            .await
            .map_err(|_| AppError::internal_toast("탭 그룹을 생성할 수 없습니다."))?;
            new_id
        };

        let row: TabGroupRow = sqlx::query_as(
            "SELECT id, name, color, is_collapsed, order_index, created_at, updated_at FROM tab_groups WHERE id = ?",
        )
        .bind(&target_id)
        .fetch_one(&self.pool)
        .await
        .map_err(|_| AppError::internal_toast("탭 그룹 정보를 조회할 수 없습니다."))?;
        Ok(TabGroupDto::from(row))
    }

    pub async fn delete_tab_group(&self, group_id: &str) -> AppResult<bool> {
        let res = sqlx::query("DELETE FROM tab_groups WHERE id = ?")
            .bind(group_id)
            .execute(&self.pool)
            .await
            .map_err(|_| AppError::internal_toast("탭 그룹을 삭제할 수 없습니다."))?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn assign_tab_group(&self, tab_id: &str, group_id: Option<&str>) -> AppResult<TabDto> {
        if let Some(gid) = group_id {
            let exists: Option<(String,)> =
                sqlx::query_as("SELECT id FROM tab_groups WHERE id = ?")
                    .bind(gid)
                    .fetch_optional(&self.pool)
                    .await
                    .map_err(|_| AppError::internal_toast("탭 그룹을 확인할 수 없습니다."))?;
            if exists.is_none() {
                return Err(AppError::browser_validation_failed(
                    "대상 탭 그룹을 찾을 수 없습니다.",
                ));
            }
        }

        let now = Utc::now().to_rfc3339();
        let res = sqlx::query("UPDATE tabs SET group_id = ?, updated_at = ? WHERE id = ?")
            .bind(group_id)
            .bind(&now)
            .bind(tab_id)
            .execute(&self.pool)
            .await
            .map_err(|_| AppError::internal_toast("탭 그룹을 변경할 수 없습니다."))?;
        if res.rows_affected() == 0 {
            return Err(AppError::browser_validation_failed("요청한 탭을 찾을 수 없습니다."));
        }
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

    pub async fn search_local_autocomplete(
        &self,
        query: &str,
        limit: usize,
    ) -> AppResult<Vec<AutocompleteItemDto>> {
        let like = format!("%{}%", query.trim());
        let cap = i64::try_from(limit).unwrap_or(10);

        let mut items = Vec::new();

        let tabs: Vec<(String, String)> = sqlx::query_as(
            "SELECT url, title FROM tabs WHERE url LIKE ? OR title LIKE ? ORDER BY last_active_at DESC LIMIT ?",
        )
        .bind(&like)
        .bind(&like)
        .bind(cap)
        .fetch_all(&self.pool)
        .await
        .map_err(|_| AppError::internal_toast("열린 탭 자동완성을 조회할 수 없습니다."))?;
        for (url, title) in tabs {
            items.push(AutocompleteItemDto {
                kind: "tab".to_string(),
                url,
                title,
            });
        }

        let bookmarks: Vec<(String, String)> = sqlx::query_as(
            "SELECT url, title FROM bookmarks WHERE url LIKE ? OR title LIKE ? ORDER BY created_at DESC LIMIT ?",
        )
        .bind(&like)
        .bind(&like)
        .bind(cap)
        .fetch_all(&self.pool)
        .await
        .map_err(|_| AppError::internal_toast("북마크 자동완성을 조회할 수 없습니다."))?;
        for (url, title) in bookmarks {
            items.push(AutocompleteItemDto {
                kind: "bookmark".to_string(),
                url,
                title,
            });
        }

        let history: Vec<(String, String)> = sqlx::query_as(
            "SELECT url, title FROM browsing_history WHERE url LIKE ? OR title LIKE ? ORDER BY last_visited_at DESC LIMIT ?",
        )
        .bind(&like)
        .bind(&like)
        .bind(cap)
        .fetch_all(&self.pool)
        .await
        .map_err(|_| AppError::internal_toast("방문 기록 자동완성을 조회할 수 없습니다."))?;
        for (url, title) in history {
            items.push(AutocompleteItemDto {
                kind: "history".to_string(),
                url,
                title,
            });
        }

        Ok(items)
    }

    pub async fn list_boosts(&self) -> AppResult<Vec<SiteBoostDto>> {
        let rows: Vec<SiteBoostRow> = sqlx::query_as(
            "SELECT id, domain_pattern, custom_css, custom_js, is_enabled, created_at, updated_at
             FROM site_boosts ORDER BY updated_at DESC",
        )
        .fetch_all(&self.pool)
        .await
        .map_err(|_| AppError::internal_toast("사이트 스타일 목록을 불러올 수 없습니다."))?;
        Ok(rows.into_iter().map(SiteBoostDto::from).collect())
    }

    pub async fn upsert_boost(
        &self,
        domain_pattern: &str,
        custom_css: &str,
        custom_js: &str,
        is_enabled: bool,
    ) -> AppResult<SiteBoostDto> {
        let now = Utc::now().to_rfc3339();
        let new_id = Uuid::new_v4().to_string();
        sqlx::query(
            "INSERT INTO site_boosts (id, domain_pattern, custom_css, custom_js, is_enabled, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(domain_pattern) DO UPDATE SET
               custom_css = excluded.custom_css,
               custom_js = excluded.custom_js,
               is_enabled = excluded.is_enabled,
               updated_at = excluded.updated_at",
        )
        .bind(&new_id)
        .bind(domain_pattern)
        .bind(custom_css)
        .bind(custom_js)
        .bind(if is_enabled { 1 } else { 0 })
        .bind(&now)
        .bind(&now)
        .execute(&self.pool)
        .await
        .map_err(|_| AppError::internal_toast("사이트 스타일을 저장할 수 없습니다."))?;

        let row: SiteBoostRow = sqlx::query_as(
            "SELECT id, domain_pattern, custom_css, custom_js, is_enabled, created_at, updated_at
             FROM site_boosts WHERE domain_pattern = ?",
        )
        .bind(domain_pattern)
        .fetch_one(&self.pool)
        .await
        .map_err(|_| AppError::internal_toast("저장된 사이트 스타일을 조회할 수 없습니다."))?;
        Ok(SiteBoostDto::from(row))
    }

    pub async fn delete_boost(&self, id: &str) -> AppResult<bool> {
        let res = sqlx::query("DELETE FROM site_boosts WHERE id = ?")
            .bind(id)
            .execute(&self.pool)
            .await
            .map_err(|_| AppError::internal_toast("사이트 스타일을 삭제할 수 없습니다."))?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn toggle_bookmark(&self, url: &str, title: &str) -> AppResult<(bool, Option<BookmarkDto>)> {
        let existing: Option<BookmarkRow> = sqlx::query_as(
            "SELECT id, url, title, created_at FROM bookmarks WHERE url = ?",
        )
        .bind(url)
        .fetch_optional(&self.pool)
        .await
        .map_err(|_| AppError::internal_toast("북마크 상태를 확인할 수 없습니다."))?;

        if let Some(row) = existing {
            sqlx::query("DELETE FROM bookmarks WHERE id = ?")
                .bind(&row.id)
                .execute(&self.pool)
                .await
                .map_err(|_| AppError::internal_toast("북마크를 해제할 수 없습니다."))?;
            return Ok((false, None));
        }

        let now = Utc::now().to_rfc3339();
        let id = Uuid::new_v4().to_string();
        sqlx::query("INSERT INTO bookmarks (id, url, title, created_at) VALUES (?, ?, ?, ?)")
            .bind(&id)
            .bind(url)
            .bind(title)
            .bind(&now)
            .execute(&self.pool)
            .await
            .map_err(|_| AppError::internal_toast("북마크를 저장할 수 없습니다."))?;

        Ok((
            true,
            Some(BookmarkDto {
                id,
                url: url.to_string(),
                title: title.to_string(),
                created_at: now,
            }),
        ))
    }

    pub async fn list_bookmarks(
        &self,
        cursor: Option<&str>,
        limit: usize,
    ) -> AppResult<CursorPage<BookmarkDto>> {
        let fetch_limit = i64::try_from(limit.saturating_add(1)).unwrap_or(21);
        let rows: Vec<BookmarkRow> = if let Some((ts, id)) = cursor.and_then(decode_cursor) {
            sqlx::query_as(
                "SELECT id, url, title, created_at FROM bookmarks
                 WHERE (created_at < ? OR (created_at = ? AND id < ?))
                 ORDER BY created_at DESC, id DESC LIMIT ?",
            )
            .bind(ts.clone())
            .bind(ts)
            .bind(id)
            .bind(fetch_limit)
            .fetch_all(&self.pool)
            .await
            .map_err(|_| AppError::internal_toast("북마크 목록을 불러올 수 없습니다."))?
        } else {
            sqlx::query_as(
                "SELECT id, url, title, created_at FROM bookmarks
                 ORDER BY created_at DESC, id DESC LIMIT ?",
            )
            .bind(fetch_limit)
            .fetch_all(&self.pool)
            .await
            .map_err(|_| AppError::internal_toast("북마크 목록을 불러올 수 없습니다."))?
        };

        let mut items: Vec<BookmarkDto> = rows.into_iter().map(BookmarkDto::from).collect();
        let has_more = items.len() > limit;
        if has_more {
            items.truncate(limit);
        }
        let next_cursor = if has_more {
            items.last().map(|last| encode_cursor(&last.created_at, &last.id))
        } else {
            None
        };
        Ok(CursorPage {
            items,
            has_more,
            next_cursor,
        })
    }

    pub async fn record_history_visit(&self, url: &str, title: &str) -> AppResult<()> {
        let now = Utc::now().to_rfc3339();
        let id = Uuid::new_v4().to_string();
        sqlx::query(
            "INSERT INTO browsing_history (id, url, title, visit_count, last_visited_at)
             VALUES (?, ?, ?, 1, ?)
             ON CONFLICT(url) DO UPDATE SET
               title = excluded.title,
               visit_count = browsing_history.visit_count + 1,
               last_visited_at = excluded.last_visited_at",
        )
        .bind(&id)
        .bind(url)
        .bind(title)
        .bind(&now)
        .execute(&self.pool)
        .await
        .map_err(|_| AppError::internal_toast("방문 기록을 저장할 수 없습니다."))?;
        Ok(())
    }

    pub async fn list_history(
        &self,
        query: Option<&str>,
        cursor: Option<&str>,
        limit: usize,
    ) -> AppResult<CursorPage<HistoryDto>> {
        let fetch_limit = i64::try_from(limit.saturating_add(1)).unwrap_or(21);
        let q = query.map(str::trim).filter(|s| !s.is_empty());

        let rows: Vec<HistoryRow> = match (q, cursor.and_then(decode_cursor)) {
            (Some(kw), Some((ts, id))) => {
                let like = format!("%{kw}%");
                sqlx::query_as(
                    "SELECT id, url, title, visit_count, last_visited_at FROM browsing_history
                     WHERE (url LIKE ? OR title LIKE ?)
                       AND (last_visited_at < ? OR (last_visited_at = ? AND id < ?))
                     ORDER BY last_visited_at DESC, id DESC LIMIT ?",
                )
                .bind(&like)
                .bind(&like)
                .bind(ts.clone())
                .bind(ts)
                .bind(id)
                .bind(fetch_limit)
                .fetch_all(&self.pool)
                .await
                .map_err(|_| AppError::internal_toast("방문 기록을 불러올 수 없습니다."))?
            }
            (Some(kw), None) => {
                let like = format!("%{kw}%");
                sqlx::query_as(
                    "SELECT id, url, title, visit_count, last_visited_at FROM browsing_history
                     WHERE url LIKE ? OR title LIKE ?
                     ORDER BY last_visited_at DESC, id DESC LIMIT ?",
                )
                .bind(&like)
                .bind(&like)
                .bind(fetch_limit)
                .fetch_all(&self.pool)
                .await
                .map_err(|_| AppError::internal_toast("방문 기록을 불러올 수 없습니다."))?
            }
            (None, Some((ts, id))) => {
                sqlx::query_as(
                    "SELECT id, url, title, visit_count, last_visited_at FROM browsing_history
                     WHERE (last_visited_at < ? OR (last_visited_at = ? AND id < ?))
                     ORDER BY last_visited_at DESC, id DESC LIMIT ?",
                )
                .bind(ts.clone())
                .bind(ts)
                .bind(id)
                .bind(fetch_limit)
                .fetch_all(&self.pool)
                .await
                .map_err(|_| AppError::internal_toast("방문 기록을 불러올 수 없습니다."))?
            }
            (None, None) => {
                sqlx::query_as(
                    "SELECT id, url, title, visit_count, last_visited_at FROM browsing_history
                     ORDER BY last_visited_at DESC, id DESC LIMIT ?",
                )
                .bind(fetch_limit)
                .fetch_all(&self.pool)
                .await
                .map_err(|_| AppError::internal_toast("방문 기록을 불러올 수 없습니다."))?
            }
        };

        let mut items: Vec<HistoryDto> = rows.into_iter().map(HistoryDto::from).collect();
        let has_more = items.len() > limit;
        if has_more {
            items.truncate(limit);
        }
        let next_cursor = if has_more {
            items
                .last()
                .map(|last| encode_cursor(&last.last_visited_at, &last.id))
        } else {
            None
        };
        Ok(CursorPage {
            items,
            has_more,
            next_cursor,
        })
    }

    pub async fn clear_history(&self, before_iso: Option<&str>) -> AppResult<u64> {
        let res = if let Some(iso) = before_iso.filter(|s| !s.trim().is_empty()) {
            sqlx::query("DELETE FROM browsing_history WHERE last_visited_at <= ?")
                .bind(iso)
                .execute(&self.pool)
                .await
        } else {
            sqlx::query("DELETE FROM browsing_history")
                .execute(&self.pool)
                .await
        }
        .map_err(|_| AppError::internal_toast("방문 기록을 삭제할 수 없습니다."))?;
        Ok(res.rows_affected())
    }

    pub async fn create_download(
        &self,
        tab_id: Option<&str>,
        url: &str,
        file_name: &str,
        save_path: &str,
    ) -> AppResult<DownloadDto> {
        let now = Utc::now().to_rfc3339();
        let id = Uuid::new_v4().to_string();
        sqlx::query(
            "INSERT INTO downloads (id, tab_id, url, file_name, save_path, total_bytes, received_bytes, status, error_message, started_at, completed_at)
             VALUES (?, ?, ?, ?, ?, NULL, 0, 'in_progress', NULL, ?, NULL)",
        )
        .bind(&id)
        .bind(tab_id)
        .bind(url)
        .bind(file_name)
        .bind(save_path)
        .bind(&now)
        .execute(&self.pool)
        .await
        .map_err(|_| AppError::browser_download_failed("다운로드 기록을 생성할 수 없습니다."))?;

        self.get_download(&id)
            .await?
            .ok_or_else(|| AppError::browser_download_failed("다운로드 정보를 조회할 수 없습니다."))
    }

    pub async fn update_download_state(
        &self,
        download_id: &str,
        status: &str,
        received_bytes: i64,
        total_bytes: Option<i64>,
        error_message: Option<&str>,
    ) -> AppResult<DownloadDto> {
        let completed_at = if matches!(status, "completed" | "failed" | "cancelled") {
            Some(Utc::now().to_rfc3339())
        } else {
            None
        };

        sqlx::query(
            "UPDATE downloads SET status = ?, received_bytes = ?, total_bytes = COALESCE(?, total_bytes),
             error_message = ?, completed_at = COALESCE(?, completed_at) WHERE id = ?",
        )
        .bind(status)
        .bind(received_bytes)
        .bind(total_bytes)
        .bind(error_message)
        .bind(completed_at)
        .bind(download_id)
        .execute(&self.pool)
        .await
        .map_err(|_| AppError::browser_download_failed("다운로드 상태를 갱신할 수 없습니다."))?;

        self.get_download(download_id)
            .await?
            .ok_or_else(|| AppError::browser_download_failed("다운로드 정보를 조회할 수 없습니다."))
    }

    pub async fn get_download(&self, download_id: &str) -> AppResult<Option<DownloadDto>> {
        let row: Option<DownloadRow> = sqlx::query_as(
            "SELECT id, tab_id, url, file_name, save_path, total_bytes, received_bytes,
                    status, error_message, started_at, completed_at
             FROM downloads WHERE id = ?",
        )
        .bind(download_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(|_| AppError::browser_download_failed("다운로드 정보를 조회할 수 없습니다."))?;
        Ok(row.map(DownloadDto::from))
    }

    pub async fn list_downloads(
        &self,
        cursor: Option<&str>,
        limit: usize,
    ) -> AppResult<CursorPage<DownloadDto>> {
        let fetch_limit = i64::try_from(limit.saturating_add(1)).unwrap_or(21);
        let rows: Vec<DownloadRow> = if let Some((ts, id)) = cursor.and_then(decode_cursor) {
            sqlx::query_as(
                "SELECT id, tab_id, url, file_name, save_path, total_bytes, received_bytes,
                        status, error_message, started_at, completed_at
                 FROM downloads WHERE (started_at < ? OR (started_at = ? AND id < ?))
                 ORDER BY started_at DESC, id DESC LIMIT ?",
            )
            .bind(ts.clone())
            .bind(ts)
            .bind(id)
            .bind(fetch_limit)
            .fetch_all(&self.pool)
            .await
            .map_err(|_| AppError::browser_download_failed("다운로드 목록을 불러올 수 없습니다."))?
        } else {
            sqlx::query_as(
                "SELECT id, tab_id, url, file_name, save_path, total_bytes, received_bytes,
                        status, error_message, started_at, completed_at
                 FROM downloads ORDER BY started_at DESC, id DESC LIMIT ?",
            )
            .bind(fetch_limit)
            .fetch_all(&self.pool)
            .await
            .map_err(|_| AppError::browser_download_failed("다운로드 목록을 불러올 수 없습니다."))?
        };

        let mut items: Vec<DownloadDto> = rows.into_iter().map(DownloadDto::from).collect();
        let has_more = items.len() > limit;
        if has_more {
            items.truncate(limit);
        }
        let next_cursor = if has_more {
            items.last().map(|last| encode_cursor(&last.started_at, &last.id))
        } else {
            None
        };
        Ok(CursorPage {
            items,
            has_more,
            next_cursor,
        })
    }

    pub async fn clear_download_history(&self, download_id: Option<&str>) -> AppResult<bool> {
        let res = if let Some(id) = download_id.filter(|s| !s.trim().is_empty()) {
            sqlx::query("DELETE FROM downloads WHERE id = ?")
                .bind(id)
                .execute(&self.pool)
                .await
        } else {
            sqlx::query("DELETE FROM downloads")
                .execute(&self.pool)
                .await
        }
        .map_err(|_| AppError::browser_download_failed("다운로드 이력을 삭제할 수 없습니다."))?;
        Ok(res.rows_affected() > 0 || download_id.is_none())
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

fn encode_cursor(ts: &str, id: &str) -> String {
    URL_SAFE_NO_PAD.encode(format!("{ts}|{id}"))
}

fn decode_cursor(cursor: &str) -> Option<(String, String)> {
    let bytes = URL_SAFE_NO_PAD.decode(cursor.trim()).ok()?;
    let decoded = String::from_utf8(bytes).ok()?;
    let (ts, id) = decoded.split_once('|')?;
    Some((ts.to_string(), id.to_string()))
}
