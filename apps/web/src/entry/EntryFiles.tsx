import type { AddedFileKind } from '@damdipedia/shared';
import {
  FileText,
  ImageIcon,
  LoaderCircle,
  Plus,
  Presentation,
  ScrollText,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { LoadError, Problem } from '@/components/common';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Button } from '@/components/ui/button';
import {
  useDeleteFile,
  useEntryFiles,
  useExtractFile,
  useExtractingFiles,
  useFileUrls,
} from '@/data/queries';
import type { EntryFile } from '@/data/repo';
import { formatBytes } from '@/lib/numbers';
import { cn } from '@/lib/utils';
import { describeError } from '@/texts/errors';
import { filesText } from '@/texts/files';
import type { FileUploads } from './file-uploads';

/** Shown over the page while files are dragged on it. */
export function DropFrame() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-3 z-50 flex items-center justify-center rounded-3xl border-4 border-dashed border-primary bg-background/85"
    >
      <p className="max-w-80 text-center text-xl font-extrabold">{filesText.dropHere}</p>
    </div>
  );
}

const KIND_ICONS: Record<AddedFileKind, typeof FileText> = {
  pdf: FileText,
  pptx: Presentation,
  txt: ScrollText,
  image: ImageIcon,
};

/**
 * The files of an entry (spec 8.8): opened in a new tab, their text read for the search, deleted
 * after a confirmation. `focus`: the file and page a search result points to.
 */
export function EntryFiles({
  entryId,
  uploads,
  focus,
}: {
  entryId: string;
  uploads: FileUploads;
  focus?: { fileId: string; page: number | null };
}) {
  const files = useEntryFiles(entryId);
  const list = files.data ?? [];
  const urls = useFileUrls(entryId, list);
  const extracting = useExtractingFiles();
  const extract = useExtractFile();
  const remove = useDeleteFile();
  const [removing, setRemoving] = useState<EntryFile | null>(null);

  if (files.isError) return <LoadError error={files.error} onRetry={() => void files.refetch()} />;
  if (list.length === 0 && uploads.sending.length === 0 && uploads.problems.length === 0) {
    return null;
  }

  return (
    <section
      aria-labelledby="entry-files"
      className="flex flex-col gap-3 rounded-2xl border-2 border-border bg-card px-6 py-4"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="entry-files" className="font-extrabold text-sidebar-foreground">
          {filesText.section(list.length)}
        </h2>
        <Button variant="ghost" onClick={uploads.pick}>
          <Plus aria-hidden="true" className="size-5" />
          {filesText.add}
        </Button>
      </div>
      <ul className="flex flex-col gap-1">
        {list.map((file) => (
          <FileRow
            key={file.id}
            file={file}
            url={urls.data?.[file.id]}
            sending={uploads.sending.length > 0}
            reading={extracting.has(file.id)}
            focusPage={focus?.fileId === file.id ? focus.page : undefined}
            onReadAgain={() => extract.mutate({ file })}
            onRemove={() => {
              remove.reset();
              setRemoving(file);
            }}
          />
        ))}
        {uploads.sending.map((name, index) => (
          <li
            key={`${name}-${index}`}
            className="flex min-h-11 items-center gap-3 px-2 py-2 text-muted-foreground"
          >
            <LoaderCircle aria-hidden="true" className="size-5 shrink-0 animate-spin" />
            <span className="min-w-0 break-words">
              {name} · {filesText.uploading}
            </span>
          </li>
        ))}
      </ul>
      {uploads.problems.map((problem) => (
        <Problem key={problem}>{problem}</Problem>
      ))}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open) setRemoving(null);
        }}
        title={filesText.removeTitle(removing?.name ?? '')}
        body={filesText.removeBody}
        confirmLabel={filesText.removeConfirm}
        busy={remove.isPending}
        problem={remove.isError ? describeError(remove.error) : undefined}
        onConfirm={() => {
          if (!removing) return;
          remove.mutate(removing, { onSuccess: () => setRemoving(null) });
        }}
      />
    </section>
  );
}

function FileRow({
  file,
  url,
  sending,
  reading,
  focusPage,
  onReadAgain,
  onRemove,
}: {
  file: EntryFile;
  url: string | undefined;
  /** Files are being sent from this page: a file still "uploading" may be one of them. */
  sending: boolean;
  reading: boolean;
  /** The page a search result points to (null: the file itself); undefined when not pointed to. */
  focusPage: number | null | undefined;
  onReadAgain: () => void;
  onRemove: () => void;
}) {
  const row = useRef<HTMLLIElement>(null);
  const focused = focusPage !== undefined;
  useEffect(() => {
    if (!focused) return;
    const show = () => row.current?.scrollIntoView?.({ block: 'center' });
    show();
    // The editor and the details of links load after: the row moves down, so look again.
    const timer = window.setTimeout(show, 700);
    return () => window.clearTimeout(timer);
  }, [focused]);

  const Icon = KIND_ICONS[file.kind];
  const state = fileState(file, { sending, reading });
  const details = [
    filesText.kinds[file.kind],
    file.size_bytes === null ? '' : formatBytes(file.size_bytes),
    state.text,
  ].filter(Boolean);
  const picture = file.kind === 'image' && url;
  const body = (
    <>
      {picture ? (
        <img src={url} alt="" className="size-12 shrink-0 rounded-lg bg-secondary object-cover" />
      ) : (
        <Icon aria-hidden="true" className="size-6 shrink-0 text-muted-foreground" />
      )}
      <span className="flex min-w-0 flex-col">
        <span className="font-bold break-words">{file.name}</span>
        <span className="text-sm text-muted-foreground">{details.join(' · ')}</span>
      </span>
    </>
  );
  const pageUrl =
    url && file.kind === 'pdf' && typeof focusPage === 'number' ? `${url}#page=${focusPage}` : null;

  return (
    <li
      ref={row}
      className={cn(
        'flex flex-wrap items-center gap-x-2 rounded-xl',
        focused && 'ring-2 ring-primary',
      )}
    >
      {url && file.extract_status !== 'uploading' ? (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          title={filesText.open(file.name)}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-2 hover:bg-secondary"
        >
          {body}
        </a>
      ) : (
        <span className="flex min-h-11 min-w-0 flex-1 items-center gap-3 px-2 py-2">{body}</span>
      )}
      {pageUrl && (
        <a
          href={pageUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="px-2 py-2 font-bold text-info underline underline-offset-4"
        >
          {filesText.openAtPage(focusPage as number)}
        </a>
      )}
      {state.canReadAgain && (
        <Button variant="link" onClick={onReadAgain}>
          {filesText.readAgain}
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon"
        aria-label={filesText.remove(file.name)}
        onClick={onRemove}
      >
        <Trash2 aria-hidden="true" className="size-5" />
      </Button>
    </li>
  );
}

/** What a file's state says, and whether its text can be read again. */
function fileState(
  file: EntryFile,
  { sending, reading }: { sending: boolean; reading: boolean },
): { text: string; canReadAgain: boolean } {
  switch (file.extract_status) {
    case 'uploading':
      return { text: sending ? filesText.uploading : filesText.uploadStopped, canReadAgain: false };
    case 'pending':
      return reading
        ? { text: filesText.reading, canReadAgain: false }
        : { text: filesText.readingStopped, canReadAgain: true };
    case 'failed':
      return { text: filesText.readFailed, canReadAgain: !reading };
    case 'done':
      if (file.kind === 'pdf')
        return { text: filesText.pdfPages(file.page_count ?? 0), canReadAgain: false };
      if (file.kind === 'pptx')
        return { text: filesText.slides(file.page_count ?? 0), canReadAgain: false };
      return {
        text: (file.page_count ?? 0) > 0 ? filesText.textRead : filesText.textEmpty,
        canReadAgain: false,
      };
    default:
      return { text: '', canReadAgain: false };
  }
}
