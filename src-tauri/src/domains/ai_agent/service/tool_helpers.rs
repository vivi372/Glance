use std::collections::{HashMap, HashSet};
use std::time::Duration;
use tokio::sync::{oneshot, watch};
use uuid::Uuid;

use super::budget_tracker::{TaskBudgetTracker, HITL_SINGLE_WAIT_CAP};
#[cfg(test)]
use super::coordinate_mapper::CoordinateMapper;
use super::pipeline::{find_tab_meta, wait_cancel, PipelineDeps};
use super::{
    emit_status, AiCursorMovedEvent, HitlApprovalRequestedEvent, HitlResolutionInput,
    ParsedToolCall, TabLineage,
};
use crate::clients::webview::{
    DomActionRequest, ElementBounds, HitlCursorCoord, HitlPopoverRequest, RawDomElement,
};
use crate::domains::security::service::RiskTier;
use crate::shared::error::{AppError, AppResult};

use super::tool_loop::ToolStepOutcome;

/// DOM 요소의 실제 `bounds` 중심 좌표를 우선 사용하고, 없을 때만 `args.x/y` 및 기본 폴백 좌표를 반환한다.
pub(super) fn resolve_hitl_cursor_coord(
    matched_el: Option<&RawDomElement>,
    args: &serde_json::Value,
) -> HitlCursorCoord {
    if let Some(b) = matched_el.and_then(|el| el.bounds.as_ref()) {
        if b.width > 0 && b.height > 0 {
            return HitlCursorCoord {
                x: b.x + b.width / 2,
                y: b.y + b.height / 2,
            };
        }
    }
    if let (Some(x), Some(y)) = (
        args.get("x").and_then(|v| v.as_i64()),
        args.get("y").and_then(|v| v.as_i64()),
    ) {
        return HitlCursorCoord {
            x: x as i32,
            y: y as i32,
        };
    }
    HitlCursorCoord { x: 240, y: 180 }
}

/// 비전 폴백 좌표를 `CoordinateMapper`를 통해 최상위 뷰포트 CSS 논리 좌표로 변환합니다.
#[cfg(test)]
pub(super) fn scale_vision_coord_to_viewport(
    vx: i32,
    vy: i32,
    capture_w: u32,
    capture_h: u32,
    viewport_w: f64,
    viewport_h: f64,
) -> HitlCursorCoord {
    let (mapper, _) =
        CoordinateMapper::from_metrics(None, (viewport_w, viewport_h), capture_w, capture_h, 0.0, 0.0);
    mapper.vision_img_to_viewport_css(vx, vy)
}

pub(super) fn strip_html_tags_to_text(html: &str) -> String {
    let mut out = String::with_capacity(html.len());
    let mut in_tag = false;
    for ch in html.chars() {
        match ch {
            '<' => {
                in_tag = true;
                if !out.ends_with('\n') && !out.ends_with(' ') && !out.is_empty() {
                    out.push('\n');
                }
            }
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&nbsp;", " ")
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .join("\n")
}

pub(super) fn format_interactive_map(elements: &[RawDomElement]) -> String {
    use std::collections::BTreeMap;
    let mut groups: BTreeMap<&str, Vec<String>> = BTreeMap::new();
    for el in elements.iter().take(120) {
        let lm = el.landmark.as_deref().unwrap_or("other");
        let role = el.role.as_deref().unwrap_or(&el.tag);
        let label = el.label.as_deref().unwrap_or("").trim();
        let state = el
            .state
            .as_deref()
            .filter(|s| !s.is_empty())
            .map(|s| format!(" ({s})"))
            .unwrap_or_default();
        let entry = format!("[{}] {} \"{}\"{}", el.ai_id, role, label, state);
        groups.entry(lm).or_default().push(entry);
    }
    let mut lines = Vec::new();
    for (lm, items) in groups {
        lines.push(format!("## {lm}"));
        lines.extend(items);
    }
    lines.join("\n")
}

pub(super) fn parse_tool_call_from_text(text: &str) -> Option<ParsedToolCall> {
    let trimmed = text.trim();
    if let Ok(tc) = serde_json::from_str::<ParsedToolCall>(trimmed) {
        if !tc.tool.trim().is_empty() {
            return Some(tc);
        }
    }
    let start = trimmed.find('{')?;
    let end = trimmed.rfind('}')?;
    if end <= start {
        return None;
    }
    serde_json::from_str::<ParsedToolCall>(&trimmed[start..=end])
        .ok()
        .filter(|tc| !tc.tool.trim().is_empty())
}

pub(super) fn detect_unexpected_blocker_text(text: &str) -> Option<String> {
    let lower = text.to_ascii_lowercase();
    if text.contains("품절") || lower.contains("sold out") {
        return Some("진행 중인 페이지에서 '품절' 상태가 감지되었습니다. 대안을 선택해 주세요.".to_string());
    }
    if text.contains("로그인 필요") || lower.contains("login required") {
        return Some("진행 중인 페이지에서 '로그인 필요' 화면이 감지되었습니다. 대안을 선택해 주세요.".to_string());
    }
    if text.contains("CAPTCHA") || lower.contains("captcha") || text.contains("보안 문자") {
        return Some("진행 중인 페이지에서 'CAPTCHA' 인증 화면이 감지되었습니다. 대안을 선택해 주세요.".to_string());
    }
    None
}

#[allow(clippy::too_many_arguments)]
pub(super) async fn wait_for_hitl_approval(
    deps: &PipelineDeps,
    task_id: &str,
    session_id: &str,
    tab_id: &str,
    tool: &str,
    target_tag: &str,
    target_label: &str,
    coord: HitlCursorCoord,
    target_bounds: Option<ElementBounds>,
    plan_badge: Option<&str>,
    input_value: Option<String>,
    forced_by_security: bool,
    security_reason: Option<String>,
    risk_tier: RiskTier,
    budget: &mut TaskBudgetTracker,
    cancel_rx: &mut watch::Receiver<bool>,
) -> Option<HitlResolutionInput> {
    let action_id = Uuid::new_v4().to_string();
    let hitl_started = std::time::Instant::now();
    budget.enter_hitl();
    crate::shared::logger::log_info(
        task_id,
        "ai_agent::tool_loop",
        &format!(
            "HITL 요청 발송 taskId={task_id} actionId={action_id} tool={tool} coord=({},{})",
            coord.x, coord.y
        ),
    );
    let is_dom_target_tool = matches!(
        tool,
        "click_element" | "type_text" | "select_option" | "press_key" | "scroll"
    );
    let has_valid_dom_target = target_bounds
        .as_ref()
        .is_some_and(|b| b.width > 0 && b.height > 0);
    let route_to_overlay =
        tab_id.starts_with("ai-popup-") || !is_dom_target_tool || !has_valid_dom_target;

    if !route_to_overlay {
        let _ = deps
            .webview
            .show_ai_cursor_with_glow(
                tab_id,
                coord.x,
                coord.y,
                "move",
                Some(target_label),
                target_bounds,
                plan_badge,
            )
            .await;
        deps.emitter.emit_cursor_moved(AiCursorMovedEvent {
            task_id: task_id.to_string(),
            tab_id: tab_id.to_string(),
            x: coord.x,
            y: coord.y,
            action_type: "move".to_string(),
            target_label: Some(target_label.to_string()),
        });
    }
    emit_status(
        &deps.emitter,
        task_id,
        session_id,
        tab_id,
        "StatusBar",
        "HITL",
        None,
        None,
    );

    let tier_label = match risk_tier {
        RiskTier::SafeRead => "tier1",
        RiskTier::ReversibleWrite => "tier2",
        RiskTier::SensitiveWrite => "tier3",
    };
    if route_to_overlay {
        let _ = deps
            .webview
            .update_ai_cursor_status(tab_id, "승인 대기 중…", None)
            .await;
    } else {
        let popover = HitlPopoverRequest {
            task_id: task_id.to_string(),
            action_id: action_id.clone(),
            tab_id: tab_id.to_string(),
            tool_name: tool.to_string(),
            target_tag: target_tag.to_string(),
            target_label: target_label.to_string(),
            cursor_coord: coord.clone(),
            input_value: input_value.clone(),
            forced_by_security,
            security_reason: security_reason.clone(),
            risk_tier: Some(tier_label.to_string()),
        };
        let _ = deps.webview.show_hitl_popover(tab_id, popover).await;
    }

    let (htx, hrx) = oneshot::channel();
    if let Ok(mut guard) = deps.controls.hitl_waiters.lock() {
        guard.insert(task_id.to_string(), (action_id.clone(), htx));
    }
    deps.emitter
        .emit_hitl_approval_requested(HitlApprovalRequestedEvent {
            task_id: task_id.to_string(),
            action_id,
            tab_id: tab_id.to_string(),
            tool_name: tool.to_string(),
            target_tag: target_tag.to_string(),
            target_label: target_label.to_string(),
            cursor_coord: coord,
            input_value,
            forced_by_security,
            security_reason,
            risk_tier: Some(tier_label.to_string()),
            route_to_overlay,
        });

    let result = tokio::select! {
        _ = wait_cancel(cancel_rx) => None,
        _ = tokio::time::sleep(HITL_SINGLE_WAIT_CAP) => None,
        res = hrx => res.ok(),
    };
    budget.exit_hitl();
    let decision_label = match result.as_ref() {
        Some(r) if r.decision == "reject" => "rejected",
        Some(_) => "approved",
        None => "aborted_by_user",
    };
    crate::shared::logger::log_info(
        task_id,
        "ai_agent::tool_loop",
        &format!(
            "HITL 응답 수신 taskId={task_id} decision={decision_label} waitMs={}",
            hitl_started.elapsed().as_millis()
        ),
    );
    result
}

pub(super) async fn run_dom_action_with_limits(
    deps: &PipelineDeps,
    tab_id: &str,
    req: DomActionRequest,
    cancel_rx: &mut watch::Receiver<bool>,
    remaining_budget: Duration,
) -> AppResult<Option<crate::clients::webview::DomActionResult>> {
    let tool_name = req.tool_name.clone();
    let ai_id_log = req.ai_id.clone().unwrap_or_else(|| "-".to_string());
    let started = std::time::Instant::now();
    let limit_ms = if req.tool_name == "wait_for" {
        req.timeout_ms.unwrap_or(5000).min(20_000)
    } else {
        4600
    };
    let effective_limit = Duration::from_millis(limit_ms).min(remaining_budget.max(Duration::from_millis(1)));
    let outcome = tokio::select! {
        _ = wait_cancel(cancel_rx) => Ok(None),
        res = tokio::time::timeout(
            effective_limit,
            deps.webview.execute_dom_action(tab_id, req),
        ) => match res {
            Ok(inner) => inner.map(Some),
            Err(_) => Err(AppError::ai_inline_timeout()),
        }
    };
    let ms = started.elapsed().as_millis();
    match &outcome {
        Ok(Some(res)) => {
            crate::shared::logger::log_info(
                tab_id,
                "ai_agent::tool_loop",
                &format!(
                    "도구 DOM 실행 완료 tool={tool_name} aiId={ai_id_log} ok={} coord=({:?},{:?}) durationMs={ms}",
                    res.ok, res.x, res.y
                ),
            );
        }
        Ok(None) => {
            crate::shared::logger::log_warn(
                tab_id,
                "ai_agent::tool_loop",
                &format!("도구 DOM 실행 중단 tool={tool_name} aiId={ai_id_log} durationMs={ms}"),
            );
        }
        Err(err) => {
            crate::shared::logger::log_warn(
                tab_id,
                "ai_agent::tool_loop",
                &format!("도구 DOM 실행 오류 tool={tool_name} aiId={ai_id_log} err={} durationMs={ms}", err.code),
            );
        }
    }
    outcome
}

pub(super) fn extract_host_lower(url_str: &str) -> String {
    url::Url::parse(url_str)
        .ok()
        .and_then(|u| u.host_str().map(|h| h.to_ascii_lowercase()))
        .unwrap_or_default()
}

pub(super) async fn format_allowed_tabs_summary(
    deps: &PipelineDeps,
    allowed_tabs: &HashMap<String, TabLineage>,
    active_tab_id: &str,
) -> String {
    let tabs = deps
        .browser
        .get_tabs()
        .await
        .map(|(tabs, _, _)| tabs)
        .unwrap_or_default();
    let mut items = Vec::new();
    for (id, lineage) in allowed_tabs {
        let title = tabs
            .iter()
            .find(|t| t.id == *id)
            .map(|t| t.title.as_str())
            .unwrap_or("(제목 없음)");
        let active_flag = id == active_tab_id;
        let parent_str = lineage.parent_tab_id.as_deref().unwrap_or("-");
        items.push(format!(
            "{{tabId: {}, title: \"{}\", isActive: {}, parentTabId: {}}}",
            id, title, active_flag, parent_str
        ));
    }
    format!(
        "\n[허용 탭 목록]: [{}]\n[안내]: 원본 탭 복귀 시 go_back 대신 switch_tab(tabId=...)을 사용하세요.",
        items.join(", ")
    )
}

pub(super) fn format_qa_diagnostics(
    deps: &PipelineDeps,
    qa: Option<&crate::clients::webview::QaDiagnostics>,
    task_id: &str,
) -> String {
    let Some(diag) = qa else {
        crate::shared::logger::log_info(
            task_id,
            "ai_agent::tool_loop",
            "qa_diagnostics 완료 consoleErrors=0 hasHorizontalOverflow=false",
        );
        return "[qa_diagnostics]\n- consoleErrors: 0건\n- hasHorizontalOverflow: false".to_string();
    };
    let err_count = diag.console_errors.len();
    crate::shared::logger::log_info(
        task_id,
        "ai_agent::tool_loop",
        &format!(
            "qa_diagnostics 완료 consoleErrors={err_count} hasHorizontalOverflow={}",
            diag.has_horizontal_overflow
        ),
    );
    let mut lines = vec![
        "[qa_diagnostics]".to_string(),
        format!("- consoleErrors: {err_count}건"),
    ];
    for (idx, err) in diag.console_errors.iter().enumerate() {
        let msg = deps.security.sanitize_context_text(&err.message);
        let src = err
            .source
            .as_deref()
            .map(|s| format!(" ({})", deps.security.sanitize_context_text(s)))
            .unwrap_or_default();
        lines.push(format!("  {}. [{}] {}{}", idx + 1, err.kind, msg, src));
    }
    lines.push(format!(
        "- hasHorizontalOverflow: {} (viewportWidth={}, scrollWidth={})",
        diag.has_horizontal_overflow, diag.viewport_width, diag.scroll_width
    ));
    if !diag.overflow_elements.is_empty() {
        lines.push("- overflowElements(상위 3개):".to_string());
        for el in diag.overflow_elements.iter().take(3) {
            let cls = deps.security.sanitize_context_text(&el.class_name);
            lines.push(format!("  * <{}> class=\"{}\" overflowPx={}", el.tag, cls, el.overflow_px));
        }
    }
    lines.join("\n")
}

const MAX_DERIVED_TABS: usize = 5;

#[allow(clippy::too_many_arguments)]
pub(super) async fn handle_post_click_derived_tabs(
    deps: &PipelineDeps,
    task_id: &str,
    session_id: &str,
    current_tab_id: &mut String,
    allowed_tabs: &mut HashMap<String, TabLineage>,
    before_tab_ids: &HashSet<String>,
    origin_url: Option<&str>,
    cancel_rx: &mut watch::Receiver<bool>,
) -> AppResult<Result<Option<String>, ToolStepOutcome>> {
    let mut new_tabs = Vec::new();
    for _ in 0..6 {
        tokio::select! {
            _ = wait_cancel(cancel_rx) => return Ok(Err(ToolStepOutcome::Aborted)),
            _ = tokio::time::sleep(Duration::from_millis(100)) => {}
        }
        let current_tabs = deps
            .browser
            .get_tabs()
            .await
            .map(|(tabs, _, _)| tabs)
            .unwrap_or_default();
        let found: Vec<_> = current_tabs
            .into_iter()
            .filter(|t| !before_tab_ids.contains(&t.id) && !allowed_tabs.contains_key(&t.id))
            .collect();
        if !found.is_empty() {
            new_tabs = found;
            break;
        }
    }
    if new_tabs.is_empty() {
        return Ok(Ok(None));
    }

    let derived_count = allowed_tabs.values().filter(|l| l.is_derived).count();
    if derived_count >= MAX_DERIVED_TABS {
        return Ok(Ok(Some(
            "\n[파생 탭 상한]: 태스크당 자동 편입 파생 탭은 최대 5개로 제한됩니다.".to_string(),
        )));
    }

    let mut valid_tabs = Vec::new();
    let mut blocked_err = None;
    for t in new_tabs {
        if let Err(err) = deps.security.ensure_not_blocked_domain(&t.url).await {
            blocked_err = Some(err);
            continue;
        }
        valid_tabs.push(t);
    }
    if valid_tabs.is_empty() {
        if let Some(err) = blocked_err {
            return Err(err);
        }
        return Ok(Ok(None));
    }

    let parent_id = current_tab_id.clone();
    let parent_host = origin_url.map(extract_host_lower).unwrap_or_default();
    let remain_slots = MAX_DERIVED_TABS.saturating_sub(derived_count);
    let adopted: Vec<_> = valid_tabs.into_iter().take(remain_slots).collect();
    for t in &adopted {
        let host = extract_host_lower(&t.url);
        let is_external = !parent_host.is_empty() && !host.is_empty() && parent_host != host;
        allowed_tabs.insert(
            t.id.clone(),
            TabLineage {
                parent_tab_id: Some(parent_id.clone()),
                is_derived: true,
                is_external_domain: is_external,
            },
        );
    }

    let chosen = &adopted[0];
    let switched = deps.browser.switch_tab_for_agent(&chosen.id).await?;
    *current_tab_id = switched.id.clone();
    if let Ok(mut guard) = deps.controls.active_tab_by_task.lock() {
        guard.insert(task_id.to_string(), switched.id.clone());
    }

    // about:blank 조기 수집 방지: URL 확정 + readyState === 'complete' (최대 3초) + 500ms 안정화
    let wait_start = tokio::time::Instant::now();
    let mut latest_url = switched.url.clone();
    let mut latest_title = switched.title.clone();
    while wait_start.elapsed() < Duration::from_millis(3000) {
        if let Some(meta) = find_tab_meta(&deps.browser, current_tab_id).await? {
            latest_url = meta.url.clone();
            latest_title = meta.title.clone();
            if !latest_url.is_empty() && latest_url != "about:blank" {
                let probe = deps
                    .context
                    .collect_tab_context(current_tab_id, &latest_url, &latest_title, meta.is_sleeping)
                    .await;
                if probe.ready_state.as_deref().unwrap_or("complete") == "complete" {
                    break;
                }
            }
        }
        tokio::select! {
            _ = wait_cancel(cancel_rx) => return Ok(Err(ToolStepOutcome::Aborted)),
            _ = tokio::time::sleep(Duration::from_millis(150)) => {}
        }
    }
    tokio::select! {
        _ = wait_cancel(cancel_rx) => return Ok(Err(ToolStepOutcome::Aborted)),
        _ = tokio::time::sleep(Duration::from_millis(500)) => {}
    }

    // about:blank 등에서 최종 URL이 확정된 시점에 blocked_domains 및 is_external_domain을 재계산·갱신
    deps.security.ensure_not_blocked_domain(&latest_url).await?;
    let latest_host = extract_host_lower(&latest_url);
    if let Some(lineage) = allowed_tabs.get_mut(&switched.id) {
        lineage.is_external_domain =
            !parent_host.is_empty() && !latest_host.is_empty() && parent_host != latest_host;
    }

    if let Some(reason) = deps
        .security
        .peek_url_collection_gate(current_tab_id, &latest_url)
        .await?
    {
        emit_status(
            &deps.emitter,
            task_id,
            session_id,
            current_tab_id,
            "Protected",
            "Idle",
            Some(reason),
            None,
        );
        return Ok(Err(ToolStepOutcome::Protected));
    }
    let ctx = deps
        .context
        .collect_tab_context(current_tab_id, &latest_url, &latest_title, false)
        .await;
    if let Some(reason) = deps
        .security
        .check_collection_gate(current_tab_id, &latest_url, ctx.has_sensitive_input)
        .await?
    {
        emit_status(
            &deps.emitter,
            task_id,
            session_id,
            current_tab_id,
            "Protected",
            "Idle",
            Some(reason),
            None,
        );
        return Ok(Err(ToolStepOutcome::Protected));
    }

    let is_ext = allowed_tabs
        .get(current_tab_id)
        .map(|l| l.is_external_domain)
        .unwrap_or(false);
    crate::shared::logger::log_info(
        task_id,
        "ai_agent::tool_loop",
        &format!(
            "파생 탭 편입 완료 parentTab={parent_id} derivedTab={} isExternalDomain={is_ext} totalNew={}",
            switched.id,
            adopted.len()
        ),
    );

    let mut note = format!(
        "\n[새 파생 탭 자동 편입 및 전환]: {} ({})",
        latest_title, latest_url
    );
    if adopted.len() > 1 {
        let extras: Vec<String> = adopted[1..]
            .iter()
            .map(|t| format!("{} ({})", t.id, t.title))
            .collect();
        note.push_str(&format!("\n[함께 열린 추가 탭]: {}", extras.join(", ")));
    }
    note.push_str(&format_allowed_tabs_summary(deps, allowed_tabs, current_tab_id).await);
    Ok(Ok(Some(note)))
}

pub(super) fn resolve_closed_tab_fallback_id(
    parent_id: Option<&str>,
    all_tabs: &[crate::domains::browser::repository::TabDto],
    allowed_tabs: &HashMap<String, TabLineage>,
) -> Option<String> {
    parent_id
        .filter(|pid| all_tabs.iter().any(|t| t.id == *pid))
        .map(ToString::to_string)
        .or_else(|| {
            all_tabs
                .iter()
                .find(|t| t.is_active && allowed_tabs.contains_key(&t.id))
                .map(|t| t.id.clone())
        })
        .or_else(|| {
            all_tabs
                .iter()
                .find(|t| allowed_tabs.contains_key(&t.id))
                .map(|t| t.id.clone())
        })
}

/// Tier 3 대상 또는 체크박스·라디오·제출 버튼에 대한 `NoDomEffect` 자동 비전 재클릭을 금지합니다.
pub(super) fn is_no_dom_effect_reclick_forbidden(
    tier: RiskTier,
    matched_el: Option<&RawDomElement>,
) -> bool {
    if matches!(tier, RiskTier::SensitiveWrite) {
        return true;
    }
    if let Some(el) = matched_el {
        let it = el.input_type.as_deref().unwrap_or("").to_ascii_lowercase();
        let role = el.role.as_deref().unwrap_or("").to_ascii_lowercase();
        if matches!(it.as_str(), "checkbox" | "radio" | "submit")
            || matches!(role.as_str(), "checkbox" | "radio")
        {
            return true;
        }
    }
    false
}

