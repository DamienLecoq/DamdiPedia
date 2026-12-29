import { z } from 'zod';
import {
  fieldDefSchema,
  isHttpUrl,
  parseDuration,
  parseFieldDefs,
  RATING20,
  type FieldDef,
  type FieldValue,
} from './fields';
import { chordNames, normalizeStrum } from './music';

/**
 * The Librarian (spec 8.5): what the AI answers about a capture, the proposals the app shows, and
 * the route of the `api` Worker that files a capture. Shared by the Worker and the app.
 */

/**
 * Operations proposed at this point of the roadmap (spec 14): by the Librarian for a capture, and
 * by Étoffer and "Réécrire proprement" for an entry. The Librarian also proposes evidence for a
 * skill and things to know to check (step 3, annex A1), and the session type of an app the first
 * time a text comes from it (plan, line 54).
 */
export const PROPOSAL_OPS = [
  'create_entry',
  'update_entry',
  'rewrite_entry',
  'link',
  'add_field',
  'add_evidence',
  'check_item',
  'create_type',
] as const;
export type ProposalOp = (typeof PROPOSAL_OPS)[number];

/** At most this many fields proposed for one capture (spec 6.2, point 5: always to validate). */
export const MAX_NEW_FIELDS = 1;

// What the AI answers ----------------------------------------------------------------------------
// Short references ("s1", "t2", "e3", "k1", "k1.2") stand for the ids of the context: the AI never
// sees nor writes an id. New entries get a reference of their own ("n1") so that the session can mention
// them. Field values are written as text and read back with `fieldValueFromText`.

export const librarianAnswerSchema = z.object({
  session: z.object({
    space: z.string().describe('Référence de l’espace de la séance, parmi les espaces donnés.'),
    date: z.string().describe('Jour de la séance, AAAA-MM-JJ.'),
    duration_min: z
      .number()
      .nullable()
      .describe('Durée en minutes si le texte la donne, sinon null.'),
    summary: z.string().describe('Le texte, réécrit proprement, sans rien ajouter.'),
    mentions: z
      .array(z.string())
      .describe('Références des fiches dont parle la séance : existantes (e…) ou nouvelles (n…).'),
    difficulties: z
      .array(z.string())
      .describe(
        'Ce qui bloque encore, d’après le texte, en quelques mots chacun (« passage Em7 → G »). Le plus souvent aucune.',
      ),
  }),
  operations: z.array(
    z.object({
      op: z.enum(['create_entry', 'update_entry']),
      entry: z.string().nullable().describe('update_entry : référence de la fiche à modifier.'),
      new_ref: z
        .string()
        .nullable()
        .describe('create_entry : référence de la nouvelle fiche, n1, n2…'),
      type: z
        .string()
        .nullable()
        .describe('create_entry : référence du type de la nouvelle fiche.'),
      title: z.string().nullable().describe('create_entry : titre de la nouvelle fiche.'),
      fields: z
        .array(z.object({ key: z.string(), value: z.string() }))
        .describe('Champs à remplir : clé du champ et valeur écrite en texte.'),
      note: z
        .string()
        .nullable()
        .describe('create_entry : une phrase de contexte pour la nouvelle fiche, ou null.'),
      reason: z.string().describe('Pourquoi, en quelques mots.'),
      quote: z.string().describe('Le passage exact du texte qui motive l’opération.'),
    }),
  ),
  new_fields: z
    .array(
      z.object({
        type: z.string().describe('Référence du type auquel ajouter le champ : t1, t2…'),
        label: z.string().describe('Nom court du champ : Charge, Capo…'),
        kind: z.string().describe('Genre du champ, parmi ceux permis.'),
        unit: z.string().nullable().describe('number : l’unité (kg, bpm…), sinon null.'),
        options: z
          .array(z.string())
          .describe('select et status : les choix, du début à la fin. Sinon une liste vide.'),
        reason: z.string().describe('Pourquoi, en quelques mots.'),
        quote: z.string().describe('Le passage exact du texte qui donne cette information.'),
      }),
    )
    .describe('Champs à ajouter à un type : le plus souvent aucun.'),
  evidence: z
    .array(
      z.object({
        skill: z.string().describe('Référence de la compétence travaillée : k1, k2…'),
        note: z
          .string()
          .nullable()
          .describe(
            'Ce que la séance montre de cette compétence, ou la difficulté notée, ou null.',
          ),
        reason: z.string().describe('Pourquoi, en quelques mots.'),
        quote: z.string().describe('Le passage exact du texte qui montre ce travail.'),
      }),
    )
    .describe('Compétences dont la séance est une preuve : souvent aucune.'),
  checks: z
    .array(
      z.object({
        item: z.string().describe('Référence de la chose à savoir acquise : k1.1, k2.3…'),
        reason: z.string().describe('Pourquoi, en quelques mots.'),
        quote: z.string().describe('Le passage exact du texte qui dit qu’elle est acquise.'),
      }),
    )
    .describe('Choses à savoir que le texte dit acquises : souvent aucune.'),
  app: z
    .object({
      name: z
        .string()
        .describe(
          'Nom de l’app dont vient le texte (Hevy, Strava…), ou une chaîne vide s’il ne vient pas d’une app.',
        ),
      title: z
        .string()
        .describe('Le titre que l’app donne à la séance, tel quel, ou une chaîne vide.'),
      start_time: z
        .string()
        .nullable()
        .describe('L’heure de début que donne le texte, HH:MM, ou null.'),
      fields: z
        .array(z.object({ key: z.string(), value: z.string() }))
        .describe(
          'App qui a déjà son type : les champs de ce type, clé et valeur écrite en texte. Sinon une liste vide.',
        ),
      new_type: z
        .object({
          fields: z
            .array(
              z.object({
                label: z.string().describe('Nom court du champ : Volume, Distance…'),
                kind: z.string().describe('Genre du champ, parmi ceux permis.'),
                unit: z.string().nullable().describe('number : l’unité (kg, km…), sinon null.'),
                value: z.string().describe('Sa valeur pour cette séance, écrite en texte.'),
              }),
            )
            .describe('Les champs utiles à chaque séance de cette app.'),
          table_title: z.string().describe('Le titre du tableau du détail : Exercices, Tours…'),
          columns: z
            .array(
              z.object({
                label: z.string().describe('Nom court de la colonne.'),
                kind: z.enum(['text', 'number']),
                unit: z.string().nullable().describe('number : l’unité, sinon null.'),
              }),
            )
            .describe('Les colonnes du tableau, au plus 8.'),
        })
        .describe('App sans type : le type à proposer. Sinon des listes vides et un titre vide.'),
      rows: z
        .array(z.array(z.string()))
        .describe(
          'Les lignes du tableau de la séance : une par élément, une valeur par colonne, dans l’ordre des colonnes.',
        ),
    })
    .optional()
    .describe('Un texte venu d’une app : l’app, le titre de la séance, ses valeurs, son détail.'),
});
export type LibrarianAnswer = z.infer<typeof librarianAnswerSchema>;

// Proposals, as stored in ai_proposals ------------------------------------------------------------

/** One end of a link: the capture's session, an entry, or the entry another proposal creates. */
export const proposalRefSchema = z.union([
  z.object({ session: z.literal(true) }),
  z.object({ entry_id: z.uuid() }),
  z.object({ proposal_id: z.uuid() }),
]);
export type ProposalRef = z.infer<typeof proposalRefSchema>;

const fieldValuesSchema = z.record(z.string(), z.unknown());

export const createEntryPayloadSchema = z.object({
  type_id: z.uuid(),
  space_ids: z.array(z.uuid()).min(1),
  title: z.string(),
  fields: fieldValuesSchema,
  content: z.unknown().optional(),
  content_text: z.string().optional(),
});
export type CreateEntryPayload = z.infer<typeof createEntryPayloadSchema>;

export const updateEntryPayloadSchema = z.object({
  fields: fieldValuesSchema,
  /** Étoffer: only fields still empty are filled, a value given meanwhile is kept. */
  only_empty: z.boolean().optional(),
});
export type UpdateEntryPayload = z.infer<typeof updateEntryPayloadSchema>;

export const linkPayloadSchema = z.object({
  from: proposalRefSchema,
  to: proposalRefSchema,
  kind: z.enum(['mentions', 'related_to']),
});
export type LinkPayload = z.infer<typeof linkPayloadSchema>;

/** The clean text that replaces an entry's content; the words as typed stay in raw_text. */
export const rewriteEntryPayloadSchema = z.object({
  content: z.unknown(),
  content_text: z.string(),
  /** The text the AI read: if the entry's text changed since, the rewrite is refused. */
  before_text: z.string(),
});
export type RewriteEntryPayload = z.infer<typeof rewriteEntryPayloadSchema>;

/** A field added to a type of the user (spec 6.2, point 5). */
export const addFieldPayloadSchema = z.object({
  type_id: z.uuid(),
  field: fieldDefSchema,
});
export type AddFieldPayload = z.infer<typeof addFieldPayloadSchema>;

/** The capture's session proves a skill (spec 6.4), with a note: a difficulty, what was done. */
export const addEvidencePayloadSchema = z.object({
  skill_id: z.uuid(),
  note: z.string().nullable(),
});
export type AddEvidencePayload = z.infer<typeof addEvidencePayloadSchema>;

/** A thing to know is checked, with the capture's session as its evidence. */
export const checkItemPayloadSchema = z.object({
  item_id: z.uuid(),
  skill_id: z.uuid(),
});
export type CheckItemPayload = z.infer<typeof checkItemPayloadSchema>;

/**
 * The session type of an app (plan, line 54), proposed the first time a text comes from it: named
 * after it, with the fields of a session and its own (field_defs), and a template with the table
 * of its detail. Validated, the capture's session takes it, with its title and these values.
 */
export const createTypePayloadSchema = z.object({
  app: z.string(),
  /** The type's name (« Séance Hevy »): the review may change it. */
  title: z.string(),
  field_defs: z.array(fieldDefSchema),
  template: z.unknown().nullable(),
  /** The session's values of these fields, by key. */
  fields: fieldValuesSchema,
  /** The title the app gives the session. */
  session_title: z.string(),
});
export type CreateTypePayload = z.infer<typeof createTypePayloadSchema>;

/** What the app shows of a proposal without reading anything else. */
export const proposalPreviewSchema = z.object({
  /** The entry created, changed or linked to. */
  title: z.string(),
  type_name: z.string().nullable(),
  /** Definitions of the fields the proposal sets, to show and change their values. */
  fields: z.unknown().transform(parseFieldDefs),
  /** update_entry: the values before the change. */
  before: fieldValuesSchema.default({}),
  /** create_entry: the sentence of context put in the new entry. */
  note: z.string().nullable().default(null),
  /** The titles of the entries that links to an entry (entry_ref) point to, by id. */
  titles: z.record(z.string(), z.string()).optional(),
  /** check_item: the thing to know checked. */
  item: z.string().optional(),
});
export type ProposalPreview = z.infer<typeof proposalPreviewSchema>;

/** A proposal ready to be stored: the Worker gives it to `file_capture_with_ai`. */
export type ProposalInput =
  | ProposalBase<'create_entry', CreateEntryPayload>
  | ProposalBase<'update_entry', UpdateEntryPayload>
  | ProposalBase<'link', LinkPayload>
  | ProposalBase<'rewrite_entry', RewriteEntryPayload>
  | ProposalBase<'add_field', AddFieldPayload>
  | ProposalBase<'add_evidence', AddEvidencePayload>
  | ProposalBase<'check_item', CheckItemPayload>
  | ProposalBase<'create_type', CreateTypePayload>;

interface ProposalBase<Op extends ProposalOp, Payload> {
  id: string;
  op: Op;
  target_entry_id: string | null;
  payload: Payload;
  preview: ProposalPreview;
  reason: string;
  quote: string | null;
}

/** The session filed at once with the proposals (spec 8.4: automatic). */
export interface SessionInput {
  space_id: string;
  date: string;
  duration_min: number | null;
  content: unknown;
  content_text: string;
  /** What blocks still, one per line, kept for the next step (spec 6.7); null when nothing does. */
  difficulties?: string | null;
  /** The session type of the app the text comes from, when it has one (plan, line 54). */
  type_id?: string;
  /** With type_id: the title the app gives the session, and the values of the type's own fields. */
  title?: string;
  fields?: Record<string, FieldValue>;
}

export const PROPOSAL_STATUSES = ['pending', 'applied', 'rejected'] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

/** A proposal as the app reads it. */
export const aiProposalSchema = z.object({
  id: z.uuid(),
  capture_id: z.uuid().nullable(),
  /** The entry Étoffer or a rewrite was asked for; null for a capture's proposals. */
  subject_entry_id: z.uuid().nullable().default(null),
  op: z.enum(PROPOSAL_OPS),
  target_entry_id: z.uuid().nullable(),
  payload: z.record(z.string(), z.unknown()),
  preview: proposalPreviewSchema.catch({
    title: '',
    type_name: null,
    fields: [],
    before: {},
    note: null,
  }),
  reason: z.string(),
  quote: z.string().nullable(),
  position: z.number(),
  status: z.enum(PROPOSAL_STATUSES),
  /** Once applied: the entry created (`entry_id`), the version kept, the relation added. */
  result: z.record(z.string(), z.unknown()).nullable().catch(null),
});
export type AiProposal = z.infer<typeof aiProposalSchema>;

/** The entry a proposal created, once applied. */
export function createdEntryId(proposal: Pick<AiProposal, 'op' | 'result'>): string | null {
  const id = proposal.op === 'create_entry' ? proposal.result?.entry_id : undefined;
  return typeof id === 'string' ? id : null;
}

/** Changes made on the review screen before validating: a new title, other field values. */
export interface ProposalEdit {
  title?: string;
  fields?: Record<string, FieldValue | null>;
}

// The route of the Worker -------------------------------------------------------------------------

export const librarianFileRequestSchema = z.object({
  capture_id: z.uuid(),
  /** The user's local date and time, with its offset: the AI dates the session from it. */
  now: z.iso.datetime({ offset: true }),
  /** The space used last time, if the AI cannot tell. */
  space_hint: z.uuid().nullable().optional(),
});
export type LibrarianFileRequest = z.infer<typeof librarianFileRequestSchema>;

export const librarianFileResponseSchema = z.object({
  session_id: z.uuid(),
  /** The space the session was filed in: offered again next time. */
  space_id: z.uuid(),
  proposals: z.number().int().min(0),
  /** How many wait for the review; the others were applied at once (spec 8.4). */
  pending: z.number().int().min(0),
});
export type LibrarianFileResponse = z.infer<typeof librarianFileResponseSchema>;

// Field values written as text --------------------------------------------------------------------

/** Lower case, without accents nor spaces around: "À apprendre" and "a apprendre" match. */
export function normalizeWords(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function optionValue(def: FieldDef, text: string): string | undefined {
  const wanted = normalizeWords(text);
  return (def.options ?? []).find(
    (option) => normalizeWords(option.value) === wanted || normalizeWords(option.label) === wanted,
  )?.value;
}

function numberFromText(text: string): number | undefined {
  // « 9 816,6 » : the spaces between the thousands are left out.
  const plain = text.trim().replace(/(\d)[ \u00a0\u202f](?=\d{3}(?!\d))/g, '$1');
  const match = /^[-+]?\d+(?:[.,]\d+)?/.exec(plain);
  if (!match) return undefined;
  const value = Number(match[0].replace(',', '.'));
  return Number.isFinite(value) ? value : undefined;
}

/**
 * A rating out of 20 from what the AI wrote: "15", "15/20", or a rating on another scale, brought
 * back to 20 ("10/10" → 20, "4 sur 5" → 16). Without a scale, the number is read as out of 20.
 */
function ratingFromText(text: string): number | undefined {
  const scaled = /^([-+]?\d+(?:[.,]\d+)?)\s*(?:\/|sur)\s*(\d+(?:[.,]\d+)?)\b/i.exec(text.trim());
  if (scaled?.[1] && scaled[2]) {
    const value = Number(scaled[1].replace(',', '.'));
    const scale = Number(scaled[2].replace(',', '.'));
    return scale > 0 && value <= scale ? (value * RATING20.max) / scale : undefined;
  }
  return numberFromText(text);
}

function withinBounds(value: number, min: number | undefined, max: number | undefined): boolean {
  return (min === undefined || value >= min) && (max === undefined || value <= max);
}

const TRUE_WORDS = new Set(['oui', 'vrai', 'true', 'yes', '1', 'coche', 'fait']);
const FALSE_WORDS = new Set(['non', 'faux', 'false', 'no', '0', 'pas coche', 'pas fait']);

/**
 * A field value from what the AI wrote, or undefined when it does not fit the field: an unknown
 * option, a number out of bounds, a kind the app cannot fill yet. Such values are dropped, never
 * stored (spec 8.5, "rejeter les opérations invalides").
 */
export function fieldValueFromText(def: FieldDef, text: string): FieldValue | undefined {
  const raw = text.trim();
  if (raw === '') return undefined;
  switch (def.kind) {
    case 'text':
      return raw.slice(0, 500);
    case 'long_text':
      return raw.slice(0, 5000);
    case 'number': {
      const value = numberFromText(raw);
      return value !== undefined && withinBounds(value, def.min, def.max) ? value : undefined;
    }
    case 'rating20': {
      const value = ratingFromText(raw);
      if (value === undefined || !withinBounds(value, RATING20.min, RATING20.max)) return undefined;
      return Math.round(value * 2) / 2;
    }
    case 'duration': {
      const value = parseDuration(raw) ?? numberFromText(raw);
      return value !== undefined && value >= 0 && withinBounds(value, def.min, def.max)
        ? Math.round(value)
        : undefined;
    }
    case 'select':
    case 'status':
      return optionValue(def, raw);
    case 'multi_select': {
      const values = raw
        .split(/[,;/]| et /)
        .map((part) => optionValue(def, part))
        .filter((value): value is string => value !== undefined);
      return values.length > 0 ? [...new Set(values)] : undefined;
    }
    case 'date': {
      const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
      const french = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw);
      const [year, month, day] = iso
        ? [iso[1], iso[2], iso[3]]
        : french
          ? [french[3], french[2], french[1]]
          : [];
      if (!year || !month || !day) return undefined;
      const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
      if (date.getUTCDate() !== Number(day) || date.getUTCMonth() !== Number(month) - 1) {
        return undefined;
      }
      return date.toISOString().slice(0, 10);
    }
    case 'checkbox': {
      const word = normalizeWords(raw);
      if (TRUE_WORDS.has(word)) return true;
      if (FALSE_WORDS.has(word)) return false;
      return undefined;
    }
    case 'url':
    case 'youtube':
    case 'github_repo':
    case 'notebook_link':
      return isHttpUrl(raw) ? raw : undefined;
    case 'chords': {
      const names = chordNames(raw);
      return names.length > 0 ? names.join(' ') : undefined;
    }
    case 'strum':
      return normalizeStrum(raw) ?? undefined;
    default:
      return undefined;
  }
}
