import type { Session } from '@supabase/supabase-js';
import { createContext, useContext } from 'react';

export type AuthState =
  { status: 'loading' } | { status: 'signed-out' } | { status: 'signed-in'; session: Session };

export const AuthContext = createContext<AuthState>({ status: 'loading' });

export function useAuth(): AuthState {
  return useContext(AuthContext);
}

/** Whose data this browser keeps: the account signed in, or nobody's. */
export function useUserId(): string {
  const auth = useAuth();
  return auth.status === 'signed-in' ? auth.session.user.id : 'anonymous';
}
