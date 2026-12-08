import { createNimiClient, type NimiAppRuntimeClient } from '@nimiplatform/sdk';
import type { NimiCurrentUserDisplay, NimiLocalAppClient } from '@nimiplatform/sdk/app';
import type { NimiAppSession, NimiAppSessionSnapshot, NimiShellElement } from '@nimiplatform/app-shell';
import {
  createNimiLocalAppStandardShellSurface,
  hasNimiShellRuntime,
} from '../bridge/index.js';

export type ParentOSNimiClient = NimiLocalAppClient | NimiAppRuntimeClient;

let parentOSNimiClient: NimiLocalAppClient | null = null;
let parentOSWebSession: NimiAppSession | null = null;
let parentOSWebShell: NimiShellElement | null = null;
let parentOSWebMode = false;

export function setParentOSNimiClient(client: NimiLocalAppClient | null): void {
  parentOSNimiClient = client;
}

export function setParentOSWebMode(enabled: boolean): void {
  parentOSWebMode = enabled;
}

export function bindParentOSWebSession(session: NimiAppSession | null): void {
  parentOSWebSession = session;
  if (session !== null) {
    parentOSWebMode = true;
  }
}

export function bindParentOSWebShell(shell: NimiShellElement | null): void {
  parentOSWebShell = shell;
  parentOSWebSession = shell?.session ?? null;
  if (shell !== null) {
    parentOSWebMode = true;
  }
}

export function getParentOSWebSession(): NimiAppSession | null {
  return parentOSWebShell?.session ?? parentOSWebSession;
}

export function getParentOSWebSnapshot(): NimiAppSessionSnapshot | null {
  if (parentOSWebShell) {
    return parentOSWebShell.snapshot;
  }
  return parentOSWebSession?.getSnapshot() ?? null;
}

export function isParentOSWebMode(): boolean {
  return parentOSWebMode || parentOSWebShell !== null || parentOSWebSession !== null;
}

export function hasParentOSNimiClient(): boolean {
  if (isParentOSWebMode()) {
    const snapshot = getParentOSWebSnapshot();
    const runtime = snapshot?.runtime;
    return runtime?.status === 'connected' && !runtime.scope.signal.aborted;
  }
  return parentOSNimiClient !== null;
}

export function getParentOSNimiClient(): ParentOSNimiClient {
  if (isParentOSWebMode()) {
    const snapshot = getParentOSWebSnapshot();
    const runtime = snapshot?.runtime;
    if (!runtime || runtime.status !== 'connected') {
      throw Object.assign(
        new Error('ParentOS Web session is not connected to a primary PC Runtime.'),
        { reasonCode: 'runtime-disconnected' },
      );
    }
    runtime.scope.signal.throwIfAborted();
    return runtime.scope.client;
  }
  if (!parentOSNimiClient) {
    throw new Error('ParentOS Nimi client is not initialized. Run bootstrap before using Runtime surfaces.');
  }
  return parentOSNimiClient;
}

export async function getParentOSCurrentUser(): Promise<NimiCurrentUserDisplay | null> {
  if (isParentOSWebMode()) {
    const identity = getParentOSWebSnapshot()?.identity;
    if (!identity || identity.status !== 'signed-in' || !identity.user) {
      return null;
    }
    return {
      displayName: identity.user.displayName,
      handle: identity.user.handle ?? '',
      avatarUrl: identity.user.avatarUrl ?? null,
    };
  }
  if (!parentOSNimiClient) {
    return null;
  }
  return await parentOSNimiClient.currentUser.get();
}

export function subscribeParentOSSessionInvalidated(listener: () => void): () => void {
  if (isParentOSWebMode()) {
    const readKey = () => {
      const snapshot = getParentOSWebSnapshot();
      if (!snapshot) return '|';
      const identityKey = snapshot.identity.status === 'signed-in' ? snapshot.identity.viewKey : '';
      const runtimeKey = snapshot.runtime.status === 'connected' ? snapshot.runtime.scope.viewKey : '';
      return `${identityKey}|${runtimeKey}`;
    };
    let previousKey = readKey();
    const onChange = () => {
      const nextKey = readKey();
      if (nextKey !== previousKey) {
        previousKey = nextKey;
        listener();
      }
    };
    if (parentOSWebShell) {
      const shell = parentOSWebShell;
      shell.addEventListener('nimi:state-change', onChange);
      shell.addEventListener('nimi:revoked', onChange);
      return () => {
        shell.removeEventListener('nimi:state-change', onChange);
        shell.removeEventListener('nimi:revoked', onChange);
      };
    }
    if (parentOSWebSession) {
      return parentOSWebSession.subscribe(onChange);
    }
    return () => {};
  }
  return window.parentOSHost?.onSessionInvalidated(listener) ?? (() => {});
}

// The local-app client is a thin typed carrier over the host-injected standard
// shell. Creating it never contacts the Runtime; probing access is a separate
// call (see infra/runtime-status.ts), so app-owned hydration stays independent
// from Nimi access posture.
export function createParentOSNimiClient(): NimiLocalAppClient | null {
  if (!hasNimiShellRuntime()) {
    return null;
  }
  try {
    return createNimiClient({
      localApp: {
        standardShell: createNimiLocalAppStandardShellSurface(),
      },
    });
  } catch {
    return null;
  }
}
