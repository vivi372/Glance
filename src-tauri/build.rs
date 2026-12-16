use std::path::PathBuf;

fn main() {
    // 경로에 비ASCII(한글) 문자가 포함된 환경에서도 GNU windres가 아이콘을 열 수 있도록 OUT_DIR로 복사합니다.
    let out_dir = PathBuf::from(std::env::var("OUT_DIR").unwrap_or_else(|_| ".".to_string()));
    let icon_out = out_dir.join("glance_icon.ico");
    let icon_bytes = include_bytes!("icons/icon.ico");
    let _ = std::fs::write(&icon_out, icon_bytes);

    let windows_attrs = tauri_build::WindowsAttributes::new().window_icon_path(icon_out);
    let attrs = tauri_build::Attributes::new().windows_attributes(windows_attrs);

    if let Err(err) = tauri_build::try_build(attrs) {
        panic!("tauri_build failed: {err}");
    }
}
