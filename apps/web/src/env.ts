import { ConfigError, parseConfig, webEnvSchema, type WebEnv } from '@damdipedia/shared';

export type EnvState = { ok: true; env: WebEnv } | { ok: false; problems: readonly string[] };

/** Reads the build-time variables. A missing one is reported on screen, never papered over. */
export function loadEnv(raw: unknown = import.meta.env): EnvState {
  try {
    return { ok: true, env: parseConfig(webEnvSchema, raw, 'web') };
  } catch (error) {
    if (error instanceof ConfigError) return { ok: false, problems: error.problems };
    throw error;
  }
}
