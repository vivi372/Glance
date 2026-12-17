import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/glanceShell.css';
import { App } from './App';
import { AiOverlayWindowApp } from './features/ai_overlay/containers/AiOverlayWindowApp';
import { isMainBrowserWindow } from '@shared/utils/runtime';

const rootEl = document.getElementById('root');
if (rootEl) {
  const isMain = isMainBrowserWindow();
  if (!isMain) {
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
  }
  createRoot(rootEl).render(
    <StrictMode>
      {isMain ? <App /> : <AiOverlayWindowApp />}
    </StrictMode>,
  );
}
