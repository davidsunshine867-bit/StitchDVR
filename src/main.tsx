import './multiscreen/inputBridge'; // must stay first
import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './ErrorBoundary.tsx';
import './index.css';
import { initAppearanceEngine } from './appearanceUtils';
import { DetachedCaptionsStandaloneView } from './subtitles/DetachedCaptionsWindow';
import { DetachedPanelStandaloneWindow } from './components/multiscreen/DetachedPanelWindow';
import { isDockablePanelId } from './multiscreen/multiScreenStore';

const searchParams =
  typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;

const isDetachedCaptionsWindow = searchParams?.get('detachedCaptions') === '1';
const rawDetachedPanel = searchParams?.get('detachedPanel') ?? null;
const detachedPanelId = isDockablePanelId(rawDetachedPanel) ? rawDetachedPanel : null;

if (!isDetachedCaptionsWindow) {
  initAppearanceEngine();
}

(window as any).gm_authFailure = () => {
  window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
};
const origConsoleError = console.error;
console.error = (...args: unknown[]) => {
  origConsoleError.apply(console, args);
  const msg = args.map((a) => String(a)).join(' ');
  if (msg.includes('OverQuotaMapError') || msg.includes('QuotaExceededError')) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      {isDetachedCaptionsWindow ? (
        <DetachedCaptionsStandaloneView />
      ) : detachedPanelId ? (
        <DetachedPanelStandaloneWindow panelId={detachedPanelId} />
      ) : (
        <App />
      )}
    </ErrorBoundary>
  </StrictMode>,
);
