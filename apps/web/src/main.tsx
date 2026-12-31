import type { WebEnv } from '@damdipedia/shared';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './App';
import { ConfigErrorScreen } from './components/ConfigErrorScreen';
import { createFileApi } from './data/file-api';
import { createSupabaseRepo } from './data/supabase-repo';
import { loadEnv } from './env';
import { createApiClient } from './lib/api';
import { createConnectorClient } from './lib/connector';
import { followNetwork } from './pwa/online';
import { startPwa } from './pwa/register';
import { authStorageKey, createSupabase, readStoredSession } from './lib/supabase';
import type { Services } from './services';

// Created once, outside React: in development React renders twice, and a second Supabase
// client would compete with the first for the session.
function createServices(env: WebEnv): Services {
  const supabase = createSupabase(env, followNetwork(env));
  const files = createFileApi(
    env.VITE_API_URL,
    async () => (await supabase.auth.getSession()).data.session?.access_token ?? null,
  );
  return {
    supabase,
    api: createApiClient(env, supabase),
    repo: createSupabaseRepo(supabase, files),
    connector: createConnectorClient(env, supabase),
    storedSession: () => readStoredSession(authStorageKey(env.VITE_SUPABASE_URL)),
  };
}

const container = document.getElementById('root');
if (!container) throw new Error('Élément #root introuvable');

const envState = loadEnv();
startPwa();

createRoot(container).render(
  <StrictMode>
    {envState.ok ? (
      <App services={createServices(envState.env)} />
    ) : (
      <ConfigErrorScreen problems={envState.problems} />
    )}
  </StrictMode>,
);
