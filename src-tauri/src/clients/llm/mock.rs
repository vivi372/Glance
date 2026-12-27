use async_trait::async_trait;
use std::sync::Mutex;
use std::time::Duration;
use tokio::sync::watch;

use super::{
    exaone_fixed_models, wait_for_cancel, DeltaCallback, LlmClient, ModelOptionDto,
    ProviderType, StreamChatInput, StreamFinishReason, TestConnectionInput, TestConnectionResult,
};
use crate::shared::error::{AppError, AppResult};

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
        if input
            .api_key
            .as_deref()
            .map(str::trim)
            .is_none_or(|k| k.is_empty())
        {
            return Err(AppError::connection_failed("API 키를 입력해 주세요."));
        }

        if self.should_succeed {
            let models = match input.provider_type {
                ProviderType::Google => vec![
                    ModelOptionDto {
                        id: "gemini-2.5-flash".to_string(),
                        display_name: "Gemini 2.5 Flash".to_string(),
                    },
                    ModelOptionDto {
                        id: "gemini-2.5-pro".to_string(),
                        display_name: "Gemini 2.5 Pro".to_string(),
                    },
                ],
                ProviderType::Anthropic => vec![
                    ModelOptionDto {
                        id: "claude-sonnet-4-20250514".to_string(),
                        display_name: "Claude Sonnet 4".to_string(),
                    },
                    ModelOptionDto {
                        id: "claude-3-5-haiku-20241022".to_string(),
                        display_name: "Claude 3.5 Haiku".to_string(),
                    },
                ],
                ProviderType::Exaone => exaone_fixed_models(),
            };
            Ok(TestConnectionResult {
                ok: true,
                latency_ms: self.latency_ms,
                models,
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
