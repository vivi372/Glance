use std::sync::Arc;

use super::reader_refiner::{
    execute_refine_reader, extract_plain_text_for_refine, RefineReaderRequest,
};
use super::tests::setup_ai_harness;
use super::{AiEventEmitter, TaskControlRegistry};
use crate::clients::llm::LlmClient;

#[test]
fn extract_plain_text_for_refine_preserves_structure_and_unescapes_entities() {
    let html = "<h2>소제목 &amp; 정리</h2>\n<p>본문 &lt;테스트&gt; 내용입니다.</p>\n<blockquote>인용문</blockquote>\n<li>항목 1</li>";
    let plain = extract_plain_text_for_refine(html);
    assert!(plain.contains("## 소제목 & 정리"));
    assert!(plain.contains("본문 <테스트> 내용입니다."));
    assert!(plain.contains("> 인용문"));
    assert!(plain.contains("- 항목 1"));
}

#[tokio::test]
async fn execute_refine_reader_blocks_internal_url_and_emits_error_event() {
    let Some(h) = setup_ai_harness(0).await else {
        panic!("하네스 생성 실패");
    };
    let tab = h
        .browser_repo
        .create_tab("glance://settings", "설정", true)
        .await
        .expect("내부 탭 생성 실패");
    let controls = TaskControlRegistry::default();
    let llm_arc: Arc<dyn LlmClient> = h.llm.clone();
    let emitter_arc: Arc<dyn AiEventEmitter> = h.emitter.clone();

    let res = execute_refine_reader(
        &h.browser,
        &h.security,
        &h.settings,
        &llm_arc,
        &emitter_arc,
        &controls,
        RefineReaderRequest {
            tab_id: tab.id.clone(),
            request_id: "req-internal".to_string(),
            title: "설정".to_string(),
            byline: None,
            site_name: None,
            content_html: "<p>설정 내용</p>".to_string(),
        },
        "trace-internal",
    )
    .await;

    assert!(res.is_err());
    let errors = h.emitter.reader_refine_errors.lock().expect("lock");
    assert_eq!(errors.len(), 1);
    assert_eq!(errors[0].request_id, "req-internal");
}

#[tokio::test]
async fn execute_refine_reader_streams_chunks_and_emits_done_event() {
    let Some(h) = setup_ai_harness(0).await else {
        panic!("하네스 생성 실패");
    };
    let tab = h
        .browser_repo
        .create_tab("https://example.com/news", "원본 제목", true)
        .await
        .expect("웹 탭 생성 실패");
    h.llm.push_next_response(vec![
        "<<<TITLE>>>\n깔끔한 제목\n".to_string(),
        "<<<SUMMARY>>>\n- 요약 1\n- 요약 2\n- 요약 3\n".to_string(),
        "<<<BODY>>>\n## 본문\n내용입니다.".to_string(),
    ]);

    let controls = TaskControlRegistry::default();
    let llm_arc: Arc<dyn LlmClient> = h.llm.clone();
    let emitter_arc: Arc<dyn AiEventEmitter> = h.emitter.clone();
    let res = execute_refine_reader(
        &h.browser,
        &h.security,
        &h.settings,
        &llm_arc,
        &emitter_arc,
        &controls,
        RefineReaderRequest {
            tab_id: tab.id.clone(),
            request_id: "req-stream-1".to_string(),
            title: "원본 제목 | 예시".to_string(),
            byline: None,
            site_name: Some("example.com".to_string()),
            content_html: "<p>원본 본문입니다.</p>".to_string(),
        },
        "trace-stream-1",
    )
    .await
    .expect("스트리밍 보정 성공 기대");

    assert!(!res.used_fallback);
    let chunks = h.emitter.reader_refine_chunks.lock().expect("lock");
    assert_eq!(chunks.len(), 3);
    assert_eq!(chunks[0].trace_id, "trace-stream-1");
    let done = h.emitter.reader_refine_done.lock().expect("lock");
    assert_eq!(done.len(), 1);
    assert!(!done[0].used_fallback);
}

#[tokio::test]
async fn execute_refine_reader_respects_cancel_signal() {
    let Some(h) = setup_ai_harness(400).await else {
        panic!("하네스 생성 실패");
    };
    let tab = h
        .browser_repo
        .create_tab("https://example.com/slow", "느린 기사", true)
        .await
        .expect("웹 탭 생성 실패");
    h.llm
        .push_next_response(vec!["<<<TITLE>>>\n지연 제목".to_string()]);

    let controls = Arc::new(TaskControlRegistry::default());
    let controls_cancel = Arc::clone(&controls);
    let tab_id_cancel = tab.id.clone();
    tokio::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(60)).await;
        if let Ok(mut map) = controls_cancel.reader_refine_cancel_senders.lock() {
            if let Some(tx) = map.remove(&tab_id_cancel) {
                let _ = tx.send(true);
            }
        }
    });

    let llm_arc: Arc<dyn LlmClient> = h.llm.clone();
    let emitter_arc: Arc<dyn AiEventEmitter> = h.emitter.clone();
    let res = execute_refine_reader(
        &h.browser,
        &h.security,
        &h.settings,
        &llm_arc,
        &emitter_arc,
        &controls,
        RefineReaderRequest {
            tab_id: tab.id.clone(),
            request_id: "req-cancel".to_string(),
            title: "제목".to_string(),
            byline: None,
            site_name: None,
            content_html: "<p>본문</p>".to_string(),
        },
        "trace-cancel",
    )
    .await;

    assert!(res.is_err());
    assert_eq!(res.err().map(|e| e.code), Some("AI_INLINE_ABORTED".to_string()));
}
