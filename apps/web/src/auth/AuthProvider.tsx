import type { Session } from '@supabase/supabase-js';
import { onlineManager, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { isOnline } from '../pwa/online';
import { useServices } from '../services';
import { AuthContext, type AuthState } from './auth-context';

/** Without a network, the session kept in this browser says who is signed in. */
function offlineState(stored: Session | null): AuthState {
  return !isOnline() && stored ? { status: 'signed-in', session: stored } : { status: 'loading' };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const { supabase, storedSession } = useServices();
  const queryClient = useQueryClient();
  // Offline, Supabase tries to refresh an expired session for a while before giving up: the app
  // opens at once on the kept one instead.
  const [state, setState] = useState<AuthState>(() => offlineState(storedSession()));

  useEffect(() => {
    let userId: string | undefined = storedSession()?.user.id;
    // Fires once at subscription with the stored session, then on every sign-in, refresh or sign-out.
    const { data } = supabase.auth.onAuthStateChange((_event, refreshed) => {
      // An access token that could not be refreshed (no network) gives no session, but the one
      // kept in this browser is still the account's: the capture works offline (step 9), and the
      // base checks it again once the network is back. A sign-out removes it first.
      const session = refreshed ?? storedSession();
      // Nothing read for one account may show up for the next one, even after a switch of
      // account in another tab.
      if (session?.user.id !== userId) {
        userId = session?.user.id;
        queryClient.clear();
      }
      setState(session ? { status: 'signed-in', session } : { status: 'signed-out' });
    });
    return () => data.subscription.unsubscribe();
  }, [supabase, queryClient, storedSession]);

  // The same, once the app finds out that the network it was opened on does not answer.
  useEffect(
    () =>
      onlineManager.subscribe((online) => {
        if (online) return;
        setState((current) =>
          current.status === 'loading' ? offlineState(storedSession()) : current,
        );
      }),
    [storedSession],
  );

  return <AuthContext value={state}>{children}</AuthContext>;
}
