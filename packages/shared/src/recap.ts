import { spacesOfDay, totalOfDays, type Day, type DayEntry, type DaysTotal } from './days';
import type { SkillLevel } from './skills';

/**
 * What a period holds, a month or a year, once its days are put together (step 14, lot 2): the time
 * given to each space, what moved from its first day to its last, and its best days. The app shows
 * it, the Memory and Claude read it.
 *
 * As for a day, facts and never goals (spec P2): nothing is compared to another period, and nothing
 * says what is missing.
 */

/** A skill: the levels it climbed, and how many of its things to know were checked. */
export interface SkillRecap {
  entry: DayEntry;
  level: { from: SkillLevel; to: SkillLevel } | null;
  items: number;
}

/** The entries of a type that took the same status, or whose same box was checked. */
export interface StateRecap {
  type_id: string;
  field: string;
  label: string;
  /** The status; null for a box checked. */
  to: string | null;
  entries: DayEntry[];
}

/** A number of an entry that grew: hours played, a record. */
export interface GrowthRecap {
  entry: DayEntry;
  label: string;
  from: string;
  to: string;
}

export interface Recap {
  total: DaysTotal;
  /** Most time first; a session counts in its first space. */
  spaces: Array<{ space_id: string; minutes: number; count: number }>;
  /** The goals reached, in the order they were. */
  goals: Array<{ entry: DayEntry; day: string }>;
  /** Those that climbed first, the highest first; then those with the most things learned. */
  skills: SkillRecap[];
  /** The state each entry ended the period in, the most common first. */
  states: StateRecap[];
  /** Those that grew on the most days first. */
  growth: GrowthRecap[];
  /** The days marked 4 or 5, the best first. */
  best: Day[];
}

/** A day among the best has at least this mark. */
const BEST_FROM = 4;

/** The best mark first, then the days with words, then those that held the most. */
function bestFirst(a: Day, b: Day): number {
  return (
    (b.rating ?? 0) - (a.rating ?? 0) ||
    Number(b.note.trim() !== '') - Number(a.note.trim() !== '') ||
    b.advances - a.advances ||
    b.minutes - a.minutes ||
    a.day.localeCompare(b.day)
  );
}

export function recapOfDays(period: Iterable<Day>): Recap {
  const days = [...period].sort((a, b) => a.day.localeCompare(b.day));
  const spaces = new Map<string, Recap['spaces'][number]>();
  const goals = new Map<string, Recap['goals'][number]>();
  const skills = new Map<string, SkillRecap>();
  const states = new Map<string, Omit<StateRecap, 'entries'> & { entry: DayEntry }>();
  const growth = new Map<string, GrowthRecap & { times: number }>();

  for (const at of days) {
    for (const { space_id, minutes, count } of spacesOfDay(at)) {
      const found = spaces.get(space_id) ?? { space_id, minutes: 0, count: 0 };
      found.minutes += minutes;
      found.count += count;
      spaces.set(space_id, found);
    }
    for (const { entry, reached, level, items, fields } of at.progress) {
      if (reached) goals.set(entry.id, { entry, day: at.day });
      if (level || items.length > 0) {
        const found = skills.get(entry.id) ?? { entry, level: null, items: 0 };
        if (level) found.level = { from: found.level?.from ?? level.from, to: level.to };
        found.items += items.length;
        skills.set(entry.id, found);
      }
      for (const { key, label, from, to } of fields) {
        const id = `${entry.id}:${key}`;
        if (from !== null && to !== null) {
          const found = growth.get(id);
          growth.set(id, {
            entry,
            label,
            from: found?.from ?? from,
            to,
            times: (found?.times ?? 0) + 1,
          });
        } else {
          // The last state of the period: « En cours », then « Fini », is « Fini ».
          states.set(id, { entry, type_id: entry.type_id, field: key, label, to });
        }
      }
    }
  }

  const groups = new Map<string, StateRecap>();
  for (const { entry, ...state } of states.values()) {
    const id = `${state.type_id}:${state.field}:${state.to ?? ''}`;
    const found = groups.get(id) ?? { ...state, entries: [] };
    found.entries.push(entry);
    groups.set(id, found);
  }

  return {
    total: totalOfDays(days),
    spaces: [...spaces.values()].sort((a, b) => b.minutes - a.minutes || b.count - a.count),
    goals: [...goals.values()].sort((a, b) => a.day.localeCompare(b.day)),
    skills: [...skills.values()].sort(
      (a, b) =>
        Number(b.level !== null) - Number(a.level !== null) ||
        (b.level?.to ?? 0) - (a.level?.to ?? 0) ||
        b.items - a.items,
    ),
    states: [...groups.values()].sort((a, b) => b.entries.length - a.entries.length),
    growth: [...growth.values()]
      .sort((a, b) => b.times - a.times)
      .map(({ entry, label, from, to }) => ({ entry, label, from, to })),
    best: days.filter((at) => (at.rating ?? 0) >= BEST_FROM).sort(bestFirst),
  };
}
