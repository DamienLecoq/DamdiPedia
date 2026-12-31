import { dehydrate, onlineManager, QueryClient, QueryObserver } from '@tanstack/react-query';
import {
  persistQueryClientRestore,
  persistQueryClientSave,
} from '@tanstack/react-query-persist-client';
import { act, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CACHE_MAX_AGE_MS,
  createCachePersister,
  keptOffline,
  type CacheStore,
} from '../src/lib/offline-cache';
import { newRepo, renderApp } from './render';

/** IndexedDB, played by a variable: values go through a structured clone, as in a browser. */
function memoryStore() {
  let value: unknown;
  const store: CacheStore & { value: () => unknown } = {
    get: () => Promise.resolve(value === undefined ? undefined : structuredClone(value)),
    set: (next) => {
      value = structuredClone(next);
      return Promise.resolve();
    },
    remove: () => {
      value = undefined;
      return Promise.resolve();
    },
    value: () => value,
  };
  return store;
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

function readClient() {
  const client = new QueryClient();
  client.setQueryData(['entry', 'e1'], { id: 'e1', title: 'Wonderwall' });
  client.setQueryData(['spaces'], [{ id: 's1', name: 'Guitare' }]);
  client.setQueryData(['file-urls', 'e1', 'f1'], { f1: 'https://signed.example/f1' });
  return client;
}

async function save(store: CacheStore, userId: string | null, buster = 'v1') {
  const persister = createCachePersister(store, () => userId, 0);
  await persistQueryClientSave({
    queryClient: readClient(),
    persister,
    buster,
    dehydrateOptions: { shouldDehydrateQuery: keptOffline },
  });
  await tick();
}

async function restore(store: CacheStore, userId: string | null, buster = 'v1') {
  const client = new QueryClient();
  await persistQueryClientRestore({
    queryClient: client,
    persister: createCachePersister(store, () => userId, 0),
    buster,
    maxAge: CACHE_MAX_AGE_MS,
  });
  return client;
}

afterEach(() => {
  vi.restoreAllMocks();
  onlineManager.setOnline(true);
});

describe('what was read, kept on this device', () => {
  it('comes back for the same account and version, without the signed links', async () => {
    const store = memoryStore();
    await save(store, 'user-a');

    const back = await restore(store, 'user-a');
    expect(back.getQueryData(['entry', 'e1'])).toEqual({ id: 'e1', title: 'Wonderwall' });
    expect(back.getQueryData(['spaces'])).toEqual([{ id: 's1', name: 'Guitare' }]);
    expect(back.getQueryData(['file-urls', 'e1', 'f1'])).toBeUndefined();
  });

  it('is shown at once, then read again, even read a moment ago', async () => {
    // Reloaded right after a change, the app may come back with what was there before it.
    const store = memoryStore();
    await save(store, 'user-a');
    const back = await restore(store, 'user-a');
    const read = vi.fn(() => Promise.resolve([{ id: 's1', name: 'Guitare folk' }]));
    const shown: unknown[] = [];
    const stop = new QueryObserver(back, {
      queryKey: ['spaces'],
      queryFn: read,
      staleTime: 30_000,
    }).subscribe((result) => shown.push(result.data));

    await vi.waitFor(() => expect(shown.at(-1)).toEqual([{ id: 's1', name: 'Guitare folk' }]));
    expect(shown[0]).toEqual([{ id: 's1', name: 'Guitare' }]);
    expect(read).toHaveBeenCalledTimes(1);
    stop();
  });

  it('never comes back for another account, nor after an update of the app', async () => {
    const store = memoryStore();
    await save(store, 'user-a');
    expect((await restore(store, 'user-b')).getQueryData(['spaces'])).toBeUndefined();
    expect((await restore(store, 'user-a', 'v2')).getQueryData(['spaces'])).toBeUndefined();
  });

  it('is removed once signed out', async () => {
    const store = memoryStore();
    await save(store, 'user-a');
    await save(store, null);
    expect(store.value()).toBeUndefined();
  });

  it('can hold what the screens really read', async () => {
    const repo = newRepo();
    const guitar = await repo.createSpace({ name: 'Guitare', color: 'pink', description: null });
    const [type] = await repo.listTypes();
    const entryId = await repo.createEntry({
      typeId: type?.id ?? '',
      spaceIds: [guitar.id],
      title: 'Wonderwall',
    });
    const { router, queryClient } = renderApp('/', repo);
    await screen.findByLabelText('Récit de ta séance');
    for (const path of ['/journal', `/espaces/${guitar.id}`, `/fiches/${entryId}`]) {
      await act(() => router.navigate(path));
      await screen.findAllByText(/Guitare|Journal|Wonderwall/);
    }
    await act(tick);

    const kept = dehydrate(queryClient, { shouldDehydrateQuery: keptOffline });
    expect(kept.queries.length).toBeGreaterThan(5);
    expect(() => structuredClone(kept)).not.toThrow();
  });
});

describe('a screen never opened on this device', () => {
  it('says it will show once the network is back, then shows', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    onlineManager.setOnline(false);
    renderApp('/a-ranger');
    expect(
      await screen.findByText(
        'Pas encore ouvert sur cet appareil : cela s’affichera au retour du réseau.',
      ),
    ).toBeTruthy();

    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    act(() => {
      onlineManager.setOnline(true);
      window.dispatchEvent(new Event('online'));
    });
    expect(await screen.findByRole('heading', { name: 'À ranger' })).toBeTruthy();
    expect(screen.queryByText(/Pas encore ouvert/)).toBeNull();
  });
});
