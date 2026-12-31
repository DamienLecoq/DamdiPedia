import { emptyDay, readDays, type Day } from '@damdipedia/shared';
import { useMemo } from 'react';
import { useAuth } from '@/auth/auth-context';
import { useDays, useTypes } from '@/data/queries';
import { useKeptDays, type KeptDay } from './kept-days';

function withKept(days: Map<string, Day>, kept: readonly KeptDay[]): Map<string, Day> {
  const next = new Map(days);
  for (const { day, patch } of kept) {
    next.set(day, { ...(next.get(day) ?? emptyDay(day)), ...patch });
  }
  return next;
}

/**
 * The days of a period, by their date, as the calendar shows them: with the marks and words kept
 * in this browser and not sent yet. Null until they are read; what was read stays when a later
 * reading fails.
 */
export function useCalendarDays(from: string, to: string, { texts = true } = {}) {
  const auth = useAuth();
  const userId = auth.status === 'signed-in' ? auth.session.user.id : 'anonymous';
  const period = useDays(from, to, texts);
  const types = useTypes();
  const kept = useKeptDays(userId);
  const days = useMemo(
    () => (period.data && types.data ? withKept(readDays(period.data, types.data), kept) : null),
    [period.data, types.data, kept],
  );
  return {
    days,
    error: period.error ?? types.error,
    refetch: () => void Promise.all([period.refetch(), types.refetch()]),
    userId,
  };
}
