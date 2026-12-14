import type { EntryType } from '@damdipedia/shared';
import { formatCalendarDay } from '@/lib/dates';
import { common } from '@/texts/common';
import { linksText } from '@/texts/entries';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** How an entry found shows: by its title, or a session by its day. */
export function resultTitle(
  result: { title: string; fields?: Record<string, unknown> },
  type: EntryType | undefined,
): string {
  if (type?.system_kind === 'session') {
    const date = result.fields?.date;
    return typeof date === 'string' && DAY.test(date)
      ? linksText.session(formatCalendarDay(date))
      : linksText.sessionUndated;
  }
  return result.title.trim() || common.untitled;
}

/** The types a search can be narrowed to: the user's own, and the sessions. */
export function searchableTypes(types: EntryType[]): EntryType[] {
  return types.filter((type) => type.system_kind === null || type.system_kind === 'session');
}
