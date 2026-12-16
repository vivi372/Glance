use async_trait::async_trait;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use url::Url;

use crate::clients::filesystem::PathGuard;
use crate::shared::error::{AppError, AppResult};

pub type DownloadProgressFn = Arc<dyn Fn(u64, Option<u64>) + Send + Sync>;

#[async_trait]
pub trait DownloadClient: Send + Sync {
    fn resolve_download_path(&self, file_name: &str) -> AppResult<PathBuf>;
    async fn save_bytes(&self, bytes: &[u8], save_path: &Path) -> AppResult<u64>;
    async fn download_url(
        &self,
        url: &str,
        save_path: &Path,
        cancel_flag: Arc<AtomicBool>,
        on_progress: DownloadProgressFn,
    ) -> AppResult<u64>;
    async fn open_file(&self, path: &Path) -> AppResult<bool>;
    async fn open_folder(&self, path: &Path) -> AppResult<bool>;
    async fn open_external_url(&self, url: &str) -> AppResult<bool>;
}

/// OS 기본 다운로드 폴더 경로 가드(`PathGuard`)와 실제 파일/프로세스 실행을 담당하는 클라이언트입니다.
pub struct SystemDownloadClient {
    path_guard: PathGuard,
    downloads_root: PathBuf,
    http: reqwest::Client,
}

impl SystemDownloadClient {
    pub fn new(path_guard: PathGuard, downloads_root: PathBuf) -> AppResult<Self> {
        let http = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(30))
            .build()
            .map_err(|_| {
                AppError::browser_download_failed("다운로드 기능을 준비할 수 없습니다.")
            })?;
        Ok(Self {
            path_guard,
            downloads_root,
            http,
        })
    }
}

#[async_trait]
impl DownloadClient for SystemDownloadClient {
    fn resolve_download_path(&self, file_name: &str) -> AppResult<PathBuf> {
        let sanitized = sanitize_file_name(file_name);
        let candidate = self.downloads_root.join(sanitized);
        self.path_guard
            .ensure_writable_path(&candidate)
            .map_err(|_| {
                AppError::browser_download_failed(
                    "허용되지 않은 경로에는 파일을 저장할 수 없습니다.",
                )
            })
    }

    async fn save_bytes(&self, bytes: &[u8], save_path: &Path) -> AppResult<u64> {
        let safe_path = self
            .path_guard
            .ensure_writable_path(save_path)
            .map_err(|_| {
                AppError::browser_download_failed("허용되지 않은 경로에는 저장할 수 없습니다.")
            })?;
        if let Some(parent) = safe_path.parent() {
            std::fs::create_dir_all(parent).map_err(|_| {
                AppError::browser_download_failed("저장 폴더를 준비할 수 없습니다.")
            })?;
        }
        std::fs::write(&safe_path, bytes)
            .map_err(|_| AppError::browser_download_failed("파일을 저장할 수 없습니다."))?;
        Ok(bytes.len() as u64)
    }

    async fn download_url(
        &self,
        url: &str,
        save_path: &Path,
        cancel_flag: Arc<AtomicBool>,
        on_progress: DownloadProgressFn,
    ) -> AppResult<u64> {
        let parsed = Url::parse(url)
            .map_err(|_| AppError::browser_invalid_url("올바르지 않은 다운로드 주소입니다."))?;
        if !matches!(parsed.scheme(), "http" | "https") {
            return Err(AppError::browser_invalid_url(
                "지원하지 않는 다운로드 주소 형식입니다.",
            ));
        }

        let safe_path = self
            .path_guard
            .ensure_writable_path(save_path)
            .map_err(|_| {
                AppError::browser_download_failed("허용되지 않은 경로에는 저장할 수 없습니다.")
            })?;

        if cancel_flag.load(Ordering::SeqCst) {
            return Err(AppError::browser_download_failed("다운로드가 취소되었습니다."));
        }

        let mut resp = self
            .http
            .get(parsed)
            .send()
            .await
            .map_err(|_| AppError::browser_download_failed("파일을 내려받을 수 없습니다."))?;

        if !resp.status().is_success() {
            return Err(AppError::browser_download_failed(
                "원격 서버에서 파일을 내려받을 수 없습니다.",
            ));
        }

        let total_bytes = resp.content_length();
        if let Some(parent) = safe_path.parent() {
            std::fs::create_dir_all(parent).map_err(|_| {
                AppError::browser_download_failed("저장 폴더를 준비할 수 없습니다.")
            })?;
        }

        let mut file = std::fs::File::create(&safe_path)
            .map_err(|_| AppError::browser_download_failed("저장 파일을 생성할 수 없습니다."))?;
        let mut received: u64 = 0;

        use std::io::Write;
        while let Some(chunk) = resp
            .chunk()
            .await
            .map_err(|_| AppError::browser_download_failed("다운로드 전송 중 오류가 발생했습니다."))?
        {
            if cancel_flag.load(Ordering::SeqCst) {
                drop(file);
                let _ = std::fs::remove_file(&safe_path);
                return Err(AppError::browser_download_failed("다운로드가 취소되었습니다."));
            }
            file.write_all(&chunk)
                .map_err(|_| AppError::browser_download_failed("파일 기록 중 오류가 발생했습니다."))?;
            received += chunk.len() as u64;
            on_progress(received, total_bytes);
        }

        Ok(received)
    }

    async fn open_file(&self, path: &Path) -> AppResult<bool> {
        let safe_path = self
            .path_guard
            .ensure_writable_path(path)
            .map_err(|_| AppError::browser_download_failed("파일 경로를 확인할 수 없습니다."))?;
        if !safe_path.exists() {
            return Err(AppError::browser_download_failed(
                "다운로드된 파일이 존재하지 않습니다.",
            ));
        }

        #[cfg(windows)]
        {
            let target = safe_path.to_string_lossy().into_owned();
            shell_execute_open(&target)
                .map_err(|_| AppError::browser_download_failed("파일을 열 수 없습니다."))?;
            Ok(true)
        }
        #[cfg(not(windows))]
        {
            Err(AppError::browser_download_failed(
                "현재 환경에서는 파일 열기를 지원하지 않습니다.",
            ))
        }
    }

    async fn open_folder(&self, path: &Path) -> AppResult<bool> {
        let safe_path = self
            .path_guard
            .ensure_writable_path(path)
            .map_err(|_| AppError::browser_download_failed("폴더 경로를 확인할 수 없습니다."))?;
        if !safe_path.exists() {
            return Err(AppError::browser_download_failed(
                "다운로드된 파일이 존재하지 않습니다.",
            ));
        }

        #[cfg(windows)]
        {
            std::process::Command::new("explorer")
                .arg(format!("/select,{}", safe_path.to_string_lossy()))
                .spawn()
                .map_err(|_| AppError::browser_download_failed("저장 폴더를 열 수 없습니다."))?;
            Ok(true)
        }
        #[cfg(not(windows))]
        {
            Err(AppError::browser_download_failed(
                "현재 환경에서는 폴더 열기를 지원하지 않습니다.",
            ))
        }
    }

    async fn open_external_url(&self, url: &str) -> AppResult<bool> {
        let parsed = Url::parse(url)
            .map_err(|_| AppError::browser_invalid_url("올바르지 않은 페이지 주소입니다."))?;
        if !matches!(parsed.scheme(), "http" | "https") {
            return Err(AppError::browser_invalid_url(
                "일반 웹 주소만 외부 브라우저로 열 수 있습니다.",
            ));
        }

        #[cfg(windows)]
        {
            shell_execute_open(parsed.as_str()).map_err(|_| {
                AppError::browser_validation_failed("외부 기본 브라우저를 열 수 없습니다.")
            })?;
            Ok(true)
        }
        #[cfg(not(windows))]
        {
            Err(AppError::browser_validation_failed(
                "현재 환경에서는 외부 브라우저 열기를 지원하지 않습니다.",
            ))
        }
    }
}

#[cfg(windows)]
fn shell_execute_open(target: &str) -> Result<(), ()> {
    use windows_sys::Win32::UI::Shell::{ShellExecuteExW, SHELLEXECUTEINFOW};

    let verb: Vec<u16> = "open\0".encode_utf16().collect();
    let file: Vec<u16> = target.encode_utf16().chain(std::iter::once(0)).collect();
    let mut info: SHELLEXECUTEINFOW = unsafe { std::mem::zeroed() };
    info.cbSize = std::mem::size_of::<SHELLEXECUTEINFOW>() as u32;
    info.lpVerb = verb.as_ptr();
    info.lpFile = file.as_ptr();
    info.nShow = 1;
    // SAFETY: 셸(cmd.exe)을 거치지 않고 ShellExecuteExW로 직접 URL/파일을 열어 커맨드 인젝션을 방지합니다.
    let ok = unsafe { ShellExecuteExW(&mut info) };
    if ok != 0 {
        Ok(())
    } else {
        Err(())
    }
}

pub fn sanitize_file_name(raw: &str) -> String {
    let base = Path::new(raw)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("download.bin");
    let cleaned: String = base
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            c if c.is_control() => '_',
            other => other,
        })
        .collect();
    let trimmed = cleaned.trim_matches('.');
    if trimmed.is_empty() {
        "download.bin".to_string()
    } else {
        trimmed.to_string()
    }
}

/// 단위 테스트용 Mock 다운로드 클라이언트입니다.
pub struct MockDownloadClient {
    pub downloads_root: PathBuf,
    pub saved_files: Mutex<Vec<PathBuf>>,
    pub opened_files: Mutex<Vec<PathBuf>>,
    pub opened_folders: Mutex<Vec<PathBuf>>,
    pub opened_external_urls: Mutex<Vec<String>>,
    pub should_fail_open: bool,
}

impl MockDownloadClient {
    pub fn new(downloads_root: PathBuf) -> Self {
        Self {
            downloads_root,
            saved_files: Mutex::new(Vec::new()),
            opened_files: Mutex::new(Vec::new()),
            opened_folders: Mutex::new(Vec::new()),
            opened_external_urls: Mutex::new(Vec::new()),
            should_fail_open: false,
        }
    }
}

#[async_trait]
impl DownloadClient for MockDownloadClient {
    fn resolve_download_path(&self, file_name: &str) -> AppResult<PathBuf> {
        Ok(self.downloads_root.join(sanitize_file_name(file_name)))
    }

    async fn save_bytes(&self, bytes: &[u8], save_path: &Path) -> AppResult<u64> {
        if let Ok(mut guard) = self.saved_files.lock() {
            guard.push(save_path.to_path_buf());
        }
        Ok(bytes.len() as u64)
    }

    async fn download_url(
        &self,
        url: &str,
        save_path: &Path,
        cancel_flag: Arc<AtomicBool>,
        on_progress: DownloadProgressFn,
    ) -> AppResult<u64> {
        let parsed = Url::parse(url)
            .map_err(|_| AppError::browser_invalid_url("올바르지 않은 다운로드 주소입니다."))?;
        if !matches!(parsed.scheme(), "http" | "https") {
            return Err(AppError::browser_invalid_url(
                "지원하지 않는 다운로드 주소 형식입니다.",
            ));
        }
        if cancel_flag.load(Ordering::SeqCst) {
            return Err(AppError::browser_download_failed("다운로드가 취소되었습니다."));
        }
        on_progress(512, Some(1024));
        on_progress(1024, Some(1024));
        if let Ok(mut guard) = self.saved_files.lock() {
            guard.push(save_path.to_path_buf());
        }
        Ok(1024)
    }

    async fn open_file(&self, path: &Path) -> AppResult<bool> {
        if self.should_fail_open {
            return Err(AppError::browser_download_failed("파일을 열 수 없습니다."));
        }
        if let Ok(mut guard) = self.opened_files.lock() {
            guard.push(path.to_path_buf());
        }
        Ok(true)
    }

    async fn open_folder(&self, path: &Path) -> AppResult<bool> {
        if self.should_fail_open {
            return Err(AppError::browser_download_failed("저장 폴더를 열 수 없습니다."));
        }
        if let Ok(mut guard) = self.opened_folders.lock() {
            guard.push(path.to_path_buf());
        }
        Ok(true)
    }

    async fn open_external_url(&self, url: &str) -> AppResult<bool> {
        let parsed = Url::parse(url)
            .map_err(|_| AppError::browser_invalid_url("올바르지 않은 페이지 주소입니다."))?;
        if !matches!(parsed.scheme(), "http" | "https") {
            return Err(AppError::browser_invalid_url(
                "일반 웹 주소만 외부 브라우저로 열 수 있습니다.",
            ));
        }
        if let Ok(mut guard) = self.opened_external_urls.lock() {
            guard.push(parsed.to_string());
        }
        Ok(true)
    }
}

#[cfg(test)]
mod tests {
    use super::{sanitize_file_name, DownloadClient, SystemDownloadClient};
    use crate::clients::filesystem::PathGuard;
    use std::path::PathBuf;

    #[tokio::test]
    async fn 시스템_다운로드_경로가드_및_삭제된파일_실패처리를_검증한다() {
        let base = std::env::temp_dir().join(format!("glance-dl-test-{}", uuid::Uuid::new_v4()));
        let downloads_dir = base.join("downloads");
        let guard = PathGuard::new(base.join("appdata"), Some(downloads_dir.clone()));
        let Ok(client) = SystemDownloadClient::new(guard, downloads_dir.clone()) else {
            panic!("클라이언트 생성 실패");
        };

        assert_eq!(sanitize_file_name("../../evil:name?.txt"), "evil_name_.txt");

        let outside = PathBuf::from("C:/Windows/System32/evil.exe");
        assert!(client.save_bytes(b"data", &outside).await.is_err());

        let missing = downloads_dir.join("deleted.bin");
        let open_err = client.open_file(&missing).await;
        assert_eq!(
            open_err.err().map(|e| e.code),
            Some("BROWSER_TOAST_DOWNLOAD_FAILED".to_string())
        );

        let folder_err = client.open_folder(&missing).await;
        assert_eq!(
            folder_err.err().map(|e| e.code),
            Some("BROWSER_TOAST_DOWNLOAD_FAILED".to_string())
        );

        let _ = std::fs::remove_dir_all(&base);
    }
}
