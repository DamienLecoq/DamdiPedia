/// <reference types="vite-plugin-pwa/vanillajs" />

/** The commit of this build and its date (vite.config.ts). */
declare const __APP_VERSION__: { id: string; date: string };

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
