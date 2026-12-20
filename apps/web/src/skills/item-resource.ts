import type { ItemResource } from '@/data/repo';
import { skillsText } from '@/texts/skills';

/** Where a thing to know is learned: the lesson's fiche, or the file open at its page. */
export function resourceHref(resource: ItemResource): string {
  if (resource.file_id === null) return `/fiches/${resource.entry_id}`;
  const page = resource.page === null ? '' : `&page=${resource.page}`;
  return `/fiches/${resource.entry_id}?fichier=${resource.file_id}${page}`;
}

/** « Leçon 3 : Les hiragana », « kana.pdf, p. 3 », « cours.pptx, diapo. 2 ». */
export function resourceLabel(resource: ItemResource): string {
  if (resource.file_id === null) return resource.title || skillsText.resourceUntitled;
  const name = resource.file_name ?? resource.title;
  if (resource.page === null) return name;
  return skillsText.resourcePage(name, resource.file_kind === 'pptx', resource.page);
}
