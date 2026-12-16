use chrono::Utc;
use regex::Regex;
use serde::Serialize;
use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

static LOG_FILE_PATH: OnceLock<Mutex<Option<PathBuf>>> = OnceLock::new();

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct LogEntry<'a> {
    timestamp: String,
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
    let cell = LOG_FILE_PATH.get_or_init(|| Mutex::new(None));
    if let Ok(mut guard) = cell.lock() {
        *guard = Some(log_file);
    }
    Ok(())
}

/// API 키, 토큰, 쿠키, 비밀번호, 주민번호, 카드번호 패턴을 마스킹합니다.
pub fn mask_sensitive(input: &str) -> String {
    let mut masked = input.to_string();

    // OpenAI / Gemini / Bearer / JSON 키-값 / 복수 쿠키 헤더 스타일 시크릿 패턴
    let patterns: [(&str, &str); 7] = [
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

    for (pattern, replacement) in patterns {
        if let Ok(re) = Regex::new(pattern) {
            masked = re.replace_all(&masked, replacement).into_owned();
        }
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

fn write_log(level: &str, trace_id: &str, target: &str, message: &str) {
    let entry = LogEntry {
        timestamp: Utc::now().to_rfc3339(),
        level,
        trace_id,
        target,
        message: mask_sensitive(message),
    };

    let Ok(line) = serde_json::to_string(&entry) else {
        return;
    };

    if let Some(cell) = LOG_FILE_PATH.get() {
        if let Ok(guard) = cell.lock() {
            if let Some(path) = guard.as_ref() {
                if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(path) {
                    let _ = writeln!(file, "{line}");
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::mask_sensitive;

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
}
