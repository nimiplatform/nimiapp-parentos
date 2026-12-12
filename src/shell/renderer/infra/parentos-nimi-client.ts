import { useSyncExternalStore } from 'react';
import { getNimiShell, type NimiAppScope } from '@nimiplatform/app-shell';

export type ParentOSNimiClient = NimiAppScope['client'];

function currentScope(): NimiAppScope | null {
  const scope = getNimiShell()?.scope;
  return scope && !scope.signal.aborted ? scope : null;
}

function subscribeToScope(notify: () => void) {
  document.addEventListener('nimi:scope-change', notify);
  return () => document.removeEventListener('nimi:scope-change', notify);
}

export function useParentOSScope() {
  return useSyncExternalStore(subscribeToScope, currentScope);
}

export function hasParentOSNimiClient(): boolean {
  return currentScope() !== null;
}

export function getParentOSNimiClient(): ParentOSNimiClient {
  const scope = currentScope();
  if (!scope) {
    throw Object.assign(new Error('ParentOS is disconnected from Nimi.'), {
      reasonCode: 'runtime-disconnected',
    });
  }
  return scope.client;
}
