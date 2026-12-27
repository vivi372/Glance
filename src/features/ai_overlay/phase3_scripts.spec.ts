// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import collectScriptSrc from '../../../src-tauri/scripts/context_collect.js?raw';
import agentScriptSrc from '../../../src-tauri/scripts/agent_cursor_hitl.js?raw';

describe('Phase 3 주입 스크립트 회귀 검증', () => {
  it('context_collect.js가 role -> aria-label -> id -> className 순서와 120자 상한으로 formHint를 수집한다', () => {
    const collectSrc = collectScriptSrc
      .replace(/__GLANCE_CTX_TOKEN__/g, 'test-token')
      .replace(/__GLANCE_THEME__/g, 'light');
    document.body.innerHTML =
      '<form role="search" aria-label="통합 검색" id="sf" class="' +
      'tw-flex tw-items-center '.repeat(10) +
      '"><button id="sb" type="submit">검색</button></form>';
    const btn = document.getElementById('sb') as HTMLElement;
    btn.getBoundingClientRect = () => ({
      left: 10, top: 10, width: 80, height: 32, right: 90, bottom: 42, x: 10, y: 10, toJSON: () => ({}),
    });
    delete (window as unknown as Record<string, unknown>).__GLANCE_CONTEXT_COLLECT_INSTALLED__;
    new Function(collectSrc)();
    const api = (window as unknown as Record<string, {
      collectDomAndText: () => { elements: Array<{ formHint?: string }> };
    }>).__GLANCE_COLLECT_API__;
    const dom = api.collectDomAndText();
    expect(dom.elements[0].formHint?.startsWith('role=search aria=통합 검색 id=sf')).toBe(true);
    expect((dom.elements[0].formHint ?? '').length).toBeLessThanOrEqual(120);
  });

  it('agent_cursor_hitl.js가 SVG 화살표·상단 중앙 초기 위치·Tier 2 토글·FailureKind를 정확히 처리한다', async () => {
    const agentSrc = agentScriptSrc
      .replace(/__GLANCE_CTX_TOKEN__/g, 'test-token')
      .replace(/__GLANCE_THEME__/g, 'light');
    document.body.innerHTML = '<button id="btn" disabled>비활성</button>';
    const btn = document.getElementById('btn') as HTMLButtonElement;
    btn.setAttribute('data-ai-id', 'ai-btn');
    btn.getBoundingClientRect = () => ({
      left: 20, top: 20, width: 80, height: 32, right: 100, bottom: 52, x: 20, y: 20, toJSON: () => ({}),
    });
    const postMessageMock = vi.fn();
    (window as unknown as Record<string, unknown>).chrome = { webview: { postMessage: postMessageMock } };
    delete (window as unknown as Record<string, unknown>).__GLANCE_AGENT_CURSOR_INSTALLED__;
    new Function(agentSrc)();

    const api = (window as unknown as Record<string, {
      updateCursorStatus: (s: string, p?: string | null) => void;
      showHitlPopover: (p: Record<string, unknown>) => void;
      executeDomAction: (id: string, a: Record<string, unknown>) => Promise<void>;
      clearOverlays: () => void;
    }>).__GLANCE_AGENT_API__;

    // 1) updateCursorStatus 초기 위치 (innerWidth * 0.5, 72) 확인
    api.updateCursorStatus('읽는 중…', '2/5');
    const hosts = Array.from(document.documentElement.children).filter((el) => el.shadowRoot);
    const cursorShadow = hosts.find((h) => h.shadowRoot?.getElementById('glance-cursor'))?.shadowRoot;
    expect(cursorShadow?.getElementById('glance-cursor')?.innerHTML).toContain('M0 0');
    expect(cursorShadow?.getElementById('glance-cursor')?.style.top).toBe('72px');
    expect(cursorShadow?.getElementById('glance-cursor-plan')?.textContent).toBe('2/5');

    // 2) Tier 2 HITL에는 세션 토글 노출, Tier 3 HITL에는 미노출
    api.showHitlPopover({
      taskId: 't1',
      actionId: 'a1',
      tabId: 'tab1',
      toolName: 'click_element',
      targetTag: 'button',
      targetLabel: '검색',
      forcedBySecurity: false,
      riskTier: 'tier2',
    });
    const hasToggleTier2 = Array.from(document.documentElement.children).some((el) =>
      el.shadowRoot?.textContent?.includes('이번 작업 동안 단순 조작 자동 승인'),
    );
    expect(hasToggleTier2).toBe(true);

    api.showHitlPopover({
      taskId: 't1',
      actionId: 'a2',
      tabId: 'tab1',
      toolName: 'click_element',
      targetTag: 'button',
      targetLabel: '결제하기',
      forcedBySecurity: true,
      riskTier: 'tier3',
    });
    const hasToggleTier3 = Array.from(document.documentElement.children).some((el) =>
      el.shadowRoot?.textContent?.includes('이번 작업 동안 단순 조작 자동 승인'),
    );
    expect(hasToggleTier3).toBe(false);

    // 3) ElementNotFound / OccludedOrDisabled 진단 확인
    await api.executeDomAction('r1', { toolName: 'click_element', aiId: 'ai-missing' });
    expect(String(postMessageMock.mock.calls.at(-1)?.[0])).toContain('element_not_found');

    await api.executeDomAction('r2', { toolName: 'click_element', aiId: 'ai-btn' });
    expect(String(postMessageMock.mock.calls.at(-1)?.[0])).toContain('occluded_or_disabled');
    api.clearOverlays();
  });
});
