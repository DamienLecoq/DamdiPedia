import { LESSON_FIELDS, readGoal, type TierPlacement } from '@damdipedia/shared';
import {
  readLevel,
  type GoalSummary,
  type NextLesson,
  type SkillItem,
  type SkillSummary,
  type SpaceEntry,
} from '@/data/repo';
import type { KeptChange, KeptCheck, KeptPlace } from './kept-changes';
import { withKeptFields, type KeptEdit } from './kept-edits';

/**
 * What the lists show: what was last read, with what was changed on this device and not sent yet
 * over it (step 13). Without a network it stays so until it is back; with one, for the time of
 * the sending. Each gives back the list it was given when nothing of it changed here.
 */

function editsOf(edits: readonly KeptEdit[]): Map<string, KeptEdit> {
  return new Map(edits.map((edit) => [edit.entryId, edit]));
}

export function withKeptEntries(entries: SpaceEntry[], edits: readonly KeptEdit[]): SpaceEntry[] {
  const kept = editsOf(edits);
  if (!entries.some((entry) => kept.has(entry.id))) return entries;
  return entries.map((entry) => {
    const edit = kept.get(entry.id);
    if (!edit) return entry;
    return {
      ...entry,
      title: edit.patch.title ?? entry.title,
      fields: withKeptFields(entry.fields, edit),
      updated_at: edit.at ?? entry.updated_at,
    };
  });
}

function laterOf(a: string | null, b: string): string {
  return a !== null && Date.parse(a) >= Date.parse(b) ? a : b;
}

/** Their title, their level and the count of their things to know. */
export function withKeptSkills(
  skills: SkillSummary[],
  edits: readonly KeptEdit[],
  changes: readonly KeptChange[],
): SkillSummary[] {
  const kept = editsOf(edits);
  const checks = changes.filter((change): change is KeptCheck => change.kind === 'check');
  const checked = new Set(checks.map((check) => check.skillId));
  if (!skills.some((skill) => kept.has(skill.id) || checked.has(skill.id))) return skills;
  return skills.map((skill) => {
    const edit = kept.get(skill.id);
    if (!edit && !checked.has(skill.id)) return skill;
    const fields = edit ? withKeptFields(skill.fields, edit) : skill.fields;
    const next = {
      ...skill,
      title: edit?.patch.title ?? skill.title,
      fields,
      ...readLevel(fields),
    };
    if (edit?.at && next.level !== skill.level) {
      next.last_worked_at = laterOf(next.last_worked_at, edit.at);
    }
    for (const check of checks) {
      if (check.skillId !== skill.id) continue;
      next.items_done += Number(check.done) - Number(check.was);
      if (check.done) next.last_worked_at = laterOf(next.last_worked_at, check.at);
    }
    // The count read may be from another moment than what was changed here.
    next.items_done = Math.min(Math.max(next.items_done, 0), next.items_total);
    return next;
  });
}

export function withKeptGoals(goals: GoalSummary[], edits: readonly KeptEdit[]): GoalSummary[] {
  const kept = editsOf(edits);
  if (!goals.some((goal) => kept.has(goal.id))) return goals;
  return goals.map((goal) => {
    const edit = kept.get(goal.id);
    if (!edit) return goal;
    const { status, year, target_date } = goal;
    return {
      ...goal,
      title: edit.patch.title ?? goal.title,
      ...readGoal(withKeptFields({ status, year, target_date }, edit)),
    };
  });
}

export function withKeptItems(items: SkillItem[], changes: readonly KeptChange[]): SkillItem[] {
  const checks = new Map(
    changes.flatMap((change) => (change.kind === 'check' ? [[change.id, change] as const] : [])),
  );
  const differs = (item: SkillItem) => (checks.get(item.id)?.done ?? item.done) !== item.done;
  if (!items.some(differs)) return items;
  return items.map((item) => {
    const check = checks.get(item.id);
    if (!check || check.done === item.done) return item;
    return { ...item, done: check.done, done_at: check.done ? check.at : null };
  });
}

/** The things to know not checked yet: those just checked here leave. */
export function withKeptOpenItems(items: SkillItem[], changes: readonly KeptChange[]): SkillItem[] {
  const next = withKeptItems(items, changes);
  return next.some((item) => item.done) ? next.filter((item) => !item.done) : next;
}

/** Whether a next lesson was just seen: the one after it in its playlist is not read yet. */
export function justSeen(lesson: NextLesson): boolean {
  return lesson.lesson_fields[LESSON_FIELDS.seen] === true;
}

/**
 * The next lesson of each playlist. One just seen here stays until the one after it is read; when
 * that has to wait (`held`), it leaves.
 */
export function withKeptLessons(
  lessons: NextLesson[],
  edits: readonly KeptEdit[],
  held: boolean,
): NextLesson[] {
  const kept = editsOf(edits);
  const shown = lessons.some((lesson) => kept.has(lesson.lesson_id))
    ? lessons.map((lesson) => {
        const edit = kept.get(lesson.lesson_id);
        return edit
          ? { ...lesson, lesson_fields: withKeptFields(lesson.lesson_fields, edit) }
          : lesson;
      })
    : lessons;
  return held && shown.some(justSeen) ? shown.filter((lesson) => !justSeen(lesson)) : shown;
}

export function withKeptPlacements(
  viewId: string,
  placements: TierPlacement[],
  changes: readonly KeptChange[],
): TierPlacement[] {
  const moved = changes.filter(
    (change): change is KeptPlace => change.kind === 'place' && change.viewId === viewId,
  );
  if (moved.length === 0) return placements;
  const ids = new Set(moved.map((place) => place.entryId));
  return [
    ...placements.filter((placement) => !ids.has(placement.entry_id)),
    ...moved.flatMap(({ entryId, tier, rank }) =>
      tier === null ? [] : [{ view_id: viewId, entry_id: entryId, tier, rank }],
    ),
  ];
}
