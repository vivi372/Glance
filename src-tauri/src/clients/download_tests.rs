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
