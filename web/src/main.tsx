import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './styles.css';

/**
 * Last-resort handler for errors that no React error boundary caught
 * (e.g. errors inside event handlers, async callbacks, or worker-adjacent
 * code). Renders a plain DOM overlay so the user always sees a readable
 * message + reload button instead of a blank page.
 */
function AppWithSeoFallback() {
  useEffect(() => {
    document.getElementById('seo-fallback')?.remove();
  }, []);
  return <App />;
}

function showFatalOverlay(message: string) {
  let el = document.getElementById('fatal-error-overlay');
  if (!el) {
    el = document.createElement('div');
    el.id = 'fatal-error-overlay';
    document.body.appendChild(el);
  }
  el.style.cssText =
    'position:fixed;inset:0;z-index:9999;background:rgba(2,6,23,0.96);color:#e2e8f0;' +
    'display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;' +
    'padding:24px;text-align:center;font-family:system-ui,sans-serif;';
  el.innerHTML = '';
  const title = document.createElement('p');
  title.style.cssText = 'font-weight:600;color:#f87171;margin:0;';
  title.textContent = 'The app hit an unexpected error.';
  const pre = document.createElement('pre');
  pre.style.cssText =
    'white-space:pre-wrap;word-break:break-word;max-height:40vh;overflow:auto;font-size:12px;' +
    'background:#0f172a;padding:12px;border-radius:8px;max-width:90vw;margin:0;color:#cbd5e1;';
  pre.textContent = message;
  const btn = document.createElement('button');
  btn.textContent = 'Reload page';
  btn.style.cssText =
    'padding:8px 16px;border-radius:8px;background:#38bdf8;color:#0f172a;border:none;' +
    'font-weight:600;cursor:pointer;';
  btn.onclick = () => window.location.reload();
  el.append(title, pre, btn);
}

window.addEventListener('error', (e) => {
  showFatalOverlay(String(e.message ?? (e.error as Error)?.message ?? 'Unknown error'));
});
window.addEventListener('unhandledrejection', (e) => {
  const reason = e.reason as Error | undefined;
  showFatalOverlay(String(reason?.message ?? reason ?? 'Unhandled promise rejection'));
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <AppWithSeoFallback />
    </ErrorBoundary>
  </StrictMode>,
);
