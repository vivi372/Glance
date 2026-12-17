use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::sync::watch;

use crate::shared::error::{AppError, AppResult};

const CONNECTION_TEST_TIMEOUT_SECS: u64 = 5;
const STREAM_TIMEOUT_SECS: u64 = 30;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ProviderType {
    OpenaiCompat,
    Ollama,
    Gemini,
}

#[derive(Debug, Clone)]
pub struct TestConnectionInput {
    pub provider_type: ProviderType,
    pub base_url: Option<String>,
    pub model: String,
    pub api_key: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TestConnectionResult {
    pub ok: bool,
    pub latency_ms: u64,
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
    pub base_url: Option<String>,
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

/// 실제 HTTP 프로바이더 연결 테스트(5초) 및 SSE 스트리밍(30초) 클라이언트입니다.
pub struct HttpLlmClient {
    test_http: reqwest::Client,
    stream_http: reqwest::Client,
}

impl HttpLlmClient {
    pub fn new() -> AppResult<Self> {
        let test_http = reqwest::Client::builder()
            .timeout(Duration::from_secs(CONNECTION_TEST_TIMEOUT_SECS))
            .build()
            .map_err(|_| AppError::connection_failed("연결 확인을 준비할 수 없습니다."))?;

        let stream_http = reqwest::Client::builder()
            .timeout(Duration::from_secs(STREAM_TIMEOUT_SECS))
            .build()
            .map_err(|_| AppError::ai_inline_timeout())?;

        Ok(Self {
            test_http,
            stream_http,
        })
    }
}

#[async_trait]
impl LlmClient for HttpLlmClient {
    async fn test_connection(&self, input: &TestConnectionInput) -> AppResult<TestConnectionResult> {
        if input.model.trim().is_empty() {
            return Err(AppError::connection_failed("모델 이름을 입력해 주세요."));
        }

        let started = Instant::now();
        let response = match input.provider_type {
            ProviderType::OpenaiCompat => {
                let base = input
                    .base_url
                    .as_deref()
                    .map(str::trim)
                    .filter(|u| !u.is_empty())
                    .unwrap_or("https://api.openai.com/v1")
                    .trim_end_matches('/');
                let mut req = self.test_http.get(format!("{base}/models"));
                if let Some(key) = input.api_key.as_deref().filter(|k| !k.trim().is_empty()) {
                    req = req.bearer_auth(key.trim());
                }
                req.send().await
            }
            ProviderType::Ollama => {
                let raw_base = input
                    .base_url
                    .as_deref()
                    .map(str::trim)
                    .filter(|u| !u.is_empty())
                    .unwrap_or("http://localhost:11434")
                    .trim_end_matches('/');
                let base = raw_base.strip_suffix("/v1").unwrap_or(raw_base);
                self.test_http.get(format!("{base}/api/tags")).send().await
            }
            ProviderType::Gemini => {
                let base = input
                    .base_url
                    .as_deref()
                    .map(str::trim)
                    .filter(|u| !u.is_empty())
                    .unwrap_or("https://generativelanguage.googleapis.com")
                    .trim_end_matches('/');
                let key = input
                    .api_key
                    .as_deref()
                    .filter(|k| !k.trim().is_empty())
                    .ok_or_else(|| AppError::connection_failed("API 키를 입력해 주세요."))?;
                self.test_http
                    .get(format!("{base}/v1beta/models"))
                    .header("x-goog-api-key", key.trim())
                    .send()
                    .await
            }
        };

        let latency_ms = started.elapsed().as_millis() as u64;
        match response {
            Ok(resp) if resp.status().is_success() => Ok(TestConnectionResult {
                ok: true,
                latency_ms,
                message: "연결 테스트에 성공했습니다.".to_string(),
            }),
            Ok(resp) => Err(AppError::connection_failed(format!(
                "연결 테스트에 실패했습니다. (응답 코드: {})",
                resp.status().as_u16()
            ))),
            Err(_) => Err(AppError::connection_failed(
                "서버에 연결할 수 없습니다. 주소와 네트워크 상태를 확인해 주세요.",
            )),
        }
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

        let resp_future = send_stream_request(&self.stream_http, input);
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

async fn wait_for_cancel(cancel_rx: &mut watch::Receiver<bool>) {
    while !*cancel_rx.borrow() {
        if cancel_rx.changed().await.is_err() {
            std::future::pending::<()>().await;
        }
    }
}

async fn send_stream_request(
    client: &reqwest::Client,
    input: &StreamChatInput,
) -> AppResult<reqwest::Response> {
    let req = match input.provider_type {
        ProviderType::OpenaiCompat | ProviderType::Ollama => {
            let default_base = if input.provider_type == ProviderType::Ollama {
                "http://localhost:11434/v1"
            } else {
                "https://api.openai.com/v1"
            };
            let raw_base = input
                .base_url
                .as_deref()
                .map(str::trim)
                .filter(|u| !u.is_empty())
                .unwrap_or(default_base)
                .trim_end_matches('/');
            let base = if input.provider_type == ProviderType::Ollama
                && !raw_base.ends_with("/v1")
            {
                format!("{raw_base}/v1")
            } else {
                raw_base.to_string()
            };

            let mut msgs = Vec::with_capacity(input.messages.len() + 1);
            if !input.system_prefix.is_empty() {
                msgs.push(serde_json::json!({
                    "role": "system",
                    "content": input.system_prefix
                }));
            }
            for (idx, msg) in input.messages.iter().enumerate() {
                let is_last_user =
                    idx + 1 == input.messages.len() && msg.role == "user";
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

            let mut builder = client
                .post(format!("{base}/chat/completions"))
                .json(&serde_json::json!({
                    "model": input.model,
                    "stream": true,
                    "messages": msgs
                }));
            if let Some(key) = input.api_key.as_deref().filter(|k| !k.trim().is_empty()) {
                builder = builder.bearer_auth(key.trim());
            }
            builder
        }
        ProviderType::Gemini => {
            let base = input
                .base_url
                .as_deref()
                .map(str::trim)
                .filter(|u| !u.is_empty())
                .unwrap_or("https://generativelanguage.googleapis.com")
                .trim_end_matches('/');
            let key = input
                .api_key
                .as_deref()
                .filter(|k| !k.trim().is_empty())
                .ok_or_else(AppError::ai_inline_unauthorized)?;

            let mut contents = Vec::with_capacity(input.messages.len());
            for (idx, msg) in input.messages.iter().enumerate() {
                let role = if msg.role == "assistant" {
                    "model"
                } else {
                    "user"
                };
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
                    "{base}/v1beta/models/{}:streamGenerateContent?alt=sse",
                    input.model
                ))
                .header("x-goog-api-key", key.trim())
                .json(&serde_json::json!({
                    "systemInstruction": {
                        "parts": [{ "text": input.system_prefix }]
                    },
                    "contents": contents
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

/// SSE `data: ...` 라인에서 OpenAI 호환 / Gemini 텍스트 델타를 파싱합니다.
pub fn parse_sse_line(provider: ProviderType, line: &str) -> Option<String> {
    let trimmed = line.trim();
    let payload = trimmed.strip_prefix("data:")?.trim();
    if payload.is_empty() || payload == "[DONE]" {
        return None;
    }

    let val: serde_json::Value = serde_json::from_str(payload).ok()?;
    match provider {
        ProviderType::OpenaiCompat | ProviderType::Ollama => val
            .get("choices")?
            .get(0)?
            .get("delta")?
            .get("content")?
            .as_str()
            .map(ToString::to_string),
        ProviderType::Gemini => val
            .get("candidates")?
            .get(0)?
            .get("content")?
            .get("parts")?
            .get(0)?
            .get("text")?
            .as_str()
            .map(ToString::to_string),
    }
}

/// 단위 테스트용 Mock LLM 클라이언트입니다.
pub struct MockLlmClient {
    should_succeed: bool,
    latency_ms: u64,
    pub stream_chunks: Mutex<Vec<String>>,
    pub queued_responses: Mutex<Vec<Vec<String>>>,
    pub fail_sequence: Mutex<Vec<AppError>>,
    pub recorded_inputs: Mutex<Vec<StreamChatInput>>,
    pub delay_per_chunk_ms: u64,
}

impl MockLlmClient {
    pub fn new(should_succeed: bool, latency_ms: u64) -> Self {
        Self {
            should_succeed,
            latency_ms,
            stream_chunks: Mutex::new(vec!["안녕".to_string(), "하세요.".to_string()]),
            queued_responses: Mutex::new(Vec::new()),
            fail_sequence: Mutex::new(Vec::new()),
            recorded_inputs: Mutex::new(Vec::new()),
            delay_per_chunk_ms: 0,
        }
    }

    pub fn set_stream_chunks(&self, chunks: Vec<String>) {
        if let Ok(mut guard) = self.stream_chunks.lock() {
            *guard = chunks;
        }
    }

    pub fn push_next_response(&self, chunks: Vec<String>) {
        if let Ok(mut guard) = self.queued_responses.lock() {
            guard.push(chunks);
        }
    }

    pub fn push_next_error(&self, err: AppError) {
        if let Ok(mut guard) = self.fail_sequence.lock() {
            guard.push(err);
        }
    }
}

#[async_trait]
impl LlmClient for MockLlmClient {
    async fn test_connection(&self, input: &TestConnectionInput) -> AppResult<TestConnectionResult> {
        if input.model.trim().is_empty() {
            return Err(AppError::connection_failed("모델 이름을 입력해 주세요."));
        }

        if self.should_succeed {
            Ok(TestConnectionResult {
                ok: true,
                latency_ms: self.latency_ms,
                message: "연결 테스트에 성공했습니다.".to_string(),
            })
        } else {
            Err(AppError::connection_failed(
                "프로바이더 연결 테스트에 실패했습니다.",
            ))
        }
    }

    async fn stream_chat(
        &self,
        input: &StreamChatInput,
        mut cancel_rx: watch::Receiver<bool>,
        on_delta: DeltaCallback,
    ) -> AppResult<StreamFinishReason> {
        if let Ok(mut rec) = self.recorded_inputs.lock() {
            rec.push(input.clone());
        }

        if let Ok(mut errs) = self.fail_sequence.lock() {
            if !errs.is_empty() {
                return Err(errs.remove(0));
            }
        }

        let queued = self
            .queued_responses
            .lock()
            .ok()
            .and_then(|mut q| if q.is_empty() { None } else { Some(q.remove(0)) });
        let chunks = queued.unwrap_or_else(|| {
            self.stream_chunks
                .lock()
                .map(|c| c.clone())
                .unwrap_or_default()
        });

        for chunk in chunks {
            if *cancel_rx.borrow() {
                return Ok(StreamFinishReason::Aborted);
            }
            if self.delay_per_chunk_ms > 0 {
                tokio::select! {
                    _ = wait_for_cancel(&mut cancel_rx) => {
                        return Ok(StreamFinishReason::Aborted);
                    }
                    _ = tokio::time::sleep(Duration::from_millis(self.delay_per_chunk_ms)) => {}
                }
            }
            on_delta(&chunk);
        }

        Ok(StreamFinishReason::Completed)
    }
}

#[cfg(test)]
mod tests {
    use super::{classify_http_error, parse_sse_line, ProviderType};

    #[test]
    fn openai_및_gemini_sse_델타와_오류코드를_정확히_파싱한다() {
        let openai_line = r#"data: {"choices":[{"delta":{"content":"반갑습니다"}}]}"#;
        assert_eq!(
            parse_sse_line(ProviderType::OpenaiCompat, openai_line),
            Some("반갑습니다".to_string())
        );
        assert_eq!(parse_sse_line(ProviderType::OpenaiCompat, "data: [DONE]"), None);

        let gemini_line = r#"data: {"candidates":[{"content":{"parts":[{"text":"제미나이"}]}}]}"#;
        assert_eq!(
            parse_sse_line(ProviderType::Gemini, gemini_line),
            Some("제미나이".to_string())
        );

        assert_eq!(classify_http_error(401, "").code, "AI_INLINE_UNAUTHORIZED");
        assert_eq!(classify_http_error(429, "").code, "AI_INLINE_RATE_LIMITED");
        assert_eq!(
            classify_http_error(400, "maximum context length exceeded").code,
            "AI_INLINE_CONTEXT_EXCEEDED"
        );
    }
}
