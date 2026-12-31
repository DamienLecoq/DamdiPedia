import type { EntryType } from '@damdipedia/shared';
import { formatCalendarDay } from '@/lib/dates';
import { common } from '@/texts/common';
import { linksText } from '@/texts/entries';
import { filesText } from '@/texts/files';
import { transcriptsText } from '@/texts/transcripts';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * What is typed speaks to the AI more than it searches: a question (« … ? ») or a request
 * (« Raconte-moi… », « Résume… »). « Comment… » and « Fais… » may begin a title: they search.
 */
export function speaksToAi(typed: string): boolean {
  return typed.endsWith('?') || /^(raconte|résume|explique|\p{L}+-moi)\P{L}/iu.test(typed);
}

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

/** A result: an entry, a page of one of its files, or a moment of one of its recordings. */
interface Found {
  entry_id: string;
  file_id: string | null;
  file_name: string | null;
  file_kind: string | null;
  page: number | null;
  transcript_id?: string | null;
  start_s?: number | null;
}

/** One key per result: an entry can come once, and once per page of its files. */
export function resultKey(result: Found): string {
  if (result.transcript_id) {
    return `${result.entry_id}:${result.transcript_id}:${result.start_s ?? 0}`;
  }
  return result.file_id
    ? `${result.entry_id}:${result.file_id}:${result.page ?? 0}`
    : result.entry_id;
}

/** A place of the base: an entry, and where in it. */
interface Place {
  entry_id: string;
  file_id?: string | null;
  page?: number | null;
  transcript_id?: string | null;
  start_s?: number | null;
}

/**
 * Where a result, or the source of an exercise, leads: its entry, at the page of its file or at the
 * moment of its recording.
 */
export function resultPath(place: Place): string {
  const where = new URLSearchParams();
  if (place.transcript_id) where.set('transcription', place.transcript_id);
  if (place.start_s != null) where.set('t', String(Math.floor(place.start_s)));
  if (place.file_id && where.size === 0) {
    where.set('fichier', place.file_id);
    if (place.page != null) where.set('page', String(place.page));
  }
  return `/fiches/${place.entry_id}${where.size === 0 ? '' : `?${where.toString()}`}`;
}

/**
 * "Cours 3.pdf, page 12" for a result found in a file, "Cours 3.mp4, 12:34" in a recording; null
 * for the entry itself.
 */
export function resultFile(result: Found): string | null {
  if (result.transcript_id && result.file_name) {
    return transcriptsText.moment(result.file_name, result.start_s ?? 0);
  }
  if (!result.file_id || !result.file_name) return null;
  return filesText.foundIn(result.file_name, result.page, result.file_kind);
}

/**
 * A search made without a network waits for it: what is still shown was found for something else.
 */
export function waitsForNetwork(found: {
  isPaused: boolean;
  isPending: boolean;
  isPlaceholderData: boolean;
}): boolean {
  return found.isPaused && (found.isPending || found.isPlaceholderData);
}
