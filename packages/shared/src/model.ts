import { z } from 'zod';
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
  position: z.number(),
  archived_at: timestamp.nullable(),
  created_at: timestamp,
  updated_at: timestamp,
});
export type Space = z.infer<typeof spaceSchema>;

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
  // A damaged definition hides one field, never the whole type.
  fields: z.unknown().transform(parseFieldDefs),
  display: typeDisplaySchema.catch({}),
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
