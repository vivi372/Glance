use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
use sqlx::Row;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use uuid::Uuid;

use crate::shared::error::{AppError, AppResult};

/// Chromium WebKit epoch(1601-01-01 UTC)와 Unix epoch(1970-01-01 UTC)의 초 차이.
const WEBKIT_TO_UNIX_EPOCH_SECS: i64 = 11_644_473_600;
const HISTORY_LOOKBACK_DAYS: i64 = 90;
const HISTORY_MAX_LIMIT: i64 = 2_000;

struct BrowserSpec {
    id: &'static str,
    name: &'static str,
    rel_user_data: &'static [&'static str],
}

const SUPPORTED_BROWSERS: &[BrowserSpec] = &[
    BrowserSpec {
        id: "chrome",
        name: "Google Chrome",
        rel_user_data: &["Google", "Chrome", "User Data"],
    },
    BrowserSpec {
        id: "edge",
        name: "Microsoft Edge",
        rel_user_data: &["Microsoft", "Edge", "User Data"],
    },
    BrowserSpec {
        id: "whale",
        name: "Naver Whale",
        rel_user_data: &["Naver", "Naver Whale", "User Data"],
    },
    BrowserSpec {
        id: "brave",
        name: "Brave",
        rel_user_data: &["BraveSoftware", "Brave-Browser", "User Data"],
    },
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ImportSourceDto {
    pub browser_id: String,
    pub browser_name: String,
    pub profile_dir: String,
    pub profile_name: String,
    pub has_bookmarks: bool,
    pub has_history: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserImportRequest {
    pub browser_id: String,
    pub profile_dir: String,
    #[serde(default)]
    pub import_bookmarks: bool,
    #[serde(default)]
    pub import_history: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BrowserImportResult {
    pub bookmarks_imported: u64,
    pub bookmarks_skipped: u64,
    pub history_imported: u64,
    pub history_skipped: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ImportedBookmark {
    pub url: String,
    pub title: String,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ImportedHistoryItem {
    pub url: String,
    pub title: String,
    pub visit_count: i64,
    pub last_visited_at: String,
}

struct TempFileGuard(PathBuf);

impl Drop for TempFileGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

pub fn is_allowed_import_url(url: &str) -> bool {
    let trimmed = url.trim();
    let lower = trimmed.to_ascii_lowercase();
    (lower.starts_with("http://") || lower.starts_with("https://")) && trimmed.len() > 8
}

/// WebKit 타임스탬프(1601-01-01 UTC 기준 마이크로초)를 RFC3339 문자열로 변환합니다.
pub fn webkit_micros_to_rfc3339(webkit_us: i64) -> String {
    if webkit_us <= 0 {
        return Utc::now().to_rfc3339();
    }
    let epoch_offset_us = WEBKIT_TO_UNIX_EPOCH_SECS.saturating_mul(1_000_000);
    let unix_us = webkit_us.saturating_sub(epoch_offset_us);
    if unix_us <= 0 {
        return Utc::now().to_rfc3339();
    }
    DateTime::from_timestamp_micros(unix_us)
        .map(|dt| dt.to_rfc3339())
        .unwrap_or_else(|| Utc::now().to_rfc3339())
}

fn validate_profile_dir(profile_dir: &str) -> AppResult<&str> {
    let trimmed = profile_dir.trim();
    if trimmed.is_empty()
        || trimmed.contains("..")
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains('\0')
    {
        return Err(AppError::validation_failed(
            "허용되지 않는 브라우저 프로필 경로입니다.",
        ));
    }
    if trimmed == "Default" || trimmed.starts_with("Profile ") {
        return Ok(trimmed);
    }
    Err(AppError::validation_failed(
        "지원하지 않는 브라우저 프로필 디렉터리입니다.",
    ))
}

pub fn resolve_profile_path(
    local_app_data: &Path,
    browser_id: &str,
    profile_dir: &str,
) -> AppResult<PathBuf> {
    let spec = SUPPORTED_BROWSERS
        .iter()
        .find(|b| b.id == browser_id)
        .ok_or_else(|| AppError::validation_failed("지원하지 않는 브라우저입니다."))?;
    let safe_profile = validate_profile_dir(profile_dir)?;
    let mut path = local_app_data.to_path_buf();
    for seg in spec.rel_user_data {
        path.push(seg);
    }
    path.push(safe_profile);
    Ok(path)
}

fn read_profile_display_names(user_data_dir: &Path) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let local_state_path = user_data_dir.join("Local State");
    let Ok(raw) = std::fs::read_to_string(local_state_path) else {
        return map;
    };
    let Ok(json) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return map;
    };
    let Some(info_cache) = json
        .get("profile")
        .and_then(|p| p.get("info_cache"))
        .and_then(|c| c.as_object())
    else {
        return map;
    };
    for (dir_name, meta) in info_cache {
        if let Some(name) = meta.get("name").and_then(|n| n.as_str()) {
            let clean = name.trim();
            if !clean.is_empty() {
                map.insert(dir_name.clone(), clean.to_string());
            }
        }
    }
    map
}

pub fn detect_import_sources_from_local_app_data(local_app_data: &Path) -> Vec<ImportSourceDto> {
    let mut sources = Vec::new();
    for spec in SUPPORTED_BROWSERS {
        let mut user_data = local_app_data.to_path_buf();
        for seg in spec.rel_user_data {
            user_data.push(seg);
        }
        if !user_data.is_dir() {
            continue;
        }
        let display_names = read_profile_display_names(&user_data);
        let Ok(entries) = std::fs::read_dir(&user_data) else {
            continue;
        };
        let mut profile_dirs: Vec<String> = entries
            .flatten()
            .filter(|e| e.path().is_dir())
            .filter_map(|e| e.file_name().into_string().ok())
            .filter(|name| name == "Default" || name.starts_with("Profile "))
            .collect();
        profile_dirs.sort();

        for profile_dir in profile_dirs {
            let p_path = user_data.join(&profile_dir);
            let has_bookmarks = p_path.join("Bookmarks").is_file();
            let has_history = p_path.join("History").is_file();
            if !has_bookmarks && !has_history {
                continue;
            }
            let profile_name = display_names
                .get(&profile_dir)
                .cloned()
                .unwrap_or_else(|| profile_dir.clone());
            sources.push(ImportSourceDto {
                browser_id: spec.id.to_string(),
                browser_name: spec.name.to_string(),
                profile_dir,
                profile_name,
                has_bookmarks,
                has_history,
            });
        }
    }
    sources
}

pub fn detect_import_sources() -> Vec<ImportSourceDto> {
    let Some(local_app_data) = std::env::var_os("LOCALAPPDATA") else {
        return Vec::new();
    };
    detect_import_sources_from_local_app_data(Path::new(&local_app_data))
}

fn collect_bookmark_nodes(node: &serde_json::Value, out: &mut Vec<ImportedBookmark>) {
    let node_type = node.get("type").and_then(|t| t.as_str()).unwrap_or("");
    if node_type == "url" {
        let url = node
            .get("url")
            .and_then(|u| u.as_str())
            .unwrap_or("")
            .trim();
        if !is_allowed_import_url(url) {
            return;
        }
        let raw_title = node
            .get("name")
            .and_then(|n| n.as_str())
            .unwrap_or("")
            .trim();
        let title = if raw_title.is_empty() {
            url.to_string()
        } else {
            raw_title.to_string()
        };
        let created_at = node
            .get("date_added")
            .and_then(|d| d.as_str())
            .and_then(|s| s.parse::<i64>().ok())
            .map(webkit_micros_to_rfc3339)
            .unwrap_or_else(|| Utc::now().to_rfc3339());
        out.push(ImportedBookmark {
            url: url.to_string(),
            title,
            created_at,
        });
        return;
    }

    if let Some(children) = node.get("children").and_then(|c| c.as_array()) {
        for child in children {
            collect_bookmark_nodes(child, out);
        }
    }
}

pub fn parse_chromium_bookmarks(raw_json: &str) -> AppResult<Vec<ImportedBookmark>> {
    let parsed: serde_json::Value = serde_json::from_str(raw_json)
        .map_err(|_| AppError::validation_failed("북마크 파일을 해석할 수 없습니다."))?;
    let mut out = Vec::new();
    if let Some(roots) = parsed.get("roots").and_then(|r| r.as_object()) {
        for key in ["bookmark_bar", "other", "synced"] {
            if let Some(root_node) = roots.get(key) {
                collect_bookmark_nodes(root_node, &mut out);
            }
        }
    }
    Ok(out)
}

pub async fn read_chromium_history_file(history_path: &Path) -> AppResult<Vec<ImportedHistoryItem>> {
    if !history_path.is_file() {
        return Ok(Vec::new());
    }
    let temp_path = std::env::temp_dir().join(format!("glance-import-hist-{}.db", Uuid::new_v4()));
    std::fs::copy(history_path, &temp_path).map_err(|_| {
        AppError::internal_toast("원본 브라우저 방문 기록 파일을 읽을 수 없습니다.")
    })?;
    let _guard = TempFileGuard(temp_path.clone());

    let options = SqliteConnectOptions::new()
        .filename(&temp_path)
        .read_only(true);
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(options)
        .await
        .map_err(|_| AppError::internal_toast("방문 기록 SQLite DB를 열 수 없습니다."))?;

    let cutoff_unix_secs = Utc::now().timestamp() - (HISTORY_LOOKBACK_DAYS * 86_400);
    let cutoff_webkit_us = (cutoff_unix_secs + WEBKIT_TO_UNIX_EPOCH_SECS).saturating_mul(1_000_000);

    let rows = sqlx::query(
        "SELECT url, title, visit_count, last_visit_time
         FROM urls
         WHERE (url LIKE 'http://%' OR url LIKE 'https://%')
           AND last_visit_time >= ?
         ORDER BY last_visit_time DESC
         LIMIT ?",
    )
    .bind(cutoff_webkit_us)
    .bind(HISTORY_MAX_LIMIT)
    .fetch_all(&pool)
    .await
    .map_err(|_| AppError::internal_toast("방문 기록 테이블을 조회할 수 없습니다."))?;

    let mut items = Vec::with_capacity(rows.len());
    for row in rows {
        let url: String = row.try_get("url").unwrap_or_default();
        if !is_allowed_import_url(&url) {
            continue;
        }
        let raw_title: String = row.try_get("title").unwrap_or_default();
        let title = if raw_title.trim().is_empty() {
            url.clone()
        } else {
            raw_title.trim().to_string()
        };
        let visit_count: i64 = row.try_get("visit_count").unwrap_or(1).max(1);
        let last_visit_time: i64 = row.try_get("last_visit_time").unwrap_or(0);
        items.push(ImportedHistoryItem {
            url,
            title,
            visit_count,
            last_visited_at: webkit_micros_to_rfc3339(last_visit_time),
        });
    }
    pool.close().await;
    Ok(items)
}
