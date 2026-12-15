/// <reference types="vitest/config" />
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

/** The commit the app is built from, shown in the settings: which version a window runs. */
function appVersion() {
  try {
    const [id = '', date = ''] = execSync('git log -1 --format=%h%n%cI', { encoding: 'utf8' })
      .trim()
      .split('\n');
    return { id, date };
  } catch {
    return { id: 'locale', date: '' };
  }
}

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(appVersion()) },
  plugins: [
    react(),
    tailwindcss(),
    // Installable app (spec 11 and 14): a manifest, and a service worker that keeps the shell of
    // the app (pages, scripts, styles, icons) to open it at once. The data stays online: offline
    // use comes later (spec 16). A new version waits until the person accepts it (UpdateBanner),
    // so that a page being edited is never reloaded under their feet.
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        id: '/',
        name: 'DamdiPedia',
        short_name: 'DamdiPedia',
        description: 'Ton journal de bord intelligent : ce que tu fais, ce que tu apprends.',
        lang: 'fr',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        // A shortcut brings the open window forward (pwa/launch.ts) instead of opening another.
        launch_handler: { client_mode: ['focus-existing', 'auto'] },
        background_color: '#0f1419',
        theme_color: '#0f1419',
        icons: [
          { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          {
            src: '/maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
        shortcuts: [
          { name: 'Chercher', url: '/chercher' },
          { name: 'Journal', url: '/journal' },
          { name: 'À ranger', url: '/a-ranger' },
        ],
      },
      workbox: {
        // The shell, and the Latin Nunito. PDF reading (2 MB) and the Japanese font (129 files)
        // are kept the first time they are used.
        globPatterns: [
          '**/*.{js,css,html,svg,png,webmanifest}',
          'assets/nunito-latin-wght-normal-*.woff2',
        ],
        globIgnores: ['**/pdf-*.js', '**/pdf.worker*'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        navigateFallback: '/index.html',
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            // Built files have their hash in their name: one never changes.
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/assets/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'assets',
              expiration: { maxEntries: 300, maxAgeSeconds: 60 * 60 * 24 * 90 },
            },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    // One React in the bundle, even if npm installs a second copy elsewhere in the monorepo: an
    // element from another copy crashes the render (React error 525).
    dedupe: ['react', 'react-dom'],
  },
  build: {
    sourcemap: false,
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./test/setup.ts'],
  },
});
