/**
 * Glance 커스텀 우클릭 메뉴 Shadow DOM 주입 스크립트 (Unit 2)
 * 웹뷰 내부 우클릭 이벤트를 인터셉트해 격리된 Shadow DOM 메뉴를 표시하고
 * 선택된 액션을 Tauri 백엔드로 전달합니다.
 * `PaneContextMenu.tsx`와 동일한 라이트/다크 OS 테마·아이콘·레이아웃을 적용하며,
 * Trusted Types CSP 사이트(Google·YouTube 등) 호환을 위해 `innerHTML`을 사용하지 않습니다.
 */
(() => {
  if (window.__GLANCE_CONTEXT_MENU_INSTALLED__) {
    return;
  }
  window.__GLANCE_CONTEXT_MENU_INSTALLED__ = true;

  // 백엔드가 초기화 스크립트 주입 시 치환하는 웹뷰 전용 비밀 토큰(외부 스크립트 접근 불가)
  const CTX_TOKEN = '__GLANCE_CTX_TOKEN__';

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
    bookOpen: [
      ['path', { d: 'M12 7v14' }],
      ['path', { d: 'M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z' }],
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
      { action: 'new_tab', label: '새 탭에서 열기', icon: 'plus', requiresLink: true },
      { action: 'preview', label: '미니 프리뷰로 열기', icon: 'maximize', requiresLink: true },
      { action: 'split_view', label: '화면 분할', icon: 'columns' },
    ],
    [
      { action: 'reader_mode', label: '리더 모드', icon: 'bookOpen' },
      { action: 'region_capture', label: '영역 캡처해서 AI에게 묻기', icon: 'crop' },
    ],
    [
      { action: 'save_image', label: '이미지 저장', icon: 'image', requiresImage: true },
      { action: 'save_page', label: '페이지 저장', icon: 'save', shortcut: 'Ctrl+S' },
      { action: 'print', label: '인쇄', icon: 'printer', shortcut: 'Ctrl+P' },
      { action: 'open_external', label: '외부 브라우저로 열기', icon: 'externalLink' },
      { action: 'open_settings', label: '설정', icon: 'settings' },
    ],
  ];

  const MENU_STYLE = `
    :host {
      --bg-surface: #ffffff;
      --bg-subtle: #f4f3ef;
      --text-primary: #141413;
      --text-muted: #6b6a65;
      --ring-subtle: rgba(20, 20, 19, 0.1);
      --shadow-menu: 0 18px 38px rgba(20, 20, 19, 0.14), 0 4px 12px rgba(20, 20, 19, 0.08);
    }
    @media (prefers-color-scheme: dark) {
      :host {
        --bg-surface: #1f1f1d;
        --bg-subtle: rgba(255, 255, 255, 0.08);
        --text-primary: #f4f3ef;
        --text-muted: #a1a09a;
        --ring-subtle: rgba(255, 255, 255, 0.12);
        --shadow-menu: 0 18px 40px rgba(0, 0, 0, 0.5), 0 4px 14px rgba(0, 0, 0, 0.35);
      }
    }
    .panel {
      position: fixed;
      width: 224px;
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
    .item-btn {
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
    .item-btn:hover {
      background: var(--bg-subtle);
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

  function dispatchAction(action, linkUrl, imageUrl) {
    removeMenu();
    if (action === 'region_capture') {
      if (window.__GLANCE_COLLECT_API__ && window.__GLANCE_COLLECT_API__.startRegionCapture) {
        window.__GLANCE_COLLECT_API__.startRegionCapture();
      }
      return;
    }
    if (action === 'copy_link' && linkUrl && navigator.clipboard) {
      navigator.clipboard.writeText(linkUrl).catch(() => {});
      return;
    }

    // 외부 웹뷰에 Tauri IPC 권한을 노출하지 않고 전용 스킴 + 비밀 토큰을 백엔드 on_navigation에서 검증합니다.
    const params = new URLSearchParams({ token: CTX_TOKEN, action });
    if (linkUrl) params.set('linkUrl', linkUrl);
    if (imageUrl) params.set('imageUrl', imageUrl);
    window.location.href = `glance-cmd://context-menu?${params.toString()}`;
  }

  function runQuickAction(kind, linkUrl) {
    removeMenu();
    if (kind === 'back') window.history.back();
    else if (kind === 'forward') window.history.forward();
    else if (kind === 'reload') window.location.reload();
    else if (kind === 'copy_link' && navigator.clipboard) {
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

      const target = event.target instanceof Element ? event.target : null;
      const anchor = target ? target.closest('a[href]') : null;
      const img = target ? target.closest('img[src]') : null;
      const linkUrl = anchor ? anchor.href : undefined;
      const imageUrl = img ? img.src : undefined;

      hostEl = document.createElement('div');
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
      panel.style.left = `${Math.max(8, Math.min(event.clientX, window.innerWidth - 232))}px`;
      panel.style.top = `${Math.max(8, Math.min(event.clientY, window.innerHeight - 360))}px`;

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
          labelSpan.textContent = item.label;
          left.appendChild(iconWrap);
          left.appendChild(labelSpan);
          btn.appendChild(left);

          if (item.shortcut) {
            const sc = document.createElement('span');
            sc.className = 'shortcut';
            sc.textContent = item.shortcut;
            btn.appendChild(sc);
          }

          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            dispatchAction(item.action, linkUrl, imageUrl);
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

  window.addEventListener('click', removeMenu, true);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') removeMenu();
  });
})();
