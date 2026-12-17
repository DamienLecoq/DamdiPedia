import type { WebEnv } from '@damdipedia/shared';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './App';
import { ConfigErrorScreen } from './components/ConfigErrorScreen';
import { createSupabaseRepo } from './data/supabase-repo';
import { loadEnv } from './env';
import { createApiClient } from './lib/api';
import { createConnectorClient } from './lib/connector';
import { startPwa } from './pwa/register';
import { createSupabase } from './lib/supabase';
import type { Services } from './services';

// Created once, outside React: in development React renders twice, and a second Supabase
// client would compete with the first for the session.
function createServices(env: WebEnv): Services {
  const supabase = createSupabase(env);
  return {
    supabase,
    api: createApiClient(env, supabase),
    repo: createSupabaseRepo(supabase),
    connector: createConnectorClient(env, supabase),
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
