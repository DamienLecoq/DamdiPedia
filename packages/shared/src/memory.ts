import { z } from 'zod';

/**
 * The Memory (spec 6.3, 8.6, step 4 lot 1): a question asked in the « Chercher » palette, answered
 * from the user's base with its sources. The Worker runs a loop of tools and sends what it does as
 * it goes, one JSON event per line (NDJSON), then the answer.
 *
 * In the answer, a source is cited by its short reference between double brackets: [[e3]] for an
 * entry, [[p2]] for a page of a file, [[d1]] for a day. The app turns them into clickable chips,
 * from the `source` events that came before.
 */

export const MEMORY_MODES = ['base', 'base_general'] as const;
export type MemoryMode = (typeof MEMORY_MODES)[number];

/** At most this many tool calls for one question (spec 8.6: 6 steps). */
export const MEMORY_MAX_STEPS = 6;
export const MEMORY_QUESTION_MAX = 500;

/**
 * What an action gives (step 7): an answer shown on the entry (lot 1), the text of a new entry
 * the user creates from it, or changes to the entry proposed for validation (lot 2).
 */
export const AI_ACTION_OUTPUTS = ['answer', 'new_entry', 'proposals'] as const;
export type AiActionOutput = (typeof AI_ACTION_OUTPUTS)[number];

/** The periods an action on a space reads (step 7, lot 3): the last 7, 30 or 365 days. */
export const ACTION_PERIODS = [7, 30, 365] as const;
export type ActionPeriod = (typeof ACTION_PERIODS)[number];

export const memoryAskRequestSchema = z.object({
  question: z.string().trim().min(1).max(MEMORY_QUESTION_MAX),
  mode: z.enum(MEMORY_MODES),
  /**
   * For an action of the user (step 7): the entry it runs on, read first. The question is then the
   * action's instruction, about this entry.
   */
  entry_id: z.uuid().optional(),
  /** For an action: what it gives. Proposals are stored on the entry after the answer. */
  output: z.enum(AI_ACTION_OUTPUTS).optional(),
  /** And its name, kept with the proposals it makes. */
  action_name: z.string().trim().min(1).max(60).optional(),
  /**
   * For an action on a whole space (lot 3): the space, read first, and the days it looks back
   * over (none: all of it).
   */
  space_id: z.uuid().optional(),
  period_days: z.union(ACTION_PERIODS.map((days) => z.literal(days))).optional(),
  /** The app shows days as sources (step 14): an older one, not updated yet, is given none. */
  day_sources: z.boolean().optional(),
  /** The user's local date and time, with its offset. */
  now: z.iso.datetime({ offset: true }),
});
export type MemoryAskRequest = z.infer<typeof memoryAskRequestSchema>;

const entrySourceSchema = z.object({
  /** "e3" for an entry, "p2" for a page of a file, "m4" for a moment of a transcript. */
  ref: z.string().regex(/^[epm]\d+$/),
  kind: z.enum(['entry', 'page', 'moment']),
  entry_id: z.uuid(),
  /** The entry's title; for a page, the file's name; for a moment, the recording's. */
  title: z.string(),
  file_id: z.uuid().nullable(),
  page: z.number().int().positive().nullable(),
  /** A page of a PPTX is a slide. */
  slide: z.boolean().optional(),
  /** A moment: its transcript, and when it starts in the recording, in seconds. */
  transcript_id: z.uuid().nullable().optional(),
  start_s: z.number().nonnegative().nullable().optional(),
});
/** What an entry says, itself or by one of its files. */
export type EntrySource = z.infer<typeof entrySourceSchema>;

/** A day of the calendar: its mark and its words (step 14). */
const daySourceSchema = z.object({
  ref: z.string().regex(/^d\d+$/),
  kind: z.literal('day'),
  day: z.iso.date(),
});

export const memorySourceSchema = z.union([entrySourceSchema, daySourceSchema]);
export type MemorySource = z.infer<typeof memorySourceSchema>;

export const memoryEventSchema = z.discriminatedUnion('type', [
  /** What the Memory is doing: « Je cherche « katakana » dans ta base… ». */
  z.object({ type: z.literal('step'), text: z.string() }),
  /** A source it read, citable in the answer by its reference. */
  z.object({ type: z.literal('source'), source: memorySourceSchema }),
  /** The answer, whole, with its citations. */
  z.object({ type: z.literal('answer'), text: z.string(), mode: z.enum(MEMORY_MODES) }),
  /** An action's changes to the entry, stored after the answer: waiting, or applied at once. */
  z.object({
    type: z.literal('proposals'),
    pending: z.number().int().min(0),
    applied: z.number().int().min(0),
  }),
  /** Something went wrong: the same codes and words as the other routes. */
  z.object({ type: z.literal('error'), code: z.string(), message: z.string() }),
]);
export type MemoryEvent = z.infer<typeof memoryEventSchema>;

/** The citations of an answer, in order, each once: "e3", "p2", "m1", "d1"… */
export function citedRefs(text: string): string[] {
  const refs: string[] = [];
  for (const match of text.matchAll(/\[\[([epmd]\d+)\]\]/g)) {
    const ref = match[1];
    if (ref && !refs.includes(ref)) refs.push(ref);
  }
  return refs;
}
