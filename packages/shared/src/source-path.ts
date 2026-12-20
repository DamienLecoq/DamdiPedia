import { z } from 'zod';

/**
 * A path of skills built from a source (step 4, added lot, docs/plan.md): the AI reads the lessons
 * of a playlist or the pages of the files of an entry, and proposes skills with their things to
 * know, each pointing to what teaches it. The user keeps, renames or leaves out each one before
 * anything is created. Shared by the `api` Worker and the app.
 */

export const SOURCE_PATH_LIMITS = {
  /** Skills proposed, chapters (units) and existing ones completed included. */
  skills: 80,
  /** Things to know of one skill. */
  items: 25,
  /** Lessons or pages read. */
  units: 600,
  /** Characters of one lesson or page. */
  unitChars: 2_500,
  /** Characters read in one call to the AI: a longer source is read in parts. */
  chunkChars: 100_000,
  /** Parts read at most; the rest of a very long source is left out. */
  chunks: 5,
  title: 200,
  label: 300,
  intro: 600,
} as const;

export const sourcePathRequestSchema = z.object({
  source_id: z.uuid(),
  space_id: z.uuid(),
});
export type SourcePathRequest = z.infer<typeof sourcePathRequestSchema>;

/** What the AI answers. The Worker checks it before the app sees it. */
export const sourcePathAnswerSchema = z.object({
  intro: z
    .string()
    .describe('Une ou deux phrases : ce que couvre la source et l’idée du parcours, en tutoyant.'),
  skills: z.array(
    z.object({
      ref: z
        .string()
        .describe(
          'La référence de la compétence : s1, s2… pour une compétence déjà là, k1, k2… pour une nouvelle.',
        ),
      title: z
        .string()
        .describe(
          'Nom court : celui d’un chapitre (Système d’écriture) ou d’une compétence fine (Hiragana : lignes A à SA).',
        ),
      part_of: z
        .string()
        .nullable()
        .describe(
          'La référence du chapitre (une unité) dont elle fait partie, ou null pour un chapitre.',
        ),
      after: z
        .array(z.string())
        .describe('Les références des compétences à travailler avant, souvent aucune.'),
      items: z.array(
        z.object({
          label: z
            .string()
            .describe('La chose à savoir, en quelques mots, comme une case à cocher.'),
          resource: z
            .string()
            .nullable()
            .describe(
              'La référence de ce qui l’enseigne dans la source (L3, P12…), ou null si rien.',
            ),
          general: z
            .boolean()
            .describe('true si elle vient de ta connaissance générale, pas de la source.'),
        }),
      ),
    }),
  ),
});
export type SourcePathAnswer = z.infer<typeof sourcePathAnswerSchema>;

/** What teaches a thing to know: a lesson, or a page or slide of a file of an entry. */
export const pathResourceSchema = z.object({
  entry_id: z.uuid(),
  file_id: z.uuid().nullable(),
  page: z.number().int().positive().nullable(),
  /** « Leçon 12 : les particules », « kana.pdf, p. 3 ». */
  label: z.string(),
});
export type PathResource = z.infer<typeof pathResourceSchema>;

/**
 * A skill of the path, as the app shows it. `id` holds for the proposal only: `part_of` and
 * `after` name the others by it. `existing_id`: a skill already there that gets the new things to
 * know (its title stays).
 */
export const pathSkillSchema = z.object({
  id: z.uuid(),
  existing_id: z.uuid().nullable(),
  title: z.string().min(1).max(SOURCE_PATH_LIMITS.title),
  part_of: z.uuid().nullable(),
  after: z.array(z.uuid()),
  items: z
    .array(
      z.object({
        label: z.string().min(1).max(SOURCE_PATH_LIMITS.label),
        resource: pathResourceSchema.nullable(),
        /** From the AI's general knowledge, not from the source. */
        general: z.boolean(),
      }),
    )
    .max(SOURCE_PATH_LIMITS.items),
});
export type PathSkill = z.infer<typeof pathSkillSchema>;

export const sourcePathSchema = z.object({
  intro: z.string(),
  skills: z.array(pathSkillSchema).max(SOURCE_PATH_LIMITS.skills),
  /** The source was too long: its end was not read. */
  truncated: z.boolean(),
});
export type SourcePath = z.infer<typeof sourcePathSchema>;

/** What apply_source_path made. */
export const sourcePathAppliedSchema = z.object({
  skill_ids: z.array(z.uuid()),
  created: z.number().int().min(0),
  items: z.number().int().min(0),
});
export type SourcePathApplied = z.infer<typeof sourcePathAppliedSchema>;
