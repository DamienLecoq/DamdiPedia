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
  AI_RATE_LIMITER: RateLimit;
  /** The connector for Claude (/mcp), per user. */
  MCP_RATE_LIMITER: RateLimit;
}
