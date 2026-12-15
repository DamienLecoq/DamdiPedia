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
  /** The model benchmark (`npm run bench`): models and cases to run, and where to write the results. */
  readonly BENCH_MODELS?: string;
  readonly BENCH_CASES?: string;
  readonly BENCH_REPEATS?: string;
  readonly BENCH_SPACING_MS?: string;
  readonly BENCH_OUT?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
