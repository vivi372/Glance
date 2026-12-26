use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use chrono::Utc;
use uuid::Uuid;

use super::{
    BookmarkDto, BookmarkRow, BrowserRepository, CursorPage, DownloadDto, DownloadRow, HistoryDto,
    HistoryRow,
};
use crate::shared::error::{AppError, AppResult};

impl BrowserRepository {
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

    pub async fn import_bookmarks_bulk(
        &self,
        items: &[crate::domains::browser::importer::ImportedBookmark],
    ) -> AppResult<(u64, u64)> {
        let mut tx = self
            .pool
            .begin()
            .await
            .map_err(|_| AppError::internal_toast("북마크 가져오기 트랜잭션을 시작할 수 없습니다."))?;
        let mut imported = 0u64;
        let mut skipped = 0u64;
        for item in items {
            let id = Uuid::new_v4().to_string();
            let res = sqlx::query(
                "INSERT OR IGNORE INTO bookmarks (id, url, title, created_at) VALUES (?, ?, ?, ?)",
            )
            .bind(&id)
            .bind(&item.url)
            .bind(&item.title)
            .bind(&item.created_at)
            .execute(&mut *tx)
            .await
            .map_err(|_| AppError::internal_toast("북마크 일괄 저장 중 오류가 발생했습니다."))?;
            if res.rows_affected() > 0 {
                imported += 1;
            } else {
                skipped += 1;
            }
        }
        tx.commit()
            .await
            .map_err(|_| AppError::internal_toast("북마크 가져오기 트랜잭션을 완료할 수 없습니다."))?;
        Ok((imported, skipped))
    }

    pub async fn import_history_bulk(
        &self,
        items: &[crate::domains::browser::importer::ImportedHistoryItem],
    ) -> AppResult<(u64, u64)> {
        let mut tx = self
            .pool
            .begin()
            .await
            .map_err(|_| AppError::internal_toast("방문 기록 가져오기 트랜잭션을 시작할 수 없습니다."))?;
        let mut imported = 0u64;
        let mut skipped = 0u64;
        for item in items {
            let id = Uuid::new_v4().to_string();
            let res = sqlx::query(
                "INSERT INTO browsing_history (id, url, title, visit_count, last_visited_at)
                 VALUES (?, ?, ?, ?, ?)
                 ON CONFLICT(url) DO UPDATE SET
                   title = CASE
                     WHEN excluded.last_visited_at > browsing_history.last_visited_at AND excluded.title != ''
                       THEN excluded.title
                     ELSE browsing_history.title
                   END,
                   visit_count = MAX(browsing_history.visit_count, excluded.visit_count),
                   last_visited_at = CASE
                     WHEN excluded.last_visited_at > browsing_history.last_visited_at
                       THEN excluded.last_visited_at
                     ELSE browsing_history.last_visited_at
                   END",
            )
            .bind(&id)
            .bind(&item.url)
            .bind(&item.title)
            .bind(item.visit_count)
            .bind(&item.last_visited_at)
            .execute(&mut *tx)
            .await;
            if res.is_ok() {
                imported += 1;
            } else {
                skipped += 1;
            }
        }
        tx.commit()
            .await
            .map_err(|_| AppError::internal_toast("방문 기록 가져오기 트랜잭션을 완료할 수 없습니다."))?;
        Ok((imported, skipped))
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
