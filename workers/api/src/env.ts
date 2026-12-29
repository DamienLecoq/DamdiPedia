/** Bindings of the `api` Worker. String values are validated at runtime by `apiEnvSchema`. */
export interface Env {
  SUPABASE_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
  ALLOWED_ORIGINS?: string;
  GEMINI_MODEL?: string;
  GEMINI_API_KEY?: string;
  /** A Worker secret: reads YouTube playlists (step 4 lot 3). */
  YOUTUBE_API_KEY?: string;
  /** A Worker secret: encrypts the users' GitHub tokens (step 10). */
  REPO_TOKEN_KEY?: string;
  /** A Worker secret: signs the links to the stored files (lot added on 2026-12-29). */
  FILE_URL_KEY?: string;
  /** The stored files of the entries: the R2 bucket damdipedia-fichiers. */
  FILES?: R2Bucket;
  /** The file routes, per user. */
  FILES_RATE_LIMITER?: RateLimit;
  AI_RATE_LIMITER: RateLimit;
  /** The connector for Claude (/mcp), per user. */
  MCP_RATE_LIMITER: RateLimit;
}
