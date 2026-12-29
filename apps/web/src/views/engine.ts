import {
  filterOpsOf,
  isCoverKind,
  isDateKind,
  isGroupKind,
  PICTURE_COVER,
  readFieldValue,
  youtubeThumbnail,
  youtubeVideoId,
  type BuiltInKey,
  type EntryType,
  type FieldDef,
  type FieldValue,
  type FilterOp,
  type ViewConfig,
  type ViewFilter,
  type ViewSort,
} from '@damdipedia/shared';
import { formatFieldValue } from '@/capture/proposal-lines';
import type { SpaceEntry } from '@/data/repo';
import { formatDay, localDay } from '@/lib/dates';
import { common } from '@/texts/common';
import { viewsText } from '@/texts/views';

/**
 * What a view computes from the entries of its space (spec 3): which ones it shows, in which order,
 * in which groups. Everything happens in the app: a space holds a few hundred entries at most.
 */

/** What a card dragged in a columns view or a tier list carries: the id of its entry. */
export const ENTRY_DRAG_TYPE = 'application/x-damdipedia-entry';

/** A column of a table, a line of a card, something to filter, sort or group by. */
export interface ViewColumn {
  key: string;
  label: string;
  /** The field of the view's type; null for what every entry has (title, type, dates). */
  def: FieldDef | null;
}

export interface ViewContext {
  types: ReadonlyMap<string, EntryType>;
  /** The current title of an entry that an entry_ref field points to, once loaded. */
  titleOf: (id: string) => string | undefined;
}

function builtIn(key: BuiltInKey): ViewColumn {
  return { key, label: viewsText.columns[key], def: null };
}

/** The title first, then the type when the view shows several, the fields, the dates. */
export function viewColumns(type: EntryType | null): ViewColumn[] {
  return [
    builtIn('$title'),
    ...(type ? [] : [builtIn('$type')]),
    ...(type?.fields ?? []).map((def) => ({ key: def.key, label: def.label, def })),
    builtIn('$updated'),
    builtIn('$created'),
  ];
}

/** What a new view hides at first: the creation date, rarely useful. */
export const DEFAULT_HIDDEN = ['$created'];

/** The columns shown: the title always, the others unless hidden. */
export function visibleColumns(columns: ViewColumn[], hidden: readonly string[]): ViewColumn[] {
  return columns.filter((column) => column.key === '$title' || !hidden.includes(column.key));
}

/** The conditions a filter offers on a column, the most useful first. */
export function filterOps(column: ViewColumn): FilterOp[] {
  return filterOpsOf(column.key, column.def);
}

/** What a filter's value is made of, by its condition and its column. */
export type FilterValueKind = 'text' | 'choices' | 'number' | 'date' | 'none';

export function filterValueKind(column: ViewColumn, op: FilterOp): FilterValueKind {
  if (op === 'contains') return 'text';
  if (op === 'is' || op === 'has') return 'choices';
  if (op === 'gte' || op === 'lte') {
    return !column.def || column.def.kind === 'date' ? 'date' : 'number';
  }
  return 'none';
}

/** The choices of a filter by option or by type. */
export function filterChoices(
  column: ViewColumn,
  types: readonly EntryType[],
): { value: string; label: string }[] {
  if (column.key === '$type') return types.map((type) => ({ value: type.id, label: type.name }));
  return column.def?.options ?? [];
}

/** A new filter on a column: its first condition, without a value yet. */
export function newFilter(column: ViewColumn): ViewFilter {
  return { key: column.key, op: filterOps(column)[0] ?? 'not_empty' };
}

/** A filter still being written (no value yet) or on a column gone does not filter. */
export function isActiveFilter(filter: ViewFilter, columns: readonly ViewColumn[]): boolean {
  const column = columns.find((candidate) => candidate.key === filter.key);
  if (!column || !filterOps(column).includes(filter.op)) return false;
  switch (filterValueKind(column, filter.op)) {
    case 'text':
      return typeof filter.value === 'string' && filter.value.trim() !== '';
    case 'choices':
      return Array.isArray(filter.value) && filter.value.length > 0;
    case 'number':
      return typeof filter.value === 'number';
    case 'date':
      return typeof filter.value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(filter.value);
    case 'none':
      return true;
  }
}

function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** The value of a field of an entry, as it reads now; undefined when empty. */
function fieldValue(def: FieldDef, entry: SpaceEntry): FieldValue | undefined {
  return readFieldValue(def, entry.fields[def.key]);
}

function matches(entry: SpaceEntry, filter: ViewFilter, column: ViewColumn): boolean {
  const { def } = column;
  const value = def ? fieldValue(def, entry) : undefined;
  switch (filter.op) {
    case 'empty':
      return value === undefined;
    case 'not_empty':
      return value !== undefined;
    case 'checked':
      return value === true;
    case 'unchecked':
      return value !== true;
    case 'contains': {
      const text = def ? value : entry.title;
      return typeof text === 'string' && fold(text).includes(fold(String(filter.value)));
    }
    case 'is': {
      const wanted = Array.isArray(filter.value) ? filter.value : [];
      const actual = def ? value : entry.type_id;
      return typeof actual === 'string' && wanted.includes(actual);
    }
    case 'has': {
      const wanted = Array.isArray(filter.value) ? filter.value : [];
      return Array.isArray(value) && value.some((item) => wanted.includes(item));
    }
    case 'gte':
    case 'lte': {
      let actual: string | number | undefined;
      if (!def) {
        actual = localDay(
          new Date(column.key === '$created' ? entry.created_at : entry.updated_at),
        );
      } else if (def.kind === 'date') {
        actual = typeof value === 'string' ? value.slice(0, 10) : undefined;
      } else {
        actual = typeof value === 'number' ? value : undefined;
      }
      const bound = filter.value;
      if (actual === undefined || (typeof bound !== 'number' && typeof bound !== 'string')) {
        return false;
      }
      return filter.op === 'gte' ? actual >= bound : actual <= bound;
    }
  }
}

const collator = new Intl.Collator('fr', { sensitivity: 'base', numeric: true });

/** What an entry is sorted by on a column; undefined sorts last, whatever the direction. */
function sortValue(
  entry: SpaceEntry,
  column: ViewColumn,
  context: ViewContext,
): string | number | undefined {
  const { def } = column;
  if (!def) {
    switch (column.key) {
      case '$title':
        return entry.title.trim() || undefined;
      case '$type':
        return context.types.get(entry.type_id)?.name;
      case '$created':
        return entry.created_at;
      default:
        return entry.updated_at;
    }
  }
  const value = fieldValue(def, entry);
  if (def.kind === 'checkbox') return value === true ? 1 : 0;
  if (value === undefined) return undefined;
  const optionIndex = (option: string) =>
    (def.options ?? []).findIndex((candidate) => candidate.value === option);
  if (Array.isArray(value)) return Math.min(...value.map(optionIndex));
  if (def.kind === 'select' || def.kind === 'status') return optionIndex(String(value));
  if (def.kind === 'entry_ref') return context.titleOf(String(value));
  return typeof value === 'boolean' ? Number(value) : value;
}

function compareValues(a: string | number | undefined, b: string | number | undefined): number {
  if (a === undefined || b === undefined) return a === b ? 0 : a === undefined ? 1 : -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return collator.compare(String(a), String(b));
}

export interface ViewGroup {
  key: string;
  /** Empty when the view is not grouped. */
  label: string;
  entries: SpaceEntry[];
  /** How many entries the group has, when only its first ones are shown (see firstEntries). */
  total?: number;
}

/** The columns a view can be grouped by: one value per entry, among a few. */
export function groupableColumns(columns: readonly ViewColumn[]): ViewColumn[] {
  return columns.filter(
    (column) => column.key === '$type' || (column.def !== null && isGroupKind(column.def.kind)),
  );
}

export { PICTURE_COVER };

/**
 * What a gallery card can be covered by: a picture link or a YouTube video of the type, or the
 * first picture added to the entry.
 */
export function coverColumns(columns: readonly ViewColumn[]): ViewColumn[] {
  return [
    ...columns.filter((column) => column.def !== null && isCoverKind(column.def.kind)),
    { key: PICTURE_COVER, label: viewsText.pictureCover, def: null },
  ];
}

function groupEntries(
  entries: SpaceEntry[],
  column: ViewColumn,
  context: ViewContext,
): ViewGroup[] {
  const groups = new Map<string, ViewGroup>();
  const order: { key: string; rank: string | number }[] = [];
  const empty: ViewGroup = { key: '', label: viewsText.emptyGroup, entries: [] };
  const { def } = column;
  for (const entry of entries) {
    let key: string;
    let label: string;
    let rank: string | number;
    if (!def) {
      key = entry.type_id;
      label = context.types.get(key)?.name ?? viewsText.untitledType;
      rank = label;
    } else if (def.kind === 'checkbox') {
      const on = fieldValue(def, entry) === true;
      key = String(on);
      label = on ? viewsText.checked : viewsText.unchecked;
      rank = on ? 0 : 1;
    } else {
      const value = fieldValue(def, entry);
      if (typeof value !== 'string') {
        empty.entries.push(entry);
        continue;
      }
      key = value;
      if (def.kind === 'entry_ref') {
        label = context.titleOf(value) ?? '…';
        rank = label;
      } else {
        const index = (def.options ?? []).findIndex((option) => option.value === value);
        label = def.options?.[index]?.label ?? value;
        rank = index;
      }
    }
    let group = groups.get(key);
    if (!group) {
      group = { key, label, entries: [] };
      groups.set(key, group);
      order.push({ key, rank });
    }
    group.entries.push(entry);
  }
  const sorted = order
    .sort((a, b) => compareValues(a.rank, b.rank))
    .flatMap(({ key }) => groups.get(key) ?? []);
  return empty.entries.length > 0 ? [...sorted, empty] : sorted;
}

export interface ViewResult {
  /** Entries shown, all groups together. */
  count: number;
  grouped: boolean;
  groups: ViewGroup[];
}

/**
 * The first entries of a result, in its order (plan, line 56): a table or a gallery shows its
 * entries by pages. A group cut keeps its whole count; the groups after the last entry go.
 */
export function firstEntries(result: ViewResult, limit: number): ViewResult {
  let left = limit;
  const groups: ViewGroup[] = [];
  for (const group of result.groups) {
    if (left <= 0) break;
    const entries = group.entries.slice(0, left);
    left -= entries.length;
    groups.push(
      entries.length < group.entries.length
        ? { ...group, entries, total: group.total ?? group.entries.length }
        : group,
    );
  }
  return { ...result, groups };
}

/**
 * The entries of a view: those of its type, through its filters, in its order, in its groups.
 * Without a sort, the most recently changed first.
 */
export function applyView(
  entries: readonly SpaceEntry[],
  view: { typeId: string | null; config: ViewConfig },
  columns: readonly ViewColumn[],
  context: ViewContext,
): ViewResult {
  const { config } = view;
  const filters = config.filters.filter((filter) => isActiveFilter(filter, columns));
  const shown = entries.filter(
    (entry) =>
      (view.typeId === null || entry.type_id === view.typeId) &&
      filters.every((filter) => {
        const column = columns.find((candidate) => candidate.key === filter.key);
        return column ? matches(entry, filter, column) : true;
      }),
  );
  const sorted = sortEntries(shown, config.sort, columns, context);
  const groupColumn = groupableColumns(columns).find((column) => column.key === config.group_by);
  return {
    count: sorted.length,
    grouped: groupColumn !== undefined,
    groups: groupColumn
      ? groupEntries(sorted, groupColumn, context)
      : [{ key: '', label: '', entries: sorted }],
  };
}

function sortEntries(
  entries: SpaceEntry[],
  sort: ViewSort | null,
  columns: readonly ViewColumn[],
  context: ViewContext,
): SpaceEntry[] {
  const column = sort && columns.find((candidate) => candidate.key === sort.key);
  const latestFirst = (a: SpaceEntry, b: SpaceEntry) => b.updated_at.localeCompare(a.updated_at);
  if (!sort || !column) return [...entries].sort(latestFirst);
  const direction = sort.dir === 'desc' ? -1 : 1;
  return [...entries].sort((a, b) => {
    const x = sortValue(a, column, context);
    const y = sortValue(b, column, context);
    // Empty values stay last in both directions.
    if (x === undefined || y === undefined) return compareValues(x, y) || latestFirst(a, b);
    return direction * compareValues(x, y) || latestFirst(a, b);
  });
}

/** The next sort when a column header is clicked: increasing, decreasing, then none. */
export function nextSort(current: ViewSort | null, key: string): ViewSort | null {
  if (current?.key !== key) return { key, dir: 'asc' };
  return current.dir === 'asc' ? { key, dir: 'desc' } : null;
}

/** A value as a short text for a cell or a card; null when empty. */
export function cellText(
  entry: SpaceEntry,
  column: ViewColumn,
  context: ViewContext,
): string | null {
  const { def } = column;
  if (!def) {
    switch (column.key) {
      case '$title':
        return entry.title.trim() || common.untitled;
      case '$type':
        return context.types.get(entry.type_id)?.name ?? null;
      case '$created':
        return formatDay(entry.created_at);
      default:
        return formatDay(entry.updated_at);
    }
  }
  if (def.kind === 'entry_ref') {
    const value = fieldValue(def, entry);
    return typeof value === 'string' ? (context.titleOf(value) ?? '…') : null;
  }
  return formatFieldValue(def, entry.fields[def.key]);
}

/** The ids the entry_ref columns point to, to load their titles. */
export function referencedEntryIds(
  entries: readonly SpaceEntry[],
  columns: readonly ViewColumn[],
): string[] {
  const ids = new Set<string>();
  for (const column of columns) {
    if (column.def?.kind !== 'entry_ref') continue;
    for (const entry of entries) {
      const value = fieldValue(column.def, entry);
      if (typeof value === 'string') ids.add(value);
    }
  }
  return [...ids];
}

const IMAGE_URL = /^https?:\/\/\S+\.(?:png|jpe?g|gif|webp|avif|svg)(?:[?#]\S*)?$/i;

/** The picture covering a card: a YouTube video's thumbnail, or a link to an image. */
export function coverUrl(def: FieldDef, raw: unknown): string | null {
  const value = readFieldValue(def, raw);
  if (typeof value !== 'string') return null;
  if (def.kind === 'youtube') {
    const id = youtubeVideoId(value);
    return id ? youtubeThumbnail(id) : null;
  }
  return IMAGE_URL.test(value) ? value : null;
}

// Timeline and calendar ---------------------------------------------------------------------------

/** The dates a timeline or a calendar can place entries on: the date fields, then creation, change. */
export function dateColumns(columns: readonly ViewColumn[]): ViewColumn[] {
  return [
    ...columns.filter((column) => column.def && isDateKind(column.def.kind)),
    ...columns.filter((column) => column.key === '$created' || column.key === '$updated'),
  ];
}

/** The date a timeline or a calendar places on: the one chosen, else the creation date. */
export function dateColumnOf(columns: readonly ViewColumn[], key: string | undefined): ViewColumn {
  const dates = dateColumns(columns);
  return (
    dates.find((column) => column.key === key) ??
    dates.find((column) => column.key === '$created') ?? {
      key: '$created',
      label: viewsText.columns.$created,
      def: null,
    }
  );
}

/** The day, YYYY-MM-DD, an entry is placed on; undefined when that date is empty. */
export function entryDay(entry: SpaceEntry, column: ViewColumn): string | undefined {
  if (column.def) {
    const value = fieldValue(column.def, entry);
    return typeof value === 'string' ? value : undefined;
  }
  return localDay(new Date(column.key === '$updated' ? entry.updated_at : entry.created_at));
}

/**
 * The entries of a view by day, in the order of their date (then of their title), and those that
 * have none.
 */
export function entriesByDay(
  entries: readonly SpaceEntry[],
  column: ViewColumn,
  newestFirst = false,
): { days: Array<{ day: string; entries: SpaceEntry[] }>; undated: number } {
  const byDay = new Map<string, SpaceEntry[]>();
  let undated = 0;
  for (const entry of entries) {
    const day = entryDay(entry, column);
    if (day === undefined) {
      undated += 1;
      continue;
    }
    byDay.set(day, [...(byDay.get(day) ?? []), entry]);
  }
  const days = [...byDay.entries()]
    .sort(([a], [b]) => (newestFirst ? b.localeCompare(a) : a.localeCompare(b)))
    .map(([day, list]) => ({
      day,
      entries: [...list].sort((a, b) => collator.compare(a.title, b.title)),
    }));
  return { days, undated };
}
