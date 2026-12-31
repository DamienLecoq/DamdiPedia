import { useSyncExternalStore } from 'react';

/**
 * Lists kept in this browser (localStorage) until the network is back, one per key: what a screen
 * writes, every screen of every tab of the app follows.
 */
const CHANGED = 'damdipedia:stored-list';

/** What this browser refused to store, for the lists that can live in the tab alone. */
const inTab = new Map<string, string>();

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
export function listsChanged(): void {
  window.dispatchEvent(new Event(CHANGED));
}

export function subscribeLists(listener: () => void) {
  window.addEventListener(CHANGED, listener);
  // Another tab of the app changed one.
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener(CHANGED, listener);
    window.removeEventListener('storage', listener);
  };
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
