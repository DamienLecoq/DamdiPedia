import type { EntryType, FieldValue, Space } from '@damdipedia/shared';
import { Pencil, Trash2 } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { Card, LoadError, Loading, TypeIcon } from '@/components/common';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmptyCard } from '@/components/EmptyCard';
import { MoreMenu } from '@/components/MoreMenu';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { useEntry, useSpaces, useTrashEntry, useTypes } from '@/data/queries';
import type { EntryDetail } from '@/data/repo';
import { EntrySpaces } from '@/entry/EntrySpaces';
import { FieldInput } from '@/entry/FieldInput';
import type { EntryPageState } from '@/entry/NewEntryDialog';
import { useAutosave, type SaveStatus } from '@/entry/useAutosave';
import { entriesText } from '@/texts/entries';
import { describeError } from '@/texts/errors';

const ContentEditor = lazy(() => import('@/editor/ContentEditor'));

export function EntryPage() {
  const { entryId = '' } = useParams();
  const entry = useEntry(entryId);
  const types = useTypes();
  const spaces = useSpaces();

  if (entry.isPending || types.isPending || spaces.isPending) return <Loading />;
  if (entry.isError) return <LoadError error={entry.error} onRetry={() => void entry.refetch()} />;
  if (types.isError) return <LoadError error={types.error} onRetry={() => void types.refetch()} />;
  if (spaces.isError)
    return <LoadError error={spaces.error} onRetry={() => void spaces.refetch()} />;
  const detail = entry.data;
  if (!detail) return <EmptyCard>{entriesText.notFound}</EmptyCard>;
  if (detail.deleted_at !== null) {
    return (
      <EmptyCard>
        <p className="font-extrabold text-foreground">{detail.title || entriesText.untitled}</p>
        <p>{entriesText.inTrash}</p>
      </EmptyCard>
    );
  }

  const type = types.data.find((candidate) => candidate.id === detail.type_id);
  // Keyed by entry: the screen keeps its own copy of the text while it is being edited.
  return <EntryEditor key={detail.id} entry={detail} type={type} spaces={spaces.data} />;
}

function SaveIndicator({ status, onRetry }: { status: SaveStatus; onRetry: () => void }) {
  if (status === 'failed') {
    return (
      <span role="status" className="flex items-center gap-2 text-sm font-bold text-destructive">
        {entriesText.saveFailed}
        <Button variant="link" className="h-auto text-sm" onClick={onRetry}>
          {entriesText.saveNow}
        </Button>
      </span>
    );
  }
  const text =
    status === 'pending' || status === 'saving'
      ? entriesText.saving
      : status === 'saved'
        ? entriesText.saved
        : '';
  return (
    <span role="status" className="text-sm font-bold text-muted-foreground">
      {text}
    </span>
  );
}

function EntryEditor({
  entry,
  type,
  spaces,
}: {
  entry: EntryDetail;
  type: EntryType | undefined;
  spaces: Space[];
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const trash = useTrashEntry();
  const { status, queue, flush } = useAutosave(entry.id);
  const [title, setTitle] = useState(entry.title);
  const [fields, setFields] = useState<Record<string, unknown>>(entry.fields);
  const [confirmingTrash, setConfirmingTrash] = useState(false);
  const focusTitle = (location.state as EntryPageState | null)?.focusTitle === true;

  function changeField(key: string, value: FieldValue | undefined) {
    const next = { ...fields };
    if (value === undefined) delete next[key];
    else next[key] = value;
    setFields(next);
    queue({ fields: next });
  }

  async function moveToTrash() {
    try {
      await flush();
      await trash.mutateAsync(entry.id);
      setConfirmingTrash(false);
      const firstSpace = entry.space_ids[0];
      await navigate(firstSpace ? `/espaces/${firstSpace}` : '/', { replace: true });
    } catch {
      // Shown in the dialog from the mutation state.
    }
  }

  return (
    <>
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <EntrySpaces entryId={entry.id} spaceIds={entry.space_ids} spaces={spaces} />
        </div>
        <MoreMenu>
          {type && (
            <DropdownMenuItem asChild>
              <Link to={`/reglages/types/${type.id}`}>
                <Pencil aria-hidden="true" />
                {entriesText.editType(type.name)}
              </Link>
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            onSelect={() => {
              trash.reset();
              setConfirmingTrash(true);
            }}
          >
            <Trash2 aria-hidden="true" />
            {entriesText.trash}
          </DropdownMenuItem>
        </MoreMenu>
      </div>

      <div className="flex flex-col gap-3">
        <textarea
          aria-label={entriesText.title}
          // Focused right after "Nouvelle fiche", to type the title at once.
          autoFocus={focusTitle}
          rows={1}
          maxLength={300}
          placeholder={entriesText.untitled}
          value={title}
          onChange={(event) => {
            const next = event.target.value.replace(/\n/g, ' ');
            setTitle(next);
            queue({ title: next });
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.preventDefault();
          }}
          className="field-sizing-content w-full resize-none bg-transparent text-[34px] leading-tight font-extrabold tracking-[-0.3px] outline-none placeholder:text-[#4b5866]"
        />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {type && (
            <span className="inline-flex items-center gap-2 text-[15px] font-extrabold text-sidebar-foreground">
              <TypeIcon icon={type.icon} className="size-[18px] text-muted-foreground" />
              {type.name}
            </span>
          )}
          <SaveIndicator status={status} onRetry={() => void flush()} />
        </div>
      </div>

      {type && type.fields.length > 0 && (
        <Card labelledBy="entry-fields">
          <h2 id="entry-fields" className="sr-only">
            {entriesText.fields}
          </h2>
          {type.fields.map((def) => (
            <FieldInput
              key={def.key}
              def={def}
              raw={fields[def.key]}
              onChange={(value) => changeField(def.key, value)}
            />
          ))}
        </Card>
      )}

      <Suspense fallback={<Loading />}>
        <ContentEditor
          initialContent={entry.content}
          onChange={(doc, text) => queue({ content: doc, content_text: text })}
        />
      </Suspense>

      {entry.raw_text && (
        // A session filed by the AI keeps the text as it was told (spec 6.1).
        <details className="rounded-2xl border-2 border-border bg-card px-6 py-4">
          <summary className="cursor-pointer font-extrabold text-sidebar-foreground">
            {entriesText.rawText}
          </summary>
          <p className="mt-3 whitespace-pre-line text-muted-foreground">{entry.raw_text.trim()}</p>
        </details>
      )}

      <ConfirmDialog
        open={confirmingTrash}
        onOpenChange={setConfirmingTrash}
        title={entriesText.trashConfirmTitle}
        body={entriesText.trashConfirmBody}
        confirmLabel={entriesText.trashConfirm}
        busy={trash.isPending}
        problem={trash.isError ? describeError(trash.error) : undefined}
        onConfirm={() => void moveToTrash()}
      />
    </>
  );
}
