import { createContext, useContext } from 'react';
import type { NimiAppView } from '@nimiplatform/app-shell';

/** Undefined on Desktop; a retained Web view temporarily has no Runtime scope. */
export const ParentOSWebView = createContext<NimiAppView | undefined>(undefined);
export function useParentOSWebView() {
  return useContext(ParentOSWebView);
}
