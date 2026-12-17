import type { ApiConfig } from '@damdipedia/shared';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface AuthUser {
  id: string;
}

let cached: { key: string; client: SupabaseClient } | undefined;

function supabaseFor(config: ApiConfig): SupabaseClient {
  const key = `${config.SUPABASE_URL}|${config.SUPABASE_PUBLISHABLE_KEY}`;
  if (cached?.key !== key) {
    const client = createClient(config.SUPABASE_URL, config.SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    cached = { key, client };
  }
  return cached.client;
}

/**
 * Verifies a Supabase access token. With asymmetric signing keys the check is local (JWKS, cached
 * per isolate); with a legacy shared secret, supabase-js asks the Auth server.
 */
export async function verifySupabaseToken(
  token: string,
  config: ApiConfig,
): Promise<AuthUser | null> {
  const { data, error } = await supabaseFor(config).auth.getClaims(token);
  if (error || !data) return null;
  const { claims } = data;
  if (claims.role !== 'authenticated' || typeof claims.sub !== 'string' || !claims.sub) {
    return null;
  }
  if (claims.iss !== `${config.SUPABASE_URL}/auth/v1`) return null;
  return { id: claims.sub };
}

/**
 * Verifies a token Claude got from the OAuth server of Supabase Auth (spec 9): the user's token,
 * given to an OAuth client (claim client_id). The Auth server is asked too, so that an access
 * removed in the settings (its session deleted) stops at once, not when the token expires.
 */
export async function verifyMcpToken(token: string, config: ApiConfig): Promise<AuthUser | null> {
  const supabase = supabaseFor(config);
  const { data, error } = await supabase.auth.getClaims(token);
  if (error || !data) return null;
  const { claims } = data;
  if (claims.role !== 'authenticated' || typeof claims.sub !== 'string' || !claims.sub) {
    return null;
  }
  if (claims.iss !== `${config.SUPABASE_URL}/auth/v1`) return null;
  const clientId: unknown = (claims as Record<string, unknown>).client_id;
  if (typeof clientId !== 'string' || clientId === '') return null;
  const { data: current, error: userError } = await supabase.auth.getUser(token);
  if (userError || current.user.id !== claims.sub) return null;
  return { id: claims.sub };
}
