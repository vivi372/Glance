// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import collectScriptSrc from '../../../src-tauri/scripts/context_collect.js?raw';
import agentScriptSrc from '../../../src-tauri/scripts/agent_cursor_hitl.js?raw';

describe('Phase 2 주입 스크립트 회귀 검증', () => {
  it('context_collect.js가 __GLANCE_QA_HOOKED__ 멱등성 가드·링 버퍼·오버플로우 측정을 포함한다', () => {
    expect(collectScriptSrc).toContain('__GLANCE_QA_HOOKED__');
    expect(collectScriptSrc).toContain('collectQaDiagnostics');
    expect(collectScriptSrc).toContain('hasHorizontalOverflow');
    expect(collectScriptSrc).toContain('overflowElements');
  });

  it('agent_cursor_hitl.js가 behavior: instant 스크롤과 scrollMetrics를 반환한다', async () => {
    expect(agentScriptSrc).toContain("behavior: 'instant'");
    expect(agentScriptSrc).toContain('docHeightBefore');
    expect(agentScriptSrc).toContain('docHeightAfter');
    expect(agentScriptSrc).toContain('newContentLoaded');

    const collectSrc = collectScriptSrc
      .replace(/__GLANCE_CTX_TOKEN__/g, 'test-token')
      .replace(/__GLANCE_THEME__/g, 'light');
    const agentSrc = agentScriptSrc
      .replace(/__GLANCE_CTX_TOKEN__/g, 'test-token')
      .replace(/__GLANCE_THEME__/g, 'light');

    document.body.innerHTML = '<button id="target-el" style="height:100px">대상</button>';
    const targetEl = document.getElementById('target-el') as HTMLElement;
    const scrollIntoViewMock = vi.fn();
    targetEl.scrollIntoView = scrollIntoViewMock;
    targetEl.getBoundingClientRect = () => ({
      left: 10, top: 10, width: 100, height: 40, right: 110, bottom: 50, x: 10, y: 10, toJSON: () => ({}),
    });
    const postMessageMock = vi.fn();
    (window as unknown as Record<string, unknown>).chrome = { webview: { postMessage: postMessageMock } };
    delete (window as unknown as Record<string, unknown>).__GLANCE_CONTEXT_COLLECT_INSTALLED__;
    delete (window as unknown as Record<string, unknown>).__GLANCE_AGENT_CURSOR_INSTALLED__;
    delete (window as unknown as Record<string, unknown>).__GLANCE_QA_HOOKED__;

    // 1) QA 훅 멱등성 및 console.error 포착 검증
    new Function(collectSrc)();
    new Function(collectSrc)(); // 2회 실행해도 중복 래핑되지 않아야 함
    console.error('qa-test-error');

    const collectApi = (window as unknown as Record<string, {
      collectDomAndText: () => { elements: Array<{ aiId: string }>; qaDiagnostics: { consoleErrors: Array<{ message: string }> } };
    }>).__GLANCE_COLLECT_API__;
    const dom = collectApi.collectDomAndText();
    const matchedErrs = dom.qaDiagnostics.consoleErrors.filter((e) => e.message.includes('qa-test-error'));
    expect(matchedErrs.length).toBe(1);

    // 2) scroll aiId 우선순위 + instant + scrollMetrics 반환 검증
    new Function(agentSrc)();
    const agentApi = (window as unknown as Record<string, {
      executeDomAction: (id: string, action: Record<string, unknown>) => Promise<void>;
    }>).__GLANCE_AGENT_API__;
    await agentApi.executeDomAction('req-scroll', {
      toolName: 'scroll',
      aiId: dom.elements[0].aiId,
      edge: 'bottom',
      direction: 'up',
    });
    expect(scrollIntoViewMock).toHaveBeenCalledWith({
      behavior: 'instant',
      block: 'center',
      inline: 'center',
    });
    const lastPayloadRaw = postMessageMock.mock.calls.at(-1)?.[0];
    expect(String(lastPayloadRaw)).toContain('scrollMetrics');
    expect(String(lastPayloadRaw)).toContain('newContentLoaded');
  });
});
