// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsGeneralSection } from '../components/SettingsGeneralSection';
import type { BrowserImportResult, ImportSourceDto } from '../../../shared/types/ipc';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockDetectImportSources = vi.fn<() => Promise<ImportSourceDto[]>>();
const mockImportBrowserData = vi.fn<(input: unknown) => Promise<BrowserImportResult>>();

vi.mock('../../../shared/api/launcherApi', () => ({
  launcherApi: {
    detectImportSources: () => mockDetectImportSources(),
    importBrowserData: (input: unknown) => mockImportBrowserData(input),
  },
}));

describe('SettingsGeneralSection 기존 브라우저 데이터 가져오기 UI', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.clearAllMocks();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    mockDetectImportSources.mockResolvedValue([
      {
        browserId: 'chrome',
        browserName: 'Google Chrome',
        profileDir: 'Default',
        profileName: '사용자 1',
        hasBookmarks: true,
        hasHistory: true,
      },
      {
        browserId: 'edge',
        browserName: 'Microsoft Edge',
        profileDir: 'Profile 1',
        profileName: '업무',
        hasBookmarks: true,
        hasHistory: false,
      },
    ]);
    mockImportBrowserData.mockResolvedValue({
      bookmarksImported: 42,
      bookmarksSkipped: 5,
      historyImported: 310,
      historySkipped: 0,
    });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('탐지된 브라우저·프로필을 렌더링하고 체크박스 선택 후 가져오기 결과 요약을 표시한다', async () => {
    await act(async () => {
      root.render(
        <SettingsGeneralSection
          theme="system"
          isDarkResolved={false}
          onChangeTheme={vi.fn()}
          dockAutoHide={false}
          onChangeDockAutoHide={vi.fn()}
          alwaysOnTop={false}
          onChangeAlwaysOnTop={vi.fn()}
          defaultSearchEngine="google"
          onChangeSearchEngine={vi.fn()}
          isDefaultBrowser={false}
          onOpenDefaultBrowser={vi.fn()}
          onClearBrowsingData={vi.fn()}
        />,
      );
    });

    const toggleBtn = container.querySelector(
      '[data-testid="settings-import-toggle-btn"]',
    ) as HTMLButtonElement;
    await act(async () => {
      toggleBtn.click();
      await Promise.resolve();
    });

    const select = container.querySelector(
      '[data-testid="settings-import-source-select"]',
    ) as HTMLSelectElement;
    expect(select).not.toBeNull();
    expect(select.options.length).toBe(2);
    expect(select.options[0].textContent).toContain('Google Chrome (사용자 1)');

    const runBtn = container.querySelector(
      '[data-testid="settings-import-run-btn"]',
    ) as HTMLButtonElement;
    await act(async () => {
      runBtn.click();
      await Promise.resolve();
    });

    const summary = container.querySelector('[data-testid="settings-import-summary"]');
    expect(summary?.textContent).toBe(
      '북마크 42건 추가(중복 5건 건너뜀) · 방문 기록 310건 반영',
    );
  });
});
