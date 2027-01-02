use super::{
    resolve_navigation_input, BrowserService, FocusedPane, MockBrowserEventEmitter,
};
use crate::clients::webview::{
    HistoryAction, MockWebviewController, ViewportBounds, WebviewRuntimeHooks,
};
use crate::domains::browser::repository::BrowserRepository;
use crate::shared::db::init_in_memory_pool;
use std::sync::Arc;

async fn create_test_browser() -> Option<(
    BrowserService,
    BrowserRepository,
    Arc<MockWebviewController>,
    Arc<MockBrowserEventEmitter>,
)> {
    let pool = init_in_memory_pool().await.ok()?;
    let repo = BrowserRepository::new(pool.clone());
    let webview = Arc::new(MockWebviewController::default());
    let emitter = Arc::new(MockBrowserEventEmitter::default());
    let service = BrowserService::new(
        BrowserRepository::new(pool),
        Arc::clone(&webview) as Arc<dyn crate::clients::webview::WebviewController>,
        Arc::clone(&emitter) as Arc<dyn super::BrowserEventEmitter>,
    );
    Some((service, repo, webview, emitter))
}

#[test]
fn url_판별_및_비허용_스킴_차단이_동작한다() {
    assert_eq!(
        resolve_navigation_input("glance://settings", "google"),
        Ok("glance://settings".to_string())
    );
    assert_eq!(
        resolve_navigation_input("example.com", "google"),
        Ok("https://example.com/".to_string())
    );
    assert_eq!(
        resolve_navigation_input("글랜스 브라우저", "google"),
        Ok("https://www.google.com/search?q=%EA%B8%80%EB%9E%9C%EC%8A%A4+%EB%B8%8C%EB%9D%BC%EC%9A%B0%EC%A0%80".to_string())
    );

    let invalid = resolve_navigation_input("javascript:alert(1)", "google");
    assert!(invalid.is_err());
    if let Err(err) = invalid {
        assert_eq!(err.code, "BROWSER_TOAST_INVALID_URL");
    }
}

#[tokio::test]
#[ignore = "화면 분할(2-Pane) 임시 비활성화 (추후 재개 시 활성화)"]
async fn 이분할_최소폭_가드_및_포커스_전환이_동작한다() {
    let Some((service, repo, webview, _)) = create_test_browser().await else {
        panic!("브라우저 테스트 서비스 생성 실패");
    };

    let Ok(tab1) = repo.create_tab("https://one.example.com", "One", true).await else {
        panic!("탭1 생성 실패");
    };
    let Ok(tab2) = repo.create_tab("https://two.example.com", "Two", false).await else {
        panic!("탭2 생성 실패");
    };

    assert!(service.activate_tab(&tab1.id).await.is_ok());
    assert!(service
        .set_viewport_bounds(ViewportBounds {
            x: 0.0,
            y: 0.0,
            width: 1000.0,
            height: 700.0,
        })
        .await
        .is_ok());

    // 극단적 비율(0.1) 요청 시 최소 폭 320px 가드로 클램핑
    let split = service
        .set_split_view(true, Some(tab2.id.clone()), Some(FocusedPane::Right), Some(0.1))
        .await;
    assert!(split.is_ok());
    let Ok(split) = split else { return };
    assert_eq!(split.focused_pane, FocusedPane::Right);
    assert!(split.split_ratio >= 0.32);

    let left_entry = webview.get_entry(&tab1.id);
    let right_entry = webview.get_entry(&tab2.id);
    assert!(left_entry.and_then(|e| e.bounds).is_some_and(|b| b.width >= 320.0));
    assert!(right_entry.and_then(|e| e.bounds).is_some_and(|b| b.width >= 320.0));
}

#[tokio::test]
async fn 미니_프리뷰_생성_닫기_승격_및_가시성_제어가_동작한다() {
    let Some((service, repo, webview, _)) = create_test_browser().await else {
        panic!("브라우저 테스트 서비스 생성 실패");
    };

    let opened = service.open_preview("https://preview.example.com").await;
    assert!(opened.is_ok());
    let Ok((preview_id, _)) = opened else { return };
    assert!(webview.get_entry(&preview_id).is_some_and(|e| e.visible));

    let promoted = service.promote_preview().await;
    assert!(promoted.is_ok());
    assert!(webview.get_entry(&preview_id).is_none());

    let Ok(glance_tab) = repo.create_tab("glance://settings", "설정", false).await else {
        panic!("내부 탭 생성 실패");
    };
    assert!(service.activate_tab(&glance_tab.id).await.is_ok());
    assert!(webview
        .get_entry(&glance_tab.id)
        .map(|e| !e.visible)
        .unwrap_or(true));
}

#[tokio::test]
async fn 인페이지_번역_토글_왕복_및_타임아웃_콜백이_동작한다() {
    let Some((service, repo, webview, emitter)) = create_test_browser().await else {
        panic!("브라우저 테스트 서비스 생성 실패");
    };

    let Ok(tab) = repo.create_tab("https://example.org/docs", "Docs", true).await else {
        panic!("탭 생성 실패");
    };
    assert!(service.activate_tab(&tab.id).await.is_ok());

    let translated = service.toggle_translate(&tab.id).await;
    assert_eq!(translated, Ok(("https://example.org/docs".to_string(), true)));

    let restored = service.toggle_translate(&tab.id).await;
    assert_eq!(restored, Ok(("https://example.org/docs".to_string(), false)));

    assert!(service.history_action(&tab.id, HistoryAction::Reload).await.is_ok());
    assert_eq!(
        webview.get_entry(&tab.id).and_then(|e| e.last_history_action),
        Some(HistoryAction::Reload)
    );

    service.schedule_navigation_timeout(&tab.id, "https://slow.example.com", 0);
    tokio::time::sleep(tokio::time::Duration::from_millis(30)).await;
    let has_timeout_msg = emitter
        .navigations
        .lock()
        .map(|v| v.iter().any(|n| n.error_message.is_some()))
        .unwrap_or(false);
    assert!(has_timeout_msg);
}

#[tokio::test]
async fn 로드_완료시_타임아웃이_취소되고_크래시_보고시_이벤트가_발행된다() {
    let Some((service, repo, _, emitter)) = create_test_browser().await else {
        panic!("브라우저 테스트 서비스 생성 실패");
    };
    let Ok(tab) = repo.create_tab("https://fast.example.com", "Fast", true).await else {
        panic!("탭 생성 실패");
    };

    service.schedule_navigation_timeout(&tab.id, "https://fast.example.com", 1);
    service.on_navigation_finished(&tab.id, "https://fast.example.com");
    let finished_ok = emitter
        .navigations
        .lock()
        .map(|v| v.iter().any(|n| !n.is_loading && n.error_message.is_none()))
        .unwrap_or(false);
    assert!(finished_ok);

    service.on_webview_crash(&tab.id, "renderer crashed");
    let crash_ok = emitter
        .crashes
        .lock()
        .map(|v| v.iter().any(|c| c.tab_id == tab.id))
        .unwrap_or(false);
    assert!(crash_ok);
}

#[tokio::test]
#[ignore = "화면 분할(2-Pane) 임시 비활성화 (추후 재개 시 활성화)"]
async fn 육백사십픽셀_미만_이분할_가드_및_가시성_프리뷰닫기_번역거부를_검증한다() {
    let Some((service, repo, webview, emitter)) = create_test_browser().await else {
        panic!("브라우저 테스트 서비스 생성 실패");
    };
    let Ok(tab1) = repo.create_tab("https://a.example.com", "A", true).await else {
        panic!("탭1 생성 실패");
    };
    let Ok(tab2) = repo.create_tab("https://b.example.com", "B", false).await else {
        panic!("탭2 생성 실패");
    };
    let Ok(glance_tab) = repo.create_tab("glance://downloads", "다운로드", false).await else {
        panic!("내부 탭 생성 실패");
    };

    assert!(service.activate_tab(&tab1.id).await.is_ok());

    // 동일 탭 분할 및 미존재 탭 분할 거부
    assert!(service
        .set_split_view(true, Some(tab1.id.clone()), None, None)
        .await
        .is_err());
    assert!(service
        .set_split_view(true, Some("missing-id".to_string()), None, None)
        .await
        .is_err());

    // 정상 2분할 후 640px 미만으로 축소하면 우측 웹뷰 숨김
    assert!(service
        .set_split_view(true, Some(tab2.id.clone()), Some(FocusedPane::Right), Some(0.5))
        .await
        .is_ok());
    assert!(service
        .set_viewport_bounds(ViewportBounds {
            x: 0.0,
            y: 0.0,
            width: 500.0,
            height: 700.0,
        })
        .await
        .is_ok());
    assert!(webview.get_entry(&tab2.id).is_some_and(|e| !e.visible));

    // 640px 이상 복귀 시 우측 웹뷰 재표시
    assert!(service
        .set_viewport_bounds(ViewportBounds {
            x: 0.0,
            y: 0.0,
            width: 1000.0,
            height: 700.0,
        })
        .await
        .is_ok());
    assert!(webview.get_entry(&tab2.id).is_some_and(|e| e.visible));

    // 우클릭 액션 화이트리스트 검증 및 포커스 패널(tab2) 타겟팅
    assert!(service
        .dispatch_context_menu_action(None, "unknown_action", None, None)
        .is_err());
    assert!(service
        .dispatch_context_menu_action(None, "split_view", None, None)
        .is_ok());
    let right_targeted = emitter
        .context_actions
        .lock()
        .map(|v| v.last().is_some_and(|a| a.tab_id == tab2.id))
        .unwrap_or(false);
    assert!(right_targeted);

    // 모달 오버레이·리더 모드 가시성 전환/복원 및 close_tab 시 리더 상태 원자적 해제 검증
    assert!(service.set_modal_overlay_open(true).await.is_ok());
    assert!(webview.get_entry(&tab1.id).is_some_and(|e| !e.visible));
    assert!(service.set_modal_overlay_open(false).await.is_ok());
    assert!(webview.get_entry(&tab1.id).is_some_and(|e| e.visible));

    assert!(service.set_reader_open(Some(tab1.id.clone())).await.is_ok());
    assert!(webview.get_entry(&tab1.id).is_some_and(|e| !e.visible));
    // 다른 탭 활성화 시 리더 상태 자동 해제 및 새 탭 노출
    assert!(service.activate_tab(&tab2.id).await.is_ok());
    assert!(webview.get_entry(&tab2.id).is_some_and(|e| e.visible));
    // 리더 모드 탭 닫기 시 리더 상태 자동 해제 및 다음 활성 탭 노출
    assert!(service.set_reader_open(Some(tab2.id.clone())).await.is_ok());
    assert!(webview.get_entry(&tab2.id).is_some_and(|e| !e.visible));
    assert!(service.close_tab(&tab2.id).await.is_ok());
    assert!(webview.get_entry(&tab1.id).is_some_and(|e| e.visible));

    let Ok((preview_id, _)) = service.open_preview("https://mini.example.com").await else {
        panic!("프리뷰 열기 실패");
    };
    assert_eq!(service.close_preview().await, Ok(true));
    assert!(webview.get_entry(&preview_id).is_none());

    // 비-http(s) 탭 번역 거부 검증
    let err = service.toggle_translate(&glance_tab.id).await;
    assert!(err.is_err());
    if let Err(app_err) = err {
        assert_eq!(app_err.code, "BROWSER_TOAST_INVALID_URL");
    }

    // 표준 크래시 에러 직렬화 확인
    let crash_err = crate::shared::error::AppError::browser_webview_crash("종료됨");
    assert_eq!(crash_err.code, "BROWSER_MODAL_WEBVIEW_CRASH");
}

#[tokio::test]
#[ignore = "화면 분할(2-Pane) 임시 비활성화 (추후 재개 시 활성화)"]
async fn 타임아웃_취소_비활성탭_가시성_및_동적_광고차단_직렬화를_검증한다() {
    let Some((service, repo, webview, emitter)) = create_test_browser().await else {
        panic!("브라우저 테스트 서비스 생성 실패");
    };
    let Ok(tab1) = repo.create_tab("https://left.example.com", "Left", true).await else {
        panic!("탭1 생성 실패");
    };
    let Ok(tab2) = repo.create_tab("https://right.example.com", "Right", false).await else {
        panic!("탭2 생성 실패");
    };
    let Ok(tab3) = repo.create_tab("https://bg.example.com", "Bg", false).await else {
        panic!("탭3 생성 실패");
    };

    // 1) 타임아웃 실제 취소 및 회수 검증 (on_navigation_finished / HistoryAction::Stop / on_webview_crash 각각)
    service.schedule_navigation_timeout_duration(
        &tab1.id,
        "https://left.example.com",
        std::time::Duration::from_millis(50),
    );
    assert!(service.has_pending_timeout(&tab1.id));
    service.on_navigation_finished(&tab1.id, "https://left.example.com");
    assert!(!service.has_pending_timeout(&tab1.id));

    service.schedule_navigation_timeout_duration(
        &tab1.id,
        "https://left.example.com",
        std::time::Duration::from_millis(50),
    );
    assert!(service.has_pending_timeout(&tab1.id));
    assert!(service.history_action(&tab1.id, HistoryAction::Stop).await.is_ok());
    assert!(!service.has_pending_timeout(&tab1.id));

    service.schedule_navigation_timeout_duration(
        &tab1.id,
        "https://left.example.com",
        std::time::Duration::from_millis(50),
    );
    assert!(service.has_pending_timeout(&tab1.id));
    service.on_webview_crash(&tab1.id, "crashed");
    assert!(!service.has_pending_timeout(&tab1.id));

    tokio::time::sleep(std::time::Duration::from_millis(80)).await;
    let has_err = emitter
        .navigations
        .lock()
        .map(|v| v.iter().any(|n| n.error_message.is_some()))
        .unwrap_or(true);
    assert!(!has_err);

    // 2) 비활성 탭 navigate 시 화면에 노출되지 않아야 함
    assert!(service.activate_tab(&tab1.id).await.is_ok());
    assert!(service.navigate(&tab3.id, "https://bg2.example.com").await.is_ok());
    assert!(webview.get_entry(&tab3.id).is_some_and(|e| !e.visible));

    // 3) glance://* 재탐색 시 숨김 유지 + set_modal_overlay_open(false) 호출에도 숨김 유지
    assert!(service.navigate(&tab1.id, "glance://settings").await.is_ok());
    assert!(service.set_modal_overlay_open(false).await.is_ok());
    assert!(webview.get_entry(&tab1.id).is_some_and(|e| !e.visible));

    // 4) 2분할 상태에서 640px 미만 축소 후 set_modal_overlay_open(false) 호출해도 우측 탭 미노출
    assert!(service.navigate(&tab1.id, "https://left.example.com").await.is_ok());
    assert!(service
        .set_split_view(true, Some(tab2.id.clone()), Some(FocusedPane::Right), Some(0.5))
        .await
        .is_ok());
    assert!(service
        .set_viewport_bounds(ViewportBounds {
            x: 0.0,
            y: 0.0,
            width: 500.0,
            height: 700.0,
        })
        .await
        .is_ok());
    assert!(service.set_modal_overlay_open(false).await.is_ok());
    assert!(webview.get_entry(&tab2.id).is_some_and(|e| !e.visible));

    // 5) activate_tab(tab2) 시 split_tab_id 충돌 해제
    assert!(service.activate_tab(&tab2.id).await.is_ok());

    // 6) 동적 광고 차단 갱신 및 DTO camelCase 직렬화 검증
    service.update_adblock_config(false, vec![]);
    assert!(!service.should_block_request(
        "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js",
        "news.example.com"
    ));
    service.update_adblock_config(true, vec!["news.example.com".to_string()]);
    assert!(!service.should_block_request(
        "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js",
        "news.example.com"
    ));
    assert!(service.should_block_request(
        "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js",
        "other.example.com"
    ));

    let tab_json = serde_json::to_string(&tab1).unwrap_or_default();
    assert!(tab_json.contains("\"isActive\":"));
    assert!(tab_json.contains("\"lastActiveAt\":"));

    let split_json = serde_json::to_string(&super::SplitStateDto {
        enabled: true,
        active_tab_id: Some("t1".to_string()),
        split_tab_id: Some("t2".to_string()),
        focused_pane: FocusedPane::Right,
        split_ratio: 0.5,
    })
    .unwrap_or_default();
    assert!(split_json.contains("\"activeTabId\":"));
    assert!(split_json.contains("\"splitTabId\":"));
    assert!(split_json.contains("\"focusedPane\":\"right\""));
    assert!(split_json.contains("\"splitRatio\":0.5"));

    let nav_json = serde_json::to_string(&super::NavigationUpdatedEvent {
        tab_id: "t1".to_string(),
        url: "https://example.com".to_string(),
        title: "Example".to_string(),
        is_loading: false,
        can_go_back: true,
        can_go_forward: false,
        is_translated: Some(false),
        error_message: None,
    })
    .unwrap_or_default();
    assert!(nav_json.contains("\"tabId\":"));
    assert!(nav_json.contains("\"isLoading\":"));
    assert!(nav_json.contains("\"canGoBack\":"));
    assert!(nav_json.contains("\"canGoForward\":"));

    let tab_state_json = serde_json::to_string(&super::TabStateChangedEvent {
        tab_id: "t1".to_string(),
        is_active: true,
        is_sleeping: false,
        is_pinned: false,
        is_muted: false,
        is_audible: false,
        focused_pane: Some(FocusedPane::Left),
    })
    .unwrap_or_default();
    assert!(tab_state_json.contains("\"isSleeping\":"));
    assert!(tab_state_json.contains("\"isPinned\":"));
    assert!(tab_state_json.contains("\"isMuted\":"));
    assert!(tab_state_json.contains("\"isAudible\":"));

    let crash_evt_json = serde_json::to_string(&super::WebviewCrashedEvent {
        tab_id: "t1".to_string(),
        reason: "crash".to_string(),
    })
    .unwrap_or_default();
    assert!(crash_evt_json.contains("\"tabId\":"));

    let ctx_evt_json = serde_json::to_string(&super::ContextMenuActionEvent {
        tab_id: "t1".to_string(),
        action: "new_tab".to_string(),
        link_url: Some("https://example.com".to_string()),
        image_url: None,
        origin_x: None,
        origin_y: None,
    })
    .unwrap_or_default();
    assert!(ctx_evt_json.contains("\"linkUrl\":"));

    let invalid_url_json =
        serde_json::to_string(&crate::shared::error::AppError::browser_invalid_url("오류"))
            .unwrap_or_default();
    assert!(invalid_url_json.contains("\"code\":\"BROWSER_TOAST_INVALID_URL\""));
    assert!(invalid_url_json.contains("\"message\":"));

    let crash_err_json =
        serde_json::to_string(&crate::shared::error::AppError::browser_webview_crash("종료"))
            .unwrap_or_default();
    assert!(crash_err_json.contains("\"code\":\"BROWSER_MODAL_WEBVIEW_CRASH\""));
}

#[tokio::test]
async fn 탭그룹_고정음소거_닫은탭복구_세션복원_로컬자동완성_부스트를_검증한다() {
    let Some((service, repo, webview, _)) = create_test_browser().await else {
        panic!("브라우저 테스트 서비스 생성 실패");
    };

    let Ok(group) = service.upsert_tab_group(None, "업무", "#4F46E5", Some(false)).await else {
        panic!("탭 그룹 생성 실패");
    };
    let Ok(tab1) = repo.create_tab("https://docs.example.com", "문서", true).await else {
        panic!("탭1 생성 실패");
    };
    let Ok(tab2) = repo.create_tab("https://mail.example.com", "메일", false).await else {
        panic!("탭2 생성 실패");
    };

    // 그룹 할당, 고정, 음소거
    assert!(service.assign_tab_group(&tab2.id, Some(&group.id)).await.is_ok());
    let Ok(pinned) = service.toggle_pin_tab(&tab2.id).await else {
        panic!("고정 토글 실패");
    };
    assert!(pinned.is_pinned);
    let Ok(muted) = service.toggle_mute_tab(&tab2.id).await else {
        panic!("음소거 토글 실패");
    };
    assert!(muted.is_muted);
    assert!(webview.get_entry(&tab2.id).is_none_or(|e| e.muted));

    // 닫은 탭 복구 시 메타데이터 보존
    assert!(service.close_tab(&tab2.id).await.is_ok());
    let Ok(Some(reopened)) = service.reopen_closed_tab().await else {
        panic!("닫은 탭 복구 실패");
    };
    assert_eq!(reopened.url, "https://mail.example.com");
    assert_eq!(reopened.group_id.as_deref(), Some(group.id.as_str()));
    assert!(reopened.is_pinned);
    assert!(reopened.is_muted);

    // 그룹 삭제 시 소속 탭은 group_id = None 으로 전환
    assert_eq!(service.delete_tab_group(&group.id).await, Ok(true));
    let Ok(Some(after_del)) = repo.get_tab(&reopened.id).await else {
        panic!("탭 조회 실패");
    };
    assert_eq!(after_del.group_id, None);

    // 재시작 시 비활성 탭 절전 복원
    assert!(service.restore_session_on_startup().await.is_ok());
    let Ok((tabs, _, _)) = service.get_tabs().await else {
        panic!("탭 목록 조회 실패");
    };
    assert!(tabs.iter().any(|t| t.id == tab1.id && t.is_sleeping));

    // 로컬 자동완성 및 Boosts
    assert!(service.navigate(&reopened.id, "rust async").await.is_ok());
    let Ok((inline, items)) = service.get_autocomplete("docs.example", Some(5)).await else {
        panic!("자동완성 조회 실패");
    };
    assert!(inline.is_some());
    assert!(!items.is_empty());

    let Ok(boost) = service
        .upsert_boost("example.com", "body { color: #fff; }", "", true)
        .await
    else {
        panic!("Boost 저장 실패");
    };
    assert_eq!(webview.synced_boosts.lock().map(|v| v.len()).unwrap_or(0), 1);
    assert_eq!(service.delete_boost(&boost.id).await, Ok(true));
}

#[tokio::test]
async fn 리더모드_북마크_방문기록_다운로드_커서페이지네이션을_검증한다() {
    let Some((service, repo, webview, emitter)) = create_test_browser().await else {
        panic!("브라우저 테스트 서비스 생성 실패");
    };

    let Ok(tab) = repo.create_tab("https://article.example.com", "기사", true).await else {
        panic!("탭 생성 실패");
    };
    if let Ok(mut html_map) = webview.mock_html_by_tab.lock() {
        html_map.insert(
            tab.id.clone(),
            "<html><head><title>기사 제목</title></head><body><nav>네비</nav><article><p>본문 내용입니다.</p></article></body></html>".to_string(),
        );
    }

    let Ok(reader) = service.get_reader_content(&tab.id).await else {
        panic!("리더 모드 추출 실패");
    };
    assert_eq!(reader.title, "기사 제목");
    assert!(reader.content_html.contains("본문 내용입니다."));
    assert!(!reader.content_html.contains("네비"));

    // 북마크 커서 페이지네이션
    for i in 0..3 {
        let url = format!("https://bm{i}.example.com");
        let res = service.toggle_bookmark(&url, &format!("BM {i}")).await;
        assert!(res.is_ok_and(|(added, _)| added));
    }
    let Ok(page1) = service.list_bookmarks(None, 2).await else {
        panic!("북마크 1페이지 조회 실패");
    };
    assert_eq!(page1.items.len(), 2);
    assert!(page1.has_more);
    let Ok(page2) = service.list_bookmarks(page1.next_cursor.as_deref(), 2).await else {
        panic!("북마크 2페이지 조회 실패");
    };
    assert_eq!(page2.items.len(), 1);
    assert!(!page2.has_more);

    // 페이지 저장 및 이미지 다운로드 + 이력 삭제
    let Ok(dl_page) = service.save_page(&tab.id, None, "page").await else {
        panic!("페이지 저장 실패");
    };
    assert_eq!(dl_page.status, "completed");
    let Ok(dl_img) = service
        .save_page(&tab.id, Some("https://cdn.example.com/pic.png"), "image")
        .await
    else {
        panic!("이미지 저장 실패");
    };
    assert_eq!(dl_img.status, "completed");
    assert!(emitter.download_updates.lock().map(|v| v.len()).unwrap_or(0) >= 2);
    assert_eq!(service.open_download_file(&dl_img.id).await, Ok(true));
    assert_eq!(service.open_download_folder(&dl_img.id).await, Ok(true));
    assert_eq!(service.clear_download_history(Some(&dl_img.id)).await, Ok(true));

    // 찾기, 인쇄, 외부 브라우저, 브라우징 데이터 초기화
    assert_eq!(service.find_in_page(&tab.id, "본문", Some(true)).await, Ok(true));
    assert!(emitter.find_results.lock().map(|v| v.len()).unwrap_or(0) >= 1);
    assert_eq!(service.print_page(&tab.id).await, Ok(true));
    assert_eq!(service.open_external("https://example.com").await, Ok(true));
    assert!(service.open_external("javascript:alert(1)").await.is_err());
    assert_eq!(service.clear_browsing_data(true, true, true).await, Ok(true));
}

#[tokio::test]
async fn 유닛3_예외_및_경계값_시나리오를_전수_검증한다() {
    let Some((service, repo, webview, _)) = create_test_browser().await else {
        panic!("브라우저 테스트 서비스 생성 실패");
    };

    // 1) 빈 닫은 탭 스택 -> Ok(None)
    assert_eq!(service.reopen_closed_tab().await, Ok(None));

    // 2) 비활성 탭 닫기 시 기존 활성 탭 유지 + 삭제된 그룹 탭 복구 시 group_id = None 폴백
    let Ok(group) = service.upsert_tab_group(None, "임시", "#000000", None).await else {
        panic!("그룹 생성 실패");
    };
    let Ok(active) = repo.create_tab("https://active.example.com", "활성", true).await else {
        panic!("활성 탭 생성 실패");
    };
    let Ok(bg) = repo
        .create_tab_with_meta("https://bg.example.com", "배경", Some(&group.id), false, true, false)
        .await
    else {
        panic!("배경 탭 생성 실패");
    };
    assert!(service.activate_tab(&active.id).await.is_ok());
    assert_eq!(service.close_tab(&bg.id).await, Ok(Some(active.id.clone())));
    assert_eq!(service.delete_tab_group(&group.id).await, Ok(true));
    let Ok(Some(restored)) = service.reopen_closed_tab().await else {
        panic!("복구 실패");
    };
    assert_eq!(restored.group_id, None);
    assert!(webview.get_entry(&restored.id).is_some_and(|e| e.muted));

    // 3) 우측 분할 탭 닫기 시 좌측 탭 전체 뷰포트 복원
    assert!(service
        .set_viewport_bounds(ViewportBounds {
            x: 0.0,
            y: 0.0,
            width: 1000.0,
            height: 700.0,
        })
        .await
        .is_ok());
    assert!(service.activate_tab(&active.id).await.is_ok());
    assert!(service
        .set_split_view(true, Some(restored.id.clone()), Some(FocusedPane::Left), Some(0.5))
        .await
        .is_ok());
    assert!(service.close_tab(&restored.id).await.is_ok());
    assert!(webview
        .get_entry(&active.id)
        .and_then(|e| e.bounds)
        .is_some_and(|b| (b.width - 1000.0).abs() < 0.01));

    // 4) 자동완성 빈 문자열 / 0건 경계
    assert_eq!(service.get_autocomplete("   ", Some(5)).await, Ok((None, Vec::new())));
    assert_eq!(service.get_autocomplete("no_match_xyz_999", Some(5)).await, Ok((None, Vec::new())));

    // 5) isEnabled: false Boosts 제외
    assert!(service
        .upsert_boost("disabled.example.com", "body{}", "", false)
        .await
        .is_ok());
    assert_eq!(webview.synced_boosts.lock().map(|v| v.len()).unwrap_or(99), 0);

    // 6) 리더 모드 빈 HTML 폴백 및 glance://* 거부
    let reader_empty = service.get_reader_content(&active.id).await;
    assert!(reader_empty.is_ok_and(|r| r.content_html.contains("표시할 본문 내용이 없습니다.")));
    let Ok(internal_tab) = repo.create_tab("glance://settings", "설정", false).await else {
        panic!("내부 탭 생성 실패");
    };
    assert_eq!(
        service.get_reader_content(&internal_tab.id).await.err().map(|e| e.code),
        Some("BROWSER_TOAST_INVALID_URL".to_string())
    );

    // 7) save_page 비허용 스킴 거부 및 이미 완료된 다운로드 취소 시 Ok(false)
    assert_eq!(
        service.save_page(&internal_tab.id, None, "page").await.err().map(|e| e.code),
        Some("BROWSER_TOAST_INVALID_URL".to_string())
    );
    let Ok(dl) = service.save_page(&active.id, None, "page").await else {
        panic!("저장 실패");
    };
    assert_eq!(service.cancel_download(&dl.id).await, Ok(false));

    // 8) 데이터 초기화 조합별 분리 동작
    assert_eq!(service.clear_browsing_data(true, false, false).await, Ok(true));
    assert_eq!(service.clear_browsing_data(false, true, false).await, Ok(true));
    let calls = webview
        .cleared_browsing_data_calls
        .lock()
        .map(|v| v.clone())
        .unwrap_or_default();
    assert_eq!(calls, vec![(true, false), (false, true)]);
}

#[tokio::test]
async fn 유닛3_세부_경계값_업서트갱신_파일보존_세션동기화_음소거재적용을_검증한다() {
    let temp_dir =
        std::env::temp_dir().join(format!("glance-unit3-edge-{}", uuid::Uuid::new_v4()));
    let _ = std::fs::create_dir_all(&temp_dir);

    let Ok(pool) = init_in_memory_pool().await else {
        panic!("DB 생성 실패");
    };
    let repo = BrowserRepository::new(pool.clone());
    let webview = Arc::new(MockWebviewController::default());
    let emitter = Arc::new(MockBrowserEventEmitter::default());
    let dl_client = Arc::new(crate::clients::download::MockDownloadClient::new(
        temp_dir.clone(),
    ));
    let service = BrowserService::new_with_deps(
        BrowserRepository::new(pool),
        Arc::clone(&webview) as Arc<dyn crate::clients::webview::WebviewController>,
        Arc::clone(&emitter) as Arc<dyn super::BrowserEventEmitter>,
        dl_client,
        Arc::new(crate::domains::context::service::ContextReaderService::new()),
        crate::domains::browser::adblock::AdblockConfigStore::default(),
    );

    // 1) restore_session_on_startup 직후 splitState.activeTabId 복원 + 음소거 절전 탭 activate_tab 재적용
    let Ok(tab_a) = repo
        .create_tab_with_meta("https://a.example.com", "A", None, false, false, true)
        .await
    else {
        panic!("탭 A 생성 실패");
    };
    let Ok(tab_b) = repo
        .create_tab_with_meta("https://b.example.com", "B", None, false, true, false)
        .await
    else {
        panic!("탭 B 생성 실패");
    };
    assert!(service.restore_session_on_startup().await.is_ok());
    let Ok((tabs_after_boot, _, split_after_boot)) = service.get_tabs().await else {
        panic!("부팅 후 탭 조회 실패");
    };
    assert_eq!(split_after_boot.active_tab_id.as_deref(), Some(tab_a.id.as_str()));
    assert!(tabs_after_boot.iter().any(|t| t.id == tab_b.id && t.is_sleeping));

    assert!(service.activate_tab(&tab_b.id).await.is_ok());
    assert!(webview.get_entry(&tab_b.id).is_some_and(|e| e.muted));

    // 2) 동일 domainPattern upsert_boost 재호출 시 UNIQUE 충돌 없이 갱신
    assert!(service
        .upsert_boost("same.example.com", "body{color:red;}", "", true)
        .await
        .is_ok());
    let Ok(updated_boost) = service
        .upsert_boost("same.example.com", "body{color:blue;}", "", true)
        .await
    else {
        panic!("동일 도메인 Boost 갱신 실패");
    };
    assert_eq!(updated_boost.custom_css, "body{color:blue;}");
    assert_eq!(service.list_boosts().await.map(|v| v.len()), Ok(1));

    // 3) 자동완성 빈 문자열 및 limit 0 / 대용량 경계
    assert_eq!(service.get_autocomplete("", Some(0)).await, Ok((None, Vec::new())));
    let Ok((_, items_capped)) = service.get_autocomplete("example.com", Some(0)).await else {
        panic!("limit 0 자동완성 실패");
    };
    assert!(items_capped.len() <= 1);
    let Ok((_, items_large)) = service.get_autocomplete("example.com", Some(500)).await else {
        panic!("대용량 limit 자동완성 실패");
    };
    assert!(items_large.len() <= 20);

    // 4) clear_download_history 시 DB 레코드만 삭제되고 실제 OS 파일은 잔존함 검증
    let real_file = temp_dir.join("keep-me.txt");
    assert!(std::fs::write(&real_file, b"hello").is_ok());
    let Ok(dl_rec) = repo
        .create_download(
            Some(&tab_a.id),
            "https://example.com/keep-me.txt",
            "keep-me.txt",
            &real_file.to_string_lossy(),
        )
        .await
    else {
        panic!("다운로드 레코드 생성 실패");
    };
    assert_eq!(service.clear_download_history(Some(&dl_rec.id)).await, Ok(true));
    assert!(repo.get_download(&dl_rec.id).await.is_ok_and(|o| o.is_none()));
    assert!(real_file.exists());

    // 5) clear_browsing_data(false, false, true) 시 webview 캐시/쿠키 미호출 + DB 방문 기록만 삭제
    assert!(repo.record_history_visit("https://hist.example.com", "Hist").await.is_ok());
    assert_eq!(service.clear_browsing_data(false, false, true).await, Ok(true));
    assert!(webview
        .cleared_browsing_data_calls
        .lock()
        .map(|v| v.is_empty())
        .unwrap_or(false));
    assert!(service
        .list_history(None, None, 10)
        .await
        .is_ok_and(|p| p.items.is_empty()));

    let _ = std::fs::remove_dir_all(&temp_dir);
}

#[tokio::test]
#[ignore = "화면 분할(2-Pane) 임시 비활성화 (추후 재개 시 활성화)"]
async fn 에이전트_switch_tab_2분할_포커스전환_및_절전탭_재로드를_검증한다() {
    let Ok(pool) = crate::shared::db::init_in_memory_pool().await else {
        panic!("인메모리 DB 생성 실패");
    };
    let repo = BrowserRepository::new(pool.clone());
    let webview = Arc::new(MockWebviewController::default());
    let emitter = Arc::new(MockBrowserEventEmitter::default());
    let service = BrowserService::new(
        BrowserRepository::new(pool),
        Arc::clone(&webview) as Arc<dyn super::WebviewController>,
        Arc::clone(&emitter) as Arc<dyn super::BrowserEventEmitter>,
    );

    let Ok(left_tab) = repo.create_tab("https://left.example.com", "왼쪽", true).await else {
        panic!("왼쪽 탭 생성 실패");
    };
    let Ok(right_tab) = repo.create_tab("https://right.example.com", "오른쪽", false).await else {
        panic!("오른쪽 탭 생성 실패");
    };
    assert!(repo.set_tab_sleeping(&right_tab.id, true).await.is_ok());
    assert!(service.activate_tab(&left_tab.id).await.is_ok());
    assert!(service
        .set_split_view(true, Some(right_tab.id.clone()), Some(FocusedPane::Left), None)
        .await
        .is_ok());

    let Ok(switched) = service.switch_tab_for_agent(&right_tab.id).await else {
        panic!("switch_tab_for_agent 실패");
    };
    assert!(!switched.is_sleeping);
    assert!(emitter
        .tab_states
        .lock()
        .map(|v| v.last().is_some_and(|e| {
            e.tab_id == right_tab.id && e.focused_pane == Some(FocusedPane::Right)
        }))
        .unwrap_or(false));
}

#[tokio::test]
async fn 웹뷰_크래시_보고시_등록된_크래시_훅과_이벤트가_동시에_호출된다() {
    let Some((service, _, _, emitter)) = create_test_browser().await else {
        panic!("브라우저 테스트 서비스 생성 실패");
    };
    let captured_tab: Arc<std::sync::Mutex<Option<String>>> = Arc::new(std::sync::Mutex::new(None));
    let captured_clone = Arc::clone(&captured_tab);
    service.set_crash_hook(Arc::new(move |tab_id| {
        if let Ok(mut g) = captured_clone.lock() {
            *g = Some(tab_id.to_string());
        }
    }));

    service.report_webview_crash("tab-crash-1", "process_terminated");

    assert_eq!(
        captured_tab.lock().ok().and_then(|g| g.clone()),
        Some("tab-crash-1".to_string())
    );
    assert!(emitter
        .crashes
        .lock()
        .map(|v| v.iter().any(|e| e.tab_id == "tab-crash-1" && e.reason == "process_terminated"))
        .unwrap_or(false));
}

#[tokio::test]
async fn create_tab과_about_blank_및_신규_웹뷰_navigate가_정상_동작한다() {
    let Some((service, _, webview, _)) = create_test_browser().await else {
        panic!("브라우저 테스트 서비스 생성 실패");
    };

    let Ok(blank_tab) = service.create_tab(None, None, Some(true)).await else {
        panic!("create_tab(None) 실패");
    };
    assert_eq!(blank_tab.url, "about:blank");
    assert!(blank_tab.is_active);
    // about:blank는 셸 렌더링 페이지로 취급되어 자식 웹뷰를 띄우지 않음
    assert!(webview
        .webviews
        .lock()
        .map(|m| !m.contains_key(&blank_tab.id))
        .unwrap_or(false));

    // 외부 URL 이동 시 신규 웹뷰를 생성하고 URL을 설정함
    let Ok(resolved) = service
        .navigate(&blank_tab.id, "https://example.com/start")
        .await
    else {
        panic!("외부 URL navigate 실패");
    };
    assert_eq!(resolved, "https://example.com/start");
    assert!(webview
        .webviews
        .lock()
        .map(|m| m
            .get(&blank_tab.id)
            .is_some_and(|w| w.url == "https://example.com/start" && w.visible))
        .unwrap_or(false));

    // 기존 웹뷰가 있을 때 다른 URL로 이동 시 URL이 갱신됨
    let Ok(next_url) = service
        .navigate(&blank_tab.id, "https://example.com/next")
        .await
    else {
        panic!("기존 웹뷰 navigate 실패");
    };
    assert_eq!(next_url, "https://example.com/next");
    assert!(webview
        .webviews
        .lock()
        .map(|m| m
            .get(&blank_tab.id)
            .is_some_and(|w| w.url == "https://example.com/next"))
        .unwrap_or(false));

    // about:blank로 이동 시 자식 웹뷰를 숨김 처리함
    let Ok(back_blank) = service.navigate(&blank_tab.id, "about:blank").await else {
        panic!("about:blank navigate 실패");
    };
    assert_eq!(back_blank, "about:blank");
    assert!(webview
        .webviews
        .lock()
        .map(|m| m.get(&blank_tab.id).is_some_and(|w| !w.visible))
        .unwrap_or(false));
}

#[tokio::test]
async fn 리다이렉트_파생탭은_초기_뒤로가기시_닫히고_사용자_제스처_탐색후엔_이전페이지로_이동한다() {
    let Some((service, repo, _, _)) = create_test_browser().await else {
        panic!("브라우저 테스트 서비스 생성 실패");
    };

    let Ok(parent) = service
        .create_tab(Some("https://parent.example.com".to_string()), None, Some(true))
        .await
    else {
        panic!("부모 탭 생성 실패");
    };
    let Ok(derived) = service
        .create_tab(
            Some("https://ader.example.com/v1/track".to_string()),
            None,
            Some(true),
        )
        .await
    else {
        panic!("파생 탭 생성 실패");
    };
    service.record_opener_tab(&derived.id, &parent.id);

    // 사용자 제스처 없는 광고 리다이렉트 -> entries[0] 교체로 can_go_back == false 유지
    service.on_navigation_finished(&derived.id, "https://smartstore.example.com/item/1");
    assert!(service.history_action(&derived.id, HistoryAction::Back).await.is_ok());
    assert!(repo.get_tab(&derived.id).await.ok().flatten().is_none());
    assert!(repo
        .get_tab(&parent.id)
        .await
        .ok()
        .flatten()
        .is_some_and(|t| t.is_active));

    // 사용자 제스처 이후 추가 탐색 -> 첫 뒤로가기는 탭을 닫지 않고 유지
    let Ok(derived2) = service
        .create_tab(
            Some("https://smartstore.example.com/item/2".to_string()),
            None,
            Some(true),
        )
        .await
    else {
        panic!("두 번째 파생 탭 생성 실패");
    };
    service.record_opener_tab(&derived2.id, &parent.id);
    service.on_user_gesture(&derived2.id);
    service.on_navigation_finished(&derived2.id, "https://smartstore.example.com/item/3");
    assert!(service.history_action(&derived2.id, HistoryAction::Back).await.is_ok());
    assert!(repo.get_tab(&derived2.id).await.ok().flatten().is_some());

    // 일반 새 탭(opener 없음)은 뒤로가기 시 절대 닫히지 않음
    let Ok(normal) = service
        .create_tab(Some("https://normal.example.com".to_string()), None, Some(true))
        .await
    else {
        panic!("일반 탭 생성 실패");
    };
    assert!(service.history_action(&normal.id, HistoryAction::Back).await.is_ok());
    assert!(repo.get_tab(&normal.id).await.ok().flatten().is_some());

    // 부모 탭이 이미 닫힌 파생 탭도 뒤로가기 시 오류 없이 닫히고 nextActive로 전환됨
    let Ok(orphan) = service
        .create_tab(Some("https://orphan.example.com".to_string()), None, Some(true))
        .await
    else {
        panic!("고아 파생 탭 생성 실패");
    };
    service.record_opener_tab(&orphan.id, "non-existent-opener-id");
    assert!(service.history_action(&orphan.id, HistoryAction::Back).await.is_ok());
    assert!(repo.get_tab(&orphan.id).await.ok().flatten().is_none());
}

#[tokio::test]
async fn 화면_분할_임시_비활성화_시_단일_풀사이즈_상태로_정규화된다() {
    let Some((service, _, _, _)) = create_test_browser().await else {
        panic!("브라우저 테스트 서비스 생성 실패");
    };
    let Ok(t1) = service
        .create_tab(Some("https://one.example.com".to_string()), None, Some(true))
        .await
    else {
        panic!("탭 1 생성 실패");
    };
    let Ok(t2) = service
        .create_tab(Some("https://two.example.com".to_string()), None, Some(false))
        .await
    else {
        panic!("탭 2 생성 실패");
    };
    let Ok(state) = service
        .set_split_view(true, Some(t2.id.clone()), Some(FocusedPane::Right), Some(0.4))
        .await
    else {
        panic!("set_split_view 호출 실패");
    };
    assert!(!state.enabled);
    assert!(state.split_tab_id.is_none());
    assert_eq!(state.focused_pane, FocusedPane::Left);
    assert_eq!(state.active_tab_id.as_deref(), Some(t1.id.as_str()));
}

#[tokio::test]
async fn 썸네일_디스크_캐시_영속화_재로드_복원_및_닫기_초기화_정리가_동작한다() {
    let dir = std::env::temp_dir().join(format!("glance-thumb-test-{}", uuid::Uuid::new_v4()));
    let _ = std::fs::remove_dir_all(&dir);
    let pool = match crate::shared::db::init_in_memory_pool().await {
        Ok(p) => p,
        Err(_) => panic!("인메모리 DB 생성 실패"),
    };
    let repo = BrowserRepository::new(pool);
    let webview = Arc::new(MockWebviewController::default());
    let emitter = Arc::new(MockBrowserEventEmitter::default());
    let service = BrowserService::new(repo.clone(), webview, emitter)
        .with_thumbnail_cache_dir(dir.clone());

    let Ok(tab) = service
        .create_tab(Some("https://thumb.example.com".to_string()), None, Some(true))
        .await
    else {
        panic!("탭 생성 실패");
    };
    // 최소 유효 JPEG 헤더 바이트 저장
    super::persist_thumbnail_to_disk(&dir, &tab.id, &[0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10]);
    let Ok(thumbs) = service.get_tab_thumbnails().await else {
        panic!("썸네일 조회 실패");
    };
    assert!(thumbs
        .get(&tab.id)
        .is_some_and(|u| u.starts_with("data:image/jpeg;base64,")));

    // 손상 파일 안전 폴백 확인
    let Ok(bad_tab) = service
        .create_tab(Some("https://bad.example.com".to_string()), None, Some(false))
        .await
    else {
        panic!("두 번째 탭 생성 실패");
    };
    super::persist_thumbnail_to_disk(&dir, &bad_tab.id, b"corrupt-data");
    let Ok(thumbs2) = service.get_tab_thumbnails().await else {
        panic!("썸네일 조회 실패");
    };
    assert!(!thumbs2.contains_key(&bad_tab.id));

    // close_tab 시 해당 디스크 캐시 삭제 확인
    let _ = service.close_tab(&tab.id).await;
    assert!(!dir.join(format!("{}.jpg", tab.id)).exists());

    // 데이터 초기화 시 디렉토리 일괄 정리 확인
    super::persist_thumbnail_to_disk(&dir, &bad_tab.id, &[0xFF, 0xD8, 0xFF, 0xE0]);
    let _ = service.clear_browsing_data(false, true, false).await;
    assert!(!dir.join(format!("{}.jpg", bad_tab.id)).exists());
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test]
async fn 리더_모드_상태_갱신_및_다른_탭_전환_시_자동_해제를_검증한다() {
    let Some((service, _repo, _webview, _emitter)) = create_test_browser().await else {
        panic!("서비스 초기화 실패");
    };
    let Ok(t1) = service
        .create_tab(Some("https://example.com/1".to_string()), None, Some(true))
        .await
    else {
        panic!("탭1 생성 실패");
    };
    let Ok(t2) = service
        .create_tab(Some("https://example.com/2".to_string()), None, Some(false))
        .await
    else {
        panic!("탭2 생성 실패");
    };

    let Ok(_) = service.set_reader_open(Some(t1.id.clone())).await else {
        panic!("리더 모드 설정 실패");
    };
    assert_eq!(service.get_reader_tab_id(), Some(t1.id.clone()));

    let Ok(_) = service.activate_tab(&t2.id).await else {
        panic!("탭2 전환 실패");
    };
    assert_eq!(service.get_reader_tab_id(), None);
}

#[tokio::test]
async fn 북마크_토글_시_브로드캐스트가_발행되고_내부_페이지는_차단된다() {
    let Some((service, _repo, _webview, emitter)) = create_test_browser().await else {
        panic!("서비스 초기화 실패");
    };
    assert!(service.toggle_bookmark("glance://settings", "설정").await.is_err());

    let Ok((added, _)) = service.toggle_bookmark("https://example.com/bm", "BM").await else {
        panic!("북마크 추가 실패");
    };
    assert!(added);
    let Ok((removed, _)) = service.toggle_bookmark("https://example.com/bm", "BM").await else {
        panic!("북마크 해제 실패");
    };
    assert!(!removed);
    let count = emitter
        .bookmarks_changed_count
        .lock()
        .map(|g| *g)
        .unwrap_or(0);
    assert_eq!(count, 2);
}

#[tokio::test]
async fn 내부_페이지에서_외부_url_이동_시_웹뷰가_즉시_다시_표시된다() {
    let Some((service, _repo, webview, _emitter)) = create_test_browser().await else {
        panic!("테스트 브라우저 초기화 실패");
    };
    let Ok(tab) = service
        .create_tab(Some("glance://settings".to_string()), None, Some(true))
        .await
    else {
        panic!("내부 탭 생성 실패");
    };

    // 리더 모드가 켜져 있던 상태에서도 외부 URL 이동 시 해제되고 웹뷰가 표시되어야 함
    let _ = service.set_reader_open(Some(tab.id.clone())).await;
    let Ok(navigated) = service.navigate(&tab.id, "https://example.com").await else {
        panic!("외부 URL 이동 실패");
    };
    assert_eq!(navigated, "https://example.com/");

    let guard = match service.state.lock() {
        Ok(g) => g,
        Err(_) => panic!("상태 락 실패"),
    };
    assert!(guard.reader_tab_id.is_none());
    assert!(guard.webview_visible);
    drop(guard);

    let entry = webview.get_entry(&tab.id);
    assert_eq!(entry.map(|e| e.visible), Some(true));
}

#[tokio::test]
async fn 히스토리_없음_가드_및_미니프리뷰_비사용자_팝업_차단_판별이_동작한다() {
    let Some((service, _repo, _webview, _emitter)) = create_test_browser().await else {
        panic!("테스트 브라우저 초기화 실패");
    };
    let Ok(parent) = service
        .create_tab(Some("https://example.com".to_string()), None, Some(true))
        .await
    else {
        panic!("부모 탭 생성 실패");
    };

    // 1) 일반 탭에 히스토리가 없으면 뒤로/앞으로 무시(Ok(false))
    assert_eq!(service.history_action(&parent.id, HistoryAction::Back).await, Ok(false));
    assert_eq!(service.history_action(&parent.id, HistoryAction::Forward).await, Ok(false));

    // 2) WebView2 네이티브 히스토리 동기화 반영
    service.on_history_state_changed(&parent.id, true, false);
    assert_eq!(service.history_action(&parent.id, HistoryAction::Back).await, Ok(true));
    assert_eq!(service.history_action(&parent.id, HistoryAction::Forward).await, Ok(false));

    // 3) 파생 탭은 히스토리가 없어도 부모 탭 복귀를 위해 Back 허용
    let Ok(child) = service
        .create_tab(Some("https://example.org".to_string()), None, Some(true))
        .await
    else {
        panic!("파생 탭 생성 실패");
    };
    service.record_opener_tab(&child.id, &parent.id);
    assert_eq!(service.history_action(&child.id, HistoryAction::Back).await, Ok(true));

    // 4) 미니 프리뷰 비사용자 자동 팝업 차단 판별
    assert!(crate::clients::webview::should_block_non_user_preview_popup(
        "preview-123",
        false
    ));
    assert!(!crate::clients::webview::should_block_non_user_preview_popup(
        "preview-123",
        true
    ));
    assert!(!crate::clients::webview::should_block_non_user_preview_popup(
        "tab-123",
        false
    ));
}

#[tokio::test]
async fn 크로미움_북마크_폴더_평탄화_url_필터링_및_중복_건너뛰기가_동작한다() {
    use crate::domains::browser::importer::parse_chromium_bookmarks;

    let Some((service, _repo, _webview, _emitter)) = create_test_browser().await else {
        panic!("테스트 브라우저 초기화 실패");
    };
    // 기존 북마크 1건 시드
    let _ = service.toggle_bookmark("https://dup.example.com/page", "기존").await;

    let raw_bookmarks = r#"{
      "roots": {
        "bookmark_bar": {
          "type": "folder",
          "children": [
            { "type": "url", "name": "중복", "url": "https://dup.example.com/page", "date_added": "13348540800000000" },
            {
              "type": "folder",
              "name": "개발",
              "children": [
                { "type": "url", "name": "", "url": "https://rust-lang.org", "date_added": "13348540800000000" },
                { "type": "url", "name": "내부", "url": "chrome://settings" },
                { "type": "url", "name": "JS", "url": "javascript:alert(1)" }
              ]
            }
          ]
        },
        "other": {
          "type": "folder",
          "children": [
            { "type": "url", "name": "기타", "url": "http://example.org/docs" }
          ]
        },
        "synced": { "type": "folder", "children": [] }
      }
    }"#;

    let parsed = parse_chromium_bookmarks(raw_bookmarks);
    let Ok(items) = parsed else {
        panic!("북마크 파싱 실패");
    };
    assert_eq!(items.len(), 3);
    assert_eq!(items[1].title, "https://rust-lang.org");

    let base = std::env::temp_dir().join(format!("glance-imp-bm-{}", uuid::Uuid::new_v4()));
    let profile_dir = base.join("Google").join("Chrome").join("User Data").join("Default");
    let _ = std::fs::create_dir_all(&profile_dir);
    let _ = std::fs::write(profile_dir.join("Bookmarks"), raw_bookmarks);

    let res = service
        .import_browser_data_from_base(
            &base,
            crate::domains::browser::importer::BrowserImportRequest {
                browser_id: "chrome".to_string(),
                profile_dir: "Default".to_string(),
                import_bookmarks: true,
                import_history: false,
            },
        )
        .await;
    let _ = std::fs::remove_dir_all(&base);
    let Ok(res) = res else {
        panic!("북마크 가져오기 실패");
    };
    assert_eq!(res.bookmarks_imported, 2);
    assert_eq!(res.bookmarks_skipped, 1);
}

#[tokio::test]
async fn webkit_타임스탬프_변환_경로탈출_차단_및_임시_sqlite_방문기록_병합이_동작한다() {
    use crate::domains::browser::importer::{
        resolve_profile_path, webkit_micros_to_rfc3339, BrowserImportRequest,
    };
    use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};

    // 1) WebKit 타임스탬프 변환: 2024-01-01T00:00:00Z = Unix 1704067200s
    let webkit_2024 = (1_704_067_200i64 + 11_644_473_600i64) * 1_000_000i64;
    let iso = webkit_micros_to_rfc3339(webkit_2024);
    assert!(iso.starts_with("2024-01-01T00:00:00"));
    assert!(!webkit_micros_to_rfc3339(0).is_empty());

    // 2) 경로 탈출 차단
    let base = std::env::temp_dir().join(format!("glance-imp-hist-{}", uuid::Uuid::new_v4()));
    assert!(resolve_profile_path(&base, "chrome", "../Windows").is_err());
    assert!(resolve_profile_path(&base, "chrome", "Profile 1/../../evil").is_err());
    assert!(resolve_profile_path(&base, "unknown", "Default").is_err());

    // 3) 임시 Chromium History SQLite 픽스처 생성 및 업서트 병합 검증
    let Some((service, repo, _webview, _emitter)) = create_test_browser().await else {
        panic!("테스트 브라우저 초기화 실패");
    };
    let _ = repo.record_history_visit("https://merge.example.com", "기존 제목").await;

    let profile_dir = base.join("Microsoft").join("Edge").join("User Data").join("Default");
    let _ = std::fs::create_dir_all(&profile_dir);
    let hist_db_path = profile_dir.join("History");
    let opts = SqliteConnectOptions::new()
        .filename(&hist_db_path)
        .create_if_missing(true);
    let Ok(pool) = SqlitePoolOptions::new().max_connections(1).connect_with(opts).await else {
        panic!("임시 History DB 생성 실패");
    };
    let _ = sqlx::query(
        "CREATE TABLE urls (id INTEGER PRIMARY KEY, url TEXT, title TEXT, visit_count INTEGER, last_visit_time INTEGER)",
    )
    .execute(&pool)
    .await;

    let recent_webkit = (chrono::Utc::now().timestamp() - 60 + 11_644_473_600i64) * 1_000_000i64;
    let _ = sqlx::query(
        "INSERT INTO urls (url, title, visit_count, last_visit_time) VALUES
         ('https://merge.example.com', '새 제목', 7, ?),
         ('https://new-site.example.org', '새 사이트', 3, ?),
         ('edge://settings', '내부', 2, ?)",
    )
    .bind(recent_webkit)
    .bind(recent_webkit)
    .bind(recent_webkit)
    .execute(&pool)
    .await;
    pool.close().await;

    let res = service
        .import_browser_data_from_base(
            &base,
            BrowserImportRequest {
                browser_id: "edge".to_string(),
                profile_dir: "Default".to_string(),
                import_bookmarks: false,
                import_history: true,
            },
        )
        .await;
    let _ = std::fs::remove_dir_all(&base);
    let Ok(res) = res else {
        panic!("방문 기록 가져오기 실패");
    };
    assert_eq!(res.history_imported, 2);

    let listed = repo.list_history(None, None, 20).await;
    let Ok(page) = listed else {
        panic!("방문 기록 조회 실패");
    };
    let merged = page
        .items
        .iter()
        .find(|h| h.url == "https://merge.example.com");
    assert_eq!(merged.map(|h| h.visit_count), Some(7));
}

#[tokio::test]
async fn ai_popup_세션_초기url_상속_재사용_승격_및_닫기_정리가_동작한다() {
    let Some((service, repo, webview, _)) = create_test_browser().await else {
        panic!("테스트 브라우저 초기화 실패");
    };
    let Ok(main_tab) = service
        .create_tab(Some("https://news.example.com/1".to_string()), None, Some(true))
        .await
    else {
        panic!("메인 탭 생성 실패");
    };

    // 1) blocked domain이면 about:blank 폴백, 허용 도메인이면 활성 탭 URL 상속
    let Ok(sess_blank) = service
        .open_ai_popup(None, &["news.example.com".to_string()])
        .await
    else {
        panic!("차단 도메인 폴백 팝업 오픈 실패");
    };
    assert_eq!(sess_blank.url, "about:blank");
    assert!(sess_blank.popup_webview_id.starts_with("ai-popup-"));
    assert_eq!(service.close_ai_popup().await, Ok(true));

    let Ok(sess) = service.open_ai_popup(None, &[]).await else {
        panic!("상속 팝업 오픈 실패");
    };
    assert_eq!(sess.url, "https://news.example.com/1");
    assert!(service.state.lock().ok().is_some_and(|g| g.effective_webview_visible()));

    // 2) 재사용 시 기존 URL 유지, 명시 URL 전달 시 해당 URL로 이동
    let Ok(reused) = service.open_ai_popup(None, &[]).await else {
        panic!("팝업 재사용 실패");
    };
    assert_eq!(reused.popup_webview_id, sess.popup_webview_id);
    assert_eq!(reused.url, "https://news.example.com/1");

    let Ok(navigated) = service
        .open_ai_popup(Some("https://shop.example.com/item"), &[])
        .await
    else {
        panic!("팝업 이동 실패");
    };
    assert_eq!(navigated.url, "https://shop.example.com/item");

    // 3) 승격 시 main 새 탭 생성 및 팝업 정리
    let Ok(promoted) = service.promote_ai_popup().await else {
        panic!("팝업 승격 실패");
    };
    assert_eq!(promoted.url, "https://shop.example.com/item");
    assert!(service.get_ai_popup_state().is_none());
    assert!(repo.get_tab(&main_tab.id).await.ok().flatten().is_some());
    assert!(webview
        .webviews
        .lock()
        .map(|m| !m.contains_key(&sess.popup_webview_id))
        .unwrap_or(false));
}

#[tokio::test]
async fn 기존_tabs_테이블_무중단_마이그레이션과_방문스택_저장복원을_검증한다() {
    let pool = sqlx::sqlite::SqlitePoolOptions::new()
        .max_connections(1)
        .connect("sqlite::memory:")
        .await
        .expect("인메모리 DB 생성 실패");

    // 3개 신규 컬럼이 없는 구버전 tabs 테이블 시뮬레이션
    sqlx::query(
        "CREATE TABLE tabs (
            id TEXT PRIMARY KEY,
            group_id TEXT NULL,
            url TEXT NOT NULL,
            title TEXT NOT NULL,
            order_index INTEGER NOT NULL DEFAULT 0,
            is_active INTEGER NOT NULL DEFAULT 0,
            is_sleeping INTEGER NOT NULL DEFAULT 0,
            is_pinned INTEGER NOT NULL DEFAULT 0,
            is_muted INTEGER NOT NULL DEFAULT 0,
            last_active_at TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )",
    )
    .execute(&pool)
    .await
    .expect("구버전 tabs 테이블 생성 실패");

    sqlx::query(
        "INSERT INTO tabs (id, url, title, order_index, is_active, is_sleeping, is_pinned, is_muted, last_active_at, created_at, updated_at)
         VALUES ('t-old', 'https://legacy.example.com', '구버전', 0, 1, 0, 0, 0, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')",
    )
    .execute(&pool)
    .await
    .expect("구버전 row 삽입 실패");

    crate::shared::db::ensure_tabs_nav_history_columns(&pool)
        .await
        .expect("무중단 마이그레이션 실패");
    // 중복 실행 시에도 안전해야 함
    crate::shared::db::ensure_tabs_nav_history_columns(&pool)
        .await
        .expect("멱등 마이그레이션 실패");

    let repo = BrowserRepository::new(pool.clone());
    repo.update_tab_nav_history("t-old", r#"["https://a.com","https://legacy.example.com"]"#, 1)
        .await
        .expect("스택 저장 실패");

    let tab = repo.get_tab("t-old").await.expect("조회 실패").expect("탭 없음");
    assert_eq!(tab.nav_index, 1);
    assert_eq!(
        tab.nav_entries_json,
        r#"["https://a.com","https://legacy.example.com"]"#
    );

    // 손상 JSON 폴백 검증
    let fallback = super::NavHistoryState::from_persisted("https://fallback.com", "{broken", 99);
    assert_eq!(fallback.entries, vec!["https://fallback.com".to_string()]);
    assert_eq!(fallback.index, 0);
    assert!(!fallback.native_synced);
}

#[test]
fn 방문스택_50개_상한_트리밍과_인덱스_보정을_검증한다() {
    let mut state = super::NavHistoryState::with_initial("https://example.com/0");
    for i in 1..=60 {
        state.mark_user_gesture();
        state.record_navigation_finished(&format!("https://example.com/{i}"));
    }
    assert_eq!(state.entries.len(), 50);
    assert_eq!(state.entries.first().map(String::as_str), Some("https://example.com/11"));
    assert_eq!(state.entries.last().map(String::as_str), Some("https://example.com/60"));
    assert_eq!(state.index, 49);

    // 복원 시에도 50개 초과 데이터 트리밍 + 인덱스 보정 확인
    let over: Vec<String> = (0..55).map(|i| format!("https://over.example/{i}")).collect();
    let json = serde_json::to_string(&over).expect("직렬화 실패");
    let restored = super::NavHistoryState::from_persisted("https://over.example/10", &json, 10);
    assert_eq!(restored.entries.len(), 50);
    assert_eq!(restored.entries.first().map(String::as_str), Some("https://over.example/5"));
    assert_eq!(restored.index, 5);
}

#[tokio::test]
async fn 재부팅_복원후_가상_뒤로앞으로가기시_can_go_back_오염없이_스택을_유지한다() {
    let pool = init_in_memory_pool().await.expect("DB 초기화 실패");
    let repo = BrowserRepository::new(pool);
    let tab = repo
        .create_tab("https://c.example.com", "C", true)
        .await
        .expect("탭 생성 실패");
    repo.update_tab_nav_history(
        &tab.id,
        r#"["https://a.example.com","https://b.example.com","https://c.example.com"]"#,
        2,
    )
    .await
    .expect("스택 저장 실패");

    // 재부팅 시뮬레이션: 새 BrowserService 인스턴스에서 복원
    let webview = Arc::new(MockWebviewController::default());
    let emitter = Arc::new(MockBrowserEventEmitter::default());
    let service = BrowserService::new(
        repo.clone(),
        Arc::clone(&webview) as Arc<dyn crate::clients::webview::WebviewController>,
        Arc::clone(&emitter) as Arc<dyn super::BrowserEventEmitter>,
    );
    service.restore_session_on_startup().await.expect("복원 실패");

    // 1) 복원 직후 C(index=2): back=true, forward=false
    let (_, _, _) = service.get_tabs().await.expect("get_tabs 실패");
    let (back0, fwd0) = service
        .nav_history
        .lock()
        .map(|g| g.get(&tab.id).map(|h| (h.can_go_back(), h.can_go_forward())))
        .ok()
        .flatten()
        .unwrap_or((false, false));
    assert!(back0 && !fwd0);

    // 2) C -> B 가상 뒤로가기 (WebView2 native go_back 미호출, navigate 사용)
    assert_eq!(service.history_action(&tab.id, HistoryAction::Back).await, Ok(true));
    // WebView2가 잘못된 HistoryChanged(canGoBack=true, canGoForward=false)를 쏴도 무시되어야 함
    service.on_history_state_changed(&tab.id, true, false);
    service.on_navigation_finished(&tab.id, "https://b.example.com");

    let (back1, fwd1, idx1, len1) = service
        .nav_history
        .lock()
        .ok()
        .and_then(|g| g.get(&tab.id).map(|h| (h.can_go_back(), h.can_go_forward(), h.index, h.entries.len())))
        .unwrap_or((false, false, 99, 0));
    assert!(back1 && fwd1);
    assert_eq!(idx1, 1);
    assert_eq!(len1, 3);

    // 3) B -> A 가상 뒤로가기
    assert_eq!(service.history_action(&tab.id, HistoryAction::Back).await, Ok(true));
    service.on_navigation_finished(&tab.id, "https://a.example.com");
    let (back2, fwd2, idx2) = service
        .nav_history
        .lock()
        .ok()
        .and_then(|g| g.get(&tab.id).map(|h| (h.can_go_back(), h.can_go_forward(), h.index)))
        .unwrap_or((true, false, 99));
    assert!(!back2 && fwd2);
    assert_eq!(idx2, 0);

    // 4) A -> B -> C 가상 앞으로가기
    assert_eq!(service.history_action(&tab.id, HistoryAction::Forward).await, Ok(true));
    service.on_navigation_finished(&tab.id, "https://b.example.com");
    assert_eq!(service.history_action(&tab.id, HistoryAction::Forward).await, Ok(true));
    service.on_navigation_finished(&tab.id, "https://c.example.com");

    let (back3, fwd3, idx3) = service
        .nav_history
        .lock()
        .ok()
        .and_then(|g| g.get(&tab.id).map(|h| (h.can_go_back(), h.can_go_forward(), h.index)))
        .unwrap_or((false, true, 99));
    assert!(back3 && !fwd3);
    assert_eq!(idx3, 2);
}

#[tokio::test]
async fn 재부팅_복원시_사라진_부모탭의_opener_tab_id는_안전하게_무시된다() {
    let pool = init_in_memory_pool().await.expect("DB 초기화 실패");
    let repo = BrowserRepository::new(pool);
    let child = repo
        .create_tab("https://child.example.com", "파생", true)
        .await
        .expect("탭 생성 실패");
    repo.update_tab_opener(&child.id, Some("missing-parent-id"))
        .await
        .expect("opener 저장 실패");

    let webview = Arc::new(MockWebviewController::default());
    let emitter = Arc::new(MockBrowserEventEmitter::default());
    let service = BrowserService::new(
        repo.clone(),
        Arc::clone(&webview) as Arc<dyn crate::clients::webview::WebviewController>,
        Arc::clone(&emitter) as Arc<dyn super::BrowserEventEmitter>,
    );
    service.restore_session_on_startup().await.expect("복원 실패");

    let has_opener = service
        .opener_tabs
        .lock()
        .map(|g| g.contains_key(&child.id))
        .unwrap_or(true);
    assert!(!has_opener);
    assert_eq!(service.history_action(&child.id, HistoryAction::Back).await, Ok(false));
    assert!(repo.get_tab(&child.id).await.ok().flatten().is_some());
}

#[tokio::test]
async fn create_tab_with_opener_파생탭은_부모_탭_바로_뒤에_삽입된다() {
    let pool = init_in_memory_pool().await.expect("DB 초기화 실패");
    let repo = BrowserRepository::new(pool);
    let tab1 = repo
        .create_tab("https://one.example.com", "1번", true)
        .await
        .expect("1번 탭 생성 실패");
    let tab2 = repo
        .create_tab("https://two.example.com", "2번", false)
        .await
        .expect("2번 탭 생성 실패");

    let webview = Arc::new(MockWebviewController::default());
    let emitter = Arc::new(MockBrowserEventEmitter::default());
    let service = BrowserService::new(
        repo.clone(),
        Arc::clone(&webview) as Arc<dyn crate::clients::webview::WebviewController>,
        Arc::clone(&emitter) as Arc<dyn super::BrowserEventEmitter>,
    );

    let child = service
        .create_tab_with_opener(
            Some("https://child.example.com".to_string()),
            None,
            Some(true),
            Some(&tab1.id),
        )
        .await
        .expect("파생 탭 생성 실패");

    let ordered_ids: Vec<String> = repo
        .list_tabs()
        .await
        .expect("탭 목록 조회 실패")
        .into_iter()
        .map(|t| t.id)
        .collect();
    assert_eq!(ordered_ids, vec![tab1.id, child.id, tab2.id]);
}

#[tokio::test]
async fn on_page_title_updated_spa_url_변경_시_히스토리_스택에_적재된다() {
    use crate::clients::webview::WebviewRuntimeHooks;

    let pool = init_in_memory_pool().await.expect("DB 초기화 실패");
    let repo = BrowserRepository::new(pool);
    let tab = repo
        .create_tab("https://www.youtube.com/", "YouTube", true)
        .await
        .expect("탭 생성 실패");

    let webview = Arc::new(MockWebviewController::default());
    let emitter = Arc::new(MockBrowserEventEmitter::default());
    let service = BrowserService::new(
        repo.clone(),
        Arc::clone(&webview) as Arc<dyn crate::clients::webview::WebviewController>,
        Arc::clone(&emitter) as Arc<dyn super::BrowserEventEmitter>,
    );
    service.restore_session_on_startup().await.expect("복원 실패");

    service.on_user_gesture(&tab.id);
    service.on_page_title_updated(
        &tab.id,
        "https://www.youtube.com/watch?v=demo123",
        "테스트 영상 - YouTube",
    );
    tokio::time::sleep(std::time::Duration::from_millis(80)).await;

    let (can_back, can_forward) = {
        let hist = service.nav_history.lock().expect("nav_history 락 실패");
        let st = hist.get(&tab.id).expect("히스토리 없음");
        assert_eq!(st.entries.len(), 2);
        (st.can_go_back(), st.can_go_forward())
    };
    assert!(can_back);
    assert!(!can_forward);

    let persisted = repo
        .get_tab(&tab.id)
        .await
        .expect("탭 조회 실패")
        .expect("탭 없음");
    assert!(persisted.nav_entries_json.contains("watch?v=demo123"));
    assert_eq!(persisted.nav_index, 1);
}
