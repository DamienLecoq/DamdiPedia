import type { DayNotePatch } from '@damdipedia/shared';
import {
  onSentElsewhere,
  readList,
  sendList,
  setSendingFailed,
  useSendingFailed,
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

/** Keeps a change to a day until it is sent, over those already kept for it. */
export function keepDay(userId: string, day: string, patch: DayNotePatch): void {
  const days = readKeptDays(userId);
  const existing = days.find((one) => one.day === day);
  const next: KeptDay = {
    day,
    patch: { ...existing?.patch, ...patch },
    rev: (existing?.rev ?? 0) + 1,
  };
  setSendingFailed(daysKey(userId), false);
  writeList(daysKey(userId), [...days.filter((one) => one.day !== day), next], { orInTab: true });
}

/** The days changed here and not sent yet. */
export function useKeptDays(userId: string): KeptDay[] {
  return useStoredList(daysKey(userId), isKeptDay);
}

/** Their last sending failed: they wait for the next one. */
export function useDaysFailed(userId: string): boolean {
  return useSendingFailed(daysKey(userId));
}

/** Another tab of the app sent some of them. */
export function onDaysSentElsewhere(
  userId: string,
  listener: (days: KeptDay[]) => void,
): () => void {
  return onSentElsewhere(daysKey(userId), isKeptDay, (one) => one.day, listener);
}

export interface DaySender {
  save: (day: string, patch: DayNotePatch) => Promise<void>;
  /** Once saved, before it is forgotten here: what the screens read follows. */
  saved: (day: string, patch: DayNotePatch) => Promise<void>;
}

/** Sends the days kept. Stops at the first one that cannot be saved: `failed` is then true. */
export function sendKeptDays(userId: string, sender: DaySender): Promise<{ failed: boolean }> {
  return sendList(daysKey(userId), async () => {
    for (const { day, patch, rev } of readKeptDays(userId)) {
      try {
        await sender.save(day, patch);
      } catch {
        return { failed: true };
      }
      await sender.saved(day, patch);
      // More came meanwhile: the day stays, and is sent again.
      const days = readKeptDays(userId);
      const left = days.filter((one) => one.day !== day || one.rev !== rev);
      if (left.length < days.length) writeList(daysKey(userId), left, { orInTab: true });
    }
    return { failed: false };
  });
}
