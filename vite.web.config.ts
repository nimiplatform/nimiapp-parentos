import path from 'node:path';
import { defineConfig, loadEnv, mergeConfig, type PluginOption } from 'vite';
import { nimiAppVitePlugin } from '@nimiplatform/app-tools/vite';
import base from './vite.config.js';

function stripPlugin(plugins: PluginOption[] | undefined, name: string): PluginOption[] {
  if (!Array.isArray(plugins)) return [];
  return plugins.filter((plugin) => !(plugin && typeof plugin === 'object' && 'name' in plugin && plugin.name === name));
}

export default defineConfig((configEnv) => {
  const { mode } = configEnv;
  const resolvedBase = typeof base === 'function' ? base(configEnv) : base;
  const webOutDir = path.resolve(import.meta.dirname, 'dist-web');
  const baseWithoutNimiPlugin = {
    ...resolvedBase,
    plugins: stripPlugin(resolvedBase.plugins, 'nimi-app'),
  };
  return mergeConfig(baseWithoutNimiPlugin, {
    // The Vite dependency scanner reads HTML before transformIndexHtml swaps the native entry.
    optimizeDeps: { entries: ['main.web.tsx'] },
    cacheDir: path.resolve(import.meta.dirname, 'node_modules/.vite/web'),
    plugins: [
      nimiAppVitePlugin({
        root: import.meta.dirname,
        env: { ...loadEnv(mode, import.meta.dirname, ''), ...process.env },
        release: mode === 'web-release',
        credentialMode: 'same-origin-cookie',
      }),
      {
        name: 'parentos-web-entry',
        transformIndexHtml: {
          order: 'pre' as const,
          handler: (html: string) => html.replace('./main.tsx', './main.web.tsx'),
        },
      },
    ],
    build: {
      outDir: webOutDir,
      sourcemap: false,
    },
  });
});
