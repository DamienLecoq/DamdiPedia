import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useUserId } from '@/auth/auth-context';
import { repoErrorCode, type EntryDetail, type EntryPatch } from '@/data/repo';
import { queryKeys } from '@/data/queries';
import { isOnline } from '@/pwa/online';
import { useServices } from '@/services';
import { keepEdit, readKeptEdit, useKeptEdits } from './kept-edits';
import { sameValue } from './kept-fields';

/** `kept`: saved on this device, without a network; sent when it is back (step 13). */
export type SaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'failed' | 'kept';

const DELAY_MS = 600;
const RETRY_MS = 4000;

function isEmpty(patch: EntryPatch): boolean {
  return Object.keys(patch).length === 0;
}

/**
 * Fields changed in the base meanwhile (by an automation, spec 8.11), merged into fields being
 * edited: a key the base changed, and that was not changed here since `base` was read, takes the
 * base's value. Returns the same object when nothing changes.
 */
export function mergeStoredFields(
  local: Record<string, unknown>,
  base: Record<string, unknown>,
  stored: Record<string, unknown>,
): Record<string, unknown> {
  let next = local;
  for (const key of new Set([...Object.keys(base), ...Object.keys(stored)])) {
    if (sameValue(base[key], stored[key]) || !sameValue(local[key], base[key])) continue;
    if (next === local) next = { ...local };
    if (stored[key] === undefined) delete next[key];
    else next[key] = stored[key];
  }
  return next;
}

/**
 * The screens follow a change saved to an entry: the entry itself, with its fields as the base keeps
 * them (`stored`), and the lists, links and searches that show it.
 */
export function followEntrySave(
  queryClient: QueryClient,
  entryId: string,
  patch: EntryPatch,
  stored: Record<string, unknown>,
): void {
  // Coming back shows the latest text at once; the fields with what the automations of its type
  // changed.
  queryClient.setQueryData<EntryDetail | null>(queryKeys.entry(entryId), (old) =>
    old ? { ...old, ...patch, fields: stored } : old,
  );
  // A session that mentions an entry works on it: its automations may have changed it.
  if ('content' in patch || 'fields' in patch) {
    void queryClient.invalidateQueries({
      queryKey: ['entry'],
      predicate: (query) => query.queryKey[1] !== entryId,
    });
  }
  void queryClient.invalidateQueries({ queryKey: queryKeys.allSpaceEntries });
  void queryClient.invalidateQueries({ queryKey: queryKeys.allSearch });
  // Its links follow its @ mentions and its link fields; its title shows in the links and
  // mentions of others.
  if ('content' in patch || 'fields' in patch || 'title' in patch) {
    void queryClient.invalidateQueries({ queryKey: queryKeys.allEntryLinks });
    void queryClient.invalidateQueries({ queryKey: queryKeys.skillLinks });
  }
  // A skill or a goal shows its title, its level or its status in its space; a lesson, whether it
  // was seen, beside the things to know it teaches and in the next step.
  if ('fields' in patch || 'title' in patch) {
    void queryClient.invalidateQueries({ queryKey: queryKeys.skills });
    void queryClient.invalidateQueries({ queryKey: queryKeys.goals });
    void queryClient.invalidateQueries({ queryKey: queryKeys.nextLessons });
    void queryClient.invalidateQueries({ queryKey: queryKeys.allSkillItems });
  }
  if ('title' in patch) {
    void queryClient.invalidateQueries({ queryKey: queryKeys.allFoundEntries });
    void queryClient.invalidateQueries({ queryKey: queryKeys.allEntryTitles });
  }
}

/**
 * Saves an entry while it is being edited: changes are grouped, sent 600 ms after the last one,
 * one request at a time and in order. A failed save is kept and retried. Leaving the screen or
 * hiding the tab sends what is left. Without a network, changes are kept on this device instead,
 * after any kept before, and sent when it is back (step 13, entry/KeptEdits).
 */
export function useAutosave(entryId: string) {
  const { repo } = useServices();
  const userId = useUserId();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<SaveStatus>('idle');
  const keptHere = useKeptEdits(userId).some((edit) => edit.entryId === entryId);
  const pending = useRef<EntryPatch>({});
  const chain = useRef<Promise<void>>(Promise.resolve());
  const timer = useRef<number | undefined>(undefined);
  // The retry timer calls the latest flush through this ref.
  const flushRef = useRef<() => Promise<void>>(() => Promise.resolve());

  /** Keeps changes on this device, from the entry as last read. False when it cannot. */
  const keep = useCallback(
    (patch: EntryPatch): boolean => {
      const read = queryClient.getQueryData<EntryDetail | null>(queryKeys.entry(entryId));
      if (!read) return false;
      try {
        keepEdit(
          userId,
          entryId,
          { title: read.title, fields: read.fields, content: read.content },
          patch,
        );
        return true;
      } catch {
        return false;
      }
    },
    [entryId, queryClient, userId],
  );

  const flush = useCallback((): Promise<void> => {
    window.clearTimeout(timer.current);
    chain.current = chain.current.then(async () => {
      const patch = pending.current;
      if (isEmpty(patch)) return;
      pending.current = {};
      // Without a network, or after changes already kept: kept too, sent with them in order.
      if ((!isOnline() || readKeptEdit(userId, entryId) !== null) && keep(patch)) {
        setStatus(isEmpty(pending.current) ? 'kept' : 'pending');
        return;
      }
      setStatus('saving');
      try {
        const stored = await repo.updateEntry(entryId, patch);
        followEntrySave(queryClient, entryId, patch, stored);
        setStatus(isEmpty(pending.current) ? 'saved' : 'pending');
      } catch (error) {
        // The network dropped on the way: kept on this device.
        if (repoErrorCode(error) === 'network' && keep(patch)) {
          setStatus(isEmpty(pending.current) ? 'kept' : 'pending');
          return;
        }
        // Newer changes win over the failed ones.
        pending.current = { ...patch, ...pending.current };
        setStatus('failed');
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => void flushRef.current(), RETRY_MS);
      }
    });
    return chain.current;
  }, [entryId, keep, queryClient, repo, userId]);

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

  /** Fields the base changed meanwhile (`mergeStoredFields`) are kept in what is left to send. */
  const rebase = useCallback((base: Record<string, unknown>, stored: Record<string, unknown>) => {
    const fields = pending.current.fields;
    if (fields)
      pending.current = { ...pending.current, fields: mergeStoredFields(fields, base, stored) };
  }, []);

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

  // The changes kept here are sent: saved.
  const shown: SaveStatus = status === 'kept' && !keptHere ? 'saved' : status;
  return { status: shown, queue, flush, rebase, userId };
}
