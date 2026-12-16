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
    const hasVisualMedia =
      document.querySelectorAll('canvas,svg,img,embed[type="application/pdf"]').length > 0;
    const isPdf = (document.contentType || '').includes('pdf');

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
    const targets = Array.from(
      document.querySelectorAll('input[type="password"],input[autocomplete*="cc-"]'),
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

  let selectionBtn = null;
  function removeSelectionBtn() {
    if (selectionBtn && selectionBtn.parentNode) {
      selectionBtn.parentNode.removeChild(selectionBtn);
    }
    selectionBtn = null;
  }

  document.addEventListener('mouseup', (event) => {
    if (!event.isTrusted) return;
    const sel = (window.getSelection()?.toString() || '').trim();
    removeSelectionBtn();
    if (!sel) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'AI에게 묻기';
    btn.style.position = 'fixed';
    btn.style.left = `${Math.min(event.clientX + 8, window.innerWidth - 110)}px`;
    btn.style.top = `${Math.min(event.clientY + 8, window.innerHeight - 36)}px`;
    btn.style.zIndex = '2147483647';
    btn.style.padding = '5px 10px';
    btn.style.borderRadius = '8px';
    btn.style.border = '1px solid rgba(255,255,255,0.2)';
    btn.style.background = '#18181b';
    btn.style.color = '#ffffff';
    btn.style.fontSize = '12px';
    btn.style.cursor = 'pointer';
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      removeSelectionBtn();
      const params = new URLSearchParams({ token: CTX_TOKEN, text: sel.slice(0, 2000) });
      window.location.href = `glance-cmd://selection-asked?${params.toString()}`;
    });
    document.documentElement.appendChild(btn);
    selectionBtn = btn;
  });

  window.__GLANCE_COLLECT_API__ = {
    collectDomAndText,
    showCaptureMask,
  };
})();
