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

  function startRegionCapture() {
    clearCapturedRegionHighlight();
    if (activeCaptureHost && activeCaptureHost.parentNode) {
      activeCaptureHost.parentNode.removeChild(activeCaptureHost);
    }
    const host = document.createElement('div');
    activeCaptureHost = host;
    host.style.position = 'fixed';
    host.style.inset = '0';
    host.style.zIndex = '2147483647';
    const shadow = host.attachShadow({ mode: 'open' });

    const backdrop = document.createElement('div');
    backdrop.style.position = 'fixed';
    backdrop.style.inset = '0';
    backdrop.style.background = 'rgba(15, 23, 42, 0.28)';
    const cursorSvg =
      "<svg xmlns='http://www.w3.org/2000/svg' width='28' height='28' viewBox='0 0 28 28'>" +
      "<path d='M14 2v8M14 18v8M2 14h8M18 14h8' stroke='%230f172a' stroke-width='4' stroke-linecap='round'/>" +
      "<path d='M14 2v8M14 18v8M2 14h8M18 14h8' stroke='%23ffffff' stroke-width='2' stroke-linecap='round'/>" +
      "<path d='M14 4v5M14 19v5M4 14h5M19 14h5' stroke='%2338bdf8' stroke-width='1.2' stroke-linecap='round'/>" +
      "<circle cx='14' cy='14' r='2.5' fill='%2338bdf8' stroke='%230f172a' stroke-width='1.2'/>" +
      '</svg>';
    backdrop.style.cursor = `url("data:image/svg+xml,${cursorSvg}") 14 14, crosshair`;

    const box = document.createElement('div');
    box.style.position = 'fixed';
    box.style.borderRadius = '14px';
    box.style.border = '2px solid rgba(56, 189, 248, 0.95)';
    box.style.background = 'rgba(56, 189, 248, 0.08)';
    box.style.boxShadow =
      '0 0 0 1px rgba(59, 130, 246, 0.6), 0 0 22px rgba(56, 189, 248, 0.55), 0 0 0 9999px rgba(15, 23, 42, 0.36)';
    box.style.display = 'none';
    backdrop.appendChild(box);
    shadow.appendChild(backdrop);

    let startX = 0;
    let startY = 0;
    let dragging = false;

    backdrop.addEventListener('mousedown', (e) => {
      if (!e.isTrusted) return;
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      backdrop.style.background = 'transparent';
      box.style.left = `${startX}px`;
      box.style.top = `${startY}px`;
      box.style.width = '0px';
      box.style.height = '0px';
      box.style.display = 'block';
    });

    backdrop.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const x = Math.min(startX, e.clientX);
      const y = Math.min(startY, e.clientY);
      const w = Math.abs(e.clientX - startX);
      const h = Math.abs(e.clientY - startY);
      box.style.left = `${x}px`;
      box.style.top = `${y}px`;
      box.style.width = `${w}px`;
      box.style.height = `${h}px`;
    });

    backdrop.addEventListener('mouseup', (e) => {
      if (!dragging) return;
      dragging = false;
      const x = Math.round(Math.min(startX, e.clientX));
      const y = Math.round(Math.min(startY, e.clientY));
      const width = Math.round(Math.abs(e.clientX - startX));
      const height = Math.round(Math.abs(e.clientY - startY));
      if (host.parentNode) host.parentNode.removeChild(host);
      if (activeCaptureHost === host) activeCaptureHost = null;
      if (width >= 8 && height >= 8) {
        const dpr = window.devicePixelRatio || 1;
        const docLeft = Math.round(x + window.scrollX);
        const docTop = Math.round(y + window.scrollY);
        window.chrome?.webview?.postMessage?.(
          JSON.stringify({
            type: 'glance-region-captured',
            token: CTX_TOKEN,
            x: Math.round(x * dpr),
            y: Math.round(y * dpr),
            width: Math.round(width * dpr),
            height: Math.round(height * dpr),
          }),
        );
        setTimeout(() => {
          showCapturedRegionHighlight(docLeft, docTop, width, height);
        }, 80);
      }
    });

    document.documentElement.appendChild(host);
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
