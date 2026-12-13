import type { WebEnv } from '@damdipedia/shared';
import { useState } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { AuthProvider } from './auth/AuthProvider';
import { createApiClient } from './lib/api';
import { createSupabase } from './lib/supabase';
import { routes } from './routes';
import { ServicesContext, type Services } from './services';

const router = createBrowserRouter(routes);

export function App({ env }: { env: WebEnv }) {
  const [services] = useState<Services>(() => {
    const supabase = createSupabase(env);
    return { supabase, api: createApiClient(env, supabase) };
  });

  return (
    <ServicesContext value={services}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </ServicesContext>
  );
}
