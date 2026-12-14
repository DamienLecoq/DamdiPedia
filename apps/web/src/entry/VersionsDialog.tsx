import type { EntryType } from '@damdipedia/shared';
import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { formatFieldValue } from '@/capture/proposal-lines';
import { LoadError, Loading, Problem } from '@/components/common';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useRestoreVersion, useVersions } from '@/data/queries';
import type { EntryVersion } from '@/data/repo';
import { formatMoment } from '@/lib/dates';
import { resultTitle } from '@/search/describe';
import { historyText } from '@/texts/entries';
import { describeError } from '@/texts/errors';

/** "Avant « Étoffer »": what came after this state, and who did it. */
function describeVersion(version: EntryVersion): string {
  const reason = historyText.reasons[version.reason ?? ''] ?? historyText.other;
  return version.actor === 'ai_mcp' ? reason + historyText.viaClaude : reason;
}

/**
 * The history of an entry (spec 12): the states it had, the latest first; one opened shows what
 * it held, and puts it back in a click. `prepare` saves what is being typed first; `onRestored`
 * shows the entry as it is now.
 */
export function VersionsDialog({
  entryId,
  type,
  open,
  onOpenChange,
  prepare,
  onRestored,
}: {
  entryId: string;
  type: EntryType | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  prepare: () => Promise<void>;
  onRestored: () => Promise<void>;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        {/* Mounted while open: each opening reads the history afresh. */}
        <VersionsBody
          entryId={entryId}
          type={type}
          prepare={prepare}
          onRestored={async () => {
            await onRestored();
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function VersionsBody({
  entryId,
  type,
  prepare,
  onRestored,
}: {
  entryId: string;
  type: EntryType | undefined;
  prepare: () => Promise<void>;
  onRestored: () => Promise<void>;
}) {
  const versions = useVersions(entryId);
  const restore = useRestoreVersion(entryId);
  const [openedId, setOpenedId] = useState<string | null>(null);
  const opened = versions.data?.find((version) => version.id === openedId);

  async function restoreOpened() {
    if (!opened) return;
    try {
      await prepare();
      await restore.mutateAsync(opened.id);
      await onRestored();
    } catch {
      // Shown below from the mutation state.
    }
  }

  if (opened) {
    const { snapshot } = opened;
    const fields = (type?.fields ?? []).flatMap((def) => {
      const value = formatFieldValue(def, snapshot.fields[def.key]);
      return value === null ? [] : [{ key: def.key, label: def.label, value }];
    });
    return (
      <div className="flex flex-col gap-5">
        <DialogHeader>
          <DialogTitle>{describeVersion(opened)}</DialogTitle>
          <DialogDescription>{formatMoment(opened.created_at)}</DialogDescription>
        </DialogHeader>

        <section
          aria-label={historyText.preview}
          className="flex flex-col gap-3 rounded-xl border-2 border-border p-4"
        >
          <p className="text-lg font-extrabold break-words">{resultTitle(snapshot, type)}</p>
          {fields.length > 0 && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[15px]">
              {fields.map((field) => (
                <div key={field.key} className="contents">
                  <dt className="font-bold text-muted-foreground">{field.label}</dt>
                  <dd className="break-words">{field.value}</dd>
                </div>
              ))}
            </dl>
          )}
          <p className="max-h-64 overflow-y-auto whitespace-pre-line text-muted-foreground">
            {snapshot.content_text.trim() || historyText.noText}
          </p>
        </section>

        <p className="text-sm text-muted-foreground">{historyText.restoreNote}</p>
        {restore.isError && <Problem>{describeError(restore.error)}</Problem>}
        <div className="flex flex-wrap gap-3">
          <Button disabled={restore.isPending} onClick={() => void restoreOpened()}>
            {historyText.restore}
          </Button>
          <Button
            variant="outline"
            disabled={restore.isPending}
            onClick={() => {
              restore.reset();
              setOpenedId(null);
            }}
          >
            {historyText.back}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{historyText.title}</DialogTitle>
        <DialogDescription>{historyText.intro}</DialogDescription>
      </DialogHeader>
      {versions.isPending ? (
        <Loading />
      ) : versions.isError ? (
        <LoadError error={versions.error} onRetry={() => void versions.refetch()} />
      ) : versions.data.length === 0 ? (
        <p className="text-muted-foreground">{historyText.empty}</p>
      ) : (
        <ul aria-label={historyText.list} className="flex flex-col gap-1">
          {versions.data.map((version) => (
            <li key={version.id}>
              <button
                type="button"
                onClick={() => setOpenedId(version.id)}
                className="flex min-h-12 w-full items-center gap-3 rounded-xl border-2 border-border-strong px-4 py-2 text-left hover:border-primary hover:bg-accent"
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="font-extrabold">{formatMoment(version.created_at)}</span>
                  <span className="text-sm text-muted-foreground">{describeVersion(version)}</span>
                </span>
                <ChevronRight
                  aria-hidden="true"
                  className="size-5 shrink-0 text-muted-foreground"
                />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
