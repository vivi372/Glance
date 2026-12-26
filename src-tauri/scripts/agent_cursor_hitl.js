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

  function clearOverlays() {
    activeHitlTaskId = null;
    if (cursorHost && cursorHost.parentNode) {
      cursorHost.parentNode.removeChild(cursorHost);
    }
    if (popoverHost && popoverHost.parentNode) {
      popoverHost.parentNode.removeChild(popoverHost);
    }
    cursorHost = null;
    popoverHost = null;
  }

  function showCursor(x, y, actionType, targetLabel) {
    if (!cursorHost) {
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
        'inset 0 0 0 1.5px rgba(96, 165, 250, 0.9), inset 0 0 16px rgba(96, 165, 250, 0.35)';

      const pointer = document.createElement('div');
      pointer.id = 'glance-cursor';
      pointer.style.position = 'fixed';
      pointer.style.width = '18px';
      pointer.style.height = '18px';
      pointer.style.borderRadius = '9999px';
      pointer.style.background = 'rgba(59, 130, 246, 0.95)';
      pointer.style.border = '2px solid #ffffff';
      pointer.style.boxShadow = '0 2px 10px rgba(37, 99, 235, 0.6)';
      pointer.style.transform = 'translate(-50%, -50%)';
      pointer.style.transition = 'left 160ms ease, top 160ms ease, transform 120ms ease';
      pointer.style.pointerEvents = 'none';

      const isDark =
        (window.__GLANCE_RESOLVED_THEME__ || ('__GLANCE_THEME__' === 'dark' ? 'dark' : 'light')) ===
        'dark';
      const badge = document.createElement('div');
      badge.id = 'glance-cursor-label';
      badge.style.position = 'fixed';
      badge.style.padding = '2px 8px';
      badge.style.borderRadius = '6px';
      badge.style.background = isDark ? '#1A1A19' : '#FFFFFF';
      badge.style.color = isDark ? '#F4F3EF' : '#141413';
      badge.style.fontSize = '11px';
      badge.style.border = isDark
        ? '1px solid rgba(255,255,255,0.16)'
        : '1px solid rgba(20,20,19,0.12)';
      badge.style.pointerEvents = 'none';
      badge.style.display = 'none';

      shadow.appendChild(glow);
      shadow.appendChild(pointer);
      shadow.appendChild(badge);
      document.documentElement.appendChild(cursorHost);
    }

    const shadow = cursorHost.shadowRoot;
    const pointer = shadow.getElementById('glance-cursor');
    const badge = shadow.getElementById('glance-cursor-label');
    const clampedX = Math.max(8, Math.min(x, window.innerWidth - 8));
    const clampedY = Math.max(8, Math.min(y, window.innerHeight - 8));

    pointer.style.left = `${clampedX}px`;
    pointer.style.top = `${clampedY}px`;
    pointer.style.transform =
      actionType === 'click' ? 'translate(-50%, -50%) scale(0.82)' : 'translate(-50%, -50%) scale(1)';

    if (targetLabel) {
      badge.textContent = String(targetLabel).slice(0, 40);
      badge.style.left = `${Math.min(clampedX + 14, window.innerWidth - 150)}px`;
      badge.style.top = `${Math.min(clampedY + 14, window.innerHeight - 28)}px`;
      badge.style.display = 'block';
    } else {
      badge.style.display = 'none';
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
      if (tool === 'click_element') {
        let target = findTargetElement(action.aiId);
        let coord = { x: action.x || 0, y: action.y || 0 };
        if (target) {
          coord = ensureInViewport(target);
        } else if (action.x != null && action.y != null) {
          target = window.__GLANCE_COLLECT_API__?.deepElementFromPoint
            ? window.__GLANCE_COLLECT_API__.deepElementFromPoint(action.x, action.y)
            : document.elementFromPoint(action.x, action.y);
        }
        if (target) {
          showCursor(coord.x, coord.y, 'click', action.aiId || '');
          target.click();
          result = { ok: true, x: coord.x, y: coord.y };
        } else {
          result = { ok: false, error: '대상 요소를 찾을 수 없습니다.' };
        }
      } else if (tool === 'type_text') {
        const target = findTargetElement(action.aiId);
        if (!target) {
          result = { ok: false, error: '입력 대상을 찾을 수 없습니다.' };
        } else if (isSensitiveDomField(target)) {
          result = { ok: false, error: '민감 입력 필드는 자동 입력이 제한됩니다.' };
        } else {
          const coord = ensureInViewport(target);
          showCursor(coord.x, coord.y, 'type', action.aiId || '');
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
    showHitlPopover,
    clearOverlays,
    executeDomAction,
    evaluateDomDiff,
  };
})();
