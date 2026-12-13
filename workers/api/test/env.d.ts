// Settings the tests read from the environment (Vitest exposes it as import.meta.env).
interface ImportMetaEnv {
  /** Local Supabase, given by `npm run test:integration`. */
  readonly SUPABASE_TEST_URL?: string;
  readonly SUPABASE_TEST_PUBLISHABLE_KEY?: string;
  readonly SUPABASE_TEST_SECRET_KEY?: string;
  /** Real Gemini, for the evaluations only (`npm run eval:librarian`, `npm run eval:setup`). */
  readonly GEMINI_API_KEY?: string;
  readonly GEMINI_MODEL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
