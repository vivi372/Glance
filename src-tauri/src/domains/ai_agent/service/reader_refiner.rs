use serde::{Deserialize, Serialize};
use std::sync::Arc;
use tokio::sync::watch;

use crate::clients::llm::{ChatPromptMessage, LlmClient, StreamChatInput, StreamFinishReason};
use crate::domains::browser::service::BrowserService;
use crate::domains::security::service::SecurityService;
use crate::domains::settings::service::{ProviderRole, SettingsService};
use crate::shared::error::{AppError, AppResult};
use crate::shared::logger::log_info;

use super::translator::{ensure_tab_web_and_safe, resolve_lightweight_translate_model};
use super::{
    AiEventEmitter, ReaderRefineChunkEvent, ReaderRefineDoneEvent, ReaderRefineErrorEvent,
    TaskControlRegistry,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RefineReaderRequest {
    pub tab_id: String,
    #[serde(default)]
    pub request_id: String,
    pub title: String,
    #[serde(default)]
    pub byline: Option<String>,
    #[serde(default)]
    pub site_name: Option<String>,
    pub content_html: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RefineReaderResponse {
    pub refined_title: String,
    pub refined_content_html: String,
    pub removed_count: usize,
    pub used_fallback: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notice: Option<String>,
}

const ALLOWED_TAGS: &[&str] = &["p", "h2", "h3", "h4", "blockquote", "li"];

fn unescape_basic_html(s: &str) -> String {
    s.replace("&nbsp;", " ")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&amp;", "&")
}

/// 리더 모드 HTML에서 허용된 블록(`p`, `h2`..`h4`, `blockquote`, `li`)의 평문 텍스트를 추출합니다.
pub(super) fn extract_plain_text_for_refine(content_html: &str) -> String {
    let mut lines = Vec::new();
    let mut pos = 0usize;
    let lower = content_html.to_ascii_lowercase();
    while let Some(rel_lt) = lower[pos..].find('<') {
        let start = pos + rel_lt;
        let Some(rel_gt) = lower[start..].find('>') else {
            break;
        };
        let open_end = start + rel_gt + 1;
        let tag_header = lower[start + 1..start + rel_gt].trim();
        let tag_name = tag_header.split_whitespace().next().unwrap_or("");
        if ALLOWED_TAGS.contains(&tag_name) && !tag_header.ends_with('/') {
            let close_pat = format!("</{tag_name}>");
            if let Some(rel_close) = lower[open_end..].find(&close_pat) {
                let close_start = open_end + rel_close;
                let inner = unescape_basic_html(content_html[open_end..close_start].trim());
                if !inner.is_empty() {
                    let prefix = match tag_name {
                        "h2" => "## ",
                        "h3" => "### ",
                        "h4" => "#### ",
                        "blockquote" => "> ",
                        "li" => "- ",
                        _ => "",
                    };
                    lines.push(format!("{prefix}{inner}"));
                }
                pos = close_start + close_pat.len();
                continue;
            }
        }
        pos = open_end;
    }
    if lines.is_empty() {
        return unescape_basic_html(content_html.trim());
    }
    lines.join("\n\n")
}

/// 리더 모드 본문을 경량 AI 모델로 실시간 스트리밍 마크다운 재구성 + 3줄 핵심 요약을 생성합니다.
#[allow(clippy::too_many_arguments)]
pub(super) async fn execute_refine_reader(
    browser: &BrowserService,
    security: &SecurityService,
    settings: &SettingsService,
    llm: &Arc<dyn LlmClient>,
    emitter: &Arc<dyn AiEventEmitter>,
    controls: &TaskControlRegistry,
    req: RefineReaderRequest,
    trace_id: &str,
) -> AppResult<RefineReaderResponse> {
    if let Err(err) = ensure_tab_web_and_safe(browser, security, &req.tab_id, "리더 모드 AI 보정").await {
        emitter.emit_reader_refine_error(ReaderRefineErrorEvent {
            request_id: req.request_id.clone(),
            tab_id: req.tab_id.clone(),
            trace_id: trace_id.to_string(),
            message: err.message.clone(),
        });
        return Err(err);
    }

    let plain_text = extract_plain_text_for_refine(&req.content_html);
    if plain_text.trim().is_empty() {
        let notice = "보정할 본문 내용이 없어 원본을 유지했습니다.".to_string();
        emitter.emit_reader_refine_done(ReaderRefineDoneEvent {
            request_id: req.request_id.clone(),
            tab_id: req.tab_id.clone(),
            trace_id: trace_id.to_string(),
            used_fallback: true,
            notice: Some(notice.clone()),
        });
        return Ok(RefineReaderResponse {
            refined_title: req.title.clone(),
            refined_content_html: req.content_html.clone(),
            removed_count: 0,
            used_fallback: true,
            notice: Some(notice),
        });
    }

    let all_settings = settings.get_all().await?;
    let provider_type = all_settings.default_provider.provider_type;
    let api_key = match settings
        .get_slot_secret(ProviderRole::Default, provider_type)
        .await?
        .filter(|k| !k.trim().is_empty())
    {
        Some(k) => k,
        None => {
            let err = AppError::ai_validation_failed(
                "리더 모드 AI 보정을 사용하려면 설정 > AI 모델에서 API 키를 먼저 등록해 주세요.",
            );
            emitter.emit_reader_refine_error(ReaderRefineErrorEvent {
                request_id: req.request_id.clone(),
                tab_id: req.tab_id.clone(),
                trace_id: trace_id.to_string(),
                message: err.message.clone(),
            });
            return Err(err);
        }
    };

    let model = resolve_lightweight_translate_model(provider_type).to_string();
    let cancel_rx = {
        let mut senders = controls
            .reader_refine_cancel_senders
            .lock()
            .map_err(|_| AppError::internal_toast("리더 보정 취소 레지스트리 락 오류"))?;
        if let Some(prev_tx) = senders.remove(&req.tab_id) {
            let _ = prev_tx.send(true);
        }
        let (tx, rx) = watch::channel(false);
        senders.insert(req.tab_id.clone(), tx);
        rx
    };

    let user_prompt = format!(
        "title: {}\nsiteName: {}\nbyline: {}\n\n[원문]\n{}",
        req.title,
        req.site_name.as_deref().unwrap_or(""),
        req.byline.as_deref().unwrap_or(""),
        plain_text
    );

    let system_prompt = r#"너는 웹기사 리더모드 실시간 마크다운 재구성 도우미다. 바깥 코드펜스(```) 없이 아래 3개 섹션 구분자 형식으로 바로 스트리밍 출력하라:

<<<TITLE>>>
(사이트명·카테고리 노이즈를 걷어낸 깔끔한 글 제목 1줄)
<<<SUMMARY>>>
- (핵심 요약 1문장)
- (핵심 요약 2문장)
- (핵심 요약 3문장)
<<<BODY>>>
(마크다운으로 재구성된 전체 본문)

[엄격 규칙]
1. 노이즈 제거: 본문과 무관한 카테고리 트리, 메뉴, 브레드크럼, 관련/인기 기사 목록, 기자 홍보, 구독·로그인 유도, 저작권/무단 전재 문구, 광고성 문단은 과감히 제거하라.
2. 본문 완전 보존: 실제 본문 정보는 절대 임의로 요약·축약·생략·왜곡하지 말고, 모든 사실·수치·인용·예시를 유지한 채 가독성 높은 마크다운(`##`/`###` 소제목, `-`/`1.` 목록, `**핵심어 강조**`, `>` 인용구, `|` 표, 코드블록)으로 구조화하라.
3. 언어 유지: 출력 언어는 반드시 원문 언어를 그대로 유지하라."#
        .to_string();

    let collected = Arc::new(std::sync::Mutex::new(String::new()));
    let collected_cb = Arc::clone(&collected);
    let emitter_cb = Arc::clone(emitter);
    let req_id_cb = req.request_id.clone();
    let tab_id_cb = req.tab_id.clone();
    let trace_id_cb = trace_id.to_string();
    let cancel_cb = cancel_rx.clone();

    let stream_res = llm
        .stream_chat(
            &StreamChatInput {
                provider_type,
                model: model.clone(),
                api_key: Some(api_key),
                system_prefix: system_prompt,
                messages: vec![ChatPromptMessage {
                    role: "user".to_string(),
                    content: user_prompt,
                }],
                vision_jpeg_base64: None,
            },
            cancel_rx.clone(),
            Arc::new(move |delta| {
                if delta.is_empty() || *cancel_cb.borrow() {
                    return;
                }
                if let Ok(mut buf) = collected_cb.lock() {
                    buf.push_str(&delta);
                }
                emitter_cb.emit_reader_refine_chunk(ReaderRefineChunkEvent {
                    request_id: req_id_cb.clone(),
                    tab_id: tab_id_cb.clone(),
                    delta: delta.to_string(),
                    trace_id: trace_id_cb.clone(),
                });
            }),
        )
        .await;

    if let Ok(mut senders) = controls.reader_refine_cancel_senders.lock() {
        senders.remove(&req.tab_id);
    }

    let finish = match stream_res {
        Ok(f) => f,
        Err(err) => {
            emitter.emit_reader_refine_error(ReaderRefineErrorEvent {
                request_id: req.request_id.clone(),
                tab_id: req.tab_id.clone(),
                trace_id: trace_id.to_string(),
                message: err.message.clone(),
            });
            return Err(err);
        }
    };

    if matches!(finish, StreamFinishReason::Aborted) || *cancel_rx.borrow() {
        return Err(AppError::new(
            "AI_INLINE_ABORTED",
            "리더 모드 AI 보정이 중단되었습니다.",
        ));
    }

    let raw_out = collected.lock().map(|g| g.clone()).unwrap_or_default();
    let used_fallback = raw_out.trim().is_empty();
    let notice = if used_fallback {
        Some("AI 응답이 비어 있어 원본을 유지했습니다.".to_string())
    } else {
        None
    };

    emitter.emit_reader_refine_done(ReaderRefineDoneEvent {
        request_id: req.request_id.clone(),
        tab_id: req.tab_id.clone(),
        trace_id: trace_id.to_string(),
        used_fallback,
        notice: notice.clone(),
    });

    log_info(
        trace_id,
        "ai_agent::reader_refiner",
        &format!(
            "리더 AI 스트리밍 보정 완료 tabId={} model={} chars={} fallback={}",
            req.tab_id,
            model,
            raw_out.chars().count(),
            used_fallback
        ),
    );

    Ok(RefineReaderResponse {
        refined_title: req.title.clone(),
        refined_content_html: if used_fallback {
            req.content_html.clone()
        } else {
            raw_out
        },
        removed_count: 0,
        used_fallback,
        notice,
    })
}
