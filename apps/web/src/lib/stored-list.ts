import { useSyncExternalStore } from 'react';

/**
 * Lists kept in this browser (localStorage) until the network is back, one per key: what a screen
 * writes, every screen of every tab of the app follows.
 */
const CHANGED = 'damdipedia:stored-list';

/** What this browser refused to store, for the lists that can live in the tab alone. */
const inTab = new Map<string, string>();

/** The lists whose last sending failed: what they keep waits for the next one. */
const failing = new Set<string>();

function readRaw(key: string): string | null {
  const here = inTab.get(key);
  if (here !== undefined) return here;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function parseList<T>(raw: string | null, isItem: (value: unknown) => value is T): T[] {
  try {
    const value: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(value) ? value.filter(isItem) : [];
  } catch {
    return [];
  }
}

export function readList<T>(key: string, isItem: (value: unknown) => value is T): T[] {
  return parseList(readRaw(key), isItem);
}

/**
 * Throws when this browser cannot store it; with `orInTab`, the list then lives in this tab, until
 * it closes.
 */
export function writeList(
  key: string,
  items: readonly unknown[],
  { orInTab = false }: { orInTab?: boolean } = {},
): void {
  const raw = items.length === 0 ? null : JSON.stringify(items);
  // Sent by another tab since its last sending failed here: nothing of it waits any more.
  if (readRaw(key) === null) failing.delete(key);
  try {
    if (raw === null) localStorage.removeItem(key);
    else localStorage.setItem(key, raw);
    inTab.delete(key);
  } catch {
    if (!orInTab) throw new Error('storage blocked');
    inTab.set(key, raw ?? '[]');
  }
  listsChanged();
}

/** Something the screens that follow the lists show has changed. */
function listsChanged(): void {
  window.dispatchEvent(new Event(CHANGED));
}

function subscribeLists(listener: () => void) {
  window.addEventListener(CHANGED, listener);
  // Another tab of the app changed one.
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener(CHANGED, listener);
    window.removeEventListener('storage', listener);
  };
}

export function setSendingFailed(key: string, failed: boolean): void {
  if (failing.has(key) === failed) return;
  if (failed) failing.add(key);
  else failing.delete(key);
  listsChanged();
}

export function useSendingFailed(key: string): boolean {
  return useSyncExternalStore(
    subscribeLists,
    () => failing.has(key),
    () => false,
  );
}

// One sending of a list at a time in this tab; across tabs, a Web Lock when the browser has them.
const queues = new Map<string, Promise<unknown>>();

/**
 * Sends what a list keeps, once the sending in progress is over: `run` reads the list then,
 * another tab may have sent some of it already. Whether it failed is kept for the screens.
 */
export function sendList<T extends { failed: boolean }>(
  key: string,
  run: () => Promise<T>,
): Promise<T> {
  const send = async (): Promise<T> => {
    const result = await run();
    setSendingFailed(key, result.failed);
    return result;
  };
  const locked = (): Promise<T> =>
    typeof navigator.locks === 'undefined' ? send() : navigator.locks.request(key, send);
  const result = (queues.get(key) ?? Promise.resolve()).then(locked, locked);
  queues.set(key, result);
  return result;
}

/**
 * Another tab of the app took items out of a list: it sent them. `listener` hears of them before
 * the screens of this tab see that they are gone: what these read follows at that moment.
 */
export function onSentElsewhere<T>(
  key: string,
  isItem: (value: unknown) => value is T,
  idOf: (item: T) => string,
  listener: (items: T[]) => void,
): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== key) return;
    const left = new Set(parseList(event.newValue, isItem).map(idOf));
    const sent = parseList(event.oldValue, isItem).filter((item) => !left.has(idOf(item)));
    if (sent.length > 0) listener(sent);
  };
  // Captured: heard before the listeners of subscribeLists, whichever came first.
  window.addEventListener('storage', onStorage, { capture: true });
  return () => window.removeEventListener('storage', onStorage, { capture: true });
}

const snapshots = new Map<string, { raw: string | null; items: unknown[] }>();

export function useStoredList<T>(key: string, isItem: (value: unknown) => value is T): T[] {
  return useSyncExternalStore(
    subscribeLists,
    () => {
      const raw = readRaw(key);
      const cached = snapshots.get(key);
      if (cached?.raw === raw) return cached.items as T[];
      const items = parseList(raw, isItem);
      snapshots.set(key, { raw, items });
      return items;
    },
    () => [],
  );
}
