import { z } from 'zod';
import { fieldDefsSchema } from './fields';

/**
 * Guided creation of a space (spec 6.2): the AI asks a few questions, one at a time, then proposes
 * types of entries with their fields, and existing types to use in the space too. Each element is
 * kept, changed or refused before anything is created. Shared by the `api` Worker and the app.
 */

/** Bounds of what the AI may ask and propose: the conversation and the review stay short. */
export const SETUP_LIMITS = {
  questions: 6,
  examples: 4,
  types: 5,
  fields: 12,
  options: 12,
} as const;

const spaceBasics = {
  name: z.string().trim().min(1).max(80),
  /** The sentence of context, if the user gave one. */
  description: z.string().trim().max(400).nullable(),
};

// The questions ---------------------------------------------------------------------------------

export const setupQuestionsRequestSchema = z.object(spaceBasics);
export type SetupQuestionsRequest = z.infer<typeof setupQuestionsRequestSchema>;

/** What the AI answers. The Worker checks it before the app sees it. */
export const setupQuestionsAnswerSchema = z.object({
  questions: z.array(
    z.object({
      question: z.string().describe('La question : une phrase courte, en tutoyant.'),
      examples: z.array(z.string()).describe('2 à 4 réponses possibles, de quelques mots chacune.'),
    }),
  ),
});
export type SetupQuestionsAnswer = z.infer<typeof setupQuestionsAnswerSchema>;

export const setupQuestionSchema = z.object({
  text: z.string().min(1),
  /** Short answers the user can pick instead of typing. */
  examples: z.array(z.string()),
});
export type SetupQuestion = z.infer<typeof setupQuestionSchema>;

export const setupQuestionsResponseSchema = z.object({
  questions: z.array(setupQuestionSchema).min(1).max(SETUP_LIMITS.questions),
});
export type SetupQuestionsResponse = z.infer<typeof setupQuestionsResponseSchema>;

// The proposal ----------------------------------------------------------------------------------

export const setupProposalRequestSchema = z.object({
  ...spaceBasics,
  /** The questions asked so far, in order: the user may stop at any time. */
  answers: z
    .array(
      z.object({
        question: z.string().trim().min(1).max(300),
        /** null: "je ne sais pas". */
        answer: z.string().trim().max(1000).nullable(),
      }),
    )
    .max(SETUP_LIMITS.questions),
});
export type SetupProposalRequest = z.infer<typeof setupProposalRequestSchema>;

/**
 * What the AI answers. Kinds and icons are read as text: the Worker keeps only those the app knows,
 * and existing types are named by short references ("t1"), never by id.
 */
export const setupProposalAnswerSchema = z.object({
  types: z.array(
    z.object({
      name: z.string().describe('Nom court du type, au singulier : Morceau, Exercice…'),
      icon: z.string().describe('L’icône la plus proche, parmi celles permises.'),
      fields: z.array(
        z.object({
          label: z.string().describe('Nom court du champ : Capo, Plateforme…'),
          kind: z.string().describe('Genre du champ, parmi ceux permis.'),
          options: z
            .array(z.string())
            .describe(
              'select, multi_select et status : les choix, du début à la fin pour un statut. Sinon une liste vide.',
            ),
          unit: z.string().nullable().describe('number : l’unité (bpm, kg…), sinon null.'),
          min: z.number().nullable().describe('number : le minimum, sinon null.'),
          max: z.number().nullable().describe('number : le maximum, sinon null.'),
        }),
      ),
      reason: z.string().describe('Pourquoi ce type, en une phrase courte.'),
    }),
  ),
  reuse: z.array(
    z.object({
      type: z.string().describe('Référence d’un type existant : t1, t2…'),
      reason: z.string().describe('Pourquoi il sert aussi ici, en une phrase courte.'),
    }),
  ),
});
export type SetupProposalAnswer = z.infer<typeof setupProposalAnswerSchema>;

/** A new type, as the app shows it: its fields are complete definitions, keys included. */
export const proposedTypeSchema = z.object({
  name: z.string().min(1),
  icon: z.string().nullable(),
  fields: fieldDefsSchema,
  reason: z.string(),
});
export type ProposedType = z.infer<typeof proposedTypeSchema>;

/** An existing type of the user, proposed in the new space too (spec 5: shared by spaces). */
export const reusedTypeSchema = z.object({
  type_id: z.uuid(),
  reason: z.string(),
});
export type ReusedType = z.infer<typeof reusedTypeSchema>;

export const setupProposalSchema = z.object({
  types: z.array(proposedTypeSchema).max(SETUP_LIMITS.types),
  reuse: z.array(reusedTypeSchema).max(SETUP_LIMITS.types),
});
export type SetupProposal = z.infer<typeof setupProposalSchema>;
