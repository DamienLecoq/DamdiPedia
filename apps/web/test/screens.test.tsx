import type { Session } from '@supabase/supabase-js';
import { renderToString } from 'react-dom/server';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AuthContext, type AuthState } from '../src/auth/auth-context';
import { routes } from '../src/routes';
import { ServicesContext, type Services } from '../src/services';

// Rendering the screens needs no service: they are only used in event handlers.
const services = {} as Services;

const signedIn: AuthState = {
  status: 'signed-in',
  session: { user: { id: 'user-a', email: 'a@example.test' } } as unknown as Session,
};

function render(path: string, auth: AuthState): string {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return renderToString(
    <ServicesContext value={services}>
      <AuthContext value={auth}>
        <RouterProvider router={router} />
      </AuthContext>
    </ServicesContext>,
  );
}

describe('screens', () => {
  it.each([
    ['/', 'Salut !'],
    ['/journal', 'Tes séances'],
    ['/chercher', 'La recherche'],
    ['/reglages', 'Tester l’IA'],
  ])('renders %s with the sidebar for a signed-in user', (path, text) => {
    const html = render(path, signedIn);
    expect(html).toContain(text);
    expect(html).toContain('Navigation principale');
    expect(html).not.toContain('Unexpected Application Error');
  });

  it('renders the login screen for a signed-out visitor', () => {
    expect(render('/connexion', { status: 'signed-out' })).toContain('Recevoir un code');
  });

  it('renders the not found screen', () => {
    expect(render('/nulle-part', signedIn)).toContain('Page introuvable');
  });
});
