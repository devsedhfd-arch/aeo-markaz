import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { existsSync, readFileSync } from 'node:fs';

/** Per-build settings live in env/<mode>.env (production = the AEO site, dreamland = the CMO site). Real environment variables win. */
function loadModeEnv(mode: string) {
  const f = `env/${mode}.env`;
  if (!existsSync(f)) return;
  for (const line of readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
    if (!m || process.env[m[1]] !== undefined) continue;
    let v = m[2].trim();
    if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1).replace(/\\n/g, '\n');
    process.env[m[1]] = v;
  }
}

export default defineConfig(({ mode }) => {
  loadModeEnv(mode);
  return {
  base: './', // relative, so it works from any address, e.g. https://name.github.io/repo/
  // HTTPS=1 serves a self-signed https address so the live camera works on a phone during testing.
  plugins: [...(process.env.HTTPS ? [basicSsl()] : []), react(), VitePWA({
    registerType: 'autoUpdate',
    workbox: { navigateFallbackDenylist: [/\/dreamland\//], globPatterns: ['**/*.{js,css,html,json,bin,png,svg}'], maximumFileSizeToCacheInBytes: 12 * 1024 * 1024 },
    manifest: { name: process.env.VITE_APP_NAME || 'Markaz Dashboard', short_name: process.env.VITE_APP_SHORT || 'Markaz', start_url: './', scope: './', display: 'standalone',
      background_color: '#F4F6F3', theme_color: '#1B6B50', icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }] },
  })],
};
});
