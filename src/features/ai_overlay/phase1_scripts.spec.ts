// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import collectScriptSrc from '../../../src-tauri/scripts/context_collect.js?raw';
import agentScriptSrc from '../../../src-tauri/scripts/agent_cursor_hitl.js?raw';

describe('Phase 1 주입 스크립트 회귀 검증', () => {
  it('context_collect.js가 iframe·Shadow DOM 단일 순회, 보안 마스킹 공유, viewportMetrics를 포함한다', () => {
    expect(collectScriptSrc).toContain('traverseAccessibleRoots');
    expect(collectScriptSrc).toContain('blockedCrossOriginFrames');
    expect(collectScriptSrc).toContain('deepElementFromPoint');
    expect(collectScriptSrc).toContain('resolveAiElement');
    expect(collectScriptSrc).toContain('viewportMetrics');
    expect(collectScriptSrc).toContain('viewportCssW');
    expect(collectScriptSrc).toContain('viewportCssH');
    expect(collectScriptSrc).toContain('dpr');
  });

  it('agent_cursor_hitl.js가 ownerDocument.execCommand 및 defaultView.getSelection으로 iframe contenteditable을 처리한다', () => {
    expect(agentScriptSrc).toContain('el.ownerDocument');
    expect(agentScriptSrc).toContain('doc.execCommand');
    expect(agentScriptSrc).toContain('win.getSelection');
    expect(agentScriptSrc).toContain('insertIntoRichEditor');
    expect(agentScriptSrc).toContain('action.replace === true');
    expect(agentScriptSrc).toContain('action.replace !== false');
    expect(agentScriptSrc).toContain('deepElementFromPoint');
  });

  it('contenteditable 기본 replace=false(이어쓰기) 및 replace=true(덮어쓰기) 정책이 스크립트에서 실행된다', async () => {
    const agentSrc = agentScriptSrc
      .replace(/__GLANCE_CTX_TOKEN__/g, 'test-token')
      .replace(/__GLANCE_THEME__/g, 'light');
    const collectSrc = collectScriptSrc
      .replace(/__GLANCE_CTX_TOKEN__/g, 'test-token')
      .replace(/__GLANCE_THEME__/g, 'light');

    document.body.innerHTML = '<div id="ed" contenteditable="true">기존내용</div>';
    const editor = document.getElementById('ed') as HTMLElement;
    editor.getBoundingClientRect = () => ({
      left: 10, top: 10, width: 200, height: 60, right: 210, bottom: 70, x: 10, y: 10, toJSON: () => ({}),
    });
    const postMessageMock = vi.fn();
    (window as unknown as Record<string, unknown>).chrome = { webview: { postMessage: postMessageMock } };
    delete (window as unknown as Record<string, unknown>).__GLANCE_CONTEXT_COLLECT_INSTALLED__;
    delete (window as unknown as Record<string, unknown>).__GLANCE_AGENT_CURSOR_INSTALLED__;

    new Function(collectSrc)();
    new Function(agentSrc)();

    const collectApi = (window as unknown as Record<string, { collectDomAndText: () => { elements: Array<{ aiId: string }> } }>).__GLANCE_COLLECT_API__;
    const agentApi = (window as unknown as Record<string, { executeDomAction: (id: string, action: Record<string, unknown>) => Promise<void> }>).__GLANCE_AGENT_API__;

    const dom = collectApi.collectDomAndText();
    expect(dom.elements.length).toBeGreaterThan(0);
    const edAiId = dom.elements[0].aiId;

    // 1) replace 생략 시 기존 내용 보존 + 멀티라인 이어쓰기
    await agentApi.executeDomAction('req-1', {
      toolName: 'type_text',
      aiId: edAiId,
      text: '\n추가줄',
    });
    expect(editor.textContent).toContain('기존내용');
    expect(editor.textContent).toContain('추가줄');

    // 2) replace: true 명시 시 덮어쓰기
    await agentApi.executeDomAction('req-2', {
      toolName: 'type_text',
      aiId: edAiId,
      text: '새내용',
      replace: true,
    });
    expect(editor.textContent).toBe('새내용');
  });
});
