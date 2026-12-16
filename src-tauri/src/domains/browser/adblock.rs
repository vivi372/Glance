use std::sync::{Arc, RwLock};
use url::Url;

/// 런타임에 동적으로 갱신되는 광고 차단 설정 공유 상태입니다.
#[derive(Debug, Clone)]
pub struct AdblockConfigStore {
    inner: Arc<RwLock<(bool, Vec<String>)>>,
}

impl Default for AdblockConfigStore {
    fn default() -> Self {
        Self::new(true, Vec::new())
    }
}

impl AdblockConfigStore {
    pub fn new(enabled: bool, exceptions: Vec<String>) -> Self {
        Self {
            inner: Arc::new(RwLock::new((enabled, exceptions))),
        }
    }

    pub fn update(&self, enabled: bool, exceptions: Vec<String>) {
        if let Ok(mut guard) = self.inner.write() {
            *guard = (enabled, exceptions);
        }
    }

    pub fn should_block(&self, request_url: &str, page_host: &str) -> bool {
        if let Ok(guard) = self.inner.read() {
            should_block_request(request_url, page_host, guard.0, &guard.1)
        } else {
            false
        }
    }
}

/// 내장 정적 광고 및 트래커 도메인 목록입니다.
const BLOCKED_TRACKER_DOMAINS: &[&str] = &[
    "doubleclick.net",
    "googlesyndication.com",
    "googleadservices.com",
    "google-analytics.com",
    "googletagmanager.com",
    "adservice.google.com",
    "connect.facebook.net",
    "criteo.com",
    "taboola.com",
    "outbrain.com",
    "pubmatic.com",
    "rubiconproject.com",
    "openx.net",
    "scorecardresearch.com",
    "amazon-adsystem.com",
    "adnxs.com",
];

const BLOCKED_PATH_PREFIXES: &[&str] = &["/pagead/", "/ads/js/", "/adserver/"];

/// `WebResourceRequested` 단계에서 요청 URL을 정적 광고·트래커 필터링 규칙으로 판별합니다.
pub fn should_block_request(
    request_url: &str,
    page_host: &str,
    adblock_enabled: bool,
    exceptions: &[String],
) -> bool {
    if !adblock_enabled {
        return false;
    }

    if is_host_exempt(page_host, exceptions) {
        return false;
    }

    let Ok(parsed) = Url::parse(request_url) else {
        return false;
    };
    let Some(req_host) = parsed.host_str().map(|h| h.to_ascii_lowercase()) else {
        return false;
    };

    if BLOCKED_TRACKER_DOMAINS
        .iter()
        .any(|blocked| req_host == *blocked || req_host.ends_with(&format!(".{blocked}")))
    {
        return true;
    }

    let path = parsed.path().to_ascii_lowercase();
    BLOCKED_PATH_PREFIXES
        .iter()
        .any(|prefix| path.starts_with(prefix))
}

fn is_host_exempt(page_host: &str, exceptions: &[String]) -> bool {
    let normalized = page_host.trim().to_ascii_lowercase();
    if normalized.is_empty() {
        return false;
    }

    exceptions.iter().any(|pattern| {
        let p = pattern.trim().to_ascii_lowercase();
        if p.is_empty() {
            return false;
        }
        if let Some(suffix) = p.strip_prefix("*.") {
            normalized == suffix || normalized.ends_with(&format!(".{suffix}"))
        } else {
            normalized == p || normalized.ends_with(&format!(".{p}"))
        }
    })
}

#[cfg(test)]
mod tests {
    use super::should_block_request;

    #[test]
    fn 광고_트래커_도메인을_차단하고_예외_도메인은_허용한다() {
        let exceptions = vec!["trusted.example.com".to_string()];

        assert!(should_block_request(
            "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js",
            "news.example.com",
            true,
            &exceptions
        ));

        assert!(!should_block_request(
            "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js",
            "trusted.example.com",
            true,
            &exceptions
        ));

        assert!(!should_block_request(
            "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js",
            "news.example.com",
            false,
            &exceptions
        ));

        assert!(!should_block_request(
            "https://cdn.news.example.com/app.js",
            "news.example.com",
            true,
            &exceptions
        ));
    }
}
