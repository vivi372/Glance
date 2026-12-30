use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::{oneshot, watch};

use super::budget_tracker::TaskBudgetTracker;
use super::coordinate_mapper::CoordinateMapper;
use super::pipeline::{find_tab_meta, resolve_vision_slot, wait_cancel, PipelineDeps};
use super::{
    emit_status, AiCursorMovedEvent, AiToolStepEvent, ParsedToolCall, TabLineage, DOM_STABILIZE_MS,
};
use crate::clients::llm::{ChatPromptMessage, StreamChatInput, StreamFinishReason};
use crate::clients::webview::{DomActionRequest, FailureKind, HitlCursorCoord};
use crate::domains::security::service::{ExecutionMode, RiskTier, ToolGateDecision};
use crate::domains::settings::service::ProviderRole;
use crate::shared::error::{AppError, AppResult};

pub(super) enum ToolStepOutcome {
    Continue(String),
    UnexpectedBlocker(String),
    Protected,
    Aborted,
}


#[allow(unused_imports)]
pub(super) use super::tool_helpers::{
    detect_unexpected_blocker_text, extract_host_lower, format_allowed_tabs_summary,
    format_interactive_map, format_qa_diagnostics, handle_post_click_derived_tabs,
    is_no_dom_effect_reclick_forbidden, parse_tool_call_from_text, resolve_closed_tab_fallback_id,
    resolve_hitl_cursor_coord, run_dom_action_with_limits, strip_html_tags_to_text,
    wait_for_hitl_approval,
};
#[cfg(test)]
#[allow(unused_imports)]
pub(super) use super::tool_helpers::scale_vision_coord_to_viewport;

#[allow(clippy::too_many_arguments)]
pub(super) async fn execute_agent_tool(
    deps: &PipelineDeps,
    task_id: &str,
    session_id: &str,
    current_tab_id: &mut String,
    allowed_tabs: &mut HashMap<String, TabLineage>,
    execution_mode: ExecutionMode,
    auto_approve_reversible_host: &mut Option<String>,
    plan_badge: Option<&str>,
    can_vision_fallback: bool,
    step: usize,
    max_steps: usize,
    call: &ParsedToolCall,
    cancel_rx: &mut watch::Receiver<bool>,
    budget: &mut TaskBudgetTracker,
) -> AppResult<ToolStepOutcome> {
    let tool = call.tool.trim();
    let args = &call.args;

    let mut current_tab_meta = find_tab_meta(&deps.browser, current_tab_id).await?;
    if current_tab_meta.is_none() && !matches!(tool, "switch_tab" | "open_new_tab" | "open_ai_popup") {
        let closed_id = current_tab_id.clone();
        let parent_id = allowed_tabs
            .remove(&closed_id)
            .and_then(|l| l.parent_tab_id);
        let all_tabs = deps
            .browser
            .get_tabs()
            .await
            .map(|(tabs, _, _)| tabs)
            .unwrap_or_default();
        let fallback_id =
            resolve_closed_tab_fallback_id(parent_id.as_deref(), &all_tabs, allowed_tabs);
        let Some(fb_id) = fallback_id else {
            return Err(AppError::security_forbidden_tool(
                "허용된 탭이 모두 닫혀 작업을 계속할 수 없습니다.",
            ));
        };
        let _ = deps.browser.switch_tab_for_agent(&fb_id).await;
        *current_tab_id = fb_id.clone();
        if let Ok(mut guard) = deps.controls.active_tab_by_task.lock() {
            guard.insert(task_id.to_string(), fb_id.clone());
        }
        current_tab_meta = find_tab_meta(&deps.browser, current_tab_id).await?;
        crate::shared::logger::log_warn(
            task_id,
            "ai_agent::tool_loop",
            &format!("닫힌 탭 폴백 closedTab={closed_id} fallbackTab={fb_id}"),
        );
    }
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

    let allowed_tab_ids: Vec<String> = allowed_tabs.keys().cloned().collect();
    let is_external_derived = allowed_tabs
        .get(current_tab_id)
        .map(|l| l.is_external_domain)
        .unwrap_or(false);
    let current_host = current_page_url
        .as_deref()
        .map(extract_host_lower)
        .unwrap_or_default();
    let session_auto_approve = auto_approve_reversible_host
        .as_deref()
        .is_some_and(|h| !h.is_empty() && h == current_host && !is_external_derived);
    let gate_outcome = deps
        .security
        .evaluate_tool_gate_tiered(
            tool,
            &target_label,
            target_url,
            current_page_url.as_deref(),
            is_coord_click,
            execution_mode,
            session_auto_approve,
            is_external_derived,
            matched_el.map(|e| e.tag.as_str()),
            target_input_type.as_deref(),
            matched_el.and_then(|e| e.form_hint.as_deref()),
            &allowed_tab_ids,
            target_tab_id,
        )
        .await?;
    if gate_outcome.auto_approved_by_afk && matches!(gate_outcome.tier, RiskTier::SensitiveWrite) {
        crate::shared::logger::log_info(
            task_id,
            "ai_agent::tool_loop",
            &format!("autoApprovedByAfk=true tool={tool} label={target_label}"),
        );
    }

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
    } = gate_outcome.decision
    {
        let coord = resolve_hitl_cursor_coord(matched_el, args);
        let initial_input_val = if tool == "select_option" {
            effective_value.clone()
        } else {
            effective_text.clone()
        };
        let Some(resolution) = wait_for_hitl_approval(
            deps,
            task_id,
            session_id,
            current_tab_id,
            tool,
            &target_tag,
            &target_label,
            coord,
            matched_el.and_then(|e| e.bounds.clone()),
            plan_badge,
            initial_input_val,
            forced_by_security,
            security_reason,
            gate_outcome.tier,
            budget,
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
        // Rust 이중 검증: 실제 Tier 2 카드일 때만 세션 자동 승인 활성화
        if resolution.auto_approve_reversible
            && matches!(gate_outcome.tier, RiskTier::ReversibleWrite)
            && !is_external_derived
            && !current_host.is_empty()
        {
            *auto_approve_reversible_host = Some(current_host.clone());
        }
        if let Some(mod_txt) = resolution.modified_text {
            if tool == "select_option" {
                effective_value = Some(mod_txt);
            } else {
                effective_text = Some(mod_txt);
            }
        }
    }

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
            if current_tab_id.starts_with("ai-popup-") {
                let blocked: Vec<String> = deps
                    .security
                    .list_blocked_domains()
                    .await
                    .unwrap_or_default()
                    .into_iter()
                    .filter(|d| d.is_enabled)
                    .map(|d| d.domain_pattern)
                    .collect();
                deps.browser.open_ai_popup(Some(url), &blocked).await?;
            } else {
                deps.browser.navigate(current_tab_id, url).await?;
            }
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
        "open_ai_popup" => {
            let blocked: Vec<String> = deps
                .security
                .list_blocked_domains()
                .await
                .unwrap_or_default()
                .into_iter()
                .filter(|d| d.is_enabled)
                .map(|d| d.domain_pattern)
                .collect();
            let sess = deps.browser.open_ai_popup(target_url, &blocked).await?;
            allowed_tabs.insert(
                sess.popup_webview_id.clone(),
                TabLineage {
                    parent_tab_id: Some(current_tab_id.clone()),
                    is_derived: false,
                    is_external_domain: false,
                },
            );
            *current_tab_id = sess.popup_webview_id.clone();
            if let Ok(mut guard) = deps.controls.active_tab_by_task.lock() {
                guard.insert(task_id.to_string(), sess.popup_webview_id.clone());
            }
            deps.emitter.emit_tool_step(AiToolStepEvent {
                task_id: task_id.to_string(),
                step,
                max_steps,
                tool_name: tool.to_string(),
                status: "succeeded".to_string(),
                detail: Some(sess.url.clone()),
            });
            Ok(ToolStepOutcome::Continue(format!(
                "AI 팝업 창을 열었습니다: {} ({})",
                sess.title, sess.url
            )))
        }
        "open_new_tab" => {
            let url = target_url.unwrap_or("https://www.google.com");
            if current_tab_id.starts_with("ai-popup-") {
                let blocked: Vec<String> = deps
                    .security
                    .list_blocked_domains()
                    .await
                    .unwrap_or_default()
                    .into_iter()
                    .filter(|d| d.is_enabled)
                    .map(|d| d.domain_pattern)
                    .collect();
                let sess = deps.browser.open_ai_popup(Some(url), &blocked).await?;
                deps.emitter.emit_tool_step(AiToolStepEvent {
                    task_id: task_id.to_string(),
                    step,
                    max_steps,
                    tool_name: tool.to_string(),
                    status: "succeeded".to_string(),
                    detail: Some(sess.url.clone()),
                });
                Ok(ToolStepOutcome::Continue(format!(
                    "AI 팝업 내 페이지 이동 완료: {} ({})",
                    sess.title, sess.url
                )))
            } else {
                let prev_tab_id = current_tab_id.clone();
                let prev_host = current_page_url
                    .as_deref()
                    .map(extract_host_lower)
                    .unwrap_or_default();
                let new_tab = deps.browser.open_new_tab_from_url(url).await?;
                let new_host = extract_host_lower(&new_tab.url);
                let is_external =
                    !prev_host.is_empty() && !new_host.is_empty() && prev_host != new_host;
                allowed_tabs.insert(
                    new_tab.id.clone(),
                    TabLineage {
                        parent_tab_id: Some(prev_tab_id),
                        is_derived: true,
                        is_external_domain: is_external,
                    },
                );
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
                let summary = format_allowed_tabs_summary(deps, allowed_tabs, current_tab_id).await;
                Ok(ToolStepOutcome::Continue(format!(
                    "새 탭 생성 및 전환 완료: {} ({}){}",
                    new_tab.title, new_tab.url, summary
                )))
            }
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
            let summary = format_allowed_tabs_summary(deps, allowed_tabs, current_tab_id).await;
            Ok(ToolStepOutcome::Continue(format!(
                "탭 전환 완료: {} ({}){}",
                switched.title, switched.url, summary
            )))
        }
        "get_skill" => {
            let slug_opt = args
                .get("slug")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty());
            let result_text = if let Some(slug) = slug_opt {
                if let Some(skill) = deps.skills.get_by_slug(slug) {
                    format!(
                        "[스킬 상세: @{}]\n- 이름: {}\n- 설명: {}\n- @plan 기본 적용: {}\n- 연결 URL: {}\n- 프롬프트 본문:\n{}",
                        skill.slug,
                        skill.name,
                        skill.description,
                        skill.use_plan_mode,
                        if skill.target_urls.is_empty() {
                            "(없음)".to_string()
                        } else {
                            skill.target_urls.join(", ")
                        },
                        skill.prompt
                    )
                } else {
                    format!("요청한 스킬(@{})을 찾을 수 없습니다.", slug.trim_start_matches('@'))
                }
            } else {
                deps.skills
                    .format_lightweight_toc(20)
                    .unwrap_or_else(|| "저장된 스킬이 없습니다.".to_string())
            };
            deps.emitter.emit_tool_step(AiToolStepEvent {
                task_id: task_id.to_string(),
                step,
                max_steps,
                tool_name: tool.to_string(),
                status: "succeeded".to_string(),
                detail: slug_opt.map(ToString::to_string),
            });
            Ok(ToolStepOutcome::Continue(result_text))
        }
        "save_skill" => {
            let raw_slug = args.get("slug").and_then(|v| v.as_str()).unwrap_or("");
            let slug = match crate::domains::skills::service::SkillService::normalize_and_validate_slug(raw_slug) {
                Ok(s) => s,
                Err(err) => return Ok(ToolStepOutcome::Continue(format!("스킬 slug 오류: {}", err.message))),
            };
            let name = args
                .get("name")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or(&slug)
                .to_string();
            let description = args
                .get("description")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let prompt = args
                .get("prompt")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            if prompt.is_empty() {
                return Ok(ToolStepOutcome::Continue(
                    "스킬 본문(prompt)이 비어 있어 저장을 요청할 수 없습니다.".to_string(),
                ));
            }
            let mut target_urls: Vec<String> = args
                .get("targetUrls")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|v| v.as_str().map(|s| s.trim().to_string()))
                        .filter(|s| !s.is_empty())
                        .take(5)
                        .collect()
                })
                .unwrap_or_default();
            if target_urls.is_empty() {
                if let Some(ref cur_u) = current_page_url {
                    if cur_u.starts_with("http://") || cur_u.starts_with("https://") {
                        target_urls.push(cur_u.clone());
                    }
                }
            }
            let use_plan_mode = args
                .get("usePlanMode")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let already_exists = deps.skills.get_by_slug(&slug).is_some();

            // save_skill은 완전 자동(FullAutoAfk)에서도 반드시 ai_overlay 하단 승인 카드를 거침
            budget.enter_hitl();
            let (stx, srx) = oneshot::channel::<bool>();
            if let Ok(mut guard) = deps.controls.skill_save_waiters.lock() {
                guard.insert(task_id.to_string(), stx);
            }
            deps.emitter
                .emit_skill_save_requested(super::AiSkillSaveRequestedEvent {
                    task_id: task_id.to_string(),
                    slug: slug.clone(),
                    name: name.clone(),
                    description: description.clone(),
                    prompt: prompt.clone(),
                    target_urls: target_urls.clone(),
                    use_plan_mode,
                    already_exists,
                });
            let _ = deps
                .webview
                .set_overlay_window(crate::clients::webview::OverlayMode::CommandBar, Some(0.85))
                .await;

            let approved_opt = tokio::select! {
                _ = wait_cancel(cancel_rx) => None,
                res = srx => Some(res.unwrap_or(false)),
            };
            budget.exit_hitl();

            let Some(approved) = approved_opt else {
                return Ok(ToolStepOutcome::Aborted);
            };
            if !approved {
                deps.emitter.emit_tool_step(AiToolStepEvent {
                    task_id: task_id.to_string(),
                    step,
                    max_steps,
                    tool_name: tool.to_string(),
                    status: "failed".to_string(),
                    detail: Some("사용자 취소".to_string()),
                });
                return Ok(ToolStepOutcome::Continue(
                    "사용자가 스킬 저장을 취소했습니다.".to_string(),
                ));
            }
            let saved = deps
                .skills
                .upsert_skill(crate::domains::skills::service::UpsertSkillInput {
                    id: None,
                    slug: slug.clone(),
                    name,
                    description,
                    prompt,
                    target_urls,
                    use_plan_mode,
                    overwrite_by_slug: true,
                })
                .await?;
            deps.emitter.emit_tool_step(AiToolStepEvent {
                task_id: task_id.to_string(),
                step,
                max_steps,
                tool_name: tool.to_string(),
                status: "succeeded".to_string(),
                detail: Some(format!("@{}", saved.slug)),
            });
            Ok(ToolStepOutcome::Continue(format!(
                "스킬 저장 완료: @{} ({})",
                saved.slug, saved.name
            )))
        }
        "go_back" => {
            let prev_url = current_page_url.clone().unwrap_or_default();
            let went_back = deps.webview.go_back_if_possible(current_tab_id).await?;
            if !went_back {
                deps.emitter.emit_tool_step(AiToolStepEvent {
                    task_id: task_id.to_string(),
                    step,
                    max_steps,
                    tool_name: tool.to_string(),
                    status: "succeeded".to_string(),
                    detail: Some("이전 페이지 히스토리가 없습니다".to_string()),
                });
                return Ok(ToolStepOutcome::Continue(
                    "이전 페이지 히스토리가 없습니다".to_string(),
                ));
            }
            let _ = deps
                .webview
                .update_ai_cursor_status(current_tab_id, "로딩 대기 중…", plan_badge)
                .await;
            budget.enter_wait();
            if budget.is_wait_exhausted() {
                budget.exit_wait();
                return Ok(ToolStepOutcome::Continue("대기 예산 소진".to_string()));
            }
            let wait_start = tokio::time::Instant::now();
            while wait_start.elapsed() < Duration::from_millis(2500) {
                if budget.is_wait_exhausted() {
                    budget.exit_wait();
                    return Ok(ToolStepOutcome::Continue("대기 예산 소진".to_string()));
                }
                tokio::select! {
                    _ = wait_cancel(cancel_rx) => {
                        budget.exit_wait();
                        return Ok(ToolStepOutcome::Aborted);
                    }
                    _ = tokio::time::sleep(Duration::from_millis(150)) => {}
                }
                if let Some(meta) = find_tab_meta(&deps.browser, current_tab_id).await? {
                    if meta.url != prev_url && !meta.url.is_empty() {
                        break;
                    }
                }
            }
            tokio::select! {
                _ = wait_cancel(cancel_rx) => {
                    budget.exit_wait();
                    return Ok(ToolStepOutcome::Aborted);
                }
                _ = tokio::time::sleep(Duration::from_millis(300)) => {}
            }
            budget.exit_wait();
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
            deps.emitter.emit_tool_step(AiToolStepEvent {
                task_id: task_id.to_string(),
                step,
                max_steps,
                tool_name: tool.to_string(),
                status: "succeeded".to_string(),
                detail: Some(url.clone()),
            });
            let sanitized_body = deps.security.sanitize_context_text(
                &ctx.body_text.chars().take(1500).collect::<String>(),
            );
            Ok(ToolStepOutcome::Continue(format!(
                "뒤로가기 완료: {} ({})\n본문 요약: {}",
                ctx.title, ctx.url, sanitized_body
            )))
        }
        "read_page_text" => {
            let read_started = std::time::Instant::now();
            let mode = match args.get("mode").and_then(|v| v.as_str()).unwrap_or("viewport") {
                "article" => "article",
                "interactive_map" => "interactive_map",
                "qa_diagnostics" => "qa_diagnostics",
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
                "qa_diagnostics" => {
                    format_qa_diagnostics(deps, ctx.qa_diagnostics.as_ref(), task_id)
                }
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
            if tool == "wait_for" {
                let _ = deps
                    .webview
                    .update_ai_cursor_status(current_tab_id, "로딩 대기 중…", plan_badge)
                    .await;
                budget.enter_wait();
            }
            let req = DomActionRequest {
                tool_name: tool.to_string(),
                ai_id: args.get("aiId").and_then(|v| v.as_str()).map(ToString::to_string),
                text: effective_text,
                delta_x: args.get("deltaX").and_then(|v| v.as_i64()).map(|v| v as i32),
                delta_y: args.get("deltaY").and_then(|v| v.as_i64()).map(|v| v as i32),
                timeout_ms: args.get("timeoutMs").and_then(|v| v.as_u64()),
                disappear: args.get("disappear").and_then(|v| v.as_bool()),
                edge: args.get("edge").and_then(|v| v.as_str()).map(ToString::to_string),
                direction: args.get("direction").and_then(|v| v.as_str()).map(ToString::to_string),
                amount: args.get("amount").and_then(|v| v.as_i64()).map(|v| v as i32),
                ..Default::default()
            };
            let action_limit = if tool == "wait_for" {
                Duration::from_millis(req.timeout_ms.unwrap_or(5000).max(1))
            } else {
                Duration::from_secs(60)
            };
            let res_opt = run_dom_action_with_limits(
                deps,
                current_tab_id,
                req,
                cancel_rx,
                action_limit,
            )
            .await?;
            if tool == "wait_for" {
                budget.exit_wait();
            }
            let Some(res) = res_opt else {
                return Ok(ToolStepOutcome::Aborted);
            };
            if !res.ok {
                if tool == "wait_for" {
                    let msg = res
                        .error
                        .unwrap_or_else(|| "지정한 화면 상태가 시간 내에 충족되지 않았습니다.".to_string());
                    deps.emitter.emit_tool_step(AiToolStepEvent {
                        task_id: task_id.to_string(),
                        step,
                        max_steps,
                        tool_name: tool.to_string(),
                        status: "timed_out".to_string(),
                        detail: Some(msg.clone()),
                    });
                    return Ok(ToolStepOutcome::Continue(format!(
                        "{msg} 현재 화면 상태를 확인해 다음 행동을 진행하세요."
                    )));
                }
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
            if let Some(m) = res.scroll_metrics {
                crate::shared::logger::log_info(
                    task_id,
                    "ai_agent::tool_loop",
                    &format!(
                        "scroll 완료 scrollY={} atTop={} atBottom={} docHeightBefore={} docHeightAfter={} newContentLoaded={}",
                        m.scroll_y, m.at_top, m.at_bottom, m.doc_height_before, m.doc_height_after, m.new_content_loaded
                    ),
                );
                return Ok(ToolStepOutcome::Continue(format!(
                    "scroll 실행 완료 | scrollY={}, atTop={}, atBottom={}, docHeightBefore={}, docHeightAfter={}, newContentLoaded={}",
                    m.scroll_y, m.at_top, m.at_bottom, m.doc_height_before, m.doc_height_after, m.new_content_loaded
                )));
            }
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

            let before_tab_ids: HashSet<String> = if tool == "click_element" {
                deps.browser
                    .get_tabs()
                    .await
                    .map(|(tabs, _, _)| tabs)
                    .unwrap_or_default()
                    .into_iter()
                    .map(|t| t.id)
                    .collect()
            } else {
                HashSet::new()
            };

            // 실행 직전 220ms 1.5px 시안 글로우 + 베지어 커서 + 상태 칩 선행 표시
            let chip_label = if tool == "type_text" {
                "입력 중…"
            } else {
                "클릭 중…"
            };
            let act_type = if tool == "type_text" { "type" } else { "click" };
            let _ = deps
                .webview
                .show_ai_cursor_with_glow(
                    current_tab_id,
                    resolved_coord.x,
                    resolved_coord.y,
                    act_type,
                    Some(chip_label),
                    matched_el.and_then(|e| e.bounds.clone()),
                    plan_badge,
                )
                .await;

            let rem = Duration::from_secs(60);
            let Some(mut last_res) = run_dom_action_with_limits(
                deps,
                current_tab_id,
                base_req.clone(),
                cancel_rx,
                rem,
            )
            .await?
            else {
                return Ok(ToolStepOutcome::Aborted);
            };
            let mut retry_count = 0;
            while !last_res.ok && retry_count < 2 {
                retry_count += 1;
                let fk = last_res.failure_kind;
                let _ = deps
                    .webview
                    .update_ai_cursor_status(current_tab_id, "대안 탐색 중…", plan_badge)
                    .await;
                deps.emitter.emit_tool_step(AiToolStepEvent {
                    task_id: task_id.to_string(),
                    step,
                    max_steps,
                    tool_name: tool.to_string(),
                    status: "retrying".to_string(),
                    detail: Some(format!("실패 원인({fk:?}) 재시도 {retry_count}/2")),
                });

                match fk {
                    Some(FailureKind::ElementNotFound) => {
                        let _ = deps.webview.collect_dom_context(current_tab_id).await;
                        // ElementNotFound는 헛클릭 대신 즉시 Fresh DOM 수집 후 LLM에 갱신 목록 전달
                        if retry_count >= 1 {
                            break;
                        }
                    }
                    Some(FailureKind::OccludedOrDisabled) => {
                        if let Some(ref aid) = base_req.ai_id {
                            let scroll_req = DomActionRequest {
                                tool_name: "scroll".to_string(),
                                ai_id: Some(aid.clone()),
                                ..Default::default()
                            };
                            let rem_s = Duration::from_secs(60);
                            let _ = run_dom_action_with_limits(
                                deps,
                                current_tab_id,
                                scroll_req,
                                cancel_rx,
                                rem_s,
                            )
                            .await?;
                        }
                        budget.enter_wait();
                        tokio::select! {
                            _ = wait_cancel(cancel_rx) => {
                                budget.exit_wait();
                                return Ok(ToolStepOutcome::Aborted);
                            }
                            _ = tokio::time::sleep(Duration::from_millis(500)) => {}
                        }
                        budget.exit_wait();
                    }
                    Some(FailureKind::NoDomEffect) => {
                        // NoDomEffect는 DOM 반복 클릭 대신 비전 폴백(+1) 또는 안전 보고로 분기
                        break;
                    }
                    None => {
                        let _ = deps.webview.collect_dom_context(current_tab_id).await;
                    }
                }

                let rem_next = Duration::from_secs(60);
                let Some(next_res) = run_dom_action_with_limits(
                    deps,
                    current_tab_id,
                    base_req.clone(),
                    cancel_rx,
                    rem_next,
                )
                .await?
                else {
                    return Ok(ToolStepOutcome::Aborted);
                };
                last_res = next_res;
            }

            let no_dom_effect_forbidden = matches!(last_res.failure_kind, Some(FailureKind::NoDomEffect))
                && is_no_dom_effect_reclick_forbidden(gate_outcome.tier, matched_el);

            if !last_res.ok
                && can_vision_fallback
                && !matches!(last_res.failure_kind, Some(FailureKind::ElementNotFound))
                && !no_dom_effect_forbidden
            {
                let vision_jpeg = deps
                    .context
                    .capture_vision_jpeg(current_tab_id)
                    .await
                    .unwrap_or_default();
                let vp = deps.browser.current_viewport_bounds();
                let (cap_w, cap_h) = image::load_from_memory(&vision_jpeg)
                    .map(|img| image::GenericImageView::dimensions(&img))
                    .unwrap_or((0, 0));
                let fallback_dims = if current_tab_id.starts_with("ai-popup-") {
                    (454.0 / 0.75, 558.0 / 0.75)
                } else {
                    (vp.width, vp.height)
                };
                let (mapper, used_fallback) = CoordinateMapper::from_metrics(
                    dom_snapshot.as_ref().and_then(|d| d.viewport_metrics),
                    fallback_dims,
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
                } else if !vision_jpeg.is_empty() {
                    let inferred = infer_vision_click_coord(
                        deps,
                        &vision_jpeg,
                        &target_label,
                        cap_w,
                        cap_h,
                        cancel_rx,
                    )
                    .await;
                    let Some((vx, vy)) = inferred else {
                        return Ok(ToolStepOutcome::Continue(format!(
                            "DOM 클릭 및 비전 좌표 탐색 실패({target_label}): 화면을 다시 확인해 다른 요소를 선택하거나 스크롤 후 재시도하세요."
                        )));
                    };
                    let mapped = mapper.vision_img_to_viewport_css(vx, vy);
                    crate::shared::logger::log_info(
                        task_id,
                        "ai_agent::tool_loop",
                        &format!(
                            "비전 모델 좌표 추론 dpr={:.2} captureImg={}x{} raw=({},{}) mapped=({},{})",
                            mapper.dpr, mapper.capture_img_w, mapper.capture_img_h, vx, vy, mapped.x, mapped.y
                        ),
                    );
                    mapped
                } else {
                    HitlCursorCoord { x: 320, y: 240 }
                };
                let gate_fb = deps
                    .security
                    .evaluate_tool_gate_tiered(
                        "click_element",
                        &target_label,
                        None,
                        current_page_url.as_deref(),
                        true,
                        execution_mode,
                        false,
                        is_external_derived,
                        matched_el.map(|e| e.tag.as_str()),
                        target_input_type.as_deref(),
                        matched_el.and_then(|e| e.form_hint.as_deref()),
                        &allowed_tab_ids,
                        None,
                    )
                    .await?;
                if let ToolGateDecision::RequireHitl {
                    forced_by_security,
                    security_reason,
                } = gate_fb.decision
                {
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
                        plan_badge,
                        None,
                        forced_by_security,
                        security_reason,
                        gate_fb.tier,
                        budget,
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
                let rem_fb = Duration::from_secs(60);
                let Some(fb_res) = run_dom_action_with_limits(
                    deps,
                    current_tab_id,
                    coord_req,
                    cancel_rx,
                    rem_fb,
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
                if let Some(FailureKind::OccludedOrDisabled) = last_res.failure_kind {
                    let b_tag = last_res.blocker_tag.as_deref().unwrap_or("unknown");
                    let b_txt = last_res.blocker_text.as_deref().unwrap_or("");
                    return Ok(ToolStepOutcome::Continue(format!(
                        "요소가 가려져 있거나 비활성화 상태입니다(OccludedOrDisabled). 차단 요소=<{b_tag}> {b_txt} — 선행 조작(모달 닫기, 체크박스 체크 등)을 먼저 진행하세요."
                    )));
                }
                if let Some(FailureKind::NoDomEffect) = last_res.failure_kind {
                    return Ok(ToolStepOutcome::Continue(
                        "클릭/입력 후 350ms 동안 화면 변화가 감지되지 않았습니다(NoDomEffect). 다른 대안 요소를 찾거나 사용자에게 안내하세요."
                            .to_string(),
                    ));
                }
                if let Some(FailureKind::ElementNotFound) = last_res.failure_kind {
                    return Ok(ToolStepOutcome::Continue(
                        "대상 요소를 찾을 수 없어 최신 화면 요소를 다시 수집했습니다(ElementNotFound). 갱신된 aiId로 다시 시도하세요."
                            .to_string(),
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
                let _ = deps
                    .webview
                    .show_ai_cursor_with_glow(
                        current_tab_id,
                        cx,
                        cy,
                        act_type,
                        Some(chip_label),
                        matched_el.and_then(|e| e.bounds.clone()),
                        plan_badge,
                    )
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
            if tool == "click_element" {
                match handle_post_click_derived_tabs(
                    deps,
                    task_id,
                    session_id,
                    current_tab_id,
                    allowed_tabs,
                    &before_tab_ids,
                    current_page_url.as_deref(),
                    cancel_rx,
                )
                .await?
                {
                    Ok(Some(derived_note)) => summary.push_str(&derived_note),
                    Ok(None) => {}
                    Err(early_outcome) => return Ok(early_outcome),
                }
            }
            Ok(ToolStepOutcome::Continue(summary))
        }
    };
    let (exec_ms, wait_ms, hitl_ms) = budget.snapshot_ms();
    crate::shared::logger::log_info(
        task_id,
        "ai_agent::tool_loop",
        &format!(
            "예산 추적 tool={tool} execUsedMs={exec_ms} waitUsedMs={wait_ms} hitlPausedMs={hitl_ms}"
        ),
    );
    outcome
}

/// 비전 스크린샷에서 대상 요소의 클릭 좌표(이미지 픽셀 기준)를 추론한다.
async fn infer_vision_click_coord(
    deps: &PipelineDeps,
    vision_jpeg: &[u8],
    target_label: &str,
    cap_w: u32,
    cap_h: u32,
    cancel_rx: &mut watch::Receiver<bool>,
) -> Option<(i32, i32)> {
    use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};

    let Ok(all_cfg) = deps.settings.get_all().await else {
        return None;
    };
    let (role, provider_type, model) = if let Some(slot) = resolve_vision_slot(
        true,
        all_cfg.settings.vision_use_same_as_default,
        &all_cfg.default_provider,
        &all_cfg.vision_provider,
        false,
    ) {
        slot
    } else if all_cfg.default_provider.has_api_key {
        let m = if all_cfg.default_provider.model.trim().is_empty() {
            all_cfg.default_provider.provider_type.default_model().to_string()
        } else {
            all_cfg.default_provider.model.clone()
        };
        (ProviderRole::Default, all_cfg.default_provider.provider_type, m)
    } else {
        return None;
    };
    let Ok(Some(api_key)) = deps.settings.get_slot_secret(role, provider_type).await else {
        return None;
    };
    if api_key.trim().is_empty() {
        return None;
    }

    let system_prefix = "당신은 UI 좌표 추출기입니다. 첨부된 스크린샷에서 요청된 요소의 중심 픽셀 좌표를 JSON으로만 반환하세요. 코드펜스나 부가 설명 없이 {\"x\": 숫자, \"y\": 숫자}만 출력하고, 요소를 찾을 수 없으면 {\"found\": false}만 출력하세요.".to_string();
    let user_msg = format!(
        "이미지 해상도는 {cap_w}x{cap_h}입니다. 대상 요소 '{target_label}'의 클릭 중심 좌표를 알려주세요."
    );
    let input = StreamChatInput {
        provider_type,
        model,
        api_key: Some(api_key),
        system_prefix,
        messages: vec![ChatPromptMessage {
            role: "user".to_string(),
            content: user_msg,
        }],
        vision_jpeg_base64: Some(BASE64.encode(vision_jpeg)),
    };
    let acc = Arc::new(Mutex::new(String::new()));
    let acc_cb = Arc::clone(&acc);
    let cb = Arc::new(move |delta: &str| {
        if let Ok(mut g) = acc_cb.lock() {
            g.push_str(delta);
        }
    });
    let res = deps.llm.stream_chat(&input, cancel_rx.clone(), cb).await;
    if !matches!(res, Ok(StreamFinishReason::Completed)) {
        return None;
    }
    let raw = acc.lock().ok().map(|g| g.clone()).unwrap_or_default();
    let trimmed = raw
        .trim()
        .trim_start_matches("```json")
        .trim_start_matches("```")
        .trim_end_matches("```")
        .trim();
    let parsed: serde_json::Value = serde_json::from_str(trimmed).ok()?;
    if parsed.get("found").and_then(|v| v.as_bool()) == Some(false) {
        return None;
    }
    let x = parsed.get("x").and_then(|v| v.as_f64())?.round() as i32;
    let y = parsed.get("y").and_then(|v| v.as_f64())?.round() as i32;
    if x < 0 || y < 0 || (cap_w > 0 && x > cap_w as i32) || (cap_h > 0 && y > cap_h as i32) {
        return None;
    }
    Some((x, y))
}

