import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { NimiAppAccessGate, NimiAppSessionProvider } from '@nimiplatform/kit/auth/app';
import { createWebNimiAppSession, type NimiRemoteAppConfig } from '@nimiplatform/kit/auth/app/web';
import { WebTheme } from './app-shell/web-theme.js';
import { App } from './App.js';
import { bindParentOSShellCommandExecutor } from './bridge/shell-command.js';
import { createParentOSWebStorageController } from './bridge/web-storage-backend.js';
import { resetParentOSBootstrapState } from './infra/parentos-bootstrap.js';
import { bindParentOSWebSession } from './infra/parentos-nimi-client.js';
import { installParentosGlobalErrorLogging } from './infra/telemetry/renderer-log.js';
import { ParentOSWebView } from './infra/web-workspace.js';
import iconUrl from '../../../src-tauri/icons/icon.png';
import './styles.css';

declare const __NIMI_APP_WEB_CONFIG__: NimiRemoteAppConfig;

function resolveGateLanguage(): 'zh' | 'en' {
  if (typeof navigator !== 'undefined' && typeof navigator.language === 'string') {
    return navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en';
  }
  return 'zh';
}

function mountParentOSWeb() {
  installParentosGlobalErrorLogging();
  const session = createWebNimiAppSession(__NIMI_APP_WEB_CONFIG__);
  const webStorage = createParentOSWebStorageController();
  bindParentOSWebSession(session);
  bindParentOSShellCommandExecutor(webStorage.executor);

  let identityKey: string | undefined;
  let boundScope: AbortSignal | undefined;
  const syncScope = () => {
    const snapshot = session.getSnapshot();
    const nextIdentity = snapshot.identity.status === 'signed-in' ? snapshot.identity.viewKey : undefined;
    const scope = snapshot.runtime.status === 'connected' ? snapshot.runtime.scope : null;
    if (identityKey === nextIdentity && boundScope === scope?.signal) return;
    if (identityKey !== nextIdentity) resetParentOSBootstrapState();
    identityKey = nextIdentity;
    boundScope = scope?.signal;
    webStorage.bindScope(scope ? { assets: scope.client.storage.assets, signal: scope.signal } : null);
  };

  const unsubscribe = session.subscribe(syncScope);
  syncScope();

  const root = createRoot(document.getElementById('root')!);
  root.render(
    <StrictMode>
      <WebTheme>
        <NimiAppSessionProvider session={session}>
          <NimiAppAccessGate title="ParentOS" language={resolveGateLanguage()} retainWebView externalAccountControl
            webApp={{ iconUrl, description: resolveGateLanguage() === 'zh' ? '记下今天的小事，回看孩子怎样长大。' : 'Keep the little things that show how a child grows.', introductionUrl: 'https://nimi.ai/apps/parentos' }}>
            {view => <ParentOSWebView.Provider key={view.viewKey} value={view}><App /></ParentOSWebView.Provider>}
          </NimiAppAccessGate>
        </NimiAppSessionProvider>
      </WebTheme>
    </StrictMode>,
  );

  void session.start();
  return () => {
    unsubscribe();
    session.dispose();
    root.unmount();
    webStorage.reset();
    bindParentOSShellCommandExecutor(null);
    bindParentOSWebSession(null);
    resetParentOSBootstrapState();
  };
}

const dispose = mountParentOSWeb();
if (import.meta.hot) {
  import.meta.hot.dispose(dispose);
}
