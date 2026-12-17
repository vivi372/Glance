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
