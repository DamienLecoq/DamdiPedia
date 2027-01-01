import { z } from 'zod';
import { BLOCK_LIMITS, blockSchema } from './blocks';
import { widgetSchema } from './dashboards';
import { AUTOMATION_TRIGGERS, automationValueSchema } from './automations';
import { fieldDefsSchema } from './fields';
import { EXERCISE_KINDS } from './training';
import { SETUP_VIEW_LAYOUTS, viewConfigSchema } from './views';

/**
 * Guided creation of a space (spec 6.2): the AI asks a few questions, one at a time, then proposes
 * types of entries with their fields (links to an entry of a given type included), existing types
 * to use in the space too, views of the space, and skills with their things to know and their
 * prerequisites (spec 6.4, annex A2), the formats of training of the space (spec 6.6) and the
 * widgets of its dashboard. Each element is kept, changed or refused before anything is created. Shared by the `api` Worker and the app.
 */

/** Bounds of what the AI may ask and propose: the conversation and the review stay short. */
export const SETUP_LIMITS = {
  questions: 6,
  examples: 4,
  types: 5,
  fields: 12,
  options: 12,
  views: 6,
  skills: 12,
  items: 15,
  widgets: 6,
  actions: 4,
  automations: 4,
  goals: 10,
  goalTitle: 200,
} as const;

const spaceBasics = {
  name: z.string().trim().min(1).max(80),
  /** The sentence of context, if the user gave one. */
  description: z.string().trim().max(400).nullable(),
  /** The goals the space takes in, by their titles: written before it, they say what it is for. */
  goals: z
    .array(z.string().trim().min(1).max(SETUP_LIMITS.goalTitle))
    .max(SETUP_LIMITS.goals)
    .optional(),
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

/** A block of a template, as the AI writes it (spec 10.4): checked by the Worker. */
const writtenBlockSchema = z.object({
  kind: z
    .string()
    .describe(
      'table : un tableau à colonnes ; sections : des parties nommées ; steps : des étapes dans l’ordre ; grid : une grille de cases à cocher ; notation : un texte affiché selon son format.',
    ),
  title: z.string().describe('Titre court du bloc : Ingrédients, Structure, Préparation…'),
  columns: z
    .array(
      z.object({
        label: z.string().describe('Nom court de la colonne : Quantité, Exercice…'),
        kind: z.string().describe('text, number ou checkbox.'),
        unit: z.string().nullable().describe('number : l’unité (g, kg, min…), sinon null.'),
      }),
    )
    .describe('table : les colonnes, de 2 à 6. Sinon une liste vide.'),
  parts: z
    .array(z.string())
    .describe('sections : les sections de départ (Intro, Couplet, Refrain). Sinon une liste vide.'),
  line_label: z
    .string()
    .nullable()
    .describe('sections : le nom de la ligne courte de chaque section (Accords, Rythme), ou null.'),
  text_label: z
    .string()
    .nullable()
    .describe('sections : le nom du texte de chaque section (Paroles, Remarques), ou null.'),
  repeats: z.boolean().describe('sections : true si une section se répète (×2). Sinon false.'),
  durations: z.boolean().describe('steps : true si chaque étape a une durée. Sinon false.'),
  lines: z
    .array(
      z.object({
        label: z.string().describe('Nom court de la ligne : Grosse caisse, Bas, Squat…'),
        sound: z
          .string()
          .nullable()
          .describe('Son de la ligne : low, snap, high ou tone ; null pour une ligne muette.'),
      }),
    )
    .describe('grid : les lignes, de 1 à 8. Sinon une liste vide.'),
  cells: z.number().nullable().describe('grid : le nombre de cases de chaque ligne. Sinon null.'),
  group: z
    .number()
    .nullable()
    .describe(
      'grid : les cases d’un temps (4 pour des doubles croches) ou 7 pour des jours. Sinon null.',
    ),
  days: z.boolean().describe('grid : true si chaque case est un jour (Lun, Mar…). Sinon false.'),
  tempo: z
    .number()
    .nullable()
    .describe('grid avec un son : le tempo de départ, en bpm. Sinon null.'),
  format: z
    .string()
    .nullable()
    .describe('notation : score, formula, diagram, chords ou monospace. Sinon null.'),
  instrument: z
    .string()
    .nullable()
    .describe('notation chords : guitar, ukulele ou keyboard. Sinon null.'),
});

/** A field, as the AI writes it: checked by the Worker. */
const writtenFieldSchema = z.object({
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
  target: z
    .string()
    .nullable()
    .describe(
      'entry_ref : le type des fiches liées, le nom d’un type proposé ici ou la référence d’un type existant (t1…). Sinon null.',
    ),
  // A default: answers written before this setting keep reading.
  web: z
    .boolean()
    .default(false)
    .describe(
      'true pour une information publique qu’on trouve sur le web (durée moyenne, prix, note de la presse) ; false pour ce qu’elle note elle-même.',
    ),
});

/**
 * Proposed blocks, read one by one: a kind this version of the app does not know yet (the Worker
 * deployed before the page is updated) is left out, instead of failing the whole proposal.
 */
const proposedBlocksSchema = z
  .array(z.unknown())
  .max(BLOCK_LIMITS.perTemplate)
  .transform((items) =>
    items.flatMap((item) => {
      const block = blockSchema.safeParse(item);
      return block.success ? [block.data] : [];
    }),
  );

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
      fields: z.array(writtenFieldSchema),
      blocks: z
        .array(writtenBlockSchema)
        .describe('Le modèle de fiche : les blocs du contenu de chaque fiche de ce type.'),
      reason: z.string().describe('Pourquoi ce type, en une phrase courte.'),
    }),
  ),
  reuse: z.array(
    z.object({
      type: z.string().describe('Référence d’un type existant : t1, t2…'),
      reason: z.string().describe('Pourquoi il sert aussi ici, en une phrase courte.'),
    }),
  ),
  views: z.array(
    z.object({
      name: z.string().describe('Nom court de la vue : Par statut, Couvertures…'),
      type: z
        .string()
        .describe(
          'Le type des fiches montrées : le nom d’un type proposé ici, ou la référence d’un type existant proposé dans reuse (t1…).',
        ),
      layout: z
        .string()
        .describe(
          'table : un tableau ; gallery : une galerie de cartes ; timeline : une frise ; calendar : un calendrier.',
        ),
      sort_field: z.string().nullable().describe('Le champ du tri, par son nom, ou null.'),
      sort_dir: z.string().nullable().describe('asc ou desc, ou null sans tri.'),
      group_by: z.string().nullable().describe('Le champ du regroupement, par son nom, ou null.'),
      filters: z
        .array(
          z.object({
            field: z.string().describe('Le champ filtré, par son nom.'),
            op: z.string().describe('La condition, parmi celles permises.'),
            value: z
              .string()
              .nullable()
              .describe('La valeur : un choix, un nombre, une date AAAA-MM-JJ, un mot ; ou null.'),
          }),
        )
        .describe('Les filtres, souvent aucun.'),
      hidden: z.array(z.string()).describe('Les champs à ne pas montrer, par leur nom.'),
      cover: z
        .string()
        .nullable()
        .describe(
          'gallery : le champ qui donne l’image des cartes, ou « Image jointe ». Sinon null.',
        ),
      date_field: z
        .string()
        .nullable()
        .describe(
          'timeline et calendar : le champ date qui place les fiches, ou « Créée ». Sinon null.',
        ),
      reason: z.string().describe('Pourquoi cette vue, en une phrase courte.'),
    }),
  ),
  skills: z.array(
    z.object({
      title: z.string().describe('Nom court de la compétence : Hiragana, Changements d’accords…'),
      items: z
        .array(z.string())
        .describe('Les choses à savoir, dans l’ordre où on les apprend, de quelques mots chacune.'),
      part_of: z
        .string()
        .nullable()
        .describe(
          'Le titre de la compétence proposée ici dont elle fait partie (une unité), ou null.',
        ),
      after: z
        .array(z.string())
        .describe('Les titres des compétences proposées ici à travailler avant, souvent aucune.'),
      reason: z.string().describe('Pourquoi cette compétence, en une phrase courte.'),
    }),
  ),
  training_formats: z.array(
    z.object({
      format: z.string().describe('Un format d’entraînement, parmi ceux permis.'),
      reason: z.string().describe('Pourquoi ce format pour ce thème, en une phrase courte.'),
    }),
  ),
  widgets: z.array(
    z.object({
      kind: z
        .string()
        .describe(
          'number : un chiffre ; monthly : un chiffre mois par mois ; skills : les compétences en cours ; latest : les dernières fiches ; goals : les objectifs.',
        ),
      source: z
        .string()
        .nullable()
        .describe(
          'number, monthly et latest : « séances », le nom d’un type proposé ici, ou la référence d’un type existant proposé dans reuse (t1…). Sinon null.',
        ),
      measure: z
        .string()
        .nullable()
        .describe(
          'number et monthly : « nombre » (combien de fiches), « durée » (le temps des séances), ou le nom d’un champ nombre ou durée du type, additionné. Sinon null.',
        ),
      period: z
        .string()
        .nullable()
        .describe('number : month (ce mois-ci), year (cette année) ou all (depuis toujours).'),
      title: z.string().describe('Un titre court, ou une chaîne vide pour le titre habituel.'),
      reason: z.string().describe('Pourquoi ce widget, en une phrase courte.'),
    }),
  ),
  actions: z
    .array(
      z.object({
        name: z.string().describe('Le nom du bouton, court : Fiche mémo, Bilan du mois…'),
        instruction: z
          .string()
          .describe('La consigne que l’IA suivra, à la deuxième personne, en une ou deux phrases.'),
        on: z
          .string()
          .describe(
            '« espace » pour l’espace entier, le nom d’un type proposé ici ou la référence d’un type existant (t1…) pour ses fiches, ou « fiches » pour toutes les fiches de l’espace.',
          ),
        output: z
          .string()
          .describe('answer : une réponse affichée ; new_entry : une nouvelle fiche gardée.'),
        knowledge: z
          .string()
          .describe(
            'base : sa base seulement ; base_general : sa base et ta connaissance générale.',
          ),
        period_days: z
          .number()
          .nullable()
          .describe(
            'Pour l’espace entier : 7, 30 ou 365 derniers jours, ou null pour tout. Sinon null.',
          ),
        reason: z.string().describe('Pourquoi cette action, en une phrase courte.'),
      }),
    )
    .default([]),
  automations: z
    .array(
      z.object({
        on: z
          .string()
          .describe('Le nom d’un type proposé ici, ou la référence d’un type existant (t1…).'),
        when_field: z
          .string()
          .nullable()
          .describe(
            'null : quand elle y travaille (une séance ou un entraînement la cite) ; sinon le champ à choix (liste, statut, case à cocher) du type qui, en prenant une valeur, déclenche la règle.',
          ),
        when_value: z
          .string()
          .nullable()
          .describe('La valeur que prend when_field (une option, ou oui / non). Sinon null.'),
        field: z
          .string()
          .describe('Le champ à choix (liste, statut, case à cocher) du type que la règle change.'),
        value: z
          .string()
          .describe('La valeur qu’il prend : une de ses options, ou oui / non pour une case.'),
        only_from: z
          .array(z.string())
          .describe(
            'Les valeurs qu’il doit avoir pour changer (« vide » pour un champ vide) ; liste vide : toujours.',
          ),
        reason: z.string().describe('Pourquoi cette règle, en une phrase courte.'),
      }),
    )
    .default([]),
});
export type SetupProposalAnswer = z.infer<typeof setupProposalAnswerSchema>;

/**
 * A new type, as the app shows it: its fields are complete definitions, keys included. Its id holds
 * for the proposal only: links to an entry of this type (ref_type_id) and its views name it by this
 * id, and the app gives the type another one when it creates it.
 */
export const proposedTypeSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  icon: z.string().nullable(),
  fields: fieldDefsSchema,
  /** The blocks of its template (spec 10.4), set for the domain. */
  blocks: proposedBlocksSchema.default([]),
  reason: z.string(),
});
export type ProposedType = z.infer<typeof proposedTypeSchema>;

/** An existing type of the user, proposed in the new space too (spec 5: shared by spaces). */
export const reusedTypeSchema = z.object({
  type_id: z.uuid(),
  reason: z.string(),
});
export type ReusedType = z.infer<typeof reusedTypeSchema>;

/**
 * A view of the new space (spec 3), on a new type or on an existing one proposed. Its settings name
 * the fields of that type by their keys, as any view does.
 */
export const proposedViewSchema = z.object({
  name: z.string().min(1),
  layout: z.enum(SETUP_VIEW_LAYOUTS),
  type_id: z.uuid(),
  config: viewConfigSchema,
  reason: z.string(),
});
export type ProposedView = z.infer<typeof proposedViewSchema>;

/**
 * A skill of the new space (spec 6.4), with its things to know. Its id holds for the proposal only:
 * `part_of` names the skill it is part of, `after` the skills that come before it, by these ids.
 */
export const proposedSkillSchema = z.object({
  id: z.uuid(),
  title: z.string().min(1).max(200),
  items: z.array(z.string().min(1).max(300)).max(SETUP_LIMITS.items),
  part_of: z.uuid().nullable(),
  after: z.array(z.uuid()),
  reason: z.string(),
});
export type ProposedSkill = z.infer<typeof proposedSkillSchema>;

/** A format of training of the new space (spec 6.6), in the order of preference. */
export const proposedFormatSchema = z.object({
  format: z.enum(EXERCISE_KINDS),
  reason: z.string(),
});
export type ProposedFormat = z.infer<typeof proposedFormatSchema>;

/**
 * A widget of the new space's dashboard. A new type is named by its id in the proposal, as views
 * name it.
 */
export const proposedWidgetSchema = widgetSchema.extend({ reason: z.string() });
export type ProposedWidget = z.infer<typeof proposedWidgetSchema>;

/**
 * An action proposed for the new space (step 7, lot 3): on the space over a period, on the entries
 * of a type (named by its id in the proposal, as views name it), or on all its entries.
 */
export const proposedActionSchema = z.object({
  name: z.string().min(1).max(60),
  instruction: z.string().min(1).max(500),
  target: z.enum(['entry', 'space']),
  type_id: z.uuid().nullable(),
  period_days: z.union([z.literal(7), z.literal(30), z.literal(365)]).nullable(),
  knowledge: z.enum(['base', 'base_general']),
  output: z.enum(['answer', 'new_entry']),
  reason: z.string(),
});
export type ProposedAction = z.infer<typeof proposedActionSchema>;

/**
 * An automation proposed for the new space (step 7, lot 4), on one of its types (named by its id in
 * the proposal, as views name it). The same rule the app saves (`automationDraftSchema`).
 */
export const proposedAutomationSchema = z.object({
  type_id: z.uuid(),
  trigger: z.enum(AUTOMATION_TRIGGERS),
  when_field: z.string().nullable(),
  when_value: automationValueSchema.nullable(),
  field: z.string().min(1),
  value: automationValueSchema,
  only_from: z.array(automationValueSchema.nullable()).min(1).nullable(),
  reason: z.string(),
});
export type ProposedAutomation = z.infer<typeof proposedAutomationSchema>;

export const setupProposalSchema = z.object({
  types: z.array(proposedTypeSchema).max(SETUP_LIMITS.types),
  reuse: z.array(reusedTypeSchema).max(SETUP_LIMITS.types),
  views: z.array(proposedViewSchema).max(SETUP_LIMITS.views).default([]),
  skills: z.array(proposedSkillSchema).max(SETUP_LIMITS.skills).default([]),
  training_formats: z.array(proposedFormatSchema).max(EXERCISE_KINDS.length).optional(),
  widgets: z.array(proposedWidgetSchema).max(SETUP_LIMITS.widgets).optional(),
  actions: z.array(proposedActionSchema).max(SETUP_LIMITS.actions).optional(),
  automations: z.array(proposedAutomationSchema).max(SETUP_LIMITS.automations).optional(),
});
export type SetupProposal = z.infer<typeof setupProposalSchema>;

// What an existing type holds ------------------------------------------------------------------

/**
 * "Proposer" in the type editor: the AI proposes what a type made already lacks, fields (one value
 * an entry) and blocks of its template (spec 10.4) together.
 */
export const typeContentsRequestSchema = z.object({ type_id: z.uuid() });
export type TypeContentsRequest = z.infer<typeof typeContentsRequestSchema>;

export const typeContentsAnswerSchema = z.object({
  fields: z
    .array(writtenFieldSchema)
    .describe('Les champs qui manquent : une seule valeur par fiche. Souvent 0 à 3.'),
  blocks: z
    .array(writtenBlockSchema)
    .describe('Les blocs qui manquent au modèle de fiche. Souvent 0 à 2.'),
});
export type TypeContentsAnswer = z.infer<typeof typeContentsAnswerSchema>;

export const typeContentsResponseSchema = z.object({
  fields: fieldDefsSchema,
  blocks: proposedBlocksSchema,
});
export type TypeContentsResponse = z.infer<typeof typeContentsResponseSchema>;
