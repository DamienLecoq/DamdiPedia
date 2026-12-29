import type { EntryType } from '@damdipedia/shared';
import type { EntryLink } from '@/data/repo';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A link whose other end is a session, whichever its way (plan, line 55): an entry shows it with
 * its sessions, not with its links.
 */
export function isSessionLink(link: EntryLink, types: readonly EntryType[]): boolean {
  return types.find((type) => type.id === link.type_id)?.system_kind === 'session';
}

/** The day of the session at the other end of a link, YYYY-MM-DD. */
export function linkedSessionDay(link: EntryLink): string | null {
  const date = link.fields.date;
  return typeof date === 'string' && DAY.test(date) ? date : null;
}

/** The latest sessions first, like the Journal. */
export function byLinkedSessionDay(a: EntryLink, b: EntryLink): number {
  return (
    (linkedSessionDay(b) ?? '').localeCompare(linkedSessionDay(a) ?? '') ||
    b.created_at.localeCompare(a.created_at)
  );
}
