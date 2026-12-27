use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::watch;

use crate::clients::llm::{
    ChatPromptMessage, LlmClient, StreamChatInput, EXAONE_FIXED_MODEL, ProviderType,
};
use crate::domains::browser::service::BrowserService;
use crate::domains::security::service::SecurityService;
use crate::domains::settings::service::{ProviderRole, SettingsService};
use crate::shared::error::{AppError, AppResult};
use crate::shared::logger::log_info;

use super::TaskControlRegistry;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TranslateItemInput {
    pub id: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranslateBatchRequest {
    pub tab_id: String,
    pub request_id: String,
    pub items: Vec<TranslateItemInput>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TranslateItemOutput {
    pub id: String,
    pub translated: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TranslateBatchResponse {
    pub items: Vec<TranslateItemOutput>,
}

/// 페이지 번역 전용 프로바이더별 경량 모델을 강제 매핑합니다.
pub fn resolve_lightweight_translate_model(provider: ProviderType) -> &'static str {
    match provider {
        ProviderType::Google => "gemini-3.1-flash-lite",
        ProviderType::Anthropic => "claude-haiku-5-5",
        ProviderType::Exaone => EXAONE_FIXED_MODEL,
    }
}

/// LLM 응답 문자열에서 JSON 객체(`{ "id": "번역문" }`)를 안전하게 파싱하고, 누락·실패 항목은 원문으로 폴백합니다.
pub fn parse_translate_batch_json(
    raw: &str,
    items: &[TranslateItemInput],
) -> Vec<TranslateItemOutput> {
    let trimmed = raw.trim();
    let stripped = trimmed
        .strip_prefix("```json")
        .or_else(|| trimmed.strip_prefix("```"))
        .map(|s| s.trim())
        .and_then(|s| s.strip_suffix("```"))
        .unwrap_or(trimmed)
        .trim();

    let json_slice = match (stripped.find('{'), stripped.rfind('}')) {
        (Some(start), Some(end)) if end >= start => &stripped[start..=end],
        _ => stripped,
    };

    let parsed_map = serde_json::from_str::<HashMap<String, String>>(json_slice).unwrap_or_default();
    items
        .iter()
        .map(|item| {
            let translated = parsed_map
                .get(&item.id)
                .map(|v| v.trim())
                .filter(|v| !v.is_empty())
                .map(ToString::to_string)
                .unwrap_or_else(|| item.text.clone());
            TranslateItemOutput {
                id: item.id.clone(),
                translated,
            }
        })
        .collect()
}

pub(super) async fn ensure_tab_web_and_safe(
    browser: &BrowserService,
    security: &SecurityService,
    tab_id: &str,
    feature_label: &str,
) -> AppResult<String> {
    let tab = browser
        .get_tab_by_id(tab_id)
        .await?
        .ok_or_else(|| AppError::browser_validation_failed("요청한 탭을 찾을 수 없습니다."))?;
    let lower = tab.url.trim().to_ascii_lowercase();
    if !lower.starts_with("http://") && !lower.starts_with("https://") {
        return Err(AppError::browser_invalid_url(format!(
            "일반 웹 페이지에서만 {feature_label}을(를) 사용할 수 있습니다."
        )));
    }
    match security.peek_url_collection_gate(tab_id, &tab.url).await {
        Ok(Some(reason)) => Err(AppError::validation_failed(format!(
            "보안 보호 페이지에서는 {feature_label}을(를) 사용할 수 없습니다: {reason}"
        ))),
        Ok(None) => Ok(tab.url),
        Err(err) => Err(err),
    }
}

pub(super) async fn ensure_tab_translatable(
    browser: &BrowserService,
    security: &SecurityService,
    tab_id: &str,
) -> AppResult<String> {
    ensure_tab_web_and_safe(browser, security, tab_id, "페이지 번역").await
}

pub(super) async fn execute_translate_batch(
    browser: &BrowserService,
    security: &SecurityService,
    settings: &SettingsService,
    llm: &Arc<dyn LlmClient>,
    controls: &TaskControlRegistry,
    req: TranslateBatchRequest,
) -> AppResult<TranslateBatchResponse> {
    if req.items.is_empty() {
        return Ok(TranslateBatchResponse { items: Vec::new() });
    }
    ensure_tab_translatable(browser, security, &req.tab_id).await?;

    let all_settings = settings.get_all().await?;
    let provider_type = all_settings.default_provider.provider_type;
    let api_key = settings
        .get_slot_secret(ProviderRole::Default, provider_type)
        .await?
        .filter(|k| !k.trim().is_empty())
        .ok_or_else(|| {
            AppError::ai_validation_failed(
                "페이지 번역을 사용하려면 설정 > AI 모델에서 API 키를 먼저 등록해 주세요.",
            )
        })?;

    let model = resolve_lightweight_translate_model(provider_type).to_string();
    let cancel_rx = {
        let mut senders = controls
            .translate_cancel_senders
            .lock()
            .map_err(|_| AppError::internal_toast("번역 취소 레지스트리 락 오류"))?;
        let tx = senders
            .entry(req.tab_id.clone())
            .or_insert_with(|| watch::channel(false).0);
        if *tx.borrow() {
            *tx = watch::channel(false).0;
        }
        tx.subscribe()
    };

    let mut payload_map = serde_json::Map::new();
    for item in &req.items {
        payload_map.insert(item.id.clone(), serde_json::Value::String(item.text.clone()));
    }
    let user_json = serde_json::to_string(&payload_map).unwrap_or_else(|_| "{}".to_string());

    let system_prompt = "너는 웹페이지 한국어 번역기다. 입력 JSON 객체의 각 값(value)을 자연스러운 한국어로 번역하고, 반드시 입력과 동일한 id 키를 가진 순수 JSON 객체({\"0\":\"번역문\"})만 반환해라. 설명·마크다운 코드펜스·주석은 절대 출력하지 마라. 고유명사·숫자·URL·코드 토큰은 그대로 보존해라.".to_string();

    let collected = Arc::new(std::sync::Mutex::new(String::new()));
    let collected_cb = Arc::clone(&collected);
    let _ = llm
        .stream_chat(
            &StreamChatInput {
                provider_type,
                model: model.clone(),
                api_key: Some(api_key),
                system_prefix: system_prompt,
                messages: vec![ChatPromptMessage {
                    role: "user".to_string(),
                    content: user_json,
                }],
                vision_jpeg_base64: None,
            },
            cancel_rx,
            Arc::new(move |delta| {
                if let Ok(mut buf) = collected_cb.lock() {
                    buf.push_str(&delta);
                }
            }),
        )
        .await?;

    let raw_out = collected
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default();
    let translated_items = parse_translate_batch_json(&raw_out, &req.items);
    log_info(
        &req.request_id,
        "ai_agent::translator",
        &format!(
            "배치 번역 완료 tabId={} model={} count={}",
            req.tab_id,
            model,
            translated_items.len()
        ),
    );
    Ok(TranslateBatchResponse {
        items: translated_items,
    })
}
