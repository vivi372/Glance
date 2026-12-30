use chrono::Utc;
use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
use sqlx::SqlitePool;
use std::path::Path;
use std::str::FromStr;

use super::error::{AppError, AppResult};
use super::logger::log_error;

/// 파일 기반 SQLite 풀을 초기화하고 11개 테이블 마이그레이션 및 기본 설정 시드를 적용합니다.
pub async fn init_sqlite_pool(db_path: &Path, trace_id: &str) -> AppResult<SqlitePool> {
    if let Some(parent) = db_path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| {
            log_error(trace_id, "shared::db", &format!("DB 디렉토리 생성 실패: {e}"));
            AppError::db_init_failed(e.to_string())
        })?;
    }

    let options = SqliteConnectOptions::new()
        .filename(db_path)
        .create_if_missing(true)
        .foreign_keys(true);

    let pool = SqlitePoolOptions::new()
        .max_connections(5)
        .connect_with(options)
        .await
        .map_err(|e| {
            log_error(trace_id, "shared::db", &format!("SQLite 연결 실패: {e}"));
            AppError::db_init_failed(e.to_string())
        })?;

    run_migrations_and_seed(&pool, trace_id).await?;
    Ok(pool)
}

/// 단위 테스트용 인메모리 SQLite 풀을 초기화합니다.
pub async fn init_in_memory_pool() -> AppResult<SqlitePool> {
    let options = SqliteConnectOptions::from_str("sqlite::memory:")
        .map_err(|e| AppError::db_init_failed(e.to_string()))?
        .foreign_keys(true);

    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(options)
        .await
        .map_err(|e| AppError::db_init_failed(e.to_string()))?;

    run_migrations_and_seed(&pool, "test-init").await?;
    Ok(pool)
}

async fn run_migrations_and_seed(pool: &SqlitePool, trace_id: &str) -> AppResult<()> {
    sqlx::migrate!("./migrations")
        .run(pool)
        .await
        .map_err(|e| {
            log_error(trace_id, "shared::db", &format!("마이그레이션 실패: {e}"));
            AppError::db_init_failed(e.to_string())
        })?;

    ensure_tabs_nav_history_columns(pool).await.map_err(|e| {
        log_error(trace_id, "shared::db", &format!("tabs 컬럼 확장 실패: {e}"));
        AppError::db_init_failed(e.to_string())
    })?;

    seed_default_settings(pool).await.map_err(|e| {
        log_error(trace_id, "shared::db", &format!("시드 삽입 실패: {e}"));
        AppError::db_init_failed(e.to_string())
    })?;

    Ok(())
}

/// 기존 `tabs` 테이블에 내비게이션 히스토리 및 파생 탭 컬럼이 없으면 무중단으로 추가합니다.
pub(crate) async fn ensure_tabs_nav_history_columns(pool: &SqlitePool) -> Result<(), sqlx::Error> {
    let rows: Vec<(i64, String, String, i64, Option<String>, i64)> =
        sqlx::query_as("PRAGMA table_info(tabs)")
            .fetch_all(pool)
            .await?;
    let existing: std::collections::HashSet<String> =
        rows.into_iter().map(|(_, name, _, _, _, _)| name).collect();

    let additions = [
        ("opener_tab_id", "ALTER TABLE tabs ADD COLUMN opener_tab_id TEXT NULL"),
        (
            "nav_entries_json",
            "ALTER TABLE tabs ADD COLUMN nav_entries_json TEXT NOT NULL DEFAULT '[]'",
        ),
        (
            "nav_index",
            "ALTER TABLE tabs ADD COLUMN nav_index INTEGER NOT NULL DEFAULT 0",
        ),
    ];
    for (col, ddl) in additions {
        if !existing.contains(col) {
            sqlx::query(ddl).execute(pool).await?;
        }
    }
    Ok(())
}

async fn seed_default_settings(pool: &SqlitePool) -> Result<(), sqlx::Error> {
    let now = Utc::now().to_rfc3339();
    let defaults: [(&str, &str); 12] = [
        ("theme", "\"system\""),
        ("dock_auto_hide", "false"),
        ("adblock_enabled", "true"),
        ("adblock_exceptions", "[]"),
        ("auto_switch_vision", "true"),
        ("default_search_engine", "\"google\""),
        ("active_provider", "\"openai_compat\""),
        ("active_model", "\"\""),
        ("autonomous_default", "false"),
        ("always_on_top", "false"),
        ("quick_templates", "[]"),
        ("providers_config", "{}"),
    ];

    for (key, value_json) in defaults {
        sqlx::query(
            "INSERT OR IGNORE INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)",
        )
        .bind(key)
        .bind(value_json)
        .bind(&now)
        .execute(pool)
        .await?;
    }

    Ok(())
}


#[cfg(test)]
#[path = "db_tests.rs"]
mod tests;
