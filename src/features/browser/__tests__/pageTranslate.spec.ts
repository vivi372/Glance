// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import pageTranslateRaw from '../../../../src-tauri/scripts/page_translate.js?raw';

interface TranslateApi {
  enable: () => void;
  disable: () => void;
  onBatchResult: (payload: {
    requestId: string;
    items: Array<{ id: string; translated: string }>;
  }) => void;
  isEnabled: () => boolean;
  shouldSkipText: (raw: string) => boolean;
  collectTextNodes: (root?: HTMLElement) => Text[];
}

describe('page_translate.js 인페이지 AI 번역 스크립트', () => {
  const postedMessages: Array<{ type: string; requestId: string; items: Array<{ id: string; text: string }> }> = [];

  beforeEach(() => {
    postedMessages.length = 0;
    delete (window as unknown as { __GLANCE_TRANSLATE_API__?: TranslateApi }).__GLANCE_TRANSLATE_API__;
    delete (window as unknown as { __GLANCE_TRANSLATED__?: boolean }).__GLANCE_TRANSLATED__;
    document.body.innerHTML = '';

    (window as unknown as { chrome: unknown }).chrome = {
      webview: {
        postMessage: (raw: string) => {
          postedMessages.push(JSON.parse(raw));
        },
      },
    };

    const script = pageTranslateRaw.replaceAll('__GLANCE_CTX_TOKEN__', 'test-token');
    new Function(script)();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('code/pre/한글 50% 이상 텍스트는 제외하고 영문 노드만 번역 후 원문 복원·캐시 재사용(0 호출)한다', () => {
    document.body.innerHTML = `
      <p id="en">Hello world</p>
      <p id="ko">이미 한국어로 작성된 문장입니다</p>
      <pre id="code">const x = 1;</pre>
      <p id="num">12345</p>
    `;

    const api = (window as unknown as { __GLANCE_TRANSLATE_API__: TranslateApi })
      .__GLANCE_TRANSLATE_API__;

    expect(api.shouldSkipText('이미 한국어 문장')).toBe(true);
    expect(api.shouldSkipText('12345 !@#')).toBe(true);
    expect(api.shouldSkipText('Hello world')).toBe(false);

    const collected = api.collectTextNodes(document.body);
    expect(collected.map((n) => n.nodeValue?.trim())).toEqual(['Hello world']);

    // 1) enable -> 배치 요청 1회 발생
    api.enable();
    expect(api.isEnabled()).toBe(true);
    expect(postedMessages.length).toBe(1);
    expect(postedMessages[0].items).toEqual([{ id: '0', text: 'Hello world' }]);

    // 2) 배치 결과 수신 -> DOM 치환
    api.onBatchResult({
      requestId: postedMessages[0].requestId,
      items: [{ id: '0', translated: '안녕하세요 세계' }],
    });
    expect(document.getElementById('en')?.textContent).toBe('안녕하세요 세계');
    expect(document.getElementById('code')?.textContent).toBe('const x = 1;');

    // 3) disable(원문 보기) -> 원문 복원
    api.disable();
    expect(api.isEnabled()).toBe(false);
    expect(document.getElementById('en')?.textContent).toBe('Hello world');

    // 4) 재번역 enable -> 캐시 히트로 추가 postMessage 0회 & 즉시 번역문 복원
    api.enable();
    expect(postedMessages.length).toBe(1);
    expect(document.getElementById('en')?.textContent).toBe('안녕하세요 세계');
  });
});
