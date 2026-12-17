/** Bindings of the `api` Worker. String values are validated at runtime by `apiEnvSchema`. */
export interface Env {
  SUPABASE_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
  ALLOWED_ORIGINS?: string;
  GEMINI_MODEL?: string;
  GEMINI_API_KEY?: string;
  AI_RATE_LIMITER: RateLimit;
  /** The connector for Claude (/mcp), per user. */
  MCP_RATE_LIMITER: RateLimit;
}
