/**
 * Glance 커스텀 우클릭 메뉴 Shadow DOM 주입 스크립트 (Theme SSOT & Trusted Types CSP 준수)
 * - `innerHTML` 미사용 (순수 `createElement` / `createElementNS` / `textContent`)
 * - `resolvedTheme` (`"light" | "dark"`) 단일 진실원 추종 (`window.__GLANCE_SET_THEME__`)
 * - `Esc` 선소비 (`window.__GLANCE_CONSUME_MENU_ESCAPE__`) 및 교차 닫기 (`window.__GLANCE_DISMISS_EPHEMERAL__`)
 */
(() => {
  if (window.__GLANCE_CONTEXT_MENU_INSTALLED__) {
    return;
  }
  window.__GLANCE_CONTEXT_MENU_INSTALLED__ = true;

  const CTX_TOKEN = '__GLANCE_CTX_TOKEN__';
  const FRAME_ID = Math.random().toString(36).slice(2);
  window.__GLANCE_RESOLVED_THEME__ = '__GLANCE_THEME__' === 'dark' ? 'dark' : 'light';
  window.__GLANCE_THEME_LISTENERS__ = window.__GLANCE_THEME_LISTENERS__ || [];

  window.__GLANCE_SET_THEME__ = (nextTheme) => {
    const safe = String(nextTheme).toLowerCase() === 'dark' ? 'dark' : 'light';
    window.__GLANCE_RESOLVED_THEME__ = safe;
    if (hostEl) {
      hostEl.setAttribute('data-glance-theme', safe);
    }
    for (const cb of window.__GLANCE_THEME_LISTENERS__) {
      try {
        cb(safe);
      } catch {
        // 개별 리스너 예외가 테마 전파를 중단시키지 않도록 무시
      }
    }
  };

  const ICONS = {
    arrowLeft: [
      ['path', { d: 'm12 19-7-7 7-7' }],
      ['path', { d: 'M19 12H5' }],
    ],
    arrowRight: [
      ['path', { d: 'M5 12h14' }],
      ['path', { d: 'm12 5 7 7-7 7' }],
    ],
    rotateCw: [
      ['path', { d: 'M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8' }],
      ['path', { d: 'M21 3v5h-5' }],
    ],
    copy: [
      ['rect', { width: '14', height: '14', x: '8', y: '8', rx: '2', ry: '2' }],
      ['path', { d: 'M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2' }],
    ],
    plus: [
      ['path', { d: 'M5 12h14' }],
      ['path', { d: 'M12 5v14' }],
    ],
    maximize: [
      ['polyline', { points: '15 3 21 3 21 9' }],
      ['polyline', { points: '9 21 3 21 3 15' }],
      ['line', { x1: '21', x2: '14', y1: '3', y2: '10' }],
      ['line', { x1: '3', x2: '10', y1: '21', y2: '14' }],
    ],
    columns: [
      ['rect', { width: '18', height: '18', x: '3', y: '3', rx: '2' }],
      ['path', { d: 'M12 3v18' }],
    ],
    languages: [
      ['path', { d: 'm5 8 6 6' }],
      ['path', { d: 'm4 14 6-6 2-3' }],
      ['path', { d: 'M2 5h12' }],
      ['path', { d: 'M7 2h1' }],
      ['path', { d: 'm22 22-5-10-5 10' }],
      ['path', { d: 'M14 18h6' }],
    ],
    bookOpen: [
      ['path', { d: 'M12 7v14' }],
      ['path', { d: 'M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z' }],
    ],
    messageSquare: [
      ['path', { d: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' }],
    ],
    crop: [
      ['path', { d: 'M6 2v14a2 2 0 0 0 2 2h14' }],
      ['path', { d: 'M18 22V8a2 2 0 0 0-2-2H2' }],
    ],
    image: [
      ['rect', { width: '18', height: '18', x: '3', y: '3', rx: '2', ry: '2' }],
      ['circle', { cx: '9', cy: '9', r: '2' }],
      ['path', { d: 'm21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21' }],
    ],
    save: [
      ['path', { d: 'M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z' }],
      ['path', { d: 'M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7' }],
      ['path', { d: 'M7 3v4a1 1 0 0 0 1 1h7' }],
    ],
    printer: [
      ['path', { d: 'M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2' }],
      ['path', { d: 'M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6' }],
      ['rect', { x: '6', y: '14', width: '12', height: '8', rx: '1' }],
    ],
    externalLink: [
      ['path', { d: 'M15 3h6v6' }],
      ['path', { d: 'M10 14 21 3' }],
      ['path', { d: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6' }],
    ],
    x: [
      ['path', { d: 'M18 6 6 18' }],
      ['path', { d: 'm6 6 12 12' }],
    ],
    settings: [
      ['path', { d: 'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z' }],
      ['circle', { cx: '12', cy: '12', r: '3' }],
    ],
  };

  function createIconSvg(name) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.5');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    const nodes = ICONS[name] || [];
    for (const [tag, attrs] of nodes) {
      const el = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) {
        el.setAttribute(k, v);
      }
      svg.appendChild(el);
    }
    return svg;
  }

  const MENU_SECTIONS = [
    [
      { action: 'new_tab', label: '새 탭에서 열기', icon: 'plus' },
      { action: 'preview', label: '미니 프리뷰로 열기', icon: 'maximize', requiresLink: true },
      { action: 'copy_link', label: '링크 복사', icon: 'copy', requiresLink: true },
      // 화면 분할(2-Pane) 임시 비활성화 (추후 재개 시 복원)
    ],
    [
      { action: 'ask_ai', label: 'AI에게 묻기', icon: 'messageSquare', requiresSelection: true },
      { action: 'region_capture', label: '영역 캡처', icon: 'crop', shortcut: 'Alt+X' },
      { action: 'translate', label: '페이지 번역', icon: 'languages', isTranslateItem: true },
    ],
    [
      { action: 'save_image', label: '이미지 저장', icon: 'image', requiresImage: true },
      { action: 'save_page', label: '페이지 저장', icon: 'save', shortcut: 'Ctrl+S' },
      { action: 'print', label: '인쇄', icon: 'printer', shortcut: 'Ctrl+P' },
      { action: 'open_external', label: '외부 브라우저로 열기', icon: 'externalLink' },
      { action: 'close_tab', label: '탭 닫기', icon: 'x' },
      { action: 'open_settings', label: '설정', icon: 'settings' },
    ],
  ];

  const MENU_STYLE = `
    :host, :host([data-glance-theme="light"]) {
      --bg-surface: #FFFFFF;
      --bg-subtle: #F4F3EF;
      --text-primary: #141413;
      --text-muted: #6B6A65;
      --ring-subtle: rgba(20, 20, 19, 0.10);
      --shadow-menu: 0 18px 38px rgba(20, 20, 19, 0.14), 0 4px 12px rgba(20, 20, 19, 0.08);
    }
    :host([data-glance-theme="dark"]) {
      --bg-surface: #1A1A19;
      --bg-subtle: #252524;
      --text-primary: #F4F3EF;
      --text-muted: #9E9D98;
      --ring-subtle: rgba(255, 255, 255, 0.12);
      --shadow-menu: 0 18px 40px rgba(0, 0, 0, 0.55), 0 4px 14px rgba(0, 0, 0, 0.35);
    }
    @keyframes glanceMenuPop {
      from { opacity: 0; transform: scale(0.93); }
      to { opacity: 1; transform: scale(1); }
    }
    .panel {
      position: fixed;
      width: 228px;
      padding: 6px;
      border-radius: 12px;
      background: var(--bg-surface);
      color: var(--text-primary);
      border: 1px solid var(--ring-subtle);
      box-shadow: var(--shadow-menu);
      font-family: 'Pretendard Variable', 'Pretendard', system-ui, -apple-system, sans-serif;
      font-size: 12px;
      line-height: 1.4;
      box-sizing: border-box;
      user-select: none;
      transform-origin: top left;
      animation: glanceMenuPop 140ms cubic-bezier(0.34, 1.4, 0.64, 1) forwards;
    }
    .quick-row {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 2px;
      padding-bottom: 4px;
    }
    .quick-btn {
      height: 28px;
      border: none;
      border-radius: 8px;
      background: transparent;
      color: var(--text-muted);
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }
    .quick-btn:hover {
      background: var(--bg-subtle);
      color: var(--text-primary);
    }
    .section {
      border-top: 1px solid var(--ring-subtle);
      margin-top: 4px;
      padding-top: 4px;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .sliding-highlight {
      position: absolute;
      left: 6px;
      right: 6px;
      top: 0;
      height: 28px;
      border-radius: 8px;
      background: var(--bg-subtle);
      pointer-events: none;
      opacity: 0;
      z-index: 0;
      transition: transform 140ms cubic-bezier(0.22, 1, 0.36, 1), height 140ms cubic-bezier(0.22, 1, 0.36, 1), opacity 100ms ease;
    }
    .item-btn {
      position: relative;
      z-index: 1;
      width: 100%;
      height: 28px;
      padding: 0 10px;
      border: none;
      border-radius: 8px;
      background: transparent;
      color: var(--text-primary);
      font-family: inherit;
      font-size: 12px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      cursor: pointer;
      box-sizing: border-box;
      text-align: left;
    }
    .item-left {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }
    .item-icon {
      color: var(--text-muted);
      display: inline-flex;
      align-items: center;
      flex-shrink: 0;
    }
    .shortcut {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 10px;
      color: var(--text-muted);
      flex-shrink: 0;
    }
  `;

  let hostEl = null;

  function removeMenu() {
    if (hostEl && hostEl.parentNode) {
      hostEl.parentNode.removeChild(hostEl);
    }
    hostEl = null;
  }

  window.__GLANCE_DISMISS_EPHEMERAL__ = removeMenu;

  window.__GLANCE_CONSUME_MENU_ESCAPE__ = () => {
    if (!hostEl) return false;
    removeMenu();
    return true;
  };
  window.__GLANCE_IS_OWN_POPUP_EVENT__ = (e) => {
    if (!hostEl) return false;
    return typeof e.composedPath === 'function' && e.composedPath().includes(hostEl);
  };

  function dispatchAction(action, linkUrl, imageUrl, selectedText, originX, originY) {
    removeMenu();
    if (action === 'region_capture') {
      if (
        window.chrome &&
        window.chrome.webview &&
        typeof window.chrome.webview.postMessage === 'function'
      ) {
        window.chrome.webview.postMessage(
          JSON.stringify({ type: 'glance-start-region-capture', token: CTX_TOKEN }),
        );
        return;
      }
      if (window.__GLANCE_COLLECT_API__ && window.__GLANCE_COLLECT_API__.startRegionCapture) {
        window.__GLANCE_COLLECT_API__.startRegionCapture();
      }
      return;
    }
    if (action === 'copy_link' && linkUrl && navigator.clipboard) {
      navigator.clipboard.writeText(linkUrl).catch(() => {});
      return;
    }

    const params = new URLSearchParams({ token: CTX_TOKEN, action });
    if (action === 'new_tab') {
      // 링크 위면 해당 링크로 새 탭, 빈 공간이면 최상위 탭 URL 기준(서브 iframe URL 단독 열기 차단)
      let targetUrl = linkUrl;
      if (!targetUrl) {
        if (window === window.top) {
          targetUrl = window.location.href;
        } else {
          try {
            targetUrl = window.top.location.href;
          } catch {
            targetUrl = undefined;
          }
        }
      }
      if (targetUrl) {
        params.set('linkUrl', targetUrl);
      }
    } else if (linkUrl) {
      params.set('linkUrl', linkUrl);
    }
    if (imageUrl) params.set('imageUrl', imageUrl);
    if (typeof originX === 'number' && Number.isFinite(originX)) {
      params.set('originX', String(Math.round(originX)));
    }
    if (typeof originY === 'number' && Number.isFinite(originY)) {
      params.set('originY', String(Math.round(originY)));
    }
    if (action === 'ask_ai' && selectedText) {
      params.set('selectedText', selectedText.slice(0, 500));
    }
    sendGlanceCmd('context-menu', params);
  }

  function sendGlanceCmd(host, params) {
    const cmdUrl =
      host === 'theme-color'
        ? `https://glance-theme.invalid/?${params.toString()}`
        : `https://glance-cmd.invalid/${host}?${params.toString()}`;
    if (window === window.top) {
      if (window.chrome && window.chrome.webview && typeof window.chrome.webview.postMessage === 'function') {
        window.chrome.webview.postMessage(
          JSON.stringify({ type: 'glance-bridge-cmd', token: CTX_TOKEN, url: cmdUrl }),
        );
        return;
      }
      const img = new Image();
      img.src = cmdUrl;
    } else {
      try { window.top.postMessage({ __glanceCmdUrl: cmdUrl }, '*'); } catch {}
    }
  }

  function broadcastDismissMenus(sourceId) {
    try {
      window.top.postMessage({ __glanceDismissMenus: true, sourceId }, '*');
    } catch {}
  }

  window.addEventListener('message', (ev) => {
    const data = ev && ev.data;
    if (!data || data.__glanceDismissMenus !== true) return;
    if (data.sourceId !== FRAME_ID) {
      removeMenu();
    }
    if (window === window.top) {
      try {
        const frames = document.querySelectorAll('iframe');
        for (const frame of frames) {
          try {
            if (frame.contentWindow && frame.contentWindow !== ev.source) {
              frame.contentWindow.postMessage(
                { __glanceDismissMenus: true, sourceId: data.sourceId },
                '*',
              );
            }
          } catch {}
        }
      } catch {}
    }
  });

  function runQuickAction(kind, linkUrl) {
    removeMenu();
    if (kind === 'back') {
      dispatchAction('history_back');
    } else if (kind === 'forward') {
      dispatchAction('history_forward');
    } else if (kind === 'reload') {
      dispatchAction('reload');
    } else if (kind === 'copy_link' && navigator.clipboard) {
      navigator.clipboard.writeText(linkUrl || window.location.href).catch(() => {});
    }
  }

  window.addEventListener(
    'contextmenu',
    (event) => {
      if (!event.isTrusted) {
        return;
      }
      event.preventDefault();
      removeMenu();
      broadcastDismissMenus(FRAME_ID);

      const target = event.target instanceof Element ? event.target : null;
      const anchor = target ? target.closest('a[href]') : null;
      const img = target ? target.closest('img[src]') : null;
      const linkUrl = anchor ? anchor.href : undefined;
      const imageUrl = img ? img.src : undefined;
      const selectedText = (window.getSelection()?.toString() || '').trim();

      hostEl = document.createElement('div');
      hostEl.setAttribute('data-glance-theme', window.__GLANCE_RESOLVED_THEME__ || 'light');
      hostEl.style.position = 'fixed';
      hostEl.style.left = '0';
      hostEl.style.top = '0';
      hostEl.style.zIndex = '2147483647';

      const shadow = hostEl.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = MENU_STYLE;
      shadow.appendChild(style);

      const panel = document.createElement('div');
      panel.setAttribute('role', 'menu');
      panel.className = 'panel';
      panel.style.left = `${Math.max(8, Math.min(event.clientX, window.innerWidth - 236))}px`;
      panel.style.top = `${Math.max(8, Math.min(event.clientY, window.innerHeight - 420))}px`;
      const menuOriginX = event.clientX;
      const menuOriginY = event.clientY;

      const slidingHighlight = document.createElement('div');
      slidingHighlight.className = 'sliding-highlight';
      panel.appendChild(slidingHighlight);
      panel.addEventListener('mouseleave', () => {
        slidingHighlight.style.opacity = '0';
      });

      const quickRow = document.createElement('div');
      quickRow.className = 'quick-row';
      const quickDefs = [
        ['back', '뒤로', 'arrowLeft'],
        ['forward', '앞으로', 'arrowRight'],
        ['reload', '새로고침', 'rotateCw'],
        ['copy_link', '링크 복사', 'copy'],
      ];
      for (const [kind, title, iconName] of quickDefs) {
        const qb = document.createElement('button');
        qb.type = 'button';
        qb.title = title;
        qb.className = 'quick-btn';
        qb.appendChild(createIconSvg(iconName));
        qb.addEventListener('click', (e) => {
          e.stopPropagation();
          runQuickAction(kind, linkUrl);
        });
        quickRow.appendChild(qb);
      }
      panel.appendChild(quickRow);

      for (const group of MENU_SECTIONS) {
        const visibleItems = group.filter((item) => {
          if (item.requiresLink && !linkUrl) return false;
          if (item.requiresImage && !imageUrl) return false;
          if (item.requiresSelection && !selectedText) return false;
          return true;
        });
        if (visibleItems.length === 0) continue;

        const section = document.createElement('div');
        section.className = 'section';
        for (const item of visibleItems) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'item-btn';

          const left = document.createElement('span');
          left.className = 'item-left';
          const iconWrap = document.createElement('span');
          iconWrap.className = 'item-icon';
          iconWrap.appendChild(createIconSvg(item.icon));
          const labelSpan = document.createElement('span');
          labelSpan.textContent = item.isTranslateItem
            ? window.__GLANCE_TRANSLATED__
              ? '원문 보기'
              : '페이지 번역'
            : item.label;
          left.appendChild(iconWrap);
          left.appendChild(labelSpan);
          btn.appendChild(left);

          if (item.shortcut) {
            const sc = document.createElement('span');
            sc.className = 'shortcut';
            sc.textContent = item.shortcut;
            btn.appendChild(sc);
          }

          btn.addEventListener('mouseenter', () => {
            const topOffset = btn.offsetTop;
            slidingHighlight.style.height = `${btn.offsetHeight}px`;
            slidingHighlight.style.transform = `translateY(${topOffset}px)`;
            slidingHighlight.style.opacity = '1';
          });
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            dispatchAction(item.action, linkUrl, imageUrl, selectedText, menuOriginX, menuOriginY);
          });
          section.appendChild(btn);
        }
        panel.appendChild(section);
      }

      shadow.appendChild(panel);
      document.documentElement.appendChild(hostEl);
    },
    true,
  );

  const dismissOutsideMenu = (e) => {
    if (hostEl && typeof e.composedPath === 'function' && e.composedPath().includes(hostEl)) {
      return;
    }
    removeMenu();
    broadcastDismissMenus('pointer');
  };
  window.addEventListener('pointerdown', dismissOutsideMenu, true);
  window.addEventListener('click', dismissOutsideMenu, true);

  // 사용자 주도 탐색(클릭/Enter/submit) 신호를 백엔드에 전달해 리다이렉트와 구분 (on_web_resource_request에서 204로 로컬 처리)
  let lastGesturePingAt = 0;
  function notifyUserGesture(e) {
    if (!e || !e.isTrusted) return;
    if (hostEl && typeof e.composedPath === 'function' && e.composedPath().includes(hostEl)) {
      return;
    }
    const now = Date.now();
    if (now - lastGesturePingAt < 400) return;
    lastGesturePingAt = now;
    if (window.chrome && window.chrome.webview && typeof window.chrome.webview.postMessage === 'function') {
      window.chrome.webview.postMessage(JSON.stringify({
        type: 'glance-user-gesture',
        token: CTX_TOKEN,
        t: now,
      }));
    } else {
      const img = new Image();
      img.src = `https://glance-gesture.invalid/?token=${encodeURIComponent(CTX_TOKEN)}&t=${now}`;
    }
  }
  window.addEventListener('pointerdown', notifyUserGesture, true);
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Enter') notifyUserGesture(e);
    },
    true,
  );
  window.addEventListener('submit', notifyUserGesture, true);

  // Shift + 클릭 링크 -> 미니 팝업 프리뷰(Little Arc) 열기 복구
  window.addEventListener(
    'click',
    (e) => {
      if (!e || !e.isTrusted || !e.shiftKey || e.button !== 0) return;
      if (hostEl && typeof e.composedPath === 'function' && e.composedPath().includes(hostEl)) {
        return;
      }
      const target = e.target instanceof Element ? e.target : null;
      const anchor = target ? target.closest('a[href]') : null;
      const dataEl = !anchor && target ? target.closest('[data-url], [data-href], [data-link]') : null;
      const targetUrl =
        anchor?.href ||
        dataEl?.getAttribute('data-url') ||
        dataEl?.getAttribute('data-href') ||
        dataEl?.getAttribute('data-link') ||
        '';
      if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      dispatchAction('preview', targetUrl, undefined, undefined, e.clientX, e.clientY);
    },
    true,
  );

  // <meta name="theme-color"> (media 다크/라이트 대응) 초기 조회 및 SPA MutationObserver 추적 -> 28px 앱 헤더 동기화
  let lastThemeColor = null;
  let lastThemeSentAt = 0;
  function parseOpaqueCssColor(raw) {
    const val = String(raw || '').trim();
    if (!val || val === 'transparent') return '';
    const rgba = val.match(/^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/i);
    if (rgba) {
      const alpha = rgba[4] !== undefined ? parseFloat(rgba[4]) : 1;
      if (!Number.isFinite(alpha) || alpha < 0.85) return '';
      const r = Math.max(0, Math.min(255, Math.round(parseFloat(rgba[1]))));
      const g = Math.max(0, Math.min(255, Math.round(parseFloat(rgba[2]))));
      const b = Math.max(0, Math.min(255, Math.round(parseFloat(rgba[3]))));
      return `rgb(${r}, ${g}, ${b})`;
    }
    return '';
  }

  function pickActiveThemeColor() {
    const metas = Array.from(document.querySelectorAll('meta[name="theme-color"]'));
    for (const meta of metas) {
      const media = meta.getAttribute('media');
      if (media && typeof window.matchMedia === 'function') {
        try {
          if (window.matchMedia(media).matches) {
            const c = (meta.getAttribute('content') || '').trim();
            if (c) return c;
          }
        } catch {
          // 잘못된 media 쿼리는 건너뜀
        }
      }
    }
    const fallbackMeta = metas.find((m) => !m.getAttribute('media')) || metas[0];
    const metaColor = fallbackMeta ? (fallbackMeta.getAttribute('content') || '').trim() : '';
    if (metaColor) return metaColor;

    // 2순위: 페이지 실제 배경색(body -> documentElement, 알파 >= 0.85)
    for (const el of [document.body, document.documentElement]) {
      if (!el || typeof window.getComputedStyle !== 'function') continue;
      const parsed = parseOpaqueCssColor(window.getComputedStyle(el).backgroundColor);
      if (parsed) return parsed;
    }
    return '';
  }
  function reportThemeColor(force) {
    try {
      const raw = pickActiveThemeColor();
      const now = Date.now();
      if (!force && raw === lastThemeColor) return;
      if (force && raw === lastThemeColor && now - lastThemeSentAt < 800) return;
      lastThemeColor = raw;
      lastThemeSentAt = now;
      const params = new URLSearchParams({ token: CTX_TOKEN, color: raw, t: String(now) });
      const img = new Image();
      img.src = `https://glance-theme.invalid/?${params.toString()}`;
    } catch {
      // 테마 메타 읽기 실패 시 기본 헤더 톤 유지
    }
  }
  window.__GLANCE_REPORT_THEME_COLOR__ = reportThemeColor;
  if (window === window.top) {
    if (typeof window.matchMedia === 'function') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      if (typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', () => reportThemeColor());
      }
    }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', reportThemeColor, { once: true });
    } else {
      reportThemeColor();
    }
    let themeDebounceTimer = null;
    const scheduleReportThemeColor = () => {
      if (themeDebounceTimer !== null) clearTimeout(themeDebounceTimer);
      themeDebounceTimer = setTimeout(() => {
        themeDebounceTimer = null;
        reportThemeColor();
      }, 120);
    };
    const headObserver = new MutationObserver(scheduleReportThemeColor);
    if (document.head) {
      headObserver.observe(document.head, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['content', 'name'],
      });
    } else {
      document.addEventListener(
        'DOMContentLoaded',
        () => {
          if (document.head) {
            headObserver.observe(document.head, {
              childList: true,
              subtree: true,
              attributes: true,
              attributeFilter: ['content', 'name'],
            });
          }
        },
        { once: true },
      );
    }
  }
})();
