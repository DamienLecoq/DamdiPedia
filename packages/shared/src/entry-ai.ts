import { z } from 'zod';
import { docToText, type DocNode } from './content';

/**
 * What the AI does on one entry, and the AI's settings (step 2, lot 4). Shared by the `api` Worker
 * and the app:
 * - Étoffer (spec 6.5): fill empty fields and link the entry to others, from the user's data only;
 * - "Réécrire proprement" (spec P6): a clean text replaces the content, the words as typed stay;
 * - the validation policy (spec 8.4), the types Étoffer is offered for, the AI profile (8.7) and
 *   today's AI use (8.1).
 */

// Routes of the Worker -----------------------------------------------------------------------------

export const entryAiRequestSchema = z.object({
  entry_id: z.uuid(),
  /** The user's local date and time, with its offset. */
  now: z.iso.datetime({ offset: true }),
});
export type EntryAiRequest = z.infer<typeof entryAiRequestSchema>;

export const entryAiResponseSchema = z.object({
  /** The proposals stored, in their order: none when the AI found nothing to add. */
  ids: z.array(z.uuid()),
  /** Applied at once, as the settings allow. */
  applied: z.number().int().min(0),
  /** Waiting for the user's decision. */
  pending: z.number().int().min(0),
  /** A rewrite only: the text needs no change. */
  already_clean: z.boolean().optional(),
});
export type EntryAiResponse = z.infer<typeof entryAiResponseSchema>;

// Étoffer ----------------------------------------------------------------------------------------

/** At most this many links proposed at once: the review stays short. */
export const MAX_ENRICH_LINKS = 5;

/** What the AI answers. Entries are named by short references ("e1"), never by id. */
export const enrichAnswerSchema = z.object({
  fields: z
    .array(
      z.object({
        key: z.string().describe('Clé d’un champ vide de la fiche.'),
        value: z.string().describe('La valeur, écrite en texte.'),
        quote: z.string().describe('Le passage exact de la base qui donne cette valeur.'),
        reason: z.string().describe('Pourquoi, en quelques mots.'),
      }),
    )
    .describe('Valeurs des champs vides que la base donne. Une liste vide si elle ne dit rien.'),
  links: z
    .array(
      z.object({
        entry: z.string().describe('Référence d’une autre fiche donnée : e1, e2…'),
        reason: z.string().describe('Ce qui les relie, en quelques mots.'),
      }),
    )
    .describe('Fiches données qui parlent clairement du même sujet. Une liste vide sinon.'),
});
export type EnrichAnswer = z.infer<typeof enrichAnswerSchema>;

// Rewriting --------------------------------------------------------------------------------------

/** Texts too short to gain anything, or too long for one call, are not rewritten. */
export const REWRITE_LIMITS = { minChars: 20, maxChars: 6000 } as const;

export const REWRITE_BLOCK_KINDS = [
  'title',
  'subtitle',
  'paragraph',
  'bullet',
  'numbered',
  'quote',
] as const;
export type RewriteBlockKind = (typeof REWRITE_BLOCK_KINDS)[number];

export const rewriteAnswerSchema = z.object({
  already_clean: z
    .boolean()
    .describe('true si le texte est déjà propre et bien rangé : il n’y a rien à changer.'),
  blocks: z
    .array(
      z.object({
        kind: z.enum(REWRITE_BLOCK_KINDS),
        text: z.string(),
      }),
    )
    .describe('Le texte réécrit, bloc par bloc. Une liste vide si already_clean.'),
});
export type RewriteAnswer = z.infer<typeof rewriteAnswerSchema>;

/**
 * Blocks a rewrite keeps: plain text in paragraphs, headings, lists and quotes. A content with
 * code, tables, callouts or task lists is not rewritten: they would not survive.
 */
const REWRITABLE_NODES: ReadonlySet<string> = new Set([
  'doc',
  'paragraph',
  'heading',
  'bulletList',
  'orderedList',
  'listItem',
  'blockquote',
  'horizontalRule',
  'hardBreak',
  'text',
]);

function isNode(value: unknown): value is DocNode {
  return typeof value === 'object' && value !== null;
}

function onlyPlainBlocks(node: DocNode): boolean {
  if (!node.type || !REWRITABLE_NODES.has(node.type)) return false;
  return (Array.isArray(node.content) ? node.content : []).every(
    (child) => isNode(child) && onlyPlainBlocks(child),
  );
}

export type RewriteBlocker = 'empty' | 'too_short' | 'too_long' | 'rich';

/** Why a content cannot be rewritten, or null when it can. */
export function rewriteBlocker(doc: unknown): RewriteBlocker | null {
  if (!isNode(doc)) return 'empty';
  const text = docToText(doc);
  if (text.trim() === '') return 'empty';
  if (!onlyPlainBlocks(doc)) return 'rich';
  if (text.length < REWRITE_LIMITS.minChars) return 'too_short';
  if (text.length > REWRITE_LIMITS.maxChars) return 'too_long';
  return null;
}

function paragraph(text: string): DocNode {
  return { type: 'paragraph', content: [{ type: 'text', text }] };
}

/** A Tiptap document from the rewritten blocks: consecutive items make one list. */
export function blocksToDoc(blocks: readonly { kind: RewriteBlockKind; text: string }[]): DocNode {
  const lines = blocks.flatMap((block) =>
    block.text
      .replace(/\r/g, '')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '')
      .map((text) => ({ kind: block.kind, text })),
  );
  const content: DocNode[] = [];
  for (const { kind, text } of lines) {
    const last = content.at(-1);
    switch (kind) {
      case 'title':
      case 'subtitle':
        content.push({
          type: 'heading',
          attrs: { level: kind === 'title' ? 2 : 3 },
          content: [{ type: 'text', text }],
        });
        break;
      case 'bullet':
      case 'numbered': {
        const listType = kind === 'bullet' ? 'bulletList' : 'orderedList';
        const item = { type: 'listItem', content: [paragraph(text)] };
        if (last?.type === listType && last.content) last.content.push(item);
        else content.push({ type: listType, content: [item] });
        break;
      }
      case 'quote':
        if (last?.type === 'blockquote' && last.content) last.content.push(paragraph(text));
        else content.push({ type: 'blockquote', content: [paragraph(text)] });
        break;
      default:
        content.push(paragraph(text));
    }
  }
  return { type: 'doc', content };
}

// Settings ---------------------------------------------------------------------------------------

export const VALIDATION_MODES = ['confirm', 'auto'] as const;
export type ValidationMode = (typeof VALIDATION_MODES)[number];

const mode = z.enum(VALIDATION_MODES).catch('confirm');

/**
 * The validation policy (spec 8.4), as stored in user_settings.validation. What is missing or
 * unknown reads as "to validate". Creating a session is always automatic, and adding a field
 * always waits: they are not settings.
 */
export const validationPolicySchema = z
  .object({
    create_entry: mode.default('confirm'),
    update_entry: mode.default('confirm'),
    link: mode.default('confirm'),
    /** Rewriting is set type by type: type id → mode. */
    rewrite_entry: z.record(z.string(), mode).catch({}).default({}),
  })
  .catch({ create_entry: 'confirm', update_entry: 'confirm', link: 'confirm', rewrite_entry: {} });
export type ValidationPolicy = z.infer<typeof validationPolicySchema>;

/** The other AI settings, as stored in user_settings.ai. */
export const aiPreferencesSchema = z
  .object({
    /** Types for which Étoffer is not offered after a change (spec 6.5). */
    enrich_off: z.array(z.string()).catch([]).default([]),
  })
  .catch({ enrich_off: [] });
export type AiPreferences = z.infer<typeof aiPreferencesSchema>;

export interface AiSettings {
  validation: ValidationPolicy;
  ai: AiPreferences;
}

/** The free notes of the AI profile (spec 8.7): the AI reads them before every task. */
export const AI_PROFILE_MAX = 1000;

// Today's AI use ---------------------------------------------------------------------------------

export const aiUsageTodaySchema = z.object({
  /** Gemini's free quotas start again at midnight, Pacific time: "today" starts then. */
  since: z.string(),
  resets_at: z.string(),
  features: z.array(
    z.object({
      feature: z.string(),
      calls: z.number(),
      failed: z.number(),
      input_tokens: z.number(),
      output_tokens: z.number(),
    }),
  ),
});
export type AiUsageToday = z.infer<typeof aiUsageTodaySchema>;
