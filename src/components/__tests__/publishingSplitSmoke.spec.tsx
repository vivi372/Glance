// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../../AppShell';
import { DownloadsInternalPage } from '../../features/downloads/components/DownloadsInternalPage';
import { SettingsInternalPage } from '../../features/settings/components/SettingsInternalPage';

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

    expect(container.textContent).toContain('기본 브라우저로 설정됨');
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
    expect(container.textContent).not.toContain('샘플 다운로드 시작');
  });

  it('AppShell이 새 탭(GlanceLogo), Ctrl+J(다운로드), 우클릭 컨텍스트 메뉴(Save/ImageIcon), Ctrl+K AI 오버레이를 크래시 없이 렌더링한다', async () => {
    await act(async () => {
      root.render(<AppShell />);
    });

    // 우클릭 컨텍스트 메뉴 오픈 확인 (새 탭 확정표 항목 렌더링)
    const pane = container.querySelector('section');
    expect(pane).not.toBeNull();
    await act(async () => {
      pane?.dispatchEvent(new MouseEvent('contextmenu', { clientX: 100, clientY: 100, bubbles: true }));
    });
    expect(container.textContent).toContain('새 탭에서 열기');
    expect(container.textContent).not.toContain('화면 분할');
    expect(container.textContent).toContain('설정');

    // Ctrl+J로 다운로드 내부 페이지 오픈 확인 (downloads prop 전달 검증)
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', ctrlKey: true, bubbles: true }));
    });
    expect(container.textContent).toContain('다운로드');
    expect(container.textContent).not.toContain('샘플 다운로드 시작');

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
