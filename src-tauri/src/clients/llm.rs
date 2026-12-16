use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};

use crate::shared::error::{AppError, AppResult};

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
    pub ok: boolean_type::BoolAlias,
    pub latency_ms: u64,
    pub message: String,
}

mod boolean_type {
    pub type BoolAlias = bool;
}

#[async_trait]
pub trait LlmClient: Send + Sync {
    async fn test_connection(&self, input: &TestConnectionInput) -> AppResult<TestConnectionResult>;
}

/// 실제 HTTP 프로바이더 엔드포인트 연결 확인용 클라이언트입니다.
pub struct HttpLlmClient {
    http: reqwest::Client,
}

impl HttpLlmClient {
    pub fn new() -> AppResult<Self> {
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(5))
            .build()
            .map_err(|_| AppError::connection_failed("연결 확인을 준비할 수 없습니다."))?;
        Ok(Self { http })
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
                let mut req = self.http.get(format!("{base}/models"));
                if let Some(key) = input.api_key.as_deref().filter(|k| !k.trim().is_empty()) {
                    req = req.bearer_auth(key.trim());
                }
                req.send().await
            }
            ProviderType::Ollama => {
                let base = input
                    .base_url
                    .as_deref()
                    .map(str::trim)
                    .filter(|u| !u.is_empty())
                    .unwrap_or("http://localhost:11434")
                    .trim_end_matches('/');
                self.http.get(format!("{base}/api/tags")).send().await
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
                self.http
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
}

/// 단위 테스트용 Mock LLM 클라이언트입니다.
pub struct MockLlmClient {
    should_succeed: bool,
    latency_ms: u64,
}

impl MockLlmClient {
    pub fn new(should_succeed: bool, latency_ms: u64) -> Self {
        Self {
            should_succeed,
            latency_ms,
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
}
