import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/glanceShell.css';
import { App } from './App';
import { isMainBrowserWindow } from '@shared/utils/runtime';

const rootEl = document.getElementById('root');
if (rootEl && isMainBrowserWindow()) {
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
