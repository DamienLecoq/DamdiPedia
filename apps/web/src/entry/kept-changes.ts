import type { NewPlacement } from '@/data/repo';
import {
  onSentElsewhere,
  readList,
  sendList,
  useSendingFailed,
  useStoredList,
  writeList,
} from '@/lib/stored-list';

/**
 * What was checked and placed on this device and not sent yet (step 13): kept in this browser
 * first, shown at once, then sent, with or without a network. For each thing to know, and each
 * entry of a tier list, the last gesture is the one that counts.
 */
export type KeptChange = KeptCheck | KeptPlace;

/** A thing to know checked, or not. */
export interface KeptCheck {
  kind: 'check';
  id: string;
  skillId: string;
  /** The title of its skill: the line that says what waits names it. */
  title: string;
  done: boolean;
  /** What the base holds: the count its skill shows moves by the difference. */
  was: boolean;
  /** When it was checked: the calendar puts it on that day. */
  at: string;
  /** Grows with each gesture: a sending knows whether another came meanwhile. */
  rev: number;
}

/** An entry put in a tier of a tier list, at a rank; without a tier, it waits again under them. */
export interface KeptPlace {
  kind: 'place';
  viewId: string;
  /** The name of the tier list. */
  title: string;
  entryId: string;
  tier: string | null;
  rank: number;
  rev: number;
}

function changesKey(userId: string): string {
  return `damdipedia:kept-changes:${userId}`;
}

/** What a gesture is about: the next one on the same thing replaces it. */
export function changeId(change: KeptChange): string {
  return change.kind === 'check'
    ? `check:${change.id}`
    : `place:${change.viewId}:${change.entryId}`;
}

function isKeptChange(value: unknown): value is KeptChange {
  if (typeof value !== 'object' || value === null) return false;
  const change = value as Record<string, unknown>;
  if (typeof change.title !== 'string' || typeof change.rev !== 'number') return false;
  if (change.kind === 'check') {
    return (
      typeof change.id === 'string' &&
      typeof change.skillId === 'string' &&
      typeof change.done === 'boolean' &&
      typeof change.was === 'boolean' &&
      typeof change.at === 'string'
    );
  }
  return (
    change.kind === 'place' &&
    typeof change.viewId === 'string' &&
    typeof change.entryId === 'string' &&
    (typeof change.tier === 'string' || change.tier === null) &&
    typeof change.rank === 'number'
  );
}

export function readKeptChanges(userId: string): KeptChange[] {
  return readList(changesKey(userId), isKeptChange);
}

/** Written in this tab alone when this browser stores nothing: sent all the same. */
function write(userId: string, changes: readonly KeptChange[]): void {
  writeList(changesKey(userId), changes, { orInTab: true });
}

/** Keeps a thing to know checked, or not, from the state its list shows. */
export function keepCheck(
  userId: string,
  { id, skillId, title, done }: Pick<KeptCheck, 'id' | 'skillId' | 'title' | 'done'>,
): void {
  const changes = readKeptChanges(userId);
  const kept = changes.find((one): one is KeptCheck => one.kind === 'check' && one.id === id);
  const check: KeptCheck = {
    kind: 'check',
    id,
    skillId,
    title,
    done,
    was: kept?.was ?? !done,
    at: new Date().toISOString(),
    rev: (kept?.rev ?? 0) + 1,
  };
  write(userId, [...changes.filter((change) => change !== kept), check]);
}

/** Keeps entries put in the tiers of a tier list, and others taken out of them. */
export function keepPlaces(
  userId: string,
  view: { id: string; name: string },
  place: readonly NewPlacement[],
  unplace: readonly string[],
): void {
  const changes = new Map(readKeptChanges(userId).map((change) => [changeId(change), change]));
  const out = unplace.map((entryId) => ({ entry_id: entryId, tier: null, rank: 0 }));
  for (const { entry_id, tier, rank } of [...place, ...out]) {
    const next: KeptPlace = {
      kind: 'place',
      viewId: view.id,
      title: view.name,
      entryId: entry_id,
      tier,
      rank,
      rev: 1,
    };
    const id = changeId(next);
    changes.set(id, { ...next, rev: (changes.get(id)?.rev ?? 0) + 1 });
  }
  write(userId, [...changes.values()]);
}

/** What was checked and placed here, waiting to be sent. */
export function useKeptChanges(userId: string): KeptChange[] {
  return useStoredList(changesKey(userId), isKeptChange);
}

/** Their last sending failed: they wait for the next one. */
export function useChangesFailed(userId: string): boolean {
  return useSendingFailed(changesKey(userId));
}

/** Another tab of the app sent some of them. */
export function onChangesSentElsewhere(
  userId: string,
  listener: (changes: KeptChange[]) => void,
): () => void {
  return onSentElsewhere(changesKey(userId), isKeptChange, changeId, listener);
}

export interface ChangeSender {
  apply: (changes: readonly KeptChange[]) => Promise<void>;
  /** Once applied, as they are forgotten here: what the screens read follows at that moment. */
  applied: (changes: readonly KeptChange[]) => void;
}

/** Sends what was checked and placed here, all in one go. What failed is sent again next time. */
export function sendKeptChanges(
  userId: string,
  sender: ChangeSender,
): Promise<{ failed: boolean }> {
  return sendList(changesKey(userId), async () => {
    const changes = readKeptChanges(userId);
    if (changes.length === 0) return { failed: false };
    try {
      await sender.apply(changes);
    } catch {
      return { failed: true };
    }
    sender.applied(changes);
    const sent = new Map(changes.map((change) => [changeId(change), change]));
    write(
      userId,
      readKeptChanges(userId).flatMap((change) => {
        const told = sent.get(changeId(change));
        if (!told) return [change];
        if (told.rev === change.rev) return [];
        // Changed again meanwhile: sent next, from what the base now holds.
        return change.kind === 'check' && told.kind === 'check'
          ? [{ ...change, was: told.done }]
          : [change];
      }),
    );
    return { failed: false };
  });
}
