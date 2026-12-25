import type { Session } from '@supabase/supabase-js';
import { createContext, useContext } from 'react';
import type { Repo } from './data/repo';
import type { ApiClient } from './lib/api';
import type { ConnectorClient } from './lib/connector';
import type { AppSupabaseClient } from './lib/supabase';

export interface Services {
  supabase: AppSupabaseClient;
  api: ApiClient;
  repo: Repo;
  connector: ConnectorClient;
  /** The session kept in this browser, read without a network (step 9). */
  storedSession: () => Session | null;
}

export const ServicesContext = createContext<Services | null>(null);

export function useServices(): Services {
  const services = useContext(ServicesContext);
  if (!services) throw new Error('ServicesContext manquant');
  return services;
}
