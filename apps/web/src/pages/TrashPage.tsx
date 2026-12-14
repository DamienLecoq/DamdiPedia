import type { EntryType } from '@damdipedia/shared';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { LoadError, Loading, PageTitle, Problem, TypeIcon } from '@/components/common';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmptyCard } from '@/components/EmptyCard';
import { Button } from '@/components/ui/button';
import { useDeleteEntryForever, useRestoreEntry, useTrash, useTypes } from '@/data/queries';
import { trashDaysLeft, type TrashedEntry } from '@/data/repo';
import { formatOnDay } from '@/lib/dates';
import { resultTitle } from '@/search/describe';
import { trashText } from '@/texts/app';
import { describeError } from '@/texts/errors';

/**
 * The trash (spec 12): what was put there, the latest first, for 30 days. An entry comes back as
 * it was, or goes for good with its history.
 */
export function TrashPage() {
  const trash = useTrash();
  const types = useTypes();
  const restore = useRestoreEntry();
  const remove = useDeleteEntryForever();
  const [restored, setRestored] = useState<{ id: string; title: string } | null>(null);
  const [deleting, setDeleting] = useState<{ id: string; title: string } | null>(null);
  const typeList = types.data ?? [];

  async function bringBack(entry: TrashedEntry, title: string) {
    try {
      await restore.mutateAsync(entry.id);
      setRestored({ id: entry.id, title });
    } catch {
      // Shown below from the mutation state.
    }
  }

  async function deleteForever() {
    if (!deleting) return;
    try {
      await remove.mutateAsync(deleting.id);
      setDeleting(null);
    } catch {
      // Shown in the dialog from the mutation state.
    }
  }

  let body;
  if (trash.isPending) body = <Loading />;
  else if (trash.isError)
    body = <LoadError error={trash.error} onRetry={() => void trash.refetch()} />;
  else if (trash.data.length === 0) body = <EmptyCard>{trashText.empty}</EmptyCard>;
  else
    body = (
      <ul aria-label={trashText.list} className="flex flex-col gap-2">
        {trash.data.map((entry) => {
          const type = typeList.find((candidate) => candidate.id === entry.type_id);
          const title = resultTitle(entry, type);
          return (
            <TrashLine
              key={entry.id}
              entry={entry}
              title={title}
              type={type}
              busy={restore.isPending && restore.variables === entry.id}
              onRestore={() => void bringBack(entry, title)}
              onDelete={() => {
                remove.reset();
                setDeleting({ id: entry.id, title });
              }}
            />
          );
        })}
      </ul>
    );

  return (
    <>
      <PageTitle>{trashText.title}</PageTitle>
      <p className="text-muted-foreground">{trashText.intro}</p>
      {restored && (
        <p role="status" className="flex flex-wrap items-center gap-x-3 font-bold">
          {trashText.restored(restored.title)}
          <Link to={`/fiches/${restored.id}`} className="text-info underline underline-offset-4">
            {trashText.open}
          </Link>
        </p>
      )}
      {restore.isError && <Problem>{describeError(restore.error)}</Problem>}
      {body}

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={trashText.deleteTitle}
        body={trashText.deleteBody(deleting?.title ?? '')}
        confirmLabel={trashText.deleteConfirm}
        busy={remove.isPending}
        problem={remove.isError ? describeError(remove.error) : undefined}
        onConfirm={() => void deleteForever()}
      />
    </>
  );
}

function TrashLine({
  entry,
  title,
  type,
  busy,
  onRestore,
  onDelete,
}: {
  entry: TrashedEntry;
  title: string;
  type: EntryType | undefined;
  busy: boolean;
  onRestore: () => void;
  onDelete: () => void;
}) {
  const detail = [type?.name, trashText.since(formatOnDay(entry.deleted_at))]
    .filter(Boolean)
    .join(' · ');
  return (
    <li className="flex flex-wrap items-center gap-3 rounded-xl border-2 border-border-strong px-4 py-3">
      <TypeIcon icon={type?.icon ?? null} className="size-5 shrink-0 text-sidebar-foreground" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-extrabold break-words">{title}</span>
        <span className="text-sm text-muted-foreground">
          {detail} · {trashText.left(trashDaysLeft(entry.deleted_at))}
        </span>
      </span>
      <span className="flex items-center gap-1">
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          aria-label={trashText.restoreNamed(title)}
          onClick={onRestore}
        >
          {trashText.restore}
        </Button>
        <Button variant="ghost" size="icon" aria-label={trashText.delete(title)} onClick={onDelete}>
          <Trash2 aria-hidden="true" className="size-5" />
        </Button>
      </span>
    </li>
  );
}
