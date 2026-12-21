import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createDesktopNimiAppSession } from '@nimiplatform/app-shell/runtime';
import { NimiThemeProvider } from '@nimiplatform/kit/ui';
import { App } from './App.js';
import { DesktopNimiShellHost } from './app-shell/desktop-shell-host.js';
import { bindDesktopSessionInvalidation } from './infra/desktop-session-invalidation.js';
import { installParentosGlobalErrorLogging } from './infra/telemetry/renderer-log.js';
import { installParentosTauriRuntimeHook } from './infra/tauri-runtime-hook.js';
import './styles.css';

installParentosGlobalErrorLogging();
installParentosTauriRuntimeHook();

declare global {
  interface Window {
    readonly parentOSHost?: { onSessionInvalidated(listener: () => void): () => void };
  }
}

const desktopSession = createDesktopNimiAppSession();
const stopWatching = bindDesktopSessionInvalidation(window.parentOSHost, desktopSession);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <NimiThemeProvider defaultScheme="light">
      <DesktopNimiShellHost session={desktopSession}>
        <App />
      </DesktopNimiShellHost>
    </NimiThemeProvider>
  </StrictMode>,
);

void desktopSession.start();
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    stopWatching?.();
    desktopSession.dispose();
  });
}
