use super::{
    AiAgentService, AiPlanStepDto, MockAiEventEmitter, PlanExecutionOutcome, SendMessageInput,
    ToolLoopExecutor,
};
use crate::AdblockConfigStore;
use crate::clients::download::MockDownloadClient;
use crate::clients::keyring::{InMemoryKeyringClient, KeyringClient, StorageBackend};
use crate::clients::llm::MockLlmClient;
use crate::clients::os::{MockOsClient, OsTheme};
use crate::clients::webview::{MockWebviewController, RawDomContext, WebviewController};
use crate::domains::ai_agent::repository::AiAgentRepository;
use crate::domains::browser::repository::BrowserRepository;
use crate::domains::browser::service::{BrowserService, MockBrowserEventEmitter};
use crate::domains::context::service::{ContextReaderService, ContextService};
use crate::domains::security::repository::SecurityRepository;
use crate::domains::security::service::SecurityService;
use crate::domains::settings::repository::SettingsRepository;
use crate::domains::settings::service::SettingsService;
use crate::domains::skills::service::SkillService;
use crate::shared::db::init_in_memory_pool;
use crate::shared::error::{AppError, AppResult};
use async_trait::async_trait;
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::watch;
use tokio::time::{sleep, Duration};

pub(super) struct TestAiHarness {
    pub(super) service: AiAgentService,
    pub(super) repo: Arc<AiAgentRepository>,
    pub(super) browser_repo: BrowserRepository,
    pub(super) security: Arc<SecurityService>,
    pub(super) skills: Arc<SkillService>,
    pub(super) llm: Arc<MockLlmClient>,
    pub(super) emitter: Arc<MockAiEventEmitter>,
    pub(super) webview: Arc<MockWebviewController>,
    pub(super) browser: Arc<BrowserService>,
    pub(super) settings: Arc<SettingsService>,
}

pub(super) async fn setup_ai_harness(delay_ms: u64) -> Option<TestAiHarness> {
    let pool = init_in_memory_pool().await.ok()?;
    let repo = Arc::new(AiAgentRepository::new(pool.clone()));
    let browser_repo = BrowserRepository::new(pool.clone());
    let webview = Arc::new(MockWebviewController::default());
    let browser = Arc::new(BrowserService::new_with_deps(
        BrowserRepository::new(pool.clone()),
        Arc::clone(&webview) as Arc<dyn WebviewController>,
        Arc::new(MockBrowserEventEmitter::default()),
        Arc::new(MockDownloadClient::new(std::env::temp_dir().join("glance-test-dl"))),
        Arc::new(ContextReaderService::new()),
        AdblockConfigStore::new(true, Vec::new()),
    ));
    let context = Arc::new(ContextService::new(
        Arc::clone(&webview) as Arc<dyn WebviewController>,
    ));
    let security = Arc::new(SecurityService::new(SecurityRepository::new(pool.clone())));
    let skills = Arc::new(SkillService::in_memory(Arc::clone(&security)));
    let keyring = Arc::new(InMemoryKeyringClient::new(StorageBackend::CredentialManager));
    let _ = keyring
        .save_secret("provider:google", "AIzaGoogleTestKey", "t")
        .await;
    let _ = keyring
        .save_secret("slot:vision:google", "AIzaGoogleVisionTestKey", "t")
        .await;

    let mut llm_raw = MockLlmClient::new(true, 10);
    llm_raw.delay_per_chunk_ms = delay_ms;
    let llm = Arc::new(llm_raw);
    let settings = Arc::new(SettingsService::new(
        SettingsRepository::new(pool),
        Arc::clone(&keyring) as Arc<dyn KeyringClient>,
        Arc::new(MockOsClient::new(OsTheme::Light, true)),
        Arc::clone(&llm) as Arc<dyn crate::clients::llm::LlmClient>,
    ));
    let emitter = Arc::new(MockAiEventEmitter::default());

    let service = AiAgentService::new_with_deps(
        Arc::clone(&repo),
        Arc::clone(&browser),
        Arc::clone(&settings),
        context,
        Arc::clone(&security),
        Arc::clone(&skills),
        keyring,
        Arc::clone(&llm) as Arc<dyn crate::clients::llm::LlmClient>,
        Arc::clone(&webview) as Arc<dyn WebviewController>,
        Arc::clone(&emitter) as Arc<dyn super::AiEventEmitter>,
    );

    Some(TestAiHarness {
        service,
        repo,
        browser_repo,
        security,
        skills,
        llm,
        emitter,
        webview,
        browser,
        settings,
    })
}

#[tokio::test]
async fn 단일세션_자동보호_일회허용_스트리밍_및_비전라우팅_복귀를_검증한다() {
    let Some(h) = setup_ai_harness(0).await else {
        panic!("하네스 생성 실패");
    };

    let Ok((session, configured, autonomous)) = h.service.get_active_session().await else {
        panic!("세션 조회 실패");
    };
    assert!(configured);
    assert!(!autonomous);
    assert_eq!(h.service.set_autonomous_mode(true).await, Ok(true));

    let Ok(pay_tab) = h
        .browser_repo
        .create_tab("https://pay.example.com/checkout", "결제", true)
        .await
    else {
        panic!("탭 생성 실패");
    };

    // 1) 민감 페이지 Auto-Pause -> Protected 상태, LLM 호출 0회
    assert!(h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: pay_tab.id.clone(),
            text: "이 페이지 요약해 줘".to_string(),
            skip_interview: Some(true),
            ..Default::default()
        })
        .await
        .is_ok());
    sleep(Duration::from_millis(80)).await;
    assert!(h
        .emitter
        .statuses
        .lock()
        .map(|v| v.iter().any(|s| s.overlay_state == "Protected"))
        .unwrap_or(false));
    assert_eq!(h.llm.recorded_inputs.lock().map(|v| v.len()).unwrap_or(99), 0);

    // 2) [1회 허용] + 시각 키워드 -> 일회성 Gemini 비전 전환, 다음 턴 기본 복귀
    assert_eq!(h.service.grant_sensitive_override(&pay_tab.id).await, Ok(true));
    if let Ok(mut dom_map) = h.webview.mock_dom_by_tab.lock() {
        dom_map.insert(
            pay_tab.id.clone(),
            RawDomContext {
                url: "https://pay.example.com/checkout".to_string(),
                title: "결제".to_string(),
                body_text: "충분한 본문 내용입니다. ".repeat(15),
                ..Default::default()
            },
        );
    }
    assert!(h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: pay_tab.id.clone(),
            text: "이 화면 스크린샷 설명해 줘".to_string(),
            skip_interview: Some(true),
            ..Default::default()
        })
        .await
        .is_ok());
    sleep(Duration::from_millis(120)).await;
    assert!(h
        .emitter
        .statuses
        .lock()
        .map(|v| v.iter().any(|s| s.switched_model.is_some()))
        .unwrap_or(false));

    // 3) 일반 탭에서 일반 질문 시 기본 모델로 복귀
    let Ok(normal_tab) = h
        .browser_repo
        .create_tab("https://docs.example.com", "문서", true)
        .await
    else {
        panic!("일반 탭 생성 실패");
    };
    if let Ok(mut dom_map) = h.webview.mock_dom_by_tab.lock() {
        dom_map.insert(
            normal_tab.id.clone(),
            RawDomContext {
                url: "https://docs.example.com".to_string(),
                title: "문서".to_string(),
                body_text: "일반 텍스트 본문입니다. ".repeat(20),
                ..Default::default()
            },
        );
    }
    assert!(h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: normal_tab.id.clone(),
            text: "핵심 내용 알려줘".to_string(),
            skip_interview: Some(true),
            ..Default::default()
        })
        .await
        .is_ok());
    sleep(Duration::from_millis(120)).await;
    let last_provider = h
        .llm
        .recorded_inputs
        .lock()
        .ok()
        .and_then(|v| v.last().map(|i| i.provider_type));
    assert_eq!(last_provider, Some(crate::clients::llm::ProviderType::Google));
}

#[tokio::test]
async fn 인터뷰_플랜모드_중단상태보존_및_압축재시도를_검증한다() {
    let Some(h) = setup_ai_harness(0).await else {
        panic!("하네스 생성 실패");
    };
    let Ok((session, _, _)) = h.service.get_active_session().await else {
        panic!("세션 조회 실패");
    };
    let Ok(tab) = h
        .browser_repo
        .create_tab("https://work.example.com", "작업", true)
        .await
    else {
        panic!("탭 생성 실패");
    };

    // 1) 선택적 인터뷰 + @plan 플랜 모드(수정 -> 부분 단계 실행)
    let Ok((task_id, _)) = h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: tab.id.clone(),
            text: "@plan 정리해줘".to_string(),
            skip_interview: Some(false),
            plan_mode: Some(true),
            ..Default::default()
        })
        .await
    else {
        panic!("메시지 전송 실패");
    };

    sleep(Duration::from_millis(50)).await;
    let mut answers = HashMap::new();
    answers.insert("scope".to_string(), "summary".to_string());
    assert_eq!(h.service.submit_interview(&task_id, answers).await, Ok(true));

    sleep(Duration::from_millis(50)).await;
    assert_eq!(
        h.service
            .resolve_plan(&task_id, "revise", None, Some("표로 요약".to_string()))
            .await,
        Ok(true)
    );
    sleep(Duration::from_millis(50)).await;
    assert_eq!(
        h.service
            .resolve_plan(&task_id, "execute", Some(vec!["step-1".to_string()]), None)
            .await,
        Ok(true)
    );
    sleep(Duration::from_millis(120)).await;

    assert!(h
        .emitter
        .plan_steps
        .lock()
        .map(|v| v.iter().any(|s| s.step_id == "step-2" && s.status == "skipped"))
        .unwrap_or(false));

    // 2) 컨텍스트 초과 시 1회 압축 재시도 성공
    h.llm.push_next_error(AppError::ai_inline_context_exceeded());
    assert!(h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: tab.id.clone(),
            text: "다시 요약해 줘".to_string(),
            skip_interview: Some(true),
            plan_mode: Some(false),
            ..Default::default()
        })
        .await
        .is_ok());
    sleep(Duration::from_millis(120)).await;
    assert!(h
        .emitter
        .finished
        .lock()
        .map(|v| v.last().is_some_and(|f| f.outcome == "completed"))
        .unwrap_or(false));

    // 3) 401 인증 오류 시 open_settings 인라인 에러 반환
    h.llm.push_next_error(AppError::ai_inline_unauthorized());
    assert!(h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: tab.id.clone(),
            text: "인증 테스트".to_string(),
            skip_interview: Some(true),
            plan_mode: Some(false),
            ..Default::default()
        })
        .await
        .is_ok());
    sleep(Duration::from_millis(100)).await;
    assert!(h
        .emitter
        .finished
        .lock()
        .map(|v| v.last().is_some_and(|f| {
            f.inline_error
                .as_ref()
                .is_some_and(|e| e.code == "AI_INLINE_UNAUTHORIZED" && e.action_type.as_deref() == Some("open_settings"))
        }))
        .unwrap_or(false));
}

#[tokio::test]
async fn 단일_취소토큰_중단시_부분응답이_db에_보존된다() {
    let Some(h) = setup_ai_harness(40).await else {
        panic!("하네스 생성 실패");
    };
    h.llm.set_stream_chunks(vec![
        "첫번째 ".to_string(),
        "두번째 ".to_string(),
        "세번째 ".to_string(),
        "네번째".to_string(),
    ]);

    let Ok((session, _, _)) = h.service.get_active_session().await else {
        panic!("세션 조회 실패");
    };
    let Ok(tab) = h
        .browser_repo
        .create_tab("https://abort.example.com", "중단", true)
        .await
    else {
        panic!("탭 생성 실패");
    };

    let Ok((task_id, _)) = h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: tab.id.clone(),
            text: "길게 설명해 줘".to_string(),
            skip_interview: Some(true),
            plan_mode: Some(false),
            ..Default::default()
        })
        .await
    else {
        panic!("메시지 전송 실패");
    };

    sleep(Duration::from_millis(65)).await;
    assert_eq!(h.service.abort_task(&task_id).await, Ok(true));
    sleep(Duration::from_millis(60)).await;

    let msgs = h.repo.list_messages(&session.id).await.unwrap_or_default();
    assert!(msgs.iter().any(|m| m.role == "assistant" && m.is_aborted));
    assert!(h
        .emitter
        .finished
        .lock()
        .map(|v| v.last().is_some_and(|f| f.outcome == "aborted"))
        .unwrap_or(false));
}

#[tokio::test]
async fn 본문_200자미만_비전전환_및_단일세션_이력전달을_검증한다() {
    let Some(h) = setup_ai_harness(0).await else {
        panic!("하네스 생성 실패");
    };
    let Ok((session, _, _)) = h.service.get_active_session().await else {
        panic!("세션 조회 실패");
    };
    let Ok(tab) = h
        .browser_repo
        .create_tab("https://chart.example.com", "차트", true)
        .await
    else {
        panic!("탭 생성 실패");
    };
    if let Ok(mut dom_map) = h.webview.mock_dom_by_tab.lock() {
        dom_map.insert(
            tab.id.clone(),
            RawDomContext {
                url: "https://chart.example.com".to_string(),
                title: "차트".to_string(),
                body_text: "짧은 본문".to_string(),
                is_visual_limit: true,
                ..Default::default()
            },
        );
    }

    // 1턴: dom_limit 기반 비전 전환
    assert!(h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: tab.id.clone(),
            text: "설명해 줘".to_string(),
            skip_interview: Some(true),
            ..Default::default()
        })
        .await
        .is_ok());
    sleep(Duration::from_millis(120)).await;
    assert!(h
        .emitter
        .statuses
        .lock()
        .map(|v| v.iter().any(|s| {
            s.overlay_state == "StreamingOverlay"
                && s.switched_model
                    .as_ref()
                    .is_some_and(|m| m.reason == "dom_limit")
        }))
        .unwrap_or(false));

    // 2턴: 동일 세션의 이전 대화 이력이 LLM messages에 포함됨
    assert!(h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: tab.id.clone(),
            text: "이어서 질문".to_string(),
            skip_interview: Some(true),
            ..Default::default()
        })
        .await
        .is_ok());
    sleep(Duration::from_millis(120)).await;
    let last_msg_count = h
        .llm
        .recorded_inputs
        .lock()
        .ok()
        .and_then(|v| v.last().map(|i| i.messages.len()))
        .unwrap_or(0);
    assert!(last_msg_count >= 3);
}

#[tokio::test]
async fn 속도제한_타임아웃_및_컨텍스트_2차초과_중단을_검증한다() {
    let Some(h) = setup_ai_harness(0).await else {
        panic!("하네스 생성 실패");
    };
    let Ok((session, _, _)) = h.service.get_active_session().await else {
        panic!("세션 조회 실패");
    };
    let Ok(tab) = h
        .browser_repo
        .create_tab("https://docs.example.com", "문서", true)
        .await
    else {
        panic!("탭 생성 실패");
    };

    // 1) 429 Rate Limited -> retry
    h.llm.push_next_error(AppError::ai_inline_rate_limited());
    assert!(h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: tab.id.clone(),
            text: "429 테스트".to_string(),
            skip_interview: Some(true),
            ..Default::default()
        })
        .await
        .is_ok());
    sleep(Duration::from_millis(100)).await;
    assert!(h
        .emitter
        .finished
        .lock()
        .map(|v| v.last().is_some_and(|f| f.inline_error.as_ref().is_some_and(|e| {
            e.code == "AI_INLINE_RATE_LIMITED" && e.action_type.as_deref() == Some("retry")
        })))
        .unwrap_or(false));

    // 2) 30초 Timeout -> retry
    h.llm.push_next_error(AppError::ai_inline_timeout());
    assert!(h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: tab.id.clone(),
            text: "타임아웃 테스트".to_string(),
            skip_interview: Some(true),
            ..Default::default()
        })
        .await
        .is_ok());
    sleep(Duration::from_millis(100)).await;
    assert!(h
        .emitter
        .finished
        .lock()
        .map(|v| v.last().is_some_and(|f| f.inline_error.as_ref().is_some_and(|e| {
            e.code == "AI_INLINE_TIMEOUT" && e.action_type.as_deref() == Some("retry")
        })))
        .unwrap_or(false));

    // 3) 컨텍스트 초과 2회 연속 -> ErrorOrAborted + AI_INLINE_CONTEXT_EXCEEDED
    h.llm.push_next_error(AppError::ai_inline_context_exceeded());
    h.llm.push_next_error(AppError::ai_inline_context_exceeded());
    assert!(h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: tab.id.clone(),
            text: "2차 초과 테스트".to_string(),
            skip_interview: Some(true),
            ..Default::default()
        })
        .await
        .is_ok());
    sleep(Duration::from_millis(120)).await;
    assert!(h
        .emitter
        .statuses
        .lock()
        .map(|v| v.last().is_some_and(|s| s.overlay_state == "ErrorOrAborted"))
        .unwrap_or(false));
    assert!(h
        .emitter
        .finished
        .lock()
        .map(|v| v.last().is_some_and(|f| f.inline_error.as_ref().is_some_and(|e| {
            e.code == "AI_INLINE_CONTEXT_EXCEEDED"
        })))
        .unwrap_or(false));
}

#[tokio::test]
async fn 일회허용_타탭_비재사용_및_멘션탭_차단도메인_거부를_검증한다() {
    let Some(h) = setup_ai_harness(0).await else {
        panic!("하네스 생성 실패");
    };
    let Ok((session, _, _)) = h.service.get_active_session().await else {
        panic!("세션 조회 실패");
    };
    let Ok(tab_a) = h
        .browser_repo
        .create_tab("https://pay.example.com/a", "결제A", true)
        .await
    else {
        panic!("탭A 생성 실패");
    };
    let Ok(tab_b) = h
        .browser_repo
        .create_tab("https://pay.example.com/b", "결제B", false)
        .await
    else {
        panic!("탭B 생성 실패");
    };

    assert_eq!(h.service.grant_sensitive_override(&tab_a.id).await, Ok(true));
    // tab_a 토큰은 tab_b에서 재사용 불가
    assert!(h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: tab_b.id.clone(),
            text: "결제B 요약".to_string(),
            skip_interview: Some(true),
            ..Default::default()
        })
        .await
        .is_ok());
    sleep(Duration::from_millis(80)).await;
    assert!(h
        .emitter
        .statuses
        .lock()
        .map(|v| v.iter().any(|s| s.tab_id == tab_b.id && s.overlay_state == "Protected"))
        .unwrap_or(false));

    // 멘션 탭이 차단 도메인에 속하면 SECURITY_TOAST_BLOCKED_DOMAIN으로 거부
    assert!(h
        .security
        .upsert_blocked_domain("secret.example.com", true)
        .await
        .is_ok());
    let Ok(normal_tab) = h
        .browser_repo
        .create_tab("https://normal.example.com", "일반", true)
        .await
    else {
        panic!("일반 탭 생성 실패");
    };
    let Ok(blocked_tab) = h
        .browser_repo
        .create_tab("https://secret.example.com/page", "차단", false)
        .await
    else {
        panic!("차단 탭 생성 실패");
    };
    assert!(h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: normal_tab.id.clone(),
            text: "@탭 비교해 줘".to_string(),
            mentioned_tab_ids: Some(vec![blocked_tab.id.clone()]),
            skip_interview: Some(true),
            ..Default::default()
        })
        .await
        .is_ok());
    sleep(Duration::from_millis(80)).await;
    assert!(h
        .emitter
        .finished
        .lock()
        .map(|v| v.last().is_some_and(|f| f.inline_error.as_ref().is_some_and(|e| {
            e.code == "SECURITY_TOAST_BLOCKED_DOMAIN"
        })))
        .unwrap_or(false));
}

struct AbortAtStep2Executor;

#[async_trait]
impl ToolLoopExecutor for AbortAtStep2Executor {
    async fn execute_plan_steps(
        &self,
        _task_id: &str,
        _steps: &[AiPlanStepDto],
        _cancel_rx: watch::Receiver<bool>,
        _emitter: Arc<dyn super::AiEventEmitter>,
    ) -> AppResult<PlanExecutionOutcome> {
        Ok(PlanExecutionOutcome {
            completed: false,
            stopped_step_id: Some("step-2".to_string()),
            blocker_prompt: None,
        })
    }
}

#[tokio::test]
async fn 플랜_취소_및_중단시_stopped_step_id_보존을_검증한다() {
    let Some(h) = setup_ai_harness(0).await else {
        panic!("하네스 생성 실패");
    };
    let Ok((session, _, _)) = h.service.get_active_session().await else {
        panic!("세션 조회 실패");
    };
    let Ok(tab) = h
        .browser_repo
        .create_tab("https://work.example.com", "작업", true)
        .await
    else {
        panic!("탭 생성 실패");
    };

    // 1) 플랜 cancel 분기
    let Ok((cancel_tid, _)) = h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: tab.id.clone(),
            text: "@plan 취소 테스트".to_string(),
            skip_interview: Some(true),
            plan_mode: Some(true),
            ..Default::default()
        })
        .await
    else {
        panic!("전송 실패");
    };
    sleep(Duration::from_millis(50)).await;
    assert_eq!(
        h.service.resolve_plan(&cancel_tid, "cancel", None, None).await,
        Ok(true)
    );
    sleep(Duration::from_millis(60)).await;
    assert!(h
        .emitter
        .finished
        .lock()
        .map(|v| v.last().is_some_and(|f| f.outcome == "aborted" && f.stopped_step_id.is_none()))
        .unwrap_or(false));

    // 2) 플랜 실행 중 중단 시 stoppedStepId 보존
    let service_with_abort = AiAgentService {
        tool_executor: Arc::new(AbortAtStep2Executor),
        ..h.service
    };
    let Ok((abort_tid, _)) = service_with_abort
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: tab.id.clone(),
            text: "@plan 중단 지점 테스트".to_string(),
            skip_interview: Some(true),
            plan_mode: Some(true),
            ..Default::default()
        })
        .await
    else {
        panic!("전송 실패");
    };
    sleep(Duration::from_millis(50)).await;
    assert_eq!(
        service_with_abort
            .resolve_plan(&abort_tid, "execute", None, None)
            .await,
        Ok(true)
    );
    sleep(Duration::from_millis(80)).await;
    assert!(h
        .emitter
        .finished
        .lock()
        .map(|v| v.last().is_some_and(|f| {
            f.outcome == "aborted" && f.stopped_step_id.as_deref() == Some("step-2")
        }))
        .unwrap_or(false));
}

#[tokio::test]
async fn 금지_도구_범위외_탭전환_차단_및_hitl_강제승인과_외부개입_정리를_검증한다() {
    let Some(h) = setup_ai_harness(0).await else {
        panic!("하네스 생성 실패");
    };
    let Ok((session, _, _)) = h.service.get_active_session().await else {
        panic!("세션 조회 실패");
    };
    let Ok(tab) = h
        .browser_repo
        .create_tab("https://shop.example.com", "쇼핑", true)
        .await
    else {
        panic!("탭 생성 실패");
    };
    let Ok(other_tab) = h
        .browser_repo
        .create_tab("https://other.example.com", "다른탭", false)
        .await
    else {
        panic!("다른 탭 생성 실패");
    };

    // 1) 금지 도구(eval) -> SECURITY_TOAST_FORBIDDEN_TOOL
    h.llm.set_stream_chunks(vec![
        r#"{"tool":"eval","args":{"code":"alert(1)"}}"#.to_string(),
    ]);
    assert!(h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: tab.id.clone(),
            text: "스크립트 실행".to_string(),
            skip_interview: Some(true),
            ..Default::default()
        })
        .await
        .is_ok());
    sleep(Duration::from_millis(200)).await;
    assert!(h
        .emitter
        .finished
        .lock()
        .map(|v| v.last().is_some_and(|f| {
            f.inline_error
                .as_ref()
                .is_some_and(|e| e.code == "SECURITY_TOAST_FORBIDDEN_TOOL")
        }))
        .unwrap_or(false));

    // 2) @탭 범위 외 switch_tab -> SECURITY_TOAST_FORBIDDEN_TOOL
    h.llm.set_stream_chunks(vec![format!(
        r#"{{"tool":"switch_tab","args":{{"tabId":"{}"}}}}"#,
        other_tab.id
    )]);
    assert!(h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: tab.id.clone(),
            text: "다른 탭으로 이동".to_string(),
            skip_interview: Some(true),
            ..Default::default()
        })
        .await
        .is_ok());
    sleep(Duration::from_millis(200)).await;
    assert!(h
        .emitter
        .finished
        .lock()
        .map(|v| v.last().is_some_and(|f| {
            f.inline_error
                .as_ref()
                .is_some_and(|e| e.code == "SECURITY_TOAST_FORBIDDEN_TOOL")
        }))
        .unwrap_or(false));

    // 3) 4단계 금전/불가역(결제하기) -> 자율 실행 모드에서도 강제 HITL + 외부 개입 시 일괄 정리
    assert_eq!(h.service.set_autonomous_mode(true).await, Ok(true));
    h.llm.set_stream_chunks(vec![
        r#"{"tool":"click_element","args":{"aiId":"ai-1","label":"결제하기","x":120,"y":240}}"#
            .to_string(),
    ]);
    let Ok((hitl_tid, _)) = h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: tab.id.clone(),
            text: "결제 진행해 줘".to_string(),
            skip_interview: Some(true),
            ..Default::default()
        })
        .await
    else {
        panic!("전송 실패");
    };
    sleep(Duration::from_millis(80)).await;
    assert!(h
        .emitter
        .hitl_approvals
        .lock()
        .map(|v| v.last().is_some_and(|a| a.forced_by_security))
        .unwrap_or(false));

    // 승인 카드 바깥 웹뷰 직접 입력 -> hitl:aborted_by_user + 오버레이 정리
    h.service
        .notify_hitl_aborted_by_user(&tab.id, &hitl_tid, "webview_input")
        .await;
    sleep(Duration::from_millis(60)).await;
    assert!(h
        .emitter
        .hitl_aborts
        .lock()
        .map(|v| v.last().is_some_and(|a| a.trigger == "webview_input"))
        .unwrap_or(false));
    assert!(h
        .webview
        .cleared_overlay_tabs
        .lock()
        .map(|v| v.contains(&tab.id))
        .unwrap_or(false));
}

#[tokio::test]
async fn dom_2회_재탐색_비전_1회_폴백_실패시_tool_failed를_반환한다() {
    let Some(h) = setup_ai_harness(0).await else {
        panic!("하네스 생성 실패");
    };
    let Ok((session, _, _)) = h.service.get_active_session().await else {
        panic!("세션 조회 실패");
    };
    let Ok(tab) = h
        .browser_repo
        .create_tab("https://app.example.com", "앱", true)
        .await
    else {
        panic!("탭 생성 실패");
    };
    assert_eq!(h.service.set_autonomous_mode(true).await, Ok(true));

    // 초기 시도 + DOM 재탐색 2회 + 비전 좌표 폴백 1회 = 총 4회 실패 -> AI_INLINE_TOOL_FAILED
    if let Ok(mut queue) = h.webview.mock_action_results.lock() {
        for _ in 0..4 {
            queue.push(crate::clients::webview::DomActionResult {
                ok: false,
                error: Some("요소 미발견".to_string()),
                ..Default::default()
            });
        }
    }
    h.llm.set_stream_chunks(vec![
        r#"{"tool":"click_element","args":{"aiId":"ai-99","label":"다음"}}"#.to_string(),
    ]);

    let Ok((fb_tid, _)) = h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: tab.id.clone(),
            text: "다음 버튼 클릭해 줘".to_string(),
            skip_interview: Some(true),
            ..Default::default()
        })
        .await
    else {
        panic!("전송 실패");
    };
    sleep(Duration::from_millis(80)).await;
    let aid = h
        .emitter
        .hitl_approvals
        .lock()
        .ok()
        .and_then(|v| v.last().map(|a| a.action_id.clone()))
        .unwrap_or_default();
    assert!(!aid.is_empty());
    assert_eq!(
        h.service
            .resolve_hitl_action(&fb_tid, &aid, "approve", None, None)
            .await,
        Ok(true)
    );
    sleep(Duration::from_millis(100)).await;

    assert_eq!(
        h.webview.recorded_actions.lock().map(|v| v.len()).unwrap_or(0),
        4
    );
    assert!(h
        .emitter
        .finished
        .lock()
        .map(|v| v.last().is_some_and(|f| {
            f.inline_error
                .as_ref()
                .is_some_and(|e| e.code == "AI_INLINE_TOOL_FAILED")
        }))
        .unwrap_or(false));
}

#[tokio::test]
async fn 일반_10스텝상한_외부도메인_강제승인_및_비민감_type_text_검증을_확인한다() {
    let Some(h) = setup_ai_harness(0).await else {
        panic!("하네스 생성 실패");
    };
    let Ok((session, _, _)) = h.service.get_active_session().await else {
        panic!("세션 조회 실패");
    };
    let Ok(tab) = h
        .browser_repo
        .create_tab("https://docs.example.com", "문서", true)
        .await
    else {
        panic!("탭 생성 실패");
    };

    // 1) 비민감 type_text HITL 수정 입력 + actionId 불일치 거부 + DOM Diff 첨부
    if let Ok(mut dom_map) = h.webview.mock_dom_by_tab.lock() {
        dom_map.insert(
            tab.id.clone(),
            crate::clients::webview::RawDomContext {
                url: "https://docs.example.com".to_string(),
                title: "문서".to_string(),
                body_text: "검색 페이지".to_string(),
                elements: vec![crate::clients::webview::RawDomElement {
                    ai_id: "ai-search".to_string(),
                    tag: "input".to_string(),
                    role: Some("searchbox".to_string()),
                    input_type: Some("text".to_string()),
                    label: Some("검색어".to_string()),
                    bounds: None,
                    ..Default::default()
                }],
                ..Default::default()
            },
        );
    }
    h.llm.push_next_response(vec![
        r#"{"tool":"type_text","args":{"aiId":"ai-search","text":"초기값"}}"#.to_string(),
    ]);
    h.llm.push_next_response(vec!["입력 완료했습니다.".to_string()]);

    let Ok((tid1, _)) = h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: tab.id.clone(),
            text: "검색해 줘".to_string(),
            skip_interview: Some(true),
            ..Default::default()
        })
        .await
    else {
        panic!("전송 실패");
    };
    sleep(Duration::from_millis(80)).await;
    let aid1 = h
        .emitter
        .hitl_approvals
        .lock()
        .ok()
        .and_then(|v| v.last().map(|a| a.action_id.clone()))
        .unwrap_or_default();
    // 잘못된 actionId 거부
    assert_eq!(
        h.service
            .resolve_hitl_action(&tid1, "wrong-id", "approve", None, None)
            .await,
        Ok(false)
    );
    // 수정된 텍스트로 승인
    assert_eq!(
        h.service
            .resolve_hitl_action(&tid1, &aid1, "approve", Some("수정검색어".to_string()), None)
            .await,
        Ok(true)
    );
    sleep(Duration::from_millis(500)).await;

    let last_inputs = h.llm.recorded_inputs.lock().ok().and_then(|v| v.last().cloned());
    assert!(last_inputs.is_some_and(|i| i
        .messages
        .iter()
        .any(|m| m.content.contains("입력 글자 수: 5"))));

    // 2) 무단 외부 도메인 이동 -> 자율 실행에서도 강제 HITL -> 거절 사유 반환
    assert_eq!(h.service.set_autonomous_mode(true).await, Ok(true));
    h.llm.push_next_response(vec![
        r#"{"tool":"navigate","args":{"url":"https://evil.example.org/phish"}}"#.to_string(),
    ]);
    h.llm.push_next_response(vec!["거절되어 중단했습니다.".to_string()]);
    let Ok((tid2, _)) = h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: tab.id.clone(),
            text: "외부로 이동".to_string(),
            skip_interview: Some(true),
            ..Default::default()
        })
        .await
    else {
        panic!("전송 실패");
    };
    sleep(Duration::from_millis(80)).await;
    let aid2 = h
        .emitter
        .hitl_approvals
        .lock()
        .ok()
        .and_then(|v| v.last().filter(|a| a.forced_by_security).map(|a| a.action_id.clone()))
        .unwrap_or_default();
    assert!(!aid2.is_empty());
    assert_eq!(
        h.service
            .resolve_hitl_action(
                &tid2,
                &aid2,
                "reject",
                None,
                Some("신뢰할 수 없는 도메인".to_string())
            )
            .await,
        Ok(true)
    );
    sleep(Duration::from_millis(80)).await;
    assert!(h
        .llm
        .recorded_inputs
        .lock()
        .ok()
        .and_then(|v| v.last().cloned())
        .is_some_and(|i| i
            .messages
            .iter()
            .any(|m| m.content.contains("신뢰할 수 없는 도메인"))));

    // 3) 일반 10스텝 상한 도달 -> AI_INLINE_MAX_STEPS_REACHED
    for _ in 0..11 {
        h.llm.push_next_response(vec![
            r#"{"tool":"scroll","args":{"deltaY":200}}"#.to_string(),
        ]);
    }
    assert!(h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: tab.id.clone(),
            text: "계속 스크롤".to_string(),
            skip_interview: Some(true),
            ..Default::default()
        })
        .await
        .is_ok());
    sleep(Duration::from_millis(700)).await;
    assert!(h
        .emitter
        .finished
        .lock()
        .map(|v| v.last().is_some_and(|f| {
            f.inline_error
                .as_ref()
                .is_some_and(|e| e.code == "AI_INLINE_MAX_STEPS_REACHED")
        }))
        .unwrap_or(false));
}

#[tokio::test]
async fn wait_for_중단_플랜_돌발상황_인터뷰복구_및_탭전환_보안을_검증한다() {
    let Some(h) = setup_ai_harness(0).await else {
        panic!("하네스 생성 실패");
    };
    let Ok((session, _, _)) = h.service.get_active_session().await else {
        panic!("세션 조회 실패");
    };
    let Ok(tab) = h
        .browser_repo
        .create_tab("https://shop.example.com", "쇼핑", true)
        .await
    else {
        panic!("탭 생성 실패");
    };
    let Ok(pay_tab) = h
        .browser_repo
        .create_tab("https://pay.example.com/checkout", "결제", false)
        .await
    else {
        panic!("결제 탭 생성 실패");
    };

    // 1) wait_for 대기 중 ai_abort_task 즉시 중단
    if let Ok(mut d) = h.webview.mock_action_delay_ms.lock() {
        *d = 400;
    }
    h.llm.push_next_response(vec![
        r#"{"tool":"wait_for","args":{"text":"완료","timeoutMs":5000}}"#.to_string(),
    ]);
    let Ok((wait_tid, _)) = h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: tab.id.clone(),
            text: "로딩 대기".to_string(),
            skip_interview: Some(true),
            ..Default::default()
        })
        .await
    else {
        panic!("전송 실패");
    };
    sleep(Duration::from_millis(60)).await;
    assert_eq!(h.service.abort_task(&wait_tid).await, Ok(true));
    sleep(Duration::from_millis(60)).await;
    assert!(h
        .emitter
        .finished
        .lock()
        .map(|v| v.last().is_some_and(|f| f.outcome == "aborted"))
        .unwrap_or(false));
    if let Ok(mut d) = h.webview.mock_action_delay_ms.lock() {
        *d = 0;
    }

    // 2) switch_tab으로 민감 탭 이동 시 Protected 상태 유지 (ErrorOrAborted 덮어쓰기 금지)
    h.llm.push_next_response(vec![format!(
        r#"{{"tool":"switch_tab","args":{{"tabId":"{}"}}}}"#,
        pay_tab.id
    )]);
    assert!(h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: tab.id.clone(),
            text: "@결제 탭으로 이동".to_string(),
            mentioned_tab_ids: Some(vec![pay_tab.id.clone()]),
            skip_interview: Some(true),
            ..Default::default()
        })
        .await
        .is_ok());
    sleep(Duration::from_millis(80)).await;
    assert!(h
        .emitter
        .statuses
        .lock()
        .map(|v| v.last().is_some_and(|s| s.overlay_state == "Protected"))
        .unwrap_or(false));

    // 3) @plan 실행 중 돌발 차단 화면(품절) -> unexpected_blocker 인터뷰 복구 후 완료
    assert_eq!(h.service.set_autonomous_mode(true).await, Ok(true));
    if let Ok(mut ov) = h.webview.mock_dom_diff_override.lock() {
        *ov = Some(crate::clients::webview::DomDiffSummary {
            url_changed: false,
            new_alerts: vec!["품절된 상품입니다.".to_string()],
            focus_changed: false,
            summary: "알림 출현(품절)".to_string(),
        });
    }
    h.llm.push_next_response(vec![
        r#"[{"title":"현재 화면 맥락 분석"},{"title":"상품 담기 실행"}]"#.to_string(),
    ]);
    h.llm.push_next_response(vec![
        r#"{"tool":"click_element","args":{"aiId":"ai-buy","label":"담기"}}"#.to_string(),
    ]);
    h.llm.push_next_response(vec!["대안 상품으로 안내해 드렸습니다.".to_string()]);
    let Ok((plan_tid, _)) = h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: tab.id.clone(),
            text: "@plan 상품 담아줘".to_string(),
            skip_interview: Some(true),
            plan_mode: Some(true),
            ..Default::default()
        })
        .await
    else {
        panic!("전송 실패");
    };
    sleep(Duration::from_millis(50)).await;
    assert_eq!(
        h.service.resolve_plan(&plan_tid, "execute", None, None).await,
        Ok(true)
    );
    sleep(Duration::from_millis(500)).await;
    assert!(h
        .emitter
        .interviews
        .lock()
        .map(|v| v
            .last()
            .is_some_and(|i| i.reason.as_deref() == Some("unexpected_blocker")))
        .unwrap_or(false));
    let mut ans = HashMap::new();
    ans.insert("recovery".to_string(), "continue".to_string());
    assert_eq!(h.service.submit_interview(&plan_tid, ans).await, Ok(true));
    sleep(Duration::from_millis(120)).await;
    assert!(h
        .emitter
        .finished
        .lock()
        .map(|v| v.last().is_some_and(|f| f.outcome == "completed"))
        .unwrap_or(false));
}

#[tokio::test]
async fn select_option_수정_도구모음_dom_diff_첨부_및_플랜_20스텝_중단_stopped_step_id를_검증한다() {
    let Some(h) = setup_ai_harness(0).await else {
        panic!("하네스 생성 실패");
    };
    let Ok((session, _, _)) = h.service.get_active_session().await else {
        panic!("세션 조회 실패");
    };
    let Ok(tab) = h
        .browser_repo
        .create_tab("https://form.example.com", "폼", true)
        .await
    else {
        panic!("탭 생성 실패");
    };
    if let Ok(mut dom_map) = h.webview.mock_dom_by_tab.lock() {
        dom_map.insert(
            tab.id.clone(),
            RawDomContext {
                url: "https://form.example.com".to_string(),
                title: "폼".to_string(),
                body_text: "폼 본문입니다".to_string(),
                elements: vec![crate::clients::webview::RawDomElement {
                    ai_id: "ai-sel".to_string(),
                    tag: "select".to_string(),
                    role: None,
                    input_type: None,
                    label: Some("배송 옵션".to_string()),
                    bounds: None,
                    ..Default::default()
                }],
                ..Default::default()
            },
        );
    }

    // 1) select_option HITL 수정값 + read_page_text + press_key + wait_for(disappear) + open_new_tab + DOM Diff 첨부
    if let Ok(mut ov) = h.webview.mock_dom_diff_override.lock() {
        *ov = Some(crate::clients::webview::DomDiffSummary {
            url_changed: true,
            new_alerts: vec!["옵션이 적용되었습니다".to_string()],
            focus_changed: true,
            summary: "URL 변경, 포커스 이동".to_string(),
        });
    }
    h.llm.push_next_response(vec![
        r#"{"tool":"select_option","args":{"aiId":"ai-sel","value":"standard"}}"#.to_string(),
    ]);
    h.llm.push_next_response(vec![
        r#"{"tool":"press_key","args":{"aiId":"ai-sel","key":"Enter"}}"#.to_string(),
    ]);
    h.llm.push_next_response(vec![
        r#"{"tool":"wait_for","args":{"text":"로딩중","disappear":true,"timeoutMs":1000}}"#
            .to_string(),
    ]);
    h.llm.push_next_response(vec![
        r#"{"tool":"read_page_text","args":{}}"#.to_string(),
    ]);
    h.llm.push_next_response(vec![
        r#"{"tool":"open_new_tab","args":{"url":"https://form.example.com/done"}}"#
            .to_string(),
    ]);
    h.llm.push_next_response(vec!["모든 도구 실행 완료".to_string()]);

    let Ok((tid, _)) = h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: tab.id.clone(),
            text: "옵션 변경해 줘".to_string(),
            skip_interview: Some(true),
            ..Default::default()
        })
        .await
    else {
        panic!("전송 실패");
    };

    // select_option HITL 승인 (modifiedText -> express)
    sleep(Duration::from_millis(80)).await;
    let aid_sel = h
        .emitter
        .hitl_approvals
        .lock()
        .ok()
        .and_then(|v| v.last().map(|a| a.action_id.clone()))
        .unwrap_or_default();
    assert_eq!(
        h.service
            .resolve_hitl_action(&tid, &aid_sel, "approve", Some("express".to_string()), None)
            .await,
        Ok(true)
    );
    // press_key HITL 승인
    sleep(Duration::from_millis(520)).await;
    let aid_key = h
        .emitter
        .hitl_approvals
        .lock()
        .ok()
        .and_then(|v| v.last().map(|a| a.action_id.clone()))
        .unwrap_or_default();
    assert_eq!(
        h.service
            .resolve_hitl_action(&tid, &aid_key, "approve", None, None)
            .await,
        Ok(true)
    );
    sleep(Duration::from_millis(600)).await;

    assert!(h
        .webview
        .recorded_actions
        .lock()
        .map(|v| {
            v.iter().any(|(_, a)| {
                a.tool_name == "select_option" && a.value.as_deref() == Some("express")
            }) && v
                .iter()
                .any(|(_, a)| a.tool_name == "wait_for" && a.disappear == Some(true))
        })
        .unwrap_or(false));
    assert!(h
        .llm
        .recorded_inputs
        .lock()
        .ok()
        .and_then(|v| v.last().cloned())
        .is_some_and(|i| i
            .messages
            .iter()
            .any(|m| m.content.contains("URL 변경, 포커스 이동"))));

    // 2) @plan 실행 중 2단계에서 중단 시 stoppedStepId == "step-2" 보존
    assert_eq!(h.service.set_autonomous_mode(true).await, Ok(true));
    if let Ok(mut d) = h.webview.mock_action_delay_ms.lock() {
        *d = 250;
    }
    h.llm.push_next_response(vec![
        r#"[{"title":"첫 단계 스크롤"},{"title":"둘째 단계 스크롤"}]"#.to_string(),
    ]);
    h.llm.push_next_response(vec![
        r#"{"tool":"scroll","args":{"deltaY":100}}"#.to_string(),
    ]);
    h.llm.push_next_response(vec![
        r#"{"tool":"scroll","args":{"deltaY":100}}"#.to_string(),
    ]);
    let Ok((plan_abort_tid, _)) = h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: tab.id.clone(),
            text: "@plan 두 단계 실행".to_string(),
            skip_interview: Some(true),
            plan_mode: Some(true),
            ..Default::default()
        })
        .await
    else {
        panic!("전송 실패");
    };
    sleep(Duration::from_millis(50)).await;
    assert_eq!(
        h.service
            .resolve_plan(&plan_abort_tid, "execute", None, None)
            .await,
        Ok(true)
    );
    sleep(Duration::from_millis(330)).await;
    assert_eq!(h.service.abort_task(&plan_abort_tid).await, Ok(true));
    sleep(Duration::from_millis(120)).await;
    assert!(h
        .emitter
        .finished
        .lock()
        .map(|v| v.last().is_some_and(|f| {
            f.outcome == "aborted" && f.stopped_step_id.as_deref() == Some("step-2")
        }))
        .unwrap_or(false));
    assert!(h
        .emitter
        .plan_steps
        .lock()
        .map(|v| v.iter().any(|p| p.step_id == "step-2" && p.status == "aborted"))
        .unwrap_or(false));

    // 3) @plan 20스텝 초과 -> AI_INLINE_MAX_STEPS_REACHED
    if let Ok(mut d) = h.webview.mock_action_delay_ms.lock() {
        *d = 0;
    }
    h.llm.push_next_response(vec![
        r#"[{"title":"반복 스크롤"},{"title":"결과 확인"}]"#.to_string(),
    ]);
    for _ in 0..21 {
        h.llm.push_next_response(vec![
            r#"{"tool":"scroll","args":{"deltaY":50}}"#.to_string(),
        ]);
    }
    let Ok((plan_max_tid, _)) = h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: tab.id.clone(),
            text: "@plan 21스텝 테스트".to_string(),
            skip_interview: Some(true),
            plan_mode: Some(true),
            ..Default::default()
        })
        .await
    else {
        panic!("전송 실패");
    };
    sleep(Duration::from_millis(50)).await;
    assert_eq!(
        h.service
            .resolve_plan(&plan_max_tid, "execute", None, None)
            .await,
        Ok(true)
    );
    sleep(Duration::from_millis(900)).await;
    assert!(h
        .emitter
        .finished
        .lock()
        .map(|v| v.last().is_some_and(|f| {
            f.inline_error
                .as_ref()
                .is_some_and(|e| e.code == "AI_INLINE_MAX_STEPS_REACHED")
        }))
        .unwrap_or(false));
}

#[tokio::test]
async fn 단일액션_및_wait_for_타임아웃과_read_page_text_보안을_검증한다() {
    let Some(h) = setup_ai_harness(0).await else {
        panic!("하네스 생성 실패");
    };
    let Ok((session, _, _)) = h.service.get_active_session().await else {
        panic!("세션 조회 실패");
    };
    let Ok(tab) = h
        .browser_repo
        .create_tab("https://slow.example.com", "느린페이지", true)
        .await
    else {
        panic!("탭 생성 실패");
    };
    assert_eq!(h.service.set_autonomous_mode(true).await, Ok(true));

    // 1) wait_for 타임아웃 만료 -> AI_INLINE_TIMEOUT
    if let Ok(mut d) = h.webview.mock_action_delay_ms.lock() {
        *d = 1300;
    }
    h.llm.push_next_response(vec![
        r#"{"tool":"wait_for","args":{"text":"완료","timeoutMs":80}}"#.to_string(),
    ]);
    assert!(h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: tab.id.clone(),
            text: "대기".to_string(),
            skip_interview: Some(true),
            ..Default::default()
        })
        .await
        .is_ok());
    sleep(Duration::from_millis(1250)).await;
    assert!(h
        .emitter
        .finished
        .lock()
        .map(|v| v.last().is_some_and(|f| {
            f.inline_error
                .as_ref()
                .is_some_and(|e| e.code == "AI_INLINE_TIMEOUT")
        }))
        .unwrap_or(false));

    // 2) read_page_text 중 민감 입력 필드 감지 시 Protected Auto-Pause
    if let Ok(mut d) = h.webview.mock_action_delay_ms.lock() {
        *d = 0;
    }
    if let Ok(mut dom_map) = h.webview.mock_dom_by_tab.lock() {
        dom_map.insert(
            tab.id.clone(),
            RawDomContext {
                url: "https://slow.example.com".to_string(),
                title: "비밀번호".to_string(),
                body_text: "로그인".to_string(),
                has_sensitive_input: true,
                ..Default::default()
            },
        );
    }
    h.llm.push_next_response(vec![
        r#"{"tool":"read_page_text","args":{}}"#.to_string(),
    ]);
    assert!(h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: tab.id.clone(),
            text: "본문 읽어줘".to_string(),
            skip_interview: Some(true),
            ..Default::default()
        })
        .await
        .is_ok());
    sleep(Duration::from_millis(100)).await;
    assert!(h
        .emitter
        .statuses
        .lock()
        .map(|v| v.last().is_some_and(|s| s.overlay_state == "Protected"))
        .unwrap_or(false));
}

#[tokio::test]
async fn abort_tasks_for_tab_호출시_크래시_탭의_작업만_중단하고_정상_탭은_유지한다() {
    let Some(h) = setup_ai_harness(0).await else {
        panic!("AI 테스트 하네스 생성 실패");
    };

    let (tx_crash, mut rx_crash) = tokio::sync::watch::channel(false);
    let (tx_healthy, rx_healthy) = tokio::sync::watch::channel(false);

    if let Ok(mut senders) = h.service.controls.cancel_senders.lock() {
        senders.insert("task-crash".to_string(), tx_crash);
        senders.insert("task-healthy".to_string(), tx_healthy);
    }
    if let Ok(mut tabs) = h.service.controls.active_tab_by_task.lock() {
        tabs.insert("task-crash".to_string(), "tab-crash".to_string());
        tabs.insert("task-healthy".to_string(), "tab-healthy".to_string());
    }

    let aborted = h.service.abort_tasks_for_tab("tab-crash").await;
    assert_eq!(aborted, vec!["task-crash".to_string()]);
    assert!(*rx_crash.borrow_and_update());
    assert!(!*rx_healthy.borrow());

    let remaining_has_healthy = h
        .service
        .controls
        .cancel_senders
        .lock()
        .map(|g| g.contains_key("task-healthy") && !g.contains_key("task-crash"))
        .unwrap_or(false);
    assert!(remaining_has_healthy);
}

#[test]
fn 시스템_프롬프트에_10종_도구명과_json_규격이_포함된다() {
    for tool in [
        "navigate",
        "open_new_tab",
        "switch_tab",
        "click_element",
        "type_text",
        "press_key",
        "select_option",
        "scroll",
        "read_page_text",
        "wait_for",
    ] {
        assert!(
            super::STATIC_SYSTEM_PREFIX.contains(tool),
            "STATIC_SYSTEM_PREFIX에 도구 {tool} 누락"
        );
    }
    assert!(super::STATIC_SYSTEM_PREFIX.contains(r#"{"tool": "<도구명>", "args": { ... }}"#));
    assert!(super::STATIC_SYSTEM_PREFIX.contains("data-ai-id"));
}

#[test]
fn parse_tool_call_from_text가_순수_json과_코드펜스_json을_모두_파싱한다() {
    let pure = r#"{"tool":"type_text","args":{"aiId":"ai-1","text":"날씨","replace":true}}"#;
    let parsed_pure = super::tool_loop::parse_tool_call_from_text(pure);
    assert!(parsed_pure.is_some());
    if let Some(tc) = parsed_pure {
        assert_eq!(tc.tool, "type_text");
        assert_eq!(tc.args.get("aiId").and_then(|v| v.as_str()), Some("ai-1"));
        assert_eq!(tc.args.get("text").and_then(|v| v.as_str()), Some("날씨"));
    }

    let fenced = "```json\n{\"tool\":\"click_element\",\"args\":{\"aiId\":\"ai-2\"}}\n```";
    let parsed_fenced = super::tool_loop::parse_tool_call_from_text(fenced);
    assert!(parsed_fenced.is_some());
    if let Some(tc) = parsed_fenced {
        assert_eq!(tc.tool, "click_element");
        assert_eq!(tc.args.get("aiId").and_then(|v| v.as_str()), Some("ai-2"));
    }
}

#[test]
fn parse_plan_steps_from_text_정상_파싱_및_실패시_none을_반환한다() {
    let raw = r#"```json
[
  {"title": "검색창 찾기", "description": "ai-search 입력란 확인"},
  {"title": "검색어 입력 및 실행", "description": "type_text 후 Enter"}
]
```"#;
    let parsed = super::pipeline::parse_plan_steps_from_text(raw, "tab-1");
    assert!(parsed.is_some());
    if let Some(steps) = parsed {
        assert_eq!(steps.len(), 2);
        assert_eq!(steps[0].id, "step-1");
        assert_eq!(steps[0].title, "검색창 찾기");
        assert_eq!(steps[1].order, 2);
        assert_eq!(steps[1].target_tab_id.as_deref(), Some("tab-1"));
    }

    assert!(super::pipeline::parse_plan_steps_from_text("계획을 세울 수 없습니다.", "tab-1").is_none());
    assert!(super::pipeline::parse_plan_steps_from_text("[]", "tab-1").is_none());
}

#[test]
fn stream_output_filter가_도구_json은_억제하고_일반_한국어는_즉시_스트리밍한다() {
    let mut json_filter = super::pipeline::StreamOutputFilter::default();
    assert_eq!(json_filter.push("  "), None);
    assert_eq!(json_filter.push("{\"tool\":"), None);
    assert_eq!(json_filter.push("\"type_text\"}"), None);
    assert!(json_filter.was_suppressed());

    let mut fenced_filter = super::pipeline::StreamOutputFilter::default();
    assert_eq!(fenced_filter.push("```"), None);
    assert_eq!(fenced_filter.push("json\n"), None);
    assert_eq!(fenced_filter.push("{\"tool\":\"scroll\"}"), None);
    assert!(fenced_filter.was_suppressed());

    let mut text_filter = super::pipeline::StreamOutputFilter::default();
    assert_eq!(text_filter.push("  안"), Some("  안".to_string()));
    assert_eq!(text_filter.push("녕하세요"), Some("녕하세요".to_string()));
    assert!(!text_filter.was_suppressed());
}

#[test]
fn hitl_커서_좌표가_요소_bounds_중심과_비전_역변환을_정확히_계산한다() {
    let el = crate::clients::webview::RawDomElement {
        ai_id: "ai-5".to_string(),
        tag: "input".to_string(),
        role: None,
        input_type: Some("search".to_string()),
        label: Some("검색어를 입력해 주세요.".to_string()),
        bounds: Some(crate::clients::webview::ElementBounds {
            x: 400,
            y: 120,
            width: 320,
            height: 44,
        }),
        ..Default::default()
    };
    let coord = super::tool_loop::resolve_hitl_cursor_coord(
        Some(&el),
        &serde_json::json!({ "aiId": "ai-5", "text": "날씨" }),
    );
    assert_eq!(coord.x, 560);
    assert_eq!(coord.y, 142);

    // bounds가 없으면 args.x/y, 둘 다 없으면 (240, 180)
    let from_args = super::tool_loop::resolve_hitl_cursor_coord(
        None,
        &serde_json::json!({ "x": 700, "y": 300 }),
    );
    assert_eq!(from_args.x, 700);
    assert_eq!(from_args.y, 300);

    // 비전 1280x720 리사이즈 이미지 좌표 -> 1920x1080 뷰포트 CSS 좌표 역변환
    let scaled = super::tool_loop::scale_vision_coord_to_viewport(640, 360, 1280, 720, 1920.0, 1080.0);
    assert_eq!(scaled.x, 960);
    assert_eq!(scaled.y, 540);
}

#[test]
fn coordinate_mapper_다양한_dpi_및_클램핑과_오프셋을_정확히_계산한다() {
    use super::coordinate_mapper::CoordinateMapper;
    use crate::clients::webview::ViewportMetrics;

    // 125% DPI (논리 뷰포트 1536x864, 캡처 1280x720)
    let (mapper_125, fallback_125) = CoordinateMapper::from_metrics(
        Some(ViewportMetrics {
            viewport_css_w: 1536.0,
            viewport_css_h: 864.0,
            dpr: 1.25,
        }),
        (1280.0, 720.0),
        1280,
        720,
        0.0,
        0.0,
    );
    assert!(!fallback_125);
    let c1 = mapper_125.vision_img_to_viewport_css(640, 360);
    assert_eq!((c1.x, c1.y), (768, 432));

    // 150% DPI + 2분할 예약 오프셋 결합 검증
    let (mapper_150, _) = CoordinateMapper::from_metrics(
        Some(ViewportMetrics {
            viewport_css_w: 1280.0,
            viewport_css_h: 720.0,
            dpr: 1.5,
        }),
        (1000.0, 600.0),
        1280,
        720,
        400.0,
        0.0,
    );
    let c2 = mapper_150.vision_img_to_viewport_css(2000, -10);
    assert_eq!((c2.x, c2.y), (1679, 0));

    // viewportMetrics 누락 시 폴백 플래그 활성화
    let (mapper_fb, fallback_used) =
        CoordinateMapper::from_metrics(None, (1440.0, 900.0), 1280, 800, 0.0, 0.0);
    assert!(fallback_used);
    let c3 = mapper_fb.vision_img_to_viewport_css(640, 400);
    assert_eq!((c3.x, c3.y), (720, 450));
}

#[tokio::test]
async fn read_page_text_3모드와_민감정보_마스킹이_정상_동작한다() {
    let Some(h) = setup_ai_harness(0).await else {
        panic!("하네스 생성 실패");
    };
    let Ok((session, _, _)) = h.service.get_active_session().await else {
        panic!("세션 조회 실패");
    };
    let Ok(tab) = h
        .browser_repo
        .create_tab("https://article.example.com", "기사", true)
        .await
    else {
        panic!("탭 생성 실패");
    };
    if let Ok(mut dom_map) = h.webview.mock_dom_by_tab.lock() {
        dom_map.insert(
            tab.id.clone(),
            RawDomContext {
                url: "https://article.example.com".to_string(),
                title: "기사".to_string(),
                body_text: "전체 본문 sk-secret-12345678901234567890".to_string(),
                viewport_text: Some("현재 뷰포트 텍스트 sk-secret-12345678901234567890".to_string()),
                elements: vec![
                    crate::clients::webview::RawDomElement {
                        ai_id: "ai-1".to_string(),
                        tag: "button".to_string(),
                        role: Some("button".to_string()),
                        label: Some("검색".to_string()),
                        landmark: Some("header".to_string()),
                        state: None,
                        ..Default::default()
                    },
                    crate::clients::webview::RawDomElement {
                        ai_id: "ai-2".to_string(),
                        tag: "input".to_string(),
                        role: Some("textbox".to_string()),
                        label: Some("iframe 입력".to_string()),
                        frame_path: Some("f0".to_string()),
                        landmark: Some("iframe".to_string()),
                        state: Some("required".to_string()),
                        ..Default::default()
                    },
                ],
                ..Default::default()
            },
        );
    }

    h.llm.push_next_response(vec![
        r#"{"tool":"read_page_text","args":{"mode":"viewport"}}"#.to_string(),
    ]);
    h.llm.push_next_response(vec![
        r#"{"tool":"read_page_text","args":{"mode":"interactive_map"}}"#.to_string(),
    ]);
    h.llm.push_next_response(vec!["요약 완료".to_string()]);

    let Ok((_, _)) = h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: tab.id.clone(),
            text: "페이지 구조와 본문을 읽어줘".to_string(),
            skip_interview: Some(true),
            ..Default::default()
        })
        .await
    else {
        panic!("메시지 전송 실패");
    };
    sleep(Duration::from_millis(250)).await;

    let inputs = h.llm.recorded_inputs.lock().map(|g| g.clone()).unwrap_or_default();
    let joined: String = inputs
        .iter()
        .flat_map(|i| i.messages.iter().map(|m| m.content.as_str()))
        .collect::<Vec<_>>()
        .join("\n");
    assert!(joined.contains("현재 뷰포트 텍스트"));
    assert!(joined.contains("[MASKED]"));
    assert!(!joined.contains("sk-secret-12345678901234567890"));
    assert!(joined.contains("## header"));
    assert!(joined.contains("[ai-1] button \"검색\""));
    assert!(joined.contains("## iframe"));
    assert!(joined.contains("[ai-2] textbox \"iframe 입력\" (required)"));
}

#[tokio::test]
async fn go_back_히스토리_없음과_qa_diagnostics_마스킹이_정상_동작한다() {
    let Some(h) = setup_ai_harness(0).await else {
        panic!("하네스 생성 실패");
    };
    let Ok((session, _, _)) = h.service.get_active_session().await else {
        panic!("세션 조회 실패");
    };
    let Ok(tab) = h
        .browser_repo
        .create_tab("https://qa.example.com", "QA 페이지", true)
        .await
    else {
        panic!("탭 생성 실패");
    };

    if let Ok(mut dom_map) = h.webview.mock_dom_by_tab.lock() {
        dom_map.insert(
            tab.id.clone(),
            RawDomContext {
                url: "https://qa.example.com".to_string(),
                title: "QA 페이지".to_string(),
                body_text: "QA 본문".to_string(),
                qa_diagnostics: Some(crate::clients::webview::QaDiagnostics {
                    console_errors: vec![crate::clients::webview::QaConsoleError {
                        kind: "console.error".to_string(),
                        message: "Token leaked: sk-secret-12345678901234567890".to_string(),
                        source: Some("https://qa.example.com/app.js".to_string()),
                    }],
                    has_horizontal_overflow: true,
                    viewport_width: 1280,
                    scroll_width: 1440,
                    overflow_elements: vec![crate::clients::webview::QaOverflowElement {
                        tag: "div".to_string(),
                        class_name: "wide-banner".to_string(),
                        overflow_px: 160,
                    }],
                }),
                ..Default::default()
            },
        );
    }

    h.llm.push_next_response(vec![r#"{"tool":"go_back","args":{}}"#.to_string()]);
    h.llm.push_next_response(vec![
        r#"{"tool":"read_page_text","args":{"mode":"qa_diagnostics"}}"#.to_string(),
    ]);
    h.llm.push_next_response(vec!["QA 진단 완료".to_string()]);

    let Ok((_, _)) = h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: tab.id.clone(),
            text: "뒤로가기 및 QA 진단 실행".to_string(),
            skip_interview: Some(true),
            ..Default::default()
        })
        .await
    else {
        panic!("메시지 전송 실패");
    };
    sleep(Duration::from_millis(250)).await;

    let inputs = h.llm.recorded_inputs.lock().map(|g| g.clone()).unwrap_or_default();
    let joined: String = inputs
        .iter()
        .flat_map(|i| i.messages.iter().map(|m| m.content.as_str()))
        .collect::<Vec<_>>()
        .join("\n");
    assert!(joined.contains("이전 페이지 히스토리가 없습니다"));
    assert!(joined.contains("[qa_diagnostics]"));
    assert!(joined.contains("[MASKED]"));
    assert!(!joined.contains("sk-secret-12345678901234567890"));
    assert!(joined.contains("wide-banner"));
    assert!(joined.contains("overflowPx=160"));
}

#[tokio::test]
async fn allowed_tabs_계보_switch_tab_왕복_및_외부도메인_강제_hitl을_검증한다() {
    let Some(h) = setup_ai_harness(0).await else {
        panic!("하네스 생성 실패");
    };
    let Ok((session, _, _)) = h.service.get_active_session().await else {
        panic!("세션 조회 실패");
    };
    let Ok(origin_tab) = h
        .browser_repo
        .create_tab("https://app.example.com/start", "원본 탭", true)
        .await
    else {
        panic!("원본 탭 생성 실패");
    };

    if let Ok(mut dom_map) = h.webview.mock_dom_by_tab.lock() {
        dom_map.insert(
            origin_tab.id.clone(),
            RawDomContext {
                url: "https://app.example.com/start".to_string(),
                title: "원본 탭".to_string(),
                body_text: "원본 본문".to_string(),
                ..Default::default()
            },
        );
    }

    // open_new_tab으로 외부 도메인 파생 탭 생성 -> switch_tab으로 원본 탭 복귀
    let origin_id = origin_tab.id.clone();
    h.llm.push_next_response(vec![
        r#"{"tool":"open_new_tab","args":{"url":"https://other.example.org/page"}}"#.to_string(),
    ]);
    h.llm.push_next_response(vec![
        format!(r#"{{"tool":"switch_tab","args":{{"tabId":"{origin_id}"}}}}"#),
    ]);
    h.llm.push_next_response(vec!["왕복 완료".to_string()]);

    let Ok((tid, _)) = h
        .service
        .send_message(SendMessageInput {
            session_id: session.id.clone(),
            tab_id: origin_tab.id.clone(),
            text: "새 탭 열었다가 원본으로 돌아와줘".to_string(),
            skip_interview: Some(true),
            ..Default::default()
        })
        .await
    else {
        panic!("메시지 전송 실패");
    };
    sleep(Duration::from_millis(80)).await;
    // 외부 도메인 open_new_tab 강제 HITL 승인
    let aid = h
        .emitter
        .hitl_approvals
        .lock()
        .ok()
        .and_then(|v| v.last().map(|a| a.action_id.clone()))
        .unwrap_or_default();
    if !aid.is_empty() {
        let _ = h
            .service
            .resolve_hitl_action(&tid, &aid, "approve", None, None)
            .await;
    }
    sleep(Duration::from_millis(250)).await;

    let inputs = h.llm.recorded_inputs.lock().map(|g| g.clone()).unwrap_or_default();
    let joined: String = inputs
        .iter()
        .flat_map(|i| i.messages.iter().map(|m| m.content.as_str()))
        .collect::<Vec<_>>()
        .join("\n");
    assert!(joined.contains("원본 탭 복귀 시 go_back 대신 switch_tab"));
    assert!(joined.contains("탭 전환 완료"));

    // SecurityService 외부 도메인 파생 탭 강제 HITL 단위 검증
    assert!(h
        .security
        .check_external_derived_tab_gate("click_element", true)
        .is_some());
    assert!(h
        .security
        .check_external_derived_tab_gate("read_page_text", true)
        .is_none());

    // 닫힌 탭 폴백: 비허용 탭만 남아 있으면 None(차단), 허용 탭이 있으면 그쪽으로 폴백
    let Ok(other_tab) = h
        .browser_repo
        .create_tab("https://unauth.example.com", "비허용 탭", true)
        .await
    else {
        panic!("비허용 탭 생성 실패");
    };
    let only_closed_allowed = std::collections::HashMap::new();
    let Ok((all_tabs, _, _)) = h.service.browser.get_tabs().await else {
        panic!("탭 목록 조회 실패");
    };
    assert!(super::tool_loop::resolve_closed_tab_fallback_id(
        None,
        &all_tabs,
        &only_closed_allowed
    )
    .is_none());

    let mut with_origin_allowed = std::collections::HashMap::new();
    with_origin_allowed.insert(
        origin_tab.id.clone(),
        super::TabLineage {
            parent_tab_id: None,
            is_derived: false,
            is_external_domain: false,
        },
    );
    let fb = super::tool_loop::resolve_closed_tab_fallback_id(
        None,
        &all_tabs,
        &with_origin_allowed,
    );
    assert_eq!(fb.as_deref(), Some(origin_tab.id.as_str()));
    assert_ne!(fb.as_deref(), Some(other_tab.id.as_str()));
}

#[test]
fn task_budget_tracker가_실행_대기_hitl_및_하드컷을_독립_추적한다() {
    use super::budget_tracker::TaskBudgetTracker;
    let mut tracker = TaskBudgetTracker::with_limits(
        Duration::from_secs(120),
        Duration::from_secs(90),
        Duration::from_secs(420),
    );
    tracker.record_wait_for_test(Duration::from_secs(90));
    assert!(tracker.is_wait_exhausted());
    assert!(!tracker.is_exec_exhausted());

    tracker.record_hitl_for_test(Duration::from_secs(200));
    assert!(!tracker.is_exec_exhausted());

    tracker.record_exec_for_test(Duration::from_secs(120));
    assert!(tracker.is_exec_exhausted());

    let (e_ms, w_ms, h_ms) = tracker.snapshot_ms();
    assert!(e_ms >= 120_000);
    assert_eq!(w_ms, 90_000);
    assert_eq!(h_ms, 200_000);
}

#[tokio::test]
async fn risk_tier_3단계_분류와_3단_실행모드_및_no_dom_effect_안전가드를_검증한다() {
    use crate::domains::security::service::{ExecutionMode, RiskTier, ToolGateDecision};
    let Some(h) = setup_ai_harness(0).await else {
        panic!("하네스 생성 실패");
    };

    // 1) 검색 <button type="submit"> Tier 2 완화 vs 일반 submit Tier 3
    let search_submit = h
        .security
        .evaluate_tool_gate_tiered(
            "click_element",
            "검색",
            None,
            Some("https://example.com"),
            false,
            ExecutionMode::Autonomous,
            false,
            false,
            Some("button"),
            Some("submit"),
            Some("role=search"),
            &[],
            None,
        )
        .await
        .ok();
    assert!(matches!(
        search_submit,
        Some(ref o) if o.tier == RiskTier::ReversibleWrite && matches!(o.decision, ToolGateDecision::Allowed)
    ));

    let pay_submit = h
        .security
        .evaluate_tool_gate_tiered(
            "click_element",
            "주문하기",
            None,
            Some("https://example.com"),
            false,
            ExecutionMode::Autonomous,
            false,
            false,
            Some("button"),
            Some("submit"),
            None,
            &[],
            None,
        )
        .await
        .ok();
    assert!(matches!(
        pay_submit,
        Some(ref o) if o.tier == RiskTier::SensitiveWrite && matches!(o.decision, ToolGateDecision::RequireHitl { forced_by_security: true, .. })
    ));

    // 2) Confirm + 세션 토글: Tier 2 통과, Tier 3 강제 HITL 유지
    let tier2_toggled = h
        .security
        .evaluate_tool_gate_tiered(
            "type_text",
            "검색어",
            None,
            Some("https://example.com"),
            false,
            ExecutionMode::Confirm,
            true,
            false,
            Some("input"),
            Some("text"),
            None,
            &[],
            None,
        )
        .await
        .ok();
    assert!(matches!(
        tier2_toggled,
        Some(ref o) if matches!(o.decision, ToolGateDecision::Allowed)
    ));

    // 3) FullAutoAfk: Tier 3 자동 승인 + auto_approved_by_afk = true, 단 blocked_domains는 차단
    let afk_tier3 = h
        .security
        .evaluate_tool_gate_tiered(
            "click_element",
            "결제하기",
            None,
            Some("https://example.com"),
            false,
            ExecutionMode::FullAutoAfk,
            false,
            false,
            Some("button"),
            Some("submit"),
            None,
            &[],
            None,
        )
        .await
        .ok();
    assert!(matches!(
        afk_tier3,
        Some(ref o) if o.auto_approved_by_afk && matches!(o.decision, ToolGateDecision::Allowed)
    ));

    // 4) NoDomEffect 안전장치: Tier 3 및 체크박스·제출 버튼 재클릭 금지
    let checkbox_el = crate::clients::webview::RawDomElement {
        ai_id: "ai-cb".to_string(),
        tag: "input".to_string(),
        input_type: Some("checkbox".to_string()),
        ..Default::default()
    };
    assert!(super::tool_loop::is_no_dom_effect_reclick_forbidden(
        RiskTier::ReversibleWrite,
        Some(&checkbox_el)
    ));
    assert!(super::tool_loop::is_no_dom_effect_reclick_forbidden(
        RiskTier::SensitiveWrite,
        None
    ));
}

#[tokio::test]
async fn phase4_skill_service_crud_normalization_and_security() {
    let Some(h) = setup_ai_harness(0).await else {
        panic!("하네스 초기화 실패");
    };
    let tmp_path = std::env::temp_dir().join(format!(
        "glance-skills-test-{}.json",
        uuid::Uuid::new_v4()
    ));
    let persistent = SkillService::new(Some(tmp_path.clone()), Arc::clone(&h.security));

    // 예약어 거부
    let reserved = persistent
        .upsert_skill(crate::domains::skills::service::UpsertSkillInput {
            slug: "@plan".to_string(),
            name: "예약어".to_string(),
            prompt: "본문".to_string(),
            ..Default::default()
        })
        .await;
    assert!(reserved.is_err());

    // 정규화 및 생성
    let created = persistent
        .upsert_skill(crate::domains::skills::service::UpsertSkillInput {
            slug: "  @News Digest  ".to_string(),
            name: "뉴스 요약".to_string(),
            description: "오늘 뉴스 요약".to_string(),
            prompt: "핵심 3줄 요약".to_string(),
            target_urls: vec!["https://example.com".to_string()],
            use_plan_mode: true,
            ..Default::default()
        })
        .await;
    let Ok(skill) = created else {
        panic!("스킬 생성 실패");
    };
    assert_eq!(skill.slug, "news-digest");

    // 대소문자 무시 중복 거부
    let dup = persistent
        .upsert_skill(crate::domains::skills::service::UpsertSkillInput {
            slug: "NEWS-DIGEST".to_string(),
            name: "중복".to_string(),
            prompt: "본문".to_string(),
            ..Default::default()
        })
        .await;
    assert!(dup.is_err());

    // 차단 도메인 거부
    let _ = h.security.upsert_blocked_domain("blocked.example", true).await;
    let blocked = persistent
        .upsert_skill(crate::domains::skills::service::UpsertSkillInput {
            slug: "blocked-skill".to_string(),
            name: "차단".to_string(),
            prompt: "본문".to_string(),
            target_urls: vec!["https://blocked.example/path".to_string()],
            ..Default::default()
        })
        .await;
    assert!(blocked.is_err());

    // 파일 영속화 복원 확인
    let reloaded = SkillService::new(Some(tmp_path.clone()), Arc::clone(&h.security));
    assert_eq!(reloaded.list_skills().len(), 1);
    assert_eq!(reloaded.list_skills()[0].slug, "news-digest");
    assert_eq!(reloaded.delete_skill(&skill.id), Ok(true));
    let _ = std::fs::remove_file(tmp_path);
}

#[tokio::test]
async fn phase4_skill_toc_and_get_skill_tier1_execution() {
    let Some(h) = setup_ai_harness(0).await else {
        panic!("하네스 초기화 실패");
    };
    let Ok(tab) = h.browser_repo.create_tab("https://example.com", "Example", true).await else {
        panic!("탭 생성 실패");
    };
    let Ok(session) = h.repo.create_session(&tab.id).await else {
        panic!("세션 생성 실패");
    };
    let _ = h
        .skills
        .upsert_skill(crate::domains::skills::service::UpsertSkillInput {
            slug: "news-summary".to_string(),
            name: "뉴스 요약".to_string(),
            description: "헤드라인 3줄 요약".to_string(),
            prompt: "UNIQUE_SKILL_BODY_SECRET_TEXT".to_string(),
            ..Default::default()
        })
        .await;

    h.llm.push_next_response(vec![
        r#"{"tool":"get_skill","args":{"slug":"news-summary"}}"#.to_string(),
    ]);
    h.llm.push_next_response(vec![
        r#"{"tool":"get_skill","args":{}}"#.to_string(),
    ]);
    h.llm.push_next_response(vec!["요약 완료했습니다.".to_string()]);

    let Ok((_, _)) = h
        .service
        .send_message(SendMessageInput {
            session_id: session.id,
            tab_id: tab.id,
            text: "내 뉴스 스킬 확인해 줘".to_string(),
            skip_interview: Some(true),
            ..Default::default()
        })
        .await
    else {
        panic!("전송 실패");
    };
    sleep(Duration::from_millis(350)).await;

    let recorded = h.llm.recorded_inputs.lock().ok().map(|v| v.clone()).unwrap_or_default();
    assert!(recorded.len() >= 2);
    // 첫 요청에는 경량 목차만 들어가고 본문은 들어가지 않아야 함
    let first_prompt = recorded[0]
        .messages
        .iter()
        .map(|m| m.content.as_str())
        .collect::<Vec<_>>()
        .join("\n");
    assert!(first_prompt.contains("@news-summary"));
    assert!(!first_prompt.contains("UNIQUE_SKILL_BODY_SECRET_TEXT"));

    // Tier 1 자동 통과로 HITL 없이 두 번째 요청에 스킬 본문이 전달됨
    assert!(h
        .emitter
        .hitl_approvals
        .lock()
        .ok()
        .is_some_and(|v| v.is_empty()));
    let second_prompt = recorded[1]
        .messages
        .iter()
        .map(|m| m.content.as_str())
        .collect::<Vec<_>>()
        .join("\n");
    assert!(second_prompt.contains("UNIQUE_SKILL_BODY_SECRET_TEXT"));
}

#[tokio::test]
async fn phase4_save_skill_requires_approval_even_in_full_auto_afk() {
    let Some(h) = setup_ai_harness(0).await else {
        panic!("하네스 초기화 실패");
    };
    let Ok(tab) = h.browser_repo.create_tab("https://example.com", "Example", true).await else {
        panic!("탭 생성 실패");
    };
    let Ok(session) = h.repo.create_session(&tab.id).await else {
        panic!("세션 생성 실패");
    };
    assert!(h
        .service
        .set_execution_mode(crate::domains::security::service::ExecutionMode::FullAutoAfk)
        .await
        .is_ok());

    h.llm.push_next_response(vec![
        r#"{"tool":"save_skill","args":{"slug":"auto-check","name":"자동 체크","description":"설명","prompt":"본문 지침"}}"#
            .to_string(),
    ]);
    h.llm.push_next_response(vec!["스킬을 저장했습니다.".to_string()]);

    let Ok((tid, _)) = h
        .service
        .send_message(SendMessageInput {
            session_id: session.id,
            tab_id: tab.id,
            text: "이 작업 스킬로 저장해 줘".to_string(),
            skip_interview: Some(true),
            ..Default::default()
        })
        .await
    else {
        panic!("전송 실패");
    };
    sleep(Duration::from_millis(120)).await;

    // 승인 전에는 저장되지 않아야 함
    assert!(h.skills.list_skills().is_empty());
    assert!(h
        .emitter
        .skill_save_requests
        .lock()
        .ok()
        .is_some_and(|v| v.len() == 1 && v[0].slug == "auto-check"));

    assert_eq!(h.service.resolve_skill_save(&tid, true).await, Ok(true));
    sleep(Duration::from_millis(300)).await;
    assert_eq!(h.skills.list_skills().len(), 1);
    assert_eq!(h.skills.list_skills()[0].slug, "auto-check");
}

#[tokio::test]
async fn phase4_skill_slug_execution_composes_prompt_and_opens_target_urls() {
    let Some(h) = setup_ai_harness(0).await else {
        panic!("하네스 초기화 실패");
    };
    let Ok(tab) = h.browser_repo.create_tab("https://example.com", "Example", true).await else {
        panic!("탭 생성 실패");
    };
    let Ok(session) = h.repo.create_session(&tab.id).await else {
        panic!("세션 생성 실패");
    };
    let _ = h
        .skills
        .upsert_skill(crate::domains::skills::service::UpsertSkillInput {
            slug: "daily-brief".to_string(),
            name: "데일리 브리핑".to_string(),
            description: "대상 URL 열기 및 요약".to_string(),
            prompt: "대상 페이지의 핵심만 3줄로 정리해 줘.".to_string(),
            target_urls: vec!["https://example.com/brief".to_string()],
            use_plan_mode: false,
            ..Default::default()
        })
        .await;

    h.llm.push_next_response(vec!["브리핑 완료입니다.".to_string()]);
    let Ok((_, _)) = h
        .service
        .send_message(SendMessageInput {
            session_id: session.id,
            tab_id: tab.id,
            text: "".to_string(),
            skill_slug: Some("daily-brief".to_string()),
            skip_interview: Some(true),
            ..Default::default()
        })
        .await
    else {
        panic!("스킬 단독 실행 실패");
    };
    sleep(Duration::from_millis(300)).await;

    let tabs = h.browser_repo.list_tabs().await.unwrap_or_default();
    assert!(tabs.iter().any(|t| t.url == "https://example.com/brief"));
    let updated = h.skills.get_by_slug("daily-brief");
    assert_eq!(updated.map(|s| s.use_count), Some(1));
}

#[tokio::test]
async fn ai_페이지_번역_경량모델_매핑_json_파싱_폴백_및_보안_차단이_동작한다() {
    use super::translator::{
        parse_translate_batch_json, resolve_lightweight_translate_model, TranslateBatchRequest,
        TranslateItemInput,
    };
    use crate::clients::llm::ProviderType;

    // 1) 프로바이더별 경량 모델 매핑
    assert_eq!(
        resolve_lightweight_translate_model(ProviderType::Google),
        "gemini-3.1-flash-lite"
    );
    assert_eq!(
        resolve_lightweight_translate_model(ProviderType::Anthropic),
        "claude-haiku-5-5"
    );
    assert_eq!(
        resolve_lightweight_translate_model(ProviderType::Exaone),
        crate::clients::llm::EXAONE_FIXED_MODEL
    );

    // 2) JSON 파싱 및 누락/손상 항목 원문 유지 폴백
    let items = vec![
        TranslateItemInput {
            id: "0".to_string(),
            text: "Hello".to_string(),
        },
        TranslateItemInput {
            id: "1".to_string(),
            text: "World".to_string(),
        },
    ];
    let parsed = parse_translate_batch_json("```json\n{\"0\":\"안녕하세요\"}\n```", &items);
    assert_eq!(parsed[0].translated, "안녕하세요");
    assert_eq!(parsed[1].translated, "World");

    // 3) glance:// 내부 페이지 및 blocked_domains 차단
    let Some(h) = setup_ai_harness(0).await else {
        panic!("하네스 초기화 실패");
    };
    let Ok(internal_tab) = h.browser_repo.create_tab("glance://settings", "설정", true).await else {
        panic!("내부 탭 생성 실패");
    };
    let internal_err = h
        .service
        .translate_page_batch(TranslateBatchRequest {
            tab_id: internal_tab.id,
            request_id: "req-int".to_string(),
            items: items.clone(),
        })
        .await;
    assert!(internal_err.is_err());

    let _ = h.security.upsert_blocked_domain("blocked-tr.example", true).await;
    let Ok(blocked_tab) = h
        .browser_repo
        .create_tab("https://blocked-tr.example/article", "차단", true)
        .await
    else {
        panic!("차단 탭 생성 실패");
    };
    let blocked_err = h
        .service
        .translate_page_batch(TranslateBatchRequest {
            tab_id: blocked_tab.id,
            request_id: "req-blk".to_string(),
            items,
        })
        .await;
    assert!(blocked_err.is_err());
}

#[tokio::test]
async fn popup_예약어_차단_open_ai_popup_전환_및_3b_hitl_오버레이_라우팅을_검증한다() {
    use crate::domains::skills::service::SkillService;

    // 1) SkillService에서 popup 시스템 예약어 차단
    assert!(SkillService::normalize_and_validate_slug("popup").is_err());
    assert!(SkillService::normalize_and_validate_slug("@popup").is_err());

    // 2) open_ai_popup(Tier 1) 호출 후 ai-popup-* 타깃 전환 및 HITL route_to_overlay: true 발행
    let Some(h) = setup_ai_harness(0).await else {
        panic!("하네스 초기화 실패");
    };
    let Ok(session) = h.service.get_active_session().await else {
        panic!("세션 생성 실패");
    };
    let Ok(tab) = h
        .service
        .browser
        .create_tab(Some("https://safe.example.com".to_string()), None, Some(true))
        .await
    else {
        panic!("탭 생성 실패");
    };

    h.llm.push_next_response(vec![
        r#"{"tool":"open_ai_popup","args":{"url":"https://popup.example.com/search"}}"#.to_string(),
    ]);
    h.llm.push_next_response(vec![
        r#"{"tool":"click_element","args":{"x":120,"y":200}}"#.to_string(),
    ]);
    h.llm.push_next_response(vec!["팝업에서 확인했습니다.".to_string()]);

    let Ok((task_id, _)) = h
        .service
        .send_message(SendMessageInput {
            session_id: session.0.id,
            tab_id: tab.id.clone(),
            text: "팝업에서 검색해줘".to_string(),
            skip_interview: Some(true),
            ..Default::default()
        })
        .await
    else {
        panic!("전송 실패");
    };

    // HITL 요청 이벤트 대기 후 승인
    let mut hitl_event = None;
    for _ in 0..40 {
        if let Some(ev) = h
            .emitter
            .hitl_approvals
            .lock()
            .ok()
            .and_then(|v| v.last().cloned())
        {
            hitl_event = Some(ev);
            break;
        }
        sleep(Duration::from_millis(40)).await;
    }
    let Some(ev) = hitl_event else {
        panic!("route_to_overlay HITL 이벤트가 발행되지 않았습니다.");
    };
    assert!(ev.route_to_overlay);
    assert!(ev.tab_id.starts_with("ai-popup-"));
    assert!(h
        .webview
        .hitl_popovers
        .lock()
        .map(|v| v.is_empty())
        .unwrap_or(false));

    let _ = h
        .service
        .resolve_hitl_action(&task_id, &ev.action_id, "approve", None, None)
        .await;
    sleep(Duration::from_millis(250)).await;

    // 작업 완료 후에도 ai_popup 창은 자동 닫히지 않고 유지됨
    assert!(h.service.browser.get_ai_popup_state().is_some());
}
