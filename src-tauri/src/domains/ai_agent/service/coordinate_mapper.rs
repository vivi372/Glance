use crate::clients::webview::{HitlCursorCoord, ViewportMetrics};

/// 비전 캡처 이미지 좌표와 WebView2 CSS 논리 좌표 간 변환을 담당하는 단일 정규화 계층입니다.
/// 2분할 확장 시 `pane_offset_x`/`pane_offset_y`를 결합할 수 있도록 구조화되어 있습니다.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CoordinateMapper {
    pub viewport_css_w: f64,
    pub viewport_css_h: f64,
    pub dpr: f64,
    pub pane_offset_x: f64,
    pub pane_offset_y: f64,
    pub capture_img_w: u32,
    pub capture_img_h: u32,
}

impl CoordinateMapper {
    /// JS `ViewportMetrics`, Rust 스크린샷 크기, 패널 오프셋(기본 0.0)으로 매퍼를 생성합니다.
    /// `viewport_metrics`가 누락된 경우 `fallback_vp`로 안전 폴백합니다.
    pub fn from_metrics(
        metrics: Option<ViewportMetrics>,
        fallback_vp: (f64, f64),
        capture_img_w: u32,
        capture_img_h: u32,
        pane_offset_x: f64,
        pane_offset_y: f64,
    ) -> (Self, bool) {
        let mut used_fallback = false;
        let (viewport_css_w, viewport_css_h, dpr) = match metrics {
            Some(m) if m.viewport_css_w > 0.0 && m.viewport_css_h > 0.0 => (
                m.viewport_css_w,
                m.viewport_css_h,
                if m.dpr > 0.0 { m.dpr } else { 1.0 },
            ),
            _ => {
                used_fallback = true;
                let w = if fallback_vp.0 > 0.0 { fallback_vp.0 } else { 1280.0 };
                let h = if fallback_vp.1 > 0.0 { fallback_vp.1 } else { 800.0 };
                (w, h, 1.0)
            }
        };
        (
            Self {
                viewport_css_w,
                viewport_css_h,
                dpr,
                pane_offset_x,
                pane_offset_y,
                capture_img_w,
                capture_img_h,
            },
            used_fallback,
        )
    }

    /// 리사이즈된 비전 캡처 이미지 픽셀 좌표를 최상위 WebView2 뷰포트 CSS 좌표로 변환하고 경계 내로 클램핑합니다.
    pub fn vision_img_to_viewport_css(&self, vx: i32, vy: i32) -> HitlCursorCoord {
        if self.capture_img_w > 0
            && self.capture_img_h > 0
            && self.viewport_css_w > 0.0
            && self.viewport_css_h > 0.0
        {
            let raw_x = (vx as f64) * self.viewport_css_w / (self.capture_img_w as f64);
            let raw_y = (vy as f64) * self.viewport_css_h / (self.capture_img_h as f64);
            let clamped_x = raw_x.clamp(0.0, (self.viewport_css_w - 1.0).max(0.0));
            let clamped_y = raw_y.clamp(0.0, (self.viewport_css_h - 1.0).max(0.0));
            return HitlCursorCoord {
                x: (clamped_x + self.pane_offset_x).round() as i32,
                y: (clamped_y + self.pane_offset_y).round() as i32,
            };
        }
        HitlCursorCoord {
            x: (vx as f64 + self.pane_offset_x).round() as i32,
            y: (vy as f64 + self.pane_offset_y).round() as i32,
        }
    }
}
