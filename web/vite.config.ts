import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import basicSsl from '@vitejs/plugin-basic-ssl';

export default defineConfig({
  base: './', // relative, so it works from any address, e.g. https://name.github.io/repo/
  // HTTPS=1 serves a self-signed https address so the live camera works on a phone during testing.
  plugins: [...(process.env.HTTPS ? [basicSsl()] : []), react(), VitePWA({
    registerType: 'autoUpdate',
    workbox: { globPatterns: ['**/*.{js,css,html,json,bin,png,svg}'], maximumFileSizeToCacheInBytes: 12 * 1024 * 1024 },
    manifest: { name: 'Markaz Dashboard', short_name: 'Markaz', start_url: './', scope: './', display: 'standalone',
      background_color: '#F4F6F3', theme_color: '#1B6B50', icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }] },
  })],
});
