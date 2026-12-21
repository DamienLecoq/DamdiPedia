import { useState } from 'react';
import { useTypes } from '@/data/queries';
import { useServices } from '@/services';
import { download } from './download';
import { buildNotebookFile } from './notebook-export';

export type EntryNotebookState =
  | { step: 'idle' }
  | { step: 'running' }
  | { step: 'done'; name: string }
  | { step: 'failed'; error: unknown };

/**
 * « Exporter pour Gemini Notebook » from an entry (spec 8.9): the entry alone, as it is saved, in
 * a Markdown file named after its title. `before` saves what is still being typed.
 */
export function useEntryNotebookExport(before: () => Promise<void>) {
  const { repo } = useServices();
  const types = useTypes();
  const [state, setState] = useState<EntryNotebookState>({ step: 'idle' });

  async function run(entryId: string, title: string) {
    setState({ step: 'running' });
    try {
      await before();
      const file = await buildNotebookFile(repo, {
        title,
        entryIds: [entryId],
        types: types.data ?? (await repo.listTypes()),
      });
      download(file.blob, file.name);
      setState({ step: 'done', name: file.name });
    } catch (error) {
      setState({ step: 'failed', error });
    }
  }

  return { state, run, dismiss: () => setState({ step: 'idle' }) };
}
