import type { Query } from '@tanstack/react-query';
import type {
  PersistedClient,
  Persister,
  PersistQueryClientOptions,
} from '@tanstack/react-query-persist-client';

/** What was read stays a week on this device, and in memory meanwhile. */
export const CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60_000;

/**
 * Kept on this device: what the screens read, to show it without a network (step 9). Not kept:
 * signed links to files (they last an hour), searches typed once, and the heavy lists read
 * rarely (versions, lines of a transcript).
 */
const NOT_KEPT = new Set([
  'file-urls',
  'entry-pictures',
  'search',
  'find-entries',
  'versions',
  'transcript-lines',
]);

export function keptOffline(query: Query): boolean {
  return query.state.status === 'success' && !NOT_KEPT.has(String(query.queryKey[0]));
}

/** Where the cache is kept: IndexedDB in the browser, a variable in the tests. */
export interface CacheStore {
  get(): Promise<unknown>;
  set(value: unknown): Promise<void>;
  remove(): Promise<void>;
}

const DB_NAME = 'damdipedia-cache';
const STORE = 'cache';
const KEY = 'queries';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('indexedDB'));
  });
}

async function run<T>(mode: IDBTransactionMode, act: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = act(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('indexedDB'));
    });
  } finally {
    db.close();
  }
}

/**
 * The cache in IndexedDB, stored as is (structured clone): no JSON to write, and room for more
 * than the few megabytes of localStorage.
 */
export function indexedDbStore(): CacheStore {
  const available = typeof indexedDB !== 'undefined';
  return {
    get: () => (available ? run('readonly', (store) => store.get(KEY)) : Promise.resolve()),
    set: async (value) => {
      if (available) await run('readwrite', (store) => store.put(value, KEY));
    },
    remove: async () => {
      if (available) await run('readwrite', (store) => store.delete(KEY));
    },
  };
}

interface Stored {
  userId: string;
  client: PersistedClient;
}

function isStored(value: unknown): value is Stored {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Record<string, unknown>).userId === 'string' &&
    typeof (value as Record<string, unknown>).client === 'object'
  );
}

/**
 * What this device kept is shown at once, and each screen reads again what it shows, even what was
 * read a moment ago: the copy is written up to a second after a change, so an app closed or
 * reloaded just then comes back with what was there before it.
 */
function toReadAgain(client: PersistedClient): PersistedClient {
  const queries = client.clientState.queries.map((query) => ({
    ...query,
    state: { ...query.state, isInvalidated: true },
  }));
  return { ...client, clientState: { ...client.clientState, queries } };
}

/**
 * Keeps the cache of the account signed in, written at most once a second and when the app is
 * hidden. It comes back only for the same account; signed out, it is removed.
 */
export function createCachePersister(
  store: CacheStore,
  userId: () => string | null,
  throttleMs = 1000,
): Persister {
  let latest: PersistedClient | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function write() {
    clearTimeout(timer);
    timer = undefined;
    const client = latest;
    latest = null;
    if (!client) return;
    const id = userId();
    // Data that cannot be stored (or a full disk): nothing kept, the app works as before.
    void (id ? store.set({ userId: id, client }) : store.remove()).catch(() => undefined);
  }

  if (typeof document !== 'undefined') {
    // A phone closes a hidden app without warning: what is waiting is written at once.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') write();
    });
  }

  return {
    persistClient(client) {
      latest = client;
      timer ??= setTimeout(write, throttleMs);
    },
    async restoreClient() {
      const id = userId();
      if (!id) return undefined;
      try {
        const stored = await store.get();
        return isStored(stored) && stored.userId === id ? toReadAgain(stored.client) : undefined;
      } catch {
        return undefined;
      }
    },
    async removeClient() {
      latest = null;
      clearTimeout(timer);
      timer = undefined;
      await store.remove().catch(() => undefined);
    },
  };
}

/** The cache comes back for the same version of the app only: the shape of the data may change. */
export function offlineCacheOptions(
  persister: Persister,
  version: string,
): Omit<PersistQueryClientOptions, 'queryClient'> {
  return {
    persister,
    maxAge: CACHE_MAX_AGE_MS,
    buster: version,
    dehydrateOptions: { shouldDehydrateQuery: keptOffline },
  };
}
