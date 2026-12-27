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
