use super::{build_cosmetic_adblock_css, should_block_request};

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

    // 네이버 핵심 정적 CSS/JS는 차단하지 않고 실제 광고 엔드포인트만 차단한다
    assert!(!should_block_request(
        "https://pm.pstatic.net/resources/css/main.75076f66.css",
        "www.naver.com",
        true,
        &exceptions
    ));
    assert!(!should_block_request(
        "https://pm.pstatic.net/resources/js/main.928ed9db.js",
        "www.naver.com",
        true,
        &exceptions
    ));
    assert!(should_block_request(
        "https://doubleclick.net/ads/js/banner.js",
        "www.naver.com",
        true,
        &exceptions
    ));
}

#[test]
fn 국내_기사_광고망_도메인_및_경로_차단과_코스메틱_css_분기를_검증한다() {
    let exceptions = vec!["allowed-news.co.kr".to_string()];

    // 국내 광고망 도메인 차단
    for url in [
        "https://api.dable.io/widgets/render",
        "https://adfit.kakao.com/sdk/ba.min.js",
        "https://cdn.enliple.com/script/mobon.js",
        "https://ad.chosun.com/banner/top.js",
        "https://nv.veta.naver.com/fxshow?su=SU1000",
    ] {
        assert!(
            should_block_request(url, "www.chosun.com", true, &exceptions),
            "국내 광고망 URL이 차단되어야 합니다: {url}"
        );
    }

    // /kas/static/ 등 광고 경로 차단 및 정상 기사 본문 비차단
    assert!(should_block_request(
        "https://t1.daumcdn.net/kas/static/ba.min.js",
        "www.hani.co.kr",
        true,
        &exceptions
    ));
    assert!(!should_block_request(
        "https://www.chosun.com/national/article-12345.html",
        "www.chosun.com",
        true,
        &exceptions
    ));

    // 예외 도메인 등록 시 네트워크 차단 해제 + 코스메틱 CSS 미주입
    assert!(!should_block_request(
        "https://api.dable.io/widgets/render",
        "allowed-news.co.kr",
        true,
        &exceptions
    ));
    assert!(build_cosmetic_adblock_css(true, "www.chosun.com", &exceptions).is_some());
    assert!(build_cosmetic_adblock_css(true, "allowed-news.co.kr", &exceptions).is_none());
    assert!(build_cosmetic_adblock_css(false, "www.chosun.com", &exceptions).is_none());

    // 유튜브 광고 통계/추적 경로 차단 및 정상 시청 URL 비차단
    assert!(should_block_request(
        "https://www.youtube.com/api/stats/ads?adformat=1",
        "www.youtube.com",
        true,
        &exceptions
    ));
    assert!(should_block_request(
        "https://www.youtube.com/ptracking?video_id=abc",
        "www.youtube.com",
        true,
        &exceptions
    ));
    assert!(!should_block_request(
        "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        "www.youtube.com",
        true,
        &exceptions
    ));
}

#[test]
fn zero_alloc_domain_matching_rejects_partial_suffix_false_positives() {
    let exceptions = vec!["allowed.example.com".to_string()];

    // 정확 일치 및 점(.) 경계 서브도메인만 차단
    assert!(should_block_request(
        "https://doubleclick.net/pixel.gif",
        "news.example.com",
        true,
        &exceptions
    ));
    assert!(should_block_request(
        "https://ad.doubleclick.net/pixel.gif",
        "news.example.com",
        true,
        &exceptions
    ));
    // 접미사가 우연히 겹치는 무관한 도메인은 차단하지 않음
    assert!(!should_block_request(
        "https://notdoubleclick.net/app.js",
        "news.example.com",
        true,
        &exceptions
    ));
    assert!(!should_block_request(
        "https://fakedable.io/bundle.js",
        "news.example.com",
        true,
        &exceptions
    ));
    // 예외 도메인도 점(.) 경계 없는 유사 호스트를 오탐 허용하지 않음
    assert!(should_block_request(
        "https://api.dable.io/widgets/render",
        "notallowed.example.com",
        true,
        &exceptions
    ));
    assert!(!should_block_request(
        "https://api.dable.io/widgets/render",
        "sub.allowed.example.com",
        true,
        &exceptions
    ));
}

#[test]
fn youtube_cosmetic_css_is_scoped_to_youtube_and_respects_exceptions() {
    let no_exceptions: Vec<String> = vec![];
    let yt_exceptions = vec!["youtube.com".to_string()];

    // youtube.com 및 서브도메인에는 :has() 빈 래퍼 제거 + 행 당김 CSS가 포함된다.
    let yt_css = build_cosmetic_adblock_css(true, "www.youtube.com", &no_exceptions)
        .expect("www.youtube.com 코스메틱 CSS가 반환되어야 합니다.");
    assert!(yt_css.contains("ytd-rich-item-renderer:has(ytd-ad-slot-renderer, ytd-in-feed-ad-layout-renderer)"));
    assert!(yt_css.contains("ytd-rich-section-renderer:has(ytd-ad-slot-renderer, ytd-statement-banner-renderer, ytd-brand-video-shelf-renderer)"));
    assert!(yt_css.contains("#masthead-ad"));
    assert!(yt_css.contains("ytd-companion-slot-renderer"));
    assert!(yt_css.contains("ytd-engagement-panel-section-list-renderer[target-id=\"engagement-panel-ads\"]"));
    assert!(yt_css.contains("ytd-rich-grid-row > #contents"));
    assert!(yt_css.contains("display: contents !important"));

    let mobile_yt_css = build_cosmetic_adblock_css(true, "m.youtube.com", &no_exceptions)
        .expect("m.youtube.com 코스메틱 CSS가 반환되어야 합니다.");
    assert!(mobile_yt_css.contains("ytd-rich-item-renderer:has("));

    // 타 도메인에는 유튜브 전용 :has() 셀렉터가 포함되지 않는다.
    let news_css = build_cosmetic_adblock_css(true, "www.chosun.com", &no_exceptions)
        .expect("일반 도메인 코스메틱 CSS가 반환되어야 합니다.");
    assert!(!news_css.contains("ytd-rich-item-renderer:has("));
    assert!(!news_css.contains("#masthead-ad"));
    assert!(!news_css.contains("ytd-rich-grid-row"));

    // 예외 도메인 등록 또는 광고 차단 OFF 시에는 미주입(None)된다.
    assert!(build_cosmetic_adblock_css(true, "www.youtube.com", &yt_exceptions).is_none());
    assert!(build_cosmetic_adblock_css(false, "www.youtube.com", &no_exceptions).is_none());
}
