import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useAuth, useUserId } from '@/auth/auth-context';
import { followDayNote } from '@/data/queries';
import { useOnline } from '@/pwa/online';
import { useServices } from '@/services';
import { onDaysSentElsewhere, sendKeptDays, useKeptDays } from './kept-days';

/** Sent once the typing pauses, not at each letter. */
const PAUSE_MS = 600;
/** A network said to be there may not answer (a train, a weak signal): tried again after this. */
const RETRY_MS = 30_000;

/**
 * Sends the marks and words of the days changed in this browser (step 14), from any page: right
 * after they change, or once the network is back. The calendar says where they are.
 */
export function KeptDays() {
  const auth = useAuth();
  const userId = useUserId();
  const { repo } = useServices();
  const queryClient = useQueryClient();
  const kept = useKeptDays(userId);
  const online = useOnline();
  const [attempt, setAttempt] = useState(0);
  // Any change kept sends again.
  const signature = kept.map((one) => `${one.day}:${one.rev}`).join(' ');

  useEffect(() => {
    if (auth.status !== 'signed-in' || !online || signature === '') return;
    let stopped = false;
    let timer = setTimeout(() => {
      void sendKeptDays(userId, {
        save: (day, patch) => repo.saveDayNote(day, patch),
        saved: (day, patch) => followDayNote(queryClient, day, patch),
      }).then(({ failed }) => {
        if (failed && !stopped)
          timer = setTimeout(() => setAttempt((count) => count + 1), RETRY_MS);
      });
    }, PAUSE_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [auth.status, userId, online, signature, attempt, repo, queryClient]);

  useEffect(
    () =>
      onDaysSentElsewhere(userId, (days) => {
        for (const { day, patch } of days) void followDayNote(queryClient, day, patch);
      }),
    [userId, queryClient],
  );

  return null;
}
