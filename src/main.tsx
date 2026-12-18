import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { applyTheme, readPreference } from './app/theme';
import { createPlatformRuntime } from './platformRuntime';
import './styles.css';

async function boot() {
  applyTheme(readPreference());
  // The condition is replaced at build time, so a production bundle contains no fixture code.
  const runtime =
    import.meta.env.VITE_APP_MODE === 'demo'
      ? (await import('./demo/runtime')).createDemoRuntime()
      : createPlatformRuntime(import.meta.env);
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App runtime={runtime} />
    </StrictMode>,
  );
}

void boot();
