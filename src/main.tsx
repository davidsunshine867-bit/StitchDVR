import './multiscreen/inputBridge'; // must stay first
import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './ErrorBoundary.tsx';
import './index.css';
import { initAppearanceEngine } from './appearanceUtils';
import { detectSafeModeKeyAtStartup } from './bootSafety';
import { adoptNewerResumeFile } from './startup';
import { DetachedCaptionsStandaloneView } from './subtitles/DetachedCaptionsWindow';

const searchParams =
  typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;

const isDetachedCaptionsWindow = searchParams?.get('detachedCaptions') === '1';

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

const isMainWindow = !isDetachedCaptionsWindow && !searchParams?.has('standaloneMedia');
const start = () => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      {isDetachedCaptionsWindow ? (
        <DetachedCaptionsStandaloneView />
      ) : (
        <App />
      )}
    </ErrorBoundary>
  </StrictMode>,
);

if (isMainWindow) {
  const patience = new Promise<void>((resolve) => setTimeout(resolve, 2000));
  const prepare = async () => {
    const isSafeKey = await Promise.race([
      detectSafeModeKeyAtStartup(),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 800)),
    ]);
    if (isSafeKey) {
      return;
    }
    await adoptNewerResumeFile();
  };
  void Promise.race([prepare(), patience]).then(start);
} else {
  start();
}
