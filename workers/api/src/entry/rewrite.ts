import {
  blocksToDoc,
  docToText,
  REWRITE_LIMITS,
  rewriteAnswerSchema,
  rewriteBlocker,
  type DocNode,
  type EntryAiRequest,
  type EntryAiResponse,
  type RewriteAnswer,
} from '@damdipedia/shared';
import { z } from 'zod';
import type { StoredEntry } from '../librarian/store';
import { profileSection } from '../profile';
import { askAi, EntryAiError, shorten, type EntryAiDeps } from './ask';

/**
 * "Réécrire proprement" (spec P6 and 8.4): the AI rewrites an entry's notes, taken fast, into a
 * clean text. The clean text replaces the content once validated (or at once, for the types set to
 * automatic); the words as typed stay beside it, in raw_text, and every state in the history.
 */

const SYSTEM = `Tu réécris proprement les notes qu'une personne a prises vite dans une fiche de son journal de bord personnel (DamdiPedia).
- Corrige l'orthographe, la grammaire et la ponctuation. Complète un mot abrégé seulement quand le sens est sûr.
- Range le texte : des titres courts (title, et subtitle en dessous) s'il a plusieurs parties, des paragraphes (paragraph), des listes à puces (bullet), des étapes numérotées (numbered) quand l'ordre compte, des citations (quote).
- Garde tout ce que dit le texte, dans sa langue, avec sa voix (« je » reste « je »). N'ajoute aucune information, aucun conseil, aucune conclusion. Ne résume pas.
- Garde tels quels les noms propres, les nombres, les unités, les liens et le code. Un mot de code ou un terme technique garde sa casse, même en début de phrase : « boolean » reste « boolean », car « Boolean » est autre chose en Java.
- Le titre et le type de la fiche sont donnés pour le contexte : ne les ajoute pas au texte s'il ne les contient pas.
- Un bloc par titre, par paragraphe ou par élément de liste, sans Markdown dans le texte des blocs.
- Si le texte est déjà propre et bien rangé, réponds already_clean = true, avec une liste de blocs vide.`;

/** Below this share of the original length, the AI summarized instead of rewriting. */
const MIN_LENGTH_RATIO = 0.4;

/** The text as the AI reads it: headings, lists and quotes marked as in Markdown. */
export function docToMarkedText(doc: DocNode): string {
  const lines: string[] = [];
  const inline = (node: DocNode): string =>
    (node.content ?? [])
      .map((child) => {
        if (child.type === 'text') return child.text ?? '';
        if (child.type === 'hardBreak') return '\n';
        return inline(child);
      })
      .join('');
  const walk = (node: DocNode, prefix: string) => {
    switch (node.type) {
      case 'heading': {
        const level = typeof node.attrs?.level === 'number' ? node.attrs.level : 2;
        lines.push(`${'#'.repeat(level)} ${inline(node)}`);
        return;
      }
      case 'paragraph':
        lines.push(`${prefix}${inline(node)}`);
        return;
      case 'horizontalRule':
        lines.push('---');
        return;
      case 'bulletList':
      case 'orderedList':
        (node.content ?? []).forEach((item, index) => {
          const mark = node.type === 'bulletList' ? '- ' : `${index + 1}. `;
          (item.content ?? []).forEach((child, position) =>
            walk(child, position === 0 ? `${prefix}${mark}` : `${prefix}   `),
          );
        });
        return;
      case 'blockquote':
        (node.content ?? []).forEach((child) => walk(child, `${prefix}> `));
        return;
      default:
        (node.content ?? []).forEach((child) => walk(child, prefix));
    }
  };
  walk(doc, '');
  return lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function buildRewritePrompt(entry: StoredEntry, profile: string) {
  const prompt = [
    ...profileSection(profile),
    `La fiche : « ${shorten(entry.title, 200) || 'Sans titre'} », ${entry.type_name}.`,
    `Ses notes :\n<<<\n${docToMarkedText(entry.content as DocNode)}\n>>>`,
  ].join('\n\n');
  return {
    system: SYSTEM,
    prompt,
    schema: z.toJSONSchema(rewriteAnswerSchema) as Record<string, unknown>,
  };
}

/** The clean document, or null when there is nothing to change. Throws on an answer that loses text. */
export function checkRewrite(
  answer: RewriteAnswer,
  entry: StoredEntry,
): { content: DocNode; text: string } | null {
  if (answer.already_clean && answer.blocks.length === 0) return null;
  const content = blocksToDoc(answer.blocks);
  const text = docToText(content);
  if (text === '') {
    if (answer.already_clean) return null;
    throw new Error('Empty rewrite');
  }
  if (text === entry.content_text.trim()) return null;
  if (text.length < entry.content_text.trim().length * MIN_LENGTH_RATIO) {
    throw new Error('The rewrite drops too much of the text');
  }
  if (text.length > REWRITE_LIMITS.maxChars * 2) throw new Error('Rewrite too long');
  return { content, text };
}

export async function rewriteEntry(
  deps: EntryAiDeps,
  request: EntryAiRequest,
): Promise<EntryAiResponse> {
  const { store } = deps;
  const entry = await store.getEntry(request.entry_id);
  if (!entry || entry.deleted_at !== null) throw new EntryAiError('not_found');
  if (rewriteBlocker(entry.content) !== null) throw new EntryAiError('not_rewritable');

  const profile = await store.getProfile();
  const clean = await askAi(deps, 'rewrite', buildRewritePrompt(entry, profile), (data) =>
    checkRewrite(rewriteAnswerSchema.parse(data), entry),
  );
  if (clean === null) {
    const stored = await store.storeEntryProposals(entry.id, 'rewrite', []);
    return { ...stored, already_clean: true };
  }
  return store.storeEntryProposals(entry.id, 'rewrite', [
    {
      id: deps.newId(),
      op: 'rewrite_entry',
      target_entry_id: entry.id,
      payload: {
        content: clean.content,
        content_text: clean.text,
        before_text: entry.content_text,
      },
      preview: {
        title: entry.title,
        type_name: entry.type_name,
        fields: [],
        before: {},
        note: null,
      },
      reason: '',
      quote: null,
    },
  ]);
}
