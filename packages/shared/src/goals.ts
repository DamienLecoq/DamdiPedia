/**
 * Goals (spec 5 and 6.9): entries of the system type 'goal'. A goal never presses (P2): it may aim
 * at a day, be for a whole year, or neither, and one that is not reached is only still open.
 */

export const GOAL_STATUSES = ['open', 'reached', 'abandoned'] as const;
export type GoalStatus = (typeof GOAL_STATUSES)[number];

/** The fields of a goal (spec 10.2), as read. */
export interface GoalFields {
  status: GoalStatus;
  /** The year it is for, when it was given one. */
  year: number | null;
  /** YYYY-MM-DD, when it aims at a day. */
  target_date: string | null;
}

/** The years a goal may be for: the bounds of its field. */
const FIRST_YEAR = 1900;
const LAST_YEAR = 2999;

export function readGoal(fields: Record<string, unknown>): GoalFields {
  const { status, year, target_date } = fields;
  return {
    status: GOAL_STATUSES.find((known) => known === status) ?? 'open',
    year:
      typeof year === 'number' && Number.isInteger(year) && year >= FIRST_YEAR && year <= LAST_YEAR
        ? year
        : null,
    target_date:
      typeof target_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(target_date)
        ? target_date
        : null,
  };
}

/** The year a goal belongs to: its own, else the one of the day it aims at. */
export function yearOfGoal({
  year,
  target_date,
}: Pick<GoalFields, 'year' | 'target_date'>): number | null {
  return year ?? (target_date === null ? null : Number(target_date.slice(0, 4)));
}

/** The skills that serve each goal, by the goal's id: the link may have been made from either. */
export function skillsOfGoals<Skill extends { id: string }>(
  links: ReadonlyArray<{ from_id: string; to_id: string }>,
  skills: readonly Skill[],
): Map<string, Skill[]> {
  const byId = new Map(skills.map((skill) => [skill.id, skill]));
  const served = new Map<string, Skill[]>();
  for (const { from_id, to_id } of links) {
    for (const [skillId, goalId] of [
      [from_id, to_id],
      [to_id, from_id],
    ] as const) {
      const skill = byId.get(skillId);
      if (!skill || byId.has(goalId)) continue;
      served.set(goalId, [...(served.get(goalId) ?? []), skill]);
    }
  }
  return served;
}

/** What starts the line of a list pasted from elsewhere: « - », « • », « 1. », « [ ] », « ☐ ». */
const LIST_MARK = /^(?:(?:[-*+•◦▪–—]|\d{1,3}[.)])\s+|(?:\[[ xX]?\]|[☐☑☒])\s*)+/;

/** The goals typed or pasted in one go, one per line, without the marks of a list. */
export function goalTitles(text: string): string[] {
  return text
    .split(/[\r\n]+/)
    .map((line) => line.trim().replace(LIST_MARK, '').replace(/\s+/g, ' ').trim())
    .filter((title) => title !== '');
}
