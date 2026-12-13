import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { useServices } from '../services';
import { AuthContext, type AuthState } from './auth-context';

export function AuthProvider({ children }: { children: ReactNode }) {
  const { supabase } = useServices();
  const queryClient = useQueryClient();
  const [state, setState] = useState<AuthState>({ status: 'loading' });

  useEffect(() => {
    let userId: string | undefined;
    // Fires once at subscription with the stored session, then on every sign-in, refresh or sign-out.
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      // Nothing read for one account may show up for the next one, even after a switch of
      // account in another tab.
      if (session?.user.id !== userId) {
        userId = session?.user.id;
        queryClient.clear();
      }
      setState(session ? { status: 'signed-in', session } : { status: 'signed-out' });
    });
    return () => data.subscription.unsubscribe();
  }, [supabase, queryClient]);

  return <AuthContext value={state}>{children}</AuthContext>;
}
