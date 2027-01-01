import {
  formatDuration,
  LEVEL_NAMES,
  readDays,
  recapOfDays,
  totalOfDays,
  yearOfGoal,
  type Day,
  type DayEntry,
  type DayProgress,
  type DaySession,
  type DaysData,
  type DaysTotal,
  type EntryType,
} from '@damdipedia/shared';
import { shorten } from '../entry/ask';
import type { ContextSpace, ContextType, LibrarianStore, StoredGoal } from '../librarian/store';
import { entryTitle } from './describe';
import { describeGoal } from './goals';

/**
 * The days of a period as an AI reads them (step 14, lot 2), for the Memory and for Claude: day by
 * day up to a month; beyond, what the period adds up to, the goals of its years (step 15) and what
 * was said of its days. What counts as moving forward is chosen as in the app (packages/shared,
 * days.ts).
 */

/** Up to this many days, each is told. */
const DETAILED_DAYS = 31;
/** The base gives a year and a bit at once (read_days). */
const MAX_DAYS = 400;
const EXCERPT_LIMIT = 300;
const WORDS_LIMIT = 200;
const ADDED_LIMIT = 15;
const LIST_LIMIT = 25;
const GOALS_LIMIT = 60;
const TITLES_LIMIT = 12;
const SAID_DAYS_LIMIT = 60;

/** How a tool names what it cites: a short reference for the Memory, an id and a link for Claude. */
export interface DayNames {
  entry(id: string, title: string): Record<string, unknown>;
  day(day: string): Record<string, unknown>;
}

function dayCount(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
}

/** Why a period cannot be read, or null. */
export function periodProblem(from: string, to: string): string | null {
  if (to < from) return 'La date de fin vient avant la date de début.';
  return dayCount(from, to) > MAX_DAYS ? 'Au plus un an à la fois.' : null;
}

/** Reads a period and tells it; `periodProblem` is null for it. */
export async function daysForAi(
  store: Pick<LibrarianStore, 'readDays' | 'listGoals'>,
  { from, to }: { from: string; to: string },
  known: { spaces: readonly ContextSpace[]; types: readonly ContextType[] },
  names: DayNames,
): Promise<Record<string, unknown>> {
  const detailed = dayCount(from, to) <= DETAILED_DAYS;
  const [data, goals] = await Promise.all([
    store.readDays(from, to, { texts: detailed }),
    detailed ? [] : store.listGoals(null),
  ]);
  return describeDays(data, { from, to, detailed, goals, ...known, names });
}

function describeTotal(total: DaysTotal): Record<string, unknown> {
  return {
    sessions: total.sessions,
    ...(total.minutes > 0 ? { time: formatDuration(total.minutes) } : {}),
    steps_forward: total.advances,
    ...(total.average === null
      ? {}
      : {
          average_mark: `${String(Math.round(total.average * 10) / 10).replace('.', ',')}/5`,
          days_marked: total.rated,
        }),
  };
}

/** What moved about an entry in a day, in words. */
function movesOf({ reached, level, items, fields }: DayProgress): string[] {
  return [
    ...(reached ? ['objectif atteint'] : []),
    ...(level ? [`niveau : ${LEVEL_NAMES[level.from]} → ${LEVEL_NAMES[level.to]}`] : []),
    ...(items.length > 0 ? [`appris : ${items.join(', ')}`] : []),
    ...fields.map(({ label, from, to }) =>
      to === null ? label : `${label} : ${from === null ? to : `${from} → ${to}`}`,
    ),
  ];
}

export function describeDays(
  data: DaysData,
  {
    from,
    to,
    detailed,
    goals,
    spaces,
    types,
    names,
  }: {
    from: string;
    to: string;
    detailed: boolean;
    /** Every goal, for a period that is not told day by day. */
    goals: readonly StoredGoal[];
    spaces: readonly ContextSpace[];
    types: readonly ContextType[];
    names: DayNames;
  },
): Record<string, unknown> {
  const days = [
    ...readDays(
      data,
      types.map(({ id, fields, system_kind }) => ({
        id,
        fields,
        system_kind: (system_kind ?? null) as EntryType['system_kind'],
      })),
    ).values(),
  ].sort((a, b) => a.day.localeCompare(b.day));
  const typeOf = (entry: DayEntry) => types.find((type) => type.id === entry.type_id)?.name ?? '';
  const named = (entry: DayEntry) => names.entry(entry.id, entryTitle(entry.title, null, {}));
  const spaceNames = (ids: readonly string[]) =>
    spaces.filter((space) => ids.includes(space.id)).map((space) => space.name);

  const said = (at: Day, limit: number) => ({
    ...(at.rating === null ? {} : { mark: `${at.rating}/5` }),
    ...(at.note.trim() === '' ? {} : { words: shorten(at.note, limit) }),
  });

  const describeSession = (session: DaySession) => ({
    ...names.entry(session.id, entryTitle(session.title, 'session', { date: session.day })),
    spaces: spaceNames(session.space_ids),
    ...(session.duration_min ? { time: formatDuration(session.duration_min) } : {}),
    excerpt: shorten(session.text, EXCERPT_LIMIT),
  });

  const describeProgress = (progress: DayProgress) => {
    const what = movesOf(progress);
    return {
      ...named(progress.entry),
      type: typeOf(progress.entry),
      ...(what.length > 0 ? { what } : {}),
      ...(progress.worked ? { worked_on: true } : {}),
      ...(progress.worked?.length ? { said_in_session: progress.worked } : {}),
      ...(progress.added ? { new_entry: true } : {}),
    };
  };

  // Told in reading order: the Memory numbers what it is given as it comes.
  const describeDay = (at: Day) => ({
    ...names.day(at.day),
    date: at.day,
    ...said(at, Infinity),
    ...(at.sessions.length > 0 ? { sessions: at.sessions.map(describeSession) } : {}),
    ...(at.progress.length > 0 ? { moved_forward: at.progress.map(describeProgress) } : {}),
    ...(at.added.length > 0
      ? {
          entries_added: at.added
            .slice(0, ADDED_LIMIT)
            .map((entry) => ({ ...named(entry), type: typeOf(entry) })),
          ...(at.added.length > ADDED_LIMIT ? { more_added: at.added.length - ADDED_LIMIT } : {}),
        }
      : {}),
  });

  const recap = recapOfDays(days);
  const period = { from, to };
  if (detailed) {
    return { period, total: describeTotal(recap.total), days: days.map(describeDay) };
  }

  const months = new Map<string, Day[]>();
  for (const at of days) {
    const month = at.day.slice(0, 7);
    months.set(month, [...(months.get(month) ?? []), at]);
  }
  // With words first, then the best marks, when there are too many to tell.
  const spokenOf = days
    .filter((at) => at.rating !== null || at.note.trim() !== '')
    .sort(
      (a, b) =>
        Number(b.note.trim() !== '') - Number(a.note.trim() !== '') ||
        (b.rating ?? 0) - (a.rating ?? 0),
    );
  // What these years were for, and what was reached meanwhile, whatever year it was for.
  const reached = new Map(recap.goals.map(({ entry, day }) => [entry.id, day]));
  const yearOf = (date: string) => Number(date.slice(0, 4));
  const wanted = goals.filter((goal) => {
    const year = yearOfGoal(goal);
    return reached.has(goal.id) || (year !== null && year >= yearOf(from) && year <= yearOf(to));
  });
  return {
    period,
    total: describeTotal(recap.total),
    by_space: recap.spaces.map((one) => ({
      space: spaceNames([one.space_id])[0] ?? 'Sans espace',
      sessions: one.count,
      ...(one.minutes > 0 ? { time: formatDuration(one.minutes) } : {}),
    })),
    by_month: [...months].map(([month, held]) => ({
      month,
      ...describeTotal(totalOfDays(held)),
    })),
    goals: wanted.slice(0, GOALS_LIMIT).map((goal) => ({
      ...names.entry(goal.id, entryTitle(goal.title, 'goal', {})),
      ...describeGoal(goal),
      ...(reached.has(goal.id) ? { reached_on: reached.get(goal.id) } : {}),
    })),
    skills: recap.skills.slice(0, LIST_LIMIT).map(({ entry, level, items }) => ({
      ...named(entry),
      ...(level ? { level: `${LEVEL_NAMES[level.from]} → ${LEVEL_NAMES[level.to]}` } : {}),
      ...(items > 0 ? { things_learned: items } : {}),
    })),
    entries: recap.states.slice(0, LIST_LIMIT).map(({ type_id, label, to: state, entries }) => ({
      type: types.find((type) => type.id === type_id)?.name ?? '',
      state: state ?? label,
      count: entries.length,
      which: entries.slice(0, TITLES_LIMIT).map(named),
    })),
    grown: recap.growth.slice(0, LIST_LIMIT).map(({ entry, label, from: before, to: after }) => ({
      ...named(entry),
      what: `${label} : ${before} → ${after}`,
    })),
    days_spoken_of: spokenOf
      .slice(0, SAID_DAYS_LIMIT)
      .sort((a, b) => a.day.localeCompare(b.day))
      .map((at) => ({ ...names.day(at.day), date: at.day, ...said(at, WORDS_LIMIT) })),
    ...(spokenOf.length > SAID_DAYS_LIMIT
      ? { more_days_spoken_of: spokenOf.length - SAID_DAYS_LIMIT }
      : {}),
    detail: `Pour lire les jours un par un, demande ${DETAILED_DAYS} jours au plus.`,
  };
}
