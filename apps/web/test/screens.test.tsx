import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToString } from 'react-dom/server';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AuthContext, type AuthState } from '../src/auth/auth-context';
import { routes } from '../src/routes';
import { ServicesContext, type Services } from '../src/services';
import { fakeConnector, newRepo, signedIn } from './render';

// Renders each screen to HTML in one pass, as the browser's first render does: a crash of the
// render (such as React error 525) shows up here.
function renderHtml(path: string, auth: AuthState): string {
  const services = {
    repo: newRepo(),
    supabase: {},
    api: {},
    connector: fakeConnector(),
  } as unknown as Services;
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return renderToString(
    <ServicesContext value={services}>
      <QueryClientProvider client={new QueryClient()}>
        <AuthContext value={auth}>
          <RouterProvider router={router} />
        </AuthContext>
      </QueryClientProvider>
    </ServicesContext>,
  );
}

describe('screens', () => {
  it.each([
    ['/', 'Salut !'],
    ['/journal', 'Journal'],
    ['/a-ranger', 'Ce que tu as raconté'],
    ['/chercher', 'Cherche dans les titres'],
    ['/corbeille', 'Les fiches et les séances mises à la corbeille'],
    ['/reglages', 'Tester l’IA'],
    ['/reglages/types', 'Nouveau type'],
    ['/espaces/1b9a3c2e-6f4d-4c1a-9e7b-2d5f8a0c3e11', 'Chargement…'],
    ['/fiches/1b9a3c2e-6f4d-4c1a-9e7b-2d5f8a0c3e11', 'Chargement…'],
  ])('renders %s with the sidebar for a signed-in user', (path, text) => {
    const html = renderHtml(path, signedIn);
    expect(html).toContain(text);
    expect(html).toContain('Navigation principale');
    expect(html).not.toContain('Unexpected Application Error');
  });

  it('renders the login screen for a signed-out visitor', () => {
    expect(renderHtml('/connexion', { status: 'signed-out' })).toContain('Recevoir un code');
  });

  it('renders the not found screen', () => {
    expect(renderHtml('/nulle-part', signedIn)).toContain('Page introuvable');
  });
});
