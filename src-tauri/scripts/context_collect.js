/**
 * Glance 컨텍스트 수집 · 드래그 인용 · 영역 캡처 · 3단계 0.05s 마스킹 주입 스크립트 (Unit 4)
 * - 2단계 보안: <input>/<textarea> value, cookie, localStorage, sessionStorage를 수집하지 않습니다.
 * - 모든 브리지 호출은 웹뷰별 비밀 토큰(CTX_TOKEN)으로 검증됩니다.
 */
(() => {
  if (window.__GLANCE_CONTEXT_COLLECT_INSTALLED__) {
    return;
  }
  window.__GLANCE_CONTEXT_COLLECT_INSTALLED__ = true;

  const CTX_TOKEN = '__GLANCE_CTX_TOKEN__';
  const MAX_ELEMENTS = 150;
  const MAX_TEXT_CHARS = 12000;
  const MAX_QA_ERRORS = 20;

  const qaErrorBuffer = (window.__GLANCE_QA_ERROR_BUFFER__ = window.__GLANCE_QA_ERROR_BUFFER__ || []);

  function safeStringifyArg(arg) {
    try {
      if (typeof arg === 'string') return arg.slice(0, 200);
      if (arg instanceof Error) return (arg.message || String(arg)).slice(0, 200);
      if (arg === null || arg === undefined) return String(arg);
      return JSON.stringify(arg).slice(0, 200);
    } catch {
      try {
        return String(arg).slice(0, 200);
      } catch {
        return '[Unserializable]';
      }
    }
  }

  function pushQaError(kind, message, source) {
    if (qaErrorBuffer.length >= MAX_QA_ERRORS) {
      qaErrorBuffer.shift();
    }
    qaErrorBuffer.push({
      kind: String(kind || 'error'),
      message: String(message || '').slice(0, 200),
      source: source ? String(source).slice(0, 160) : undefined,
    });
  }

  if (!window.__GLANCE_QA_HOOKED__) {
    window.__GLANCE_QA_HOOKED__ = true;
    window.addEventListener('error', (ev) => {
      pushQaError('error', ev?.message || 'Script error', ev?.filename || undefined);
    });
    window.addEventListener('unhandledrejection', (ev) => {
      pushQaError('unhandledrejection', safeStringifyArg(ev?.reason), undefined);
    });
    const origConsoleError = console.error;
    if (typeof origConsoleError === 'function') {
      console.error = function (...args) {
        try {
          const msg = args.map((a) => safeStringifyArg(a)).join(' ').slice(0, 200);
          pushQaError('console.error', msg, undefined);
        } catch {}
        return origConsoleError.apply(console, args);
      };
    }
  }

  function collectQaDiagnostics() {
    const viewportWidth = Math.round(window.innerWidth || 0);
    const scrollWidth = Math.round(
      Math.max(
        document.documentElement?.scrollWidth || 0,
        document.body?.scrollWidth || 0,
        viewportWidth,
      ),
    );
    const hasHorizontalOverflow = scrollWidth > viewportWidth + 1;
    const overflowElements = [];
    if (hasHorizontalOverflow && document.body) {
      const candidates = [];
      const nodes = document.body.querySelectorAll('*');
      const limit = Math.min(nodes.length, 400);
      for (let i = 0; i < limit; i += 1) {
        const el = nodes[i];
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        const ov = Math.round(r.right - viewportWidth);
        if (ov > 1) {
          candidates.push({
            tag: el.tagName.toLowerCase(),
            className: typeof el.className === 'string' ? el.className.trim().slice(0, 80) : '',
            overflowPx: ov,
          });
        }
      }
      candidates.sort((a, b) => b.overflowPx - a.overflowPx);
      for (const item of candidates.slice(0, 3)) {
        overflowElements.push(item);
      }
    }
    return {
      consoleErrors: qaErrorBuffer.slice(-MAX_QA_ERRORS),
      hasHorizontalOverflow,
      viewportWidth,
      scrollWidth,
      overflowElements,
    };
  }

  const aiElementMap = new Map();

  function getDocView(root) {
    const doc = root.ownerDocument || root;
    return doc.defaultView || window;
  }

  function isVisible(el, offsetX, offsetY, clipRect) {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const left = offsetX + rect.left;
    const top = offsetY + rect.top;
    const right = offsetX + rect.right;
    const bottom = offsetY + rect.bottom;
    if (
      bottom < clipRect.top ||
      right < clipRect.left ||
      top > clipRect.bottom ||
      left > clipRect.right
    ) {
      return false;
    }
    const view = getDocView(el);
    const style = view.getComputedStyle(el);
    return style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0';
  }

  function isSensitiveField(el) {
    const type = (el.getAttribute('type') || '').toLowerCase();
    const name = (el.getAttribute('name') || '').toLowerCase();
    const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
    return (
      type === 'password' ||
      ac.includes('cc-') ||
      ac.includes('current-password') ||
      name.includes('card') ||
      name.includes('cvv') ||
      name.includes('ssn') ||
      name.includes('password')
    );
  }

  function intersectClipRect(parentClip, nextRect) {
    return {
      left: Math.max(parentClip.left, nextRect.left),
      top: Math.max(parentClip.top, nextRect.top),
      right: Math.min(parentClip.right, nextRect.right),
      bottom: Math.min(parentClip.bottom, nextRect.bottom),
    };
  }

  function traverseAccessibleRoots(visitor) {
    const state = { blockedCrossOriginFrames: 0 };
    const topClip = {
      left: 0,
      top: 0,
      right: window.innerWidth,
      bottom: window.innerHeight,
    };

    function walk(root, framePath, shadowPath, offsetX, offsetY, clipRect) {
      const fullPath = shadowPath ? `${framePath}>${shadowPath}` : framePath;
      visitor({ root, framePath, shadowPath, fullPath, offsetX, offsetY, clipRect });

      let nodes;
      try {
        nodes = root.querySelectorAll('*');
      } catch {
        return;
      }

      let frameIdx = 0;
      let shadowIdx = 0;
      for (const el of nodes) {
        if (el.shadowRoot) {
          const nextShadow = shadowPath ? `${shadowPath}>s${shadowIdx}` : `s${shadowIdx}`;
          shadowIdx += 1;
          walk(el.shadowRoot, framePath, nextShadow, offsetX, offsetY, clipRect);
        }
        if (el.tagName === 'IFRAME') {
          const curFrameIdx = frameIdx;
          frameIdx += 1;
          let childDoc = null;
          try {
            childDoc = el.contentDocument;
            if (!childDoc && el.contentWindow) {
              void el.contentWindow.location.href;
            }
          } catch {
            state.blockedCrossOriginFrames += 1;
            continue;
          }
          if (!childDoc) {
            const src = (el.getAttribute('src') || '').trim();
            if (src && !src.startsWith('javascript:') && src !== 'about:blank') {
              state.blockedCrossOriginFrames += 1;
            }
            continue;
          }
          const r = el.getBoundingClientRect();
          const childOffX = offsetX + r.left + (el.clientLeft || 0);
          const childOffY = offsetY + r.top + (el.clientTop || 0);
          const frameClip = intersectClipRect(clipRect, {
            left: childOffX,
            top: childOffY,
            right: offsetX + r.right - (el.clientRight || 0),
            bottom: offsetY + r.bottom - (el.clientBottom || 0),
          });
          if (frameClip.right <= frameClip.left || frameClip.bottom <= frameClip.top) {
            continue;
          }
          const nextFrame = framePath === 'main' ? `f${curFrameIdx}` : `${framePath}>f${curFrameIdx}`;
          walk(childDoc, nextFrame, '', childOffX, childOffY, frameClip);
        }
      }
    }

    walk(document, 'main', '', 0, 0, topClip);
    return state;
  }

  function resolveRootByPath(framePath, shadowPath) {
    let curRoot = document;
    if (framePath && framePath !== 'main') {
      const frameTokens = framePath.split('>').filter((t) => t.startsWith('f'));
      for (const tok of frameTokens) {
        const idx = Number(tok.slice(1));
        if (!Number.isFinite(idx)) return null;
        const iframes = curRoot.querySelectorAll('iframe');
        const frameEl = iframes[idx];
        if (!frameEl) return null;
        try {
          curRoot = frameEl.contentDocument;
        } catch {
          return null;
        }
        if (!curRoot) return null;
      }
    }
    if (shadowPath) {
      const shadowTokens = shadowPath.split('>').filter((t) => t.startsWith('s'));
      for (const tok of shadowTokens) {
        const idx = Number(tok.slice(1));
        if (!Number.isFinite(idx)) return null;
        const hosts = Array.from(curRoot.querySelectorAll('*')).filter((el) => Boolean(el.shadowRoot));
        const host = hosts[idx];
        if (!host || !host.shadowRoot) return null;
        curRoot = host.shadowRoot;
      }
    }
    return curRoot;
  }

  function resolveAiElement(aiId) {
    if (!aiId) return null;
    const key = String(aiId);
    const entry = aiElementMap.get(key);
    if (entry && entry.elementRef && entry.elementRef.isConnected) {
      return { el: entry.elementRef, framePath: entry.framePath, shadowPath: entry.shadowPath };
    }
    const escaped = key.replace(/"/g, '\\"');
    if (entry) {
      const pathRoot = resolveRootByPath(entry.framePath, entry.shadowPath);
      if (pathRoot) {
        const reFound = pathRoot.querySelector(`[data-ai-id="${escaped}"]`);
        if (reFound) {
          entry.elementRef = reFound;
          return { el: reFound, framePath: entry.framePath, shadowPath: entry.shadowPath };
        }
      }
    }
    let fallback = null;
    traverseAccessibleRoots(({ root, framePath, shadowPath }) => {
      if (fallback) return;
      const found = root.querySelector(`[data-ai-id="${escaped}"]`);
      if (found) {
        aiElementMap.set(key, { id: key, framePath, shadowPath, elementRef: found });
        fallback = { el: found, framePath, shadowPath };
      }
    });
    return fallback;
  }

  function computeTopViewportOffset(el) {
    let offX = 0;
    let offY = 0;
    let curDoc = el.ownerDocument || document;
    while (curDoc && curDoc !== document) {
      const win = curDoc.defaultView;
      const frameEl = win && win.frameElement;
      if (!frameEl) break;
      const r = frameEl.getBoundingClientRect();
      offX += r.left + (frameEl.clientLeft || 0);
      offY += r.top + (frameEl.clientTop || 0);
      curDoc = frameEl.ownerDocument;
    }
    return { offX, offY };
  }

  function deepElementFromPoint(x, y) {
    let curDoc = document;
    let curX = x;
    let curY = y;
    let el = curDoc.elementFromPoint ? curDoc.elementFromPoint(curX, curY) : null;
    for (let depth = 0; depth < 16 && el; depth++) {
      if (el.shadowRoot && typeof el.shadowRoot.elementFromPoint === 'function') {
        const shadowEl = el.shadowRoot.elementFromPoint(curX, curY);
        if (shadowEl && shadowEl !== el) {
          el = shadowEl;
          continue;
        }
      }
      if (el.tagName === 'IFRAME') {
        try {
          const childDoc = el.contentDocument;
          if (childDoc) {
            const r = el.getBoundingClientRect();
            curX = curX - r.left - (el.clientLeft || 0);
            curY = curY - r.top - (el.clientTop || 0);
            const inner = childDoc.elementFromPoint(curX, curY);
            if (inner) {
              curDoc = childDoc;
              el = inner;
              continue;
            }
          }
        } catch {
          break;
        }
      }
      break;
    }
    return el;
  }

  function inferLandmark(el, framePath) {
    const lm = el.closest?.('header,nav,main,form,dialog,[role="dialog"]');
    if (lm) {
      const r = (lm.getAttribute('role') || '').toLowerCase();
      return r === 'dialog' ? 'dialog' : lm.tagName.toLowerCase();
    }
    return framePath !== 'main' ? 'iframe' : 'other';
  }

  function inferElementState(el) {
    const states = [];
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') states.push('disabled');
    if (el.checked || el.getAttribute('aria-checked') === 'true') states.push('checked');
    if (el.readOnly) states.push('readonly');
    if (el.required) states.push('required');
    return states.length > 0 ? states.join(',') : undefined;
  }

  function inferFormHint(el) {
    const form = el.closest?.('form');
    if (!form) return undefined;
    const parts = [];
    const role = (form.getAttribute('role') || '').trim();
    const aria = (form.getAttribute('aria-label') || '').trim();
    const id = (form.id || '').trim();
    const cls = typeof form.className === 'string' ? form.className.trim() : '';
    if (role) parts.push(`role=${role}`);
    if (aria) parts.push(`aria=${aria}`);
    if (id) parts.push(`id=${id}`);
    if (cls) parts.push(`class=${cls}`);
    const joined = parts.join(' ').trim();
    return joined ? joined.slice(0, 120) : undefined;
  }

  function collectVisibleViewportText() {
    const chunks = [];
    let totalLen = 0;
    traverseAccessibleRoots(({ root, offsetX, offsetY, clipRect }) => {
      if (totalLen >= 6000) return;
      const doc = root.ownerDocument || root;
      const base = root === document ? document.body : root.body || root;
      if (!base || !doc.createTreeWalker) return;
      const walker = doc.createTreeWalker(base, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        if (totalLen >= 6000) break;
        const txt = (node.nodeValue || '').trim();
        if (!txt) continue;
        const parent = node.parentElement;
        if (!parent) continue;
        const tag = parent.tagName;
        if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') continue;
        if (!isVisible(parent, offsetX, offsetY, clipRect)) continue;
        chunks.push(txt);
        totalLen += txt.length + 1;
      }
    });
    return chunks.join(' ').replace(/\s+/g, ' ').trim().slice(0, 6000);
  }

  function collectDomAndText() {
    aiElementMap.clear();
    const elements = [];
    let hasSensitiveInput = false;
    const bodyChunks = [];
    let bodyLen = 0;

    const interactiveSelector =
      'a[href],button,input,textarea,select,[role="button"],[role="link"],[role="textbox"],[contenteditable="true"],[contenteditable=""]';

    const state = traverseAccessibleRoots(({ root, framePath, shadowPath, fullPath, offsetX, offsetY, clipRect }) => {
      let allInputs = [];
      try {
        allInputs = Array.from(root.querySelectorAll('input,textarea'));
      } catch {}
      for (const inp of allInputs) {
        if (isSensitiveField(inp)) {
          hasSensitiveInput = true;
          break;
        }
      }

      if (bodyLen < MAX_TEXT_CHARS && !shadowPath) {
        const docText = ((root === document ? document.body?.innerText : root.body?.innerText) || '').trim();
        if (docText) {
          bodyChunks.push(docText.slice(0, MAX_TEXT_CHARS - bodyLen));
          bodyLen += docText.length;
        }
      }

      if (elements.length >= MAX_ELEMENTS) return;
      let interactive = [];
      try {
        interactive = Array.from(root.querySelectorAll(interactiveSelector));
      } catch {}

      for (const el of interactive) {
        if (elements.length >= MAX_ELEMENTS) break;
        if (!isVisible(el, offsetX, offsetY, clipRect)) continue;

        const tag = el.tagName.toLowerCase();
        if (isSensitiveField(el)) {
          hasSensitiveInput = true;
        }
        const aiId = `ai-${elements.length + 1}`;
        el.setAttribute('data-ai-id', aiId);
        aiElementMap.set(aiId, { id: aiId, framePath, shadowPath, elementRef: el });

        // 2단계 보안: <input>/<textarea>의 value는 절대 수집하지 않고 placeholder/label만 수집
        const label =
          el.getAttribute('aria-label') ||
          el.getAttribute('placeholder') ||
          (tag === 'input' || tag === 'textarea' ? '' : (el.textContent || '').trim().slice(0, 80));

        const rect = el.getBoundingClientRect();
        elements.push({
          aiId,
          tag,
          role: el.getAttribute('role') || undefined,
          inputType: el.getAttribute('type') || undefined,
          label: label || undefined,
          framePath: fullPath,
          landmark: inferLandmark(el, framePath),
          state: inferElementState(el),
          formHint: inferFormHint(el),
          bounds: {
            x: Math.round(offsetX + rect.left),
            y: Math.round(offsetY + rect.top),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
          },
        });
      }
    });

    const bodyText = bodyChunks.join('\n').trim().slice(0, MAX_TEXT_CHARS);
    const viewportText = collectVisibleViewportText();
    const hasCanvasOrSvg = Array.from(document.querySelectorAll('canvas,svg')).some((el) => {
      const r = el.getBoundingClientRect();
      return r.width >= 48 && r.height >= 48;
    });
    const hasHighResImg = Array.from(document.querySelectorAll('img')).some((img) => {
      const r = img.getBoundingClientRect();
      return (
        img.naturalWidth >= 300 ||
        img.naturalHeight >= 300 ||
        r.width >= 300 ||
        r.height >= 300
      );
    });
    const hasPdfEmbed = document.querySelectorAll('embed[type="application/pdf"]').length > 0;
    const isPdf = (document.contentType || '').includes('pdf') || hasPdfEmbed;
    const hasVisualMedia = hasCanvasOrSvg || hasHighResImg;

    return {
      url: window.location.href,
      title: document.title || '',
      bodyText,
      viewportText,
      elements,
      hasSensitiveInput,
      isVisualLimit: bodyText.length < 200 && (hasVisualMedia || isPdf),
      blockedCrossOriginFrames: state.blockedCrossOriginFrames,
      viewportMetrics: {
        viewportCssW: window.innerWidth,
        viewportCssH: window.innerHeight,
        dpr: window.devicePixelRatio || 1,
      },
      readyState: document.readyState || 'complete',
      qaDiagnostics: collectQaDiagnostics(),
    };
  }

  function showCaptureMask(durationMs) {
    const overlays = [];
    traverseAccessibleRoots(({ root, offsetX, offsetY }) => {
      let targets = [];
      try {
        targets = Array.from(root.querySelectorAll('input,textarea')).filter((el) =>
          isSensitiveField(el),
        );
      } catch {}
      for (const el of targets) {
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;
        const mask = document.createElement('div');
        mask.style.position = 'fixed';
        mask.style.left = `${offsetX + rect.left}px`;
        mask.style.top = `${offsetY + rect.top}px`;
        mask.style.width = `${rect.width}px`;
        mask.style.height = `${rect.height}px`;
        mask.style.background = '#000000';
        mask.style.zIndex = '2147483647';
        mask.style.pointerEvents = 'none';
        document.documentElement.appendChild(mask);
        overlays.push(mask);
      }
    });
    setTimeout(() => {
      for (const m of overlays) m.remove();
    }, durationMs || 50);
  }

  let selectionHost = null;
  let activeCaptureHost = null;
  let activeCaptureHighlightHost = null;
  let currentTheme = window.__GLANCE_RESOLVED_THEME__ || ('__GLANCE_THEME__' === 'dark' ? 'dark' : 'light');

  const getSelectionColors = () =>
    currentTheme === 'dark'
      ? { bg: '#F4F3EF', fg: '#141413', border: 'rgba(255,255,255,0.2)' }
      : { bg: '#141413', fg: '#FFFFFF', border: 'rgba(20,20,19,0.14)' };

  window.__GLANCE_THEME_LISTENERS__ = window.__GLANCE_THEME_LISTENERS__ || [];
  window.__GLANCE_THEME_LISTENERS__.push((nextTheme) => {
    currentTheme = nextTheme === 'dark' ? 'dark' : 'light';
    if (selectionHost && selectionHost.shadowRoot) {
      const btn = selectionHost.shadowRoot.querySelector('button');
      if (btn) {
        const c = getSelectionColors();
        btn.style.background = c.bg;
        btn.style.color = c.fg;
        btn.style.border = `1px solid ${c.border}`;
      }
    }
  });

  window.__GLANCE_CONSUME_CAPTURE_ESCAPE__ = () => {
    if (activeCaptureHost) {
      if (activeCaptureHost.parentNode) {
        activeCaptureHost.parentNode.removeChild(activeCaptureHost);
      }
      activeCaptureHost = null;
      return true;
    }
    return false;
  };

  let selectionChangeTimer = null;

  function removeSelectionBtn() {
    if (selectionChangeTimer !== null) {
      clearTimeout(selectionChangeTimer);
      selectionChangeTimer = null;
    }
    if (selectionHost && selectionHost.parentNode) {
      selectionHost.parentNode.removeChild(selectionHost);
    }
    selectionHost = null;
  }

  function hasValidSelection() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return false;
    return sel.toString().trim().length > 0;
  }

  document.addEventListener(
    'mousedown',
    (event) => {
      if (selectionHost && event.composedPath().includes(selectionHost)) {
        return;
      }
      removeSelectionBtn();
    },
    true,
  );

  document.addEventListener('selectionchange', () => {
    if (!selectionHost) return;
    if (selectionChangeTimer !== null) {
      clearTimeout(selectionChangeTimer);
    }
    selectionChangeTimer = setTimeout(() => {
      selectionChangeTimer = null;
      if (!hasValidSelection()) {
        removeSelectionBtn();
      }
    }, 60);
  });

  window.addEventListener('scroll', removeSelectionBtn, true);
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && selectionHost) {
        removeSelectionBtn();
      }
    },
    true,
  );
  window.addEventListener('blur', removeSelectionBtn);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) removeSelectionBtn();
  });
  window.addEventListener('pagehide', removeSelectionBtn);
  window.addEventListener('popstate', removeSelectionBtn);
  window.addEventListener('hashchange', removeSelectionBtn);
  if (!window.__GLANCE_SEL_SPA_HOOKED__ && window.history) {
    window.__GLANCE_SEL_SPA_HOOKED__ = true;
    const origPush = window.history.pushState;
    const origReplace = window.history.replaceState;
    if (typeof origPush === 'function') {
      window.history.pushState = function (...args) {
        removeSelectionBtn();
        return origPush.apply(this, args);
      };
    }
    if (typeof origReplace === 'function') {
      window.history.replaceState = function (...args) {
        removeSelectionBtn();
        return origReplace.apply(this, args);
      };
    }
  }

  document.addEventListener('mouseup', (event) => {
    if (!event.isTrusted) return;
    if (selectionHost && event.composedPath().includes(selectionHost)) {
      return;
    }
    if (!hasValidSelection()) {
      removeSelectionBtn();
      return;
    }
    const sel = (window.getSelection()?.toString() || '').trim();
    removeSelectionBtn();
    if (!sel) return;

    const host = document.createElement('div');
    host.setAttribute('data-glance-selection-host', '1');
    host.style.position = 'fixed';
    host.style.left = `${Math.min(event.clientX + 8, window.innerWidth - 110)}px`;
    host.style.top = `${Math.min(event.clientY + 8, window.innerHeight - 36)}px`;
    host.style.zIndex = '2147483647';

    const shadow = host.attachShadow({ mode: 'open' });
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'AI에게 묻기';
    const c = getSelectionColors();
    btn.style.padding = '5px 10px';
    btn.style.borderRadius = '8px';
    btn.style.border = `1px solid ${c.border}`;
    btn.style.background = c.bg;
    btn.style.color = c.fg;
    btn.style.fontSize = '12px';
    btn.style.cursor = 'pointer';
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    btn.addEventListener('mouseup', (e) => {
      e.stopPropagation();
    });
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      removeSelectionBtn();
      window.chrome?.webview?.postMessage?.(
        JSON.stringify({
          type: 'glance-selection-asked',
          token: CTX_TOKEN,
          text: sel.slice(0, 2000),
        }),
      );
    });
    shadow.appendChild(btn);
    document.documentElement.appendChild(host);
    selectionHost = host;
  });

  function clearCapturedRegionHighlight() {
    if (activeCaptureHighlightHost && activeCaptureHighlightHost.parentNode) {
      activeCaptureHighlightHost.parentNode.removeChild(activeCaptureHighlightHost);
    }
    activeCaptureHighlightHost = null;
  }

  function showCapturedRegionHighlight(docLeft, docTop, width, height) {
    clearCapturedRegionHighlight();
    const host = document.createElement('div');
    activeCaptureHighlightHost = host;
    host.style.position = 'absolute';
    host.style.left = `${docLeft}px`;
    host.style.top = `${docTop}px`;
    host.style.width = `${width}px`;
    host.style.height = `${height}px`;
    host.style.zIndex = '2147483646';
    host.style.pointerEvents = 'none';
    host.style.borderRadius = '14px';
    host.style.border = '2px solid rgba(56, 189, 248, 0.92)';
    host.style.background = 'rgba(56, 189, 248, 0.14)';
    host.style.boxShadow =
      '0 0 0 1px rgba(59, 130, 246, 0.45), 0 0 18px rgba(56, 189, 248, 0.42), inset 0 0 14px rgba(56, 189, 248, 0.14)';
    host.style.transition = 'background 180ms ease-out, box-shadow 220ms ease-out';
    document.documentElement.appendChild(host);
    setTimeout(() => {
      if (activeCaptureHighlightHost === host) {
        host.style.background = 'rgba(56, 189, 248, 0.05)';
      }
    }, 180);
  }

  function startRegionCapture(freezeDataUrl) {
    clearCapturedRegionHighlight();
    if (activeCaptureHost && activeCaptureHost.parentNode) {
      activeCaptureHost.parentNode.removeChild(activeCaptureHost);
    }
    const host = document.createElement('div');
    activeCaptureHost = host;
    host.tabIndex = -1;
    host.style.position = 'fixed';
    host.style.inset = '0';
    host.style.zIndex = '2147483647';
    host.style.outline = 'none';
    host.style.opacity = '1';
    host.style.transition = 'opacity 150ms ease-out';
    const shadow = host.attachShadow({ mode: 'open' });

    const styleEl = document.createElement('style');
    styleEl.textContent = `
      .glance-cap-backdrop {
        position: fixed;
        inset: 0;
        user-select: none;
        overflow: hidden;
      }
      .glance-cap-freeze-img {
        position: fixed;
        inset: 0;
        width: 100%;
        height: 100%;
        object-fit: fill;
        pointer-events: none;
      }
      .glance-cap-dim {
        position: fixed;
        inset: 0;
        background: rgba(10, 12, 18, 0.44);
        pointer-events: none;
      }
      .glance-cap-box {
        position: fixed;
        display: none;
        border-radius: 14px;
        border: none;
        box-shadow:
          0 0 22px rgba(56, 189, 248, 0.42),
          0 0 8px rgba(255, 255, 255, 0.35),
          0 0 0 9999px rgba(10, 12, 18, 0.44);
        background: transparent;
        cursor: move;
        box-sizing: border-box;
      }
      .glance-cap-size-badge {
        position: fixed;
        display: none;
        padding: 3px 8px;
        border-radius: 8px;
        background: rgba(14, 14, 17, 0.88);
        backdrop-filter: blur(16px);
        -webkit-backdrop-filter: blur(16px);
        border: 1px solid rgba(255, 255, 255, 0.11);
        color: #f4f4f5;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 11px;
        font-weight: 500;
        line-height: 1.2;
        pointer-events: none;
        white-space: nowrap;
      }
      .glance-cap-corner {
        position: absolute;
        width: 28px;
        height: 28px;
        filter: drop-shadow(0 1px 4px rgba(0, 0, 0, 0.45));
        transition: transform 120ms ease, filter 120ms ease;
      }
      .glance-cap-corner:hover {
        transform: scale(1.08);
        filter: drop-shadow(0 2px 6px rgba(56, 189, 248, 0.45));
      }
      .glance-cap-edge {
        position: absolute;
        background: transparent;
      }
      .glance-cap-toolbar {
        position: fixed;
        display: none;
        align-items: center;
        gap: 4px;
        height: 36px;
        padding: 0 6px;
        border-radius: 12px;
        background: rgba(14, 14, 17, 0.88);
        backdrop-filter: blur(20px);
        -webkit-backdrop-filter: blur(20px);
        border: 1px solid rgba(255, 255, 255, 0.11);
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.44), inset 0 1px 0 rgba(255, 255, 255, 0.1);
        font-family: system-ui, -apple-system, sans-serif;
        z-index: 2;
      }
      .glance-cap-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        height: 26px;
        padding: 0 10px;
        border-radius: 8px;
        border: none;
        background: rgba(255, 255, 255, 0.08);
        color: #f4f4f5;
        font-size: 12px;
        font-weight: 500;
        line-height: 1;
        cursor: pointer;
        white-space: nowrap;
        transition: background-color 140ms ease;
      }
      .glance-cap-btn:hover {
        background: rgba(255, 255, 255, 0.16);
      }
      .glance-cap-btn-ai {
        background: #f4f4f5;
        color: #141413;
        font-weight: 600;
      }
      .glance-cap-btn-ai:hover {
        background: #ffffff;
      }
      .glance-cap-btn-close {
        width: 26px;
        padding: 0;
        background: transparent;
        color: rgba(244, 244, 245, 0.68);
      }
      .glance-cap-btn-close:hover {
        background: rgba(255, 255, 255, 0.12);
        color: #ffffff;
      }
      .glance-cap-sep {
        width: 1px;
        height: 16px;
        background: rgba(255, 255, 255, 0.12);
        margin: 0 2px;
        flex-shrink: 0;
      }
    `;
    shadow.appendChild(styleEl);

    const backdrop = document.createElement('div');
    backdrop.className = 'glance-cap-backdrop';
    const cursorSvg =
      "<svg xmlns='http://www.w3.org/2000/svg' width='28' height='28' viewBox='0 0 28 28'>" +
      "<path d='M14 2v8M14 18v8M2 14h8M18 14h8' stroke='%230f172a' stroke-width='4' stroke-linecap='round'/>" +
      "<path d='M14 2v8M14 18v8M2 14h8M18 14h8' stroke='%23ffffff' stroke-width='2' stroke-linecap='round'/>" +
      "<path d='M14 4v5M14 19v5M4 14h5M19 14h5' stroke='%2338bdf8' stroke-width='1.2' stroke-linecap='round'/>" +
      "<circle cx='14' cy='14' r='2.5' fill='%2338bdf8' stroke='%230f172a' stroke-width='1.2'/>" +
      '</svg>';
    backdrop.style.cursor = `url("data:image/svg+xml,${cursorSvg}") 14 14, crosshair`;

    if (typeof freezeDataUrl === 'string' && freezeDataUrl.startsWith('data:image/')) {
      const img = document.createElement('img');
      img.className = 'glance-cap-freeze-img';
      img.src = freezeDataUrl;
      img.draggable = false;
      backdrop.appendChild(img);
    }

    const initialDim = document.createElement('div');
    initialDim.className = 'glance-cap-dim';
    backdrop.appendChild(initialDim);

    const box = document.createElement('div');
    box.className = 'glance-cap-box';

    const CORNERS = [
      {
        id: 'nw',
        cursor: 'nwse-resize',
        style: 'left:-6px;top:-6px;',
        d: 'M 3 23 L 3 17 A 14 14 0 0 1 17 3 L 23 3',
      },
      {
        id: 'ne',
        cursor: 'nesw-resize',
        style: 'right:-6px;top:-6px;',
        d: 'M 5 3 L 11 3 A 14 14 0 0 1 25 17 L 25 23',
      },
      {
        id: 'se',
        cursor: 'nwse-resize',
        style: 'right:-6px;bottom:-6px;',
        d: 'M 25 5 L 25 11 A 14 14 0 0 1 11 25 L 5 25',
      },
      {
        id: 'sw',
        cursor: 'nesw-resize',
        style: 'left:-6px;bottom:-6px;',
        d: 'M 23 25 L 17 25 A 14 14 0 0 1 3 11 L 3 5',
      },
    ];
    const SVG_NS = 'http://www.w3.org/2000/svg';
    const mkSvgEl = (tag, attrs) => {
      const node = document.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(attrs)) {
        node.setAttribute(k, v);
      }
      return node;
    };

    for (const cDef of CORNERS) {
      const cEl = document.createElement('div');
      cEl.className = 'glance-cap-corner';
      cEl.setAttribute('data-handle', cDef.id);
      cEl.style.cssText = cDef.style;
      cEl.style.cursor = cDef.cursor;
      const gradId = `glance-arc-${cDef.id}`;
      const cSvg = mkSvgEl('svg', { width: '28', height: '28', viewBox: '0 0 28 28', fill: 'none' });
      cSvg.style.display = 'block';
      cSvg.style.pointerEvents = 'none';
      const cDefs = mkSvgEl('defs', {});
      const cGrad = mkSvgEl('linearGradient', { id: gradId, x1: '0%', y1: '0%', x2: '100%', y2: '100%' });
      cGrad.appendChild(mkSvgEl('stop', { offset: '0%', 'stop-color': '#60a5fa' }));
      cGrad.appendChild(mkSvgEl('stop', { offset: '52%', 'stop-color': '#38bdf8' }));
      cGrad.appendChild(mkSvgEl('stop', { offset: '100%', 'stop-color': '#34d399' }));
      cDefs.appendChild(cGrad);
      cSvg.appendChild(cDefs);
      cSvg.appendChild(
        mkSvgEl('path', {
          d: cDef.d,
          stroke: `url(#${gradId})`,
          'stroke-width': '4',
          'stroke-linecap': 'round',
        }),
      );
      cEl.appendChild(cSvg);
      box.appendChild(cEl);
    }

    const EDGES = [
      { id: 'n', cursor: 'ns-resize', style: 'left:24px;right:24px;top:-5px;height:10px;' },
      { id: 's', cursor: 'ns-resize', style: 'left:24px;right:24px;bottom:-5px;height:10px;' },
      { id: 'w', cursor: 'ew-resize', style: 'top:24px;bottom:24px;left:-5px;width:10px;' },
      { id: 'e', cursor: 'ew-resize', style: 'top:24px;bottom:24px;right:-5px;width:10px;' },
    ];
    for (const eDef of EDGES) {
      const eEl = document.createElement('div');
      eEl.className = 'glance-cap-edge';
      eEl.setAttribute('data-handle', eDef.id);
      eEl.style.cssText = eDef.style;
      eEl.style.cursor = eDef.cursor;
      box.appendChild(eEl);
    }

    const sizeBadge = document.createElement('div');
    sizeBadge.className = 'glance-cap-size-badge';

    const toolbar = document.createElement('div');
    toolbar.className = 'glance-cap-toolbar';

    const makeSvg = (shapes) => {
      const svg = mkSvgEl('svg', {
        width: '14',
        height: '14',
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': '2',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      });
      svg.style.display = 'block';
      svg.style.flexShrink = '0';
      for (const [tag, attrs] of shapes) {
        svg.appendChild(mkSvgEl(tag, attrs));
      }
      return svg;
    };

    const makeBtn = (className, shapes, labelText) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = className;
      btn.appendChild(makeSvg(shapes));
      if (labelText) {
        const sp = document.createElement('span');
        sp.style.display = 'inline-flex';
        sp.style.alignItems = 'center';
        sp.style.lineHeight = '1';
        sp.textContent = labelText;
        btn.appendChild(sp);
      }
      return btn;
    };

    const copyBtn = makeBtn(
      'glance-cap-btn',
      [
        ['rect', { x: '9', y: '9', width: '13', height: '13', rx: '2', ry: '2' }],
        ['path', { d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' }],
      ],
      '복사',
    );
    const saveBtn = makeBtn(
      'glance-cap-btn',
      [
        ['path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }],
        ['polyline', { points: '7 10 12 15 17 10' }],
        ['line', { x1: '12', y1: '15', x2: '12', y2: '3' }],
      ],
      '저장',
    );
    const sep = document.createElement('div');
    sep.className = 'glance-cap-sep';
    const aiBtn = makeBtn(
      'glance-cap-btn glance-cap-btn-ai',
      [['path', { d: 'M12 3L14.1 9.9L21 12L14.1 14.1L12 21L9.9 14.1L3 12L9.9 9.9Z' }]],
      'AI',
    );
    const closeBtn = makeBtn(
      'glance-cap-btn glance-cap-btn-close',
      [
        ['line', { x1: '18', y1: '6', x2: '6', y2: '18' }],
        ['line', { x1: '6', y1: '6', x2: '18', y2: '18' }],
      ],
      '',
    );

    toolbar.appendChild(copyBtn);
    toolbar.appendChild(saveBtn);
    toolbar.appendChild(sep);
    toolbar.appendChild(aiBtn);
    toolbar.appendChild(closeBtn);

    backdrop.appendChild(box);
    backdrop.appendChild(sizeBadge);
    backdrop.appendChild(toolbar);
    shadow.appendChild(backdrop);

    let selRect = null; // { x, y, w, h }
    let dragMode = null; // 'draw' | 'move' | 'nw'|'n'|'ne'|'e'|'se'|'s'|'sw'|'w'
    let dragOrigin = { mx: 0, my: 0, x: 0, y: 0, w: 0, h: 0 };
    let pendingDrawOrigin = null;
    let closed = false;

    const lockWheel = (e) => {
      e.preventDefault();
    };
    window.addEventListener('wheel', lockWheel, { passive: false, capture: true });

    function clampRect(r) {
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 800;
      const w = Math.max(8, Math.min(Math.round(r.w), vw));
      const h = Math.max(8, Math.min(Math.round(r.h), vh));
      const x = Math.max(0, Math.min(Math.round(r.x), vw - w));
      const y = Math.max(0, Math.min(Math.round(r.y), vh - h));
      return { x, y, w, h };
    }

    function renderSelection(showToolbar) {
      if (!selRect || selRect.w < 8 || selRect.h < 8) {
        box.style.display = 'none';
        sizeBadge.style.display = 'none';
        toolbar.style.display = 'none';
        initialDim.style.display = 'block';
        return;
      }
      initialDim.style.display = 'none';
      box.style.display = 'block';
      box.style.left = `${selRect.x}px`;
      box.style.top = `${selRect.y}px`;
      box.style.width = `${selRect.w}px`;
      box.style.height = `${selRect.h}px`;

      sizeBadge.style.display = 'block';
      sizeBadge.textContent = `${selRect.w} × ${selRect.h}`;
      const badgeTop = selRect.y >= 30 ? selRect.y - 26 : selRect.y + 6;
      sizeBadge.style.left = `${Math.max(8, Math.min(selRect.x, (window.innerWidth || 1280) - 96))}px`;
      sizeBadge.style.top = `${badgeTop}px`;

      if (!showToolbar) {
        toolbar.style.display = 'none';
        return;
      }
      toolbar.style.display = 'inline-flex';
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 800;
      const tbW = toolbar.offsetWidth || 246;
      const tbH = 36;
      const gap = 10;
      let left = Math.round(selRect.x + (selRect.w - tbW) / 2);
      left = Math.max(8, Math.min(left, vw - tbW - 8));
      let top = selRect.y + selRect.h + gap;
      if (top + tbH > vh - 8) {
        if (selRect.y - gap - tbH >= 8) {
          top = selRect.y - gap - tbH;
        } else {
          left = Math.max(8, Math.min(selRect.x + selRect.w - tbW - 8, vw - tbW - 8));
          top = Math.max(8, Math.min(selRect.y + selRect.h - tbH - 8, vh - tbH - 8));
        }
      }
      toolbar.style.left = `${left}px`;
      toolbar.style.top = `${top}px`;
    }

    function finishWithAction(action) {
      if (closed) return;
      closed = true;
      window.removeEventListener('wheel', lockWheel, { capture: true });
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('mousemove', onMouseMove, true);
      window.removeEventListener('mouseup', onMouseUp, true);

      if (action !== 'cancel' && selRect && selRect.w >= 8 && selRect.h >= 8) {
        const dpr = window.devicePixelRatio || 1;
        const docLeft = Math.round(selRect.x + window.scrollX);
        const docTop = Math.round(selRect.y + window.scrollY);
        window.chrome?.webview?.postMessage?.(
          JSON.stringify({
            type: 'glance-region-action',
            token: CTX_TOKEN,
            action,
            x: Math.round(selRect.x * dpr),
            y: Math.round(selRect.y * dpr),
            width: Math.round(selRect.w * dpr),
            height: Math.round(selRect.h * dpr),
            cssWidth: selRect.w,
            cssHeight: selRect.h,
          }),
        );
        if (action === 'ai') {
          setTimeout(() => {
            showCapturedRegionHighlight(docLeft, docTop, selRect.w, selRect.h);
          }, 80);
        }
      } else {
        window.chrome?.webview?.postMessage?.(
          JSON.stringify({
            type: 'glance-region-action',
            token: CTX_TOKEN,
            action: 'cancel',
            x: 0,
            y: 0,
            width: 0,
            height: 0,
          }),
        );
      }

      host.style.pointerEvents = 'none';
      host.style.opacity = '0';
      setTimeout(() => {
        if (host.parentNode) host.parentNode.removeChild(host);
        if (activeCaptureHost === host) activeCaptureHost = null;
      }, 150);
    }

    function onKeyDown(e) {
      if (closed) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finishWithAction('cancel');
        return;
      }
      if (!selRect || selRect.w < 8 || selRect.h < 8) return;
      const lower = (e.key || '').toLowerCase();
      if ((e.ctrlKey || e.metaKey) && lower === 'c') {
        e.preventDefault();
        e.stopPropagation();
        finishWithAction('copy');
      } else if ((e.ctrlKey || e.metaKey) && lower === 's') {
        e.preventDefault();
        e.stopPropagation();
        finishWithAction('save');
      } else if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        finishWithAction('ai');
      }
    }

    function onMouseMove(e) {
      if (closed) return;
      if (pendingDrawOrigin && !dragMode) {
        const dist = Math.hypot(e.clientX - pendingDrawOrigin.mx, e.clientY - pendingDrawOrigin.my);
        if (dist < 8) return;
        dragMode = 'draw';
        dragOrigin = {
          mx: pendingDrawOrigin.mx,
          my: pendingDrawOrigin.my,
          x: pendingDrawOrigin.mx,
          y: pendingDrawOrigin.my,
          w: 0,
          h: 0,
        };
        pendingDrawOrigin = null;
      }
      if (!dragMode) return;
      const dx = e.clientX - dragOrigin.mx;
      const dy = e.clientY - dragOrigin.my;
      if (dragMode === 'draw') {
        const x = Math.min(dragOrigin.mx, e.clientX);
        const y = Math.min(dragOrigin.my, e.clientY);
        const w = Math.abs(e.clientX - dragOrigin.mx);
        const h = Math.abs(e.clientY - dragOrigin.my);
        selRect = { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
        renderSelection(false);
        return;
      }
      if (dragMode === 'move') {
        selRect = clampRect({
          x: dragOrigin.x + dx,
          y: dragOrigin.y + dy,
          w: dragOrigin.w,
          h: dragOrigin.h,
        });
        renderSelection(false);
        return;
      }
      let { x, y, w, h } = dragOrigin;
      if (dragMode.includes('e')) w = Math.max(8, dragOrigin.w + dx);
      if (dragMode.includes('s')) h = Math.max(8, dragOrigin.h + dy);
      if (dragMode.includes('w')) {
        const nextW = Math.max(8, dragOrigin.w - dx);
        x = dragOrigin.x + (dragOrigin.w - nextW);
        w = nextW;
      }
      if (dragMode.includes('n')) {
        const nextH = Math.max(8, dragOrigin.h - dy);
        y = dragOrigin.y + (dragOrigin.h - nextH);
        h = nextH;
      }
      selRect = clampRect({ x, y, w, h });
      renderSelection(false);
    }

    function onMouseUp() {
      if (closed) return;
      if (pendingDrawOrigin && !dragMode) {
        pendingDrawOrigin = null;
        finishWithAction('cancel');
        return;
      }
      if (!dragMode) return;
      dragMode = null;
      if (!selRect || selRect.w < 8 || selRect.h < 8) {
        selRect = null;
        renderSelection(false);
        return;
      }
      renderSelection(true);
    }

    backdrop.addEventListener('mousedown', (e) => {
      if (!e.isTrusted || e.button !== 0 || closed) return;
      const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
      if (path.includes(toolbar)) return;

      const handleEl = path.find(
        (n) => n instanceof HTMLElement && n.hasAttribute && n.hasAttribute('data-handle'),
      );
      if (handleEl && selRect) {
        dragMode = handleEl.getAttribute('data-handle');
        dragOrigin = { mx: e.clientX, my: e.clientY, ...selRect };
        renderSelection(false);
        return;
      }
      if (path.includes(box) && selRect) {
        dragMode = 'move';
        dragOrigin = { mx: e.clientX, my: e.clientY, ...selRect };
        renderSelection(false);
        return;
      }
      pendingDrawOrigin = { mx: e.clientX, my: e.clientY };
    });

    copyBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      finishWithAction('copy');
    });
    saveBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      finishWithAction('save');
    });
    aiBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      finishWithAction('ai');
    });
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      finishWithAction('cancel');
    });

    window.addEventListener('mousemove', onMouseMove, true);
    window.addEventListener('mouseup', onMouseUp, true);
    window.addEventListener('keydown', onKeyDown, true);
    document.documentElement.appendChild(host);
    host.focus();
  }

  function sendDomToHost(requestId) {
    const data = collectDomAndText();
    window.chrome?.webview?.postMessage?.(
      JSON.stringify({
        type: 'glance-dom-collected',
        token: CTX_TOKEN,
        requestId: String(requestId || ''),
        payload: data,
      }),
    );
  }

  function sendHtmlToHost(requestId) {
    try {
      let targetDoc = document;
      let fallbackIframeSrc = '';
      const topTextLen = (document.body?.innerText || '').trim().length;
      const frames = Array.from(document.querySelectorAll('iframe'));
      let bestFrame = null;
      let bestArea = 0;
      for (const f of frames) {
        const r = f.getBoundingClientRect();
        const area = r.width * r.height;
        if (r.width >= 300 && r.height >= 240 && area > bestArea) {
          bestArea = area;
          bestFrame = f;
        }
      }
      if (bestFrame) {
        try {
          if (bestFrame.contentDocument && bestFrame.contentDocument.body) {
            const frameTextLen = (bestFrame.contentDocument.body.innerText || '').trim().length;
            if (frameTextLen > topTextLen || topTextLen < 300) {
              targetDoc = bestFrame.contentDocument;
            }
          }
        } catch {
          if (topTextLen < 300 && bestFrame.src && /^https?:\/\//i.test(bestFrame.src)) {
            fallbackIframeSrc = bestFrame.src;
          }
        }
      }
      const titleText = (targetDoc.title || document.title || '').trim();
      const authorMeta =
        targetDoc.querySelector('meta[name="author"]')?.getAttribute('content') ||
        document.querySelector('meta[name="author"]')?.getAttribute('content') ||
        '';
      const siteMeta =
        targetDoc.querySelector('meta[property="og:site_name"]')?.getAttribute('content') ||
        document.querySelector('meta[property="og:site_name"]')?.getAttribute('content') ||
        '';
      const rootEl =
        targetDoc.querySelector('article') ||
        targetDoc.querySelector('main') ||
        targetDoc.body ||
        targetDoc.documentElement;
      const clone = rootEl ? rootEl.cloneNode(true) : null;
      if (clone && typeof clone.querySelectorAll === 'function') {
        clone
          .querySelectorAll('script, style, noscript, svg, iframe, template')
          .forEach((node) => node.remove());
      }
      const bodyHtml = clone && 'innerHTML' in clone ? String(clone.innerHTML || '') : '';
      const escapedTitle = titleText
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      const escAttr = (s) =>
        String(s || '')
          .replace(/&/g, '&amp;')
          .replace(/"/g, '&quot;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
      const iframeMarker = fallbackIframeSrc
        ? `<glance-iframe-src data-src="${escAttr(fallbackIframeSrc)}"></glance-iframe-src>`
        : '';
      const assembled =
        `<!doctype html><html><head><title>${escapedTitle}</title>` +
        (authorMeta ? `<meta name="author" content="${escAttr(authorMeta)}">` : '') +
        (siteMeta ? `<meta property="og:site_name" content="${escAttr(siteMeta)}">` : '') +
        `</head><body>${iframeMarker}<article>${bodyHtml.slice(0, 150000)}</article></body></html>`;
      window.chrome?.webview?.postMessage?.(
        JSON.stringify({
          type: 'glance-html-collected',
          token: CTX_TOKEN,
          requestId: String(requestId || ''),
          html: assembled,
        }),
      );
    } catch {
      window.chrome?.webview?.postMessage?.(
        JSON.stringify({
          type: 'glance-html-collected',
          token: CTX_TOKEN,
          requestId: String(requestId || ''),
          html: '',
        }),
      );
    }
  }

  window.__GLANCE_COLLECT_API__ = {
    collectDomAndText,
    showCaptureMask,
    startRegionCapture,
    clearCapturedRegionHighlight,
    sendDomToHost,
    sendHtmlToHost,
    resolveAiElement,
    deepElementFromPoint,
    computeTopViewportOffset,
  };
})();
