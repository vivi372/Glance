use std::path::{Component, Path, PathBuf};

use crate::shared::error::{AppError, AppResult};

/// 앱 런타임의 파일 쓰기를 `app_data_dir` 및 OS 기본 다운로드 폴더로만 제한하는 Path Guard입니다.
#[derive(Debug, Clone)]
pub struct PathGuard {
    app_data_dir: PathBuf,
    downloads_dir: Option<PathBuf>,
}

impl PathGuard {
    pub fn new(app_data_dir: PathBuf, downloads_dir: Option<PathBuf>) -> Self {
        Self {
            app_data_dir,
            downloads_dir,
        }
    }

    pub fn app_data_dir(&self) -> &Path {
        &self.app_data_dir
    }

    /// 대상 경로가 `app_data_dir` 내부인지 검증하고 안전한 경로를 반환합니다.
    pub fn ensure_app_data_path(&self, relative_or_abs: &Path) -> AppResult<PathBuf> {
        let candidate = if relative_or_abs.is_absolute() {
            relative_or_abs.to_path_buf()
        } else {
            self.app_data_dir.join(relative_or_abs)
        };

        let normalized_target = normalize_lexical(&candidate);
        let normalized_root = normalize_lexical(&self.app_data_dir);

        if !normalized_target.starts_with(&normalized_root) {
            return Err(AppError::security_validation_failed(
                "허용되지 않은 내부 데이터 경로에는 파일을 저장할 수 없습니다.",
            ));
        }

        Ok(normalized_target)
    }

    /// 대상 경로가 `app_data_dir` 또는 OS 기본 다운로드 폴더 내부인지 검증합니다.
    pub fn ensure_writable_path(&self, target: &Path) -> AppResult<PathBuf> {
        if contains_parent_traversal(target) {
            return Err(AppError::security_validation_failed(
                "상위 경로 이동이 포함된 경로에는 파일을 저장할 수 없습니다.",
            ));
        }

        let normalized_target = normalize_lexical(target);
        let normalized_app_data = normalize_lexical(&self.app_data_dir);
        if normalized_target.starts_with(&normalized_app_data) {
            return Ok(normalized_target);
        }

        if let Some(downloads) = &self.downloads_dir {
            let normalized_downloads = normalize_lexical(downloads);
            if normalized_target.starts_with(&normalized_downloads) {
                return Ok(normalized_target);
            }
        }

        Err(AppError::security_validation_failed(
            "앱 데이터 폴더와 다운로드 폴더 외 경로에는 파일을 저장할 수 없습니다.",
        ))
    }
}

fn contains_parent_traversal(path: &Path) -> bool {
    path.components().any(|c| matches!(c, Component::ParentDir))
}

fn normalize_lexical(path: &Path) -> PathBuf {
    let mut stack: Vec<Component<'_>> = Vec::new();
    for comp in path.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                if !matches!(
                    stack.last(),
                    Some(Component::RootDir | Component::Prefix(_)) | None
                ) {
                    stack.pop();
                }
            }
            other => stack.push(other),
        }
    }
    stack.iter().collect()
}

#[cfg(test)]
mod tests {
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
}
