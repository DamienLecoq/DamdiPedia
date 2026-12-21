import { Problem } from '@/components/common';
import { Button } from '@/components/ui/button';
import { describeError } from '@/texts/errors';
import { notebookText } from '@/texts/notebook';
import type { EntryNotebookState } from './entry-notebook';

/** What became of « Exporter pour Gemini Notebook » on an entry. */
export function EntryNotebookNotice({
  state,
  onRetry,
  onDismiss,
}: {
  state: EntryNotebookState;
  onRetry: () => void;
  onDismiss: () => void;
}) {
  if (state.step === 'failed')
    return <Problem onRetry={onRetry}>{describeError(state.error)}</Problem>;
  if (state.step === 'idle') return null;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border-2 border-border p-4"
    >
      <p className="min-w-0 flex-1">
        {state.step === 'running'
          ? notebookText.entryPreparing
          : notebookText.entryDone(state.name)}
      </p>
      {state.step === 'done' && (
        <Button variant="ghost" size="sm" onClick={onDismiss}>
          {notebookText.close}
        </Button>
      )}
    </div>
  );
}
