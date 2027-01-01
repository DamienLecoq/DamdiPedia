import { yearOfGoal } from '@damdipedia/shared';
import type { GoalSummary } from '@/data/repo';

/** Which goals a year shows (step 15). */

/** What an address ends with to open the year at its goals. */
export const GOALS_HASH = '#objectifs';

/**
 * The goals of a year, in the order they were written. After them, those of another year, or of
 * none, `reached` during this one (by id); last, those given up.
 */
export function goalsOfYear(
  goals: readonly GoalSummary[],
  year: number,
  reached: ReadonlyMap<string, string>,
): GoalSummary[] {
  const own = goals.filter((goal) => yearOfGoal(goal) === year);
  return [
    ...own.filter((goal) => goal.status !== 'abandoned'),
    ...goals.filter(
      (goal) => goal.status === 'reached' && reached.has(goal.id) && yearOfGoal(goal) !== year,
    ),
    ...own.filter((goal) => goal.status === 'abandoned'),
  ];
}

/** How many goals « Aujourd’hui » shows. */
const SHOWN_A_DAY = 3;

/**
 * The goals « Aujourd’hui » shows on a day: the open ones of its year, three at most. When there
 * are more, each day shows the next three: none waits behind the same ones.
 */
export function goalsOfDay(goals: readonly GoalSummary[], day: string): GoalSummary[] {
  const year = Number(day.slice(0, 4));
  const open = goals.filter((goal) => goal.status === 'open' && yearOfGoal(goal) === year);
  if (open.length <= SHOWN_A_DAY) return open;
  const first = ((Date.parse(day) / 86_400_000) * SHOWN_A_DAY) % open.length;
  return [...open.slice(first), ...open].slice(0, SHOWN_A_DAY);
}

/** The open goals a year can take up: those of no year, or of one before. */
export function goalsToTakeUp(goals: readonly GoalSummary[], year: number): GoalSummary[] {
  return goals.filter((goal) => goal.status === 'open' && (yearOfGoal(goal) ?? 0) < year);
}
