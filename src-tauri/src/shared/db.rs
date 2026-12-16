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

    seed_default_settings(pool).await.map_err(|e| {
        log_error(trace_id, "shared::db", &format!("시드 삽입 실패: {e}"));
        AppError::db_init_failed(e.to_string())
    })?;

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
mod tests {
    use super::init_in_memory_pool;

    #[tokio::test]
    async fn 열한개_테이블과_기본_설정이_정상_생성된다() {
        let pool = init_in_memory_pool().await;
        assert!(pool.is_ok(), "인메모리 DB 초기화 실패: {:?}", pool.err());
        let Ok(pool) = pool else {
            return;
        };

        let table_names: Vec<(String,)> = sqlx::query_as(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '_sqlx_%' ORDER BY name",
        )
        .fetch_all(&pool)
        .await
        .unwrap_or_default();

        let names: Vec<String> = table_names.into_iter().map(|(n,)| n).collect();
        let expected = [
            "app_settings",
            "blocked_domains",
            "bookmarks",
            "browsing_history",
            "chat_messages",
            "chat_sessions",
            "downloads",
            "site_boosts",
            "site_permissions",
            "tab_groups",
            "tabs",
        ];

        for table in expected {
            assert!(
                names.iter().any(|n| n == table),
                "누락된 테이블: {table}"
            );
        }

        let count: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM app_settings")
            .fetch_one(&pool)
            .await
            .unwrap_or((0,));
        assert!(count.0 >= 11, "기본 시드 개수가 부족합니다: {}", count.0);
    }

    #[tokio::test]
    async fn db_초기화_실패시_표준_모달_에러를_반환한다() {
        let invalid_db_path = std::env::temp_dir();
        let res = super::init_sqlite_pool(&invalid_db_path, "test-fail").await;
        assert!(res.is_err());
        if let Err(err) = res {
            assert_eq!(err.code, "SYSTEM_MODAL_DB_INIT_FAILED");
        }
    }
}
