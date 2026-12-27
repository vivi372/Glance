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

    pub fn cosmetic_css_for_host(&self, page_host: &str) -> Option<&'static str> {
        if let Ok(guard) = self.inner.read() {
            build_cosmetic_adblock_css(guard.0, page_host, &guard.1)
        } else {
            None
        }
    }
}

/// 내장 정적 광고 및 트래커 도메인 목록입니다 (글로벌 + 국내 주요 언론사/포털 List-KR 계열).
const BLOCKED_TRACKER_DOMAINS: &[&str] = &[
    // 글로벌 광고/트래커 및 SSP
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
    "2mdn.net",
    "adroll.com",
    "adsafeprotected.com",
    "bidswitch.net",
    "casalemedia.com",
    "doubleverify.com",
    "exoclick.com",
    "indexww.com",
    "lijit.com",
    "mgid.com",
    "moatads.com",
    "popads.net",
    "propellerads.com",
    "revcontent.com",
    "sharethrough.com",
    "smartadserver.com",
    "teads.tv",
    "yieldmo.com",
    "33across.com",
    // 국내 주요 광고망 및 언론사/포털 광고 도메인
    "dable.io",
    "adfit.kakao.com",
    "ad.daum.net",
    "enliple.com",
    "megadata.co.kr",
    "mobion.net",
    "realclick.co.kr",
    "widerplanet.com",
    "targetinggates.com",
    "admixer.co.kr",
    "cauly.co.kr",
    "ednplus.com",
    "mediacategory.com",
    "veta.naver.com",
    "adcr.naver.com",
    "nv.veta.naver.com",
    "g.veta.naver.com",
    "siape.veta.naver.com",
    "acecounter.com",
    "adn.inven.co.kr",
    "adop.cc",
    "compass.adop.cc",
    "d.adop.cc",
    "ads.priel.co.kr",
    "ad.mediamixer.co.kr",
    "adinc.co.kr",
    "dreamsearch.or.kr",
    "imp.mk.co.kr",
    "ad.chosun.com",
    "ad.hani.co.kr",
    "ad.khan.co.kr",
    "ad.donga.com",
    "ad.mt.co.kr",
    "ad.hankyung.com",
    "ad.sedaily.com",
    "ad.edaily.co.kr",
    "ad.etnews.com",
    "ad.joongang.co.kr",
    "ad.yna.co.kr",
    "ad.newsis.com",
    "ad.heraldcorp.com",
    "ad.kmib.co.kr",
    "ad.seoul.co.kr",
    "ad.asiae.co.kr",
    "ad.fnnews.com",
    "ad.munhwa.com",
    "ad.dt.co.kr",
];

const BLOCKED_PATH_PATTERNS: &[&str] = &[
    "/pagead/",
    "/ads/js/",
    "/adserver/",
    "/kas/static/",
    "/adfit/",
    "/dable/",
    "/adsbygoogle",
    "/gpt/pubads",
    "/ad_banner/",
    "/banner_ad/",
    "/api/stats/ads",
    "/ptracking",
    "/get_midroll_info",
];

/// 고신뢰 광고 슬롯/위젯 숨김용 기본 코스메틱 CSS입니다.
pub const COSMETIC_ADBLOCK_CSS: &str = "\
ins.adsbygoogle, [id^=\"google_ads_iframe\"], [id^=\"div-gpt-ad\"], \
iframe[src*=\"doubleclick.net\"], iframe[src*=\"googlesyndication.com\"], \
.dable-widget, [id^=\"dablewidget_\"], iframe[src*=\"dable.io\"], \
ins.kakao_ad_area, iframe[src*=\"adfit\"], iframe[src*=\"daumcdn.net/kas\"], \
iframe[src*=\"enliple.com\"], iframe[src*=\"megadata.co.kr\"], \
iframe[src*=\"realclick.co.kr\"], iframe[src*=\"widerplanet.com\"], \
iframe[src*=\"targetinggates.com\"], iframe[src*=\"adop.cc\"], \
iframe[src*=\"criteo.com\"], iframe[src*=\"taboola.com\"], \
#taboola-below-article-thumbnails, .trc_related_container \
{ display: none !important; }";

/// 유튜브(`youtube.com`) 전용 광고 슬롯·빈 카드/배너 래퍼(`:has()`) 숨김 및 홈 피드 행 당김 코스메틱 CSS입니다.
pub const YOUTUBE_COSMETIC_ADBLOCK_CSS: &str = "\
ins.adsbygoogle, [id^=\"google_ads_iframe\"], [id^=\"div-gpt-ad\"], \
iframe[src*=\"doubleclick.net\"], iframe[src*=\"googlesyndication.com\"], \
#masthead-ad, #player-ads, \
ytd-ad-slot-renderer, ytd-banner-promo-renderer, ytd-companion-slot-renderer, \
ytd-action-companion-ad-renderer, ytd-promoted-sparkles-web-renderer, \
ytd-promoted-video-renderer, ytd-display-ad-renderer, ytd-in-feed-ad-layout-renderer, \
ytd-engagement-panel-section-list-renderer[target-id=\"engagement-panel-ads\"], \
ytd-rich-item-renderer:has(ytd-ad-slot-renderer, ytd-in-feed-ad-layout-renderer), \
ytd-rich-section-renderer:has(ytd-ad-slot-renderer, ytd-statement-banner-renderer, ytd-brand-video-shelf-renderer), \
.ytp-ad-overlay-container, .ytp-ad-message-container \
{ display: none !important; } \
ytd-rich-grid-renderer ytd-rich-grid-row, ytd-rich-grid-renderer ytd-rich-grid-row > #contents \
{ display: contents !important; }";

/// `adblock_enabled` 및 예외 도메인(`exceptions`)을 확인해 호스트별 코스메틱 CSS 반환 여부를 결정합니다.
pub fn build_cosmetic_adblock_css(
    adblock_enabled: bool,
    page_host: &str,
    exceptions: &[String],
) -> Option<&'static str> {
    if !adblock_enabled || is_host_exempt(page_host, exceptions) {
        return None;
    }
    let normalized = page_host.trim().to_ascii_lowercase();
    if domain_matches(&normalized, "youtube.com") {
        return Some(YOUTUBE_COSMETIC_ADBLOCK_CSS);
    }
    Some(COSMETIC_ADBLOCK_CSS)
}

/// 힙 할당 없이 호스트가 지정 패턴과 정확히 일치하거나 서브도메인인지 판별합니다.
fn domain_matches(host: &str, pattern: &str) -> bool {
    host == pattern
        || host
            .strip_suffix(pattern)
            .is_some_and(|prefix| prefix.ends_with('.'))
}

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
        .any(|blocked| domain_matches(&req_host, blocked))
    {
        return true;
    }

    let path = parsed.path().to_ascii_lowercase();
    BLOCKED_PATH_PATTERNS
        .iter()
        .any(|pattern| path.contains(pattern))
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
        let target = p.strip_prefix("*.").unwrap_or(&p);
        domain_matches(&normalized, target)
    })
}


#[cfg(test)]
#[path = "adblock_tests.rs"]
mod tests;
