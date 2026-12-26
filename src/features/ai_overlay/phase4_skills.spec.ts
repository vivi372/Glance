// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAiRichEditor } from './hooks/useAiRichEditor';
import {
  insertChipElementAtSelection,
  parseRichEditorElement,
} from './helpers/richEditorHelpers';
import type { SkillDefinition } from '../../shared/types/ipc';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MOCK_SKILLS: SkillDefinition[] = [
  {
    id: 'skill-1',
    slug: 'news-summary',
    name: '뉴스 요약',
    description: '오늘의 주요 헤드라인을 3줄로 요약',
    prompt: '핵심만 정리해줘',
    targetUrls: ['https://news.example.com'],
    usePlanMode: false,
    updatedAt: 1700000000000,
    lastUsedAt: null,
    useCount: 2,
  },
];

describe('Phase 4 ai_overlay 스킬 멘션 및 칩 파싱', () => {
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
  });

  it('@ 멘션 목록이 명령/스킬/열린 탭 3그룹으로 분류되고 스킬을 필터링한다', async () => {
    let hookResult!: ReturnType<typeof useAiRichEditor>;
    function Harness() {
      hookResult = useAiRichEditor({
        aiStage: 'command',
        cmdAiMode: true,
        tabs: [{ id: 't1', title: 'Example', domain: 'example.com' }],
        skills: MOCK_SKILLS,
        setCmdAiMode: vi.fn(),
        setAiSweepKey: vi.fn(),
        onClearCapturedClip: vi.fn(),
      });
      return null;
    }

    await act(async () => {
      root.render(createElement(Harness));
    });

    const groups = Array.from(new Set(hookResult.mentionItems.map((m) => m.group)));
    expect(groups).toEqual(['명령', '스킬', '열린 탭']);
    const skillItem = hookResult.mentionItems.find((m) => m.kind === 'skill');
    expect(skillItem?.label).toBe('news-summary');
    expect(skillItem?.description).toBe('오늘의 주요 헤드라인을 3줄로 요약');

    await act(async () => {
      hookResult.setMentionFilter('헤드라인');
    });
    expect(hookResult.mentionItems.map((m) => m.label)).toEqual(['news-summary']);
  });

  it('[@스킬명] 칩은 title 툴팁과 data-skill-slug를 포함하고 단독 실행 파싱이 된다', () => {
    const editor = document.createElement('div');
    editor.setAttribute('contenteditable', 'true');
    document.body.appendChild(editor);

    const range = document.createRange();
    range.selectNodeContents(editor);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);

    insertChipElementAtSelection(
      editor,
      'skill',
      'news-summary',
      '오늘의 주요 헤드라인을 3줄로 요약',
      vi.fn(),
      vi.fn(),
    );

    const chip = editor.querySelector('[data-inline-chip="skill"]') as HTMLElement | null;
    expect(chip).not.toBeNull();
    expect(chip?.getAttribute('data-skill-slug')).toBe('news-summary');
    expect(chip?.getAttribute('title')).toBe('오늘의 주요 헤드라인을 3줄로 요약');

    const parsed = parseRichEditorElement(editor, []);
    expect(parsed.skillSlug).toBe('news-summary');
    expect(parsed.text).toBe('');
    document.body.removeChild(editor);
  });
});
