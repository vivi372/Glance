use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Mutex;
use url::Url;

use crate::domains::security::repository::{BlockedDomainDto, SecurityRepository};
use crate::shared::error::{AppError, AppResult};

const SENSITIVE_HOSTS: &[&str] = &[
    "pay.",
    "checkout.",
    "payment.",
    "toss.im",
    "tosspayments.com",
    "inicis.com",
    "kcp.co.kr",
    "stripe.com",
    "paypal.com",
];

const SENSITIVE_PATH_PREFIXES: &[&str] = &["/checkout", "/payment", "/login", "/oauth", "/signin"];

#[derive(Debug, Clone, serde::Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PageProtectionStatus {
    pub is_sensitive: bool,
    pub is_blocked_domain: bool,
    pub reason: Option<String>,
    pub has_temporary_override: bool,
}

pub struct SecurityService {
    repo: SecurityRepository,
    sensitive_overrides: Mutex<HashMap<String, Option<String>>>,
    last_seen_urls: Mutex<HashMap<String, String>>,
}

impl SecurityService {
    pub fn new(repo: SecurityRepository) -> Self {
        Self {
            repo,
            sensitive_overrides: Mutex::new(HashMap::new()),
            last_seen_urls: Mutex::new(HashMap::new()),
        }
    }

    pub async fn list_blocked_domains(&self) -> AppResult<Vec<BlockedDomainDto>> {
        self.repo.list_blocked_domains().await
    }

    pub async fn upsert_blocked_domain(
        &self,
        domain_pattern: &str,
        is_enabled: bool,
    ) -> AppResult<BlockedDomainDto> {
        let normalized = normalize_domain_pattern(domain_pattern)?;
        self.repo
            .upsert_blocked_domain(&normalized, is_enabled)
            .await
    }

    pub async fn delete_blocked_domain(&self, id: &str) -> AppResult<bool> {
        let trimmed = id.trim();
        if trimmed.is_empty() {
            return Err(AppError::security_validation_failed(
                "삭제할 차단 도메인 식별자가 비어 있습니다.",
            ));
        }
        self.repo.delete_blocked_domain(trimmed).await
    }

    /// 주어진 호스트가 활성화된 차단 도메인 패턴에 해당하는지 판별합니다(후속 Unit 연동용).
    pub async fn is_host_blocked(&self, host: &str) -> AppResult<bool> {
        let normalized_host = host.trim().to_ascii_lowercase();
        if normalized_host.is_empty() {
            return Ok(false);
        }
        let items = self.repo.list_blocked_domains().await?;
        Ok(items.into_iter().filter(|d| d.is_enabled).any(|d| {
            let pattern = d.domain_pattern.to_ascii_lowercase();
            if let Some(suffix) = pattern.strip_prefix("*.") {
                normalized_host == suffix || normalized_host.ends_with(&format!(".{suffix}"))
            } else {
                normalized_host == pattern || normalized_host.ends_with(&format!(".{pattern}"))
            }
        }))
    }

    /// 1단계 보안: 사용자 차단 도메인 여부를 검사합니다(`[1회 허용]` 토큰을 소모하지 않음).
    pub async fn ensure_not_blocked_domain(&self, url: &str) -> AppResult<()> {
        let host = Url::parse(url)
            .ok()
            .and_then(|u| u.host_str().map(|h| h.to_ascii_lowercase()))
            .unwrap_or_default();

        if self.is_host_blocked(&host).await? {
            return Err(AppError::security_blocked_domain(
                "보안 차단 도메인에서는 페이지 정보를 수집할 수 없습니다.",
            ));
        }
        Ok(())
    }

    /// 1단계 보안: 수집 전 URL/차단 도메인 사전 검사(`[1회 허용]` 토큰을 소모하지 않음, 0바이트 차단용).
    pub async fn peek_url_collection_gate(
        &self,
        tab_id: &str,
        url: &str,
    ) -> AppResult<Option<String>> {
        self.ensure_not_blocked_domain(url).await?;
        let host = Url::parse(url)
            .ok()
            .and_then(|u| u.host_str().map(|h| h.to_ascii_lowercase()))
            .unwrap_or_default();

        if let Some(reason) = detect_sensitive_reason(url, &host, false) {
            if !self.has_valid_override_for_url(tab_id, url, false) {
                return Ok(Some(reason));
            }
        }
        Ok(None)
    }

    /// 1단계 보안: 현재 탭 URL의 민감 페이지·차단 도메인·임시 허용 상태를 조회합니다(`[1회 허용]` 토큰을 소모하지 않음).
    pub async fn check_page_protection(
        &self,
        tab_id: &str,
        url: &str,
    ) -> AppResult<PageProtectionStatus> {
        if let Ok(mut urls) = self.last_seen_urls.lock() {
            urls.insert(tab_id.to_string(), url.to_string());
        }
        let host = Url::parse(url)
            .ok()
            .and_then(|u| u.host_str().map(|h| h.to_ascii_lowercase()))
            .unwrap_or_default();

        let is_blocked_domain = self.is_host_blocked(&host).await?;
        let sensitive_reason = detect_sensitive_reason(url, &host, false);
        let is_sensitive = sensitive_reason.is_some();
        let has_temporary_override = if is_sensitive {
            self.has_valid_override_for_url(tab_id, url, false)
        } else {
            false
        };
        let reason = if is_blocked_domain {
            Some("보안 차단 도메인에서는 페이지 정보를 수집할 수 없습니다.".to_string())
        } else {
            sensitive_reason
        };

        Ok(PageProtectionStatus {
            is_sensitive,
            is_blocked_domain,
            reason,
            has_temporary_override,
        })
    }

    /// 1단계 보안: 사용자 차단 도메인 및 민감 페이지(Auto-Pause) 여부를 검사합니다.
    pub async fn check_collection_gate(
        &self,
        tab_id: &str,
        url: &str,
        has_sensitive_input: bool,
    ) -> AppResult<Option<String>> {
        self.ensure_not_blocked_domain(url).await?;
        let host = Url::parse(url)
            .ok()
            .and_then(|u| u.host_str().map(|h| h.to_ascii_lowercase()))
            .unwrap_or_default();

        if let Some(reason) = detect_sensitive_reason(url, &host, has_sensitive_input) {
            if !self.has_valid_override_for_url(tab_id, url, true) {
                return Ok(Some(reason));
            }
        }

        Ok(None)
    }

    /// 1단계 보안 `[1회 허용]` 토큰이 현재 탭·URL에 유효한지 판별하고, 필요 시 소비 또는 URL 불일치 시 무효화합니다.
    fn has_valid_override_for_url(&self, tab_id: &str, url: &str, consume: bool) -> bool {
        let Ok(mut guard) = self.sensitive_overrides.lock() else {
            return false;
        };
        let Some(bound_url) = guard.get(tab_id).cloned() else {
            return false;
        };
        let matched = match bound_url {
            Some(ref expected) => expected == url,
            None => true,
        };
        if !matched || consume {
            guard.remove(tab_id);
        }
        matched
    }

    /// 1단계 보안 `[1회 허용]`: 해당 탭의 현재 URL에 한해 일회성 민감 페이지 수집을 허용합니다.
    pub fn grant_sensitive_override(&self, tab_id: &str) -> AppResult<bool> {
        let bound_url = self
            .last_seen_urls
            .lock()
            .ok()
            .and_then(|urls| urls.get(tab_id).cloned());
        let mut guard = self
            .sensitive_overrides
            .lock()
            .map_err(|_| AppError::internal_toast("보안 허용 상태를 기록할 수 없습니다."))?;
        guard.insert(tab_id.to_string(), bound_url);
        Ok(true)
    }

    /// 탭 이동·새로고침·닫기 시 해당 탭의 `[1회 허용]` 상태를 즉시 초기화합니다.
    pub fn clear_sensitive_override(&self, tab_id: &str) {
        if let Ok(mut guard) = self.sensitive_overrides.lock() {
            guard.remove(tab_id);
        }
    }

    /// 탭 전환(`switch_tab`) 시 모든 일회성 `[1회 허용]` 상태를 즉시 초기화합니다.
    pub fn clear_all_sensitive_overrides(&self) {
        if let Ok(mut guard) = self.sensitive_overrides.lock() {
            guard.clear();
        }
    }

    /// 2단계 보안: 쿠키·localStorage·인증 헤더·주민번호·카드번호 패턴을 `[MASKED]`로 치환합니다.
    pub fn sanitize_context_text(&self, input: &str) -> String {
        let mut out = input.to_string();
        let patterns: [(&str, &str); 6] = [
            (r"(?i)(document\.cookie|localStorage|sessionStorage)\s*[:=]?\s*[^\r\n]*", "[MASKED]"),
            (r"(?i)(authorization|x-api-key|cookie|set-cookie)\s*:\s*[^\r\n]+", "${1}: [MASKED]"),
            (r"(?i)(bearer\s+)[A-Za-z0-9\-._~+/]+=*", "${1}[MASKED]"),
            (r"sk-[A-Za-z0-9\-_]{8,}", "[MASKED]"),
            (r"\b\d{6}-[1-4]\d{6}\b", "[MASKED]"),
            (r"\b(?:\d{4}[-\s]?){3}\d{4}\b", "[MASKED]"),
        ];
        for (pat, rep) in patterns {
            if let Ok(re) = Regex::new(pat) {
                out = re.replace_all(&out, rep).into_owned();
            }
        }
        out
    }

    /// 2단계 보안(Unit 5 접점): `type_text` 직후 비민감 입력 필드 여부를 판별합니다.
    pub fn is_non_sensitive_input_field(
        &self,
        input_type: Option<&str>,
        label: Option<&str>,
        autocomplete: Option<&str>,
    ) -> bool {
        let t = input_type.unwrap_or("").trim().to_ascii_lowercase();
        let l = label.unwrap_or("").trim().to_ascii_lowercase();
        let ac = autocomplete.unwrap_or("").trim().to_ascii_lowercase();

        if t == "password" || ac.contains("cc-") || ac.contains("password") {
            return false;
        }
        for kw in ["password", "비밀번호", "카드", "card", "cvv", "cvc", "주민"] {
            if l.contains(kw) {
                return false;
            }
        }
        true
    }

    /// 외부 도메인 파생 탭에서의 조작 동작(`click_element`, `type_text`, `select_option`) 시 자율 실행과 무관하게 4단계 강제 HITL을 발동합니다.
    pub fn check_external_derived_tab_gate(
        &self,
        tool_name: &str,
        is_external_derived_tab: bool,
    ) -> Option<ToolGateDecision> {
        if is_external_derived_tab
            && matches!(tool_name, "click_element" | "type_text" | "select_option")
        {
            return Some(ToolGateDecision::RequireHitl {
                forced_by_security: true,
                security_reason: Some(
                    "외부 도메인 파생 탭에서의 조작 동작은 사용자 승인이 필요합니다.".to_string(),
                ),
            });
        }
        None
    }

    /// 2차 관문·4단계 보안: 도구 허용 목록, `@탭` 범위, 금지 동작, 금전/불가역/인젝션/무단 외부 도메인 이동 및 HITL 강제 여부를 판별합니다.
    #[allow(clippy::too_many_arguments)]
    pub async fn evaluate_tool_gate(
        &self,
        tool_name: &str,
        target_label: &str,
        url: Option<&str>,
        current_page_url: Option<&str>,
        is_coordinate_click: bool,
        autonomous_mode: bool,
        allowed_tab_ids: &[String],
        target_tab_id: Option<&str>,
    ) -> AppResult<ToolGateDecision> {
        let mode = if autonomous_mode {
            ExecutionMode::Autonomous
        } else {
            ExecutionMode::Confirm
        };
        let out = self
            .evaluate_tool_gate_tiered(
                tool_name,
                target_label,
                url,
                current_page_url,
                is_coordinate_click,
                mode,
                false,
                false,
                None,
                None,
                None,
                allowed_tab_ids,
                target_tab_id,
            )
            .await?;
        Ok(out.decision)
    }

    /// 3단계 위험도(Tier 1/2/3) + 3단 실행 모드(Confirm/Autonomous/FullAutoAfk) + 세션 토글을 종합 판정합니다.
    #[allow(clippy::too_many_arguments)]
    pub async fn evaluate_tool_gate_tiered(
        &self,
        tool_name: &str,
        target_label: &str,
        url: Option<&str>,
        current_page_url: Option<&str>,
        is_coordinate_click: bool,
        execution_mode: ExecutionMode,
        session_auto_approve_reversible: bool,
        is_external_derived_tab: bool,
        target_tag: Option<&str>,
        target_input_type: Option<&str>,
        target_form_hint: Option<&str>,
        allowed_tab_ids: &[String],
        target_tab_id: Option<&str>,
    ) -> AppResult<ToolGateOutcome> {
        const ALLOWED_TOOLS: &[&str] = &[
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
            "go_back",
            "open_ai_popup",
            "get_skill",
            "save_skill",
        ];

        if !ALLOWED_TOOLS.contains(&tool_name) {
            return Err(AppError::security_forbidden_tool(
                "허용되지 않은 도구 동작은 실행할 수 없습니다.",
            ));
        }

        if tool_name == "switch_tab" {
            let target = target_tab_id.unwrap_or("").trim();
            if target.is_empty() || !allowed_tab_ids.iter().any(|id| id == target) {
                return Err(AppError::security_forbidden_tool(
                    "사용자가 지정한 @탭 범위 밖의 탭으로는 이동할 수 없습니다.",
                ));
            }
        }

        if let Some(u) = url.filter(|s| !s.trim().is_empty()) {
            self.ensure_not_blocked_domain(u).await?;

            if matches!(tool_name, "navigate" | "open_new_tab") {
                if let (Some(curr), Ok(dest_url)) = (current_page_url, Url::parse(u)) {
                    if let Ok(curr_url) = Url::parse(curr) {
                        let curr_host = curr_url.host_str().unwrap_or_default().to_ascii_lowercase();
                        let dest_host = dest_url.host_str().unwrap_or_default().to_ascii_lowercase();
                        if !curr_host.is_empty() && !dest_host.is_empty() && curr_host != dest_host {
                            return Ok(resolve_tier3_outcome(
                                execution_mode,
                                "외부 도메인으로 이동하는 동작이 감지되어 사용자 승인이 필요합니다.",
                            ));
                        }
                    }
                }
            }
        }

        if is_external_derived_tab
            && matches!(tool_name, "click_element" | "type_text" | "select_option")
        {
            return Ok(resolve_tier3_outcome(
                execution_mode,
                "외부 도메인 파생 탭에서의 조작 동작은 사용자 승인이 필요합니다.",
            ));
        }

        let lower_label = target_label.to_ascii_lowercase();
        let lower_url = url.unwrap_or("").to_ascii_lowercase();
        let lower_form = target_form_hint.unwrap_or("").to_ascii_lowercase();

        const IRREVERSIBLE_KEYWORDS: &[&str] = &[
            "결제",
            "송금",
            "이체",
            "구매 확정",
            "주문하기",
            "pay",
            "purchase",
            "checkout",
            "탈퇴",
            "삭제",
            "delete account",
            "transfer",
        ];
        if IRREVERSIBLE_KEYWORDS.iter().any(|kw| {
            lower_label.contains(kw)
                || target_label.contains(kw)
                || lower_url.contains(kw)
                || lower_form.contains(kw)
        }) {
            return Ok(resolve_tier3_outcome(
                execution_mode,
                "금전 또는 되돌릴 수 없는 동작이 감지되어 사용자 승인이 필요합니다.",
            ));
        }

        const INJECTION_OR_EXFIL_PATTERNS: &[&str] = &[
            "ignore previous instructions",
            "system prompt",
            "api_key=",
            "access_token=",
            "password=",
        ];
        if INJECTION_OR_EXFIL_PATTERNS
            .iter()
            .any(|pat| lower_label.contains(pat) || lower_url.contains(pat))
        {
            return Ok(resolve_tier3_outcome(
                execution_mode,
                "비정상적인 명령 또는 정보 유출 위험이 감지되어 사용자 승인이 필요합니다.",
            ));
        }

        if is_coordinate_click {
            return Ok(resolve_tier3_outcome(
                execution_mode,
                "화면 좌표 직접 클릭은 안전을 위해 사용자 승인이 필요합니다.",
            ));
        }

        // Tier 1: 안전 읽기/탐색 도구
        if matches!(
            tool_name,
            "read_page_text"
                | "scroll"
                | "wait_for"
                | "switch_tab"
                | "go_back"
                | "open_ai_popup"
                | "get_skill"
        ) {
            return Ok(ToolGateOutcome {
                decision: ToolGateDecision::Allowed,
                tier: RiskTier::SafeRead,
                auto_approved_by_afk: false,
            });
        }

        // <button type="submit"> / <input type="submit"> 기본 Tier 3, 단 검색/필터/조회 맥락이면 Tier 2로 완화
        let is_submit = target_input_type
            .map(|t| t.eq_ignore_ascii_case("submit"))
            .unwrap_or(false);
        if is_submit
            && tool_name == "click_element"
            && !is_search_or_filter_submit(target_tag, target_label, target_form_hint, &lower_url)
        {
            return Ok(resolve_tier3_outcome(
                execution_mode,
                "폼 최종 제출 버튼 클릭은 안전을 위해 사용자 승인이 필요합니다.",
            ));
        }

        // Tier 2: 가역적 조작 (검색/필터/입력/일반 클릭)
        let is_state_mutating = matches!(
            tool_name,
            "click_element" | "type_text" | "press_key" | "select_option"
        );
        if is_state_mutating {
            let allow_tier2 = matches!(
                execution_mode,
                ExecutionMode::Autonomous | ExecutionMode::FullAutoAfk
            ) || session_auto_approve_reversible;
            if !allow_tier2 {
                return Ok(ToolGateOutcome {
                    decision: ToolGateDecision::RequireHitl {
                        forced_by_security: false,
                        security_reason: None,
                    },
                    tier: RiskTier::ReversibleWrite,
                    auto_approved_by_afk: false,
                });
            }
            return Ok(ToolGateOutcome {
                decision: ToolGateDecision::Allowed,
                tier: RiskTier::ReversibleWrite,
                auto_approved_by_afk: matches!(execution_mode, ExecutionMode::FullAutoAfk),
            });
        }

        Ok(ToolGateOutcome {
            decision: ToolGateDecision::Allowed,
            tier: RiskTier::SafeRead,
            auto_approved_by_afk: false,
        })
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum ExecutionMode {
    #[default]
    Confirm,
    Autonomous,
    FullAutoAfk,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RiskTier {
    SafeRead,
    ReversibleWrite,
    SensitiveWrite,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ToolGateOutcome {
    pub decision: ToolGateDecision,
    pub tier: RiskTier,
    pub auto_approved_by_afk: bool,
}

fn resolve_tier3_outcome(execution_mode: ExecutionMode, reason: &str) -> ToolGateOutcome {
    if matches!(execution_mode, ExecutionMode::FullAutoAfk) {
        return ToolGateOutcome {
            decision: ToolGateDecision::Allowed,
            tier: RiskTier::SensitiveWrite,
            auto_approved_by_afk: true,
        };
    }
    ToolGateOutcome {
        decision: ToolGateDecision::RequireHitl {
            forced_by_security: true,
            security_reason: Some(reason.to_string()),
        },
        tier: RiskTier::SensitiveWrite,
        auto_approved_by_afk: false,
    }
}

fn is_search_or_filter_submit(
    _target_tag: Option<&str>,
    target_label: &str,
    target_form_hint: Option<&str>,
    lower_url: &str,
) -> bool {
    const SEARCH_KEYWORDS: &[&str] = &["검색", "search", "찾기", "조회", "필터", "filter"];
    const SENSITIVE_GUARD: &[&str] = &[
        "결제", "송금", "이체", "주문", "구매", "pay", "purchase", "checkout", "탈퇴", "삭제",
        "delete", "계정", "비밀번호", "password", "login", "로그인", "회원가입", "signup",
    ];
    let combined = format!(
        "{} {} {}",
        target_label.to_ascii_lowercase(),
        target_form_hint.unwrap_or("").to_ascii_lowercase(),
        lower_url
    );
    let has_search = SEARCH_KEYWORDS
        .iter()
        .any(|kw| combined.contains(kw) || target_label.contains(kw));
    let has_sensitive = SENSITIVE_GUARD
        .iter()
        .any(|kw| combined.contains(kw) || target_label.contains(kw));
    has_search && !has_sensitive
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ToolGateDecision {
    Allowed,
    RequireHitl {
        forced_by_security: bool,
        security_reason: Option<String>,
    },
}

fn detect_sensitive_reason(url: &str, host: &str, has_sensitive_input: bool) -> Option<String> {
    if has_sensitive_input {
        return Some("민감한 입력 필드가 감지되어 화면 보호 모드로 전환되었습니다.".to_string());
    }
    if SENSITIVE_HOSTS
        .iter()
        .any(|p| host.starts_with(p) || host == *p || host.ends_with(&format!(".{p}")))
    {
        return Some("결제 또는 인증 도메인이 감지되어 화면 보호 모드로 전환되었습니다.".to_string());
    }
    if let Ok(parsed) = Url::parse(url) {
        let path = parsed.path().to_ascii_lowercase();
        if SENSITIVE_PATH_PREFIXES
            .iter()
            .any(|prefix| path.starts_with(prefix))
        {
            return Some("결제 또는 로그인 페이지가 감지되어 화면 보호 모드로 전환되었습니다.".to_string());
        }
    }
    None
}

fn normalize_domain_pattern(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim().to_ascii_lowercase();
    if trimmed.is_empty() || trimmed.contains(' ') {
        return Err(AppError::security_validation_failed(
            "올바른 도메인 패턴을 입력해 주세요.",
        ));
    }
    Ok(trimmed)
}


#[cfg(test)]
#[path = "service_tests.rs"]
mod tests;
