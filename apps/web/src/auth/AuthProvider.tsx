import { useEffect, useState, type ReactNode } from 'react';
import { useServices } from '../services';
import { AuthContext, type AuthState } from './auth-context';

export function AuthProvider({ children }: { children: ReactNode }) {
  const { supabase } = useServices();
  const [state, setState] = useState<AuthState>({ status: 'loading' });

  useEffect(() => {
    // Fires once at subscription with the stored session, then on every sign-in, refresh or sign-out.
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setState(session ? { status: 'signed-in', session } : { status: 'signed-out' });
    });
    return () => data.subscription.unsubscribe();
  }, [supabase]);

  return <AuthContext value={state}>{children}</AuthContext>;
}
