// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsSkillsSection } from '../components/SettingsSkillsSection';
import type { SkillDefinition } from '../../../shared/types/ipc';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockListSkills = vi.fn<() => Promise<SkillDefinition[]>>();
const mockUpsertSkill = vi.fn();
const mockDeleteSkill = vi.fn();
const mockGetTabs = vi.fn();

vi.mock('../../../shared/api/skillsApi', () => ({
  skillsApi: {
    listSkills: () => mockListSkills(),
    upsertSkill: (input: unknown) => mockUpsertSkill(input),
    deleteSkill: (id: string) => mockDeleteSkill(id),
  },
}));

vi.mock('../../../shared/api/launcherApi', () => ({
  launcherApi: {
    getTabs: () => mockGetTabs(),
  },
}));

vi.mock('../../../shared/api/tauriClient', () => ({
  listenEvent: vi.fn(() => Promise.resolve(() => {})),
}));

function setInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('Phase 4 설정 > 스킬 관리 마스터-디테일 UI', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.clearAllMocks();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    mockListSkills.mockResolvedValue([
      {
        id: 's1',
        slug: 'daily-news',
        name: '데일리 뉴스',
        description: '뉴스 요약',
        prompt: '# 제목\n- 요약하기',
        targetUrls: ['https://news.example.com'],
        usePlanMode: true,
        updatedAt: 1700000000000,
        lastUsedAt: null,
        useCount: 3,
      },
    ]);
    mockUpsertSkill.mockImplementation(async (input: Record<string, unknown>) => ({
      id: 's2',
      slug: input.slug,
      name: input.name,
      description: input.description ?? '',
      prompt: input.prompt,
      targetUrls: input.targetUrls ?? [],
      usePlanMode: Boolean(input.usePlanMode),
      updatedAt: 1700000001000,
      lastUsedAt: null,
      useCount: 0,
    }));
    mockGetTabs.mockResolvedValue({
      tabs: [
        { id: 't1', title: '네이버', url: 'https://www.naver.com', isActive: true },
        { id: 't2', title: '설정', url: 'glance://settings', isActive: false },
      ],
      groups: [],
      splitState: {},
    });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('스킬 목록 로드, 마크다운 미리보기 전환, 열린 http(s) 탭 추가 및 저장이 동작한다', async () => {
    await act(async () => {
      root.render(<SettingsSkillsSection />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.querySelector('[data-testid="skill-card-daily-news"]')).not.toBeNull();

    const newBtn = container.querySelector('[data-testid="skills-new-btn"]') as HTMLButtonElement;
    await act(async () => {
      newBtn.click();
    });

    const nameInput = container.querySelector(
      'input[placeholder="예: 네이버 뉴스 요약"]',
    ) as HTMLInputElement;
    const promptTextarea = container.querySelector(
      '[data-testid="skills-prompt-textarea"]',
    ) as HTMLTextAreaElement;

    // 이름 입력 시 slug 자동 파생 확인
    await act(async () => {
      setInputValue(nameInput, '블로그 정리!');
      setInputValue(promptTextarea, '## 요약\n- 항목 1');
    });
    expect(container.querySelector('[data-testid="skills-derived-slug"]')?.textContent).toBe(
      '@블로그-정리',
    );

    // [수정] 클릭 후 수동 slug 입력 시 이름 변경에도 수동 값 유지
    const editSlugBtn = container.querySelector(
      '[data-testid="skills-edit-slug-btn"]',
    ) as HTMLButtonElement;
    await act(async () => {
      editSlugBtn.click();
    });
    const slugInput = container.querySelector(
      'input[placeholder="예: news-summary"]',
    ) as HTMLInputElement;
    await act(async () => {
      setInputValue(slugInput, '@Blog Summary');
      setInputValue(nameInput, '블로그 정리');
    });
    const doneSlugBtn = container.querySelector(
      '[data-testid="skills-done-slug-btn"]',
    ) as HTMLButtonElement;
    await act(async () => {
      doneSlugBtn.click();
    });
    expect(container.querySelector('[data-testid="skills-derived-slug"]')?.textContent).toBe(
      '@blog-summary',
    );

    const previewBtn = container.querySelector(
      '[data-testid="skills-prompt-mode-preview"]',
    ) as HTMLButtonElement;
    await act(async () => {
      previewBtn.click();
    });
    expect(container.querySelector('[data-testid="skills-prompt-preview"]')?.textContent).toContain(
      '요약',
    );

    const openTabBtn = container.querySelector(
      '[data-testid="skills-add-open-tab-btn"]',
    ) as HTMLButtonElement;
    await act(async () => {
      openTabBtn.click();
      await Promise.resolve();
    });

    const popover = container.querySelector('[data-testid="skills-open-tabs-popover"]');
    expect(popover?.textContent).toContain('https://www.naver.com');
    expect(popover?.textContent).not.toContain('glance://settings');

    const naverTabBtn = Array.from(popover?.querySelectorAll('button') ?? []).find((b) =>
      b.textContent?.includes('네이버'),
    ) as HTMLButtonElement;
    await act(async () => {
      naverTabBtn.click();
    });

    const saveBtn = container.querySelector('[data-testid="skills-save-btn"]') as HTMLButtonElement;
    await act(async () => {
      saveBtn.click();
      await Promise.resolve();
    });

    expect(mockUpsertSkill).toHaveBeenCalledWith(
      expect.objectContaining({
        slug: 'blog-summary',
        name: '블로그 정리',
        targetUrls: ['https://www.naver.com'],
      }),
    );
  });
});
