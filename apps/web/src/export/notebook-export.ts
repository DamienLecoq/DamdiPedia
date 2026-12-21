import {
  notebookFileName,
  notebookMarkdown,
  parseFieldDefs,
  type EntryType,
  type NotebookEntry,
} from '@damdipedia/shared';
import type { Repo } from '@/data/repo';

/** Entries read at the same time: enough to go fast, few enough not to flood the base. */
const PARALLEL_READS = 4;

export interface NotebookFile {
  blob: Blob;
  /** `Japonais (DamdiPedia).md`. */
  name: string;
  /** Entries in it: those still there when read. */
  count: number;
}

/** Runs `work` on each item, a few at a time, the results in the order of the items. */
async function eachLimited<T, R>(
  items: readonly T[],
  work: (item: T) => Promise<R>,
  onDone: () => void,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await work(items[index] as T);
      onDone();
    }
  }
  await Promise.all(Array.from({ length: Math.min(PARALLEL_READS, items.length) }, worker));
  return results;
}

async function readEntry(
  repo: Repo,
  id: string,
  types: ReadonlyMap<string, EntryType>,
): Promise<NotebookEntry | null> {
  const entry = await repo.getEntry(id);
  if (!entry || entry.deleted_at) return null;
  const type = types.get(entry.type_id);
  const [items, transcripts, files] = await Promise.all([
    type?.system_kind === 'skill' ? repo.listSkillItems(id) : Promise.resolve([]),
    repo.listTranscripts(id),
    repo.listEntryFiles(id),
  ]);
  return {
    title: entry.title,
    typeName: type?.name ?? null,
    defs: parseFieldDefs(type?.fields),
    values: entry.fields,
    content: entry.content,
    items: items.map((item) => ({ label: item.label, done: item.done })),
    transcripts: await Promise.all(
      transcripts.map(async (transcript) => ({
        name: transcript.name,
        lines: await repo.transcriptLines(transcript.id),
      })),
    ),
    files: files
      .filter((file) => file.extract_status !== 'uploading')
      .map((file) => ({ name: file.name, kind: file.kind, page_count: file.page_count })),
  };
}

/**
 * « Exporter pour Gemini Notebook » (spec 8.9): the chosen entries, in their order, as one Markdown
 * file built in the browser. An entry gone meanwhile is left out; a link to an entry outside the
 * file reads as its title.
 */
export async function buildNotebookFile(
  repo: Repo,
  input: { title: string; entryIds: readonly string[]; types: readonly EntryType[] },
  onProgress: (done: number, total: number) => void = () => {},
  now: Date = new Date(),
): Promise<NotebookFile> {
  const types = new Map(input.types.map((type) => [type.id, type]));
  let done = 0;
  const total = input.entryIds.length;
  onProgress(0, total);
  const read = await eachLimited(
    input.entryIds,
    (id) => readEntry(repo, id, types),
    () => {
      done += 1;
      onProgress(done, total);
    },
  );
  const entries = read.filter((entry) => entry !== null);

  // The titles of the entries their fields link to.
  const linked = new Set<string>();
  for (const entry of entries) {
    for (const def of entry.defs) {
      const value = entry.values[def.key];
      if (def.kind === 'entry_ref' && typeof value === 'string') linked.add(value);
    }
  }
  const titles: Record<string, string> = {};
  for (const title of await repo.getEntryTitles([...linked])) {
    if (!title.deleted && title.title.trim() !== '') titles[title.id.toLowerCase()] = title.title;
  }

  const markdown = notebookMarkdown({
    title: input.title,
    entries,
    titles,
    exportedAt: now.toISOString(),
  });
  return {
    blob: new Blob([markdown], { type: 'text/markdown;charset=utf-8' }),
    name: notebookFileName(input.title),
    count: entries.length,
  };
}
