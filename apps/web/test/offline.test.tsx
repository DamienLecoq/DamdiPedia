import type { Session } from '@supabase/supabase-js';
import { act, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../src/auth/auth-context';
import { AuthProvider } from '../src/auth/AuthProvider';
import { keepCapture, readKept, sendKeptCaptures } from '../src/capture/outbox';
import { RepoError } from '../src/data/repo';
import { authStorageKey, readStoredSession } from '../src/lib/supabase';
import { ServicesContext, type Services } from '../src/services';
import { newRepo, renderApp, setOnline } from './render';

const TOLD = 'Gammes de sol majeur dans le train, 20 min.';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('telling without a network', () => {
  it('keeps the text on this device, then sends it and files it with the AI once back', async () => {
    const repo = newRepo();
    const fileWithAi = vi.fn(() => Promise.resolve());
    setOnline(false);
    const { user } = renderApp('/', repo, { fileWithAi } as never);

    await user.type(await screen.findByLabelText('Récit de ta séance'), TOLD);
    await user.click(screen.getByRole('button', { name: 'Ranger avec l’IA' }));

    expect(await screen.findByRole('heading', { name: 'Gardé sur cet appareil' })).toBeTruthy();
    expect(screen.getByText(/puis l’IA le rangera/)).toBeTruthy();
    expect(
      screen.getByText('1 récit gardé sur cet appareil : il partira au retour du réseau.'),
    ).toBeTruthy();
    expect(await repo.listPendingCaptures()).toEqual([]);
    // The zone is free for the next one.
    await user.click(screen.getByRole('button', { name: 'Raconter autre chose' }));
    expect(screen.getByLabelText<HTMLTextAreaElement>('Récit de ta séance').value).toBe('');

    setOnline(true);
    await waitFor(async () =>
      expect((await repo.listPendingCaptures()).map((capture) => capture.raw_text)).toEqual([TOLD]),
    );
    const [sent] = await repo.listPendingCaptures();
    await waitFor(() => expect(fileWithAi).toHaveBeenCalledWith(sent?.id, null));
    await waitFor(() => expect(screen.queryByText(/gardé sur cet appareil :/)).toBeNull());
  });

  it('keeps it too when the network drops on the way, and files by hand later', async () => {
    const repo = newRepo();
    const fileWithAi = vi.fn(() => Promise.resolve());
    const create = vi
      .spyOn(repo, 'createCapture')
      .mockRejectedValueOnce(new RepoError('network', 'Failed to fetch'));
    const { user } = renderApp('/', repo, { fileWithAi } as never);

    await user.type(await screen.findByLabelText('Récit de ta séance'), TOLD);
    await user.click(screen.getByRole('button', { name: 'Ranger moi-même' }));

    expect(await screen.findByRole('heading', { name: 'Gardé sur cet appareil' })).toBeTruthy();
    expect(screen.getByText(/où tu choisiras son espace/)).toBeTruthy();
    expect(screen.queryByText(/Le serveur ne répond pas/)).toBeNull();

    // Sent at the next try; told to be filed by hand, it waits in "À ranger" for its space.
    setOnline(false);
    setOnline(true);
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    await waitFor(async () => expect(await repo.listPendingCaptures()).toHaveLength(1));
    expect(fileWithAi).not.toHaveBeenCalled();
  });
});

describe('the captures kept on this device', () => {
  it('sends each once, oldest first, and keeps what could not be sent', async () => {
    const repo = newRepo();
    const kept = { captureId: null, filing: 'hand', files: [] } as const;
    keepCapture('user-a', { ...kept, key: crypto.randomUUID(), text: 'Premier', files: [] });
    keepCapture('user-a', { ...kept, key: crypto.randomUUID(), text: 'Second', files: [] });
    const [first] = readKept('user-a');
    let fail = false;
    const save = vi.fn((item: { key: string; text: string }) =>
      fail ? Promise.reject(new RepoError('network')) : repo.createCapture(item.text, item.key),
    );
    const sender = { save, fileWithAi: () => Promise.resolve() };

    // The first goes, then the network drops: the second stays.
    save.mockImplementationOnce((item) => {
      fail = true;
      return repo.createCapture(item.text, item.key);
    });
    expect(await sendKeptCaptures('user-a', sender)).toEqual({ sent: 1, failed: true });
    expect(readKept('user-a').map((item) => item.text)).toEqual(['Second']);

    // Sent again from another tab: its id makes it one capture.
    if (first) await repo.createCapture(first.text, first.key);
    fail = false;
    expect(await sendKeptCaptures('user-a', sender)).toEqual({ sent: 1, failed: false });
    expect(readKept('user-a')).toEqual([]);
    expect((await repo.listPendingCaptures()).map((capture) => capture.raw_text)).toEqual([
      'Second',
      'Premier',
    ]);
  });
});

describe('the session kept in this browser', () => {
  const session = {
    access_token: 'expired',
    refresh_token: 'refresh',
    expires_at: 1,
    user: { id: 'user-a', email: 'a@example.test' },
  };

  it('is read where Supabase keeps it', () => {
    const key = authStorageKey('https://abcdefgh.supabase.co');
    expect(key).toBe('sb-abcdefgh-auth-token');
    expect(readStoredSession(key)).toBeNull();
    localStorage.setItem(key, JSON.stringify(session));
    expect(readStoredSession(key)?.user.id).toBe('user-a');
    localStorage.setItem(key, '{"access_token":"x"}');
    expect(readStoredSession(key)).toBeNull();
  });

  /** The app of an account whose session is kept here, its token to be refreshed. */
  function openApp() {
    function Who() {
      const auth = useAuth();
      return <p>{auth.status === 'signed-in' ? auth.session.user.id : auth.status}</p>;
    }
    let emit: (session: Session | null) => void = () => {};
    let stored: Session | null = session as unknown as Session;
    const supabase = {
      auth: {
        onAuthStateChange: (callback: (event: string, session: Session | null) => void) => {
          emit = (next) => callback('INITIAL_SESSION', next);
          return { data: { subscription: { unsubscribe: () => {} } } };
        },
      },
    };
    const services = { supabase, storedSession: () => stored } as unknown as Services;
    render(
      <ServicesContext value={services}>
        <QueryClientProvider client={new QueryClient()}>
          <AuthProvider>
            <Who />
          </AuthProvider>
        </QueryClientProvider>
      </ServicesContext>,
    );
    return {
      refresh: (next: Session | null) => act(() => emit(next)),
      signOut: () => {
        stored = null;
        act(() => emit(null));
      },
    };
  }

  it('keeps the account signed in when its token cannot be refreshed offline', () => {
    setOnline(false);
    const { refresh, signOut } = openApp();
    // At once, without waiting for Supabase's refresh to give up.
    expect(screen.getByText('user-a')).toBeTruthy();
    refresh(null);
    expect(screen.getByText('user-a')).toBeTruthy();
    // A sign-out removes the kept session first.
    signOut();
    expect(screen.getByText('signed-out')).toBeTruthy();
  });

  it('opens on it too once the network it was opened on turns out not to answer', () => {
    openApp();
    expect(screen.getByText('loading')).toBeTruthy();
    setOnline(false);
    expect(screen.getByText('user-a')).toBeTruthy();
  });
});
