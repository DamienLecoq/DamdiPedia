import { z } from 'zod';

/**
 * The path the Coach proposes for a skill (spec 6.4, 8.2, step 3 lot 5), on demand from its panel.
 * Mode base_general (spec 8.3): general knowledge is allowed, and each step that comes from it,
 * not from the user's base, says so. Nothing is written until the user keeps it.
 */

/** At most this many steps, of which at most MAX_PATH_NEW are new things to know. */
export const MAX_PATH_STEPS = 8;
export const MAX_PATH_NEW = 5;
/** Lengths kept: a thing to know as the app keeps it, a short advice, a short introduction. */
export const PATH_LABEL_MAX = 120;
export const PATH_ADVICE_MAX = 300;
export const PATH_INTRO_MAX = 400;

export const coachPathRequestSchema = z.object({
  skill_id: z.uuid(),
  /** The user's local date and time, with its offset. */
  now: z.iso.datetime({ offset: true }),
});
export type CoachPathRequest = z.infer<typeof coachPathRequestSchema>;

/** What the AI answers. The things to know are named by short references ("i1"), never by id. */
export const coachPathAnswerSchema = z.object({
  intro: z
    .string()
    .describe(
      'Une ou deux phrases pour la personne : où elle en est et l’idée du parcours. Tutoiement.',
    ),
  steps: z
    .array(
      z.object({
        item: z
          .string()
          .nullable()
          .describe(
            'La référence (i1, i2…) d’une chose à savoir non cochée que cette étape travaille, ou null pour une chose à savoir nouvelle.',
          ),
        label: z
          .string()
          .describe(
            'Pour une chose à savoir nouvelle : son intitulé court, comme une case à cocher (« Lire la ligne か »). Sinon, recopie son intitulé.',
          ),
        advice: z
          .string()
          .describe(
            'Comment s’y prendre, en une ou deux phrases concrètes : quoi faire, combien de temps, à quel rythme.',
          ),
        general: z
          .boolean()
          .describe(
            'true si l’étape ou son conseil vient de ta connaissance générale ; false si tout vient de la base de la personne.',
          ),
      }),
    )
    .describe('Les étapes, dans l’ordre où les faire.'),
});
export type CoachPathAnswer = z.infer<typeof coachPathAnswerSchema>;

export const coachPathStepSchema = z.object({
  /** The thing to know not checked that the step works on; null for a new one. */
  item_id: z.uuid().nullable(),
  label: z.string().min(1).max(PATH_LABEL_MAX),
  advice: z.string().max(PATH_ADVICE_MAX),
  /** From general knowledge, not from the user's base: labelled as such (spec 8.3). */
  general: z.boolean(),
});
export type CoachPathStep = z.infer<typeof coachPathStepSchema>;

/** What the Worker gives the app: checked, and nothing stored. */
export const coachPathResponseSchema = z.object({
  intro: z.string().max(PATH_INTRO_MAX),
  steps: z.array(coachPathStepSchema).min(1).max(MAX_PATH_STEPS),
});
export type CoachPathResponse = z.infer<typeof coachPathResponseSchema>;
