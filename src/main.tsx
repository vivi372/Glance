import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { invoke } from '@tauri-apps/api/core';
import './styles/glanceShell.css';
import { App } from './App';
import { AiOverlayWindowApp } from './features/ai_overlay/containers/AiOverlayWindowApp';
import { DockWindowApp } from './features/browser/containers/DockWindowApp';
import { AiPopupWindowApp } from './features/browser/containers/AiPopupWindowApp';
import { SplitBarWindowApp } from './features/browser/containers/SplitBarWindowApp';
import { FxOverlayWindowApp } from './features/browser/containers/FxOverlayWindowApp';
import { AppErrorBoundary } from '@shared/ui/AppErrorBoundary';
import { installGlobalErrorHandlers } from '@shared/utils/frontendLogger';
import { getTauriWindowLabel, isTauriRuntime } from '@shared/utils/runtime';

async function waitForBackendReady(): Promise<void> {
  if (!isTauriRuntime()) return;
  for (let i = 0; i < 100; i += 1) {
    try {
      const ready = await invoke<boolean>('app_is_ready');
      if (ready) return;
    } catch {
      // setup()의 app.manage(AppState) 완료 전까지 대기
    }
    await new Promise((r) => setTimeout(r, 30));
  }
}

const rootEl = document.getElementById('root');
if (rootEl) {
  const label = getTauriWindowLabel();
  installGlobalErrorHandlers(label);
  if (label !== 'main') {
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
  }
  void waitForBackendReady().then(() => {
    createRoot(rootEl).render(
      <StrictMode>
        <AppErrorBoundary windowLabel={label}>
          {label === 'main' ? (
            <App />
          ) : label === 'dock' ? (
            <DockWindowApp />
          ) : label === 'split_bar_left' || label === 'split_bar_right' ? (
            <SplitBarWindowApp />
          ) : label === 'fx_overlay' ? (
            <FxOverlayWindowApp />
          ) : label === 'ai_popup' ? (
            <AiPopupWindowApp />
          ) : (
            <AiOverlayWindowApp />
          )}
        </AppErrorBoundary>
      </StrictMode>,
    );
  });
}
