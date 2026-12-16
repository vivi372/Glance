/**
 * Glance 커스텀 우클릭 메뉴 Shadow DOM 주입 스크립트 (Unit 2)
 * 웹뷰 내부 우클릭 이벤트를 인터셉트해 격리된 Shadow DOM 메뉴를 표시하고
 * 선택된 액션을 Tauri 백엔드로 전달합니다.
 */
(() => {
  if (window.__GLANCE_CONTEXT_MENU_INSTALLED__) {
    return;
  }
  window.__GLANCE_CONTEXT_MENU_INSTALLED__ = true;

  // 백엔드가 초기화 스크립트 주입 시 치환하는 웹뷰 전용 비밀 토큰(외부 스크립트 접근 불가)
  const CTX_TOKEN = '__GLANCE_CTX_TOKEN__';

  const MENU_ITEMS = [
    { action: 'region_capture', label: '영역 캡처해서 AI에게 묻기' },
    { action: 'new_tab', label: '새 탭으로 열기', requiresLink: true },
    { action: 'preview', label: '미니 프리뷰로 열기', requiresLink: true },
    { action: 'copy_link', label: '링크 주소 복사', requiresLink: true },
    { action: 'save_image', label: '이미지 저장', requiresImage: true },
    { action: 'split_view', label: '2분할 화면으로 보기' },
    { action: 'reader_mode', label: '리더 모드 전환' },
    { action: 'print', label: '페이지 인쇄' },
    { action: 'save_page', label: '페이지 저장' },
    { action: 'open_external', label: '외부 브라우저로 열기' },
    { action: 'open_settings', label: '브라우저 설정' },
  ];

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
    }

    // 외부 웹뷰에 Tauri IPC 권한을 노출하지 않고 전용 스킴 + 비밀 토큰을 백엔드 on_navigation에서 검증합니다.
    const params = new URLSearchParams({ token: CTX_TOKEN, action });
    if (linkUrl) params.set('linkUrl', linkUrl);
    if (imageUrl) params.set('imageUrl', imageUrl);
    window.location.href = `glance-cmd://context-menu?${params.toString()}`;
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
      const panel = document.createElement('div');
      panel.setAttribute('role', 'menu');
      panel.style.position = 'fixed';
      panel.style.left = `${Math.min(event.clientX, window.innerWidth - 200)}px`;
      panel.style.top = `${Math.min(event.clientY, window.innerHeight - 280)}px`;
      panel.style.minWidth = '180px';
      panel.style.background = '#1e1f22';
      panel.style.color = '#f2f3f5';
      panel.style.border = '1px solid rgba(255,255,255,0.14)';
      panel.style.borderRadius = '10px';
      panel.style.padding = '6px';
      panel.style.boxShadow = '0 12px 32px rgba(0,0,0,0.45)';
      panel.style.fontFamily = 'system-ui, -apple-system, sans-serif';
      panel.style.fontSize = '13px';

      for (const item of MENU_ITEMS) {
        if (item.requiresLink && !linkUrl) continue;
        if (item.requiresImage && !imageUrl) continue;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = item.label;
        btn.style.display = 'block';
        btn.style.width = '100%';
        btn.style.textAlign = 'left';
        btn.style.padding = '7px 10px';
        btn.style.border = 'none';
        btn.style.borderRadius = '6px';
        btn.style.background = 'transparent';
        btn.style.color = 'inherit';
        btn.style.cursor = 'pointer';

        btn.addEventListener('mouseenter', () => {
          btn.style.background = 'rgba(255,255,255,0.1)';
        });
        btn.addEventListener('mouseleave', () => {
          btn.style.background = 'transparent';
        });
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          dispatchAction(item.action, linkUrl, imageUrl);
        });

        panel.appendChild(btn);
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
