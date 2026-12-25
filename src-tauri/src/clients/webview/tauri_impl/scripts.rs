use std::sync::{Arc, RwLock};

use super::super::BoostScriptEntry;

pub(super) const CONTEXT_MENU_SCRIPT_TEMPLATE: &str =
    include_str!("../../../../scripts/context_menu.js");
pub(super) const CONTEXT_COLLECT_SCRIPT_TEMPLATE: &str =
    include_str!("../../../../scripts/context_collect.js");
pub(super) const AGENT_CURSOR_HITL_SCRIPT_TEMPLATE: &str =
    include_str!("../../../../scripts/agent_cursor_hitl.js");

pub(super) const SHORTCUT_FORWARD_SCRIPT_TEMPLATE: &str = r#"(() => {
  if (window.__GLANCE_SHORTCUT_FORWARD_INSTALLED__) return;
  window.__GLANCE_SHORTCUT_FORWARD_INSTALLED__ = true;
  const TOKEN = "__GLANCE_CTX_TOKEN__";
  const FORWARDED_CTRL_KEYS = new Set(["k", "l", "t", "w", "j", "f", "r", "p", "s", "d", "\\", "=", "+", "-", "0", "tab"]);
  window.__GLANCE_CONSUME_ESCAPE__ = () => {
    if (window.__GLANCE_CONSUME_MENU_ESCAPE__ && window.__GLANCE_CONSUME_MENU_ESCAPE__()) {
      return true;
    }
    if (window.__GLANCE_CONSUME_CAPTURE_ESCAPE__ && window.__GLANCE_CONSUME_CAPTURE_ESCAPE__()) {
      return true;
    }
    return false;
  };
  let lastDismissAt = 0;
  window.addEventListener("pointerdown", (e) => {
    if (!e.isTrusted) return;
    if (window.__GLANCE_IS_OWN_POPUP_EVENT__ && window.__GLANCE_IS_OWN_POPUP_EVENT__(e)) return;
    const now = Date.now();
    if (now - lastDismissAt < 80) return;
    lastDismissAt = now;
    window.location.href = "glance-cmd://dismiss-ephemeral?token=" + encodeURIComponent(TOKEN);
  }, true);
  window.addEventListener("keydown", (e) => {
    const key = (e.key || "").toLowerCase();
    const isCtrlShortcut = (e.ctrlKey || e.metaKey) && FORWARDED_CTRL_KEYS.has(key);
    const isSingleShortcut = !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "F5" || e.key === "Escape");
    if (!isCtrlShortcut && !isSingleShortcut) return;
    if (e.key === "Escape" && window.__GLANCE_CONSUME_ESCAPE__()) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const q = new URLSearchParams({
      token: TOKEN,
      key: e.key,
      ctrl: String(Boolean(e.ctrlKey || e.metaKey)),
      shift: String(Boolean(e.shiftKey)),
    });
    window.location.href = "glance-cmd://shortcut?" + q.toString();
  }, true);
})();"#;

/// 활성화된 사이트별 Boosts CSS/JS를 웹뷰에 주입하는 실행 스크립트를 생성한다.
pub(super) fn build_boost_injection_script(boosts: &Arc<RwLock<Vec<BoostScriptEntry>>>) -> String {
    let entries = boosts
        .read()
        .map(|g| {
            g.iter()
                .filter(|b| b.is_enabled)
                .cloned()
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let json = serde_json::to_string(&entries).unwrap_or_else(|_| "[]".to_string());
    format!(
        r#"(() => {{
  const boosts = {json};
  const applyBoosts = () => {{
    document.querySelectorAll('style[data-glance-boost="1"]').forEach(el => el.remove());
    if (!window.__GLANCE_APPLIED_BOOSTS__) {{
      window.__GLANCE_APPLIED_BOOSTS__ = new Set();
    }}
    const host = (window.location.hostname || '').toLowerCase();
    for (const b of boosts) {{
      const p = (b.domainPattern || '').toLowerCase().trim();
      if (!p) continue;
      const matched = p.startsWith('*.')
        ? (host === p.slice(2) || host.endsWith('.' + p.slice(2)))
        : (host === p || host.endsWith('.' + p));
      if (!matched) continue;
      if (b.customCss) {{
        const style = document.createElement('style');
        style.setAttribute('data-glance-boost', '1');
        style.textContent = b.customCss;
        (document.head || document.documentElement)?.appendChild(style);
      }}
      if (b.customJs) {{
        const jsKey = p + ':' + b.customJs;
        if (!window.__GLANCE_APPLIED_BOOSTS__.has(jsKey)) {{
          window.__GLANCE_APPLIED_BOOSTS__.add(jsKey);
          try {{ new Function(b.customJs)(); }} catch (_) {{}}
        }}
      }}
    }}
  }};
  if (document.head || document.documentElement) {{
    applyBoosts();
  }} else {{
    window.addEventListener('DOMContentLoaded', applyBoosts, {{ once: true }});
  }}
}})();"#
    )
}
