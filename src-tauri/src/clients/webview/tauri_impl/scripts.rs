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
  const sendCmdBeacon = (url) => {
    try {
      if (window.chrome && window.chrome.webview && typeof window.chrome.webview.postMessage === "function") {
        window.chrome.webview.postMessage(
          JSON.stringify({ type: "glance-bridge-cmd", token: TOKEN, url }),
        );
        return;
      }
      const img = new Image();
      img.src = url;
    } catch {}
  };
  const emitGlanceCmd = (pathWithQuery) => {
    const url = "https://glance-cmd.invalid/" + pathWithQuery;
    if (window === window.top) {
      sendCmdBeacon(url);
    } else {
      try { window.top.postMessage({ __glanceCmdUrl: url }, "*"); } catch {}
    }
  };
  if (window === window.top) {
    window.addEventListener("message", (ev) => {
      if (
        ev.data &&
        typeof ev.data.__glanceCmdUrl === "string" &&
        ev.data.__glanceCmdUrl.startsWith("https://glance-cmd.invalid/")
      ) {
        sendCmdBeacon(ev.data.__glanceCmdUrl);
      }
    });
  }
  const FORWARDED_CTRL_KEYS = new Set(["k", "l", "t", "w", "j", "f", "r", "p", "s", "d", "\\", "=", "+", "-", "0", "tab"]);
  const CODE_TO_KEY = {
    KeyK: "k", KeyL: "l", KeyT: "t", KeyW: "w", KeyJ: "j",
    KeyF: "f", KeyR: "r", KeyP: "p", KeyS: "s", KeyD: "d",
    Backslash: "\\", Equal: "=", Minus: "-", Digit0: "0", Tab: "Tab",
  };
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
  const handleKeyDown = (e) => {
    const rawKey = (e.key || "").toLowerCase();
    const mappedKey = CODE_TO_KEY[e.code] || "";
    const key = FORWARDED_CTRL_KEYS.has(rawKey) ? rawKey : mappedKey.toLowerCase();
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
      key: mappedKey || e.key,
      ctrl: String(Boolean(e.ctrlKey || e.metaKey)),
      shift: String(Boolean(e.shiftKey)),
    });
    emitGlanceCmd("shortcut?" + q.toString());
  };
  const handlePointerDown = (e) => {
    if (!e.isTrusted) return;
    if (window.__GLANCE_IS_OWN_POPUP_EVENT__ && window.__GLANCE_IS_OWN_POPUP_EVENT__(e)) return;
    const now = Date.now();
    if (now - lastDismissAt < 80) return;
    lastDismissAt = now;
    emitGlanceCmd("dismiss-ephemeral?token=" + encodeURIComponent(TOKEN));
  };
  window.addEventListener("pointerdown", handlePointerDown, true);
  window.addEventListener("keydown", handleKeyDown, true);
  const attachIframeShortcuts = (frame) => {
    if (!frame || frame.__GLANCE_SHORTCUT_ATTACHED__) return;
    frame.__GLANCE_SHORTCUT_ATTACHED__ = true;
    const bind = () => {
      try {
        const fw = frame.contentWindow;
        if (!fw || fw.__GLANCE_IFRAME_SHORTCUTS__) return;
        fw.__GLANCE_IFRAME_SHORTCUTS__ = true;
        fw.addEventListener("pointerdown", handlePointerDown, true);
        fw.addEventListener("keydown", handleKeyDown, true);
      } catch {}
    };
    frame.addEventListener("load", bind);
    bind();
  };
  const scanIframes = () => {
    try { document.querySelectorAll("iframe").forEach(attachIframeShortcuts); } catch {}
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", scanIframes, { once: true });
  } else {
    scanIframes();
  }
  try {
    new MutationObserver(scanIframes).observe(document, { childList: true, subtree: true });
  } catch {}
  let lastMouseNavAt = 0;
  const forwardMouseNav = (e) => {
    if (e.button !== 3 && e.button !== 4) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    if (e.type === "pointerdown" || e.type === "mousedown") return;
    const now = Date.now();
    if (now - lastMouseNavAt < 120) return;
    lastMouseNavAt = now;
    const dir = e.button === 3 ? "back" : "forward";
    emitGlanceCmd("mouse-nav?token=" + encodeURIComponent(TOKEN) + "&dir=" + dir);
  };
  for (const evt of ["pointerdown", "mousedown", "pointerup", "mouseup", "auxclick"]) {
    window.addEventListener(evt, forwardMouseNav, true);
  }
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

/// 네이티브 다크 모드 존중·전경색 대비 보정 및 도메인별 다크 모드 예외를 적용하는 스크립트를 생성한다.
pub(super) fn build_dark_mode_script(
    initial_theme: &str,
    exceptions: &Arc<RwLock<Vec<String>>>,
) -> String {
    let list = exceptions.read().map(|g| g.clone()).unwrap_or_default();
    let json = serde_json::to_string(&list).unwrap_or_else(|_| "[]".to_string());
    let safe_theme = if initial_theme == "dark" {
        "dark"
    } else {
        "light"
    };
    format!(
        r#"(() => {{
  let theme = window.__GLANCE_RESOLVED_THEME__ || '{safe_theme}';
  let exceptions = {json};

  const isExcluded = () => {{
    const host = (window.location.hostname || '').toLowerCase();
    if (!host) return false;
    return exceptions.some((raw) => {{
      const p = String(raw || '').trim().toLowerCase();
      if (!p) return false;
      return p.startsWith('*.')
        ? (host === p.slice(2) || host.endsWith('.' + p.slice(2)))
        : (host === p || host.endsWith('.' + p));
    }});
  }};

  const parseBgLuminance = (el) => {{
    if (!el) return null;
    const bg = getComputedStyle(el).backgroundColor || '';
    const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/);
    if (!m) return null;
    const alpha = m[4] !== undefined ? parseFloat(m[4]) : 1;
    if (alpha === 0) return null;
    return (0.2126 * Number(m[1]) + 0.7152 * Number(m[2]) + 0.0722 * Number(m[3])) / 255;
  }};

  const isNativelyDark = () => {{
    try {{
      const meta = document.querySelector('meta[name="color-scheme"]');
      const metaContent = (meta?.getAttribute('content') || '').toLowerCase();
      if (metaContent.includes('dark')) return true;
      const rootCs = (getComputedStyle(document.documentElement).colorScheme || '').toLowerCase();
      if (rootCs.includes('dark')) return true;
      const bodyLum = parseBgLuminance(document.body);
      if (bodyLum !== null && bodyLum < 0.25) return true;
      const htmlLum = parseBgLuminance(document.documentElement);
      if (htmlLum !== null && htmlLum < 0.25) return true;
    }} catch (_) {{}}
    return false;
  }};

  const applyDarkMode = () => {{
    const existing = document.getElementById('glance-dark-mode-style');
    if (theme !== 'dark' || isExcluded() || isNativelyDark()) {{
      if (existing) existing.remove();
      return;
    }}
    if (existing) return;
    const style = document.createElement('style');
    style.id = 'glance-dark-mode-style';
    style.textContent = [
      'html {{ filter: invert(0.92) hue-rotate(180deg); background-color: #141413 !important; }}',
      'img, video, picture, canvas, iframe {{ filter: invert(1) hue-rotate(180deg) !important; }}',
    ].join('\n');
    (document.head || document.documentElement)?.appendChild(style);
  }};

  window.__GLANCE_THEME_LISTENERS__ = window.__GLANCE_THEME_LISTENERS__ || [];
  window.__GLANCE_THEME_LISTENERS__.push((next) => {{
    theme = next === 'dark' ? 'dark' : 'light';
    applyDarkMode();
  }});

  window.__GLANCE_SET_DARK_MODE_EXCEPTIONS__ = (nextList) => {{
    exceptions = Array.isArray(nextList) ? nextList : [];
    applyDarkMode();
  }};

  if (document.readyState === 'loading') {{
    window.addEventListener('DOMContentLoaded', applyDarkMode, {{ once: true }});
    window.addEventListener('load', applyDarkMode, {{ once: true }});
  }} else {{
    applyDarkMode();
  }}
}})();"#
    )
}
