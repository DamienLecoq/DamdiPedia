import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { queryKeys } from '@/data/queries';
import type {
  EntryDetail,
  GoalSummary,
  KeptEditResult,
  NextLesson,
  SkillItem,
  SkillSummary,
  SpaceEntry,
} from '@/data/repo';
import type { TierPlacement } from '@damdipedia/shared';
import type { KeptChange } from './kept-changes';
import { withKeptFields, type KeptEdit } from './kept-edits';
import {
  withKeptEntries,
  withKeptGoals,
  withKeptItems,
  withKeptLessons,
  withKeptOpenItems,
  withKeptPlacements,
  withKeptSkills,
} from './kept-view';
import { followEntrySave } from './useAutosave';

/**
 * The screens once what was kept on this device is sent (step 13). What they show does not move:
 * what they read takes the changes at the moment they are forgotten here, then it is read again,
 * with what the rules of the types changed in turn.
 */

/** What a change to an entry shows in. */
export const EDIT_READS: readonly QueryKey[] = [
  ['entry'],
  queryKeys.allSpaceEntries,
  queryKeys.skills,
  queryKeys.goals,
  queryKeys.nextLessons,
  queryKeys.allSkillItems,
  queryKeys.allDays,
];

/** What the things checked and the entries placed show in. */
export function changeReads(changes: readonly KeptChange[]): QueryKey[] {
  const views = new Set(
    changes.flatMap((change) => (change.kind === 'place' ? [change.viewId] : [])),
  );
  return [
    ...[...views].map((viewId) => queryKeys.placements(viewId)),
    // A thing checked works on its skill: the rules of its type may change its level.
    ...(changes.some((change) => change.kind === 'check')
      ? [
          queryKeys.allSkillItems,
          queryKeys.skills,
          ['entry'],
          queryKeys.allSpaceEntries,
          queryKeys.allDays,
        ]
      : []),
  ];
}

/** Reads in progress may be from before what was just sent: given up, and made again after. */
export async function giveUpReads(queryClient: QueryClient, keys: readonly QueryKey[]) {
  await Promise.all(keys.map((queryKey) => queryClient.cancelQueries({ queryKey })));
}

export function readAgain(queryClient: QueryClient, keys: readonly QueryKey[]): void {
  for (const queryKey of keys) void queryClient.invalidateQueries({ queryKey });
}

/** `result`: what the base answered; null when another tab of the app sent it. */
export function followKeptEdit(
  queryClient: QueryClient,
  edit: KeptEdit,
  result: KeptEditResult | null,
): void {
  queryClient.setQueriesData<SpaceEntry[]>({ queryKey: queryKeys.allSpaceEntries }, (entries) =>
    entries ? withKeptEntries(entries, [edit]) : entries,
  );
  queryClient.setQueryData<SkillSummary[]>(queryKeys.skills, (skills) =>
    skills ? withKeptSkills(skills, [edit], []) : skills,
  );
  queryClient.setQueryData<GoalSummary[]>(queryKeys.goals, (goals) =>
    goals ? withKeptGoals(goals, [edit]) : goals,
  );
  queryClient.setQueryData<NextLesson[]>(queryKeys.nextLessons, (lessons) =>
    lessons ? withKeptLessons(lessons, [edit], false) : lessons,
  );
  const read = queryClient.getQueryData<EntryDetail | null>(queryKeys.entry(edit.entryId));
  const stored = result?.fields ?? withKeptFields(read?.fields ?? {}, edit);
  followEntrySave(queryClient, edit.entryId, edit.patch, stored);
  readAgain(queryClient, EDIT_READS);
  if (result?.conflict !== false) readAgain(queryClient, [queryKeys.versions(edit.entryId)]);
}

export function followKeptChanges(queryClient: QueryClient, changes: readonly KeptChange[]): void {
  const open = queryKeys.openSkillItems;
  queryClient.setQueryData<SkillItem[]>(open, (items) =>
    items ? withKeptOpenItems(items, changes) : items,
  );
  for (const [key] of queryClient.getQueriesData<SkillItem[]>({
    queryKey: queryKeys.allSkillItems,
  })) {
    if (key[1] === open[1]) continue;
    queryClient.setQueryData<SkillItem[]>(key, (items) =>
      items ? withKeptItems(items, changes) : items,
    );
  }
  queryClient.setQueryData<SkillSummary[]>(queryKeys.skills, (skills) =>
    skills ? withKeptSkills(skills, [], changes) : skills,
  );
  for (const change of changes) {
    if (change.kind !== 'place') continue;
    queryClient.setQueryData<TierPlacement[]>(queryKeys.placements(change.viewId), (placements) =>
      placements ? withKeptPlacements(change.viewId, placements, [change]) : placements,
    );
  }
  readAgain(queryClient, changeReads(changes));
}
