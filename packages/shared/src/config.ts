import { z } from 'zod';

/**
 * Raised when required configuration is missing or invalid (spec 8.1: explicit error, never a
 * silent fallback). It names the variables, never their values.
 */
export class ConfigError extends Error {
  readonly problems: readonly string[];

  constructor(scope: string, problems: readonly string[]) {
    super(`Configuration ${scope} manquante ou invalide : ${problems.join(', ')}`);
    this.name = 'ConfigError';
    this.problems = problems;
  }
}

const requiredString = z.string().trim().min(1);

const httpUrl = z.url({ protocol: /^https?$/ }).transform((value) => value.replace(/\/+$/, ''));

/** Scheme, host and optional port, without path or trailing slash. */
const ORIGIN_PATTERN = /^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/i;

/** Comma-separated list of exact origins, e.g. "https://app.example.com,http://localhost:5173". */
const originList = z
  .string()
  .trim()
  .min(1)
  .transform((value, context) => {
    const origins = value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    if (origins.length === 0 || !origins.every((origin) => ORIGIN_PATTERN.test(origin))) {
      context.addIssue({ code: 'custom', message: 'Origine invalide' });
      return z.NEVER;
    }
    return origins;
  });

/** Variables read by the front at build time. Only public values (spec 11). */
export const webEnvSchema = z.object({
  VITE_SUPABASE_URL: httpUrl,
  VITE_SUPABASE_PUBLISHABLE_KEY: requiredString,
  VITE_API_URL: httpUrl,
});
export type WebEnv = z.infer<typeof webEnvSchema>;

/** Variables and secrets of the `api` Worker. */
export const apiEnvSchema = z.object({
  SUPABASE_URL: httpUrl,
  SUPABASE_PUBLISHABLE_KEY: requiredString,
  ALLOWED_ORIGINS: originList,
  GEMINI_API_KEY: requiredString,
  GEMINI_MODEL: requiredString,
  /** Reads YouTube playlists (step 4 lot 3); without it, the import says it is unavailable. */
  YOUTUBE_API_KEY: z.string().trim().min(1).optional(),
  /**
   * Encrypts the users' GitHub tokens (step 10): 32 random bytes in base64. Without it, private
   * repos cannot be read.
   */
  REPO_TOKEN_KEY: z.string().trim().min(1).optional(),
  /**
   * Signs the links to the stored files (R2, lot added on 2026-12-29): 32 random bytes in base64.
   * Without it, files cannot be opened from a link.
   */
  FILE_URL_KEY: z.string().trim().min(16).optional(),
});
export type ApiConfig = z.infer<typeof apiEnvSchema>;

export function parseConfig<Schema extends z.ZodType>(
  schema: Schema,
  raw: unknown,
  scope: string,
): z.infer<Schema> {
  const result = schema.safeParse(raw);
  if (!result.success) {
    const names = result.error.issues.map((issue) => String(issue.path[0] ?? '?'));
    throw new ConfigError(scope, [...new Set(names)]);
  }
  return result.data;
}
