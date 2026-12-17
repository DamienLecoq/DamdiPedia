import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AuthContext } from '../src/auth/auth-context';
import type { ConnectorClient, ConnectorGrant } from '../src/lib/connector';
import { routes } from '../src/routes';
import { ServicesContext, type Services } from '../src/services';
import { fakeConnector, newRepo, renderApp } from './render';

const REQUEST = {
  authorizationId: 'auth-1',
  clientName: 'Claude',
  redirectUri: 'https://claude.ai/api/mcp/auth_callback',
};

describe('the consent page', () => {
  it('lets Claude in when the user agrees, and goes back to it', async () => {
    const connector = fakeConnector({
      consentRequest: vi.fn(() => Promise.resolve(REQUEST)),
      decide: vi.fn(() => Promise.resolve('https://claude.ai/api/mcp/auth_callback?code=c1')),
      leave: vi.fn(),
    });
    const { user } = renderApp('/oauth/consent?authorization_id=auth-1', newRepo(), {}, connector);

    expect(await screen.findByRole('heading', { name: 'Autoriser Claude ?' })).toBeTruthy();
    expect(connector.consentRequest).toHaveBeenCalledWith('auth-1');
    expect(screen.getByText(/Il ne pourra rien supprimer/)).toBeTruthy();
    expect(screen.getByText(REQUEST.redirectUri)).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Navigation principale' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Autoriser' }));
    await waitFor(() =>
      expect(connector.leave).toHaveBeenCalledWith(
        'https://claude.ai/api/mcp/auth_callback?code=c1',
      ),
    );
    expect(connector.decide).toHaveBeenCalledWith('auth-1', true);
  });

  it('sends the refusal back to Claude', async () => {
    const connector = fakeConnector({
      consentRequest: () => Promise.resolve(REQUEST),
      decide: vi.fn(() => Promise.resolve('https://claude.ai/cb?error=access_denied')),
      leave: vi.fn(),
    });
    const { user } = renderApp('/oauth/consent?authorization_id=auth-1', newRepo(), {}, connector);
    await user.click(await screen.findByRole('button', { name: 'Refuser' }));
    await waitFor(() =>
      expect(connector.leave).toHaveBeenCalledWith('https://claude.ai/cb?error=access_denied'),
    );
    expect(connector.decide).toHaveBeenCalledWith('auth-1', false);
  });

  it('goes back at once when the access was given before', async () => {
    const connector = fakeConnector({
      consentRequest: () => Promise.resolve({ redirectUrl: 'https://claude.ai/cb?code=c2' }),
      leave: vi.fn(),
    });
    renderApp('/oauth/consent?authorization_id=auth-1', newRepo(), {}, connector);
    await waitFor(() =>
      expect(connector.leave).toHaveBeenCalledWith('https://claude.ai/cb?code=c2'),
    );
    expect(screen.queryByRole('button', { name: 'Autoriser' })).toBeNull();
  });

  it('says what to do when the request is broken or expired', async () => {
    renderApp('/oauth/consent');
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Relance la connexion depuis Claude',
    );
  });

  it('keeps the request through the sign-in', () => {
    const router = createMemoryRouter(routes, {
      initialEntries: ['/oauth/consent?authorization_id=auth-1'],
    });
    const services = { repo: newRepo(), supabase: {}, api: {}, connector: fakeConnector() };
    render(
      <ServicesContext value={services as unknown as Services}>
        <QueryClientProvider client={new QueryClient()}>
          <AuthContext value={{ status: 'signed-out' }}>
            <RouterProvider router={router} />
          </AuthContext>
        </QueryClientProvider>
      </ServicesContext>,
    );
    expect(router.state.location.pathname).toBe('/connexion');
    expect(router.state.location.state).toEqual({ from: '/oauth/consent?authorization_id=auth-1' });
  });
});

describe('the « Connecteur Claude » card', () => {
  function connectorWith(grants: ConnectorGrant[]): ConnectorClient {
    let current = grants;
    return fakeConnector({
      listGrants: vi.fn(() => Promise.resolve(current)),
      revokeGrant: vi.fn((clientId: string) => {
        current = current.filter((grant) => grant.clientId !== clientId);
        return Promise.resolve();
      }),
    });
  }

  it('gives the address to paste in Claude', async () => {
    const { user } = renderApp('/reglages', newRepo(), {}, connectorWith([]));
    const card = await screen.findByRole('region', { name: 'Connecteur Claude' });
    expect(within(card).getByLabelText<HTMLInputElement>('Adresse du connecteur').value).toBe(
      'https://api.example.test/mcp',
    );
    expect(await within(card).findByText('Aucun pour l’instant.')).toBeTruthy();
    await user.click(within(card).getByRole('button', { name: 'Copier l’adresse' }));
    // user-event stands in for the clipboard.
    expect(await navigator.clipboard.readText()).toBe('https://api.example.test/mcp');
    expect(within(card).getByRole('button', { name: 'Adresse copiée' })).toBeTruthy();
  });

  it('removes an access given', async () => {
    const connector = connectorWith([
      { clientId: 'client-1', clientName: 'Claude', grantedAt: '2026-12-17T10:00:00Z' },
    ]);
    const { user } = renderApp('/reglages', newRepo(), {}, connector);
    const card = await screen.findByRole('region', { name: 'Connecteur Claude' });
    await user.click(await within(card).findByRole('button', { name: 'Retirer l’accès' }));
    const dialog = await screen.findByRole('dialog', { name: 'Retirer l’accès de Claude ?' });
    await user.click(within(dialog).getByRole('button', { name: 'Retirer l’accès' }));
    await waitFor(() => expect(connector.revokeGrant).toHaveBeenCalledWith('client-1'));
    expect(await within(card).findByText('Aucun pour l’instant.')).toBeTruthy();
  });
});
