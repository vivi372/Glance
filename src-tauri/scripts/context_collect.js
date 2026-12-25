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

  function isVisible(el) {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    if (
      rect.bottom < 0 ||
      rect.right < 0 ||
      rect.top > window.innerHeight ||
      rect.left > window.innerWidth
    ) {
      return false;
    }
    const style = window.getComputedStyle(el);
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

  function collectDomAndText() {
    const interactive = Array.from(
      document.querySelectorAll('a[href],button,input,textarea,select,[role="button"],[role="link"]'),
    );
    const elements = [];
    let hasSensitiveInput = false;

    for (const el of interactive) {
      if (elements.length >= MAX_ELEMENTS) break;
      if (!isVisible(el)) continue;

      const tag = el.tagName.toLowerCase();
      if (isSensitiveField(el)) {
        hasSensitiveInput = true;
      }
      const aiId = el.getAttribute('data-ai-id') || `ai-${elements.length + 1}`;
      el.setAttribute('data-ai-id', aiId);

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
        bounds: {
          x: Math.round(rect.left),
          y: Math.round(rect.top),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        },
      });
    }

    const bodyText = (document.body?.innerText || '').trim().slice(0, MAX_TEXT_CHARS);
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
      elements,
      hasSensitiveInput,
      isVisualLimit: bodyText.length < 200 && (hasVisualMedia || isPdf),
    };
  }

  function showCaptureMask(durationMs) {
    const targets = Array.from(document.querySelectorAll('input,textarea')).filter((el) =>
      isSensitiveField(el),
    );
    const overlays = [];
    for (const el of targets) {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      const mask = document.createElement('div');
      mask.style.position = 'fixed';
      mask.style.left = `${rect.left}px`;
      mask.style.top = `${rect.top}px`;
      mask.style.width = `${rect.width}px`;
      mask.style.height = `${rect.height}px`;
      mask.style.background = '#000000';
      mask.style.zIndex = '2147483647';
      mask.style.pointerEvents = 'none';
      document.documentElement.appendChild(mask);
      overlays.push(mask);
    }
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

  function removeSelectionBtn() {
    if (selectionHost && selectionHost.parentNode) {
      selectionHost.parentNode.removeChild(selectionHost);
    }
    selectionHost = null;
  }

  document.addEventListener('mouseup', (event) => {
    if (!event.isTrusted) return;
    if (selectionHost && event.composedPath().includes(selectionHost)) {
      return;
    }
    const sel = (window.getSelection()?.toString() || '').trim();
    removeSelectionBtn();
    if (!sel) return;

    const host = document.createElement('div');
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
  };
})();
