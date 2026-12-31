import type { ItemResource } from '@/data/repo';
import { skillsText } from '@/texts/skills';
import { transcriptsText } from '@/texts/transcripts';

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
