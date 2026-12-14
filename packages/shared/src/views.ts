import { z } from 'zod';

/**
 * Layouts of a view the app shows now (spec 3, step 1). The base accepts the others of the spec
 * (columns, tier list, timeline…); they arrive with step 6.
 */
export const VIEW_LAYOUTS = ['table', 'gallery'] as const;
export type ViewLayout = (typeof VIEW_LAYOUTS)[number];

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
  /** Gallery: the field whose picture covers each card. */
  cover: string | null;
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
  const hidden = Array.isArray(value.hidden)
    ? value.hidden.filter((key): key is string => typeof key === 'string' && key !== '')
    : [];
  return {
    sort: sort.success ? sort.data : null,
    filters: filters.slice(0, MAX_VIEW_FILTERS),
    group_by: keyOrNull(value.group_by),
    hidden: [...new Set(hidden)],
    cover: keyOrNull(value.cover),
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
