use super::{flush_logger, init_logger, log_frontend_event, log_ipc_err, log_ipc_ok, mask_sensitive};
use crate::shared::error::AppError;
use std::sync::{Mutex, OnceLock};

fn logger_test_lock() -> std::sync::MutexGuard<'static, ()> {
    static LOCK: OnceLock<Mutex<()>> = OnceLock::new();
    LOCK.get_or_init(|| Mutex::new(()))
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

#[test]
fn 민감_정보_패턴과_json_복수_쿠키를_모두_마스킹한다() {
    let raw = r#"Authorization: Bearer abcdef123456, {"apiKey":"sk-secretkey123456","token":"tok_999"}, AIzaSyD1234567890, Cookie: sid=abc123; csrf=xyz789; theme=dark, rrn=900101-1234567, card=1234-5678-9012-3456"#;
    let masked = mask_sensitive(raw);

    assert!(!masked.contains("abcdef123456"));
    assert!(!masked.contains("sk-secretkey123456"));
    assert!(!masked.contains("tok_999"));
    assert!(!masked.contains("AIzaSyD1234567890"));
    assert!(!masked.contains("sid=abc123"));
    assert!(!masked.contains("csrf=xyz789"));
    assert!(!masked.contains("900101-1234567"));
    assert!(!masked.contains("1234-5678-9012-3456"));
    assert!(masked.contains("***"));
    assert!(masked.contains("[MASKED]"));
}

#[test]
fn log_ipc_ok와_log_ipc_err가_매개변수_리턴값_실행시간을_마스킹해_기록한다() {
    let _guard = logger_test_lock();
    let temp_dir = std::env::temp_dir().join(format!("glance-logger-test-{}", uuid::Uuid::new_v4()));
    assert!(init_logger(&temp_dir).is_ok());

    log_ipc_ok(
        "trace-ok-1",
        "test::controller",
        "settings_save_provider",
        r#"{"apiKey":"sk-secret12345678"}"#,
        "saved=true",
        12,
    );
    let err = AppError::connection_failed("유효하지 않은 키입니다.");
    log_ipc_err(
        "trace-err-1",
        "test::controller",
        "settings_test_connection",
        "model=gpt-4o",
        &err,
        34,
    );
    flush_logger();

    let log_file = temp_dir.join("logs").join("glance-runtime.log");
    let content = std::fs::read_to_string(&log_file).unwrap_or_default();
    let _ = std::fs::remove_dir_all(&temp_dir);

    assert!(content.contains("trace-ok-1"));
    assert!(content.contains("settings_save_provider 성공"));
    assert!(content.contains("result=saved=true"));
    assert!(content.contains("elapsedMs=12"));
    assert!(!content.contains("sk-secret12345678"));
    assert!(content.contains("trace-err-1"));
    assert!(content.contains("settings_test_connection 실패"));
    assert!(content.contains("elapsedMs=34"));
    assert!(content.contains(r#""layer":"backend""#));
}

#[test]
fn 프론트엔드_브리지_로그가_layer와_window_label_구조화_필드를_포함한다() {
    let _guard = logger_test_lock();
    let temp_dir = std::env::temp_dir().join(format!("glance-fe-logger-test-{}", uuid::Uuid::new_v4()));
    assert!(init_logger(&temp_dir).is_ok());

    log_frontend_event(
        "INFO",
        "ipc-fe-1",
        "frontend::ipc_client",
        Some("dock"),
        "ok cmd=browser_navigate apiKey=sk-secret123456",
    );
    flush_logger();

    let log_file = temp_dir.join("logs").join("glance-runtime.log");
    let content = std::fs::read_to_string(&log_file).unwrap_or_default();
    let _ = std::fs::remove_dir_all(&temp_dir);

    assert!(content.contains(r#""layer":"frontend""#));
    assert!(content.contains(r#""windowLabel":"dock""#));
    assert!(content.contains("ipc-fe-1"));
    assert!(!content.contains("sk-secret123456"));
}
