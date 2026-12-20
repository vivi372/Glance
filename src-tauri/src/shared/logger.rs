use chrono::Utc;
use regex::Regex;
use serde::Serialize;
use std::fs::{File, OpenOptions};
use std::io::{BufWriter, Write};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, RecvTimeoutError, SyncSender};
use std::sync::OnceLock;
use std::time::Duration;

enum LogCmd {
    SetPath(PathBuf),
    Line { text: String, flush_now: bool },
    Flush(mpsc::Sender<()>),
}

static LOG_TX: OnceLock<SyncSender<LogCmd>> = OnceLock::new();
static MASK_REGEXES: OnceLock<Vec<(Regex, &'static str)>> = OnceLock::new();

const LOG_CHANNEL_CAPACITY: usize = 4096;
const LOG_FLUSH_INTERVAL: Duration = Duration::from_millis(150);

fn log_sender() -> &'static SyncSender<LogCmd> {
    LOG_TX.get_or_init(|| {
        let (tx, rx) = mpsc::sync_channel::<LogCmd>(LOG_CHANNEL_CAPACITY);
        let _ = std::thread::Builder::new()
            .name("glance-logger".to_string())
            .spawn(move || {
                let mut writer: Option<BufWriter<File>> = None;
                let mut dirty = false;

                loop {
                    match rx.recv_timeout(LOG_FLUSH_INTERVAL) {
                        Ok(LogCmd::SetPath(path)) => {
                            if let Some(mut w) = writer.take() {
                                let _ = w.flush();
                            }
                            dirty = false;
                            writer = OpenOptions::new()
                                .create(true)
                                .append(true)
                                .open(&path)
                                .ok()
                                .map(BufWriter::new);
                        }
                        Ok(LogCmd::Line { text, flush_now }) => {
                            if let Some(w) = writer.as_mut() {
                                let _ = writeln!(w, "{text}");
                                dirty = true;
                                if flush_now {
                                    let _ = w.flush();
                                    dirty = false;
                                }
                            }
                        }
                        Ok(LogCmd::Flush(ack)) => {
                            if let Some(w) = writer.as_mut() {
                                let _ = w.flush();
                                dirty = false;
                            }
                            let _ = ack.send(());
                        }
                        Err(RecvTimeoutError::Timeout) => {
                            if dirty {
                                if let Some(w) = writer.as_mut() {
                                    let _ = w.flush();
                                }
                                dirty = false;
                            }
                        }
                        Err(RecvTimeoutError::Disconnected) => {
                            if let Some(mut w) = writer.take() {
                                let _ = w.flush();
                            }
                            break;
                        }
                    }
                }
            });
        tx
    })
}

fn mask_regexes() -> &'static [(Regex, &'static str)] {
    MASK_REGEXES.get_or_init(|| {
        let defs: [(&str, &str); 7] = [
            (r"(?i)(bearer\s+)[A-Za-z0-9\-._~+/]+=*", "${1}***"),
            (r"sk-[A-Za-z0-9\-_]{8,}", "***"),
            (r"AIza[0-9A-Za-z\-_]{10,}", "***"),
            (r"(?i)(cookie\s*[:=]\s*)[^,\r\n}]+", "${1}***"),
            (
                r#"(?i)(["']?(?:api[_-]?key|token|cookie|password|secret)["']?\s*[:=]\s*["']?)([^"'\s,;}\]]+)(["']?)"#,
                "${1}***${3}",
            ),
            (r"\b\d{6}-[1-4]\d{6}\b", "[MASKED]"),
            (r"\b(?:\d{4}[-\s]?){3}\d{4}\b", "[MASKED]"),
        ];
        defs.into_iter()
            .filter_map(|(pattern, replacement)| Regex::new(pattern).ok().map(|re| (re, replacement)))
            .collect()
    })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct LogEntry<'a> {
    timestamp: String,
    layer: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    window_label: Option<&'a str>,
    level: &'a str,
    trace_id: &'a str,
    target: &'a str,
    message: String,
}

/// 런타임 로그 파일 경로(`app_data_dir/logs/glance-runtime.log`)를 등록합니다.
pub fn init_logger(app_data_dir: &Path) -> Result<(), String> {
    let log_dir = app_data_dir.join("logs");
    std::fs::create_dir_all(&log_dir).map_err(|e| format!("로그 디렉토리 생성 실패: {e}"))?;
    let log_file = log_dir.join("glance-runtime.log");
    let _ = log_sender().send(LogCmd::SetPath(log_file));
    flush_logger();
    Ok(())
}

/// 백그라운드 로그 버퍼를 즉시 디스크에 기록합니다(앱 종료/테스트 검증 시 호출).
pub fn flush_logger() {
    let Some(tx) = LOG_TX.get() else {
        return;
    };
    let (ack_tx, ack_rx) = mpsc::channel();
    if tx.send(LogCmd::Flush(ack_tx)).is_ok() {
        let _ = ack_rx.recv_timeout(Duration::from_secs(2));
    }
}

/// API 키, 토큰, 쿠키, 비밀번호, 주민번호, 카드번호 패턴을 마스킹합니다.
pub fn mask_sensitive(input: &str) -> String {
    let mut masked = input.to_string();

    for (re, replacement) in mask_regexes() {
        masked = re.replace_all(&masked, *replacement).into_owned();
    }

    masked
}

pub fn log_info(trace_id: &str, target: &str, message: &str) {
    write_log("INFO", trace_id, target, message);
}

pub fn log_warn(trace_id: &str, target: &str, message: &str) {
    write_log("WARN", trace_id, target, message);
}

pub fn log_error(trace_id: &str, target: &str, message: &str) {
    write_log("ERROR", trace_id, target, message);
}

/// 프론트엔드 브리지 로그(`layer = "frontend"`, `windowLabel` 포함)를 통합 타임라인에 기록합니다.
pub fn log_frontend_event(
    level: &str,
    trace_id: &str,
    target: &str,
    window_label: Option<&str>,
    message: &str,
) {
    let safe_level = match level.to_uppercase().as_str() {
        "ERROR" => "ERROR",
        "WARN" => "WARN",
        _ => "INFO",
    };
    write_log_with_meta("frontend", window_label, safe_level, trace_id, target, message);
}

/// IPC 커맨드 성공 로그(매개변수, 리턴값 요약, 실행 시간 `elapsedMs`)를 기록합니다.
pub fn log_ipc_ok(
    trace_id: &str,
    target: &str,
    cmd: &str,
    params: &str,
    result: &str,
    elapsed_ms: u128,
) {
    log_info(
        trace_id,
        target,
        &format!("{cmd} 성공 params={params} result={result} elapsedMs={elapsed_ms}"),
    );
}

/// IPC 커맨드 실패 로그(매개변수, 에러 코드/메시지, 실행 시간 `elapsedMs`)를 기록합니다.
pub fn log_ipc_err(
    trace_id: &str,
    target: &str,
    cmd: &str,
    params: &str,
    err: &crate::shared::error::AppError,
    elapsed_ms: u128,
) {
    log_error(
        trace_id,
        target,
        &format!(
            "{cmd} 실패 params={params} code={} message={} elapsedMs={elapsed_ms}",
            err.code, err.message
        ),
    );
}

fn write_log(level: &str, trace_id: &str, target: &str, message: &str) {
    write_log_with_meta("backend", None, level, trace_id, target, message);
}

fn write_log_with_meta(
    layer: &str,
    window_label: Option<&str>,
    level: &str,
    trace_id: &str,
    target: &str,
    message: &str,
) {
    let entry = LogEntry {
        timestamp: Utc::now().to_rfc3339(),
        layer,
        window_label,
        level,
        trace_id,
        target,
        message: mask_sensitive(message),
    };

    let Ok(line) = serde_json::to_string(&entry) else {
        return;
    };

    #[cfg(debug_assertions)]
    eprintln!("{line}");

    if let Some(tx) = LOG_TX.get() {
        let flush_now = level == "ERROR";
        let _ = tx.try_send(LogCmd::Line {
            text: line,
            flush_now,
        });
    }
}


#[cfg(test)]
#[path = "logger_tests.rs"]
mod tests;
