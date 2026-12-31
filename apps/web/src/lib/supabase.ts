import type { Database, WebEnv } from '@damdipedia/shared';
import { createClient, type Session } from '@supabase/supabase-js';

/** Where the session is kept in this browser: Supabase's own default, named so it can be read. */
export function authStorageKey(url: string): string {
  return `sb-${new URL(url).hostname.split('.')[0]}-auth-token`;
}

/** `request`: the `fetch` its calls go through, which notices a server that does not answer. */
export function createSupabase(env: WebEnv, request: typeof fetch) {
  return createClient<Database>(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, {
    global: { fetch: request },
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      storageKey: authStorageKey(env.VITE_SUPABASE_URL),
    },
  });
}

/**
 * The session kept in this browser, its access token expired or not. Supabase removes it on a
 * sign-out or a refused refresh: while it is there, its account is the one signed in.
 */
export function readStoredSession(key: string): Session | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (typeof value !== 'object' || value === null) return null;
    const { refresh_token: refreshToken, user } = value as Record<string, unknown>;
    if (typeof refreshToken !== 'string' || typeof user !== 'object' || user === null) return null;
    if (typeof (user as Record<string, unknown>).id !== 'string') return null;
    return value as Session;
  } catch {
    return null;
  }
}

export type AppSupabaseClient = ReturnType<typeof createSupabase>;
