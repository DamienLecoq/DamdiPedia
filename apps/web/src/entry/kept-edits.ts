import { useSyncExternalStore } from 'react';
import type { EntryBase, EntryPatch, KeptEditResult } from '@/data/repo';
import { repoErrorCode } from '@/data/repo';

/**
 * The changes made to an entry without a network (step 13), kept in this browser until they can be
 * sent: with the entry as this device last read it (`base`), so that what changed elsewhere
 * meanwhile is kept too.
 */
export interface KeptEdit {
  entryId: string;
  /** Its title as changed here: the line that says what waits names it. */
  title: string;
  base: EntryBase;
  /** The changes, newer over older: the whole fields, the title, the text. */
  patch: EntryPatch;
  /** Grows with each change kept: a sending knows whether more came meanwhile. */
  rev: number;
}

/** Said once the changes are sent: a conflict (kept in the history), or an entry gone for good. */
export interface EditNotice {
  entryId: string;
  title: string;
  kind: 'conflict' | 'gone';
}

const CHANGED = 'damdipedia:kept-edits';
const NOTICES = 'damdipedia:edit-notices';

function editsKey(userId: string): string {
  return `${CHANGED}:${userId}`;
}

function noticesKey(userId: string): string {
  return `${NOTICES}:${userId}`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isKeptEdit(value: unknown): value is KeptEdit {
  if (!isObject(value)) return false;
  const { base, patch } = value;
  return (
    typeof value.entryId === 'string' &&
    typeof value.title === 'string' &&
    typeof value.rev === 'number' &&
    isObject(base) &&
    typeof base.title === 'string' &&
    isObject(base.fields) &&
    isObject(patch)
  );
}

function isNotice(value: unknown): value is EditNotice {
  return (
    isObject(value) &&
    typeof value.entryId === 'string' &&
    typeof value.title === 'string' &&
    (value.kind === 'conflict' || value.kind === 'gone')
  );
}

function readRaw(key: string): string | null {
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

function writeList(key: string, items: readonly unknown[]): void {
  try {
    if (items.length === 0) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(items));
  } catch {
    throw new Error('storage blocked');
  }
  window.dispatchEvent(new Event(CHANGED));
}

export function readKeptEdits(userId: string): KeptEdit[] {
  return parseList(readRaw(editsKey(userId)), isKeptEdit);
}

export function readKeptEdit(userId: string, entryId: string): KeptEdit | null {
  return readKeptEdits(userId).find((edit) => edit.entryId === entryId) ?? null;
}

/** An entry as it opens: with the changes kept here and not sent yet. */
export function openedWithKeptEdit(userId: string, entry: EntryBase & { id: string }): EntryBase {
  const kept = readKeptEdit(userId, entry.id);
  return {
    title: kept?.patch.title ?? entry.title,
    fields: kept?.patch.fields ?? entry.fields,
    content: kept && 'content' in kept.patch ? kept.patch.content : entry.content,
  };
}

/**
 * Keeps changes to an entry until the network is back, after those already kept for it. `base` is
 * the entry as last read, used when none were kept yet. Throws when this browser cannot store them.
 */
export function keepEdit(
  userId: string,
  entryId: string,
  base: EntryBase,
  patch: EntryPatch,
): void {
  const edits = readKeptEdits(userId);
  const existing = edits.find((edit) => edit.entryId === entryId);
  const title = patch.title ?? existing?.title ?? base.title;
  const next: KeptEdit = existing
    ? { ...existing, title, patch: { ...existing.patch, ...patch }, rev: existing.rev + 1 }
    : { entryId, title, base, patch, rev: 1 };
  writeList(editsKey(userId), [...edits.filter((edit) => edit.entryId !== entryId), next]);
}

/**
 * The changes `rev` of an entry are sent: forgotten, unless more came meanwhile. Those are sent
 * next, from what the base now holds.
 */
function sentEdit(userId: string, entryId: string, rev: number, base: EntryBase): void {
  const edits = readKeptEdits(userId);
  const current = edits.find((edit) => edit.entryId === entryId);
  if (!current) return;
  try {
    writeList(
      editsKey(userId),
      current.rev === rev
        ? edits.filter((edit) => edit !== current)
        : edits.map((edit) => (edit === current ? { ...edit, base } : edit)),
    );
  } catch {
    // Sent again next time: the same changes again change nothing, and are no conflict.
  }
}

export function readEditNotices(userId: string): EditNotice[] {
  return parseList(readRaw(noticesKey(userId)), isNotice);
}

function addNotice(userId: string, notice: EditNotice): void {
  const notices = readEditNotices(userId).filter((item) => item.entryId !== notice.entryId);
  try {
    writeList(noticesKey(userId), [...notices, notice]);
  } catch {
    // Not said: the history still keeps the other state.
  }
}

export function dismissEditNotice(userId: string, entryId: string): void {
  try {
    writeList(
      noticesKey(userId),
      readEditNotices(userId).filter((notice) => notice.entryId !== entryId),
    );
  } catch {
    // Said again next time.
  }
}

function subscribe(listener: () => void) {
  window.addEventListener(CHANGED, listener);
  // Another tab of the app kept or sent some.
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener(CHANGED, listener);
    window.removeEventListener('storage', listener);
  };
}

const snapshots = new Map<string, { raw: string | null; items: unknown[] }>();

function useStoredList<T>(key: string, isItem: (value: unknown) => value is T): T[] {
  return useSyncExternalStore(
    subscribe,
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

/** The entries changed in this browser without a network, waiting to be sent. */
export function useKeptEdits(userId: string): KeptEdit[] {
  return useStoredList(editsKey(userId), isKeptEdit);
}

/** What the sending of kept changes has to say. */
export function useEditNotices(userId: string): EditNotice[] {
  return useStoredList(noticesKey(userId), isNotice);
}

export interface EditSender {
  apply: (edit: KeptEdit) => Promise<KeptEditResult>;
  /** Once applied: the screens follow (the entry, its lists). */
  applied: (edit: KeptEdit, result: KeptEditResult) => void;
}

// One sending at a time in this tab; across tabs, a Web Lock when the browser has them.
let queue: Promise<unknown> = Promise.resolve();

/**
 * Sends the kept changes, entry by entry. An entry that is gone for good is said so and its
 * changes are dropped. Stops at the first sending that fails otherwise (no network again):
 * `failed` is then true.
 */
export function sendKeptEdits(
  userId: string,
  sender: EditSender,
): Promise<{ sent: number; failed: boolean }> {
  const run = async () => {
    let sent = 0;
    // Read again under the lock: another tab may have sent some already.
    for (const edit of readKeptEdits(userId)) {
      let result: KeptEditResult;
      try {
        result = await sender.apply(edit);
      } catch (error) {
        if (repoErrorCode(error) !== 'not_found') return { sent, failed: true };
        addNotice(userId, { entryId: edit.entryId, title: edit.title, kind: 'gone' });
        dropGone(userId, edit.entryId);
        continue;
      }
      const base: EntryBase = {
        title: edit.patch.title ?? edit.base.title,
        fields: result.fields,
        content: 'content' in edit.patch ? edit.patch.content : edit.base.content,
      };
      sentEdit(userId, edit.entryId, edit.rev, base);
      if (result.conflict) {
        addNotice(userId, { entryId: edit.entryId, title: edit.title, kind: 'conflict' });
      }
      sender.applied(edit, result);
      sent += 1;
    }
    return { sent, failed: false };
  };
  const locked = () =>
    typeof navigator.locks === 'undefined' ? run() : navigator.locks.request(editsKey(userId), run);
  const result = queue.then(locked, locked);
  queue = result;
  return result;
}

function dropGone(userId: string, entryId: string): void {
  try {
    writeList(
      editsKey(userId),
      readKeptEdits(userId).filter((edit) => edit.entryId !== entryId),
    );
  } catch {
    // Tried again, and dropped again, next time.
  }
}
