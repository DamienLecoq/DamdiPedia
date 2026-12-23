import { z } from 'zod';
import type { FieldDef, FieldKind } from './fields';

/**
 * Layouts of a view the app shows now (spec 3, step 1; columns and tier lists, step 6). The base
 * accepts the others of the spec (timeline, calendar…); they arrive later in step 6.
 */
export const VIEW_LAYOUTS = [
  'table',
  'gallery',
  'board',
  'tierlist',
  'timeline',
  'calendar',
] as const;
export type ViewLayout = (typeof VIEW_LAYOUTS)[number];

/** The layouts the guided creation of a space proposes. */
export const SETUP_VIEW_LAYOUTS = [
  'table',
  'gallery',
  'timeline',
  'calendar',
] as const satisfies readonly ViewLayout[];

/** Colours of the tiers of a tier list, from the space colours of the mockup. */
export const TIER_COLORS = [
  'pink',
  'orange',
  'amber',
  'lime',
  'teal',
  'blue',
  'violet',
  'slate',
] as const;
export type TierColor = (typeof TIER_COLORS)[number];

/** A tier of a tier list: a stable id (where entries sit), a name shown, a colour. */
export const tierSchema = z.object({
  id: z.string().min(1).max(40),
  label: z.string().trim().min(1).max(20),
  color: z.enum(TIER_COLORS),
});
export type Tier = z.infer<typeof tierSchema>;

/** At most this many tiers: the list stays readable. */
export const MAX_TIERS = 10;

/** The tiers of a new tier list. */
export const DEFAULT_TIERS: readonly Tier[] = [
  { id: 's', label: 'S', color: 'pink' },
  { id: 'a', label: 'A', color: 'orange' },
  { id: 'b', label: 'B', color: 'amber' },
  { id: 'c', label: 'C', color: 'lime' },
  { id: 'd', label: 'D', color: 'teal' },
];

/** Where an entry sits in a tier list: its tier, and its rank in it (smallest first). */
export interface TierPlacement {
  view_id: string;
  entry_id: string;
  tier: string;
  rank: number;
}

/**
 * What every entry has besides the fields of its type. A field key starts with a letter, so these
 * never collide with one.
 */
export const BUILT_IN_KEYS = ['$title', '$type', '$updated', '$created'] as const;
export type BuiltInKey = (typeof BUILT_IN_KEYS)[number];

export function isBuiltInKey(key: string): key is BuiltInKey {
  return (BUILT_IN_KEYS as readonly string[]).includes(key);
}

/**
 * How a filter compares a value: `is` for a choice among several (one of the options, one of the
 * types), `has` for multiple choices holding one of them, `gte` and `lte` for numbers and dates.
 */
export const FILTER_OPS = [
  'contains',
  'is',
  'has',
  'checked',
  'unchecked',
  'gte',
  'lte',
  'empty',
  'not_empty',
] as const;
export type FilterOp = (typeof FILTER_OPS)[number];

export const viewFilterSchema = z.object({
  key: z.string().min(1),
  op: z.enum(FILTER_OPS),
  value: z.union([z.string(), z.number(), z.array(z.string())]).optional(),
});
export type ViewFilter = z.infer<typeof viewFilterSchema>;

export const viewSortSchema = z.object({
  key: z.string().min(1),
  dir: z.enum(['asc', 'desc']),
});
export type ViewSort = z.infer<typeof viewSortSchema>;

/** At most this many filters: a view stays readable. */
export const MAX_VIEW_FILTERS = 8;

export interface ViewConfig {
  /** None: the most recently changed first. */
  sort: ViewSort | null;
  /** All of them must hold. */
  filters: ViewFilter[];
  group_by: string | null;
  /** Columns of a table, or lines of a card, not shown. */
  hidden: string[];
  /** Gallery and tier list: the field whose picture covers each card. */
  cover: string | null;
  /** Tier list: its tiers, from the best; none for a view of another layout. */
  tiers?: Tier[];
  /**
   * Timeline and calendar: the date that places each entry, a date field or `$created` /
   * `$updated`; none for a view of another layout (then the creation date).
   */
  date_by?: string;
}

/** The settings of a view as the app saves them. */
export const viewConfigSchema = z.object({
  sort: viewSortSchema.nullable(),
  filters: z.array(viewFilterSchema).max(MAX_VIEW_FILTERS),
  group_by: z.string().min(1).nullable(),
  hidden: z.array(z.string().min(1)),
  cover: z.string().min(1).nullable(),
  tiers: z.array(tierSchema).min(1).max(MAX_TIERS).optional(),
  date_by: z.string().min(1).optional(),
}) satisfies z.ZodType<ViewConfig>;

/** A gallery card covered by the first picture added to the entry (spec 8.8). */
export const PICTURE_COVER = '$picture';

const TEXT_KINDS: ReadonlySet<FieldKind> = new Set([
  'text',
  'long_text',
  'url',
  'youtube',
  'github_repo',
  'notebook_link',
]);
const ORDERED_KINDS: ReadonlySet<FieldKind> = new Set(['number', 'rating20', 'duration', 'date']);
const GROUP_KINDS: ReadonlySet<FieldKind> = new Set(['select', 'status', 'checkbox', 'entry_ref']);
const BOARD_KINDS: ReadonlySet<FieldKind> = new Set(['status', 'select']);
const COVER_KINDS: ReadonlySet<FieldKind> = new Set(['url', 'youtube']);

/**
 * The conditions a filter offers on a column, the most useful first. `def`: the field, or null for
 * what every entry has (title, type, dates).
 */
export function filterOpsOf(key: string, def: Pick<FieldDef, 'kind'> | null): FilterOp[] {
  if (!def) {
    if (key === '$title') return ['contains'];
    if (key === '$type') return ['is'];
    return ['gte', 'lte'];
  }
  if (TEXT_KINDS.has(def.kind)) return ['contains', 'empty', 'not_empty'];
  if (ORDERED_KINDS.has(def.kind)) return ['gte', 'lte', 'empty', 'not_empty'];
  if (def.kind === 'select' || def.kind === 'status') return ['is', 'empty', 'not_empty'];
  if (def.kind === 'multi_select') return ['has', 'empty', 'not_empty'];
  if (def.kind === 'checkbox') return ['checked', 'unchecked'];
  return ['empty', 'not_empty'];
}

/** A view can be grouped by a field holding one value among a few. */
export function isGroupKind(kind: FieldKind): boolean {
  return GROUP_KINDS.has(kind);
}

/**
 * A columns view has one column per option of a field holding one choice: moving a card changes
 * that field of its entry.
 */
export function isBoardKind(kind: FieldKind): boolean {
  return BOARD_KINDS.has(kind);
}

/** The tiers of a tier list: those saved, or the default ones. */
export function tiersOf(config: Pick<ViewConfig, 'tiers'>): readonly Tier[] {
  return config.tiers && config.tiers.length > 0 ? config.tiers : DEFAULT_TIERS;
}

/** A timeline or a calendar places its entries on a date field (or on a date every entry has). */
export function isDateKind(kind: FieldKind): boolean {
  return kind === 'date';
}

/** A gallery card can be covered by a picture link or a YouTube video. */
export function isCoverKind(kind: FieldKind): boolean {
  return COVER_KINDS.has(kind);
}

export const EMPTY_VIEW_CONFIG: ViewConfig = {
  sort: null,
  filters: [],
  group_by: null,
  hidden: [],
  cover: null,
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function keyOrNull(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

/**
 * Reads the stored settings of a view part by part: one that does not fit (a filter written by an
 * older version, for instance) is left out instead of hiding the view.
 */
export function readViewConfig(raw: unknown): ViewConfig {
  const value = isObject(raw) ? raw : {};
  const sort = viewSortSchema.safeParse(value.sort);
  const filters = Array.isArray(value.filters)
    ? value.filters.flatMap((item) => {
        const parsed = viewFilterSchema.safeParse(item);
        return parsed.success ? [parsed.data] : [];
      })
    : [];
  const tiers = Array.isArray(value.tiers)
    ? value.tiers.flatMap((item) => {
        const parsed = tierSchema.safeParse(item);
        return parsed.success ? [parsed.data] : [];
      })
    : [];
  const hidden = Array.isArray(value.hidden)
    ? value.hidden.filter((key): key is string => typeof key === 'string' && key !== '')
    : [];
  return {
    sort: sort.success ? sort.data : null,
    filters: filters.slice(0, MAX_VIEW_FILTERS),
    group_by: keyOrNull(value.group_by),
    hidden: [...new Set(hidden)],
    cover: keyOrNull(value.cover),
    ...(keyOrNull(value.date_by) !== null && { date_by: keyOrNull(value.date_by) as string }),
    ...(tiers.length > 0 && {
      tiers: tiers
        .filter((tier, index) => tiers.findIndex((other) => other.id === tier.id) === index)
        .slice(0, MAX_TIERS),
    }),
  };
}

export const viewSchema = z.object({
  id: z.uuid(),
  space_id: z.uuid().nullable(),
  /** The type of the entries shown; none for every type of the space. */
  type_id: z.uuid().nullable(),
  name: z.string(),
  /** A layout of VIEW_LAYOUTS, or one the app does not show yet (then shown as a table). */
  layout: z.string(),
  config: z.unknown().transform(readViewConfig),
  position: z.number(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type View = z.infer<typeof viewSchema>;
