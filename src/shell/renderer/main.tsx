import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createDesktopNimiAppSession } from '@nimiplatform/app-shell/runtime';
import { NimiThemeProvider } from '@nimiplatform/kit/ui';
import { App } from './App.js';
import { DesktopNimiShellHost } from './app-shell/desktop-shell-host.js';
import { installParentosGlobalErrorLogging } from './infra/telemetry/renderer-log.js';
import { installParentosTauriRuntimeHook } from './infra/tauri-runtime-hook.js';
import './styles.css';

installParentosGlobalErrorLogging();
installParentosTauriRuntimeHook();

const desktopSession = createDesktopNimiAppSession();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <NimiThemeProvider defaultScheme="light">
      <DesktopNimiShellHost
        session={desktopSession}
        appId="nimi.parentos"
        displayName="ParentOS"
        accessMode="auth-required"
        surfaceTone="light"
      >
        <App />
      </DesktopNimiShellHost>
    </NimiThemeProvider>
  </StrictMode>,
);

void desktopSession.start();
if (import.meta.hot) {
  import.meta.hot.dispose(() => desktopSession.dispose());
}
