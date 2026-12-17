use serde::{Deserialize, Serialize};
use std::fmt;

use super::logger::mask_sensitive;

/// Tauri IPC 커맨드 표준 에러 응답 구조체입니다.
/// 프론트엔드 `shared/api`가 `code`의 UX 태그(`_MODAL_`, `_TOAST_`, `AI_INLINE_`)를 기준으로 UI를 분기합니다.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppError {
    pub code: String,
    pub message: String,
}

pub type AppResult<T> = std::result::Result<T, AppError>;

impl AppError {
    /// 민감 정보를 마스킹한 뒤 표준 에러를 생성합니다.
    pub fn new(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            code: code.into(),
            message: mask_sensitive(&message.into()),
        }
    }

    pub fn db_init_failed(detail: impl AsRef<str>) -> Self {
        let _ = detail.as_ref();
        Self::new(
            "SYSTEM_MODAL_DB_INIT_FAILED",
            "데이터베이스를 초기화할 수 없습니다. 앱 데이터 경로 권한을 확인한 뒤 다시 실행해 주세요.",
        )
    }

    pub fn keychain_unavailable() -> Self {
        Self::new(
            "SETTINGS_MODAL_KEYCHAIN_UNAVAILABLE",
            "시스템 자격 증명 저장소에 접근할 수 없어 암호화된 로컬 파일 저장소로 전환합니다.",
        )
    }

    pub fn connection_failed(reason: impl Into<String>) -> Self {
        Self::new("SETTINGS_TOAST_CONNECTION_FAILED", reason)
    }

    pub fn validation_failed(reason: impl Into<String>) -> Self {
        Self::new("SETTINGS_TOAST_VALIDATION_FAILED", reason)
    }

    pub fn security_validation_failed(reason: impl Into<String>) -> Self {
        Self::new("SECURITY_TOAST_VALIDATION_FAILED", reason)
    }

    pub fn security_forbidden_tool(reason: impl Into<String>) -> Self {
        Self::new("SECURITY_TOAST_FORBIDDEN_TOOL", reason)
    }

    pub fn internal_toast(reason: impl Into<String>) -> Self {
        Self::new("SYSTEM_TOAST_INTERNAL_ERROR", reason)
    }

    pub fn browser_invalid_url(reason: impl Into<String>) -> Self {
        Self::new("BROWSER_TOAST_INVALID_URL", reason)
    }

    pub fn browser_webview_crash(reason: impl Into<String>) -> Self {
        Self::new("BROWSER_MODAL_WEBVIEW_CRASH", reason)
    }

    pub fn browser_validation_failed(reason: impl Into<String>) -> Self {
        Self::new("BROWSER_TOAST_VALIDATION_FAILED", reason)
    }

    pub fn browser_download_failed(reason: impl Into<String>) -> Self {
        Self::new("BROWSER_TOAST_DOWNLOAD_FAILED", reason)
    }

    pub fn ai_validation_failed(reason: impl Into<String>) -> Self {
        Self::new("AI_TOAST_VALIDATION_FAILED", reason)
    }

    pub fn security_blocked_domain(reason: impl Into<String>) -> Self {
        Self::new("SECURITY_TOAST_BLOCKED_DOMAIN", reason)
    }

    pub fn ai_inline_unauthorized() -> Self {
        Self::new(
            "AI_INLINE_UNAUTHORIZED",
            "인증 정보가 올바르지 않습니다. 설정에서 키를 확인해 주세요.",
        )
    }

    pub fn ai_inline_rate_limited() -> Self {
        Self::new(
            "AI_INLINE_RATE_LIMITED",
            "요청 한도에 도달했습니다. 잠시 후 다시 시도해 주세요.",
        )
    }

    pub fn ai_inline_timeout() -> Self {
        Self::new(
            "AI_INLINE_TIMEOUT",
            "응답 시간이 초과되었습니다. 다시 시도해 주세요.",
        )
    }

    pub fn ai_inline_context_exceeded() -> Self {
        Self::new(
            "AI_INLINE_CONTEXT_EXCEEDED",
            "페이지 내용이 너무 길어 처리할 수 없습니다. 새 대화를 시작해 주세요.",
        )
    }

    pub fn ai_inline_max_steps_reached(message: impl Into<String>) -> Self {
        Self::new("AI_INLINE_MAX_STEPS_REACHED", message)
    }

    pub fn ai_inline_tool_failed(message: impl Into<String>) -> Self {
        Self::new("AI_INLINE_TOOL_FAILED", message)
    }
}

impl fmt::Display for AppError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "[{}] {}", self.code, self.message)
    }
}

impl std::error::Error for AppError {}

#[cfg(test)]
mod tests {
    use super::AppError;

    #[test]
    fn 에러_직렬화시_camel_case_형식과_민감정보_마스킹을_준수한다() {
        let err = AppError::connection_failed("키 오류: apiKey=sk-secret99999999");
        let json = serde_json::to_string(&err).unwrap_or_default();

        assert!(json.contains("\"code\":\"SETTINGS_TOAST_CONNECTION_FAILED\""));
        assert!(json.contains("\"message\":"));
        assert!(!json.contains("sk-secret99999999"));
        assert!(json.contains("***"));
    }
}
