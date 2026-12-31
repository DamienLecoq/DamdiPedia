/// <reference types="vitest/config" />
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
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

/**
 * The files only the Notation block's readers need (abcjs, KaTeX, Mermaid: about 3 MB), found once
 * the bundle is written: they are left out of what the installed app downloads ahead, and kept the
 * first time a notation needs them.
 */
const notationOnly = new Set<string>();

function findNotationFiles(): Plugin {
  return {
    name: 'find-notation-files',
    apply: 'build',
    generateBundle(_, bundle) {
      const chunks = Object.values(bundle).flatMap((file) => (file.type === 'chunk' ? [file] : []));
      const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
      const isRoot = (name: string) =>
        /\/src\/blocks\/notation\//.test(byName.get(name)?.facadeModuleId ?? '');
      const reach = (starts: string[], skip: (name: string) => boolean) => {
        const seen = new Set<string>();
        const todo = [...starts];
        while (todo.length > 0) {
          const name = todo.pop()!;
          if (seen.has(name) || skip(name)) continue;
          seen.add(name);
          const chunk = byName.get(name);
          if (chunk) todo.push(...chunk.imports, ...chunk.dynamicImports);
        }
        return seen;
      };
      const app = reach(
        chunks.filter((chunk) => chunk.isEntry).map((chunk) => chunk.fileName),
        isRoot,
      );
      const notation = reach(chunks.map((chunk) => chunk.fileName).filter(isRoot), () => false);
      notationOnly.clear();
      for (const name of notation) {
        if (app.has(name)) continue;
        notationOnly.add(name);
        for (const css of byName.get(name)?.viteMetadata?.importedCss ?? []) notationOnly.add(css);
      }
    },
  };
}

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(appVersion()) },
  plugins: [
    react(),
    tailwindcss(),
    findNotationFiles(),
    // Installable app (spec 11 and 14): a manifest, and a service worker that keeps the shell of
    // the app (pages, scripts, styles, icons) to open it at once. The data read is kept by the app
    // itself (IndexedDB, step 9). A new version waits until the person accepts it (UpdateBanner),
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
        // "Partager" → DamdiPedia from another app, on Android (step 8, lot 3): pages/SharePage.
        // Photos and files too (step 12, lot 2): the share comes as a form, that the service
        // worker receives (public/share-target.js).
        share_target: {
          action: '/partager',
          method: 'POST',
          enctype: 'multipart/form-data',
          params: {
            title: 'title',
            text: 'text',
            url: 'url',
            files: [
              {
                name: 'files',
                // The types a capture takes (ADDED_FILE_KINDS in packages/shared/src/files.ts).
                accept: [
                  'image/*',
                  'application/pdf',
                  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
                  'text/plain',
                  'text/markdown',
                  '.pdf',
                  '.pptx',
                  '.txt',
                  '.md',
                ],
              },
            ],
          },
        },
        shortcuts: [
          { name: 'Chercher', url: '/chercher' },
          { name: 'Journal', url: '/journal' },
          { name: 'À ranger', url: '/a-ranger' },
        ],
      },
      workbox: {
        // Receives a share with photos or files (step 12, lot 2).
        importScripts: ['/share-target.js'],
        // The shell, the Latin Nunito, and the reader of HEIC photos (libheif, 1.5 MB): a phone
        // may join its first one without a network. PDF reading (2 MB) and the Japanese font (129
        // files) are kept the first time they are used.
        globPatterns: [
          '**/*.{js,css,html,svg,png,webmanifest}',
          'assets/nunito-latin-wght-normal-*.woff2',
          'assets/libheif-*.wasm',
        ],
        globIgnores: ['**/pdf-*.js', '**/pdf.worker*'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        manifestTransforms: [
          (entries) => ({ manifest: entries.filter((entry) => !notationOnly.has(entry.url)) }),
        ],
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
