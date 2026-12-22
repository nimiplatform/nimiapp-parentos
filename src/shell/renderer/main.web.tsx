import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  waitForNimiShell,
  type NimiAppSessionSnapshot,
  type NimiAppView,
  type NimiShellElement,
} from '@nimiplatform/app-shell';
import { WebTheme } from './app-shell/web-theme.js';
import { App } from './App.js';
import { bindParentOSShellCommandExecutor } from './bridge/shell-command.js';
import { createParentOSWebStorageController } from './bridge/web-storage-backend.js';
import { resetParentOSBootstrapState } from './infra/parentos-bootstrap.js';
import { installParentosGlobalErrorLogging } from './infra/telemetry/renderer-log.js';
import { ParentOSWebView } from './infra/web-workspace.js';
import './styles.css';

function deriveWebView(snapshot: NimiAppSessionSnapshot, boundViewKey: string | undefined): NimiAppView | null {
  const { revoked, view } = snapshot;
  if (revoked || !view || view.scope?.signal.aborted) return null;
  return view.scope || view.viewKey === boundViewKey ? view : null;
}

function ParentOSWebShellRoot({
  webStorage,
}: {
  readonly webStorage: ReturnType<typeof createParentOSWebStorageController>;
}) {
  const [webView, setWebView] = useState<NimiAppView | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let attachedShell: NimiShellElement | null = null;
    let boundViewKey: string | undefined;
    let boundScope: AbortSignal | undefined;

    const syncFromShell = (shell: NimiShellElement) => {
      if (controller.signal.aborted) return;
      const snapshot = shell.snapshot;
      const view = deriveWebView(snapshot, boundViewKey);
      const scope = view?.scope;
      if (boundViewKey !== view?.viewKey) {
        resetParentOSBootstrapState();
        boundViewKey = view?.viewKey;
      }
      if (boundScope !== scope?.signal) {
        boundScope = scope?.signal;
        webStorage.bindScope(scope ? { assets: scope.client.storage.assets, signal: scope.signal } : null);
      }
      setWebView(view);
    };

    const onShellEvent = () => {
      if (attachedShell) {
        syncFromShell(attachedShell);
      }
    };

    void waitForNimiShell({ signal: controller.signal })
      .then((shell) => {
        if (controller.signal.aborted) return;
        attachedShell = shell;
        shell.addEventListener('nimi:state-change', onShellEvent);
        shell.addEventListener('nimi:scope-change', onShellEvent);
        shell.addEventListener('nimi:disconnected', onShellEvent);
        shell.addEventListener('nimi:revoked', onShellEvent);
        syncFromShell(shell);
      })
      .catch(() => {
        // Host shell wait aborted or timed out; host shell surfaces its own gate/error state.
      });

    return () => {
      controller.abort();
      if (attachedShell) {
        attachedShell.removeEventListener('nimi:state-change', onShellEvent);
        attachedShell.removeEventListener('nimi:scope-change', onShellEvent);
        attachedShell.removeEventListener('nimi:disconnected', onShellEvent);
        attachedShell.removeEventListener('nimi:revoked', onShellEvent);
        attachedShell = null;
      }
      webStorage.bindScope(null);
    };
  }, [webStorage]);

  if (!webView) {
    return null;
  }

  return (
    <ParentOSWebView.Provider key={webView.viewKey} value={webView}>
      <App />
    </ParentOSWebView.Provider>
  );
}

function mountParentOSWeb() {
  installParentosGlobalErrorLogging();
  const webStorage = createParentOSWebStorageController();
  bindParentOSShellCommandExecutor(webStorage.executor);

  const root = createRoot(document.getElementById('root')!);
  root.render(
    <StrictMode>
      <WebTheme>
        <ParentOSWebShellRoot webStorage={webStorage} />
      </WebTheme>
    </StrictMode>,
  );

  return () => {
    root.unmount();
    webStorage.reset();
    bindParentOSShellCommandExecutor(null);
    resetParentOSBootstrapState();
  };
}

const dispose = mountParentOSWeb();
if (import.meta.hot) {
  import.meta.hot.dispose(dispose);
}
