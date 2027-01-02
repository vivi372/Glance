use std::sync::{Arc, RwLock};

use super::super::BoostScriptEntry;

pub(super) const CONTEXT_MENU_SCRIPT_TEMPLATE: &str =
    include_str!("../../../../scripts/context_menu.js");
pub(super) const CONTEXT_COLLECT_SCRIPT_TEMPLATE: &str =
    include_str!("../../../../scripts/context_collect.js");
pub(super) const AGENT_CURSOR_HITL_SCRIPT_TEMPLATE: &str =
    include_str!("../../../../scripts/agent_cursor_hitl.js");
pub(super) const PAGE_TRANSLATE_SCRIPT_TEMPLATE: &str =
    include_str!("../../../../scripts/page_translate.js");

/// 유튜브 페이지 전용 광고 메타데이터 제거 및 프리롤/미드롤 자동 스킵 스크립트.
pub(super) const YOUTUBE_ADBLOCK_SCRIPT: &str = r#"(() => {
  try {
    const host = (window.location.hostname || '').toLowerCase();
    if (host !== 'youtube.com' && !host.endsWith('.youtube.com')) return;
  } catch (_) {
    return;
  }

  // 유튜브 영화관 모드(wide=1) 세션 쿠키 영속화: 재부팅 후에도 localStorage 백업으로 복원한다.
  try {
    const YT_WIDE_KEY = '__glance_yt_wide';
    const hasWideCookie = () => /(?:^|;\s*)wide=1(?:;|$)/.test(document.cookie || '');
    const persistWideCookie = (enabled) => {
      try {
        if (enabled) {
          localStorage.setItem(YT_WIDE_KEY, '1');
          document.cookie = 'wide=1; path=/; domain=.youtube.com; max-age=31536000; SameSite=Lax';
        } else {
          localStorage.setItem(YT_WIDE_KEY, '0');
          document.cookie = 'wide=0; path=/; domain=.youtube.com; max-age=0; SameSite=Lax';
        }
      } catch (_) {}
    };
    if (localStorage.getItem(YT_WIDE_KEY) === '1' && !hasWideCookie()) {
      document.cookie = 'wide=1; path=/; domain=.youtube.com; max-age=31536000; SameSite=Lax';
    }
    const syncTheaterState = () => {
      try {
        const flexy = document.querySelector('ytd-watch-flexy');
        if (flexy) {
          persistWideCookie(flexy.hasAttribute('theater'));
        } else if (hasWideCookie()) {
          persistWideCookie(true);
        }
      } catch (_) {}
    };
    window.addEventListener('click', (ev) => {
      const target = ev.target && ev.target.closest ? ev.target.closest('.ytp-size-button') : null;
      if (target) {
        setTimeout(syncTheaterState, 120);
      }
    }, true);
    window.addEventListener('yt-navigate-finish', () => setTimeout(syncTheaterState, 200), true);
  } catch (_) {}

  if (typeof window.__GLANCE_ADBLOCK_ACTIVE__ === 'undefined') {
    window.__GLANCE_ADBLOCK_ACTIVE__ = true;
  }

  const stripAdsFromObj = (obj) => {
    if (!obj || typeof obj !== 'object') return obj;
    try {
      delete obj.adPlacements;
      delete obj.playerAds;
      delete obj.adSlots;
      delete obj.adBreakHeartbeatParams;
      if (obj.playerResponse && typeof obj.playerResponse === 'object') {
        stripAdsFromObj(obj.playerResponse);
      }
    } catch (_) {}
    return obj;
  };

  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = async function (...args) {
      const res = await origFetch.apply(this, args);
      if (!window.__GLANCE_ADBLOCK_ACTIVE__) return res;
      try {
        const reqUrl = typeof args[0] === 'string' ? args[0] : args[0]?.url || '';
        if (!/\/youtubei\/v1\/(player|next|browse|search)/.test(reqUrl)) {
          return res;
        }
        const clone = res.clone();
        const text = await clone.text();
        if (!text || (!text.includes('adPlacements') && !text.includes('playerAds') && !text.includes('adSlots'))) {
          return res;
        }
        const parsed = JSON.parse(text);
        stripAdsFromObj(parsed);
        const body = JSON.stringify(parsed);
        const headers = new Headers(res.headers);
        headers.delete('content-length');
        return new Response(body, {
          status: res.status,
          statusText: res.statusText,
          headers,
        });
      } catch (_) {
        return res;
      }
    };
  }

  let adSkipTimer = null;
  let playerClassObserver = null;
  let mountObserver = null;

  const stopAdSkipTimer = () => {
    if (adSkipTimer !== null) {
      window.clearInterval(adSkipTimer);
      adSkipTimer = null;
    }
  };

  const handleAdState = () => {
    if (!window.__GLANCE_ADBLOCK_ACTIVE__) {
      stopAdSkipTimer();
      return;
    }
    try {
      if (window.ytInitialPlayerResponse) {
        stripAdsFromObj(window.ytInitialPlayerResponse);
      }
      const player = document.getElementById('movie_player');
      if (!player || !player.classList.contains('ad-showing')) {
        stopAdSkipTimer();
        return;
      }
      // ad-showing 활성 중에만 지연 등장하는 스킵 버튼 감시용 보조 타이머 가동
      if (adSkipTimer === null) {
        adSkipTimer = window.setInterval(handleAdState, 250);
      }
      const skipBtn = document.querySelector(
        '.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-ad-survey-interstitial-button'
      );
      if (skipBtn instanceof HTMLElement) {
        skipBtn.click();
        return;
      }
      const video = player.querySelector('video');
      if (video instanceof HTMLVideoElement && Number.isFinite(video.duration) && video.duration > 0) {
        video.muted = true;
        video.playbackRate = 16;
        if (video.currentTime < video.duration - 0.15) {
          video.currentTime = video.duration - 0.1;
        }
      }
    } catch (_) {}
  };

  const attachPlayerObserver = () => {
    if (playerClassObserver) {
      playerClassObserver.disconnect();
      playerClassObserver = null;
    }
    const player = document.getElementById('movie_player');
    if (player) {
      if (mountObserver) {
        mountObserver.disconnect();
        mountObserver = null;
      }
      playerClassObserver = new MutationObserver(handleAdState);
      playerClassObserver.observe(player, { attributes: true, attributeFilter: ['class'] });
      handleAdState();
      return true;
    }
    return false;
  };

  const ensurePlayerObserver = () => {
    if (attachPlayerObserver()) return;
    if (!mountObserver && document.body) {
      mountObserver = new MutationObserver(() => {
        attachPlayerObserver();
      });
      mountObserver.observe(document.body, { childList: true, subtree: true });
    }
  };

  window.addEventListener('yt-navigate-finish', () => {
    stopAdSkipTimer();
    ensurePlayerObserver();
  });
  window.addEventListener('pagehide', () => {
    stopAdSkipTimer();
    if (playerClassObserver) playerClassObserver.disconnect();
    if (mountObserver) mountObserver.disconnect();
  });
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ensurePlayerObserver, { once: true });
  } else {
    ensurePlayerObserver();
  }
})();"#;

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
    const isAltCapture = e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (rawKey === "x" || e.code === "KeyX");
    const isSingleShortcut = !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "F5" || e.key === "Escape");
    if (!isCtrlShortcut && !isAltCapture && !isSingleShortcut) return;
    if (e.key === "Escape" && window.__GLANCE_CONSUME_ESCAPE__()) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const q = new URLSearchParams({
      token: TOKEN,
      key: isAltCapture ? "x" : (mappedKey || e.key),
      ctrl: String(Boolean(e.ctrlKey || e.metaKey)),
      shift: String(Boolean(e.shiftKey)),
      alt: String(Boolean(e.altKey)),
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
  const handleKeyUp = (e) => {
    if (e.key === "Control" || e.key === "Meta") {
      const q = new URLSearchParams({ token: TOKEN, key: e.key });
      emitGlanceCmd("shortcut-keyup?" + q.toString());
    }
  };
  window.addEventListener("pointerdown", handlePointerDown, true);
  window.addEventListener("keydown", handleKeyDown, true);
  window.addEventListener("keyup", handleKeyUp, true);
  const attachedIframes = typeof WeakSet !== "undefined" ? new WeakSet() : null;
  const attachIframeShortcuts = (frame) => {
    if (!frame) return;
    if (attachedIframes) {
      if (attachedIframes.has(frame)) return;
      attachedIframes.add(frame);
    } else if (frame.__GLANCE_SHORTCUT_ATTACHED__) {
      return;
    } else {
      frame.__GLANCE_SHORTCUT_ATTACHED__ = true;
    }
    const bind = () => {
      try {
        const fw = frame.contentWindow;
        if (!fw || fw.__GLANCE_IFRAME_SHORTCUTS__) return;
        fw.__GLANCE_IFRAME_SHORTCUTS__ = true;
        fw.addEventListener("pointerdown", handlePointerDown, true);
        fw.addEventListener("keydown", handleKeyDown, true);
        fw.addEventListener("keyup", handleKeyUp, true);
      } catch {}
    };
    frame.addEventListener("load", bind);
    bind();
  };
  const scanIframes = () => {
    try { document.querySelectorAll("iframe").forEach(attachIframeShortcuts); } catch {}
  };
  let scanTimer = null;
  const scheduleScanIframes = () => {
    if (scanTimer !== null) return;
    scanTimer = window.setTimeout(() => {
      scanTimer = null;
      scanIframes();
    }, 150);
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", scanIframes, { once: true });
  } else {
    scanIframes();
  }
  try {
    new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const n of m.addedNodes) {
          if (n.nodeType !== 1) continue;
          if (n.nodeName === "IFRAME" || (typeof n.querySelector === "function" && n.querySelector("iframe"))) {
            scheduleScanIframes();
            return;
          }
        }
      }
    }).observe(document, { childList: true, subtree: true });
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

/// 광고 차단 코스메틱 CSS(`<style data-glance-adblock="1">`)를 문서 및 동일 출처 서브프레임에 주입/제거하는 스크립트를 생성한다.
pub(super) fn build_adblock_cosmetic_script(css: Option<&str>) -> String {
    let css_json = match css {
        Some(c) => serde_json::to_string(c).unwrap_or_else(|_| "null".to_string()),
        None => "null".to_string(),
    };
    format!(
        r#"(() => {{
  const css = {css_json};
  window.__GLANCE_ADBLOCK_ACTIVE__ = Boolean(css);
  const applyToDoc = (doc) => {{
    if (!doc) return;
    try {{
      doc.querySelectorAll('style[data-glance-adblock="1"]').forEach((el) => el.remove());
      if (css) {{
        const style = doc.createElement('style');
        style.setAttribute('data-glance-adblock', '1');
        style.textContent = css;
        (doc.head || doc.documentElement)?.appendChild(style);
      }}
      const frames = doc.querySelectorAll('iframe');
      for (const f of frames) {{
        try {{
          if (f.contentDocument) applyToDoc(f.contentDocument);
        }} catch (_) {{}}
      }}
    }} catch (_) {{}}
  }};
  applyToDoc(document);
}})();"#
    )
}
