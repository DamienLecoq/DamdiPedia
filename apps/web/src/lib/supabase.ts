import type { Database, WebEnv } from '@damdipedia/shared';
import { createClient } from '@supabase/supabase-js';

export function createSupabase(env: WebEnv) {
  return createClient<Database>(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });
}

export type AppSupabaseClient = ReturnType<typeof createSupabase>;
