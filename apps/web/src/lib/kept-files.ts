import { useEffect, useRef, useState } from 'react';

/**
 * The contents of the files joined to what is being told (step 12), kept on this device until they
 * are sent: a draft keeps its photos when the app is closed, a capture told without a network keeps
 * them until the network is back. In IndexedDB, and in memory for the page: without IndexedDB (or
 * when it refuses), the files last as long as the page.
 */

interface KeptContent {
  owner: string;
  blob: Blob;
  savedAt: number;
}

const DB_NAME = 'damdipedia-capture-files';
const STORE = 'files';
/** Contents no draft names any more stay this long: a screen of another tab may still hold them. */
const SWEEP_AFTER_MS = 24 * 60 * 60_000;

const memory = new Map<string, KeptContent>();

function available(): boolean {
  return typeof indexedDB !== 'undefined';
}

function isKept(value: unknown): value is KeptContent {
  if (typeof value !== 'object' || value === null) return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.owner === 'string' && item.blob instanceof Blob && typeof item.savedAt === 'number'
  );
}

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

/** Keeps the content of a file joined to a capture, until it is sent. */
export async function keepFileContent(owner: string, id: string, blob: Blob): Promise<void> {
  const kept: KeptContent = { owner, blob, savedAt: Date.now() };
  memory.set(id, kept);
  if (!available()) return;
  try {
    await run('readwrite', (store) => store.put(kept, id));
  } catch {
    // A full disk, a private window: kept for this page only.
  }
}

/** The content kept for a file, or null when this device has it no more. */
export async function readFileContent(id: string): Promise<Blob | null> {
  const inMemory = memory.get(id);
  if (inMemory) return inMemory.blob;
  if (!available()) return null;
  try {
    const kept: unknown = await run('readonly', (store) => store.get(id));
    return isKept(kept) ? kept.blob : null;
  } catch {
    return null;
  }
}

/** Forgets the content of a file: sent, or taken out of the draft. */
export async function dropFileContent(id: string): Promise<void> {
  memory.delete(id);
  if (!available()) return;
  try {
    await run('readwrite', (store) => store.delete(id));
  } catch {
    // Swept later.
  }
}

/**
 * Forgets the contents of an account that nothing names any more (a capture of "À ranger" given
 * photos, then closed without sending), once a day old.
 */
export async function sweepFileContents(owner: string, used: ReadonlySet<string>): Promise<void> {
  if (!available()) return;
  const before = Date.now() - SWEEP_AFTER_MS;
  try {
    const db = await openDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(STORE, 'readwrite');
        const request = transaction.objectStore(STORE).openCursor();
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) return;
          const value: unknown = cursor.value;
          const id = typeof cursor.key === 'string' ? cursor.key : '';
          if (isKept(value) && value.owner === owner && value.savedAt < before && !used.has(id)) {
            memory.delete(id);
            cursor.delete();
          }
          cursor.continue();
        };
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error ?? new Error('indexedDB'));
      });
    } finally {
      db.close();
    }
  } catch {
    // Tried again at the next start.
  }
}

/**
 * Links to show the kept contents of these files (the photos of a draft), by file id: made once per
 * file, let go when the file leaves the list or the screen goes.
 */
export function useFileContentUrls(ids: readonly string[]): ReadonlyMap<string, string> {
  const made = useRef(new Map<string, string>());
  const [urls, setUrls] = useState<ReadonlyMap<string, string>>(() => new Map());
  const key = ids.join(' ');

  useEffect(() => {
    // Not in every browser (nor in the tests): the names show instead.
    if (typeof URL.createObjectURL !== 'function') return;
    let current = true;
    const wanted = key === '' ? [] : key.split(' ');
    void Promise.all(
      wanted.map(
        async (id) => [id, made.current.has(id) ? null : await readFileContent(id)] as const,
      ),
    ).then((found) => {
      if (!current) return;
      for (const [id, blob] of found) {
        if (!blob || made.current.has(id)) continue;
        try {
          made.current.set(id, URL.createObjectURL(blob));
        } catch {
          // Shown without its picture.
        }
      }
      for (const [id, url] of made.current) {
        if (wanted.includes(id)) continue;
        URL.revokeObjectURL(url);
        made.current.delete(id);
      }
      setUrls(new Map(made.current));
    });
    return () => {
      current = false;
    };
  }, [key]);

  useEffect(() => {
    const all = made.current;
    return () => {
      for (const url of all.values()) URL.revokeObjectURL(url);
      all.clear();
    };
  }, []);

  return urls;
}
