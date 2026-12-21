import { z } from 'zod';

/**
 * A path of skills built from a source (step 4, added lot, docs/plan.md): the AI reads the lessons
 * of a playlist, the pages of the files of an entry, or the transcripts of its recordings, and proposes skills with their things to
 * know, each pointing to what teaches it. The user keeps, renames or leaves out each one before
 * anything is created. Shared by the `api` Worker and the app.
 */

export const SOURCE_PATH_LIMITS = {
  /** Skills proposed, chapters (units) and existing ones completed included. */
  skills: 80,
  /** Things to know of one skill. */
  items: 25,
  /** Resources of one thing to know, in one path. */
  resources: 3,
  /** Lessons, pages or moments read. */
  units: 600,
  /** Characters of one lesson, page or moment (a few minutes of a recording). */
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

const pathItemAnswerSchema = z.object({
  existing: z
    .string()
    .nullable()
    .describe(
      'La référence d’une chose à savoir déjà notée (s1.3) à laquelle ajouter ces ressources, ou null pour une nouvelle.',
    ),
  label: z.string().describe('La chose à savoir, en quelques mots, comme une case à cocher.'),
  resources: z
    .array(z.string())
    .describe(
      'Les références de ce qui l’enseigne ou la fait pratiquer dans la source (L3, P12…), une à trois ; vide si rien.',
    ),
  general: z
    .boolean()
    .describe('true si elle vient de ta connaissance générale, pas de la source.'),
});

/**
 * What the AI answers: chapters, each with its skills, each with its things to know. The two
 * levels are in the shape itself: asked in words only, the AI chained skills by prerequisites
 * instead. The Worker flattens it (a chapter becomes a unit) and checks it before the app sees it.
 */
export const sourcePathAnswerSchema = z.object({
  intro: z
    .string()
    .describe('Une ou deux phrases : ce que couvre la source et l’idée du parcours, en tutoyant.'),
  chapters: z.array(
    z.object({
      ref: z
        .string()
        .describe('c1, c2… pour un nouveau chapitre, s1, s2… pour une compétence déjà là.'),
      title: z.string().describe('Le nom de la partie de la source : Système d’écriture…'),
      after: z
        .array(z.string())
        .describe('Les références des chapitres à travailler avant, souvent le précédent.'),
      skills: z
        .array(
          z.object({
            ref: z
              .string()
              .describe('k1, k2… pour une nouvelle compétence, s1, s2… pour une déjà là.'),
            title: z.string().describe('Le sujet de ses leçons : Hiragana : lignes A à SA…'),
            after: z
              .array(z.string())
              .describe('Les références des compétences du chapitre à travailler avant.'),
            items: z.array(pathItemAnswerSchema),
          }),
        )
        .describe('Les compétences du chapitre, dans l’ordre de la source.'),
    }),
  ),
});
export type SourcePathAnswer = z.infer<typeof sourcePathAnswerSchema>;

/** The answer flattened by the Worker: a chapter is a skill that others are part of. */
export interface SourcePathDraft {
  intro: string;
  skills: {
    ref: string;
    title: string;
    part_of: string | null;
    after: string[];
    items: z.infer<typeof pathItemAnswerSchema>[];
  }[];
}

/** What teaches a thing to know: a lesson, or a page or slide of a file of an entry. */
export const pathResourceSchema = z.object({
  entry_id: z.uuid(),
  file_id: z.uuid().nullable(),
  page: z.number().int().positive().nullable(),
  /** A moment of a transcript of the entry: the transcript, and when it starts, in seconds. */
  transcript_id: z.uuid().nullable(),
  start_s: z.number().int().nonnegative().nullable(),
  /** « Leçon 12 : les particules », « kana.pdf, p. 3 », « cours-3.mp4, 12:40 ». */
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
        /** A thing to know already there that gets the resources; its label is shown only. */
        existing_item_id: z.uuid().nullable(),
        resources: z.array(pathResourceSchema).max(SOURCE_PATH_LIMITS.resources),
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
  /** Resources added, to new things to know and to those already there. */
  resources: z.number().int().min(0),
});
export type SourcePathApplied = z.infer<typeof sourcePathAppliedSchema>;
