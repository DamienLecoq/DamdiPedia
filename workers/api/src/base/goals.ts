import { yearOfGoal, type GoalStatus } from '@damdipedia/shared';
import type { StoredGoal } from '../librarian/store';

/**
 * A goal as an AI reads it (spec 6.9), for the Memory and for Claude. One that is still open is a
 * wish, never something late (P2): nothing here says what time is left.
 */

const STATES: Record<GoalStatus, string> = {
  open: 'ouvert',
  reached: 'atteint',
  abandoned: 'abandonné',
};

/** What is known of a goal besides its name: its state, and the year and the day it is for. */
export function describeGoal(
  goal: Pick<StoredGoal, 'status' | 'year' | 'target_date'>,
): Record<string, unknown> {
  const year = yearOfGoal(goal);
  return {
    state: STATES[goal.status],
    ...(year === null ? {} : { year }),
    ...(goal.target_date === null ? {} : { target_date: goal.target_date }),
  };
}
