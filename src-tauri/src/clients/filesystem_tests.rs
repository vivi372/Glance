use super::PathGuard;
use std::path::PathBuf;

#[test]
fn 허용된_경로만_쓰기를_허가하고_외부_경로는_차단한다() {
    let guard = PathGuard::new(
        PathBuf::from("C:/Users/test/AppData/Roaming/Glance"),
        Some(PathBuf::from("C:/Users/test/Downloads")),
    );

    assert!(guard
        .ensure_writable_path(&PathBuf::from("C:/Users/test/AppData/Roaming/Glance/secrets.enc"))
        .is_ok());
    assert!(guard
        .ensure_writable_path(&PathBuf::from("C:/Users/test/Downloads/report.pdf"))
        .is_ok());
    assert!(guard
        .ensure_writable_path(&PathBuf::from("C:/Windows/System32/evil.dll"))
        .is_err());
    assert!(guard
        .ensure_writable_path(&PathBuf::from("C:/Users/test/Downloads/../../evil.txt"))
        .is_err());
}
