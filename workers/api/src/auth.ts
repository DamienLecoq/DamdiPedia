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
