use std::time::Duration;
use tokio::sync::{oneshot, watch};
use uuid::Uuid;

use super::coordinate_mapper::CoordinateMapper;
use super::pipeline::{find_tab_meta, wait_cancel, PipelineDeps};
use super::{
    emit_status, AiCursorMovedEvent, AiToolStepEvent, HitlApprovalRequestedEvent,
    HitlResolutionInput, ParsedToolCall, DOM_STABILIZE_MS,
};
use crate::clients::webview::{DomActionRequest, HitlCursorCoord, HitlPopoverRequest, RawDomElement};
use crate::domains::security::service::ToolGateDecision;
use crate::shared::error::{AppError, AppResult};

pub(super) enum ToolStepOutcome {
    Continue(String),
    UnexpectedBlocker(String),
    Protected,
    Aborted,
}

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

fn strip_html_tags_to_text(html: &str) -> String {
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

fn format_interactive_map(elements: &[RawDomElement]) -> String {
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

fn detect_unexpected_blocker_text(text: &str) -> Option<String> {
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
async fn wait_for_hitl_approval(
    deps: &PipelineDeps,
    task_id: &str,
    session_id: &str,
    tab_id: &str,
    tool: &str,
    target_tag: &str,
    target_label: &str,
    coord: HitlCursorCoord,
    input_value: Option<String>,
    forced_by_security: bool,
    security_reason: Option<String>,
    cancel_rx: &mut watch::Receiver<bool>,
) -> Option<HitlResolutionInput> {
    let action_id = Uuid::new_v4().to_string();
    let hitl_started = std::time::Instant::now();
    crate::shared::logger::log_info(
        task_id,
        "ai_agent::tool_loop",
        &format!(
            "HITL 요청 발송 taskId={task_id} actionId={action_id} tool={tool} coord=({},{})",
            coord.x, coord.y
        ),
    );
    let _ = deps
        .webview
        .show_ai_cursor(tab_id, coord.x, coord.y, "move", Some(target_label))
        .await;
    deps.emitter.emit_cursor_moved(AiCursorMovedEvent {
        task_id: task_id.to_string(),
        tab_id: tab_id.to_string(),
        x: coord.x,
        y: coord.y,
        action_type: "move".to_string(),
        target_label: Some(target_label.to_string()),
    });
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
    };
    let _ = deps.webview.show_hitl_popover(tab_id, popover).await;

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
        });

    let result = tokio::select! {
        _ = wait_cancel(cancel_rx) => None,
        res = hrx => res.ok(),
    };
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

async fn run_dom_action_with_limits(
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

#[allow(clippy::too_many_arguments)]
pub(super) async fn execute_agent_tool(
    deps: &PipelineDeps,
    task_id: &str,
    session_id: &str,
    current_tab_id: &mut String,
    allowed_tabs: &[String],
    autonomous_mode: bool,
    can_vision_fallback: bool,
    step: usize,
    max_steps: usize,
    call: &ParsedToolCall,
    cancel_rx: &mut watch::Receiver<bool>,
    active_elapsed: &mut Duration,
    max_loop_duration: Duration,
) -> AppResult<ToolStepOutcome> {
    let step_started = tokio::time::Instant::now();
    let tool = call.tool.trim();
    let args = &call.args;

    let current_tab_meta = find_tab_meta(&deps.browser, current_tab_id).await?;
    let current_page_url = current_tab_meta.as_ref().map(|t| t.url.clone());

    let dom_snapshot = deps.webview.collect_dom_context(current_tab_id).await.ok();
    let ai_id_arg = args.get("aiId").and_then(|v| v.as_str());
    let matched_el = ai_id_arg.and_then(|aid| {
        dom_snapshot
            .as_ref()
            .and_then(|d| d.elements.iter().find(|e| e.ai_id == aid))
    });

    let target_tag = matched_el
        .map(|e| e.tag.clone())
        .or_else(|| args.get("tag").and_then(|v| v.as_str()).map(ToString::to_string))
        .unwrap_or_else(|| "element".to_string());
    let target_input_type = matched_el.and_then(|e| e.input_type.clone());
    let target_label = matched_el
        .and_then(|e| e.label.clone())
        .filter(|s| !s.trim().is_empty())
        .or_else(|| {
            args.get("label")
                .or_else(|| args.get("aiId"))
                .or_else(|| args.get("text"))
                .or_else(|| args.get("url"))
                .and_then(|v| v.as_str())
                .map(ToString::to_string)
        })
        .unwrap_or_default();

    let target_url = args.get("url").and_then(|v| v.as_str());
    let target_tab_id = args.get("tabId").and_then(|v| v.as_str());
    let is_coord_click =
        tool == "click_element" && args.get("aiId").is_none() && args.get("x").is_some();

    let gate = deps
        .security
        .evaluate_tool_gate(
            tool,
            &target_label,
            target_url,
            current_page_url.as_deref(),
            is_coord_click,
            autonomous_mode,
            allowed_tabs,
            target_tab_id,
        )
        .await?;

    deps.emitter.emit_tool_step(AiToolStepEvent {
        task_id: task_id.to_string(),
        step,
        max_steps,
        tool_name: tool.to_string(),
        status: "running".to_string(),
        detail: Some(target_label.clone()),
    });

    let coord_source = if matched_el.and_then(|el| el.bounds.as_ref()).is_some() {
        "dom_bounds"
    } else if args.get("x").and_then(|v| v.as_i64()).is_some()
        && args.get("y").and_then(|v| v.as_i64()).is_some()
    {
        "args"
    } else {
        "default"
    };
    let resolved_coord = resolve_hitl_cursor_coord(matched_el, args);
    let ai_id_log = args.get("aiId").and_then(|v| v.as_str()).unwrap_or("-");
    crate::shared::logger::log_info(
        task_id,
        "ai_agent::tool_loop",
        &format!(
            "도구 실행 시작 taskId={task_id} tool={tool} aiId={ai_id_log} coordSource={coord_source} coord=({},{})",
            resolved_coord.x, resolved_coord.y
        ),
    );

    let mut effective_text = args.get("text").and_then(|v| v.as_str()).map(ToString::to_string);
    let mut effective_value = args.get("value").and_then(|v| v.as_str()).map(ToString::to_string);
    if let ToolGateDecision::RequireHitl {
        forced_by_security,
        security_reason,
    } = gate
    {
        let coord = resolve_hitl_cursor_coord(matched_el, args);
        let initial_input_val = if tool == "select_option" {
            effective_value.clone()
        } else {
            effective_text.clone()
        };
        // HITL 무기한 대기 시간은 전체 루프 실행 타임아웃(90s/180s)에 합산하지 않음
        *active_elapsed += step_started.elapsed();
        let Some(resolution) = wait_for_hitl_approval(
            deps,
            task_id,
            session_id,
            current_tab_id,
            tool,
            &target_tag,
            &target_label,
            coord,
            initial_input_val,
            forced_by_security,
            security_reason,
            cancel_rx,
        )
        .await
        else {
            return Ok(ToolStepOutcome::Aborted);
        };

        if resolution.decision == "reject" {
            let reason = resolution
                .reject_reason
                .unwrap_or_else(|| "사용자가 해당 동작을 거절했습니다.".to_string());
            deps.emitter.emit_tool_step(AiToolStepEvent {
                task_id: task_id.to_string(),
                step,
                max_steps,
                tool_name: tool.to_string(),
                status: "failed".to_string(),
                detail: Some(reason.clone()),
            });
            return Ok(ToolStepOutcome::Continue(format!("사용자 거절: {reason}")));
        }
        if let Some(mod_txt) = resolution.modified_text {
            if tool == "select_option" {
                effective_value = Some(mod_txt);
            } else {
                effective_text = Some(mod_txt);
            }
        }
    }

    let mut exec_started = tokio::time::Instant::now();
    let calc_remaining = |elapsed: Duration, started: tokio::time::Instant| {
        max_loop_duration.saturating_sub(elapsed + started.elapsed())
    };
    emit_status(
        &deps.emitter,
        task_id,
        session_id,
        current_tab_id,
        "StatusBar",
        "Acting",
        None,
        None,
    );

    let outcome = match tool {
        "navigate" => {
            let url = target_url.unwrap_or("");
            deps.browser.navigate(current_tab_id, url).await?;
            deps.emitter.emit_tool_step(AiToolStepEvent {
                task_id: task_id.to_string(),
                step,
                max_steps,
                tool_name: tool.to_string(),
                status: "succeeded".to_string(),
                detail: Some(url.to_string()),
            });
            Ok(ToolStepOutcome::Continue(format!("페이지 이동 완료: {url}")))
        }
        "open_new_tab" => {
            let url = target_url.unwrap_or("https://www.google.com");
            let new_tab = deps.browser.open_new_tab_from_url(url).await?;
            *current_tab_id = new_tab.id.clone();
            if let Ok(mut guard) = deps.controls.active_tab_by_task.lock() {
                guard.insert(task_id.to_string(), new_tab.id.clone());
            }
            deps.emitter.emit_tool_step(AiToolStepEvent {
                task_id: task_id.to_string(),
                step,
                max_steps,
                tool_name: tool.to_string(),
                status: "succeeded".to_string(),
                detail: Some(new_tab.url.clone()),
            });
            Ok(ToolStepOutcome::Continue(format!(
                "새 탭 생성 및 전환 완료: {} ({})",
                new_tab.title, new_tab.url
            )))
        }
        "switch_tab" => {
            let target_id = target_tab_id.unwrap_or("");
            if let Some(meta) = find_tab_meta(&deps.browser, target_id).await? {
                if let Some(reason) = deps
                    .security
                    .peek_url_collection_gate(&meta.id, &meta.url)
                    .await?
                {
                    emit_status(
                        &deps.emitter,
                        task_id,
                        session_id,
                        &meta.id,
                        "Protected",
                        "Idle",
                        Some(reason),
                        None,
                    );
                    return Ok(ToolStepOutcome::Protected);
                }
            }
            let switched = deps.browser.switch_tab_for_agent(target_id).await?;
            let ctx = deps
                .context
                .collect_tab_context(&switched.id, &switched.url, &switched.title, false)
                .await;
            if let Some(reason) = deps
                .security
                .check_collection_gate(&switched.id, &switched.url, ctx.has_sensitive_input)
                .await?
            {
                emit_status(
                    &deps.emitter,
                    task_id,
                    session_id,
                    &switched.id,
                    "Protected",
                    "Idle",
                    Some(reason),
                    None,
                );
                return Ok(ToolStepOutcome::Protected);
            }
            *current_tab_id = switched.id.clone();
            if let Ok(mut guard) = deps.controls.active_tab_by_task.lock() {
                guard.insert(task_id.to_string(), switched.id.clone());
            }
            deps.emitter.emit_tool_step(AiToolStepEvent {
                task_id: task_id.to_string(),
                step,
                max_steps,
                tool_name: tool.to_string(),
                status: "succeeded".to_string(),
                detail: Some(switched.title.clone()),
            });
            Ok(ToolStepOutcome::Continue(format!(
                "탭 전환 완료: {} ({})",
                switched.title, switched.url
            )))
        }
        "read_page_text" => {
            let read_started = std::time::Instant::now();
            let mode = match args.get("mode").and_then(|v| v.as_str()).unwrap_or("viewport") {
                "article" => "article",
                "interactive_map" => "interactive_map",
                _ => "viewport",
            };
            let tab_meta = find_tab_meta(&deps.browser, current_tab_id).await?;
            let (url, title, sleeping) = tab_meta
                .map(|t| (t.url, t.title, t.is_sleeping))
                .unwrap_or_default();
            if let Some(reason) = deps
                .security
                .peek_url_collection_gate(current_tab_id, &url)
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
                return Ok(ToolStepOutcome::Protected);
            }
            let ctx = deps
                .context
                .collect_tab_context(current_tab_id, &url, &title, sleeping)
                .await;
            if let Some(reason) = deps
                .security
                .check_collection_gate(current_tab_id, &url, ctx.has_sensitive_input)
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
                return Ok(ToolStepOutcome::Protected);
            }
            if let Some(blocker) = detect_unexpected_blocker_text(&ctx.body_text) {
                return Ok(ToolStepOutcome::UnexpectedBlocker(blocker));
            }
            let raw_output = match mode {
                "article" => {
                    let html = deps
                        .webview
                        .get_page_html(current_tab_id)
                        .await
                        .unwrap_or_default();
                    if !html.trim().is_empty() {
                        let dto = crate::domains::context::service::ContextReaderService::new()
                            .extract_reader_content(&html, &url);
                        let plain = strip_html_tags_to_text(&dto.content_html);
                        format!("[article] {}\n{}", dto.title, plain)
                    } else {
                        ctx.body_text.clone()
                    }
                }
                "interactive_map" => format_interactive_map(&ctx.elements),
                _ => {
                    if ctx.viewport_text.is_empty() {
                        ctx.body_text.clone()
                    } else {
                        ctx.viewport_text.clone()
                    }
                }
            };
            let max_chars = if mode == "article" { 8_000 } else { 6_000 };
            let raw_len = raw_output.chars().count();
            let capped: String = if mode == "interactive_map" {
                raw_output
            } else {
                raw_output.chars().take(max_chars).collect()
            };
            let sanitized = deps.security.sanitize_context_text(&capped);
            let final_len = sanitized.chars().count();
            crate::shared::logger::log_info(
                task_id,
                "ai_agent::tool_loop",
                &format!(
                    "read_page_text 완료 mode={mode} rawLen={raw_len} finalLen={final_len} durationMs={}",
                    read_started.elapsed().as_millis()
                ),
            );
            deps.emitter.emit_tool_step(AiToolStepEvent {
                task_id: task_id.to_string(),
                step,
                max_steps,
                tool_name: tool.to_string(),
                status: "succeeded".to_string(),
                detail: Some(mode.to_string()),
            });
            Ok(ToolStepOutcome::Continue(sanitized))
        }
        "scroll" | "wait_for" => {
            let req = DomActionRequest {
                tool_name: tool.to_string(),
                ai_id: args.get("aiId").and_then(|v| v.as_str()).map(ToString::to_string),
                text: effective_text,
                delta_x: args.get("deltaX").and_then(|v| v.as_i64()).map(|v| v as i32),
                delta_y: args.get("deltaY").and_then(|v| v.as_i64()).map(|v| v as i32),
                timeout_ms: args.get("timeoutMs").and_then(|v| v.as_u64()),
                disappear: args.get("disappear").and_then(|v| v.as_bool()),
                ..Default::default()
            };
            let Some(res) = run_dom_action_with_limits(
                deps,
                current_tab_id,
                req,
                cancel_rx,
                calc_remaining(*active_elapsed, exec_started),
            )
            .await?
            else {
                return Ok(ToolStepOutcome::Aborted);
            };
            if !res.ok {
                return Err(AppError::ai_inline_tool_failed(
                    res.error.unwrap_or_else(|| "화면 동작에 실패했습니다.".to_string()),
                ));
            }
            deps.emitter.emit_tool_step(AiToolStepEvent {
                task_id: task_id.to_string(),
                step,
                max_steps,
                tool_name: tool.to_string(),
                status: "succeeded".to_string(),
                detail: None,
            });
            Ok(ToolStepOutcome::Continue(format!("{tool} 실행 완료")))
        }
        _ => {
            let prev_body = dom_snapshot
                .as_ref()
                .map(|d| d.body_text.clone())
                .unwrap_or_default();

            let base_req = DomActionRequest {
                tool_name: tool.to_string(),
                ai_id: args.get("aiId").and_then(|v| v.as_str()).map(ToString::to_string),
                x: args.get("x").and_then(|v| v.as_i64()).map(|v| v as i32),
                y: args.get("y").and_then(|v| v.as_i64()).map(|v| v as i32),
                text: effective_text.clone(),
                replace: args.get("replace").and_then(|v| v.as_bool()),
                key: args.get("key").and_then(|v| v.as_str()).map(ToString::to_string),
                value: effective_value.clone(),
                ..Default::default()
            };

            let Some(mut last_res) = run_dom_action_with_limits(
                deps,
                current_tab_id,
                base_req.clone(),
                cancel_rx,
                calc_remaining(*active_elapsed, exec_started),
            )
            .await?
            else {
                return Ok(ToolStepOutcome::Aborted);
            };
            let mut retry_count = 0;
            while !last_res.ok && retry_count < 2 {
                retry_count += 1;
                deps.emitter.emit_tool_step(AiToolStepEvent {
                    task_id: task_id.to_string(),
                    step,
                    max_steps,
                    tool_name: tool.to_string(),
                    status: "retrying".to_string(),
                    detail: Some(format!("DOM 재탐색 {retry_count}/2")),
                });
                let _ = deps.webview.collect_dom_context(current_tab_id).await;
                let Some(next_res) = run_dom_action_with_limits(
                    deps,
                    current_tab_id,
                    base_req.clone(),
                    cancel_rx,
                    calc_remaining(*active_elapsed, exec_started),
                )
                .await?
                else {
                    return Ok(ToolStepOutcome::Aborted);
                };
                last_res = next_res;
            }

            if !last_res.ok && can_vision_fallback {
                let vision_jpeg = deps
                    .context
                    .capture_vision_jpeg(current_tab_id)
                    .await
                    .unwrap_or_default();
                let vp = deps.browser.current_viewport_bounds();
                let (cap_w, cap_h) = image::load_from_memory(&vision_jpeg)
                    .map(|img| image::GenericImageView::dimensions(&img))
                    .unwrap_or((0, 0));
                let (mapper, used_fallback) = CoordinateMapper::from_metrics(
                    dom_snapshot.as_ref().and_then(|d| d.viewport_metrics),
                    (vp.width, vp.height),
                    cap_w,
                    cap_h,
                    0.0,
                    0.0,
                );
                if used_fallback {
                    crate::shared::logger::log_warn(
                        task_id,
                        "ai_agent::tool_loop",
                        &format!(
                            "viewportMetrics 누락으로 fallback_vp({:.0}x{:.0}) 사용",
                            mapper.viewport_css_w, mapper.viewport_css_h
                        ),
                    );
                }
                let coord = if let (Some(vx), Some(vy)) = (base_req.x, base_req.y) {
                    let mapped = mapper.vision_img_to_viewport_css(vx, vy);
                    crate::shared::logger::log_info(
                        task_id,
                        "ai_agent::tool_loop",
                        &format!(
                            "CoordinateMapper 변환 dpr={:.2} captureImg={}x{} viewportCss={:.0}x{:.0} raw=({},{}) mapped=({},{})",
                            mapper.dpr,
                            mapper.capture_img_w,
                            mapper.capture_img_h,
                            mapper.viewport_css_w,
                            mapper.viewport_css_h,
                            vx,
                            vy,
                            mapped.x,
                            mapped.y
                        ),
                    );
                    mapped
                } else if mapper.viewport_css_w > 0.0 && mapper.viewport_css_h > 0.0 {
                    HitlCursorCoord {
                        x: (mapper.viewport_css_w / 2.0).round() as i32,
                        y: (mapper.viewport_css_h / 2.0).round() as i32,
                    }
                } else {
                    HitlCursorCoord { x: 320, y: 240 }
                };
                let gate_fb = deps
                    .security
                    .evaluate_tool_gate(
                        "click_element",
                        &target_label,
                        None,
                        current_page_url.as_deref(),
                        true,
                        autonomous_mode,
                        allowed_tabs,
                        None,
                    )
                    .await?;
                if let ToolGateDecision::RequireHitl {
                    forced_by_security,
                    security_reason,
                } = gate_fb
                {
                    *active_elapsed += exec_started.elapsed();
                    let Some(res_fb) = wait_for_hitl_approval(
                        deps,
                        task_id,
                        session_id,
                        current_tab_id,
                        "click_element",
                        &target_tag,
                        &target_label,
                        coord.clone(),
                        None,
                        forced_by_security,
                        security_reason,
                        cancel_rx,
                    )
                    .await
                    else {
                        return Ok(ToolStepOutcome::Aborted);
                    };
                    if res_fb.decision == "reject" {
                        let reason = res_fb
                            .reject_reason
                            .unwrap_or_else(|| "사용자가 좌표 클릭을 거절했습니다.".to_string());
                        return Ok(ToolStepOutcome::Continue(format!("사용자 거절: {reason}")));
                    }
                    exec_started = tokio::time::Instant::now();
                }

                deps.emitter.emit_tool_step(AiToolStepEvent {
                    task_id: task_id.to_string(),
                    step,
                    max_steps,
                    tool_name: tool.to_string(),
                    status: "retrying".to_string(),
                    detail: Some("비전 좌표 폴백 1회 시도".to_string()),
                });
                crate::shared::logger::log_info(
                    task_id,
                    "ai_agent::tool_loop",
                    &format!(
                        "비전 좌표 폴백 시도 taskId={task_id} tool={tool} coordSource=vision_fallback coord=({},{})",
                        coord.x, coord.y
                    ),
                );
                let coord_req = DomActionRequest {
                    tool_name: "click_element".to_string(),
                    ai_id: None,
                    x: Some(coord.x),
                    y: Some(coord.y),
                    ..Default::default()
                };
                let Some(fb_res) = run_dom_action_with_limits(
                    deps,
                    current_tab_id,
                    coord_req,
                    cancel_rx,
                    calc_remaining(*active_elapsed, exec_started),
                )
                .await?
                else {
                    return Ok(ToolStepOutcome::Aborted);
                };
                last_res = fb_res;
            }

            if !last_res.ok {
                let has_cross_origin = dom_snapshot
                    .as_ref()
                    .map(|d| d.blocked_cross_origin_frames > 0)
                    .unwrap_or(false);
                if has_cross_origin {
                    return Ok(ToolStepOutcome::UnexpectedBlocker(
                        "외부 도메인(Cross-Origin) iframe 내부 요소는 보안상 직접 제어할 수 없습니다. 해당 영역을 직접 조작하거나 다른 작업을 선택해 주세요.".to_string(),
                    ));
                }
                deps.emitter.emit_tool_step(AiToolStepEvent {
                    task_id: task_id.to_string(),
                    step,
                    max_steps,
                    tool_name: tool.to_string(),
                    status: "failed".to_string(),
                    detail: last_res.error.clone(),
                });
                return Err(AppError::ai_inline_tool_failed(
                    last_res
                        .error
                        .unwrap_or_else(|| "대상 요소를 찾거나 조작할 수 없습니다.".to_string()),
                ));
            }

            if let (Some(cx), Some(cy)) = (last_res.x, last_res.y) {
                let act_type = if tool == "type_text" { "type" } else { "click" };
                let _ = deps
                    .webview
                    .show_ai_cursor(current_tab_id, cx, cy, act_type, Some(&target_label))
                    .await;
                deps.emitter.emit_cursor_moved(AiCursorMovedEvent {
                    task_id: task_id.to_string(),
                    tab_id: current_tab_id.clone(),
                    x: cx,
                    y: cy,
                    action_type: act_type.to_string(),
                    target_label: Some(target_label.clone()),
                });
            }

            // 400ms 안정화 대기 (취소 신호 동시 감시) 후 자동 DOM Diff 첨부
            tokio::select! {
                _ = wait_cancel(cancel_rx) => return Ok(ToolStepOutcome::Aborted),
                _ = tokio::time::sleep(Duration::from_millis(DOM_STABILIZE_MS)) => {}
            }
            let diff = deps
                .context
                .extract_dom_diff(current_tab_id, &prev_body)
                .await
                .unwrap_or_default();

            let combined_diff_text = format!("{} {}", diff.summary, diff.new_alerts.join(" "));
            if let Some(blocker) = detect_unexpected_blocker_text(&combined_diff_text) {
                *active_elapsed += exec_started.elapsed();
                return Ok(ToolStepOutcome::UnexpectedBlocker(blocker));
            }

            deps.emitter.emit_tool_step(AiToolStepEvent {
                task_id: task_id.to_string(),
                step,
                max_steps,
                tool_name: tool.to_string(),
                status: "succeeded".to_string(),
                detail: Some(diff.summary.clone()),
            });

            let mut summary = format!("{tool} 완료 | 변화: {}", diff.summary);
            if tool == "type_text"
                && matched_el.is_some()
                && deps.security.is_non_sensitive_input_field(
                    target_input_type.as_deref(),
                    Some(&target_label),
                    None,
                )
            {
                if let Some(len) = last_res.input_length {
                    summary.push_str(&format!(" | 입력 글자 수: {len}"));
                }
            }
            Ok(ToolStepOutcome::Continue(summary))
        }
    };
    *active_elapsed += exec_started.elapsed();
    outcome
}

