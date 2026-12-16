use std::sync::Arc;

use crate::clients::webview::{OverlayMode, WebviewController};
use crate::shared::error::{AppError, AppResult};

pub struct AiAgentService {
    webview: Arc<dyn WebviewController>,
}

impl AiAgentService {
    pub fn new(webview: Arc<dyn WebviewController>) -> Self {
        Self { webview }
    }

    pub async fn set_overlay_window(
        &self,
        mode: OverlayMode,
        opacity: Option<f64>,
    ) -> AppResult<bool> {
        if let Some(op) = opacity {
            if !(0.0..=1.0).contains(&op) {
                return Err(AppError::ai_validation_failed(
                    "오버레이 투명도는 0.0에서 1.0 사이여야 합니다.",
                ));
            }
        }
        let clamped = opacity.map(|op| op.clamp(0.10, 0.90));
        self.webview.set_overlay_window(mode, clamped).await?;
        Ok(true)
    }
}

#[cfg(test)]
mod tests {
    use super::AiAgentService;
    use crate::clients::webview::{MockWebviewController, OverlayMode};
    use std::sync::Arc;

    #[tokio::test]
    async fn 투명_오버레이_창_모드_및_불투명도_클램핑이_동작한다() {
        let webview = Arc::new(MockWebviewController::default());
        let service = AiAgentService::new(Arc::clone(&webview) as Arc<dyn crate::clients::webview::WebviewController>);

        assert_eq!(
            service
                .set_overlay_window(OverlayMode::MarkdownOverlay, Some(0.05))
                .await,
            Ok(true)
        );
        let state = webview.overlay_mode.lock().ok().and_then(|g| *g);
        assert_eq!(state, Some((OverlayMode::MarkdownOverlay, Some(0.10))));

        let invalid = service
            .set_overlay_window(OverlayMode::CommandBar, Some(1.5))
            .await;
        assert_eq!(
            invalid.err().map(|e| e.code),
            Some("AI_TOAST_VALIDATION_FAILED".to_string())
        );
    }
}
