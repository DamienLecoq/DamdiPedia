// Settings the tests read from the environment (Vitest exposes it as import.meta.env).
interface ImportMetaEnv {
  /** Local Supabase, given by `npm run test:integration`. */
  readonly SUPABASE_TEST_URL?: string;
  readonly SUPABASE_TEST_PUBLISHABLE_KEY?: string;
  readonly SUPABASE_TEST_SECRET_KEY?: string;
  /** Real Gemini, for the evaluations only (`npm run eval:librarian`, `eval:setup`, `eval:entry`). */
  readonly GEMINI_API_KEY?: string;
  readonly GEMINI_MODEL?: string;
  /** File that marks the quota of the day as used up, for the evaluations of one CI job. */
  readonly GEMINI_QUOTA_FLAG?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
