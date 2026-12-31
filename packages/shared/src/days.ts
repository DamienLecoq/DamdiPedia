import { z } from 'zod';
import { formatDuration, readFieldValue, type FieldDef } from './fields';
import type { EntryType } from './model';
import { LESSON_FIELDS } from './playlist';
import { isSkillLevel, type SkillLevel } from './skills';

/**
 * The calendar of days (step 14): what each day held. Its sessions, what moved forward, the entries
 * added, and what the user says of it: a mark out of 5 and a few words. The base gives a period in
 * one go (read_days); here, it is put day by day, and what counts as moving forward is chosen. The
 * app and the API Worker read the days the same way.
 *
 * Facts, never goals (spec P2): no streak, no empty day pointed at, nothing that went back.
 */

/** The marks a day can have; a day without one is not marked. */
export const DAY_RATINGS = [1, 2, 3, 4, 5] as const;
export type DayRating = (typeof DAY_RATINGS)[number];

/** A few words on a day, not a page. */
export const DAY_NOTE_MAX = 1000;

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const rating = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]);

const daySessionSchema = z.object({
  id: z.string(),
  day,
  title: z.string(),
  duration_min: z.number().nullable(),
  space_ids: z.array(z.string()),
  /** The start of its text; empty when the period is read without the texts. */
  text: z.string(),
  /** Its first photo. */
  picture_id: z.string().nullable(),
  created_at: z.string(),
});
export type DaySession = z.infer<typeof daySessionSchema>;

const namedEntrySchema = z.object({
  id: z.string(),
  title: z.string(),
  type_id: z.string(),
  space_ids: z.array(z.string()),
});
/** An entry a day names. */
export type DayEntry = z.infer<typeof namedEntrySchema>;

const dayNoteSchema = z.object({ day, rating: rating.nullable(), note: z.string() });
/** What the user says of a day: its mark and its words, each optional. */
export type DayNote = z.infer<typeof dayNoteSchema>;
/** A change to it: only what it holds changes. */
export type DayNotePatch = Partial<Pick<DayNote, 'rating' | 'note'>>;

/** A period, as read_days gives it. */
export const daysDataSchema = z.object({
  sessions: z.array(daySessionSchema),
  /** The things to know checked. */
  items: z.array(z.object({ id: z.string(), day, entry_id: z.string(), label: z.string() })),
  /** One per entry, field and day: from the first value to the last, and the value it has now. */
  changes: z.array(
    z.object({
      day,
      entry_id: z.string(),
      field: z.string(),
      before: z.unknown(),
      after: z.unknown(),
      now: z.unknown(),
    }),
  ),
  /** The skills a session is evidence for, with what it says of them. */
  worked: z.array(
    z.object({
      day,
      entry_id: z.string(),
      session_id: z.string(),
      note: z.string().nullable(),
    }),
  ),
  added: z.array(z.object({ day, entry_id: z.string() })),
  /** The entries named above. */
  entries: z.array(namedEntrySchema),
  notes: z.array(dayNoteSchema),
});
export type DaysData = z.infer<typeof daysDataSchema>;

export function emptyDays(): DaysData {
  return { sessions: [], items: [], changes: [], worked: [], added: [], entries: [], notes: [] };
}

/** A field that moved forward: « Statut : Fini », « Heures : 2 h → 5 h », « Vue ». */
export interface FieldAdvance {
  key: string;
  label: string;
  /** For a number that grew: what it was. */
  from: string | null;
  /** Null for a box checked: its label says it all. */
  to: string | null;
}

/** What moved forward about an entry in a day. */
export interface DayProgress {
  entry: DayEntry;
  /** The entry was added that day. */
  added: boolean;
  /** A goal reached. */
  reached: boolean;
  /** A skill that went up. */
  level: { from: SkillLevel; to: SkillLevel } | null;
  /** Its things to know checked. */
  items: string[];
  fields: FieldAdvance[];
  /** What the sessions of the day say of a skill they worked on; null when none did. */
  worked: string[] | null;
}

/** A day of the calendar. */
export interface Day {
  day: string;
  sessions: DaySession[];
  /** The time of the sessions whose duration is known, in minutes. */
  minutes: number;
  progress: DayProgress[];
  /** How many things moved forward. */
  advances: number;
  /** The entries added, without those that also moved forward (`progress` says so). */
  added: DayEntry[];
  rating: DayRating | null;
  note: string;
}

const decimals = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });

function numberText(def: FieldDef, value: number): string {
  if (def.kind === 'duration') return formatDuration(value);
  return def.unit ? `${decimals.format(value)} ${def.unit}` : decimals.format(value);
}

/**
 * What a change of a field says of a day, or null when it is no step forward:
 * - a status set, except to the first one, where everything starts (« À faire »);
 * - a box checked, unless it was unchecked since: it was a mistake;
 * - a number that grew from another (hours played, page reached, record), not a first value.
 */
export function fieldAdvance(
  def: FieldDef,
  change: { before: unknown; after: unknown; now: unknown },
): FieldAdvance | null {
  const { key, label } = def;
  switch (def.kind) {
    case 'status': {
      const after = readFieldValue(def, change.after);
      if (after === undefined || after === def.options?.[0]?.value) return null;
      const option = def.options?.find((one) => one.value === after);
      return option ? { key, label, from: null, to: option.label } : null;
    }
    case 'checkbox':
      return change.after === true && change.now === true
        ? { key, label, from: null, to: null }
        : null;
    case 'number':
    case 'duration': {
      const { before, after } = change;
      // The place of a lesson in its playlist follows the playlist: nothing was done.
      if (key === LESSON_FIELDS.order) return null;
      if (typeof before !== 'number' || typeof after !== 'number' || after <= before) return null;
      return { key, label, from: numberText(def, before), to: numberText(def, after) };
    }
    default:
      return null;
  }
}

/** Goals first, then what was learned, then the other entries, then what was only worked on. */
function rank(progress: DayProgress): number {
  if (progress.reached) return 0;
  if (progress.level || progress.items.length > 0) return 1;
  return progress.fields.length > 0 ? 2 : 3;
}

/** How many steps forward an entry made in a day: working on a skill is no step by itself. */
export function advanceCount(progress: DayProgress): number {
  return (
    (progress.reached ? 1 : 0) +
    (progress.level ? 1 : 0) +
    progress.items.length +
    progress.fields.length
  );
}

type DayType = Pick<EntryType, 'id' | 'system_kind' | 'fields'>;

/** A day that holds nothing. */
export function emptyDay(day: string): Day {
  return {
    day,
    sessions: [],
    minutes: 0,
    progress: [],
    advances: 0,
    added: [],
    rating: null,
    note: '',
  };
}

/** The days of a period that hold something, by their date. */
export function readDays(data: DaysData, types: readonly DayType[]): Map<string, Day> {
  const days = new Map<string, Day>();
  const dayOf = (key: string): Day => {
    let found = days.get(key);
    if (!found) days.set(key, (found = emptyDay(key)));
    return found;
  };
  const typeById = new Map(types.map((type) => [type.id, type]));
  const entryById = new Map(data.entries.map((entry) => [entry.id, entry]));
  const addedOn = new Set(data.added.map((one) => `${one.day}:${one.entry_id}`));

  const progressOf = new Map<string, DayProgress>();
  const progress = (key: string, entry: DayEntry): DayProgress => {
    const id = `${key}:${entry.id}`;
    let found = progressOf.get(id);
    if (!found) {
      found = {
        entry,
        added: addedOn.has(id),
        reached: false,
        level: null,
        items: [],
        fields: [],
        worked: null,
      };
      progressOf.set(id, found);
      dayOf(key).progress.push(found);
    }
    return found;
  };

  for (const session of data.sessions) {
    const at = dayOf(session.day);
    at.sessions.push(session);
    at.minutes += session.duration_min ?? 0;
  }

  for (const item of data.items) {
    const entry = entryById.get(item.entry_id);
    if (entry) progress(item.day, entry).items.push(item.label);
  }

  for (const change of data.changes) {
    const entry = entryById.get(change.entry_id);
    const type = entry && typeById.get(entry.type_id);
    if (!entry || !type) continue;
    if (type.system_kind === 'skill') {
      const from = isSkillLevel(change.before) ? change.before : 0;
      const to = isSkillLevel(change.after) ? change.after : 0;
      if (to > from) progress(change.day, entry).level = { from, to };
    } else if (type.system_kind === 'goal') {
      if (change.after === 'reached' && change.now === 'reached') {
        progress(change.day, entry).reached = true;
      }
    } else if (type.system_kind === null) {
      const def = type.fields.find((field) => field.key === change.field);
      const advance = def ? fieldAdvance(def, change) : null;
      if (advance) progress(change.day, entry).fields.push(advance);
    }
  }

  for (const work of data.worked) {
    const entry = entryById.get(work.entry_id);
    if (!entry) continue;
    const at = progress(work.day, entry);
    at.worked ??= [];
    const said = work.note?.trim() ?? '';
    if (said !== '' && !at.worked.includes(said)) at.worked.push(said);
  }

  for (const one of data.added) {
    const entry = entryById.get(one.entry_id);
    if (entry && !progressOf.has(`${one.day}:${entry.id}`)) dayOf(one.day).added.push(entry);
  }

  for (const note of data.notes) {
    Object.assign(dayOf(note.day), { rating: note.rating, note: note.note });
  }

  for (const at of days.values()) {
    at.progress = at.progress
      .map((one, index) => ({ one, index }))
      .sort((a, b) => rank(a.one) - rank(b.one) || a.index - b.index)
      .map(({ one }) => one);
    at.advances = at.progress.reduce((sum, one) => sum + advanceCount(one), 0);
  }
  return days;
}

/** What a period adds up to. */
export interface DaysTotal {
  sessions: number;
  minutes: number;
  advances: number;
  /** The entries added, those that also moved forward included. */
  added: number;
  /** The days marked, and their average mark; null when none is. */
  rated: number;
  average: number | null;
}

export function totalOfDays(days: Iterable<Day>): DaysTotal {
  const total: DaysTotal = {
    sessions: 0,
    minutes: 0,
    advances: 0,
    added: 0,
    rated: 0,
    average: null,
  };
  let marks = 0;
  for (const at of days) {
    total.sessions += at.sessions.length;
    total.minutes += at.minutes;
    total.advances += at.advances;
    total.added += at.added.length + at.progress.filter((one) => one.added).length;
    if (at.rating !== null) {
      total.rated += 1;
      marks += at.rating;
    }
  }
  if (total.rated > 0) total.average = marks / total.rated;
  return total;
}

/** The time a day gave to each space, in the order its sessions come; a session counts in its first. */
export function spacesOfDay(at: Day): Array<{ space_id: string; minutes: number; count: number }> {
  const bySpace = new Map<string, { space_id: string; minutes: number; count: number }>();
  for (const session of at.sessions) {
    const space_id = session.space_ids[0] ?? '';
    const found = bySpace.get(space_id) ?? { space_id, minutes: 0, count: 0 };
    found.minutes += session.duration_min ?? 0;
    found.count += 1;
    bySpace.set(space_id, found);
  }
  return [...bySpace.values()];
}
