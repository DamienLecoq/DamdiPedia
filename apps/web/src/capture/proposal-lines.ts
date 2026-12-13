import {
  formatDuration,
  readFieldValue,
  type AiProposal,
  type FieldDef,
  type ProposalEdit,
} from '@damdipedia/shared';
import { formatCalendarDay } from '@/lib/dates';
import { formatDecimal } from '@/lib/numbers';
import { librarianText } from '@/texts/capture';

/**
 * The review screen (spec 6.1): one line per entry created or changed, and every link of the
 * session on a single line ("Relier la séance à…", spec annex A1).
 */
export type ReviewLine =
  | { key: string; kind: 'create' | 'update'; proposal: AiProposal }
  | { key: 'links'; kind: 'links'; links: AiProposal[] };

export const LINKS_LINE = 'links';

export function reviewLines(proposals: readonly AiProposal[]): ReviewLine[] {
  const lines: ReviewLine[] = [];
  const links: AiProposal[] = [];
  for (const proposal of proposals) {
    if (proposal.status !== 'pending') continue;
    if (proposal.op === 'link') links.push(proposal);
    else {
      lines.push({
        key: proposal.id,
        kind: proposal.op === 'create_entry' ? 'create' : 'update',
        proposal,
      });
    }
  }
  if (links.length > 0) lines.push({ key: LINKS_LINE, kind: 'links', links });
  return lines;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The creation a link points to: the link holds only if that entry is created. */
export function linkedCreation(link: AiProposal): string | null {
  const to = link.payload.to;
  return isObject(to) && typeof to.proposal_id === 'string' ? to.proposal_id : null;
}

/** The links whose both ends will exist, given the lines left unchecked. */
export function usableLinks(links: readonly AiProposal[], unchecked: ReadonlySet<string>) {
  return links.filter((link) => {
    const creation = linkedCreation(link);
    return creation === null || !unchecked.has(creation);
  });
}

/** The title a proposal gives its entry, changed on the review screen or not. */
export function proposedTitle(proposal: AiProposal, edit: ProposalEdit | undefined): string {
  if (edit?.title !== undefined) return edit.title;
  const title = proposal.payload.title;
  return typeof title === 'string' && title !== '' ? title : proposal.preview.title;
}

/** The field values a proposal sets, with the changes made on the review screen. */
export function proposedValues(
  proposal: AiProposal,
  edit: ProposalEdit | undefined,
): Record<string, unknown> {
  const fields = isObject(proposal.payload.fields) ? proposal.payload.fields : {};
  return { ...fields, ...edit?.fields };
}

function shorten(text: string, length: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > length ? `${flat.slice(0, length - 1)}…` : flat;
}

/** A field value as a short text: an option by its label, a box as Oui or Non. */
export function formatFieldValue(def: FieldDef, raw: unknown): string | null {
  const value = readFieldValue(def, raw);
  if (value === undefined) return null;
  const label = (option: string) =>
    def.options?.find((candidate) => candidate.value === option)?.label ?? option;
  if (Array.isArray(value)) return value.map(label).join(', ');
  if (typeof value === 'boolean') return value ? librarianText.yes : librarianText.no;
  if (typeof value === 'number') {
    if (def.kind === 'rating20') return `${formatDecimal(value)} / 20`;
    if (def.kind === 'duration') return formatDuration(value);
    return def.unit ? `${formatDecimal(value)} ${def.unit}` : formatDecimal(value);
  }
  if (def.kind === 'select' || def.kind === 'status') return label(value);
  if (def.kind === 'date') return formatCalendarDay(value);
  return shorten(value, 80);
}

/** "Morceau · Statut : À apprendre" for a creation, "Statut : En cours → Appris" for a change. */
export function lineDetail(proposal: AiProposal, edit: ProposalEdit | undefined): string {
  const values = proposedValues(proposal, edit);
  const parts = proposal.preview.fields.flatMap((def) => {
    // Left empty, a field is not set: in a change, it keeps its value.
    const after = formatFieldValue(def, values[def.key]);
    if (after === null) return [];
    const before =
      proposal.op === 'update_entry'
        ? formatFieldValue(def, proposal.preview.before[def.key])
        : null;
    if (before === after) return [];
    return [before === null ? `${def.label} : ${after}` : `${def.label} : ${before} → ${after}`];
  });
  if (proposal.op === 'create_entry' && proposal.preview.type_name) {
    parts.unshift(proposal.preview.type_name);
  }
  return parts.join(' · ');
}
