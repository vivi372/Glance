use super::{ContextReaderService, MAX_READER_CHARS};

#[test]
fn 리더모드_추출시_비본문_제거_및_만2천자_상한을_준수한다() {
    let reader = ContextReaderService::new();
    let long_body = "가".repeat(13_000);
    let html = format!(
        r#"<html><head><title>테스트 글</title><meta name="author" content="홍길동"></head>
           <body><nav>메뉴 항목</nav><article><p>{long_body}</p></article><footer>푸터</footer><script>alert(1)</script></body></html>"#
    );

    let dto = reader.extract_reader_content(&html, "https://news.example.com/1");
    assert_eq!(dto.title, "테스트 글");
    assert_eq!(dto.byline.as_deref(), Some("홍길동"));
    assert_eq!(dto.site_name.as_deref(), Some("news.example.com"));
    assert!(!dto.content_html.contains("메뉴 항목"));
    assert!(!dto.content_html.contains("푸터"));
    assert!(!dto.content_html.contains("alert(1)"));
    assert!(dto.content_html.chars().count() <= MAX_READER_CHARS + 20);
}

#[test]
fn 리더모드_추출시_비시맨틱_메뉴_주석_숨김요소_링크밀도_블록을_제거한다() {
    let reader = ContextReaderService::new();
    let html = r#"
    <html>
      <head>
        <title>국민일보 단독 기사 테스트</title>
        <meta property="og:site_name" content="국민일보" />
        <meta name="author" content="김기자" />
      </head>
      <body>
        <!-- 상단 메뉴 주석 -->
        -->
        <div id="hdnav" class="hd_scroll" data-layout-area="MENU">
          <a href="/news">전체뉴스</a>
          <a href="/politics">정치</a>
          <a href="/economy">경제</a>
          <a href="/login">로그인</a>
          <a href="/logout">로그아웃</a>
        </div>
        <div class="nav gnb_wrap">
          <ul>
            <li><a href="/a">속보</a></li>
            <li><a href="/b">오피니언</a></li>
            <li><a href="/c">스포츠</a></li>
          </ul>
        </div>
        <div style="display: none">숨겨진 텍스트 노출 금지</div>
        <div aria-hidden="true">스크린리더 숨김 영역</div>
        <div class="link_cluster">
          <a href="/1">링크1</a>
          <a href="/2">링크2</a>
          <a href="/3">링크3</a>
          <a href="/4">링크4</a>
        </div>
        <div id="articleBody" class="article_body">
          <h2>핵심 기술 발표</h2>
          <p>오늘 오전 서울에서 열린 기술 컨퍼런스에서 차세대 브라우저 아키텍처가 공개되었습니다. 참석자들은 높은 관심을 보였습니다.</p>
          <p>이번 발표에서는 보안성과 렌더링 속도를 동시에 개선하는 새로운 파이프라인이 핵심 주제로 다뤄졌습니다.</p>
          <div class="recommend_list">
            <a href="/rec1">추천 기사 1</a>
            <a href="/rec2">추천 기사 2</a>
          </div>
        </div>
      </body>
    </html>
    "#;

    let dto = reader.extract_reader_content(html, "https://www.kmib.co.kr/article/view.asp?arcid=1");
    assert_eq!(dto.title, "국민일보 단독 기사 테스트");
    assert_eq!(dto.site_name.as_deref(), Some("국민일보"));
    assert_eq!(dto.byline.as_deref(), Some("김기자"));
    assert!(!dto.content_html.contains("전체뉴스"));
    assert!(!dto.content_html.contains("로그인"));
    assert!(!dto.content_html.contains("로그아웃"));
    assert!(!dto.content_html.contains("속보"));
    assert!(!dto.content_html.contains("-->"));
    assert!(!dto.content_html.contains("숨겨진 텍스트"));
    assert!(!dto.content_html.contains("스크린리더 숨김"));
    assert!(!dto.content_html.contains("추천 기사"));
    assert!(dto.content_html.contains("차세대 브라우저 아키텍처가 공개되었습니다"));
    assert!(dto.content_html.contains("보안성과 렌더링 속도를 동시에 개선하는"));
}

#[tokio::test]
async fn 절전탭_폴백_비전리사이즈_크롭_및_인메모리_썸네일_캐시를_검증한다() {
    use super::{crop_region_jpeg, resize_to_vision_jpeg, ContextService};
    use crate::clients::webview::{MockWebviewController, RawDomContext, WebviewController};
    use image::{ImageFormat, RgbaImage};
    use std::io::Cursor;
    use std::sync::Arc;

    let webview = Arc::new(MockWebviewController::default());
    let ctx = ContextService::new(Arc::clone(&webview) as Arc<dyn WebviewController>);

    // 1) 절전 탭은 웹뷰를 깨우지 않고 URL·제목만 폴백 반환
    let sleeping = ctx
        .collect_tab_context("sleep-tab", "https://sleep.example.com", "절전 탭", true)
        .await;
    assert!(sleeping.is_fallback_only);
    assert_eq!(sleeping.url, "https://sleep.example.com");
    assert!(sleeping.body_text.is_empty());

    // 2) 활성 탭 정상 수집 및 150개/12,000자 상한
    if let Ok(mut dom_map) = webview.mock_dom_by_tab.lock() {
        dom_map.insert(
            "active-tab".to_string(),
            RawDomContext {
                url: "https://active.example.com".to_string(),
                title: "활성 탭".to_string(),
                body_text: "가".repeat(13_000),
                elements: Vec::new(),
                has_sensitive_input: false,
                is_visual_limit: false,
                ..Default::default()
            },
        );
    }
    let collected = ctx
        .collect_tab_context("active-tab", "https://active.example.com", "활성 탭", false)
        .await;
    assert!(!collected.is_fallback_only);
    assert_eq!(collected.body_text.chars().count(), 12_000);

    // 3) 2000x1000 PNG -> 긴 변 1280px JPEG 80% 리사이즈 및 크롭
    let big = RgbaImage::new(2000, 1000);
    let mut png_buf = Cursor::new(Vec::new());
    assert!(big.write_to(&mut png_buf, ImageFormat::Png).is_ok());

    let Ok(resized_jpeg) = resize_to_vision_jpeg(png_buf.get_ref()) else {
        panic!("비전 리사이즈 실패");
    };
    let Ok(decoded) = image::load_from_memory(&resized_jpeg) else {
        panic!("리사이즈 이미지 디코딩 실패");
    };
    assert_eq!(decoded.width(), 1280);
    assert_eq!(decoded.height(), 640);

    let Ok(cropped) = crop_region_jpeg(png_buf.get_ref(), 100, 100, 300, 200) else {
        panic!("크롭 실패");
    };
    let Ok(crop_dec) = image::load_from_memory(&cropped) else {
        panic!("크롭 디코딩 실패");
    };
    assert_eq!((crop_dec.width(), crop_dec.height()), (300, 200));

    // 4) 인메모리 썸네일 캐시 Base64 조회
    ctx.cache_thumbnail("active-tab", resized_jpeg);
    let b64_map = ctx.get_thumbnails_base64(&["active-tab".to_string()]);
    assert!(b64_map.contains_key("active-tab"));

    // 5) 상호작용 요소 150개 상한 절단 및 짧은 텍스트 비시각 페이지 오판 방지
    let many_elements: Vec<crate::clients::webview::RawDomElement> = (0..180)
        .map(|i| crate::clients::webview::RawDomElement {
            ai_id: format!("ai-{i}"),
            tag: "button".to_string(),
            role: None,
            input_type: None,
            label: Some("버튼".to_string()),
            bounds: None,
            ..Default::default()
        })
        .collect();
    if let Ok(mut map) = webview.mock_dom_by_tab.lock() {
        map.insert(
            "cap-tab".to_string(),
            RawDomContext {
                url: "https://example.com/cap".to_string(),
                title: "상한 테스트".to_string(),
                body_text: "짧은 안내문".to_string(),
                elements: many_elements,
                has_sensitive_input: false,
                is_visual_limit: false,
                ..Default::default()
            },
        );
    }
    let cap_ctx = ctx
        .collect_tab_context("cap-tab", "https://example.com/cap", "상한 테스트", false)
        .await;
    assert_eq!(cap_ctx.elements.len(), 150);
    assert!(!cap_ctx.is_visual_limit);
}
