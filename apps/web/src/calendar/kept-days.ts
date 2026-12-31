import type { DayNotePatch } from '@damdipedia/shared';
import { useSyncExternalStore } from 'react';
import {
  listsChanged,
  readList,
  subscribeLists,
  useStoredList,
  writeList,
} from '@/lib/stored-list';

/**
 * The marks and words of the days just changed (step 14). They are kept in this browser first,
 * then sent: with or without a network, a change is never lost, and the screens show it at once.
 */
export interface KeptDay {
  day: string;
  /** The changes not sent yet, newer over older. */
  patch: DayNotePatch;
  /** Grows with each change kept: a sending knows whether more came meanwhile. */
  rev: number;
}

function daysKey(userId: string): string {
  return `damdipedia:kept-days:${userId}`;
}

function isKeptDay(value: unknown): value is KeptDay {
  if (typeof value !== 'object' || value === null) return false;
  const { day, patch, rev } = value as Record<string, unknown>;
  return (
    typeof day === 'string' &&
    typeof patch === 'object' &&
    patch !== null &&
    typeof rev === 'number'
  );
}

function readKeptDays(userId: string): KeptDay[] {
  return readList(daysKey(userId), isKeptDay);
}

/** The last sending failed: what is kept waits for the next one. */
let failed = false;

function setFailed(next: boolean): void {
  if (failed === next) return;
  failed = next;
  listsChanged();
}

/** Keeps a change to a day until it is sent, over those already kept for it. */
export function keepDay(userId: string, day: string, patch: DayNotePatch): void {
  const days = readKeptDays(userId);
  const existing = days.find((one) => one.day === day);
  const next: KeptDay = {
    day,
    patch: { ...existing?.patch, ...patch },
    rev: (existing?.rev ?? 0) + 1,
  };
  failed = false;
  writeList(daysKey(userId), [...days.filter((one) => one.day !== day), next], { orInTab: true });
}

/** The days changed here and not sent yet. */
export function useKeptDays(userId: string): KeptDay[] {
  return useStoredList(daysKey(userId), isKeptDay);
}

export function useSendingFailed(): boolean {
  return useSyncExternalStore(
    subscribeLists,
    () => failed,
    () => false,
  );
}

export interface DaySender {
  save: (day: string, patch: DayNotePatch) => Promise<void>;
  /** Once saved, before it is forgotten here: what the screens read follows. */
  saved: (day: string, patch: DayNotePatch) => Promise<void>;
}

// One sending at a time in this tab; across tabs, a Web Lock when the browser has them.
let queue: Promise<unknown> = Promise.resolve();

/** Sends the days kept. Stops at the first one that cannot be saved: `failed` is then true. */
export function sendKeptDays(userId: string, sender: DaySender): Promise<{ failed: boolean }> {
  const run = async () => {
    // Read again under the lock: another tab may have sent some already.
    for (const { day, patch, rev } of readKeptDays(userId)) {
      try {
        await sender.save(day, patch);
      } catch {
        setFailed(true);
        return { failed: true };
      }
      await sender.saved(day, patch);
      // More came meanwhile: the day stays, and is sent again.
      const days = readKeptDays(userId);
      const left = days.filter((one) => one.day !== day || one.rev !== rev);
      if (left.length < days.length) writeList(daysKey(userId), left, { orInTab: true });
    }
    setFailed(false);
    return { failed: false };
  };
  const locked = () =>
    typeof navigator.locks === 'undefined' ? run() : navigator.locks.request(daysKey(userId), run);
  const result = queue.then(locked, locked);
  queue = result;
  return result;
}
