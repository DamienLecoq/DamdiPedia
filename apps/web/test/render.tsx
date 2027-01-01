import type { LibrarianFileResponse, ProposalInput, SessionInput } from '@damdipedia/shared';
import type { Session } from '@supabase/supabase-js';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import userEvent from '@testing-library/user-event';
import {
  createBrowserRouter,
  createMemoryRouter,
  MemoryRouter,
  RouterProvider,
  type DataRouter,
} from 'react-router';
import { vi } from 'vitest';
import { AuthContext, type AuthState } from '../src/auth/auth-context';
import { createMemoryRepo, type MemoryRepo } from '../src/data/memory-repo';
import type { Repo } from '../src/data/repo';
import { ApiError, type ApiClient } from '../src/lib/api';
import type { ConnectorClient } from '../src/lib/connector';
import { routes } from '../src/routes';
import { ServicesContext, type Services } from '../src/services';

export const signedIn: AuthState = {
  status: 'signed-in',
  session: { user: { id: 'user-a', email: 'a@example.test' } } as unknown as Session,
};

/** The network goes, or comes back. Restore the mocks after each test: it is back online. */
export function setOnline(value: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value);
  act(() => onlineManager.setOnline(value));
}

/** A fresh in-memory account, with its system types like a real one. */
export function newRepo(): MemoryRepo {
  return createMemoryRepo({ systemTypes: true });
}

/**
 * Renders the whole app at `path`, signed in, on an in-memory repo. `api`: the calls to the
 * `api` Worker the screens under test make.
 */
export function renderApp(
  path: string,
  repo: Repo = newRepo(),
  api: Partial<ApiClient> = {},
  connector: ConnectorClient = fakeConnector(),
) {
  return renderRouter(createMemoryRouter(routes, { initialEntries: [path] }), repo, api, connector);
}

/**
 * The same with the browser's own history, for what depends on the screens behind. Starts on a
 * screen with none of the app behind it. Dispose the router at the end of the test.
 */
export function renderInBrowser(path: string, repo: Repo = newRepo()) {
  window.history.pushState(null, '', path);
  return renderRouter(createBrowserRouter(routes), repo, {}, fakeConnector());
}

function renderRouter(
  router: DataRouter,
  repo: Repo,
  api: Partial<ApiClient>,
  connector: ConnectorClient,
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const services = { repo, supabase: {}, api, connector } as unknown as Services;
  const user = userEvent.setup();

  const { unmount } = render(
    <ServicesContext value={services}>
      <QueryClientProvider client={queryClient}>
        <AuthContext value={signedIn}>
          <RouterProvider router={router} />
        </AuthContext>
      </QueryClientProvider>
    </ServicesContext>,
  );
  return { repo, router, user, queryClient, unmount };
}

/** The OAuth server of Supabase Auth, played by the test: no access given yet. */
export function fakeConnector(overrides: Partial<ConnectorClient> = {}): ConnectorClient {
  return {
    url: 'https://api.example.test/mcp',
    consentRequest: () => Promise.reject(new Error('no request')),
    decide: () => Promise.reject(new Error('no request')),
    listGrants: () => Promise.resolve([]),
    revokeGrant: () => Promise.resolve(),
    leave: () => undefined,
    ...overrides,
  };
}

/** Renders one component with what the screens rely on: the repo, queries and a router. */
export function renderWithServices(ui: ReactNode, repo: Repo = newRepo()) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const services = {
    repo,
    supabase: {},
    api: {},
    connector: fakeConnector(),
  } as unknown as Services;
  return render(
    <ServicesContext value={services}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>{ui}</MemoryRouter>
      </QueryClientProvider>
    </ServicesContext>,
  );
}

/** What the Librarian files for a text: its session, and the proposals to review. */
export interface LibrarianFiling {
  session: SessionInput;
  proposals: ProposalInput[];
}

/**
 * The `api` Worker's Librarian, played by the test: it stores what `plan` gives for the text,
 * through the in-memory repo, as the Worker does with `file_capture_with_ai`.
 */
export function fakeLibrarian(
  repo: MemoryRepo,
  plan: (text: string) => LibrarianFiling,
): Pick<ApiClient, 'fileWithAi'> {
  return {
    async fileWithAi(captureId): Promise<LibrarianFileResponse> {
      const capture = (await repo.listPendingCaptures()).find(
        (candidate) => candidate.id === captureId,
      );
      if (capture?.status !== 'new') throw new ApiError('capture_filed', 'Capture filed');
      const { session, proposals } = plan(capture.raw_text);
      const sessionId = await repo.fileCaptureWithAi({
        captureId,
        rawText: capture.raw_text,
        session,
        proposals,
      });
      // The settings may have let the AI apply some at once.
      const pending = (await repo.listProposals(captureId)).filter(
        (proposal) => proposal.status === 'pending',
      ).length;
      return {
        session_id: sessionId,
        space_id: session.space_id,
        proposals: proposals.length,
        pending,
      };
    },
  };
}
