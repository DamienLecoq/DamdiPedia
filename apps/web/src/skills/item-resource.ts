import type { ItemResource } from '@/data/repo';
import { skillsText } from '@/texts/skills';
import { transcriptsText } from '@/texts/transcripts';

/**
 * Where a thing to know is learned: the lesson's fiche, the file open at its page, or the
 * transcript of a recording at its moment.
 */
export function resourceHref(resource: ItemResource): string {
  if (resource.transcript_id !== null) {
    const at = resource.start_s === null ? '' : `&t=${resource.start_s}`;
    return `/fiches/${resource.entry_id}?transcription=${resource.transcript_id}${at}`;
  }
  if (resource.file_id === null) return `/fiches/${resource.entry_id}`;
  const page = resource.page === null ? '' : `&page=${resource.page}`;
  return `/fiches/${resource.entry_id}?fichier=${resource.file_id}${page}`;
}

/** « Leçon 3 : Les hiragana », « kana.pdf, p. 3 », « cours.pptx, diapo. 2 », « cours.mp4, 12:34 ». */
export function resourceLabel(resource: ItemResource): string {
  if (resource.transcript_id !== null) {
    return transcriptsText.moment(
      resource.transcript_name ?? resource.title,
      resource.start_s ?? 0,
    );
  }
  if (resource.file_id === null) return resource.title || skillsText.resourceUntitled;
  const name = resource.file_name ?? resource.title;
  if (resource.page === null) return name;
  return skillsText.resourcePage(name, resource.file_kind === 'pptx', resource.page);
}
