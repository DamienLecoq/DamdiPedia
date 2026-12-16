import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { EntryDetail, EntryPatch } from '@/data/repo';
import { queryKeys } from '@/data/queries';
import { useServices } from '@/services';

export type SaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'failed';

const DELAY_MS = 600;
const RETRY_MS = 4000;

function isEmpty(patch: EntryPatch): boolean {
  return Object.keys(patch).length === 0;
}

/**
 * Saves an entry while it is being edited: changes are grouped, sent 600 ms after the last one,
 * one request at a time and in order. A failed save is kept and retried. Leaving the screen or
 * hiding the tab sends what is left.
 */
export function useAutosave(entryId: string) {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<SaveStatus>('idle');
  const pending = useRef<EntryPatch>({});
  const chain = useRef<Promise<void>>(Promise.resolve());
  const timer = useRef<number | undefined>(undefined);
  // The retry timer calls the latest flush through this ref.
  const flushRef = useRef<() => Promise<void>>(() => Promise.resolve());

  const flush = useCallback((): Promise<void> => {
    window.clearTimeout(timer.current);
    chain.current = chain.current.then(async () => {
      const patch = pending.current;
      if (isEmpty(patch)) return;
      pending.current = {};
      setStatus('saving');
      try {
        await repo.updateEntry(entryId, patch);
        // The cached entry follows, so that coming back shows the latest text at once.
        queryClient.setQueryData<EntryDetail | null>(queryKeys.entry(entryId), (old) =>
          old ? { ...old, ...patch } : old,
        );
        void queryClient.invalidateQueries({ queryKey: queryKeys.allSpaceEntries });
        void queryClient.invalidateQueries({ queryKey: queryKeys.allSearch });
        // Its links follow its @ mentions and its link fields; its title shows in the links and
        // mentions of others.
        if ('content' in patch || 'fields' in patch || 'title' in patch) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.allEntryLinks });
          void queryClient.invalidateQueries({ queryKey: queryKeys.skillLinks });
        }
        // A skill or a goal shows its title, its level or its status in its space.
        if ('fields' in patch || 'title' in patch) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.skills });
          void queryClient.invalidateQueries({ queryKey: queryKeys.goals });
        }
        if ('title' in patch) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.allFoundEntries });
          void queryClient.invalidateQueries({ queryKey: queryKeys.allEntryTitles });
        }
        setStatus(isEmpty(pending.current) ? 'saved' : 'pending');
      } catch {
        // Newer changes win over the failed ones.
        pending.current = { ...patch, ...pending.current };
        setStatus('failed');
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => void flushRef.current(), RETRY_MS);
      }
    });
    return chain.current;
  }, [entryId, queryClient, repo]);

  useLayoutEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  const queue = useCallback(
    (patch: EntryPatch) => {
      pending.current = { ...pending.current, ...patch };
      setStatus('pending');
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void flush(), DELAY_MS);
    },
    [flush],
  );

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') void flush();
    };
    // Closing the tab with unsaved changes asks for confirmation.
    const onUnload = (event: BeforeUnloadEvent) => {
      if (isEmpty(pending.current)) return;
      event.preventDefault();
      void flush();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('beforeunload', onUnload);
      void flush();
    };
  }, [flush]);

  return { status, queue, flush };
}
