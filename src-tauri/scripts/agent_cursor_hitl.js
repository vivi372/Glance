/**
 * Glance Shadow DOM AI 가짜 커서(1.5px 광학 글로우) · 커서 기반 인라인 HITL 승인 · 원자적 DOM 도구 실행기 (Unit 5)
 * - 가짜 커서 및 글로우는 pointer-events: none 으로 유지해 사용자 입력을 가로채지 않습니다.
 * - 인라인 승인 카드(pointer-events: auto) 바깥 웹뷰 클릭·스크롤·Esc 감지 시 즉시 hitl-aborted를 발행하고 일괄 정리합니다.
 */
(() => {
  if (window.__GLANCE_AGENT_CURSOR_INSTALLED__) {
    return;
  }
  window.__GLANCE_AGENT_CURSOR_INSTALLED__ = true;

  const CTX_TOKEN = '__GLANCE_CTX_TOKEN__';

  let cursorHost = null;
  let popoverHost = null;
  let activeHitlTaskId = null;
  let cursorPos = null;
  let cursorAnimId = null;
  let targetGlowTimer = null;

  function clearOverlays() {
    activeHitlTaskId = null;
    if (cursorAnimId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(cursorAnimId);
      cursorAnimId = null;
    }
    if (targetGlowTimer !== null) {
      clearTimeout(targetGlowTimer);
      targetGlowTimer = null;
    }
    cursorPos = null;
    if (cursorHost && cursorHost.parentNode) {
      cursorHost.parentNode.removeChild(cursorHost);
    }
    if (popoverHost && popoverHost.parentNode) {
      popoverHost.parentNode.removeChild(popoverHost);
    }
    cursorHost = null;
    popoverHost = null;
  }

  function ensureCursorHost() {
    if (cursorHost && cursorHost.parentNode) {
      return cursorHost.shadowRoot;
    }
    cursorHost = document.createElement('div');
    cursorHost.style.position = 'fixed';
    cursorHost.style.inset = '0';
    cursorHost.style.pointerEvents = 'none';
    cursorHost.style.zIndex = '2147483645';
    const shadow = cursorHost.attachShadow({ mode: 'open' });

    const glow = document.createElement('div');
    glow.id = 'glance-glow';
    glow.style.position = 'fixed';
    glow.style.inset = '0';
    glow.style.pointerEvents = 'none';
    glow.style.boxShadow =
      'inset 0 0 0 1.5px rgba(56, 189, 248, 0.72), inset 0 0 14px rgba(59, 130, 246, 0.25)';

    const targetGlow = document.createElement('div');
    targetGlow.id = 'glance-target-glow';
    targetGlow.style.position = 'fixed';
    targetGlow.style.pointerEvents = 'none';
    targetGlow.style.borderRadius = '8px';
    targetGlow.style.border = '1.5px solid rgba(56, 189, 248, 0.96)';
    targetGlow.style.boxShadow =
      '0 0 0 1px rgba(59, 130, 246, 0.45), 0 0 14px rgba(56, 189, 248, 0.55)';
    targetGlow.style.display = 'none';

    const ripple = document.createElement('div');
    ripple.id = 'glance-click-ripple';
    ripple.style.position = 'fixed';
    ripple.style.width = '18px';
    ripple.style.height = '18px';
    ripple.style.borderRadius = '9999px';
    ripple.style.border = '2px solid rgba(56, 189, 248, 0.95)';
    ripple.style.transform = 'translate(-50%, -50%) scale(0.4)';
    ripple.style.opacity = '0';
    ripple.style.pointerEvents = 'none';
    ripple.style.transition = 'transform 260ms ease-out, opacity 260ms ease-out';

    // (0, 0) 핫스팟 정렬 SVG 화살표 포인터
    const pointer = document.createElement('div');
    pointer.id = 'glance-cursor';
    pointer.style.position = 'fixed';
    pointer.style.width = '24px';
    pointer.style.height = '24px';
    pointer.style.transform = 'translate(0, 0)';
    pointer.style.pointerEvents = 'none';
    pointer.style.filter = 'drop-shadow(0 2px 6px rgba(37, 99, 235, 0.5))';
    pointer.innerHTML =
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">' +
      '<defs><linearGradient id="glanceArrowGrad" x1="0" y1="0" x2="18" y2="20" gradientUnits="userSpaceOnUse">' +
      '<stop offset="0%" stop-color="#38BDF8"/><stop offset="100%" stop-color="#2563EB"/>' +
      '</linearGradient></defs>' +
      '<path d="M0 0L16.5 11.2L9.6 13.1L13.2 20.6L10.3 22L6.7 14.5L1.4 18.6L0 0Z" ' +
      'fill="url(#glanceArrowGrad)" stroke="#FFFFFF" stroke-width="1.5" stroke-linejoin="round"/>' +
      '</svg>';

    // 피그마 스타일 마이크로 상태 칩 + @plan 단계 배지
    const chip = document.createElement('div');
    chip.id = 'glance-cursor-chip';
    chip.style.position = 'fixed';
    chip.style.display = 'none';
    chip.style.alignItems = 'center';
    chip.style.gap = '6px';
    chip.style.padding = '3px 9px';
    chip.style.borderRadius = '9999px';
    chip.style.background = 'rgba(20, 20, 22, 0.86)';
    chip.style.color = '#F4F4F5';
    chip.style.fontSize = '11px';
    chip.style.fontWeight = '500';
    chip.style.border = '1px solid rgba(255, 255, 255, 0.16)';
    chip.style.boxShadow = '0 4px 14px rgba(0, 0, 0, 0.28)';
    chip.style.whiteSpace = 'nowrap';
    chip.style.pointerEvents = 'none';

    const planPill = document.createElement('span');
    planPill.id = 'glance-cursor-plan';
    planPill.style.display = 'none';
    planPill.style.padding = '1px 5px';
    planPill.style.borderRadius = '9999px';
    planPill.style.background = 'rgba(56, 189, 248, 0.22)';
    planPill.style.color = '#7DD3FC';
    planPill.style.fontSize = '10px';
    planPill.style.fontWeight = '600';

    const labelSpan = document.createElement('span');
    labelSpan.id = 'glance-cursor-label';
    chip.appendChild(planPill);
    chip.appendChild(labelSpan);

    shadow.appendChild(glow);
    shadow.appendChild(targetGlow);
    shadow.appendChild(ripple);
    shadow.appendChild(pointer);
    shadow.appendChild(chip);
    document.documentElement.appendChild(cursorHost);
    return shadow;
  }

  function positionChipNear(shadow, x, y, statusText, planBadge) {
    const chip = shadow.getElementById('glance-cursor-chip');
    const planPill = shadow.getElementById('glance-cursor-plan');
    const labelSpan = shadow.getElementById('glance-cursor-label');
    if (!chip || !labelSpan) return;

    if (planBadge && planPill) {
      planPill.textContent = String(planBadge);
      planPill.style.display = 'inline-block';
    } else if (planPill) {
      planPill.style.display = 'none';
    }

    if (statusText) {
      labelSpan.textContent = String(statusText).slice(0, 42);
      chip.style.display = 'inline-flex';
      const flipLeft = x + 160 > window.innerWidth;
      const flipUp = y + 42 > window.innerHeight;
      const left = flipLeft ? Math.max(8, x - 140) : Math.min(x + 14, window.innerWidth - 150);
      const top = flipUp ? Math.max(8, y - 30) : Math.min(y + 14, window.innerHeight - 28);
      chip.style.left = `${left}px`;
      chip.style.top = `${top}px`;
    } else {
      chip.style.display = 'none';
    }
  }

  function applyCursorCoords(shadow, x, y, statusText, planBadge) {
    const pointer = shadow.getElementById('glance-cursor');
    if (pointer) {
      pointer.style.left = `${x}px`;
      pointer.style.top = `${y}px`;
    }
    positionChipNear(shadow, x, y, statusText, planBadge);
  }

  function updateCursorStatus(statusText, planBadge) {
    const shadow = ensureCursorHost();
    if (!cursorPos) {
      cursorPos = {
        x: Math.round((window.innerWidth || 1280) * 0.5),
        y: 72,
      };
    }
    applyCursorCoords(shadow, cursorPos.x, cursorPos.y, statusText, planBadge);
  }

  function showCursor(x, y, actionType, targetLabel, targetBounds, planBadge) {
    const shadow = ensureCursorHost();
    const targetX = Math.max(4, Math.min(x, (window.innerWidth || 1280) - 4));
    const targetY = Math.max(4, Math.min(y, (window.innerHeight || 800) - 4));

    if (targetBounds && targetBounds.width > 0 && targetBounds.height > 0) {
      const targetGlow = shadow.getElementById('glance-target-glow');
      if (targetGlow) {
        targetGlow.style.left = `${targetBounds.x}px`;
        targetGlow.style.top = `${targetBounds.y}px`;
        targetGlow.style.width = `${targetBounds.width}px`;
        targetGlow.style.height = `${targetBounds.height}px`;
        targetGlow.style.display = 'block';
        if (targetGlowTimer !== null) clearTimeout(targetGlowTimer);
        targetGlowTimer = setTimeout(() => {
          targetGlow.style.display = 'none';
        }, 220);
      }
    }

    if (cursorAnimId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(cursorAnimId);
      cursorAnimId = null;
    }

    const startPos = cursorPos || {
      x: Math.round((window.innerWidth || 1280) * 0.5),
      y: 72,
    };
    const reducedMotion = Boolean(
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    );
    const dist = Math.hypot(targetX - startPos.x, targetY - startPos.y);

    if (reducedMotion || dist < 4 || typeof requestAnimationFrame !== 'function') {
      cursorPos = { x: targetX, y: targetY };
      applyCursorCoords(shadow, targetX, targetY, targetLabel, planBadge);
    } else {
      const duration = Math.max(180, Math.min(360, 180 + dist * 0.25));
      const ctrl1 = {
        x: startPos.x + (targetX - startPos.x) * 0.25,
        y: startPos.y + (targetY - startPos.y) * 0.05,
      };
      const ctrl2 = {
        x: startPos.x + (targetX - startPos.x) * 0.75,
        y: startPos.y + (targetY - startPos.y) * 0.95,
      };
      const startTime = performance.now();
      const stepAnim = (now) => {
        const rawT = Math.min(1, (now - startTime) / duration);
        const t = 1 - Math.pow(1 - rawT, 3);
        const u = 1 - t;
        const bx = Math.round(
          u * u * u * startPos.x +
            3 * u * u * t * ctrl1.x +
            3 * u * t * t * ctrl2.x +
            t * t * t * targetX,
        );
        const by = Math.round(
          u * u * u * startPos.y +
            3 * u * u * t * ctrl1.y +
            3 * u * t * t * ctrl2.y +
            t * t * t * targetY,
        );
        cursorPos = { x: bx, y: by };
        applyCursorCoords(shadow, bx, by, targetLabel, planBadge);
        if (rawT < 1) {
          cursorAnimId = requestAnimationFrame(stepAnim);
        } else {
          cursorAnimId = null;
        }
      };
      cursorAnimId = requestAnimationFrame(stepAnim);
    }

    if (actionType === 'click') {
      const ripple = shadow.getElementById('glance-click-ripple');
      if (ripple) {
        ripple.style.transition = 'none';
        ripple.style.left = `${targetX}px`;
        ripple.style.top = `${targetY}px`;
        ripple.style.transform = 'translate(-50%, -50%) scale(0.35)';
        ripple.style.opacity = '0.95';
        void ripple.offsetWidth;
        ripple.style.transition = 'transform 260ms ease-out, opacity 260ms ease-out';
        ripple.style.transform = 'translate(-50%, -50%) scale(1.65)';
        ripple.style.opacity = '0';
      }
    }
  }

  function showHitlPopover(payload) {
    if (popoverHost && popoverHost.parentNode) {
      popoverHost.parentNode.removeChild(popoverHost);
    }
    activeHitlTaskId = payload.taskId;
    const coord = payload.cursorCoord || { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    showCursor(coord.x, coord.y, 'move', payload.targetLabel);

    popoverHost = document.createElement('div');
    popoverHost.style.position = 'fixed';
    popoverHost.style.inset = '0';
    popoverHost.style.pointerEvents = 'none';
    popoverHost.style.zIndex = '2147483647';
    const shadow = popoverHost.attachShadow({ mode: 'open' });

    const isDarkTheme =
      (window.__GLANCE_RESOLVED_THEME__ || ('__GLANCE_THEME__' === 'dark' ? 'dark' : 'light')) ===
      'dark';
    const card = document.createElement('div');
    card.style.position = 'fixed';
    card.style.pointerEvents = 'auto';
    card.style.width = '300px';
    card.style.left = `${Math.max(12, Math.min(coord.x + 16, window.innerWidth - 316))}px`;
    card.style.top = `${Math.max(12, Math.min(coord.y + 16, window.innerHeight - 220))}px`;
    card.style.background = isDarkTheme ? '#1A1A19' : '#FFFFFF';
    card.style.color = isDarkTheme ? '#F4F3EF' : '#141413';
    card.style.border = isDarkTheme
      ? '1px solid rgba(255,255,255,0.18)'
      : '1px solid rgba(20,20,19,0.12)';
    card.style.borderRadius = '12px';
    card.style.padding = '12px';
    card.style.boxShadow = isDarkTheme
      ? '0 12px 32px rgba(0,0,0,0.45)'
      : '0 12px 32px rgba(20,20,19,0.16)';
    card.style.fontSize = '12px';

    const title = document.createElement('div');
    title.style.fontWeight = '600';
    title.style.marginBottom = '6px';
    const actionLabel =
      payload.toolName === 'type_text'
        ? '입력'
        : payload.toolName === 'select_option'
          ? '선택'
          : '클릭';
    title.textContent = `AI가 이 요소를 ${actionLabel}하려고 합니다`;
    card.appendChild(title);

    const targetInfo = document.createElement('div');
    targetInfo.style.color = '#a1a1aa';
    targetInfo.style.marginBottom = '8px';
    targetInfo.textContent = `${payload.targetTag || 'element'}: ${payload.targetLabel || ''}`;
    card.appendChild(targetInfo);

    if (payload.forcedBySecurity && payload.securityReason) {
      const warn = document.createElement('div');
      warn.style.color = '#fca5a5';
      warn.style.marginBottom = '8px';
      warn.textContent = payload.securityReason;
      card.appendChild(warn);
    }

    let textInput = null;
    if (payload.inputValue !== undefined && payload.inputValue !== null) {
      textInput = document.createElement('input');
      textInput.type = 'text';
      textInput.value = String(payload.inputValue);
      textInput.style.width = '100%';
      textInput.style.boxSizing = 'border-box';
      textInput.style.marginBottom = '8px';
      textInput.style.padding = '6px 8px';
      textInput.style.borderRadius = '6px';
      textInput.style.border = '1px solid rgba(255,255,255,0.2)';
      textInput.style.background = '#27272a';
      textInput.style.color = '#ffffff';
      card.appendChild(textInput);
    }

    const rejectInput = document.createElement('input');
    rejectInput.type = 'text';
    rejectInput.placeholder = '거절 사유 또는 대안 (선택)';
    rejectInput.style.width = '100%';
    rejectInput.style.boxSizing = 'border-box';
    rejectInput.style.marginBottom = '10px';
    rejectInput.style.padding = '6px 8px';
    rejectInput.style.borderRadius = '6px';
    rejectInput.style.border = '1px solid rgba(255,255,255,0.14)';
    rejectInput.style.background = '#27272a';
    rejectInput.style.color = '#ffffff';
    card.appendChild(rejectInput);

    let autoApproveCheckbox = null;
    if (payload.riskTier === 'tier2' && !payload.forcedBySecurity) {
      const toggleRow = document.createElement('label');
      toggleRow.style.display = 'flex';
      toggleRow.style.alignItems = 'center';
      toggleRow.style.gap = '6px';
      toggleRow.style.marginBottom = '10px';
      toggleRow.style.fontSize = '11px';
      toggleRow.style.cursor = 'pointer';
      autoApproveCheckbox = document.createElement('input');
      autoApproveCheckbox.type = 'checkbox';
      autoApproveCheckbox.checked = false;
      const toggleTxt = document.createElement('span');
      toggleTxt.textContent = '이번 작업 동안 단순 조작 자동 승인';
      toggleRow.appendChild(autoApproveCheckbox);
      toggleRow.appendChild(toggleTxt);
      card.appendChild(toggleRow);
    }

    const row = document.createElement('div');
    row.style.display = 'flex';
    row.style.gap = '6px';

    const sendResolve = (decision) => {
      const params = new URLSearchParams({
        token: CTX_TOKEN,
        taskId: payload.taskId,
        actionId: payload.actionId,
        decision,
      });
      if (decision === 'approve' && autoApproveCheckbox && autoApproveCheckbox.checked) {
        params.set('autoApproveReversible', '1');
      }
      if (textInput) params.set('modifiedText', textInput.value);
      if (rejectInput.value.trim()) params.set('rejectReason', rejectInput.value.trim());
      if (popoverHost && popoverHost.parentNode) {
        popoverHost.parentNode.removeChild(popoverHost);
      }
      popoverHost = null;
      activeHitlTaskId = null;
      postBridgeCmd('hitl-resolve', params);
    };

    const approveBtn = document.createElement('button');
    approveBtn.type = 'button';
    approveBtn.textContent = '승인';
    approveBtn.style.flex = '1';
    approveBtn.style.padding = '6px';
    approveBtn.style.borderRadius = '6px';
    approveBtn.style.border = 'none';
    approveBtn.style.background = '#2563eb';
    approveBtn.style.color = '#ffffff';
    approveBtn.style.cursor = 'pointer';
    approveBtn.addEventListener('click', () => sendResolve('approve'));

    const rejectBtn = document.createElement('button');
    rejectBtn.type = 'button';
    rejectBtn.textContent = '거절';
    rejectBtn.style.flex = '1';
    rejectBtn.style.padding = '6px';
    rejectBtn.style.borderRadius = '6px';
    rejectBtn.style.border = '1px solid rgba(255,255,255,0.2)';
    rejectBtn.style.background = '#27272a';
    rejectBtn.style.color = '#ffffff';
    rejectBtn.style.cursor = 'pointer';
    rejectBtn.addEventListener('click', () => sendResolve('reject'));

    const abortBtn = document.createElement('button');
    abortBtn.type = 'button';
    abortBtn.textContent = '긴급 중단';
    abortBtn.style.flex = '1';
    abortBtn.style.padding = '6px';
    abortBtn.style.borderRadius = '6px';
    abortBtn.style.border = 'none';
    abortBtn.style.background = '#dc2626';
    abortBtn.style.color = '#ffffff';
    abortBtn.style.cursor = 'pointer';
    abortBtn.addEventListener('click', () => triggerAbort('abort_button'));

    row.appendChild(approveBtn);
    row.appendChild(rejectBtn);
    row.appendChild(abortBtn);
    card.appendChild(row);
    shadow.appendChild(card);
    document.documentElement.appendChild(popoverHost);
  }

  function postBridgeCmd(cmd, params) {
    const cmdUrl = `https://glance-cmd.invalid/${cmd}?${params.toString()}`;
    if (
      window.chrome &&
      window.chrome.webview &&
      typeof window.chrome.webview.postMessage === 'function'
    ) {
      window.chrome.webview.postMessage(
        JSON.stringify({ type: 'glance-bridge-cmd', token: CTX_TOKEN, url: cmdUrl }),
      );
      return;
    }
    const img = new Image();
    img.src = cmdUrl;
  }

  function triggerAbort(trigger) {
    if (!activeHitlTaskId) return;
    const tid = activeHitlTaskId;
    clearOverlays();
    const params = new URLSearchParams({
      token: CTX_TOKEN,
      taskId: tid,
      trigger,
    });
    postBridgeCmd('hitl-aborted', params);
  }

  function isInsidePopover(event) {
    return popoverHost && event.composedPath().includes(popoverHost);
  }

  window.addEventListener(
    'mousedown',
    (e) => {
      if (!e.isTrusted || !activeHitlTaskId) return;
      if (!isInsidePopover(e)) {
        triggerAbort('webview_input');
      }
    },
    true,
  );

  window.addEventListener(
    'wheel',
    (e) => {
      if (!e.isTrusted || !activeHitlTaskId) return;
      if (!isInsidePopover(e)) {
        triggerAbort('webview_input');
      }
    },
    { capture: true, passive: true },
  );

  window.addEventListener(
    'keydown',
    (e) => {
      if (!e.isTrusted || !activeHitlTaskId) return;
      if (e.key === 'Escape') {
        triggerAbort('esc');
      }
    },
    true,
  );

  function findTargetElement(aiId) {
    if (!aiId) return null;
    if (window.__GLANCE_COLLECT_API__?.resolveAiElement) {
      const resolved = window.__GLANCE_COLLECT_API__.resolveAiElement(aiId);
      if (resolved && resolved.el) return resolved.el;
    }
    const escaped = String(aiId).replace(/"/g, '\\"');
    return document.querySelector(`[data-ai-id="${escaped}"]`);
  }

  function getTopOffset(el) {
    if (window.__GLANCE_COLLECT_API__?.computeTopViewportOffset) {
      return window.__GLANCE_COLLECT_API__.computeTopViewportOffset(el);
    }
    return { offX: 0, offY: 0 };
  }

  function ensureInViewport(el) {
    const doc = el.ownerDocument || document;
    const win = doc.defaultView || window;
    const rect = el.getBoundingClientRect();
    const offBefore = getTopOffset(el);
    const topLeft = offBefore.offX + rect.left;
    const topTop = offBefore.offY + rect.top;
    const topRight = offBefore.offX + rect.right;
    const topBottom = offBefore.offY + rect.bottom;
    if (
      rect.top < 0 ||
      rect.left < 0 ||
      rect.bottom > win.innerHeight ||
      rect.right > win.innerWidth ||
      topTop < 0 ||
      topLeft < 0 ||
      topBottom > window.innerHeight ||
      topRight > window.innerWidth
    ) {
      el.scrollIntoView?.({ block: 'center', inline: 'center' });
      if (win.frameElement) {
        win.frameElement.scrollIntoView?.({ block: 'center', inline: 'center' });
      }
    }
    const r = el.getBoundingClientRect();
    const offAfter = getTopOffset(el);
    return {
      x: Math.round(offAfter.offX + r.left + r.width / 2),
      y: Math.round(offAfter.offY + r.top + r.height / 2),
    };
  }

  function isRichTextTarget(el) {
    const tag = el.tagName.toLowerCase();
    if (tag === 'input' || tag === 'textarea') return false;
    const role = (el.getAttribute('role') || '').toLowerCase();
    const ceAttr = el.hasAttribute('contenteditable')
      ? (el.getAttribute('contenteditable') || '').toLowerCase()
      : null;
    const ceEnabled = ceAttr !== null && ceAttr !== 'false';
    return Boolean(el.isContentEditable || ceEnabled || role === 'textbox');
  }

  function insertTextViaRange(doc, win, target, text) {
    const sel = win.getSelection?.();
    if (!sel) return;
    target.dispatchEvent(
      new InputEvent('beforeinput', {
        inputType: 'insertText',
        data: text,
        bubbles: true,
        cancelable: true,
      }),
    );
    const range = sel.rangeCount > 0 ? sel.getRangeAt(0) : doc.createRange();
    if (sel.rangeCount === 0) {
      range.selectNodeContents(target);
      range.collapse(false);
    }
    range.deleteContents();
    const textNode = doc.createTextNode(text);
    range.insertNode(textNode);
    range.setStartAfter(textNode);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  function insertLineBreakViaRange(doc, win, target) {
    const sel = win.getSelection?.();
    if (!sel) return;
    const range = sel.rangeCount > 0 ? sel.getRangeAt(0) : doc.createRange();
    if (sel.rangeCount === 0) {
      range.selectNodeContents(target);
      range.collapse(false);
    }
    range.deleteContents();
    const br = doc.createElement('br');
    range.insertNode(br);
    range.setStartAfter(br);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  function insertIntoRichEditor(target, rawText, replace) {
    const doc = target.ownerDocument || document;
    const win = doc.defaultView || window;
    const sel = win.getSelection?.();
    target.focus();
    if (sel) {
      const range = doc.createRange();
      range.selectNodeContents(target);
      if (!replace) {
        range.collapse(false);
      }
      sel.removeAllRanges();
      sel.addRange(range);
    }
    if (replace) {
      const deleted = typeof doc.execCommand === 'function' && doc.execCommand('delete', false, null);
      if (!deleted && sel && sel.rangeCount > 0) {
        sel.getRangeAt(0).deleteContents();
      }
    }
    const lines = String(rawText || '').split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      if (i > 0) {
        const brOk =
          typeof doc.execCommand === 'function' &&
          (doc.execCommand('insertLineBreak', false, null) ||
            doc.execCommand('insertParagraph', false, null));
        if (!brOk) {
          insertLineBreakViaRange(doc, win, target);
        }
      }
      const line = lines[i];
      if (line.length > 0) {
        const beforeText = target.textContent || '';
        const cmdOk = typeof doc.execCommand === 'function' && doc.execCommand('insertText', false, line);
        const afterText = target.textContent || '';
        if (!cmdOk || afterText === beforeText) {
          insertTextViaRange(doc, win, target, line);
        }
      }
    }
    target.dispatchEvent(new Event('input', { bubbles: true }));
    target.dispatchEvent(new Event('change', { bubbles: true }));
    return (target.innerText || target.textContent || '').length;
  }

  function isSensitiveDomField(el) {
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

  async function executeDomAction(requestId, action) {
    const activeBefore = document.activeElement;
    window.__GLANCE_LAST_DIFF_BASELINE__ = {
      url: window.location.href || '',
      bodyText: (document.body?.innerText || '').slice(0, 12000),
      activeId: activeBefore
        ? activeBefore.getAttribute('data-ai-id') ||
          activeBefore.id ||
          activeBefore.tagName.toLowerCase()
        : '',
    };
    let result = { ok: false, error: '요청된 동작을 수행할 수 없습니다.' };
    try {
      const tool = action.toolName;
      const isRelatedNode = (a, b) => {
        if (!a || !b) return false;
        if (a === b || a.contains?.(b) || b.contains?.(a)) return true;
        let cur = b;
        for (let i = 0; i < 8 && cur; i += 1) {
          const root = cur.getRootNode?.();
          if (root && root.host) {
            if (root.host === a || a.contains?.(root.host)) return true;
            cur = root.host;
          } else {
            break;
          }
        }
        return false;
      };
      const checkOccludedOrDisabled = (el, coord) => {
        const disabled =
          Boolean(el.disabled) || el.getAttribute?.('aria-disabled') === 'true';
        const r = el.getBoundingClientRect();
        if (disabled || r.width <= 0 || r.height <= 0) {
          return {
            ok: false,
            failureKind: 'occluded_or_disabled',
            blockerTag: el.tagName?.toLowerCase(),
            blockerText: 'disabled',
            error: '대상 요소가 비활성화(disabled) 상태입니다.',
          };
        }
        const hitEl = window.__GLANCE_COLLECT_API__?.deepElementFromPoint
          ? window.__GLANCE_COLLECT_API__.deepElementFromPoint(coord.x, coord.y)
          : document.elementFromPoint?.(coord.x, coord.y);
        if (hitEl && !isRelatedNode(el, hitEl)) {
          return {
            ok: false,
            failureKind: 'occluded_or_disabled',
            blockerTag: hitEl.tagName?.toLowerCase(),
            blockerText: (hitEl.innerText || '').trim().slice(0, 60),
            error: '대상 요소가 다른 요소에 가려져 있습니다.',
          };
        }
        return null;
      };

      if (tool === 'click_element') {
        let target = findTargetElement(action.aiId);
        let coord = { x: action.x || 0, y: action.y || 0 };
        if (action.aiId && !target) {
          result = {
            ok: false,
            failureKind: 'element_not_found',
            error: '대상 요소를 찾을 수 없습니다.',
          };
        } else {
          if (target) {
            coord = ensureInViewport(target);
            const occ = checkOccludedOrDisabled(target, coord);
            if (occ) {
              result = occ;
            }
          } else if (action.x != null && action.y != null) {
            target = window.__GLANCE_COLLECT_API__?.deepElementFromPoint
              ? window.__GLANCE_COLLECT_API__.deepElementFromPoint(action.x, action.y)
              : document.elementFromPoint(action.x, action.y);
          }
          if (!result.failureKind) {
            if (target) {
              let mutCount = 0;
              const obs =
                typeof MutationObserver === 'function' && document.body
                  ? new MutationObserver(() => {
                      mutCount += 1;
                    })
                  : null;
              obs?.observe(document.body, {
                childList: true,
                subtree: true,
                attributes: true,
                characterData: true,
              });
              const snapActive = document.activeElement;
              const snapChecked = Boolean(target.checked);
              const snapExpanded = target.getAttribute?.('aria-expanded');
              const snapHref = window.location.href;
              const snapScrollY = Math.round(window.scrollY || 0);

              const r = target.getBoundingClientRect();
              const off = getTopOffset(target);
              showCursor(coord.x, coord.y, 'click', '클릭 중…', {
                x: Math.round(off.offX + r.left),
                y: Math.round(off.offY + r.top),
                width: Math.round(r.width),
                height: Math.round(r.height),
              });
              target.click();
              await new Promise((res) => setTimeout(res, 350));
              obs?.disconnect();

              const changed =
                mutCount > 0 ||
                document.activeElement !== snapActive ||
                Boolean(target.checked) !== snapChecked ||
                target.getAttribute?.('aria-expanded') !== snapExpanded ||
                window.location.href !== snapHref ||
                Math.round(window.scrollY || 0) !== snapScrollY;

              if (!changed && action.aiId) {
                result = {
                  ok: false,
                  failureKind: 'no_dom_effect',
                  x: coord.x,
                  y: coord.y,
                  error: '클릭 후 350ms 동안 화면 변화가 없습니다.',
                };
              } else {
                result = { ok: true, x: coord.x, y: coord.y };
              }
            } else {
              result = {
                ok: false,
                failureKind: 'element_not_found',
                error: '대상 요소를 찾을 수 없습니다.',
              };
            }
          }
        }
      } else if (tool === 'type_text') {
        const target = findTargetElement(action.aiId);
        if (!target) {
          result = {
            ok: false,
            failureKind: 'element_not_found',
            error: '입력 대상을 찾을 수 없습니다.',
          };
        } else if (isSensitiveDomField(target)) {
          result = { ok: false, error: '민감 입력 필드는 자동 입력이 제한됩니다.' };
        } else {
          const coord = ensureInViewport(target);
          const occ = checkOccludedOrDisabled(target, coord);
          if (occ) {
            result = occ;
          } else {
            const r = target.getBoundingClientRect();
            const off = getTopOffset(target);
            showCursor(coord.x, coord.y, 'type', '입력 중…', {
              x: Math.round(off.offX + r.left),
              y: Math.round(off.offY + r.top),
              width: Math.round(r.width),
              height: Math.round(r.height),
            });
            if (isRichTextTarget(target)) {
              const replace = action.replace === true;
              const inputLength = insertIntoRichEditor(target, action.text, replace);
              result = { ok: true, inputLength, x: coord.x, y: coord.y };
            } else {
              target.focus();
              const replace = action.replace !== false;
              const nextVal = replace
                ? String(action.text || '')
                : `${target.value || ''}${String(action.text || '')}`;
              target.value = nextVal;
              target.dispatchEvent(new Event('input', { bubbles: true }));
              target.dispatchEvent(new Event('change', { bubbles: true }));
              result = { ok: true, inputLength: nextVal.length, x: coord.x, y: coord.y };
            }
          }
        }
      } else if (tool === 'press_key') {
        const target = findTargetElement(action.aiId) || document.activeElement || document.body;
        const key = String(action.key || 'Enter');
        target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
        target.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }));
        result = { ok: true };
      } else if (tool === 'select_option') {
        const target = findTargetElement(action.aiId);
        if (!target || target.tagName.toLowerCase() !== 'select') {
          result = { ok: false, error: '선택 목록 요소를 찾을 수 없습니다.' };
        } else {
          const coord = ensureInViewport(target);
          showCursor(coord.x, coord.y, 'click', action.aiId || '');
          const desired = String(action.value || '');
          const opt = Array.from(target.options).find(
            (o) => o.value === desired || (o.textContent || '').trim() === desired,
          );
          if (!opt) {
            result = { ok: false, error: '일치하는 선택 항목이 없습니다.' };
          } else {
            target.value = opt.value;
            target.dispatchEvent(new Event('change', { bubbles: true }));
            result = { ok: true, x: coord.x, y: coord.y };
          }
        }
      } else if (tool === 'scroll') {
        const docHeightBefore = Math.round(
          Math.max(
            document.documentElement?.scrollHeight || 0,
            document.body?.scrollHeight || 0,
          ),
        );
        const scrollYBefore = Math.round(window.scrollY || 0);
        const findLargestScrollContainer = () => {
          let best = null;
          let bestArea = 0;
          const all = document.querySelectorAll('*');
          const limit = Math.min(all.length, 400);
          for (let i = 0; i < limit; i += 1) {
            const el = all[i];
            if (el === document.documentElement || el === document.body) continue;
            if (el.scrollHeight <= el.clientHeight + 2) continue;
            const st = window.getComputedStyle(el);
            if (!['auto', 'scroll', 'overlay'].includes(st.overflowY)) continue;
            const r = el.getBoundingClientRect();
            const area = r.width * r.height;
            if (r.width > 0 && r.height > 0 && area > bestArea) {
              best = el;
              bestArea = area;
            }
          }
          return best;
        };

        const edge = action.edge ? String(action.edge).toLowerCase() : '';
        const dir = action.direction ? String(action.direction).toLowerCase() : '';
        const amt = Number(action.amount ?? 480);
        let dx = Number(action.deltaX ?? 0);
        let dy = Number(action.deltaY ?? (dir === 'up' ? -amt : dir === 'down' ? amt : dir === 'left' || dir === 'right' ? 0 : 480));
        if (dir === 'left' && action.deltaX == null) dx = -amt;
        if (dir === 'right' && action.deltaX == null) dx = amt;

        const targetEl = action.aiId ? findTargetElement(action.aiId) : null;
        if (targetEl) {
          targetEl.scrollIntoView?.({ behavior: 'instant', block: 'center', inline: 'center' });
        } else if (edge === 'top') {
          window.scrollTo({ left: 0, top: 0, behavior: 'instant' });
          if (scrollYBefore === 0 && docHeightBefore <= window.innerHeight) {
            const container = findLargestScrollContainer();
            if (container) container.scrollTop = 0;
          }
        } else if (edge === 'bottom') {
          window.scrollTo({ left: 0, top: docHeightBefore, behavior: 'instant' });
          const afterWinY = Math.round(window.scrollY || 0);
          if (afterWinY === scrollYBefore) {
            const container = findLargestScrollContainer();
            if (container) container.scrollTop = container.scrollHeight;
          }
        } else {
          window.scrollBy({ left: dx, top: dy, behavior: 'instant' });
          const afterWinY = Math.round(window.scrollY || 0);
          if (afterWinY === scrollYBefore && dy !== 0) {
            const container = findLargestScrollContainer();
            if (container) {
              container.scrollBy?.({ left: dx, top: dy, behavior: 'instant' });
              if (typeof container.scrollBy !== 'function') {
                container.scrollTop += dy;
              }
            }
          }
        }

        await new Promise((r) => setTimeout(r, 350));
        const docHeightAfter = Math.round(
          Math.max(
            document.documentElement?.scrollHeight || 0,
            document.body?.scrollHeight || 0,
          ),
        );
        const scrollY = Math.round(window.scrollY || 0);
        const atTop = scrollY <= 1;
        const atBottom = scrollY + Math.round(window.innerHeight || 0) >= docHeightAfter - 2;
        const newContentLoaded = docHeightAfter > docHeightBefore + 20;
        result = {
          ok: true,
          scrollMetrics: {
            scrollY,
            atTop,
            atBottom,
            docHeightBefore,
            docHeightAfter,
            newContentLoaded,
          },
        };
      } else if (tool === 'wait_for') {
        const timeoutMs = Math.min(Number(action.timeoutMs || 5000), 20000);
        const start = Date.now();
        const text = action.text ? String(action.text) : '';
        const aiId = action.aiId ? String(action.aiId) : '';
        const wantDisappear = Boolean(action.disappear);
        let matched = false;
        while (Date.now() - start <= timeoutMs) {
          const hasText = text ? (document.body?.innerText || '').includes(text) : false;
          const hasEl = aiId ? Boolean(findTargetElement(aiId)) : false;
          const present = Boolean((text && hasText) || (aiId && hasEl));
          if (wantDisappear ? !present : present) {
            matched = true;
            break;
          }
          await new Promise((r) => setTimeout(r, 150));
        }
        result = matched
          ? { ok: true }
          : { ok: false, error: '지정한 화면 상태가 시간 내에 충족되지 않았습니다.' };
      }
    } catch (_) {
      result = { ok: false, error: '화면 동작 실행 중 오류가 발생했습니다.' };
    }

    const params = new URLSearchParams({
      token: CTX_TOKEN,
      requestId: String(requestId || ''),
      payload: JSON.stringify(result),
    });
    postBridgeCmd('dom-action-result', params);
  }

  function evaluateDomDiff(requestId, prevJson) {
    let prev = window.__GLANCE_LAST_DIFF_BASELINE__ || { url: '', bodyText: '', activeId: '' };
    try {
      const parsed = JSON.parse(prevJson || '{}');
      if (parsed.url) prev.url = parsed.url;
      if (parsed.activeId) prev.activeId = parsed.activeId;
      if (parsed.bodyText && !prev.bodyText) prev.bodyText = parsed.bodyText;
    } catch (_) {}
    const currentUrl = window.location.href || '';
    const urlChanged = Boolean(prev.url && prev.url !== currentUrl);
    const active = document.activeElement;
    const activeId = active
      ? active.getAttribute('data-ai-id') || active.id || active.tagName.toLowerCase()
      : '';
    const focusChanged = Boolean(activeId && prev.activeId && activeId !== prev.activeId);
    const newAlerts = Array.from(
      document.querySelectorAll('[role="alert"],[role="dialog"],[aria-modal="true"],.alert,.error'),
    )
      .map((el) => (el.innerText || '').trim().slice(0, 120))
      .filter((t) => t.length > 0 && !(prev.bodyText || '').includes(t))
      .slice(0, 5);

    const parts = [];
    if (urlChanged) parts.push(`URL 변경(${currentUrl})`);
    if (newAlerts.length > 0) parts.push(`알림/모달 출현(${newAlerts.join('; ')})`);
    if (focusChanged) parts.push(`포커스 이동(${activeId})`);
    const summary = parts.length > 0 ? parts.join(', ') : '화면 변화 없음';

    const params = new URLSearchParams({
      token: CTX_TOKEN,
      requestId: String(requestId || ''),
      payload: JSON.stringify({ urlChanged, newAlerts, focusChanged, summary }),
    });
    postBridgeCmd('dom-diff-result', params);
  }

  window.__GLANCE_AGENT_API__ = {
    showCursor,
    updateCursorStatus,
    showHitlPopover,
    clearOverlays,
    executeDomAction,
    evaluateDomDiff,
  };
})();
