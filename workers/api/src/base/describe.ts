import { type FieldDef, type FieldValue } from '@damdipedia/shared';
import { shorten } from '../entry/ask';
import { dayAndMonth, describeValue } from '../librarian/context';

/** How the base is told to an AI (the Memory, the connector for Claude): plain values and names. */

/** Where the user lives their days: the Worker has no browser to ask. */
export const TIME_ZONE = 'Europe/Paris';

/** Field kinds whose value means nothing to the AI: ids of entries or files, sheets of music. */
export const HIDDEN_KINDS: ReadonlySet<string> = new Set(['entry_ref', 'file', 'chords', 'strum']);

export const LINK_WORDS: Record<string, [outgoing: string, incoming: string]> = {
  part_of: ['fait partie de', 'a pour partie'],
  prerequisite_of: ['est un prérequis de', 'demande d’abord'],
  evidence_for: ['prouve la compétence', 'prouvée par'],
  related_to: ['liée à', 'liée à'],
  mentions: ['mentionne', 'mentionnée par'],
};

export function entryTitle(
  title: string,
  kind: string | null,
  fields: Record<string, unknown>,
): string {
  const clean = title.trim();
  if (clean !== '') return clean;
  if (kind !== 'session') return 'Sans titre';
  const date = day(fields.date);
  return date ? `Séance du ${dayAndMonth(date)}` : 'Séance sans date';
}

/** The search marks the words found between U+E000 and U+E001: the AI reads plain text. */
export function plain(text: string, length: number): string {
  return shorten(text.replace(/[\uE000\uE001]/g, ''), length);
}

export function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function day(value: unknown): string | null {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

/** The values of an entry's fields, by their label, as the AI reads them. */
export function describeFields(
  fields: Record<string, unknown>,
  defs: FieldDef[],
): Record<string, string> {
  const described: Record<string, string> = {};
  for (const def of defs) {
    if (HIDDEN_KINDS.has(def.kind)) continue;
    const value = fields[def.key];
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value) && value.length === 0) continue;
    if (!isFieldValue(value)) continue;
    described[def.label] = describeValue(def, value);
  }
  return described;
}

export function isFieldValue(value: unknown): value is FieldValue {
  return (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    (Array.isArray(value) && value.every((item) => typeof item === 'string'))
  );
}

export function difficultiesOf(fields: Record<string, unknown>): string[] {
  return text(fields.difficulties)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}
