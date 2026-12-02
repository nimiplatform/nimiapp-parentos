import { type ReactNode, useSyncExternalStore } from 'react';
import { NimiThemeProvider } from '@nimiplatform/kit/ui';

const darkMode = window.matchMedia('(prefers-color-scheme: dark)');
function subscribeTheme(onChange: () => void) {
  darkMode.addEventListener('change', onChange);
  return () => darkMode.removeEventListener('change', onChange);
}
export function WebTheme({ children }: { children: ReactNode }) {
  const dark = useSyncExternalStore(subscribeTheme, () => darkMode.matches);
  return <NimiThemeProvider accentPack="nimi-accent" scheme={dark ? 'dark' : 'light'}>{children}</NimiThemeProvider>;
}
