import { z } from 'zod';

/** Field kinds of the data model (spec 10.3). */
export const FIELD_KINDS = [
  'text',
  'long_text',
  'number',
  'rating20',
  'select',
  'multi_select',
  'status',
  'date',
  'duration',
  'checkbox',
  'url',
  'youtube',
  'github_repo',
  'notebook_link',
  'entry_ref',
  'file',
  'chords',
  'strum',
] as const;
export type FieldKind = (typeof FIELD_KINDS)[number];

/**
 * Kinds the AI may propose and fill (space setup, Librarian) at this point of the roadmap (spec
 * 14). Files arrive with their own feature. Chords and strum patterns (step 6, lot 2) are no longer
 * proposed: the general blocks replace them; their values stay, shown as text.
 */
export const EDITABLE_FIELD_KINDS = [
  'text',
  'long_text',
  'number',
  'rating20',
  'select',
  'multi_select',
  'status',
  'date',
  'duration',
  'checkbox',
  'url',
  'youtube',
  'github_repo',
  'notebook_link',
] as const satisfies readonly FieldKind[];

/**
 * Kinds offered in the type editor: those of the AI, and links to an entry, which only a person
 * sets (the AI does not choose entries for a field).
 */
export const TYPE_EDITOR_FIELD_KINDS = [
  ...EDITABLE_FIELD_KINDS,
  'entry_ref',
] as const satisfies readonly FieldKind[];

const KINDS_WITH_OPTIONS: ReadonlySet<FieldKind> = new Set(['select', 'multi_select', 'status']);
const KINDS_WITH_BOUNDS: ReadonlySet<FieldKind> = new Set(['number', 'rating20', 'duration']);
const URL_KINDS: ReadonlySet<FieldKind> = new Set([
  'url',
  'youtube',
  'github_repo',
  'notebook_link',
]);

export function kindHasOptions(kind: FieldKind): boolean {
  return KINDS_WITH_OPTIONS.has(kind);
}

export function kindHasBounds(kind: FieldKind): boolean {
  return KINDS_WITH_BOUNDS.has(kind);
}

export function isUrlKind(kind: FieldKind): boolean {
  return URL_KINDS.has(kind);
}

export const fieldOptionSchema = z.object({
  value: z.string().min(1),
  label: z.string().trim().min(1),
});
export type FieldOption = z.infer<typeof fieldOptionSchema>;

const FIELD_KEY_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;

export const fieldDefSchema = z
  .object({
    key: z.string().regex(FIELD_KEY_PATTERN),
    label: z.string().trim().min(1),
    kind: z.enum(FIELD_KINDS),
    options: z.array(fieldOptionSchema).optional(),
    unit: z.string().trim().min(1).optional(),
    min: z.number().optional(),
    max: z.number().optional(),
    required: z.boolean().optional(),
    web_fillable: z.boolean().optional(),
    /** For `entry_ref`: the type of the entries it links to; none for any entry. */
    ref_type_id: z.uuid().optional(),
  })
  .superRefine((def, context) => {
    if (def.options) {
      const values = def.options.map((option) => option.value);
      if (new Set(values).size !== values.length) {
        context.addIssue({ code: 'custom', path: ['options'], message: 'duplicate option value' });
      }
    }
    if (def.min !== undefined && def.max !== undefined && def.min > def.max) {
      context.addIssue({ code: 'custom', path: ['max'], message: 'max below min' });
    }
  });
export type FieldDef = z.infer<typeof fieldDefSchema>;

export const fieldDefsSchema = z.array(fieldDefSchema).superRefine((defs, context) => {
  const keys = defs.map((def) => def.key);
  if (new Set(keys).size !== keys.length) {
    context.addIssue({ code: 'custom', message: 'duplicate field key' });
  }
});

/**
 * Reads stored field definitions. An invalid definition, or a repeated key, is left out instead of
 * hiding the whole type.
 */
export function parseFieldDefs(raw: unknown): FieldDef[] {
  if (!Array.isArray(raw)) return [];
  const keys = new Set<string>();
  const defs: FieldDef[] = [];
  for (const item of raw) {
    const parsed = fieldDefSchema.safeParse(item);
    if (!parsed.success || keys.has(parsed.data.key)) continue;
    keys.add(parsed.data.key);
    defs.push(parsed.data);
  }
  return defs;
}

/**
 * A stable identifier built from a label: lowercase ASCII, digits and underscores, unique among
 * `taken`. Keys never change once created, so renaming a field keeps its values.
 */
export function keyFromLabel(label: string, taken: Iterable<string>, fallback = 'champ'): string {
  const slug = label
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 30);
  const base = /^[a-z]/.test(slug) ? slug : `${fallback}_${slug}`.replace(/_+$/, '');
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const candidate = `${base}_${n}`;
    if (!used.has(candidate)) return candidate;
  }
}

export type FieldValue = string | number | boolean | string[];

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An entry's id, as an entry_ref field holds it. */
export function isEntryId(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

/** The entries the entry_ref fields point to, like the base's `private.referenced_ids`. */
export function referencedIds(
  defs: readonly FieldDef[],
  fields: Record<string, unknown>,
): string[] {
  const ids = new Set<string>();
  for (const def of defs) {
    const value = fields[def.key];
    if (def.kind === 'entry_ref' && isEntryId(value)) ids.add(value.toLowerCase());
  }
  return [...ids];
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/;

function hasOption(def: FieldDef, value: unknown): value is string {
  return typeof value === 'string' && (def.options ?? []).some((option) => option.value === value);
}

/**
 * Reads a stored value for a field. A value that does not fit the field (an old value after a
 * change of options, for instance) reads as empty instead of breaking the screen.
 */
export function readFieldValue(def: FieldDef, raw: unknown): FieldValue | undefined {
  switch (def.kind) {
    case 'number':
    case 'rating20':
    case 'duration':
      return typeof raw === 'number' && Number.isFinite(raw) ? raw : undefined;
    case 'checkbox':
      return typeof raw === 'boolean' ? raw : undefined;
    case 'date':
      return typeof raw === 'string' && DATE_PATTERN.test(raw) ? raw : undefined;
    case 'select':
    case 'status':
      return hasOption(def, raw) ? raw : undefined;
    case 'multi_select': {
      if (!Array.isArray(raw)) return undefined;
      const values = raw.filter((value) => hasOption(def, value));
      return values.length > 0 ? values : undefined;
    }
    case 'entry_ref':
      return isEntryId(raw) ? raw : undefined;
    default:
      return typeof raw === 'string' && raw.trim() !== '' ? raw : undefined;
  }
}

export type FieldProblem = 'required' | 'below_min' | 'above_max' | 'not_a_url';

/** What is wrong with a value about to be saved, or null. An empty value is `undefined`. */
export function fieldValueProblem(
  def: FieldDef,
  value: FieldValue | undefined,
): FieldProblem | null {
  if (value === undefined) return def.required ? 'required' : null;
  if (typeof value === 'number') {
    if (def.min !== undefined && value < def.min) return 'below_min';
    if (def.max !== undefined && value > def.max) return 'above_max';
  }
  if (typeof value === 'string' && isUrlKind(def.kind) && !isHttpUrl(value)) return 'not_a_url';
  return null;
}

const httpUrlSchema = z.url({ protocol: /^https?$/ });

export function isHttpUrl(value: string): boolean {
  return httpUrlSchema.safeParse(value).success;
}

/** Bounds of the /20 rating (spec 10.3). */
export const RATING20 = { min: 0, max: 20, step: 0.5 } as const;

/** Minutes from "90", "1h30", "1 h 30", "1:30" or "45 min"; null when unreadable. */
export function parseDuration(text: string): number | null {
  const input = text.trim().toLowerCase().replace(/\s+/g, '');
  if (input === '') return null;
  let match = /^(\d+)(?:min|mn|m)?$/.exec(input);
  if (match) return Number(match[1]);
  match = /^(\d+)(?:h|:)(\d{1,2})?(?:min|mn|m)?$/.exec(input);
  if (match) {
    const minutes = match[2] === undefined ? 0 : Number(match[2]);
    if (minutes >= 60) return null;
    return Number(match[1]) * 60 + minutes;
  }
  return null;
}

/** "45 min", "1 h", "1 h 30". */
export function formatDuration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${String(rest).padStart(2, '0')}`;
}

// Sources of the values found on the web (spec 10.3) ---------------------------------------------

/** Kinds whose value can be found on the web: one public value (a price, a duration, a mark). */
export const WEB_FILLABLE_KINDS: readonly FieldKind[] = [
  'text',
  'number',
  'rating20',
  'select',
  'multi_select',
  'date',
  'duration',
  'url',
];

export function canFillFromWeb(def: FieldDef): boolean {
  return def.web_fillable === true && WEB_FILLABLE_KINDS.includes(def.kind);
}

/** Where an entry keeps the page each value found on the web comes from, by field key. */
export const FIELD_SOURCES_KEY = '_sources';

export const fieldSourceSchema = z.object({
  url: httpUrlSchema,
  /** The day it was read (AAAA-MM-JJ): a price or a mark changes with time. */
  date: z.iso.date().optional(),
});
export type FieldSource = z.infer<typeof fieldSourceSchema>;

/** The sources of an entry's values, read with indulgence: a broken one is left out. */
export function readFieldSources(fields: Record<string, unknown>): Record<string, FieldSource> {
  const raw = fields[FIELD_SOURCES_KEY];
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const sources: Record<string, FieldSource> = {};
  for (const [key, value] of Object.entries(raw)) {
    const parsed = fieldSourceSchema.safeParse(value);
    if (parsed.success) sources[key] = parsed.data;
  }
  return sources;
}

/**
 * The fields with one value changed by hand (undefined empties it): the value no longer comes from
 * the page its source names, so that source goes.
 */
export function withFieldValue(
  fields: Record<string, unknown>,
  key: string,
  value: unknown,
): Record<string, unknown> {
  const next = { ...fields };
  if (value === undefined) delete next[key];
  else next[key] = value;
  const raw = fields[FIELD_SOURCES_KEY];
  if (typeof raw === 'object' && raw !== null && !Array.isArray(raw) && key in raw) {
    const rest: Record<string, unknown> = { ...(raw as Record<string, unknown>) };
    delete rest[key];
    if (Object.keys(rest).length > 0) next[FIELD_SOURCES_KEY] = rest;
    else delete next[FIELD_SOURCES_KEY];
  }
  return next;
}
