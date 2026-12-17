// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import GlancePublishing from '../../../components/GlancePublishing';
import { DownloadsInternalPage } from '../../downloads/components/DownloadsInternalPage';
import { SettingsInternalPage } from '../../settings/components/SettingsInternalPage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('publishing split components smoke tests', () => {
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

  it('SettingsInternalPage가 useState 및 isDefaultBrowser(Check 아이콘) 상태로 크래시 없이 마운트된다', async () => {
    await act(async () => {
      root.render(
        <SettingsInternalPage
          isDefaultBrowser={true}
          setIsDefaultBrowser={vi.fn()}
          darkMode={false}
          setDarkMode={vi.fn()}
          dockAutoHide={false}
          setDockAutoHide={vi.fn()}
          pinned={false}
          setPinned={vi.fn()}
          primaryProvider="K-EXAONE 2.5"
          setPrimaryProvider={vi.fn()}
          apiConfigured={true}
          setApiConfigured={vi.fn()}
          visionAutoSwitch={true}
          setVisionAutoSwitch={vi.fn()}
          distractionFreeEnabled={true}
          setDistractionFreeEnabled={vi.fn()}
          distractionExceptions={['example.com']}
          setDistractionExceptions={vi.fn()}
          boosts={[]}
          setBoosts={vi.fn()}
          onClearBrowsingData={vi.fn()}
          onClosePage={vi.fn()}
          showToast={vi.fn()}
        />,
      );
    });

    expect(container.textContent).toContain('Glance가 시스템 기본 브라우저로 등록되어 있습니다.');
  });

  it('DownloadsInternalPage가 크래시 없이 마운트된다', async () => {
    await act(async () => {
      root.render(
        <DownloadsInternalPage
          downloads={[]}
          onTriggerSampleDownload={vi.fn()}
          onCancelDownload={vi.fn()}
          onOpenDownload={vi.fn()}
          onOpenFolder={vi.fn()}
          onRemoveDownload={vi.fn()}
          onClearAll={vi.fn()}
          onClosePage={vi.fn()}
        />,
      );
    });

    expect(container.textContent).toContain('다운로드 기록이 없습니다.');
  });

  it('GlancePublishing이 새 탭(GlanceLogo) 및 Ctrl+K AI 오버레이 진입 시 크래시 없이 렌더링된다', async () => {
    await act(async () => {
      root.render(<GlancePublishing />);
    });

    // Ctrl+T로 새 탭 오픈 (GlanceLogo 렌더링 확인)
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 't', ctrlKey: true, bubbles: true }));
    });
    expect(container.querySelector('svg[aria-label="glance"]')).not.toBeNull();

    // Ctrl+K로 AI 커맨드 바 오픈 확인
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
    });
    expect(container.textContent).toContain('AI');
  });
});
