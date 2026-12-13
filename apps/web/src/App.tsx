import type { WebEnv } from '@damdipedia/shared';
import { useState } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { AuthProvider } from './auth/AuthProvider';
import { RequireAuth } from './auth/RequireAuth';
import { AppLayout } from './components/AppLayout';
import { createApiClient } from './lib/api';
import { createSupabase } from './lib/supabase';
import { JournalPage } from './pages/JournalPage';
import { LoginPage } from './pages/LoginPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { SearchPage } from './pages/SearchPage';
import { SettingsPage } from './pages/SettingsPage';
import { TodayPage } from './pages/TodayPage';
import { ServicesContext, type Services } from './services';

const router = createBrowserRouter([
  { path: '/connexion', element: <LoginPage /> },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { index: true, element: <TodayPage /> },
          { path: 'journal', element: <JournalPage /> },
          { path: 'chercher', element: <SearchPage /> },
          { path: 'reglages', element: <SettingsPage /> },
        ],
      },
    ],
  },
  { path: '*', element: <NotFoundPage /> },
]);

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
