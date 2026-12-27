use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::watch;

use crate::shared::error::{AppError, AppResult};

const CONNECTION_TEST_TIMEOUT_SECS: u64 = 5;
const STREAM_CONNECT_TIMEOUT_SECS: u64 = 15;
const GOOGLE_ENDPOINT: &str = "https://generativelanguage.googleapis.com";
const ANTHROPIC_ENDPOINT: &str = "https://api.anthropic.com";
const ANTHROPIC_VERSION: &str = "2023-06-01";
const EXAONE_ENDPOINT: &str = "https://api.exaone.ai/v1";
pub const EXAONE_FIXED_MODEL: &str = "k-exaone";

/// Glance가 지원하는 3종 고정 AI 프로바이더.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ProviderType {
    Google,
    Anthropic,
    Exaone,
}

impl ProviderType {
    pub fn key_name(self) -> &'static str {
        match self {
            ProviderType::Google => "google",
            ProviderType::Anthropic => "anthropic",
            ProviderType::Exaone => "exaone",
        }
    }

    pub fn fixed_endpoint(self) -> &'static str {
        match self {
            ProviderType::Google => GOOGLE_ENDPOINT,
            ProviderType::Anthropic => ANTHROPIC_ENDPOINT,
            ProviderType::Exaone => EXAONE_ENDPOINT,
        }
    }

    pub fn default_model(self) -> &'static str {
        match self {
            ProviderType::Google => "gemini-2.5-flash",
            ProviderType::Anthropic => "claude-sonnet-4-20250514",
            ProviderType::Exaone => EXAONE_FIXED_MODEL,
        }
    }
}

/// 연결 테스트 성공 시 드롭다운에 채울 모델 옵션.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ModelOptionDto {
    pub id: String,
    pub display_name: String,
}

#[derive(Debug, Clone)]
pub struct TestConnectionInput {
    pub provider_type: ProviderType,
    pub api_key: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TestConnectionResult {
    pub ok: bool,
    pub latency_ms: u64,
    pub models: Vec<ModelOptionDto>,
    pub message: String,
}

#[derive(Debug, Clone)]
pub struct ChatPromptMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone)]
pub struct StreamChatInput {
    pub provider_type: ProviderType,
    pub model: String,
    pub api_key: Option<String>,
    pub system_prefix: String,
    pub messages: Vec<ChatPromptMessage>,
    pub vision_jpeg_base64: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StreamFinishReason {
    Completed,
    Aborted,
}

pub type DeltaCallback = Arc<dyn Fn(&str) + Send + Sync>;

#[async_trait]
pub trait LlmClient: Send + Sync {
    async fn test_connection(&self, input: &TestConnectionInput) -> AppResult<TestConnectionResult>;
    async fn stream_chat(
        &self,
        input: &StreamChatInput,
        cancel_rx: watch::Receiver<bool>,
        on_delta: DeltaCallback,
    ) -> AppResult<StreamFinishReason>;
}

/// 테스트 전용 프로바이더별 Mock 엔드포인트 오버라이드.
#[derive(Debug, Clone, Default)]
struct MockEndpoints {
    google: Option<String>,
    anthropic: Option<String>,
    exaone: Option<String>,
}

/// 실제 HTTP 프로바이더 연결 테스트(5초) 및 SSE 스트리밍(무제한 응답 대기 · 연결 15초) 클라이언트.
pub struct HttpLlmClient {
    test_http: reqwest::Client,
    stream_http: reqwest::Client,
    mock_endpoints: std::sync::RwLock<Option<MockEndpoints>>,
}

impl HttpLlmClient {
    pub fn new() -> AppResult<Self> {
        let test_http = reqwest::Client::builder()
            .timeout(Duration::from_secs(CONNECTION_TEST_TIMEOUT_SECS))
            .build()
            .map_err(|_| AppError::connection_failed("연결 확인을 준비할 수 없습니다."))?;

        let stream_http = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(STREAM_CONNECT_TIMEOUT_SECS))
            .build()
            .map_err(|_| AppError::connection_failed("스트리밍 클라이언트를 준비할 수 없습니다."))?;

        Ok(Self {
            test_http,
            stream_http,
            mock_endpoints: std::sync::RwLock::new(None),
        })
    }

    /// E2E 테스트 전용으로 프로바이더별 엔드포인트 Base URL을 재지정한다.
    pub fn set_mock_endpoints(
        &self,
        google: Option<String>,
        anthropic: Option<String>,
        exaone: Option<String>,
    ) {
        if let Ok(mut guard) = self.mock_endpoints.write() {
            if google.is_none() && anthropic.is_none() && exaone.is_none() {
                *guard = None;
            } else {
                *guard = Some(MockEndpoints {
                    google,
                    anthropic,
                    exaone,
                });
            }
        }
    }

    fn endpoint_for(&self, provider: ProviderType) -> String {
        if let Ok(guard) = self.mock_endpoints.read() {
            if let Some(ref mock) = *guard {
                let overridden = match provider {
                    ProviderType::Google => mock.google.as_deref(),
                    ProviderType::Anthropic => mock.anthropic.as_deref(),
                    ProviderType::Exaone => mock.exaone.as_deref(),
                };
                if let Some(url) = overridden.map(str::trim).filter(|u| !u.is_empty()) {
                    return url.trim_end_matches('/').to_string();
                }
            }
        }
        provider.fixed_endpoint().to_string()
    }
}

#[async_trait]
impl LlmClient for HttpLlmClient {
    async fn test_connection(&self, input: &TestConnectionInput) -> AppResult<TestConnectionResult> {
        let key = input
            .api_key
            .as_deref()
            .map(str::trim)
            .filter(|k| !k.is_empty())
            .ok_or_else(|| AppError::connection_failed("API 키를 입력해 주세요."))?;

        let started = Instant::now();
        let base_url = self.endpoint_for(input.provider_type);
        let response = match input.provider_type {
            ProviderType::Google => {
                self.test_http
                    .get(format!("{base_url}/v1beta/models"))
                    .header("x-goog-api-key", key)
                    .send()
                    .await
            }
            ProviderType::Anthropic => {
                self.test_http
                    .get(format!("{base_url}/v1/models"))
                    .header("x-api-key", key)
                    .header("anthropic-version", ANTHROPIC_VERSION)
                    .send()
                    .await
            }
            ProviderType::Exaone => {
                self.test_http
                    .get(format!("{base_url}/models"))
                    .bearer_auth(key)
                    .send()
                    .await
            }
        };

        let latency_ms = started.elapsed().as_millis() as u64;
        let resp = match response {
            Ok(r) => r,
            Err(_) => {
                return Err(AppError::connection_failed(
                    "서버에 연결할 수 없습니다. 네트워크 상태를 확인해 주세요.",
                ));
            }
        };

        if !resp.status().is_success() {
            return Err(AppError::connection_failed(format!(
                "연결 테스트에 실패했습니다. (응답 코드: {})",
                resp.status().as_u16()
            )));
        }

        let models = match input.provider_type {
            ProviderType::Google => {
                let body = resp.text().await.unwrap_or_default();
                parse_google_models(&body)
            }
            ProviderType::Anthropic => {
                let body = resp.text().await.unwrap_or_default();
                parse_anthropic_models(&body)
            }
            ProviderType::Exaone => exaone_fixed_models(),
        };

        Ok(TestConnectionResult {
            ok: true,
            latency_ms,
            models,
            message: "연결 테스트에 성공했습니다.".to_string(),
        })
    }

    async fn stream_chat(
        &self,
        input: &StreamChatInput,
        mut cancel_rx: watch::Receiver<bool>,
        on_delta: DeltaCallback,
    ) -> AppResult<StreamFinishReason> {
        if *cancel_rx.borrow() {
            return Ok(StreamFinishReason::Aborted);
        }

        let base_url = self.endpoint_for(input.provider_type);
        let resp_future = send_stream_request(&self.stream_http, &base_url, input);
        let mut response = tokio::select! {
            _ = wait_for_cancel(&mut cancel_rx) => {
                return Ok(StreamFinishReason::Aborted);
            }
            res = resp_future => res?,
        };

        let status = response.status();
        if !status.is_success() {
            let err_body = response.text().await.unwrap_or_default();
            return Err(classify_http_error(status.as_u16(), &err_body));
        }

        let mut buffer = String::new();
        loop {
            let chunk_res = tokio::select! {
                _ = wait_for_cancel(&mut cancel_rx) => {
                    return Ok(StreamFinishReason::Aborted);
                }
                chunk = response.chunk() => chunk,
            };

            let chunk = match chunk_res {
                Ok(Some(bytes)) => bytes,
                Ok(None) => break,
                Err(err) => {
                    if err.is_timeout() {
                        return Err(AppError::ai_inline_timeout());
                    }
                    return Err(AppError::internal_toast("응답 수신 중 연결이 끊어졌습니다."));
                }
            };

            let text = String::from_utf8_lossy(&chunk);
            buffer.push_str(&text);

            while let Some(pos) = buffer.find('\n') {
                let line = buffer[..pos].trim_end_matches('\r').to_string();
                buffer.drain(..=pos);

                if let Some(delta) = parse_sse_line(input.provider_type, &line) {
                    if !delta.is_empty() {
                        on_delta(&delta);
                    }
                }
            }
        }

        if !buffer.trim().is_empty() {
            if let Some(delta) = parse_sse_line(input.provider_type, buffer.trim()) {
                if !delta.is_empty() {
                    on_delta(&delta);
                }
            }
        }

        Ok(StreamFinishReason::Completed)
    }
}

/// EXAONE 단일 고정 모델 옵션을 반환한다.
pub fn exaone_fixed_models() -> Vec<ModelOptionDto> {
    vec![ModelOptionDto {
        id: EXAONE_FIXED_MODEL.to_string(),
        display_name: "EXAONE (k-exaone)".to_string(),
    }]
}

/// Google `/v1beta/models` 응답에서 `generateContent` 지원 채팅/멀티모달 모델만 필터링한다.
pub fn parse_google_models(body: &str) -> Vec<ModelOptionDto> {
    let Ok(val) = serde_json::from_str::<serde_json::Value>(body) else {
        return Vec::new();
    };
    let Some(items) = val.get("models").and_then(|v| v.as_array()) else {
        return Vec::new();
    };
    items
        .iter()
        .filter_map(|item| {
            let methods = item
                .get("supportedGenerationMethods")
                .and_then(|v| v.as_array())?;
            let supports_generate = methods
                .iter()
                .any(|m| m.as_str() == Some("generateContent"));
            if !supports_generate {
                return None;
            }
            let raw_name = item.get("name")?.as_str()?;
            let id = raw_name.strip_prefix("models/").unwrap_or(raw_name).trim();
            if id.is_empty() {
                return None;
            }
            let lower = id.to_ascii_lowercase();
            // 비채팅/전용 모델 제외 (임베딩·AQA·TTS·이미지·음악·전사·로보틱스·컴퓨터유즈·내부 도구)
            const EXCLUDED_KEYWORDS: &[&str] = &[
                "embedding",
                "aqa",
                "-tts",
                "tts",
                "-image",
                "nano-banana",
                "lyria",
                "transcribe",
                "robotics",
                "computer-use",
                "antigravity",
            ];
            if EXCLUDED_KEYWORDS.iter().any(|kw| lower.contains(kw)) {
                return None;
            }
            let display_name = item
                .get("displayName")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or(id)
                .to_string();
            Some(ModelOptionDto {
                id: id.to_string(),
                display_name,
            })
        })
        .collect()
}

/// Anthropic `/v1/models` 응답에서 `lifecycle === "active"` 모델만 필터링한다.
pub fn parse_anthropic_models(body: &str) -> Vec<ModelOptionDto> {
    let Ok(val) = serde_json::from_str::<serde_json::Value>(body) else {
        return Vec::new();
    };
    let Some(items) = val.get("data").and_then(|v| v.as_array()) else {
        return Vec::new();
    };
    items
        .iter()
        .filter_map(|item| {
            if let Some(lifecycle) = item.get("lifecycle").and_then(|v| v.as_str()) {
                if lifecycle != "active" {
                    return None;
                }
            }
            let id = item.get("id")?.as_str()?.trim();
            if id.is_empty() {
                return None;
            }
            let display_name = item
                .get("display_name")
                .or_else(|| item.get("displayName"))
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or(id)
                .to_string();
            Some(ModelOptionDto {
                id: id.to_string(),
                display_name,
            })
        })
        .collect()
}

/// EXAONE 고정 모델(`k-exaone`) 및 권장 파라미터 payload를 조립한다.
pub(super) fn build_exaone_payload(
    msgs: Vec<serde_json::Value>,
) -> serde_json::Value {
    serde_json::json!({
        "model": EXAONE_FIXED_MODEL,
        "stream": true,
        "temperature": 1.0,
        "top_p": 0.95,
        "reasoning_effort": "max",
        "messages": msgs
    })
}

pub(super) async fn wait_for_cancel(cancel_rx: &mut watch::Receiver<bool>) {
    while !*cancel_rx.borrow() {
        if cancel_rx.changed().await.is_err() {
            std::future::pending::<()>().await;
        }
    }
}

async fn send_stream_request(
    client: &reqwest::Client,
    base_url: &str,
    input: &StreamChatInput,
) -> AppResult<reqwest::Response> {
    let key = input
        .api_key
        .as_deref()
        .map(str::trim)
        .filter(|k| !k.is_empty())
        .ok_or_else(AppError::ai_inline_unauthorized)?;

    let req = match input.provider_type {
        ProviderType::Exaone => {
            let mut msgs = Vec::with_capacity(input.messages.len() + 1);
            if !input.system_prefix.is_empty() {
                msgs.push(serde_json::json!({
                    "role": "system",
                    "content": input.system_prefix
                }));
            }
            for (idx, msg) in input.messages.iter().enumerate() {
                let is_last_user = idx + 1 == input.messages.len() && msg.role == "user";
                if is_last_user {
                    if let Some(ref b64) = input.vision_jpeg_base64 {
                        msgs.push(serde_json::json!({
                            "role": msg.role,
                            "content": [
                                { "type": "text", "text": msg.content },
                                { "type": "image_url", "image_url": { "url": format!("data:image/jpeg;base64,{b64}") } }
                            ]
                        }));
                        continue;
                    }
                }
                msgs.push(serde_json::json!({
                    "role": msg.role,
                    "content": msg.content
                }));
            }

            client
                .post(format!("{base_url}/chat/completions"))
                .bearer_auth(key)
                .json(&build_exaone_payload(msgs))
        }
        ProviderType::Google => {
            let mut contents = Vec::with_capacity(input.messages.len());
            for (idx, msg) in input.messages.iter().enumerate() {
                let role = if msg.role == "assistant" { "model" } else { "user" };
                let mut parts = vec![serde_json::json!({ "text": msg.content })];
                if idx + 1 == input.messages.len() && role == "user" {
                    if let Some(ref b64) = input.vision_jpeg_base64 {
                        parts.push(serde_json::json!({
                            "inlineData": {
                                "mimeType": "image/jpeg",
                                "data": b64
                            }
                        }));
                    }
                }
                contents.push(serde_json::json!({
                    "role": role,
                    "parts": parts
                }));
            }

            client
                .post(format!(
                    "{base_url}/v1beta/models/{}:streamGenerateContent?alt=sse",
                    input.model
                ))
                .header("x-goog-api-key", key)
                .json(&serde_json::json!({
                    "systemInstruction": {
                        "parts": [{ "text": input.system_prefix }]
                    },
                    "contents": contents
                }))
        }
        ProviderType::Anthropic => {
            let mut messages = Vec::with_capacity(input.messages.len());
            for (idx, msg) in input.messages.iter().enumerate() {
                let role = if msg.role == "assistant" { "assistant" } else { "user" };
                if idx + 1 == input.messages.len() && role == "user" {
                    if let Some(ref b64) = input.vision_jpeg_base64 {
                        messages.push(serde_json::json!({
                            "role": role,
                            "content": [
                                {
                                    "type": "image",
                                    "source": {
                                        "type": "base64",
                                        "media_type": "image/jpeg",
                                        "data": b64
                                    }
                                },
                                { "type": "text", "text": msg.content }
                            ]
                        }));
                        continue;
                    }
                }
                messages.push(serde_json::json!({
                    "role": role,
                    "content": msg.content
                }));
            }

            client
                .post(format!("{base_url}/v1/messages"))
                .header("x-api-key", key)
                .header("anthropic-version", ANTHROPIC_VERSION)
                .json(&serde_json::json!({
                    "model": input.model,
                    "max_tokens": 4096,
                    "stream": true,
                    "system": input.system_prefix,
                    "messages": messages
                }))
        }
    };

    req.send().await.map_err(|err| {
        if err.is_timeout() {
            AppError::ai_inline_timeout()
        } else {
            AppError::connection_failed("AI 서버에 연결할 수 없습니다. 네트워크 상태를 확인해 주세요.")
        }
    })
}

pub fn classify_http_error(status: u16, body: &str) -> AppError {
    let lower = body.to_ascii_lowercase();
    match status {
        401 | 403 => AppError::ai_inline_unauthorized(),
        429 => AppError::ai_inline_rate_limited(),
        400 | 413
            if lower.contains("context")
                || lower.contains("token")
                || lower.contains("too long")
                || lower.contains("maximum") =>
        {
            AppError::ai_inline_context_exceeded()
        }
        408 | 504 => AppError::ai_inline_timeout(),
        _ => AppError::connection_failed("응답을 생성하지 못했습니다. 잠시 후 다시 시도해 주세요."),
    }
}

/// SSE `data: ...` 라인에서 Google / Anthropic / EXAONE 텍스트 델타를 파싱한다.
pub fn parse_sse_line(provider: ProviderType, line: &str) -> Option<String> {
    let trimmed = line.trim();
    let payload = trimmed.strip_prefix("data:")?.trim();
    if payload.is_empty() || payload == "[DONE]" {
        return None;
    }

    let val: serde_json::Value = serde_json::from_str(payload).ok()?;
    match provider {
        ProviderType::Exaone => val
            .get("choices")?
            .get(0)?
            .get("delta")?
            .get("content")?
            .as_str()
            .map(ToString::to_string),
        ProviderType::Google => val
            .get("candidates")?
            .get(0)?
            .get("content")?
            .get("parts")?
            .get(0)?
            .get("text")?
            .as_str()
            .map(ToString::to_string),
        ProviderType::Anthropic => {
            let kind = val.get("type")?.as_str()?;
            if kind != "content_block_delta" {
                return None;
            }
            val.get("delta")?
                .get("text")?
                .as_str()
                .map(ToString::to_string)
        }
    }
}

mod mock;
pub use mock::MockLlmClient;

#[cfg(test)]
mod tests;
