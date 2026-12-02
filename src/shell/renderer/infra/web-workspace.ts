import { createContext, useContext } from 'react';
import type { NimiAppWebView } from '@nimiplatform/kit/auth/app';

/** Undefined on Desktop; a retained Web view temporarily has no Runtime scope. */
export const ParentOSWebView = createContext<NimiAppWebView | undefined>(undefined);
export function useParentOSWebView() {
  return useContext(ParentOSWebView);
}
