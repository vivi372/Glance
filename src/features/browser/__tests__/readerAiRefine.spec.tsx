// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browserApi } from '../api/browserApi';
import { ReaderViewOverlay } from '../components/ReaderViewOverlay';
import { parseReaderRefineStream } from '../helpers/readerStreamParser';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('parseReaderRefineStream', () => {
  it('3개 섹션(TITLE / SUMMARY / BODY)을 정확히 분리 파싱한다', () => {
    const raw = [
      '<<<TITLE>>>',
      '정돈된 기사 제목',
      '<<<SUMMARY>>>',
      '- 핵심 요약 1',
      '- 핵심 요약 2',
      '- 핵심 요약 3',
      '<<<BODY>>>',
      '## 소제목',
      '깨끗한 본문입니다.',
    ].join('\n');

    const parsed = parseReaderRefineStream(raw);
    expect(parsed.hasExplicitMarkers).toBe(true);
    expect(parsed.title).toBe('정돈된 기사 제목');
    expect(parsed.summaryItems).toEqual(['핵심 요약 1', '핵심 요약 2', '핵심 요약 3']);
    expect(parsed.bodyMarkdown).toContain('## 소제목');
    expect(parsed.bodyMarkdown).toContain('깨끗한 본문입니다.');
  });

  it('부분 스트리밍 청크 및 미완성 마커 접두어를 안전하게 처리한다', () => {
    const partial = '<<<TITLE>>>\n스트리밍 제목\n<<<SUM';
    const parsed = parseReaderRefineStream(partial);
    expect(parsed.title).toBe('스트리밍 제목');
    expect(parsed.summaryItems).toEqual([]);
    expect(parsed.bodyMarkdown).toBe('');
  });

  it('구분자가 누락된 경우 전체 텍스트를 본문으로 폴백한다', () => {
    const raw = '```markdown\n## 본문 제목\n본문 내용입니다.\n```';
    const parsed = parseReaderRefineStream(raw);
    expect(parsed.hasExplicitMarkers).toBe(false);
    expect(parsed.bodyMarkdown).toContain('## 본문 제목');
    expect(parsed.bodyMarkdown).toContain('본문 내용입니다.');
  });
});

describe('ReaderViewOverlay 스트리밍 AI 보정 & 3줄 요약 카드', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it('AI 보정 클릭 -> 3줄 요약 카드·MD 본문 렌더링 -> 요약 접기/펼치기 및 원본 토글을 검증한다', async () => {
    const refineSpy = vi.spyOn(browserApi, 'refineReaderContent').mockResolvedValue({
      refinedTitle: '원본 제목',
      refinedContentHtml: [
        '<<<TITLE>>>',
        '정돈된 제목',
        '<<<SUMMARY>>>',
        '- 첫 번째 요약',
        '- 두 번째 요약',
        '- 세 번째 요약',
        '<<<BODY>>>',
        '## 핵심 내용',
        '깨끗한 **본문**입니다.',
      ].join('\n'),
      removedCount: 0,
      usedFallback: false,
    });

    await act(async () => {
      root.render(
        <ReaderViewOverlay
          tab={{ id: 'tab-1', title: '원본 제목', domain: 'example.com' }}
          remoteContent={{
            title: '원본 제목',
            contentHtml: '<p>메뉴</p><p>깨끗한 본문입니다.</p>',
            siteName: 'example.com',
          }}
          onExit={() => {}}
        />,
      );
    });

    const btn = container.querySelector('[data-testid="reader-ai-refine-btn"]') as HTMLButtonElement;
    expect(btn).toBeTruthy();

    await act(async () => {
      btn.click();
    });

    expect(refineSpy).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('정돈된 제목');
    expect(container.querySelector('[data-testid="reader-summary-card"]')).toBeTruthy();
    expect(container.textContent).toContain('첫 번째 요약');
    expect(container.querySelector('[data-testid="reader-refined-content"]')?.textContent).toContain(
      '핵심 내용',
    );

    // 3줄 요약 접기/펼치기 토글
    const summaryToggle = container.querySelector(
      '[data-testid="reader-summary-toggle"]',
    ) as HTMLButtonElement;
    await act(async () => {
      summaryToggle.click();
    });
    expect(container.textContent).not.toContain('첫 번째 요약');

    // 원본 / AI 보정 토글 시 재호출 없이 전환
    await act(async () => {
      btn.click();
    });
    expect(refineSpy).toHaveBeenCalledTimes(1);
    expect(btn.textContent).toContain('원본');
    expect(container.textContent).toContain('원본 제목');
  });
});
