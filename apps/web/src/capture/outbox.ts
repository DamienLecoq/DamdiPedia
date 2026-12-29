import type { Capture, NewCaptureFile } from '@damdipedia/shared';
import { useSyncExternalStore } from 'react';
import { readCaptureFiles } from './draft';

export type Filing = 'ai' | 'hand';

/**
 * A capture told without a network, kept in this browser until it can be sent. `key` is the id the
 * capture gets once sent: sending it twice (an answer lost on the way) makes a single capture.
 */
export interface KeptCapture {
  key: string;
  /** The capture whose text was being changed, if any. */
  captureId: string | null;
  text: string;
  filing: Filing;
  /** Joined to it: their contents wait on this device (lib/kept-files). */
  files: NewCaptureFile[];
}

const CHANGED = 'damdipedia:capture-outbox';

function storageKey(userId: string): string {
  return `${CHANGED}:${userId}`;
}

function isKept(value: unknown): value is KeptCapture {
  if (typeof value !== 'object' || value === null) return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.key === 'string' &&
    (typeof item.captureId === 'string' || item.captureId === null) &&
    typeof item.text === 'string' &&
    (item.filing === 'ai' || item.filing === 'hand')
  );
}

function readRaw(userId: string): string | null {
  try {
    return localStorage.getItem(storageKey(userId));
  } catch {
    return null;
  }
}

function parse(raw: string | null): KeptCapture[] {
  try {
    const value: unknown = JSON.parse(raw ?? '[]');
    // Kept before step 12: without files.
    return Array.isArray(value)
      ? value.filter(isKept).map((item) => ({ ...item, files: readCaptureFiles(item.files) }))
      : [];
  } catch {
    return [];
  }
}

export function readKept(userId: string): KeptCapture[] {
  return parse(readRaw(userId));
}

function writeKept(userId: string, items: KeptCapture[]): void {
  try {
    if (items.length === 0) localStorage.removeItem(storageKey(userId));
    else localStorage.setItem(storageKey(userId), JSON.stringify(items));
  } catch {
    // Storage blocked: nothing can be kept, the draft stays on screen instead.
    throw new Error('storage blocked');
  }
  window.dispatchEvent(new Event(CHANGED));
}

/**
 * Keeps a capture until the network comes back, under the id it gets once sent (`key`). Throws
 * when this browser cannot store it.
 */
export function keepCapture(userId: string, item: KeptCapture): void {
  writeKept(userId, [...readKept(userId), item]);
}

/** The files of the captures kept for an account: their contents must stay on this device. */
export function keptFileIds(userId: string): string[] {
  return readKept(userId).flatMap((item) => item.files.map((file) => file.id));
}

function dropKept(userId: string, key: string): void {
  writeKept(
    userId,
    readKept(userId).filter((item) => item.key !== key),
  );
}

function subscribe(listener: () => void) {
  window.addEventListener(CHANGED, listener);
  // Another tab of the app kept or sent one.
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener(CHANGED, listener);
    window.removeEventListener('storage', listener);
  };
}

const snapshots = new Map<string, { raw: string | null; items: KeptCapture[] }>();

/** The captures kept in this browser for an account, waiting for the network. */
export function useKeptCaptures(userId: string): KeptCapture[] {
  return useSyncExternalStore(
    subscribe,
    () => {
      const raw = readRaw(userId);
      const cached = snapshots.get(userId);
      if (cached?.raw === raw) return cached.items;
      const items = parse(raw);
      snapshots.set(userId, { raw, items });
      return items;
    },
    () => [],
  );
}

export interface Sender {
  /**
   * Saves the text and the files: the capture with the id `key`, or the text of `captureId`
   * changed.
   */
  save: (item: KeptCapture) => Promise<Capture>;
  /** Files a capture with the AI; its proposals then wait in "À ranger". */
  fileWithAi: (captureId: string) => Promise<unknown>;
}

// One sending at a time in this tab; across tabs, a Web Lock when the browser has them.
let queue: Promise<unknown> = Promise.resolve();

/**
 * Sends the kept captures, oldest first, and files with the AI those told for it. A capture is
 * dropped from this browser once saved; a filing that fails leaves it in "À ranger". Stops at
 * the first one that cannot be saved (no network again): `failed` is then true.
 */
export function sendKeptCaptures(
  userId: string,
  sender: Sender,
): Promise<{ sent: number; failed: boolean }> {
  const run = async () => {
    let sent = 0;
    // Read again under the lock: another tab may have sent some already.
    for (const item of readKept(userId)) {
      let capture: Capture;
      try {
        capture = await sender.save(item);
      } catch {
        return { sent, failed: true };
      }
      dropKept(userId, item.key);
      sent += 1;
      if (item.filing === 'ai' && capture.status === 'new') {
        await sender.fileWithAi(capture.id).catch(() => undefined);
      }
    }
    return { sent, failed: false };
  };
  const locked = () =>
    typeof navigator.locks === 'undefined'
      ? run()
      : navigator.locks.request(storageKey(userId), run);
  const result = queue.then(locked, locked);
  queue = result;
  return result;
}
