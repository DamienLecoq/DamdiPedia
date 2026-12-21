import { docToMarkdown, escapeMarkdown, safeName } from './export';
import { formatDuration, readFieldValue, type FieldDef } from './fields';
import { formatClock } from './transcripts';

/**
 * « Exporter pour Gemini Notebook » (spec 8.9): chosen entries as one Markdown file, to add to a
 * notebook as a source. It is read by the notebook's AI and by the person: each entry under a
 * heading of level 2, its fields as a list, its notes, its things to know and the transcripts of
 * its recordings with their times. The files themselves are only named: they go to the notebook
 * as sources of their own.
 */

/** The longest link to a notebook a space keeps (`spaces.notebook_url`). */
export const NOTEBOOK_URL_MAX = 2000;

/** A link to a notebook as `spaces.notebook_url` takes it: an https address, without spaces. */
export function isNotebookUrl(url: string): boolean {
  return url.length <= NOTEBOOK_URL_MAX && /^https:\/\/\S+$/.test(url);
}

export interface NotebookEntry {
  title: string;
  /** The name of its type; null for a type that is gone. */
  typeName: string | null;
  /** The fields of its type, in their order. */
  defs: FieldDef[];
  values: Record<string, unknown>;
  /** Its notes, as stored (Tiptap JSON). */
  content: unknown;
  /** The things to know of a skill, in their order. */
  items: { label: string; done: boolean }[];
  /** The transcripts of its recordings, oldest first. */
  transcripts: { name: string; lines: { start_s: number; text: string }[] }[];
  files: { name: string; kind: string; page_count: number | null }[];
}

export interface NotebookExport {
  /** What the file holds: a space's name, or an entry's title. */
  title: string;
  entries: NotebookEntry[];
  /** The titles of the entries a field links to, by id in lower case. */
  titles: Readonly<Record<string, string>>;
  exportedAt: string;
}

export const NOTEBOOK_TEXT = {
  untitled: 'Sans titre',
  intro: (day: string, count: number) =>
    `Fiches exportées de DamdiPedia le ${day} : ${count === 1 ? 'une fiche' : `${count} fiches`}. Chaque fiche commence par un titre de niveau 2.`,
  type: 'Type',
  yes: 'oui',
  no: 'non',
  items: 'Choses à savoir',
  learnt: 'acquise',
  toLearn: 'à apprendre',
  transcript: (name: string) => `Transcription de « ${name} »`,
  files: 'Fichiers joints (à ajouter au carnet comme sources à part)',
  pages: (count: number) => (count === 1 ? '1 page' : `${count} pages`),
  kinds: {
    pdf: 'PDF',
    txt: 'texte',
    image: 'image',
    pptx: 'PPTX',
    audio: 'audio',
  } as Record<string, string>,
  otherKind: 'fichier',
  fileSuffix: ' (DamdiPedia)',
  fallbackName: 'Fiches',
} as const;

function day(iso: string): string {
  return iso.slice(0, 10).split('-').reverse().join('/');
}

function decimal(value: number): string {
  return String(value).replace('.', ',');
}

/** A field's value as a line of text; null when it is empty. */
function valueText(
  def: FieldDef,
  raw: unknown,
  titles: Readonly<Record<string, string>>,
): string | null {
  const value = readFieldValue(def, raw);
  if (value === undefined) return null;
  const label = (option: string) =>
    def.options?.find((candidate) => candidate.value === option)?.label ?? option;
  if (Array.isArray(value)) return value.map(label).join(', ');
  if (typeof value === 'boolean') return value ? NOTEBOOK_TEXT.yes : NOTEBOOK_TEXT.no;
  if (typeof value === 'number') {
    if (def.kind === 'rating20') return `${decimal(value)}/20`;
    if (def.kind === 'duration') return formatDuration(value);
    return def.unit ? `${decimal(value)} ${def.unit}` : decimal(value);
  }
  if (def.kind === 'select' || def.kind === 'status') return label(value);
  if (def.kind === 'entry_ref') return titles[value.toLowerCase()] ?? null;
  if (def.kind === 'date') return day(value);
  return value.replace(/\s+/g, ' ').trim();
}

function entryMarkdown(entry: NotebookEntry, titles: Readonly<Record<string, string>>): string {
  const parts = [`## ${escapeMarkdown(entry.title.trim() || NOTEBOOK_TEXT.untitled)}`];

  const facts: string[] = [];
  if (entry.typeName) facts.push(`- ${NOTEBOOK_TEXT.type} : ${escapeMarkdown(entry.typeName)}`);
  for (const def of entry.defs) {
    const text = valueText(def, entry.values[def.key], titles);
    if (text !== null) facts.push(`- ${escapeMarkdown(def.label)} : ${escapeMarkdown(text)}`);
  }
  if (facts.length > 0) parts.push(facts.join('\n'));

  // Its headings go under the entry's: a « # » of the notes becomes a « ### ».
  const notes = docToMarkdown(entry.content, () => null, { headingShift: 2 });
  if (notes !== '') parts.push(notes);

  if (entry.items.length > 0) {
    parts.push(
      `### ${NOTEBOOK_TEXT.items}`,
      entry.items
        .map(
          (item) =>
            `- ${escapeMarkdown(item.label)} (${item.done ? NOTEBOOK_TEXT.learnt : NOTEBOOK_TEXT.toLearn})`,
        )
        .join('\n'),
    );
  }

  for (const transcript of entry.transcripts) {
    if (transcript.lines.length === 0) continue;
    parts.push(
      `### ${escapeMarkdown(NOTEBOOK_TEXT.transcript(transcript.name))}`,
      transcript.lines
        .map(
          (line) =>
            `- ${formatClock(line.start_s)} — ${escapeMarkdown(line.text.replace(/\s+/g, ' ').trim())}`,
        )
        .join('\n'),
    );
  }

  if (entry.files.length > 0) {
    parts.push(
      `### ${NOTEBOOK_TEXT.files}`,
      entry.files
        .map((file) => {
          const details = [NOTEBOOK_TEXT.kinds[file.kind] ?? NOTEBOOK_TEXT.otherKind];
          if (file.page_count !== null && file.kind !== 'image')
            details.push(NOTEBOOK_TEXT.pages(file.page_count));
          return `- ${escapeMarkdown(file.name)} (${details.join(', ')})`;
        })
        .join('\n'),
    );
  }

  return parts.join('\n\n');
}

/** The Markdown file: a title, a line on what it holds, then each entry in the given order. */
export function notebookMarkdown({ title, entries, titles, exportedAt }: NotebookExport): string {
  const parts = [
    `# ${escapeMarkdown(title.trim() || NOTEBOOK_TEXT.fallbackName)}`,
    NOTEBOOK_TEXT.intro(day(exportedAt), entries.length),
    ...entries.map((entry) => entryMarkdown(entry, titles)),
  ];
  return `${parts.join('\n\n')}\n`;
}

/**
 * `Japonais (DamdiPedia).md`: the notebook shows a source by its file's name, which says what it
 * holds and where it comes from.
 */
export function notebookFileName(title: string): string {
  return `${safeName(title, NOTEBOOK_TEXT.fallbackName, 60)}${NOTEBOOK_TEXT.fileSuffix}.md`;
}
