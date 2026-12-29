import { z } from 'zod';
import { isTemplateDoc } from './blocks';
import { parseFieldDefs } from './fields';

/** Rows of the data model (spec 10.1), as the app reads them. */

const timestamp = z.string().min(1);

export const SYSTEM_KINDS = ['session', 'skill', 'goal', 'source', 'training'] as const;
export type SystemKind = (typeof SYSTEM_KINDS)[number];

export const spaceSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  icon: z.string().nullable(),
  color: z.string().nullable(),
  description: z.string().nullable(),
  /** The link to the space's Gemini Notebook (spec 8.9), an https address. */
  notebook_url: z.string().nullable(),
  /** The formats of exercise the space prefers, in order (spec 5, 6.6): see EXERCISE_KINDS. */
  training_formats: z.array(z.string()).default([]),
  /**
   * The view the page of the space opens on (plan, line 56), kept in its settings (column
   * `settings`, see defaultViewOf); none for « Toutes les fiches ».
   */
  default_view_id: z.string().nullable().default(null),
  position: z.number(),
  archived_at: timestamp.nullable(),
  created_at: timestamp,
  updated_at: timestamp,
});
export type Space = z.infer<typeof spaceSchema>;

/** The view a space opens on, read from its settings (column `settings`, free JSON). */
export function defaultViewOf(settings: unknown): string | null {
  if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) return null;
  const id = (settings as Record<string, unknown>).default_view_id;
  return typeof id === 'string' && id !== '' ? id : null;
}

/**
 * Icons a type can take (`entry_types.icon`), by lucide name. A short list keeps the app's bundle
 * small and its picker short; the AI picks from it too when it proposes a type (spec 6.2).
 */
export const TYPE_ICON_NAMES = [
  'shapes',
  'notebook-pen',
  'book-open',
  'file-text',
  'lightbulb',
  'brain',
  'graduation-cap',
  'languages',
  'music',
  'guitar',
  'gamepad-2',
  'film',
  'tv',
  'code',
  'cpu',
  'wrench',
  'flask-conical',
  'puzzle',
  'palette',
  'image',
  'link',
  'list-checks',
  'trophy',
  'star',
  'heart',
  'dumbbell',
  'sprout',
  'flag',
] as const;
export type TypeIconName = (typeof TYPE_ICON_NAMES)[number];

export function isTypeIconName(name: string): name is TypeIconName {
  return (TYPE_ICON_NAMES as readonly string[]).includes(name);
}

export const typeDisplaySchema = z
  .object({
    cover_field: z.string().optional(),
    subtitle_field: z.string().optional(),
  })
  .catchall(z.unknown());
export type TypeDisplay = z.infer<typeof typeDisplaySchema>;

export const entryTypeSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  icon: z.string().nullable(),
  color: z.string().nullable(),
  system_kind: z.enum(SYSTEM_KINDS).nullable(),
  /** A session type of an app (plan, line 54): the app its sessions come from; null otherwise. */
  app: z.string().nullable().catch(null),
  // A damaged definition hides one field, never the whole type.
  fields: z.unknown().transform(parseFieldDefs),
  display: typeDisplaySchema.catch({}),
  /** The content its new entries start from (spec 10.4), or null. */
  template: z
    .unknown()
    .optional()
    .transform((value) => (isTemplateDoc(value) ? value : null)),
  created_at: timestamp,
  updated_at: timestamp,
});
export type EntryType = z.infer<typeof entryTypeSchema>;

export const entrySchema = z.object({
  id: z.uuid(),
  type_id: z.uuid(),
  title: z.string(),
  fields: z.record(z.string(), z.unknown()),
  content: z.unknown().nullable(),
  content_text: z.string(),
  deleted_at: timestamp.nullable(),
  created_at: timestamp,
  updated_at: timestamp,
});
export type Entry = z.infer<typeof entrySchema>;

export const CAPTURE_STATUSES = ['new', 'proposed', 'done', 'discarded'] as const;
export type CaptureStatus = (typeof CAPTURE_STATUSES)[number];

/** What the user told, as typed (spec 6.1). `new` and `proposed` wait in "À ranger". */
export const captureSchema = z.object({
  id: z.uuid(),
  raw_text: z.string(),
  mode: z.enum(['manual', 'ai']),
  status: z.enum(CAPTURE_STATUSES),
  session_entry_id: z.uuid().nullable(),
  created_at: timestamp,
  updated_at: timestamp,
});
export type Capture = z.infer<typeof captureSchema>;
