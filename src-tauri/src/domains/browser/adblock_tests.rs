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
