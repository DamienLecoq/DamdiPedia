import type { Session } from '@supabase/supabase-js';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { AuthContext, type AuthState } from '../src/auth/auth-context';
import { createMemoryRepo } from '../src/data/memory-repo';
import type { Repo } from '../src/data/repo';
import { routes } from '../src/routes';
import { ServicesContext, type Services } from '../src/services';

export const signedIn: AuthState = {
  status: 'signed-in',
  session: { user: { id: 'user-a', email: 'a@example.test' } } as unknown as Session,
};

/** A fresh in-memory account, with its system types like a real one. */
export function newRepo(): Repo {
  return createMemoryRepo({ systemTypes: true });
}

/** Renders the whole app at `path`, signed in, on an in-memory repo. */
export function renderApp(path: string, repo: Repo = newRepo()) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  // The screens under test only talk to the repo.
  const services = { repo, supabase: {}, api: {} } as unknown as Services;
  const user = userEvent.setup();

  render(
    <ServicesContext value={services}>
      <QueryClientProvider client={queryClient}>
        <AuthContext value={signedIn}>
          <RouterProvider router={router} />
        </AuthContext>
      </QueryClientProvider>
    </ServicesContext>,
  );
  return { repo, router, user, queryClient };
}
